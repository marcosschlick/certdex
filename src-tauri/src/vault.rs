use crate::document::StagedDocuments;
use crate::managed_file::{resolve_managed_file, to_relative_vault_path};
use crate::search::EmbeddingWorker;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::RwLock;

pub(crate) const VAULT_META_DIR: &str = ".certdex";
pub(crate) const VAULT_DB_FILE: &str = "app.db";
const CONFIG_FILE: &str = "config.json";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub(crate) struct VaultConfig {
    pub(crate) vault_path: String,
}

#[derive(Clone)]
pub(crate) struct ActiveVault {
    pub(crate) path: PathBuf,
    pub(crate) pool: SqlitePool,
}

#[derive(Default)]
struct VaultInner {
    active: Option<ActiveVault>,
    missing_path: Option<String>,
}

#[derive(Clone, Default)]
pub(crate) struct VaultState(Arc<RwLock<VaultInner>>);

impl VaultState {
    pub(crate) fn from_startup(active: Option<ActiveVault>, missing_path: Option<String>) -> Self {
        Self(Arc::new(RwLock::new(VaultInner {
            active,
            missing_path,
        })))
    }

    pub(crate) async fn active(&self) -> Result<ActiveVault, String> {
        self.0
            .read()
            .await
            .active
            .clone()
            .ok_or_else(|| "vault.not_selected".to_string())
    }

    pub(crate) async fn current_pool(&self) -> Option<SqlitePool> {
        self.0
            .read()
            .await
            .active
            .as_ref()
            .map(|vault| vault.pool.clone())
    }

    pub(crate) async fn missing_path(&self) -> Option<String> {
        self.0.read().await.missing_path.clone()
    }

    pub(crate) async fn swap(&self, next: ActiveVault) -> Option<ActiveVault> {
        let mut guard = self.0.write().await;
        guard.missing_path = None;
        guard.active.replace(next)
    }
}

pub(crate) fn resolve_vault_dir(home: &Path, input: &str) -> Result<PathBuf, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("vault.path_required".into());
    }
    let expanded = if trimmed == "~" {
        home.to_path_buf()
    } else if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        home.join(rest)
    } else {
        PathBuf::from(trimmed)
    };
    if !expanded.is_absolute() {
        return Err("vault.path_not_absolute".into());
    }
    let normalized: PathBuf = expanded.components().collect();
    if normalized.join(VAULT_META_DIR).is_dir()
        || normalized.join(VAULT_META_DIR).join(VAULT_DB_FILE).is_file()
    {
        return Ok(normalized);
    }
    if normalized
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("certdex"))
    {
        return Ok(normalized);
    }
    Ok(normalized.join("Certdex"))
}

pub(crate) fn load_config(app_data_dir: &Path) -> Option<VaultConfig> {
    let raw = fs::read_to_string(app_data_dir.join(CONFIG_FILE)).ok()?;
    let config: VaultConfig = serde_json::from_str(&raw).ok()?;
    if config.vault_path.trim().is_empty() {
        None
    } else {
        Some(config)
    }
}

pub(crate) fn save_config(app_data_dir: &Path, vault_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(app_data_dir).map_err(|_| "app.directory_unavailable".to_string())?;
    let config = VaultConfig {
        vault_path: vault_dir.to_string_lossy().into_owned(),
    };
    let json = serde_json::to_string_pretty(&config).map_err(|_| "vault.create_failed".to_string())?;
    fs::write(app_data_dir.join(CONFIG_FILE), json).map_err(|_| "vault.create_failed".to_string())
}

pub(crate) async fn open_vault_at(vault_dir: &Path) -> Result<ActiveVault, String> {
    let meta_dir = vault_dir.join(VAULT_META_DIR);
    fs::create_dir_all(&meta_dir).map_err(|_| "vault.create_failed".to_string())?;
    let pool = crate::database::initialize(&meta_dir.join(VAULT_DB_FILE))
        .await
        .map_err(|_| "database.error".to_string())?;
    Ok(ActiveVault {
        path: vault_dir.to_path_buf(),
        pool,
    })
}

