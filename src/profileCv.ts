import type { Locale } from "./i18n.ts";
import type { Residence } from "./profileLocation";

export const cvContentLocales: readonly Locale[] = ["pt-BR", "en", "es-UY"];

export const degreeLevelCodes = [
  "high_school",
  "technical",
  "technologist",
  "bachelor",
  "licentiate",
  "specialization",
  "mba",
  "masters",
  "doctorate",
  "postdoc",
  "other",
] as const;

export type DegreeLevelCode = (typeof degreeLevelCodes)[number];

export const languageCodes = [
  "pt",
  "en",
  "es",
  "fr",
  "de",
  "it",
  "zh",
  "ja",
  "ko",
  "ru",
  "ar",
  "other",
] as const;

export type LanguageCode = (typeof languageCodes)[number];

export const languageProficiencyLevels = ["poor", "fair", "well", "fluent"] as const;

export type LanguageProficiencyLevel = (typeof languageProficiencyLevels)[number];

export type EducationEntry = {
  degree_level: string;
  degree: string;
  institution: string;
  location: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  period: string;
  details: string;
};

export type ExperienceEntry = {
  role: string;
  organization: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  period: string;
  highlights: string[];
};

export type SkillGroup = {
  category: string;
  items: string[];
};

export type LanguageEntry = {
  language: string;
  custom_language: string;
  is_native: boolean;
  comprehension: string;
  speaking: string;
  reading: string;
  writing: string;
  proficiency: string;
};

export type CvContentPayload = {
  headline: string;
  professional_summary: string;
  academic_summary: string;
  additional_info: string;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  skills: SkillGroup[];
  languages: LanguageEntry[];
};

export type CvTranslationsPayload = Record<Locale, CvContentPayload>;

export type ProfileCvFields = {
  headline: string;
  google_scholar: string;
  additional_info: string;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  skills: SkillGroup[];
  languages: LanguageEntry[];
  cv_translations: CvTranslationsPayload;
};

export type ProfileBaseData = Residence & {
  name: string;
  email: string;
  phone: string;
  github: string;
  linkedin: string;
  orcid: string;
  website: string;
  professional_summary: string;
  academic_summary: string;
  documents_dir: string;
};

export type ProfilePayload = ProfileBaseData & ProfileCvFields;

export type ExperienceFormEntry = Omit<ExperienceEntry, "highlights"> & {
  highlightsText: string;
};

export type SkillFormGroup = Omit<SkillGroup, "items"> & {
  itemsText: string;
};

export type CvContentForm = {
  headline: string;
  professional_summary: string;
  academic_summary: string;
  additional_info: string;
  education: EducationEntry[];
  experience: ExperienceFormEntry[];
  skills: SkillFormGroup[];
  languages: LanguageEntry[];
};

export type CvTranslationsForm = Record<Locale, CvContentForm>;

export type ProfileCvForm = {
  headline: string;
  google_scholar: string;
  additional_info: string;
  education: EducationEntry[];
  experience: ExperienceFormEntry[];
  skills: SkillFormGroup[];
  languages: LanguageEntry[];
  cv_translations: CvTranslationsForm;
};

export type ProfileFormData = ProfileBaseData & ProfileCvForm;

export type ProfileCvLists = Pick<ProfileCvForm, "education" | "experience" | "skills" | "languages">;

export type ProfileApiData = ProfileBaseData & Omit<Partial<ProfileCvFields>, "cv_translations"> & {
  cv_translations?: Partial<Record<Locale, Partial<CvContentPayload>>>;
};

export function parseLineList(value: string): string[] {
  return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

export function parseCommaList(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

export function emptyEducationEntry(): EducationEntry {
  return {
    degree_level: "",
    degree: "",
    institution: "",
    location: "",
    start_date: "",
    end_date: "",
    is_current: false,
    period: "",
    details: "",
  };
}

export function emptyExperienceEntry(): ExperienceFormEntry {
  return {
    role: "",
    organization: "",
    start_date: "",
    end_date: "",
    is_current: false,
    period: "",
    highlightsText: "",
  };
}

export function emptySkillGroup(): SkillFormGroup {
  return { category: "", itemsText: "" };
}

export function emptyLanguageEntry(): LanguageEntry {
  return {
    language: "",
    custom_language: "",
    is_native: false,
    comprehension: "",
    speaking: "",
    reading: "",
    writing: "",
    proficiency: "",
  };
}

export function emptyCvContentForm(): CvContentForm {
  return {
    headline: "",
    professional_summary: "",
    academic_summary: "",
    additional_info: "",
    education: [],
    experience: [],
    skills: [],
    languages: [],
  };
}

function parseLegacyDateToken(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}$/.test(trimmed)) return trimmed;
  const isoMonth = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(trimmed);
  if (isoMonth) return `${isoMonth[1]}-${isoMonth[2]}`;
  const slashMonth = /^(0[1-9]|1[0-2])\/(\d{4})$/.exec(trimmed);
  if (slashMonth) return `${slashMonth[2]}-${slashMonth[1]}`;
  return "";
}

