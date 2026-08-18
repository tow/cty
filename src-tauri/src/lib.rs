pub mod ch;
pub mod govtalk;

use govtalk::{submit_cycle, SubmissionOutcome};
use tauri::Emitter;

/// Submit a prepared return. Credentials arrive over local IPC, live in this
/// call frame only, and are zeroized inside the transport module.
#[tauri::command]
async fn submit_return(
    app: tauri::AppHandle,
    submission_xml: String,
    sender_id: String,
    password: String,
    message_class: String,
) -> Result<SubmissionOutcome, String> {
    let client = reqwest::Client::builder()
        .user_agent("CTY")
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    submit_cycle(
        &client,
        &submission_xml,
        &sender_id,
        &password,
        &message_class,
        |ev| {
            let _ = app.emit("submission-progress", (ev.state, ev.detail));
        },
    )
    .await
}

/// Which endpoint this build talks to — shown loudly in the UI.
#[tauri::command]
fn endpoint_info() -> (String, bool) {
    (govtalk::ENDPOINT.to_string(), cfg!(any(feature = "tpvs", feature = "mock")))
}

/// User-initiated advisory lookup of the public Companies House page.
#[tauri::command]
async fn companies_house_page(crn: String) -> Result<ch::ChPage, String> {
    let client = reqwest::Client::builder()
        .user_agent("CTY")
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    ch::fetch_company_page(&client, &crn).await
}

/// The public officers list, for the director-name advisory check.
#[tauri::command]
async fn companies_house_officers(crn: String) -> Result<ch::ChPage, String> {
    let client = reqwest::Client::builder()
        .user_agent("CTY")
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    ch::fetch_officers_page(&client, &crn).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            submit_return,
            endpoint_info,
            companies_house_page,
            companies_house_officers
        ])
        .run(tauri::generate_context!())
        .expect("error while running application");
}
