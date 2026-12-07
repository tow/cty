//! Product statistics and error reports (decisions.md D25, D22), both sent
//! to PostHog's EU cloud. The project key is fixed at compile time
//! (`CTY_POSTHOG_KEY`); a build without one sends nothing. The webview
//! builds each event and cannot reach the network itself (CSP), so this is
//! the only way either leaves the computer, and it refuses any event or
//! property outside the lists below: no later change in the webview can
//! widen what is sent.

/// The PostHog project key, baked in at build time. Unset in developer builds and forks.
const POSTHOG_KEY: Option<&str> = option_env!("CTY_POSTHOG_KEY");
/// PostHog's EU ingestion host; the only destination.
const POSTHOG_CAPTURE: &str = "https://eu.i.posthog.com/i/v0/e/";

/// An event larger than this is refused rather than sent.
const MAX_EVENT_BYTES: usize = 64 * 1024;

/// What a property may hold.
#[derive(Clone, Copy)]
enum Kind {
    /// A code from CTY's own lists: ASCII letters, digits, `.`, `_`, `-`, `,`;
    /// no spaces, so no sentence or name typed by the owner fits.
    Code,
    /// A whole number from 0 to 100,000.
    Count,
    Flag,
    OneOf(&'static [&'static str]),
}

/// Every event CTY sends and the only properties each may carry (D25).
const EVENTS: &[(&str, &[(&str, Kind)])] = &[
    ("app_opened", &[]),
    ("came_from", &[("answer", Kind::OneOf(&["cato", "accountant", "software", "first"]))]),
    ("return_started", &[]),
    ("step_left", &[("step", Kind::Code), ("seconds", Kind::Count)]),
    ("help_opened", &[("from_step", Kind::Code)]),
    ("refused", &[("code", Kind::Code), ("step", Kind::Code), ("minutes", Kind::Count)]),
    ("finding_shown", &[("code", Kind::Code), ("step", Kind::Code)]),
    ("review_clean", &[]),
    (
        "submitted",
        &[
            ("kind", Kind::OneOf(&["trading", "dormant", "club"])),
            ("period", Kind::OneOf(&["single", "short", "split"])),
            ("turnover_band", Kind::OneOf(&["nil", "under_10k", "10k_85k", "85k_250k", "250k_1m", "over_1m"])),
            ("first_period", Kind::Flag),
            ("losses", Kind::Flag),
            ("capital_allowances", Kind::Flag),
            ("loans", Kind::Flag),
            ("sessions", Kind::Count),
            ("days_since_start", Kind::Count),
            ("days_to_deadline", Kind::Count),
            ("companies_filed_here", Kind::Count),
        ],
    ),
    (
        "hmrc_outcome",
        &[("outcome", Kind::OneOf(&["accepted", "rejected", "gateway_error", "no_reply"])), ("errors", Kind::Code)],
    ),
    ("exported", &[]),
    ("tip_opened", &[]),
];

fn fits(kind: Kind, value: &serde_json::Value) -> bool {
    match kind {
        Kind::Code => value.as_str().is_some_and(|s| {
            !s.is_empty() && s.len() <= 120 && s.chars().all(|c| c.is_ascii_alphanumeric() || ".-_,".contains(c))
        }),
        Kind::Count => value.as_u64().is_some_and(|n| n <= 100_000),
        Kind::Flag => value.is_boolean(),
        Kind::OneOf(allowed) => value.as_str().is_some_and(|s| allowed.contains(&s)),
    }
}

