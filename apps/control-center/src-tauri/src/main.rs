#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bridge;
mod logs;
mod scheduler;
mod state;
mod store;

use std::sync::atomic::Ordering;
use std::sync::Arc;

use serde_json::json;
use tauri::{Manager, State};

use crate::logs::LogHub;
use crate::state::AppState;

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Only allow http(s) URLs for external browser opening; reject anything that
/// could be interpreted as a shell argument or a non-web scheme.
fn sanitize_external_url(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Some("https://egy.almavisa-visa.it/".to_string());
    }
    if trimmed.len() > 2048 || trimmed.contains(['&', '|', '>', '<', '^', ';', '\n', '\r', '`', '"']) {
        return None;
    }
    let parsed = url::Url::parse(trimmed).ok()?;
    match parsed.scheme() {
        "http" | "https" => Some(parsed.to_string()),
        _ => None,
    }
}

/// Resolve a bound installation for an operator action on a profile.
async fn bound_installation(state: &Arc<AppState>, profile_id: &str) -> Result<String, String> {
    let profile = state
        .profiles
        .list()
        .into_iter()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| format!("profile {profile_id} not found"))?;
    if profile.installation_id.is_empty() {
        return Err("profile is not bound to an extension".into());
    }
    Ok(profile.installation_id)
}

#[tauri::command]
async fn get_profiles(state: State<'_, Arc<AppState>>) -> Result<Vec<store::Profile>, String> {
    let connected: std::collections::HashSet<String> =
        bridge::connected_installations(&state.bridge_ctx).await.into_iter().collect();
    let mut profiles = state.profiles.list();
    for p in profiles.iter_mut() {
        p.connected = !p.installation_id.is_empty() && connected.contains(&p.installation_id);
    }
    Ok(profiles)
}

/// Live view: every connected installation and which profile is bound to it.
#[tauri::command]
async fn get_installations(
    state: State<'_, Arc<AppState>>,
) -> Result<serde_json::Value, String> {
    let installations = bridge::connected_installations(&state.bridge_ctx).await;
    let mut out = Vec::new();
    for iid in installations {
        let bound = state
            .profiles
            .by_installation(&iid)
            .map(|p| p.id)
            .unwrap_or_default();
        out.push(json!({
            "installationId": iid,
            "shortId": iid.get(0..8).unwrap_or(&iid),
            "boundProfileId": bound
        }));
    }
    Ok(json!(out))
}

/// Explicit deterministic binding: account (profile) <-> extension installation.
#[tauri::command]
fn bind_profile(state: State<'_, Arc<AppState>>, id: String, installation_id: String) -> bool {
    let ok = state.profiles.bind(&id, &installation_id);
    if ok {
        state.logs.push(
            "info",
            &format!("bound profile {id} to installation {}", installation_id.get(0..8).unwrap_or(&installation_id)),
        );
        state.emit_to_ui("aura:event", json!({ "kind": "profile_bound", "profileId": id }));
    }
    ok
}

#[tauri::command]
fn unbind_profile(state: State<'_, Arc<AppState>>, id: String) -> bool {
    let ok = state.profiles.unbind(&id);
    if ok {
        state.logs.push("info", &format!("unbound profile {id}"));
        state.emit_to_ui("aura:event", json!({ "kind": "profile_unbound", "profileId": id }));
    }
    ok
}

#[tauri::command]
async fn add_profile(
    state: State<'_, Arc<AppState>>,
    label: String,
    center: String,
    visa_type: String,
) -> Result<store::Profile, String> {
    let installations = bridge::connected_installations(&state.bridge_ctx).await;
    let installation_id = installations.first().cloned().unwrap_or_default();
    let profile = state
        .profiles
        .add(label, center, visa_type, installation_id);
    state.logs.push("info", &format!("profile added: {}", profile.label));
    Ok(profile)
}

