use crate::document::{DocumentListItem, load_documents, open_file_in_os};
use crate::profile::{
    CvContent, EducationEntry, ExperienceEntry, LanguageEntry, Profile, SkillGroup,
    load as load_profile, load_documents_dir,
};
use sqlx::SqlitePool;
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicU64, Ordering},
};
use tauri::{Manager, State};

const ACADEMIC_PREAMBLE: &str = include_str!("../../cv/academic/preamble.tex");
const ACADEMIC_SECTIONS: &str = include_str!("../../cv/academic/sections.tex");
const PROFESSIONAL_PREAMBLE: &str = include_str!("../../cv/professional/preamble.tex");
const PROFESSIONAL_SECTIONS: &str = include_str!("../../cv/professional/sections.tex");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CvTemplate {
    Academic,
    Professional,
}

impl CvTemplate {
    fn parse(value: &str) -> Result<Self, String> {
        match value.trim() {
            "academic" => Ok(Self::Academic),
            "professional" => Ok(Self::Professional),
            _ => Err("cv.invalid_template".into()),
        }
    }

    fn slug(self) -> &'static str {
        match self {
            Self::Academic => "academic",
            Self::Professional => "professional",
        }
    }

    fn assets(self) -> (&'static str, &'static str) {
        match self {
            Self::Academic => (ACADEMIC_PREAMBLE, ACADEMIC_SECTIONS),
            Self::Professional => (PROFESSIONAL_PREAMBLE, PROFESSIONAL_SECTIONS),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CvLocale {
    En,
    PtBr,
    EsUy,
}

impl CvLocale {
    pub(crate) fn parse(value: &str) -> Result<Self, String> {
        match value.trim() {
            "en" => Ok(Self::En),
            "pt-BR" => Ok(Self::PtBr),
            "es-UY" => Ok(Self::EsUy),
            _ => Err("cv.invalid_locale".into()),
        }
    }

    fn code(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::PtBr => "pt-BR",
            Self::EsUy => "es-UY",
        }
    }

    fn babel_name(self) -> &'static str {
        match self {
            Self::En => "english",
            Self::PtBr => "brazilian",
            Self::EsUy => "spanish",
        }
    }

    pub(crate) fn english_name(self) -> &'static str {
        match self {
            Self::En => "English",
            Self::PtBr => "Brazilian Portuguese",
            Self::EsUy => "Uruguayan Spanish",
        }
    }
}

pub(crate) fn resolve_cv_content(profile: &Profile, locale: CvLocale) -> CvContent {
    let localized = profile.cv_translations.for_locale(locale);
    if !localized.is_empty() {
        return localized.clone();
    }
    let primary = profile.primary_cv_content();
    if !primary.is_empty() {
        return primary;
    }
    for candidate in [
        &profile.cv_translations.pt_br,
        &profile.cv_translations.en,
        &profile.cv_translations.es_uy,
    ] {
        if !candidate.is_empty() {
            return candidate.clone();
        }
    }
    CvContent::default()
}

fn escape_latex(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '\\' => escaped.push_str("\\textbackslash{}"),
            '&' => escaped.push_str("\\&"),
            '%' => escaped.push_str("\\%"),
            '$' => escaped.push_str("\\$"),
            '#' => escaped.push_str("\\#"),
            '_' => escaped.push_str("\\_"),
            '{' => escaped.push_str("\\{"),
            '}' => escaped.push_str("\\}"),
            '~' => escaped.push_str("\\textasciitilde{}"),
            '^' => escaped.push_str("\\textasciicircum{}"),
            _ => escaped.push(ch),
        }
    }
    escaped
}

fn escape_latex_url(url: &str) -> String {
    let mut escaped = String::with_capacity(url.len());
    for ch in url.trim().chars() {
        match ch {
            '\\' => escaped.push_str("\\%5C"),
            '%' => escaped.push_str("\\%"),
            '#' => escaped.push_str("\\#"),
            '&' => escaped.push_str("\\&"),
            '_' => escaped.push_str("\\_"),
            '~' => escaped.push_str("\\%7E"),
            '^' => escaped.push_str("\\%5E"),
            '{' => escaped.push_str("\\%7B"),
            '}' => escaped.push_str("\\%7D"),
            ch if ch.is_whitespace() => escaped.push_str("\\%20"),
            _ => escaped.push(ch),
        }
    }
    escaped
}

fn collapse_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn inline_text(text: &str) -> String {
    escape_latex(&collapse_whitespace(text))
}

fn escape_paragraphs(text: &str) -> String {
    text.lines()
        .map(inline_text)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn join_non_empty<'a>(parts: impl IntoIterator<Item = &'a str>, separator: &str) -> String {
    parts
        .into_iter()
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(separator)
}

fn join_escaped_bar<'a>(parts: impl IntoIterator<Item = &'a str>) -> String {
    parts
        .into_iter()
        .map(inline_text)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" \\textbar\\ ")
}

fn strip_url_scheme(value: &str) -> &str {
    let lower = value.to_ascii_lowercase();
    if lower.starts_with("https://") {
        &value[8..]
    } else if lower.starts_with("http://") {
        &value[7..]
    } else {
        value
    }
}

fn format_link(label: &str, url: &str) -> String {
    format!(
        "\\resumelink{{{}}}{{{}}}",
        escape_latex(label),
        escape_latex_url(url)
    )
}

fn format_email_link(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(format_link(trimmed, &format!("mailto:{trimmed}")))
}

fn normalize_web_url(raw: &str, prefix: Option<&str>) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("https://") || lower.starts_with("http://") {
        Some(trimmed.to_string())
    } else if let Some(base) = prefix
        && !trimmed.contains('.')
        && !trimmed.contains('/')
    {
        Some(format!("{base}{}", trimmed.trim_start_matches('@')))
    } else {
        Some(format!("https://{trimmed}"))
    }
}

fn format_web_link(raw: &str, prefix: Option<&str>) -> Option<String> {
    let full_url = normalize_web_url(raw, prefix)?;
    let label = strip_url_scheme(&full_url).trim_end_matches('/');
    let visible = if label.is_empty() { &full_url } else { label };
    Some(format_link(visible, &full_url))
}

fn format_orcid_link(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let without_scheme = strip_url_scheme(trimmed);
    let lower = without_scheme.to_ascii_lowercase();
    if let Some(rest) = lower.strip_prefix("orcid.org/") {
        let id = without_scheme[without_scheme.len() - rest.len()..].trim_matches('/');
        if !id.is_empty() {
            return Some(format_link(
                &format!("ORCID {id}"),
                &format!("https://orcid.org/{id}"),
            ));
        }
    }
    if !trimmed.contains("://") && !trimmed.contains('.') {
        let id = trimmed
            .strip_prefix("ORCID ")
            .or_else(|| trimmed.strip_prefix("orcid "))
            .unwrap_or(trimmed)
            .trim();
        if !id.is_empty() {
            return Some(format_link(
                &format!("ORCID {id}"),
                &format!("https://orcid.org/{id}"),
            ));
        }
    }
    format_web_link(trimmed, None)
}

fn render_main_tex(locale: CvLocale) -> String {
    format!(
        "\\documentclass[10pt,a4paper]{{article}}\n\n\\input{{preamble}}\n\n\\begin{{document}}\n\n\\selectlanguage{{{}}}\n\n\\pagestyle{{empty}}\n\n\\input{{content}}\n\n\\end{{document}}\n",
        locale.babel_name()
    )
}

