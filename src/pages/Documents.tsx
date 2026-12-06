import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import DocumentFieldPicker from "../components/DocumentFieldPicker";
import FilePicker from "../components/FilePicker";
import {
  applyDocumentAnalysis,
  emptyDocumentForm,
  getDetectedOptionalFields,
  getPopulatedOptionalFields,
  matchesDocumentFilters,
  optionalDocumentFieldOrder,
  type DocumentAnalysis,
  type DocumentForm,
  type OptionalDocumentField,
} from "../documentForm";
import {
  clearFieldErrors,
  focusFirstInvalid,
  hasFieldErrors,
  validateDocumentForm,
  type FieldErrors,
} from "../formValidation";
import type { TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import { buildReportData, calculateTotalWorkload, generateReportPdf, type ReportProfile } from "../report";

const documentTypes = [
  "certificate", "course", "article", "proceedings", "presentation", "event",
  "award", "project", "internship", "monitoring", "other",
];

type ScalarOptionalFormField = Exclude<OptionalDocumentField, "organization" | "event" | "tags" | "people">;

const scalarOptionalFieldConfig: Record<
  ScalarOptionalFormField,
  { labelKey: TranslationKey; type?: string; min?: string; step?: string; wide?: boolean }
> = {
  role: { labelKey: "documents.fieldRole" },
  issue_date: { labelKey: "documents.fieldIssueDate", type: "date" },
  start_date: { labelKey: "documents.fieldStartDate", type: "date" },
  end_date: { labelKey: "documents.fieldEndDate", type: "date" },
  workload_hours: { labelKey: "documents.fieldWorkload", type: "number", min: "0", step: "any" },
  city: { labelKey: "documents.fieldCity" },
  country: { labelKey: "documents.fieldCountry" },
  validation_code: { labelKey: "documents.fieldValidationCode" },
  validation_url: { labelKey: "documents.fieldValidationUrl", type: "url", wide: true },
};

type DocumentItem = {
  id: number;
  title: string | null;
  type: string;
  issue_date: string | null;
  workload_hours: number | null;
  role: string | null;
  start_date: string | null;
  end_date: string | null;
  city: string | null;
  country: string | null;
  validation_code: string | null;
  validation_url: string | null;
  organization: string | null;
  event: string | null;
  people: { name: string; role: string }[];
  tags: string[];
};

type AcademicOptions = { organizations: string[]; events: string[]; people: string[]; tags: string[] };

type PdfReading = {
  text: string;
  source: "pdf_text" | "ocr";
  used_ocr: boolean;
  has_sufficient_text: boolean;
  warnings: string[];
  regex_analysis?: DocumentAnalysis | null;
};

type PreparedFile = { name: string; stagedId: string; reading: PdfReading };

type PreparedDocument = {
  hash: string;
  duplicate: boolean;
  staged_id: string | null;
  reading: PdfReading | null;
};

type UiMessage =
  | { kind?: "status" | "alert"; key: TranslationKey; params?: Record<string, string | number> }
  | { kind?: "status" | "alert"; error: unknown; fallback: TranslationKey }
  | null;

function Documents() {
  const { locale, t, tDocType, tError, tWarning, formatDate, formatNumber } = useI18n();
  const [formValues, setFormValues] = useState<DocumentForm>(emptyDocumentForm);
  const editedFields = useRef(new Set<string>());
  const [fileName, setFileName] = useState("");
  const [fileStatus, setFileStatus] = useState<UiMessage>(null);
  const [file, setFile] = useState<PreparedFile | null>(null);
  const [saving, setSaving] = useState(false);
  const [readingStatus, setReadingStatus] = useState<UiMessage>(null);
  const [analysisStatus, setAnalysisStatus] = useState<UiMessage>(null);
  const [preparing, setPreparing] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [validationMessage, setValidationMessage] = useState<TranslationKey | undefined>();
  const [documents, setDocuments] = useState<DocumentItem[] | null>(null);
  const [listError, setListError] = useState(false);
  const [optionsError, setOptionsError] = useState(false);
  const [openError, setOpenError] = useState<UiMessage>(null);
  const [deleteError, setDeleteError] = useState<UiMessage>(null);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [reportStatus, setReportStatus] = useState<UiMessage>(null);
  const [reportError, setReportError] = useState<UiMessage>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [year, setYear] = useState("");
  const [tag, setTag] = useState("");
  const [view, setView] = useState<"list" | "form">("list");
  const [listNotice, setListNotice] = useState<UiMessage>(null);
  const [saveError, setSaveError] = useState<UiMessage>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [organization, setOrganization] = useState("");
  const [academicEvent, setAcademicEvent] = useState("");
  const [people, setPeople] = useState<{ name: string; role: string }[]>([]);
  const [tags, setTags] = useState("");
  const [visibleFields, setVisibleFields] = useState<Set<OptionalDocumentField>>(() => new Set());
  const [detectedFields, setDetectedFields] = useState<Set<OptionalDocumentField>>(() => new Set());
  const [focusRequest, setFocusRequest] = useState<{ field: OptionalDocumentField; seq: number } | null>(null);
  const [options, setOptions] = useState<AcademicOptions>({ organizations: [], events: [], people: [], tags: [] });
  const [revision, setRevision] = useState(0);
  const selection = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);
  const fileLocked = preparing || saving;
  const canSubmit = !fileLocked;

  function renderMessage(message: UiMessage): string {
    if (!message) return "";
    return "key" in message
      ? t(message.key, message.params)
      : tError(message.error, message.fallback);
  }

  useEffect(() => () => { selection.current += 1; }, []);

  useEffect(() => {
    if (!focusRequest || !formRef.current) return;
    const target = formRef.current.querySelector<HTMLElement>(
      `[data-optional-field="${focusRequest.field}"] input, [data-optional-field="${focusRequest.field}"] select`,
    );
    target?.focus?.();
  }, [focusRequest]);

  useEffect(() => {
    let active = true;
    window.__TAURI__.core.invoke<DocumentItem[]>("list_documents")
      .then((items) => { if (active) { setDocuments(items); setListError(false); } })
      .catch(() => { if (active) setListError(true); });
    window.__TAURI__.core.invoke<AcademicOptions>("list_academic_options")
      .then((items) => { if (active) { setOptions(items); setOptionsError(false); } })
      .catch(() => { if (active) setOptionsError(true); });
    return () => { active = false; };
  }, [revision]);

  function clearDetected(field: OptionalDocumentField) {
    setDetectedFields((current) => {
      if (!current.has(field)) return current;
      const next = new Set(current);
      next.delete(field);
      return next;
    });
  }

  function revealDetectedFields(analysis: DocumentAnalysis | null) {
    const detected = getDetectedOptionalFields(analysis, editedFields.current);
    if (detected.length === 0) return;
    setVisibleFields((current) => new Set([...current, ...detected]));
    setDetectedFields((current) => new Set([...current, ...detected]));
  }

  function addOptionalField(field: OptionalDocumentField) {
    setVisibleFields((current) => {
      if (current.has(field)) return current;
      const next = new Set(current);
      next.add(field);
      return next;
    });
    clearDetected(field);
    if (field === "people" && people.length === 0) {
      setPeople([{ name: "", role: "" }]);
    }
    setFocusRequest((current) => ({ field, seq: (current?.seq ?? 0) + 1 }));
  }

  function removeOptionalField(field: OptionalDocumentField) {
    editedFields.current.add(field);
    setVisibleFields((current) => {
      if (!current.has(field)) return current;
      const next = new Set(current);
      next.delete(field);
      return next;
    });
    clearDetected(field);
    if (field === "organization") {
      setOrganization("");
    } else if (field === "event") {
      setAcademicEvent("");
    } else if (field === "tags") {
      setTags("");
    } else if (field === "people") {
      setPeople([]);
      setFieldErrors((current) => {
        const next = { ...current };
        for (const key of Object.keys(next)) {
          if (key.startsWith("people.")) delete next[key];
        }
        return next;
      });
    } else {
      setFormValues((current) => ({ ...current, [field]: "" }));
      setFieldErrors((current) => field === "start_date"
        ? clearFieldErrors(current, field, "end_date")
        : clearFieldErrors(current, field));
    }
    setValidationMessage(undefined);
    setSaveError(null);
  }

  function handleFieldChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const name = event.target.name as keyof DocumentForm;
    const value = event.target.value;
    editedFields.current.add(name);
    if (name !== "type" && name !== "title") {
      clearDetected(name as OptionalDocumentField);
    }
    setFormValues((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => name === "start_date"
      ? clearFieldErrors(current, name, "end_date")
      : clearFieldErrors(current, name));
    setValidationMessage(undefined);
    setSaveError(null);
  }

  async function handleFileChange(selectedFile: File) {
    if (fileLocked) return;
    const selected = ++selection.current;
    setFile(null);
    setFileName("");
    setFileStatus(null);
    setReadingStatus(null);
    setAnalysisStatus(null);
    setValidationMessage(undefined);
    setSaveError(null);
    if (editing === null) {
      editedFields.current.clear();
      setFormValues(emptyDocumentForm);
      setOrganization("");
      setAcademicEvent("");
      setPeople([]);
      setTags("");
      setVisibleFields(new Set());
      setDetectedFields(new Set());
      setFieldErrors({});
    } else {
      setFieldErrors((current) => clearFieldErrors(current, "file"));
    }
    if (![".pdf", ".png", ".jpg", ".jpeg"].some((extension) => selectedFile.name.toLowerCase().endsWith(extension))) {
      setFileStatus({ kind: "alert", key: "documents.invalidFileExtension" });
      return;
    }
    setPreparing(true);
    setFileName(selectedFile.name);
    setReadingStatus({ kind: "status", key: "documents.readingFile" });
    let text: string;
    try {
      const bytes = new Uint8Array(await selectedFile.arrayBuffer());
      if (selected !== selection.current) return;
      const prepared = await window.__TAURI__.core.invoke<PreparedDocument>(
        "prepare_document",
        bytes,
        editing !== null ? { headers: { "x-exclude-id": String(editing) } } : undefined,
      ).catch((error: unknown) => {
        if (selected === selection.current) {
          if (editing !== null) setFileName("");
          setReadingStatus({ kind: "alert", error, fallback: "documents.readError" });
        }
        return null;
      });
      if (!prepared || selected !== selection.current) return;
      if (prepared.duplicate) {
        if (editing !== null) setFileName("");
        setReadingStatus(null);
        setFileStatus({ kind: "alert", key: "documents.duplicateFile", params: { hash: prepared.hash } });
        return;
      }
      if (!prepared.reading || !prepared.staged_id) {
        if (editing !== null) setFileName("");
        setReadingStatus({ kind: "alert", key: "documents.readError" });
        return;
      }
      setFileStatus({ kind: "status", key: "documents.fileHash", params: { hash: prepared.hash } });
      text = prepared.reading.text.trim() ? prepared.reading.text : "";
      setFile({ name: selectedFile.name, stagedId: prepared.staged_id, reading: { ...prepared.reading, text } });
      setFieldErrors((current) => clearFieldErrors(current, "file"));
      setReadingStatus(null);
      if (text && prepared.reading.regex_analysis) {
        revealDetectedFields(prepared.reading.regex_analysis);
        setFormValues((current) => {
          const next = applyDocumentAnalysis(current, editedFields.current as Set<keyof DocumentForm>, prepared.reading?.regex_analysis ?? null);
          return next;
        });
      }
    } catch {
      if (selected === selection.current) {
        if (editing !== null) setFileName("");
        setFileStatus({ kind: "alert", key: "documents.processError" });
      }
      return;
    } finally {
      if (selected === selection.current) setPreparing(false);
    }
    await suggestFields(text, selected);
  }

  async function suggestFields(text: string, selected: number) {
    if (!text) {
      setAnalysisStatus({ kind: "status", key: "documents.noExtractedText" });
      return;
    }
    setAnalysisStatus({ kind: "status", key: "documents.checkingOllama" });
    try {
      const status = await window.__TAURI__.core.invoke<"model_available" | "model_missing" | "unavailable">("check_ollama");
      if (selected !== selection.current) return;
      if (status !== "model_available") {
        setAnalysisStatus({
          kind: "status",
          key: status === "unavailable" ? "documents.ollamaUnavailable" : "documents.ollamaModelMissing",
        });
        return;
      }
      setAnalysisStatus({ kind: "status", key: "documents.analyzing" });
      const result = await window.__TAURI__.core.invoke<DocumentAnalysis>("analyze_pdf_text", { text });
      if (selected !== selection.current) return;
      revealDetectedFields(result);
      setFormValues((current) => applyDocumentAnalysis(current, editedFields.current as Set<keyof DocumentForm>, result));
      if (!editedFields.current.has("organization")) setOrganization(result.organization ?? "");
      if (!editedFields.current.has("event")) setAcademicEvent(result.event ?? "");
      setAnalysisStatus({ kind: "status", key: "documents.analysisComplete" });
    } catch (error) {
      if (selected === selection.current) setAnalysisStatus({ kind: "alert", error, fallback: "documents.analysisError" });
    }
  }

  function resetFormFields() {
    setFile(null);
    setFileName("");
    setFileStatus(null);
    setReadingStatus(null);
    setAnalysisStatus(null);
    setPreparing(false);
    setFieldErrors({});
    setValidationMessage(undefined);
    setSaveError(null);
    editedFields.current.clear();
    setFormValues(emptyDocumentForm);
    setOrganization("");
    setAcademicEvent("");
    setPeople([]);
    setTags("");
    setVisibleFields(new Set());
    setDetectedFields(new Set());
    setFocusRequest(null);
  }

  function openNewDocument() {
    if (fileLocked) return;
    selection.current += 1;
    setEditing(null);
    setListNotice(null);
    setConfirmDeleteId(null);
    resetFormFields();
    setView("form");
  }

  function closeForm() {
    if (fileLocked) return;
    selection.current += 1;
    setEditing(null);
    resetFormFields();
    setView("list");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const errors = validateDocumentForm({
      editing: editing !== null,
      hasFile: file !== null,
      form: formValues,
      people,
    });
    if (hasFieldErrors(errors)) {
      setFieldErrors(errors);
      setValidationMessage("validation.formSummary");
      focusFirstInvalid(event.currentTarget);
      return;
    }
    selection.current += 1;
    setReadingStatus(null);
    setAnalysisStatus(null);
    setFieldErrors({});
    setValidationMessage(undefined);
    setSaveError(null);
    const value = (field: keyof DocumentForm) => formValues[field].trim() || null;
    const workload = value("workload_hours");
    setSaving(true);
    setFileStatus({ kind: "status", key: "documents.savingFile" });
    try {
      const document = {
        document_type: formValues.type,
        title: value("title"),
        role: value("role"),
        issue_date: value("issue_date"),
        start_date: value("start_date"),
        end_date: value("end_date"),
        workload_hours: workload === null ? null : Number(workload),
        city: value("city"),
        country: value("country"),
        validation_code: value("validation_code"),
        validation_url: value("validation_url"),
        original_filename: file?.name ?? "",
        extracted_text: file?.reading.text ?? "",
        organization: organization.trim() || null,
        event: academicEvent.trim() || null,
        people: people.map((person) => ({ name: person.name.trim(), role: person.role.trim() })),
        tags: tags.split(",").map((entry) => entry.trim()).filter(Boolean),
      };
      let nextMessage: UiMessage;
      if (editing !== null) {
        await window.__TAURI__.core.invoke("update_document", {
          id: editing,
          document,
          stagedId: file?.stagedId ?? null,
        });
        nextMessage = { kind: "status", key: "documents.updated" };
      } else {
        if (!file) return;
        const path = await window.__TAURI__.core.invoke<string>("store_document", {
          stagedId: file.stagedId,
          document,
        });
        nextMessage = { kind: "status", key: "documents.registered", params: { path } };
      }
      resetFormFields();
      setEditing(null);
      setListNotice(nextMessage);
      setRevision((current) => current + 1);
      setView("list");
    } catch (error) {
      setFileStatus(null);
      setSaveError({ kind: "alert", error, fallback: "documents.saveError" });
    } finally {
      setSaving(false);
    }
  }

  const visibleDocuments = documents?.filter((document) => matchesDocumentFilters(document, search, filter, year, tag));
  const years = [...new Set((documents ?? []).map((document) => (document.issue_date || document.start_date || document.end_date || "").slice(0, 4)).filter(Boolean))].sort().reverse();
  const totalHours = calculateTotalWorkload(visibleDocuments ?? []);

  function editDocument(document: DocumentItem) {
    if (fileLocked) return;
    selection.current += 1;
    setEditing(document.id);
    setListNotice(null);
    setConfirmDeleteId(null);
    setFile(null);
    setFileName("");
    setFileStatus(null);
    setReadingStatus(null);
    setAnalysisStatus(null);
    setFieldErrors({});
    setValidationMessage(undefined);
    setSaveError(null);
    editedFields.current = new Set([...Object.keys(emptyDocumentForm), "organization", "event"]);
    const nextFormValues: DocumentForm = {
      type: document.type,
      title: document.title ?? "",
      role: document.role ?? "",
      issue_date: document.issue_date ?? "",
      start_date: document.start_date ?? "",
      end_date: document.end_date ?? "",
      workload_hours: document.workload_hours?.toString() ?? "",
      city: document.city ?? "",
      country: document.country ?? "",
      validation_code: document.validation_code ?? "",
      validation_url: document.validation_url ?? "",
    };
    const nextOrganization = document.organization ?? "";
    const nextEvent = document.event ?? "";
    const nextTags = document.tags.join(", ");
    setFormValues(nextFormValues);
    setOrganization(nextOrganization);
    setAcademicEvent(nextEvent);
    setPeople(document.people);
    setTags(nextTags);
    setVisibleFields(new Set(getPopulatedOptionalFields({
      form: nextFormValues,
      organization: nextOrganization,
      event: nextEvent,
      tags: nextTags,
      people: document.people,
    })));
    setDetectedFields(new Set());
    setView("form");
  }

  async function openDocument(id: number) {
    setOpenError(null);
    try {
      await window.__TAURI__.core.invoke("open_document", { id });
    } catch (error) {
      setOpenError({ error, fallback: "documents.openError" });
    }
  }

  async function deleteDocument(id: number) {
    if (deleting || fileLocked) return;
    setDeleting(true);
    setDeleteError(null);
    setListNotice(null);
    try {
      await window.__TAURI__.core.invoke("delete_document", { id });
      setConfirmDeleteId(null);
      if (editing === id) closeForm();
      setRevision((current) => current + 1);
    } catch (error) {
      setDeleteError({ error, fallback: "documents.deleteError" });
    } finally {
      setDeleting(false);
    }
  }

  async function generateReport() {
    if (generatingReport || !visibleDocuments || visibleDocuments.length === 0) return;
    setGeneratingReport(true);
    setReportStatus(null);
    setReportError(null);
    try {
      const profile = await window.__TAURI__.core.invoke<ReportProfile>("get_profile");
      const report = buildReportData(profile, visibleDocuments, { search, type: filter, year, tag });
      const generatedDate = new Date().toISOString().slice(0, 10);
      const pdfBytes = generateReportPdf(report, generatedDate, locale);
      const filename = `certdex-report-${generatedDate}.pdf`;
      const path = await window.__TAURI__.core.invoke<string>("save_report_pdf", pdfBytes, {
        headers: { "x-filename": filename },
      });
      setReportStatus({ key: "documents.reportSaved", params: { path } });
    } catch (error) {
      setReportError({ error, fallback: "documents.reportError" });
    } finally {
      setGeneratingReport(false);
    }
  }

  const documentDisplayTitle = (document: DocumentItem) =>
    document.title || t("documents.fallbackDocumentTitle", { id: document.id });

  const emptyValue = t("documents.emptyValue");
  const orderedVisibleFields = optionalDocumentFieldOrder.filter((field) => visibleFields.has(field));

  function renderOptionalHeader(field: OptionalDocumentField, label: string, htmlFor?: string) {
    return (
      <div className="optional-field-header">
        {htmlFor ? (
          <label className="optional-field-label" htmlFor={htmlFor}>
            <span>{label}</span>
            {detectedFields.has(field) && <span className="detected-badge">{t("documents.detectedBadge")}</span>}
          </label>
        ) : (
          <span className="optional-field-heading">{label}</span>
        )}
        <button
          type="button"
          className="optional-field-remove"
          aria-label={t("documents.removeFieldAria", { field: label })}
          onClick={() => removeOptionalField(field)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>
    );
  }

  function renderOptionalField(field: OptionalDocumentField) {
    if (field === "organization" || field === "event") {
      const label = t(field === "organization" ? "documents.fieldOrganization" : "documents.fieldEvent");
      const value = field === "organization" ? organization : academicEvent;
      const setValue = field === "organization" ? setOrganization : setAcademicEvent;
      return (
        <div key={field} data-optional-field={field} className="document-optional-field">
          {renderOptionalHeader(field, label, `doc-field-${field}`)}
          <input
            id={`doc-field-${field}`}
            list={field === "organization" ? "organization-options" : "event-options"}
            value={value}
            onChange={(event) => {
              editedFields.current.add(field);
              clearDetected(field);
              setValue(event.target.value);
              setSaveError(null);
            }}
          />
        </div>
      );
    }

    if (field === "tags") {
      const label = t("documents.fieldTags");
      return (
        <div key={field} data-optional-field={field} className="document-optional-field profile-field-wide">
          {renderOptionalHeader(field, label, "doc-field-tags")}
          <input
            id="doc-field-tags"
            value={tags}
            onChange={(event) => {
              setTags(event.target.value);
              setSaveError(null);
            }}
          />
          {options.tags.length > 0 && (
            <div className="existing-tags">
              {t("documents.existingTags")}{" "}
              {options.tags.map((name) => (
                <button
                  type="button"
                  className="open-pdf"
                  key={name}
                  onClick={() => setTags((current) =>
                    current.split(",").some((value) => value.trim().toLocaleLowerCase() === name.toLocaleLowerCase())
                      ? current
                      : [current.trim(), name].filter(Boolean).join(", "),
                  )}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (field === "people") {
      return (
        <div key={field} data-optional-field={field} className="document-optional-field profile-field-wide">
          {renderOptionalHeader(field, t("documents.peopleHeading"))}
          {people.map((person, index) => {
            const nameError = fieldErrors[`people.${index}.name`];
            const roleError = fieldErrors[`people.${index}.role`];
            return (
              <div className="person-row" key={index}>
                <label data-required="true">
                  <span>{t("documents.personName")}</span>
                  <input
                    list="people-options"
                    value={person.name}
                    required
                    aria-invalid={nameError ? "true" : undefined}
                    onChange={(event) => {
                      const nextName = event.target.value;
                      setPeople((current) => current.map((item, i) => i === index ? { ...item, name: nextName } : item));
                      setFieldErrors((current) => clearFieldErrors(current, `people.${index}.name`));
                      setValidationMessage(undefined);
                    }}
                  />
                  {nameError && <span className="field-error">{t(nameError)}</span>}
                </label>
                <label data-required="true">
                  <span>{t("documents.personRole")}</span>
                  <input
                    value={person.role}
                    required
                    aria-invalid={roleError ? "true" : undefined}
                    onChange={(event) => {
                      const nextRole = event.target.value;
                      setPeople((current) => current.map((item, i) => i === index ? { ...item, role: nextRole } : item));
                      setFieldErrors((current) => clearFieldErrors(current, `people.${index}.role`));
                      setValidationMessage(undefined);
                    }}
                  />
                  {roleError && <span className="field-error">{t(roleError)}</span>}
                </label>
                <button
                  type="button"
                  className="open-pdf"
                  onClick={() => {
                    const nextPeople = people.filter((_, i) => i !== index);
                    if (nextPeople.length === 0) {
                      removeOptionalField("people");
                      return;
                    }
                    setPeople(nextPeople);
                    setFieldErrors((current) => {
                      const next = { ...current };
                      for (const key of Object.keys(next)) {
                        if (key.startsWith("people.")) delete next[key];
                      }
                      return next;
                    });
                    setValidationMessage(undefined);
                  }}
                >
                  {t("documents.removePerson")}
                </button>
              </div>
            );
          })}
          <div>
            <button
              type="button"
              className="open-pdf"
              onClick={() => setPeople((current) => [...current, { name: "", role: "" }])}
            >
              {t("documents.addPerson")}
            </button>
          </div>
        </div>
      );
    }

    const config = scalarOptionalFieldConfig[field];
    const label = t(config.labelKey);
    const errorKey = fieldErrors[field];
    return (
      <div
        key={field}
        data-optional-field={field}
        className={config.wide ? "document-optional-field profile-field-wide" : "document-optional-field"}
      >
        {renderOptionalHeader(field, label, `doc-field-${field}`)}
        <input
          id={`doc-field-${field}`}
          name={field}
          value={formValues[field]}
          aria-invalid={errorKey ? "true" : undefined}
          onChange={handleFieldChange}
          type={config.type}
          min={config.min}
          step={config.step}
        />
        {errorKey && <span className="field-error">{t(errorKey)}</span>}
      </div>
    );
  }

  return (
    <section className="profile">
      <div key={view} className="documents-stage">
        {view === "list" ? (
          <>
            <div className="documents-header">
              <h1>{t("documents.title")}</h1>
              <button type="button" className="liquid-glass-chip glass-cta" onClick={openNewDocument}>
                {t("documents.newDocument")}
              </button>
            </div>
            {listNotice && <p role="status" className="surface-notice">{renderMessage(listNotice)}</p>}
            <section className="documents-list" aria-label={t("documents.title")}>
              {optionsError && <p role="alert" className="surface-notice">{t("documents.optionsLoadError")}</p>}
              <div className="document-filters liquid-glass">
                <label className="document-filter"><span>{t("documents.searchLabel")}</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                <label className="document-filter">
                  <span>{t("documents.filterTypeLabel")}</span>
                  <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                    <option value="">{t("documents.allTypes")}</option>
                    {documentTypes.map((type) => <option key={type} value={type}>{tDocType(type)}</option>)}
                  </select>
                </label>
                <label className="document-filter"><span>{t("documents.filterYearLabel")}</span><select value={year} onChange={(event) => setYear(event.target.value)}><option value="">{t("documents.allYears")}</option>{years.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                <label className="document-filter"><span>{t("documents.filterTagLabel")}</span><select value={tag} onChange={(event) => setTag(event.target.value)}><option value="">{t("documents.allTags")}</option>{options.tags.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
              </div>
              {documents && !listError && (
                <>
                  <div className="documents-toolbar">
                    <p className="workload-chip">{t("documents.totalWorkload", { hours: formatNumber(totalHours) })}</p>
                    <div className="profile-actions">
                      <button
                        type="button"
                        className="liquid-glass-chip glass-secondary"
                        disabled={generatingReport || !visibleDocuments?.length}
                        onClick={generateReport}
                      >
                        {generatingReport ? t("documents.generatingReport") : t("documents.generateReport")}
                      </button>
                    </div>
                  </div>
                  {reportStatus && <p role="status" className="surface-notice">{renderMessage(reportStatus)}</p>}
                  {reportError && <p role="alert" className="surface-notice">{renderMessage(reportError)}</p>}
                </>
              )}
              {listError ? <p role="alert" className="surface-notice">{t("documents.loadError")}</p> : documents === null ? <p role="status" className="surface-notice">{t("documents.loading")}</p> : (
                visibleDocuments?.length === 0 ? (
                  <p className="documents-empty surface-panel">{t("documents.empty")}</p>
                ) : (
                  <div className="documents-table surface-panel">
                    <table>
                      <thead><tr><th>{t("documents.tableTitle")}</th><th>{t("documents.tableType")}</th><th>{t("documents.tableIssueDate")}</th><th>{t("documents.tableWorkload")}</th><th>{t("documents.tableFile")}</th><th>{t("documents.tableEdit")}</th><th>{t("documents.tableDelete")}</th></tr></thead>
                      <tbody>
                        {visibleDocuments?.map((document) => (
                          <tr key={document.id}>
                            <td data-label={t("documents.tableTitle")}>{document.title || emptyValue}</td>
                            <td data-label={t("documents.tableType")}>{tDocType(document.type)}</td>
                            <td data-label={t("documents.tableIssueDate")}>{formatDate(document.issue_date, emptyValue)}</td>
                            <td data-label={t("documents.tableWorkload")}>{document.workload_hours !== null ? formatNumber(document.workload_hours) : emptyValue}</td>
                            <td data-label={t("documents.tableFile")}><button type="button" className="open-pdf" onClick={() => openDocument(document.id)} aria-label={t("documents.openFileAria", { title: documentDisplayTitle(document) })}>{t("documents.openFile")}</button></td>
                            <td data-label={t("documents.tableEdit")}><button type="button" className="open-pdf" disabled={fileLocked || deleting} onClick={() => editDocument(document)} aria-label={t("documents.editAria", { title: documentDisplayTitle(document) })}>{t("documents.edit")}</button></td>
                            <td data-label={t("documents.tableDelete")}>
                              {confirmDeleteId === document.id ? (
                                <span className="delete-actions">
                                  <button type="button" className="delete-confirm" disabled={fileLocked || deleting} onClick={() => deleteDocument(document.id)} aria-label={t("documents.confirmDeleteAria", { title: documentDisplayTitle(document) })}>{t("documents.confirmDelete")}</button>
                                  <button type="button" className="open-pdf" disabled={deleting} onClick={() => setConfirmDeleteId(null)}>{t("documents.cancel")}</button>
                                </span>
                              ) : (
                                <button type="button" className="open-pdf" disabled={fileLocked || deleting} onClick={() => { setDeleteError(null); setConfirmDeleteId(document.id); }} aria-label={t("documents.deleteAria", { title: documentDisplayTitle(document) })}>{t("documents.delete")}</button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
              {openError && <p role="alert" className="surface-notice">{renderMessage(openError)}</p>}
              {deleteError && <p role="alert" className="surface-notice">{renderMessage(deleteError)}</p>}
            </section>
          </>
        ) : (
          <>
            <div className="documents-header">
              <h1>{editing === null ? t("documents.formRegisterTitle") : t("documents.formEditTitle")}</h1>
              <button type="button" className="liquid-glass-chip glass-secondary" disabled={fileLocked} onClick={closeForm}>
                {t("documents.backToList")}
              </button>
            </div>
            <form ref={formRef} className="document-form" noValidate onSubmit={handleSubmit}>
              <div className="document-file-bar liquid-glass" data-invalid={fieldErrors.file ? "true" : undefined}>
                <FilePicker
                  label={editing === null ? t("documents.fileLabel") : t("documents.replaceFileLabel")}
                  accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                  fileName={fileName}
                  disabled={fileLocked}
                  required={editing === null}
                  onSelect={handleFileChange}
                />
                {fieldErrors.file && <p role="alert" className="field-error">{t(fieldErrors.file)}</p>}
                {readingStatus && (
                  <p role={readingStatus.kind ?? "status"} className="surface-notice">
                    {renderMessage(readingStatus)}
                  </p>
                )}
                {file?.reading.warnings.map((warning) => <p role="alert" className="surface-notice" key={warning}>{tWarning(warning)}</p>)}
                {analysisStatus && (
                  <p role={analysisStatus.kind ?? "status"} className="surface-notice">
                    {renderMessage(analysisStatus)}
                  </p>
                )}
                {fileStatus && (
                  <div className="document-file" aria-live="polite">
                    <p role={fileStatus.kind ?? "status"} className="surface-notice">
                      {renderMessage(fileStatus)}
                    </p>
                  </div>
                )}
              </div>
              <fieldset className="profile-fields surface-panel" disabled={saving}>
                <label data-required="true">
                  <span>{t("documents.fieldType")}</span>
                  <select
                    name="type"
                    value={formValues.type}
                    required
                    aria-invalid={fieldErrors.type ? "true" : undefined}
                    onChange={handleFieldChange}
                  >
                    <option value="">{t("documents.selectType")}</option>
                    {documentTypes.map((type) => <option key={type} value={type}>{tDocType(type)}</option>)}
                  </select>
                  {fieldErrors.type && <span className="field-error">{t(fieldErrors.type)}</span>}
                </label>
                <label data-required="true">
                  <span>{t("documents.fieldTitle")}</span>
                  <input
                    name="title"
                    value={formValues.title}
                    required
                    aria-invalid={fieldErrors.title ? "true" : undefined}
                    onChange={handleFieldChange}
                  />
                  {fieldErrors.title && <span className="field-error">{t(fieldErrors.title)}</span>}
                </label>
                <datalist id="organization-options">{options.organizations.map((name) => <option key={name} value={name} />)}</datalist>
                <datalist id="event-options">{options.events.map((name) => <option key={name} value={name} />)}</datalist>
                <datalist id="people-options">{options.people.map((name) => <option key={name} value={name} />)}</datalist>
                {orderedVisibleFields.length > 0 && (
                  <div className="document-optional-grid profile-field-wide">
                    {orderedVisibleFields.map((field) => renderOptionalField(field))}
                  </div>
                )}
                {visibleFields.size < optionalDocumentFieldOrder.length && (
                  <div className="document-optional-footer profile-field-wide">
                    <DocumentFieldPicker
                      visibleFields={visibleFields}
                      disabled={saving}
                      onAdd={addOptionalField}
                    />
                    {orderedVisibleFields.length === 0 && (
                      <span className="cv-hint">{t("documents.optionalHint")}</span>
                    )}
                  </div>
                )}
              </fieldset>
              {validationMessage && <p role="alert" className="surface-notice">{t(validationMessage)}</p>}
              {saveError && <p role="alert" className="surface-notice">{renderMessage(saveError)}</p>}
              <div className="profile-actions">
                <button type="submit" className="liquid-glass-chip glass-cta" disabled={!canSubmit}>{saving ? t("documents.saving") : editing === null ? t("documents.registerButton") : t("documents.saveChanges")}</button>
                <button type="button" className="liquid-glass-chip glass-secondary" disabled={fileLocked} onClick={closeForm}>{t("documents.cancel")}</button>
              </div>
            </form>
          </>
        )}
      </div>
    </section>
  );
}

export default Documents;