pub(crate) async fn migrate_legacy_vault(
    app_data_dir: &Path,
    home: &Path,
) -> Result<Option<PathBuf>, String> {
    let legacy_db = app_data_dir.join(VAULT_DB_FILE);
    if app_data_dir.join(CONFIG_FILE).exists() || !legacy_db.exists() {
        return Ok(None);
    }
    let legacy_pool = crate::database::initialize(&legacy_db)
        .await
        .map_err(|_| "database.error".to_string())?;
    let has_profile: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM profile)")
        .fetch_one(&legacy_pool)
        .await
        .unwrap_or(false);
    let has_documents: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM documents)")
        .fetch_one(&legacy_pool)
        .await
        .unwrap_or(false);
    if !has_profile && !has_documents {
        legacy_pool.close().await;
        return Ok(None);
    }
    let target_vault = crate::profile::load_documents_dir(&legacy_pool, home).await?;
    let legacy_docs_dir = app_data_dir.join("documents");
    let _ = crate::document::reorganize_documents(&legacy_pool, &target_vault, &[&legacy_docs_dir])
        .await;
    let legacy_photo: Option<String> =
        sqlx::query_scalar("SELECT photo_path FROM profile WHERE id = 1")
            .fetch_optional(&legacy_pool)
            .await
            .ok()
            .flatten()
            .flatten();
    let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(&legacy_pool)
        .await;
    legacy_pool.close().await;

    let meta_dir = target_vault.join(VAULT_META_DIR);
    fs::create_dir_all(&meta_dir).map_err(|_| "vault.create_failed".to_string())?;
    let target_db = meta_dir.join(VAULT_DB_FILE);
    if !target_db.exists() {
        fs::copy(&legacy_db, &target_db).map_err(|_| "vault.create_failed".to_string())?;
        let target_photo_rel = if let Ok(Some(old_photo)) =
            resolve_managed_file(&[&app_data_dir.join("profile")], legacy_photo.as_deref())
            && let Some(file_name) = old_photo.file_name()
        {
            let target_profile_dir = meta_dir.join("profile");
            fs::create_dir_all(&target_profile_dir)
                .map_err(|_| "vault.create_failed".to_string())?;
            let target_photo = target_profile_dir.join(file_name);
            if !target_photo.exists() {
                let _ = fs::copy(&old_photo, &target_photo);
            }
            target_photo
                .exists()
                .then(|| to_relative_vault_path(&meta_dir, &target_photo))
        } else {
            None
        };
        let migrated_pool = crate::database::initialize(&target_db)
            .await
            .map_err(|_| "database.error".to_string())?;
        let doc_rows: Vec<(i64, String)> =
            sqlx::query_as("SELECT id, file_path FROM documents WHERE file_path IS NOT NULL")
                .fetch_all(&migrated_pool)
                .await
                .map_err(|_| "database.error".to_string())?;
        for (id, raw_path) in doc_rows {
            if let Ok(Some(resolved)) = resolve_managed_file(&[&target_vault], Some(&raw_path)) {
                let relative = to_relative_vault_path(&target_vault, &resolved);
                sqlx::query("UPDATE documents SET file_path = ? WHERE id = ?")
                    .bind(relative)
                    .bind(id)
                    .execute(&migrated_pool)
                    .await
                    .map_err(|_| "database.error".to_string())?;
            }
        }
        if let Some(rel_photo) = target_photo_rel {
            sqlx::query("UPDATE profile SET photo_path = ? WHERE id = 1")
                .bind(rel_photo)
                .execute(&migrated_pool)
                .await
                .map_err(|_| "database.error".to_string())?;
        }
        let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
            .execute(&migrated_pool)
            .await;
        migrated_pool.close().await;
    }
    save_config(app_data_dir, &target_vault)?;
    Ok(Some(target_vault))
}

