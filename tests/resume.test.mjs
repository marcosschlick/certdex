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
      {
        degree_level: "bachelor",
        degree: " Systems Analysis ",
        institution: " IFSul ",
        location: "Pelotas",
        start_date: "2022-03",
        end_date: "2026-12",
        is_current: false,
        period: "",
        details: "",
      },
    ],
    experience: [
      {
        role: " Researcher ",
        organization: "IFSul Lab",
        start_date: "2024-02",
        end_date: "",
        is_current: true,
        period: "",
        highlightsText: " Built PDF pipeline \n\n Integrated local LLM ",
      },
    ],
    skills: [
      { category: " Languages ", itemsText: " Rust , TypeScript , " },
    ],
    languages: [
      {
        language: "pt",
        custom_language: "",
        is_native: true,
        comprehension: "",
        speaking: "",
        reading: "",
        writing: "",
        proficiency: "",
      },
    ],
  });

  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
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
      {
        degree_level: "bachelor",
        degree: "Systems Analysis",
        institution: "IFSul",
        location: "Pelotas",
        start_date: "2022-03",
        end_date: "2026-12",
        is_current: false,
        period: "",
        details: "",
      },
    ],
    experience: [
      {
        role: "Researcher",
        organization: "IFSul Lab",
        start_date: "2024-02",
        end_date: "",
        is_current: true,
        period: "",
        highlights: ["Built PDF pipeline", "Integrated local LLM"],
      },
    ],
    skills: [
      { category: "Languages", items: ["Rust", "TypeScript"] },
    ],
    languages: [
      {
        language: "pt",
        custom_language: "",
        is_native: true,
        comprehension: "",
        speaking: "",
        reading: "",
        writing: "",
        proficiency: "",
      },
    ],
    cv_translations: {
      en: {
        headline: "Software Engineer | Researcher",
        professional_summary: "Builds local-first tools.",
        academic_summary: "Researches document indexing.",
        additional_info: "Open source contributor",
        education: [
          {
            degree_level: "bachelor",
            degree: "Systems Analysis",
            institution: "IFSul",
            location: "Pelotas",
            start_date: "2022-03",
            end_date: "2026-12",
            is_current: false,
            period: "",
            details: "",
          },
        ],
        experience: [
          {
            role: "Researcher",
            organization: "IFSul Lab",
            start_date: "2024-02",
            end_date: "",
            is_current: true,
            period: "",
            highlights: ["Built PDF pipeline", "Integrated local LLM"],
          },
        ],
        skills: [
          { category: "Languages", items: ["Rust", "TypeScript"] },
        ],
        languages: [
          {
            language: "pt",
            custom_language: "",
            is_native: true,
            comprehension: "",
            speaking: "",
            reading: "",
            writing: "",
            proficiency: "",
          },
        ],
      },
      "pt-BR": {
        headline: "",
        professional_summary: "",
        academic_summary: "",
        additional_info: "",
        education: [],
        experience: [],
        skills: [],
        languages: [],
      },
      "es-UY": {
        headline: "",
        professional_summary: "",
        academic_summary: "",
        additional_info: "",
        education: [],
        experience: [],
        skills: [],
        languages: [],
      },
    },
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
  const cvGen = () => view.find((node) => node.type?.name === "CvGenerator");
  const field = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label).props.children[1];

  assert.equal(stickyBar(), undefined);
  assert.equal(unsavedLabel(), undefined);
  assert.equal(cvGen().props.hasUnsavedChanges, false);

  field("Headline").props.onChange({ target: { value: "Principal Engineer" } });
  assert.ok(stickyBar());
  assert.equal(unsavedLabel().props.children, "Unsaved changes");
  assert.equal(cvGen().props.hasUnsavedChanges, true);

  field("Headline").props.onChange({ target: { value: "" } });
  assert.equal(stickyBar(), undefined);
  assert.equal(cvGen().props.hasUnsavedChanges, false);

  const cvSections = () => view.find((node) => node.type?.name === "ProfileCvSections");
  cvSections().props.onChange({
    education: [],
    experience: [],
    skills: [],
    languages: [{
      language: "es",
      custom_language: "",
      is_native: true,
      comprehension: "",
      speaking: "",
      reading: "",
      writing: "",
      proficiency: "",
    }],
  });
  assert.ok(stickyBar());

  shouldFail = true;
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.ok(stickyBar());
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "alert").props.children, "A database error occurred. Please try again.");

  shouldFail = false;
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.equal(stickyBar(), undefined);
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Resume saved.");
});