fn push_section(sections: &mut Vec<String>, title_macro: &str, body: String) {
    if !body.trim().is_empty() {
        sections.push(format!("\\resumesection{{\\{title_macro}}}\n\n{body}"));
    }
}

fn render_header(template: CvTemplate, profile: &Profile, headline: &str) -> String {
    let location = join_non_empty(
        [
            profile.city.as_str(),
            profile.state.as_str(),
            profile.country.as_str(),
        ],
        ", ",
    );
    let location_text = (!location.is_empty()).then(|| escape_latex(&location));
    let phone_text = (!profile.phone.trim().is_empty()).then(|| inline_text(&profile.phone));

    let email = format_email_link(&profile.email);
    let website = format_web_link(&profile.website, None);
    let github = format_web_link(&profile.github, Some("https://github.com/"));
    let linkedin = format_web_link(&profile.linkedin, Some("https://linkedin.com/in/"));
    let scholar = format_web_link(&profile.google_scholar, None);
    let orcid = format_orcid_link(&profile.orcid);

    let lines = match template {
        CvTemplate::Academic => [
            vec![email, scholar, orcid],
            vec![location_text, website, github, linkedin],
        ],
        CvTemplate::Professional => [
            vec![email, website, linkedin, github],
            vec![location_text, phone_text],
        ],
    };

    let contact_block = lines
        .into_iter()
        .map(|items| items.into_iter().flatten().collect::<Vec<_>>().join(" \\quad\\textbar\\quad "))
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\\\\[0.15em]\n        ");

    let contacts = if contact_block.is_empty() {
        String::new()
    } else {
        format!("\n        {contact_block}\n    ")
    };

    format!(
        "\\resumeheader\n    {{{}}}\n    {{{}}}\n    {{{}}}",
        inline_text(&profile.name),
        inline_text(headline),
        contacts
    )
}

fn year_prefix(value: &str) -> String {
    value.trim().chars().take(4).collect()
}

fn document_period(document: &DocumentListItem) -> String {
    let start = document
        .start_date
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(year_prefix);
    let end = document
        .end_date
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(year_prefix);
    let issue = document
        .issue_date
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(year_prefix);
    match (start, end, issue) {
        (Some(start), Some(end), _) if start == end => start,
        (Some(start), Some(end), _) => format!("{start} -- {end}"),
        (_, _, Some(issue)) => issue,
        (Some(start), None, None) => start,
        (None, Some(end), None) => end,
        (None, None, None) => String::new(),
    }
}

fn document_sort_date(document: &DocumentListItem) -> &str {
    document
        .end_date
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .or_else(|| {
            document
                .issue_date
                .as_deref()
                .filter(|value| !value.trim().is_empty())
        })
        .or_else(|| {
            document
                .start_date
                .as_deref()
                .filter(|value| !value.trim().is_empty())
        })
        .unwrap_or("")
}

fn sorted_documents_by_types<'a>(
    documents: &'a [DocumentListItem],
    types: &[&str],
) -> Vec<&'a DocumentListItem> {
    let mut selected: Vec<&DocumentListItem> = documents
        .iter()
        .filter(|document| types.contains(&document.r#type.as_str()))
        .collect();
    selected.sort_by(|left, right| {
        document_sort_date(right)
            .cmp(document_sort_date(left))
            .then_with(|| right.id.cmp(&left.id))
    });
    selected
}

fn localized_doc_type(doc_type: &str, locale: CvLocale) -> &'static str {
    let labels = match doc_type {
        "article" => ("Research article", "Artigo científico", "Artículo científico"),
        "proceedings" => (
            "Conference proceedings",
            "Publicação em anais",
            "Actas de congreso",
        ),
        "presentation" => ("Presentation", "Apresentação", "Ponencia"),
        "event" => ("Academic event", "Evento acadêmico", "Evento académico"),
        "monitoring" => (
            "Teaching assistantship",
            "Monitoria acadêmica",
            "Ayudantía académica",
        ),
        "internship" => ("Internship", "Estágio", "Pasantía"),
        "certificate" => ("Certificate", "Certificado", "Certificado"),
        "course" => ("Course", "Curso", "Curso"),
        "award" => ("Award", "Prêmio", "Premio"),
        "project" => ("Project", "Projeto", "Proyecto"),
        _ => ("Document", "Documento", "Documento"),
    };
    match locale {
        CvLocale::En => labels.0,
        CvLocale::PtBr => labels.1,
        CvLocale::EsUy => labels.2,
    }
}

fn untitled_document(locale: CvLocale) -> &'static str {
    match locale {
        CvLocale::En => "Untitled document",
        CvLocale::PtBr => "Documento sem título",
        CvLocale::EsUy => "Documento sin título",
    }
}

fn format_hours(hours: f64) -> String {
    if (hours.fract()).abs() < f64::EPSILON {
        format!("{}h", hours as i64)
    } else {
        format!("{hours:.1}h")
    }
}

fn render_itemize(items: &[String]) -> String {
    if items.is_empty() {
        return String::new();
    }
    let lines = items
        .iter()
        .map(|item| format!("    \\item {item}"))
        .collect::<Vec<_>>()
        .join("\n");
    format!("\n\\begin{{itemize}}\n{lines}\n\\end{{itemize}}")
}

fn render_resume_entry(title: &str, subtitle: &str, period: &str) -> String {
    format!(
        "\\resumeentry\n    {{{title}}}\n    {{{subtitle}}}\n    {{{period}}}"
    )
}

fn format_cv_date(raw: &str, locale: CvLocale) -> String {
    let trimmed = raw.trim();
    if trimmed.len() == 7
        && trimmed.as_bytes()[4] == b'-'
        && trimmed[..4].bytes().all(|byte| byte.is_ascii_digit())
        && let Ok(month) = trimmed[5..7].parse::<usize>()
        && (1..=12).contains(&month)
    {
        let year = &trimmed[..4];
        return match locale {
            CvLocale::En => {
                const MONTHS: [&str; 12] = [
                    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov",
                    "Dec",
                ];
                format!("{} {year}", MONTHS[month - 1])
            }
            CvLocale::PtBr | CvLocale::EsUy => format!("{month:02}/{year}"),
        };
    }
    trimmed.to_string()
}

fn format_cv_period(
    start_date: &str,
    end_date: &str,
    is_current: bool,
    legacy_period: &str,
    locale: CvLocale,
) -> String {
    let start = format_cv_date(start_date, locale);
    let end = if is_current {
        String::new()
    } else {
        format_cv_date(end_date, locale)
    };
    let present = match locale {
        CvLocale::En => "Present",
        CvLocale::PtBr => "Atual",
        CvLocale::EsUy => "Actualidad",
    };
    match (start.is_empty(), end.is_empty(), is_current) {
        (false, _, true) => format!("{start} -- {present}"),
        (false, false, false) if start == end => start,
        (false, false, false) => format!("{start} -- {end}"),
        (false, true, false) => start,
        (true, _, true) => present.to_string(),
        (true, false, false) => end,
        (true, true, false) => collapse_whitespace(legacy_period),
    }
}

