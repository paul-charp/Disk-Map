//! What the app stores: location, size and reset of the settings, snapshots, timeline, reports and log.

use crate::commands::{ClassInfo, Res, config_changed};
use crate::config::Config;
use crate::state::AppState;
use crate::{fmt, log, paths, scheduler, shell};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State, WebviewWindow};

/// Extension of a file being written, before its rename.
const TMP: &str = "tmp";

/// A kind of stored data.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Settings,
    Snapshots,
    Timeline,
    Reports,
    Log,
}

/// The kinds kept in the data folder.
const DATA_KINDS: [Kind; 4] = [Kind::Snapshots, Kind::Timeline, Kind::Reports, Kind::Log];

/// One kind of stored data in the Data section.
#[derive(Serialize)]
pub struct Item {
    kind: Kind,
    path: String,
    count: usize,
    size: String,
}

/// Locations and sizes of everything stored.
#[derive(Serialize)]
pub struct Storage {
    config: String,
    data: String,
    items: Vec<Item>,
}

/// Settings in effect after a reset.
#[derive(Serialize)]
pub struct AfterReset {
    config: Config,
    classes: Vec<ClassInfo>,
}

/// File or folder of a kind below the data folder; none for the settings.
fn path_in(data: &Path, kind: Kind) -> Option<PathBuf> {
    let name = match kind {
        Kind::Settings => return None,
        Kind::Snapshots => "snapshots",
        Kind::Timeline => "timeline",
        Kind::Reports => "reports.jsonl",
        Kind::Log => "diskmap.log",
    };
    Some(data.join(name))
}

/// Files with extension `ext`, or unfinished ones, in the folders directly below `base`.
fn files_below(base: &Path, ext: &str) -> Vec<PathBuf> {
    let entries = |dir: &Path| {
        fs::read_dir(dir)
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
            .map(|e| e.path())
            .collect::<Vec<_>>()
    };
    entries(base)
        .iter()
        .flat_map(|dir| entries(dir))
        .filter(|p| p.extension().is_some_and(|e| e == ext || e == TMP))
        .collect()
}

/// The existing files of a kind.
fn files_in(data: &Path, kind: Kind) -> Vec<PathBuf> {
    let Some(path) = path_in(data, kind) else {
        return Vec::new();
    };
    match kind {
        Kind::Settings => Vec::new(),
        Kind::Snapshots => files_below(&path, "dmsn"),
        Kind::Timeline => files_below(&path, "dmtl"),
        Kind::Reports => existing([path]),
        Kind::Log => existing([path.with_extension("log.1"), path]),
    }
}

fn existing(paths: impl IntoIterator<Item = PathBuf>) -> Vec<PathBuf> {
    paths.into_iter().filter(|p| p.is_file()).collect()
}

/// Deletes the files of a kind and the folders this empties; anything else is left alone.
fn delete_in(data: &Path, kind: Kind) -> Result<(), String> {
    for file in files_in(data, kind) {
        match fs::remove_file(&file) {
            Err(e) if e.kind() != ErrorKind::NotFound => {
                return Err(format!("{}: {e}", file.display()));
            }
            _ => {}
        }
        if matches!(kind, Kind::Snapshots | Kind::Timeline)
            && let Some(dir) = file.parent()
        {
            let _ = fs::remove_dir(dir);
        }
    }
    Ok(())
}

fn delete(data: &Path, kind: Kind) -> Result<(), String> {
    match kind {
        Kind::Log => log::get().reset(|| delete_in(data, kind)),
        _ => delete_in(data, kind),
    }
}

fn item(data: &Path, kind: Kind) -> Option<Item> {
    let files = files_in(data, kind);
    let bytes = files
        .iter()
        .filter_map(|f| fs::metadata(f).ok())
        .map(|m| m.len())
        .sum();
    Some(Item {
        kind,
        path: path_in(data, kind)?.to_string_lossy().into_owned(),
        count: files.len(),
        size: fmt::size(bytes),
    })
}

