use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use chrono::{DateTime, Utc};
use log::info;
use serde::{Deserialize, Serialize};
use tokio::fs;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Conversation {
    pub id: String,
    pub title: String,
    pub model_id: String,
    pub model_name: String,
    /// Character active when this conversation was last saved. Optional for
    /// back-compat with conversations stored before the field existed.
    #[serde(default)]
    pub character_id: Option<String>,
    #[serde(default)]
    pub character_name: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub messages: Vec<ChatMessage>,
}

/// One regenerated alternative for an assistant reply.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MessageVariant {
    pub content: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sources: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stop_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thought_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: MessageRole,
    pub content: String,
    pub timestamp: DateTime<Utc>,
    /// The model's reasoning for this reply, when it produced any. Shown
    /// collapsed in the chat; never sent back to the model.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<String>,
    /// What connectors this reply looked at, shown under it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sources: Option<Vec<String>>,
    /// How generation ended, so a cut-off reply can still be continued after
    /// the chat is reopened.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stop_reason: Option<String>,
    /// How long the model thought before answering, in milliseconds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thought_ms: Option<u64>,
    /// Regenerated alternative replies for `< 1 / N >` branch switching.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variants: Option<Vec<MessageVariant>>,
    /// Index of the active entry in `variants`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_variant: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MessageRole {
    User,
    Assistant,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConversationMeta {
    pub id: String,
    pub title: String,
    pub model_name: String,
    #[serde(default)]
    pub character_id: Option<String>,
    #[serde(default)]
    pub character_name: Option<String>,
    pub updated_at: String,
    /// Excerpt around a search hit inside a message. Only set by search.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
}

pub async fn get_chats_dir(base: &Path) -> Result<std::path::PathBuf, String> {
    let dir = base.join("chats");
    fs::create_dir_all(&dir).await.map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Validate that a conversation id is a safe filename component.
///
/// The frontend always supplies UUIDs (or a few legacy hashes), but the id is
/// crossing a process boundary into the filesystem. Without this check, a
/// crafted id like `"../../etc/passwd"` would resolve outside the chats
/// directory in `chats_dir.join(format!("{id}.json"))`. We accept only
/// `[A-Za-z0-9_-]` and bound the length so an attacker can't smuggle path
/// separators, NUL bytes, or oversized filenames.
fn validate_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid conversation id".into());
    }
    if !id
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Invalid conversation id".into());
    }
    Ok(())
}

