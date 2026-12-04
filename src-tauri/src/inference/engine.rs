//! Text generation on llama.cpp.
//!
//! One model and one context are kept loaded for the life of a chat. The
//! context remembers the tokens it has already processed, so each new message
//! only pays for the text that was added since the last reply — time to the
//! first word no longer grows with the length of the conversation.

use std::ffi::{c_char, c_void, CStr};
use std::fs;
use std::io::{self, Read};
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

use llama_cpp_2::context::params::{KvCacheType, LlamaContextParams};
use llama_cpp_2::context::LlamaContext;
use llama_cpp_2::llama_backend::LlamaBackend;
use llama_cpp_2::llama_batch::LlamaBatch;
use llama_cpp_2::model::params::LlamaModelParams;
use llama_cpp_2::model::LlamaModel;
use llama_cpp_2::sampling::LlamaSampler;
use llama_cpp_2::token::LlamaToken;
use llama_cpp_2::{LlamaStateSeqFlags, SeqState};
use llama_cpp_sys_2::{LLAMA_FLASH_ATTN_TYPE_DISABLED, LLAMA_FLASH_ATTN_TYPE_ENABLED};
use log::{error, info, warn};
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;

use super::stream::{self, Chunk, ReplyFilter, Utf8Assembler};
use super::template::{ChatMessage, ChatTemplate};
use crate::models::catalog::SamplingDefaults;

/// Tokens fed to the model per decode call while reading the prompt. Also
/// the granularity of cancellation and progress reports during that phase.
const PROMPT_BATCH: usize = 128;
/// Room kept free in the context for template tokens that are not counted
/// precisely (the generation prompt, an end-of-turn token).
const CONTEXT_MARGIN: usize = 16;
/// Extra reply budget when the model reasons before answering, so thinking
/// does not use up the whole reply.
const REASONING_BUDGET: u32 = 2048;
/// Minimum reply tokens required when continuing an existing reply
/// (`assistant_prefix`), so long partial generations can finish using the
/// remaining context instead of failing prompt-fit checks.
const MIN_CONTINUE_RESERVE: usize = 128;
/// Snapshots kept per conversation (see [`Checkpoint`]). One is taken per
/// turn; a few are kept so editing a recent message can still rewind.
const MAX_CHECKPOINTS: usize = 4;
/// After history has to be trimmed, trim down to this share of the budget
/// rather than to the brim. The next several turns then fit without
/// trimming again, which keeps the processed-token cache valid.
const TRIM_TARGET_PERCENT: usize = 70;

/// Why generation ended. Sent to the UI so it can tell a finished answer
/// from one that was cut short.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StopReason {
    /// The model ended its turn.
    Eos,
    /// The reply hit the token limit, or the context window is full.
    Length,
    /// The user pressed stop.
    Cancelled,
    /// The model fell into an endless loop.
    Repetition,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event", content = "data")]
pub enum InferenceEvent {
    /// The conversation is being read. Sent before the first word when
    /// there is enough new text for the wait to be noticeable.
    PromptProgress { processed: usize, total: usize },
    /// A piece of the model's reasoning (shown collapsed).
    ReasoningGenerated { token: String },
    /// A piece of the answer.
    TokenGenerated { token: String, tokens_per_second: f32 },
    GenerationComplete {
        total_tokens: usize,
        duration_ms: u64,
        stop_reason: StopReason,
        /// Size of the prompt, and how much of it was already cached.
        prompt_tokens: usize,
        cached_tokens: usize,
        /// Time spent reading the prompt before the first token.
        prompt_ms: u64,
    },
    ContextTrimmed { pairs_dropped: usize },
    Error { message: String },
}

/// Figures from one generation, for the speed test and the logs.
#[derive(Debug, Clone, Default, Serialize)]
pub struct GenerationStats {
    pub prompt_tokens: usize,
    pub cached_tokens: usize,
    pub prompt_ms: u64,
    pub generated_tokens: usize,
    pub generation_ms: u64,
}

pub struct GenerationRequest {
    pub system_prompt: String,
    /// Earlier (user, assistant) exchanges, oldest first.
    pub history: Vec<(String, String)>,
    pub user_message: String,
    /// Text the assistant already produced for this turn; generation
    /// continues it instead of starting a new reply.
    pub assistant_prefix: Option<String>,
    pub max_tokens: u32,
    pub temperature: f32,
    pub top_p: f32,
    /// Ask the model to reason first. Ignored by models that cannot.
    pub enable_thinking: bool,
}

pub struct LoadOptions {
    /// Context window to allocate, in tokens.
    pub context_length: u32,
    pub threads: u32,
    pub kv_cache_quant: String,
    pub flash_attention: bool,
    pub gpu_layers: u32,
    pub cache_dir: Option<PathBuf>,
}

impl Default for LoadOptions {
    fn default() -> Self {
        let settings = crate::settings::Settings::default();
        Self {
            context_length: 4096,
            threads: 4,
            kv_cache_quant: settings.kv_cache_quant,
            flash_attention: settings.flash_attention,
            gpu_layers: settings.gpu_layers,
            cache_dir: None,
        }
    }
}

const PROMPT_STATE: &str = "prompt_state.bin";
const PROMPT_META: &str = "prompt_state.meta.json";
const PROMPT_STATE_TEMP: &str = "prompt_state.bin.tmp";
const PROMPT_META_TEMP: &str = "prompt_state.meta.json.tmp";
// Serializes cache access and invalidates writes from replies begun before a clear.
static PROMPT_CACHE_EPOCH: Mutex<u64> = Mutex::new(0);
/// New conversation tokens needed before the prompt cache is written again.
/// A write dumps the whole context state (tens to hundreds of MB on a long
/// chat), so it is not worth repeating for every short follow-up.
const PROMPT_CACHE_MIN_GROWTH: usize = 512;

/// The conversation prefix last written to the prompt cache, and the cache
/// epoch it was written under (a clear bumps the epoch and empties the disk).
struct SavedPrompt {
    epoch: u64,
    prefix: Vec<LlamaToken>,
}

/// Whether writing `stable` to the prompt cache is worth its cost, given
/// what is already on disk: only once it holds at least
/// [`PROMPT_CACHE_MIN_GROWTH`] tokens the disk copy does not.
fn worth_saving(on_disk: &[LlamaToken], stable: &[LlamaToken]) -> bool {
    stable.len().saturating_sub(common_prefix(on_disk, stable)) >= PROMPT_CACHE_MIN_GROWTH
}

