import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCvTranslationsToTopLevel,
  emptyCvContentForm,
  emptyEducationEntry,
  emptyExperienceEntry,
  emptyLanguageEntry,
  emptySkillGroup,
  getCvFallbackLocales,
  hasProfileChanges,
  hasResumeChanges,
  parseCommaList,
  parseLineList,
  toProfileCvForm,
  toProfileCvPayload,
  toProfileFormData,
  toProfileSavePayload,
  updateProfileLocaleCv,
} from "../src/profileCv.ts";
import { createComponent } from "./componentHarness.mjs";

test("parses line-separated highlights and comma-separated skills", () => {
  assert.deepEqual(parseLineList(" First item \r\n\r\n Second item \n "), ["First item", "Second item"]);
  assert.deepEqual(parseLineList(" \n\r\n "), []);
  assert.deepEqual(parseCommaList(" Rust , TypeScript ,, SQLite , "), ["Rust", "TypeScript", "SQLite"]);
  assert.deepEqual(parseCommaList(" , , "), []);
});

test("normalizes legacy or partial CV fields to form state and back to trimmed payload", () => {
  assert.deepEqual(toProfileCvForm(), {
    headline: "",
    google_scholar: "",
    additional_info: "",
    education: [],
    experience: [],
    skills: [],
    languages: [],
  });

  const form = toProfileCvForm({
    headline: "Researcher",
    education: [{ degree: "Ph.D.", institution: "IFSul", location: "", period: "2024", details: "" }],
    experience: [{ role: "PI", organization: "Lab", period: "2025", highlights: ["Line A", "Line B"] }],
    skills: [{ category: "Core", items: ["Rust", "LaTeX"] }],
    languages: [{ language: "English", proficiency: "Fluent" }],
  });

  assert.equal(form.google_scholar, "");
  assert.equal(form.additional_info, "");
  assert.equal(form.experience[0].highlightsText, "Line A\nLine B");
  assert.equal(form.skills[0].itemsText, "Rust, LaTeX");

  const payload = toProfileCvPayload({
    headline: "Lead Engineer",
    google_scholar: "https://scholar.example.com/id",
    additional_info: "Reviewer",
    education: [
      { degree: " B.S. ", institution: " IFSul ", location: " Pelotas ", period: " 2020 ", details: " " },
      emptyEducationEntry(),
    ],
    experience: [
      { role: " ", organization: " ", period: " ", highlightsText: " Delivered feature \r\n " },
      emptyExperienceEntry(),
    ],
    skills: [
      { category: " Tools ", itemsText: " Git , Docker , " },
      emptySkillGroup(),
    ],
    languages: [
      { language: " Spanish ", proficiency: " Native " },
      emptyLanguageEntry(),
    ],
  });

  assert.deepEqual(payload, {
    headline: "Lead Engineer",
    google_scholar: "https://scholar.example.com/id",
    additional_info: "Reviewer",
    education: [{ degree: "B.S.", institution: "IFSul", location: "Pelotas", period: "2020", details: "" }],
    experience: [{ role: "", organization: "", period: "", highlights: ["Delivered feature"] }],
    skills: [{ category: "Tools", items: ["Git", "Docker"] }],
    languages: [{ language: "Spanish", proficiency: "Native" }],
  });
});

test("ProfileCvSections renders localized labels and adds, edits, and removes entries in all sections", () => {
  for (const [locale, expected] of [
    ["en", { heading: "Curriculum details", emptyEducation: "No education entries added yet." }],
    ["pt-BR", { heading: "Dados para currículo", emptyEducation: "Nenhuma formação adicionada." }],
    ["es-UY", { heading: "Datos para currículum", emptyEducation: "Todavía no agregaste formaciones." }],
  ]) {
    const view = createComponent(
      "components/ProfileCvSections.tsx",
      () => Promise.resolve(),
      false,
      {
        value: { education: [], experience: [], skills: [], languages: [] },
        onChange() {},
      },
      { navigator: { languages: [locale] } },
    );
    assert.equal(view.find((node) => node.type === "h2").props.children, expected.heading);
    assert.equal(
      view.find((node) => node.type === "p" && node.props.children === expected.emptyEducation)?.props.children,
      expected.emptyEducation,
    );
  }

  let current = { education: [], experience: [], skills: [], languages: [] };
  let view;
  const onChange = (next) => {
    current = next;
    view.setProps({ value: current, onChange });
  };
  view = createComponent(
    "components/ProfileCvSections.tsx",
    () => Promise.resolve(),
    false,
    { value: current, onChange },
  );

  const buttonByText = (text) => view.find((node) => node.type === "button" && node.props.children === text);
  const inputByLabel = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label).props.children[1];

  buttonByText("Add education").props.onClick();
  assert.equal(current.education.length, 1);
  inputByLabel("Degree").props.onChange({ target: { value: "B.S. in CS" } });
  inputByLabel("Institution").props.onChange({ target: { value: "IFSul" } });
  inputByLabel("Location").props.onChange({ target: { value: "Pelotas" } });
  inputByLabel("Period").props.onChange({ target: { value: "2021 - 2025" } });
  inputByLabel("Thesis, advisor, or details").props.onChange({ target: { value: "Advisor: Prof. Ada" } });
  assert.deepEqual(JSON.parse(JSON.stringify(current.education[0])), {
    degree: "B.S. in CS",
    institution: "IFSul",
    location: "Pelotas",
    period: "2021 - 2025",
    details: "Advisor: Prof. Ada",
  });

  buttonByText("Add experience").props.onClick();
  assert.equal(current.experience.length, 1);
  inputByLabel("Role").props.onChange({ target: { value: "Researcher" } });
  inputByLabel("Organization").props.onChange({ target: { value: "Certdex Lab" } });
  inputByLabel("Highlights (one per line)").props.onChange({ target: { value: "Built search\nWrote tests" } });
  assert.equal(current.experience[0].role, "Researcher");
  assert.equal(current.experience[0].highlightsText, "Built search\nWrote tests");

  buttonByText("Add skill group").props.onClick();
  assert.equal(current.skills.length, 1);
  inputByLabel("Category").props.onChange({ target: { value: "Backend" } });
  inputByLabel("Skills (separated by commas)").props.onChange({ target: { value: "Rust, SQLite" } });
  assert.deepEqual(JSON.parse(JSON.stringify(current.skills[0])), { category: "Backend", itemsText: "Rust, SQLite" });

  buttonByText("Add language").props.onClick();
  assert.equal(current.languages.length, 1);
  inputByLabel("Language").props.onChange({ target: { value: "Portuguese" } });
  inputByLabel("Proficiency").props.onChange({ target: { value: "Native" } });
  assert.deepEqual(JSON.parse(JSON.stringify(current.languages[0])), { language: "Portuguese", proficiency: "Native" });

  assert.equal(view.find((node) => node.type === "select"), undefined);
  assert.equal(view.find((node) => (node.type === "input" || node.type === "textarea") && node.props.required), undefined);

  for (let i = 0; i < 4; i++) {
    buttonByText("Remove").props.onClick();
  }
  assert.deepEqual(JSON.parse(JSON.stringify(current)), { education: [], experience: [], skills: [], languages: [] });
});

