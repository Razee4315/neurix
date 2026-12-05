use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use log::{info, warn};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::ipc::Channel;
use tokio::fs;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_util::sync::CancellationToken;

use super::catalog::ModelInfo;

/// How long to wait for a connection before giving up.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// How long a transfer may deliver no data before it counts as stalled.
/// Without this a dead connection shows "downloading" forever.
const READ_TIMEOUT: Duration = Duration::from_secs(45);
const PROGRESS_INTERVAL_MS: u128 = 250;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event", content = "data")]
pub enum DownloadEvent {
    Started { total_bytes: u64 },
    Progress { bytes_downloaded: u64, total_bytes: u64, speed_bps: u64 },
    /// The transfer is complete and the file is being checked.
    Verifying,
    Finished,
    Failed { error: String },
    Cancelled,
}

/// Report a failure to the UI and return it as the command error.
fn fail(channel: &Channel<DownloadEvent>, error: String) -> Result<(), String> {
    let _ = channel.send(DownloadEvent::Failed { error: error.clone() });
    Err(error)
}

/// Pull a SHA-256 out of an ETag-style header, if that is what it holds.
/// HuggingFace serves LFS files with the content hash as the ETag.
fn sha256_from_header(value: &str) -> Option<String> {
    let trimmed = value.trim().trim_start_matches("W/").trim_matches('"');
    if trimmed.len() == 64 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(trimmed.to_ascii_lowercase())
    } else {
        None
    }
}

fn expected_sha256(response: &reqwest::Response) -> Option<String> {
    ["x-linked-etag", "etag"].iter().find_map(|name| {
        response
            .headers()
            .get(*name)
            .and_then(|v| v.to_str().ok())
            .and_then(sha256_from_header)
    })
}

async fn file_sha256(path: PathBuf) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        use std::io::Read;
        let mut file = std::fs::File::open(&path)
            .map_err(|e| format!("Cannot read downloaded file: {}", e))?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 1024 * 1024];
        loop {
            let n = file
                .read(&mut buf)
                .map_err(|e| format!("Cannot read downloaded file: {}", e))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        Ok(format!("{:x}", hasher.finalize()))
    })
    .await
    .map_err(|e| format!("Checksum task failed: {}", e))?
}

pub async fn download_model_files(
    model: &ModelInfo,
    models_dir: PathBuf,
    channel: &Channel<DownloadEvent>,
    cancel_token: CancellationToken,
) -> Result<(), String> {
    let model_dir = models_dir.join(&model.id);
    fs::create_dir_all(&model_dir).await.map_err(|e| e.to_string())?;

    let client = reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(READ_TIMEOUT)
        // Redirects (HuggingFace sends one to its CDN) must stay on TLS.
        .https_only(true)
        .build()
        .map_err(|e| format!("Could not start download: {}", e))?;

    let part_path = model_dir.join("model.gguf.part");
    let final_path = model_dir.join("model.gguf");

    // The model file is everything a model needs: its tokenizer and chat
    // template are stored inside the GGUF.
    if !final_path.exists() {
        match download_weights(model, &client, &part_path, &final_path, channel, &cancel_token)
            .await?
        {
            Outcome::Completed => {}
            Outcome::Cancelled => return Ok(()),
        }
    }

    let _ = channel.send(DownloadEvent::Finished);
    Ok(())
}

enum Outcome {
    Completed,
    Cancelled,
}

