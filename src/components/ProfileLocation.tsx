import { useEffect, useId, useRef, useState } from "react";
import type { TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import {
  findCity, findCountry, findDivision, getDivisions, inferPostalCountry, loadCountries,
  loadCountryCatalog, lookupUruguayPostalCode, matchPostalPlaces, WHOLE_COUNTRY,
  type Country, type CountryCatalog, type PostalMatch, type PostalPlace, type Residence,
} from "../profileLocation";

type LocationProps = {
  value: Residence;
  onChange: (value: Residence) => void;
  lookingUp: boolean;
  onLookupChange: (pending: boolean) => void;
};

type LocationMessage = { key: TranslationKey } | { error: unknown };
const SAVED_VALUE = "__saved__";

export default function ProfileLocation({ value, onChange, lookingUp, onLookupChange }: LocationProps) {
  const { locale, t, tError } = useI18n();
  const helpId = useId();
  const [countries, setCountries] = useState<Country[]>([]);
  const [countriesError, setCountriesError] = useState(false);
  const [catalog, setCatalog] = useState<{ code: string; data: CountryCatalog }>();
  const [catalogError, setCatalogError] = useState<string>();
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [message, setMessage] = useState<LocationMessage>();
  const [postalChoices, setPostalChoices] = useState<PostalMatch[]>([]);
  const lookupActive = useRef(false);
  const country = findCountry(countries, value.country);
  const data = catalog && catalog.code === country?.code ? catalog.data : undefined;
  const divisions = getDivisions(data);
  const division = findDivision(divisions, value.state);
  const city = findCity(division?.cities ?? [], value.city);
  const collator = new Intl.Collator(locale);
  const countryNames = new Intl.DisplayNames(locale, { type: "region" });
  const countriesByName = countries.map((item) => ({ ...item, label: countryNames.of(item.code) || item.name }))
    .sort((a, b) => collator.compare(a.label, b.label));
  const loading = (!countries.length && !countriesError) || (!!country && !data && catalogError !== country.code);
  const loadError = countriesError || (!!country && !data && catalogError === country.code);

  useEffect(() => {
    let active = true;
    if (countries.length) return;
    loadCountries().then((items) => { if (active) setCountries(items); })
      .catch(() => { if (active) setCountriesError(true); });
    return () => { active = false; };
  }, [countries.length, loadAttempt]);

  useEffect(() => {
    if (!country || data) return;
    let active = true;
    loadCountryCatalog(country).then((items) => { if (active) setCatalog({ code: country.code, data: items }); })
      .catch(() => { if (active) setCatalogError(country.code); });
    return () => { active = false; };
  }, [country, data, loadAttempt]);

  useEffect(() => () => { lookupActive.current = false; }, []);

  function changeLocation(next: Residence) {
    setMessage(undefined);
    setPostalChoices([]);
    onChange(next);
  }

  async function lookup() {
    if (lookupActive.current || !value.postal_code.trim()) return;
    setMessage(undefined);
    setPostalChoices([]);
    const postalCode = value.postal_code.trim();
    const postalCountry = country ?? findCountry(countries, inferPostalCountry(postalCode) ?? "");
    if (!postalCountry) {
      setMessage({ key: "profile.postalCountryRequired" });
      return;
    }
    lookupActive.current = true;
    onLookupChange(true);
    try {
      const [postalCatalog, places] = await Promise.all([
        postalCountry.code === country?.code && data ? data : loadCountryCatalog(postalCountry),
        postalCountry.code === "UY" ? lookupUruguayPostalCode(postalCode)
          : window.__TAURI__.core.invoke<PostalPlace[]>("lookup_postal_code", { country: postalCountry.code, postalCode }),
      ]);
      if (!lookupActive.current) return;
      const matches = matchPostalPlaces(postalCatalog, places);
      if (matches.length === 0) {
        setMessage({ key: "profile.postalNoMatch" });
        return;
      }
      const sameState = matches.every(({ state }) => state === matches[0].state);
      setCatalog({ code: postalCountry.code, data: postalCatalog });
      onChange({
        country: postalCountry.name,
        state: sameState ? matches[0].state : "",
        city: matches.length === 1 ? matches[0].city : "",
        postal_code: postalCode,
      });
      if (matches.length > 1) setPostalChoices(matches);
      else if (!matches[0].city) setMessage({ key: "profile.postalPartial" });
    } catch (error) {
      if (lookupActive.current) setMessage({ error });
    } finally {
      if (lookupActive.current) {
        lookupActive.current = false;
        onLookupChange(false);
      }
    }
  }

  const stateLabel = (name: string) => name === WHOLE_COUNTRY ? t("profile.wholeCountry") : name;

  return (
    <fieldset className="location-fields profile-field-wide" disabled={lookingUp}>
      <legend>{t("profile.residence")}</legend>
      <div className="postal-lookup profile-field-wide">
        <label>
          <span>{t("profile.postalCode")}</span>
          <input name="postal_code" maxLength={12} autoComplete="postal-code" aria-describedby={helpId}
            value={value.postal_code} onChange={(event) => changeLocation({ ...value, postal_code: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (countries.length) void lookup();
            }} />
        </label>
        <button type="button" className="open-pdf" disabled={!countries.length || !value.postal_code.trim()} onClick={lookup}>
          {t("profile.postalLookup")}
        </button>
      </div>
      <p className="postal-help profile-field-wide" id={helpId}>{t("profile.postalHelp")}</p>
      {postalChoices.length > 0 && <label className="profile-field-wide">
        <span>{t("profile.postalChoices")}</span>
        <select value="" onChange={(event) => {
          const match = postalChoices[Number(event.target.value) - 1];
          if (!match) return;
          changeLocation({ ...value, ...match });
          if (!match.city) setMessage({ key: "profile.postalPartial" });
        }}>
          <option value="" disabled>{t("profile.postalChoices")}</option>
          {postalChoices.map((match, index) => <option key={index} value={index + 1}>
            {[match.city, stateLabel(match.state)].filter(Boolean).join(" · ")}
          </option>)}
        </select>
      </label>}
      <label>
        <span>{t("profile.country")}</span>
        <select name="country" required disabled={!countries.length} value={country?.code ?? (value.country ? SAVED_VALUE : "")}
          onChange={(event) => {
            const next = countries.find(({ code }) => code === event.target.value);
            setCatalogError(undefined);
            changeLocation({ country: next?.name ?? "", state: "", city: "", postal_code: value.country ? "" : value.postal_code });
          }}>
          <option value="">{t("profile.selectCountry")}</option>
          {value.country && !country && <option value={SAVED_VALUE} disabled>{value.country}</option>}
          {countriesByName.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
        </select>
      </label>
      <label>
        <span>{t("profile.state")}</span>
        <select name="state" required disabled={!country || !data} value={division?.name ?? (value.state ? SAVED_VALUE : "")}
          onChange={(event) => changeLocation({ ...value, state: event.target.value, city: "", postal_code: value.state ? "" : value.postal_code })}>
          <option value="">{t("profile.selectState")}</option>
          {value.state && !division && <option value={SAVED_VALUE} disabled>{stateLabel(value.state)}</option>}
          {[...divisions].sort((a, b) => collator.compare(stateLabel(a.name), stateLabel(b.name))).map(({ name, code }) =>
            <option key={code} value={name}>{stateLabel(name)}</option>,
          )}
        </select>
      </label>
      <label>
        <span>{t("profile.city")}</span>
        <select name="city" required disabled={!division || !division.cities.length} value={city ?? (value.city ? SAVED_VALUE : "")}
          onChange={(event) => changeLocation({ ...value, city: event.target.value, postal_code: value.city ? "" : value.postal_code })}>
          <option value="">{t("profile.selectCity")}</option>
          {value.city && !city && <option value={SAVED_VALUE} disabled>{value.city}</option>}
          {[...(division?.cities ?? [])].sort(collator.compare).map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      {lookingUp && <p className="profile-field-wide" role="status">{t("profile.postalLookingUp")}</p>}
      {loading && !lookingUp && <p className="profile-field-wide" role="status">{t("profile.locationLoading")}</p>}
      {loadError && <div className="profile-field-wide">
        <p role="alert">{t("profile.locationLoadError")}</p>
        <button type="button" className="open-pdf" onClick={() => {
          setCountriesError(false);
          setCatalogError(undefined);
          setLoadAttempt((attempt) => attempt + 1);
        }}>{t("app.tryAgain")}</button>
      </div>}
      {division && !division.cities.length && <p className="profile-field-wide" role="status">{t("profile.noCities")}</p>}
      {message && <p className="profile-field-wide" role={"error" in message ? "alert" : "status"}>
        {"error" in message ? tError(message.error, "error.postal.lookup_failed") : t(message.key)}
      </p>}
    </fieldset>
  );
}
