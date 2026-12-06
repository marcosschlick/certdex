import type { FieldErrors } from "../formValidation";
import type { TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import {
  degreeLevelCodes,
  emptyEducationEntry,
  emptyExperienceEntry,
  emptyLanguageEntry,
  emptySkillGroup,
  languageCodes,
  languageProficiencyLevels,
  type DegreeLevelCode,
  type LanguageCode,
  type LanguageProficiencyLevel,
  type ProfileCvLists,
} from "../profileCv";

type ProfileCvSectionsProps = {
  value: ProfileCvLists;
  disabled?: boolean;
  errors?: FieldErrors;
  onChange: (value: ProfileCvLists) => void;
};

const degreeLevelLabelKeys: Record<DegreeLevelCode, TranslationKey> = {
  high_school: "profile.degreeLevel.high_school",
  technical: "profile.degreeLevel.technical",
  technologist: "profile.degreeLevel.technologist",
  bachelor: "profile.degreeLevel.bachelor",
  licentiate: "profile.degreeLevel.licentiate",
  specialization: "profile.degreeLevel.specialization",
  mba: "profile.degreeLevel.mba",
  masters: "profile.degreeLevel.masters",
  doctorate: "profile.degreeLevel.doctorate",
  postdoc: "profile.degreeLevel.postdoc",
  other: "profile.degreeLevel.other",
};

const languageOptionLabelKeys: Record<LanguageCode, TranslationKey> = {
  pt: "profile.languageOption.pt",
  en: "profile.languageOption.en",
  es: "profile.languageOption.es",
  fr: "profile.languageOption.fr",
  de: "profile.languageOption.de",
  it: "profile.languageOption.it",
  zh: "profile.languageOption.zh",
  ja: "profile.languageOption.ja",
  ko: "profile.languageOption.ko",
  ru: "profile.languageOption.ru",
  ar: "profile.languageOption.ar",
  other: "profile.languageOption.other",
};

const proficiencyLevelLabelKeys: Record<LanguageProficiencyLevel, TranslationKey> = {
  poor: "profile.proficiencyLevel.poor",
  fair: "profile.proficiencyLevel.fair",
  well: "profile.proficiencyLevel.well",
  fluent: "profile.proficiencyLevel.fluent",
};

function updateAt<T>(items: T[], index: number, patch: Partial<T>): T[] {
  return items.map((item, position) => (position === index ? { ...item, ...patch } : item));
}

function removeAt<T>(items: T[], index: number): T[] {
  return items.filter((_, position) => position !== index);
}

function splitMonthYear(value: string): { year: string; month: string } {
  const trimmed = value.trim();
  const year = /^\d{4}/.test(trimmed) ? trimmed.slice(0, 4) : "";
  const monthMatch = /^\d{4}-(0[1-9]|1[0-2])$/.exec(trimmed);
  return { year, month: monthMatch ? monthMatch[1] : "" };
}

function yearOptions(selectedYear: string): string[] {
  const maxYear = new Date().getFullYear() + 8;
  const years: string[] = [];
  for (let year = maxYear; year >= 1950; year -= 1) {
    years.push(String(year));
  }
  if (selectedYear && !years.includes(selectedYear)) {
    years.unshift(selectedYear);
  }
  return years;
}

function monthOptions(locale: string): { value: string; label: string }[] {
  const formatter = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  return Array.from({ length: 12 }, (_, index) => ({
    value: String(index + 1).padStart(2, "0"),
    label: formatter.format(new Date(Date.UTC(2024, index, 1))).replace(/\.$/, ""),
  }));
}

export default function ProfileCvSections({ value, disabled = false, errors = {}, onChange }: ProfileCvSectionsProps) {
  const { locale, t } = useI18n();
  const months = monthOptions(locale);

  function sectionHeader(title: string, action: string, onAdd: () => void) {
    return (
      <div className="cv-section-header">
        <h3>{title}</h3>
        <button type="button" className="open-pdf" onClick={onAdd}>{action}</button>
      </div>
    );
  }

  function textInput(
    label: string,
    fieldValue: string,
    onValueChange: (next: string) => void,
    options?: { className?: string; required?: boolean; errorKey?: TranslationKey },
  ) {
    const errorKey = options?.errorKey;
    return (
      <label className={options?.className} data-required={options?.required ? "true" : undefined}>
        <span>{label}</span>
        <input
          type="text"
          value={fieldValue}
          required={options?.required}
          aria-invalid={errorKey ? "true" : undefined}
          onChange={(event) => onValueChange(event.target.value)}
        />
        {errorKey && <span className="field-error">{t(errorKey)}</span>}
      </label>
    );
  }

  function monthYearField(
    label: string,
    fieldValue: string,
    onValueChange: (next: string) => void,
    fieldDisabled = false,
    required = false,
    errorKey?: TranslationKey,
  ) {
    const { year, month } = splitMonthYear(fieldValue);
    const years = yearOptions(year);
    return (
      <div className="cv-date-field" data-required={required ? "true" : undefined}>
        <span className="cv-field-label">{label}</span>
        <div className="cv-date-inputs">
          <select
            aria-label={`${label} — ${t("profile.dateYear")}`}
            value={year}
            required={required}
            aria-invalid={errorKey ? "true" : undefined}
            disabled={disabled || fieldDisabled}
            onChange={(event) => {
              const nextYear = event.target.value;
              onValueChange(nextYear ? (month ? `${nextYear}-${month}` : nextYear) : "");
            }}
          >
            <option value="">{t("profile.dateYear")}</option>
            {years.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <select
            aria-label={`${label} — ${t("profile.dateMonth")}`}
            value={month}
            disabled={disabled || fieldDisabled || !year}
            onChange={(event) => {
              const nextMonth = event.target.value;
              onValueChange(year ? (nextMonth ? `${year}-${nextMonth}` : year) : "");
            }}
          >
            <option value="">{t("profile.dateMonth")}</option>
            {months.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </select>
        </div>
        {errorKey && <span className="field-error">{t(errorKey)}</span>}
      </div>
    );
  }

  function proficiencySelect(
    label: string,
    fieldValue: string,
    onValueChange: (next: string) => void,
    fieldDisabled: boolean,
    required: boolean,
    errorKey?: TranslationKey,
  ) {
    return (
      <label data-required={required ? "true" : undefined}>
        <span>{label}</span>
        <select
          value={fieldValue}
          required={required}
          aria-invalid={errorKey ? "true" : undefined}
          disabled={disabled || fieldDisabled}
          onChange={(event) => onValueChange(event.target.value)}
        >
          <option value="">{t("profile.selectProficiency")}</option>
          {languageProficiencyLevels.map((level) => (
            <option key={level} value={level}>{t(proficiencyLevelLabelKeys[level])}</option>
          ))}
        </select>
        {errorKey && <span className="field-error">{t(errorKey)}</span>}
      </label>
    );
  }

  return (
    <fieldset disabled={disabled} className="profile-cv surface-panel">
      <div className="profile-cv-header">
        <h2>{t("profile.cvHeading")}</h2>
        <p className="cv-hint">{t("profile.cvHint")}</p>
      </div>

      <div className="cv-section">
        {sectionHeader(t("profile.education"), t("profile.addEducation"), () => {
          onChange({ ...value, education: [...value.education, emptyEducationEntry()] });
        })}
        {value.education.length === 0 ? (
          <p className="cv-empty">{t("profile.emptyEducation")}</p>
        ) : (
          value.education.map((entry, index) => {
            const degreeRequired = entry.degree_level.trim() !== "high_school";
            const levelError = errors[`education.${index}.degree_level`];
            return (
              <div className="cv-entry" key={index}>
                <div className="cv-entry-grid">
                  <label data-required="true">
                    <span>{t("profile.educationDegreeLevel")}</span>
                    <select
                      value={entry.degree_level}
                      required
                      aria-invalid={levelError ? "true" : undefined}
                      onChange={(event) => {
                        onChange({ ...value, education: updateAt(value.education, index, { degree_level: event.target.value }) });
                      }}
                    >
                      <option value="">{t("profile.selectDegreeLevel")}</option>
                      {degreeLevelCodes.map((code) => (
                        <option key={code} value={code}>{t(degreeLevelLabelKeys[code])}</option>
                      ))}
                    </select>
                    {levelError && <span className="field-error">{t(levelError)}</span>}
                  </label>
                  {textInput(
                    t("profile.educationDegree"),
                    entry.degree,
                    (degree) => onChange({ ...value, education: updateAt(value.education, index, { degree }) }),
                    { required: degreeRequired, errorKey: errors[`education.${index}.degree`] },
                  )}
                  {textInput(
                    t("profile.educationInstitution"),
                    entry.institution,
                    (institution) => onChange({ ...value, education: updateAt(value.education, index, { institution }) }),
                    { required: true, errorKey: errors[`education.${index}.institution`] },
                  )}
                  {textInput(
                    t("profile.educationLocation"),
                    entry.location,
                    (location) => onChange({ ...value, education: updateAt(value.education, index, { location }) }),
                  )}
                  {monthYearField(
                    t("profile.startDate"),
                    entry.start_date,
                    (start_date) => onChange({ ...value, education: updateAt(value.education, index, { start_date, period: "" }) }),
                    false,
                    true,
                    errors[`education.${index}.start_date`],
                  )}
                  <div className="cv-date-column">
                    {monthYearField(
                      t("profile.endDate"),
                      entry.end_date,
                      (end_date) => onChange({ ...value, education: updateAt(value.education, index, { end_date, period: "" }) }),
                      entry.is_current,
                      !entry.is_current,
                      errors[`education.${index}.end_date`],
                    )}
                    <label className="cv-checkbox">
                      <input
                        type="checkbox"
                        checked={entry.is_current}
                        onChange={(event) => {
                          const is_current = event.target.checked;
                          onChange({
                            ...value,
                            education: updateAt(value.education, index, {
                              is_current,
                              end_date: is_current ? "" : entry.end_date,
                              period: "",
                            }),
                          });
                        }}
                      />
                      <span>{t("profile.educationCurrent")}</span>
                    </label>
                  </div>
                  {!entry.start_date && !entry.end_date && !entry.is_current && entry.period && (
                    <p className="cv-hint profile-field-wide">{t("profile.legacyPeriod", { value: entry.period })}</p>
                  )}
                  {textInput(
                    t("profile.educationDetails"),
                    entry.details,
                    (details) => onChange({ ...value, education: updateAt(value.education, index, { details }) }),
                    { className: "profile-field-wide" },
                  )}
                </div>
                <div className="cv-entry-actions">
                  <button
                    type="button"
                    className="cv-remove"
                    onClick={() => onChange({ ...value, education: removeAt(value.education, index) })}
                  >
                    {t("profile.removeEntry")}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="cv-section">
        {sectionHeader(t("profile.experience"), t("profile.addExperience"), () => {
          onChange({ ...value, experience: [...value.experience, emptyExperienceEntry()] });
        })}
        {value.experience.length === 0 ? (
          <p className="cv-empty">{t("profile.emptyExperience")}</p>
        ) : (
          value.experience.map((entry, index) => (
            <div className="cv-entry" key={index}>
              <div className="cv-entry-grid">
                {textInput(
                  t("profile.experienceRole"),
                  entry.role,
                  (role) => onChange({ ...value, experience: updateAt(value.experience, index, { role }) }),
                  { required: true, errorKey: errors[`experience.${index}.role`] },
                )}
                {textInput(
                  t("profile.experienceOrganization"),
                  entry.organization,
                  (organization) => onChange({ ...value, experience: updateAt(value.experience, index, { organization }) }),
                  { required: true, errorKey: errors[`experience.${index}.organization`] },
                )}
                {monthYearField(
                  t("profile.startDate"),
                  entry.start_date,
                  (start_date) => onChange({ ...value, experience: updateAt(value.experience, index, { start_date, period: "" }) }),
                  false,
                  true,
                  errors[`experience.${index}.start_date`],
                )}
                <div className="cv-date-column">
                  {monthYearField(
                    t("profile.endDate"),
                    entry.end_date,
                    (end_date) => onChange({ ...value, experience: updateAt(value.experience, index, { end_date, period: "" }) }),
                    entry.is_current,
                    !entry.is_current,
                    errors[`experience.${index}.end_date`],
                  )}
                  <label className="cv-checkbox">
                    <input
                      type="checkbox"
                      checked={entry.is_current}
                      onChange={(event) => {
                        const is_current = event.target.checked;
                        onChange({
                          ...value,
                          experience: updateAt(value.experience, index, {
                            is_current,
                            end_date: is_current ? "" : entry.end_date,
                            period: "",
                          }),
                        });
                      }}
                    />
                    <span>{t("profile.experienceCurrent")}</span>
                  </label>
                </div>
                {!entry.start_date && !entry.end_date && !entry.is_current && entry.period && (
                  <p className="cv-hint profile-field-wide">{t("profile.legacyPeriod", { value: entry.period })}</p>
                )}
                <label className="profile-field-wide">
                  <span>{t("profile.experienceHighlights")}</span>
                  <textarea
                    rows={3}
                    value={entry.highlightsText}
                    onChange={(event) => {
                      const highlightsText = event.target.value;
                      onChange({ ...value, experience: updateAt(value.experience, index, { highlightsText }) });
                    }}
                  />
                </label>
              </div>
              <div className="cv-entry-actions">
                <button
                  type="button"
                  className="cv-remove"
                  onClick={() => onChange({ ...value, experience: removeAt(value.experience, index) })}
                >
                  {t("profile.removeEntry")}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="cv-section">
        {sectionHeader(t("profile.skills"), t("profile.addSkillGroup"), () => {
          onChange({ ...value, skills: [...value.skills, emptySkillGroup()] });
        })}
        {value.skills.length === 0 ? (
          <p className="cv-empty">{t("profile.emptySkills")}</p>
        ) : (
          value.skills.map((group, index) => (
            <div className="cv-row" key={index}>
              {textInput(
                t("profile.skillCategory"),
                group.category,
                (category) => onChange({ ...value, skills: updateAt(value.skills, index, { category }) }),
                { required: true, errorKey: errors[`skills.${index}.category`] },
              )}
              {textInput(
                t("profile.skillItems"),
                group.itemsText,
                (itemsText) => onChange({ ...value, skills: updateAt(value.skills, index, { itemsText }) }),
                { required: true, errorKey: errors[`skills.${index}.itemsText`] },
              )}
              <button
                type="button"
                className="cv-remove"
                onClick={() => onChange({ ...value, skills: removeAt(value.skills, index) })}
              >
                {t("profile.removeEntry")}
              </button>
            </div>
          ))
        )}
      </div>

      <div className="cv-section">
        {sectionHeader(t("profile.languages"), t("profile.addLanguage"), () => {
          onChange({ ...value, languages: [...value.languages, emptyLanguageEntry()] });
        })}
        {value.languages.length === 0 ? (
          <p className="cv-empty">{t("profile.emptyLanguages")}</p>
        ) : (
          value.languages.map((entry, index) => {
            const languageError = errors[`languages.${index}.language`];
            return (
              <div className="cv-entry" key={index}>
                <div className="cv-entry-grid">
                  <label data-required="true">
                    <span>{t("profile.languageName")}</span>
                    <select
                      value={entry.language}
                      required
                      aria-invalid={languageError ? "true" : undefined}
                      onChange={(event) => {
                        const language = event.target.value;
                        onChange({
                          ...value,
                          languages: updateAt(value.languages, index, {
                            language,
                            custom_language: language === "other" ? entry.custom_language : "",
                          }),
                        });
                      }}
                    >
                      <option value="">{t("profile.selectLanguage")}</option>
                      {languageCodes.map((code) => (
                        <option key={code} value={code}>{t(languageOptionLabelKeys[code])}</option>
                      ))}
                    </select>
                    {languageError && <span className="field-error">{t(languageError)}</span>}
                  </label>
                  {entry.language === "other" && textInput(
                    t("profile.customLanguage"),
                    entry.custom_language,
                    (custom_language) => onChange({
                      ...value,
                      languages: updateAt(value.languages, index, { custom_language }),
                    }),
                    { required: true, errorKey: errors[`languages.${index}.custom_language`] },
                  )}
                  <div className="cv-checkbox-field">
                    <label className="cv-checkbox">
                      <input
                        type="checkbox"
                        checked={entry.is_native}
                        onChange={(event) => {
                          const is_native = event.target.checked;
                          onChange({
                            ...value,
                            languages: updateAt(value.languages, index, {
                              is_native,
                              comprehension: is_native ? "" : entry.comprehension,
                              speaking: is_native ? "" : entry.speaking,
                              reading: is_native ? "" : entry.reading,
                              writing: is_native ? "" : entry.writing,
                              proficiency: "",
                            }),
                          });
                        }}
                      />
                      <span>{t("profile.languageNative")}</span>
                    </label>
                  </div>
                </div>
                <div className="cv-language-skills">
                  {proficiencySelect(
                    t("profile.languageComprehension"),
                    entry.comprehension,
                    (comprehension) => onChange({
                      ...value,
                      languages: updateAt(value.languages, index, { comprehension, proficiency: "" }),
                    }),
                    entry.is_native,
                    !entry.is_native,
                    errors[`languages.${index}.comprehension`],
                  )}
                  {proficiencySelect(
                    t("profile.languageSpeaking"),
                    entry.speaking,
                    (speaking) => onChange({
                      ...value,
                      languages: updateAt(value.languages, index, { speaking, proficiency: "" }),
                    }),
                    entry.is_native,
                    !entry.is_native,
                    errors[`languages.${index}.speaking`],
                  )}
                  {proficiencySelect(
                    t("profile.languageReading"),
                    entry.reading,
                    (reading) => onChange({
                      ...value,
                      languages: updateAt(value.languages, index, { reading, proficiency: "" }),
                    }),
                    entry.is_native,
                    !entry.is_native,
                    errors[`languages.${index}.reading`],
                  )}
                  {proficiencySelect(
                    t("profile.languageWriting"),
                    entry.writing,
                    (writing) => onChange({
                      ...value,
                      languages: updateAt(value.languages, index, { writing, proficiency: "" }),
                    }),
                    entry.is_native,
                    !entry.is_native,
                    errors[`languages.${index}.writing`],
                  )}
                </div>
                {!entry.is_native && !entry.comprehension && !entry.speaking && !entry.reading && !entry.writing && entry.proficiency && (
                  <p className="cv-hint">{t("profile.legacyProficiency", { value: entry.proficiency })}</p>
                )}
                <div className="cv-entry-actions">
                  <button
                    type="button"
                    className="cv-remove"
                    onClick={() => onChange({ ...value, languages: removeAt(value.languages, index) })}
                  >
                    {t("profile.removeEntry")}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </fieldset>
  );
}
