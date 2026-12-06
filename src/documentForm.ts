export type DocumentForm = {
  type: string;
  title: string;
  role: string;
  issue_date: string;
  start_date: string;
  end_date: string;
  workload_hours: string;
  city: string;
  country: string;
  validation_code: string;
  validation_url: string;
};

export type DocumentAnalysis = {
  [Field in keyof DocumentForm]: Field extends "workload_hours" ? number | null : string | null;
} & {
  organization?: string | null;
  event?: string | null;
};

export const emptyDocumentForm: DocumentForm = {
  type: "", title: "", role: "", issue_date: "", start_date: "", end_date: "",
  workload_hours: "", city: "", country: "", validation_code: "", validation_url: "",
};

export type OptionalDocumentField =
  | "organization"
  | "event"
  | "role"
  | "issue_date"
  | "start_date"
  | "end_date"
  | "workload_hours"
  | "city"
  | "country"
  | "validation_code"
  | "validation_url"
  | "tags"
  | "people";

export const optionalDocumentFieldOrder: readonly OptionalDocumentField[] = [
  "organization",
  "event",
  "role",
  "issue_date",
  "start_date",
  "end_date",
  "workload_hours",
  "city",
  "country",
  "validation_code",
  "validation_url",
  "tags",
  "people",
];

export type OptionalFieldGroupId = "context" | "schedule" | "details";

export const optionalDocumentFieldGroups: readonly {
  id: OptionalFieldGroupId;
  fields: readonly OptionalDocumentField[];
}[] = [
  { id: "context", fields: ["organization", "event", "role"] },
  { id: "schedule", fields: ["issue_date", "start_date", "end_date", "workload_hours", "city", "country"] },
  { id: "details", fields: ["validation_code", "validation_url", "tags", "people"] },
];

export function getPopulatedOptionalFields(input: {
  form: DocumentForm;
  organization: string;
  event: string;
  tags: string;
  people: { name: string; role: string }[];
}): OptionalDocumentField[] {
  return optionalDocumentFieldOrder.filter((field) => {
    if (field === "organization") return input.organization.trim().length > 0;
    if (field === "event") return input.event.trim().length > 0;
    if (field === "tags") return input.tags.trim().length > 0;
    if (field === "people") return input.people.length > 0;
    return input.form[field].trim().length > 0;
  });
}

export function getDetectedOptionalFields(
  analysis: DocumentAnalysis | null,
  edited: ReadonlySet<string>,
): OptionalDocumentField[] {
  if (!analysis) return [];
  const detected: OptionalDocumentField[] = [];
  for (const field of optionalDocumentFieldOrder) {
    if (field === "tags" || field === "people" || edited.has(field)) continue;
    const raw = analysis[field];
    if (raw == null) continue;
    const text = String(raw).trim();
    if (!text) continue;
    if ((field === "issue_date" || field === "start_date" || field === "end_date") && !/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      continue;
    }
    detected.push(field);
  }
  return detected;
}

export function applyDocumentAnalysis(current: DocumentForm, edited: ReadonlySet<keyof DocumentForm>, analysis: DocumentAnalysis | null): DocumentForm {
  const result = { ...current };
  for (const field of Object.keys(emptyDocumentForm) as (keyof DocumentForm)[]) {
    if (edited.has(field)) continue;
    const value = analysis?.[field];
    const isDate = field === "issue_date" || field === "start_date" || field === "end_date";
    const text = value == null ? "" : String(value);
    result[field] = isDate && text && !/^\d{4}-\d{2}-\d{2}$/.test(text) ? "" : text;
  }
  return result;
}

type FilterableDocument = {
  type: string;
  title: string | null;
  role: string | null;
  city: string | null;
  country: string | null;
  issue_date: string | null;
  start_date: string | null;
  end_date: string | null;
  organization: string | null;
  event: string | null;
  people: { name: string; role: string }[];
  tags: string[];
};

export function matchesDocumentFilters(document: FilterableDocument, search: string, type: string, year: string, tag: string): boolean {
  const query = search.trim().toLocaleLowerCase();
  return (!type || document.type === type)
    && (!year || (document.issue_date || document.start_date || document.end_date || "").startsWith(year))
    && (!tag || document.tags.includes(tag))
    && (!query || [
      document.title, document.role, document.city, document.country,
      document.organization, document.event,
      ...document.people.flatMap((person) => [person.name, person.role]),
      ...document.tags,
    ].some((value) => value?.toLocaleLowerCase().includes(query)));
}