function parseLegacyPeriod(raw?: string): {
  start_date: string;
  end_date: string;
  is_current: boolean;
  period: string;
} {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    return { start_date: "", end_date: "", is_current: false, period: "" };
  }
  const rangeMatch = /^(\S+)\s*[-–—]{1,2}\s*(\S+)$/.exec(trimmed);
  if (rangeMatch) {
    const start = parseLegacyDateToken(rangeMatch[1]);
    if (start) {
      const rightLower = rangeMatch[2].toLowerCase();
      if (["atual", "present", "actual", "actualidad"].includes(rightLower)) {
        return { start_date: start, end_date: "", is_current: true, period: "" };
      }
      const end = parseLegacyDateToken(rangeMatch[2]);
      if (end) {
        return { start_date: start, end_date: end, is_current: false, period: "" };
      }
    }
  }
  const single = parseLegacyDateToken(trimmed);
  if (single) {
    return { start_date: single, end_date: "", is_current: false, period: "" };
  }
  return { start_date: "", end_date: "", is_current: false, period: trimmed };
}

function normalizePeriodFields(entry: {
  start_date?: string;
  end_date?: string;
  is_current?: boolean;
  period?: string;
}) {
  const start = (entry.start_date ?? "").trim();
  const isCurrent = Boolean(entry.is_current);
  const end = isCurrent ? "" : (entry.end_date ?? "").trim();
  if (start || end || isCurrent) {
    return { start_date: start, end_date: end, is_current: isCurrent, period: "" };
  }
  return parseLegacyPeriod(entry.period);
}

const languageAliases: Record<string, LanguageCode> = {
  pt: "pt",
  portuguese: "pt",
  "português": "pt",
  portugues: "pt",
  "portugués": "pt",
  en: "en",
  english: "en",
  "inglês": "en",
  ingles: "en",
  "inglés": "en",
  es: "es",
  spanish: "es",
  espanhol: "es",
  "español": "es",
  espanol: "es",
  fr: "fr",
  french: "fr",
  "francês": "fr",
  frances: "fr",
  "francés": "fr",
  de: "de",
  german: "de",
  "alemão": "de",
  alemao: "de",
  "alemán": "de",
  aleman: "de",
  it: "it",
  italian: "it",
  italiano: "it",
  zh: "zh",
  chinese: "zh",
  mandarin: "zh",
  mandarim: "zh",
  "mandarín": "zh",
  "chinês": "zh",
  chino: "zh",
  ja: "ja",
  japanese: "ja",
  "japonês": "ja",
  japones: "ja",
  "japonés": "ja",
  ko: "ko",
  korean: "ko",
  coreano: "ko",
  ru: "ru",
  russian: "ru",
  russo: "ru",
  ruso: "ru",
  ar: "ar",
  arabic: "ar",
  "árabe": "ar",
  arabe: "ar",
};

function normalizeEducationEntries(entries?: Partial<EducationEntry>[]): EducationEntry[] {
  return (entries ?? []).map((entry) => ({
    degree_level: entry.degree_level ?? "",
    degree: entry.degree ?? "",
    institution: entry.institution ?? "",
    location: entry.location ?? "",
    ...normalizePeriodFields(entry),
    details: entry.details ?? "",
  }));
}

function normalizeExperienceEntries(entries?: Partial<ExperienceEntry>[]): ExperienceFormEntry[] {
  return (entries ?? []).map((entry) => ({
    role: entry.role ?? "",
    organization: entry.organization ?? "",
    ...normalizePeriodFields(entry),
    highlightsText: (entry.highlights ?? []).join("\n"),
  }));
}

