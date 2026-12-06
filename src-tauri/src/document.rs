use crate::entities::{named_id, normalize_name};
use crate::managed_file::{
    commit_file_change, discard_file, read_managed_file, resolve_managed_file,
    to_relative_vault_path,
};
use sqlx::SqlitePool;
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
};
use tauri::State;
const SHA256_CONSTANTS: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

fn compress_sha256_block(hash: &mut [u32; 8], chunk: &[u8; 64]) {
    let mut words = [0u32; 64];
    for (word, bytes) in words.iter_mut().zip(chunk.as_chunks::<4>().0) {
        *word = u32::from_be_bytes(*bytes);
    }
    for i in 16..64 {
        let s0 = words[i - 15].rotate_right(7)
            ^ words[i - 15].rotate_right(18)
            ^ (words[i - 15] >> 3);
        let s1 = words[i - 2].rotate_right(17)
            ^ words[i - 2].rotate_right(19)
            ^ (words[i - 2] >> 10);
        words[i] = words[i - 16]
            .wrapping_add(s0)
            .wrapping_add(words[i - 7])
            .wrapping_add(s1);
    }
    let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *hash;
    for i in 0..64 {
        let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
        let choice = (e & f) ^ (!e & g);
        let temp1 = h
            .wrapping_add(s1)
            .wrapping_add(choice)
            .wrapping_add(SHA256_CONSTANTS[i])
            .wrapping_add(words[i]);
        let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
        let majority = (a & b) ^ (a & c) ^ (b & c);
        let temp2 = s0.wrapping_add(majority);
        h = g;
        g = f;
        f = e;
        e = d.wrapping_add(temp1);
        d = c;
        c = b;
        b = a;
        a = temp1.wrapping_add(temp2);
    }
    for (value, result) in hash.iter_mut().zip([a, b, c, d, e, f, g, h]) {
        *value = value.wrapping_add(result);
    }
}

fn sha256(data: &[u8]) -> String {
    let mut hash: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];
    let (chunks, remainder) = data.as_chunks::<64>();
    for chunk in chunks {
        compress_sha256_block(&mut hash, chunk);
    }
    let mut tail = [0u8; 128];
    let rem_len = remainder.len();
    tail[..rem_len].copy_from_slice(remainder);
    tail[rem_len] = 0x80;
    let total_tail_len = if rem_len < 56 { 64 } else { 128 };
    let bit_length = (data.len() as u64).wrapping_mul(8);
    tail[total_tail_len - 8..total_tail_len].copy_from_slice(&bit_length.to_be_bytes());
    for chunk in tail[..total_tail_len].as_chunks::<64>().0 {
        compress_sha256_block(&mut hash, chunk);
    }
    hash.iter().map(|value| format!("{value:08x}")).collect()
}

fn document_extension(data: &[u8]) -> Result<&'static str, String> {
    if data.starts_with(b"%PDF-") {
        return Ok("pdf");
    }
    match image::guess_format(data) {
        Ok(image::ImageFormat::Png) => Ok("png"),
        Ok(image::ImageFormat::Jpeg) => Ok("jpg"),
        _ => Err("document.unsupported_file_type".into()),
    }
}

struct StagedFile {
    id: String,
    dir: PathBuf,
    path: PathBuf,
}

#[derive(Default)]
pub(crate) struct StagedDocuments(Mutex<Option<StagedFile>>);

impl Drop for StagedDocuments {
    fn drop(&mut self) {
        if let Ok(guard) = self.0.get_mut()
            && let Some(entry) = guard.take()
        {
            let _ = fs::remove_dir_all(entry.dir);
        }
    }
}

impl StagedDocuments {
    fn stage(&self, data: &[u8], extension: &str) -> Result<(String, PathBuf), String> {
        static NEXT_STAGED: AtomicU64 = AtomicU64::new(1);
        let dir = crate::pdf::create_temp_directory()?;
        let path = dir.join(format!("input.{extension}"));
        if fs::write(&path, data).is_err() {
            let _ = fs::remove_dir_all(&dir);
            return Err("document.read_failed".into());
        }
        let id = format!("staged-{}", NEXT_STAGED.fetch_add(1, Ordering::Relaxed));
        let previous = match self.0.lock() {
            Ok(mut guard) => guard.replace(StagedFile {
                id: id.clone(),
                dir,
                path: path.clone(),
            }),
            Err(_) => {
                let _ = fs::remove_dir_all(&dir);
                return Err("document.read_failed".into());
            }
        };
        if let Some(prev) = previous {
            let _ = fs::remove_dir_all(prev.dir);
        }
        Ok((id, path))
    }

    pub(crate) fn clear(&self) {
        let previous = self.0.lock().ok().and_then(|mut guard| guard.take());
        if let Some(prev) = previous {
            let _ = fs::remove_dir_all(prev.dir);
        }
    }

    fn read(&self, id: &str) -> Result<Vec<u8>, String> {
        let path = self
            .0
            .lock()
            .ok()
            .and_then(|guard| {
                guard
                    .as_ref()
                    .filter(|entry| entry.id == id)
                    .map(|entry| entry.path.clone())
            })
            .ok_or_else(|| "document.read_failed".to_string())?;
        fs::read(&path).map_err(|_| "document.read_failed".to_string())
    }

    fn remove(&self, id: &str) {
        let removed = self.0.lock().ok().and_then(|mut guard| {
            if guard.as_ref().is_some_and(|entry| entry.id == id) {
                guard.take()
            } else {
                None
            }
        });
        if let Some(entry) = removed {
            let _ = fs::remove_dir_all(entry.dir);
        }
    }
}

#[derive(serde::Serialize)]
pub(crate) struct PreparedDocument {
    pub(crate) hash: String,
    pub(crate) duplicate: bool,
    pub(crate) staged_id: Option<String>,
    pub(crate) reading: Option<crate::pdf::ExtractedText>,
}

pub(crate) async fn prepare_document_bytes(
    pool: &SqlitePool,
    staged: &StagedDocuments,
    data: Vec<u8>,
    exclude_id: Option<i64>,
) -> Result<PreparedDocument, String> {
    let extension = document_extension(&data)?;
    let hash = sha256(&data);
    if hash_exists(pool, &hash, exclude_id)
        .await
        .map_err(|_| "database.error".to_string())?
    {
        staged.clear();
        return Ok(PreparedDocument {
            hash,
            duplicate: true,
            staged_id: None,
            reading: None,
        });
    }
    let (staged_id, staged_path) = staged.stage(&data, extension)?;
    let reading = tauri::async_runtime::spawn_blocking(move || {
        crate::pdf::read_document_file(&staged_path, &data)
    })
    .await
    .map_err(|_| "document.read_failed".to_string())
    .and_then(|result| result);
    match reading {
        Ok(reading) => Ok(PreparedDocument {
            hash,
            duplicate: false,
            staged_id: Some(staged_id),
            reading: Some(reading),
        }),
        Err(error) => {
            staged.remove(&staged_id);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) async fn prepare_document(
    vault: State<'_, crate::vault::VaultState>,
    staged: State<'_, StagedDocuments>,
    request: tauri::ipc::Request<'_>,
) -> Result<PreparedDocument, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("document.read_failed".into());
    };
    let active = vault.active().await?;
    let data = bytes.clone();
    let exclude_id = request
        .headers()
        .get("x-exclude-id")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<i64>().ok());
    prepare_document_bytes(&active.pool, &staged, data, exclude_id).await
}

async fn hash_exists(
    pool: &SqlitePool,
    hash: &str,
    exclude_id: Option<i64>,
) -> Result<bool, sqlx::Error> {
    if let Some(id) = exclude_id {
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM documents WHERE file_hash = ? AND id != ?)")
            .bind(hash)
            .bind(id)
            .fetch_one(pool)
            .await
    } else {
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM documents WHERE file_hash = ?)")
            .bind(hash)
            .fetch_one(pool)
            .await
    }
}

#[derive(serde::Serialize, sqlx::FromRow)]
pub(crate) struct DocumentListItem {
    pub(crate) id: i64,
    pub(crate) title: Option<String>,
    pub(crate) r#type: String,
    pub(crate) issue_date: Option<String>,
    pub(crate) workload_hours: Option<f64>,
    pub(crate) role: Option<String>,
    pub(crate) start_date: Option<String>,
    pub(crate) end_date: Option<String>,
    pub(crate) city: Option<String>,
    pub(crate) country: Option<String>,
    pub(crate) validation_code: Option<String>,
    pub(crate) validation_url: Option<String>,
    pub(crate) organization: Option<String>,
    pub(crate) event: Option<String>,
    #[sqlx(skip)]
    pub(crate) people: Vec<PersonInput>,
    #[sqlx(skip)]
    pub(crate) tags: Vec<String>,
}

