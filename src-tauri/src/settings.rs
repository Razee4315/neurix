use std::sync::Mutex;

use log::warn;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

use crate::characters::Character;

const SETTINGS_STORE: &str = "settings.json";
const SETTINGS_KEY: &str = "settings";
/// Where an unreadable settings value is parked before defaults take over,
/// so nothing the user wrote is destroyed by a failed parse.
const SETTINGS_BACKUP_KEY: &str = "settings_backup";

/// Serialises read-modify-write cycles on the settings store. Every writer
/// goes through `patch`, so two commands can no longer overwrite each
/// other's fields with a stale copy.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

/// Hard ceiling on user-created characters. Anything past this is almost
/// certainly programmatic abuse (a buggy import loop), not a real user.
const MAX_CUSTOM_CHARACTERS: usize = 100;
/// Storage ceilings for per-character text. The editor enforces tighter,
/// user-facing limits; these only stop a runaway paste from bloating the
/// store, and are deliberately generous so existing data is never cut.
const MAX_CHAR_NAME: usize = 64;
const MAX_CHAR_DESC: usize = 200;
const MAX_CHAR_SYSTEM_PROMPT: usize = 8192;
const MAX_CHAR_GREETING: usize = 500;
const MAX_CHAR_STARTERS: usize = 8;
const MAX_CHAR_STARTER_LEN: usize = 200;
/// Fields the user never types but that arrive in backups and patches. The
/// app's own values are far shorter; the caps stop a crafted file from
/// parking megabytes in the settings store, which is re-read constantly.
const MAX_CHAR_ID: usize = 128;
const MAX_CHAR_ICON: usize = 32;
const MAX_TIMESTAMP: usize = 40;
const MAX_REF_ID: usize = 128;
/// Storage ceilings for a friend's persona. The builder's own limits are
/// tighter (see `utils/persona.ts`).
const MAX_PERSONA_WORD: usize = 32;
const MAX_PERSONA_TRAITS: usize = 8;
const MAX_PERSONA_BACKSTORY: usize = 2000;
const MAX_PERSONA_MEMORIES: usize = 16;
const MAX_PERSONA_MEMORY: usize = 240;
const MAX_PERSONA_STYLE: usize = 400;
const MAX_PERSONA_USER_NAME: usize = 64;
/// Longest reply a character or setting may request. The engine bounds each
/// turn to whatever space remains in the active context window after the prompt.
pub const MAX_REPLY_TOKENS: u32 = 8192;
/// Bounds for a hand-picked context window. The floor keeps room for a
/// system prompt and a reply; the ceiling keeps memory use sane.
const MIN_CONTEXT_SIZE: u32 = 2048;
const MAX_CONTEXT_SIZE: u32 = 32_768;
const MAX_THREADS: u32 = 16;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub wifi_only: bool,
    pub save_history: bool,
    pub show_speed: bool,
    /// Legacy free-form system prompt. Read-only after the character feature
    /// landed; migrated into a custom character on first run.
    pub system_prompt: String,
    pub temperature: f64,
    pub top_p: f64,
    pub max_tokens: u32,
    pub font_size: String,
    pub theme: String,
    pub onboarding_done: bool,
    pub last_model_id: Option<String>,
    pub active_character_id: Option<String>,
    pub custom_characters: Vec<Character>,
    /// Context window in tokens; 0 picks one from the model and device RAM.
    pub context_size: u32,
    /// Inference threads; 0 picks the device's fast cores.
    pub threads: u32,
    pub kv_cache_quant: String,
    pub flash_attention: bool,
    pub gpu_layers: u32,
    pub air_gap: bool,
    pub strip_thinking_history: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            wifi_only: true,
            save_history: true,
            show_speed: true,
            system_prompt:
                "You are a helpful assistant. Give clear, concise answers. Do not repeat yourself."
                    .to_string(),
            temperature: 0.7,
            top_p: 0.9,
            max_tokens: 512,
            font_size: "medium".to_string(),
            theme: "obsidian".to_string(),
            onboarding_done: false,
            last_model_id: None,
            active_character_id: Some("preset:default".to_string()),
            custom_characters: Vec::new(),
            context_size: 0,
            threads: 0,
            kv_cache_quant: "q8_0".into(),
            flash_attention: true,
            gpu_layers: 0,
            air_gap: false,
            strip_thinking_history: true,
        }
    }
}