function normalizeSkillGroups(groups?: Partial<SkillGroup>[]): SkillFormGroup[] {
  return (groups ?? []).map((group) => ({
    category: group.category ?? "",
    itemsText: (group.items ?? []).join(", "),
  }));
}

function normalizeLanguageEntries(entries?: Partial<LanguageEntry>[]): LanguageEntry[] {
  return (entries ?? []).map((entry) => {
    const rawLanguage = (entry.language ?? "").trim();
    const mapped = rawLanguage ? languageAliases[rawLanguage.toLowerCase()] : undefined;
    const language = rawLanguage === "other"
      ? "other"
      : mapped ?? (rawLanguage ? "other" : "");
    const customLanguage = language === "other"
      ? ((entry.custom_language ?? "").trim() || (rawLanguage === "other" ? "" : rawLanguage))
      : "";
    const comprehension = entry.comprehension ?? "";
    const speaking = entry.speaking ?? "";
    const reading = entry.reading ?? "";
    const writing = entry.writing ?? "";
    const hasSkillLevels = Boolean(comprehension || speaking || reading || writing);
    const legacyProficiency = (entry.proficiency ?? "").trim();
    const legacyIsNative = !hasSkillLevels && ["native", "nativo", "nativa"].includes(legacyProficiency.toLowerCase());
    const isNative = Boolean(entry.is_native) || legacyIsNative;
    return {
      language,
      custom_language: customLanguage,
      is_native: isNative,
      comprehension: isNative ? "" : comprehension,
      speaking: isNative ? "" : speaking,
      reading: isNative ? "" : reading,
      writing: isNative ? "" : writing,
      proficiency: isNative || hasSkillLevels ? "" : legacyProficiency,
    };
  });
}

export function toCvContentForm(data?: Partial<CvContentPayload>): CvContentForm {
  return {
    headline: data?.headline ?? "",
    professional_summary: data?.professional_summary ?? "",
    academic_summary: data?.academic_summary ?? "",
    additional_info: data?.additional_info ?? "",
    education: normalizeEducationEntries(data?.education),
    experience: normalizeExperienceEntries(data?.experience),
    skills: normalizeSkillGroups(data?.skills),
    languages: normalizeLanguageEntries(data?.languages),
  };
}

export function toCvContentPayload(form: CvContentForm): CvContentPayload {
  return {
    headline: form.headline,
    professional_summary: form.professional_summary,
    academic_summary: form.academic_summary,
    additional_info: form.additional_info,
    education: form.education
      .map((entry) => {
        const startDate = (entry.start_date ?? "").trim();
        const isCurrent = Boolean(entry.is_current);
        const endDate = isCurrent ? "" : (entry.end_date ?? "").trim();
        const legacyPeriod = (entry.period ?? "").trim();
        const period = startDate || endDate || isCurrent ? "" : legacyPeriod;
        return {
          degree_level: (entry.degree_level ?? "").trim(),
          degree: (entry.degree ?? "").trim(),
          institution: (entry.institution ?? "").trim(),
          location: (entry.location ?? "").trim(),
          start_date: startDate,
          end_date: endDate,
          is_current: isCurrent,
          period,
          details: (entry.details ?? "").trim(),
        };
      })
      .filter((entry) => Boolean(
        entry.degree_level
        || entry.degree
        || entry.institution
        || entry.location
        || entry.start_date
        || entry.end_date
        || entry.is_current
        || entry.period
        || entry.details,
      )),
    experience: form.experience
      .map((entry) => {
        const startDate = (entry.start_date ?? "").trim();
        const isCurrent = Boolean(entry.is_current);
        const endDate = isCurrent ? "" : (entry.end_date ?? "").trim();
        const legacyPeriod = (entry.period ?? "").trim();
        const period = startDate || endDate || isCurrent ? "" : legacyPeriod;
        return {
          role: (entry.role ?? "").trim(),
          organization: (entry.organization ?? "").trim(),
          start_date: startDate,
          end_date: endDate,
          is_current: isCurrent,
          period,
          highlights: parseLineList(entry.highlightsText ?? ""),
        };
      })
      .filter((entry) => Boolean(
        entry.role
        || entry.organization
        || entry.start_date
        || entry.end_date
        || entry.is_current
        || entry.period
        || entry.highlights.length,
      )),
    skills: form.skills
      .map((group) => ({
        category: (group.category ?? "").trim(),
        items: parseCommaList(group.itemsText ?? ""),
      }))
      .filter((group) => Boolean(group.category || group.items.length)),
    languages: form.languages
      .map((entry) => {
        const language = (entry.language ?? "").trim();
        const customLanguage = language === "other" ? (entry.custom_language ?? "").trim() : "";
        const isNative = Boolean(entry.is_native);
        const comprehension = isNative ? "" : (entry.comprehension ?? "").trim();
        const speaking = isNative ? "" : (entry.speaking ?? "").trim();
        const reading = isNative ? "" : (entry.reading ?? "").trim();
        const writing = isNative ? "" : (entry.writing ?? "").trim();
        const hasSkillLevels = Boolean(comprehension || speaking || reading || writing);
        const proficiency = isNative || hasSkillLevels ? "" : (entry.proficiency ?? "").trim();
        return {
          language,
          custom_language: customLanguage,
          is_native: isNative,
          comprehension,
          speaking,
          reading,
          writing,
          proficiency,
        };
      })
      .filter((entry) => Boolean(
        (entry.language && entry.language !== "other")
        || entry.custom_language
        || entry.is_native
        || entry.comprehension
        || entry.speaking
        || entry.reading
        || entry.writing
        || entry.proficiency,
      )),
  };
}