/// The install's random ID: 32 hex digits, made on the computer, holding nothing.
fn valid_install_id(id: &str) -> bool {
    id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

/// A listed event with only its listed properties, or the reason it is refused.
pub fn checked_event(event: &str, properties: &serde_json::Value) -> Result<serde_json::Map<String, serde_json::Value>, String> {
    let (_, allowed) = EVENTS.iter().find(|(name, _)| *name == event).ok_or(format!("Not a listed event: {event}"))?;
    let given = match properties {
        serde_json::Value::Null => serde_json::Map::new(),
        serde_json::Value::Object(map) => map.clone(),
        _ => return Err("Properties are not an object".into()),
    };
    for (key, value) in &given {
        let (_, kind) = allowed.iter().find(|(k, _)| k == key).ok_or(format!("{event} may not carry {key}"))?;
        if !fits(*kind, value) {
            return Err(format!("{event}.{key} is not an allowed value"));
        }
    }
    Ok(given)
}

/// The only fields an error report may carry: what `src/ui/errorReport.ts` builds.
const ALLOWED_FIELDS: &[&str] = &["event_id", "timestamp", "platform", "level", "release", "environment", "tags", "exception"];
const ALLOWED_TAGS: &[&str] = &["os", "screen"];

fn only_allowed_fields(event: &serde_json::Value) -> Result<(), String> {
    let fields = event.as_object().ok_or("The report is not an object")?;
    if let Some(extra) = fields.keys().find(|k| !ALLOWED_FIELDS.contains(&k.as_str())) {
        return Err(format!("The report has a field it may not carry: {extra}"));
    }
    if let Some(tags) = fields.get("tags") {
        let tags = tags.as_object().ok_or("The report's tags are not an object")?;
        if let Some(extra) = tags.keys().find(|k| !ALLOWED_TAGS.contains(&k.as_str())) {
            return Err(format!("The report has a tag it may not carry: {extra}"));
        }
    }
    Ok(())
}

/// The scrubbed error as PostHog's `$exception` properties.
pub fn exception_properties(event: &serde_json::Value) -> Result<serde_json::Map<String, serde_json::Value>, String> {
    only_allowed_fields(event)?;
    let value = event.pointer("/exception/values/0").ok_or("The report has no error")?;
    let frames: Vec<serde_json::Value> = value
        .pointer("/stacktrace/frames")
        .and_then(|f| f.as_array())
        .map(|frames| {
            frames
                .iter()
                .map(|f| {
                    serde_json::json!({
                        "platform": "web:javascript",
                        "function": f.get("function").cloned().unwrap_or(serde_json::Value::Null),
                        "filename": f.get("filename").cloned().unwrap_or(serde_json::Value::Null),
                        "lineno": f.get("lineno").cloned().unwrap_or(serde_json::Value::Null),
                        "colno": f.get("colno").cloned().unwrap_or(serde_json::Value::Null),
                        "in_app": true,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let mut props = serde_json::Map::new();
    props.insert(
        "$exception_list".into(),
        serde_json::json!([{
            "type": value.get("type").cloned().unwrap_or("Error".into()),
            "value": value.get("value").cloned().unwrap_or("".into()),
            "mechanism": { "handled": false, "synthetic": false },
            "stacktrace": { "type": "raw", "frames": frames },
        }]),
    );
    props.insert("$exception_level".into(), "error".into());
    if let Some(screen) = event.pointer("/tags/screen") {
        props.insert("screen".into(), screen.clone());
    }
    Ok(props)
}

/// The body PostHog receives: the event, the install ID, the properties, and
/// what every event carries (CTY's version, the operating system). GeoIP is
/// off for each event; the project is also set to discard IP addresses.
pub fn capture_body(key: &str, event: &str, install_id: &str, mut properties: serde_json::Map<String, serde_json::Value>) -> Result<String, String> {
    if !valid_install_id(install_id) {
        return Err("The install ID is not valid".into());
    }
    properties.insert("app_version".into(), env!("CARGO_PKG_VERSION").into());
    properties.insert("os".into(), os_name().into());
    properties.insert("$lib".into(), "cty".into());
    properties.insert("$geoip_disable".into(), true.into());
    let body = serde_json::to_string(&serde_json::json!({
        "api_key": key,
        "event": event,
        "distinct_id": install_id,
        "properties": properties,
    }))
    .map_err(|e| e.to_string())?;
    if body.len() > MAX_EVENT_BYTES {
        return Err("The event is too large to send".into());
    }
    Ok(body)
}

fn os_name() -> &'static str {
    match std::env::consts::OS {
        "macos" => "macOS",
        "windows" => "Windows",
        _ => "other",
    }
}

fn configured() -> Option<&'static str> {
    POSTHOG_KEY.filter(|k| k.starts_with("phc_") && k.len() > 8 && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
}

async fn post(body: String) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .user_agent("CTY")
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .post(POSTHOG_CAPTURE)
        .header("Content-Type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(format!("the statistics service answered {}", response.status()))
    }
}

/// Whether this build can send statistics and reports, so the UI offers them only then.
#[tauri::command]
pub fn error_reports_enabled() -> bool {
    configured().is_some()
}

/// Send one listed product event (D25), if the owner has not switched them off.
#[tauri::command]
pub async fn track(event: String, properties: serde_json::Value, install_id: String) -> Result<(), String> {
    let key = configured().ok_or("Statistics are off in this build")?;
    let props = checked_event(&event, &properties)?;
    post(capture_body(key, &event, &install_id, props)?).await
}

/// Send one error report the owner chose to send (D22).
#[tauri::command]
pub async fn send_error_report(event: serde_json::Value, install_id: String) -> Result<(), String> {
    let key = configured().ok_or("Error reports are off in this build")?;
    let props = exception_properties(&event)?;
    post(capture_body(key, "$exception", &install_id, props)?).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ID: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn a_listed_event_with_listed_properties_passes() {
        let p = checked_event("refused", &json!({ "code": "scope.tax.casc-property-limit", "step": "income", "minutes": 12 })).unwrap();
        assert_eq!(p.len(), 3);
        assert!(checked_event("app_opened", &serde_json::Value::Null).unwrap().is_empty());
        let shape = json!({ "kind": "club", "period": "split", "turnover_band": "10k_85k", "first_period": true, "sessions": 3 });
        assert!(checked_event("submitted", &shape).is_ok());
        assert!(checked_event("hmrc_outcome", &json!({ "outcome": "rejected", "errors": "9614,9615" })).is_ok());
    }

    #[test]
    fn anything_unlisted_or_typed_is_refused() {
        assert!(checked_event("company_named", &json!({})).is_err());
        assert!(checked_event("refused", &json!({ "company": "Acme" })).is_err());
        // A code holding spaces or other punctuation is something typed, not one of CTY's codes.
        assert!(checked_event("refused", &json!({ "code": "Acme Ltd" })).is_err());
        assert!(checked_event("refused", &json!({ "code": "acme@example.com" })).is_err());
        assert!(checked_event("refused", &json!({ "code": "scope.unanswered.eligibility.legalEntity" })).is_ok());
        assert!(checked_event("submitted", &json!({ "kind": "charity" })).is_err());
        assert!(checked_event("submitted", &json!({ "turnover_band": 52000 })).is_err());
        assert!(checked_event("step_left", &json!({ "seconds": 1_000_000 })).is_err());
        assert!(checked_event("step_left", &json!({ "seconds": -1 })).is_err());
    }

    #[test]
    fn the_body_carries_the_install_id_version_and_os_and_disables_geoip() {
        let body: serde_json::Value = serde_json::from_str(&capture_body("phc_x", "app_opened", ID, serde_json::Map::new()).unwrap()).unwrap();
        assert_eq!(body["distinct_id"], ID);
        assert_eq!(body["event"], "app_opened");
        assert_eq!(body["properties"]["app_version"], env!("CARGO_PKG_VERSION"));
        assert_eq!(body["properties"]["$geoip_disable"], true);
        assert!(capture_body("phc_x", "app_opened", "not-an-id", serde_json::Map::new()).is_err());
        assert!(capture_body("phc_x", "app_opened", &ID.to_uppercase(), serde_json::Map::new()).is_err());
    }

    #[test]
    fn an_error_report_becomes_a_posthog_exception() {
        let event = json!({
            "event_id": ID, "level": "error", "tags": { "os": "macOS", "screen": "Review & file" },
            "exception": { "values": [{ "type": "TypeError", "value": "x is undefined",
                "stacktrace": { "frames": [{ "function": "render", "filename": "index.js", "lineno": 3, "colno": 9 }] } }] }
        });
        let props = exception_properties(&event).unwrap();
        assert_eq!(props["$exception_list"][0]["type"], "TypeError");
        assert_eq!(props["$exception_list"][0]["stacktrace"]["frames"][0]["function"], "render");
        assert_eq!(props["screen"], "Review & file");
    }

    #[test]
    fn a_report_field_or_tag_beyond_the_known_set_is_refused() {
        assert!(exception_properties(&json!({ "event_id": ID, "user": { "id": "x" } })).is_err());
        assert!(exception_properties(&json!({ "event_id": ID, "tags": { "company": "x" } })).is_err());
    }

    /// The install ID of every live check; marked in PostHog as a test user,
    /// so the project's "filter out internal and test users" leaves it out.
    const LIVE_CHECK_ID: &str = "7e577e577e577e577e577e577e577e57";

    /// Sends one of every listed event and an error report to the real
    /// project through the commands the app calls. Needs the key at compile time:
    /// `CTY_POSTHOG_KEY=phc_… cargo test --lib live_posthog -- --ignored`
    #[tokio::test]
    #[ignore = "sends to the live PostHog project"]
    async fn live_posthog_round_trip() {
        let key = configured().expect("build with CTY_POSTHOG_KEY set");
        let mark = json!({ "api_key": key, "event": "$set", "distinct_id": LIVE_CHECK_ID,
            "properties": { "$set": { "$internal_or_test_user": true }, "$geoip_disable": true } });
        post(mark.to_string()).await.unwrap();
        let events = [
            ("app_opened", json!({})),
            ("came_from", json!({ "answer": "cato" })),
            ("return_started", json!({})),
            ("step_left", json!({ "step": "company", "seconds": 95 })),
            ("help_opened", json!({ "from_step": "income-expenses" })),
            ("refused", json!({ "code": "scope.property.beyond-incidental", "step": "income-expenses", "minutes": 14 })),
            ("finding_shown", json!({ "code": "input.dormant-with-figures", "step": "company" })),
            ("review_clean", json!({})),
            ("submitted", json!({ "kind": "trading", "period": "single", "turnover_band": "10k_85k", "first_period": false,
                "losses": false, "capital_allowances": true, "loans": false, "sessions": 3, "days_since_start": 2,
                "days_to_deadline": 120, "companies_filed_here": 1 })),
            ("hmrc_outcome", json!({ "outcome": "rejected", "errors": "9614,9615" })),
            ("exported", json!({})),
            ("tip_opened", json!({})),
        ];
        assert_eq!(events.len(), EVENTS.len(), "one of every listed event");
        for (event, props) in events {
            track(event.into(), props, LIVE_CHECK_ID.into()).await.unwrap_or_else(|e| panic!("{event}: {e}"));
        }
        let report = json!({
            "event_id": LIVE_CHECK_ID, "timestamp": 0, "platform": "javascript", "level": "error",
            "release": env!("CARGO_PKG_VERSION"), "environment": "live-check",
            "tags": { "os": "macOS", "screen": "Review & file" },
            "exception": { "values": [{ "type": "TypeError", "value": "cannot read properties of undefined (reading '…')",
                "stacktrace": { "frames": [
                    { "function": "main", "filename": "index-live-check.js", "lineno": 1, "colno": 120 },
                    { "function": "renderReview", "filename": "index-live-check.js", "lineno": 1, "colno": 48211 },
                ] } }] }
        });
        send_error_report(report, LIVE_CHECK_ID.into()).await.unwrap();
    }

    #[test]
    fn an_oversized_event_is_refused() {
        let mut props = serde_json::Map::new();
        props.insert("x".into(), "y".repeat(MAX_EVENT_BYTES).into());
        assert!(capture_body("phc_x", "app_opened", ID, props).is_err());
    }
}
