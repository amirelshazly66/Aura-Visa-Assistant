use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

use crate::bridge::{self, BridgeCtx, BridgeHandle};
use crate::logs::LogHub;
use crate::scheduler::{self, Scheduler};
use crate::store::ProfileStore;

pub struct Safety {
    pub emergency_stop: AtomicBool,
}

/// Parsed, validated fields of a `state_changed` event payload.
///
/// The extension sends the full AccountStatus object under `payload.status`
/// plus an optional sanitized PageDetection under `payload.detection`:
///
/// ```json
/// { "status": { "...": "...", "workflowState": "READY_FOR_AVAILABILITY", ... },
///   "detection": { "route": "availability", "explanation": { "reason": "..." } } }
/// ```
///
/// Legacy top-level fields (`state`, `humanGate`, `label`) are accepted as
/// fallbacks for older producers.
#[derive(Debug, Clone, PartialEq)]
pub struct ParsedStatus {
    pub state: String,
    pub human_gate: String,
    pub label: String,
    pub center: String,
    pub visa_type: String,
    pub login_state: String,
    pub updated_at: String,
    pub route: String,
    pub detection_reason: String,
    pub availability_status: String,
}

pub fn parse_state_changed(payload: &Value) -> ParsedStatus {
    let status = payload.get("status");
    let str_field = |path: &[&str], fallback: &[&str], default: &str| -> String {
        for keys in [path, fallback] {
            let mut cur = payload;
            let mut ok = true;
            for k in keys {
                match cur.get(*k) {
                    Some(v) => cur = v,
                    None => {
                        ok = false;
                        break;
                    }
                }
            }
            if ok {
                if let Some(s) = cur.as_str() {
                    if !s.is_empty() {
                        return s.to_string();
                    }
                }
            }
        }
        default.to_string()
    };

    let state = if let Some(s) = status.and_then(|v| v.get("workflowState")).and_then(|v| v.as_str()) {
        s.to_string()
    } else {
        str_field(&["state"], &[], "UNKNOWN_PAGE")
    };
    let human_gate = if let Some(g) = status.and_then(|v| v.get("humanGate")).and_then(|v| v.as_str()) {
        g.to_string()
    } else {
        str_field(&["humanGate"], &[], "none")
    };
    let label = if let Some(l) = status.and_then(|v| v.get("label")).and_then(|v| v.as_str()) {
        l.to_string()
    } else {
        str_field(&["label"], &[], "")
    };
    let center = status
        .and_then(|v| v.get("center"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let visa_type = status
        .and_then(|v| v.get("visaType"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let login_state = status
        .and_then(|v| v.get("loginState"))
        .and_then(|v| v.as_str())
        .unwrap_or("unknown")
        .to_string();
    let updated_at = status
        .and_then(|v| v.get("updatedAt"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let availability_status = status
        .and_then(|v| v.get("lastResult"))
        .and_then(|v| v.get("status"))
        .and_then(|v| v.as_str())
        .unwrap_or("none")
        .to_string();
    let route = payload
        .get("detection")
        .and_then(|v| v.get("route"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let detection_reason = payload
        .get("detection")
        .and_then(|v| v.get("explanation"))
        .and_then(|v| v.get("reason"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    ParsedStatus {
        state,
        human_gate,
        label,
        center,
        visa_type,
        login_state,
        updated_at,
        route,
        detection_reason,
        availability_status,
    }
}

pub struct ParsedAvailability {
    pub status: String,
    pub center: String,
    pub visa_type: String,
    pub report_count: usize,
}

pub fn parse_availability_result(payload: &Value) -> ParsedAvailability {
    let result = payload.get("result");
    let status = result
        .and_then(|v| v.get("status"))
        .and_then(|v| v.as_str())
        .unwrap_or("error")
        .to_string();
    let report_count = result
        .and_then(|v| v.get("reports"))
        .and_then(|v| v.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    ParsedAvailability {
        status,
        center: payload.get("center").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        visa_type: payload
            .get("visaType")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        report_count,
    }
}

/// Root application state (Rust side of the Control Center).
pub struct AppState {
    pub bridge_handle: BridgeHandle,
    pub bridge_ctx: Arc<BridgeCtx>,
    pub profiles: ProfileStore,
    pub scheduler: Scheduler,
    pub safety: Safety,
    pub logs: Arc<LogHub>,
    pub app: Mutex<Option<AppHandle>>,
}

impl AppState {
    pub async fn spawn(app: AppHandle) -> Result<Arc<Self>, String> {
        let logs = Arc::new(LogHub::new());
        let dev_mode = cfg!(debug_assertions)
            || std::env::var("AURA_DEV_AUTO_PAIR").map_or(false, |v| v == "1");
        let allowed_ids: Vec<String> = std::env::var("AURA_ALLOWED_EXTENSION_IDS")
            .map(|v| v.split(',').map(|s| s.trim().to_string()).collect())
            .unwrap_or_default();

        let bridge_handle = bridge::start_bridge(dev_mode, dev_mode, allowed_ids, logs.clone()).await?;
        let bridge_ctx = Arc::clone(&bridge_handle.ctx);

        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("app data dir: {e}"))?;
        std::fs::create_dir_all(&data_dir).map_err(|e| format!("data dir: {e}"))?;
        let profiles = ProfileStore::new(data_dir.join("profiles.json"));

        let state = Arc::new(Self {
            bridge_handle,
            bridge_ctx,
            profiles,
            scheduler: Scheduler::new(),
            safety: Safety {
                emergency_stop: AtomicBool::new(false),
            },
            logs,
            app: Mutex::new(Some(app)),
        });

        let state_for_events = Arc::clone(&state);
        let callback: Arc<dyn Fn(&str, Value) + Send + Sync> = Arc::new(move |iid, env| {
            let state = Arc::clone(&state_for_events);
            let iid = iid.to_string();
            tauri::async_runtime::spawn(async move {
                state.on_extension_event(&iid, env).await;
            });
        });
        *state.bridge_ctx.on_event.lock().await = Some(callback);

        let state_for_disconnects = Arc::clone(&state);
        let disconnect: Arc<dyn Fn(&str) + Send + Sync> =
            Arc::new(move |iid| state_for_disconnects.on_extension_disconnect(iid));
        *state.bridge_ctx.on_disconnect.lock().await = Some(disconnect);

        scheduler::spawn_scheduler(Arc::clone(&state));
        Ok(state)
    }

    pub fn emit_to_ui(&self, event: &str, payload: Value) {
        if let Some(app) = self.app.lock().unwrap().as_ref() {
            let _ = app.emit(event, payload);
        }
    }

    fn notify(&self, title: &str, body: &str) {
        if let Some(app) = self.app.lock().unwrap().as_ref() {
            let _ = app.notification().builder().title(title).body(body).show();
        }
    }

    /// Extension went offline: keep the binding, mark the profile offline.
    fn on_extension_disconnect(&self, iid: &str) {
        self.profiles.update_by_installation(iid, |p| p.connected = false);
        self.logs.push("info", &format!("extension offline: {iid}"));
        self.emit_to_ui("aura:event", json!({ "kind": "extension_offline", "installationId": iid }));
    }

    /// Deterministic binding: when exactly one unbound account exists and the
    /// installation is not already bound, bind them. Never binds ambiguously.
    fn auto_bind_if_unambiguous(&self, iid: &str) -> Option<String> {
        self.profiles.auto_bind_single(iid)
    }

    /// Handle a validated extension event envelope.
    async fn on_extension_event(&self, iid: &str, env: Value) {
        let kind = env["kind"].as_str().unwrap_or("").to_string();
        let payload = &env["payload"];
        match kind.as_str() {
            "response" => {
                // Resolve a pending operator command (requestId correlation).
                let rid = env["requestId"].as_str().unwrap_or("").to_string();
                if !rid.is_empty() {
                    if let Some(tx) = self.bridge_ctx.pending.lock().await.remove(&rid) {
                        let _ = tx.send(env.clone());
                    }
                }
            }
            "state_changed" => {
                let parsed = parse_state_changed(payload);
                let label = parsed.label.clone();
                let center = parsed.center.clone();
                let visa_type = parsed.visa_type.clone();

                // Deterministic auto-bind when unambiguous (one unbound account
                // + one free installation). Explicit UI binding takes priority.
                self.auto_bind_if_unambiguous(iid);

                let known = self
                    .profiles
                    .update_by_installation(iid, |p| {
                        p.connected = true;
                        p.last_state = parsed.state.clone();
                        p.last_human_gate = parsed.human_gate.clone();
                        if !label.is_empty() && p.label.is_empty() {
                            p.label = label.clone();
                        }
                        if !center.is_empty() && p.center.is_empty() {
                            p.center = center.clone();
                        }
                        if !visa_type.is_empty() && p.visa_type.is_empty() {
                            p.visa_type = visa_type.clone();
                        }
                        p.last_login_state = parsed.login_state.clone();
                        p.last_route = parsed.route.clone();
                        p.last_detection_reason = parsed.detection_reason.clone();
                        p.last_availability_status = parsed.availability_status.clone();
                        p.last_updated_at = parsed.updated_at.clone();
                    })
                    .is_some();

                if !known {
                    if label.is_empty() {
                        // Extension with no account yet: keep it invisible until
                        // the operator creates & binds an account.
                        self.logs.push("debug", &format!("[{iid}] unbound extension reporting state {}", parsed.state));
                        return;
                    }
                    let profile =
                        self.profiles.add(label, center, visa_type, iid.to_string());
                    self.logs.push("info", &format!("account auto-created: {}", profile.label));
                }

                self.logs.push(
                    "info",
                    &format!("[{iid}] state -> {} (gate: {})", parsed.state, parsed.human_gate),
                );
                self.emit_to_ui(
                    "aura:event",
                    json!({
                        "kind": "state_changed",
                        "installationId": iid,
                        "state": parsed.state,
                        "route": parsed.route,
                        "reason": parsed.detection_reason,
                    }),
                );
                if is_gate_state(&parsed.state) && parsed.human_gate == "none" {
                    let gate = infer_gate(&parsed.state);
                    self.profiles.update_by_installation(iid, |p| {
                        p.last_human_gate = gate.to_string();
                    });
                }
            }
            "availability_result" => {
                let parsed = parse_availability_result(payload);
                let center = if parsed.center.is_empty() {
                    self.profiles
                        .by_installation(iid)
                        .map(|p| p.center)
                        .unwrap_or_default()
                } else {
                    parsed.center.clone()
                };
                let visa_type = if parsed.visa_type.is_empty() {
                    self.profiles
                        .by_installation(iid)
                        .map(|p| p.visa_type)
                        .unwrap_or_default()
                } else {
                    parsed.visa_type.clone()
                };
                self.profiles.update_by_installation(iid, |p| {
                    p.last_availability_status = parsed.status.clone();
                    p.connected = true;
                    p.last_updated_at = chrono::Utc::now().to_rfc3339();
                });
                self.logs.push(
                    "info",
                    &format!(
                        "[{iid}] availability: {} ({} {}) reports={}",
                        parsed.status, center, visa_type, parsed.report_count
                    ),
                );
                self.emit_to_ui(
                    "aura:event",
                    json!({ "kind": "availability", "status": parsed.status, "installationId": iid }),
                );
                if parsed.status == "slots_available" {
                    self.notify(
                        "AURA — مواعيد متاحة!",
                        &format!("تم العثور على مواعيد متاحة في {center} ({visa_type})"),
                    );
                } else if parsed.status == "no_slots" {
                    self.notify("AURA — لا توجد مواعيد", "لا توجد مواعيد متاحة حالياً.");
                }
            }
            "human_required" => {
                let gate = payload["gate"].as_str().unwrap_or("unknown");
                self.profiles.update_by_installation(iid, |p| {
                    p.last_human_gate = gate.to_string();
                });
                self.logs.push("warning", &format!("[{iid}] human action required: {gate}"));
                self.notify("AURA — إجراء مطلوب", &format!("مطلوب تدخل بشري: {gate}"));
            }
            "warning" => {
                let code = payload["code"].as_str().unwrap_or("UNKNOWN");
                let message = payload["message"].as_str().unwrap_or("");
                let severity = payload["severity"].as_str().unwrap_or("warning");
                self.logs.push(severity, &format!("[{iid}] warning {code}: {message}"));
                self.emit_to_ui("aura:event", json!({ "kind": "warning", "code": code }));
                if matches!(code, "RATE_LIMIT" | "SECURITY_CHALLENGE" | "CAPTCHA" | "PAYMENT") {
                    // Global safety: stop automation on critical warnings.
                    self.safety.emergency_stop.store(true, Ordering::SeqCst);
                    self.scheduler.running.store(false, Ordering::SeqCst);
                    self.logs.push(
                        "error",
                        &format!("safety: automation stopped after {code}"),
                    );
                    self.notify("AURA — إيقاف أمان", &format!("تم إيقاف الأتمتة تلقائياً: {code}"));
                }
            }
            "log" => {
                let level = payload["level"].as_str().unwrap_or("info");
                let message = payload["message"].as_str().unwrap_or("");
                self.logs.push(level, &format!("[{iid}] {message}"));
            }
            "health" => {
                let ok = payload["ok"].as_bool().unwrap_or(false);
                self.profiles.update_by_installation(iid, |p| p.connected = ok);
            }
            _ => {}
        }
    }
}

fn is_gate_state(state: &str) -> bool {
    matches!(
        state,
        "SIGNED_OUT"
            | "CAPTCHA_HANDOFF"
            | "PAYMENT_HANDOFF"
            | "NEEDS_TERMS_ACCEPTANCE"
            | "NEEDS_DOCUMENT_UPLOAD"
    )
}

fn infer_gate(state: &str) -> &'static str {
    match state {
        "SIGNED_OUT" => "login",
        "CAPTCHA_HANDOFF" => "captcha",
        "PAYMENT_HANDOFF" => "payment",
        "NEEDS_TERMS_ACCEPTANCE" => "terms",
        "NEEDS_DOCUMENT_UPLOAD" => "document_upload",
        _ => "unknown",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_state_changed_with_status_object() {
        let payload = json!({
            "status": {
                "accountId": "acc-123",
                "label": "حساب تجريبي",
                "profileId": "profile-1",
                "visaType": "tourism-c",
                "center": "القاهرة",
                "connected": true,
                "profileState": "BROWSER_OPEN",
                "loginState": "signed_in",
                "workflowState": "BOOKING_PARAMETERS",
                "humanGate": "none",
                "updatedAt": "2026-08-17T10:00:00Z"
            }
        });
        let parsed = parse_state_changed(&payload);
        assert_eq!(parsed.state, "BOOKING_PARAMETERS");
        assert_eq!(parsed.human_gate, "none");
        assert_eq!(parsed.label, "حساب تجريبي");
        assert_eq!(parsed.center, "القاهرة");
        assert_eq!(parsed.login_state, "signed_in");
    }

    #[test]
    fn legacy_top_level_payload_still_parses() {
        let payload = json!({
            "state": "READY_FOR_AVAILABILITY",
            "humanGate": "none",
            "label": "أ"
        });
        let parsed = parse_state_changed(&payload);
        assert_eq!(parsed.state, "READY_FOR_AVAILABILITY");
        assert_eq!(parsed.label, "أ");
    }

    #[test]
    fn missing_status_fields_default_to_unknown_not_unknown_page() {
        let payload = json!({ "status": { "workflowState": "NO_SLOTS", "humanGate": "none" } });
        let parsed = parse_state_changed(&payload);
        assert_eq!(parsed.state, "NO_SLOTS");
        assert_eq!(parsed.login_state, "unknown");
        assert_eq!(parsed.availability_status, "none");
    }

    #[test]
    fn empty_payload_falls_back_to_unknown_page() {
        let parsed = parse_state_changed(&json!({}));
        assert_eq!(parsed.state, "UNKNOWN_PAGE");
    }

    #[test]
    fn detection_explanation_is_extracted() {
        let payload = json!({
            "status": { "workflowState": "UNKNOWN_PAGE", "humanGate": "none" },
            "detection": {
                "route": "unknown",
                "explanation": { "reason": "no-route-match", "matchedRoute": null }
            }
        });
        let parsed = parse_state_changed(&payload);
        assert_eq!(parsed.route, "unknown");
        assert_eq!(parsed.detection_reason, "no-route-match");
    }

    #[test]
    fn availability_result_uses_result_object_shape() {
        let payload = json!({
            "accountId": "acc-1",
            "attemptId": "a1",
            "result": {
                "status": "slots_available",
                "checkedAt": "2026-08-17T10:00:00Z",
                "reports": [{ "date": "2026-09-01", "slots": [{ "time": "09:15" }] }]
            }
        });
        let parsed = parse_availability_result(&payload);
        assert_eq!(parsed.status, "slots_available");
        assert_eq!(parsed.report_count, 1);
    }

    #[test]
    fn availability_result_falls_back_to_error() {
        let parsed = parse_availability_result(&json!({}));
        assert_eq!(parsed.status, "error");
        assert_eq!(parsed.report_count, 0);
    }

    #[test]
    fn gate_inference_maps_state_to_gate() {
        assert_eq!(infer_gate("SIGNED_OUT"), "login");
        assert_eq!(infer_gate("CAPTCHA_HANDOFF"), "captcha");
        assert_eq!(infer_gate("PAYMENT_HANDOFF"), "payment");
        assert_eq!(infer_gate("NEEDS_TERMS_ACCEPTANCE"), "terms");
        assert_eq!(infer_gate("NEEDS_DOCUMENT_UPLOAD"), "document_upload");
        assert!(is_gate_state("SIGNED_OUT"));
        assert!(!is_gate_state("READY_FOR_AVAILABILITY"));
    }
}