export function isCvContentFormEmpty(form: CvContentForm): boolean {
  if (
    form.headline.trim()
    || form.professional_summary.trim()
    || form.academic_summary.trim()
    || form.additional_info.trim()
  ) {
    return false;
  }
  const normalized = toCvContentPayload(form);
  return (
    normalized.education.length === 0
    && normalized.experience.length === 0
    && normalized.skills.length === 0
    && normalized.languages.length === 0
  );
}

export function toProfileCvForm(data?: Partial<Omit<ProfileCvFields, "cv_translations">> & { cv_translations?: ProfileApiData["cv_translations"] }): Omit<ProfileCvForm, "cv_translations"> {
  return {
    headline: data?.headline ?? "",
    google_scholar: data?.google_scholar ?? "",
    additional_info: data?.additional_info ?? "",
    education: normalizeEducationEntries(data?.education),
    experience: normalizeExperienceEntries(data?.experience),
    skills: normalizeSkillGroups(data?.skills),
    languages: normalizeLanguageEntries(data?.languages),
  };
}

export function toProfileCvPayload(form: Omit<ProfileCvForm, "cv_translations"> & Partial<Pick<ProfileCvForm, "cv_translations">>): Omit<ProfileCvFields, "cv_translations"> {
  const lists = toCvContentPayload({
    headline: form.headline,
    professional_summary: "",
    academic_summary: "",
    additional_info: form.additional_info,
    education: form.education,
    experience: form.experience,
    skills: form.skills,
    languages: form.languages,
  });
  return {
    headline: form.headline,
    google_scholar: form.google_scholar,
    additional_info: form.additional_info,
    education: lists.education,
    experience: lists.experience,
    skills: lists.skills,
    languages: lists.languages,
  };
}

export function toProfileFormData(data: ProfileApiData, fallbackLocale: Locale = "en"): ProfileFormData {
  const cvTranslations: CvTranslationsForm = {
    en: toCvContentForm(data.cv_translations?.en),
    "pt-BR": toCvContentForm(data.cv_translations?.["pt-BR"]),
    "es-UY": toCvContentForm(data.cv_translations?.["es-UY"]),
  };
  const topLevelContent = toCvContentForm(data);
  if (cvContentLocales.every((code) => isCvContentFormEmpty(cvTranslations[code])) && !isCvContentFormEmpty(topLevelContent)) {
    cvTranslations[fallbackLocale] = topLevelContent;
  }
  return {
    name: data.name ?? "",
    email: data.email ?? "",
    phone: data.phone ?? "",
    city: data.city ?? "",
    state: data.state ?? "",
    country: data.country ?? "",
    github: data.github ?? "",
    linkedin: data.linkedin ?? "",
    orcid: data.orcid ?? "",
    website: data.website ?? "",
    professional_summary: data.professional_summary ?? "",
    academic_summary: data.academic_summary ?? "",
    documents_dir: data.documents_dir ?? "",
    ...toProfileCvForm(data),
    cv_translations: cvTranslations,
  };
}

