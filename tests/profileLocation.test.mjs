import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  findCountry, findCity, findDivision, getDivisions, WHOLE_COUNTRY,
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
