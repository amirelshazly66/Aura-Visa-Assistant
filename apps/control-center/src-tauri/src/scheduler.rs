use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::json;

use crate::bridge;
use crate::state::AppState;

/// The only state in which the scheduler may issue availability checks.
/// Everything else (login, OTP, terms, CAPTCHA, payment) stays human-only.
const CHECKABLE_STATE: &str = "READY_FOR_AVAILABILITY";
const GLOBAL_HARD_CEILING_PER_MINUTE: usize = 30;

pub struct Scheduler {
    pub running: AtomicBool,
    per_profile_last: Mutex<HashMap<String, i64>>,
    global_window: Mutex<VecDeque<i64>>,
    per_profile_window: Mutex<HashMap<String, VecDeque<i64>>>,
}

impl Scheduler {
    pub fn new() -> Self {
        Self {
            running: AtomicBool::new(true),
            per_profile_last: Mutex::new(HashMap::new()),
            global_window: Mutex::new(VecDeque::new()),
            per_profile_window: Mutex::new(HashMap::new()),
        }
    }

    pub fn global_checks_last_minute(&self) -> usize {
        let now = chrono::Utc::now().timestamp_millis();
        let mut window = self.global_window.lock().unwrap();
        while window.front().map_or(false, |t| now - t > 60_000) {
            window.pop_front();
        }
        window.len()
    }

    fn record(&self, installation_id: &str) {
        let now = chrono::Utc::now().timestamp_millis();
        self.global_window.lock().unwrap().push_back(now);
        self.per_profile_window
            .lock()
            .unwrap()
            .entry(installation_id.to_string())
            .or_default()
            .push_back(now);
        self.per_profile_last
            .lock()
            .unwrap()
            .insert(installation_id.to_string(), now);
    }

    fn gate_open(&self, installation_id: &str, now: i64) -> bool {
        if !self.running.load(Ordering::SeqCst) {
            return false;
        }
        if self.global_checks_last_minute() >= GLOBAL_HARD_CEILING_PER_MINUTE {
            return false;
        }
        if let Some(last) = self.per_profile_last.lock().unwrap().get(installation_id) {
            if now - *last < 10_000 {
                return false;
            }
        }
        if let Some(window) = self.per_profile_window.lock().unwrap().get(installation_id) {
            let recent = window.iter().filter(|t| now - **t <= 60_000).count();
            if recent >= 6 {
                return false;
            }
        }
        true
    }
}

/// Tick loop: enforces desktop-owned scheduling with hard safety ceilings.
pub fn spawn_scheduler(state: Arc<AppState>) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(1));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tick.tick().await;
            let now = chrono::Utc::now().timestamp_millis();
            let profiles = state.profiles.list();
            for profile in profiles {
                if state.safety.emergency_stop.load(Ordering::SeqCst) {
                    break;
                }
                if !profile.enabled || !profile.connected || profile.installation_id.is_empty() {
                    continue;
                }
                if profile.last_state != CHECKABLE_STATE {
                    continue;
                }
                if profile.last_human_gate != "none" && !profile.last_human_gate.is_empty() {
                    continue;
                }
                if now - profile.interval_seconds as i64 * 1000
                    < state
                        .scheduler
                        .per_profile_last
                        .lock()
                        .unwrap()
                        .get(&profile.installation_id)
                        .copied()
                        .unwrap_or(0)
                {
                    continue;
                }
                if !state.scheduler.gate_open(&profile.installation_id, now) {
                    continue;
                }
                let sent = bridge::send_command(
                    &state.bridge_ctx,
                    &profile.installation_id,
                    "check_once",
                    json!({}),
                    None,
                )
                .await;
                if sent {
                    state.scheduler.record(&profile.installation_id);
                    state.logs.push(
                        "info",
                        &format!("scheduler: check_once sent for {}", profile.label),
                    );
                    state
                        .emit_to_ui("aura:event", json!({ "kind": "scheduler_check", "profileId": profile.id }));
                }
            }
        }
    });
}