/// The fields needed to list a conversation. Deserialising into this
/// instead of `Conversation` lets serde skip over the message bodies, so
/// listing does not allocate every message of every chat.
#[derive(Debug, Clone, Deserialize)]
struct ConversationHeader {
    id: String,
    title: String,
    model_name: String,
    #[serde(default)]
    character_id: Option<String>,
    #[serde(default)]
    character_name: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl ConversationHeader {
    fn into_meta(self, snippet: Option<String>) -> ConversationMeta {
        ConversationMeta {
            id: self.id,
            title: self.title,
            model_name: self.model_name,
            character_id: self.character_id,
            character_name: self.character_name,
            updated_at: self.updated_at.to_rfc3339(),
            snippet,
        }
    }
}

/// The conversation files in the folder. Their contents are read one at a
/// time by the callers, so a long history is never all in memory at once.
async fn json_files(chats_dir: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    if !chats_dir.exists() {
        return Ok(files);
    }
    let mut entries = fs::read_dir(chats_dir).await.map_err(|e| e.to_string())?;
    while let Some(entry) = entries.next_entry().await.map_err(|e| e.to_string())? {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("json") {
            files.push(path);
        }
    }
    Ok(files)
}

/// When a file was last written, and its length. A save always writes a new
/// file (temp file, then rename), so an unchanged stamp means unchanged text.
type FileStamp = (SystemTime, u64);

type HeaderCache = Mutex<HashMap<PathBuf, (FileStamp, ConversationHeader)>>;

/// Headers of the conversation files already read, so listing the chats
/// (which the sidebar does after every save) reads only what changed.
fn header_cache() -> &'static HeaderCache {
    static CACHE: OnceLock<HeaderCache> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

async fn file_stamp(path: &Path) -> Option<FileStamp> {
    let meta = fs::metadata(path).await.ok()?;
    Some((meta.modified().ok()?, meta.len()))
}

/// The header of one conversation file, from the cache when the file has
/// not changed since it was read. `None` when the file is gone or unreadable.
async fn read_header(path: &Path) -> Option<ConversationHeader> {
    let stamp = file_stamp(path).await?;
    let cached = {
        let cache = header_cache().lock().unwrap_or_else(|e| e.into_inner());
        cache.get(path).filter(|(seen, _)| *seen == stamp).map(|(_, header)| header.clone())
    };
    if cached.is_some() {
        return cached;
    }
    let data = fs::read_to_string(path).await.ok()?;
    let header = serde_json::from_str::<ConversationHeader>(&data).ok()?;
    // Stored under the stamp read before the text: if the file changed in
    // between, the stamps differ next time and it is simply read again.
    remember_header(path, stamp, header.clone());
    Some(header)
}

fn remember_header(path: &Path, stamp: FileStamp, header: ConversationHeader) {
    let mut cache = header_cache().lock().unwrap_or_else(|e| e.into_inner());
    cache.insert(path.to_path_buf(), (stamp, header));
}

fn forget_header(path: &Path) {
    let mut cache = header_cache().lock().unwrap_or_else(|e| e.into_inner());
    cache.remove(path);
}

pub async fn list_conversations(chats_dir: &Path) -> Result<Vec<ConversationMeta>, String> {
    let mut result = Vec::new();
    for path in json_files(chats_dir).await? {
        if let Some(header) = read_header(&path).await {
            result.push(header.into_meta(None));
        }
    }
    result.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(result)
}

/// Lowercase for matching, one character at a time, folding the Greek final
/// sigma into the plain one (whole-string lowercasing picks between them by
/// position, which a per-character pass cannot).
fn fold_char(c: char, out: &mut String) {
    for lower in c.to_lowercase() {
        out.push(if lower == 'ς' { 'σ' } else { lower });
    }
}

/// Cut a short excerpt around the first match, on character boundaries.
fn snippet_around(content: &str, query_lower: &str) -> Option<String> {
    let mut query = String::with_capacity(query_lower.len());
    query_lower.chars().for_each(|c| fold_char(c, &mut query));
    if query.is_empty() {
        return None;
    }
    // Lowercasing can turn one character into several ('İ' becomes two), so
    // a position in the lowercased copy is not one in the original. Keep,
    // for every byte of the copy, the original character it came from.
    let mut lower = String::with_capacity(content.len());
    let mut origin: Vec<usize> = Vec::with_capacity(content.len());
    for (index, c) in content.chars().enumerate() {
        fold_char(c, &mut lower);
        origin.resize(lower.len(), index);
    }
    let byte_pos = lower.find(&query)?;
    let match_char = origin[byte_pos];
    let match_end = origin[byte_pos + query.len() - 1] + 1;
    let chars: Vec<char> = content.chars().collect();
    let start = match_char.saturating_sub(40).min(chars.len());
    let end = (match_end + 60).min(chars.len());
    let mut out: String = chars[start..end]
        .iter()
        .map(|c| if c.is_whitespace() { ' ' } else { *c })
        .collect();
    if start > 0 {
        out.insert(0, '…');
    }
    if end < chars.len() {
        out.push('…');
    }
    Some(out)
}

/// Find conversations whose title or any message contains `query`
/// (case-insensitive). Message hits carry a snippet for display.
pub async fn search_conversations(
    chats_dir: &Path,
    query: &str,
) -> Result<Vec<ConversationMeta>, String> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() {
        return list_conversations(chats_dir).await;
    }

    let mut result = Vec::new();
    for path in json_files(chats_dir).await? {
        let Ok(data) = fs::read_to_string(&path).await else {
            continue;
        };
        let Ok(conv) = serde_json::from_str::<Conversation>(&data) else {
            continue;
        };
        drop(data);
        let snippet = conv
            .messages
            .iter()
            .find_map(|m| snippet_around(&m.content, &needle));
        if snippet.is_none() && !conv.title.to_lowercase().contains(&needle) {
            continue;
        }
        result.push(ConversationMeta {
            id: conv.id,
            title: conv.title,
            model_name: conv.model_name,
            character_id: conv.character_id,
            character_name: conv.character_name,
            updated_at: conv.updated_at.to_rfc3339(),
            snippet,
        });
    }

