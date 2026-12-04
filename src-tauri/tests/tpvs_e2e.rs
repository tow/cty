//! End-to-end submissions against HMRC's developer test service (TPVS) —
//! test ladder rung 7 (plan §3.9). Submits every generated fixture (one per
//! supported filing feature) and needs your real vendor ID and SDST's test
//! credentials in the environment:
//!
//!   set -a; source .env.local; set +a       (repo root)
//!   npx tsx scripts/gen-tpvs-fixture.ts
//!   cd src-tauri && TPVS_PASSWORD=<an SDST test password> \
//!     cargo test --features tpvs --test tpvs_e2e -- --ignored --nocapture
//!
//! `TPVS_FIXTURE=<substring>` submits only the matching fixtures — enough
//! when what is under test is the credential, not the return (SDST's five
//! test passwords, plan 1.2).
//!
//! TPVS takes the normal HMRC-CT-CT600 class with GatewayTest=1 (the TIL
//! class is for the dress rehearsal against the live engine, plan §4).

#![cfg(feature = "tpvs")]

use cty_lib::govtalk::{self, SubmissionOutcome};

#[tokio::test(flavor = "current_thread")]
#[ignore = "talks to HMRC's test service; needs fixtures + credentials"]
async fn every_fixture_is_accepted_by_tpvs() {
    let dev = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../dev");
    let only = std::env::var("TPVS_FIXTURE").unwrap_or_default();
    let mut fixtures: Vec<_> = std::fs::read_dir(&dev)
        .expect("dev/ exists")
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| {
                    name.starts_with("tpvs-fixture") && name.ends_with(".xml") && name.contains(&only)
                })
        })
        .collect();
    fixtures.sort();
    assert!(!fixtures.is_empty(), "run scripts/gen-tpvs-fixture.ts first");

    let sender = std::env::var("TPVS_SENDER_ID").unwrap_or_else(|_| "CTUser100".into());
    let password = std::env::var("TPVS_PASSWORD").expect("set TPVS_PASSWORD (SDST test password)");
    let client = reqwest::Client::new();

    let mut failures = Vec::new();
    for fixture in &fixtures {
        let name = fixture.file_name().unwrap().to_string_lossy().into_owned();
        let xml = std::fs::read_to_string(fixture).expect("readable fixture");
        let outcome = govtalk::submit_cycle(&client, &xml, &sender, &password, "HMRC-CT-CT600", |ev| {
            println!("  {name}: {} {}", ev.state, ev.detail)
        })
        .await;
        match outcome {
            Ok(SubmissionOutcome::Accepted { correlation_id, .. }) => {
                println!("ACCEPTED {name} ({correlation_id})");
            }
            Ok(SubmissionOutcome::Rejected { correlation_id, errors, response_xml }) => {
                println!("REJECTED {name} ({correlation_id}): {errors:#?}\n{response_xml}");
                failures.push(name);
            }
            Ok(other) => {
                println!("GATEWAY ERROR {name}: {other:?}");
                failures.push(name);
            }
            Err(error) => {
                println!("CYCLE FAILED {name}: {error}");
                failures.push(name);
            }
        }
    }
    assert!(failures.is_empty(), "not accepted by TPVS: {failures:?}");
}

/// HMRC's CT Recognition scenarios (plan 1.2): submits each
/// `dev/recognition/*-generated.xml` from `scripts/gen-recognition.ts` and
/// writes every message of the conversation beside it, named as SDST's
/// instructions name them — the files that are emailed to SDST. A repeated
/// message (several polls) keeps the last.
///
///   set -a; source .env.local; set +a       (repo root; holds TPVS_PASSWORD)
///   cd src-tauri && cargo test --features tpvs --test tpvs_e2e recognition -- --ignored --nocapture
#[tokio::test(flavor = "current_thread")]
#[ignore = "talks to HMRC's test service; needs recognition fixtures + credentials"]
async fn recognition_scenarios_are_accepted_by_tpvs() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../dev/recognition");
    let mut requests: Vec<_> = std::fs::read_dir(&dir)
        .expect("run scripts/gen-recognition.ts first")
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|path| path.to_string_lossy().ends_with("-generated.xml"))
        .collect();
    requests.sort();
    assert!(!requests.is_empty(), "run scripts/gen-recognition.ts first");

    let sender = std::env::var("TPVS_SENDER_ID").unwrap_or_else(|_| "CTUser100".into());
    let password = std::env::var("TPVS_PASSWORD").expect("set TPVS_PASSWORD (SDST test password)");
    let client = reqwest::Client::new();

    let mut failures = Vec::new();
    for request in &requests {
        let file = request.file_name().unwrap().to_string_lossy().into_owned();
        let scenario = file.trim_end_matches("-generated.xml").to_owned();
        let xml = std::fs::read_to_string(request).expect("readable request");
        let mut messages: Vec<(&'static str, String)> = Vec::new();
        let outcome = govtalk::submit_cycle_recorded(
            &client,
            &xml,
            &sender,
            &password,
            "HMRC-CT-CT600",
            |ev| println!("  {scenario}: {} {}", ev.state, ev.detail),
            |m| messages.push((m.kind, m.xml)),
        )
        .await;
        for (kind, body) in &messages {
            std::fs::write(dir.join(format!("{scenario}-{kind}.xml")), body).expect("write message");
        }
        match outcome {
            Ok(SubmissionOutcome::Accepted { correlation_id, .. }) => {
                println!("ACCEPTED {scenario} ({correlation_id})");
            }
            other => {
                println!("NOT ACCEPTED {scenario}: {other:?}");
                failures.push(scenario);
            }
        }
    }
    // data_request: the Gateway's list of what it holds for this sender.
    let mut messages: Vec<(&'static str, String)> = Vec::new();
    let listed = govtalk::list_submissions_recorded(&client, &sender, &password, "HMRC-CT-CT600", |m| {
        messages.push((m.kind, m.xml))
    })
    .await;
    for (kind, body) in &messages {
        std::fs::write(dir.join(format!("{kind}.xml")), body).expect("write message");
    }
    match listed {
        Ok(records) => println!("LISTED {} submission(s): {records:#?}", records.len()),
        Err(error) => {
            println!("DATA REQUEST FAILED: {error}");
            failures.push("data_request".into());
        }
    }
    assert!(failures.is_empty(), "not accepted by TPVS: {failures:?}");
}
