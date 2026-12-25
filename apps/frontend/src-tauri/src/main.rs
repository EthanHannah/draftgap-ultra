#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

use reqwest::{Client, Method};
use serde::Serialize;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::async_runtime::Mutex;
mod builds;
mod local_datasets;
mod lolalytics;
mod riot;

struct AppState {
    lcu_data: Mutex<Option<LcuData>>,
    client: Client,
}

#[derive(Serialize, Debug)]
struct LcuData {
    port: u16,
    password: String,
    username: String,
}

fn get_league_lcu_data() -> Result<LcuData, String> {
    #[cfg(not(target_os = "windows"))]
    let output = std::process::Command::new("sh")
        .arg("-lc")
        .arg("ps axww -o args | grep -F 'LeagueClientUx ' | grep -v grep | head -n 1")
        .output()
        .map_err(|_| "Could not run command")?;

    #[cfg(target_os = "windows")]
    let output = {
        match std::process::Command::new("powershell")
            .arg("/C")
            .arg("Get-CimInstance -Query \"SELECT * from Win32_Process WHERE name LIKE 'LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine")
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .output()
        {
            Ok(output) => Ok(output),
            Err(_) => {
                std::process::Command::new("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell")
                    .arg("/C")
                    .arg("Get-CimInstance -Query \"SELECT * from Win32_Process WHERE name LIKE 'LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine")
                    .creation_flags(0x08000000) // CREATE_NO_WINDOW
                    .output()
            }
        }
    }
    .map_err(|e| "Could not run command:".to_owned() + &e.to_string())?;

    let output_str = String::from_utf8_lossy(&output.stdout);

    let port_regex = "--app-port=([0-9]+)";
    let password_regex = "--remoting-auth-token=([a-zA-Z0-9_-]+)";

    let port: u16 = regex::Regex::new(port_regex)
        .expect("Could not create port regex")
        .captures(&output_str)
        .ok_or_else(|| {
            "Could not find process, powershell output: \"".to_owned() + &output_str + "\""
        })?
        .get(1)
        .ok_or_else(|| "Could not find port")?
        .as_str()
        .parse()
        .map_err(|_| "Could not parse port")?;

    let password = regex::Regex::new(password_regex)
        .expect("Could not create password regex")
        .captures(&output_str)
        .ok_or_else(|| "Could not find password")?
        .get(1)
        .ok_or_else(|| "Could not find password")?
        .as_str()
        .to_owned();

    Ok(LcuData {
        port,
        password,
        username: "riot".to_owned(),
    })
}

async fn get_lcu_response(
    state: &tauri::State<'_, AppState>,
    path: &str,
) -> Result<serde_json::Value, String> {
    send_lcu_request(state, Method::GET, path, None).await
}

async fn send_lcu_request(
    state: &tauri::State<'_, AppState>,
    method: Method,
    path: &str,
    body: Option<Value>,
) -> Result<serde_json::Value, String> {
    let is_read = method == Method::GET;
    let mut lcu_data_mutex = state.lcu_data.lock().await;

    if lcu_data_mutex.is_none() {
        let new_lcu_data =
            get_league_lcu_data().map_err(|e| "Could not get lcu data: ".to_owned() + &e)?;
        *lcu_data_mutex = Some(new_lcu_data);
    }
    let lcu_data = lcu_data_mutex.as_ref().unwrap();

    // Without a limit, one stuck answer would freeze the draft on screen.
    let mut request = state
        .client
        .request(
            method,
            format!("https://127.0.0.1:{}/{}", lcu_data.port, path),
        )
        .basic_auth(&lcu_data.username, Some(&lcu_data.password))
        .timeout(Duration::from_secs(5));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let res = request.send().await;

    let res = match res {
        Ok(res) => res,
        Err(e) => {
            *lcu_data_mutex = None;
            return Err("Could not get response: ".to_owned() + &e.to_string());
        }
    };

    let status = res.status();
    let body = res
        .text()
        .await
        .map_err(|e| format!("Could not read response body: {e}"))?;

    // 404: endpoint not found
    // 403: champ-select endpoints can be forbidden when not currently in champion select
    let is_champ_select_endpoint = path.starts_with("lol-champ-select/");

    // Only reads treat those as "nothing there"; a refused write is an error.
    if is_read
        && (status == reqwest::StatusCode::NOT_FOUND
            || (is_champ_select_endpoint && status == reqwest::StatusCode::FORBIDDEN))
    {
        return Ok(serde_json::Value::Null);
    }

    if status == reqwest::StatusCode::UNAUTHORIZED {
        *lcu_data_mutex = None;
        return Err("Unauthorized".to_owned());
    }

    if !status.is_success() {
        return Err(format!("LCU returned {status}: {body}"));
    }

    // Writes answer with an empty body.
    if !is_read {
        return Ok(Value::Null);
    }

    let json = serde_json::from_str(&body).map_err(|e| {
        format!(
            "Could not parse json: {e}; body={}",
            body.chars().take(300).collect::<String>()
        )
    })?;

    Ok(json)
}