test("edits language tabs independently, translates via Ollama into editable fields before saving, and passes fallback locales", async () => {
  const calls = [];
  let savedProfile;
  let resolveTranslation;
  let translationCalls = 0;

  const view = createComponent("Resume", (command, args) => {
    calls.push({ command, args });
    if (command === "get_profile") {
      return Promise.resolve({
        ...baseProfile,
        cv_translations: {
          "pt-BR": {
            headline: "Engenheira de Software",
            professional_summary: "Construindo ferramentas locais.",
            academic_summary: "",
            additional_info: "",
            education: [{ degree_level: "technologist", degree: "ADS", institution: "IFSul", location: "Pelotas", period: "2022 - 2026", details: "" }],
            experience: [],
            skills: [{ category: "Linguagens", items: ["Rust"] }],
            languages: [{ language: "Português", proficiency: "Nativo" }],
          },
          en: {
            headline: "",
            professional_summary: "",
            academic_summary: "",
            additional_info: "",
            education: [],
            experience: [],
            skills: [],
            languages: [],
          },
          "es-UY": {
            headline: "",
            professional_summary: "",
            academic_summary: "",
            additional_info: "",
            education: [],
            experience: [],
            skills: [],
            languages: [],
          },
        },
      });
    }
    if (command === "translate_cv_content") {
      translationCalls += 1;
      if (translationCalls === 1) {
        return new Promise((resolve) => {
          resolveTranslation = resolve;
        });
      }
      return Promise.reject("ollama.model_missing");
    }
    if (command === "save_profile") {
      savedProfile = args.profile;
      return Promise.resolve();
    }
    throw new Error(command);
  }, true, {}, { navigator: { languages: ["pt-BR"] } });

  view.find(() => false);
  await new Promise(setImmediate);

  const tabButton = (label) => view.find((node) => node.type === "button" && node.props.role === "tab" && node.props.children === label);
  const buttonText = (node) => Array.isArray(node.props.children)
    ? node.props.children.map((child) => (typeof child === "string" ? child : child?.props?.children ?? "")).join("")
    : node.props.children;
  const buttonByText = (text) => view.find((node) => node.type === "button" && buttonText(node) === text);
  const field = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label).props.children[1];
  const cvGen = () => view.find((node) => node.type?.name === "CvGenerator");

  assert.equal(tabButton("Português").props["aria-selected"], true);
  assert.equal(field("Título profissional").props.value, "Engenheira de Software");
  assert.deepEqual(JSON.parse(JSON.stringify(cvGen().props.fallbackLocales)), ["en", "es-UY"]);
  assert.equal(buttonByText("Traduzir com IA").props.disabled, true);

  tabButton("English").props.onClick();
  assert.equal(tabButton("English").props["aria-selected"], true);
  assert.equal(field("Título profissional").props.value, "");

  const translateBtn = buttonByText("Traduzir com IA a partir de Português");
  assert.equal(translateBtn.props.disabled, false);

  const pending = translateBtn.props.onClick();
  const loadingBtn = buttonByText("Traduzindo…");
  assert.ok(loadingBtn);
  assert.equal(loadingBtn.props.disabled, true);
  assert.equal(cvGen().props.disabled, true);

  resolveTranslation({
    headline: "Software Engineer",
    professional_summary: "Building local-first tools.",
    academic_summary: "",
    additional_info: "",
    education: [{ degree_level: "bachelor", degree: "B.S. in Systems Analysis", institution: "IFSul", location: "Pelotas", period: "2022 - 2026", details: "" }],
    experience: [],
    skills: [{ category: "Languages", items: ["Rust"] }],
    languages: [{ language: "Portuguese", proficiency: "Native" }],
  });
  await pending;

  assert.equal(savedProfile, undefined);
  assert.equal(field("Título profissional").props.value, "Software Engineer");
  assert.equal(field("Resumo profissional").props.value, "Building local-first tools.");
  assert.deepEqual(JSON.parse(JSON.stringify(cvGen().props.fallbackLocales)), ["es-UY"]);
  assert.ok(view.find((node) => node.type === "span" && node.props.className === "sticky-save-label"));
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "status" && node.props.children === "Conteúdo traduzido. Revise os campos antes de salvar as alterações.").props.children,
    "Conteúdo traduzido. Revise os campos antes de salvar as alterações.",
  );

  field("Título profissional").props.onChange({ target: { value: "Senior Software Engineer" } });
  tabButton("Español").props.onClick();
  await buttonByText("Traduzir com IA a partir de Português").props.onClick();
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "alert").props.children,
    "O modelo qwen3.5:2b não está instalado no Ollama.",
  );

  field("Título profissional").props.onChange({ target: { value: "Ingeniera de Software" } });
  assert.deepEqual(JSON.parse(JSON.stringify(cvGen().props.fallbackLocales)), []);

  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  assert.equal(savedProfile.cv_translations["pt-BR"].headline, "Engenheira de Software");
  assert.equal(savedProfile.cv_translations.en.headline, "Senior Software Engineer");
  assert.equal(savedProfile.cv_translations["es-UY"].headline, "Ingeniera de Software");
  assert.equal(calls.find((call) => call.command === "translate_cv_content").args.sourceLocale, "pt-BR");
  assert.equal(calls.find((call) => call.command === "translate_cv_content").args.targetLocale, "en");
});

