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
