import test from "node:test";
import assert from "node:assert/strict";
import { createComponent } from "./componentHarness.mjs";

test("requires all basic profile fields during editing as well as setup", async () => {
  for (const setup of [false, true]) {
    const profile = {
      name: "Name", email: "name@example.com", phone: "123", city: "City", state: "State", country: "Country",
      github: "", linkedin: "", orcid: "", website: "", professional_summary: "", academic_summary: "", documents_dir: "",
    };
    let savedProfile;
    let saves = 0;
    const view = createComponent("Profile", (command, args) => {
      if (command === "get_profile") return Promise.resolve(profile);
      if (command === "save_profile") { saves += 1; savedProfile = args.profile; return Promise.resolve(); }
      throw new Error(command);
    }, true, { setup });
    view.find(() => false);
    await new Promise(setImmediate);
    const input = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label).props.children[1];
    for (const label of ["Name", "Email", "Phone"]) {
      assert.equal(input(label).props.required, true);
      for (const value of ["", "  \t "]) {
        input(label).props.onChange({ target: { value } });
        await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
        assert.equal(saves, 0);
        assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Please complete all required profile fields.");
      }
      input(label).props.onChange({ target: { value: profile[label.toLowerCase()] } });
    }
    const location = () => view.find((node) => node.type?.name === "ProfileLocation");
    for (const field of ["city", "state", "country"]) {
      location().props.onChange({ ...location().props.value, [field]: "" });
      await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
      assert.equal(saves, 0);
      location().props.onChange({ ...location().props.value, [field]: profile[field] });
    }
    assert.equal(input("Email").props.type, "email");
    if (!setup) {
      input("Documents folder").props.onChange({ target: { value: "~/CustomCerts" } });
    } else {
      assert.equal(view.find((node) => node.type?.name === "ProfileCvSections"), undefined);
      for (const hiddenLabel of ["Headline", "Google Scholar", "Additional information"]) {
        assert.equal(
          view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === hiddenLabel),
          undefined,
        );
      }
    }
    await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    assert.equal(saves, 1);
    assert.equal(savedProfile.documents_dir, setup ? "" : "~/CustomCerts");
    assert.equal(savedProfile.postal_code, undefined);
    assert.equal(savedProfile.city, profile.city);
    assert.equal(savedProfile.state, profile.state);
    assert.equal(savedProfile.country, profile.country);
    assert.equal(savedProfile.headline, "");
    assert.equal(savedProfile.google_scholar, "");
    assert.equal(savedProfile.additional_info, "");
    assert.deepEqual(JSON.parse(JSON.stringify(savedProfile.education)), []);
    assert.deepEqual(JSON.parse(JSON.stringify(savedProfile.experience)), []);
    assert.deepEqual(JSON.parse(JSON.stringify(savedProfile.skills)), []);
    assert.deepEqual(JSON.parse(JSON.stringify(savedProfile.languages)), []);
  }
});

test("profile language selector defaults to system language, saves locally, and updates UI text", async () => {
  const profile = {
    name: "Name", email: "name@example.com", phone: "123", city: "City", state: "State", country: "Country",
    github: "", linkedin: "", orcid: "", website: "", professional_summary: "", academic_summary: "", documents_dir: "",
  };
  const view = createComponent(
    "Profile",
    (command) => {
      if (command === "get_profile") return Promise.resolve(profile);
      throw new Error(command);
    },
    true,
    { setup: false },
    { navigator: { languages: ["pt-BR"] } },
  );
  view.find(() => false);
  await new Promise(setImmediate);

  const languageSelect = () => view.find((node) => node.type === "select");
  assert.equal(languageSelect().props.value, "pt-BR");
  assert.equal(view.find((node) => node.type === "h1").props.children, "Perfil");

  languageSelect().props.onChange({ target: { value: "es-UY" } });
  assert.equal(view.storage.getItem("certdex.locale"), "es-UY");
  assert.equal(view.find((node) => node.type === "button" && node.props.type === "submit").props.children, "Guardar cambios");
});

test("edits optional CV fields and normalizes structured CV lists when saving profile", async () => {
  const profile = {
    name: "Name", email: "name@example.com", phone: "123", city: "City", state: "State", country: "Country",
    github: "", linkedin: "", orcid: "", website: "", professional_summary: "", academic_summary: "", documents_dir: "",
    headline: "", google_scholar: "", additional_info: "",
    education: [], experience: [], skills: [], languages: [],
  };
  let savedProfile;
  const view = createComponent("Profile", (command, args) => {
    if (command === "get_profile") return Promise.resolve(profile);
    if (command === "save_profile") { savedProfile = args.profile; return Promise.resolve(); }
    throw new Error(command);
  }, true, { setup: false });
  view.find(() => false);
  await new Promise(setImmediate);

  const input = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label).props.children[1];
  input("Headline").props.onChange({ target: { value: "Software Engineer | Researcher" } });
  input("Google Scholar").props.onChange({ target: { value: "https://scholar.example.com/user" } });
  input("Additional information").props.onChange({ target: { value: "Open source contributor" } });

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
    name: "Name",
    email: "name@example.com",
    phone: "123",
    city: "City",
    state: "State",
    country: "Country",
    github: "",
    linkedin: "",
    orcid: "",
    website: "",
    professional_summary: "",
    academic_summary: "",
    documents_dir: "",
    headline: "Software Engineer | Researcher",
    google_scholar: "https://scholar.example.com/user",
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
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Profile saved.");
});