pub(crate) async fn load_documents(pool: &SqlitePool) -> Result<Vec<DocumentListItem>, sqlx::Error> {
    let mut documents: Vec<DocumentListItem> = sqlx::query_as(
        "SELECT d.id, d.title, d.type, d.issue_date, d.workload_hours, d.role, d.start_date, d.end_date, d.city, d.country, d.validation_code, d.validation_url, o.name AS organization, e.name AS event FROM documents d LEFT JOIN organizations o ON o.id = d.organization_id LEFT JOIN events e ON e.id = d.event_id ORDER BY d.id DESC",
    ).fetch_all(pool).await?;
    if documents.is_empty() {
        return Ok(documents);
    }
    let people_rows: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT dp.document_id, p.name, dp.role FROM document_people dp JOIN people p ON p.id = dp.person_id ORDER BY dp.document_id, p.name",
    )
    .fetch_all(pool)
    .await?;
    let mut people_by_doc: HashMap<i64, Vec<PersonInput>> = HashMap::new();
    for (document_id, name, role) in people_rows {
        people_by_doc
            .entry(document_id)
            .or_default()
            .push(PersonInput { name, role });
    }
    let tag_rows: Vec<(i64, String)> = sqlx::query_as(
        "SELECT dt.document_id, t.name FROM document_tags dt JOIN tags t ON t.id = dt.tag_id ORDER BY dt.document_id, t.name",
    )
    .fetch_all(pool)
    .await?;
    let mut tags_by_doc: HashMap<i64, Vec<String>> = HashMap::new();
    for (document_id, name) in tag_rows {
        tags_by_doc.entry(document_id).or_default().push(name);
    }
    for document in &mut documents {
        document.people = people_by_doc.remove(&document.id).unwrap_or_default();
        document.tags = tags_by_doc.remove(&document.id).unwrap_or_default();
    }
    Ok(documents)
}

#[derive(serde::Serialize)]
pub(crate) struct AcademicOptions {
    organizations: Vec<String>,
    events: Vec<String>,
    people: Vec<String>,
    tags: Vec<String>,
}

#[tauri::command]
pub(crate) async fn list_academic_options(
    vault: State<'_, crate::vault::VaultState>,
) -> Result<AcademicOptions, String> {
    async fn names(pool: &SqlitePool, query: &'static str) -> Result<Vec<String>, String> {
        sqlx::query_scalar(query)
            .fetch_all(pool)
            .await
            .map_err(|_| "database.error".to_string())
    }
    let active = vault.active().await?;
    Ok(AcademicOptions {
        organizations: names(&active.pool, "SELECT name FROM organizations ORDER BY name").await?,
        events: names(&active.pool, "SELECT name FROM events ORDER BY name").await?,
        people: names(&active.pool, "SELECT name FROM people ORDER BY name").await?,
        tags: names(&active.pool, "SELECT name FROM tags ORDER BY name").await?,
    })
}

#[tauri::command]
pub(crate) async fn list_documents(
    vault: State<'_, crate::vault::VaultState>,
) -> Result<Vec<DocumentListItem>, String> {
    let active = vault.active().await?;
    load_documents(&active.pool)
        .await
        .map_err(|_| "database.error".to_string())
}

async fn document_file_path(
    pool: &SqlitePool,
    documents_dir: &Path,
    id: i64,
) -> Result<PathBuf, String> {
    let stored_path: Option<String> =
        sqlx::query_scalar("SELECT file_path FROM documents WHERE id = ?")
            .bind(id)
            .fetch_optional(pool)
            .await
            .map_err(|_| "database.error".to_string())?
            .flatten();
    let raw_path = stored_path.ok_or("document.file_missing_in_record")?;
    if !documents_dir.exists() {
        return Err("document.documents_dir_not_found".into());
    }
    let path = resolve_managed_file(&[documents_dir], Some(&raw_path))
        .map_err(|_| "document.invalid_file_path".to_string())?
        .ok_or("document.file_not_found")?;
    let valid_extension = path.extension().is_some_and(|extension| {
        extension.eq_ignore_ascii_case("pdf")
            || extension.eq_ignore_ascii_case("png")
            || extension.eq_ignore_ascii_case("jpg")
            || extension.eq_ignore_ascii_case("jpeg")
    });
    if !valid_extension {
        return Err("document.invalid_file_path".into());
    }
    Ok(path)
}

pub(crate) fn open_file_in_os(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let program = "xdg-open";
    std::process::Command::new(program)
        .arg(path)
        .spawn()
        .map_err(|_| "document.open_failed".to_string())?;
    Ok(())
}

fn sanitize_report_filename(filename: &str) -> String {
    let base = Path::new(filename)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .trim();
    let cleaned: String = base
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_') { ch } else { '-' })
        .collect();
    let trimmed = cleaned.trim_matches(['.', '-']);
    if trimmed.is_empty() {
        return "certdex-report.pdf".to_string();
    }
    if trimmed.to_ascii_lowercase().ends_with(".pdf") {
        trimmed.to_string()
    } else {
        format!("{trimmed}.pdf")
    }
}

#[tauri::command]
pub(crate) async fn save_report_pdf(
    vault: State<'_, crate::vault::VaultState>,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("report.save_failed".into());
    };
    let data = bytes.clone();
    let filename = request
        .headers()
        .get("x-filename")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("certdex-report.pdf")
        .to_string();
    let active = vault.active().await?;
    let reports_dir = active.path.join("reports");
    fs::create_dir_all(&reports_dir).map_err(|_| "report.save_failed".to_string())?;
    let path = reports_dir.join(sanitize_report_filename(&filename));
    fs::write(&path, data).map_err(|_| "report.save_failed".to_string())?;
    open_file_in_os(&path)?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub(crate) async fn open_document(
    vault: State<'_, crate::vault::VaultState>,
    id: i64,
) -> Result<(), String> {
    let active = vault.active().await?;
    let path = document_file_path(&active.pool, &active.path, id).await?;
    open_file_in_os(&path)
}

#[tauri::command]
pub(crate) async fn reveal_document(
    vault: State<'_, crate::vault::VaultState>,
    id: i64,
) -> Result<(), String> {
    let active = vault.active().await?;
    let path = document_file_path(&active.pool, &active.path, id).await?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path.display()))
            .spawn()
            .map_err(|_| "document.reveal_failed".to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|_| "document.reveal_failed".to_string())?;
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let folder = path.parent().unwrap_or(&active.path);
        std::process::Command::new("xdg-open")
            .arg(folder)
            .spawn()
            .map_err(|_| "document.reveal_failed".to_string())?;
    }
    Ok(())
}

fn store_file(
    documents_dir: &Path,
    data: &[u8],
    document_type: &str,
    year: &str,
    organization: Option<&str>,
    title: &str,
) -> Result<PathBuf, String> {
    let extension = document_extension(data)?;
    let (relative, base) = document_location(document_type, year, organization, title)?;
    let directory = documents_dir.join(relative);
    fs::create_dir_all(&directory).map_err(|_| "document.file_save_failed".to_string())?;
    for number in 0u32.. {
        let name = if number == 0 {
            format!("{base}.{extension}")
        } else {
            format!("{base}-{number}.{extension}")
        };
        let path = directory.join(name);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(mut file) => {
                if file.write_all(data).is_err() {
                    drop(file);
                    return Err(discard_file(&path, "document.file_save_failed".into()));
                }
                return Ok(path);
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("document.file_save_failed".into()),
        }
    }
    Err("document.unique_filename_failed".into())
}

const MAX_SLUG_LENGTH: usize = 80;
const SLUG_STOPWORDS: &[&str] = &[
    "de", "da", "do", "dos", "das", "e", "em", "para", "com", "con", "del", "y", "of", "the",
    "and", "in", "for",
];

fn slugify(value: &str, fallback: &str) -> String {
    let normalized = normalize_name(value);
    let words: Vec<&str> = normalized
        .split(|character: char| !character.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    if words.is_empty() {
        return fallback.to_string();
    }
    let filtered: Vec<&str> = words
        .iter()
        .copied()
        .filter(|word| !SLUG_STOPWORDS.contains(word))
        .collect();
    let selected = if filtered.is_empty() { words } else { filtered };
    let mut slug = String::new();
    for word in selected {
        if slug.is_empty() {
            if word.len() > MAX_SLUG_LENGTH {
                slug.push_str(&word[..MAX_SLUG_LENGTH]);
                break;
            }
            slug.push_str(word);
        } else if slug.len() + 1 + word.len() <= MAX_SLUG_LENGTH {
            slug.push('_');
            slug.push_str(word);
        } else {
            break;
        }
    }
    slug
}

fn organization_acronym(value: &str) -> Option<&str> {
    value
        .split('(')
        .skip(1)
        .filter_map(|segment| segment.split_once(')').map(|(inside, _)| inside.trim()))
        .filter(|candidate| {
            (2..=12).contains(&candidate.len())
                && candidate.bytes().all(|byte| byte.is_ascii_alphanumeric())
                && candidate.bytes().any(|byte| byte.is_ascii_alphabetic())
        })
        .last()
}

fn slugify_organization(organization: Option<&str>) -> String {
    let raw = organization.unwrap_or("");
    let preferred = organization_acronym(raw).unwrap_or(raw);
    slugify(preferred, "unknown")
}

fn document_location(
    document_type: &str,
    year: &str,
    organization: Option<&str>,
    title: &str,
) -> Result<(PathBuf, String), String> {
    if ![
        "certificate",
        "course",
        "article",
        "proceedings",
        "presentation",
        "event",
        "award",
        "project",
        "internship",
        "monitoring",
        "other",
    ]
    .contains(&document_type)
    {
        return Err("document.invalid_type".into());
    }
    if year != "unknown" && (year.len() != 4 || !year.bytes().all(|byte| byte.is_ascii_digit())) {
        return Err("document.invalid_year".into());
    }
    let organization = slugify_organization(organization);
    let title = slugify(title, "document");
    let mut parts = vec![title.as_str()];
    if organization != "unknown" {
        parts.push(organization.as_str());
    }
    if year != "unknown" {
        parts.push(year);
    }
    let base_name = parts.join("_");
    Ok((PathBuf::from(year).join(organization), base_name))
}

fn document_year(date: Option<&str>) -> &str {
    date.and_then(|value| value.get(..4)).unwrap_or("unknown")
}

pub(crate) fn is_valid_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 10
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || !bytes
            .iter()
            .enumerate()
            .all(|(index, byte)| matches!(index, 4 | 7) || byte.is_ascii_digit())
    {
        return false;
    }
    let (Ok(year), Ok(month), Ok(day)) = (
        value[..4].parse::<u16>(),
        value[5..7].parse::<u16>(),
        value[8..].parse::<u16>(),
    ) else {
        return false;
    };
    let leap_year =
        year.is_multiple_of(400) || (year.is_multiple_of(4) && !year.is_multiple_of(100));
    let days = match month {
        2 if leap_year => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        _ => return false,
    };
    year > 0 && day > 0 && day <= days
}

