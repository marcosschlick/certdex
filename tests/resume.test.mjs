import test from "node:test";
import assert from "node:assert/strict";
import { createComponent } from "./componentHarness.mjs";

const baseProfile = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  phone: "555-0100",
  city: "Pelotas",
  state: "Rio Grande do Sul",
  country: "Brazil",
  github: "ada",
  linkedin: "https://linkedin.com/in/ada",
  orcid: "0000-0001-2345-6789",
  google_scholar: "https://scholar.example.com/ada",
  website: "https://ada.example.com",
  documents_dir: "~/Certdex",
  headline: "",
  professional_summary: "",
  academic_summary: "",
  additional_info: "",
  education: [],
  experience: [],
  skills: [],
  languages: [],
};

test("renders CV generator, resume text fields, and structured CV sections without identity or link fields", async () => {
  for (const [locale, expected] of [
    ["en", { title: "Resume", headline: "Headline", additional: "Additional information" }],
    ["pt-BR", { title: "Currículo", headline: "Título profissional", additional: "Informações adicionais" }],
    ["es-UY", { title: "Currículum", headline: "Titular", additional: "Información adicional" }],
  ]) {
    const view = createComponent(
      "Resume",
      (command) => {
        if (command === "get_profile") return Promise.resolve(baseProfile);
        throw new Error(command);
      },
      true,
      {},
      { navigator: { languages: [locale] } },
    );
    view.find(() => false);
    await new Promise(setImmediate);

    assert.equal(view.find((node) => node.type === "h1").props.children, expected.title);
    assert.ok(view.find((node) => node.type?.name === "CvGenerator"));
    assert.ok(view.find((node) => node.type?.name === "ProfileCvSections"));
    assert.ok(view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === expected.headline));
    assert.ok(view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === expected.additional));
    assert.equal(view.find((node) => node.type?.name === "FilePicker"), undefined);
    assert.equal(view.find((node) => node.type?.name === "ProfileLocation"), undefined);
    for (const hidden of ["Name", "Email", "Phone", "GitHub", "Google Scholar", "Documents folder"]) {
      assert.equal(
        view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === hidden),
        undefined,
      );
    }
  }
});

test("edits resume fields and CV lists, normalizes payload, and preserves profile base and link fields", async () => {
  let savedProfile;
  const view = createComponent("Resume", (command, args) => {
    if (command === "get_profile") return Promise.resolve(baseProfile);
    if (command === "save_profile") {
      savedProfile = args.profile;
      return Promise.resolve();
    }
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);

  const field = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label).props.children[1];
  field("Headline").props.onChange({ target: { value: "Software Engineer | Researcher" } });
  field("Professional summary").props.onChange({ target: { value: "Builds local-first tools." } });
  field("Academic summary").props.onChange({ target: { value: "Researches document indexing." } });
  field("Additional information").props.onChange({ target: { value: "Open source contributor" } });

  const cvSections = () => view.find((node) => node.type?.name === "ProfileCvSections");
  cvSections().props.onChange({
    education: [
      { degree: " B.S. in Systems Analysis ", institution: " IFSul ", location: "Pelotas", period: "2022 - 2026", details: "" },
      { degree: "  ", institution: "", location: "", period: "", details: "" },
    ],
    experience: [
      { role: " Researcher ", organization: "IFSul Lab", period: "2024 - 2026", highlightsText: " Built PDF pipeline \n\n Integrated local LLM " },
    ],
    skills: [
      { category: " Languages ", itemsText: " Rust , TypeScript , " },
      { category: "", itemsText: "   " },
    ],
    languages: [
      { language: " Portuguese ", proficiency: " Native " },
    ],
  });

  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(JSON.stringify(savedProfile)), {
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "555-0100",
    city: "Pelotas",
    state: "Rio Grande do Sul",
    country: "Brazil",
    github: "ada",
    linkedin: "https://linkedin.com/in/ada",
    orcid: "0000-0001-2345-6789",
    google_scholar: "https://scholar.example.com/ada",
    website: "https://ada.example.com",
    documents_dir: "~/Certdex",
    headline: "Software Engineer | Researcher",
    professional_summary: "Builds local-first tools.",
    academic_summary: "Researches document indexing.",
    additional_info: "Open source contributor",
    education: [
      { degree: "B.S. in Systems Analysis", institution: "IFSul", location: "Pelotas", period: "2022 - 2026", details: "" },
    ],
    experience: [
      { role: "Researcher", organization: "IFSul Lab", period: "2024 - 2026", highlights: ["Built PDF pipeline", "Integrated local LLM"] },
    ],
    skills: [
      { category: "Languages", items: ["Rust", "TypeScript"] },
    ],
    languages: [
      { language: "Portuguese", proficiency: "Native" },
    ],
  });
  assert.equal("highlightsText" in savedProfile.experience[0], false);
  assert.equal("itemsText" in savedProfile.skills[0], false);
  assert.equal(cvSections().props.value.education.length, 1);
  assert.equal(cvSections().props.value.skills.length, 1);
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Resume saved.");
});

test("shows sticky save bar only when resume has unsaved changes and retains it on save error", async () => {
  let shouldFail = false;
  const view = createComponent("Resume", (command) => {
    if (command === "get_profile") return Promise.resolve(baseProfile);
    if (command === "save_profile") return shouldFail ? Promise.reject("database.error") : Promise.resolve();
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);

  const stickyBar = () => view.find((node) => typeof node.props?.className === "string" && node.props.className.includes("sticky-save-bar"));
  const unsavedLabel = () => view.find((node) => node.type === "span" && node.props.className === "sticky-save-label");
  const field = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label).props.children[1];

  assert.equal(stickyBar(), undefined);
  assert.equal(unsavedLabel(), undefined);

  field("Headline").props.onChange({ target: { value: "Principal Engineer" } });
  assert.ok(stickyBar());
  assert.equal(unsavedLabel().props.children, "Unsaved changes");

  field("Headline").props.onChange({ target: { value: "" } });
  assert.equal(stickyBar(), undefined);

  const cvSections = () => view.find((node) => node.type?.name === "ProfileCvSections");
  cvSections().props.onChange({
    education: [],
    experience: [],
    skills: [],
    languages: [{ language: "Spanish", proficiency: "Fluent" }],
  });
  assert.ok(stickyBar());

  shouldFail = true;
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  assert.ok(stickyBar());
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "A database error occurred. Please try again.");

  shouldFail = false;
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  assert.equal(stickyBar(), undefined);
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Resume saved.");
});
