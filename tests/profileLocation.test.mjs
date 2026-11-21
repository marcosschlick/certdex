import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  findCountry, findCity, findDivision, getDivisions, inferPostalCountry, matchPostalPlaces,
  WHOLE_COUNTRY,
} from "../src/profileLocation.ts";

async function catalog(path) {
  return JSON.parse(await readFile(new URL(`../public/locations/${path}.json`, import.meta.url), "utf8"));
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

test("infers Brazilian CEP and matches international postal places against the local catalog", async () => {
  assert.equal(inferPostalCountry("01001-000"), "BR");
  assert.equal(inferPostalCountry(" 01001000 "), "BR");
  assert.equal(inferPostalCountry("90210"), undefined);
  assert.deepEqual(matchPostalPlaces(await catalog("countries/BR"), [{ city: "Sao Paulo", state: "", state_code: "SP" }]), [
    { state: "São Paulo", city: "São Paulo" },
  ]);
  assert.deepEqual(matchPostalPlaces(await catalog("countries/US"), [{ city: "Beverly Hills", state: "California", state_code: "CA" }]), [
    { state: "California", city: "Beverly Hills" },
  ]);
  const uruguayCodes = await catalog("uruguay-postal");
  assert.deepEqual(matchPostalPlaces(await catalog("countries/UY"), uruguayCodes["11000"]), [
    { state: "Montevideo", city: "Montevideo" },
  ]);
});

test("preserves ambiguous choices and does not suggest a city in another state", async () => {
  const brazil = await catalog("countries/BR");
  const choices = matchPostalPlaces(brazil, [
    { city: "Pelotas", state: "Rio Grande do Sul" },
    { city: "São Paulo", state: "São Paulo" },
    { city: "Sao Paulo", state: "São Paulo" },
    { city: "Pelotas", state: "Paraná" },
  ]);
  assert.deepEqual(choices, [
    { state: "Rio Grande do Sul", city: "Pelotas" },
    { state: "São Paulo", city: "São Paulo" },
    { state: "Paraná", city: "" },
  ]);
});
