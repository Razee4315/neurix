use std::collections::{HashMap, HashSet};
use std::time::Duration;

use log::warn;
use serde::Serialize;
use tokio::sync::{Mutex, Notify};
use tokio_util::sync::CancellationToken;

use crate::inference::engine::LoadedModel;
use crate::model_slot::{ModelSlot, Ticket};
use crate::models::catalog::Reasoning;

/// Identity of the model the user has selected. Kept apart from the weights
/// because the weights are checked out of the state while a reply is
/// generating, and the UI must still see the model as active then.
#[derive(Debug, Clone, Serialize)]
pub struct ActiveModel {
    pub id: String,
    pub name: String,
    /// Whether the model reasons before answering, and whether that can be
    /// switched. Drives the "Think" control in the chat composer.
    pub reasoning: Reasoning,
    /// Context window actually allocated, in tokens.
    pub context_length: usize,
    pub threads: u32,
    pub kv_cache_quant: String,
    pub flash_attention: bool,
    pub gpu_layers: u32,
}

#[derive(Default)]
pub struct AppState {
    /// The model in memory: empty, ready, or in use by a reply.
    pub model: ModelSlot<LoadedModel>,
    /// Hands out checkout tickets (see `ModelSlot::checkin`).
    pub next_ticket: Ticket,
    pub active_downloads: HashMap<String, CancellationToken>,
    /// Downloads whose partial file should be deleted once the transfer loop
    /// has stopped (user chose "cancel", not "pause").
    pub discard_on_cancel: HashSet<String>,
}

impl AppState {
    pub fn take_ticket(&mut self) -> Ticket {
        self.next_ticket = self.next_ticket.wrapping_add(1);
        self.next_ticket
    }
}

pub type SharedState = Mutex<AppState>;

/// Woken whenever a reply hands its model back or dies with it, which is
/// what ends `ModelSlot::Releasing`.
pub static MODEL_RETURNED: Notify = Notify::const_new();

/// How long a load or delete waits for a stopped reply to give back the
/// weights of the model it replaces.
const RELEASE_WAIT: Duration = Duration::from_secs(30);

/// Wait until no stopped reply still holds an unloaded model, so a load
/// never has two models in memory and a delete does not race an open file.
/// Gives up after `RELEASE_WAIT` rather than hang a load on a stuck reply.
pub async fn wait_for_release(state: &SharedState) {
    let deadline = tokio::time::Instant::now() + RELEASE_WAIT;
    loop {
        // Registered before the check, so a return between the check and
        // the wait still wakes it.
        let returned = MODEL_RETURNED.notified();
        if !state.lock().await.model.is_releasing() {
            return;
        }
        if tokio::time::timeout_at(deadline, returned).await.is_err() {
            warn!("A stopped reply has not returned its model yet; going ahead");
            return;
        }
    }
}

/// Serializes everything that changes which model is in memory: load,
/// unload and delete. Held across the (slow) load itself, so two loads can
/// never hold two models in memory at once, the last one asked for is the
/// one that ends up loaded, and a delete never removes a file mid-load.
///
/// Lock order: `ModelOps` first, then `SharedState`, never the reverse.
/// `tokio::sync::Mutex` is fair, so waiting operations run in the order
/// they were requested.
#[derive(Default)]
pub struct ModelOps(pub Mutex<()>);
