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
    experience: [{ role: "PI", organization: "Lab", period: "2024 - Atual", highlights: ["Line A", "Line B"] }],
    skills: [{ category: "Core", items: ["Rust", "LaTeX"] }],
    languages: [{ language: "English", proficiency: "Fluent" }, { language: "Portuguese", proficiency: "Native" }],
  });

  assert.equal(form.google_scholar, "");
  assert.equal(form.additional_info, "");
  assert.equal(form.education[0].start_date, "2024");
  assert.equal(form.education[0].period, "");
  assert.equal(form.experience[0].start_date, "2024");
  assert.equal(form.experience[0].is_current, true);
  assert.equal(form.experience[0].highlightsText, "Line A\nLine B");
  assert.equal(form.skills[0].itemsText, "Rust, LaTeX");
  assert.equal(form.languages[0].language, "en");
  assert.equal(form.languages[0].proficiency, "Fluent");
  assert.equal(form.languages[1].language, "pt");
  assert.equal(form.languages[1].is_native, true);

  const payload = toProfileCvPayload({
    headline: "Lead Engineer",
    google_scholar: "https://scholar.example.com/id",
    additional_info: "Reviewer",
    education: [
      {
        degree_level: "bachelor",
        degree: " Systems Analysis ",
        institution: " IFSul ",
        location: " Pelotas ",
        start_date: " 2020-03 ",
        end_date: " 2024-12 ",
        is_current: true,
        period: " legacy ",
        details: " ",
      },
      emptyEducationEntry(),
    ],
    experience: [
      {
        role: " ",
        organization: " ",
        start_date: "",
        end_date: "",
        is_current: false,
        period: " ",
        highlightsText: " Delivered feature \r\n ",
      },
      emptyExperienceEntry(),
    ],
    skills: [
      { category: " Tools ", itemsText: " Git , Docker , " },
      emptySkillGroup(),
    ],
    languages: [
      {
        language: " es ",
        custom_language: " Ignored ",
        is_native: true,
        comprehension: "well",
        speaking: "well",
        reading: "well",
        writing: "well",
        proficiency: " Native ",
      },
      {
        language: "other",
        custom_language: " Guarani ",
        is_native: false,
        comprehension: "well",
        speaking: "fair",
        reading: "well",
        writing: "poor",
        proficiency: "",
      },
      { ...emptyLanguageEntry(), language: "other" },
    ],
  });

  assert.deepEqual(payload, {
    headline: "Lead Engineer",
    google_scholar: "https://scholar.example.com/id",
    additional_info: "Reviewer",
    education: [{
      degree_level: "bachelor",
      degree: "Systems Analysis",
      institution: "IFSul",
      location: "Pelotas",
      start_date: "2020-03",
      end_date: "",
      is_current: true,
      period: "",
      details: "",
    }],
    experience: [{
      role: "",
      organization: "",
      start_date: "",
      end_date: "",
      is_current: false,
      period: "",
      highlights: ["Delivered feature"],
    }],
    skills: [{ category: "Tools", items: ["Git", "Docker"] }],
    languages: [
      {
        language: "es",
        custom_language: "",
        is_native: true,
        comprehension: "",
        speaking: "",
        reading: "",
        writing: "",
        proficiency: "",
      },
      {
        language: "other",
        custom_language: "Guarani",
        is_native: false,
        comprehension: "well",
        speaking: "fair",
        reading: "well",
        writing: "poor",
        proficiency: "",
      },
    ],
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
  const labelNode = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label);
  const controlByLabel = (label) => labelNode(label).props.children[1];
  const selectByAria = (label) => view.find((node) => node.type === "select" && node.props["aria-label"] === label);
  const checkboxByText = (text) => view.find((node) => node.type === "label" && node.props.className === "cv-checkbox" && node.props.children?.[1]?.props?.children === text).props.children[0];

  buttonByText("Add education").props.onClick();
  assert.equal(current.education.length, 1);
  assert.equal(selectByAria("Start date — Month").props.disabled, true);
  assert.equal(selectByAria("End date — Month").props.disabled, true);
  assert.equal(labelNode("Course / Field").props["data-required"], "true");

  controlByLabel("Degree level").props.onChange({ target: { value: "high_school" } });
  assert.equal(labelNode("Course / Field").props["data-required"], undefined);

  controlByLabel("Degree level").props.onChange({ target: { value: "technologist" } });
  controlByLabel("Course / Field").props.onChange({ target: { value: "Systems Analysis" } });
  controlByLabel("Institution").props.onChange({ target: { value: "IFSul" } });
  controlByLabel("Location").props.onChange({ target: { value: "Pelotas" } });
  selectByAria("Start date — Year").props.onChange({ target: { value: "2021" } });
  assert.equal(selectByAria("Start date — Month").props.disabled, false);
  selectByAria("Start date — Month").props.onChange({ target: { value: "03" } });
  selectByAria("End date — Year").props.onChange({ target: { value: "2025" } });
  checkboxByText("In progress").props.onChange({ target: { checked: true } });
  assert.equal(selectByAria("End date — Year").props.disabled, true);
  controlByLabel("Thesis, advisor, or details").props.onChange({ target: { value: "Advisor: Prof. Ada" } });
  assert.deepEqual(JSON.parse(JSON.stringify(current.education[0])), {
    degree_level: "technologist",
    degree: "Systems Analysis",
    institution: "IFSul",
    location: "Pelotas",
    start_date: "2021-03",
    end_date: "",
    is_current: true,
    period: "",
    details: "Advisor: Prof. Ada",
  });

  buttonByText("Add experience").props.onClick();
  assert.equal(current.experience.length, 1);
  controlByLabel("Role").props.onChange({ target: { value: "Researcher" } });
  controlByLabel("Organization").props.onChange({ target: { value: "Certdex Lab" } });
  checkboxByText("I currently work here").props.onChange({ target: { checked: true } });
  controlByLabel("Highlights (one per line)").props.onChange({ target: { value: "Built search\nWrote tests" } });
  assert.equal(current.experience[0].role, "Researcher");
  assert.equal(current.experience[0].is_current, true);
  assert.equal(current.experience[0].highlightsText, "Built search\nWrote tests");

  buttonByText("Add skill group").props.onClick();
  assert.equal(current.skills.length, 1);
  controlByLabel("Category").props.onChange({ target: { value: "Backend" } });
  controlByLabel("Skills (separated by commas)").props.onChange({ target: { value: "Rust, SQLite" } });
  assert.deepEqual(JSON.parse(JSON.stringify(current.skills[0])), { category: "Backend", itemsText: "Rust, SQLite" });

  buttonByText("Add language").props.onClick();
  assert.equal(current.languages.length, 1);
  controlByLabel("Language").props.onChange({ target: { value: "other" } });
  controlByLabel("Other language").props.onChange({ target: { value: "Guarani" } });
  controlByLabel("Comprehension").props.onChange({ target: { value: "well" } });
  controlByLabel("Speaking").props.onChange({ target: { value: "fair" } });
  controlByLabel("Reading").props.onChange({ target: { value: "well" } });
  controlByLabel("Writing").props.onChange({ target: { value: "poor" } });
  assert.deepEqual(JSON.parse(JSON.stringify(current.languages[0])), {
    language: "other",
    custom_language: "Guarani",
    is_native: false,
    comprehension: "well",
    speaking: "fair",
    reading: "well",
    writing: "poor",
    proficiency: "",
  });

  checkboxByText("Native language").props.onChange({ target: { checked: true } });
  assert.equal(controlByLabel("Comprehension").props.disabled, true);
  assert.equal(current.languages[0].is_native, true);
  assert.equal(current.languages[0].comprehension, "");

  view.setProps({
    value: current,
    errors: {
      "education.0.degree": "validation.required",
      "skills.0.itemsText": "validation.required",
    },
    onChange,
  });
  assert.equal(controlByLabel("Course / Field").props["aria-invalid"], "true");
  assert.equal(labelNode("Course / Field").props.children[2].props.children, "Fill in this required field.");
  assert.equal(controlByLabel("Skills (separated by commas)").props["aria-invalid"], "true");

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
