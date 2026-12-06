import test from "node:test";
import assert from "node:assert/strict";
import { createComponent } from "./componentHarness.mjs";

function labelText(buttonNode) {
  const children = buttonNode.props.children;
  if (Array.isArray(children)) {
    return children.map((child) => (typeof child === "string" ? child : child?.props?.children ?? "")).join("");
  }
  return children;
}

test("defaults to academic template and active locale and invokes generate_cv_pdf with selected options", async () => {
  const calls = [];
  const view = createComponent(
    "components/CvGenerator.tsx",
    (command, args) => {
      calls.push({ command, args });
      return Promise.resolve("/home/user/Certdex/cv/cv-professional-es-UY.pdf");
    },
    false,
    {},
    { navigator: { languages: ["pt-BR"] } },
  );

  const buttonByText = (text) => view.find((node) => node.type === "button" && labelText(node) === text);

  assert.equal(buttonByText("Acadêmico").props["aria-pressed"], true);
  assert.equal(buttonByText("Profissional").props["aria-pressed"], false);
  assert.equal(buttonByText("Português").props["aria-pressed"], true);
  assert.equal(buttonByText("Inglês").props["aria-pressed"], false);
  assert.equal(buttonByText("Espanhol").props["aria-pressed"], false);

  buttonByText("Profissional").props.onClick();
  buttonByText("Espanhol").props.onClick();
  assert.equal(buttonByText("Profissional").props["aria-pressed"], true);
  assert.equal(buttonByText("Espanhol").props["aria-pressed"], true);

  await buttonByText("Gerar PDF do currículo").props.onClick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    {
      command: "generate_cv_pdf",
      args: { template: "professional", locale: "es-UY" },
    },
  ]);
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "status").props.children,
    "Currículo salvo: /home/user/Certdex/cv/cv-professional-es-UY.pdf",
  );
});

test("shows loading state while generating, prevents duplicate submissions, and clears previous notices on change", async () => {
  let resolveInvoke;
  let invocations = 0;
  const view = createComponent(
    "components/CvGenerator.tsx",
    () => {
      invocations += 1;
      return new Promise((resolve) => {
        resolveInvoke = resolve;
      });
    },
    false,
    {},
    { navigator: { languages: ["en"] } },
  );

  const buttonByText = (text) => view.find((node) => node.type === "button" && labelText(node) === text);

  const pending = buttonByText("Generate CV PDF").props.onClick();
  const loadingButton = buttonByText("Generating CV…");
  assert.ok(loadingButton);
  assert.ok(view.find((node) => node.type === "span" && node.props.className === "cv-spinner"));
  assert.equal(loadingButton.props.disabled, true);
  assert.equal(buttonByText("Professional").props.disabled, true);
  assert.equal(buttonByText("Spanish").props.disabled, true);

  await loadingButton.props.onClick();
  assert.equal(invocations, 1);

  resolveInvoke("/tmp/Certdex/cv/cv-academic-en.pdf");
  await pending;

  assert.equal(buttonByText("Generate CV PDF").props.disabled, false);
  assert.equal(
    view.find((node) => node.type === "p" && node.props.role === "status").props.children,
    "CV saved: /tmp/Certdex/cv/cv-academic-en.pdf",
  );

  buttonByText("Professional").props.onClick();
  assert.equal(view.find((node) => node.type === "p" && node.props.role === "status"), undefined);

  buttonByText("Portuguese").props.onClick();
  assert.equal(buttonByText("Portuguese").props["aria-pressed"], true);
});

