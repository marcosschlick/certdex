import type { Residence } from "./profileLocation";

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

export type ProfileCvFields = {
  headline: string;
  google_scholar: string;
  additional_info: string;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  skills: SkillGroup[];
  languages: LanguageEntry[];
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

export type ProfileCvForm = {
  headline: string;
  google_scholar: string;
  additional_info: string;
  education: EducationEntry[];
  experience: ExperienceFormEntry[];
  skills: SkillFormGroup[];
  languages: LanguageEntry[];
};

export type ProfileFormData = ProfileBaseData & ProfileCvForm;

export type ProfileCvLists = Pick<ProfileCvForm, "education" | "experience" | "skills" | "languages">;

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

export function toProfileCvForm(data?: Partial<ProfileCvFields>): ProfileCvForm {
  return {
    headline: data?.headline ?? "",
    google_scholar: data?.google_scholar ?? "",
    additional_info: data?.additional_info ?? "",
    education: (data?.education ?? []).map((entry) => ({
      degree: entry.degree ?? "",
      institution: entry.institution ?? "",
      location: entry.location ?? "",
      period: entry.period ?? "",
      details: entry.details ?? "",
    })),
    experience: (data?.experience ?? []).map((entry) => ({
      role: entry.role ?? "",
      organization: entry.organization ?? "",
      period: entry.period ?? "",
      highlightsText: (entry.highlights ?? []).join("\n"),
    })),
    skills: (data?.skills ?? []).map((group) => ({
      category: group.category ?? "",
      itemsText: (group.items ?? []).join(", "),
    })),
    languages: (data?.languages ?? []).map((entry) => ({
      language: entry.language ?? "",
      proficiency: entry.proficiency ?? "",
    })),
  };
}

export function toProfileCvPayload(form: ProfileCvForm): ProfileCvFields {
  return {
    headline: form.headline,
    google_scholar: form.google_scholar,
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

export function toProfileFormData(data: ProfileBaseData & Partial<ProfileCvFields>): ProfileFormData {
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
  };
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

export function hasProfileChanges(current: ProfileFormData, saved: ProfileFormData): boolean {
  return profileEditableFields.some((field) => current[field] !== saved[field]);
}

export function hasResumeChanges(current: ProfileFormData, saved: ProfileFormData): boolean {
  if (resumeTextFields.some((field) => current[field] !== saved[field])) return true;
  if (!arraysEqual(current.education, saved.education, (a, b) =>
    a.degree === b.degree && a.institution === b.institution && a.location === b.location && a.period === b.period && a.details === b.details,
  )) return true;
  if (!arraysEqual(current.experience, saved.experience, (a, b) =>
    a.role === b.role && a.organization === b.organization && a.period === b.period && a.highlightsText === b.highlightsText,
  )) return true;
  if (!arraysEqual(current.skills, saved.skills, (a, b) =>
    a.category === b.category && a.itemsText === b.itemsText,
  )) return true;
  return !arraysEqual(current.languages, saved.languages, (a, b) =>
    a.language === b.language && a.proficiency === b.proficiency,
  );
}
