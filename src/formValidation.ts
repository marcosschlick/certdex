import type { DocumentForm } from "./documentForm.ts";
import type { Locale, TranslationKey } from "./i18n.ts";
import { cvContentLocales, parseCommaList, type CvContentForm, type ProfileFormData } from "./profileCv.ts";

export type FieldErrors = Record<string, TranslationKey>;

export function focusFirstInvalid(form: ParentNode | null | undefined): void {
  const field = form?.querySelector?.<HTMLElement>('[aria-invalid="true"]');
  if (!field) return;
  field.scrollIntoView?.({ block: "center", behavior: "smooth" });
  field.focus?.();
}

export function clearFieldErrors(errors: FieldErrors, ...keys: string[]): FieldErrors {
  let changed = false;
  const next = { ...errors };
  for (const key of keys) {
    if (key in next) {
      delete next[key];
      changed = true;
    }
  }
  return changed ? next : errors;
}

export function validateVaultPath(path: string): TranslationKey | undefined {
  const trimmed = path.trim();
  if (!trimmed) return "validation.required";
  if (
    trimmed === "~"
    || trimmed.startsWith("~/")
    || trimmed.startsWith("~\\")
    || trimmed.startsWith("/")
    || /^[a-zA-Z]:[\\/]/.test(trimmed)
  ) {
    return undefined;
  }
  return "error.vault.path_not_absolute";
}

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || trimmed.indexOf("@", atIndex + 1) !== -1) return false;
  const domain = trimmed.slice(atIndex + 1);
  const dotIndex = domain.lastIndexOf(".");
  return dotIndex > 0 && dotIndex < domain.length - 1 && !domain.startsWith(".") && !domain.includes("..");
}

export function isValidPhone(value: string): boolean {
  const trimmed = value.trim();
  const digits = (trimmed.match(/\d/g) ?? []).length;
  return digits >= 6 && /^[\d\s+\-().]+$/.test(trimmed);
}

export function isValidOptionalWebUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/\s/.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    const after = lower.startsWith("https://") ? trimmed.slice(8) : trimmed.slice(7);
    return after.length > 0 && !after.startsWith("/");
  }
  return trimmed.includes(".");
}

export function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function normalizeComparableName(value: string): string {
  return value.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function validateProfileForm(
  profile: Pick<ProfileFormData, "name" | "email" | "phone" | "country" | "state" | "city" | "website" | "google_scholar">,
  options?: { setup?: boolean },
): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of ["name", "email", "phone", "country", "state", "city"] as const) {
    if (!profile[field].trim()) {
      errors[field] = "validation.required";
    }
  }
  if (!errors.email && !isValidEmail(profile.email)) {
    errors.email = "validation.email";
  }
  if (!errors.phone && !isValidPhone(profile.phone)) {
    errors.phone = "validation.phone";
  }
  if (!options?.setup) {
    if (profile.website.trim() && !isValidOptionalWebUrl(profile.website)) {
      errors.website = "validation.url";
    }
    if (profile.google_scholar.trim() && !isValidOptionalWebUrl(profile.google_scholar)) {
      errors.google_scholar = "validation.url";
    }
  }
  return errors;
}

function parseCvYearMonth(value: string): { year: number; month: number | null } | null {
  const match = /^(\d{4})(?:-(0[1-9]|1[0-2]))?$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  if (year <= 0) return null;
  return { year, month: match[2] ? Number(match[2]) : null };
}

export function compareCvDates(start: string, end: string): number {
  const parsedStart = parseCvYearMonth(start);
  const parsedEnd = parseCvYearMonth(end);
  if (!parsedStart || !parsedEnd) return 0;
  if (parsedStart.year !== parsedEnd.year) return parsedStart.year - parsedEnd.year;
  if (parsedStart.month !== null && parsedEnd.month !== null) {
    return parsedStart.month - parsedEnd.month;
  }
  return 0;
}

