use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub label: String,
    pub center: String,
    pub visa_type: String,
    pub enabled: bool,
    pub interval_seconds: u64,
    pub max_per_minute: u32,
    /// The extension installation this account is bound to (empty = unbound).
    pub installation_id: String,
    pub last_state: String,
    pub last_human_gate: String,
    pub last_login_state: String,
    pub last_route: String,
    pub last_detection_reason: String,
    pub last_availability_status: String,
    pub last_updated_at: String,
    /// Extension online (live-derived from the bridge client map at read time).
    pub connected: bool,
}

impl Default for Profile {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: String::new(),
            center: String::new(),
            visa_type: String::new(),
            enabled: false,
            interval_seconds: 60,
            max_per_minute: 4,
            installation_id: String::new(),
            last_state: "UNKNOWN_PAGE".to_string(),
            last_human_gate: "none".to_string(),
            last_login_state: "unknown".to_string(),
            last_route: String::new(),
            last_detection_reason: String::new(),
            last_availability_status: "none".to_string(),
            last_updated_at: String::new(),
            connected: false,
        }
    }
}

/// JSON-file backed profile store (app data dir).
pub struct ProfileStore {
    path: PathBuf,
    profiles: Mutex<Vec<Profile>>,
}

impl ProfileStore {
    pub fn new(path: PathBuf) -> Self {
        let store = Self {
            path,
            profiles: Mutex::new(Vec::new()),
        };
        store.load();
        store
    }

    fn load(&self) {
        if let Ok(text) = std::fs::read_to_string(&self.path) {
            if let Ok(list) = serde_json::from_str::<Vec<Profile>>(&text) {
                *self.profiles.lock().unwrap() = list;
            }
        }
    }

    fn save(&self) {
        let list = self.profiles.lock().unwrap();
        if let Ok(text) = serde_json::to_string_pretty(&*list) {
            let _ = std::fs::write(&self.path, text);
        }
    }

    pub fn list(&self) -> Vec<Profile> {
        self.profiles.lock().unwrap().clone()
    }

    pub fn add(
        &self,
        label: String,
        center: String,
        visa_type: String,
        installation_id: String,
    ) -> Profile {
        let mut profiles = self.profiles.lock().unwrap();
        let profile = Profile {
            id: uuid::Uuid::new_v4().to_string(),
            label,
            center,
            visa_type,
            installation_id,
            ..Profile::default()
        };
        profiles.push(profile.clone());
        drop(profiles);
        self.save();
        profile
    }

    pub fn remove(&self, id: &str) -> bool {
        let mut profiles = self.profiles.lock().unwrap();
        let before = profiles.len();
        profiles.retain(|p| p.id != id);
        let removed = profiles.len() != before;
        drop(profiles);
        if removed {
            self.save();
        }
        removed
    }

    pub fn update<F>(&self, id: &str, f: F) -> bool
    where
        F: FnOnce(&mut Profile),
    {
        let mut profiles = self.profiles.lock().unwrap();
        let mut updated = false;
        if let Some(p) = profiles.iter_mut().find(|p| p.id == id) {
            f(p);
            updated = true;
        }
        drop(profiles);
        if updated {
            self.save();
        }
        updated
    }

    pub fn update_by_installation<F>(&self, installation_id: &str, f: F) -> Option<Profile>
    where
        F: FnOnce(&mut Profile),
    {
        let mut profiles = self.profiles.lock().unwrap();
        let hit = profiles
            .iter_mut()
            .find(|p| p.installation_id == installation_id);
        if let Some(p) = hit {
            f(p);
            let cloned = p.clone();
            drop(profiles);
            self.save();
            Some(cloned)
        } else {
            None
        }
    }

    pub fn by_installation(&self, installation_id: &str) -> Option<Profile> {
        self.profiles
            .lock()
            .unwrap()
            .iter()
            .find(|p| p.installation_id == installation_id)
            .cloned()
    }

    pub fn find_unbound(&self) -> Vec<Profile> {
        self.profiles
            .lock()
            .unwrap()
            .iter()
            .filter(|p| p.installation_id.is_empty())
            .cloned()
            .collect()
    }

    pub fn unbound_count(&self) -> usize {
        self.find_unbound().len()
    }

    /// Explicit, deterministic binding: one account <-> one installation.
    /// Binds `installation_id` to `profile_id`, clearing any other profile
    /// that previously owned that installation (no ambiguous sharing).
    /// Returns false when either side is missing.
    pub fn bind(&self, profile_id: &str, installation_id: &str) -> bool {
        if installation_id.is_empty() {
            return false;
        }
        let mut profiles = self.profiles.lock().unwrap();
        let Some(target_idx) = profiles.iter().position(|p| p.id == profile_id) else {
            return false;
        };
        if profiles[target_idx].installation_id == installation_id {
            return true;
        }
        for p in profiles.iter_mut() {
            if p.id != profile_id && p.installation_id == installation_id {
                p.installation_id.clear();
            }
        }
        profiles[target_idx].installation_id = installation_id.to_string();
        drop(profiles);
        self.save();
        true
    }

