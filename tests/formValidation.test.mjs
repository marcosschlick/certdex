import assert from "node:assert/strict";
import test from "node:test";
import {
  firstInvalidResumeLocale,
  focusFirstInvalid,
  validateAllResumeLocales,
  validateCvContent,
  validateDocumentForm,
  validateProfileForm,
  validateVaultPath,
} from "../src/formValidation.ts";
import { emptyDocumentForm } from "../src/documentForm.ts";
import {
  emptyCvContentForm,
  emptyEducationEntry,
  emptyExperienceEntry,
  emptyLanguageEntry,
  emptySkillGroup,
  toProfileFormData,
} from "../src/profileCv.ts";

test("validateVaultPath checks emptiness and absolute or home paths", () => {
  assert.equal(validateVaultPath(""), "validation.required");
  assert.equal(validateVaultPath("   "), "validation.required");
  assert.equal(validateVaultPath("Certdex"), "error.vault.path_not_absolute");
  assert.equal(validateVaultPath("relative/path"), "error.vault.path_not_absolute");
  assert.equal(validateVaultPath("~"), undefined);
  assert.equal(validateVaultPath("~/Certdex"), undefined);
  assert.equal(validateVaultPath("~\\Certdex"), undefined);
  assert.equal(validateVaultPath("/home/ada/Certdex"), undefined);
  assert.equal(validateVaultPath("C:\\Users\\Ada\\Certdex"), undefined);
});

test("validateProfileForm validates required contact fields, phone, email, and optional URLs", () => {
  const validBase = {
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "+55 53 99999-0000",
    country: "Brazil",
    state: "Rio Grande do Sul",
    city: "Pelotas",
    website: "",
    google_scholar: "",
  };
  assert.deepEqual(validateProfileForm(validBase), {});

  const emptyErrors = validateProfileForm({
    name: " ",
    email: "",
    phone: "",
    country: "",
    state: "",
    city: "",
    website: "",
    google_scholar: "",
  });
  assert.deepEqual(emptyErrors, {
    name: "validation.required",
    email: "validation.required",
    phone: "validation.required",
    country: "validation.required",
    state: "validation.required",
    city: "validation.required",
  });

  const formatErrors = validateProfileForm({
    ...validBase,
    email: "invalid-email",
    phone: "123",
    website: "not a url",
    google_scholar: "scholar",
  });
  assert.deepEqual(formatErrors, {
    email: "validation.email",
    phone: "validation.phone",
    website: "validation.url",
    google_scholar: "validation.url",
  });

  const setupSkippedLinks = validateProfileForm(
    { ...validBase, website: "not a url", google_scholar: "bad" },
    { setup: true },
  );
  assert.deepEqual(setupSkippedLinks, {});
});

