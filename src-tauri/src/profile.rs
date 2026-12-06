use crate::entities::normalize_name;
use crate::managed_file::{
    commit_file_change, discard_file, resolve_managed_file, to_relative_vault_path,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use sqlx::{FromRow, SqlitePool};
use std::{
    cmp::Ordering,
    collections::HashSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::State;

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub(crate) struct EducationEntry {
    pub(crate) degree_level: String,
    pub(crate) degree: String,
    pub(crate) institution: String,
    pub(crate) location: String,
    pub(crate) start_date: String,
    pub(crate) end_date: String,
    pub(crate) is_current: bool,
    pub(crate) period: String,
    pub(crate) details: String,
}

impl EducationEntry {
    pub(crate) fn is_empty(&self) -> bool {
        self.degree_level.trim().is_empty()
            && self.degree.trim().is_empty()
            && self.institution.trim().is_empty()
            && self.location.trim().is_empty()
            && self.start_date.trim().is_empty()
            && self.end_date.trim().is_empty()
            && !self.is_current
            && self.period.trim().is_empty()
            && self.details.trim().is_empty()
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub(crate) struct ExperienceEntry {
    pub(crate) role: String,
    pub(crate) organization: String,
    pub(crate) start_date: String,
    pub(crate) end_date: String,
    pub(crate) is_current: bool,
    pub(crate) period: String,
    pub(crate) highlights: Vec<String>,
}

impl ExperienceEntry {
    pub(crate) fn is_empty(&self) -> bool {
        self.role.trim().is_empty()
            && self.organization.trim().is_empty()
            && self.start_date.trim().is_empty()
            && self.end_date.trim().is_empty()
            && !self.is_current
            && self.period.trim().is_empty()
            && !self.highlights.iter().any(|item| !item.trim().is_empty())
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub(crate) struct SkillGroup {
    pub(crate) category: String,
    pub(crate) items: Vec<String>,
}

impl SkillGroup {
    pub(crate) fn is_empty(&self) -> bool {
        self.category.trim().is_empty() && !self.items.iter().any(|item| !item.trim().is_empty())
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub(crate) struct LanguageEntry {
    pub(crate) language: String,
    pub(crate) custom_language: String,
    pub(crate) is_native: bool,
    pub(crate) comprehension: String,
    pub(crate) speaking: String,
    pub(crate) reading: String,
    pub(crate) writing: String,
    pub(crate) proficiency: String,
}

impl LanguageEntry {
    pub(crate) fn is_empty(&self) -> bool {
        self.language.trim().is_empty()
            && self.custom_language.trim().is_empty()
            && !self.is_native
            && self.comprehension.trim().is_empty()
            && self.speaking.trim().is_empty()
            && self.reading.trim().is_empty()
            && self.writing.trim().is_empty()
            && self.proficiency.trim().is_empty()
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub(crate) struct CvContent {
    pub(crate) headline: String,
    pub(crate) professional_summary: String,
    pub(crate) academic_summary: String,
    pub(crate) additional_info: String,
    pub(crate) education: Vec<EducationEntry>,
    pub(crate) experience: Vec<ExperienceEntry>,
    pub(crate) skills: Vec<SkillGroup>,
    pub(crate) languages: Vec<LanguageEntry>,
}

impl CvContent {
    pub(crate) fn is_empty(&self) -> bool {
        self.headline.trim().is_empty()
            && self.professional_summary.trim().is_empty()
            && self.academic_summary.trim().is_empty()
            && self.additional_info.trim().is_empty()
            && self.education.iter().all(EducationEntry::is_empty)
            && self.experience.iter().all(ExperienceEntry::is_empty)
            && self.skills.iter().all(SkillGroup::is_empty)
            && self.languages.iter().all(LanguageEntry::is_empty)
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub(crate) struct CvTranslations {
    pub(crate) en: CvContent,
    #[serde(rename = "pt-BR")]
    pub(crate) pt_br: CvContent,
    #[serde(rename = "es-UY")]
    pub(crate) es_uy: CvContent,
}

impl CvTranslations {
    pub(crate) fn for_locale(&self, locale: crate::cv::CvLocale) -> &CvContent {
        match locale {
            crate::cv::CvLocale::En => &self.en,
            crate::cv::CvLocale::PtBr => &self.pt_br,
            crate::cv::CvLocale::EsUy => &self.es_uy,
        }
    }
}

#[derive(Debug, Default, Deserialize, Serialize, PartialEq)]
pub(crate) struct Profile {
    pub(crate) name: String,
    pub(crate) email: String,
    pub(crate) phone: String,
    pub(crate) city: String,
    pub(crate) state: String,
    pub(crate) country: String,
    pub(crate) github: String,
    pub(crate) linkedin: String,
    pub(crate) orcid: String,
    pub(crate) website: String,
    pub(crate) professional_summary: String,
    pub(crate) academic_summary: String,
    #[serde(default)]
    pub(crate) documents_dir: String,
    #[serde(default)]
    pub(crate) headline: String,
    #[serde(default)]
    pub(crate) google_scholar: String,
    #[serde(default)]
    pub(crate) additional_info: String,
    #[serde(default)]
    pub(crate) education: Vec<EducationEntry>,
    #[serde(default)]
    pub(crate) experience: Vec<ExperienceEntry>,
    #[serde(default)]
    pub(crate) skills: Vec<SkillGroup>,
    #[serde(default)]
    pub(crate) languages: Vec<LanguageEntry>,
    #[serde(default)]
    pub(crate) cv_translations: CvTranslations,
}

impl Profile {
    pub(crate) fn primary_cv_content(&self) -> CvContent {
        CvContent {
            headline: self.headline.clone(),
            professional_summary: self.professional_summary.clone(),
            academic_summary: self.academic_summary.clone(),
            additional_info: self.additional_info.clone(),
            education: self.education.clone(),
            experience: self.experience.clone(),
            skills: self.skills.clone(),
            languages: self.languages.clone(),
        }
    }
}

#[derive(FromRow)]
struct ProfileRow {
    name: String,
    email: String,
    phone: String,
    city: String,
    state: String,
    country: String,
    github: String,
    linkedin: String,
    orcid: String,
    website: String,
    professional_summary: String,
    academic_summary: String,
    documents_dir: String,
    headline: String,
    google_scholar: String,
    additional_info: String,
    education: String,
    experience: String,
    skills: String,
    languages: String,
    cv_translations: String,
}

fn parse_json_list<T: DeserializeOwned>(raw: &str) -> Vec<T> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    serde_json::from_str(trimmed).unwrap_or_default()
}

fn serialize_json_list<T: Serialize>(items: &[T]) -> Result<String, String> {
    serde_json::to_string(items).map_err(|_| "database.error".to_string())
}

fn parse_cv_translations(raw: &str) -> CvTranslations {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return CvTranslations::default();
    }
    serde_json::from_str(trimmed).unwrap_or_default()
}

fn serialize_cv_translations(translations: &CvTranslations) -> Result<String, String> {
    serde_json::to_string(translations).map_err(|_| "database.error".to_string())
}

impl From<ProfileRow> for Profile {
    fn from(row: ProfileRow) -> Self {
        Self {
            name: row.name,
            email: row.email,
            phone: row.phone,
            city: row.city,
            state: row.state,
            country: row.country,
            github: row.github,
            linkedin: row.linkedin,
            orcid: row.orcid,
            website: row.website,
            professional_summary: row.professional_summary,
            academic_summary: row.academic_summary,
            documents_dir: row.documents_dir,
            headline: row.headline,
            google_scholar: row.google_scholar,
            additional_info: row.additional_info,
            education: parse_json_list(&row.education),
            experience: parse_json_list(&row.experience),
            skills: parse_json_list(&row.skills),
            languages: parse_json_list(&row.languages),
            cv_translations: parse_cv_translations(&row.cv_translations),
        }
    }
}

pub(crate) fn resolve_documents_dir(home: &Path, configured: &str) -> Result<PathBuf, String> {
    let trimmed = configured.trim();
    if trimmed.is_empty() {
        return Ok(home.join("Certdex"));
    }
    let path = if trimmed == "~" {
        home.to_path_buf()
    } else if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        home.join(rest)
    } else {
        PathBuf::from(trimmed)
    };
    if !path.is_absolute() {
        return Err("profile.documents_dir_not_absolute".into());
    }
    Ok(path)
}

pub(crate) async fn load_documents_dir(pool: &SqlitePool, home: &Path) -> Result<PathBuf, String> {
    let configured: Option<String> =
        sqlx::query_scalar("SELECT documents_dir FROM profile WHERE id = 1")
            .fetch_optional(pool)
            .await
            .map_err(|_| "database.error".to_string())?
            .flatten();
    resolve_documents_dir(home, configured.as_deref().unwrap_or(""))
}

pub(crate) async fn load(pool: &SqlitePool) -> Result<Profile, sqlx::Error> {
    Ok(sqlx::query_as::<_, ProfileRow>(
        "SELECT COALESCE(name, '') AS name, COALESCE(email, '') AS email,
            COALESCE(phone, '') AS phone, COALESCE(city, '') AS city,
            COALESCE(state, '') AS state, COALESCE(country, '') AS country,
            COALESCE(github, '') AS github, COALESCE(linkedin, '') AS linkedin,
            COALESCE(orcid, '') AS orcid, COALESCE(website, '') AS website,
            COALESCE(professional_summary, '') AS professional_summary,
            COALESCE(academic_summary, '') AS academic_summary,
            COALESCE(documents_dir, '') AS documents_dir,
            COALESCE(headline, '') AS headline,
            COALESCE(google_scholar, '') AS google_scholar,
            COALESCE(additional_info, '') AS additional_info,
            COALESCE(education, '') AS education,
            COALESCE(experience, '') AS experience,
            COALESCE(skills, '') AS skills,
            COALESCE(languages, '') AS languages,
            COALESCE(cv_translations, '') AS cv_translations
        FROM profile WHERE id = 1",
    )
    .fetch_optional(pool)
    .await?
    .map(Profile::from)
    .unwrap_or_default())
}

pub(crate) fn is_complete(profile: &Profile) -> bool {
    ![
        &profile.name,
        &profile.email,
        &profile.phone,
        &profile.city,
        &profile.state,
        &profile.country,
    ]
    .iter()
    .any(|value| value.trim().is_empty())
}

fn is_valid_email(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((local, domain)) = trimmed.split_once('@') else {
        return false;
    };
    if local.is_empty() || domain.contains('@') {
        return false;
    }
    let Some((domain_head, domain_tail)) = domain.rsplit_once('.') else {
        return false;
    };
    !domain_head.is_empty()
        && !domain_tail.is_empty()
        && !domain.starts_with('.')
        && !domain.contains("..")
}

fn is_valid_phone(value: &str) -> bool {
    let trimmed = value.trim();
    let digits = trimmed.chars().filter(|ch| ch.is_ascii_digit()).count();
    digits >= 6
        && trimmed.chars().all(|ch| {
            ch.is_ascii_digit() || ch.is_whitespace() || matches!(ch, '+' | '-' | '(' | ')' | '.')
        })
}

fn is_valid_web_url(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return true;
    }
    if trimmed.chars().any(char::is_whitespace) {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        let after = if lower.starts_with("https://") {
            &trimmed[8..]
        } else {
            &trimmed[7..]
        };
        !after.is_empty() && !after.starts_with('/')
    } else {
        trimmed.contains('.')
    }
}

fn parse_cv_date(raw: &str) -> Option<(u16, Option<u8>)> {
    let trimmed = raw.trim();
    if trimmed.len() == 4 && trimmed.bytes().all(|byte| byte.is_ascii_digit()) {
        let year = trimmed.parse::<u16>().ok()?;
        return (year > 0).then_some((year, None));
    }
    if trimmed.len() == 7
        && trimmed.as_bytes()[4] == b'-'
        && trimmed[..4].bytes().all(|byte| byte.is_ascii_digit())
        && trimmed[5..7].bytes().all(|byte| byte.is_ascii_digit())
    {
        let year = trimmed[..4].parse::<u16>().ok()?;
        let month = trimmed[5..7].parse::<u8>().ok()?;
        if year > 0 && (1..=12).contains(&month) {
            return Some((year, Some(month)));
        }
    }
    None
}

fn compare_cv_dates(start: &str, end: &str) -> Ordering {
    let (Some((sy, sm)), Some((ey, em))) = (parse_cv_date(start), parse_cv_date(end)) else {
        return Ordering::Equal;
    };
    match sy.cmp(&ey) {
        Ordering::Equal => match (sm, em) {
            (Some(sm), Some(em)) => sm.cmp(&em),
            _ => Ordering::Equal,
        },
        other => other,
    }
}

fn is_known_degree_level(level: &str) -> bool {
    matches!(
        level.trim(),
        "high_school"
            | "technical"
            | "technologist"
            | "bachelor"
            | "licentiate"
            | "specialization"
            | "mba"
            | "masters"
            | "doctorate"
            | "postdoc"
            | "other"
    )
}

fn is_known_language_code(code: &str) -> bool {
    matches!(
        code.trim(),
        "pt" | "en" | "es" | "fr" | "de" | "it" | "zh" | "ja" | "ko" | "ru" | "ar" | "other"
    )
}

fn is_known_proficiency(level: &str) -> bool {
    matches!(level.trim(), "poor" | "fair" | "well" | "fluent")
}

pub(crate) fn validate_cv_content(content: &CvContent) -> Result<(), String> {
    for entry in &content.education {
        if !is_known_degree_level(&entry.degree_level) {
            return Err("profile.invalid_education".into());
        }
        if entry.degree_level.trim() != "high_school" && entry.degree.trim().is_empty() {
            return Err("profile.invalid_education".into());
        }
        if entry.institution.trim().is_empty() {
            return Err("profile.invalid_education".into());
        }
        let has_legacy_period = entry.start_date.trim().is_empty()
            && entry.end_date.trim().is_empty()
            && !entry.is_current
            && !entry.period.trim().is_empty();
        if !has_legacy_period {
            if parse_cv_date(&entry.start_date).is_none() {
                return Err("profile.invalid_education".into());
            }
            if !entry.is_current {
                if parse_cv_date(&entry.end_date).is_none() {
                    return Err("profile.invalid_education".into());
                }
                if compare_cv_dates(&entry.start_date, &entry.end_date) == Ordering::Greater {
                    return Err("profile.invalid_date_range".into());
                }
            }
        }
    }

    for entry in &content.experience {
        if entry.role.trim().is_empty() || entry.organization.trim().is_empty() {
            return Err("profile.invalid_experience".into());
        }
        let has_legacy_period = entry.start_date.trim().is_empty()
            && entry.end_date.trim().is_empty()
            && !entry.is_current
            && !entry.period.trim().is_empty();
        if !has_legacy_period {
            if parse_cv_date(&entry.start_date).is_none() {
                return Err("profile.invalid_experience".into());
            }
            if !entry.is_current {
                if parse_cv_date(&entry.end_date).is_none() {
                    return Err("profile.invalid_experience".into());
                }
                if compare_cv_dates(&entry.start_date, &entry.end_date) == Ordering::Greater {
                    return Err("profile.invalid_date_range".into());
                }
            }
        }
    }

    for group in &content.skills {
        if group.category.trim().is_empty()
            || !group.items.iter().any(|item| !item.trim().is_empty())
        {
            return Err("profile.invalid_skills".into());
        }
    }

    let mut seen_languages = HashSet::new();
    for entry in &content.languages {
        let code = entry.language.trim();
        if !is_known_language_code(code) {
            return Err("profile.invalid_languages".into());
        }
        let dedup_key = if code == "other" {
            let custom = normalize_name(&entry.custom_language);
            if custom.is_empty() {
                return Err("profile.invalid_languages".into());
            }
            format!("other:{custom}")
        } else {
            code.to_string()
        };
        if !seen_languages.insert(dedup_key) {
            return Err("profile.duplicate_language".into());
        }
        if !entry.is_native
            && (!is_known_proficiency(&entry.comprehension)
                || !is_known_proficiency(&entry.speaking)
                || !is_known_proficiency(&entry.reading)
                || !is_known_proficiency(&entry.writing))
        {
            return Err("profile.invalid_languages".into());
        }
    }

    Ok(())
}

async fn save(pool: &SqlitePool, profile: &Profile) -> Result<(), String> {
    if !is_complete(profile) {
        return Err("profile.required_fields".into());
    }
    if !is_valid_email(&profile.email) {
        return Err("profile.invalid_email".into());
    }
    if !is_valid_phone(&profile.phone) {
        return Err("profile.invalid_phone".into());
    }
    if !is_valid_web_url(&profile.website) || !is_valid_web_url(&profile.google_scholar) {
        return Err("profile.invalid_url".into());
    }
    validate_cv_content(&profile.primary_cv_content())?;
    validate_cv_content(&profile.cv_translations.en)?;
    validate_cv_content(&profile.cv_translations.pt_br)?;
    validate_cv_content(&profile.cv_translations.es_uy)?;
    let education = serialize_json_list(&profile.education)?;
    let experience = serialize_json_list(&profile.experience)?;
    let skills = serialize_json_list(&profile.skills)?;
    let languages = serialize_json_list(&profile.languages)?;
    let cv_translations = serialize_cv_translations(&profile.cv_translations)?;
    sqlx::query(
        "INSERT INTO profile (
            id, name, email, phone, city, state, country, github, linkedin, orcid, website,
            professional_summary, academic_summary, documents_dir, headline, google_scholar,
            additional_info, education, experience, skills, languages, cv_translations
        )
        VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, email = excluded.email,
            phone = excluded.phone, city = excluded.city, state = excluded.state,
            country = excluded.country, github = excluded.github, linkedin = excluded.linkedin,
            orcid = excluded.orcid, website = excluded.website,
            professional_summary = excluded.professional_summary,
            academic_summary = excluded.academic_summary,
            documents_dir = excluded.documents_dir, headline = excluded.headline,
            google_scholar = excluded.google_scholar, additional_info = excluded.additional_info,
            education = excluded.education, experience = excluded.experience,
            skills = excluded.skills, languages = excluded.languages,
            cv_translations = excluded.cv_translations",
    )
    .bind(&profile.name)
    .bind(&profile.email)
    .bind(&profile.phone)
    .bind(&profile.city)
    .bind(&profile.state)
    .bind(&profile.country)
    .bind(&profile.github)
    .bind(&profile.linkedin)
    .bind(&profile.orcid)
    .bind(&profile.website)
    .bind(&profile.professional_summary)
    .bind(&profile.academic_summary)
    .bind(profile.documents_dir.trim())
    .bind(&profile.headline)
    .bind(&profile.google_scholar)
    .bind(&profile.additional_info)
    .bind(&education)
    .bind(&experience)
    .bind(&skills)
    .bind(&languages)
    .bind(&cv_translations)
    .execute(pool)
    .await
    .map_err(|_| "database.error".to_string())?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn get_profile(
    vault: State<'_, crate::vault::VaultState>,
) -> Result<Profile, String> {
    let active = vault.active().await?;
    load(&active.pool)
        .await
        .map_err(|_| "database.error".to_string())
}

#[tauri::command]
pub(crate) async fn save_profile(
    vault: State<'_, crate::vault::VaultState>,
    profile: Profile,
) -> Result<(), String> {
    let active = vault.active().await?;
    save(&active.pool, &profile).await
}

fn resolve_profile_photo_file(
    root: &Path,
    stored_path: Option<&str>,
) -> Result<Option<PathBuf>, String> {
    let directory = root.join("profile");
    let resolved = resolve_managed_file(&[root, &directory], stored_path)?;
    if let Some(ref path) = resolved {
        let canonical_dir = directory
            .canonicalize()
            .map_err(|_| "profile.invalid_photo_path".to_string())?;
        if !path.starts_with(&canonical_dir) {
            return Err("profile.invalid_photo_path".into());
        }
    }
    Ok(resolved)
}

fn image_type(data: &[u8]) -> Option<(&'static str, &'static str)> {
    let format = image::guess_format(data).ok()?;
    let kind = match format {
        image::ImageFormat::Png => ("png", "image/png"),
        image::ImageFormat::Jpeg => ("jpg", "image/jpeg"),
        image::ImageFormat::Gif => ("gif", "image/gif"),
        image::ImageFormat::WebP => ("webp", "image/webp"),
        _ => return None,
    };
    image::ImageReader::with_format(std::io::Cursor::new(data), format)
        .decode()
        .ok()?;
    Some(kind)
}

#[derive(Serialize)]
pub(crate) struct ProfilePhoto {
    data: Vec<u8>,
    mime_type: &'static str,
}

async fn save_photo(root: &Path, pool: &SqlitePool, data: &[u8]) -> Result<(), String> {
    let (extension, _) = image_type(data).ok_or("profile.invalid_photo_format")?;
    let directory = root.join("profile");
    fs::create_dir_all(&directory)
        .map_err(|_| "profile.photo_dir_create_failed".to_string())?;
    let mut transaction = pool
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(|_| "database.error".to_string())?;
    let stored_path: Option<String> =
        sqlx::query_scalar("SELECT photo_path FROM profile WHERE id = 1")
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "database.error".to_string())?
            .flatten();
    let previous = resolve_profile_photo_file(root, stored_path.as_deref())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "profile.photo_save_failed".to_string())?
        .as_nanos();
    let mut number = 0u64;
    let (path, mut file) = loop {
        let path = directory.join(format!("photo-{stamp}-{number}.{extension}"));
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(file) => break (path, file),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => number += 1,
            Err(_) => return Err("profile.photo_save_failed".into()),
        }
    };
    if file.write_all(data).is_err() {
        drop(file);
        return Err(discard_file(&path, "profile.photo_save_failed".into()));
    }
    drop(file);
    let stored_value = to_relative_vault_path(root, &path);
    let result = sqlx::query("INSERT INTO profile (id, photo_path) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET photo_path = excluded.photo_path")
        .bind(&stored_value)
        .execute(&mut *transaction).await;
    if result.is_err() {
        return Err(discard_file(&path, "profile.photo_save_failed".into()));
    }
    commit_file_change(transaction, &path, previous.as_deref()).await
}

async fn load_photo(root: &Path, pool: &SqlitePool) -> Result<Option<ProfilePhoto>, String> {
    let stored_path: Option<String> =
        sqlx::query_scalar("SELECT photo_path FROM profile WHERE id = 1")
            .fetch_optional(pool)
            .await
            .map_err(|_| "database.error".to_string())?
            .flatten();
    let Some(path) = resolve_profile_photo_file(root, stored_path.as_deref())? else {
        return Ok(None);
    };
    let data = fs::read(path).map_err(|_| "profile.photo_read_failed".to_string())?;
    let (_, mime_type) = image_type(&data).ok_or("profile.invalid_photo_format")?;
    Ok(Some(ProfilePhoto { data, mime_type }))
}

async fn delete_photo(root: &Path, pool: &SqlitePool) -> Result<(), String> {
    let mut transaction = pool
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(|_| "database.error".to_string())?;
    let stored_path: Option<String> =
        sqlx::query_scalar("SELECT photo_path FROM profile WHERE id = 1")
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "database.error".to_string())?
            .flatten();
    let previous = resolve_profile_photo_file(root, stored_path.as_deref())?;
    sqlx::query("UPDATE profile SET photo_path = NULL WHERE id = 1")
        .execute(&mut *transaction)
        .await
        .map_err(|_| "database.error".to_string())?;
    transaction
        .commit()
        .await
        .map_err(|_| "database.error".to_string())?;
    if let Some(path) = previous
        && let Err(error) = fs::remove_file(path)
        && error.kind() != std::io::ErrorKind::NotFound
    {
        return Err("profile.photo_remove_failed".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn save_profile_photo(
    vault: State<'_, crate::vault::VaultState>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("profile.invalid_photo_format".into());
    };
    let data = bytes.clone();
    let active = vault.active().await?;
    let root = active.path.join(crate::vault::VAULT_META_DIR);
    save_photo(&root, &active.pool, &data).await
}

#[tauri::command]
pub(crate) async fn get_profile_photo(
    vault: State<'_, crate::vault::VaultState>,
) -> Result<Option<ProfilePhoto>, String> {
    let active = vault.active().await?;
    let root = active.path.join(crate::vault::VAULT_META_DIR);
    load_photo(&root, &active.pool).await
}

#[tauri::command]
pub(crate) async fn remove_profile_photo(
    vault: State<'_, crate::vault::VaultState>,
) -> Result<(), String> {
    let active = vault.active().await?;
    let root = active.path.join(crate::vault::VAULT_META_DIR);
    delete_photo(&root, &active.pool).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn complete_profile() -> Profile {
        Profile {
            name: "Existing".into(),
            email: "name@example.com".into(),
            phone: "+55 53 99999-0000".into(),
            city: "City".into(),
            state: "State".into(),
            country: "Country".into(),
            ..Profile::default()
        }
    }

    fn encoded_image(format: image::ImageFormat) -> Vec<u8> {
        let mut output = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(2, 2)
            .write_to(&mut output, format)
            .unwrap();
        output.into_inner()
    }

    #[test]
    fn rejects_missing_required_profile_fields_without_overwriting_data() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let profile = complete_profile();
            save(&pool, &profile).await.unwrap();
            for field in ["name", "email", "phone", "city", "state", "country"] {
                for missing in ["", " \t\n "] {
                    let mut data = serde_json::to_value(&profile).unwrap();
                    data[field] = serde_json::json!(missing);
                    let invalid = serde_json::from_value(data).unwrap();
                    assert!(save(&pool, &invalid).await.is_err());
                    assert_eq!(load(&pool).await.unwrap(), profile);
                }
            }
        });
    }

    #[test]
    fn validates_email_phone_urls_and_cv_sections_in_backend() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let base = complete_profile();

            let mut bad_email = complete_profile();
            bad_email.email = "invalid-email".into();
            assert_eq!(save(&pool, &bad_email).await.unwrap_err(), "profile.invalid_email");

            let mut bad_phone = complete_profile();
            bad_phone.phone = "123".into();
            assert_eq!(save(&pool, &bad_phone).await.unwrap_err(), "profile.invalid_phone");

            let mut bad_url = complete_profile();
            bad_url.website = "not a url".into();
            assert_eq!(save(&pool, &bad_url).await.unwrap_err(), "profile.invalid_url");

            let mut bad_lang_partial = complete_profile();
            bad_lang_partial.cv_translations.pt_br.languages = vec![LanguageEntry {
                comprehension: "poor".into(),
                ..LanguageEntry::default()
            }];
            assert_eq!(
                save(&pool, &bad_lang_partial).await.unwrap_err(),
                "profile.invalid_languages"
            );

            let mut bad_lang_skills = complete_profile();
            bad_lang_skills.cv_translations.pt_br.languages = vec![LanguageEntry {
                language: "en".into(),
                comprehension: "well".into(),
                ..LanguageEntry::default()
            }];
            assert_eq!(
                save(&pool, &bad_lang_skills).await.unwrap_err(),
                "profile.invalid_languages"
            );

            let mut duplicate_lang = complete_profile();
            duplicate_lang.cv_translations.en.languages = vec![
                LanguageEntry {
                    language: "pt".into(),
                    is_native: true,
                    ..LanguageEntry::default()
                },
                LanguageEntry {
                    language: "pt".into(),
                    comprehension: "fluent".into(),
                    speaking: "fluent".into(),
                    reading: "fluent".into(),
                    writing: "fluent".into(),
                    ..LanguageEntry::default()
                },
            ];
            assert_eq!(
                save(&pool, &duplicate_lang).await.unwrap_err(),
                "profile.duplicate_language"
            );

            let mut bad_edu = complete_profile();
            bad_edu.cv_translations.en.education = vec![EducationEntry {
                degree_level: "bachelor".into(),
                institution: "IFSul".into(),
                start_date: "2024".into(),
                end_date: "2026".into(),
                ..EducationEntry::default()
            }];
            assert_eq!(
                save(&pool, &bad_edu).await.unwrap_err(),
                "profile.invalid_education"
            );

            let mut high_school_edu = complete_profile();
            high_school_edu.cv_translations.en.education = vec![EducationEntry {
                degree_level: "high_school".into(),
                institution: "IFSul".into(),
                start_date: "2018".into(),
                end_date: "2020".into(),
                ..EducationEntry::default()
            }];
            save(&pool, &high_school_edu).await.unwrap();

            let mut bad_edu_range = complete_profile();
            bad_edu_range.cv_translations.en.education = vec![EducationEntry {
                degree_level: "bachelor".into(),
                degree: "CS".into(),
                institution: "IFSul".into(),
                start_date: "2025-05".into(),
                end_date: "2025-03".into(),
                ..EducationEntry::default()
            }];
            assert_eq!(
                save(&pool, &bad_edu_range).await.unwrap_err(),
                "profile.invalid_date_range"
            );

            let mut bad_exp = complete_profile();
            bad_exp.cv_translations.en.experience = vec![ExperienceEntry {
                role: "Dev".into(),
                ..ExperienceEntry::default()
            }];
            assert_eq!(
                save(&pool, &bad_exp).await.unwrap_err(),
                "profile.invalid_experience"
            );

            let mut bad_skills = complete_profile();
            bad_skills.cv_translations.en.skills = vec![SkillGroup {
                category: "Backend".into(),
                items: vec![],
            }];
            assert_eq!(
                save(&pool, &bad_skills).await.unwrap_err(),
                "profile.invalid_skills"
            );

            save(&pool, &base).await.unwrap();
        });
    }

    #[test]
    fn decodes_supported_images_and_rejects_truncated_or_fake_images() {
        for (format, extension) in [
            (image::ImageFormat::Png, "png"),
            (image::ImageFormat::Jpeg, "jpg"),
            (image::ImageFormat::Gif, "gif"),
            (image::ImageFormat::WebP, "webp"),
        ] {
            let bytes = encoded_image(format);
            assert_eq!(image_type(&bytes).unwrap().0, extension);
            assert!(image_type(&bytes[..bytes.len() / 2]).is_none());
        }
        for fake in [
            b"\x89PNG\r\n\x1a\nfake".as_slice(),
            b"\xff\xd8\xfffake",
            b"GIF89afake",
            b"RIFF0000WEBPfake",
        ] {
            assert!(image_type(fake).is_none());
        }
    }

    #[test]
    fn profile_can_be_created_and_updated() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            assert_eq!(load(&pool).await.unwrap(), Profile::default());
            let mut profile = Profile {
                name: "Name".into(),
                email: "name@example.com".into(),
                phone: "+55 53 99999-0000".into(),
                city: "City".into(),
                state: "State".into(),
                country: "Country".into(),
                github: "GitHub".into(),
                linkedin: "LinkedIn".into(),
                orcid: "ORCID".into(),
                website: "https://example.com".into(),
                professional_summary: "Professional".into(),
                academic_summary: "Academic".into(),
                documents_dir: "~/CustomCerts".into(),
                headline: "Software Engineer | Researcher".into(),
                google_scholar: "https://scholar.google.com/citations?user=test".into(),
                additional_info: "Open source maintainer".into(),
                education: vec![EducationEntry {
                    degree_level: "bachelor".into(),
                    degree: "Computer Science".into(),
                    institution: "IFSul".into(),
                    location: "Pelotas, RS".into(),
                    start_date: "2020-03".into(),
                    end_date: "2024-12".into(),
                    is_current: false,
                    period: String::new(),
                    details: "Thesis on document cataloging".into(),
                }],
                experience: vec![ExperienceEntry {
                    role: "Software Developer".into(),
                    organization: "Certdex Lab".into(),
                    start_date: "2023-05".into(),
                    end_date: String::new(),
                    is_current: true,
                    period: String::new(),
                    highlights: vec![
                        "Built desktop cataloging pipelines".into(),
                        "Integrated local LLM extraction".into(),
                    ],
                }],
                skills: vec![SkillGroup {
                    category: "Languages".into(),
                    items: vec!["Rust".into(), "TypeScript".into()],
                }],
                languages: vec![LanguageEntry {
                    language: "pt".into(),
                    is_native: true,
                    ..LanguageEntry::default()
                }],
                cv_translations: CvTranslations::default(),
            };
            save(&pool, &profile).await.unwrap();
            assert_eq!(load(&pool).await.unwrap(), profile);
            profile.name = "Updated".into();
            profile.headline = "Principal Engineer".into();
            profile.languages.push(LanguageEntry {
                language: "en".into(),
                comprehension: "well".into(),
                speaking: "fair".into(),
                reading: "well".into(),
                writing: "fair".into(),
                ..LanguageEntry::default()
            });
            save(&pool, &profile).await.unwrap();
            assert_eq!(load(&pool).await.unwrap(), profile);
            let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM profile")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(count, 1);
        });
    }

    #[test]
    fn saves_and_replaces_profile_photo_without_changing_profile() {
        tauri::async_runtime::block_on(async {
            let root = std::env::temp_dir().join(format!(
                "profile-photo-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            assert!(load_photo(&root, &pool).await.unwrap().is_none());
            let profile = complete_profile();
            save(&pool, &profile).await.unwrap();
            let first = encoded_image(image::ImageFormat::Png);
            save_photo(&root, &pool, &first).await.unwrap();
            let photo = load_photo(&root, &pool).await.unwrap().unwrap();
            assert_eq!(photo.data, first);
            assert_eq!(photo.mime_type, "image/png");
            let first_path: String =
                sqlx::query_scalar("SELECT photo_path FROM profile WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert!(first_path.starts_with("profile/"));
            let second = encoded_image(image::ImageFormat::Jpeg);
            save_photo(&root, &pool, &second).await.unwrap();
            let photo = load_photo(&root, &pool).await.unwrap().unwrap();
            assert_eq!(photo.data, second);
            assert_eq!(photo.mime_type, "image/jpeg");
            assert!(!root.join(&first_path).exists());
            assert_eq!(fs::read_dir(root.join("profile")).unwrap().count(), 1);
            assert_eq!(load(&pool).await.unwrap(), profile);
            save(&pool, &profile).await.unwrap();
            assert_eq!(
                load_photo(&root, &pool).await.unwrap().unwrap().data,
                second
            );
            assert!(save_photo(&root, &pool, b"not an image").await.is_err());
            assert_eq!(
                load_photo(&root, &pool).await.unwrap().unwrap().data,
                second
            );
            let photo_path: String =
                sqlx::query_scalar("SELECT photo_path FROM profile WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            sqlx::query("CREATE TRIGGER reject_photo BEFORE UPDATE OF photo_path ON profile BEGIN SELECT RAISE(ABORT, 'rejected'); END").execute(&pool).await.unwrap();
            assert!(save_photo(&root, &pool, &first).await.is_err());
            assert_eq!(
                load_photo(&root, &pool).await.unwrap().unwrap().data,
                second
            );
            assert_eq!(fs::read_dir(root.join("profile")).unwrap().count(), 1);
            sqlx::query("DROP TRIGGER reject_photo")
                .execute(&pool)
                .await
                .unwrap();
            fs::remove_file(root.join(&photo_path)).unwrap();
            save_photo(&root, &pool, &first).await.unwrap();
            assert_eq!(fs::read_dir(root.join("profile")).unwrap().count(), 1);
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn removes_profile_photo_without_changing_profile_and_preserves_file_on_db_error() {
        tauri::async_runtime::block_on(async {
            let root = std::env::temp_dir().join(format!(
                "profile-photo-remove-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            let profile = complete_profile();
            save(&pool, &profile).await.unwrap();
            delete_photo(&root, &pool).await.unwrap();
            assert!(load_photo(&root, &pool).await.unwrap().is_none());

            let bytes = encoded_image(image::ImageFormat::Png);
            save_photo(&root, &pool, &bytes).await.unwrap();
            assert_eq!(fs::read_dir(root.join("profile")).unwrap().count(), 1);

            sqlx::query("CREATE TRIGGER reject_photo_clear BEFORE UPDATE OF photo_path ON profile BEGIN SELECT RAISE(ABORT, 'rejected'); END")
                .execute(&pool)
                .await
                .unwrap();
            assert!(delete_photo(&root, &pool).await.is_err());
            assert_eq!(load_photo(&root, &pool).await.unwrap().unwrap().data, bytes);
            assert_eq!(fs::read_dir(root.join("profile")).unwrap().count(), 1);

            sqlx::query("DROP TRIGGER reject_photo_clear")
                .execute(&pool)
                .await
                .unwrap();
            delete_photo(&root, &pool).await.unwrap();
            assert!(load_photo(&root, &pool).await.unwrap().is_none());
            assert_eq!(fs::read_dir(root.join("profile")).unwrap().count(), 0);
            let stored_path: Option<String> =
                sqlx::query_scalar("SELECT photo_path FROM profile WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert!(stored_path.is_none());
            assert_eq!(load(&pool).await.unwrap(), profile);
            fs::remove_dir_all(root).unwrap();
        });
    }

    #[test]
    fn resolves_default_tilde_and_absolute_documents_dir_and_rejects_relative() {
        tauri::async_runtime::block_on(async {
            let home = std::env::temp_dir();
            assert_eq!(resolve_documents_dir(&home, "").unwrap(), home.join("Certdex"));
            assert_eq!(resolve_documents_dir(&home, "  ").unwrap(), home.join("Certdex"));
            assert_eq!(resolve_documents_dir(&home, "~").unwrap(), home);
            assert_eq!(
                resolve_documents_dir(&home, "~/MyCertificates").unwrap(),
                home.join("MyCertificates")
            );
            let absolute = home.join("AbsoluteCerts");
            assert_eq!(
                resolve_documents_dir(&home, absolute.to_str().unwrap()).unwrap(),
                absolute
            );
            assert!(resolve_documents_dir(&home, "relative/folder").is_err());

            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            assert_eq!(load_documents_dir(&pool, &home).await.unwrap(), home.join("Certdex"));

            let mut profile = complete_profile();
            profile.documents_dir = "~/CustomCerts".into();
            save(&pool, &profile).await.unwrap();
            assert_eq!(
                load_documents_dir(&pool, &home).await.unwrap(),
                home.join("CustomCerts")
            );
        });
    }

    #[test]
    fn loads_and_saves_profile_from_legacy_database_with_postal_code_column() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            sqlx::query(
                "CREATE TABLE profile (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    name TEXT,
                    email TEXT,
                    phone TEXT,
                    city TEXT,
                    state TEXT,
                    country TEXT,
                    postal_code TEXT,
                    github TEXT,
                    linkedin TEXT,
                    orcid TEXT,
                    website TEXT,
                    professional_summary TEXT,
                    academic_summary TEXT,
                    photo_path TEXT,
                    documents_dir TEXT
                )",
            )
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO profile (id, name, email, phone, city, state, country, postal_code)
                 VALUES (1, 'Legacy User', 'legacy@example.com', '+55 53 99999-0001', 'Pelotas', 'Rio Grande do Sul', 'Brazil', '96010-000')",
            )
            .execute(&pool)
            .await
            .unwrap();

            crate::database::create_tables(&pool).await.unwrap();
            let mut loaded = load(&pool).await.unwrap();
            assert_eq!(loaded.name, "Legacy User");
            assert_eq!(loaded.city, "Pelotas");
            assert_eq!(loaded.country, "Brazil");

            loaded.city = "Rio Grande".into();
            save(&pool, &loaded).await.unwrap();
            assert_eq!(load(&pool).await.unwrap(), loaded);
        });
    }

    #[test]
    fn deserializes_legacy_profile_json_without_optional_cv_fields() {
        tauri::async_runtime::block_on(async {
            let legacy_json = serde_json::json!({
                "name": "Legacy JSON User",
                "email": "legacy@example.com",
                "phone": "555-0100",
                "city": "Pelotas",
                "state": "RS",
                "country": "Brazil",
                "github": "github.com/legacy",
                "linkedin": "",
                "orcid": "",
                "website": "",
                "professional_summary": "Summary",
                "academic_summary": ""
            });
            let profile: Profile = serde_json::from_value(legacy_json).unwrap();
            assert!(profile.documents_dir.is_empty());
            assert!(profile.headline.is_empty());
            assert!(profile.google_scholar.is_empty());
            assert!(profile.additional_info.is_empty());
            assert!(profile.education.is_empty());
            assert!(profile.experience.is_empty());
            assert!(profile.skills.is_empty());
            assert!(profile.languages.is_empty());

            let partial_entries_json = serde_json::json!({
                "name": "Partial Entries User",
                "email": "partial@example.com",
                "phone": "555-0101",
                "city": "Pelotas",
                "state": "RS",
                "country": "Brazil",
                "github": "",
                "linkedin": "",
                "orcid": "",
                "website": "",
                "professional_summary": "",
                "academic_summary": "",
                "education": [{ "degree": "M.Sc.", "institution": "IFSul" }],
                "experience": [{ "role": "Researcher" }],
                "skills": [{ "category": "Backend" }],
                "languages": [{ "language": "Spanish" }]
            });
            let partial: Profile = serde_json::from_value(partial_entries_json).unwrap();
            assert_eq!(partial.education[0].details, "");
            assert_eq!(partial.experience[0].highlights, Vec::<String>::new());
            assert_eq!(partial.skills[0].items, Vec::<String>::new());
            assert_eq!(partial.languages[0].proficiency, "");

            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            crate::database::create_tables(&pool).await.unwrap();
            save(&pool, &profile).await.unwrap();
            assert_eq!(load(&pool).await.unwrap(), profile);
        });
    }

    #[test]
    fn migrates_pre_cv_profile_and_handles_empty_or_malformed_json_lists() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            sqlx::query(
                "CREATE TABLE profile (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    name TEXT,
                    email TEXT,
                    phone TEXT,
                    city TEXT,
                    state TEXT,
                    country TEXT,
                    github TEXT,
                    linkedin TEXT,
                    orcid TEXT,
                    website TEXT,
                    professional_summary TEXT,
                    academic_summary TEXT,
                    photo_path TEXT,
                    documents_dir TEXT
                )",
            )
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO profile (id, name, email, phone, city, state, country, github, professional_summary)
                 VALUES (1, 'Pre CV User', 'pre@example.com', '555-0199', 'Pelotas', 'RS', 'Brazil', 'gh/pre', 'Existing summary')",
            )
            .execute(&pool)
            .await
            .unwrap();

            crate::database::create_tables(&pool).await.unwrap();
            let loaded = load(&pool).await.unwrap();
            assert_eq!(loaded.name, "Pre CV User");
            assert_eq!(loaded.github, "gh/pre");
            assert_eq!(loaded.professional_summary, "Existing summary");
            assert!(loaded.headline.is_empty());
            assert!(loaded.google_scholar.is_empty());
            assert!(loaded.additional_info.is_empty());
            assert!(loaded.education.is_empty());
            assert!(loaded.experience.is_empty());
            assert!(loaded.skills.is_empty());
            assert!(loaded.languages.is_empty());

            sqlx::query(
                "UPDATE profile SET education = '', experience = '   ', skills = '{not-json', languages = 'null' WHERE id = 1",
            )
            .execute(&pool)
            .await
            .unwrap();
            let fallback = load(&pool).await.unwrap();
            assert!(fallback.education.is_empty());
            assert!(fallback.experience.is_empty());
            assert!(fallback.skills.is_empty());
            assert!(fallback.languages.is_empty());

            let mut updated = loaded;
            updated.headline = "Research Engineer".into();
            updated.google_scholar = "scholar.example.com/pre".into();
            updated.additional_info = "Volunteer mentor".into();
            updated.education = vec![EducationEntry {
                degree_level: "bachelor".into(),
                degree: "B.S. in Systems Analysis".into(),
                institution: "IFSul".into(),
                location: "Pelotas, RS".into(),
                period: "2022 -- 2026".into(),
                details: "Advisor: Prof. Ada".into(),
                ..EducationEntry::default()
            }];
            updated.experience = vec![ExperienceEntry {
                role: "Research Assistant".into(),
                organization: "IFSul Lab".into(),
                period: "2024 -- 2026".into(),
                highlights: vec!["Built Rust PDF indexer".into()],
                ..ExperienceEntry::default()
            }];
            updated.skills = vec![SkillGroup {
                category: "Tools".into(),
                items: vec!["Rust".into(), "SQLite".into()],
            }];
            updated.languages = vec![LanguageEntry {
                language: "en".into(),
                comprehension: "fluent".into(),
                speaking: "fluent".into(),
                reading: "fluent".into(),
                writing: "fluent".into(),
                ..LanguageEntry::default()
            }];

            save(&pool, &updated).await.unwrap();
            assert_eq!(load(&pool).await.unwrap(), updated);
        });
    }

    #[test]
    fn migrates_existing_cv_columns_without_loss_and_persists_cv_translations() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            sqlx::query(
                "CREATE TABLE profile (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    name TEXT,
                    email TEXT,
                    phone TEXT,
                    city TEXT,
                    state TEXT,
                    country TEXT,
                    github TEXT,
                    linkedin TEXT,
                    orcid TEXT,
                    website TEXT,
                    professional_summary TEXT,
                    academic_summary TEXT,
                    photo_path TEXT,
                    documents_dir TEXT,
                    headline TEXT,
                    google_scholar TEXT,
                    additional_info TEXT,
                    education TEXT,
                    experience TEXT,
                    skills TEXT,
                    languages TEXT
                )",
            )
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO profile (
                    id, name, email, phone, city, state, country,
                    headline, professional_summary, academic_summary, additional_info,
                    education, experience, skills, languages
                ) VALUES (
                    1, 'Ada', 'ada@example.com', '555-0100', 'Pelotas', 'RS', 'Brazil',
                    'Engenheira de Software', 'Resumo profissional', 'Resumo acadêmico', 'Info extra',
                    '[{\"degree\":\"ADS\",\"institution\":\"IFSul\",\"location\":\"Pelotas\",\"period\":\"2022\",\"details\":\"TCC\"}]',
                    '[{\"role\":\"Dev\",\"organization\":\"Lab\",\"period\":\"2024\",\"highlights\":[\"Sistema local\"]}]',
                    '[{\"category\":\"Linguagens\",\"items\":[\"Rust\"]}]',
                    '[{\"language\":\"Português\",\"proficiency\":\"Nativo\"}]'
                )",
            )
            .execute(&pool)
            .await
            .unwrap();

            crate::database::create_tables(&pool).await.unwrap();
            let mut loaded = load(&pool).await.unwrap();
            assert_eq!(loaded.headline, "Engenheira de Software");
            assert_eq!(loaded.professional_summary, "Resumo profissional");
            assert_eq!(loaded.academic_summary, "Resumo acadêmico");
            assert_eq!(loaded.additional_info, "Info extra");
            assert_eq!(loaded.education.len(), 1);
            assert_eq!(loaded.experience.len(), 1);
            assert_eq!(loaded.skills.len(), 1);
            assert_eq!(loaded.languages.len(), 1);
            assert_eq!(loaded.cv_translations, CvTranslations::default());

            sqlx::query("UPDATE profile SET cv_translations = '{invalid-json' WHERE id = 1")
                .execute(&pool)
                .await
                .unwrap();
            assert_eq!(load(&pool).await.unwrap().cv_translations, CvTranslations::default());

            loaded.education = Vec::new();
            loaded.experience = Vec::new();
            loaded.skills = Vec::new();
            loaded.languages = Vec::new();
            loaded.cv_translations = CvTranslations {
                pt_br: CvContent {
                    headline: "Engenheira de Software".into(),
                    professional_summary: "Resumo em português".into(),
                    academic_summary: String::new(),
                    additional_info: String::new(),
                    education: vec![EducationEntry {
                        degree_level: "technologist".into(),
                        degree: "Tecnólogo em ADS".into(),
                        institution: "IFSul".into(),
                        location: "Pelotas".into(),
                        start_date: "2022".into(),
                        end_date: "2026".into(),
                        ..EducationEntry::default()
                    }],
                    experience: Vec::new(),
                    skills: Vec::new(),
                    languages: Vec::new(),
                },
                en: CvContent {
                    headline: "Software Engineer".into(),
                    professional_summary: "English summary".into(),
                    academic_summary: "Academic summary".into(),
                    additional_info: "Open source".into(),
                    education: Vec::new(),
                    experience: vec![ExperienceEntry {
                        role: "Researcher".into(),
                        organization: "IFSul".into(),
                        start_date: "2024".into(),
                        is_current: true,
                        highlights: vec!["Built search".into()],
                        ..ExperienceEntry::default()
                    }],
                    skills: vec![SkillGroup {
                        category: "Backend".into(),
                        items: vec!["Rust".into()],
                    }],
                    languages: vec![LanguageEntry {
                        language: "en".into(),
                        comprehension: "fluent".into(),
                        speaking: "fluent".into(),
                        reading: "fluent".into(),
                        writing: "fluent".into(),
                        ..LanguageEntry::default()
                    }],
                },
                es_uy: CvContent {
                    headline: "Ingeniera de Software".into(),
                    ..CvContent::default()
                },
            };

            save(&pool, &loaded).await.unwrap();
            let reloaded = load(&pool).await.unwrap();
            assert_eq!(reloaded, loaded);
            assert_eq!(reloaded.cv_translations.pt_br.headline, "Engenheira de Software");
            assert_eq!(reloaded.cv_translations.en.headline, "Software Engineer");
            assert_eq!(reloaded.cv_translations.es_uy.headline, "Ingeniera de Software");
        });
    }
}
