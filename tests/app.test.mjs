import assert from "node:assert/strict";
import test from "node:test";
import { createComponent } from "./componentHarness.mjs";

const completeProfile = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  phone: "123456",
  city: "Pelotas",
  state: "Rio Grande do Sul",
  country: "Brazil",
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function buttonText(node) {
  const children = node.props?.children;
  if (typeof children === "string") return children;
  if (!Array.isArray(children)) return "";
  return children
    .map((child) => (typeof child === "string" ? child : child?.props?.children ?? ""))
    .join("");
}

test("gates workspace behind profile setup, retries on load error, and switches pages", async () => {
  let profileCall = 0;
  let firstRequest = deferred();
  const app = createComponent("App.tsx", (command) => {
    if (command === "get_profile") {
      profileCall += 1;
      return profileCall === 1 ? firstRequest.promise : Promise.resolve({ ...completeProfile, city: "" });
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

  const setupProfile = app.find((node) => node.type?.name === "Profile");
  assert.ok(setupProfile);
  assert.equal(setupProfile.props.setup, true);

  setupProfile.props.onComplete();
  await new Promise(setImmediate);

  assert.ok(app.find((node) => node.type?.name === "Documents"));
  assert.ok(app.find((node) => node.type?.name === "SidebarSettings"));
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

test("loads profile photo blob URL and revokes previous URL on refresh and unmount", async () => {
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
    if (command === "get_profile") return Promise.resolve(completeProfile);
    if (command === "get_profile_photo") return Promise.resolve({ data: [137, 80, 78, 71], mime_type: "image/png" });
    throw new Error(command);
  }, true, {}, { URL: URLStub });

  app.find(() => false);
  await new Promise(setImmediate);
  app.find(() => false);
  await new Promise(setImmediate);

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

  app.unmount();
  assert.deepEqual(revoked, ["blob:photo-1", "blob:photo-2"]);
});