    result.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(result)
}

pub async fn load_conversation(chats_dir: &Path, id: &str) -> Result<Option<Conversation>, String> {
    validate_id(id)?;
    let path = chats_dir.join(format!("{}.json", id));
    if !path.exists() {
        return Ok(None);
    }
    let data = fs::read_to_string(&path).await.map_err(|e| e.to_string())?;
    let conv = serde_json::from_str(&data).map_err(|e| e.to_string())?;
    Ok(Some(conv))
}

pub async fn load_all(chats_dir: &Path) -> Result<Vec<Conversation>, String> {
    let mut all = Vec::new();
    for path in json_files(chats_dir).await? {
        if let Ok(data) = fs::read_to_string(&path).await {
            if let Ok(conv) = serde_json::from_str::<Conversation>(&data) {
                all.push(conv);
            }
        }
    }
    Ok(all)
}

/// Ceilings for what one conversation may hold on disk. The app itself stays
/// far below them (a reply is at most 8192 tokens, a draft 16k characters);
/// they exist for conversations that arrive in an imported backup, where a
/// single huge line would otherwise freeze the chat view that renders it.
const MAX_TITLE: usize = 200;
const MAX_REF: usize = 128;
const MAX_MESSAGES: usize = 10_000;
const MAX_MESSAGE_BYTES: usize = 128 * 1024;

/// Sources kept per reply, and the length of each name.
const MAX_SOURCES: usize = 12;
const MAX_SOURCE_BYTES: usize = 300;
const MAX_VARIANTS: usize = 32;

fn bound_reply_fields(
    content: &mut String,
    reasoning: &mut Option<String>,
    sources: &mut Option<Vec<String>>,
    stop_reason: &mut Option<String>,
) {
    use crate::settings::truncate_in_place;

    truncate_in_place(content, MAX_MESSAGE_BYTES);
    if let Some(r) = reasoning.as_mut() {
        truncate_in_place(r, MAX_MESSAGE_BYTES);
    }
    if let Some(sources) = sources.as_mut() {
        sources.truncate(MAX_SOURCES);
        for source in sources.iter_mut() {
            truncate_in_place(source, MAX_SOURCE_BYTES);
        }
    }
    if let Some(reason) = stop_reason.as_mut() {
        truncate_in_place(reason, MAX_SOURCE_BYTES);
    }
}

/// Clamp a conversation to the ceilings above, keeping the newest messages,
/// and pull timestamps from the future back to now (a future `updated_at`
/// would pin a conversation to the top of the list forever).
fn bound(conv: &mut Conversation) {
    use crate::settings::truncate_in_place;

    truncate_in_place(&mut conv.title, MAX_TITLE);
    truncate_in_place(&mut conv.model_id, MAX_REF);
    truncate_in_place(&mut conv.model_name, MAX_REF);
    for field in [&mut conv.character_id, &mut conv.character_name] {
        if let Some(v) = field.as_mut() {
            truncate_in_place(v, MAX_REF);
        }
    }
    if conv.messages.len() > MAX_MESSAGES {
        conv.messages.drain(..conv.messages.len() - MAX_MESSAGES);
    }
    let now = Utc::now();
    for msg in conv.messages.iter_mut() {
        bound_reply_fields(&mut msg.content, &mut msg.reasoning, &mut msg.sources, &mut msg.stop_reason);
        if let Some(variants) = msg.variants.as_mut() {
            variants.truncate(MAX_VARIANTS);
            for variant in variants.iter_mut() {
                bound_reply_fields(
                    &mut variant.content,
                    &mut variant.reasoning,
                    &mut variant.sources,
                    &mut variant.stop_reason,
                );
            }
            if variants.is_empty() {
                msg.variants = None;
                msg.active_variant = None;
            } else if let Some(idx) = msg.active_variant.as_mut() {
                *idx = (*idx).min(variants.len() - 1);
            }
        } else {
            msg.active_variant = None;
        }
        msg.timestamp = msg.timestamp.min(now);
    }
    conv.created_at = conv.created_at.min(now);
    conv.updated_at = conv.updated_at.min(now);
}

