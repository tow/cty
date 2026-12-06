//! Error reports (decisions.md D22): sent to Sentry only when the owner
//! presses Send on a report they have been shown. The destination is fixed
//! at compile time (`CTY_SENTRY_DSN`); a build without one offers nothing.
//! The webview builds and scrubs the event and cannot reach the network
//! itself (CSP), so this is the only way a report leaves the computer.

/// The Sentry DSN, baked in at build time. Unset in developer builds and forks.
const SENTRY_DSN: Option<&str> = option_env!("CTY_SENTRY_DSN");

/// A report larger than this is refused rather than sent.
const MAX_EVENT_BYTES: usize = 64 * 1024;

#[derive(Debug, PartialEq)]
pub struct Dsn {
    pub key: String,
    pub host: String,
    pub project: String,
}

/// `https://KEY@HOST/PROJECT`, the only shape accepted.
pub fn parse_dsn(dsn: &str) -> Option<Dsn> {
    let rest = dsn.strip_prefix("https://")?;
    let (key, rest) = rest.split_once('@')?;
    let (host, project) = rest.split_once('/')?;
    let ok = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    if !ok(key) || !ok(host) || project.is_empty() || !project.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    Some(Dsn { key: key.to_string(), host: host.to_string(), project: project.to_string() })
}

/// The only fields a report may carry: what `src/ui/errorReport.ts` builds.
/// Anything else (a user, a request, extra context) is refused, so no later
/// change in the webview can widen what leaves the computer.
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

/// Sentry's envelope: a header line naming the event, an item header, the event.
pub fn envelope(event: &serde_json::Value) -> Result<String, String> {
    only_allowed_fields(event)?;
    let id = event
        .get("event_id")
        .and_then(|v| v.as_str())
        .filter(|id| id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit()))
        .ok_or("The report has no valid event id")?;
    let body = serde_json::to_string(event).map_err(|e| e.to_string())?;
    if body.len() > MAX_EVENT_BYTES {
        return Err("The report is too large to send".to_string());
    }
    Ok(format!("{{\"event_id\":\"{id}\"}}\n{{\"type\":\"event\"}}\n{body}\n"))
}

fn configured() -> Option<Dsn> {
    SENTRY_DSN.and_then(parse_dsn)
}

/// Whether this build can send reports, so the UI offers them only then.
#[tauri::command]
pub fn error_reports_enabled() -> bool {
    configured().is_some()
}

/// Send one report the owner chose to send.
#[tauri::command]
pub async fn send_error_report(event: serde_json::Value) -> Result<(), String> {
    let dsn = configured().ok_or("Error reports are off in this build")?;
    let body = envelope(&event)?;
    let client = reqwest::Client::builder()
        .user_agent("CTY")
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let auth = format!(
        "Sentry sentry_version=7, sentry_key={}, sentry_client=cty/{}",
        dsn.key,
        env!("CARGO_PKG_VERSION")
    );
    let response = client
        .post(format!("https://{}/api/{}/envelope/", dsn.host, dsn.project))
        .header("Content-Type", "application/x-sentry-envelope")
        .header("X-Sentry-Auth", auth)
        .body(body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(format!("the report service answered {}", response.status()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_well_formed_dsn_parses() {
        assert_eq!(
            parse_dsn("https://abc123@o1.ingest.de.sentry.io/4507"),
            Some(Dsn { key: "abc123".into(), host: "o1.ingest.de.sentry.io".into(), project: "4507".into() })
        );
    }

    #[test]
    fn anything_else_is_refused() {
        for bad in ["http://abc@host/1", "https://host/1", "https://abc@host/", "https://abc@host/x1", "https://a b@host/1"] {
            assert_eq!(parse_dsn(bad), None, "{bad}");
        }
    }

    #[test]
    fn the_envelope_names_the_event_and_carries_it() {
        let event = serde_json::json!({ "event_id": "0123456789abcdef0123456789abcdef", "level": "error" });
        let text = envelope(&event).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines[0], r#"{"event_id":"0123456789abcdef0123456789abcdef"}"#);
        assert_eq!(lines[1], r#"{"type":"event"}"#);
        assert_eq!(serde_json::from_str::<serde_json::Value>(lines[2]).unwrap(), event);
    }

    #[test]
    fn a_field_or_tag_beyond_the_known_set_is_refused() {
        let id = "0123456789abcdef0123456789abcdef";
        assert!(envelope(&serde_json::json!({ "event_id": id, "user": { "id": "x" } })).is_err());
        assert!(envelope(&serde_json::json!({ "event_id": id, "tags": { "company": "x" } })).is_err());
        assert!(envelope(&serde_json::json!({ "event_id": id, "tags": { "os": "macOS", "screen": "Review" } })).is_ok());
    }

    #[test]
    fn a_bad_id_or_an_oversized_report_is_refused() {
        assert!(envelope(&serde_json::json!({ "event_id": "nope" })).is_err());
        let big = "x".repeat(MAX_EVENT_BYTES);
        assert!(envelope(&serde_json::json!({ "event_id": "0123456789abcdef0123456789abcdef", "exception": big })).is_err());
    }
}