async fn download_weights(
    model: &ModelInfo,
    client: &reqwest::Client,
    part_path: &Path,
    final_path: &Path,
    channel: &Channel<DownloadEvent>,
    cancel_token: &CancellationToken,
) -> Result<Outcome, String> {
    let model_url = format!(
        "https://huggingface.co/{}/resolve/main/{}",
        model.hf_repo, model.hf_filename
    );
    info!("Downloading model from: {}", model_url);

    // Resume support: check if .part file exists and get its size
    let mut existing_bytes: u64 = 0;
    if part_path.exists() {
        if let Ok(meta) = fs::metadata(part_path).await {
            existing_bytes = meta.len();
            info!("Resuming download from {} bytes", existing_bytes);
        }
    }

    let mut request = client.get(&model_url);
    if existing_bytes > 0 {
        request = request.header("Range", format!("bytes={}-", existing_bytes));
    }

    let response = match request.send().await {
        Ok(r) => r,
        Err(_) => {
            return fail(channel, "Couldn't reach the download server. Check your internet connection.".to_string())
                .map(|_| Outcome::Completed)
        }
    };

    let status = response.status().as_u16();
    // The catalog's own checksum is authoritative; the hash HuggingFace
    // sends in its headers covers older entries that do not carry one.
    let expected_hash = model
        .sha256
        .as_ref()
        .map(|h| h.to_ascii_lowercase())
        .or_else(|| expected_sha256(&response));

    // 416 = "range not satisfiable": the partial file may already hold every
    // byte (the app was closed between the last chunk and the rename). Then
    // skip the transfer and go straight to verification. It is only complete
    // if its size is the file's; otherwise (the file on the server changed,
    // or the partial one is damaged) it can never resume, so start over.
    let already_complete = status == 416
        && existing_bytes > 0
        && part_is_complete(
            existing_bytes,
            response
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(content_range_total),
            model.size_bytes,
        );
    if status == 416 && existing_bytes > 0 && !already_complete {
        let _ = fs::remove_file(part_path).await;
        return fail(
            channel,
            "The partial download no longer matches the file on the server. Please download it again."
                .to_string(),
        )
        .map(|_| Outcome::Completed);
    }

    if !already_complete && !response.status().is_success() {
        return fail(channel, format!("Download failed: HTTP {}", response.status()))
            .map(|_| Outcome::Completed);
    }

    let is_resumed = status == 206;

    // A 206 must continue exactly where the partial file ends, or the bytes
    // appended would not line up with the ones already on disk.
    if is_resumed {
        let start = response
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(content_range_start);
        if start != Some(existing_bytes) {
            let _ = fs::remove_file(part_path).await;
            return fail(
                channel,
                "The server resumed the download at the wrong place. Please download it again."
                    .to_string(),
            )
            .map(|_| Outcome::Completed);
        }
    }

    let total_bytes = if already_complete {
        existing_bytes
    } else if is_resumed {
        existing_bytes.saturating_add(
            response
                .content_length()
                .unwrap_or_else(|| model.size_bytes.saturating_sub(existing_bytes)),
        )
    } else {
        // Server ignored the range request: start over.
        existing_bytes = 0;
        response.content_length().unwrap_or(model.size_bytes)
    };

    // The ceiling comes from the catalog, never from the server: a hostile
    // or broken server that claims a huge Content-Length must not get a huge
    // budget to fill the disk with.
    let cap = transfer_cap(model.size_bytes, model.sha256.is_some());
    if total_bytes > cap {
        let _ = fs::remove_file(part_path).await;
        return fail(
            channel,
            "The server offered far more data than this model should be, so the download was not started."
                .to_string(),
        )
        .map(|_| Outcome::Completed);
    }

    let _ = channel.send(DownloadEvent::Started { total_bytes });

    if !already_complete {
        let mut file = if is_resumed && existing_bytes > 0 {
            tokio::fs::OpenOptions::new()
                .append(true)
                .open(part_path)
                .await
                .map_err(|e| format!("Failed to open part file: {}", e))?
        } else {
            fs::File::create(part_path)
                .await
                .map_err(|e| format!("Failed to create file: {}", e))?
        };

        let mut downloaded: u64 = existing_bytes;
        let mut last_update = Instant::now();
        let mut bytes_at_last_update = downloaded;
        // Smoothed recent speed, so the readout and ETA follow the current
        // connection instead of the average since the download began.
        let mut speed_bps: f64 = 0.0;

        if existing_bytes > 0 {
            let _ = channel.send(DownloadEvent::Progress {
                bytes_downloaded: downloaded,
                total_bytes,
                speed_bps: 0,
            });
        }

        let mut response = response;

        loop {
            let chunk = tokio::select! {
                _ = cancel_token.cancelled() => {
                    let _ = file.flush().await;
                    drop(file);
                    // Keep the .part file so the download can resume.
                    let _ = channel.send(DownloadEvent::Cancelled);
                    return Ok(Outcome::Cancelled);
                }
                chunk = response.chunk() => chunk,
            };

            match chunk {
                Ok(Some(chunk)) => {
                    if let Err(e) = file.write_all(&chunk).await {
                        drop(file);
                        return fail(channel, format!("Could not write to storage: {}", e))
                            .map(|_| Outcome::Completed);
                    }
                    downloaded = downloaded.saturating_add(chunk.len() as u64);

                    // A broken or hostile server must not be able to fill the
                    // disk by streaming endless bytes: stop once the transfer
                    // passes the catalog's ceiling, and free the space.
                    if downloaded > cap {
                        drop(file);
                        let _ = fs::remove_file(part_path).await;
                        return fail(
                            channel,
                            "The server sent far more data than this model should be. \
                             The download was stopped."
                                .to_string(),
                        )
                        .map(|_| Outcome::Completed);
                    }

                    let elapsed = last_update.elapsed();
                    if elapsed.as_millis() >= PROGRESS_INTERVAL_MS {
                        let instant =
                            (downloaded - bytes_at_last_update) as f64 / elapsed.as_secs_f64();
                        speed_bps = if speed_bps == 0.0 {
                            instant
                        } else {
                            speed_bps * 0.7 + instant * 0.3
                        };
                        let _ = channel.send(DownloadEvent::Progress {
                            bytes_downloaded: downloaded,
                            total_bytes,
                            speed_bps: speed_bps as u64,
                        });
                        last_update = Instant::now();
                        bytes_at_last_update = downloaded;
                    }
                }
                Ok(None) => break,
                Err(e) => {
                    let _ = file.flush().await;
                    drop(file);
                    // Keep the .part file so the download can resume.
                    let message = if e.is_timeout() {
                        "The connection stalled. Check your network and resume.".to_string()
                    } else {
                        "Download interrupted. Check your network and resume.".to_string()
                    };
                    return fail(channel, message).map(|_| Outcome::Completed);
                }
            }
        }

        file.flush().await.map_err(|e| e.to_string())?;
        drop(file);
    }

    let _ = channel.send(DownloadEvent::Verifying);

    // Verify the .part file before renaming:
    //   1. Size — partial download or a lying content-length.
    //   2. Magic bytes — the response was actually HTML (404 page, Cloudflare
    //      error, gated-repo redirect) and not a GGUF file.
    //   3. SHA-256 — against the catalog's checksum, or the server's.
    let mut verdict = verify_gguf(part_path, total_bytes).await;
    if verdict.is_ok() {
        if let Some(expected) = expected_hash {
            match file_sha256(part_path.to_path_buf()).await {
                Ok(actual) if actual == expected => info!("Checksum verified"),
                Ok(_) => {
                    verdict = Err(
                        "The downloaded file is corrupt (checksum mismatch). Please download it again."
                            .to_string(),
                    )
                }
                Err(e) => verdict = Err(e),
            }
        } else {
            warn!("Server sent no content hash; skipping checksum verification");
        }
    }
    if let Err(e) = verdict {
        // Delete the bad .part so the next attempt starts clean rather than
        // resuming a corrupt file.
        let _ = fs::remove_file(part_path).await;
        return fail(channel, e).map(|_| Outcome::Completed);
    }

    fs::rename(part_path, final_path)
        .await
        .map_err(|e| format!("Failed to finalize file: {}", e))?;

    info!("Model file downloaded: {:?}", final_path);
    Ok(Outcome::Completed)
}

