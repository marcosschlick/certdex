import assert from "node:assert/strict";
import test from "node:test";
import { optionalDocumentFieldOrder } from "../src/documentForm.ts";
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

test("DocumentFieldPicker renders grouped options excluding visible fields, adds selections, and dismisses cleanly", () => {
  const doc = createDocumentStub();
  const added = [];
  const view = createComponent(
    "components/DocumentFieldPicker.tsx",
    () => Promise.resolve(),
    true,
    {
      visibleFields: new Set(["organization", "tags"]),
      onAdd(field) { added.push(field); },
    },
    { navigator: { languages: ["pt-BR"] }, document: doc },
  );

  const trigger = () => view.find((node) => node.type === "button" && node.props.className?.includes("field-picker-trigger"));
  const menu = () => view.find((node) => node.props?.id === "document-field-picker-menu");
  const itemByText = (text) => view.find((node) => node.type === "button" && node.props.role === "menuitem" && node.props.children?.props?.children === text);

  assert.equal(trigger().props["aria-expanded"], false);
  assert.equal(menu().props["data-open"], "false");
  assert.equal(itemByText("Organização"), undefined);
  assert.equal(itemByText("Tags"), undefined);
  assert.ok(itemByText("Evento"));
  assert.ok(itemByText("Carga horária (horas)"));
  assert.ok(itemByText("Pessoas"));

  trigger().props.onClick();
  assert.equal(trigger().props["aria-expanded"], true);
  assert.equal(menu().props["data-open"], "true");
  assert.equal(itemByText("Evento").props.tabIndex, 0);
  assert.equal(doc.hasListener("pointerdown"), true);
  assert.equal(doc.hasListener("keydown"), true);

  itemByText("Evento").props.onClick();
  assert.deepEqual(added, ["event"]);
  assert.equal(trigger().props["aria-expanded"], false);
  assert.equal(doc.hasListener("pointerdown"), false);

  const root = view.find((node) => node.props?.className === "document-field-picker");
  const inside = {};
  const outside = {};
  root.props.ref.current = { contains: (target) => target === inside };
  let focused = false;
  trigger().props.ref.current = {
    focus() { focused = true; },
    getBoundingClientRect() { return { top: 400, bottom: 200 }; },
  };

  trigger().props.onClick();
  assert.equal(trigger().props["aria-expanded"], true);

  doc.dispatch("pointerdown", { target: inside });
  assert.equal(trigger().props["aria-expanded"], true);

  doc.dispatch("pointerdown", { target: outside });
  assert.equal(trigger().props["aria-expanded"], false);

  trigger().props.onClick();
  assert.equal(trigger().props["aria-expanded"], true);
  doc.dispatch("keydown", { key: "Escape" });
  assert.equal(trigger().props["aria-expanded"], false);
  assert.equal(focused, true);

  view.setProps({
    visibleFields: new Set(optionalDocumentFieldOrder),
    onAdd() {},
  });
  assert.equal(trigger(), undefined);

  view.unmount();
});
