//! N-API exports for Electron / Node.js wrapping `maglev_core::MaglevEngine`.
//!
//! Every async call executes on libuv's worker pool via `napi::Task`, wraps the engine call
//! in `catch_unwind`, and resolves a JSON Result envelope string (never throwing for engine errors).

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Arc;

use maglev_core::engine::MaglevEngine;
use maglev_core::error::{ok_empty, ok_envelope, panic_envelope, result_envelope, EngineError};
use maglev_core::simd::MATRIX_SIZE;
use napi::bindgen_prelude::*;
use napi_derive::napi;
use parking_lot::Mutex;

static ENGINE: Mutex<Option<Arc<MaglevEngine>>> = Mutex::new(None);
static INIT_LOCK: Mutex<()> = Mutex::new(());

fn guarded(f: impl FnOnce() -> String) -> String {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|_| panic_envelope())
}

fn with_engine(f: impl FnOnce(&Arc<MaglevEngine>) -> String) -> String {
    let engine = ENGINE.lock().clone();
    match engine {
        Some(e) => f(&e),
        None => EngineError::not_initialized().to_json(),
    }
}

pub struct BlockingJsonTask(Option<Box<dyn FnOnce() -> String + Send>>);

impl Task for BlockingJsonTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        let f = self
            .0
            .take()
            .ok_or_else(|| Error::from_reason("Task already consumed"))?;
        Ok(guarded(f))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

fn spawn_json<F>(f: F) -> AsyncTask<BlockingJsonTask>
where
    F: FnOnce() -> String + Send + 'static,
{
    AsyncTask::new(BlockingJsonTask(Some(Box::new(f))))
}

pub struct BitfieldTask(String);

impl Task for BitfieldTask {
    type Output = Vec<u8>;
    type JsValue = Buffer;

    fn compute(&mut self) -> Result<Self::Output> {
        let id = self.0.clone();
        let out = catch_unwind(AssertUnwindSafe(|| {
            let engine = ENGINE.lock().clone();
            let Some(engine) = engine else {
                return Vec::new();
            };
            let mut grid = [0u8; MATRIX_SIZE];
            if !engine.piece_bitfield(&id, &mut grid) {
                return Vec::new();
            }
            grid.to_vec()
        }))
        .unwrap_or_default();
        Ok(out)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output.into())
    }
}

#[napi]
pub fn native_init(
    config_json: String,
    session_dir: String,
    default_download_dir: String,
) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        let _init = INIT_LOCK.lock();
        if let Some(existing) = ENGINE.lock().clone() {
            return ok_envelope(&existing.init_result());
        }
        match MaglevEngine::new(&config_json, &session_dir, &default_download_dir) {
            Ok(engine) => {
                let r = ok_envelope(&engine.init_result());
                *ENGINE.lock() = Some(engine);
                r
            }
            Err(e) => e.to_json(),
        }
    })
}

#[napi]
pub fn native_shutdown() -> AsyncTask<BlockingJsonTask> {
    spawn_json(|| {
        let _init = INIT_LOCK.lock();
        let engine = ENGINE.lock().take();
        match engine {
            Some(e) => result_envelope(e.shutdown()),
            None => ok_empty(),
        }
    })
}

#[napi]
pub fn native_resolve_metadata(source: String, timeout_ms: i64) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.resolve_metadata(&source, timeout_ms))))
}

#[napi]
pub fn native_resolve_activity(info_hash: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.resolve_activity(&info_hash))))
}

#[napi]
pub fn native_cancel_resolve(info_hash: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        with_engine(|e| match e.cancel_resolve(&info_hash) {
            Ok(()) => ok_empty(),
            Err(err) => err.to_json(),
        })
    })
}

#[napi]
pub fn native_add_torrent(source: String, options_json: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.add_torrent(&source, &options_json))))
}

#[napi]
pub fn native_list_torrents() -> AsyncTask<BlockingJsonTask> {
    spawn_json(|| with_engine(|e| result_envelope(e.list())))
}

#[napi]
pub fn native_get_detail(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.detail(&id))))
}

#[napi]
pub fn native_pause(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.pause(&id))))
}

#[napi]
pub fn native_resume(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.resume(&id))))
}

#[napi]
pub fn native_resume_anyway(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.resume_anyway(&id))))
}

#[napi]
pub fn native_recheck(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.recheck(&id))))
}

#[napi]
pub fn native_delete(id: String, delete_files: bool) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.delete(&id, delete_files))))
}

#[napi]
pub fn native_set_included_files(id: String, indices_json: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.set_included_files(&id, &indices_json))))
}

#[napi]
pub fn native_set_file_priorities(
    id: String,
    priorities_json: String,
) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        with_engine(|e| result_envelope(e.set_file_priorities(&id, &priorities_json)))
    })
}