pub async fn save_conversation(chats_dir: &Path, conversation: &Conversation) -> Result<(), String> {
    validate_id(&conversation.id)?;
    fs::create_dir_all(chats_dir).await.map_err(|e| e.to_string())?;
    let path = chats_dir.join(format!("{}.json", conversation.id));

    // A conversation is created once. Callers resend the whole object on
    // every save, so keep the original creation time from disk.
    let mut to_write = conversation.clone();
    bound(&mut to_write);
    if let Some(header) = read_header(&path).await {
        to_write.created_at = header.created_at;
    }

    let data = serde_json::to_string_pretty(&to_write).map_err(|e| e.to_string())?;
    // Write to a temp file and rename, so a crash mid-write cannot leave a
    // truncated conversation behind.
    let tmp = temp_path(chats_dir, &conversation.id);
    if let Err(e) = fs::write(&tmp, data).await {
        let _ = fs::remove_file(&tmp).await;
        return Err(e.to_string());
    }
    if let Err(e) = fs::rename(&tmp, &path).await {
        let _ = fs::remove_file(&tmp).await;
        return Err(e.to_string());
    }
    // The cached header, if any, no longer matches the file's stamp, so the
    // next listing reads this one file again.
    Ok(())
}

/// A temp file name no other save uses. Two saves of one chat can run at
/// once (a rename from the sidebar during a reply's checkpoint save); with a
/// shared name one could rename the other's half-written file into place,
/// and then fail itself.
fn temp_path(chats_dir: &Path, id: &str) -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    chats_dir.join(format!("{id}.{}-{n}.json.tmp", std::process::id()))
}


pub async fn delete_conversation(chats_dir: &Path, id: &str) -> Result<(), String> {
    validate_id(id)?;
    let path = chats_dir.join(format!("{}.json", id));
    if path.exists() {
        fs::remove_file(&path).await.map_err(|e| e.to_string())?;
        info!("Deleted conversation: {}", id);
    }
    forget_header(&path);
    Ok(())
}

