//! Optional, user-initiated Companies House check (advisory only).
//!
//! Fetches the company's *public web pages* — the same ones a browser shows:
//! the company page, its officers and its filing history —
//! so no API key or credential of any kind is involved. The host is a
//! compile-time constant, the only data sent is the registration number in
//! the URL path, and the response is parsed in the UI layer and never
//! influences what is filed.

const CH_WEB: &str = "https://find-and-update.company-information.service.gov.uk";
const MAX_BODY: usize = 2 * 1024 * 1024;

#[derive(serde::Serialize)]
pub struct ChPage {
    pub status: u16,
    pub body: String,
}

pub async fn fetch_company_page(client: &reqwest::Client, crn: &str) -> Result<ChPage, String> {
    fetch_page(client, crn, "").await
}

/// The public officers list for the company (same host, same pattern).
pub async fn fetch_officers_page(client: &reqwest::Client, crn: &str) -> Result<ChPage, String> {
    fetch_page(client, crn, "/officers").await
}

/// The public filing history for the company (same host, same pattern):
/// the type of the last accounts filed is read from it (D35).
pub async fn fetch_filing_history_page(client: &reqwest::Client, crn: &str) -> Result<ChPage, String> {
    fetch_page(client, crn, "/filing-history").await
}

async fn fetch_page(client: &reqwest::Client, crn: &str, path: &str) -> Result<ChPage, String> {
    // Same shape the CT600 accepts; anything else never leaves the machine.
    let valid = crn.len() == 8
        && (crn.bytes().all(|b| b.is_ascii_digit())
            || (crn.as_bytes()[..2].iter().all(u8::is_ascii_uppercase)
                && crn.as_bytes()[2..].iter().all(u8::is_ascii_digit)));
    if !valid {
        return Err("not a valid company registration number".into());
    }
    let resp = client
        .get(format!("{CH_WEB}/company/{crn}{path}"))
        .send()
        .await
        .map_err(|e| format!("Companies House is not reachable: {e}"))?;
    let status = resp.status().as_u16();
    let body = resp.text().await.map_err(|e| e.to_string())?;
    let body = if body.len() > MAX_BODY { body[..MAX_BODY].to_string() } else { body };
    Ok(ChPage { status, body })
}