/// How much larger than the catalog size a pinned model's transfer may get
/// before it is treated as hostile. Generous: it covers measurement drift,
/// not a different file.
fn size_slack(model_size: u64) -> u64 {
    (model_size / 10).max(64 * 1024 * 1024)
}

/// The most bytes a model's transfer may reach. Entries with a pinned
/// checksum carry exact sizes; legacy entries carry estimates (one is ~15%
/// under the real file), so they get more room rather than false rejections.
fn transfer_cap(size_bytes: u64, pinned: bool) -> u64 {
    let slack = if pinned {
        size_slack(size_bytes)
    } else {
        (size_bytes / 2).max(256 * 1024 * 1024)
    };
    size_bytes.saturating_add(slack)
}

/// The first byte offset of a `Content-Range: bytes START-END/TOTAL` header.
fn content_range_start(value: &str) -> Option<u64> {
    let range = value.trim().strip_prefix("bytes ")?;
    let (start, _) = range.split_once('-')?;
    start.trim().parse().ok()
}

/// The total size in a `Content-Range: bytes */TOTAL` header, which servers
/// send with a 416 answer.
fn content_range_total(value: &str) -> Option<u64> {
    let range = value.trim().strip_prefix("bytes ")?;
    let (_, total) = range.rsplit_once('/')?;
    total.trim().parse().ok()
}

