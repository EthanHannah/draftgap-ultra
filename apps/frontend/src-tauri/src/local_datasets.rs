//! Downloading and storing user-generated datasets.
//!
//! The webview cannot read Lolalytics across origins, so the TypeScript
//! scraper fetches through `dataset_http_get`, which only reaches the hosts
//! the scraper needs. Finished datasets are saved under the app data folder:
//! `datasets/<tier>/{current-patch.json,30-days.json,meta.json}`.

use reqwest::{redirect::Policy, Client};
use serde::Serialize;
use std::{path::PathBuf, sync::Arc, time::Duration};
use tauri::{ipc::Request, AppHandle, Manager};
use tokio::sync::Semaphore;

const ALLOWED_HOSTS: [&str; 3] = [
    "lolalytics.com",
    "a1.lolalytics.com",
    "ddragon.leagueoflegends.com",
];
const DATASET_FILES: [&str; 3] = ["current-patch.json", "30-days.json", "meta.json"];
const MAX_CONCURRENT_REQUESTS: usize = 16;

pub struct DatasetHttpClient {
    client: Client,
    permits: Arc<Semaphore>,
}

impl DatasetHttpClient {
    pub fn new() -> Result<Self, reqwest::Error> {
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .redirect(Policy::custom(|attempt| {
                if attempt.previous().len() >= 5 {
                    attempt.error("too many redirects")
                } else if allowed_url(attempt.url()) {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .user_agent("DraftGap (desktop dataset download)")
            .gzip(true)
            .build()?;
        Ok(Self {
            client,
            permits: Arc::new(Semaphore::new(MAX_CONCURRENT_REQUESTS)),
        })
    }
}

fn allowed_url(url: &tauri::Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .is_some_and(|host| ALLOWED_HOSTS.contains(&host))
}

#[derive(Serialize)]
pub struct HttpResponse {
    status: u16,
    body: String,
}

#[tauri::command]
pub async fn dataset_http_get(
    client: tauri::State<'_, DatasetHttpClient>,
    url: String,
) -> Result<HttpResponse, String> {
    let url = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
    if !allowed_url(&url) {
        return Err(format!("Host not allowed: {url}"));
    }
    let _permit = client.permits.acquire().await.map_err(|e| e.to_string())?;
    let res = client
        .client
        .get(url)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(|e| e.to_string())?;
    Ok(HttpResponse { status, body })
}

fn valid_tier(tier: &str) -> Result<&str, String> {
    if tier.is_empty()
        || tier.len() > 32
        || !tier
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
    {
        return Err("Invalid dataset tier".into());
    }
    Ok(tier)
}

fn valid_file(file: &str) -> Result<&str, String> {
    if DATASET_FILES.contains(&file) {
        Ok(file)
    } else {
        Err("Invalid dataset file".into())
    }
}

fn datasets_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("datasets"))
}

fn staging_dir(app: &AppHandle, tier: &str) -> Result<PathBuf, String> {
    Ok(datasets_dir(app)?.join(format!(".staging-{}", valid_tier(tier)?)))
}

fn tier_dir(app: &AppHandle, tier: &str) -> Result<PathBuf, String> {
    Ok(datasets_dir(app)?.join(valid_tier(tier)?))
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str, String> {
    request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| format!("Missing {name} header"))
}

/// Clears the staging folder for a tier before a new download is written.
#[tauri::command]
pub async fn begin_local_dataset(app: AppHandle, tier: String) -> Result<(), String> {
    let dir = staging_dir(&app, &tier)?;
    if dir.exists() {
        tokio::fs::remove_dir_all(&dir)
            .await
            .map_err(|e| e.to_string())?;
    }
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| e.to_string())
}

/// Writes one file of a download in progress. The raw body is the file;
/// `x-tier` and `x-file` headers say where it goes.
#[tauri::command]
pub async fn write_local_dataset_file(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let tier = header(&request, "x-tier")?;
    let file = valid_file(header(&request, "x-file")?)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw file contents".into());
    };
    let dir = staging_dir(&app, tier)?;
    tokio::fs::write(dir.join(file), bytes)
        .await
        .map_err(|e| e.to_string())
}

/// Replaces the saved dataset for a tier with the staged download, so a
/// failed or cancelled download never leaves a partial dataset behind.
#[tauri::command]
pub async fn commit_local_dataset(app: AppHandle, tier: String) -> Result<(), String> {
    let staging = staging_dir(&app, &tier)?;
    for file in DATASET_FILES {
        if !staging.join(file).exists() {
            return Err(format!("Download is missing {file}"));
        }
    }
    let target = tier_dir(&app, &tier)?;
    if target.exists() {
        tokio::fs::remove_dir_all(&target)
            .await
            .map_err(|e| e.to_string())?;
    }
    tokio::fs::rename(&staging, &target)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn discard_local_dataset_download(app: AppHandle, tier: String) -> Result<(), String> {
    let dir = staging_dir(&app, &tier)?;
    if dir.exists() {
        tokio::fs::remove_dir_all(&dir)
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn read_local_dataset_file(
    app: AppHandle,
    tier: String,
    file: String,
) -> Result<tauri::ipc::Response, String> {
    let path = tier_dir(&app, &tier)?.join(valid_file(&file)?);
    let bytes = tokio::fs::read(path).await.map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Returns the parsed `meta.json` of every saved dataset.
#[tauri::command]
pub async fn list_local_datasets(app: AppHandle) -> Result<Vec<serde_json::Value>, String> {
    let dir = datasets_dir(&app)?;
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut entries = tokio::fs::read_dir(&dir).await.map_err(|e| e.to_string())?;
    let mut metas = vec![];
    while let Some(entry) = entries.next_entry().await.map_err(|e| e.to_string())? {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if valid_tier(name).is_err() {
            continue;
        }
        let Ok(meta) = tokio::fs::read(entry.path().join("meta.json")).await else {
            continue;
        };
        if let Ok(meta) = serde_json::from_slice(&meta) {
            metas.push(meta);
        }
    }
    Ok(metas)
}

#[tauri::command]
pub async fn delete_local_dataset(app: AppHandle, tier: String) -> Result<(), String> {
    let dir = tier_dir(&app, &tier)?;
    if dir.exists() {
        tokio::fs::remove_dir_all(&dir)
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
