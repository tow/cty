//! Protocol knowledge in this module derives from study of the `ct600`
//! project, Copyright (C) 2020-2026 Cyberapocalypse Limited, GPL-3.0
//! (https://github.com/cybermaggedon/ct600), distributed under the same
//! licence as this file.
//!
//! GovTalk transport (plan §3.5, §3.8): credential injection, the
//! submit/poll/delete cycle, and response scrubbing. This module is the only
//! code that ever sees Gateway credentials; it holds them in memory for the
//! duration of one submission and zeroizes them afterwards.
//!
//! The endpoint is a compile-time constant (threat model, plan §5): never a
//! config value, environment variable, or saved-state field.

use quick_xml::events::{BytesText, Event};
use quick_xml::{Reader, Writer};
use serde::Serialize;
use std::io::Cursor;
use std::time::Duration;
use zeroize::Zeroizing;

#[cfg(not(any(feature = "tpvs", feature = "mock")))]
pub const ENDPOINT: &str = "https://transaction-engine.tax.service.gov.uk/submission";
#[cfg(feature = "tpvs")]
pub const ENDPOINT: &str = "https://test-transaction-engine.tax.service.gov.uk/submission";
/// Local mock (dev/mock-hmrc) — dev builds only, still a compile-time constant.
#[cfg(feature = "mock")]
pub const ENDPOINT: &str = "http://localhost:8081/submission";

#[derive(Debug, Clone, Serialize)]
pub struct GovTalkError {
    pub number: String,
    pub kind: String,
    pub text: String,
    pub location: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "kebab-case")]
pub enum SubmissionOutcome {
    /// HMRC accepted the return. `response_xml` is the scrubbed success response.
    Accepted {
        correlation_id: String,
        response_xml: String,
    },
    /// The return was rejected on validation or business rules.
    Rejected {
        correlation_id: String,
        errors: Vec<GovTalkError>,
        response_xml: String,
    },
    /// Transport or authentication failure; nothing about the return itself.
    GatewayError {
        errors: Vec<GovTalkError>,
        response_xml: String,
    },
}

/// Replace the empty `<SenderID/>` and `<Value/>` placeholders with the
/// user's credentials, XML-escaped by the writer. Everything else passes
/// through byte-for-byte, so the IRmark (which covers only the Body) is
/// untouched.
pub fn inject_credentials(
    submission_xml: &str,
    sender_id: &str,
    password: &str,
) -> Result<Zeroizing<Vec<u8>>, String> {
    let mut reader = Reader::from_str(submission_xml);
    reader.config_mut().trim_text(false);
    let mut writer = Writer::new(Cursor::new(Vec::new()));
    let mut path: Vec<String> = Vec::new();
    let mut filled_sender = false;
    let mut filled_value = false;

    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                path.push(String::from_utf8_lossy(e.local_name().as_ref()).into_owned());
                writer.write_event(Event::Start(e)).map_err(|e| e.to_string())?;
                let p = path.join("/");
                if p == "GovTalkMessage/Header/SenderDetails/IDAuthentication/SenderID" {
                    writer
                        .write_event(Event::Text(BytesText::new(sender_id)))
                        .map_err(|e| e.to_string())?;
                    filled_sender = true;
                } else if p
                    == "GovTalkMessage/Header/SenderDetails/IDAuthentication/Authentication/Value"
                {
                    writer
                        .write_event(Event::Text(BytesText::new(password)))
                        .map_err(|e| e.to_string())?;
                    filled_value = true;
                }
            }
            Ok(Event::End(e)) => {
                path.pop();
                writer.write_event(Event::End(e)).map_err(|e| e.to_string())?;
            }
            Ok(Event::Eof) => break,
            Ok(ev) => writer.write_event(ev).map_err(|e| e.to_string())?,
            Err(e) => return Err(format!("bad submission xml: {e}")),
        }
    }
    if !filled_sender || !filled_value {
        return Err("submission xml has no credential placeholders".into());
    }
    Ok(Zeroizing::new(writer.into_inner().into_inner()))
}

/// Remove SenderDetails content from a response before it is returned to the
/// UI or written to disk — don't trust the gateway not to echo it.
pub fn scrub_sender_details(xml: &str) -> String {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(false);
    let mut writer = Writer::new(Cursor::new(Vec::new()));
    let mut depth_in_sender = 0usize;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                if depth_in_sender > 0 {
                    depth_in_sender += 1;
                    continue;
                }
                if e.local_name().as_ref() == b"SenderDetails" {
                    depth_in_sender = 1;
                    let _ = writer.write_event(Event::Start(e.to_owned()));
                    continue;
                }
                let _ = writer.write_event(Event::Start(e));
            }
            Ok(Event::End(e)) => {
                if depth_in_sender > 0 {
                    depth_in_sender -= 1;
                    if depth_in_sender == 0 {
                        let _ = writer.write_event(Event::End(e));
                    }
                    continue;
                }
                let _ = writer.write_event(Event::End(e));
            }
            Ok(Event::Eof) => break,
            Ok(ev) => {
                if depth_in_sender == 0 {
                    let _ = writer.write_event(ev);
                }
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&writer.into_inner().into_inner()).into_owned()
}

