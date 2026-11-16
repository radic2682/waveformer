# Contributing to Waveformer

Thanks for helping. Small, focused changes that pass the checks below are the easiest to review.

## Setup

Install Node.js 22 or newer, the Rust stable toolchain and the
[Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) (on Windows: Microsoft C++ Build Tools and WebView2).

```bash
npm install
npm run tauri dev     # desktop app
npm run dev           # browser preview, no Rust needed
```

## Checks

```bash
npm run typecheck
npm test
node scripts/release-scan.mjs
```

For changes under `src-tauri/`, also run `cargo check` there.

## Rules

- UI text is Korean first. Follow [docs/copy-guide.md](docs/copy-guide.md), including the fixed glossary.
- Keep the document model and WaveJSON conversion in `src/core/` free of UI and Tauri code, and cover changes with tests.
- Do not widen Tauri capabilities or loosen the CSP without a written reason in the pull request.
- Use made-up data in samples and tests. No personal or employer information anywhere in the repo.
- Commit messages: plain English, imperative subject.