pub(crate) async fn initialize_startup_vault(app_data_dir: &Path, home: &Path) -> VaultState {
    let _ = migrate_legacy_vault(app_data_dir, home).await;
    let Some(config) = load_config(app_data_dir) else {
        return VaultState::default();
    };
    let path = PathBuf::from(&config.vault_path);
    if !path.is_dir() {
        return VaultState::from_startup(None, Some(config.vault_path));
    }
    match open_vault_at(&path).await {
        Ok(active) => VaultState::from_startup(Some(active), None),
        Err(_) => VaultState::from_startup(None, Some(config.vault_path)),
    }
}

#[derive(Serialize)]
pub(crate) struct VaultStatus {
    pub(crate) vault_path: Option<String>,
    pub(crate) default_path: String,
    pub(crate) missing_vault_path: Option<String>,
    pub(crate) profile_complete: bool,
}

#[derive(Serialize)]
pub(crate) struct VaultSelection {
    pub(crate) vault_path: String,
    pub(crate) profile_complete: bool,
}

#[tauri::command]
pub(crate) async fn get_vault_status(
    app: tauri::AppHandle,
    vault: State<'_, VaultState>,
) -> Result<VaultStatus, String> {
    let home = app
        .path()
        .home_dir()
        .map_err(|_| "app.directory_unavailable".to_string())?;
    let default_path = home.join("Certdex").to_string_lossy().into_owned();
    let missing_vault_path = vault.missing_path().await;
    match vault.active().await {
        Ok(active) => {
            let profile = crate::profile::load(&active.pool)
                .await
                .map_err(|_| "database.error".to_string())?;
            Ok(VaultStatus {
                vault_path: Some(active.path.to_string_lossy().into_owned()),
                default_path,
                missing_vault_path,
                profile_complete: crate::profile::is_complete(&profile),
            })
        }
        Err(_) => Ok(VaultStatus {
            vault_path: None,
            default_path,
            missing_vault_path,
            profile_complete: false,
        }),
    }
}