test("detects profile and resume changes independently without cross-triggering", () => {
  const base = toProfileFormData({
    name: "Ada",
    email: "ada@example.com",
    phone: "123",
    city: "Pelotas",
    state: "RS",
    country: "Brazil",
    github: "ada",
    linkedin: "",
    orcid: "",
    website: "",
    professional_summary: "Summary",
    academic_summary: "",
    documents_dir: "~/Certdex",
    headline: "Engineer",
    google_scholar: "",
    additional_info: "",
    education: [{ degree: "B.S.", institution: "IFSul", location: "Pelotas", period: "2024", details: "" }],
    experience: [],
    skills: [{ category: "Core", items: ["Rust"] }],
    languages: [],
  });

  assert.equal(hasProfileChanges(base, base), false);
  assert.equal(hasResumeChanges(base, base), false);

  const profileChanged = { ...base, github: "ada-dev" };
  assert.equal(hasProfileChanges(profileChanged, base), true);
  assert.equal(hasResumeChanges(profileChanged, base), false);

  const resumeChanged = { ...base, headline: "Principal Engineer" };
  assert.equal(hasProfileChanges(resumeChanged, base), false);
  assert.equal(hasResumeChanges(resumeChanged, base), true);

  const skillsChanged = { ...base, skills: [{ category: "Core", itemsText: "Rust, TypeScript" }] };
  assert.equal(hasProfileChanges(skillsChanged, base), false);
  assert.equal(hasResumeChanges(skillsChanged, base), true);

  const saved = toProfileSavePayload(skillsChanged);
  assert.deepEqual(saved.skills, [{ category: "Core", items: ["Rust", "TypeScript"] }]);
});

test("seeds legacy CV content into fallback locale, tracks per-locale changes, and identifies fallback locales", () => {
  const seeded = toProfileFormData({
    name: "Ada",
    email: "ada@example.com",
    phone: "123",
    city: "Pelotas",
    state: "RS",
    country: "Brazil",
    github: "",
    linkedin: "",
    orcid: "",
    website: "",
    professional_summary: "Resumo legado",
    academic_summary: "",
    documents_dir: "",
    headline: "Engenheira",
  }, "pt-BR");

  assert.equal(seeded.cv_translations["pt-BR"].headline, "Engenheira");
  assert.equal(seeded.cv_translations["pt-BR"].professional_summary, "Resumo legado");
  assert.equal(seeded.cv_translations.en.headline, "");
  assert.deepEqual(getCvFallbackLocales(seeded), ["en", "es-UY"]);

  const editedEn = updateProfileLocaleCv(
    seeded,
    "en",
    { ...emptyCvContentForm(), headline: "Engineer", professional_summary: "Legacy summary" },
    "pt-BR",
  );
  assert.equal(hasResumeChanges(editedEn, seeded), true);
  assert.equal(editedEn.headline, "Engenheira");
  assert.deepEqual(getCvFallbackLocales(editedEn), ["es-UY"]);

  const synced = applyCvTranslationsToTopLevel(editedEn, "en");
  assert.equal(synced.headline, "Engineer");
  assert.equal(toProfileSavePayload(synced).cv_translations.en.headline, "Engineer");
  assert.equal(toProfileSavePayload(synced).cv_translations["pt-BR"].headline, "Engenheira");
});
