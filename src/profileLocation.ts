export type Residence = {
  country: string;
  state: string;
  city: string;
};

export type Country = { code: string; name: string; aliases: string[] };
export type Division = { code: string; name: string; alias?: string; cities: string[] };
export type CountryCatalog = { states: Division[]; cities: string[] };

export const WHOLE_COUNTRY = "__country__";

function normalizeName(value: string): string {
  return value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function findCountry(countries: Country[], value: string): Country | undefined {
  const normalized = normalizeName(value);
  return countries.find(({ code, name, aliases }) =>
    [code, name, ...aliases].some((part) => normalizeName(part) === normalized),
  );
}

export function getDivisions(catalog: CountryCatalog | undefined): Division[] {
  if (!catalog) return [];
  return catalog.states.length > 0 ? catalog.states : [{ code: WHOLE_COUNTRY, name: WHOLE_COUNTRY, cities: catalog.cities }];
}

export function findDivision(divisions: Division[], value: string): Division | undefined {
  if (!value.trim()) return;
  const normalized = normalizeName(value);
  return divisions.find(({ code, name }) => [name, code].some((part) => normalizeName(part) === normalized))
    ?? divisions.find(({ alias }) => alias && normalizeName(alias) === normalized);
}

export function findCity(cities: string[], value: string): string | undefined {
  const normalized = normalizeName(value);
  return cities.find((city) => city === value) ?? cities.find((city) => normalizeName(city) === normalized);
}

async function readLocationData<T>(name: string): Promise<T> {
  const response = await fetch(`/locations/${name}.json`);
  if (!response.ok) throw new Error("Could not read the location catalog");
  return response.json();
}

export function loadCountries(): Promise<Country[]> {
  return readLocationData("countries");
}

export function loadCountryCatalog(country: Country): Promise<CountryCatalog> {
  return readLocationData(`countries/${country.code}`);
}