fn collect() -> Result<Storage, String> {
    let data = paths::data_dir().ok_or("No data folder")?;
    let config = paths::config_path().ok_or("No config path")?;
    Ok(Storage {
        config: config.to_string_lossy().into_owned(),
        items: DATA_KINDS.iter().filter_map(|&k| item(&data, k)).collect(),
        data: data.to_string_lossy().into_owned(),
    })
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

/// Where the app stores its files, and how much.
#[tauri::command]
pub async fn storage() -> Res<Storage> {
    Ok(blocking(collect).await?)
}

/// Shows a kind of stored data in Explorer, or the data folder with `None`.
#[tauri::command]
pub async fn storage_open(kind: Option<Kind>) -> Res<()> {
    let data = paths::ensure_data_dir().map_err(|e| e.to_string())?;
    let path = match kind {
        Some(Kind::Settings) => paths::config_path().ok_or("No config path")?,
        Some(k) => path_in(&data, k).unwrap_or(data),
        None => data,
    };
    if path.is_file() {
        shell::reveal(&path.to_string_lossy());
    } else if let Some(dir) = path.ancestors().find(|p| p.is_dir()) {
        shell::open(&dir.to_string_lossy());
    }
    Ok(())
}

/// Deletes a kind of stored data, or all of it with `None`. Settings return to their defaults, which
/// also deletes the scheduled task; when that fails nothing is reset.
#[tauri::command]
pub async fn storage_reset(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    kind: Option<Kind>,
) -> Res<AfterReset> {
    if matches!(kind, None | Some(Kind::Settings)) {
        let schedule = state.lock().cfg.schedule.clone();
        blocking(move || scheduler::remove(&schedule, false)).await?;
        let before = {
            let mut g = state.lock();
            let before = std::mem::take(&mut g.cfg);
            g.cfg.save();
            before
        };
        config_changed(&app, &window, &state, &before);
    }
    let data = paths::data_dir().ok_or("No data folder")?;
    blocking(move || {
        DATA_KINDS
            .into_iter()
            .filter(|&k| kind.is_none_or(|only| only == k))
            .try_for_each(|k| delete(&data, k))
    })
    .await?;
    let g = state.lock();
    Ok(AfterReset {
        config: g.cfg.clone(),
        classes: crate::commands::class_infos(&g.classes),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(path: PathBuf) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "x").unwrap();
    }

    #[test]
    fn deletes_only_its_own_files() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        put(data.join("snapshots/a/1.dmsn"));
        put(data.join("snapshots/a/2-keep.dmsn"));
        put(data.join("snapshots/b/1.dmsn"));
        put(data.join("snapshots/b/notes.txt"));
        put(data.join("timeline/a/1.dmtl"));
        put(data.join("timeline/a/2.dmtl.tmp"));
        assert_eq!(files_in(data, Kind::Snapshots).len(), 3);
        delete_in(data, Kind::Snapshots).unwrap();
        assert!(!data.join("snapshots/a").exists());
        assert!(data.join("snapshots/b/notes.txt").exists());
        assert_eq!(files_in(data, Kind::Timeline).len(), 2);
        delete_in(data, Kind::Timeline).unwrap();
        assert!(!data.join("timeline/a").exists());
    }

    #[test]
    fn deletes_reports_and_both_logs() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        for name in ["reports.jsonl", "diskmap.log", "diskmap.log.1", "other.log"] {
            put(data.join(name));
        }
        assert_eq!(files_in(data, Kind::Log).len(), 2);
        delete_in(data, Kind::Log).unwrap();
        delete_in(data, Kind::Reports).unwrap();
        delete_in(data, Kind::Reports).unwrap();
        assert!(data.join("other.log").exists());
        assert_eq!(fs::read_dir(data).unwrap().count(), 1);
    }
}
