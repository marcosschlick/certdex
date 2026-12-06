import { useId, useRef } from "react";
import { useI18n } from "../i18nContext";

type FilePickerProps = {
  label: string;
  accept: string;
  fileName?: string;
  disabled?: boolean;
  required?: boolean;
  onSelect: (file: File) => void;
};

export default function FilePicker({ label, accept, fileName, disabled, required, onSelect }: FilePickerProps) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const buttonId = useId();
  const fileId = useId();

  return (
    <div className="file-field" data-required={required ? "true" : undefined}>
      <span id={labelId}>{label}</span>
      <div className="file-picker">
        <input type="file" ref={input} accept={accept} disabled={disabled} hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onSelect(file);
        }} />
        <button type="button" className="liquid-glass-chip glass-secondary" id={buttonId} disabled={disabled} aria-labelledby={`${buttonId} ${labelId}`} aria-describedby={fileId} onClick={() => input.current?.click()}>
          {t("file.choose")}
        </button>
        <span id={fileId} aria-live="polite">{fileName || t("file.none")}</span>
      </div>
    </div>
  );
}
