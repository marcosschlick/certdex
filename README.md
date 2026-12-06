<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/certdex-logo-lockup.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/certdex-logo-lockup-light.svg" />
    <img src="docs/certdex-logo-lockup-light.svg" alt="Certdex" width="420" />
  </picture>
</div>

Certdex is an offline desktop app for cataloging PDF and image certificates. It extracts text from each file, runs regex and a local Ollama model (`qwen3.5:2b`) to suggest metadata, stores records in SQLite, and exports filtered PDF reports and LaTeX CVs.

The name combines "cert" (certificate) and "dex" (from Pokedex). Certdex was created as a course project for Advanced Topics at IFSul (Analysis and Systems Development).

## Features

- Portable Obsidian-style vault folder containing `.certdex/app.db` (SQLite WAL and FTS5) and clean ASCII `snake_case` files stored under `<year>/<organization>/<title>_<organization>_<year>.<ext>`
- Progressive-disclosure document form that starts with required fields, reveals detected fields automatically, and offers a grouped picker for 13 optional fields
- Binary IPC staging, SHA-256 deduplication, `pdftotext` and parallel 200 DPI grayscale Tesseract OCR, 8-field regex extraction, and optional `qwen3.5:2b` suggestions
- Local chat that routes catalog intents in Rust, answers exact SQLite counts and listings offline, falls back from FTS5 to `embeddinggemma` semantic search, and streams replies
- Filtered PDF reports (`jsPDF`) and offline LaTeX CV generation (`academic` and `professional` templates via `pdflatex`) with structured per-locale resume sections and optional Ollama translation
- Square profile photo preview with binary upload and removal, offline country, state, and city catalogs, and inline form validation
- Interface, document types, chat replies, PDF reports, and CVs in English (`en`), Brazilian Portuguese (`pt-BR`), and Uruguayan Spanish (`es-UY`)

## Tech stack

- Tauri 2 (Rust backend)
- React 19, TypeScript, and Vite (frontend)
- SQLite via `sqlx` (WAL database and FTS5 full-text index)
- Ollama (`qwen3.5:2b` for metadata, chat, and CV translation; `embeddinggemma` for semantic search)
- `poppler-utils` and `tesseract` (PDF text extraction and OCR)
- `pdflatex` (optional local LaTeX compiler for CVs)

## Installation

### Debian and Ubuntu

Build output produces a `.deb` package in `src-tauri/target/release/bundle/deb/`. Install it with APT so WebView, Poppler, and Tesseract (`por`, `eng`, `spa`) dependencies are resolved automatically:

```bash
sudo apt install ./Certdex_0.1.0_amd64.deb
```

### Optional local AI

[Install and start Ollama](https://ollama.com/download), then download the default models once:

```bash
ollama pull qwen3.5:2b && ollama pull embeddinggemma
```

Registration, text extraction, keyword search, exact catalog counts and listings, PDF reports, and LaTeX CV compilation also work without Ollama.

### Optional LaTeX CVs

Generating CV PDFs requires a local TeX Live installation providing `pdflatex` and the packages `geometry`, `babel`, `xcolor`, `hyperref`, `titlesec`, and `enumitem`. On Debian or Ubuntu:

```bash
sudo apt install texlive-latex-base texlive-latex-extra texlive-lang-portuguese texlive-lang-spanish
```

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `CERTDEX_OLLAMA_MODEL` | `qwen3.5:2b` | Chat model used for metadata suggestions, chat replies, and CV translation |
| `CERTDEX_OLLAMA_EMBED_MODEL` | `embeddinggemma` | Embedding model used for background indexing and semantic search |
| `CERTDEX_OLLAMA_KEEP_ALIVE` | `10m` | Retention timeout for chat requests (embeddings always use `2m`) |
| `CERTDEX_OLLAMA_PORT` | `11434` | Loopback port on `127.0.0.1` for the Ollama server |

## Optional isolated Ollama

To keep a shorter idle timeout without changing your shared Ollama service, run a dedicated instance on a separate loopback port and model directory:

```bash
OLLAMA_HOST=127.0.0.1:11435 OLLAMA_KEEP_ALIVE=30s \
  OLLAMA_MODELS="$HOME/.local/share/certdex-ollama/models" ollama serve
```

In another terminal, pull the models once and launch Certdex against that port:

```bash
export OLLAMA_HOST=127.0.0.1:11435
ollama pull qwen3.5:2b && ollama pull embeddinggemma
CERTDEX_OLLAMA_PORT=11435 CERTDEX_OLLAMA_MODEL=qwen3.5:2b certdex
```

## Build from source

Requires Node.js 22.12+, Rust, the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), and `poppler-utils` with `tesseract-ocr` (`por`, `eng`, `spa`) on Debian or Ubuntu:

```bash
sudo apt install poppler-utils tesseract-ocr tesseract-ocr-por tesseract-ocr-eng tesseract-ocr-spa
npm ci
npm run tauri dev
```

Build a native installer on the target platform (or `--bundles deb` on Debian and Ubuntu):

```bash
npm run tauri build
npm run tauri build -- --bundles deb
```

Run checks:

```bash
npm run build
node --test tests/*.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml
```

## Documentation

- [Offline guide](docs/index.html) covers vault and profile setup, document registration, search and chat, filtered PDF reports, LaTeX CV generation, the extraction pipeline, local AI behavior, and the SQLite schema in `en`, `pt-BR`, and `es-UY`.