struct ParsedResponse {
    qualifier: String,
    correlation_id: String,
    poll_interval_secs: f64,
    response_endpoint: Option<String>,
    errors: Vec<GovTalkError>,
}

fn decode_text(t: &BytesText) -> String {
    let raw = String::from_utf8_lossy(t.as_ref()).into_owned();
    quick_xml::escape::unescape(&raw)
        .map(|c| c.into_owned())
        .unwrap_or(raw)
}

fn text_of(xml: &str, element: &str) -> Option<String> {
    let mut reader = Reader::from_str(xml);
    let mut inside = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) if e.local_name().as_ref() == element.as_bytes() => inside = true,
            Ok(Event::Text(t)) if inside => {
                return Some(decode_text(&t))
            }
            Ok(Event::End(e)) if e.local_name().as_ref() == element.as_bytes() => inside = false,
            Ok(Event::Eof) => return None,
            Err(_) => return None,
            _ => {}
        }
    }
}

fn parse_response(xml: &str) -> ParsedResponse {
    let mut errors = Vec::new();
    // Extract each <Error> block's children.
    let mut reader = Reader::from_str(xml);
    let mut current: Option<GovTalkError> = None;
    let mut field: Option<&'static str> = None;
    let mut poll_interval = None;
    let mut response_endpoint = None;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => match e.local_name().as_ref() {
                b"Error" => {
                    current = Some(GovTalkError {
                        number: String::new(),
                        kind: String::new(),
                        text: String::new(),
                        location: None,
                    })
                }
                b"Number" if current.is_some() => field = Some("number"),
                b"Type" if current.is_some() => field = Some("type"),
                b"Text" if current.is_some() => field = Some("text"),
                b"Location" if current.is_some() => field = Some("location"),
                b"ResponseEndPoint" => {
                    for attr in e.attributes().flatten() {
                        if attr.key.as_ref() == b"PollInterval" {
                            poll_interval = String::from_utf8_lossy(&attr.value).parse::<f64>().ok();
                        }
                    }
                    field = Some("endpoint");
                }
                _ => field = None,
            },
            Ok(Event::Text(t)) => {
                let v = decode_text(&t);
                match (field, current.as_mut()) {
                    (Some("number"), Some(c)) => c.number = v,
                    (Some("type"), Some(c)) => c.kind = v,
                    (Some("text"), Some(c)) => {
                        if c.text.is_empty() {
                            c.text = v;
                        }
                    }
                    (Some("location"), Some(c)) => c.location = Some(v),
                    (Some("endpoint"), _) => response_endpoint = Some(v),
                    _ => {}
                }
            }
            Ok(Event::End(e)) => {
                if e.local_name().as_ref() == b"Error" {
                    if let Some(c) = current.take() {
                        errors.push(c);
                    }
                }
                field = None;
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
    }
    ParsedResponse {
        qualifier: text_of(xml, "Qualifier").unwrap_or_default(),
        correlation_id: text_of(xml, "CorrelationID").unwrap_or_default(),
        poll_interval_secs: poll_interval.unwrap_or(10.0),
        response_endpoint,
        errors,
    }
}

/// Build the tiny poll/delete follow-up messages. These carry no body and no
/// credentials; only class + correlation id matter. Poll is qualifier=poll,
/// function=submit; delete is qualifier=request, function=delete.
fn control_message(class: &str, qualifier: &str, function: &str, correlation_id: &str) -> String {
    format!(
        concat!(
            r#"<?xml version="1.0" encoding="UTF-8"?>"#,
            r#"<GovTalkMessage xmlns="http://www.govtalk.gov.uk/CM/envelope">"#,
            "<EnvelopeVersion>2.0</EnvelopeVersion><Header><MessageDetails>",
            "<Class>{class}</Class><Qualifier>{qualifier}</Qualifier><Function>{function}</Function>",
            "<TransactionID></TransactionID><CorrelationID>{corr}</CorrelationID>",
            "<Transformation>XML</Transformation></MessageDetails>",
            "<SenderDetails></SenderDetails></Header>",
            "<GovTalkDetails><Keys></Keys></GovTalkDetails><Body></Body></GovTalkMessage>"
        ),
        class = class,
        qualifier = qualifier,
        function = function,
        corr = correlation_id,
    )
}