fn localized_degree_level(level: &str, locale: CvLocale) -> Option<(&'static str, bool)> {
    let (en, pt, es, with_connector) = match level.trim() {
        "high_school" => ("High School", "Ensino Médio", "Bachillerato", false),
        "technical" => ("Technical Degree", "Ensino Técnico", "Tecnicatura", true),
        "technologist" => (
            "Associate Degree (Technologist)",
            "Tecnólogo",
            "Tecnólogo",
            true,
        ),
        "bachelor" => ("Bachelor's Degree", "Graduação", "Grado Universitario", true),
        "licentiate" => ("Licentiate Degree", "Licenciatura", "Licenciatura", true),
        "specialization" => (
            "Postgraduate Specialization",
            "Especialização",
            "Especialización",
            true,
        ),
        "mba" => ("MBA", "MBA", "MBA", true),
        "masters" => ("Master's Degree", "Mestrado", "Maestría", true),
        "doctorate" => ("Ph.D.", "Doutorado", "Doctorado", true),
        "postdoc" => ("Postdoctoral", "Pós-doutorado", "Posdoctorado", true),
        _ => return None,
    };
    let label = match locale {
        CvLocale::En => en,
        CvLocale::PtBr => pt,
        CvLocale::EsUy => es,
    };
    Some((label, with_connector))
}

fn format_education_degree(entry: &EducationEntry, locale: CvLocale) -> String {
    let course = collapse_whitespace(&entry.degree);
    match (
        localized_degree_level(&entry.degree_level, locale),
        course.is_empty(),
    ) {
        (Some((level, true)), false) => {
            let connector = match locale {
                CvLocale::En => "in",
                CvLocale::PtBr => "em",
                CvLocale::EsUy => "en",
            };
            format!("{level} {connector} {course}")
        }
        (Some((level, false)), false) => format!("{level} — {course}"),
        (Some((level, _)), true) => level.to_string(),
        (None, false) => course,
        (None, true) => String::new(),
    }
}

