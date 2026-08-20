//! End-to-end submission against HMRC's developer test service (TPVS) —
//! test ladder rung 5 (plan §3.9). Needs a fixture carrying your real
//! vendor ID and SDST's test credentials in the environment:
//!
//!   set -a; source .env.local; set +a       (repo root)
//!   npx tsx scripts/gen-tpvs-fixture.ts
//!   cd src-tauri && TPVS_PASSWORD=<an SDST test password> \
//!     cargo test --features tpvs --test tpvs_e2e -- --ignored --nocapture
//!
//! TPVS takes the normal HMRC-CT-CT600 class with GatewayTest=1 (the TIL
//! class is for the dress rehearsal against the live engine, plan §4).

#![cfg(feature = "tpvs")]

use cty_lib::govtalk::{self, SubmissionOutcome};

#[tokio::test(flavor = "current_thread")]
#[ignore = "talks to HMRC's test service; needs fixture + credentials"]
async fn full_cycle_against_tpvs() {
    let xml = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../dev/tpvs-fixture.xml"),
    )
    .expect("run scripts/gen-tpvs-fixture.ts first");
    let sender = std::env::var("TPVS_SENDER_ID").unwrap_or_else(|_| "CTUser100".into());
    let password = std::env::var("TPVS_PASSWORD").expect("set TPVS_PASSWORD (SDST test password)");

    let client = reqwest::Client::new();
    let outcome = govtalk::submit_cycle(
        &client,
        &xml,
        &sender,
        &password,
        "HMRC-CT-CT600",
        |ev| println!("state: {} {}", ev.state, ev.detail),
    )
    .await
    .expect("cycle failed");

    match outcome {
        SubmissionOutcome::Accepted { correlation_id, response_xml } => {
            assert!(!correlation_id.is_empty());
            println!("ACCEPTED {correlation_id}\n{response_xml}");
        }
        SubmissionOutcome::Rejected { correlation_id, errors, response_xml } => {
            panic!("REJECTED {correlation_id}: {errors:#?}\n{response_xml}");
        }
        other => panic!("expected acceptance, got {other:?}"),
    }
}
