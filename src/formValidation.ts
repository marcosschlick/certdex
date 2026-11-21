import type { FormEvent } from "react";
import type { TranslationKey } from "./i18n.ts";

export function invalidFieldMessage(event: FormEvent<HTMLFormElement>): TranslationKey | undefined {
  event.preventDefault();
  const field = event.currentTarget.querySelector<HTMLInputElement>("input:invalid, select:invalid, textarea:invalid");
  if (!field || event.target !== field) return;
  field.focus();
  if (field.validity.valueMissing) return "validation.required";
  if (field.type === "email") return "validation.email";
  if (field.type === "url") return "validation.url";
  if (field.type === "number") return "validation.workload";
  return "validation.invalid";
}
