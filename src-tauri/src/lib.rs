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

/// The public filing history, for the type of the last accounts filed.
#[tauri::command]
async fn companies_house_filing_history(crn: String) -> Result<ch::ChPage, String> {
    let client = reqwest::Client::builder()
        .user_agent("CTY")
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    ch::fetch_filing_history_page(&client, &crn).await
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
    open_in_browser(url).await
}

/// HMRC's guidance pages the form and Help link to (D36), by the name the
/// webview asks for them by. `src/ui/guidance.ts` holds the same addresses
/// to show when the browser can't be opened; a test holds the two together.
const GUIDANCE_PAGES: &[(&str, &str)] = &[
    ("addCorporationTax", "https://www.gov.uk/limited-company-formation/add-corporation-tax-services-to-business-tax-account"),
    ("businessTaxAccount", "https://www.gov.uk/guidance/sign-in-to-your-hmrc-business-tax-account"),
    ("costs", "https://www.gov.uk/hmrc-internal-manuals/business-income-manual/bim37000"),
    ("entertaining", "https://www.gov.uk/hmrc-internal-manuals/business-income-manual/bim45000"),
    ("equipment", "https://www.gov.uk/capital-allowances/what-you-can-claim-on"),
    ("cars", "https://www.gov.uk/capital-allowances/business-cars"),
    ("loans", "https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm61505"),
];

/// The address of a guidance page, if `page` names one.
fn guidance_url(page: &str) -> Option<&'static str> {
    GUIDANCE_PAGES.iter().find(|(name, _)| *name == page).map(|(_, url)| *url)
}

/// Open one of HMRC's guidance pages in the user's browser. The webview
/// names the page, never an address: a name not in `GUIDANCE_PAGES` opens
/// nothing.
#[tauri::command]
async fn open_guidance_page(page: String) -> Result<(), String> {
    let url = guidance_url(&page).ok_or("No such guidance page")?;
    open_in_browser(url.to_string()).await
}

/// The updates list's signup, on CTY's website (D39). Fixed here, with
/// nothing about the install in it: CTY never takes or sends an email address.
const UPDATES_URL: &str = "https://www.datamediate.com/cty/#updates";

/// Open the updates signup in the user's browser. As with the tip page, the
/// webview names no URL.
#[tauri::command]
async fn open_updates_page() -> Result<(), String> {
    open_in_browser(UPDATES_URL.to_string()).await
}