export function applyCvTranslationsToTopLevel(form: ProfileFormData, preferredLocale: Locale = "en"): ProfileFormData {
  const preferred = form.cv_translations[preferredLocale];
  const primary = !isCvContentFormEmpty(preferred)
    ? preferred
    : cvContentLocales.map((code) => form.cv_translations[code]).find((entry) => !isCvContentFormEmpty(entry))
      ?? emptyCvContentForm();
  return {
    ...form,
    headline: primary.headline,
    professional_summary: primary.professional_summary,
    academic_summary: primary.academic_summary,
    additional_info: primary.additional_info,
    education: primary.education,
    experience: primary.experience,
    skills: primary.skills,
    languages: primary.languages,
  };
}

export function updateProfileLocaleCv(
  form: ProfileFormData,
  targetLocale: Locale,
  nextContent: CvContentForm,
  preferredLocale: Locale = "en",
): ProfileFormData {
  return applyCvTranslationsToTopLevel(
    {
      ...form,
      cv_translations: {
        ...form.cv_translations,
        [targetLocale]: nextContent,
      },
    },
    preferredLocale,
  );
}

export function toProfileSavePayload(form: ProfileFormData): ProfilePayload {
  return {
    name: form.name,
    email: form.email,
    phone: form.phone,
    city: form.city,
    state: form.state,
    country: form.country,
    github: form.github,
    linkedin: form.linkedin,
    orcid: form.orcid,
    website: form.website,
    professional_summary: form.professional_summary,
    academic_summary: form.academic_summary,
    documents_dir: form.documents_dir ?? "",
    ...toProfileCvPayload(form),
    cv_translations: {
      en: toCvContentPayload(form.cv_translations.en),
      "pt-BR": toCvContentPayload(form.cv_translations["pt-BR"]),
      "es-UY": toCvContentPayload(form.cv_translations["es-UY"]),
    },
  };
}

const profileEditableFields = [
  "name",
  "email",
  "phone",
  "country",
  "state",
  "city",
  "documents_dir",
  "github",
  "linkedin",
  "orcid",
  "google_scholar",
  "website",
] as const;

const resumeTextFields = [
  "headline",
  "professional_summary",
  "academic_summary",
  "additional_info",
] as const;

function arraysEqual<T>(a: T[], b: T[], equal: (left: T, right: T) => boolean): boolean {
  return a.length === b.length && a.every((item, index) => equal(item, b[index]));
}

function cvContentEquals(current: CvContentForm, saved: CvContentForm): boolean {
  if (resumeTextFields.some((field) => current[field] !== saved[field])) return false;
  if (!arraysEqual(current.education, saved.education, (a, b) =>
    a.degree_level === b.degree_level
    && a.degree === b.degree
    && a.institution === b.institution
    && a.location === b.location
    && a.start_date === b.start_date
    && a.end_date === b.end_date
    && a.is_current === b.is_current
    && a.period === b.period
    && a.details === b.details,
  )) return false;
  if (!arraysEqual(current.experience, saved.experience, (a, b) =>
    a.role === b.role
    && a.organization === b.organization
    && a.start_date === b.start_date
    && a.end_date === b.end_date
    && a.is_current === b.is_current
    && a.period === b.period
    && a.highlightsText === b.highlightsText,
  )) return false;
  if (!arraysEqual(current.skills, saved.skills, (a, b) =>
    a.category === b.category && a.itemsText === b.itemsText,
  )) return false;
  return arraysEqual(current.languages, saved.languages, (a, b) =>
    a.language === b.language
    && a.custom_language === b.custom_language
    && a.is_native === b.is_native
    && a.comprehension === b.comprehension
    && a.speaking === b.speaking
    && a.reading === b.reading
    && a.writing === b.writing
    && a.proficiency === b.proficiency,
  );
}

export function hasProfileChanges(current: ProfileFormData, saved: ProfileFormData): boolean {
  return profileEditableFields.some((field) => current[field] !== saved[field]);
}

export function hasResumeChanges(current: ProfileFormData, saved: ProfileFormData): boolean {
  if (!cvContentEquals(current, saved)) return true;
  return cvContentLocales.some((code) => !cvContentEquals(current.cv_translations[code], saved.cv_translations[code]));
}

export function getCvFallbackLocales(form: ProfileFormData): Locale[] {
  const hasAnyContent = cvContentLocales.some((code) => !isCvContentFormEmpty(form.cv_translations[code]))
    || !isCvContentFormEmpty(form);
  if (!hasAnyContent) return [];
  return cvContentLocales.filter((code) => isCvContentFormEmpty(form.cv_translations[code]));
}