#[tauri::command]
fn remove_profile(state: State<'_, Arc<AppState>>, id: String) -> bool {
    let removed = state.profiles.remove(&id);
    if removed {
        state.logs.push("info", &format!("profile removed: {id}"));
    }
    removed
}

#[tauri::command]
fn set_scheduler(
    state: State<'_, Arc<AppState>>,
    id: String,
    enabled: bool,
    interval_seconds: u64,
    max_per_minute: u32,
) -> bool {
    let clamped_interval = interval_seconds.max(30);
    let clamped_max = max_per_minute.clamp(1, 10);
    let updated = state.profiles.update(&id, |p| {
        p.enabled = enabled;
        p.interval_seconds = clamped_interval;
        p.max_per_minute = clamped_max;
    });
    if updated {
        state.logs.push(
            "info",
            &format!(
                "scheduler for {id}: enabled={enabled} interval={clamped_interval}s max={clamped_max}/min"
            ),
        );
    }
    updated
}

#[tauri::command]
fn global_stop(state: State<'_, Arc<AppState>>, stop: bool) {
    state.safety.emergency_stop.store(stop, Ordering::SeqCst);
    state.scheduler.running.store(!stop, Ordering::SeqCst);
    state.logs.push(
        if stop { "error" } else { "info" },
        if stop {
            "EMERGENCY STOP engaged"
        } else {
            "automation re-enabled"
        },
    );
}

#[tauri::command]
async fn get_global_state(state: State<'_, Arc<AppState>>) -> Result<serde_json::Value, String> {
    let installations = bridge::connected_installations(&state.bridge_ctx).await;
    Ok(json!({
        "emergencyStop": state.safety.emergency_stop.load(Ordering::SeqCst),
        "connectedInstallations": installations,
        "checksLastMinute": state.scheduler.global_checks_last_minute(),
        "bridgePort": state.bridge_handle.port,
    }))
}

#[tauri::command]
fn get_logs(state: State<'_, Arc<AppState>>) -> Vec<logs::LogEntry> {
    state.logs.snapshot(200)
}

#[tauri::command]
async fn submit_pairing_code(state: State<'_, Arc<AppState>>, code: String) -> Result<bool, String> {
    let code_upper = code.trim().to_uppercase();
    if code_upper.len() < 4 {
        return Ok(false);
    }
    state
        .bridge_ctx
        .external_codes
        .lock()
        .await
        .push((code_upper.clone(), now_ms() + 10 * 60_000));
    state.logs.push("info", "pairing code registered from desktop");
    Ok(true)
}

#[tauri::command]
fn focus_browser(state: State<'_, Arc<AppState>>, url: String) -> Result<bool, String> {
    let target = sanitize_external_url(&url).ok_or_else(|| "rejected unsafe URL".to_string())?;
    state.logs.push("info", &format!("focusing browser: {target}"));
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", &target])
            .spawn();
        return Ok(true);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = std::process::Command::new("xdg-open").arg(&target).spawn();
        return Ok(true);
    }
}

/* ---- operator actions (Phase 1 MVP: single account) ---- */