/// Whether a partial file the server answered 416 for holds the whole file:
/// its size must be the server's total, or, when the server gives none, the
/// catalog's size. Before, it was measured against its own size and passed.
fn part_is_complete(existing: u64, server_total: Option<u64>, catalog_size: u64) -> bool {
    match server_total {
        Some(total) => existing == total,
        None => check_size(existing, catalog_size).is_ok(),
    }
}

/// Whether a downloaded file's size is close enough to the expected one.
/// Rejects both too small (incomplete, lying Content-Length) and too large
/// (the bytes on disk are not the model the catalog describes).
fn check_size(actual_bytes: u64, expected_bytes: u64) -> Result<(), String> {
    // Allow a small fudge factor — some servers report Content-Length slightly
    // off from the actual body. But anything more than ~1% off is suspicious.
    let tolerance = (expected_bytes / 100).max(1024);
    if actual_bytes.saturating_add(tolerance) < expected_bytes {
        return Err(format!(
            "Download incomplete: got {} bytes, expected ~{}",
            actual_bytes, expected_bytes
        ));
    }
    // Too large is just as wrong: it means the bytes on disk are not the
    // model the catalog describes.
    if actual_bytes > expected_bytes.saturating_add(tolerance) {
        return Err(format!(
            "Downloaded file is larger than expected: got {} bytes, expected ~{}",
            actual_bytes, expected_bytes
        ));
    }
    Ok(())
}

