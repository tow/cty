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

/// Where a donation goes, fixed at compile time (`CTY_DONATION_URL`). Absent
/// in developer builds and forks that set none: the app then asks for nothing.
const DONATION_URL: Option<&str> = option_env!("CTY_DONATION_URL");

/// The donation page, so the UI can offer the ask only when there is one.
#[tauri::command]
fn donation_url() -> Option<String> {
    DONATION_URL.filter(|url| url.starts_with("https://")).map(str::to_string)
}

/// Open the compile-time donation page in the user's browser. The webview
/// names no URL: it cannot use this to open anything else.
#[tauri::command]
fn open_donation_page() -> Result<(), String> {
    let url = donation_url().ok_or("No donation page in this build")?;
    #[cfg(target_os = "macos")]
    let mut cmd = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let mut cmd = std::process::Command::new("xdg-open");
    cmd.arg(&url).spawn().map(|_| ()).map_err(|e| e.to_string())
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
            companies_house_officers,
            donation_url,
            open_donation_page
        ])
        .run(tauri::generate_context!())
        .expect("error while running application");
}
