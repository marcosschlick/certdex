import assert from "node:assert/strict";
import test from "node:test";
import { createComponent } from "./componentHarness.mjs";

function buttonText(node) {
  const children = node.props?.children;
  if (typeof children === "string") return children;
  if (!Array.isArray(children)) return "";
  return children
    .map((child) => (typeof child === "string" ? child : child?.props?.children ?? ""))
    .join("");
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("gates workspace behind vault selection and profile setup, retries on load error, and switches pages", async () => {
  let statusCall = 0;
  const firstRequest = deferred();
  const app = createComponent("App.tsx", (command) => {
    if (command === "get_vault_status") {
      statusCall += 1;
      return statusCall === 1
        ? firstRequest.promise
        : Promise.resolve({
            vault_path: null,
            default_path: "/home/ada/Certdex",
            missing_vault_path: "/old/Certdex",
            profile_complete: false,
          });
    }
    if (command === "get_profile_photo") return Promise.resolve(null);
    throw new Error(command);
  }, true);

  assert.equal(app.find((node) => node.type === "p" && node.props.role === "status").props.children, "Loading profile…");

  firstRequest.reject(new Error("db error"));
  await new Promise(setImmediate);

  assert.equal(app.find((node) => node.type === "p" && node.props.role === "alert").props.children, "Could not load the profile.");
  app.find((node) => node.type === "button" && node.props.children === "Try again").props.onClick();
  app.find(() => false);
  await new Promise(setImmediate);

  assert.ok(app.find((node) => node.type?.name === "SetupLanguageBar"));
  const vaultSetup = app.find((node) => node.type?.name === "VaultSetup");
  assert.ok(vaultSetup);
  assert.equal(vaultSetup.props.defaultPath, "/home/ada/Certdex");
  assert.equal(vaultSetup.props.missingVaultPath, "/old/Certdex");

  vaultSetup.props.onSelect({ vault_path: "/home/ada/Certdex", profile_complete: false });
  await new Promise(setImmediate);

  assert.ok(app.find((node) => node.type?.name === "SetupLanguageBar"));
  const setupProfile = app.find((node) => node.type?.name === "Profile");
  assert.ok(setupProfile);
  assert.equal(setupProfile.props.setup, true);
  assert.ok(app.find((node) => node.type === "div" && node.props.className === "setup-vault-bar surface-panel"));

  app.find((node) => node.type === "button" && buttonText(node) === "Change folder").props.onClick();
  assert.ok(app.find((node) => node.type?.name === "VaultSetup"));

  app.find((node) => node.type?.name === "VaultSetup").props.onSelect({ vault_path: "/home/ada/Certdex", profile_complete: false });
  app.find((node) => node.type?.name === "Profile").props.onComplete();
  await new Promise(setImmediate);

  assert.ok(app.find((node) => node.type?.name === "Documents"));
  const settings = app.find((node) => node.type?.name === "SidebarSettings");
  assert.ok(settings);
  assert.equal(settings.props.vaultPath, "/home/ada/Certdex");
  assert.equal(app.find((node) => node.type === "button" && buttonText(node) === "Documents").props["aria-current"], "page");

  app.find((node) => node.type === "button" && buttonText(node) === "Resume").props.onClick();
  assert.ok(app.find((node) => node.type?.name === "Resume"));
  assert.equal(app.find((node) => node.type === "button" && buttonText(node) === "Resume").props["aria-current"], "page");

  app.find((node) => node.type === "button" && buttonText(node) === "Chat").props.onClick();
  assert.ok(app.find((node) => node.props?.className === "app app-chat"));
  assert.ok(app.find((node) => node.type?.name === "Chat"));
  assert.equal(app.find((node) => node.type === "button" && buttonText(node) === "Chat").props["aria-current"], "page");

  app.find((node) => node.type === "button" && buttonText(node) === "Profile").props.onClick();
  const profileView = app.find((node) => node.type?.name === "Profile");
  assert.ok(profileView);
  assert.equal(profileView.props.setup, undefined);
  assert.equal(profileView.props.photoUrl, null);
  assert.equal(app.find((node) => node.type === "button" && buttonText(node) === "Profile").props["aria-current"], "page");
});

test("loads profile photo blob URL, revokes previous URL on refresh/unmount, and switches vaults via SidebarSettings", async () => {
  let blobId = 0;
  const created = [];
  const revoked = [];
  const URLStub = {
    createObjectURL(blob) {
      const url = `blob:photo-${++blobId}`;
      created.push({ url, blob });
      return url;
    },
    revokeObjectURL(url) {
      revoked.push(url);
    },
  };

  const app = createComponent("App.tsx", (command) => {
    if (command === "get_vault_status") {
      return Promise.resolve({
        vault_path: "/home/ada/Certdex",
        default_path: "/home/ada/Certdex",
        missing_vault_path: null,
        profile_complete: true,
      });
    }
    if (command === "get_profile_photo") return Promise.resolve({ data: [137, 80, 78, 71], mime_type: "image/png" });
    throw new Error(command);
  }, true, {}, { URL: URLStub });

  app.find(() => false);
  await new Promise(setImmediate);
  app.find(() => false);
  await new Promise(setImmediate);

  const brand = app.find((node) => node.type === "img" && node.props.className === "brand-lockup");
  assert.equal(brand?.props.src, "/certdex-logo-lockup.svg");
  assert.equal(brand?.props.alt, "Certdex");

  const img = () => app.find((node) => node.type === "img" && node.props.alt === "Profile");
  assert.equal(img().props.src, "blob:photo-1");
  assert.equal(created.length, 1);

  app.find((node) => node.type === "button" && buttonText(node) === "Profile").props.onClick();
  const initialProfile = app.find((node) => node.type?.name === "Profile");
  assert.equal(initialProfile.props.photoUrl, "blob:photo-1");
  initialProfile.props.onPhotoChange();
  app.find(() => false);
  await new Promise(setImmediate);

  assert.deepEqual(revoked, ["blob:photo-1"]);
  assert.equal(img().props.src, "blob:photo-2");
  assert.equal(app.find((node) => node.type?.name === "Profile").props.photoUrl, "blob:photo-2");

  const settings = app.find((node) => node.type?.name === "SidebarSettings");
  settings.props.onVaultChange({ vault_path: "/home/ada/SecondCertdex", profile_complete: true });
  app.find(() => false);
  await new Promise(setImmediate);
  assert.equal(app.find((node) => node.type?.name === "SidebarSettings").props.vaultPath, "/home/ada/SecondCertdex");
  assert.deepEqual(revoked, ["blob:photo-1", "blob:photo-2"]);
  assert.equal(img().props.src, "blob:photo-3");

  app.find((node) => node.type?.name === "SidebarSettings").props.onVaultChange({
    vault_path: "/home/ada/EmptyVault",
    profile_complete: false,
  });
  await new Promise(setImmediate);
  assert.equal(app.find((node) => node.type?.name === "Profile")?.props.setup, true);

  app.unmount();
  assert.deepEqual(revoked, ["blob:photo-1", "blob:photo-2", "blob:photo-3"]);
});
