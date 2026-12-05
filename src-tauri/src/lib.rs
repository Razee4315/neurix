use log::info;
#[cfg(not(target_os = "android"))]
use std::env;

mod characters;
mod chat;
mod commands;
mod device;
#[cfg(desktop)]
mod documents;
mod folder_index;
mod folder_search;
mod imap_lite;
mod inference;
mod model_slot;
mod models;
mod settings;
mod state;
mod workspace;

/// Verbose logs in development; quiet in release builds, where Debug output
/// only costs battery and fills logcat.
fn default_log_level() -> log::LevelFilter {
    if cfg!(debug_assertions) {
        log::LevelFilter::Debug
    } else {
        log::LevelFilter::Info
    }
}

/// When started as the document helper, do that job and return its exit
/// code. `documents` explains why this is a separate process.
#[cfg(desktop)]
pub fn document_helper() -> Option<i32> {
    let mut args = env::args().skip(1);
    (args.next()? == documents::HELPER_FLAG).then(|| documents::run_helper(&args.next().unwrap_or_default()))
}

#[cfg(mobile)]
pub fn document_helper() -> Option<i32> {
    None
}

use commands::{
    character_cmds::get_preset_characters,
    chat_cmds::{benchmark_model, get_active_model, run_inference, stop_inference, unload_model},
    connector_cmds::{github_fetch, gmail_fetch, pick_folder, read_folder, search_folder},
    data_cmds::{export_data_to_file, import_data_from_file},
    file_cmds::{
        check_workspace_file, open_page_in_browser, open_workspace_file, save_file_as, write_workspace_file,
    },
    history_cmds::{
        clear_all_conversations, delete_conversation, get_conversations, load_conversation,
        save_conversation, search_conversations,
    },
    hub_cmds::{add_hf_model, inspect_hf_link},
    model_cmds::{
        cancel_download, delete_model, download_model, get_active_downloads,
        get_downloaded_models, get_model_catalog, get_partial_downloads, load_model,
    },
    settings_cmds::{
        check_available_space, get_available_space, get_device_info, get_settings,
        get_storage_info, patch_settings, reset_settings,
    },
};
use state::{ModelOps, SharedState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "android")]
    {
        android_logger::init_once(
            android_logger::Config::default()
                .with_max_level(default_log_level())
                .with_tag("Neurix"),
        );
    }

    #[cfg(not(target_os = "android"))]
    {
        let log_level = env::var("RUST_LOG")
            .ok()
            .and_then(|s| s.parse::<log::LevelFilter>().ok())
            .unwrap_or_else(default_log_level);
        let _ = simple_logger::SimpleLogger::new()
            .with_level(log_level)
            .init();
    }

    info!("Starting Neurix");

    let app_state = SharedState::default();

    tauri::Builder::default()
        .manage(app_state)
        .manage(ModelOps::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        // The fs plugin stays as a Rust-only library for backup file IO
        // (dialogs return content:// URLs on Android). It deliberately gets
        // NO capability: the webview cannot call it.
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            get_model_catalog,
            inspect_hf_link,
            add_hf_model,
            download_model,
            cancel_download,
            get_downloaded_models,
            get_active_downloads,
            delete_model,
            get_partial_downloads,
            load_model,
            unload_model,
            get_active_model,
            run_inference,
            stop_inference,
            benchmark_model,
            search_conversations,
            get_conversations,
            load_conversation,
            save_conversation,
            delete_conversation,
            clear_all_conversations,
            get_settings,
            patch_settings,
            reset_settings,
            get_storage_info,
            check_available_space,
            get_available_space,
            get_device_info,
            export_data_to_file,
            import_data_from_file,
            get_preset_characters,
            pick_folder,
            read_folder,
            search_folder,
            gmail_fetch,
            github_fetch,
            save_file_as,
            check_workspace_file,
            write_workspace_file,
            open_workspace_file,
            open_page_in_browser,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Neurix")
}