fn render_education(
    template: CvTemplate,
    education: &[EducationEntry],
    locale: CvLocale,
) -> String {
    education
        .iter()
        .filter_map(|entry| {
            let degree = format_education_degree(entry, locale);
            let institution = collapse_whitespace(&entry.institution);
            let location = collapse_whitespace(&entry.location);
            let period = format_cv_period(
                &entry.start_date,
                &entry.end_date,
                entry.is_current,
                &entry.period,
                locale,
            );
            let details = collapse_whitespace(&entry.details);
            if degree.is_empty()
                && institution.is_empty()
                && location.is_empty()
                && period.is_empty()
                && details.is_empty()
            {
                return None;
            }
            let title = if !degree.is_empty() {
                &degree
            } else if !institution.is_empty() {
                &institution
            } else {
                &details
            };
            let subtitle_institution = if degree.is_empty() {
                ""
            } else {
                institution.as_str()
            };
            let (subtitle, right) = match template {
                CvTemplate::Academic => (
                    join_non_empty([subtitle_institution, location.as_str()], ", "),
                    period.clone(),
                ),
                CvTemplate::Professional if period.is_empty() => {
                    (subtitle_institution.to_string(), location.clone())
                }
                CvTemplate::Professional => (
                    join_non_empty([subtitle_institution, location.as_str()], ", "),
                    period.clone(),
                ),
            };
            let mut block = render_resume_entry(
                &escape_latex(title),
                &escape_latex(&subtitle),
                &escape_latex(&right),
            );
            if !details.is_empty() && title != details.as_str() {
                block.push_str(&format!("\n\\textit{{{}}}", escape_latex(&details)));
            }
            Some(block)
        })
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn render_experience(
    experience: &[ExperienceEntry],
    extra_docs: &[&DocumentListItem],
    locale: CvLocale,
) -> String {
    let mut blocks: Vec<String> = experience
        .iter()
        .filter_map(|entry| {
            let role = collapse_whitespace(&entry.role);
            let organization = collapse_whitespace(&entry.organization);
            let period = format_cv_period(
                &entry.start_date,
                &entry.end_date,
                entry.is_current,
                &entry.period,
                locale,
            );
            let highlights: Vec<String> = entry
                .highlights
                .iter()
                .map(|item| inline_text(item))
                .filter(|item| !item.is_empty())
                .collect();
            if role.is_empty()
                && organization.is_empty()
                && period.is_empty()
                && highlights.is_empty()
            {
                return None;
            }
            let title = if !role.is_empty() { &role } else { &organization };
            let subtitle = if !role.is_empty() {
                organization.as_str()
            } else {
                ""
            };
            let mut block = render_resume_entry(
                &escape_latex(title),
                &escape_latex(subtitle),
                &escape_latex(&period),
            );
            block.push_str(&render_itemize(&highlights));
            Some(block)
        })
        .collect();

    for document in extra_docs {
        let title_raw = document
            .title
            .as_deref()
            .map(collapse_whitespace)
            .filter(|value| !value.is_empty());
        let role_raw = document
            .role
            .as_deref()
            .map(collapse_whitespace)
            .filter(|value| !value.is_empty());
        let heading = role_raw
            .as_deref()
            .or(title_raw.as_deref())
            .unwrap_or_else(|| localized_doc_type(&document.r#type, locale));
        let org_event = join_non_empty(
            [
                document.organization.as_deref().unwrap_or(""),
                document.event.as_deref().unwrap_or(""),
            ],
            " --- ",
        );
        let subtitle = if org_event.is_empty() {
            localized_doc_type(&document.r#type, locale).to_string()
        } else {
            org_event
        };
        let period = document_period(document);
        let mut block = render_resume_entry(
            &escape_latex(heading),
            &escape_latex(&collapse_whitespace(&subtitle)),
            &escape_latex(&period),
        );
        if let (Some(role), Some(title)) = (role_raw, title_raw)
            && !role.eq_ignore_ascii_case(&title)
        {
            block.push_str(&render_itemize(&[escape_latex(&title)]));
        }
        blocks.push(block);
    }

    blocks.join("\n\n")
}

fn render_projects(documents: &[&DocumentListItem], locale: CvLocale) -> String {
    documents
        .iter()
        .map(|document| {
            let title = document
                .title
                .as_deref()
                .map(collapse_whitespace)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| untitled_document(locale).to_string());
            let tags = document
                .tags
                .iter()
                .map(|tag| collapse_whitespace(tag))
                .filter(|tag| !tag.is_empty())
                .collect::<Vec<_>>()
                .join(", ");
            let period = document_period(document);
            let url = document
                .validation_url
                .as_deref()
                .and_then(|raw| normalize_web_url(raw, None));
            let mut block = if let Some(full_url) = url {
                let subtitle = join_escaped_bar([
                    tags.as_str(),
                    document.organization.as_deref().unwrap_or(""),
                    document.event.as_deref().unwrap_or(""),
                    period.as_str(),
                ]);
                format!(
                    "\\resumeproject\n    {{{}}}\n    {{{}}}\n    {{{}}}",
                    escape_latex(&title),
                    subtitle,
                    escape_latex_url(&full_url)
                )
            } else {
                let subtitle = join_escaped_bar([
                    document.organization.as_deref().unwrap_or(""),
                    document.event.as_deref().unwrap_or(""),
                    tags.as_str(),
                ]);
                render_resume_entry(
                    &escape_latex(&title),
                    &subtitle,
                    &escape_latex(&period),
                )
            };
            if let Some(role) = document
                .role
                .as_deref()
                .map(inline_text)
                .filter(|value| !value.is_empty())
            {
                block.push_str(&render_itemize(&[role]));
            }
            block
        })
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn render_academic_output(documents: &[&DocumentListItem], locale: CvLocale) -> String {
    documents
        .iter()
        .map(|document| {
            let title = document
                .title
                .as_deref()
                .map(collapse_whitespace)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| untitled_document(locale).to_string());
            let authors = document
                .people
                .iter()
                .map(|person| collapse_whitespace(&person.name))
                .filter(|name| !name.is_empty())
                .collect::<Vec<_>>()
                .join("; ");
            let heading = if authors.is_empty() {
                escape_latex(&title)
            } else if authors.ends_with('.') {
                format!("{} ``{}''", escape_latex(&authors), escape_latex(&title))
            } else {
                format!("{}. ``{}''", escape_latex(&authors), escape_latex(&title))
            };
            let venue = join_non_empty(
                [
                    document.event.as_deref().unwrap_or(""),
                    document.organization.as_deref().unwrap_or(""),
                ],
                " --- ",
            );
            let kind = localized_doc_type(&document.r#type, locale);
            let subtitle = join_non_empty([venue.as_str(), kind], " --- ");
            let period = document_period(document);
            render_resume_entry(
                &heading,
                &escape_latex(&collapse_whitespace(&subtitle)),
                &escape_latex(&period),
            )
        })
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn render_awards(documents: &[&DocumentListItem], locale: CvLocale) -> String {
    documents
        .iter()
        .map(|document| {
            let title = document
                .title
                .as_deref()
                .map(collapse_whitespace)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| untitled_document(locale).to_string());
            let subtitle = join_non_empty(
                [
                    document.organization.as_deref().unwrap_or(""),
                    document.event.as_deref().unwrap_or(""),
                    document.role.as_deref().unwrap_or(""),
                ],
                " --- ",
            );
            let period = document_period(document);
            render_resume_entry(
                &escape_latex(&title),
                &escape_latex(&collapse_whitespace(&subtitle)),
                &escape_latex(&period),
            )
        })
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn render_certifications(documents: &[&DocumentListItem], locale: CvLocale) -> String {
    documents
        .iter()
        .map(|document| {
            let title = document
                .title
                .as_deref()
                .map(collapse_whitespace)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| untitled_document(locale).to_string());
            let hours = document
                .workload_hours
                .filter(|value| *value > 0.0)
                .map(format_hours)
                .unwrap_or_default();
            let details = join_non_empty(
                [
                    document.organization.as_deref().unwrap_or(""),
                    document.event.as_deref().unwrap_or(""),
                    hours.as_str(),
                ],
                " --- ",
            );
            let subtitle = if details.is_empty() {
                localized_doc_type(&document.r#type, locale).to_string()
            } else {
                details
            };
            let period = document_period(document);
            render_resume_entry(
                &escape_latex(&title),
                &escape_latex(&collapse_whitespace(&subtitle)),
                &escape_latex(&period),
            )
        })
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn render_skills(skills: &[SkillGroup]) -> String {
    skills
        .iter()
        .filter_map(|group| {
            let category = collapse_whitespace(&group.category);
            let items: Vec<String> = group
                .items
                .iter()
                .map(|item| inline_text(item))
                .filter(|item| !item.is_empty())
                .collect();
            if category.is_empty() && items.is_empty() {
                return None;
            }
            let joined_items = items.join(", ");
            if !category.is_empty() && !joined_items.is_empty() {
                Some(format!("\\textbf{{{}:}} {}", escape_latex(&category), joined_items))
            } else if !joined_items.is_empty() {
                Some(joined_items)
            } else {
                Some(format!("\\textbf{{{}}}", escape_latex(&category)))
            }
        })
        .collect::<Vec<_>>()
        .join(" \\\\\n")
}

fn localized_language_name(code: &str, custom: &str, locale: CvLocale) -> String {
    let label = match code.trim() {
        "pt" => ("Portuguese", "Português", "Portugués"),
        "en" => ("English", "Inglês", "Inglés"),
        "es" => ("Spanish", "Espanhol", "Español"),
        "fr" => ("French", "Francês", "Francés"),
        "de" => ("German", "Alemão", "Alemán"),
        "it" => ("Italian", "Italiano", "Italiano"),
        "zh" => ("Mandarin", "Mandarim", "Mandarín"),
        "ja" => ("Japanese", "Japonês", "Japonés"),
        "ko" => ("Korean", "Coreano", "Coreano"),
        "ru" => ("Russian", "Russo", "Ruso"),
        "ar" => ("Arabic", "Árabe", "Árabe"),
        "other" => return collapse_whitespace(custom),
        _ => {
            let custom_trimmed = collapse_whitespace(custom);
            return if custom_trimmed.is_empty() {
                collapse_whitespace(code)
            } else {
                custom_trimmed
            };
        }
    };
    match locale {
        CvLocale::En => label.0,
        CvLocale::PtBr => label.1,
        CvLocale::EsUy => label.2,
    }
    .to_string()
}

fn localized_proficiency_word(level: &str, locale: CvLocale) -> Option<&'static str> {
    let labels = match level.trim() {
        "poor" => ("Poor", "Pouco", "Poco"),
        "fair" => ("Fair", "Razoavelmente", "Razonablemente"),
        "well" => ("Well", "Bem", "Bien"),
        "fluent" => ("Fluent", "Fluentemente", "Fluidamente"),
        _ => return None,
    };
    Some(match locale {
        CvLocale::En => labels.0,
        CvLocale::PtBr => labels.1,
        CvLocale::EsUy => labels.2,
    })
}

fn format_language_proficiency(entry: &LanguageEntry, locale: CvLocale) -> String {
    if entry.is_native {
        return match locale {
            CvLocale::En => "Native",
            CvLocale::PtBr => "Nativo",
            CvLocale::EsUy => "Nativo",
        }
        .to_string();
    }
    let skills = [
        (
            match locale {
                CvLocale::En => "Understands",
                CvLocale::PtBr => "Compreende",
                CvLocale::EsUy => "Comprende",
            },
            &entry.comprehension,
        ),
        (
            match locale {
                CvLocale::En => "Speaks",
                CvLocale::PtBr => "Fala",
                CvLocale::EsUy => "Habla",
            },
            &entry.speaking,
        ),
        (
            match locale {
                CvLocale::En => "Reads",
                CvLocale::PtBr => "Lê",
                CvLocale::EsUy => "Lee",
            },
            &entry.reading,
        ),
        (
            match locale {
                CvLocale::En => "Writes",
                CvLocale::PtBr => "Escreve",
                CvLocale::EsUy => "Escribe",
            },
            &entry.writing,
        ),
    ];
    let formatted: Vec<String> = skills
        .into_iter()
        .filter_map(|(verb, value)| {
            localized_proficiency_word(value, locale).map(|word| format!("{verb} {word}"))
        })
        .collect();
    if !formatted.is_empty() {
        return formatted.join(", ");
    }
    collapse_whitespace(&entry.proficiency)
}

fn render_languages(languages: &[LanguageEntry], locale: CvLocale) -> String {
    languages
        .iter()
        .filter_map(|entry| {
            let language = localized_language_name(&entry.language, &entry.custom_language, locale);
            let proficiency = format_language_proficiency(entry, locale);
            if language.is_empty() && proficiency.is_empty() {
                return None;
            }
            if !language.is_empty() && !proficiency.is_empty() {
                Some(format!(
                    "\\textbf{{{}:}} {}",
                    escape_latex(&language),
                    escape_latex(&proficiency)
                ))
            } else if !language.is_empty() {
                Some(format!("\\textbf{{{}}}", escape_latex(&language)))
            } else {
                Some(escape_latex(&proficiency))
            }
        })
        .collect::<Vec<_>>()
        .join(" \\\\\n")
}

fn render_content_tex(
    template: CvTemplate,
    locale: CvLocale,
    profile: &Profile,
    documents: &[DocumentListItem],
) -> String {
    let content = resolve_cv_content(profile, locale);
    let mut parts = vec![render_header(template, profile, &content.headline)];
    let projects = sorted_documents_by_types(documents, &["project"]);
    let awards = sorted_documents_by_types(documents, &["award"]);

    match template {
        CvTemplate::Academic => {
            push_section(
                &mut parts,
                "academicprofiletitle",
                escape_paragraphs(&content.academic_summary),
            );
            push_section(
                &mut parts,
                "academiceducationtitle",
                render_education(template, &content.education, locale),
            );
            let monitoring = sorted_documents_by_types(documents, &["monitoring"]);
            push_section(
                &mut parts,
                "researchexperiencetitle",
                render_experience(&content.experience, &monitoring, locale),
            );
            push_section(
                &mut parts,
                "researchprojectstitle",
                render_projects(&projects, locale),
            );
            let outputs = sorted_documents_by_types(
                documents,
                &["article", "proceedings", "presentation", "event"],
            );
            push_section(
                &mut parts,
                "academicoutputtitle",
                render_academic_output(&outputs, locale),
            );
            push_section(
                &mut parts,
                "scholarshipsawardstitle",
                render_awards(&awards, locale),
            );
            push_section(&mut parts, "researchskillstitle", render_skills(&content.skills));
            push_section(
                &mut parts,
                "languagestitle",
                render_languages(&content.languages, locale),
            );
        }
        CvTemplate::Professional => {
            push_section(
                &mut parts,
                "summarytitle",
                escape_paragraphs(&content.professional_summary),
            );
            push_section(
                &mut parts,
                "educationtitle",
                render_education(template, &content.education, locale),
            );
            let internships = sorted_documents_by_types(documents, &["internship"]);
            push_section(
                &mut parts,
                "experiencetitle",
                render_experience(&content.experience, &internships, locale),
            );
            push_section(
                &mut parts,
                "projectstitle",
                render_projects(&projects, locale),
            );
            push_section(&mut parts, "skillstitle", render_skills(&content.skills));
            let certifications =
                sorted_documents_by_types(documents, &["certificate", "course"]);
            push_section(
                &mut parts,
                "certificationstitle",
                render_certifications(&certifications, locale),
            );
            let mut additional_blocks = Vec::new();
            let info = escape_paragraphs(&content.additional_info);
            if !info.is_empty() {
                additional_blocks.push(info);
            }
            let award_entries = render_awards(&awards, locale);
            if !award_entries.is_empty() {
                additional_blocks.push(award_entries);
            }
            push_section(
                &mut parts,
                "additionalinfotitle",
                additional_blocks.join("\n\n"),
            );
            push_section(
                &mut parts,
                "languagestitle",
                render_languages(&content.languages, locale),
            );
        }
    }

    format!("{}\n", parts.join("\n\n"))
}

fn create_temp_directory() -> Result<PathBuf, String> {
    static NEXT_DIRECTORY: AtomicU64 = AtomicU64::new(0);
    loop {
        let candidate = std::env::temp_dir().join(format!(
            "certdex-cv-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|_| "cv.save_failed".to_string())?
                .as_nanos(),
            NEXT_DIRECTORY.fetch_add(1, Ordering::Relaxed)
        ));
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        match builder.create(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("cv.save_failed".into()),
        }
    }
}

fn compile_and_save_cv(
    documents_dir: &Path,
    template: CvTemplate,
    locale: CvLocale,
    profile: &Profile,
    documents: &[DocumentListItem],
    latex_program: &Path,
) -> Result<PathBuf, String> {
    let temp_dir = create_temp_directory()?;
    let (preamble, sections) = template.assets();
    let main_tex = render_main_tex(locale);
    let content_tex = render_content_tex(template, locale, profile, documents);

    let compile_result = (|| -> Result<Vec<u8>, String> {
        fs::write(temp_dir.join("preamble.tex"), preamble)
            .map_err(|_| "cv.save_failed".to_string())?;
        fs::write(temp_dir.join("sections.tex"), sections)
            .map_err(|_| "cv.save_failed".to_string())?;
        fs::write(temp_dir.join("main.tex"), main_tex)
            .map_err(|_| "cv.save_failed".to_string())?;
        fs::write(temp_dir.join("content.tex"), content_tex)
            .map_err(|_| "cv.save_failed".to_string())?;

        let output = Command::new(latex_program)
            .current_dir(&temp_dir)
            .args(["-interaction=nonstopmode", "-halt-on-error", "main.tex"])
            .output()
            .map_err(|error| {
                if error.kind() == ErrorKind::NotFound {
                    "cv.latex_unavailable".to_string()
                } else {
                    "cv.compile_failed".to_string()
                }
            })?;

        if !output.status.success() {
            return Err("cv.compile_failed".into());
        }

        fs::read(temp_dir.join("main.pdf")).map_err(|_| "cv.compile_failed".to_string())
    })();

    let _ = fs::remove_dir_all(&temp_dir);
    let pdf_bytes = compile_result?;

    let output_dir = documents_dir.join("cv");
    fs::create_dir_all(&output_dir).map_err(|_| "cv.save_failed".to_string())?;
    let output_path = output_dir.join(format!("cv-{}-{}.pdf", template.slug(), locale.code()));
    fs::write(&output_path, pdf_bytes).map_err(|_| "cv.save_failed".to_string())?;
    Ok(output_path)
}

#[tauri::command]
pub(crate) async fn generate_cv_pdf(
    app: tauri::AppHandle,
    pool: State<'_, SqlitePool>,
    template: String,
    locale: String,
) -> Result<String, String> {
    let template = CvTemplate::parse(&template)?;
    let locale = CvLocale::parse(&locale)?;
    let home = app
        .path()
        .home_dir()
        .map_err(|_| "app.directory_unavailable".to_string())?;
    let documents_dir = load_documents_dir(&pool, &home).await?;
    let profile = load_profile(&pool)
        .await
        .map_err(|_| "database.error".to_string())?;
    let documents = load_documents(&pool)
        .await
        .map_err(|_| "database.error".to_string())?;

    let path = tauri::async_runtime::spawn_blocking(move || {
        compile_and_save_cv(
            &documents_dir,
            template,
            locale,
            &profile,
            &documents,
            Path::new("pdflatex"),
        )
    })
    .await
    .map_err(|_| "cv.compile_failed".to_string())??;

    open_file_in_os(&path)?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::PersonInput;
    use crate::profile::{
        CvTranslations, EducationEntry, ExperienceEntry, LanguageEntry, SkillGroup,
    };

    fn sample_profile() -> Profile {
        Profile {
            name: "Ada Lovelace & Co.".into(),
            email: "ada@example.com".into(),
            phone: "+55 53 99999-0000".into(),
            city: "Pelotas".into(),
            state: "RS".into(),
            country: "Brazil".into(),
            github: "ada-dev".into(),
            linkedin: "https://linkedin.com/in/ada-lovelace".into(),
            orcid: "0000-0001-2345-6789".into(),
            website: "ada.example.com".into(),
            professional_summary: "Systems engineer focused on compilers & security (100% tested)."
                .into(),
            academic_summary: "Researcher in formal verification #1 with C++ & Rust.".into(),
            documents_dir: "~/Certdex".into(),
            headline: "Software Engineer | Researcher & Author".into(),
            google_scholar: "scholar.example.com/ada".into(),
            additional_info: "Open source maintainer for tools_v2 ~ ^1.0.".into(),
            education: vec![EducationEntry {
                degree: "B.S. in Systems Analysis & Dev".into(),
                institution: "IFSul".into(),
                location: "Pelotas, RS".into(),
                period: "2022 -- 2026".into(),
                details: "Thesis: \"100% Verified\" | Advisor: Prof. Babbage".into(),
                ..EducationEntry::default()
            }],
            experience: vec![ExperienceEntry {
                role: "Lead Researcher".into(),
                organization: "Computing Lab #1".into(),
                period: "2024 -- Present".into(),
                highlights: vec![
                    "Reduced build cost by 40% using $0 budget.".into(),
                    "Built parser for {key_value} ~ ^2.".into(),
                ],
                ..ExperienceEntry::default()
            }],
            skills: vec![
                SkillGroup {
                    category: "Languages & Tools".into(),
                    items: vec!["Rust".into(), "C_sharp".into(), "LaTeX".into()],
                },
                SkillGroup {
                    category: "Research".into(),
                    items: vec!["Formal methods".into()],
                },
            ],
            languages: vec![
                LanguageEntry {
                    language: "Portuguese".into(),
                    proficiency: "Native".into(),
                    ..LanguageEntry::default()
                },
                LanguageEntry {
                    language: "English".into(),
                    proficiency: "Fluent".into(),
                    ..LanguageEntry::default()
                },
            ],
            cv_translations: CvTranslations::default(),
        }
    }

    fn base_document(id: i64, doc_type: &str, title: &str) -> DocumentListItem {
        DocumentListItem {
            id,
            title: Some(title.into()),
            r#type: doc_type.into(),
            issue_date: None,
            workload_hours: None,
            role: None,
            start_date: None,
            end_date: None,
            city: None,
            country: None,
            validation_code: None,
            validation_url: None,
            organization: None,
            event: None,
            people: Vec::new(),
            tags: Vec::new(),
        }
    }

    fn sample_documents() -> Vec<DocumentListItem> {
        vec![
            DocumentListItem {
                role: Some("Author".into()),
                organization: Some("ACM".into()),
                event: Some("Journal of Rust".into()),
                issue_date: Some("2025-06-01".into()),
                people: vec![
                    PersonInput {
                        name: "Lovelace, A.".into(),
                        role: "author".into(),
                    },
                    PersonInput {
                        name: "Babbage, C.".into(),
                        role: "coauthor".into(),
                    },
                ],
                ..base_document(1, "article", "100% Safe Memory & Types")
            },
            DocumentListItem {
                organization: Some("IFSul".into()),
                event: Some("Simposio Sul".into()),
                issue_date: Some("2024-11-10".into()),
                ..base_document(2, "proceedings", "Verified Pipelines")
            },
            DocumentListItem {
                role: Some("Speaker".into()),
                event: Some("Tech Conf".into()),
                issue_date: Some("2023-08-20".into()),
                ..base_document(3, "presentation", "Zero-Copy Parsing")
            },
            DocumentListItem {
                role: Some("Participant".into()),
                organization: Some("IFSul".into()),
                event: Some("WFM 2022".into()),
                issue_date: Some("2022-05-12".into()),
                ..base_document(4, "event", "Workshop on Formal Methods")
            },
            DocumentListItem {
                role: Some("Built offline PDF indexer & search".into()),
                organization: Some("IFSul".into()),
                start_date: Some("2025-01-01".into()),
                end_date: Some("2026-01-01".into()),
                validation_url: Some("https://github.com/ada/certdex#v1_0?a=1&b=2%20".into()),
                tags: vec!["Rust".into(), "SQLite".into()],
                ..base_document(5, "project", "Certdex Catalog")
            },
            DocumentListItem {
                organization: Some("Lab #1".into()),
                issue_date: Some("2024-03-01".into()),
                tags: vec!["C++".into()],
                ..base_document(6, "project", "Internal Parser")
            },
            DocumentListItem {
                role: Some("1st Place".into()),
                organization: Some("Computing Society".into()),
                event: Some("Symposium".into()),
                issue_date: Some("2025-09-15".into()),
                ..base_document(7, "award", "Best Paper #1")
            },
            DocumentListItem {
                role: Some("Teaching Assistant".into()),
                organization: Some("IFSul".into()),
                start_date: Some("2023-03-01".into()),
                end_date: Some("2023-12-01".into()),
                workload_hours: Some(120.0),
                ..base_document(8, "monitoring", "Algorithms & Data Structures")
            },
            DocumentListItem {
                role: Some("Systems Intern".into()),
                organization: Some("Acme Corp".into()),
                start_date: Some("2024-02-01".into()),
                end_date: Some("2024-12-01".into()),
                workload_hours: Some(400.0),
                ..base_document(9, "internship", "Compiler Backend Intern")
            },
            DocumentListItem {
                role: Some("Participant".into()),
                organization: Some("Linux Foundation".into()),
                issue_date: Some("2025-04-10".into()),
                workload_hours: Some(40.0),
                ..base_document(10, "certificate", "Rust Systems Security")
            },
            DocumentListItem {
                organization: Some("Overleaf Academy".into()),
                issue_date: Some("2024-07-05".into()),
                workload_hours: Some(12.5),
                ..base_document(11, "course", "Advanced TeX Formatting")
            },
        ]
    }

    #[test]
    fn escapes_all_latex_special_characters() {
        let input = r"a\b & 100% $5 #1 _key {val} ~x ^y";
        assert_eq!(
            escape_latex(input),
            r"a\textbackslash{}b \& 100\% \$5 \#1 \_key \{val\} \textasciitilde{}x \textasciicircum{}y"
        );
        assert_eq!(escape_latex("plain text 123"), "plain text 123");
    }

    #[test]
    fn generates_main_tex_with_only_selected_language_active() {
        for (code, babel) in [
            ("en", "english"),
            ("pt-BR", "brazilian"),
            ("es-UY", "spanish"),
        ] {
            let locale = CvLocale::parse(code).unwrap();
            let main_tex = render_main_tex(locale);
            assert!(main_tex.contains("\\input{preamble}"));
            assert!(main_tex.contains("\\input{content}"));
            assert_eq!(main_tex.matches("\\selectlanguage{").count(), 1);
            assert!(main_tex.contains(&format!("\\selectlanguage{{{babel}}}")));
        }

        assert_eq!(
            CvTemplate::parse("invalid").unwrap_err(),
            "cv.invalid_template"
        );
        assert_eq!(CvLocale::parse("fr-FR").unwrap_err(), "cv.invalid_locale");
    }

    #[test]
    fn generates_academic_content_with_profile_documents_and_escaped_text() {
        let profile = sample_profile();
        let documents = sample_documents();
        let content =
            render_content_tex(CvTemplate::Academic, CvLocale::PtBr, &profile, &documents);

        assert!(content.contains("Ada Lovelace \\& Co."));
        assert!(content.contains("ORCID 0000-0001-2345-6789"));
        assert!(content.contains("https://scholar.example.com/ada"));
        assert!(content.contains("https://github.com/ada-dev"));
        assert!(content.contains("\\resumesection{\\academicprofiletitle}"));
        assert!(content.contains("formal verification \\#1 with C++ \\& Rust."));
        assert!(content.contains("\\resumesection{\\academiceducationtitle}"));
        assert!(content.contains("B.S. in Systems Analysis \\& Dev"));
        assert!(content.contains("\\resumesection{\\researchexperiencetitle}"));
        assert!(content.contains("Computing Lab \\#1"));
        assert!(content.contains("Teaching Assistant"));
        assert!(content.contains("Algorithms \\& Data Structures"));
        assert!(content.contains("\\resumesection{\\researchprojectstitle}"));
        assert!(content.contains("\\resumeproject\n    {Certdex Catalog}"));
        assert!(content.contains("Rust, SQLite \\textbar\\ IFSul \\textbar\\ 2025 -- 2026"));
        assert!(content.contains("https://github.com/ada/certdex\\#v1\\_0?a=1\\&b=2\\%20"));
        assert!(content.contains("\\resumeentry\n    {Internal Parser}"));
        assert!(content.contains("\\resumesection{\\academicoutputtitle}"));
        assert!(content.contains("Lovelace, A.; Babbage, C. ``100\\% Safe Memory \\& Types''"));
        assert!(!content.contains("C.. ``"));
        assert!(content.contains("Artigo científico"));
        assert!(content.contains("Publicação em anais"));
        assert!(!content.contains("Ponencia"));
        assert!(content.contains("\\resumesection{\\scholarshipsawardstitle}"));
        assert!(content.contains("Best Paper \\#1"));
        assert!(content.contains("\\resumesection{\\researchskillstitle}"));
        assert!(content.contains("\\textbf{Languages \\& Tools:} Rust, C\\_sharp, LaTeX \\\\"));
        assert!(content.contains("\\resumesection{\\languagestitle}"));
        assert!(content.contains("\\textbf{Portuguese:} Native"));
        assert!(!content.contains("Rust Systems Security"));
        assert!(!content.contains("Compiler Backend Intern"));
    }

    #[test]
    fn generates_professional_content_with_profile_documents_and_escaped_text() {
        let profile = sample_profile();
        let documents = sample_documents();
        let content =
            render_content_tex(CvTemplate::Professional, CvLocale::EsUy, &profile, &documents);

        assert!(content.contains("\\resumesection{\\summarytitle}"));
        assert!(content.contains("compilers \\& security (100\\% tested)."));
        assert!(content.contains("\\resumesection{\\educationtitle}"));
        assert!(content.contains("\\resumesection{\\experiencetitle}"));
        assert!(content.contains("Systems Intern"));
        assert!(content.contains("Acme Corp"));
        assert!(content.contains("\\resumesection{\\projectstitle}"));
        assert!(content.contains("Certdex Catalog"));
        assert!(content.contains("\\resumesection{\\skillstitle}"));
        assert!(content.contains("\\resumesection{\\certificationstitle}"));
        assert!(content.contains("Rust Systems Security"));
        assert!(content.contains("40h"));
        assert!(content.contains("Advanced TeX Formatting"));
        assert!(content.contains("12.5h"));
        assert!(content.contains("\\resumesection{\\additionalinfotitle}"));
        assert!(content.contains("tools\\_v2 \\textasciitilde{} \\textasciicircum{}1.0."));
        assert!(content.contains("Best Paper \\#1"));
        assert!(content.contains("\\resumesection{\\languagestitle}"));
        assert!(!content.contains("100\\% Safe Memory \\& Types"));
        assert!(!content.contains("Teaching Assistant"));
    }

    #[test]
    fn omits_empty_sections_for_academic_and_professional_templates() {
        let empty_profile = Profile::default();
        for template in [CvTemplate::Academic, CvTemplate::Professional] {
            let content = render_content_tex(template, CvLocale::En, &empty_profile, &[]);
            assert!(content.contains("\\resumeheader"));
            assert!(!content.contains("\\resumesection{"));
            assert!(!content.contains("\\begin{itemize}"));
        }

        let partial = Profile {
            name: "Maria".into(),
            experience: vec![ExperienceEntry {
                role: "Developer".into(),
                organization: "Acme".into(),
                period: "2025".into(),
                highlights: vec!["   ".into(), "".into()],
                ..ExperienceEntry::default()
            }],
            languages: vec![LanguageEntry {
                language: "Spanish".into(),
                proficiency: "Native".into(),
                ..LanguageEntry::default()
            }],
            ..Profile::default()
        };

        let content = render_content_tex(CvTemplate::Professional, CvLocale::En, &partial, &[]);
        assert!(content.contains("\\resumesection{\\experiencetitle}"));
        assert!(content.contains("\\resumesection{\\languagestitle}"));
        assert!(!content.contains("\\resumesection{\\summarytitle}"));
        assert!(!content.contains("\\resumesection{\\educationtitle}"));
        assert!(!content.contains("\\resumesection{\\projectstitle}"));
        assert!(!content.contains("\\resumesection{\\skillstitle}"));
        assert!(!content.contains("\\resumesection{\\certificationstitle}"));
        assert!(!content.contains("\\resumesection{\\additionalinfotitle}"));
        assert!(!content.contains("\\begin{itemize}"));

        let fallback_edu = Profile {
            name: "Maria".into(),
            education: vec![EducationEntry {
                degree: String::new(),
                institution: "IFSul".into(),
                location: "Pelotas".into(),
                period: "2024".into(),
                details: String::new(),
                ..EducationEntry::default()
            }],
            ..Profile::default()
        };
        let same_role_title_doc = DocumentListItem {
            role: Some("Teaching Assistant".into()),
            organization: Some("IFSul".into()),
            start_date: Some("2024-01-01".into()),
            ..base_document(20, "monitoring", "teaching assistant")
        };
        let edge_content = render_content_tex(
            CvTemplate::Academic,
            CvLocale::En,
            &fallback_edu,
            &[same_role_title_doc],
        );
        assert!(edge_content.contains("\\resumeentry\n    {IFSul}\n    {Pelotas}\n    {2024}"));
        assert!(edge_content.contains("\\resumeentry\n    {Teaching Assistant}\n    {IFSul}\n    {2024}"));
        assert!(!edge_content.contains("\\begin{itemize}"));
    }

    #[test]
    fn handles_missing_pdflatex_and_compile_errors_while_cleaning_temp_dir() {
        let temp_prefix = format!("certdex-cv-{}-", std::process::id());
        let count_temp_cv_dirs = || {
            fs::read_dir(std::env::temp_dir())
                .unwrap()
                .filter_map(|entry| entry.ok())
                .filter(|entry| entry.file_name().to_string_lossy().starts_with(&temp_prefix))
                .count()
        };

        let root = std::env::temp_dir().join(format!(
            "certdex-cv-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let profile = sample_profile();
        let documents = sample_documents();

        let missing = compile_and_save_cv(
            &root,
            CvTemplate::Academic,
            CvLocale::En,
            &profile,
            &documents,
            Path::new("/nonexistent/pdflatex-binary"),
        );
        assert_eq!(missing.unwrap_err(), "cv.latex_unavailable");
        assert_eq!(count_temp_cv_dirs(), 0);

        #[cfg(unix)]
        {
            let failed = compile_and_save_cv(
                &root,
                CvTemplate::Professional,
                CvLocale::En,
                &profile,
                &documents,
                Path::new("false"),
            );
            assert_eq!(failed.unwrap_err(), "cv.compile_failed");
            assert_eq!(count_temp_cv_dirs(), 0);
        }

        if Command::new("pdflatex").arg("--version").output().is_ok() {
            for (template, locale) in [
                (CvTemplate::Academic, CvLocale::En),
                (CvTemplate::Academic, CvLocale::PtBr),
                (CvTemplate::Professional, CvLocale::EsUy),
            ] {
                let pdf_path = compile_and_save_cv(
                    &root,
                    template,
                    locale,
                    &profile,
                    &documents,
                    Path::new("pdflatex"),
                )
                .unwrap();
                assert!(pdf_path.starts_with(root.join("cv")));
                let bytes = fs::read(&pdf_path).unwrap();
                assert!(bytes.starts_with(b"%PDF-"));
                assert_eq!(count_temp_cv_dirs(), 0);
            }

            let empty_profile = Profile::default();
            for template in [CvTemplate::Academic, CvTemplate::Professional] {
                let pdf_path = compile_and_save_cv(
                    &root,
                    template,
                    CvLocale::En,
                    &empty_profile,
                    &[],
                    Path::new("pdflatex"),
                )
                .unwrap();
                let bytes = fs::read(&pdf_path).unwrap();
                assert!(bytes.starts_with(b"%PDF-"));
                assert_eq!(count_temp_cv_dirs(), 0);
            }

            fs::remove_dir_all(&root).unwrap();
        }
    }

    #[test]
    fn resolves_locale_specific_cv_content_and_falls_back_when_empty() {
        let mut profile = Profile {
            name: "Ada Lovelace".into(),
            headline: "Primary Headline".into(),
            professional_summary: "Primary professional summary".into(),
            academic_summary: "Primary academic summary".into(),
            additional_info: "Primary additional info".into(),
            education: vec![EducationEntry {
                degree: "Primary Degree".into(),
                institution: "Primary University".into(),
                location: "Pelotas".into(),
                period: "2022".into(),
                details: String::new(),
                ..EducationEntry::default()
            }],
            experience: vec![ExperienceEntry {
                role: "Primary Role".into(),
                organization: "Primary Lab".into(),
                period: "2024".into(),
                highlights: vec!["Primary highlight".into()],
                ..ExperienceEntry::default()
            }],
            skills: vec![SkillGroup {
                category: "Primary Skills".into(),
                items: vec!["Rust".into()],
            }],
            languages: vec![LanguageEntry {
                language: "Portuguese".into(),
                proficiency: "Native".into(),
                ..LanguageEntry::default()
            }],
            cv_translations: CvTranslations {
                pt_br: CvContent {
                    headline: "Engenheira de Software".into(),
                    professional_summary: "Resumo em português".into(),
                    academic_summary: "Pesquisadora em sistemas locais".into(),
                    additional_info: "Mentora de código aberto".into(),
                    education: vec![EducationEntry {
                        degree: "Tecnologia em ADS".into(),
                        institution: "IFSul".into(),
                        location: "Pelotas".into(),
                        period: "2022".into(),
                        details: String::new(),
                        ..EducationEntry::default()
                    }],
                    experience: Vec::new(),
                    skills: Vec::new(),
                    languages: Vec::new(),
                },
                en: CvContent {
                    headline: "  ".into(),
                    professional_summary: String::new(),
                    academic_summary: String::new(),
                    additional_info: String::new(),
                    education: vec![EducationEntry::default()],
                    experience: vec![ExperienceEntry {
                        role: " ".into(),
                        organization: String::new(),
                        period: String::new(),
                        highlights: vec!["   ".into()],
                        ..ExperienceEntry::default()
                    }],
                    skills: Vec::new(),
                    languages: Vec::new(),
                },
                es_uy: CvContent {
                    headline: "Ingeniera de Software".into(),
                    professional_summary: "Resumen en español".into(),
                    ..CvContent::default()
                },
            },
            ..Profile::default()
        };

        let pt_content = render_content_tex(CvTemplate::Academic, CvLocale::PtBr, &profile, &[]);
        assert!(pt_content.contains("Engenheira de Software"));
        assert!(pt_content.contains("Pesquisadora em sistemas locais"));
        assert!(pt_content.contains("Tecnologia em ADS"));
        assert!(!pt_content.contains("Primary Headline"));

        let es_content = render_content_tex(CvTemplate::Professional, CvLocale::EsUy, &profile, &[]);
        assert!(es_content.contains("Ingeniera de Software"));
        assert!(es_content.contains("Resumen en español"));
        assert!(!es_content.contains("Primary professional summary"));

        let en_fallback = render_content_tex(CvTemplate::Professional, CvLocale::En, &profile, &[]);
        assert!(en_fallback.contains("Primary Headline"));
        assert!(en_fallback.contains("Primary professional summary"));
        assert!(en_fallback.contains("Primary Degree"));
        assert!(en_fallback.contains("Primary Role"));

        profile.headline.clear();
        profile.professional_summary.clear();
        profile.academic_summary.clear();
        profile.additional_info.clear();
        profile.education.clear();
        profile.experience.clear();
        profile.skills.clear();
        profile.languages.clear();

        let en_cross_locale_fallback = resolve_cv_content(&profile, CvLocale::En);
        assert_eq!(en_cross_locale_fallback.headline, "Engenheira de Software");
    }

    #[test]
    fn formats_structured_degree_levels_dates_and_lattes_languages_across_locales() {
        let profile = Profile {
            name: "Marcos".into(),
            education: vec![EducationEntry {
                degree_level: "technologist".into(),
                degree: "Análise e Desenvolvimento de Sistemas".into(),
                institution: "IFSul".into(),
                location: "Santana do Livramento".into(),
                start_date: "2024-03".into(),
                is_current: true,
                ..EducationEntry::default()
            }],
            experience: vec![ExperienceEntry {
                role: "Researcher".into(),
                organization: "IFSul".into(),
                start_date: "2025-03".into(),
                end_date: "2025-12".into(),
                highlights: vec!["Built prototype".into()],
                ..ExperienceEntry::default()
            }],
            languages: vec![
                LanguageEntry {
                    language: "pt".into(),
                    is_native: true,
                    ..LanguageEntry::default()
                },
                LanguageEntry {
                    language: "en".into(),
                    comprehension: "well".into(),
                    speaking: "fair".into(),
                    reading: "well".into(),
                    writing: "poor".into(),
                    ..LanguageEntry::default()
                },
                LanguageEntry {
                    language: "other".into(),
                    custom_language: "Guarani".into(),
                    comprehension: "fluent".into(),
                    ..LanguageEntry::default()
                },
            ],
            ..Profile::default()
        };

        let pt = render_content_tex(CvTemplate::Academic, CvLocale::PtBr, &profile, &[]);
        assert!(pt.contains("Tecnólogo em Análise e Desenvolvimento de Sistemas"));
        assert!(pt.contains("03/2024 -- Atual"));
        assert!(pt.contains("03/2025 -- 12/2025"));
        assert!(pt.contains("\\textbf{Português:} Nativo \\\\"));
        assert!(pt.contains("\\textbf{Inglês:} Compreende Bem, Fala Razoavelmente, Lê Bem, Escreve Pouco \\\\"));
        assert!(pt.contains("\\textbf{Guarani:} Compreende Fluentemente"));

        let en = render_content_tex(CvTemplate::Academic, CvLocale::En, &profile, &[]);
        assert!(en.contains("Associate Degree (Technologist) in Análise e Desenvolvimento de Sistemas"));
        assert!(en.contains("Mar 2024 -- Present"));
        assert!(en.contains("Mar 2025 -- Dec 2025"));
        assert!(en.contains("\\textbf{Portuguese:} Native \\\\"));
        assert!(en.contains("\\textbf{English:} Understands Well, Speaks Fair, Reads Well, Writes Poor \\\\"));
        assert!(en.contains("\\textbf{Guarani:} Understands Fluent"));

        let es = render_content_tex(CvTemplate::Professional, CvLocale::EsUy, &profile, &[]);
        assert!(es.contains("Tecnólogo en Análise e Desenvolvimento de Sistemas"));
        assert!(es.contains("03/2024 -- Actualidad"));
        assert!(es.contains("03/2025 -- 12/2025"));
        assert!(es.contains("\\textbf{Portugués:} Nativo \\\\"));
        assert!(es.contains("\\textbf{Inglés:} Comprende Bien, Habla Razonablemente, Lee Bien, Escribe Poco \\\\"));
        assert!(es.contains("\\textbf{Guarani:} Comprende Fluidamente"));
    }
}
