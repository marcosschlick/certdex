import assert from "node:assert/strict";
import test from "node:test";
import { invalidFieldMessage } from "../src/formValidation.ts";

function makeEvent(field, target = field) {
  let prevented = false;
  return {
    target,
    preventDefault() { prevented = true; },
    wasPrevented: () => prevented,
    currentTarget: {
      querySelector(selector) {
        assert.equal(selector, "input:invalid, select:invalid, textarea:invalid");
        return field;
      },
    },
  };
}

test("returns localized validation keys and focuses the first invalid field", () => {
  for (const [type, valueMissing, expectedKey] of [
    ["text", true, "validation.required"],
    ["email", false, "validation.email"],
    ["url", false, "validation.url"],
    ["number", false, "validation.workload"],
    ["text", false, "validation.invalid"],
  ]) {
    let focused = false;
    const field = {
      type,
      validity: { valueMissing },
      focus() { focused = true; },
    };
    const event = makeEvent(field);
    assert.equal(invalidFieldMessage(event), expectedKey);
    assert.equal(event.wasPrevented(), true);
    assert.equal(focused, true);
  }
});

test("ignores events when no invalid field matches or target differs", () => {
  const noFieldEvent = makeEvent(null, {});
  assert.equal(invalidFieldMessage(noFieldEvent), undefined);
  assert.equal(noFieldEvent.wasPrevented(), true);

  let focused = false;
  const field = { type: "text", validity: { valueMissing: true }, focus() { focused = true; } };
  const otherTargetEvent = makeEvent(field, {});
  assert.equal(invalidFieldMessage(otherTargetEvent), undefined);
  assert.equal(otherTargetEvent.wasPrevented(), true);
  assert.equal(focused, false);
});