pub fn prompt_cache_epoch() -> Option<u64> {
    PROMPT_CACHE_EPOCH.try_lock().ok().map(|epoch| *epoch)
}

#[derive(Serialize, Deserialize, PartialEq)]
struct PromptCacheKey {
    model_id: String,
    context_length: usize,
    kv_cache_quant: String,
    flash_attention: bool,
    gpu_layers: u32,
}

#[derive(Serialize, Deserialize)]
struct PromptCacheMeta {
    key: PromptCacheKey,
    // The portion of the prompt before the assistant marker is shared by
    // later turns even when the template or UI removes generated reasoning.
    prefix: Vec<i32>,
}

pub fn clear_prompt_cache(dir: &Path) -> io::Result<()> {
    let mut epoch = PROMPT_CACHE_EPOCH.lock().map_err(|err| io::Error::other(err.to_string()))?;
    *epoch = epoch.wrapping_add(1);
    let mut result = Ok(());
    for name in [PROMPT_META, PROMPT_STATE, PROMPT_META_TEMP, PROMPT_STATE_TEMP] {
        if let Err(err) = fs::remove_file(dir.join(name)) {
            if err.kind() != io::ErrorKind::NotFound {
                result = Err(err);
            }
        }
    }
    result
}

/// The model plus the context created from it.
struct Session {
    // Field order matters: fields drop in declaration order, and the context
    // must be freed before the model it points into.
    ctx: LlamaContext<'static>,
    model: Box<LlamaModel>,
}

/// Remembers how much history was cut for the current conversation, so the
/// same cut is applied on the next turn. Re-deciding from scratch each time
/// would move the cut point and force the whole prompt to be re-read.
struct TrimState {
    conversation: u64,
    dropped: usize,
    /// How many exchanges the conversation had when the cut was made.
    seen: usize,
}

impl TrimState {
    /// The cut to start from for a request, or 0 if it is not a later turn
    /// of the same conversation. A conversation only grows, so a shorter
    /// history means a different chat that happens to open with the same
    /// message (or one whose messages were deleted): start over.
    fn carried(state: Option<&TrimState>, conversation: u64, history_len: usize) -> usize {
        match state {
            Some(s) if s.conversation == conversation && history_len >= s.seen => s.dropped,
            _ => 0,
        }
    }
}

/// A snapshot of the model's running state after `pos` tokens.
///
/// A plain transformer can forget the tail of what it has read: its memory
/// is a list of per-token entries, and the last ones are simply dropped.
/// Hybrid and recurrent models (Qwen 3.5, LFM 2) fold everything they read
/// into one running state, which cannot be "un-read". To go back they need
/// a copy of that state from the point to return to.
struct Checkpoint {
    pos: usize,
    state: SeqState,
}

pub struct LoadedModel {
    pub id: String,
    pub context_length: usize,
    pub threads: u32,
    pub kv_cache_quant: String,
    pub flash_attention: bool,
    pub gpu_layers: u32,
    cache_dir: Option<PathBuf>,
    session: Session,
    template: ChatTemplate,
    sampling: SamplingDefaults,
    /// Exactly the tokens the context currently holds, in order.
    cached: Vec<LlamaToken>,
    trim: Option<TrimState>,
    /// Whether this model needs [`Checkpoint`]s to rewind.
    checkpointing: bool,
    /// Snapshots along `cached`, oldest (smallest `pos`) first.
    checkpoints: Vec<Checkpoint>,
    /// What the prompt cache on disk holds, as far as this model knows.
    saved_prompt: Option<SavedPrompt>,
}

/// llama.cpp writes its log to stderr, which nobody sees on a phone. Forward
/// warnings and errors to the app log, where a failed model load can be
/// diagnosed, and drop the (very chatty) informational output.
unsafe extern "C" fn forward_log(
    level: llama_cpp_sys_2::ggml_log_level,
    text: *const c_char,
    _user_data: *mut c_void,
) {
    if text.is_null() {
        return;
    }
    // SAFETY: llama.cpp passes a valid NUL-terminated string that lives for
    // the duration of this call.
    let message = unsafe { CStr::from_ptr(text) }.to_string_lossy();
    let message = message.trim_end();
    if message.is_empty() {
        return;
    }
    if level == llama_cpp_sys_2::GGML_LOG_LEVEL_ERROR {
        error!("llama.cpp: {message}");
    } else if level == llama_cpp_sys_2::GGML_LOG_LEVEL_WARN {
        warn!("llama.cpp: {message}");
    }
}

