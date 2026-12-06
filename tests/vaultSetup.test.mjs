import assert from "node:assert/strict";
import test from "node:test";
import { createComponent } from "./componentHarness.mjs";

test("SetupLanguageBar renders all supported locales and updates storage on selection", () => {
  const view = createComponent(
    "components/SetupLanguageBar.tsx",
    () => Promise.resolve(),
    false,
    {},
    { navigator: { languages: ["en"] } },
  );

  const radio = (label) => view.find((node) => node.type === "button" && node.props.role === "radio" && node.props.children === label);
  assert.equal(radio("English").props["aria-checked"], true);
  assert.equal(radio("Português (Brasil)").props["aria-checked"], false);
  assert.equal(radio("Español (Uruguay)").props["aria-checked"], false);

  radio("Português (Brasil)").props.onClick();
  assert.equal(view.storage.getItem("certdex.locale"), "pt-BR");
  assert.equal(radio("Português (Brasil)").props["aria-checked"], true);
  assert.equal(radio("English").props["aria-checked"], false);
});

test("VaultSetup previews resolved Certdex folder without nesting, validates path, and opens picked folders", async () => {
  const calls = [];
  let selected;
  let pickedPath = "/home/ada/Documents/Certdex";
  let selectError = null;
  const view = createComponent(
    "components/VaultSetup.tsx",
    (command, args) => {
      calls.push({ command, args });
      if (command === "pick_vault_folder") return Promise.resolve(pickedPath);
      if (command === "select_vault") {
        if (selectError) return Promise.reject(selectError);
        return Promise.resolve({ vault_path: args.path, profile_complete: true });
      }
      throw new Error(command);
    },
    false,
    {
      defaultPath: "/home/ada",
      missingVaultPath: "/missing/Certdex",
      onSelect(result) { selected = result; },
    },
    { navigator: { languages: ["en"] } },
  );

  const input = () => view.find((node) => node.type === "input" && node.props.name === "vault_path");
  const hint = () => view.find((node) => node.type === "p" && node.props.className === "cv-hint");
  const fieldError = () => view.find((node) => node.type === "span" && node.props.className === "field-error");
  const chooseBtn = () => view.find((node) => node.type === "button" && node.props.children === "Choose folder");

  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "alert").props.children,
    "Previous folder not found: /missing/Certdex. Choose or reopen your Certdex folder.",
  );
  assert.equal(hint().props.children, "Active Certdex folder: /home/ada/Certdex");

  input().props.onChange({ target: { value: "relative/folder" } });
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.equal(input().props["aria-invalid"], "true");
  assert.equal(fieldError().props.children, "The folder path must be an absolute path or start with ~/.");

  await chooseBtn().props.onClick();
  assert.equal(input().props.value, "/home/ada/Documents/Certdex");
  assert.equal(hint().props.children, "Active Certdex folder: /home/ada/Documents/Certdex");
  assert.equal(fieldError(), undefined);

  selectError = "vault.create_failed";
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "alert" && !node.props.children.includes("/missing/Certdex")).props.children,
    "Could not prepare the selected Certdex folder.",
  );

  selectError = null;
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.deepEqual(JSON.parse(JSON.stringify(selected)), {
    vault_path: "/home/ada/Documents/Certdex",
    profile_complete: true,
  });
  assert.equal(calls.filter((c) => c.command === "select_vault").length, 2);
});
