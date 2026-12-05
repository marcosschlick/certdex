import type { Locale } from "./i18n.ts";
import type { Residence } from "./profileLocation";

export const cvContentLocales: readonly Locale[] = ["pt-BR", "en", "es-UY"];

export type EducationEntry = {
  degree: string;
  institution: string;
  location: string;
  period: string;
  details: string;
};

export type ExperienceEntry = {
  role: string;
  organization: string;
  period: string;
  highlights: string[];
};

export type SkillGroup = {
  category: string;
  items: string[];
};

export type LanguageEntry = {
  language: string;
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
  return { degree: "", institution: "", location: "", period: "", details: "" };
}

export function emptyExperienceEntry(): ExperienceFormEntry {
  return { role: "", organization: "", period: "", highlightsText: "" };
}

export function emptySkillGroup(): SkillFormGroup {
  return { category: "", itemsText: "" };
}

export function emptyLanguageEntry(): LanguageEntry {
  return { language: "", proficiency: "" };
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

function normalizeEducationEntries(entries?: Partial<EducationEntry>[]): EducationEntry[] {
  return (entries ?? []).map((entry) => ({
    degree: entry.degree ?? "",
    institution: entry.institution ?? "",
    location: entry.location ?? "",
    period: entry.period ?? "",
    details: entry.details ?? "",
  }));
}

function normalizeExperienceEntries(entries?: Partial<ExperienceEntry>[]): ExperienceFormEntry[] {
  return (entries ?? []).map((entry) => ({
    role: entry.role ?? "",
    organization: entry.organization ?? "",
    period: entry.period ?? "",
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
  return (entries ?? []).map((entry) => ({
    language: entry.language ?? "",
    proficiency: entry.proficiency ?? "",
  }));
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
      .map((entry) => ({
        degree: entry.degree.trim(),
        institution: entry.institution.trim(),
        location: entry.location.trim(),
        period: entry.period.trim(),
        details: entry.details.trim(),
      }))
      .filter((entry) => Boolean(entry.degree || entry.institution || entry.location || entry.period || entry.details)),
    experience: form.experience
      .map((entry) => ({
        role: entry.role.trim(),
        organization: entry.organization.trim(),
        period: entry.period.trim(),
        highlights: parseLineList(entry.highlightsText),
      }))
      .filter((entry) => Boolean(entry.role || entry.organization || entry.period || entry.highlights.length)),
    skills: form.skills
      .map((group) => ({
        category: group.category.trim(),
        items: parseCommaList(group.itemsText),
      }))
      .filter((group) => Boolean(group.category || group.items.length)),
    languages: form.languages
      .map((entry) => ({
        language: entry.language.trim(),
        proficiency: entry.proficiency.trim(),
      }))
      .filter((entry) => Boolean(entry.language || entry.proficiency)),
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
    a.degree === b.degree && a.institution === b.institution && a.location === b.location && a.period === b.period && a.details === b.details,
  )) return false;
  if (!arraysEqual(current.experience, saved.experience, (a, b) =>
    a.role === b.role && a.organization === b.organization && a.period === b.period && a.highlightsText === b.highlightsText,
  )) return false;
  if (!arraysEqual(current.skills, saved.skills, (a, b) =>
    a.category === b.category && a.itemsText === b.itemsText,
  )) return false;
  return arraysEqual(current.languages, saved.languages, (a, b) =>
    a.language === b.language && a.proficiency === b.proficiency,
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