fn backend() -> Result<&'static LlamaBackend, String> {
    static BACKEND: OnceLock<Result<LlamaBackend, String>> = OnceLock::new();
    BACKEND
        .get_or_init(|| {
            // SAFETY: `forward_log` is a plain function with static lifetime
            // and uses no user data.
            unsafe { llama_cpp_sys_2::llama_log_set(Some(forward_log), std::ptr::null_mut()) };
            LlamaBackend::init().map_err(|e| format!("Could not start the inference engine: {e}"))
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// Text of a special token such as BOS, or "" when the model has none.
fn special_token_text(model: &LlamaModel, token: LlamaToken) -> String {
    let vocab = model.vocab();
    if token.0 < 0 || token.0 >= vocab.n_tokens() {
        return String::new();
    }
    String::from_utf8_lossy(&vocab.token_to_piece(token, true, None)).into_owned()
}

pub fn load_model_from_disk(
    model_id: &str,
    model_path: &Path,
    sampling: SamplingDefaults,
    options: LoadOptions,
) -> Result<LoadedModel, String> {
    let backend = backend()?;
    let started = Instant::now();

    info!("Loading {model_id} from {model_path:?}");
    let mut gpu_layers = options.gpu_layers.min(999);
    if gpu_layers != 0 && !backend.supports_gpu_offload() {
        warn!("GPU offload is unavailable for {model_id}; loading on CPU");
        gpu_layers = 0;
    }
    let load_weights = |layers| {
        let params = LlamaModelParams::default().with_n_gpu_layers(layers);
        LlamaModel::load_from_file(backend, model_path, &params)
    };
    let weights = match load_weights(gpu_layers) {
        Err(e) if gpu_layers != 0 => {
            warn!("GPU offload failed for {model_id} ({e}); retrying on CPU");
            gpu_layers = 0;
            load_weights(0)
        }
        result => result,
    };
    let model = weights.map_err(|e| {
        format!("This model could not be loaded ({e}). The file may be damaged; delete it and download it again.")
    })?;
    gpu_layers = gpu_layers.min(model.n_layer().saturating_add(1));
    let model = Box::new(model);

    let trained = model.n_ctx_train().max(512);
    let n_ctx = options.context_length.clamp(512, trained);
    let threads = options.threads.clamp(1, 32) as i32;

    let base_params = LlamaContextParams::default()
        .with_n_ctx(NonZeroU32::new(n_ctx))
        .with_n_batch(PROMPT_BATCH as u32)
        .with_n_threads(threads)
        .with_n_threads_batch(threads);

    // SAFETY: the context borrows the model. The model lives in a Box whose
    // heap address never changes, both are owned by the same `Session`, and
    // `Session` declares `ctx` first so it is dropped before the model.
    let model_ref: &'static LlamaModel = unsafe { &*(model.as_ref() as *const LlamaModel) };
    // llama.cpp forces Flash Attention off for Grok. Quantized V requires
    // Flash Attention, so use F16 for both caches when the switch is off.
    let mut flash_attention = options.flash_attention
        && !model.meta_val_str("general.architecture").is_ok_and(|arch| arch == "grok");
    let (mut kv_cache_quant, kv_type) = match (flash_attention, options.kv_cache_quant.as_str()) {
        (true, "q8_0") => ("q8_0", KvCacheType::Q8_0),
        (true, "q4_0") => ("q4_0", KvCacheType::Q4_0),
        _ => ("f16", KvCacheType::F16),
    };
    let new_context = |flash, cache_type| {
        let policy = if flash { LLAMA_FLASH_ATTN_TYPE_ENABLED } else { LLAMA_FLASH_ATTN_TYPE_DISABLED };
        model_ref.new_context(
            backend,
            base_params.clone().with_flash_attention_policy(policy).with_type_k(cache_type).with_type_v(cache_type),
        )
    };
    let context = match new_context(flash_attention, kv_type) {
        Err(e) if flash_attention || kv_type != KvCacheType::F16 => {
            warn!("Context setup failed for {model_id} ({e}); retrying with F16 and Flash Attention off");
            flash_attention = false;
            kv_cache_quant = "f16";
            new_context(false, KvCacheType::F16)
        }
        result => result,
    };
    let ctx = context.map_err(|e| {
        format!("Not enough memory to start this model ({e}). Close other apps or choose a smaller model.")
    })?;
    let context_length = ctx.n_ctx() as usize;

    let vocab = model.vocab();
    let template_source = model.chat_template(None).ok().and_then(|t| t.to_string().ok());
    if template_source.is_none() {
        warn!("{model_id} has no chat template; falling back to ChatML");
    }
    let template = ChatTemplate::new(
        template_source,
        special_token_text(&model, vocab.bos()),
        special_token_text(&model, vocab.eos()),
    );

    let checkpointing = model.is_recurrent() || model.is_hybrid();
    info!(
        "Loaded {model_id} in {} ms: context {context_length} tokens, {threads} threads{}",
        started.elapsed().as_millis(),
        if checkpointing { ", rewinds by snapshot" } else { "" }
    );

    Ok(LoadedModel {
        id: model_id.to_string(),
        context_length,
        threads: threads as u32,
        kv_cache_quant: kv_cache_quant.into(),
        flash_attention,
        gpu_layers,
        cache_dir: options.cache_dir,
        session: Session { ctx, model },
        template,
        sampling,
        cached: Vec::new(),
        trim: None,
        checkpointing,
        checkpoints: Vec::new(),
        saved_prompt: None,
    })
}

/// A cheap, stable fingerprint of a conversation: its instructions and its
/// first exchange. The first user message alone is not enough: many chats
/// open with the same "hi", and one chat's cut must not drop another's
/// history. Before the first reply there is no history to cut, so the
/// message being sent stands in.
fn conversation_key(
    system_prompt: &str,
    history: &[(String, String)],
    user_message: &str,
) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    system_prompt.hash(&mut hasher);
    match history.first() {
        Some((user, assistant)) => {
            user.hash(&mut hasher);
            assistant.hash(&mut hasher);
        }
        None => user_message.hash(&mut hasher),
    }
    hasher.finish()
}

fn common_prefix(a: &[LlamaToken], b: &[LlamaToken]) -> usize {
    a.iter().zip(b).take_while(|(x, y)| x == y).count()
}

/// Send filtered reply text to the UI.
fn deliver(
    chunks: &mut Vec<Chunk>,
    generated: usize,
    started: Instant,
    emit: &mut dyn FnMut(InferenceEvent),
) {
    for chunk in chunks.drain(..) {
        match chunk {
            Chunk::Reasoning(token) => emit(InferenceEvent::ReasoningGenerated { token }),
            Chunk::Answer(token) => {
                let tokens_per_second =
                    generated as f32 / started.elapsed().as_secs_f32().max(0.001);
                emit(InferenceEvent::TokenGenerated { token, tokens_per_second });
            }
        }
    }
}

struct Prompt {
    text: String,
    tokens: Vec<LlamaToken>,
    /// How many leading tokens are the conversation itself, before the
    /// "assistant starts here" marker. The next turn's prompt begins with
    /// exactly these tokens, which makes this the place to snapshot.
    stable_len: usize,
}

impl LoadedModel {
    fn prompt_cache_key(&self) -> PromptCacheKey {
        PromptCacheKey {
            model_id: self.id.clone(),
            context_length: self.context_length,
            kv_cache_quant: self.kv_cache_quant.clone(),
            flash_attention: self.flash_attention,
            gpu_layers: self.gpu_layers,
        }
    }

    fn restore_prompt_cache(&mut self, prompt: &[LlamaToken], epoch: u64) {
        let Some(dir) = self.cache_dir.as_ref() else { return };
        let Ok(current) = PROMPT_CACHE_EPOCH.lock() else { return };
        if *current != epoch {
            return;
        }
        let Ok(meta) = fs::File::open(dir.join(PROMPT_META)) else { return };
        let limit = self.context_length as u64 * 16 + 4096;
        let Ok(meta) = serde_json::from_reader::<_, PromptCacheMeta>(meta.take(limit)) else {
            return;
        };
        let matches = |tokens: &[LlamaToken]| {
            tokens.len() >= meta.prefix.len()
                && tokens.iter().zip(&meta.prefix).all(|(token, saved)| token.0 == *saved)
        };
        if meta.key != self.prompt_cache_key() || meta.prefix.is_empty() || !matches(prompt) {
            return;
        }
        match self.session.ctx.state_load_file(dir.join(PROMPT_STATE), self.context_length) {
            Ok(tokens) if matches(&tokens) => {
                self.cached = tokens;
                self.saved_prompt = Some(SavedPrompt {
                    epoch,
                    prefix: meta.prefix.iter().map(|&token| LlamaToken(token)).collect(),
                });
            }
            _ => self.reset_context(),
        }
    }

    fn save_prompt_cache(&mut self, stable_len: usize, epoch: u64, cancel: &CancellationToken) {
        let Some(dir) = self.cache_dir.as_ref() else { return };
        let Ok(current) = PROMPT_CACHE_EPOCH.lock() else { return };
        if *current != epoch || cancel.is_cancelled() || stable_len == 0 {
            return;
        }
        let stable = &self.cached[..stable_len];
        let on_disk: &[LlamaToken] = match &self.saved_prompt {
            Some(saved) if saved.epoch == epoch => saved.prefix.as_slice(),
            _ => &[],
        };
        if !worth_saving(on_disk, stable) {
            return;
        }
        let meta = PromptCacheMeta {
            key: self.prompt_cache_key(),
            prefix: stable.iter().map(|token| token.0).collect(),
        };
        let state_temp = dir.join(PROMPT_STATE_TEMP);
        let meta_temp = dir.join(PROMPT_META_TEMP);
        // `Ok(false)` when the user cancelled part-way and nothing was replaced.
        let write = || -> io::Result<bool> {
            fs::create_dir_all(dir)?;
            self.session.ctx.state_save_file(&state_temp, &self.cached).map_err(io::Error::other)?;
            if cancel.is_cancelled() {
                return Ok(false);
            }
            fs::write(&meta_temp, serde_json::to_vec(&meta)?)?;
            let meta_path = dir.join(PROMPT_META);
            match fs::remove_file(&meta_path) {
                Ok(()) => {}
                Err(err) if err.kind() == io::ErrorKind::NotFound => {}
                Err(err) => return Err(err),
            }
            fs::rename(&state_temp, dir.join(PROMPT_STATE))?;
            fs::rename(&meta_temp, meta_path)?;
            Ok(true)
        };
        let written = matches!(write(), Ok(true));
        let _ = fs::remove_file(state_temp);
        let _ = fs::remove_file(meta_temp);
        if written {
            let prefix = self.cached[..stable_len].to_vec();
            self.saved_prompt = Some(SavedPrompt { epoch, prefix });
        }
    }

    /// Whether this model can be asked to reason before answering.
    pub fn supports_thinking_switch(&self) -> bool {
        self.template.supports_thinking_switch()
    }

    fn render(
        &self,
        request: &GenerationRequest,
        history: &[(String, String)],
        add_generation_prompt: bool,
    ) -> Result<String, String> {
        let system = request.system_prompt.trim();
        let mut messages = Vec::with_capacity(history.len() * 2 + 2);
        if !system.is_empty() {
            messages.push(ChatMessage::system(system));
        }
        for (user, assistant) in history {
            messages.push(ChatMessage::user(user.as_str()));
            messages.push(ChatMessage::assistant(assistant.as_str()));
        }
        messages.push(ChatMessage::user(request.user_message.as_str()));

        let thinking = request.enable_thinking;
        let rendered = match self.template.render(&messages, add_generation_prompt, thinking) {
            Ok(text) => text,
            // A few templates reject a system role outright. Fold the
            // instructions into the first user turn and try again.
            Err(first_error) if !system.is_empty() => {
                let mut merged = messages[1..].to_vec();
                merged[0].content = format!("{system}\n\n{}", merged[0].content);
                self.template
                    .render(&merged, add_generation_prompt, thinking)
                    .map_err(|_| first_error)?
            }
            Err(e) => return Err(e),
        };

        Ok(match request.assistant_prefix.as_deref() {
            Some(prefix) if add_generation_prompt => rendered + prefix,
            _ => rendered,
        })
    }

    fn tokenize(&self, text: &str) -> Vec<LlamaToken> {
        // Templates usually write the BOS token themselves. Only let the
        // tokenizer add one when the text does not already start with it —
        // a doubled BOS measurably degrades answers.
        let bos = self.template.bos_token();
        let add_special = bos.is_empty() || !text.starts_with(bos);
        self.session.model.vocab().tokenize(text.as_bytes(), add_special, true)
    }

    fn prompt_for(
        &self,
        request: &GenerationRequest,
        history: &[(String, String)],
    ) -> Result<Prompt, String> {
        let text = self.render(request, history, true)?;
        let tokens = self.tokenize(&text);
        // The same conversation without the assistant marker. Templates
        // that cannot render that way simply get no snapshot point.
        let stable_len = self
            .render(request, history, false)
            .map(|stable| common_prefix(&self.tokenize(&stable), &tokens))
            .unwrap_or(0);
        Ok(Prompt { text, tokens, stable_len })
    }

    /// Build the prompt, dropping the oldest exchanges if the conversation
    /// no longer fits. Returns the prompt and how many exchanges were cut.
    fn fit_prompt(
        &mut self,
        request: &GenerationRequest,
        max_tokens: usize,
    ) -> Result<(Prompt, usize), String> {
        let budget = self.context_length.saturating_sub(max_tokens + CONTEXT_MARGIN);
        let key = conversation_key(&request.system_prompt, &request.history, &request.user_message);

        // Start from the cut made on an earlier turn of this conversation.
        let mut dropped = TrimState::carried(self.trim.as_ref(), key, request.history.len());

        let mut prompt = self.prompt_for(request, &request.history[dropped..])?;
        if prompt.tokens.len() > budget {
            let target = budget * TRIM_TARGET_PERCENT / 100;
            while prompt.tokens.len() > target && dropped < request.history.len() {
                dropped += 1;
                prompt = self.prompt_for(request, &request.history[dropped..])?;
            }
            // Cutting to the lower target was a courtesy to the cache; what
            // must hold is the budget itself.
            if prompt.tokens.len() > budget {
                return Err(format!(
                    "That message is too long for this model: it is about {} tokens and {} fit. Shorten it or split it into parts.",
                    prompt.tokens.len(),
                    budget
                ));
            }
            info!(
                "Context trimmed: dropped {dropped} of {} exchanges, prompt is {} of {} tokens",
                request.history.len(),
                prompt.tokens.len(),
                self.context_length
            );
        }

        self.trim = Some(TrimState { conversation: key, dropped, seen: request.history.len() });
        Ok((prompt, dropped))
    }

    fn sampler(&self, request: &GenerationRequest) -> LlamaSampler {
        let s = self.sampling;
        let mut chain = Vec::new();
        if (s.repeat_penalty - 1.0).abs() > f32::EPSILON {
            chain.push(LlamaSampler::penalties(
                self.session.model.n_vocab(),
                64,
                s.repeat_penalty,
                0.0,
                0.0,
            ));
        }
        if request.temperature <= 0.0 {
            chain.push(LlamaSampler::greedy());
            return LlamaSampler::chain_simple(chain);
        }
        if s.top_k > 0 {
            chain.push(LlamaSampler::top_k(s.top_k));
        }
        if request.top_p < 1.0 {
            chain.push(LlamaSampler::top_p(request.top_p, 1));
        }
        if s.min_p > 0.0 {
            chain.push(LlamaSampler::min_p(s.min_p, 1));
        }
        chain.push(LlamaSampler::temp(request.temperature));
        let seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.subsec_nanos() ^ (d.as_secs() as u32))
            .unwrap_or(0x5eed);
        chain.push(LlamaSampler::dist(seed));
        LlamaSampler::chain_simple(chain)
    }

    /// Forget everything the context has processed.
    fn reset_context(&mut self) {
        self.session.ctx.clear_kv_cache();
        self.cached.clear();
        self.checkpoints.clear();
    }

    /// Make the context forget everything after the first `target` tokens.
    /// Returns how many tokens it still holds, which is `target` or less.
    fn rewind_to(&mut self, target: usize) -> usize {
        if self.session.ctx.kv_cache_seq_rm(0, Some(target as u32), None).is_ok() {
            self.cached.truncate(target);
            self.checkpoints.retain(|c| c.pos <= target);
            return target;
        }

        // The model cannot rewind part-way (the call above changed nothing).
        // Go back to the latest snapshot at or before the target instead.
        self.checkpointing = true;
        if let Some(index) = self.checkpoints.iter().rposition(|c| c.pos <= target) {
            self.checkpoints.truncate(index + 1);
            let checkpoint = &self.checkpoints[index];
            let pos = checkpoint.pos;
            let restored = self.session.ctx.state_seq_set(&checkpoint.state, 0).is_ok()
                && self.session.ctx.kv_cache_seq_rm(0, Some(pos as u32), None).is_ok();
            if restored {
                self.cached.truncate(pos);
                return pos;
            }
            warn!("Could not restore the snapshot at {pos} tokens; re-reading the conversation");
        }

        self.reset_context();
        0
    }

    /// Remember the model's state at the current position.
    fn save_checkpoint(&mut self) {
        let pos = self.cached.len();
        if self.checkpoints.iter().any(|c| c.pos == pos) {
            return;
        }
        match self.session.ctx.state_seq_get(0, LlamaStateSeqFlags::PARTIAL_ONLY) {
            Ok(state) => {
                info!("Snapshot at {pos} tokens ({} KB)", state.byte_len() / 1024);
                self.checkpoints.push(Checkpoint { pos, state });
                if self.checkpoints.len() > MAX_CHECKPOINTS {
                    self.checkpoints.remove(0);
                }
            }
            Err(e) => warn!("Could not snapshot the model state: {e}"),
        }
    }

    /// Bring the context to hold exactly the prompt's tokens, re-using
    /// whatever prefix it has already processed. Returns how many tokens
    /// were re-used, or `None` if the user cancelled part-way.
    fn ingest(
        &mut self,
        prompt: &Prompt,
        emit: &mut dyn FnMut(InferenceEvent),
        cancel: &CancellationToken,
    ) -> Result<Option<usize>, String> {
        let tokens = prompt.tokens.as_slice();
        // Always decode at least the final token: sampling needs its logits.
        let mut reused = common_prefix(&self.cached, tokens).min(tokens.len() - 1);
        if reused < self.cached.len() {
            reused = self.rewind_to(reused);
        }

        let total = tokens.len() - reused;
        let report_progress = total > PROMPT_BATCH;
        // Stop at the snapshot point on the way, if it is still ahead.
        let snapshot_at = (self.checkpointing
            && prompt.stable_len > reused
            && prompt.stable_len < tokens.len())
        .then_some(prompt.stable_len);

        let mut batch = LlamaBatch::new(PROMPT_BATCH, 1);
        while self.cached.len() < tokens.len() {
            if cancel.is_cancelled() {
                return Ok(None);
            }
            let from = self.cached.len();
            let limit = match snapshot_at {
                Some(at) if from < at => at,
                _ => tokens.len(),
            };
            let to = (from + PROMPT_BATCH).min(limit);

            batch.clear();
            for (position, token) in tokens.iter().enumerate().take(to).skip(from) {
                batch
                    .add(*token, position as i32, &[0], position + 1 == tokens.len())
                    .map_err(|e| format!("Could not queue the prompt: {e}"))?;
            }
            if let Err(e) = self.session.ctx.decode(&mut batch) {
                // The context may hold part of the batch; start clean next time.
                self.reset_context();
                return Err(format!("The model failed while reading the conversation: {e}"));
            }
            self.cached.extend_from_slice(&tokens[from..to]);

            if snapshot_at == Some(to) {
                self.save_checkpoint();
            }
            if report_progress {
                emit(InferenceEvent::PromptProgress { processed: to - reused, total });
            }
        }

        Ok(Some(reused))
    }

    /// Generate a reply, streaming it through `emit`.
    pub fn generate(
        &mut self,
        request: &GenerationRequest,
        emit: &mut dyn FnMut(InferenceEvent),
        cancel: &CancellationToken,
    ) -> Result<GenerationStats, String> {
        self.generate_reply(request, emit, cancel, None)
    }

    pub fn generate_reply(
        &mut self,
        request: &GenerationRequest,
        emit: &mut dyn FnMut(InferenceEvent),
        cancel: &CancellationToken,
        cache_epoch: Option<u64>,
    ) -> Result<GenerationStats, String> {
        let cache_epoch = cache_epoch.filter(|_| !self.checkpointing && self.cache_dir.is_some());
        let requested_max = request.max_tokens.max(16) as usize;
        let reserve = reply_reserve(
            self.context_length,
            requested_max,
            request.enable_thinking && self.supports_thinking_switch(),
            request.assistant_prefix.is_some(),
        );

        let (prompt, dropped) = self.fit_prompt(request, reserve)?;
        if dropped > 0 {
            emit(InferenceEvent::ContextTrimmed { pairs_dropped: dropped });
        }
        if prompt.tokens.is_empty() {
            return Err("The prompt is empty.".to_string());
        }

        let opens_reasoning = stream::prompt_opens_reasoning(&prompt.text);
        let reasoning_extra = if (request.enable_thinking && self.supports_thinking_switch())
            || opens_reasoning
        {
            REASONING_BUDGET as usize
        } else {
            0
        };
        let max_tokens = effective_reply_budget(
            self.context_length,
            prompt.tokens.len(),
            requested_max,
            reasoning_extra,
        );

        let prompt_started = Instant::now();
        let mut stats = GenerationStats { prompt_tokens: prompt.tokens.len(), ..Default::default() };

        if let Some(epoch) = cache_epoch {
            if self.cached.is_empty() && !cancel.is_cancelled() {
                self.restore_prompt_cache(&prompt.tokens, epoch);
            }
        }
        let Some(reused) = self.ingest(&prompt, emit, cancel)? else {
            emit(InferenceEvent::GenerationComplete {
                total_tokens: 0,
                duration_ms: 0,
                stop_reason: StopReason::Cancelled,
                prompt_tokens: stats.prompt_tokens,
                cached_tokens: 0,
                prompt_ms: prompt_started.elapsed().as_millis() as u64,
            });
            return Ok(stats);
        };
        stats.cached_tokens = reused;
        stats.prompt_ms = prompt_started.elapsed().as_millis() as u64;

        let mut sampler = self.sampler(request);
        let mut batch = LlamaBatch::new(1, 1);
        let mut assembler = Utf8Assembler::default();
        // A continuation picks up mid-answer: the space or line break it
        // starts with is part of the reply, not padding to trim.
        let mut filter = if request.assistant_prefix.is_some() {
            ReplyFilter::continuing()
        } else {
            ReplyFilter::new(opens_reasoning)
        };
        let mut chunks: Vec<Chunk> = Vec::new();
        let mut generated: Vec<i32> = Vec::with_capacity(max_tokens);
        let mut answer_tokens = 0usize;
        let started = Instant::now();

        let stop_reason = loop {
            if cancel.is_cancelled() {
                break StopReason::Cancelled;
            }
            let token = sampler.sample(&self.session.ctx, -1);
            let vocab = self.session.model.vocab();
            if vocab.is_eog(token) {
                break StopReason::Eos;
            }
            generated.push(token.0);

            // Control tokens are template plumbing and never shown — except
            // the reasoning tags, which the filter needs to see.
            let piece = vocab.token_to_piece(token, true, None);
            let hidden = vocab.is_control(token)
                && !stream::is_reasoning_marker(&String::from_utf8_lossy(&piece));
            if !hidden {
                let text = assembler.push(&piece);
                if !text.is_empty() {
                    filter.push(&text, &mut chunks);
                    answer_tokens += 1;
                    deliver(&mut chunks, generated.len(), started, &mut *emit);
                }
            }

            if generated.len() >= max_tokens || self.cached.len() >= self.context_length {
                break StopReason::Length;
            }
            if cancel.is_cancelled() {
                break StopReason::Cancelled;
            }
            if generated.len() % 32 == 0 && stream::is_stuck(&generated) {
                info!("Stopping: the model is looping after {} tokens", generated.len());
                break StopReason::Repetition;
            }

            batch.clear();
            batch
                .add(token, self.cached.len() as i32, &[0], true)
                .map_err(|e| format!("Could not queue a token: {e}"))?;
            if let Err(e) = self.session.ctx.decode(&mut batch) {
                self.reset_context();
                return Err(format!("The model failed while writing: {e}"));
            }
            self.cached.push(token);
        };

        assembler.reset();
        filter.finish(&mut chunks);
        deliver(&mut chunks, generated.len(), started, &mut *emit);

        stats.generated_tokens = generated.len();
        stats.generation_ms = started.elapsed().as_millis() as u64;
        info!(
            "Reply: {} tokens ({answer_tokens} shown) in {} ms; prompt {} tokens, {} cached, read in {} ms; stop {:?}",
            stats.generated_tokens,
            stats.generation_ms,
            stats.prompt_tokens,
            stats.cached_tokens,
            stats.prompt_ms,
            stop_reason
        );

        emit(InferenceEvent::GenerationComplete {
            total_tokens: stats.generated_tokens,
            duration_ms: stats.generation_ms,
            stop_reason,
            prompt_tokens: stats.prompt_tokens,
            cached_tokens: stats.cached_tokens,
            prompt_ms: stats.prompt_ms,
        });
        // After the UI has the whole reply: dumping the context state can
        // take seconds on a long chat, and nobody should wait on it.
        if let Some(epoch) = cache_epoch {
            if !self.checkpointing && stop_reason != StopReason::Cancelled {
                self.save_prompt_cache(prompt.stable_len, epoch, cancel);
            }
        }
        Ok(stats)
    }
}