#[derive(serde::Deserialize)]
pub(crate) struct DocumentInput {
    document_type: String,
    title: Option<String>,
    role: Option<String>,
    issue_date: Option<String>,
    start_date: Option<String>,
    end_date: Option<String>,
    workload_hours: Option<f64>,
    city: Option<String>,
    country: Option<String>,
    validation_code: Option<String>,
    validation_url: Option<String>,
    original_filename: String,
    extracted_text: String,
    #[serde(default)]
    organization: Option<String>,
    #[serde(default)]
    event: Option<String>,
    #[serde(default)]
    people: Vec<PersonInput>,
    #[serde(default)]
    tags: Vec<String>,
}

impl DocumentInput {
    fn year(&self) -> &str {
        document_year(
            self.issue_date
                .as_deref()
                .or(self.start_date.as_deref())
                .or(self.end_date.as_deref()),
        )
    }

    fn validate(&self) -> Result<(), String> {
        if self
            .title
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty()
        {
            return Err("document.title_required".into());
        }
        for (code, date) in [
            ("document.invalid_issue_date", &self.issue_date),
            ("document.invalid_start_date", &self.start_date),
            ("document.invalid_end_date", &self.end_date),
        ] {
            if let Some(date) = date
                && !is_valid_date(date)
            {
                return Err(code.into());
            }
        }
        if self
            .workload_hours
            .is_some_and(|hours| !hours.is_finite() || hours < 0.0)
        {
            return Err("document.invalid_workload".into());
        }
        if let (Some(start), Some(end)) = (&self.start_date, &self.end_date)
            && start > end
        {
            return Err("document.invalid_date_range".into());
        }
        if let Some(url) = &self.validation_url {
            let trimmed = url.trim();
            if !trimmed.is_empty() {
                let lower = trimmed.to_ascii_lowercase();
                let host = if lower.starts_with("https://") {
                    &trimmed[8..]
                } else if lower.starts_with("http://") {
                    &trimmed[7..]
                } else {
                    ""
                };
                if host.is_empty()
                    || host.starts_with('/')
                    || trimmed.chars().any(char::is_whitespace)
                {
                    return Err("document.invalid_validation_url".into());
                }
            }
        }
        document_location(
            &self.document_type,
            self.year(),
            self.organization.as_deref(),
            self.title.as_deref().unwrap_or(""),
        )?;
        Ok(())
    }
}

#[derive(sqlx::FromRow)]
struct StoredDocument {
    id: i64,
    r#type: String,
    title: Option<String>,
    date: Option<String>,
    file_path: Option<String>,
    organization: Option<String>,
}

#[derive(serde::Deserialize, serde::Serialize, sqlx::FromRow)]
pub(crate) struct PersonInput {
    pub(crate) name: String,
    pub(crate) role: String,
}

async fn save_associations(
    connection: &mut sqlx::SqliteConnection,
    id: i64,
    document: &DocumentInput,
) -> Result<(), String> {
    let organization = match document
        .organization
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
    {
        Some(name) => Some(named_id(connection, "organizations", name).await?),
        None => None,
    };
    let event = match document
        .event
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
    {
        Some(name) => Some(named_id(connection, "events", name).await?),
        None => None,
    };
    sqlx::query("UPDATE documents SET organization_id = ?, event_id = ? WHERE id = ?")
        .bind(organization)
        .bind(event)
        .bind(id)
        .execute(&mut *connection)
        .await
        .map_err(|_| "database.error".to_string())?;
    sqlx::query("DELETE FROM document_people WHERE document_id = ?")
        .bind(id)
        .execute(&mut *connection)
        .await
        .map_err(|_| "database.error".to_string())?;
    sqlx::query("DELETE FROM document_tags WHERE document_id = ?")
        .bind(id)
        .execute(&mut *connection)
        .await
        .map_err(|_| "database.error".to_string())?;
    for person in &document.people {
        let name = person.name.trim();
        let role = person.role.trim();
        if name.is_empty() || role.is_empty() {
            return Err("document.person_name_and_role_required".into());
        }
        let person_id = named_id(connection, "people", name).await?;
        sqlx::query("INSERT INTO document_people (document_id, person_id, role) VALUES (?, ?, ?)")
            .bind(id)
            .bind(person_id)
            .bind(role)
            .execute(&mut *connection)
            .await
            .map_err(|error| {
                if error
                    .as_database_error()
                    .is_some_and(|error| error.is_unique_violation())
                {
                    "document.duplicate_person".to_string()
                } else {
                    "database.error".to_string()
                }
            })?;
    }
    for tag in &document.tags {
        let name = tag.trim();
        if name.is_empty() {
            continue;
        }
        let tag_id = named_id(connection, "tags", name).await?;
        sqlx::query("INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?, ?)")
            .bind(id)
            .bind(tag_id)
            .execute(&mut *connection)
            .await
            .map_err(|_| "database.error".to_string())?;
    }
    Ok(())
}

async fn register_document(
    documents_dir: &Path,
    pool: &SqlitePool,
    data: &[u8],
    document: &DocumentInput,
) -> Result<PathBuf, String> {
    document.validate()?;
    crate::pdf::validate_document_file(data).await?;
    let hash = sha256(data);
    let mut transaction = pool
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(|_| "database.error".to_string())?;
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM documents WHERE file_hash = ?)")
            .bind(&hash)
            .fetch_one(&mut *transaction)
            .await
            .map_err(|_| "database.error".to_string())?;
    if exists {
        return Err("document.already_registered".into());
    }
    let year = document.year();
    let path = store_file(
        documents_dir,
        data,
        &document.document_type,
        year,
        document.organization.as_deref(),
        document.title.as_deref().unwrap_or(""),
    )?;
    let filename = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default();
    let stored_rel_path = to_relative_vault_path(documents_dir, &path);
    let result = sqlx::query("INSERT INTO documents (type, title, role, issue_date, start_date, end_date, workload_hours, city, country, validation_code, validation_url, original_filename, stored_filename, file_path, file_hash, extracted_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(&document.document_type)
        .bind(&document.title)
        .bind(&document.role)
        .bind(&document.issue_date)
        .bind(&document.start_date)
        .bind(&document.end_date)
        .bind(document.workload_hours)
        .bind(&document.city)
        .bind(&document.country)
        .bind(&document.validation_code)
        .bind(&document.validation_url)
        .bind(&document.original_filename)
        .bind(filename)
        .bind(&stored_rel_path)
        .bind(&hash)
        .bind(&document.extracted_text)
        .execute(&mut *transaction)
        .await;
    let result = match result {
        Ok(result) => {
            let document_id = result.last_insert_rowid();
            match save_associations(&mut transaction, document_id, document).await {
                Ok(()) => crate::search::sync_document_fts(&mut transaction, document_id).await,
                Err(error) => Err(error),
            }
        }
        Err(_) => Err("database.error".into()),
    };
    if let Err(error) = result {
        return Err(discard_file(&path, error));
    }
    commit_file_change(transaction, &path, None).await?;
    Ok(path)
}