pub async fn clear_all(chats_dir: &Path) -> Result<(), String> {
    if chats_dir.exists() {
        fs::remove_dir_all(chats_dir).await.map_err(|e| e.to_string())?;
        fs::create_dir_all(chats_dir).await.map_err(|e| e.to_string())?;
        header_cache().lock().unwrap_or_else(|e| e.into_inner()).clear();
        info!("Cleared all conversations");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        bound, list_conversations, save_conversation, snippet_around, temp_path, validate_id,
        ChatMessage, Conversation, MessageRole, MAX_MESSAGES, MAX_MESSAGE_BYTES,
    };
    use chrono::{Duration, Utc};
    use std::path::PathBuf;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("neurix-chats-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn conversation(id: &str, title: &str) -> Conversation {
        let now = Utc::now();
        Conversation {
            id: id.to_string(),
            title: title.to_string(),
            model_id: "m".to_string(),
            model_name: "M".to_string(),
            character_id: None,
            character_name: None,
            created_at: now,
            updated_at: now,
            messages: Vec::new(),
        }
    }

    #[test]
    fn listing_follows_every_save_and_keeps_the_creation_time() {
        let dir = temp_dir("list");
        tauri::async_runtime::block_on(async {
            let mut first = conversation("c1", "First");
            first.created_at = Utc::now() - Duration::days(3);
            save_conversation(&dir, &first).await.unwrap();
            save_conversation(&dir, &conversation("c2", "Second")).await.unwrap();
            let titles: Vec<String> =
                list_conversations(&dir).await.unwrap().into_iter().map(|m| m.title).collect();
            assert_eq!(titles.len(), 2);

            // Renamed, and listed again: the cached header must not win.
            let mut renamed = conversation("c1", "Renamed chat");
            renamed.updated_at = Utc::now() + Duration::seconds(-1);
            save_conversation(&dir, &renamed).await.unwrap();
            let list = list_conversations(&dir).await.unwrap();
            let c1 = list.iter().find(|m| m.id == "c1").unwrap();
            assert_eq!(c1.title, "Renamed chat");

            // The first save's creation time survived the resave.
            let text = std::fs::read_to_string(dir.join("c1.json")).unwrap();
            let stored: Conversation = serde_json::from_str(&text).unwrap();
            assert_eq!(stored.created_at, first.created_at);
        });
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_saves_of_one_chat_use_their_own_temp_files() {
        let dir = temp_dir("race");
        assert_ne!(temp_path(&dir, "c1"), temp_path(&dir, "c1"));
        tauri::async_runtime::block_on(async {
            let a = conversation("c1", "A");
            let b = conversation("c1", "B");
            let (ra, rb) = tokio::join!(save_conversation(&dir, &a), save_conversation(&dir, &b));
            assert!(ra.is_ok() && rb.is_ok(), "{ra:?} {rb:?}");
        });
        let text = std::fs::read_to_string(dir.join("c1.json")).unwrap();
        let stored: Conversation = serde_json::from_str(&text).unwrap();
        assert!(stored.title == "A" || stored.title == "B");
        let leftovers = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(leftovers, 1, "temp files left behind");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn snippet_stays_on_the_match_when_lowercasing_adds_characters() {
        // 'İ' lowercases to two characters; 120 of them pushed the excerpt
        // 120 characters past the match, so it showed none of it.
        let content = format!("{}glacier", "İ".repeat(120));
        let snip = snippet_around(&content, "glacier").unwrap();
        assert!(snip.contains("glacier"), "{snip}");
        // Greek final sigma, written either way, still matches.
        assert!(snippet_around("ΟΔΟΣ ΚΑΡΑΚΟΡΑΜ", "οδος").is_some());
        assert!(snippet_around("οδοσ", "οδος").is_some());
    }

    #[test]
    fn bound_clamps_an_imported_conversation() {
        let future = Utc::now() + Duration::days(3650);
        let msg = |content: String| ChatMessage {
            role: MessageRole::User,
            content,
            timestamp: future,
            reasoning: None,
            sources: None,
            stop_reason: None,
            thought_ms: None,
            variants: None,
            active_variant: None,
        };
        let mut messages: Vec<ChatMessage> = (0..MAX_MESSAGES).map(|i| msg(i.to_string())).collect();
        messages.push(msg("[".repeat(1_000_000)));
        let mut conv = Conversation {
            id: "c1".to_string(),
            title: "t".repeat(10_000),
            model_id: "m".to_string(),
            model_name: "m".to_string(),
            character_id: None,
            character_name: None,
            created_at: future,
            updated_at: future,
            messages,
        };
        bound(&mut conv);
        assert_eq!(conv.messages.len(), MAX_MESSAGES);
        // The oldest message went, the newest (huge) one was kept and cut.
        assert_eq!(conv.messages[0].content, "1");
        assert_eq!(conv.messages.last().unwrap().content.len(), MAX_MESSAGE_BYTES);
        assert!(conv.title.len() <= 200);
        assert!(conv.updated_at <= Utc::now());
        assert!(conv.messages[0].timestamp <= Utc::now());
    }

    #[test]
    fn snippet_marks_truncation() {
        let text = format!("{}needle{}", "a".repeat(100), "b".repeat(100));
        let snip = snippet_around(&text, "needle").unwrap();
        assert!(snip.starts_with('…') && snip.ends_with('…'));
        assert!(snip.contains("needle"));
    }

    #[test]
    fn snippet_is_case_insensitive_and_unicode_safe() {
        assert!(snippet_around("Ünïcödé Karakoram highway", "karakoram").is_some());
        assert!(snippet_around("nothing here", "glacier").is_none());
    }

    #[test]
    fn accepts_uuid() {
        assert!(validate_id("3f29c5d4-9c4e-4a7b-9a4c-1234567890ab").is_ok());
    }

    #[test]
    fn accepts_hex_and_underscore() {
        assert!(validate_id("abc_DEF-123").is_ok());
    }

    #[test]
    fn rejects_traversal() {
        assert!(validate_id("../../etc/passwd").is_err());
        assert!(validate_id("..").is_err());
        assert!(validate_id("a/b").is_err());
        assert!(validate_id("a\\b").is_err());
    }

    #[test]
    fn rejects_empty_and_oversized() {
        assert!(validate_id("").is_err());
        assert!(validate_id(&"a".repeat(129)).is_err());
    }

    #[test]
    fn rejects_nul_and_punctuation() {
        assert!(validate_id("abc\0").is_err());
        assert!(validate_id("a.b").is_err());
        assert!(validate_id("a b").is_err());
    }
}