#[tauri::command]
pub(crate) async fn pick_vault_folder(
    app: tauri::AppHandle,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    let mut builder = app.dialog().file();
    if let Some(dir) = initial_dir
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let path = PathBuf::from(dir);
        let start_dir = if path.is_dir() {
            Some(path)
        } else {
            path.parent()
                .filter(|parent| parent.is_dir())
                .map(Path::to_path_buf)
        };
        if let Some(start_dir) = start_dir {
            builder = builder.set_directory(start_dir);
        }
    }
    let (sender, receiver) = tokio::sync::oneshot::channel();
    builder.pick_folder(move |folder| {
        let _ = sender.send(folder.and_then(|file| file.into_path().ok()));
    });
    let picked = receiver.await.map_err(|_| "vault.pick_failed".to_string())?;
    Ok(picked.map(|path| path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub(crate) async fn select_vault(
    app: tauri::AppHandle,
    vault: State<'_, VaultState>,
    embedding_worker: State<'_, EmbeddingWorker>,
    staged: State<'_, StagedDocuments>,
    path: String,
) -> Result<VaultSelection, String> {
    let home = app
        .path()
        .home_dir()
        .map_err(|_| "app.directory_unavailable".to_string())?;
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "app.directory_unavailable".to_string())?;
    let target = resolve_vault_dir(&home, &path)?;
    let next = open_vault_at(&target).await?;
    let profile = crate::profile::load(&next.pool)
        .await
        .map_err(|_| "database.error".to_string())?;
    let profile_complete = crate::profile::is_complete(&profile);
    save_config(&data_dir, &target)?;
    let previous = vault.swap(next).await;
    if let Some(old) = previous {
        old.pool.close().await;
    }
    staged.clear();
    embedding_worker.wake();
    Ok(VaultSelection {
        vault_path: target.to_string_lossy().into_owned(),
        profile_complete,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "{label}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    #[test]
    fn resolves_vault_dir_without_nesting_and_rejects_invalid_paths() {
        let root = temp_root("vault-resolve");
        let home = root.join("home");
        let docs = home.join("Documents");
        let existing_custom = home.join("Archive");
        fs::create_dir_all(&docs).unwrap();
        fs::create_dir_all(existing_custom.join(VAULT_META_DIR)).unwrap();

        assert_eq!(
            resolve_vault_dir(&home, &docs.to_string_lossy()).unwrap(),
            docs.join("Certdex")
        );
        assert_eq!(
            resolve_vault_dir(&home, "~/Documents/").unwrap(),
            docs.join("Certdex")
        );
        assert_eq!(
            resolve_vault_dir(&home, "~/Certdex").unwrap(),
            home.join("Certdex")
        );
        assert_eq!(
            resolve_vault_dir(&home, &home.join("certdex").to_string_lossy()).unwrap(),
            home.join("certdex")
        );
        assert_eq!(
            resolve_vault_dir(&home, &existing_custom.to_string_lossy()).unwrap(),
            existing_custom
        );
        assert_eq!(
            resolve_vault_dir(&home, "").unwrap_err(),
            "vault.path_required"
        );
        assert_eq!(
            resolve_vault_dir(&home, "relative/certdex").unwrap_err(),
            "vault.path_not_absolute"
        );

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn opens_empty_and_existing_vaults_and_preserves_portability_when_moved() {
        tauri::async_runtime::block_on(async {
            let root = temp_root("vault-open-move");
            let first_vault_dir = root.join("VaultOne");
            let moved_vault_dir = root.join("MovedLocation/VaultOne");

            let active = open_vault_at(&first_vault_dir).await.unwrap();
            assert!(first_vault_dir.join(VAULT_META_DIR).join(VAULT_DB_FILE).is_file());
            let empty_profile = crate::profile::load(&active.pool).await.unwrap();
            assert!(!crate::profile::is_complete(&empty_profile));

            sqlx::query(
                "INSERT INTO profile (id, name, email, phone, city, state, country)
                 VALUES (1, 'Ada Lovelace', 'ada@example.com', '+55 53 99999-0000', 'Pelotas', 'RS', 'Brazil')",
            )
            .execute(&active.pool)
            .await
            .unwrap();
            let doc_file = first_vault_dir.join("2025/ifsul/curso_ifsul_2025.pdf");
            fs::create_dir_all(doc_file.parent().unwrap()).unwrap();
            fs::write(&doc_file, b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF").unwrap();
            let rel_doc = to_relative_vault_path(&first_vault_dir, &doc_file);
            assert_eq!(rel_doc, "2025/ifsul/curso_ifsul_2025.pdf");
            sqlx::query("INSERT INTO documents (type, title, file_path) VALUES ('course', 'Rust', ?)")
                .bind(&rel_doc)
                .execute(&active.pool)
                .await
                .unwrap();
            let photo_dir = first_vault_dir.join(VAULT_META_DIR).join("profile");
            fs::create_dir_all(&photo_dir).unwrap();
            let photo_file = photo_dir.join("photo-1-0.png");
            fs::write(&photo_file, b"png").unwrap();
            let rel_photo = to_relative_vault_path(&first_vault_dir.join(VAULT_META_DIR), &photo_file);
            assert_eq!(rel_photo, "profile/photo-1-0.png");
            sqlx::query("UPDATE profile SET photo_path = ? WHERE id = 1")
                .bind(&rel_photo)
                .execute(&active.pool)
                .await
                .unwrap();
            let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
                .execute(&active.pool)
                .await;
            active.pool.close().await;

            fs::create_dir_all(moved_vault_dir.parent().unwrap()).unwrap();
            fs::rename(&first_vault_dir, &moved_vault_dir).unwrap();

            let reopened = open_vault_at(&moved_vault_dir).await.unwrap();
            let loaded_profile = crate::profile::load(&reopened.pool).await.unwrap();
            assert!(crate::profile::is_complete(&loaded_profile));
            let resolved_doc = resolve_managed_file(&[&moved_vault_dir], Some(&rel_doc))
                .unwrap()
                .unwrap();
            assert_eq!(resolved_doc, moved_vault_dir.join("2025/ifsul/curso_ifsul_2025.pdf").canonicalize().unwrap());
            let resolved_photo = resolve_managed_file(
                &[&moved_vault_dir.join(VAULT_META_DIR)],
                Some(&rel_photo),
            )
            .unwrap()
            .unwrap();
            assert_eq!(resolved_photo, moved_vault_dir.join(".certdex/profile/photo-1-0.png").canonicalize().unwrap());
            reopened.pool.close().await;

            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn migrates_legacy_app_data_vault_once_with_relative_paths() {
        tauri::async_runtime::block_on(async {
            let root = temp_root("vault-legacy-migrate");
            let app_data_dir = root.join("app_data");
            let home = root.join("home");
            let custom_vault = home.join("MyVault");
            fs::create_dir_all(&app_data_dir).unwrap();
            fs::create_dir_all(&home).unwrap();

            let legacy_pool = crate::database::initialize(&app_data_dir.join(VAULT_DB_FILE))
                .await
                .unwrap();
            sqlx::query(
                "INSERT INTO profile (id, name, email, phone, city, state, country, documents_dir)
                 VALUES (1, 'Ada Lovelace', 'ada@example.com', '+55 53 99999-0000', 'Pelotas', 'RS', 'Brazil', ?)",
            )
            .bind(custom_vault.to_string_lossy().as_ref())
            .execute(&legacy_pool)
            .await
            .unwrap();
            let old_photo_dir = app_data_dir.join("profile");
            fs::create_dir_all(&old_photo_dir).unwrap();
            let old_photo = old_photo_dir.join("photo-99-0.png");
            fs::write(&old_photo, b"photo-bytes").unwrap();
            sqlx::query("UPDATE profile SET photo_path = ? WHERE id = 1")
                .bind(old_photo.to_string_lossy().as_ref())
                .execute(&legacy_pool)
                .await
                .unwrap();
            let legacy_doc = app_data_dir.join("documents/2025/ifsul/old.pdf");
            fs::create_dir_all(legacy_doc.parent().unwrap()).unwrap();
            fs::write(&legacy_doc, b"%PDF-1.4\n%%EOF").unwrap();
            sqlx::query("INSERT INTO organizations (id, name, normalized_name) VALUES (1, 'IFSul', 'ifsul')")
                .execute(&legacy_pool)
                .await
                .unwrap();
            sqlx::query(
                "INSERT INTO documents (id, type, title, issue_date, organization_id, stored_filename, file_path, file_hash, extracted_text)
                 VALUES (1, 'course', 'Legacy Course', '2025-05-01', 1, 'old.pdf', ?, 'hash1', '')",
            )
            .bind(legacy_doc.to_string_lossy().as_ref())
            .execute(&legacy_pool)
            .await
            .unwrap();
            legacy_pool.close().await;

            let state = initialize_startup_vault(&app_data_dir, &home).await;
            let active = state.active().await.unwrap();
            assert_eq!(active.path, custom_vault);
            assert!(custom_vault.join(VAULT_META_DIR).join(VAULT_DB_FILE).is_file());
            assert_eq!(load_config(&app_data_dir).unwrap().vault_path, custom_vault.to_string_lossy());
            let doc_path: String = sqlx::query_scalar("SELECT file_path FROM documents WHERE id = 1")
                .fetch_one(&active.pool)
                .await
                .unwrap();
            assert_eq!(doc_path, "2025/ifsul/legacy_course_ifsul_2025.pdf");
            let photo_path: String = sqlx::query_scalar("SELECT photo_path FROM profile WHERE id = 1")
                .fetch_one(&active.pool)
                .await
                .unwrap();
            assert_eq!(photo_path, "profile/photo-99-0.png");
            assert!(custom_vault.join(VAULT_META_DIR).join("profile/photo-99-0.png").is_file());
            active.pool.close().await;

            assert_eq!(migrate_legacy_vault(&app_data_dir, &home).await.unwrap(), None);
            fs::remove_dir_all(root).unwrap();
        });
    }
}
