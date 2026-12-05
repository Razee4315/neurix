use std::path::PathBuf;

use log::info;
use serde_json::{json, Map};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tokio_util::sync::CancellationToken;

use crate::device;
use crate::inference::engine::{self, LoadOptions};
use crate::models::added;
use crate::models::catalog::{ModelInfo, Reasoning};
use crate::models::download::{self, DownloadEvent};
use crate::models::manager::{self, DownloadedModel, PartialDownload};
use crate::settings;
use crate::state::{wait_for_release, ActiveModel, ModelOps, SharedState};

/// Below this much RAM a large context is a real risk of the system killing
/// the app, so the automatic setting stays at 4,096 tokens.
const SMALL_DEVICE_BYTES: u64 = 5_500_000_000;

/// Context window to allocate. An explicit setting wins; otherwise the
/// model's default is used, halved on low-memory devices.
fn context_length_for(setting: u32, model_default: u32, ram_bytes: Option<u64>) -> u32 {
    if setting > 0 {
        return setting;
    }
    match ram_bytes {
        Some(ram) if ram < SMALL_DEVICE_BYTES => model_default.min(4096),
        _ => model_default,
    }
}

pub(crate) fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("models"))
}

/// The built-in catalog, followed by the models the user added from
/// Hugging Face (tagged "Added").
#[tauri::command]
pub fn get_model_catalog(app: AppHandle) -> Result<Vec<ModelInfo>, String> {
    Ok(added::all_models(&models_dir(&app)?))
}

#[tauri::command]
pub async fn download_model(
    app: AppHandle,
    state: State<'_, SharedState>,
    model_id: String,
    confirmed_wifi: bool,
    on_event: Channel<DownloadEvent>,
) -> Result<(), String> {
    settings::require_network(&app)?;
    // Defense-in-depth: re-enforce WiFi-only on the backend. The frontend
    // gate can be bypassed by devtools or a future code path that forgets to
    // call DownloadContext.startDownload. This is the second wall.
    //
    // Desktop builds have no metered-connection concept the WebView can
    // report, so the rule only applies on mobile.
    if cfg!(mobile) {
        let current = settings::load(&app)?;
        if current.wifi_only && !confirmed_wifi {
            return Err(
                "WiFi-only is enabled but the connection is not a confirmed WiFi network. \
                 Connect to WiFi or disable WiFi-only in Settings."
                    .to_string(),
            );
        }
    }

    let models_dir = models_dir(&app)?;

    let model = added::find(&models_dir, &model_id)
        .ok_or_else(|| format!("Model {} not found in catalog", model_id))?;

    let cancel_token = CancellationToken::new();
    {
        let mut s = state.lock().await;
        if s.active_downloads.contains_key(&model_id) {
            return Err(format!("{} is already downloading", model.name));
        }
        s.discard_on_cancel.remove(&model_id);
        s.active_downloads.insert(model_id.clone(), cancel_token.clone());
    }

    info!("Starting download for model: {}", model_id);
    let result =
        download::download_model_files(&model, models_dir.clone(), &on_event, cancel_token).await;

    let discard = {
        let mut s = state.lock().await;
        s.active_downloads.remove(&model_id);
        s.discard_on_cancel.remove(&model_id)
    };
    if discard {
        // The transfer loop has exited and closed the file, so the partial
        // download can be removed safely on every platform.
        let _ = manager::delete_model(&models_dir, &model_id).await;
    }

    result
}