#[napi]
pub fn native_remove_files(id: String, indices_json: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.remove_files(&id, &indices_json))))
}

#[napi]
pub fn native_set_torrent_limits(id: String, limits_json: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.set_torrent_limits(&id, &limits_json))))
}

#[napi]
pub fn native_move_storage(id: String, dest_dir: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.move_storage(&id, &dest_dir))))
}

#[napi]
pub fn native_reannounce(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.reannounce(&id))))
}

#[napi]
pub fn native_add_trackers(id: String, urls_json: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.add_trackers(&id, &urls_json))))
}

#[napi]
pub fn native_remove_tracker(id: String, url: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.remove_tracker(&id, &url))))
}

#[napi]
pub fn native_export_torrent(id: String, dest_path: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.export_torrent(&id, &dest_path))))
}

#[napi]
pub fn native_set_health(id: String, tag: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.set_health(&id, &tag))))
}

#[napi]
pub fn native_release_to_health(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.release_to_health(&id))))
}

#[napi]
pub fn native_scan_file_health() -> AsyncTask<BlockingJsonTask> {
    spawn_json(|| with_engine(|e| result_envelope(e.scan_file_health_now())))
}

#[napi]
pub fn native_file_health(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.file_health(&id))))
}

#[napi]
pub fn native_resolve_files(
    id: String,
    action: String,
    indices_json: String,
    dir: String,
) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        with_engine(|e| result_envelope(e.resolve_files(&id, &action, &indices_json, &dir)))
    })
}

#[napi]
pub fn native_set_global_limits(down_bps: i64, up_bps: i64) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.set_global_limits(down_bps, up_bps))))
}

#[napi]
pub fn native_apply_config(config_json: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.apply_config(&config_json))))
}

#[napi]
pub fn native_get_effective_config() -> AsyncTask<BlockingJsonTask> {
    spawn_json(|| with_engine(|e| ok_envelope(&e.effective_config())))
}

#[napi]
pub fn native_set_transfers_allowed(allowed: bool, reason: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        with_engine(|e| result_envelope(e.set_transfers_allowed(allowed, &reason)))
    })
}

#[napi]
pub fn native_set_network_metered(metered: bool) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        with_engine(|e| {
            e.set_network_metered(metered);
            result_envelope(Ok(()))
        })
    })
}

#[napi]
pub fn native_set_network_off(off: bool) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        maglev_core::engine::set_network_off(off);
        ok_empty()
    })
}

#[napi]
pub fn native_network_changed() -> AsyncTask<BlockingJsonTask> {
    spawn_json(|| {
        with_engine(|e| {
            e.network_changed();
            result_envelope(Ok(()))
        })
    })
}

#[napi]
pub fn native_get_piece_bitfield(id: String) -> AsyncTask<BitfieldTask> {
    AsyncTask::new(BitfieldTask(id))
}

#[napi]
pub fn native_stream_url(id: String, file_index: i32) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.stream_url(&id, file_index))))
}

#[napi]
pub fn native_version() -> String {
    guarded(MaglevEngine::version)
}

// ---- URL downloads ----------------------------------------------------

#[napi]
pub fn native_probe_url(
    url: String,
    options_json: String,
    timeout_ms: i64,
) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.probe_url(&url, &options_json, timeout_ms))))
}

#[napi]
pub fn native_probe_stream(
    url: String,
    options_json: String,
    timeout_ms: i64,
) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        with_engine(|e| result_envelope(e.probe_stream(&url, &options_json, timeout_ms)))
    })
}

#[napi]
pub fn native_finish_mux(
    id: String,
    ok: bool,
    error_message: String,
) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.finish_mux(&id, ok, &error_message))))
}

#[napi]
pub fn native_add_download(url: String, options_json: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.add_download(&url, &options_json))))
}

#[napi]
pub fn native_pause_download(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.pause_download(&id))))
}

#[napi]
pub fn native_resume_download(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.resume_download(&id))))
}

#[napi]
pub fn native_resume_download_anyway(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.resume_download_anyway(&id))))
}

#[napi]
pub fn native_retry_download(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.retry_download(&id))))
}

#[napi]
pub fn native_remove_download(id: String, delete_files: bool) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.remove_download(&id, delete_files))))
}

#[napi]
pub fn native_refresh_download_url(
    id: String,
    url: String,
    options_json: String,
) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || {
        with_engine(|e| result_envelope(e.refresh_download_url(&id, &url, &options_json)))
    })
}

#[napi]
pub fn native_allow_lan_host(id: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.allow_lan_host(&id))))
}

#[napi]
pub fn native_set_download_limits(id: String, json: String) -> AsyncTask<BlockingJsonTask> {
    spawn_json(move || with_engine(|e| result_envelope(e.set_download_limits(&id, &json))))
}
