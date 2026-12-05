import test from "node:test";
import assert from "node:assert/strict";
import { createComponent } from "./componentHarness.mjs";

const createDocuments = (invoke, runEffects = false) => createComponent("Documents", invoke, runEffects);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((success, failure) => { resolve = success; reject = failure; });
  return { promise, resolve, reject };
}

const pdf = (name) => ({ name, arrayBuffer: async () => new Uint8Array([1]).buffer });
const openNewDocument = (view) => view.find((node) => node.type === "button" && node.props.children === "New document").props.onClick();
const backToListButton = (view) => view.find((node) => node.type === "button" && node.props.children === "Back to documents");
const filePicker = (view) => view.find((node) => node.type?.name === "FilePicker");
const documentFields = (view) => view.find((node) => node.type === "fieldset");
const registerButton = (view) => view.find((node) => node.type === "button" && node.props.type === "submit");
const typeSelect = (view) => view.find((node) => node.type === "select" && node.props.name === "type");
const titleInput = (view) => view.find((node) => node.type === "input" && node.props.name === "title");
const reading = { text: "Document text", source: "pdf_text", used_ocr: false, has_sufficient_text: true, warnings: [] };

test("registration waits for PDF reading and leaves the form editable", async () => {
  const read = deferred();
  const analysis = deferred();
  const view = createDocuments((command) => {
    if (command === "hash_document") return Promise.resolve("hash");
    if (command === "document_hash_exists") return Promise.resolve(false);
    if (command === "read_selected_document") return read.promise;
    if (command === "check_ollama") return Promise.resolve("model_available");
    if (command === "analyze_pdf_text") return analysis.promise;
    throw new Error(command);
  });
  openNewDocument(view);
  const processing = filePicker(view).props.onSelect(pdf("first.pdf"));
  assert.equal(documentFields(view).props.disabled, false);
  await new Promise(setImmediate);
  assert.equal(registerButton(view).props.disabled, true);
  titleInput(view).props.onChange({ target: { name: "title", value: "Manual title" } });
  read.resolve({ ...reading, regex_analysis: { title: "Suggested title", workload_hours: 12 } });
  await new Promise(setImmediate);
  assert.equal(titleInput(view).props.value, "Manual title");
  assert.equal(registerButton(view).props.disabled, false);
  assert.equal(documentFields(view).props.disabled, false);
  analysis.reject("Analysis failed");
  await processing;
  assert.equal(registerButton(view).props.disabled, false);
  assert.equal(documentFields(view).props.disabled, false);

  const failure = deferred();
  const failedView = createDocuments((command) => command === "hash_document" ? Promise.resolve("hash") :
    command === "document_hash_exists" ? Promise.resolve(false) : failure.promise);
  openNewDocument(failedView);
  const failedProcessing = filePicker(failedView).props.onSelect(pdf("bad.pdf"));
  await new Promise(setImmediate);
  failure.reject("Invalid PDF");
  await failedProcessing;
  assert.equal(registerButton(failedView).props.disabled, true);
  assert.equal(documentFields(failedView).props.disabled, false);
});

test("edits an existing document with its associations", async () => {
  const existing = { id: 5, type: "course", title: "Existing", role: "Speaker", issue_date: "2025-01-01", start_date: null, end_date: null, workload_hours: 12, city: "Recife", country: "Brazil", validation_code: null, validation_url: null, organization: "University", event: "Congress", people: [{ name: "Ada", role: "Author" }], tags: ["Research"] };
  let updated;
  const view = createDocuments((command, args) => {
    if (command === "list_documents") return Promise.resolve([existing]);
    if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: ["Research"] });
    if (command === "update_document") { updated = args; return Promise.resolve(); }
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);
  view.find((node) => node.type === "button" && node.props["aria-label"] === "Edit Existing").props.onClick();
  assert.equal(titleInput(view).props.value, "Existing");
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} });
  assert.equal(updated.id, 5);
  assert.equal(updated.data, null);
  assert.equal(updated.document.organization, "University");
  assert.equal(updated.document.event, "Congress");
  assert.equal(updated.document.people[0].role, "Author");
  assert.equal(updated.document.tags[0], "Research");
  assert.equal(titleInput(view), undefined);
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Document updated.");
  openNewDocument(view);
  assert.equal(titleInput(view).props.value, "");
});