pub(crate) fn truncate_in_place(s: &mut String, max: usize) {
    if s.len() > max {
        // Avoid splitting a multibyte UTF-8 codepoint mid-byte.
        let mut cut = max;
        while cut > 0 && !s.is_char_boundary(cut) {
            cut -= 1;
        }
        s.truncate(cut);
    }
}

/// A plain `#rrggbb` colour: the only accent form the UI may put into CSS.
fn is_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

impl Settings {
    /// Clamp every value to a safe range. The frontend already enforces
    /// these, but the command is part of the IPC surface so we re-validate.
    fn sanitize(&mut self) {
        self.temperature = self.temperature.clamp(0.0, 2.0);
        self.top_p = self.top_p.clamp(0.05, 1.0);
        self.max_tokens = self.max_tokens.clamp(16, MAX_REPLY_TOKENS);
        if self.context_size != 0 {
            self.context_size = self.context_size.clamp(MIN_CONTEXT_SIZE, MAX_CONTEXT_SIZE);
        }
        self.threads = self.threads.min(MAX_THREADS);
        self.gpu_layers = self.gpu_layers.min(999);
        if !matches!(self.kv_cache_quant.as_str(), "q8_0" | "f16" | "q4_0") {
            self.kv_cache_quant = "q8_0".into();
        }
        truncate_in_place(&mut self.system_prompt, MAX_CHAR_SYSTEM_PROMPT);
        truncate_in_place(&mut self.font_size, 16);
        if !matches!(
            self.theme.as_str(),
            "obsidian" | "paper" | "phosphor" | "dusk" | "deodar" | "karakoram" | "system"
        ) {
            self.theme = "obsidian".into();
        }

        for id in [&mut self.last_model_id, &mut self.active_character_id] {
            if id.as_ref().is_some_and(|v| v.len() > MAX_REF_ID) {
                *id = None;
            }
        }

        // Ids are references (from chats and active_character_id), so an
        // over-long or foreign one is dropped rather than rewritten, and a
        // repeated one keeps only its first copy.
        let mut seen = std::collections::HashSet::new();
        self.custom_characters.retain(|ch| {
            ch.id.starts_with("custom:") && ch.id.len() <= MAX_CHAR_ID && seen.insert(ch.id.clone())
        });
        if self.custom_characters.len() > MAX_CUSTOM_CHARACTERS {
            self.custom_characters.truncate(MAX_CUSTOM_CHARACTERS);
        }
        for ch in self.custom_characters.iter_mut() {
            ch.is_preset = false;
            truncate_in_place(&mut ch.icon, MAX_CHAR_ICON);
            if !ch.accent_color.as_deref().is_some_and(is_hex_color) {
                ch.accent_color = None;
            }
            for stamp in [&mut ch.created_at, &mut ch.last_used_at] {
                if stamp.as_ref().is_some_and(|v| v.len() > MAX_TIMESTAMP) {
                    *stamp = None;
                }
            }
            ch.temperature = ch.temperature.clamp(0.0, 2.0);
            ch.top_p = ch.top_p.clamp(0.05, 1.0);
            ch.max_tokens = ch.max_tokens.clamp(16, MAX_REPLY_TOKENS);
            truncate_in_place(&mut ch.name, MAX_CHAR_NAME);
            truncate_in_place(&mut ch.description, MAX_CHAR_DESC);
            truncate_in_place(&mut ch.system_prompt, MAX_CHAR_SYSTEM_PROMPT);
            if let Some(g) = ch.greeting.as_mut() {
                truncate_in_place(g, MAX_CHAR_GREETING);
            }
            if ch.conversation_starters.len() > MAX_CHAR_STARTERS {
                ch.conversation_starters.truncate(MAX_CHAR_STARTERS);
            }
            for s in ch.conversation_starters.iter_mut() {
                truncate_in_place(s, MAX_CHAR_STARTER_LEN);
            }
            if let Some(p) = ch.persona.as_mut() {
                truncate_in_place(&mut p.relationship, MAX_PERSONA_WORD);
                p.traits.truncate(MAX_PERSONA_TRAITS);
                for t in p.traits.iter_mut() {
                    truncate_in_place(t, MAX_PERSONA_WORD);
                }
                truncate_in_place(&mut p.backstory, MAX_PERSONA_BACKSTORY);
                p.memories.truncate(MAX_PERSONA_MEMORIES);
                for m in p.memories.iter_mut() {
                    truncate_in_place(m, MAX_PERSONA_MEMORY);
                }
                truncate_in_place(&mut p.style, MAX_PERSONA_STYLE);
                truncate_in_place(&mut p.user_name, MAX_PERSONA_USER_NAME);
                p.formality = p.formality.min(4);
                p.humor = p.humor.min(4);
                p.length = p.length.min(2);
            }
        }
    }
}