async fn update_document_record(
    documents_dir: &Path,
    pool: &SqlitePool,
    id: i64,
    document: &DocumentInput,
    data: Option<&[u8]>,
) -> Result<(), String> {
    document.validate()?;
    if let Some(data) = data {
        crate::pdf::validate_document_file(data).await?;
    }
    let mut transaction = pool
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(|_| "database.error".to_string())?;
    let original: StoredDocument = sqlx::query_as(
        "SELECT d.id, d.type, d.title, COALESCE(d.issue_date, d.start_date, d.end_date) AS date, d.file_path, o.name AS organization FROM documents d LEFT JOIN organizations o ON o.id = d.organization_id WHERE d.id = ?",
    )
    .bind(id)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| "database.error".to_string())?
    .ok_or("document.not_found")?;
    let old_location = document_location(
        &original.r#type,
        document_year(original.date.as_deref()),
        original.organization.as_deref(),
        original.title.as_deref().unwrap_or(""),
    )?;
    let new_location = document_location(
        &document.document_type,
        document.year(),
        document.organization.as_deref(),
        document.title.as_deref().unwrap_or(""),
    )?;
    let relocate = old_location != new_location;
    let (previous_path, previous_bytes) = if data.is_some() {
        (
            resolve_managed_file(&[documents_dir], original.file_path.as_deref())?,
            None,
        )
    } else if relocate {
        match read_managed_file(&[documents_dir], original.file_path.as_deref())? {
            Some((path, bytes)) => (Some(path), Some(bytes)),
            None => return Err("document.managed_file_required_for_reorganize".into()),
        }
    } else {
        (None, None)
    };
    let result = sqlx::query("UPDATE documents SET type = ?, title = ?, role = ?, issue_date = ?, start_date = ?, end_date = ?, workload_hours = ?, city = ?, country = ?, validation_code = ?, validation_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .bind(&document.document_type).bind(&document.title).bind(&document.role)
        .bind(&document.issue_date).bind(&document.start_date).bind(&document.end_date)
        .bind(document.workload_hours).bind(&document.city).bind(&document.country)
        .bind(&document.validation_code).bind(&document.validation_url).bind(id)
        .execute(&mut *transaction).await.map_err(|_| "database.error".to_string())?;
    if result.rows_affected() == 0 {
        return Err("document.not_found".into());
    }
    save_associations(&mut transaction, id, document).await?;
    crate::search::delete_document_embedding(&mut transaction, id).await?;
    if data.is_none() && !relocate {
        crate::search::sync_document_fts(&mut transaction, id).await?;
        return transaction
            .commit()
            .await
            .map_err(|_| "database.error".to_string());
    }
    let file_bytes = data
        .or(previous_bytes.as_deref())
        .ok_or("document.file_missing_in_record")?;
    document_extension(file_bytes)?;
    let hash = sha256(file_bytes);
    if data.is_some() {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM documents WHERE file_hash = ? AND id != ?)",
        )
        .bind(&hash)
        .bind(id)
        .fetch_one(&mut *transaction)
        .await
        .map_err(|_| "database.error".to_string())?;
        if exists {
            return Err("document.already_registered".into());
        }
    }
    let path = store_file(
        documents_dir,
        file_bytes,
        &document.document_type,
        document.year(),
        document.organization.as_deref(),
        document.title.as_deref().unwrap_or(""),
    )?;
    let filename = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default();
    let stored_rel_path = to_relative_vault_path(documents_dir, &path);
    let result = if data.is_some() {
        sqlx::query("UPDATE documents SET original_filename = ?, stored_filename = ?, file_path = ?, file_hash = ?, extracted_text = ? WHERE id = ?")
            .bind(&document.original_filename).bind(filename).bind(&stored_rel_path)
            .bind(hash).bind(&document.extracted_text).bind(id).execute(&mut *transaction).await
    } else {
        sqlx::query("UPDATE documents SET stored_filename = ?, file_path = ? WHERE id = ?")
            .bind(filename)
            .bind(&stored_rel_path)
            .bind(id)
            .execute(&mut *transaction)
            .await
    };
    if result.is_err() {
        return Err(discard_file(&path, "database.error".into()));
    }
    if let Err(error) = crate::search::sync_document_fts(&mut transaction, id).await {
        return Err(discard_file(&path, error));
    }
    commit_file_change(transaction, &path, previous_path.as_deref()).await?;
    if relocate && let Some(prev_path) = previous_path.as_deref() {
        prune_empty_parents(prev_path, &[documents_dir]);
    }
    Ok(())
}

fn prune_empty_parents(file_path: &Path, roots: &[&Path]) {
    let canonical_roots: Vec<PathBuf> = roots
        .iter()
        .filter_map(|root| root.canonicalize().ok())
        .collect();
    let Some(mut current) = file_path.parent().map(Path::to_path_buf) else {
        return;
    };
    while !canonical_roots.iter().any(|root| root == &current) {
        if fs::remove_dir(&current).is_err() {
            break;
        }
        let Some(parent) = current.parent() else {
            break;
        };
        current = parent.to_path_buf();
    }
}

fn matches_expected_location(
    target_dir: &Path,
    stored_path: &str,
    expected_dir: &Path,
    base_name: &str,
) -> bool {
    let candidate = Path::new(stored_path);
    let resolved_candidate = if candidate.is_relative() {
        target_dir.join(candidate)
    } else {
        candidate.to_path_buf()
    };
    let Ok(canonical_dir) = expected_dir.canonicalize() else {
        return false;
    };
    let Ok(canonical_file) = resolved_candidate.canonicalize() else {
        return false;
    };
    if canonical_file.parent() != Some(canonical_dir.as_path()) || !canonical_file.is_file() {
        return false;
    }
    let Some(stem) = canonical_file.file_stem().and_then(|s| s.to_str()) else {
        return false;
    };
    stem == base_name
        || stem
            .strip_prefix(base_name)
            .and_then(|suffix| suffix.strip_prefix('-'))
            .is_some_and(|digits| !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()))
}