test("filtered documents determine the displayed workload", async () => {
  const base = { type: "course", role: null, issue_date: "2025-01-01", start_date: null, end_date: null, city: null, country: null, organization: null, event: null, people: [], tags: [], workload_hours: 3 };
  const view = createDocuments((command) => {
    if (command === "list_documents") return Promise.resolve([{ ...base, id: 1, title: "Rust", organization: "University", event: "Congress", people: [{ name: "Ada", role: "Author" }], tags: ["Research"] }, { ...base, id: 2, title: "Math", workload_hours: 5 }]);
    if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);
  const total = () => view.find((node) => node.type === "p" && typeof node.props.children === "string" && node.props.children.startsWith("Total workload:")).props.children;
  assert.equal(total(), "Total workload: 8 hours");
  for (const query of ["rust", "university", "congress", "ada", "author", "research"]) {
    view.find((node) => node.type === "input" && node.props.type === "search").props.onChange({ target: { value: query } });
    assert.equal(total(), "Total workload: 3 hours");
  }
});

test("changing PDFs and successful registration clear document fields", async () => {
  const view = createDocuments((command) => {
    if (command === "hash_document") return Promise.resolve("hash");
    if (command === "document_hash_exists") return Promise.resolve(false);
    if (command === "read_selected_document") return Promise.resolve(reading);
    if (command === "check_ollama") return Promise.resolve("unavailable");
    if (command === "store_document") return Promise.resolve("saved.pdf");
    throw new Error(command);
  });
  openNewDocument(view);
  await filePicker(view).props.onSelect(pdf("first.pdf"));
  titleInput(view).props.onChange({ target: { name: "title", value: "First document" } });
  await filePicker(view).props.onSelect(pdf("second.pdf"));
  assert.equal(titleInput(view).props.value, "");
  typeSelect(view).props.onChange({ target: { name: "type", value: "course" } });
  titleInput(view).props.onChange({ target: { name: "title", value: "Second document" } });
  const form = view.find((node) => node.type === "form");
  await form.props.onSubmit({ preventDefault() {} });
  assert.equal(titleInput(view), undefined);
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status").props.children, "Document registered: saved.pdf");
  openNewDocument(view);
  assert.equal(titleInput(view).props.value, "");
  assert.equal(filePicker(view).props.fileName, "");
  assert.equal(registerButton(view).props.disabled, true);
});

test("blocks file replacement while processing and unlocks after a duplicate", async () => {
  const firstRead = deferred();
  let count = 0;
  const view = createDocuments((command) => {
    if (command === "hash_document") return Promise.resolve("hash");
    if (command === "document_hash_exists") return Promise.resolve(++count === 2);
    if (command === "read_selected_document") return count === 1 ? firstRead.promise : Promise.resolve(reading);
    if (command === "check_ollama") return Promise.resolve("unavailable");
    throw new Error(command);
  });
  openNewDocument(view);
  const first = filePicker(view).props.onSelect(pdf("first.pdf"));
  await new Promise(setImmediate);
  assert.equal(filePicker(view).props.disabled, true);
  await filePicker(view).props.onSelect(pdf("duplicate.pdf"));
  assert.equal(count, 1);
  firstRead.resolve(reading);
  await first;
  assert.equal(registerButton(view).props.disabled, false);
  await filePicker(view).props.onSelect(pdf("duplicate.pdf"));
  assert.equal(registerButton(view).props.disabled, true);
  assert.equal(documentFields(view).props.disabled, false);
});

test("registration saves the current PDF reading without extracting it again", async () => {
  for (const result of [
    { ...reading, text: "PDF text\nwith accents: ação" },
    { ...reading, text: "OCR result", source: "ocr", used_ocr: true },
    { ...reading, text: "", source: "ocr", used_ocr: true, has_sufficient_text: false },
  ]) {
    let reads = 0;
    let savedText;
    const view = createDocuments((command, args) => {
      if (command === "hash_document") return Promise.resolve("hash");
      if (command === "document_hash_exists") return Promise.resolve(false);
      if (command === "read_selected_document") { reads += 1; return Promise.resolve(result); }
      if (command === "check_ollama") return Promise.resolve("unavailable");
      if (command === "store_document") {
        savedText = args.document.extracted_text;
        return Promise.resolve("saved.pdf");
      }
      throw new Error(command);
    });
    openNewDocument(view);
    await filePicker(view).props.onSelect(pdf("document.pdf"));
    typeSelect(view).props.onChange({ target: { name: "type", value: "course" } });
    await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    assert.equal(savedText, result.text);
    assert.equal(reads, 1);
  }
});

test("allows manual registration and replacement without text or AI calls", async () => {
  for (const editing of [false, true]) {
    for (const text of ["", " \n\t"]) {
      const calls = [];
      let saved;
      const existing = { id: 5, type: "course", title: "Existing", people: [], tags: [] };
      const view = createDocuments((command, args) => {
        calls.push(command);
        if (command === "list_documents") return Promise.resolve([existing]);
        if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
        if (command === "hash_document") return Promise.resolve("hash");
        if (command === "document_hash_exists") return Promise.resolve(false);
        if (command === "read_selected_document") return Promise.resolve({ ...reading, text, has_sufficient_text: false, warnings: ["ocr_failed_no_pdf_text"] });
        if (command === "store_document" || command === "update_document") {
          saved = { command, args };
          return Promise.resolve("saved.pdf");
        }
        throw new Error(command);
      }, true);
      view.find(() => false);
      await new Promise(setImmediate);
      if (editing) view.find((node) => node.props["aria-label"] === "Edit Existing").props.onClick();
      else openNewDocument(view);
      await filePicker(view).props.onSelect(pdf("manual.pdf"));
      if (!editing) typeSelect(view).props.onChange({ target: { name: "type", value: "course" } });
      assert.equal(registerButton(view).props.disabled, false);
      assert.ok(view.find((node) => node.type === "p" && node.props.role === "status" && node.props.children === "Text could not be extracted. You can continue filling out the form manually."));
      assert.equal(calls.includes("check_ollama"), false);
      assert.equal(calls.includes("analyze_pdf_text"), false);
      await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
      assert.equal(saved.command, editing ? "update_document" : "store_document");
      assert.equal(saved.args.document.extracted_text, "");
      assert.equal(saved.args.document.original_filename, "manual.pdf");
      if (editing) {
        assert.equal(saved.args.id, existing.id);
        assert.ok(saved.args.data);
      }
    }
  }
});


test("saves during Ollama checks or analysis and ignores late suggestions", async () => {
  for (const analyzing of [false, true]) {
    const check = deferred();
    const analysis = deferred();
    let analysisCalls = 0;
    let saved;
    let fileReads = 0;
    const view = createDocuments((command, args) => {
      if (command === "hash_document") return Promise.resolve("hash");
      if (command === "document_hash_exists") return Promise.resolve(false);
      if (command === "read_selected_document") return Promise.resolve(reading);
      if (command === "check_ollama") return check.promise;
      if (command === "analyze_pdf_text") { analysisCalls += 1; return analysis.promise; }
      if (command === "store_document") { saved = args.document; return Promise.resolve("saved.pdf"); }
      throw new Error(command);
    });
    openNewDocument(view);
    const processing = filePicker(view).props.onSelect({
      ...pdf("manual.pdf"),
      arrayBuffer: async () => { fileReads += 1; return new Uint8Array([1]).buffer; },
    });
    await new Promise(setImmediate);
    if (analyzing) {
      check.resolve("model_available");
      await new Promise(setImmediate);
      assert.equal(analysisCalls, 1);
    }
    typeSelect(view).props.onChange({ target: { name: "type", value: "certificate" } });
    titleInput(view).props.onChange({ target: { name: "title", value: "Manual title" } });
    assert.equal(registerButton(view).props.disabled, false);
    await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    assert.equal(saved.title, "Manual title");
    assert.equal(saved.extracted_text, reading.text);
    assert.equal(fileReads, 1);
    assert.equal(titleInput(view), undefined);
    if (analyzing) analysis.resolve({ title: "Late suggestion" });
    else check.resolve("model_available");
    await processing;
    assert.equal(analysisCalls, Number(analyzing));
    openNewDocument(view);
    assert.equal(titleInput(view).props.value, "");
    assert.equal(registerButton(view).props.disabled, true);
  }
});

test("replacing a file while suggestions are pending ignores the previous analysis", async () => {
  const first = deferred();
  let calls = 0;
  const view = createDocuments((command) => {
    if (command === "hash_document") return Promise.resolve("hash");
    if (command === "document_hash_exists") return Promise.resolve(false);
    if (command === "read_selected_document") return Promise.resolve(reading);
    if (command === "check_ollama") return Promise.resolve("model_available");
    if (command === "analyze_pdf_text") return ++calls === 1 ? first.promise : Promise.resolve({ title: "Second suggestion" });
    throw new Error(command);
  });
  openNewDocument(view);
  const previous = filePicker(view).props.onSelect(pdf("first.pdf"));
  await new Promise(setImmediate);
  assert.equal(filePicker(view).props.disabled, false);
  await filePicker(view).props.onSelect(pdf("second.pdf"));
  first.resolve({ title: "Late first suggestion" });
  await previous;
  assert.equal(titleInput(view).props.value, "Second suggestion");
});

test("enables manual registration when Ollama is unavailable", async () => {
  const view = createDocuments((command) => {
    if (command === "hash_document") return Promise.resolve("hash");
    if (command === "document_hash_exists") return Promise.resolve(false);
    if (command === "read_selected_document") return Promise.resolve(reading);
    if (command === "check_ollama") return Promise.resolve("unavailable");
    if (command === "store_document") return Promise.resolve("saved.pdf");
    throw new Error(command);
  });
  openNewDocument(view);
  await filePicker(view).props.onSelect(pdf("manual.pdf"));
  assert.equal(registerButton(view).props.disabled, false);
});

test("replacing a file preserves fields entered before analysis", async () => {
  const pending = deferred();
  const existing = { id: 5, type: "course", title: "Existing", country: "Uruguay", people: [], tags: [] };
  const view = createDocuments((command) => {
    if (command === "list_documents") return Promise.resolve([existing]);
    if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
    if (command === "hash_document") return Promise.resolve("hash");
    if (command === "document_hash_exists") return Promise.resolve(false);
    if (command === "read_selected_document") return Promise.resolve(reading);
    if (command === "check_ollama") return Promise.resolve("model_available");
    if (command === "analyze_pdf_text") return pending.promise;
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);
  view.find((node) => node.props["aria-label"] === "Edit Existing").props.onClick();
  titleInput(view).props.onChange({ target: { name: "title", value: "Manual title" } });
  const orgInput = view.find((node) => node.type === "input" && node.props.list === "organization-options");
  orgInput.props.onChange({ target: { value: "Manual Org" } });
  const processing = filePicker(view).props.onSelect(pdf("manual.pdf"));
  await new Promise(setImmediate);
  pending.resolve({ title: "Suggested title", country: "Brazil", organization: "IFSul", event: "Tech Week" });
  await processing;
  assert.equal(titleInput(view).props.value, "Manual title");
  assert.equal(view.find((node) => node.type === "input" && node.props.name === "country").props.value, "Uruguay");
  assert.equal(view.find((node) => node.type === "input" && node.props.list === "organization-options").props.value, "Manual Org");
});

test("discards pending suggestions after cancelling an edit or leaving the page", async () => {
  for (const unmount of [false, true]) {
    const pending = deferred();
    const existing = { id: 5, type: "course", title: "Existing", people: [], tags: [] };
    const view = createDocuments((command) => {
      if (command === "list_documents") return Promise.resolve([existing]);
      if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
      if (command === "hash_document") return Promise.resolve("hash");
      if (command === "document_hash_exists") return Promise.resolve(false);
      if (command === "read_selected_document") return Promise.resolve(reading);
      if (command === "check_ollama") return Promise.resolve("model_available");
      if (command === "analyze_pdf_text") return pending.promise;
      throw new Error(command);
    }, true);
    view.find(() => false);
    await new Promise(setImmediate);
    view.find((node) => node.props["aria-label"] === "Edit Existing").props.onClick();
    const processing = filePicker(view).props.onSelect(pdf("first.pdf"));
    await new Promise(setImmediate);
    assert.equal(backToListButton(view).props.disabled, false);
    const cancel = view.find((node) => node.type === "button" && node.props.children === "Cancel");
    assert.equal(cancel.props.disabled, false);
    if (unmount) view.unmount();
    else cancel.props.onClick();
    pending.resolve({ title: "Stale title" });
    await processing;
    if (unmount) {
      assert.equal(titleInput(view).props.value, "Existing");
    } else {
      assert.equal(titleInput(view), undefined);
      openNewDocument(view);
      assert.equal(titleInput(view).props.value, "");
      assert.equal(documentFields(view).props.disabled, false);
    }
  }
});

test("accepts PNG and JPG certificates and rejects unsupported extensions", async () => {
  for (const name of ["certificate.png", "certificate.jpg", "CERTIFICATE.JPEG"]) {
    let stored;
    const view = createDocuments((command, args) => {
      if (command === "hash_document") return Promise.resolve("hash");
      if (command === "document_hash_exists") return Promise.resolve(false);
      if (command === "read_selected_document") return Promise.resolve({ ...reading, source: "ocr", used_ocr: true });
      if (command === "check_ollama") return Promise.resolve("unavailable");
      if (command === "store_document") {
        stored = args;
        return Promise.resolve(`documents/2025/certificate/${name}`);
      }
      throw new Error(command);
    });
    openNewDocument(view);
    await filePicker(view).props.onSelect(pdf(name));
    assert.equal(registerButton(view).props.disabled, false);
    typeSelect(view).props.onChange({ target: { name: "type", value: "certificate" } });
    titleInput(view).props.onChange({ target: { name: "title", value: "Image certificate" } });
    await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
    assert.equal(stored.document.document_type, "certificate");
    assert.equal(stored.document.title, "Image certificate");
    assert.equal(stored.document.original_filename, name);
  }

  let invoked = false;
  const rejectedView = createDocuments(() => {
    invoked = true;
    throw new Error("should not invoke");
  });
  openNewDocument(rejectedView);
  await filePicker(rejectedView).props.onSelect(pdf("notes.txt"));
  assert.equal(invoked, false);
  assert.equal(registerButton(rejectedView).props.disabled, true);
});

test("deletes a document after confirmation and supports cancelling confirmation", async () => {
  const existing = {
    id: 7, type: "course", title: "To Delete", role: null, issue_date: "2025-01-01",
    start_date: null, end_date: null, workload_hours: 10, city: null, country: null,
    validation_code: null, validation_url: null, organization: "IFSul", event: null,
    people: [], tags: [],
  };
  let deletedId = null;
  const view = createDocuments((command, args) => {
    if (command === "list_documents") return Promise.resolve(deletedId ? [] : [existing]);
    if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
    if (command === "delete_document") {
      deletedId = args.id;
      return Promise.resolve();
    }
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);

  view.find((node) => node.type === "button" && node.props["aria-label"] === "Delete To Delete").props.onClick();
  view.find((node) => node.type === "button" && node.props.children === "Cancel").props.onClick();
  assert.equal(deletedId, null);

  view.find((node) => node.type === "button" && node.props["aria-label"] === "Delete To Delete").props.onClick();
  assert.equal(deletedId, null);

  await view.find((node) => node.type === "button" && node.props["aria-label"] === "Confirm delete To Delete").props.onClick();
  assert.equal(deletedId, 7);
});

test("generates PDF report for filtered documents and disables when none match", async () => {
  const base = { type: "course", role: null, issue_date: "2025-01-01", start_date: null, end_date: null, city: null, country: null, organization: "IFSul", event: null, people: [], tags: [], workload_hours: 3 };
  let savedPayload = null;
  const view = createDocuments((command, args) => {
    if (command === "list_documents") return Promise.resolve([{ ...base, id: 1, title: "Rust" }, { ...base, id: 2, title: "Math", workload_hours: 5 }]);
    if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
    if (command === "get_profile") return Promise.resolve({ name: "Ada", email: "ada@example.com", phone: "123", city: "Pelotas", state: "RS", country: "Brazil" });
    if (command === "save_report_pdf") {
      savedPayload = args;
      return Promise.resolve("/home/user/Certdex/reports/certdex-report.pdf");
    }
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);

  const reportButton = () => view.find((node) => node.type === "button" && node.props.children === "Generate PDF report");
  assert.equal(reportButton().props.disabled, false);

  view.find((node) => node.type === "input" && node.props.type === "search").props.onChange({ target: { value: "nonexistent" } });
  assert.equal(reportButton().props.disabled, true);

  view.find((node) => node.type === "input" && node.props.type === "search").props.onChange({ target: { value: "rust" } });
  assert.equal(reportButton().props.disabled, false);

  await reportButton().props.onClick();
  assert.ok(Array.isArray(savedPayload.data));
  assert.ok(savedPayload.data.length > 0);
  assert.match(savedPayload.filename, /^certdex-report-\d{4}-\d{2}-\d{2}\.pdf$/);
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "status" && String(node.props.children).startsWith("Report saved:")).props.children,
    "Report saved: /home/user/Certdex/reports/certdex-report.pdf",
  );
});

test("applies regex analysis when Ollama is unavailable without overwriting manual edits", async () => {
  const view = createDocuments((command) => {
    if (command === "hash_document") return Promise.resolve("hash");
    if (command === "document_hash_exists") return Promise.resolve(false);
    if (command === "read_selected_document") {
      return Promise.resolve({
        ...reading,
        regex_analysis: {
          type: null,
          title: null,
          role: null,
          organization: null,
          event: null,
          issue_date: "2025-11-15",
          start_date: null,
          end_date: null,
          workload_hours: 20.5,
          city: null,
          country: null,
          validation_code: "CERT-123",
          validation_url: "https://valida.example.org/CERT-123",
        },
      });
    }
    if (command === "check_ollama") return Promise.resolve("unavailable");
    throw new Error(command);
  });

  openNewDocument(view);
  await filePicker(view).props.onSelect(pdf("cert.pdf"));
  assert.equal(view.find((node) => node.type === "input" && node.props.name === "issue_date").props.value, "2025-11-15");
  assert.equal(view.find((node) => node.type === "input" && node.props.name === "workload_hours").props.value, "20.5");
  assert.equal(view.find((node) => node.type === "input" && node.props.name === "validation_code").props.value, "CERT-123");
  assert.equal(view.find((node) => node.type === "input" && node.props.name === "validation_url").props.value, "https://valida.example.org/CERT-123");
  assert.equal(registerButton(view).props.disabled, false);
});

test("cancels editing and supports adding and removing people", async () => {
  const existing = {
    id: 9, type: "course", title: "Original", role: null, issue_date: "2025-01-01",
    start_date: null, end_date: null, workload_hours: 8, city: null, country: null,
    validation_code: null, validation_url: null, organization: null, event: null,
    people: [{ name: "Ada", role: "Speaker" }], tags: [],
  };
  let updated;
  const view = createDocuments((command, args) => {
    if (command === "list_documents") return Promise.resolve([existing]);
    if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
    if (command === "update_document") { updated = args; return Promise.resolve(); }
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);

  view.find((node) => node.type === "button" && node.props["aria-label"] === "Edit Original").props.onClick();
  assert.equal(titleInput(view).props.value, "Original");
  view.find((node) => node.type === "button" && node.props.children === "Cancel").props.onClick();
  assert.equal(titleInput(view), undefined);

  view.find((node) => node.type === "button" && node.props["aria-label"] === "Edit Original").props.onClick();
  view.find((node) => node.type === "button" && node.props.children === "Add person").props.onClick();
  view.find((node) => node.type === "button" && node.props.children === "Remove").props.onClick();
  const nameInput = view.find((node) => node.type === "input" && node.props.list === "people-options");
  nameInput.props.onChange({ target: { value: "Grace" } });
  const roleInput = view.find((node) => node.type === "div" && node.props.className === "person-row").props.children[1].props.children[1];
  roleInput.props.onChange({ target: { value: "Organizer" } });
  await view.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(JSON.stringify(updated.document.people)), [{ name: "Grace", role: "Organizer" }]);
});

test("toggles between list and form views while preserving active filters and placing file picker first", async () => {
  const view = createDocuments((command) => {
    if (command === "list_documents") return Promise.resolve([]);
    if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);

  assert.equal(view.find((node) => node.type === "form"), undefined);
  const searchInput = () => view.find((node) => node.type === "input" && node.props.type === "search");
  searchInput().props.onChange({ target: { value: "rust" } });

  openNewDocument(view);
  const form = view.find((node) => node.type === "form");
  assert.ok(form);
  assert.equal(form.props.children[0].props.className, "document-file-bar liquid-glass");
  assert.equal(form.props.children[1].type, "fieldset");

  backToListButton(view).props.onClick();
  assert.equal(view.find((node) => node.type === "form"), undefined);
  assert.equal(searchInput().props.value, "rust");
});

test("toggles CV generator panel in documents toolbar with matching aria attributes", async () => {
  const view = createDocuments((command) => {
    if (command === "list_documents") return Promise.resolve([]);
    if (command === "list_academic_options") return Promise.resolve({ organizations: [], events: [], people: [], tags: [] });
    throw new Error(command);
  }, true);
  view.find(() => false);
  await new Promise(setImmediate);

  const toggleButton = () => view.find((node) => node.type === "button" && node.props.children === "Generate CV");
  assert.equal(toggleButton().props["aria-expanded"], false);
  assert.equal(toggleButton().props["aria-pressed"], false);
  assert.equal(toggleButton().props["aria-controls"], "cv-generator-panel");
  assert.equal(view.find((node) => node.type?.name === "CvGenerator"), undefined);

  toggleButton().props.onClick();
  assert.equal(toggleButton().props["aria-expanded"], true);
  assert.equal(toggleButton().props["aria-pressed"], true);
  assert.ok(view.find((node) => node.type?.name === "CvGenerator"));

  toggleButton().props.onClick();
  assert.equal(toggleButton().props["aria-expanded"], false);
  assert.equal(toggleButton().props["aria-pressed"], false);
  assert.equal(view.find((node) => node.type?.name === "CvGenerator"), undefined);
});