pub struct ProgressEvent {
    pub state: &'static str,
    pub detail: String,
}

/// One message of a submission conversation, as HMRC's recognition pack asks
/// for a sample of each (plan 1.2). `kind` is the protocol's own name:
/// submission_request, submission_acknowledgement, submission_poll,
/// submission_response, delete_request, delete_response, or error_response.
/// The request carries the sender ID but never the password; responses are
/// scrubbed of sender details.
pub struct Exchange {
    pub kind: &'static str,
    pub xml: String,
}

/// Run the full submit → poll → delete cycle. `on_progress` receives state
/// transitions for the UI's explicit state machine (§3.8).
pub async fn submit_cycle(
    client: &reqwest::Client,
    submission_xml: &str,
    sender_id: &str,
    password: &str,
    message_class: &str,
    on_progress: impl FnMut(ProgressEvent),
) -> Result<SubmissionOutcome, String> {
    submit_cycle_recorded(client, submission_xml, sender_id, password, message_class, on_progress, |_| {}).await
}

/// `submit_cycle`, also handing every message sent and received to
/// `on_message` — the recognition run's record of the conversation.
pub async fn submit_cycle_recorded(
    client: &reqwest::Client,
    submission_xml: &str,
    sender_id: &str,
    password: &str,
    message_class: &str,
    mut on_progress: impl FnMut(ProgressEvent),
    mut on_message: impl FnMut(Exchange),
) -> Result<SubmissionOutcome, String> {
    let shown = inject_credentials(submission_xml, sender_id, "")?;
    on_message(Exchange {
        kind: "submission_request",
        xml: String::from_utf8_lossy(&shown).into_owned(),
    });
    drop(shown);
    let body = inject_credentials(submission_xml, sender_id, password)?;

    on_progress(ProgressEvent { state: "submitting", detail: ENDPOINT.into() });
    let resp = client
        .post(ENDPOINT)
        .header("Content-Type", "text/xml")
        .body(body.to_vec())
        .send()
        .await
        .map_err(|e| format!("could not reach HMRC: {e}"))?;
    drop(body);
    let mut xml = resp.text().await.map_err(|e| e.to_string())?;

    let mut parsed = parse_response(&xml);
    let mut polls = 0u32;
    loop {
        on_message(Exchange {
            kind: match parsed.qualifier.as_str() {
                "acknowledgement" => "submission_acknowledgement",
                "response" => "submission_response",
                _ => "error_response",
            },
            xml: scrub_sender_details(&xml),
        });
        match parsed.qualifier.as_str() {
            "acknowledgement" => {
                on_progress(ProgressEvent {
                    state: "acknowledged",
                    detail: parsed.correlation_id.clone(),
                });
                if polls > 240 {
                    return Err("gave up polling after 240 attempts".into());
                }
                polls += 1;
                tokio::time::sleep(Duration::from_secs_f64(
                    parsed.poll_interval_secs.clamp(1.0, 60.0),
                ))
                .await;
                let endpoint = parsed.response_endpoint.as_deref().unwrap_or(ENDPOINT);
                // Only ever poll HMRC's own origin, whatever the response
                // says — the real engine redirects polling to /poll, so pin
                // scheme+host rather than the full submission path.
                let origin = ENDPOINT.rsplit_once('/').map_or(ENDPOINT, |(o, _)| o);
                if endpoint != origin && !endpoint.starts_with(&format!("{origin}/")) {
                    return Err(format!("unexpected poll endpoint: {endpoint}"));
                }
                let poll = control_message(message_class, "poll", "submit", &parsed.correlation_id);
                on_message(Exchange { kind: "submission_poll", xml: poll.clone() });
                let r = client
                    .post(endpoint)
                    .header("Content-Type", "text/xml")
                    .body(poll)
                    .send()
                    .await
                    .map_err(|e| format!("poll failed: {e}"))?;
                xml = r.text().await.map_err(|e| e.to_string())?;
                parsed = parse_response(&xml);
            }
            "response" => {
                on_progress(ProgressEvent { state: "accepted", detail: String::new() });
                let corr = parsed.correlation_id.clone();
                delete_submission(client, message_class, &corr, &mut on_message).await;
                return Ok(SubmissionOutcome::Accepted {
                    correlation_id: corr,
                    response_xml: scrub_sender_details(&xml),
                });
            }
            "error" => {
                let business = parsed
                    .errors
                    .iter()
                    .any(|e| e.kind.eq_ignore_ascii_case("business"));
                let scrubbed = scrub_sender_details(&xml);
                if business || !parsed.correlation_id.is_empty() {
                    on_progress(ProgressEvent { state: "rejected", detail: String::new() });
                    let corr = parsed.correlation_id.clone();
                    if !corr.is_empty() {
                        delete_submission(client, message_class, &corr, &mut on_message).await;
                    }
                    return Ok(SubmissionOutcome::Rejected {
                        correlation_id: corr,
                        errors: parsed.errors,
                        response_xml: scrubbed,
                    });
                }
                on_progress(ProgressEvent { state: "gateway-error", detail: String::new() });
                return Ok(SubmissionOutcome::GatewayError {
                    errors: parsed.errors,
                    response_xml: scrubbed,
                });
            }
            other => {
                return Err(format!("unexpected response qualifier: {other:?}"));
            }
        }
    }
}