/// Verify a downloaded model file is valid by checking size + GGUF magic bytes.
/// Returns Err with a user-facing message if the file is not a usable GGUF.
async fn verify_gguf(path: &Path, expected_bytes: u64) -> Result<(), String> {
    let actual_bytes = fs::metadata(path)
        .await
        .map_err(|e| format!("Cannot stat downloaded file: {}", e))?
        .len();

    check_size(actual_bytes, expected_bytes)?;

    let mut f = fs::File::open(path)
        .await
        .map_err(|e| format!("Cannot read downloaded file: {}", e))?;
    let mut magic = [0u8; 4];
    f.read_exact(&mut magic)
        .await
        .map_err(|e| format!("Cannot read file header: {}", e))?;

    // GGUF magic: "GGUF" (0x47 0x47 0x55 0x46). Older GGML files start with
    // "ggml"/"ggjt"/"ggla" — none of those work in this app, so reject them.
    if &magic != b"GGUF" {
        return Err(
            "Downloaded file is not a valid GGUF model (likely an HTML error page from \
             HuggingFace). Try again or check that the model is publicly available."
                .to_string(),
        );
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        check_size, content_range_start, content_range_total, part_is_complete, sha256_from_header,
        size_slack, transfer_cap,
    };

    #[test]
    fn extracts_quoted_sha256() {
        let hash = "a".repeat(64);
        assert_eq!(sha256_from_header(&format!("\"{}\"", hash)), Some(hash.clone()));
        assert_eq!(sha256_from_header(&format!("W/\"{}\"", hash)), Some(hash));
    }

    #[test]
    fn ignores_non_hash_etags() {
        assert_eq!(sha256_from_header("\"abc123\""), None);
        assert_eq!(sha256_from_header(&"z".repeat(64)), None);
    }

    const GB: u64 = 1_000_000_000;

    #[test]
    fn size_may_drift_slightly_but_not_far() {
        assert!(check_size(GB, GB).is_ok());
        assert!(check_size(GB - 5_000_000, GB).is_ok());
        // 1% of 1 GB is 10 MB: 50 MB short must be rejected.
        assert!(check_size(GB - 50_000_000, GB).is_err());
        assert!(check_size(GB + 50_000_000, GB).is_err());
    }

    #[test]
    fn small_files_get_an_absolute_tolerance() {
        // 1% of 64 KB is under a KB, so the floor keeps small files workable.
        assert!(check_size(64 * 1024 + 900, 64 * 1024).is_ok());
        assert!(check_size(64 * 1024 + 9_000, 64 * 1024).is_err());
    }

    #[test]
    fn slack_is_generous_but_bounded() {
        assert_eq!(size_slack(10 * GB), GB);
        assert_eq!(size_slack(100 * 1024 * 1024), 64 * 1024 * 1024);
        assert_eq!(size_slack(0), 64 * 1024 * 1024);
    }

    #[test]
    fn cap_comes_from_the_catalog_not_the_server() {
        // A pinned 1 GB model may reach 1.1 GB, whatever Content-Length says.
        assert_eq!(transfer_cap(GB, true), GB + GB / 10);
        // A 10 TB claim is far over it and is refused before any byte lands.
        assert!(10_000 * GB > transfer_cap(GB, true));
    }

    #[test]
    fn legacy_estimates_get_room_for_their_real_size() {
        // llama-3.2-1b is listed at 700 MB; the real file is ~808 MB.
        assert!(transfer_cap(700_000_000, false) > 808_000_000);
        assert!(transfer_cap(700_000_000, true) < 808_000_000);
    }

    #[test]
    fn cap_does_not_overflow() {
        assert_eq!(transfer_cap(u64::MAX, true), u64::MAX);
        assert!(check_size(u64::MAX, u64::MAX).is_ok());
    }

    #[test]
    fn reads_the_start_of_a_content_range() {
        assert_eq!(content_range_start("bytes 100-999/1000"), Some(100));
        assert_eq!(content_range_start("bytes 0-0/1"), Some(0));
        assert_eq!(content_range_start("bytes */1000"), None);
        assert_eq!(content_range_start("items 1-2/3"), None);
    }

    #[test]
    fn a_416_counts_as_complete_only_at_the_full_size() {
        assert_eq!(content_range_total("bytes */1000"), Some(1000));
        assert_eq!(content_range_total("bytes 0-9/1000"), Some(1000));
        assert_eq!(content_range_total("bytes */*"), None);
        // The server's total decides.
        assert!(part_is_complete(1000, Some(1000), 5));
        assert!(!part_is_complete(1500, Some(1000), 1500));
        assert!(!part_is_complete(900, Some(1000), 900));
        // Without one, the catalog size does: a part far past it is junk.
        assert!(part_is_complete(GB, None, GB));
        assert!(!part_is_complete(2 * GB, None, GB));
    }
}