/// Stop a download. With `discard` the partial file is deleted as well
/// ("cancel"); without it the file is kept so the download can resume
/// ("pause").
#[tauri::command]
pub async fn cancel_download(
    app: AppHandle,
    state: State<'_, SharedState>,
    model_id: String,
    discard: Option<bool>,
) -> Result<(), String> {
    let discard = discard.unwrap_or(false);
    let was_active = {
        let mut s = state.lock().await;
        match s.active_downloads.get(&model_id).cloned() {
            Some(token) => {
                info!("Cancelling download for model: {}", model_id);
                if discard {
                    s.discard_on_cancel.insert(model_id.clone());
                }
                token.cancel();
                true
            }
            None => false,
        }
    };

    // Nothing in flight (already paused, or left over from a previous run):
    // remove the partial files directly.
    if discard && !was_active {
        let dir = models_dir(&app)?;
        let installed = manager::get_downloaded_models(&dir).await?;
        if !installed.iter().any(|m| m.id == model_id) {
            manager::delete_model(&dir, &model_id).await?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn get_downloaded_models(app: AppHandle) -> Result<Vec<DownloadedModel>, String> {
    manager::get_downloaded_models(&models_dir(&app)?).await
}

#[tauri::command]
pub async fn get_partial_downloads(app: AppHandle) -> Result<Vec<PartialDownload>, String> {
    manager::get_partial_downloads(&models_dir(&app)?).await
}

#[tauri::command]
pub async fn delete_model(
    app: AppHandle,
    state: State<'_, SharedState>,
    ops: State<'_, ModelOps>,
    model_id: String,
) -> Result<(), String> {
    manager::require_known_id(&models_dir(&app)?, &model_id)?;

    // Waits for a load in progress: its file must not vanish mid-read, and
    // a model that has just loaded must not stay "active" once deleted.
    let _op = ops.0.lock().await;

    // Unload first: a deleted model must not stay "active", or the next
    // message fails when it tries to reopen a file that no longer exists.
    let freed = {
        let mut s = state.lock().await;
        if s.model.is_active(&model_id) {
            s.model.clear()
        } else {
            None
        }
    };
    // Free the weights outside the state lock.
    drop(freed);
    // A stopped reply may still hold it open; Windows cannot delete a
    // mapped file.
    wait_for_release(&state).await;

    info!("Deleting model: {}", model_id);
    manager::delete_model(&models_dir(&app)?, &model_id).await?;
    super::history_cmds::clear_prompt_cache(&app).await
}

#[tauri::command]
pub async fn get_active_downloads(state: State<'_, SharedState>) -> Result<Vec<String>, String> {
    let s = state.lock().await;
    Ok(s.active_downloads.keys().cloned().collect())
}

/// Load a model, replacing the one in memory.
///
/// Loads are serialized (see `ModelOps`): a load asked for while another is
/// reading its file waits for it, then replaces it. So two models are never
/// in memory at once, and the model asked for last is the one that stays.
#[tauri::command]
pub async fn load_model(
    app: AppHandle,
    state: State<'_, SharedState>,
    ops: State<'_, ModelOps>,
    model_id: String,
) -> Result<(), String> {
    let catalog_entry = added::find(&models_dir(&app)?, &model_id)
        .ok_or_else(|| format!("Model {} not found in catalog", model_id))?;

    let _op = ops.0.lock().await;

    let freed = {
        let mut s = state.lock().await;
        // Already selected (loaded, or checked out by a running reply):
        // nothing to do. Avoids re-reading gigabytes for no reason. Checked
        // after waiting, so asking again for the model a load in progress
        // was reading does not read it twice.
        if s.model.is_active(&model_id) {
            return Ok(());
        }
        // Free the previous model BEFORE reading the new one so two models
        // are never held in memory at once. Stops a reply that is using it.
        s.model.clear()
    };
    drop(freed);
    // A reply that was using the old model gives it back when it sees the
    // cancel; read the new one only after that.
    wait_for_release(&state).await;

    let model_path = models_dir(&app)?.join(&model_id).join("model.gguf");
    if !model_path.exists() {
        return Err(format!("Model file not found for {}", catalog_entry.name));
    }

    let current = settings::load(&app)?;
    let options = LoadOptions {
        context_length: context_length_for(
            current.context_size,
            catalog_entry.context_length as u32,
            device::total_memory_bytes(),
        ),
        threads: if current.threads > 0 { current.threads } else { device::inference_threads() },
        kv_cache_quant: current.kv_cache_quant,
        flash_attention: current.flash_attention,
        gpu_layers: current.gpu_layers,
        cache_dir: app.path().app_cache_dir().ok(),
    };

    info!("Loading model: {} ({})", catalog_entry.name, model_id);

    // Opening the file and allocating the context is blocking work.
    let mid = model_id.clone();
    let sampling = catalog_entry.sampling;
    let loaded = tokio::task::spawn_blocking(move || {
        engine::load_model_from_disk(&mid, &model_path, sampling, options)
    })
    .await
    .map_err(|e| format!("Loading task failed: {}", e))??;

    // Trust the model's own template over the catalog about whether
    // reasoning can be switched.
    let reasoning = match (catalog_entry.reasoning, loaded.supports_thinking_switch()) {
        (Reasoning::Always, _) => Reasoning::Always,
        (_, true) => Reasoning::Optional,
        (_, false) => Reasoning::None,
    };

    let active = ActiveModel {
        id: model_id.clone(),
        name: catalog_entry.name.clone(),
        reasoning,
        context_length: loaded.context_length,
        threads: loaded.threads,
        kv_cache_quant: loaded.kv_cache_quant.clone(),
        flash_attention: loaded.flash_attention,
        gpu_layers: loaded.gpu_layers,
    };
    // Nothing else can have filled the slot while `ModelOps` was held.
    let replaced = state.lock().await.model.set_ready(active, loaded);
    drop(replaced);
    info!("Model loaded and ready");

    // Persist last used model. Goes through the shared patch path so it
    // cannot be overwritten by a concurrent settings write.
    let mut patch = Map::new();
    patch.insert("last_model_id".to_string(), json!(model_id));
    if let Err(e) = settings::patch(&app, patch) {
        log::warn!("Could not persist last model: {}", e);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::context_length_for;

    #[test]
    fn context_follows_setting_then_memory() {
        let gb = 1_000_000_000u64;
        // An explicit setting always wins.
        assert_eq!(context_length_for(16_384, 8192, Some(4 * gb)), 16_384);
        // Automatic: the model default, halved on small devices.
        assert_eq!(context_length_for(0, 8192, Some(4 * gb)), 4096);
        assert_eq!(context_length_for(0, 8192, Some(8 * gb)), 8192);
        // Unknown RAM (desktop) is not treated as small.
        assert_eq!(context_length_for(0, 8192, None), 8192);
        assert_eq!(context_length_for(0, 4096, Some(12 * gb)), 4096);
    }
}
