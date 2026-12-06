import { useEffect, useRef, useState } from "react";
import {
  optionalDocumentFieldGroups,
  type OptionalDocumentField,
  type OptionalFieldGroupId,
} from "../documentForm";
import type { TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";

type DocumentFieldPickerProps = {
  visibleFields: ReadonlySet<OptionalDocumentField>;
  disabled?: boolean;
  onAdd: (field: OptionalDocumentField) => void;
};

const groupLabelKeys: Record<OptionalFieldGroupId, TranslationKey> = {
  context: "documents.groupContext",
  schedule: "documents.groupSchedule",
  details: "documents.groupDetails",
};

const fieldLabelKeys: Record<OptionalDocumentField, TranslationKey> = {
  organization: "documents.fieldOrganization",
  event: "documents.fieldEvent",
  role: "documents.fieldRole",
  issue_date: "documents.fieldIssueDate",
  start_date: "documents.fieldStartDate",
  end_date: "documents.fieldEndDate",
  workload_hours: "documents.fieldWorkload",
  city: "documents.fieldCity",
  country: "documents.fieldCountry",
  validation_code: "documents.fieldValidationCode",
  validation_url: "documents.fieldValidationUrl",
  tags: "documents.pickerTags",
  people: "documents.peopleHeading",
};

export default function DocumentFieldPicker({
  visibleFields,
  disabled = false,
  onAdd,
}: DocumentFieldPickerProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<"bottom" | "top">("bottom");
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const availableGroups = optionalDocumentFieldGroups
    .map((group) => ({
      id: group.id,
      fields: group.fields.filter((field) => !visibleFields.has(field)),
    }))
    .filter((group) => group.fields.length > 0);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;

    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (availableGroups.length === 0) return null;

  function toggleOpen() {
    if (disabled) return;
    if (!open) {
      const rect = triggerRef.current?.getBoundingClientRect?.();
      const shouldOpenTop = Boolean(
        rect
        && typeof window !== "undefined"
        && typeof window.innerHeight === "number"
        && window.innerHeight - rect.bottom < 300
        && rect.top > 300,
      );
      setPlacement(shouldOpenTop ? "top" : "bottom");
    }
    setOpen((current) => !current);
  }

  return (
    <div ref={containerRef} className="document-field-picker">
      <button
        ref={triggerRef}
        type="button"
        className="liquid-glass-chip glass-secondary field-picker-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls="document-field-picker-menu"
        disabled={disabled}
        onClick={toggleOpen}
      >
        <svg className="field-picker-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </svg>
        <span>{t("documents.addInformation")}</span>
      </button>
      <div
        id="document-field-picker-menu"
        role="menu"
        aria-label={t("documents.addInformation")}
        aria-hidden={!open}
        data-open={open ? "true" : "false"}
        data-placement={placement}
        className="field-picker-popover"
      >
        <div className="settings-popover-header">
          <span>{t("documents.selectInformationType")}</span>
        </div>
        <div className="field-picker-groups">
          {availableGroups.map((group) => (
            <div key={group.id} className="settings-group">
              <span className="settings-group-label">{t(groupLabelKeys[group.id])}</span>
              <div className="field-picker-options">
                {group.fields.map((field) => (
                  <button
                    key={field}
                    type="button"
                    role="menuitem"
                    tabIndex={open ? 0 : -1}
                    className="settings-option field-picker-option"
                    onClick={() => {
                      setOpen(false);
                      onAdd(field);
                    }}
                  >
                    <span>{t(fieldLabelKeys[field])}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
