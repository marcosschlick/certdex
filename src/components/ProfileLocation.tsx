import { useEffect, useState } from "react";
import type { FieldErrors } from "../formValidation";
import { useI18n } from "../i18nContext";
import {
  findCity, findCountry, findDivision, getDivisions, loadCountries,
  loadCountryCatalog, WHOLE_COUNTRY,
  type Country, type CountryCatalog, type Residence,
} from "../profileLocation";

type LocationProps = {
  value: Residence;
  errors?: FieldErrors;
  onChange: (value: Residence) => void;
};

const SAVED_VALUE = "__saved__";

export default function ProfileLocation({ value, errors = {}, onChange }: LocationProps) {
  const { locale, t } = useI18n();
  const [countries, setCountries] = useState<Country[]>([]);
  const [countriesError, setCountriesError] = useState(false);
  const [catalog, setCatalog] = useState<{ code: string; data: CountryCatalog }>();
  const [catalogError, setCatalogError] = useState<string>();
  const [loadAttempt, setLoadAttempt] = useState(0);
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
  const manualCityInput = Boolean(division && !division.cities.length);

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

  const stateLabel = (name: string) => name === WHOLE_COUNTRY ? t("profile.wholeCountry") : name;

  return (
    <fieldset className="location-fields profile-field-wide">
      <legend>{t("profile.residence")}</legend>
      <label data-required="true">
        <span>{t("profile.country")}</span>
        <select
          name="country"
          required
          disabled={!countries.length}
          aria-invalid={errors.country ? "true" : undefined}
          value={country?.code ?? (value.country ? SAVED_VALUE : "")}
          onChange={(event) => {
            const next = countries.find(({ code }) => code === event.target.value);
            setCatalogError(undefined);
            onChange({ country: next?.name ?? "", state: "", city: "" });
          }}
        >
          <option value="">{t("profile.selectCountry")}</option>
          {value.country && !country && <option value={SAVED_VALUE} disabled>{value.country}</option>}
          {countriesByName.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
        </select>
        {errors.country && <span className="field-error">{t(errors.country)}</span>}
      </label>
      <label data-required="true">
        <span>{t("profile.state")}</span>
        <select
          name="state"
          required
          disabled={!country || !data}
          aria-invalid={errors.state ? "true" : undefined}
          value={division?.name ?? (value.state ? SAVED_VALUE : "")}
          onChange={(event) => onChange({ ...value, state: event.target.value, city: "" })}
        >
          <option value="">{t("profile.selectState")}</option>
          {value.state && !division && <option value={SAVED_VALUE} disabled>{stateLabel(value.state)}</option>}
          {[...divisions].sort((a, b) => collator.compare(stateLabel(a.name), stateLabel(b.name))).map(({ name, code }) =>
            <option key={code} value={name}>{stateLabel(name)}</option>,
          )}
        </select>
        {errors.state && <span className="field-error">{t(errors.state)}</span>}
      </label>
      <label data-required="true">
        <span>{t("profile.city")}</span>
        {manualCityInput ? (
          <input
            type="text"
            name="city"
            required
            aria-invalid={errors.city ? "true" : undefined}
            value={value.city}
            onChange={(event) => onChange({ ...value, city: event.target.value })}
          />
        ) : (
          <select
            name="city"
            required
            disabled={!division}
            aria-invalid={errors.city ? "true" : undefined}
            value={city ?? (value.city ? SAVED_VALUE : "")}
            onChange={(event) => onChange({ ...value, city: event.target.value })}
          >
            <option value="">{t("profile.selectCity")}</option>
            {value.city && !city && <option value={SAVED_VALUE} disabled>{value.city}</option>}
            {[...(division?.cities ?? [])].sort(collator.compare).map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        )}
        {errors.city && <span className="field-error">{t(errors.city)}</span>}
      </label>
      {loading && <p className="profile-field-wide" role="status">{t("profile.locationLoading")}</p>}
      {loadError && <div className="profile-field-wide">
        <p role="alert">{t("profile.locationLoadError")}</p>
        <button type="button" className="open-pdf" onClick={() => {
          setCountriesError(false);
          setCatalogError(undefined);
          setLoadAttempt((attempt) => attempt + 1);
        }}>{t("app.tryAgain")}</button>
      </div>}
      {manualCityInput && <p className="profile-field-wide" role="status">{t("profile.noCities")}</p>}
    </fieldset>
  );
}
