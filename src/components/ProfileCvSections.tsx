import { useI18n } from "../i18nContext";
import {
  emptyEducationEntry,
  emptyExperienceEntry,
  emptyLanguageEntry,
  emptySkillGroup,
  type ProfileCvLists,
} from "../profileCv";

type ProfileCvSectionsProps = {
  value: ProfileCvLists;
  disabled?: boolean;
  onChange: (value: ProfileCvLists) => void;
};

function updateAt<T>(items: T[], index: number, patch: Partial<T>): T[] {
  return items.map((item, position) => (position === index ? { ...item, ...patch } : item));
}

function removeAt<T>(items: T[], index: number): T[] {
  return items.filter((_, position) => position !== index);
}

export default function ProfileCvSections({ value, disabled = false, onChange }: ProfileCvSectionsProps) {
  const { t } = useI18n();

  function sectionHeader(title: string, action: string, onAdd: () => void) {
    return (
      <div className="cv-section-header">
        <h3>{title}</h3>
        <button type="button" className="open-pdf" onClick={onAdd}>{action}</button>
      </div>
    );
  }

  function textInput(label: string, fieldValue: string, onValueChange: (next: string) => void, className?: string) {
    return (
      <label className={className}>
        <span>{label}</span>
        <input type="text" value={fieldValue} onChange={(event) => onValueChange(event.target.value)} />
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
          value.education.map((entry, index) => (
            <div className="cv-entry" key={index}>
              <div className="cv-entry-grid">
                {textInput(t("profile.educationDegree"), entry.degree, (degree) => {
                  onChange({ ...value, education: updateAt(value.education, index, { degree }) });
                })}
                {textInput(t("profile.educationInstitution"), entry.institution, (institution) => {
                  onChange({ ...value, education: updateAt(value.education, index, { institution }) });
                })}
                {textInput(t("profile.educationLocation"), entry.location, (location) => {
                  onChange({ ...value, education: updateAt(value.education, index, { location }) });
                })}
                {textInput(t("profile.educationPeriod"), entry.period, (period) => {
                  onChange({ ...value, education: updateAt(value.education, index, { period }) });
                })}
                {textInput(
                  t("profile.educationDetails"),
                  entry.details,
                  (details) => onChange({ ...value, education: updateAt(value.education, index, { details }) }),
                  "profile-field-wide",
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
          ))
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
              <div className="cv-entry-grid cv-entry-grid-three">
                {textInput(t("profile.experienceRole"), entry.role, (role) => {
                  onChange({ ...value, experience: updateAt(value.experience, index, { role }) });
                })}
                {textInput(t("profile.experienceOrganization"), entry.organization, (organization) => {
                  onChange({ ...value, experience: updateAt(value.experience, index, { organization }) });
                })}
                {textInput(t("profile.experiencePeriod"), entry.period, (period) => {
                  onChange({ ...value, experience: updateAt(value.experience, index, { period }) });
                })}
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
              {textInput(t("profile.skillCategory"), group.category, (category) => {
                onChange({ ...value, skills: updateAt(value.skills, index, { category }) });
              })}
              {textInput(t("profile.skillItems"), group.itemsText, (itemsText) => {
                onChange({ ...value, skills: updateAt(value.skills, index, { itemsText }) });
              })}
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
          value.languages.map((entry, index) => (
            <div className="cv-row" key={index}>
              {textInput(t("profile.languageName"), entry.language, (language) => {
                onChange({ ...value, languages: updateAt(value.languages, index, { language }) });
              })}
              {textInput(t("profile.languageProficiency"), entry.proficiency, (proficiency) => {
                onChange({ ...value, languages: updateAt(value.languages, index, { proficiency }) });
              })}
              <button
                type="button"
                className="cv-remove"
                onClick={() => onChange({ ...value, languages: removeAt(value.languages, index) })}
              >
                {t("profile.removeEntry")}
              </button>
            </div>
          ))
        )}
      </div>
    </fieldset>
  );
}
