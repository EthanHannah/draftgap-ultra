//! Reads the user's own ranked results from the Riot API.
//!
//! The API key is saved in the app data folder and stays on this side: the
//! webview can save, check for or delete it, but never read it back. It is
//! only ever sent to Riot's own API hosts.

use reqwest::{
    header::{HeaderValue, RETRY_AFTER},
    redirect::Policy,
    Client,
};
use serde::Serialize;
use std::{io::ErrorKind, path::PathBuf, time::Duration};
use tauri::{AppHandle, Manager, Url};

const CLUSTERS: [&str; 4] = ["americas", "asia", "europe", "sea"];
const CLUSTER_PATHS: [&[&str]; 2] = [
    &["riot", "account", "v1", "accounts", "by-riot-id"],
    &["lol", "match", "v5", "matches"],
];
const SERVERS: [&str; 17] = [
    "br1", "eun1", "euw1", "jp1", "kr", "la1", "la2", "me1", "na1", "oc1", "ph2", "ru", "sg2",
    "th2", "tr1", "tw2", "vn2",
];
const SERVER_PATHS: [&[&str]; 1] = [&[
    "lol",
    "champion-mastery",
    "v4",
    "champion-masteries",
    "by-puuid",
]];

pub struct RiotHttpClient(Client);

impl RiotHttpClient {
    pub fn new() -> Result<Self, reqwest::Error> {
        Ok(Self(
            Client::builder()
                .timeout(Duration::from_secs(30))
                // The key must never follow a redirect to another host.
                .redirect(Policy::none())
                .gzip(true)
                .build()?,
        ))
    }
}

fn key_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("riot-api-key"))
}

fn valid_key(key: &str) -> Result<&str, String> {
    let key = key.trim();
    let valid = key.len() <= 64
        && key.strip_prefix("RGAPI-").is_some_and(|rest| {
            !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        });
    if valid {
        Ok(key)
    } else {
        Err("A Riot API key starts with RGAPI-".into())
    }
}

fn riot_url(host: &str, segments: &[String], query: &[(String, String)]) -> Result<Url, String> {
    let paths: &[&[&str]] = if CLUSTERS.contains(&host) {
        &CLUSTER_PATHS
    } else if SERVERS.contains(&host) {
        &SERVER_PATHS
    } else {
        return Err("Unknown Riot region".into());
    };
    let allowed = paths.iter().any(|prefix| {
        segments.len() > prefix.len() && prefix.iter().zip(segments).all(|(a, b)| a == b)
    });
    if !allowed
        || segments
            .iter()
            .any(|s| s.is_empty() || s == "." || s == "..")
    {
        return Err("Riot API path not allowed".into());
    }
    let mut url =
        Url::parse(&format!("https://{host}.api.riotgames.com")).map_err(|e| e.to_string())?;
    url.path_segments_mut()
        .map_err(|_| "Invalid Riot API url")?
        .clear()
        .extend(segments);
    if !query.is_empty() {
        url.query_pairs_mut().extend_pairs(query);
    }
    Ok(url)
}

#[tauri::command]
pub async fn riot_set_key(app: AppHandle, key: String) -> Result<(), String> {
    let key = valid_key(&key)?.to_owned();
    let path = key_path(&app)?;
    if let Some(dir) = path.parent() {
        tokio::fs::create_dir_all(dir)
            .await
            .map_err(|e| e.to_string())?;
    }
    // Start from a new file, so it is never readable by other users.
    riot_delete_key(app).await?;
    let mut options = tokio::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut file = options.open(&path).await.map_err(|e| e.to_string())?;
    tokio::io::AsyncWriteExt::write_all(&mut file, key.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    tokio::io::AsyncWriteExt::flush(&mut file)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn riot_has_key(app: AppHandle) -> Result<bool, String> {
    Ok(key_path(&app)?.exists())
}

#[tauri::command]
pub async fn riot_delete_key(app: AppHandle) -> Result<(), String> {
    match tokio::fs::remove_file(key_path(&app)?).await {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RiotResponse {
    status: u16,
    body: String,
    /// Seconds to wait before the next request, when rate limited.
    retry_after: Option<u64>,
}

#[tauri::command]
pub async fn riot_get(
    app: AppHandle,
    client: tauri::State<'_, RiotHttpClient>,
    host: String,
    segments: Vec<String>,
    query: Vec<(String, String)>,
) -> Result<RiotResponse, String> {
    let url = riot_url(&host, &segments, &query)?;
    let key = tokio::fs::read_to_string(key_path(&app)?)
        .await
        .map_err(|_| "No Riot API key is saved")?;
    let mut token = HeaderValue::from_str(valid_key(&key)?).map_err(|e| e.to_string())?;
    token.set_sensitive(true);
    let res = client
        .0
        .get(url)
        .header("X-Riot-Token", token)
        .send()
        .await
        .map_err(|e| e.without_url().to_string())?;
    let status = res.status().as_u16();
    let retry_after = res
        .headers()
        .get(RETRY_AFTER)
        .and_then(|value| value.to_str().ok()?.parse().ok());
    let body = res.text().await.map_err(|e| e.without_url().to_string())?;
    Ok(RiotResponse {
        status,
        body,
        retry_after,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segments(path: &[&str]) -> Vec<String> {
        path.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn encodes_riot_ids_and_queries() {
        let url = riot_url(
            "europe",
            &segments(&[
                "riot",
                "account",
                "v1",
                "accounts",
                "by-riot-id",
                "A b/ç?",
                "EUW",
            ]),
            &[],
        )
        .unwrap();
        assert_eq!(
            url.as_str(),
            "https://europe.api.riotgames.com/riot/account/v1/accounts/by-riot-id/A%20b%2F%C3%A7%3F/EUW"
        );
        let url = riot_url(
            "sea",
            &segments(&["lol", "match", "v5", "matches", "by-puuid", "p", "ids"]),
            &[("queue".into(), "420".into())],
        )
        .unwrap();
        assert!(url.as_str().ends_with("/by-puuid/p/ids?queue=420"));
    }

    #[test]
    fn only_reaches_riot_match_and_account_paths() {
        let path = segments(&["lol", "match", "v5", "matches", "NA1_1"]);
        assert!(riot_url("evil.com/", &path, &[]).is_err());
        assert!(riot_url("na1", &path, &[]).is_err());
        let mastery = segments(&[
            "lol",
            "champion-mastery",
            "v4",
            "champion-masteries",
            "by-puuid",
            "p",
        ]);
        assert!(riot_url("na1", &mastery, &[]).is_ok());
        assert!(riot_url("americas", &mastery, &[]).is_err());
        assert!(riot_url(
            "americas",
            &segments(&["lol", "summoner", "v4", "x", "y"]),
            &[]
        )
        .is_err());
        assert!(riot_url(
            "americas",
            &segments(&["lol", "match", "v5", "matches", "..", "x"]),
            &[]
        )
        .is_err());
    }

    #[test]
    fn validates_keys() {
        assert_eq!(valid_key(" RGAPI-ab12-cd \n").unwrap(), "RGAPI-ab12-cd");
        assert!(valid_key("ab12").is_err());
        assert!(valid_key("RGAPI-").is_err());
        assert!(valid_key("RGAPI-a\r\nX: y").is_err());
    }
}