/// Hand an address held by this core to the system's opener.
async fn open_in_browser(url: String) -> Result<(), String> {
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
        use std::os::windows::process::CommandExt;
        // Explorer exits non-zero even when it opens, so only a failure to start counts.
        std::process::Command::new("explorer").raw_arg(explorer_select(&path)).spawn().map(|_| ()).map_err(|e| e.to_string())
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

/// What asks Explorer to select a folder, word for word. Given anything else
/// it opens Documents and says nothing: the path takes backslashes only, and
/// the quotes go round the path alone, where Rust would put them round it all.
/// No name on Windows has a quote in it, so one in the path is dropped: it
/// could only end the path early and ask Explorer for something else.
#[cfg(any(target_os = "windows", test))]
fn explorer_select(path: &str) -> String {
    // A drive's root already ends in a backslash.
    format!("/select,\"{}\"", path.replace('"', "").replace("\\/", "\\").replace('/', "\\"))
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
    #[test]
    fn the_updates_page_is_fixed_and_carries_nothing_about_the_install() {
        assert_eq!(super::UPDATES_URL, "https://www.datamediate.com/cty/#updates");
        assert!(!super::UPDATES_URL.contains('?'));
    }

    #[test]
    fn the_update_question_says_what_is_new_and_that_the_return_is_kept() {
        let q = super::update_question("1.0.0", "0.5.4", Some(" Files a club's return. "));
        assert_eq!(q, "CTY 1.0.0 is available. You have 0.5.4.\n\nWhat's new: Files a club's return.\n\nYour return in progress is kept.");
        assert!(!super::update_question("1.0.0", "0.5.4", Some("  ")).contains("What's new"));
    }

    #[test]
    fn a_guidance_page_is_opened_by_name_and_only_on_gov_uk() {
        assert_eq!(super::guidance_url("cars"), Some("https://www.gov.uk/capital-allowances/business-cars"));
        assert_eq!(super::guidance_url("https://example.com"), None);
        assert!(super::GUIDANCE_PAGES.iter().all(|(_, url)| url.starts_with("https://www.gov.uk/")));
    }

    #[test]
    fn explorer_is_asked_for_the_folder_in_the_one_form_it_follows() {
        let asked = |path| super::explorer_select(path);
        // The page puts its new folder after a forward slash, whatever was picked.
        assert_eq!(asked(r"D:\CTY/A & B Ltd — CT600, period (draft)"), r#"/select,"D:\CTY\A & B Ltd — CT600, period (draft)""#);
        assert_eq!(asked(r"D:\/A Ltd — CT600"), r#"/select,"D:\A Ltd — CT600""#);
        // Windows takes this for C:\Windows. The rest must not reach Explorer as a request of its own.
        assert_eq!(asked(r#"C:\a" C:\b.exe\..\..\Windows"#).matches('"').count(), 2);
        assert_eq!(asked(r"\\server\share/A Ltd — CT600"), r#"/select,"\\server\share\A Ltd — CT600""#);
    }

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

/// Builds that never offer an update: developer builds, and the TPVS and
/// mock builds, which must not be replaced by a release talking to HMRC live.
const UPDATES_OFF: bool = cfg!(any(debug_assertions, feature = "tpvs", feature = "mock"));

/// How long the opening waits for the update manifest before it opens CTY
/// anyway: offline, or a slow network, never keeps the owner out.
const UPDATE_CHECK_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(6);

/// The question asked when a newer CTY exists, before the window opens.
fn update_question(version: &str, current: &str, notes: Option<&str>) -> String {
    let mut text = format!("CTY {version} is available. You have {current}.");
    if let Some(notes) = notes.map(str::trim).filter(|n| !n.is_empty()) {
        text.push_str(&format!("\n\nWhat's new: {notes}"));
    }
    text.push_str("\n\nYour return in progress is kept.");
    text
}

/// Before the window opens, ask whether to install a newer CTY. The
/// manifest's address and the key that must have signed the update are
/// compiled in (`tauri.conf.json`). Update downloads, installs and restarts;
/// Skip, no update, or any failure to check opens CTY as it is.
async fn offer_update_then_open(app: tauri::AppHandle) {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    use tauri_plugin_updater::UpdaterExt;
    let found = if UPDATES_OFF {
        None
    } else {
        match app.updater_builder().timeout(UPDATE_CHECK_TIMEOUT).build() {
            Ok(updater) => updater.check().await.ok().flatten(),
            Err(_) => None,
        }
    };
    if let Some(update) = found {
        let question = update_question(&update.version, &update.current_version, update.body.as_deref());
        let asker = app.clone();
        let install = tauri::async_runtime::spawn_blocking(move || {
            asker
                .dialog()
                .message(question)
                .title("A new version of CTY")
                .buttons(MessageDialogButtons::OkCancelCustom("Update".into(), "Skip".into()))
                .blocking_show()
        })
        .await
        .unwrap_or(false);
        if install {
            // The window opens on an "Updating" screen, so the owner sees the
            // download rather than an empty desktop.
            show_window(&app);
            let version = update.version.clone();
            let _ = app.emit("update-progress", UpdateProgress { version: version.clone(), percent: None });
            let progress = app.clone();
            let mut downloaded: u64 = 0;
            let mut shown: Option<u8> = None;
            let result = update
                .download_and_install(
                    move |chunk, total| {
                        downloaded += chunk as u64;
                        let percent = total.filter(|t| *t > 0).map(|t| (downloaded * 100 / t).min(100) as u8);
                        if percent != shown {
                            shown = percent;
                            let _ = progress.emit("update-progress", UpdateProgress { version: version.clone(), percent });
                        }
                    },
                    || {},
                )
                .await;
            match result {
                Ok(()) => app.restart(),
                Err(e) => {
                    let _ = app.emit("update-progress", Option::<UpdateProgress>::None);
                    let teller = app.clone();
                    let _ = tauri::async_runtime::spawn_blocking(move || {
                        teller
                            .dialog()
                            .message(format!(
                                "The update could not be installed: {e}\n\nDownload it from datamediate.com/cty instead. CTY opens as it is."
                            ))
                            .kind(MessageDialogKind::Warning)
                            .blocking_show()
                    })
                    .await;
                }
            }
        }
    }
    show_window(&app);
}

/// Show the main window and bring CTY to the front. On macOS a restart after
/// an update runs the new binary directly, which leaves it behind other apps
/// until something activates it; focusing the window does.
fn show_window(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// How far the update download has got, for the "Updating" screen.
#[derive(Clone, serde::Serialize)]
struct UpdateProgress {
    version: String,
    percent: Option<u8>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            tauri::async_runtime::spawn(offer_update_then_open(app.handle().clone()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            submit_return,
            recover_submissions,
            endpoint_info,
            companies_house_page,
            companies_house_officers,
            companies_house_filing_history,
            tip_url,
            show_folder,
            reports::error_reports_enabled,
            reports::send_error_report,
            reports::track,
            open_tip_page,
            open_guidance_page,
            open_updates_page
        ])
        .run(tauri::generate_context!())
        .expect("error while running application");
}
