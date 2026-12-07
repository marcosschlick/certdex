import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

export function createComponent(name, invoke, runEffects = false, props = {}, options = {}) {
  const hooks = [];
  const effectHooks = [];
  let index = 0;
  let effectIndex = 0;
  let currentProps = props;
  const pendingEffects = [];
  const storageMap = new Map(Object.entries(options.storage ?? {}));
  const localStorage = {
    getItem: (key) => storageMap.get(key) ?? null,
    setItem: (key, value) => { storageMap.set(key, String(value)); },
  };
  const navigator = options.navigator ?? { languages: ["en"], language: "en" };

  const source = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;

  const enModule = { exports: {} };
  vm.runInNewContext(source("../src/i18n/en.ts"), { exports: enModule.exports });
  const ptBRModule = { exports: {} };
  vm.runInNewContext(source("../src/i18n/pt-BR.ts"), { exports: ptBRModule.exports });
  const esUYModule = { exports: {} };
  vm.runInNewContext(source("../src/i18n/es-UY.ts"), { exports: esUYModule.exports });

  const i18nModule = { exports: {} };
  vm.runInNewContext(source("../src/i18n.ts"), {
    exports: i18nModule.exports,
    localStorage,
    navigator,
    Intl,
    require(id) {
      if (id === "./i18n/en.ts" || id === "./i18n/en") return enModule.exports;
      if (id === "./i18n/pt-BR.ts" || id === "./i18n/pt-BR") return ptBRModule.exports;
      if (id === "./i18n/es-UY.ts" || id === "./i18n/es-UY") return esUYModule.exports;
      throw new Error(`Unexpected import: ${id}`);
    },
  });

  let activeLocale = i18nModule.exports.getInitialLocale(localStorage, navigator.languages);
  const i18nContextModule = {
    exports: {
      useI18n() {
        return {
          locale: activeLocale,
          setLocale(next) {
            i18nModule.exports.saveLocale(next, localStorage);
            activeLocale = next;
          },
          t: (key, params) => i18nModule.exports.translate(activeLocale, key, params),
          tDocType: (type) => i18nModule.exports.translateDocumentType(activeLocale, type),
          tError: (error, fallbackKey) => i18nModule.exports.translateError(activeLocale, error, fallbackKey),
          tWarning: (code) => i18nModule.exports.translateWarning(activeLocale, code),
          formatDate: (value, fallback) => i18nModule.exports.formatDate(activeLocale, value, fallback),
          formatNumber: (value) => i18nModule.exports.formatNumber(activeLocale, value),
        };
      },
    },
  };

  const react = {
    useState(initial) {
      const position = index++;
      if (!(position in hooks)) {
        hooks[position] = typeof initial === "function" ? initial() : initial;
      }
      return [hooks[position], (value) => {
        hooks[position] = typeof value === "function" ? value(hooks[position]) : value;
      }];
    },
    useRef(initial) {
      const position = index++;
      return hooks[position] ??= { current: initial };
    },
    useEffect(effect, deps) {
      const position = effectIndex++;
      if (!runEffects) return;
      const previous = effectHooks[position];
      const changed = !previous || !deps || !previous.deps
        || deps.length !== previous.deps.length
        || deps.some((value, idx) => !Object.is(value, previous.deps[idx]));
      if (changed) pendingEffects.push({ position, effect, deps });
    },
  };
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const formModule = { exports: {} };
  vm.runInNewContext(source("../src/documentForm.ts"), { exports: formModule.exports });
  const profileModule = { exports: {} };
  vm.runInNewContext(source("../src/profile.ts"), { exports: profileModule.exports });
  const profileCvModule = { exports: {} };
  vm.runInNewContext(source("../src/profileCv.ts"), { exports: profileCvModule.exports });
  const locationModule = { exports: {} };
  vm.runInNewContext(source("../src/profileLocation.ts"), { exports: locationModule.exports, fetch: options.fetch });
  const validationModule = { exports: {} };
  vm.runInNewContext(source("../src/formValidation.ts"), {
    exports: validationModule.exports,
    URL: options.URL ?? globalThis.URL,
    require(id) {
      if (id === "./profileCv.ts" || id === "./profileCv") return profileCvModule.exports;
      if (id === "./documentForm.ts" || id === "./documentForm") return formModule.exports;
      throw new Error(`Unexpected import: ${id}`);
    },
  });
  const CvGenerator = function CvGenerator() {};
  const DocumentFieldPicker = function DocumentFieldPicker() {};
  const FilePicker = function FilePicker() {};
  const ProfileCvSections = function ProfileCvSections() {};
  const ProfileLocation = function ProfileLocation() {};
  const OllamaStatusBar = function OllamaStatusBar() {};
  const SetupLanguageBar = function SetupLanguageBar() {};
  const SidebarSettings = function SidebarSettings() {};
  const VaultSetup = function VaultSetup() {};
  const Chat = function Chat() {};
  const Documents = function Documents() {};
  const Profile = function Profile() {};
  const Resume = function Resume() {};
  const reportModule = { exports: {} };
  const jsPdfStub = {
    jsPDF: class {
      internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
      setFont() {}
      setFontSize() {}
      splitTextToSize(text) { return [text]; }
      text() {}
      line() {}
      addPage() {}
      output() { return new Uint8Array([37, 80, 68, 70]).buffer; }
    },
  };
  vm.runInNewContext(source("../src/report.ts"), {
    exports: reportModule.exports,
    Uint8Array,
    require(id) {
      if (id === "jspdf") return jsPdfStub;
      if (id === "./profileLocation.ts") return locationModule.exports;
      if (id === "./i18n.ts" || id === "./i18n") return i18nModule.exports;
      throw new Error(`Unexpected import: ${id}`);
    },
  });
  class Channel {
    onmessage = null;
  }

  const componentModule = { exports: {} };
  const context = {
    exports: componentModule.exports,
    require(id) {
      if (id === "react") return react;
      if (id === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "fragment" };
      if (id === "../components/CvGenerator") return { __esModule: true, default: CvGenerator };
      if (id === "../components/DocumentFieldPicker") return { __esModule: true, default: DocumentFieldPicker };
      if (id === "../components/FilePicker") return { __esModule: true, default: FilePicker };
      if (id === "../components/ProfileCvSections") return { __esModule: true, default: ProfileCvSections };
      if (id === "../components/ProfileLocation") return { __esModule: true, default: ProfileLocation };
      if (id === "./components/OllamaStatusBar") return { __esModule: true, default: OllamaStatusBar };
      if (id === "./components/SetupLanguageBar") return { __esModule: true, default: SetupLanguageBar };
      if (id === "./components/SidebarSettings") return { __esModule: true, default: SidebarSettings };
      if (id === "./components/VaultSetup") return { __esModule: true, default: VaultSetup };
      if (id === "./VaultSetup") return {};
      if (id === "./pages/Chat") return { __esModule: true, default: Chat };
      if (id === "./pages/Documents") return { __esModule: true, default: Documents };
      if (id === "./pages/Profile") return { __esModule: true, default: Profile };
      if (id === "./pages/Resume") return { __esModule: true, default: Resume };
      if (id === "../documentForm") return formModule.exports;
      if (id === "../formValidation") return validationModule.exports;
      if (id === "../profile" || id === "./profile") return profileModule.exports;
      if (id === "../profileCv" || id === "./profileCv" || id === "../profileCv.ts") return profileCvModule.exports;
      if (id === "../profileLocation") return locationModule.exports;
      if (id === "../report") return reportModule.exports;
      if (id === "../i18n.ts" || id === "../i18n") return i18nModule.exports;
      if (id === "../i18nContext" || id === "./i18nContext") return i18nContextModule.exports;
      if (id.endsWith(".css")) return {};
      throw new Error(`Unexpected import: ${id}`);
    },
    window: {
      __TAURI__: {
        core: { invoke, Channel },
        event: options.listen ? { listen: options.listen } : undefined,
      },
    },
    document: options.document,
    Uint8Array,
    Intl,
    Blob: options.Blob ?? globalThis.Blob,
    URL: options.URL ?? globalThis.URL,
    fetch: options.fetch,
  };
  const modulePath = name.endsWith(".tsx") ? `../src/${name}` : `../src/pages/${name}.tsx`;
  vm.runInNewContext(source(modulePath), context);
  function render() {
    index = 0;
    effectIndex = 0;
    pendingEffects.length = 0;
    const result = componentModule.exports.default(currentProps);
    for (const { position, effect, deps } of pendingEffects.splice(0)) {
      if (typeof effectHooks[position]?.cleanup === "function") effectHooks[position].cleanup();
      const cleanup = effect();
      effectHooks[position] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
    }
    return result;
  }
  function find(predicate) {
    const visit = (node) => {
      if (Array.isArray(node)) return node.map(visit).find(Boolean);
      if (!node || typeof node !== "object") return undefined;
      return predicate(node) ? node : visit(node.props?.children);
    };
    return visit(render());
  }
  return {
    find,
    setProps(nextProps) { currentProps = nextProps; },
    storage: localStorage,
    unmount() { effectHooks.forEach((entry) => { if (typeof entry?.cleanup === "function") entry.cleanup(); }); },
  };
}