pub(crate) async fn reorganize_documents(
    pool: &SqlitePool,
    target_dir: &Path,
    allowed_roots: &[&Path],
) -> Result<(), String> {
    let documents: Vec<StoredDocument> = sqlx::query_as(
        "SELECT d.id, d.type, d.title, COALESCE(d.issue_date, d.start_date, d.end_date) AS date, d.file_path, o.name AS organization FROM documents d LEFT JOIN organizations o ON o.id = d.organization_id ORDER BY d.id",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| "database.error".to_string())?;
    let mut all_roots = Vec::with_capacity(allowed_roots.len() + 1);
    all_roots.push(target_dir);
    all_roots.extend_from_slice(allowed_roots);
    for document in documents {
        let Some(stored_path) = document.file_path.as_deref() else {
            continue;
        };
        let year = document_year(document.date.as_deref());
        let title = document.title.as_deref().unwrap_or("");
        let (relative, base_name) =
            document_location(&document.r#type, year, document.organization.as_deref(), title)?;
        let expected_dir = target_dir.join(relative);
        if matches_expected_location(target_dir, stored_path, &expected_dir, &base_name) {
            continue;
        }
        let Some((previous_path, bytes)) = read_managed_file(&all_roots, Some(stored_path))? else {
            continue;
        };
        let new_path = store_file(
            target_dir,
            &bytes,
            &document.r#type,
            year,
            document.organization.as_deref(),
            title,
        )?;
        let filename = new_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default();
        let stored_rel_path = to_relative_vault_path(target_dir, &new_path);
        let mut transaction = pool
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(|_| "database.error".to_string())?;
        let update_result = sqlx::query("UPDATE documents SET stored_filename = ?, file_path = ? WHERE id = ?")
            .bind(filename)
            .bind(&stored_rel_path)
            .bind(document.id)
            .execute(&mut *transaction)
            .await;
        if update_result.is_err() {
            return Err(discard_file(&new_path, "database.error".into()));
        }
        commit_file_change(transaction, &new_path, Some(previous_path.as_path())).await?;
        prune_empty_parents(&previous_path, &all_roots);
    }
    Ok(())
}

async fn delete_document_record(
    pool: &SqlitePool,
    allowed_roots: &[&Path],
    id: i64,
) -> Result<(), String> {
    let mut transaction = pool
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(|_| "database.error".to_string())?;
    let stored_path: Option<Option<String>> =
        sqlx::query_scalar("SELECT file_path FROM documents WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "database.error".to_string())?;
    let stored_path = stored_path.ok_or("document.not_found")?;
    let previous = resolve_managed_file(allowed_roots, stored_path.as_deref())?;
    sqlx::query("DELETE FROM document_people WHERE document_id = ?")
        .bind(id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "database.error".to_string())?;
    sqlx::query("DELETE FROM document_tags WHERE document_id = ?")
        .bind(id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "database.error".to_string())?;
    crate::search::delete_document_embedding(&mut transaction, id).await?;
    crate::search::delete_document_fts(&mut transaction, id).await?;
    let result = sqlx::query("DELETE FROM documents WHERE id = ?")
        .bind(id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "database.error".to_string())?;
    if result.rows_affected() == 0 {
        return Err("document.not_found".into());
    }
    transaction.commit().await.map_err(|_| "database.error".to_string())?;
    if let Some(path) = previous {
        if let Err(error) = fs::remove_file(&path)
            && error.kind() != std::io::ErrorKind::NotFound
        {
            return Err("document.deleted_file_cleanup_failed".into());
        }
        prune_empty_parents(&path, allowed_roots);
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn delete_document(
    vault: State<'_, crate::vault::VaultState>,
    id: i64,
) -> Result<(), String> {
    let active = vault.active().await?;
    delete_document_record(&active.pool, &[&active.path], id).await
}

#[tauri::command]
pub(crate) async fn update_document(
    vault: State<'_, crate::vault::VaultState>,
    embedding_worker: State<'_, crate::search::EmbeddingWorker>,
    staged: State<'_, StagedDocuments>,
    id: i64,
    document: DocumentInput,
    staged_id: Option<String>,
) -> Result<(), String> {
    let active = vault.active().await?;
    let data = match staged_id.as_deref() {
        Some(sid) => Some(staged.read(sid)?),
        None => None,
    };
    update_document_record(&active.path, &active.pool, id, &document, data.as_deref()).await?;
    if let Some(sid) = staged_id.as_deref() {
        staged.remove(sid);
    }
    embedding_worker.wake();
    Ok(())
}

#[tauri::command]
pub(crate) async fn store_document(
    vault: State<'_, crate::vault::VaultState>,
    embedding_worker: State<'_, crate::search::EmbeddingWorker>,
    staged: State<'_, StagedDocuments>,
    staged_id: String,
    document: DocumentInput,
) -> Result<String, String> {
    let active = vault.active().await?;
    let data = staged.read(&staged_id)?;
    let path = register_document(&active.path, &active.pool, &data, &document).await?;
    staged.remove(&staged_id);
    embedding_worker.wake();
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGINAL_PDF: &[u8] = include_bytes!("../tests/fixtures/sample.pdf");
    const REPLACEMENT_PDF: &[u8] = include_bytes!("../tests/fixtures/searchable.pdf");

    fn test_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "{label}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    fn document_input() -> DocumentInput {
        serde_json::from_value(serde_json::json!({
            "document_type": "course", "title": "Original", "issue_date": "2025-01-01",
            "original_filename": "source.pdf", "extracted_text": "Original text", "tags": ["São Paulo", "SAO PAULO"]
        })).unwrap()
    }

    #[test]
    fn validates_calendar_dates_in_every_document_date_field() {
        for date in [
            "0001-01-01",
            "1900-02-28",
            "2000-02-29",
            "2024-02-29",
            "2026-04-30",
            "2026-12-31",
            "9999-12-31",
        ] {
            let document = DocumentInput {
                issue_date: Some(date.into()),
                start_date: Some(date.into()),
                end_date: Some(date.into()),
                ..document_input()
            };
            document.validate().unwrap();
        }
        for date in [
            "",
            "2026-99-99",
            "2026-00-01",
            "2026-01-00",
            "2026-01-32",
            "2026-04-31",
            "2025-02-29",
            "1900-02-29",
            "2100-02-29",
            "2024-02-30",
            "0000-01-01",
            "2026-1-01",
            "26-01-01",
            "10000-01-01",
            " 2026-01-01",
            "2026-01-01 ",
            "2026-01-01T00:00:00Z",
            "2026/01/01",
            "２０２６-01-01",
        ] {
            for (field, expected_code) in [
                ("Issue date", "document.invalid_issue_date"),
                ("Start date", "document.invalid_start_date"),
                ("End date", "document.invalid_end_date"),
            ] {
                let mut document = document_input();
                let target = match field {
                    "Issue date" => &mut document.issue_date,
                    "Start date" => &mut document.start_date,
                    "End date" => &mut document.end_date,
                    _ => unreachable!(),
                };
                *target = Some(date.into());
                let error = document.validate().unwrap_err();
                assert_eq!(error, expected_code, "{field}: {date:?}: {error}");
            }
        }
        let document = DocumentInput {
            issue_date: None,
            start_date: None,
            end_date: None,
            ..document_input()
        };
        document.validate().unwrap();
    }

    #[test]
    fn rejects_invalid_dates_before_registering_or_updating_documents() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-dates");
            let rejected_root = root.join("rejected");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let path = register_document(&root, &pool, ORIGINAL_PDF, &document_input())
                .await
                .unwrap();
            let documents = load_documents(&pool).await.unwrap();
            let id = documents[0].id;
            let original = serde_json::to_value(documents).unwrap();
            for (field, expected_code) in [
                ("issue_date", "document.invalid_issue_date"),
                ("start_date", "document.invalid_start_date"),
                ("end_date", "document.invalid_end_date"),
            ] {
                let mut document = document_input();
                document.title = Some("Rejected".into());
                let target = match field {
                    "issue_date" => &mut document.issue_date,
                    "start_date" => &mut document.start_date,
                    "end_date" => &mut document.end_date,
                    _ => unreachable!(),
                };
                *target = Some("2026-99-99".into());
                assert_eq!(
                    register_document(&rejected_root, &pool, REPLACEMENT_PDF, &document)
                        .await
                        .unwrap_err(),
                    expected_code
                );
                for data in [None, Some(REPLACEMENT_PDF)] {
                    assert_eq!(
                        update_document_record(&root, &pool, id, &document, data)
                            .await
                            .unwrap_err(),
                        expected_code
                    );
                }
            }
            assert_eq!(
                serde_json::to_value(load_documents(&pool).await.unwrap()).unwrap(),
                original
            );
            assert_eq!(fs::read(&path).unwrap(), ORIGINAL_PDF);
            assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
            assert!(!rejected_root.exists());
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn persists_empty_text_on_manual_registration_and_pdf_replacement() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-manual-registration");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let mut document = document_input();
            document.extracted_text.clear();
            register_document(&root, &pool, ORIGINAL_PDF, &document)
                .await
                .unwrap();
            let id = load_documents(&pool).await.unwrap()[0].id;
            let text: String =
                sqlx::query_scalar("SELECT extracted_text FROM documents WHERE id = ?")
                    .bind(id)
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert!(text.is_empty());
            sqlx::query(
                "UPDATE documents SET extracted_text = 'Previously extracted text' WHERE id = ?",
            )
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
            update_document_record(&root, &pool, id, &document, Some(REPLACEMENT_PDF))
                .await
                .unwrap();
            let text: String =
                sqlx::query_scalar("SELECT extracted_text FROM documents WHERE id = ?")
                    .bind(id)
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert!(text.is_empty());
            assert_eq!(
                fs::read(document_file_path(&pool, &root, id).await.unwrap()).unwrap(),
                REPLACEMENT_PDF
            );
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn rejects_invalid_pdfs_without_changing_existing_documents_or_files() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-pdf-validation");
            let rejected_root = root.join("rejected");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let path = register_document(&root, &pool, ORIGINAL_PDF, &document_input())
                .await
                .unwrap();
            let documents = load_documents(&pool).await.unwrap();
            let id = documents[0].id;
            let original = serde_json::to_value(documents).unwrap();
            let mut document = document_input();
            document.title = Some("Rejected".into());
            document.organization = Some("Rejected organization".into());
            document.tags = vec!["Rejected tag".into()];
            document.extracted_text = "Rejected text".into();
            for data in [
                b"not a PDF".as_slice(),
                b"%PDF-".as_slice(),
                b"%PDF-1.4\nnot a document\n%%EOF".as_slice(),
                &ORIGINAL_PDF[..80],
            ] {
                assert!(
                    register_document(&rejected_root, &pool, data, &document)
                        .await
                        .is_err()
                );
                assert!(
                    update_document_record(&root, &pool, id, &document, Some(data))
                        .await
                        .is_err()
                );
            }
            assert_eq!(
                serde_json::to_value(load_documents(&pool).await.unwrap()).unwrap(),
                original
            );
            let stored: (String, String, String) = sqlx::query_as(
                "SELECT file_path, file_hash, extracted_text FROM documents WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(
                stored,
                (
                    to_relative_vault_path(&root, &path),
                    sha256(ORIGINAL_PDF),
                    "Original text".into()
                )
            );
            assert_eq!(fs::read(&path).unwrap(), ORIGINAL_PDF);
            assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
            assert!(!rejected_root.exists());
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn rejects_invalid_hours_and_periods_without_touching_documents_or_files() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-validation");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let mut document = document_input();
            for hours in [-1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
                document.workload_hours = Some(hours);
                assert!(
                    register_document(&root, &pool, ORIGINAL_PDF, &document)
                        .await
                        .is_err()
                );
            }
            assert!(!root.exists());
            document.workload_hours = Some(0.0);
            document.start_date = Some("2025-02-02".into());
            document.end_date = Some("2025-02-01".into());
            assert!(
                register_document(&root, &pool, ORIGINAL_PDF, &document)
                    .await
                    .is_err()
            );
            assert!(!root.exists());
            document.end_date = document.start_date.clone();
            let path = register_document(&root, &pool, ORIGINAL_PDF, &document)
                .await
                .unwrap();
            let id = load_documents(&pool).await.unwrap()[0].id;
            for hours in [-1.0, f64::NAN, f64::INFINITY] {
                document.workload_hours = Some(hours);
                assert!(
                    update_document_record(&root, &pool, id, &document, Some(REPLACEMENT_PDF))
                        .await
                        .is_err()
                );
            }
            document.workload_hours = None;
            document.end_date = Some("2025-02-01".into());
            assert!(
                update_document_record(&root, &pool, id, &document, None)
                    .await
                    .is_err()
            );
            document.end_date = document.start_date.clone();
            document.title = Some("   ".into());
            assert_eq!(
                register_document(&root, &pool, REPLACEMENT_PDF, &document)
                    .await
                    .unwrap_err(),
                "document.title_required"
            );
            document.title = None;
            assert_eq!(
                update_document_record(&root, &pool, id, &document, None)
                    .await
                    .unwrap_err(),
                "document.title_required"
            );
            document.title = Some("Original".into());
            document.validation_url = Some("not a url".into());
            assert_eq!(
                register_document(&root, &pool, REPLACEMENT_PDF, &document)
                    .await
                    .unwrap_err(),
                "document.invalid_validation_url"
            );
            document.validation_url = None;
            assert_eq!(fs::read(&path).unwrap(), ORIGINAL_PDF);
            assert_eq!(
                load_documents(&pool).await.unwrap()[0].workload_hours,
                Some(0.0)
            );
            assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
            document.end_date = None;
            document.validate().unwrap();
            document.start_date = None;
            document.end_date = Some("2025-01-01".into());
            document.validate().unwrap();
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn reorganizes_pdfs_and_rolls_back_failed_file_updates_and_commits() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-relocation");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let mut document = document_input();
            let original = register_document(&root, &pool, ORIGINAL_PDF, &document)
                .await
                .unwrap();
            let id = load_documents(&pool).await.unwrap()[0].id;
            document.document_type = "article".into();
            document.title = Some("Updated".into());
            document.issue_date = None;
            document.start_date = Some("2026-01-01".into());
            document.original_filename = "must not overwrite.pdf".into();
            document.extracted_text = "must not overwrite".into();
            document.organization = Some("IFSul".into());
            let collision =
                store_file(&root, REPLACEMENT_PDF, "article", "2026", Some("IFSul"), "Updated").unwrap();
            update_document_record(&root, &pool, id, &document, None)
                .await
                .unwrap();
            let relocated = document_file_path(&pool, &root, id).await.unwrap();
            assert!(relocated.ends_with("2026/ifsul/updated_ifsul_2026-1.pdf"));
            assert!(!original.exists());
            assert_eq!(fs::read(&collision).unwrap(), REPLACEMENT_PDF);
            let metadata: (String, String, String, String) = sqlx::query_as("SELECT original_filename, file_hash, extracted_text, stored_filename FROM documents WHERE id = ?").bind(id).fetch_one(&pool).await.unwrap();
            assert_eq!(
                metadata,
                (
                    "source.pdf".into(),
                    sha256(ORIGINAL_PDF),
                    "Original text".into(),
                    "updated_ifsul_2026-1.pdf".into()
                )
            );
            let unchanged: String =
                sqlx::query_scalar("SELECT file_path FROM documents WHERE id = ?")
                    .bind(id)
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            document.role = Some("Speaker".into());
            update_document_record(&root, &pool, id, &document, None)
                .await
                .unwrap();
            assert_eq!(
                document_file_path(&pool, &root, id).await.unwrap(),
                root.join(&unchanged).canonicalize().unwrap()
            );
            document.title = Some("Rejected".into());
            sqlx::query("CREATE TRIGGER reject_path BEFORE UPDATE OF file_path ON documents BEGIN SELECT RAISE(ABORT, 'rejected'); END").execute(&pool).await.unwrap();
            assert!(
                update_document_record(&root, &pool, id, &document, None)
                    .await
                    .is_err()
            );
            assert!(relocated.exists());
            assert_eq!(
                load_documents(&pool).await.unwrap()[0].title.as_deref(),
                Some("Updated")
            );
            assert_eq!(
                fs::read_dir(relocated.parent().unwrap()).unwrap().count(),
                2
            );
            sqlx::query("DROP TRIGGER reject_path")
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("CREATE TABLE commit_parent (id INTEGER PRIMARY KEY)")
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("CREATE TABLE commit_child (id INTEGER REFERENCES commit_parent(id) DEFERRABLE INITIALLY DEFERRED)").execute(&pool).await.unwrap();
            sqlx::query("CREATE TRIGGER reject_commit AFTER UPDATE OF file_path ON documents BEGIN INSERT INTO commit_child VALUES (999); END").execute(&pool).await.unwrap();
            assert!(
                update_document_record(&root, &pool, id, &document, Some(REPLACEMENT_PDF))
                    .await
                    .is_err()
            );
            assert_eq!(fs::read(&relocated).unwrap(), ORIGINAL_PDF);
            assert_eq!(
                load_documents(&pool).await.unwrap()[0].title.as_deref(),
                Some("Updated")
            );
            assert_eq!(
                fs::read_dir(relocated.parent().unwrap()).unwrap().count(),
                2
            );
            sqlx::query("DROP TRIGGER reject_commit")
                .execute(&pool)
                .await
                .unwrap();
            fs::remove_file(&relocated).unwrap();
            assert!(
                update_document_record(&root, &pool, id, &document, None)
                    .await
                    .is_err()
            );
            update_document_record(&root, &pool, id, &document, Some(REPLACEMENT_PDF))
                .await
                .unwrap();
            assert_eq!(
                fs::read(document_file_path(&pool, &root, id).await.unwrap()).unwrap(),
                REPLACEMENT_PDF
            );
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn hashes_known_vectors() {
        assert_eq!(
            sha256(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256(&[b'a'; 55]),
            "9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318"
        );
        assert_eq!(
            sha256(&[b'a'; 56]),
            "b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a"
        );
        assert_eq!(
            sha256(&[b'a'; 63]),
            "7d3e74a05d7db15bce4ad9ec0658ea98e3f06eeecf16b4c6fff2da457ddc2f34"
        );
        assert_eq!(
            sha256(&[b'a'; 64]),
            "ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb"
        );
        assert_eq!(
            sha256(&vec![b'a'; 1_000_000]),
            "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"
        );
        assert!(document_extension(b"not a pdf").is_err());
    }

    #[test]
    fn finds_duplicates_by_hash_only() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            sqlx::query("INSERT INTO documents (type, file_hash, original_filename) VALUES ('certificate', ?, ?)")
                .bind("existing-hash")
                .bind("document.pdf")
                .execute(&pool)
                .await
                .unwrap();

            assert!(hash_exists(&pool, "existing-hash", None).await.unwrap());
            assert!(!hash_exists(&pool, "different-hash", None).await.unwrap());
            let id: i64 = sqlx::query_scalar("SELECT id FROM documents WHERE file_hash = 'existing-hash'")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert!(!hash_exists(&pool, "existing-hash", Some(id)).await.unwrap());
            assert!(hash_exists(&pool, "existing-hash", Some(id + 1)).await.unwrap());
        });
    }

    #[test]
    fn lists_saved_documents_with_optional_fields() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            assert!(load_documents(&pool).await.unwrap().is_empty());
            sqlx::query("INSERT INTO documents (type, title, issue_date, workload_hours) VALUES ('course', 'Rust', '2026-01-01', 12.5), ('other', NULL, NULL, NULL)")
                .execute(&pool).await.unwrap();
            let documents = load_documents(&pool).await.unwrap();
            assert_eq!(documents.len(), 2);
            assert_eq!(documents[0].r#type, "other");
            assert_eq!(documents[0].title, None);
            assert_eq!(documents[1].title.as_deref(), Some("Rust"));
            assert_eq!(documents[1].issue_date.as_deref(), Some("2026-01-01"));
            assert_eq!(documents[1].workload_hours, Some(12.5));
        });
    }

    #[test]
    fn resolves_only_existing_managed_pdfs() {
        tauri::async_runtime::block_on(async {
            let root = std::env::temp_dir().join(format!(
                "open-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let documents_dir = root.join("managed");
            fs::create_dir_all(&documents_dir).unwrap();
            let path = store_file(&documents_dir, ORIGINAL_PDF, "course", "2026", None, "test").unwrap();
            sqlx::query("INSERT INTO documents (id, type, file_path) VALUES (1, 'course', ?), (2, 'course', ?), (3, 'course', NULL)")
                .bind(path.to_string_lossy().as_ref())
                .bind(root.join("outside.pdf").to_string_lossy().as_ref())
                .execute(&pool).await.unwrap();
            fs::write(root.join("outside.pdf"), ORIGINAL_PDF).unwrap();
            assert_eq!(
                document_file_path(&pool, &documents_dir, 1).await.unwrap(),
                path.canonicalize().unwrap()
            );
            assert!(document_file_path(&pool, &documents_dir, 2).await.is_err());
            assert!(document_file_path(&pool, &documents_dir, 3).await.is_err());
            assert!(document_file_path(&pool, &documents_dir, 4).await.is_err());
            fs::remove_file(path).unwrap();
            assert!(document_file_path(&pool, &documents_dir, 1).await.is_err());
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn stores_pdfs_with_safe_unique_names() {
        let root = std::env::temp_dir().join(format!(
            "documents-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let first = store_file(&root, ORIGINAL_PDF, "course", "2026", Some("My: Org"), "../My: Course").unwrap();
        let second = store_file(&root, REPLACEMENT_PDF, "course", "2026", Some("My: Org"), "../My: Course").unwrap();
        let without_org = store_file(&root, ORIGINAL_PDF, "course", "2026", None, "Title").unwrap();
        assert_eq!(
            first,
            root.join("2026/my_org/my_course_my_org_2026.pdf")
        );
        assert_eq!(
            second,
            root.join("2026/my_org/my_course_my_org_2026-1.pdf")
        );
        assert_eq!(
            without_org,
            root.join("2026/unknown/title_2026.pdf")
        );
        assert_eq!(fs::read(first).unwrap(), ORIGINAL_PDF);
        assert_eq!(fs::read(second).unwrap(), REPLACEMENT_PDF);
        assert!(store_file(&root, ORIGINAL_PDF, "../course", "2026", None, "Title").is_err());
        assert!(store_file(&root, ORIGINAL_PDF, "course", "../x", None, "Title").is_err());
        assert!(store_file(&root, b"invalid", "course", "2026", None, "Title").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn slugifies_ascii_snake_case_without_accents_duplicate_separators_or_broken_words() {
        let accented = slugify("Certificação em Ação: São Paulo — Êxito & Inovação!", "document");
        assert_eq!(accented, "certificacao_acao_sao_paulo_exito_inovacao");

        let symbols = slugify("  ~~Ação^^Técnica___C++ / #1!!  ", "document");
        assert_eq!(symbols, "acao_tecnica_c_1");

        for value in [&accented, &symbols] {
            assert!(value.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_'));
            assert!(!value.contains("__"));
            assert!(!value.starts_with('_'));
            assert!(!value.ends_with('_'));
        }

        assert_eq!(slugify("Banco de Dados", "document"), "banco_dados");
        assert_eq!(slugify("AI e Segurança", "document"), "ai_seguranca");
        assert_eq!(
            slugify("Curso de Análisis del Datos con Python y SQL", "document"),
            "curso_analisis_datos_python_sql"
        );
        assert_eq!(
            slugify("Introduction to the Art of Programming in Rust for Beginners", "document"),
            "introduction_to_art_programming_rust_beginners"
        );
        assert_eq!(slugify("de da do e para", "document"), "de_da_do_e_para");
        assert_eq!(slugify("  --- / !!!  ", "document"), "document");

        let long_slug = slugify(
            "Desenvolvimento Sistemas Distribuidos Computacao Nuvem Seguranca Informacao Aplicada Engenharia Software",
            "document",
        );
        assert_eq!(
            long_slug,
            "desenvolvimento_sistemas_distribuidos_computacao_nuvem_seguranca_informacao"
        );
        assert!(long_slug.len() <= MAX_SLUG_LENGTH);

        assert_eq!(slugify(&"a".repeat(100), "document"), "a".repeat(MAX_SLUG_LENGTH));
    }

    #[test]
    fn builds_document_location_with_acronym_and_omits_unknown_parts() {
        assert_eq!(
            document_location(
                "certificate",
                "2024",
                Some("Instituto Federal Sul-rio-grandense (IFSul)"),
                "Banco de Dados",
            )
            .unwrap(),
            (PathBuf::from("2024/ifsul"), "banco_dados_ifsul_2024".into())
        );
        assert_eq!(
            document_location("course", "2025", Some("Udemy"), "AI e Segurança").unwrap(),
            (PathBuf::from("2025/udemy"), "ai_seguranca_udemy_2025".into())
        );
        assert_eq!(
            document_location(
                "course",
                "2024",
                Some("Instituto Federal (Campus Pelotas) (IFSul)"),
                "Banco de Dados",
            )
            .unwrap(),
            (PathBuf::from("2024/ifsul"), "banco_dados_ifsul_2024".into())
        );
        assert_eq!(
            document_location(
                "course",
                "2024",
                Some("Universidade (Campus Pelotas)"),
                "Banco de Dados",
            )
            .unwrap(),
            (
                PathBuf::from("2024/universidade_campus_pelotas"),
                "banco_dados_universidade_campus_pelotas_2024".into()
            )
        );
        assert_eq!(
            document_location("course", "2025", Some("Udemy (2025)"), "Rust").unwrap(),
            (PathBuf::from("2025/udemy_2025"), "rust_udemy_2025_2025".into())
        );
        assert_eq!(
            document_location("course", "2024", Some("IFSul"), "Banco de Dados (SQL)").unwrap(),
            (PathBuf::from("2024/ifsul"), "banco_dados_sql_ifsul_2024".into())
        );

        for org in [None, Some(""), Some("Unknown"), Some("---")] {
            assert_eq!(
                document_location("certificate", "2024", org, "Banco de Dados").unwrap(),
                (PathBuf::from("2024/unknown"), "banco_dados_2024".into())
            );
        }

        assert_eq!(
            document_location("certificate", "unknown", Some("IFSul"), "Banco de Dados").unwrap(),
            (PathBuf::from("unknown/ifsul"), "banco_dados_ifsul".into())
        );
        assert_eq!(
            document_location("certificate", "unknown", None, "Banco de Dados").unwrap(),
            (PathBuf::from("unknown/unknown"), "banco_dados".into())
        );
    }

    fn encoded_image(format: image::ImageFormat) -> Vec<u8> {
        let mut bytes = Vec::new();
        image::DynamicImage::new_rgb8(2, 2)
            .write_to(&mut std::io::Cursor::new(&mut bytes), format)
            .unwrap();
        bytes
    }

    #[test]
    fn registers_relocates_replaces_and_resolves_png_and_jpg_in_original_format() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-images");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let png = encoded_image(image::ImageFormat::Png);
            let jpg = encoded_image(image::ImageFormat::Jpeg);
            assert_eq!(document_extension(&png).unwrap(), "png");
            assert_eq!(document_extension(&jpg).unwrap(), "jpg");

            let mut input = document_input();
            input.original_filename = "certificate.png".into();
            let png_path = register_document(&root, &pool, &png, &input).await.unwrap();
            assert_eq!(png_path.extension().and_then(|ext| ext.to_str()), Some("png"));
            assert_eq!(fs::read(&png_path).unwrap(), png);

            let id = load_documents(&pool).await.unwrap()[0].id;
            assert_eq!(
                document_file_path(&pool, &root, id).await.unwrap(),
                png_path.canonicalize().unwrap()
            );

            input.title = Some("Relocated".into());
            update_document_record(&root, &pool, id, &input, None)
                .await
                .unwrap();
            let relocated = document_file_path(&pool, &root, id).await.unwrap();
            assert_eq!(relocated.extension().and_then(|ext| ext.to_str()), Some("png"));
            assert_eq!(fs::read(&relocated).unwrap(), png);

            input.original_filename = "certificate.jpeg".into();
            update_document_record(&root, &pool, id, &input, Some(&jpg))
                .await
                .unwrap();
            let replaced = document_file_path(&pool, &root, id).await.unwrap();
            assert_eq!(replaced.extension().and_then(|ext| ext.to_str()), Some("jpg"));
            assert_eq!(fs::read(&replaced).unwrap(), jpg);
            assert!(!relocated.exists());

            let gif = encoded_image(image::ImageFormat::Gif);
            assert!(document_extension(&gif).is_err());
            assert!(register_document(&root, &pool, &gif, &input).await.is_err());
            assert!(register_document(&root, &pool, &jpg[..8], &input).await.is_err());
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn prepares_stages_deduplicates_and_cleans_up_documents() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-staging");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let staged = StagedDocuments::default();

            let prepared = prepare_document_bytes(&pool, &staged, REPLACEMENT_PDF.to_vec(), None)
                .await
                .unwrap();
            assert!(!prepared.duplicate);
            assert_eq!(prepared.hash, sha256(REPLACEMENT_PDF));
            let first_id = prepared.staged_id.unwrap();
            let reading = prepared.reading.unwrap();
            assert!(reading.text.contains("This PDF has enough searchable text."));
            assert_eq!(staged.read(&first_id).unwrap(), REPLACEMENT_PDF);

            let first_dir = {
                let guard = staged.0.lock().unwrap();
                guard.as_ref().unwrap().dir.clone()
            };
            assert!(first_dir.exists());

            let next = prepare_document_bytes(&pool, &staged, ORIGINAL_PDF.to_vec(), None)
                .await
                .unwrap();
            let second_id = next.staged_id.unwrap();
            assert!(!first_dir.exists());
            assert!(staged.read(&first_id).is_err());
            assert_eq!(staged.read(&second_id).unwrap(), ORIGINAL_PDF);
            let second_dir = {
                let guard = staged.0.lock().unwrap();
                guard.as_ref().unwrap().dir.clone()
            };

            assert!(
                prepare_document_bytes(&pool, &staged, b"%PDF-1.4\ncorrupt\n%%EOF".to_vec(), None)
                    .await
                    .is_err()
            );
            assert!(!second_dir.exists());
            assert!(staged.read(&second_id).is_err());

            let ready = prepare_document_bytes(&pool, &staged, ORIGINAL_PDF.to_vec(), None)
                .await
                .unwrap();
            let ready_id = ready.staged_id.unwrap();
            let ready_dir = {
                let guard = staged.0.lock().unwrap();
                guard.as_ref().unwrap().dir.clone()
            };
            let data = staged.read(&ready_id).unwrap();
            register_document(&root, &pool, &data, &document_input())
                .await
                .unwrap();
            let doc_id = load_documents(&pool).await.unwrap()[0].id;
            assert!(ready_dir.exists());
            staged.remove(&ready_id);
            assert!(!ready_dir.exists());

            let duplicate = prepare_document_bytes(&pool, &staged, ORIGINAL_PDF.to_vec(), None)
                .await
                .unwrap();
            assert!(duplicate.duplicate);
            assert!(duplicate.staged_id.is_none());
            assert!(duplicate.reading.is_none());

            let same_doc_replace =
                prepare_document_bytes(&pool, &staged, ORIGINAL_PDF.to_vec(), Some(doc_id))
                    .await
                    .unwrap();
            assert!(!same_doc_replace.duplicate);
            let replace_id = same_doc_replace.staged_id.unwrap();
            staged.remove(&replace_id);
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn registers_document_and_cleans_up_on_database_failure() {
        tauri::async_runtime::block_on(async {
            use sqlx::Row;
            let root = std::env::temp_dir().join(format!(
                "register-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let document = DocumentInput {
                document_type: "course".into(),
                title: Some("Title".into()),
                role: Some("Student".into()),
                issue_date: Some("2026-01-01".into()),
                start_date: None,
                end_date: None,
                workload_hours: Some(12.5),
                city: Some("City".into()),
                country: Some("Country".into()),
                validation_code: Some("Code".into()),
                validation_url: Some("https://example.com".into()),
                original_filename: "original.pdf".into(),
                extracted_text: "Extracted text\nwith accents: ação".into(),
                organization: None,
                event: None,
                people: vec![],
                tags: vec![],
            };
            let path = register_document(&root, &pool, ORIGINAL_PDF, &document)
                .await
                .unwrap();
            let row = sqlx::query("SELECT * FROM documents")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(row.get::<String, _>("original_filename"), "original.pdf");
            assert_eq!(
                row.get::<String, _>("stored_filename"),
                "title_2026.pdf"
            );
            assert_eq!(
                row.get::<String, _>("file_path"),
                to_relative_vault_path(&root, &path)
            );
            assert_eq!(row.get::<String, _>("file_hash"), sha256(ORIGINAL_PDF));
            assert_eq!(
                row.get::<String, _>("extracted_text"),
                "Extracted text\nwith accents: ação"
            );
            assert_eq!(row.get::<f64, _>("workload_hours"), 12.5);
            assert_eq!(row.get::<String, _>("role"), "Student");
            assert_eq!(row.get::<Option<String>, _>("start_date"), None);
            assert!(
                register_document(&root, &pool, ORIGINAL_PDF, &document)
                    .await
                    .is_err()
            );
            sqlx::query("CREATE TRIGGER reject_document BEFORE INSERT ON documents BEGIN SELECT RAISE(ABORT, 'rejected'); END")
                .execute(&pool).await.unwrap();
            assert!(
                register_document(&root, &pool, REPLACEMENT_PDF, &document)
                    .await
                    .is_err()
            );
            assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
            let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM documents")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(count, 1);
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn saves_and_updates_associations_and_preserves_or_replaces_pdf() {
        tauri::async_runtime::block_on(async {
            let root = std::env::temp_dir().join(format!(
                "academic-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let mut document: DocumentInput = serde_json::from_value(serde_json::json!({
                "document_type": "course", "title": "First", "original_filename": "first.pdf",
                "extracted_text": "original text", "organization": "University", "event": "Congress",
                "people": [{"name": "Ada", "role": "Author"}], "tags": ["Rust", "rust"]
            })).unwrap();
            let original = register_document(&root, &pool, ORIGINAL_PDF, &document)
                .await
                .unwrap();
            let list = load_documents(&pool).await.unwrap();
            assert_eq!(list[0].organization.as_deref(), Some("University"));
            assert_eq!(list[0].event.as_deref(), Some("Congress"));
            assert_eq!(list[0].people[0].role, "Author");
            assert_eq!(list[0].tags, ["Rust"]);

            document.title = Some("Updated".into());
            document.organization = Some("university".into());
            document.people[0].role = "Speaker".into();
            document.tags = vec!["Research".into()];
            document.extracted_text = "must not overwrite".into();
            update_document_record(&root, &pool, list[0].id, &document, None)
                .await
                .unwrap();
            let updated = load_documents(&pool).await.unwrap();
            assert_eq!(updated[0].title.as_deref(), Some("Updated"));
            assert_eq!(updated[0].people[0].role, "Speaker");
            assert_eq!(updated[0].tags, ["Research"]);
            assert_eq!(
                sqlx::query_scalar::<_, String>(
                    "SELECT extracted_text FROM documents WHERE id = ?"
                )
                .bind(list[0].id)
                .fetch_one(&pool)
                .await
                .unwrap(),
                "original text"
            );
            let reorganized = document_file_path(&pool, &root, list[0].id).await.unwrap();
            assert!(!original.exists());
            assert!(reorganized.ends_with("updated_university.pdf"));
            assert_eq!(fs::read(&reorganized).unwrap(), ORIGINAL_PDF);
            assert_eq!(
                sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM organizations")
                    .fetch_one(&pool)
                    .await
                    .unwrap(),
                1
            );

            document.people.push(PersonInput {
                name: "ada".into(),
                role: "Author".into(),
            });
            document.title = Some("Should roll back".into());
            assert!(
                update_document_record(&root, &pool, list[0].id, &document, None)
                    .await
                    .is_err()
            );
            let unchanged = load_documents(&pool).await.unwrap();
            assert_eq!(unchanged[0].title.as_deref(), Some("Updated"));
            assert_eq!(unchanged[0].people[0].role, "Speaker");
            document.people.pop();

            document.original_filename = "replacement.pdf".into();
            document.extracted_text = "replacement text".into();
            update_document_record(&root, &pool, list[0].id, &document, Some(REPLACEMENT_PDF))
                .await
                .unwrap();
            let replacement = document_file_path(&pool, &root, list[0].id).await.unwrap();
            assert!(!original.exists());
            assert!(!reorganized.exists());
            assert_eq!(fs::read(replacement).unwrap(), REPLACEMENT_PDF);
            assert_eq!(
                sqlx::query_scalar::<_, String>(
                    "SELECT extracted_text FROM documents WHERE id = ?"
                )
                .bind(list[0].id)
                .fetch_one(&pool)
                .await
                .unwrap(),
                "replacement text"
            );
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn relocates_document_when_organization_changes() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-org-relocation");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let mut document = document_input();
            document.organization = Some("IFSul".into());
            let first_path = register_document(&root, &pool, ORIGINAL_PDF, &document)
                .await
                .unwrap();
            assert_eq!(first_path, root.join("2025/ifsul/original_ifsul_2025.pdf"));
            let id = load_documents(&pool).await.unwrap()[0].id;
            document.organization = Some("USP".into());
            update_document_record(&root, &pool, id, &document, None)
                .await
                .unwrap();
            let relocated = document_file_path(&pool, &root, id).await.unwrap();
            assert_eq!(
                relocated,
                root.join("2025/usp/original_usp_2025.pdf")
                    .canonicalize()
                    .unwrap()
            );
            assert!(!first_path.exists());
            assert!(!first_path.parent().unwrap().exists());
            assert_eq!(fs::read(&relocated).unwrap(), ORIGINAL_PDF);
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn reorganizes_legacy_and_existing_documents_idempotently() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-reorganize");
            let legacy_dir = root.join("app_data/documents");
            let target_dir = root.join("Certdex");
            let custom_dir = root.join("CustomCerts");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();

            let legacy_file = legacy_dir.join("2025/course/2025-course-legacy.pdf");
            fs::create_dir_all(legacy_file.parent().unwrap()).unwrap();
            fs::write(&legacy_file, ORIGINAL_PDF).unwrap();
            let org_id = {
                let mut tx = pool.begin().await.unwrap();
                let id = named_id(&mut tx, "organizations", "IFSul").await.unwrap();
                tx.commit().await.unwrap();
                id
            };
            sqlx::query("INSERT INTO documents (id, type, title, issue_date, organization_id, stored_filename, file_path, file_hash, extracted_text) VALUES (1, 'course', 'Legacy', '2025-05-01', ?, '2025-course-legacy.pdf', ?, 'hash1', '')")
                .bind(org_id)
                .bind(legacy_file.to_string_lossy().as_ref())
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("INSERT INTO documents (id, type, title, issue_date, stored_filename, file_path, file_hash, extracted_text) VALUES (2, 'article', 'Missing File', '2025-05-01', 'missing.pdf', ?, 'hash2', '')")
                .bind(legacy_dir.join("2025/article/missing.pdf").to_string_lossy().as_ref())
                .execute(&pool)
                .await
                .unwrap();

            reorganize_documents(&pool, &target_dir, &[&legacy_dir])
                .await
                .unwrap();
            let expected = target_dir.join("2025/ifsul/legacy_ifsul_2025.pdf");
            assert!(expected.exists());
            assert!(!legacy_file.exists());
            assert_eq!(fs::read(&expected).unwrap(), ORIGINAL_PDF);
            let stored_path: String =
                sqlx::query_scalar("SELECT file_path FROM documents WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(stored_path, to_relative_vault_path(&target_dir, &expected));

            reorganize_documents(&pool, &target_dir, &[&legacy_dir])
                .await
                .unwrap();
            let stored_path_after: String =
                sqlx::query_scalar("SELECT file_path FROM documents WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(stored_path_after, stored_path);

            reorganize_documents(&pool, &custom_dir, &[&target_dir, &legacy_dir])
                .await
                .unwrap();
            let custom_expected = custom_dir.join("2025/ifsul/legacy_ifsul_2025.pdf");
            assert!(custom_expected.exists());
            assert!(!expected.exists());
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn deletes_document_record_associations_and_managed_file() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-delete");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let mut document = document_input();
            document.organization = Some("IFSul".into());
            document.people = vec![PersonInput {
                name: "Ada".into(),
                role: "Author".into(),
            }];
            let path = register_document(&root, &pool, ORIGINAL_PDF, &document)
                .await
                .unwrap();
            let id = load_documents(&pool).await.unwrap()[0].id;
            crate::search::save_document_embedding(
                &mut pool.acquire().await.unwrap(),
                id,
                &crate::ollama::embedding_model(),
                &[0.5, 0.5],
            )
            .await
            .unwrap();
            assert!(path.exists());

            delete_document_record(&pool, &[&root], id).await.unwrap();
            assert!(!path.exists());
            assert!(load_documents(&pool).await.unwrap().is_empty());
            let people_count: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM document_people WHERE document_id = ?")
                    .bind(id)
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            let tags_count: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM document_tags WHERE document_id = ?")
                    .bind(id)
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            let embedding_count: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM document_embeddings WHERE document_id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(people_count, 0);
            assert_eq!(tags_count, 0);
            assert_eq!(embedding_count, 0);

            assert!(delete_document_record(&pool, &[&root], id).await.is_err());

            let second_path = register_document(&root, &pool, REPLACEMENT_PDF, &document)
                .await
                .unwrap();
            let second_id = load_documents(&pool).await.unwrap()[0].id;
            fs::remove_file(&second_path).unwrap();
            delete_document_record(&pool, &[&root], second_id)
                .await
                .unwrap();
            assert!(load_documents(&pool).await.unwrap().is_empty());

            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn keeps_search_in_sync_across_register_update_and_delete() {
        tauri::async_runtime::block_on(async {
            let root = test_root("document-fts-sync");
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();

            let mut document = document_input();
            document.title = Some("Certificação Inicial".into());
            register_document(&root, &pool, ORIGINAL_PDF, &document)
                .await
                .unwrap();

            let id = load_documents(&pool).await.unwrap()[0].id;
            let count_initial: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM documents_fts WHERE documents_fts MATCH '\"certificacao\"'",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(count_initial, 1);
            crate::search::save_document_embedding(
                &mut pool.acquire().await.unwrap(),
                id,
                &crate::ollama::embedding_model(),
                &[0.5, 0.5],
            )
            .await
            .unwrap();

            document.title = Some("Seminário Atualizado".into());
            update_document_record(&root, &pool, id, &document, None)
                .await
                .unwrap();

            let count_old: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM documents_fts WHERE documents_fts MATCH '\"certificacao\"'",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            let count_new: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM documents_fts WHERE documents_fts MATCH '\"seminario\"'",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(count_old, 0);
            assert_eq!(count_new, 1);
            let embedding_exists: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM document_embeddings WHERE document_id = ?)",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
            assert!(!embedding_exists);

            delete_document_record(&pool, &[root.as_path()], id)
                .await
                .unwrap();
            let count_after_delete: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM documents_fts WHERE document_id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(count_after_delete, 0);
            let _ = fs::remove_dir_all(root);
        });
    }
}
