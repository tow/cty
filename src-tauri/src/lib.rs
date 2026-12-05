pub mod ch;
pub mod govtalk;
pub mod reports;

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

/// A submission HMRC still holds for these credentials, and its outcome if
/// HMRC has finished with it (None: still processing).
#[derive(serde::Serialize)]
struct Recovered {
    correlation_id: String,
    timestamp: String,
    outcome: Option<SubmissionOutcome>,
}

/// Ask HMRC (data_request) for submissions whose answer CTY never saw — the
/// app closed or the connection dropped while HMRC was processing — and
/// fetch each finished one's outcome. Credentials as for `submit_return`.
#[tauri::command]
async fn recover_submissions(
    sender_id: String,
    password: String,
    message_class: String,
) -> Result<Vec<Recovered>, String> {
    let password = zeroize::Zeroizing::new(password);
    let client = reqwest::Client::builder()
        .user_agent("CTY")
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let found = govtalk::recover_submissions(&client, &sender_id, &password, &message_class).await?;
    Ok(found
        .into_iter()
        .map(|(record, outcome)| Recovered {
            correlation_id: record.correlation_id,
            timestamp: record.timestamp,
            outcome,
        })
        .collect())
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

/// Where a tip goes, fixed at compile time (`CTY_TIP_URL`). Absent
/// in developer builds and forks that set none: the app then asks for nothing.
const TIP_URL: Option<&str> = option_env!("CTY_TIP_URL");

/// The tip page, so the UI can offer the ask only when there is one.
#[tauri::command]
fn tip_url() -> Option<String> {
    TIP_URL.filter(|url| url.starts_with("https://")).map(str::to_string)
}

/// How long to wait for the system opener to report before assuming the
/// browser opened (some `xdg-open` fallbacks stay running with the browser).
const OPENER_REPORT_WAIT: std::time::Duration = std::time::Duration::from_secs(10);

/// Open the compile-time tip page in the user's browser. The webview
/// names no URL: it cannot use this to open anything else. An opener that
/// fails, or exits non-zero, is an error, so the UI shows the address instead.
#[tauri::command]
async fn open_tip_page() -> Result<(), String> {
    let url = tip_url().ok_or("No tip page in this build")?;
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
    cmd.arg(&url);
    tauri::async_runtime::spawn_blocking(move || run_opener(cmd, OPENER_REPORT_WAIT))
        .await
        .map_err(|e| e.to_string())?
}

/// Show a saved folder in Finder or Explorer. It reveals the folder (selects
/// it in its parent) rather than opening it, so a path that is an app bundle
/// is shown, never launched. Only an existing directory is accepted.
#[tauri::command]
async fn show_folder(path: String) -> Result<(), String> {
    let dir = std::path::PathBuf::from(&path);
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("That folder is no longer there".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        cmd.arg("-R").arg(&dir);
        tauri::async_runtime::spawn_blocking(move || run_opener(cmd, OPENER_REPORT_WAIT))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(target_os = "windows")]
    {
        // Explorer exits non-zero even when it opens, so only a failure to start counts.
        let mut select = std::ffi::OsString::from("/select,");
        select.push(dir.as_os_str());
        std::process::Command::new("explorer").arg(select).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let mut cmd = std::process::Command::new("xdg-open");
        cmd.arg(dir.parent().unwrap_or(&dir));
        tauri::async_runtime::spawn_blocking(move || run_opener(cmd, OPENER_REPORT_WAIT))
            .await
            .map_err(|e| e.to_string())?
    }
}

/// Run the system opener. It is always waited on, however long it runs, so
/// it never lingers as a defunct process; its exit status decides the result
/// if it comes within `wait`, and an opener still running after that is
/// taken to have opened the page.
fn run_opener(mut cmd: std::process::Command, wait: std::time::Duration) -> Result<(), String> {
    use std::sync::mpsc::RecvTimeoutError;
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(child.wait());
    });
    match rx.recv_timeout(wait) {
        Ok(Ok(status)) if status.success() => Ok(()),
        Ok(Ok(status)) => Err(format!("The browser opener failed ({status})")),
        Ok(Err(e)) => Err(e.to_string()),
        Err(RecvTimeoutError::Timeout) => Ok(()),
        Err(RecvTimeoutError::Disconnected) => Err("The browser opener could not be waited on".to_string()),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::run_opener;
    use std::process::Command;
    use std::time::{Duration, Instant};

    fn sh(script: &str) -> Command {
        let mut c = Command::new("sh");
        c.args(["-c", script]);
        c
    }

    #[test]
    fn an_opener_that_exits_cleanly_succeeds() {
        assert_eq!(run_opener(sh("exit 0"), Duration::from_secs(5)), Ok(()));
    }

    #[test]
    fn an_opener_that_exits_non_zero_fails() {
        assert!(run_opener(sh("exit 3"), Duration::from_secs(5)).is_err());
    }

    #[test]
    fn an_opener_that_cannot_start_fails() {
        assert!(run_opener(Command::new("/nonexistent/cty-opener"), Duration::from_secs(5)).is_err());
    }

    #[test]
    fn an_opener_still_running_after_the_wait_is_taken_as_opened() {
        let start = Instant::now();
        assert_eq!(run_opener(sh("sleep 3"), Duration::from_millis(200)), Ok(()));
        assert!(start.elapsed() < Duration::from_secs(2));
    }
}

/// A newer CTY, as the signed update manifest on datamediate.com describes it.
#[derive(serde::Serialize)]
struct UpdateInfo {
    version: String,
    notes: Option<String>,
}

/// Builds that never offer an update: developer builds, and the TPVS and
/// mock builds, which must not be replaced by a release talking to HMRC live.
const UPDATES_OFF: bool = cfg!(any(debug_assertions, feature = "tpvs", feature = "mock"));

/// Whether a newer CTY exists. The manifest's address and the key that must
/// have signed the update are compiled in (`tauri.conf.json`); the webview
/// can only ask. Any failure (offline, manifest missing) is reported, and
/// the UI says nothing.
#[tauri::command]
async fn update_available(app: tauri::AppHandle) -> Result<Option<UpdateInfo>, String> {
    use tauri_plugin_updater::UpdaterExt;
    if UPDATES_OFF {
        return Ok(None);
    }
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| UpdateInfo { version: u.version, notes: u.body }))
}

/// Download the update, verify its signature, install it and restart. On
/// Windows the installer runs in update mode, without the reinstall page
/// whose uninstaller can delete the app data.
#[tauri::command]
async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    if UPDATES_OFF {
        return Err("This build does not update itself".into());
    }
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("No update is available")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            submit_return,
            recover_submissions,
            endpoint_info,
            companies_house_page,
            companies_house_officers,
            tip_url,
            show_folder,
            reports::error_reports_enabled,
            reports::send_error_report,
            open_tip_page,
            update_available,
            install_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running application");
}
