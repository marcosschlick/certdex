<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/certdex-logo-lockup.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/certdex-logo-lockup-light.svg" />
    <img src="docs/certdex-logo-lockup-light.svg" alt="Certdex" width="240" />
  </picture>
</h1>

Certdex is an offline desktop app for cataloging PDF and image certificates. It extracts text from each file, runs a local LLM through Ollama to fill in metadata, stores everything in a local SQLite database, and exports filtered PDF reports and LaTeX CVs.

The interface, document types, chat search replies, PDF reports, and generated CVs support three languages: English (`en`), Brazilian Portuguese (`pt-BR`), and Uruguayan Spanish (`es-UY`). Certdex defaults to your system language (falling back to English) and lets you choose your language directly on the first-access screen or anytime from the sidebar **Settings** menu.

The name combines "cert" (certificate) and "dex" (from Pokedex).

## Tech stack

- Tauri 2 (Rust backend)
- React 19, TypeScript, and Vite (frontend)
- SQLite via `sqlx` (local database and FTS5 index)
- Ollama with `qwen3.5:2b` by default and `embeddinggemma` (local LLM and embeddings)
- `poppler-utils` and `tesseract` (PDF text extraction and OCR)
- `pdflatex` (optional local LaTeX compiler for academic and professional CV PDFs)

## Native installation

On Debian or Ubuntu, install the Tauri package for your architecture with APT. The project build produces the package in `src-tauri/target/release/bundle/deb/`. For example, from the directory where the package is available, run

```bash
sudo apt install ./Certdex_0.1.0_amd64.deb
```

APT resolves the app's WebView, Poppler and Tesseract dependencies, including English, Brazilian Portuguese and Spanish OCR data. You can launch Certdex from the desktop menu. Node.js and Rust are only needed to build from source.