/// فحص الجاهزية: full preflight report from the bound extension.
#[tauri::command]
async fn preflight_profile(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<serde_json::Value, String> {
    let iid = bound_installation(&state, &id).await?;
    state.logs.push("info", &format!("operator: preflight for {id}"));
    let response = bridge::send_command_with_response(&state.bridge_ctx, &iid, "preflight", json!({}), 20_000).await?;
    let payload = response["payload"].clone();
    if payload["ok"].as_bool() != Some(true) {
        return Err(payload["error"]["message"].as_str().unwrap_or("preflight failed").to_string());
    }
    Ok(payload["result"]["report"].clone())
}

/// تجهيز: prefill non-sensitive booking parameters (visaType/center).
#[tauri::command]
async fn prepare_profile(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<serde_json::Value, String> {
    let iid = bound_installation(&state, &id).await?;
    let profile = state.profiles.list().into_iter().find(|p| p.id == id).ok_or("profile not found")?;
    let payload = json!({ "visaType": profile.visa_type, "center": profile.center });
    state.logs.push("info", &format!("operator: prepare for {id}"));
    let response = bridge::send_command_with_response(&state.bridge_ctx, &iid, "prepare", payload, 20_000).await?;
    let p = response["payload"].clone();
    if p["ok"].as_bool() != Some(true) {
        return Err(p["error"]["message"].as_str().unwrap_or("prepare failed").to_string());
    }
    Ok(p["result"].clone())
}

/// فحص مرة واحدة: single availability check on the bound extension.
#[tauri::command]
async fn check_once_profile(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<serde_json::Value, String> {
    let iid = bound_installation(&state, &id).await?;
    let attempt_id = bridge::random_hex(16);
    state.logs.push("info", &format!("operator: check_once for {id} (attempt {attempt_id})"));
    let response = bridge::send_command_with_response(
        &state.bridge_ctx,
        &iid,
        "check_once",
        json!({ "attemptId": attempt_id }),
        60_000,
    )
    .await?;
    let payload = response["payload"].clone();
    if payload["ok"].as_bool() != Some(true) {
        return Err(payload["error"]["message"].as_str().unwrap_or("check failed").to_string());
    }
    Ok(payload["result"].clone())
}

/// إيقاف: stop automation for the account.
#[tauri::command]
async fn stop_profile(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<bool, String> {
    let iid = bound_installation(&state, &id).await?;
    state.logs.push("info", &format!("operator: stop for {id}"));
    bridge::send_command_with_response(&state.bridge_ctx, &iid, "stop", json!({}), 10_000).await?;
    Ok(true)
}

/// فتح الحساب: focus the extension's browser tab on the account.
#[tauri::command]
async fn focus_account(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<bool, String> {
    let iid = bound_installation(&state, &id).await?;
    state.logs.push("info", &format!("operator: focus for {id}"));
    bridge::send_command_with_response(&state.bridge_ctx, &iid, "focus_page", json!({}), 10_000).await?;
    Ok(true)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let app_handle = app.handle().clone();
            let state = tauri::async_runtime::block_on(async {
                AppState::spawn(app_handle).await.map_err(|e| {
                    eprintln!("AURA control center failed to start: {e}");
                    e
                })
            })?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_profiles,
            add_profile,
            remove_profile,
            set_scheduler,
            global_stop,
            get_global_state,
            get_logs,
            submit_pairing_code,
            focus_browser,
            get_installations,
            bind_profile,
            unbind_profile,
            preflight_profile,
            prepare_profile,
            check_once_profile,
            stop_profile,
            focus_account
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[allow(dead_code)]
fn _unused_hub() -> LogHub {
    LogHub::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_external_url_accepts_http_and_https() {
        assert!(sanitize_external_url("https://egy.almavisa-visa.it/").is_some());
        assert!(sanitize_external_url("http://127.0.0.1:4100/").is_some());
        assert!(sanitize_external_url("https://example.com/a?b=1").is_some());
    }

    #[test]
    fn sanitize_external_url_empty_uses_default_target() {
        assert_eq!(
            sanitize_external_url("").unwrap(),
            "https://egy.almavisa-visa.it/"
        );
    }

    #[test]
    fn sanitize_external_url_rejects_non_web_schemes() {
        assert!(sanitize_external_url("file:///C:/Windows/System32/calc.exe").is_none());
        assert!(sanitize_external_url("javascript:alert(1)").is_none());
        assert!(sanitize_external_url("cmd.exe").is_none());
    }

    #[test]
    fn sanitize_external_url_rejects_shell_metacharacters() {
        assert!(sanitize_external_url("https://x/ & calc").is_none());
        assert!(sanitize_external_url("https://x/;calc").is_none());
        assert!(sanitize_external_url("https://x/`whoami`").is_none());
        assert!(sanitize_external_url("https://x/\"quote\"").is_none());
    }
}