/// Read settings. A missing store yields defaults; missing fields are filled
/// from defaults; an unreadable value is backed up and replaced by defaults
/// so the app stays usable instead of running with no settings at all.
pub fn load(app: &AppHandle) -> Result<Settings, String> {
    let store = app.store(SETTINGS_STORE).map_err(|e| e.to_string())?;
    let Some(raw) = store.get(SETTINGS_KEY) else {
        return Ok(Settings::default());
    };
    match serde_json::from_value::<Settings>(raw.clone()) {
        Ok(settings) => Ok(settings),
        Err(e) => {
            warn!("Settings unreadable ({}); backing up and using defaults", e);
            store.set(SETTINGS_BACKUP_KEY, raw);
            let defaults = Settings::default();
            if let Ok(v) = serde_json::to_value(&defaults) {
                store.set(SETTINGS_KEY, v);
            }
            let _ = store.save();
            Ok(defaults)
        }
    }
}

pub fn require_network(app: &AppHandle) -> Result<(), String> {
    if load(app)?.air_gap {
        return Err("Air-Gap mode is enabled. Turn it off in Settings to allow network access.".into());
    }
    Ok(())
}

fn write(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let store = app.store(SETTINGS_STORE).map_err(|e| e.to_string())?;
    let val = serde_json::to_value(settings).map_err(|e| e.to_string())?;
    store.set(SETTINGS_KEY, val);
    store.save().map_err(|e| e.to_string())
}

/// Merge `patch` (top-level keys only) into the stored settings and persist.
/// Returns the settings as stored after sanitising.
pub fn patch(app: &AppHandle, patch: Map<String, Value>) -> Result<Settings, String> {
    let _guard = WRITE_LOCK.lock().map_err(|e| e.to_string())?;
    let current = load(app)?;
    let mut merged = match serde_json::to_value(&current).map_err(|e| e.to_string())? {
        Value::Object(map) => map,
        _ => return Err("Settings did not serialise to an object".to_string()),
    };
    for (key, value) in patch {
        merged.insert(key, value);
    }
    let mut next: Settings = serde_json::from_value(Value::Object(merged))
        .map_err(|e| format!("Invalid settings: {}", e))?;
    next.sanitize();
    write(app, &next)?;
    Ok(next)
}

/// Whether a settings change must also empty the prompt cache: it turned
/// chat history off. Only a patch that names `save_history` counts, so other
/// changes made while history is off do not clear it again and again.
pub fn drops_prompt_cache(patch_touches_history: bool, next: &Settings) -> bool {
    patch_touches_history && !next.save_history
}