/// How many tokens to keep free for the reply while trimming history.
/// Normal turns reserve up to half the context window; continuations only
/// require a small minimum so long partial replies can finish using the
/// remaining context instead of failing prompt-fit checks.
fn prompt_reserve(context_length: usize, requested_max: usize, is_continuation: bool) -> usize {
    let half = context_length / 2;
    if is_continuation {
        requested_max.min(MIN_CONTINUE_RESERVE).min(half)
    } else {
        requested_max.min(half)
    }
}

/// Effective generation cap once the prompt has been fitted. Allows a short
/// prompt to use the remaining context window up to the requested reply +
/// reasoning budget instead of being artificially halved.
fn effective_reply_budget(
    context_length: usize,
    prompt_tokens: usize,
    requested_max: usize,
    reasoning_extra: usize,
) -> usize {
    let desired = requested_max.saturating_add(reasoning_extra);
    let available = context_length.saturating_sub(prompt_tokens + CONTEXT_MARGIN);
    desired.min(available).max(1)
}

/// The reserve while trimming, counting the reasoning budget when the model
/// was asked to think. Reserving only the reply limit let a long chat fill
/// the window and leave a thinking model just that limit to think and answer
/// in (512 tokens on a phone).
fn reply_reserve(
    context_length: usize,
    requested_max: usize,
    thinking: bool,
    is_continuation: bool,
) -> usize {
    let extra = if thinking { REASONING_BUDGET as usize } else { 0 };
    prompt_reserve(context_length, requested_max.saturating_add(extra), is_continuation)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conversations_are_keyed_by_their_first_exchange() {
        let first = vec![("hello".to_string(), "hi".to_string())];
        let longer = vec![
            ("hello".to_string(), "hi".to_string()),
            ("more".to_string(), "sure".to_string()),
        ];
        // Later turns of one chat share a key.
        assert_eq!(conversation_key("sys", &first, "x"), conversation_key("sys", &longer, "y"));
        assert_ne!(conversation_key("sys", &first, "x"), conversation_key("sys", &[], "x"));
    }

    #[test]
    fn chats_that_open_with_the_same_message_do_not_share_a_cut() {
        let a = vec![("hi".to_string(), "Hello! How can I help?".to_string())];
        let b = vec![("hi".to_string(), "Hi there.".to_string())];
        assert_ne!(conversation_key("sys", &a, "x"), conversation_key("sys", &b, "x"));
        // Nor do the same words spoken to a different character.
        assert_ne!(conversation_key("sys", &a, "x"), conversation_key("other", &a, "x"));

        // Chat A was cut; chat B opens with the same "hi" and has as many
        // exchanges, but must start uncut.
        let state =
            TrimState { conversation: conversation_key("sys", &a, "x"), dropped: 10, seen: 30 };
        assert_eq!(TrimState::carried(Some(&state), conversation_key("sys", &b, "y"), 31), 0);
    }

    #[test]
    fn a_long_chat_still_leaves_a_thinking_model_room_to_think() {
        // Phone defaults: a 4096 context and a 512-token reply, Think on.
        let ctx = 4096;
        let reserve = reply_reserve(ctx, 512, true, false);
        // The largest prompt fit_prompt accepts with that reserve.
        let largest_prompt = ctx - reserve - CONTEXT_MARGIN;
        let budget = effective_reply_budget(ctx, largest_prompt, 512, REASONING_BUDGET as usize);
        // 1.1.0 gave 1536 (512 + 1024); reserving only the reply gave 512.
        assert!(budget >= 2048, "reply budget {budget}");

        // Without thinking nothing changes, and continuations stay small.
        assert_eq!(reply_reserve(ctx, 512, false, false), 512);
        assert_eq!(reply_reserve(ctx, 512, true, true), MIN_CONTINUE_RESERVE);
    }

    #[test]
    fn the_prompt_cache_is_rewritten_only_after_real_growth() {
        let t = |n: usize, offset: i32| {
            (0..n as i32).map(|i| LlamaToken(i + offset)).collect::<Vec<_>>()
        };
        let saved = t(1000, 0);
        // A short follow-up of the same chat: not worth a full state dump.
        assert!(!worth_saving(&saved, &t(1300, 0)));
        assert!(worth_saving(&saved, &t(1000 + PROMPT_CACHE_MIN_GROWTH, 0)));
        // Nothing on disk yet: a short chat is cheap to re-read anyway.
        assert!(!worth_saving(&[], &t(100, 0)));
        assert!(worth_saving(&[], &t(PROMPT_CACHE_MIN_GROWTH, 0)));
        // A different chat of any real length replaces what is on disk.
        assert!(worth_saving(&saved, &t(600, 5000)));
        // Messages deleted from the end: the disk copy already covers it.
        assert!(!worth_saving(&saved, &t(400, 0)));
    }

    /// Collects what a generation streamed.
    #[derive(Default)]
    struct Transcript {
        answer: String,
        reasoning: String,
        stop: Option<StopReason>,
        /// Exchanges dropped to fit the context, if any were.
        trimmed: usize,
    }

    fn run(model: &mut LoadedModel, request: &GenerationRequest) -> (Transcript, GenerationStats) {
        let cancel = CancellationToken::new();
        let mut transcript = Transcript::default();
        let stats = model
            .generate(
                request,
                &mut |event: InferenceEvent| match event {
                    InferenceEvent::TokenGenerated { token, .. } => transcript.answer.push_str(&token),
                    InferenceEvent::ReasoningGenerated { token } => {
                        transcript.reasoning.push_str(&token)
                    }
                    InferenceEvent::GenerationComplete { stop_reason, .. } => {
                        transcript.stop = Some(stop_reason)
                    }
                    InferenceEvent::ContextTrimmed { pairs_dropped } => {
                        transcript.trimmed = pairs_dropped
                    }
                    _ => {}
                },
                &cancel,
            )
            .expect("generation failed");
        (transcript, stats)
    }

    /// End-to-end check against a real GGUF: load, answer, follow up, think,
    /// cancel. Skipped unless `NEURIX_TEST_MODEL` points at a model file; CI
    /// downloads small ones and runs this with `--ignored --nocapture`.
    #[test]
    #[ignore = "needs a model file: set NEURIX_TEST_MODEL"]
    fn real_model_end_to_end() {
        let path = std::env::var("NEURIX_TEST_MODEL").expect("NEURIX_TEST_MODEL is not set");
        let sampling = SamplingDefaults { top_k: 40, min_p: 0.05, repeat_penalty: 1.0 };
        let options = LoadOptions { context_length: 2048, threads: 2, ..LoadOptions::default() };
        let mut model = load_model_from_disk("test", Path::new(&path), sampling, options)
            .expect("model failed to load");
        println!(
            "context {} tokens, thinking switch: {}, rewinds by snapshot: {}",
            model.context_length,
            model.supports_thinking_switch(),
            model.checkpointing
        );

        let mut request = GenerationRequest {
            system_prompt: "You are a helpful assistant. Answer in one short sentence.".into(),
            history: Vec::new(),
            user_message: "What is the capital of France?".into(),
            assistant_prefix: None,
            max_tokens: 64,
            // Greedy, so the run is repeatable.
            temperature: 0.0,
            top_p: 1.0,
            enable_thinking: false,
        };

        // First turn: nothing cached, a clean answer.
        let (first, stats) = run(&mut model, &request);
        println!("Q1 -> {:?} | reasoning {:?} | {stats:?}", first.answer, first.reasoning);
        assert_eq!(stats.cached_tokens, 0);
        assert!(first.answer.to_lowercase().contains("paris"), "answer: {:?}", first.answer);
        for leak in ["<|", "|>", "<think>", "</think>", "<start_of_turn>", "<end_of_turn>"] {
            assert!(!first.answer.contains(leak), "template token leaked: {:?}", first.answer);
        }
        assert_ne!(first.stop, Some(StopReason::Repetition));

        // Second turn: the first exchange must come from the cache.
        request.history.push((request.user_message.clone(), first.answer.clone()));
        request.user_message = "And what is the capital of Italy?".into();
        let (second, stats2) = run(&mut model, &request);
        println!("Q2 -> {:?} | {stats2:?}", second.answer);
        assert!(second.answer.to_lowercase().contains("rome"), "answer: {:?}", second.answer);
        assert!(
            stats2.cached_tokens * 2 > stats.prompt_tokens,
            "follow-up re-read the conversation: {stats2:?} after {stats:?}"
        );

        // Asking the same question again (the "Retry" button) re-reads at
        // most the tail of the prompt.
        let (again, stats3) = run(&mut model, &request);
        println!("retry -> {:?} | {stats3:?}", again.answer);
        assert!(again.answer.to_lowercase().contains("rome"), "answer: {:?}", again.answer);
        assert!(
            stats3.cached_tokens * 2 > stats3.prompt_tokens,
            "retry re-read the conversation: {stats3:?}"
        );

        // Continuing a reply appends to it rather than starting over.
        request.assistant_prefix = Some("The capital of Italy is".into());
        let (continued, _) = run(&mut model, &request);
        println!("continue -> {:?}", continued.answer);
        assert!(continued.answer.to_lowercase().contains("rome"), "answer: {:?}", continued.answer);
        request.assistant_prefix = None;

        // Reasoning, where the model can be asked for it.
        if model.supports_thinking_switch() {
            request.enable_thinking = true;
            request.max_tokens = 256;
            let (thought, _) = run(&mut model, &request);
            println!("thinking -> reasoning {:?} | answer {:?}", thought.reasoning, thought.answer);
            assert!(!thought.answer.contains("</think>"), "answer: {:?}", thought.answer);
            assert!(!thought.answer.contains("<channel|>"), "answer: {:?}", thought.answer);
            request.enable_thinking = false;
        }

        // A conversation longer than the context is trimmed from the front,
        // and the cut stays where it is on the next turn so the cache holds.
        let mut long = GenerationRequest {
            system_prompt: "You are a helpful assistant.".into(),
            history: (0..70)
                .map(|i| {
                    (
                        format!("Tell me fact number {i} about the ocean, in one sentence."),
                        format!("Fact {i}: the ocean covers most of the planet and holds nearly all of its water."),
                    )
                })
                .collect(),
            user_message: "Reply with the single word: done".into(),
            assistant_prefix: None,
            max_tokens: 32,
            temperature: 0.0,
            top_p: 1.0,
            enable_thinking: false,
        };
        let (trimmed, long_stats) = run(&mut model, &long);
        println!("long chat -> {:?} | dropped {} | {long_stats:?}", trimmed.answer, trimmed.trimmed);
        assert!(trimmed.trimmed > 0, "a 70-exchange chat fit in 2048 tokens?");
        assert!(long_stats.prompt_tokens + 32 <= model.context_length);
        assert!(!trimmed.answer.trim().is_empty());

        long.history.push((long.user_message.clone(), trimmed.answer.clone()));
        long.user_message = "Reply with the single word: again".into();
        let (next, next_stats) = run(&mut model, &long);
        println!("long chat, next turn -> {:?} | dropped {} | {next_stats:?}", next.answer, next.trimmed);
        assert_eq!(next.trimmed, trimmed.trimmed, "the cut moved between turns");
        assert!(
            next_stats.cached_tokens * 2 > next_stats.prompt_tokens,
            "a trimmed chat re-read everything on the next turn: {next_stats:?}"
        );

        // A message that cannot fit is refused with an explanation.
        let mut huge = GenerationRequest {
            system_prompt: String::new(),
            history: Vec::new(),
            user_message: "word ".repeat(6000),
            assistant_prefix: None,
            max_tokens: 64,
            temperature: 0.0,
            top_p: 1.0,
            enable_thinking: false,
        };
        let cancel = CancellationToken::new();
        let refused = model.generate(&huge, &mut |_: InferenceEvent| {}, &cancel).unwrap_err();
        assert!(refused.contains("too long"), "{refused}");

        // Cancelling before the prompt is read stops cleanly, and the model
        // still works afterwards.
        huge.user_message = "Tell me about mountains. ".repeat(60);
        let cancelled = CancellationToken::new();
        cancelled.cancel();
        let mut stop = None;
        model
            .generate(
                &huge,
                &mut |event: InferenceEvent| {
                    if let InferenceEvent::GenerationComplete { stop_reason, .. } = event {
                        stop = Some(stop_reason);
                    }
                },
                &cancelled,
            )
            .expect("cancelled generation returned an error");
        assert_eq!(stop, Some(StopReason::Cancelled));

        request.history.clear();
        request.user_message = "Reply with the single word: ready".into();
        let (after, _) = run(&mut model, &request);
        println!("after cancel -> {:?}", after.answer);
        assert!(!after.answer.trim().is_empty());
    }

    #[test]
    fn a_cut_carries_over_only_within_one_growing_conversation() {
        let state = TrimState { conversation: 7, dropped: 3, seen: 10 };
        // The next turn, and a retry of the same turn, keep the cut.
        assert_eq!(TrimState::carried(Some(&state), 7, 11), 3);
        assert_eq!(TrimState::carried(Some(&state), 7, 10), 3);
        // A different conversation starts uncut.
        assert_eq!(TrimState::carried(Some(&state), 8, 11), 0);
        // So does a new chat that opens with the same message.
        assert_eq!(TrimState::carried(Some(&state), 7, 0), 0);
        assert_eq!(TrimState::carried(Some(&state), 7, 4), 0);
        assert_eq!(TrimState::carried(None, 7, 4), 0);
    }

    #[test]
    fn shared_prefix_is_measured_in_tokens() {
        let t = |ids: &[i32]| ids.iter().map(|i| LlamaToken(*i)).collect::<Vec<_>>();
        assert_eq!(common_prefix(&t(&[1, 2, 3]), &t(&[1, 2, 4, 5])), 2);
        assert_eq!(common_prefix(&t(&[]), &t(&[1])), 0);
        assert_eq!(common_prefix(&t(&[1, 2]), &t(&[1, 2])), 2);
    }

    #[test]
    fn reply_budget_uses_remaining_context_and_allows_continuations() {
        // A short prompt on an 8k context can use more than half the window.
        assert_eq!(prompt_reserve(8192, 4096, false), 4096);
        assert_eq!(effective_reply_budget(8192, 200, 4096, 2048), 6144);
        assert_eq!(effective_reply_budget(8192, 200, 8192, 0), 8192 - 200 - CONTEXT_MARGIN);

        // Continuing a long partial reply only reserves MIN_CONTINUE_RESERVE so
        // fit_prompt does not reject it while plenty of context remains.
        assert_eq!(prompt_reserve(8192, 4096, true), MIN_CONTINUE_RESERVE);
        assert_eq!(effective_reply_budget(8192, 4500, 4096, 0), 8192 - 4500 - CONTEXT_MARGIN);
    }
}
