import test from "node:test";
import assert from "node:assert/strict";
import { createComponent } from "./componentHarness.mjs";

const validPhone = "+55 53 99999-0000";

test("requires all valid profile fields during editing as well as setup and omits documents folder", async () => {
  for (const setup of [false, true]) {
    const profile = {
      name: "Name", email: "name@example.com", phone: validPhone, city: "City", state: "State", country: "Country",
      github: "", linkedin: "", orcid: "", website: "", professional_summary: "", academic_summary: "", documents_dir: "~/Legacy",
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
    const labelNode = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label);
    const input = (label) => labelNode(label).props.children[1];
    const propKey = { Name: "name", Email: "email", Phone: "phone" };
    for (const label of ["Name", "Email", "Phone"]) {
      assert.equal(input(label).props.required, true);
      assert.equal(labelNode(label).props["data-required"], "true");
      for (const value of ["", "  \t "]) {
        input(label).props.onChange({ target: { value } });
        await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
        assert.equal(saves, 0);
        assert.equal(view.find((node) => node.type === "p" && node.props.role === "alert").props.children, "Fix the highlighted fields before saving.");
        assert.equal(input(label).props["aria-invalid"], "true");
        assert.equal(labelNode(label).props.children[2].props.children, "Fill in this required field.");
      }
      input(label).props.onChange({ target: { value: profile[propKey[label]] } });
    }
    input("Email").props.onChange({ target: { value: "invalid" } });
    await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
    assert.equal(saves, 0);
    assert.equal(input("Email").props["aria-invalid"], "true");
    assert.equal(labelNode("Email").props.children[2].props.children, "Enter a valid email address.");
    input("Email").props.onChange({ target: { value: profile.email } });

    input("Phone").props.onChange({ target: { value: "123" } });
    await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
    assert.equal(saves, 0);
    assert.equal(input("Phone").props["aria-invalid"], "true");
    assert.equal(labelNode("Phone").props.children[2].props.children, "Enter a valid phone number with at least 6 digits.");
    input("Phone").props.onChange({ target: { value: profile.phone } });

    const location = () => view.find((node) => node.type?.name === "ProfileLocation");
    for (const field of ["city", "state", "country"]) {
      location().props.onChange({ ...location().props.value, [field]: "" });
      await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
      assert.equal(saves, 0);
      assert.equal(location().props.errors[field], "validation.required");
      location().props.onChange({ ...location().props.value, [field]: profile[field] });
    }
    assert.equal(input("Email").props.type, "email");
    assert.equal(view.find((node) => node.type?.name === "ProfileCvSections"), undefined);
    for (const absent of ["Documents folder", "Headline", "Professional summary", "Academic summary", "Additional information"]) {
      assert.equal(labelNode(absent), undefined);
    }
    if (!setup) {
      assert.ok(input("Google Scholar"));
      input("Website").props.onChange({ target: { value: "not a url" } });
      await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
      assert.equal(saves, 0);
      assert.equal(input("Website").props["aria-invalid"], "true");
      assert.equal(labelNode("Website").props.children[2].props.children, "Enter a valid URL.");
      input("Website").props.onChange({ target: { value: "" } });
    } else {
      assert.equal(labelNode("Google Scholar"), undefined);
    }
    await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
    assert.equal(saves, 1);
    assert.equal(savedProfile.documents_dir, "~/Legacy");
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

test("renders original photo preview when photoUrl is provided and hides photo card during setup", async () => {
  const profile = {
    name: "Name", email: "name@example.com", phone: validPhone, city: "City", state: "State", country: "Country",
    github: "", linkedin: "", orcid: "", website: "", professional_summary: "", academic_summary: "", documents_dir: "",
  };

  const withoutPhoto = createComponent(
    "Profile",
    (command) => {
      if (command === "get_profile") return Promise.resolve(profile);
      throw new Error(command);
    },
    true,
    { setup: false },
  );
  withoutPhoto.find(() => false);
  await new Promise(setImmediate);

  assert.equal(withoutPhoto.find((node) => node.type === "select"), undefined);
  assert.equal(
    withoutPhoto.find((node) => node.type === "svg" && node.props["aria-label"] === "No profile photo")?.type,
    "svg",
  );
  assert.equal(withoutPhoto.find((node) => node.type === "img"), undefined);

  const withPhoto = createComponent(
    "Profile",
    (command) => {
      if (command === "get_profile") return Promise.resolve(profile);
      throw new Error(command);
    },
    true,
    { setup: false, photoUrl: "blob:saved-photo" },
  );
  withPhoto.find(() => false);
  await new Promise(setImmediate);

  const previewImg = withPhoto.find((node) => node.type === "img" && node.props.alt === "Current profile photo");
  assert.ok(previewImg);
  assert.equal(previewImg.props.src, "blob:saved-photo");

  const setupView = createComponent(
    "Profile",
    (command) => {
      if (command === "get_profile") return Promise.resolve(profile);
      throw new Error(command);
    },
    true,
    { setup: true, photoUrl: "blob:saved-photo" },
  );
  setupView.find(() => false);
  await new Promise(setImmediate);

  assert.equal(setupView.find((node) => node.props?.className === "photo-field surface-panel"), undefined);
});

test("edits links while preserving existing CV data on save", async () => {
  const profile = {
    name: "Name", email: "name@example.com", phone: validPhone, city: "City", state: "State", country: "Country",
    github: "old-gh", linkedin: "", orcid: "", google_scholar: "", website: "", documents_dir: "",
    headline: "Software Engineer | Researcher",
    professional_summary: "Existing professional summary",
    academic_summary: "Existing academic summary",
    additional_info: "Open source contributor",
    education: [
      { degree: "B.S. in Systems Analysis", institution: "IFSul", location: "Pelotas", period: "2022 - 2026", details: "" },
    ],
    experience: [
      { role: "Researcher", organization: "IFSul Lab", period: "2024 - 2026", highlights: ["Built PDF pipeline"] },
    ],
    skills: [
      { category: "Languages", items: ["Rust", "TypeScript"] },
    ],
    languages: [
      { language: "Portuguese", proficiency: "Native" },
    ],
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
  input("GitHub").props.onChange({ target: { value: "new-gh" } });
  input("LinkedIn").props.onChange({ target: { value: "https://linkedin.com/in/ada" } });
  input("ORCID").props.onChange({ target: { value: "0000-0001-2345-6789" } });
  input("Google Scholar").props.onChange({ target: { value: "https://scholar.example.com/user" } });
  input("Website").props.onChange({ target: { value: "https://ada.example.com" } });

  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  const expectedEducation = [
    {
      degree_level: "",
      degree: "B.S. in Systems Analysis",
      institution: "IFSul",
      location: "Pelotas",
      start_date: "2022",
      end_date: "2026",
      is_current: false,
      period: "",
      details: "",
    },
  ];
  const expectedExperience = [
    {
      role: "Researcher",
      organization: "IFSul Lab",
      start_date: "2024",
      end_date: "2026",
      is_current: false,
      period: "",
      highlights: ["Built PDF pipeline"],
    },
  ];
  const expectedLanguages = [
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
  ];
  assert.deepEqual(JSON.parse(JSON.stringify(savedProfile)), {
    ...profile,
    education: expectedEducation,
    experience: expectedExperience,
    languages: expectedLanguages,
    github: "new-gh",
    linkedin: "https://linkedin.com/in/ada",
    orcid: "0000-0001-2345-6789",
    google_scholar: "https://scholar.example.com/user",
    website: "https://ada.example.com",
    cv_translations: {
      en: {
        headline: profile.headline,
        professional_summary: profile.professional_summary,
        academic_summary: profile.academic_summary,
        additional_info: profile.additional_info,
        education: expectedEducation,
        experience: expectedExperience,
        skills: profile.skills,
        languages: expectedLanguages,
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
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Profile saved.");
});

test("shows sticky save bar only when profile has unsaved changes", async () => {
  const profile = {
    name: "Name", email: "name@example.com", phone: validPhone, city: "City", state: "State", country: "Country",
    github: "", linkedin: "", orcid: "", google_scholar: "", website: "",
    professional_summary: "", academic_summary: "", documents_dir: "",
  };
  let shouldFail = false;
  const view = createComponent("Profile", (command) => {
    if (command === "get_profile") return Promise.resolve(profile);
    if (command === "save_profile") return shouldFail ? Promise.reject("database.error") : Promise.resolve();
    throw new Error(command);
  }, true, { setup: false });
  view.find(() => false);
  await new Promise(setImmediate);

  const stickyBar = () => view.find((node) => typeof node.props?.className === "string" && node.props.className.includes("sticky-save-bar"));
  const unsavedLabel = () => view.find((node) => node.type === "span" && node.props.className === "sticky-save-label");
  const input = (label) => view.find((node) => node.type === "label" && node.props.children?.[0]?.props?.children === label).props.children[1];

  assert.equal(stickyBar(), undefined);
  assert.equal(unsavedLabel(), undefined);

  input("Name").props.onChange({ target: { value: "Updated Name" } });
  assert.ok(stickyBar());
  assert.equal(unsavedLabel().props.children, "Unsaved changes");

  input("Name").props.onChange({ target: { value: "Name" } });
  assert.equal(stickyBar(), undefined);

  shouldFail = true;
  input("GitHub").props.onChange({ target: { value: "ada" } });
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.ok(stickyBar());
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "alert").props.children, "A database error occurred. Please try again.");

  shouldFail = false;
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.equal(stickyBar(), undefined);
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Profile saved.");
});

test("uploads profile photo as raw binary Uint8Array without JSON byte array conversion", async () => {
  const profile = {
    name: "Name", email: "name@example.com", phone: validPhone, city: "City", state: "State", country: "Country",
    github: "", linkedin: "", orcid: "", google_scholar: "", website: "",
    professional_summary: "", academic_summary: "", documents_dir: "",
  };
  let uploadedData;
  let photoChanged = 0;
  const view = createComponent("Profile", (command, args) => {
    if (command === "get_profile") return Promise.resolve(profile);
    if (command === "save_profile_photo") {
      uploadedData = args;
      return Promise.resolve();
    }
    throw new Error(command);
  }, true, { setup: false, onPhotoChange: () => { photoChanged += 1; } });
  view.find(() => false);
  await new Promise(setImmediate);

  const bytes = new Uint8Array([137, 80, 78, 71]);
  await view.find((node) => node.type?.name === "FilePicker").props.onSelect({
    name: "avatar.png",
    arrayBuffer: async () => bytes.buffer,
  });
  assert.ok(uploadedData instanceof Uint8Array);
  assert.deepEqual([...uploadedData], [137, 80, 78, 71]);
  assert.equal(photoChanged, 1);
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Profile photo saved.");
});

test("shows remove photo button only when a photo exists and removes the photo on click", async () => {
  const profile = {
    name: "Name", email: "name@example.com", phone: validPhone, city: "City", state: "State", country: "Country",
    github: "", linkedin: "", orcid: "", google_scholar: "", website: "",
    professional_summary: "", academic_summary: "", documents_dir: "",
  };
  let removeCalls = 0;
  let shouldFail = false;
  let photoChanged = 0;
  const view = createComponent("Profile", (command) => {
    if (command === "get_profile") return Promise.resolve(profile);
    if (command === "remove_profile_photo") {
      removeCalls += 1;
      return shouldFail ? Promise.reject("profile.photo_remove_failed") : Promise.resolve();
    }
    throw new Error(command);
  }, true, { setup: false, photoUrl: null, onPhotoChange: () => { photoChanged += 1; } });
  view.find(() => false);
  await new Promise(setImmediate);

  const removeButton = () => view.find((node) => node.type === "button" && node.props.children === "Remove");
  assert.equal(removeButton(), undefined);

  view.setProps({ setup: false, photoUrl: "blob:saved-photo", onPhotoChange: () => { photoChanged += 1; } });
  assert.ok(removeButton());

  shouldFail = true;
  await removeButton().props.onClick();
  assert.equal(removeCalls, 1);
  assert.equal(photoChanged, 0);
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "alert").props.children,
    "Could not remove the profile photo.",
  );

  shouldFail = false;
  await removeButton().props.onClick();
  assert.equal(removeCalls, 2);
  assert.equal(photoChanged, 1);
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "status").props.children,
    "Profile photo removed.",
  );
});