    pub fn unbind(&self, profile_id: &str) -> bool {
        let mut profiles = self.profiles.lock().unwrap();
        let Some(target) = profiles.iter_mut().find(|p| p.id == profile_id) else {
            return false;
        };
        if target.installation_id.is_empty() {
            return true;
        }
        target.installation_id.clear();
        drop(profiles);
        self.save();
        true
    }

    /// Auto-bind rule (deterministic, no ambiguity):
    /// binds `installation_id` when EXACTLY ONE unbound profile exists AND
    /// the installation is not already bound to any profile.
    /// Returns the bound profile id when a binding happened.
    pub fn auto_bind_single(&self, installation_id: &str) -> Option<String> {
        if installation_id.is_empty() {
            return None;
        }
        let profiles = self.profiles.lock().unwrap();
        let already = profiles
            .iter()
            .any(|p| p.installation_id == installation_id);
        if already {
            return None;
        }
        let unbound: Vec<&Profile> = profiles
            .iter()
            .filter(|p| p.installation_id.is_empty())
            .collect();
        if unbound.len() != 1 {
            return None;
        }
        let id = unbound[0].id.clone();
        drop(profiles);
        self.bind(&id, installation_id);
        Some(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn tmp_store() -> ProfileStore {
        let dir = std::env::temp_dir().join(format!("aura-store-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        ProfileStore::new(dir.join("profiles.json"))
    }

    #[test]
    fn bind_is_explicit_and_deterministic() {
        let store = tmp_store();
        let a = store.add("Account A".into(), "القاهرة".into(), "tourism-c".into(), String::new());
        let b = store.add("Account B".into(), "الإسكندرية".into(), "study".into(), String::new());

        assert!(store.bind(&a.id, "install-a"));
        assert!(store.bind(&b.id, "install-b"));
        assert_eq!(store.by_installation("install-a").unwrap().id, a.id);
        assert_eq!(store.by_installation("install-b").unwrap().id, b.id);
        assert_eq!(store.unbound_count(), 0);
    }

    #[test]
    fn bind_clears_previous_owner_of_the_installation() {
        let store = tmp_store();
        let a = store.add("Account A".into(), String::new(), String::new(), String::new());
        let b = store.add("Account B".into(), String::new(), String::new(), String::new());

        assert!(store.bind(&a.id, "install-x"));
        // B cannot steal A's installation: bind clears A
        assert!(store.bind(&b.id, "install-x"));
        assert!(store.by_installation("install-x").unwrap().id == b.id);
        assert!(store.by_installation("install-x").unwrap().id != a.id);
        assert!(store.find_unbound().iter().any(|p| p.id == a.id));
    }

    #[test]
    fn auto_bind_only_when_single_unbound_and_installation_free() {
        let store = tmp_store();
        let a = store.add("Solo".into(), String::new(), String::new(), String::new());

        let bound = store.auto_bind_single("install-1");
        assert_eq!(bound, Some(a.id.clone()));
        assert_eq!(store.by_installation("install-1").unwrap().id, a.id);

        // second installation cannot auto-bind: nothing unbound left
        assert_eq!(store.auto_bind_single("install-2"), None);
    }

    #[test]
    fn auto_bind_refuses_ambiguity_with_two_unbound_profiles() {
        let store = tmp_store();
        store.add("A".into(), String::new(), String::new(), String::new());
        store.add("B".into(), String::new(), String::new(), String::new());

        assert_eq!(store.auto_bind_single("install-1"), None);
        assert_eq!(store.unbound_count(), 2);
    }

    #[test]
    fn unbind_keeps_profile_but_clears_binding() {
        let store = tmp_store();
        let a = store.add("A".into(), String::new(), String::new(), String::new());
        store.bind(&a.id, "install-1");
        assert!(store.unbind(&a.id));
        assert_eq!(store.by_installation("install-1"), None);
        assert_eq!(store.find_unbound().len(), 1);
    }

    #[test]
    fn update_by_installation_persists_workflow_fields() {
        let store = tmp_store();
        let a = store.add("A".into(), String::new(), String::new(), String::new());
        store.bind(&a.id, "install-1");
        let updated = store
            .update_by_installation("install-1", |p| {
                p.last_state = "READY_FOR_AVAILABILITY".into();
                p.last_human_gate = "none".into();
                p.last_login_state = "signed_in".into();
                p.last_route = "availability".into();
            })
            .unwrap();
        assert_eq!(updated.last_state, "READY_FOR_AVAILABILITY");
        assert_eq!(updated.last_login_state, "signed_in");
        // survives reload from disk
        let store2 = ProfileStore::new(store.path.clone());
        assert_eq!(store2.by_installation("install-1").unwrap().last_state, "READY_FOR_AVAILABILITY");
    }
}