export function validateCvContent(content: CvContentForm): FieldErrors {
  const errors: FieldErrors = {};

  content.education.forEach((entry, index) => {
    const level = entry.degree_level.trim();
    if (!level) {
      errors[`education.${index}.degree_level`] = "validation.required";
    }
    if (level !== "high_school" && !entry.degree.trim()) {
      errors[`education.${index}.degree`] = "validation.required";
    }
    if (!entry.institution.trim()) {
      errors[`education.${index}.institution`] = "validation.required";
    }
    const hasLegacyPeriod = !entry.start_date.trim()
      && !entry.end_date.trim()
      && !entry.is_current
      && Boolean(entry.period.trim());
    if (!hasLegacyPeriod) {
      const startValid = parseCvYearMonth(entry.start_date) !== null;
      if (!startValid) {
        errors[`education.${index}.start_date`] = "validation.required";
      }
      if (!entry.is_current) {
        const endValid = parseCvYearMonth(entry.end_date) !== null;
        if (!endValid) {
          errors[`education.${index}.end_date`] = "validation.required";
        } else if (startValid && compareCvDates(entry.start_date, entry.end_date) > 0) {
          errors[`education.${index}.end_date`] = "validation.dateRange";
        }
      }
    }
  });

  content.experience.forEach((entry, index) => {
    if (!entry.role.trim()) {
      errors[`experience.${index}.role`] = "validation.required";
    }
    if (!entry.organization.trim()) {
      errors[`experience.${index}.organization`] = "validation.required";
    }
    const hasLegacyPeriod = !entry.start_date.trim()
      && !entry.end_date.trim()
      && !entry.is_current
      && Boolean(entry.period.trim());
    if (!hasLegacyPeriod) {
      const startValid = parseCvYearMonth(entry.start_date) !== null;
      if (!startValid) {
        errors[`experience.${index}.start_date`] = "validation.required";
      }
      if (!entry.is_current) {
        const endValid = parseCvYearMonth(entry.end_date) !== null;
        if (!endValid) {
          errors[`experience.${index}.end_date`] = "validation.required";
        } else if (startValid && compareCvDates(entry.start_date, entry.end_date) > 0) {
          errors[`experience.${index}.end_date`] = "validation.dateRange";
        }
      }
    }
  });

  content.skills.forEach((group, index) => {
    if (!group.category.trim()) {
      errors[`skills.${index}.category`] = "validation.required";
    }
    if (parseCommaList(group.itemsText).length === 0) {
      errors[`skills.${index}.itemsText`] = "validation.required";
    }
  });

  const seenLanguages = new Set<string>();
  content.languages.forEach((entry, index) => {
    const code = entry.language.trim();
    if (!code) {
      errors[`languages.${index}.language`] = "validation.required";
    } else if (code === "other") {
      const custom = normalizeComparableName(entry.custom_language);
      if (!custom) {
        errors[`languages.${index}.custom_language`] = "validation.required";
      } else {
        const key = `other:${custom}`;
        if (seenLanguages.has(key)) {
          errors[`languages.${index}.custom_language`] = "validation.duplicateLanguage";
        } else {
          seenLanguages.add(key);
        }
      }
    } else if (seenLanguages.has(code)) {
      errors[`languages.${index}.language`] = "validation.duplicateLanguage";
    } else {
      seenLanguages.add(code);
    }

    if (!entry.is_native) {
      for (const skill of ["comprehension", "speaking", "reading", "writing"] as const) {
        if (!entry[skill].trim()) {
          errors[`languages.${index}.${skill}`] = "validation.required";
        }
      }
    }
  });

  return errors;
}

export function validateAllResumeLocales(form: ProfileFormData): Record<Locale, FieldErrors> {
  return {
    "pt-BR": validateCvContent(form.cv_translations["pt-BR"]),
    en: validateCvContent(form.cv_translations.en),
    "es-UY": validateCvContent(form.cv_translations["es-UY"]),
  };
}

export function hasFieldErrors(errors: FieldErrors | undefined): boolean {
  return Boolean(errors && Object.keys(errors).length > 0);
}

export function validateDocumentForm(input: {
  editing: boolean;
  hasFile: boolean;
  form: DocumentForm;
  people: { name: string; role: string }[];
}): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.editing && !input.hasFile) {
    errors.file = "validation.fileRequired";
  }
  if (!input.form.type.trim()) {
    errors.type = "validation.required";
  }
  if (!input.form.title.trim()) {
    errors.title = "validation.required";
  }
  const startDate = input.form.start_date.trim();
  const endDate = input.form.end_date.trim();
  if (startDate && endDate && startDate > endDate) {
    errors.end_date = "validation.dateRange";
  }
  const workload = input.form.workload_hours.trim();
  if (workload) {
    const parsed = Number(workload);
    if (!Number.isFinite(parsed) || parsed < 0) {
      errors.workload_hours = "validation.workload";
    }
  }
  const validationUrl = input.form.validation_url.trim();
  if (validationUrl && !isValidHttpUrl(validationUrl)) {
    errors.validation_url = "validation.url";
  }
  const seenPeople = new Set<string>();
  input.people.forEach((person, index) => {
    const name = normalizeComparableName(person.name);
    if (!name) {
      errors[`people.${index}.name`] = "validation.required";
    } else if (seenPeople.has(name)) {
      errors[`people.${index}.name`] = "validation.duplicatePerson";
    } else {
      seenPeople.add(name);
    }
    if (!person.role.trim()) {
      errors[`people.${index}.role`] = "validation.required";
    }
  });
  return errors;
}

export function firstInvalidResumeLocale(tabErrors: Record<Locale, FieldErrors>): Locale | undefined {
  return cvContentLocales.find((code) => hasFieldErrors(tabErrors[code]));
}