/// Replace everything except the user's characters and last model with
/// defaults.
pub fn reset(app: &AppHandle) -> Result<Settings, String> {
    let _guard = WRITE_LOCK.lock().map_err(|e| e.to_string())?;
    let current = load(app)?;
    let next = Settings {
        last_model_id: current.last_model_id,
        custom_characters: current.custom_characters,
        onboarding_done: current.onboarding_done,
        ..Settings::default()
    };
    write(app, &next)?;
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_fields_fall_back_to_defaults() {
        let s: Settings = serde_json::from_str(r#"{"wifi_only": false}"#).unwrap();
        assert!(!s.wifi_only);
        assert!(s.save_history);
        assert_eq!(s.theme, "obsidian");
    }

    #[test]
    fn sanitize_clamps_reply_length() {
        let mut s = Settings { max_tokens: 9000, ..Settings::default() };
        s.sanitize();
        assert_eq!(s.max_tokens, MAX_REPLY_TOKENS);
    }

    #[test]
    fn sanitize_bounds_engine_settings() {
        let mut s = Settings { context_size: 100, threads: 99, ..Settings::default() };
        s.sanitize();
        assert_eq!(s.context_size, MIN_CONTEXT_SIZE);
        assert_eq!(s.threads, MAX_THREADS);

        // Zero means automatic and must survive untouched.
        let mut auto = Settings::default();
        auto.sanitize();
        assert_eq!(auto.context_size, 0);
        assert_eq!(auto.threads, 0);
    }

    fn character(id: &str) -> Character {
        Character {
            id: id.to_string(),
            name: "n".to_string(),
            description: String::new(),
            icon: "school".to_string(),
            accent_color: Some("#112233".to_string()),
            system_prompt: String::new(),
            temperature: 0.7,
            top_p: 0.9,
            max_tokens: 512,
            conversation_starters: vec![],
            greeting: None,
            is_preset: false,
            created_at: None,
            last_used_at: None,
            persona: None,
        }
    }

    #[test]
    fn sanitize_bounds_a_friends_persona() {
        let mut friend = character("custom:f");
        friend.persona = Some(crate::characters::Persona {
            relationship: "r".repeat(1_000),
            traits: vec!["t".repeat(100); 50],
            backstory: "b".repeat(50_000),
            memories: vec!["m".repeat(1_000); 100],
            style: "s".repeat(5_000),
            user_name: "u".repeat(500),
            formality: 200,
            humor: 9,
            length: 7,
            emoji: true,
        });
        let mut s = Settings { custom_characters: vec![friend], ..Settings::default() };
        s.sanitize();
        let p = s.custom_characters[0].persona.as_ref().expect("persona kept");
        assert_eq!(p.relationship.len(), MAX_PERSONA_WORD);
        assert_eq!(p.traits.len(), MAX_PERSONA_TRAITS);
        assert!(p.traits.iter().all(|t| t.len() == MAX_PERSONA_WORD));
        assert_eq!(p.backstory.len(), MAX_PERSONA_BACKSTORY);
        assert_eq!(p.memories.len(), MAX_PERSONA_MEMORIES);
        assert!(p.memories.iter().all(|m| m.len() == MAX_PERSONA_MEMORY));
        assert_eq!(p.style.len(), MAX_PERSONA_STYLE);
        assert_eq!(p.user_name.len(), MAX_PERSONA_USER_NAME);
        assert_eq!((p.formality, p.humor, p.length), (4, 4, 2));
        assert!(p.emoji);
    }

    #[test]
    fn a_character_without_a_persona_still_loads() {
        let json = r##"{"id":"custom:x","name":"X","description":"","icon":"bolt","system_prompt":"p","temperature":0.7,"top_p":0.9,"max_tokens":256,"is_preset":false}"##;
        let ch: Character = serde_json::from_str(json).expect("old characters parse");
        assert!(ch.persona.is_none());
        let back = serde_json::to_string(&ch).unwrap();
        assert!(!back.contains("persona"), "{back}");
    }

    #[test]
    fn sanitize_bounds_character_fields_from_backups() {
        let mut hostile = character("custom:a");
        hostile.icon = "x".repeat(10_000);
        hostile.accent_color = Some("red;position:fixed;inset:0".to_string());
        hostile.created_at = Some("9".repeat(10_000));
        let mut s = Settings {
            custom_characters: vec![
                hostile,
                character("custom:a"),
                character(&format!("custom:{}", "z".repeat(500))),
                character("preset:tutor"),
                character("custom:b"),
            ],
            active_character_id: Some("q".repeat(10_000)),
            ..Settings::default()
        };
        s.sanitize();
        let ids: Vec<&str> = s.custom_characters.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["custom:a", "custom:b"]);
        let a = &s.custom_characters[0];
        assert_eq!(a.icon.len(), MAX_CHAR_ICON);
        assert_eq!(a.accent_color, None);
        assert_eq!(a.created_at, None);
        assert_eq!(s.custom_characters[1].accent_color.as_deref(), Some("#112233"));
        assert_eq!(s.active_character_id, None);
    }

    #[test]
    fn turning_history_off_clears_the_prompt_cache() {
        let off = Settings { save_history: false, ..Settings::default() };
        assert!(drops_prompt_cache(true, &off));
        // Turning it on, or changing something else, leaves the cache alone.
        assert!(!drops_prompt_cache(true, &Settings::default()));
        assert!(!drops_prompt_cache(false, &off));
    }

    #[test]
    fn truncate_respects_char_boundaries() {
        let mut s = "héllo".to_string();
        truncate_in_place(&mut s, 2);
        assert_eq!(s, "h");
    }
}