test("validateCvContent enforces required fields, date order, and duplicate prevention across CV sections", () => {
  const partialLanguageErrors = validateCvContent({
    ...emptyCvContentForm(),
    languages: [{ ...emptyLanguageEntry(), comprehension: "poor" }],
  });
  assert.deepEqual(partialLanguageErrors, {
    "languages.0.language": "validation.required",
    "languages.0.speaking": "validation.required",
    "languages.0.reading": "validation.required",
    "languages.0.writing": "validation.required",
  });

  const nativeAndCustomErrors = validateCvContent({
    ...emptyCvContentForm(),
    languages: [
      { ...emptyLanguageEntry(), language: "pt", is_native: true },
      { ...emptyLanguageEntry(), language: "other", custom_language: "", is_native: true },
      { ...emptyLanguageEntry(), language: "other", custom_language: "Guaraní", is_native: true },
      { ...emptyLanguageEntry(), language: "other", custom_language: "guarani", is_native: true },
      { ...emptyLanguageEntry(), language: "pt", is_native: true },
    ],
  });
  assert.deepEqual(nativeAndCustomErrors, {
    "languages.1.custom_language": "validation.required",
    "languages.3.custom_language": "validation.duplicateLanguage",
    "languages.4.language": "validation.duplicateLanguage",
  });

  const eduAndExpErrors = validateCvContent({
    ...emptyCvContentForm(),
    education: [
      emptyEducationEntry(),
      {
        ...emptyEducationEntry(),
        degree_level: "high_school",
        institution: "Colegio",
        start_date: "2024-05",
        end_date: "2024-03",
      },
      {
        ...emptyEducationEntry(),
        degree_level: "bachelor",
        degree: "CS",
        institution: "IFSul",
        period: "2020 - 2024",
      },
    ],
    experience: [
      emptyExperienceEntry(),
      {
        ...emptyExperienceEntry(),
        role: "Engineer",
        organization: "Lab",
        start_date: "2023",
        is_current: true,
      },
    ],
    skills: [
      { ...emptySkillGroup(), category: " ", itemsText: " , , " },
    ],
  });
  assert.deepEqual(eduAndExpErrors, {
    "education.0.degree_level": "validation.required",
    "education.0.degree": "validation.required",
    "education.0.institution": "validation.required",
    "education.0.start_date": "validation.required",
    "education.0.end_date": "validation.required",
    "education.1.end_date": "validation.dateRange",
    "experience.0.role": "validation.required",
    "experience.0.organization": "validation.required",
    "experience.0.start_date": "validation.required",
    "experience.0.end_date": "validation.required",
    "skills.0.category": "validation.required",
    "skills.0.itemsText": "validation.required",
  });

  const valid = validateCvContent({
    ...emptyCvContentForm(),
    education: [
      {
        ...emptyEducationEntry(),
        degree_level: "high_school",
        institution: "IFSul",
        start_date: "2018-02",
        end_date: "2020-12",
      },
    ],
    experience: [
      {
        ...emptyExperienceEntry(),
        role: "Developer",
        organization: "Certdex",
        start_date: "2024-01",
        end_date: "2024-06",
      },
    ],
    skills: [{ category: "Languages", itemsText: "Rust, TypeScript" }],
    languages: [{ ...emptyLanguageEntry(), language: "en", comprehension: "well", speaking: "fair", reading: "well", writing: "well" }],
  });
  assert.deepEqual(valid, {});
});

test("validateAllResumeLocales and firstInvalidResumeLocale report failing tabs", () => {
  const profile = toProfileFormData({
    name: "Ada",
    email: "ada@example.com",
    phone: "+55 53 99999-0000",
    city: "Pelotas",
    state: "RS",
    country: "Brazil",
    github: "",
    linkedin: "",
    orcid: "",
    website: "",
    professional_summary: "",
    academic_summary: "",
    documents_dir: "",
  }, "pt-BR");
  profile.cv_translations.en.skills = [{ category: "Tools", itemsText: "" }];

  const tabErrors = validateAllResumeLocales(profile);
  assert.equal(firstInvalidResumeLocale(tabErrors), "en");
  assert.equal(tabErrors.en["skills.0.itemsText"], "validation.required");
  assert.deepEqual(tabErrors["pt-BR"], {});
});

test("validateDocumentForm checks file, type, title, date range, workload, URL, and people", () => {
  const missingErrors = validateDocumentForm({
    editing: false,
    hasFile: false,
    form: { ...emptyDocumentForm },
    people: [{ name: "", role: "" }],
  });
  assert.deepEqual(missingErrors, {
    file: "validation.fileRequired",
    type: "validation.required",
    title: "validation.required",
    "people.0.name": "validation.required",
    "people.0.role": "validation.required",
  });

  const detailErrors = validateDocumentForm({
    editing: true,
    hasFile: false,
    form: {
      ...emptyDocumentForm,
      type: "course",
      title: "Rust Workshop",
      start_date: "2025-05-10",
      end_date: "2025-05-01",
      workload_hours: "-3",
      validation_url: "ftp://example.org",
    },
    people: [
      { name: "José Silva", role: "Speaker" },
      { name: "jose silva", role: "Moderator" },
    ],
  });
  assert.deepEqual(detailErrors, {
    end_date: "validation.dateRange",
    workload_hours: "validation.workload",
    validation_url: "validation.url",
    "people.1.name": "validation.duplicatePerson",
  });
});

test("focusFirstInvalid scrolls and focuses first element marked aria-invalid", () => {
  let scrolled = false;
  let focused = false;
  focusFirstInvalid({
    querySelector(selector) {
      assert.equal(selector, '[aria-invalid="true"]');
      return {
        scrollIntoView() { scrolled = true; },
        focus() { focused = true; },
      };
    },
  });
  assert.equal(scrolled, true);
  assert.equal(focused, true);
});
