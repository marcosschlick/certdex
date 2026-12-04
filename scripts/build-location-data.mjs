import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const [catalogPath, citiesPath, licensePath] = process.argv.slice(2);
if (!catalogPath || !citiesPath || !licensePath) {
  throw new Error("Usage: node scripts/build-location-data.mjs <locations.json.gz> <cities.json.gz> <LICENSE>");
}

const catalog = JSON.parse(gunzipSync(readFileSync(catalogPath)));
const cityRows = JSON.parse(gunzipSync(readFileSync(citiesPath)));
const citiesById = new Map(cityRows.map((city) => [Number(city.id), city]));
const excludedTypes = new Set([
  "county", "regency", "prefecture", "parish", "banner", "province", "area", "oblast",
  "administrative zone", "region", "abandoned", "historical", "destroyed", "religious",
  "historical_capital", "section",
]);
const excludedMunicipalities = new Set(["CU", "GR", "MX", "UY", "VN"]);
const output = "public/locations";
mkdirSync(join(output, "countries"), { recursive: true });

function writeJson(path, data) {
  writeFileSync(join(output, path), `${JSON.stringify(data)}\n`);
}

function cityNames(cities) {
  const settlements = cities.map(({ id }) => citiesById.get(Number(id))).filter((city) =>
    city && city.latitude != null && city.longitude != null && !excludedTypes.has(city.type)
    && !(city.type === "municipality" && excludedMunicipalities.has(city.country_code))
    && !(city.country_code === "NL" && city.name.startsWith("Gemeente ")),
  );
  return [...new Set(settlements.map(({ name }) => name))];
}

writeJson("countries.json", catalog.map(({ iso2, name, native, translations }) => ({
  code: iso2,
  name,
  aliases: [...new Set([native, translations?.["pt-BR"], translations?.es].filter(Boolean))],
})));

for (const country of catalog) {
  const names = new Map();
  for (const { name } of country.states) names.set(name, (names.get(name) ?? 0) + 1);
  const states = country.states.map(({ id, iso2, name, native, cities }) => ({
    code: iso2 || String(id),
    name: names.get(name) > 1 ? `${name} (${iso2 || id})` : name,
    ...(native && native !== name ? { alias: native } : {}),
    cities: cityNames(cities),
  }));
  const cities = states.length === 0 ? cityNames(cityRows.filter((city) => city.country_code === country.iso2)) : [];
  if (country.iso2 === "VA" && cities.length === 0) cities.push("Vatican City");
  writeJson(`countries/${country.iso2}.json`, { states, cities });
}

writeFileSync(join(output, "ODbL.txt"), readFileSync(licensePath));
