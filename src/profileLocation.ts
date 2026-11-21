export type Residence = {
  country: string;
  state: string;
  city: string;
  postal_code: string;
};

export type Country = { code: string; name: string; aliases: string[] };
export type Division = { code: string; name: string; alias?: string; cities: string[] };
export type CountryCatalog = { states: Division[]; cities: string[] };
export type PostalPlace = { city: string; state: string; state_code?: string };
export type PostalMatch = Pick<Residence, "state" | "city">;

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

export function inferPostalCountry(postalCode: string): string | undefined {
  return /^\d{5}-?\d{3}$/.test(postalCode.trim()) ? "BR" : undefined;
}

export function matchPostalPlaces(catalog: CountryCatalog, places: PostalPlace[]): PostalMatch[] {
  const divisions = getDivisions(catalog);
  const byState = new Map<string, Set<string>>();
  for (const place of places) {
    const division = catalog.states.length === 0 ? divisions[0]
      : findDivision(divisions, place.state_code ?? "") ?? findDivision(divisions, place.state);
    if (!division) continue;
    const cities = byState.get(division.name) ?? new Set<string>();
    const city = findCity(division.cities, place.city);
    if (city) cities.add(city);
    byState.set(division.name, cities);
  }
  return [...byState].flatMap(([state, cities]) =>
    cities.size ? [...cities].map((city) => ({ state, city })) : [{ state, city: "" }],
  );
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

export async function lookupUruguayPostalCode(code: string): Promise<PostalPlace[]> {
  if (!/^\d{5}$/.test(code)) throw "postal.invalid_code";
  const places = (await readLocationData<Record<string, PostalPlace[]>>("uruguay-postal"))[code];
  if (!places) throw "postal.not_found";
  return places;
}
