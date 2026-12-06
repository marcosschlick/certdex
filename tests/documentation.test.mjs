import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const rootDir = path.resolve(import.meta.dirname, "..");
const htmlPath = path.join(rootDir, "docs", "index.html");
const readmePath = path.join(rootDir, "README.md");
const html = fs.readFileSync(htmlPath, "utf8");
const themePath = path.join(rootDir, "src", "liquidGlass.css");
const theme = fs.readFileSync(themePath, "utf8");

function extractLiteral(source, declaration, openChar, closeChar) {
  const start = source.indexOf(declaration);
  assert.notEqual(start, -1, `Missing ${declaration}`);
  const exprStart = source.indexOf(openChar, start);
  let depth = 0;
  let inString = false;
  let quote = "";
  let escaped = false;
  for (let i = exprStart; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      inString = true;
      quote = ch;
    } else if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return vm.runInNewContext(`(${source.slice(exprStart, i + 1)})`);
      }
    }
  }
  throw new Error(`Unterminated literal for ${declaration}`);
}

function hasScriptComment(scriptText) {
  let inString = false;
  let inRegex = false;
  let quote = "";
  let escaped = false;
  let lastNonSpace = ";";
  for (let i = 0; i < scriptText.length; i++) {
    const ch = scriptText[i];
    if (inString || inRegex) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (inString && ch === quote) inString = false;
      else if (inRegex && ch === "/") inRegex = false;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      inString = true;
      quote = ch;
    } else if (ch === "/" && (scriptText[i + 1] === "/" || scriptText[i + 1] === "*")) {
      return true;
    } else if (ch === "/" && "(=[,!&|?:;{}\n".includes(lastNonSpace)) {
      inRegex = true;
    } else if (!/\s/.test(ch)) {
      lastNonSpace = ch;
    }
  }
  return false;
}

function assertNonEmptyStrings(value, label) {
  if (typeof value === "string") {
    assert.ok(value.trim().length > 0, `Empty translation at ${label}`);
    return;
  }
  if (Array.isArray(value)) {
    assert.ok(value.length > 0, `Empty array at ${label}`);
    value.forEach((item, index) => assertNonEmptyStrings(item, `${label}[${index}]`));
    return;
  }
  assert.equal(typeof value, "object", `Unexpected value at ${label}`);
  assert.ok(value !== null, `Null value at ${label}`);
  for (const [key, nested] of Object.entries(value)) {
    assertNonEmptyStrings(nested, `${label}.${key}`);
  }
}

test("documentation files, screenshots, and removed markdown guides match layout", () => {
  assert.ok(fs.existsSync(htmlPath));
  assert.equal(fs.existsSync(path.join(rootDir, "docs", "usage.md")), false);
  assert.equal(fs.existsSync(path.join(rootDir, "docs", "technical.md")), false);
  assert.equal(html.includes("usage.md"), false);
  assert.equal(html.includes("technical.md"), false);

  for (const name of ["documents.png", "chat.png", "profile.png"]) {
    const filePath = path.join(rootDir, "docs", "screenshots", name);
    assert.ok(fs.existsSync(filePath), `Missing screenshot ${name}`);
    const bytes = fs.readFileSync(filePath);
    assert.ok(bytes.length > 1000, `Screenshot ${name} is unexpectedly small`);
    assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${name} is not a valid PNG`);
    assert.ok(html.includes(`./screenshots/${name}`), `docs/index.html must reference ./screenshots/${name}`);
  }
});

test("the app and offline documentation use the same CSS theme", () => {
  const [, href] = html.match(/<link rel="stylesheet" href="([^"]+)"/) ?? [];
  assert.ok(href, "Missing shared stylesheet link");
  assert.equal(path.resolve(path.dirname(htmlPath), href), themePath);
  assert.ok(fs.readFileSync(path.join(rootDir, "src", "main.tsx"), "utf8").includes('import "./liquidGlass.css"'));
  assert.match(theme, /backdrop-filter:\s*blur\(/);
  assert.ok(theme.includes("prefers-reduced-transparency: reduce"));
});

test("documentation HTML follows PALETTE.md, liquid glass, motion, and zero-comment rules", () => {
  assert.ok(html.includes('<html lang="en">'));
  assert.ok(html.includes('<body class="liquid-glass-backdrop">'));
  for (const hex of ["#282828", "#f8f8f8", "#6ea8fe", "#f27474", "#bb9af7"]) {
    assert.ok(theme.includes(hex), `Missing palette color ${hex}`);
  }

  assert.ok(html.includes("(prefers-reduced-motion: no-preference)"));
  assert.ok(html.includes("@media (hover: hover) and (pointer: fine)"));
  assert.equal(/transition:\s*all\b/i.test(html + theme), false);
  assert.equal(/<!--/.test(html), false);
  const styleMatch = /<style>([\s\S]*?)<\/style>/.exec(html);
  assert.ok(styleMatch);
  assert.equal(/\/\*/.test(styleMatch[1] + theme), false);
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch);
  assert.equal(hasScriptComment(scriptMatch[1]), false);
  assert.equal(/[—–]/.test(html), false);
});

test("sidebar follows anchors and selects the last section at the end of the page", () => {
  const navigation = html.match(/const sections = \[\.\.\.document\.querySelectorAll\("\.doc-section"\)\];[\s\S]*?(?=applyLocale\(getInitialLocale\(\)\))/)?.[0];
  assert.ok(navigation, "Missing sidebar navigation script");

  const scrollingElement = { scrollTop: 0, clientHeight: 1400, scrollHeight: 4800 };
  const sectionPositions = { overview: 36, architecture: 3550, setup: 4290 };
  const sections = Object.entries(sectionPositions).map(([id, top]) => ({
    id,
    getBoundingClientRect: () => ({ top: top - scrollingElement.scrollTop }),
  }));
  const activeIds = new Set(["overview"]);
  const links = sections.map(({ id }) => ({
    dataset: { nav: id },
    hash: `#${id}`,
    setAttribute: () => activeIds.add(id),
    removeAttribute: () => activeIds.delete(id),
    addEventListener() {},
  }));
  const events = new Map();
  const location = { hash: "" };
  vm.runInNewContext(navigation, {
    document: { scrollingElement, querySelectorAll: (selector) => selector === ".doc-section" ? sections : links },
    window: { location, addEventListener: (event, callback) => events.set(event, callback) },
  });

  const current = () => [...activeIds];
  const scrollTo = (top) => {
    scrollingElement.scrollTop = top;
    events.get("scroll")();
  };

  scrollTo(3400);
  assert.deepEqual(current(), ["setup"]);
  location.hash = "#architecture";
  events.get("hashchange")();
  scrollTo(3400);
  assert.deepEqual(current(), ["architecture"]);
  location.hash = "#setup";
  events.get("hashchange")();
  assert.deepEqual(current(), ["setup"]);
  scrollTo(3300);
  assert.deepEqual(current(), ["architecture"]);
  scrollTo(0);
  assert.deepEqual(current(), ["overview"]);
});

