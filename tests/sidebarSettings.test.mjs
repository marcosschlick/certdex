import assert from "node:assert/strict";
import test from "node:test";
import { createComponent } from "./componentHarness.mjs";

function createDocumentStub() {
  const listeners = new Map();
  return {
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    removeEventListener(type, handler) {
      if (listeners.get(type) === handler) listeners.delete(type);
    },
    dispatch(type, event) {
      listeners.get(type)?.(event);
    },
    hasListener(type) {
      return listeners.has(type);
    },
  };
}

test("SidebarSettings defaults to system language, toggles popover, updates locale, and closes on Escape or outside click", async () => {
  const doc = createDocumentStub();
  const view = createComponent(
    "components/SidebarSettings.tsx",
    () => {
      throw new Error("unexpected invoke");
    },
    true,
    {},
    { navigator: { languages: ["pt-BR"] }, document: doc },
  );

  const trigger = () => view.find((node) => node.type === "button" && node.props.className?.includes("sidebar-settings-trigger"));
  const popover = () => view.find((node) => node.props?.id === "sidebar-settings-popover");
  const radio = (label) => view.find((node) => node.type === "button" && node.props.role === "radio" && node.props.children?.[0]?.props?.children === label);

  assert.equal(trigger().props["aria-expanded"], false);
  assert.equal(popover().props["data-open"], "false");
  assert.equal(popover().props["aria-hidden"], true);
  assert.equal(popover().props["aria-label"], "Configurações");
  assert.equal(radio("Português (Brasil)").props["aria-checked"], true);
  assert.equal(radio("Español (Uruguay)").props["aria-checked"], false);
  assert.equal(doc.hasListener("pointerdown"), false);

  trigger().props.onClick();
  assert.equal(trigger().props["aria-expanded"], true);
  assert.equal(popover().props["data-open"], "true");
  assert.equal(popover().props["aria-hidden"], false);
  assert.equal(radio("Português (Brasil)").props.tabIndex, 0);
  assert.equal(doc.hasListener("pointerdown"), true);
  assert.equal(doc.hasListener("keydown"), true);

  radio("Español (Uruguay)").props.onClick();
  assert.equal(view.storage.getItem("certdex.locale"), "es-UY");
  assert.equal(popover().props["aria-label"], "Configuración");
  assert.equal(radio("Español (Uruguay)").props["aria-checked"], true);
  assert.equal(radio("Português (Brasil)").props["aria-checked"], false);

  const rootNode = view.find((node) => node.props?.className === "sidebar-settings");
  const insideTarget = {};
  const outsideTarget = {};
  rootNode.props.ref.current = {
    contains: (target) => target === insideTarget,
  };
  let focused = false;
  trigger().props.ref.current = {
    focus() {
      focused = true;
    },
  };

  doc.dispatch("pointerdown", { target: insideTarget });
  assert.equal(trigger().props["aria-expanded"], true);

  doc.dispatch("pointerdown", { target: outsideTarget });
  assert.equal(trigger().props["aria-expanded"], false);
  assert.equal(doc.hasListener("pointerdown"), false);

  trigger().props.onClick();
  assert.equal(trigger().props["aria-expanded"], true);

  doc.dispatch("keydown", { key: "Enter" });
  assert.equal(trigger().props["aria-expanded"], true);

  doc.dispatch("keydown", { key: "Escape" });
  assert.equal(trigger().props["aria-expanded"], false);
  assert.equal(focused, true);
  assert.equal(doc.hasListener("keydown"), false);

  view.unmount();
});