/// Timers in the page are slowed down, to once a minute at worst, while the
/// window is covered by the League client.
#[tauri::command]
async fn wait(ms: u64) {
    tokio::time::sleep(Duration::from_millis(ms.min(10_000))).await;
}

#[tauri::command]
async fn get_champ_select_session(
    state: tauri::State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    get_lcu_response(&state, "lol-champ-select/v1/session").await
}

#[tauri::command]
async fn get_current_summoner(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-summoner/v1/current-summoner").await
}

#[tauri::command]
async fn get_grid_champions(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-champ-select/v1/all-grid-champions").await
}

#[tauri::command]
async fn get_pickable_champion_ids(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-champ-select/v1/pickable-champion-ids").await
}

#[tauri::command]
async fn get_bannable_champion_ids(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-champ-select/v1/bannable-champion-ids").await
}

/// Changes the summoner spells on D and F.
#[tauri::command]
async fn set_summoner_spells(
    state: tauri::State<'_, AppState>,
    spell1_id: u32,
    spell2_id: u32,
) -> Result<(), String> {
    let path = "lol-champ-select/v1/session/my-selection";
    let spells = json!({ "spell1Id": spell1_id, "spell2Id": spell2_id });
    send_lcu_request(&state, Method::PATCH, path, Some(spells)).await?;
    Ok(())
}

/// Selects the champion for the given pick or ban and completes it.
#[tauri::command]
async fn complete_action(
    state: tauri::State<'_, AppState>,
    action_id: u32,
    champion_id: u32,
    action_type: String,
) -> Result<(), String> {
    // In one request: League can accept a separate one to complete the action
    // and still leave the champion only selected.
    let path = format!("lol-champ-select/v1/session/actions/{action_id}");
    let action = json!({ "championId": champion_id, "completed": true, "type": action_type });
    send_lcu_request(&state, Method::PATCH, &path, Some(action)).await?;
    Ok(())
}

#[tauri::command]
async fn get_rune_pages(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    get_lcu_response(&state, "lol-perks/v1/pages").await
}

#[tauri::command]
async fn create_rune_page(state: tauri::State<'_, AppState>, page: Value) -> Result<(), String> {
    send_lcu_request(&state, Method::POST, "lol-perks/v1/pages", Some(page)).await?;
    Ok(())
}

#[tauri::command]
async fn update_rune_page(
    state: tauri::State<'_, AppState>,
    page_id: u64,
    page: Value,
) -> Result<(), String> {
    let path = format!("lol-perks/v1/pages/{page_id}");
    send_lcu_request(&state, Method::PUT, &path, Some(page)).await?;
    Ok(())
}

#[tauri::command]
async fn delete_rune_page(state: tauri::State<'_, AppState>, page_id: u64) -> Result<(), String> {
    let path = format!("lol-perks/v1/pages/{page_id}");
    send_lcu_request(&state, Method::DELETE, &path, None).await?;
    Ok(())
}

#[tauri::command]
async fn get_item_sets(
    state: tauri::State<'_, AppState>,
    summoner_id: u64,
) -> Result<Value, String> {
    let path = format!("lol-item-sets/v1/item-sets/{summoner_id}/sets");
    get_lcu_response(&state, &path).await
}

/// Replaces every item set of the summoner, so `item_sets` must be complete.
#[tauri::command]
async fn replace_item_sets(
    state: tauri::State<'_, AppState>,
    summoner_id: u64,
    item_sets: Value,
) -> Result<(), String> {
    let path = format!("lol-item-sets/v1/item-sets/{summoner_id}/sets");
    send_lcu_request(&state, Method::PUT, &path, Some(item_sets)).await?;
    Ok(())
}

fn main() {
    let client = Client::builder()
        .danger_accept_invalid_certs(true)
        .build()
        .expect("Could not build client");

    let state = AppState {
        lcu_data: Mutex::new(None),
        client,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .manage(builds::BuildClient::new().expect("Could not build Lolalytics client"))
        .manage(
            local_datasets::DatasetHttpClient::new()
                .expect("Could not build dataset download client"),
        )
        .manage(riot::RiotHttpClient::new().expect("Could not build Riot API client"))
        .invoke_handler(tauri::generate_handler![
            wait,
            get_champ_select_session,
            get_current_summoner,
            get_grid_champions,
            get_pickable_champion_ids,
            get_bannable_champion_ids,
            set_summoner_spells,
            complete_action,
            get_rune_pages,
            create_rune_page,
            update_rune_page,
            delete_rune_page,
            get_item_sets,
            replace_item_sets,
            builds::fetch_lolalytics_build,
            builds::fetch_lolalytics_item_sets,
            lolalytics::update_lolalytics_view,
            lolalytics::close_lolalytics_view,
            local_datasets::dataset_http_get,
            local_datasets::begin_local_dataset,
            local_datasets::write_local_dataset_file,
            local_datasets::commit_local_dataset,
            local_datasets::discard_local_dataset_download,
            local_datasets::read_local_dataset_file,
            local_datasets::list_local_datasets,
            local_datasets::delete_local_dataset,
            riot::riot_set_key,
            riot::riot_has_key,
            riot::riot_delete_key,
            riot::riot_get
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