test("blocks saving incomplete CV entries, highlights errors, and switches to hidden invalid language tabs", async () => {
  let saves = 0;
  const view = createComponent("Resume", (command) => {
    if (command === "get_profile") return Promise.resolve(baseProfile);
    if (command === "save_profile") { saves += 1; return Promise.resolve(); }
    throw new Error(command);
  }, true, {}, { navigator: { languages: ["en"] } });

  view.find(() => false);
  await new Promise(setImmediate);

  const tabButton = (label) => view.find((node) => node.type === "button" && node.props.role === "tab" && node.props.children === label);
  const cvSections = () => view.find((node) => node.type?.name === "ProfileCvSections");

  cvSections().props.onChange({
    education: [],
    experience: [],
    skills: [],
    languages: [{
      language: "",
      custom_language: "",
      is_native: false,
      comprehension: "poor",
      speaking: "",
      reading: "",
      writing: "",
      proficiency: "",
    }],
  });

  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.equal(saves, 0);
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "alert").props.children,
    "Fix the highlighted fields before saving.",
  );
  assert.equal(tabButton("English").props["data-has-error"], "true");
  assert.equal(cvSections().props.errors["languages.0.language"], "validation.required");
  assert.equal(cvSections().props.errors["languages.0.speaking"], "validation.required");

  tabButton("Português").props.onClick();
  assert.equal(tabButton("Português").props["aria-selected"], true);

  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.equal(saves, 0);
  assert.equal(tabButton("English").props["aria-selected"], true);
  assert.equal(tabButton("English").props["data-has-error"], "true");
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "alert").props.children,
    "Fix the highlighted fields in this language tab before saving.",
  );

  cvSections().props.onChange({
    education: [],
    experience: [],
    skills: [],
    languages: [{
      language: "pt",
      custom_language: "",
      is_native: true,
      comprehension: "",
      speaking: "",
      reading: "",
      writing: "",
      proficiency: "",
    }],
  });
  assert.equal(tabButton("English").props["data-has-error"], undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(cvSections().props.errors)), {});

  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.equal(saves, 1);
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Resume saved.");
});