test("renders localized backend CV error keys across en, pt-BR, and es-UY and falls back for unknown errors", async () => {
  for (const [locale, expectedLatexError, expectedCompileError, fallbackError] of [
    [
      "en",
      "pdflatex was not found. Install a LaTeX distribution (such as TeX Live) to generate CVs.",
      "Could not compile the LaTeX template into a PDF.",
      "Could not generate the CV PDF.",
    ],
    [
      "pt-BR",
      "pdflatex não foi encontrado. Instale uma distribuição LaTeX (como o TeX Live) para gerar currículos.",
      "Não foi possível compilar o modelo LaTeX em PDF.",
      "Não foi possível gerar o currículo em PDF.",
    ],
    [
      "es-UY",
      "No se encontró pdflatex. Instalá una distribución de LaTeX (como TeX Live) para generar currículums.",
      "No se pudo compilar la plantilla LaTeX en PDF.",
      "No se pudo generar el currículum en PDF.",
    ],
  ]) {
    let nextError = "cv.latex_unavailable";
    const view = createComponent(
      "components/CvGenerator.tsx",
      () => Promise.reject(nextError),
      false,
      {},
      { navigator: { languages: [locale] } },
    );

    const generateButton = () => view.find((node) => node.type === "button" && node.props.className.includes("cv-generate-button"));

    await generateButton().props.onClick();
    assert.equal(view.find((node) => node.type === "p" && node.props.role === "alert").props.children, expectedLatexError);

    nextError = "cv.compile_failed";
    await generateButton().props.onClick();
    assert.equal(view.find((node) => node.type === "p" && node.props.role === "alert").props.children, expectedCompileError);

    nextError = new Error("boom");
    await generateButton().props.onClick();
    assert.equal(view.find((node) => node.type === "p" && node.props.role === "alert").props.children, fallbackError);
  }
});

test("disables CV controls when parent form is saving without triggering generation", async () => {
  let invocations = 0;
  const view = createComponent(
    "components/CvGenerator.tsx",
    () => {
      invocations += 1;
      return Promise.resolve("/tmp/cv.pdf");
    },
    false,
    { disabled: true },
    { navigator: { languages: ["en"] } },
  );

  const buttonByText = (text) => view.find((node) => node.type === "button" && labelText(node) === text);
  const generateButton = buttonByText("Generate CV PDF");

  assert.equal(generateButton.props.disabled, true);
  assert.equal(buttonByText("Academic").props.disabled, true);
  assert.equal(buttonByText("English").props.disabled, true);
  assert.equal(view.find((node) => node.type === "span" && node.props.className === "cv-spinner"), undefined);

  await generateButton.props.onClick();
  assert.equal(invocations, 0);
});

test("displays a discrete fallback notice only when the selected CV language has empty content", () => {
  for (const [locale, expectedNotice] of [
    ["en", "This language has no saved content yet. The PDF will use your primary resume content as a fallback."],
    ["pt-BR", "Este idioma ainda não tem conteúdo salvo. O PDF usará o conteúdo principal do currículo como fallback."],
    ["es-UY", "Este idioma todavía no tiene contenido guardado. El PDF usará el contenido principal del currículum como respaldo."],
  ]) {
    const view = createComponent(
      "components/CvGenerator.tsx",
      () => Promise.resolve("/tmp/cv.pdf"),
      false,
      { fallbackLocales: ["en", "es-UY"] },
      { navigator: { languages: [locale] } },
    );

    const buttonByText = (text) => view.find((node) => node.type === "button" && labelText(node) === text);
    const notice = () => view.find((node) => node.type === "p" && node.props.role === "note");

    if (locale === "pt-BR") {
      assert.equal(notice(), undefined);
      buttonByText("Inglês").props.onClick();
      assert.equal(notice().props.children, expectedNotice);
      buttonByText("Português").props.onClick();
      assert.equal(notice(), undefined);
    } else {
      assert.equal(notice().props.children, expectedNotice);
    }
  }
});

test("disables CV generation and notifies when resume has unsaved changes", async () => {
  let invocations = 0;
  for (const [locale, expectedNotice] of [
    ["en", "Save your resume changes before generating the PDF."],
    ["pt-BR", "Salve as alterações do currículo antes de gerar o PDF."],
    ["es-UY", "Guardá los cambios del currículum antes de generar el PDF."],
  ]) {
    const view = createComponent(
      "components/CvGenerator.tsx",
      () => {
        invocations += 1;
        return Promise.resolve("/tmp/cv.pdf");
      },
      false,
      { hasUnsavedChanges: true },
      { navigator: { languages: [locale] } },
    );

    const generateButton = view.find((node) => node.type === "button" && node.props.className.includes("cv-generate-button"));
    assert.equal(generateButton.props.disabled, true);
    assert.equal(
      view.find((node) => node.type === "p" && node.props.role === "note").props.children,
      expectedNotice,
    );
    await generateButton.props.onClick();
  }
  assert.equal(invocations, 0);
});