async fn delete_submission(
    client: &reqwest::Client,
    class: &str,
    correlation_id: &str,
    on_message: &mut impl FnMut(Exchange),
) {
    // Best effort: closing the transaction is a courtesy; failure is harmless.
    let msg = control_message(class, "request", "delete", correlation_id);
    on_message(Exchange { kind: "delete_request", xml: msg.clone() });
    let Ok(resp) = client
        .post(ENDPOINT)
        .header("Content-Type", "text/xml")
        .body(msg)
        .send()
        .await
    else {
        return;
    };
    if let Ok(xml) = resp.text().await {
        on_message(Exchange { kind: "delete_response", xml: scrub_sender_details(&xml) });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SUB: &str = concat!(
        r#"<?xml version="1.0" encoding="UTF-8"?>"#,
        r#"<GovTalkMessage xmlns="http://www.govtalk.gov.uk/CM/envelope"><EnvelopeVersion>2.0</EnvelopeVersion>"#,
        "<Header><MessageDetails><Class>HMRC-CT-CT600-TIL</Class></MessageDetails>",
        "<SenderDetails><IDAuthentication><SenderID></SenderID>",
        "<Authentication><Method>clear</Method><Role>principal</Role><Value></Value></Authentication>",
        "</IDAuthentication></SenderDetails></Header><GovTalkDetails></GovTalkDetails>",
        "<Body><x>unchanged &amp; intact</x></Body></GovTalkMessage>"
    );

    #[test]
    fn injects_and_escapes_credentials() {
        let out = inject_credentials(SUB, "user<&>", "pa\"ss&word").unwrap();
        let s = String::from_utf8(out.to_vec()).unwrap();
        assert!(s.contains("<SenderID>user&lt;&amp;&gt;</SenderID>"));
        assert!(s.contains("<Value>pa&quot;ss&amp;word</Value>"));
        // Body untouched — IRmark stays valid.
        assert!(s.contains("<x>unchanged &amp; intact</x>"));
    }

    #[test]
    fn refuses_xml_without_placeholders() {
        assert!(inject_credentials("<GovTalkMessage></GovTalkMessage>", "a", "b").is_err());
    }

    #[test]
    fn scrubs_sender_details() {
        let injected = inject_credentials(SUB, "user1", "secretpw").unwrap();
        let s = String::from_utf8(injected.to_vec()).unwrap();
        let scrubbed = scrub_sender_details(&s);
        assert!(!scrubbed.contains("secretpw"));
        assert!(!scrubbed.contains("user1"));
        assert!(scrubbed.contains("<SenderDetails></SenderDetails>"));
        assert!(scrubbed.contains("unchanged"));
    }

    #[test]
    fn parses_error_response() {
        let xml = r#"<GovTalkMessage xmlns="http://www.govtalk.gov.uk/CM/envelope">
          <Header><MessageDetails><Qualifier>error</Qualifier>
          <CorrelationID>ABC123</CorrelationID></MessageDetails></Header>
          <GovTalkDetails><GovTalkErrors><Error>
            <RaisedBy>Dept</RaisedBy><Number>3001</Number><Type>business</Type>
            <Text>Box 155 must equal computations</Text>
            <Location>/IRenvelope/CompanyTaxReturn</Location>
          </Error></GovTalkErrors></GovTalkDetails></GovTalkMessage>"#;
        let p = parse_response(xml);
        assert_eq!(p.qualifier, "error");
        assert_eq!(p.correlation_id, "ABC123");
        assert_eq!(p.errors.len(), 1);
        assert_eq!(p.errors[0].number, "3001");
        assert_eq!(p.errors[0].kind, "business");
        assert_eq!(
            p.errors[0].location.as_deref(),
            Some("/IRenvelope/CompanyTaxReturn")
        );
    }

    #[test]
    #[cfg(not(any(feature = "tpvs", feature = "mock")))]
    fn endpoint_is_hmrc() {
        assert!(ENDPOINT.starts_with("https://"));
        assert!(ENDPOINT.contains("transaction-engine"));
        assert!(ENDPOINT.ends_with("tax.service.gov.uk/submission"));
    }
}
