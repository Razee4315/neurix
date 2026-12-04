use tauri::{AppHandle, Manager};

use crate::chat::storage::{self, Conversation, ConversationMeta};

#[tauri::command]
pub async fn get_conversations(app: AppHandle) -> Result<Vec<ConversationMeta>, String> {
    let chats_dir = storage::get_chats_dir(
        &app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    ).await?;
    storage::list_conversations(&chats_dir).await
}

#[tauri::command]
pub async fn search_conversations(
    app: AppHandle,
    query: String,
) -> Result<Vec<ConversationMeta>, String> {
    let chats_dir = storage::get_chats_dir(
        &app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    ).await?;
    storage::search_conversations(&chats_dir, &query).await
}

#[tauri::command]
pub async fn load_conversation(app: AppHandle, id: String) -> Result<Option<Conversation>, String> {
    let chats_dir = storage::get_chats_dir(
        &app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    ).await?;
    storage::load_conversation(&chats_dir, &id).await
}

#[tauri::command]
pub async fn save_conversation(app: AppHandle, conversation: Conversation) -> Result<(), String> {
    let chats_dir = storage::get_chats_dir(
        &app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    ).await?;
    storage::save_conversation(&chats_dir, &conversation).await
}

#[tauri::command]
pub async fn delete_conversation(app: AppHandle, id: String) -> Result<(), String> {
    let chats_dir = storage::get_chats_dir(
        &app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    ).await?;
    storage::delete_conversation(&chats_dir, &id).await?;
    // The prompt cache holds the last chat's text as tokens, and it may be
    // this one. A deleted chat must not survive there.
    clear_prompt_cache(&app).await
}

#[tauri::command]
pub async fn clear_all_conversations(app: AppHandle) -> Result<(), String> {
    let chats_dir = storage::get_chats_dir(
        &app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    ).await?;
    storage::clear_all(&chats_dir).await?;
    let prompt = clear_prompt_cache(&app).await;
    // Text read from connected folders is kept for search; it goes too.
    let folders = clear_folder_index(&app).await;
    prompt.and(folders)
}

pub(super) async fn clear_prompt_cache(app: &AppHandle) -> Result<(), String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    tokio::task::spawn_blocking(move || crate::inference::engine::clear_prompt_cache(&dir))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

async fn clear_folder_index(app: &AppHandle) -> Result<(), String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    tokio::task::spawn_blocking(move || crate::folder_index::remove(&dir))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