test("documentation includes complete trilingual content across all interactive datasets", () => {
  const locales = ["en", "pt-BR", "es-UY"];
  const copy = extractLiteral(html, "const copy =", "{", "}");
  const baseKeys = Object.keys(copy.en).sort();
  assert.ok(baseKeys.length > 0);

  for (const locale of locales) {
    assert.deepEqual(Object.keys(copy[locale]).sort(), baseKeys, `Key mismatch for ${locale}`);
    assertNonEmptyStrings(copy[locale], `copy.${locale}`);
  }

  for (const match of html.matchAll(/data-i18n="([^"]+)"/g)) {
    assert.ok(match[1] in copy.en, `Missing translation key ${match[1]}`);
  }
  for (const match of html.matchAll(/data-i18n-aria="([^"]+)"/g)) {
    assert.ok(match[1] in copy.en, `Missing aria translation key ${match[1]}`);
  }

  for (const [name, dataset] of [
    ["usageData", extractLiteral(html, "const usageData =", "{", "}")],
    ["screenData", extractLiteral(html, "const screenData =", "{", "}")],
    ["aiModeData", extractLiteral(html, "const aiModeData =", "{", "}")],
    ["archData", extractLiteral(html, "const archData =", "{", "}")],
  ]) {
    for (const [entryKey, entry] of Object.entries(dataset)) {
      for (const locale of locales) {
        assert.ok(entry[locale], `Missing ${locale} in ${name}.${entryKey}`);
        assertNonEmptyStrings(entry[locale], `${name}.${entryKey}.${locale}`);
      }
    }
  }

  const pipelineData = extractLiteral(html, "const pipelineData =", "[", "]");
  assert.equal(pipelineData.length, 5);
  pipelineData.forEach((step, index) => {
    for (const locale of locales) {
      assert.ok(step[locale], `Missing ${locale} in pipelineData[${index}]`);
      assertNonEmptyStrings(step[locale], `pipelineData[${index}].${locale}`);
    }
  });
});

test("README links only to the unified HTML documentation", () => {
  const readme = fs.readFileSync(readmePath, "utf8");
  assert.ok(readme.includes("docs/index.html"));
  assert.ok(readme.includes("public/certdex-logo-lockup.svg"));
  assert.ok(readme.includes("docs/certdex-logo-lockup-light.svg"));
  assert.equal(readme.includes("docs/usage.md"), false);
  assert.equal(readme.includes("docs/technical.md"), false);
});

test("brand SVG assets exist without comments or live text and docs uses public symbol", () => {
  for (const relPath of [
    "public/certdex-logo.svg",
    "public/certdex-logo-lockup.svg",
    "docs/certdex-logo-lockup-light.svg",
  ]) {
    const svg = fs.readFileSync(path.join(rootDir, relPath), "utf8");
    assert.ok(svg.includes("<svg"), `${relPath} must contain <svg`);
    assert.equal(svg.includes("<!--"), false, `${relPath} must not contain XML comments`);
    assert.equal(svg.includes("<text"), false, `${relPath} must not contain <text elements`);
  }

  assert.ok(html.includes('src="../public/certdex-logo.svg"'));
  assert.equal(html.includes('d="M 52 24 H 160 L 208 72 V 232 H 52 Z"'), false);
});
