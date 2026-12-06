import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  findCountry, findCity, findDivision, getDivisions, WHOLE_COUNTRY,
} from "../src/profileLocation.ts";
import { createComponent } from "./componentHarness.mjs";

async function catalog(path) {
  return JSON.parse(await readFile(new URL(`../public/locations/${path}.json`, import.meta.url), "utf8"));
}

function createLocationFetch(shouldFail = () => false) {
  return async (url) => {
    if (shouldFail()) return { ok: false };
    const prefix = "/locations/";
    if (!url.startsWith(prefix) || !url.endsWith(".json")) return { ok: false };
    const relative = url.slice(prefix.length, -".json".length);
    const data = JSON.parse(readFileSync(new URL(`../public/locations/${relative}.json`, import.meta.url), "utf8"));
    return { ok: true, async json() { return data; } };
  };
}

test("recognizes old country and state names while restricting city choices to the selected division", async () => {
  const countries = await catalog("countries");
  const brazil = await catalog("countries/BR");
  assert.equal(findCountry(countries, "Brasil").code, "BR");
  assert.equal(findCountry(countries, "Uruguai").code, "UY");
  assert.equal(findCountry(countries, "Atlantis"), undefined);
  assert.equal(findDivision(brazil.states, "RS").name, "Rio Grande do Sul");
  const saoPaulo = findDivision(brazil.states, "Sao Paulo");
  assert.equal(findCity(saoPaulo.cities, "Sao Paulo"), "São Paulo");
  assert.equal(findCity(saoPaulo.cities, "Pelotas"), undefined);
  assert.deepEqual(getDivisions(await catalog("countries/VA")), [
    { code: WHOLE_COUNTRY, name: WHOLE_COUNTRY, cities: ["Vatican City"] },
  ]);
});

test("cascades country, state, and city selection and clears dependent fields", async () => {
  let current = { country: "", state: "", city: "" };
  const changes = [];
  let view;
  const onChange = (next) => {
    current = next;
    changes.push(next);
    view.setProps({ value: current, onChange });
  };
  view = createComponent(
    "components/ProfileLocation.tsx",
    () => Promise.resolve(),
    true,
    { value: current, onChange },
    { fetch: createLocationFetch() },
  );

  view.find(() => false);
  await new Promise(setImmediate);

  const select = (name) => view.find((node) => node.type === "select" && node.props.name === name);
  assert.equal(select("country").props.disabled, false);
  assert.equal(select("state").props.disabled, true);
  assert.equal(select("city").props.disabled, true);

  select("country").props.onChange({ target: { value: "BR" } });
  assert.deepEqual({ ...current }, { country: "Brazil", state: "", city: "" });
  view.find(() => false);
  await new Promise(setImmediate);

  assert.equal(select("state").props.disabled, false);
  assert.equal(select("city").props.disabled, true);
  select("state").props.onChange({ target: { value: "Rio Grande do Sul" } });
  assert.deepEqual({ ...current }, { country: "Brazil", state: "Rio Grande do Sul", city: "" });

  assert.equal(select("city").props.disabled, false);
  select("city").props.onChange({ target: { value: "Pelotas" } });
  assert.deepEqual({ ...current }, { country: "Brazil", state: "Rio Grande do Sul", city: "Pelotas" });

  select("state").props.onChange({ target: { value: "São Paulo" } });
  assert.deepEqual({ ...current }, { country: "Brazil", state: "São Paulo", city: "" });

  select("country").props.onChange({ target: { value: "VA" } });
  assert.deepEqual({ ...current }, { country: "Vatican City State (Holy See)", state: "", city: "" });
  view.find(() => false);
  await new Promise(setImmediate);

  const stateOptions = select("state").props.children.flat().filter((node) => node?.type === "option");
  assert.ok(stateOptions.some((option) => option.props.value === WHOLE_COUNTRY && option.props.children === "No administrative division"));
  assert.ok(changes.length >= 5);
});

test("displays location load error and recovers after clicking Try again", async () => {
  let fail = true;
  const view = createComponent(
    "components/ProfileLocation.tsx",
    () => Promise.resolve(),
    true,
    { value: { country: "", state: "", city: "" }, onChange() {} },
    { fetch: createLocationFetch(() => fail) },
  );

  view.find(() => false);
  await new Promise(setImmediate);

  assert.equal(view.find((node) => node.type === "p" && node.props.role === "alert").props.children, "Could not load locations.");
  const retryButton = view.find((node) => node.type === "button" && node.props.children === "Try again");
  assert.ok(retryButton);

  fail = false;
  retryButton.props.onClick();
  view.find(() => false);
  await new Promise(setImmediate);

  assert.equal(view.find((node) => node.type === "p" && node.props.role === "alert"), undefined);
  assert.equal(view.find((node) => node.type === "select" && node.props.name === "country").props.disabled, false);
});

test("falls back to free-text city input when selected division has no cities and renders inline errors", async () => {
  let current = { country: "Atlantis", state: "Remote Region", city: "" };
  let view;
  const onChange = (next) => {
    current = next;
    view.setProps({ value: current, errors: { city: "validation.required" }, onChange });
  };
  const customFetch = async (url) => {
    if (url === "/locations/countries.json") {
      return { ok: true, async json() { return [{ code: "AT", name: "Atlantis", aliases: [] }]; } };
    }
    if (url === "/locations/countries/AT.json") {
      return {
        ok: true,
        async json() { return { states: [{ code: "RR", name: "Remote Region", cities: [] }] }; },
      };
    }
    return { ok: false };
  };
  view = createComponent(
    "components/ProfileLocation.tsx",
    () => Promise.resolve(),
    true,
    { value: current, errors: { city: "validation.required" }, onChange },
    { fetch: customFetch },
  );

  view.find(() => false);
  await new Promise(setImmediate);
  view.find(() => false);
  await new Promise(setImmediate);

  const cityInput = () => view.find((node) => node.type === "input" && node.props.name === "city");
  assert.ok(cityInput());
  assert.equal(cityInput().props["aria-invalid"], "true");
  assert.equal(
    view.find((node) => node.type === "p" && node.props.children === "The catalog has no cities for this region.").props.children,
    "The catalog has no cities for this region.",
  );
  assert.equal(
    view.find((node) => node.type === "span" && node.props.className === "field-error").props.children,
    "Fill in this required field.",
  );

  cityInput().props.onChange({ target: { value: "Nova" } });
  assert.equal(current.city, "Nova");
});