For optional AI features, [install and start Ollama](https://ollama.com/download). With Ollama running, download the models once.

```bash
ollama pull qwen3.5:2b && ollama pull embeddinggemma
```

Certdex uses `qwen3.5:2b` by default for metadata suggestions and generated chat replies; set `CERTDEX_OLLAMA_MODEL` to use another installed model, `CERTDEX_OLLAMA_EMBED_MODEL` to override the embedding model (`embeddinggemma` by default), and `CERTDEX_OLLAMA_KEEP_ALIVE` to adjust model retention (`10m` by default). It uses `embeddinggemma` for semantic search. With both models downloaded, inference runs locally and works offline. Registration, text extraction, keyword search, exact catalog counts, PDF reports, and LaTeX CV generation (with `pdflatex`) also work without Ollama.

Native Tauri installers integrate with the desktop and its PDF tools. The release plan uses `.deb` on Debian-based Linux, `.msi` or a setup executable on Windows, and `.dmg` on macOS. Docker can provide a repeatable Linux build environment. Running the desktop app in a container would add display, file access and GPU configuration. Keeping Ollama and its optional model downloads separate also keeps installers smaller and allows users to reuse an existing service. A fully offline installation requires staging the installer, runtime dependencies and any desired models in advance. [Tauri distribution guide](https://v2.tauri.app/distribute/)

The Debian package declares its OCR and PDF dependencies. Windows and macOS still need packaging and clean-machine verification for Poppler, Tesseract and the OCR language files, along with installer signing for distribution.

Optional CV PDF generation requires a local LaTeX installation providing `pdflatex` and the packages used by the templates (`geometry`, `babel` with English, Brazilian Portuguese, and Spanish support, `xcolor`, `hyperref`, `titlesec`, and `enumitem`), such as TeX Live (`texlive-latex-base`, `texlive-latex-extra`, `texlive-lang-portuguese`, and `texlive-lang-spanish` on Debian or Ubuntu). TeX Live is not declared in the Debian package dependencies, and Certdex shows a localized error if `pdflatex` is missing.

## Optional isolated Ollama

By default, Certdex connects to the shared Ollama on `http://localhost:11434`, sending `keep_alive` of `10m` (configurable via `CERTDEX_OLLAMA_KEEP_ALIVE`) for metadata extraction, CV translation, and chat, and `2m` for embeddings. For a shorter server-side idle timeout without changing the shared service, run a dedicated server on a separate loopback port. The following Linux example uses a separate model directory and releases models after about 30 seconds of inactivity.

```bash
OLLAMA_HOST=127.0.0.1:11435 OLLAMA_KEEP_ALIVE=30s \
  OLLAMA_MODELS="$HOME/.local/share/certdex-ollama/models" ollama serve
```

In another terminal, download the models into that instance once and launch Certdex with the same port.

```bash
export OLLAMA_HOST=127.0.0.1:11435
ollama pull qwen3.5:2b && ollama pull embeddinggemma
CERTDEX_OLLAMA_PORT=11435 CERTDEX_OLLAMA_MODEL=qwen3.5:2b certdex
```

When you close Certdex, the dedicated server still applies its idle timeout. Press Ctrl+C in its terminal if you also want to stop that server. A shorter timeout can increase latency on the first AI request after a pause. The dedicated model directory uses extra disk space when the same models are installed in the shared service. [Ollama local configuration and model retention](https://docs.ollama.com/faq)

## Document registration and chat

On the Documents screen, clicking **New document** or **Edit** opens a dedicated form sub-view and returns to the list via **Back to documents** while keeping active filters. When you select a file, Certdex sends it via raw binary IPC (`prepare_document`) to validate its format, check for SHA-256 duplicates, stage it safely, extract text (using parallel 200 DPI grayscale OCR when needed), and apply deterministic regex extraction for Portuguese, English, and Spanish certificate patterns before AI analysis. Once the file is validated and read, you can save it while Ollama is still preparing suggestions. Suggestions fill untouched fields only. Saving uses the values currently visible in the form, reuses the staged file, commits the SQLite FTS5 keyword index with the document, and queues semantic embeddings in background batches (up to 16 documents per `/api/embed` request). Pending embeddings resume on the next launch or retry while the app is running. Updated documents are searchable by keyword immediately while their vectors are refreshed.

Chat routes catalog questions locally in Rust without an extra LLM intent call and streams generated replies incrementally to the UI. Questions such as “How many certificates do I have?”, “How many documents do I have from 2025?”, and direct catalog listing requests return exact SQLite results directly, including zero counts and offline operation. A certificate count includes only the `certificate` type; a document count includes all types; and the year uses the issue date, falling back to start or end date. Counts cover the whole catalog or a single year. For other catalog questions, chat searches FTS5 keywords first and falls back to semantic search when there are no keyword matches and vectors are available.

## Vault folder, Profile, Resume, and CV generation

On first launch, Certdex asks you to choose your language and select where your **Certdex** folder lives. Like an Obsidian vault, opening a folder that already contains a Certdex database (`.certdex/app.db`) loads its profile, photo, catalog, and CV directly (skipping onboarding if the profile is complete), while an empty folder initializes a new portable vault (`<chosen>/Certdex`, or `<chosen>` directly when it is already a Certdex folder, without nesting `Certdex/Certdex`). You can switch folders anytime from the sidebar **Settings** menu.

Initial profile setup requires valid contact and residence fields (`name`, `email`, `phone`, `city`, `state`, and `country`). In full editing mode, **Profile** unlocks an original-ratio profile photo preview and binary upload and social/academic links (`github`, `linkedin`, `orcid`, `google_scholar`, and `website`) protected by inline field validation and a sticky save bar for unsaved changes.

On the dedicated **Resume** page, you can switch content tabs independently across English (`en`), Brazilian Portuguese (`pt-BR`), and Uruguayan Spanish (`es-UY`) to edit `headline`, `professional_summary`, `academic_summary`, `additional_info`, `education`, `experience`, `skills`, and `languages` (all validated before saving across every populated tab), and optionally translate populated content into the active tab using local Ollama (`translate_cv_content`). Above the editor, the CV generator lets you choose a template (`academic` or `professional`) and CV language (`en`, `pt-BR`, or `es-UY`, defaulting to the active app language, with a notice when that locale's content is empty and falls back to another populated locale). Clicking **Generate CV PDF** runs `generate_cv_pdf`, populates the templates embedded from `cv/academic/` or `cv/professional/` with profile data and matching catalog documents (escaping LaTeX special characters and omitting empty sections), compiles with `pdflatex` in a temporary directory, writes `<vault>/cv/cv-<template>-<locale>.pdf`, cleans up temporary files, and opens the PDF:

- **Academic template**: includes `monitoring` records (in experience), `project`, academic output (`article`, `proceedings`, `presentation`, `event`), and `award` documents.
- **Professional template**: includes `internship` records (in experience), `project`, certifications (`certificate`, `course`), and `award` documents (in additional information).

## Build from source

Install Node.js 22.12 or later, Rust, and the [Tauri development prerequisites](https://v2.tauri.app/start/prerequisites/). On Debian or Ubuntu, install the PDF and OCR tools for local development.

```bash
sudo apt install poppler-utils tesseract-ocr tesseract-ocr-por tesseract-ocr-eng tesseract-ocr-spa
npm ci
npm run tauri dev
```

Build a native installer on the target platform. The Tauri build also compiles the frontend.

```bash
npm run tauri build
```

On Debian or Ubuntu, build the Debian package with `npm run tauri build -- --bundles deb`. For releases, build on the oldest supported Linux distribution to keep the system library requirements compatible. [Tauri guide to Debian packages](https://v2.tauri.app/distribute/debian/)

Run the checks with

```bash
npm run build
node --test tests/*.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml
```

## Documentation

- [Documentation](docs/index.html) is the interactive offline guide covering initial profile setup, registering documents, search and chat, PDF reports, LaTeX CV generation, the extraction pipeline, local AI usage, and the SQLite schema in English, Brazilian Portuguese, and Uruguayan Spanish.
