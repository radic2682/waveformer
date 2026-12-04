# Working on Waveformer

Waveformer is a desktop app for drawing digital timing diagrams by mouse and saving them as
WaveDrom-compatible WaveJSON, with a `waveformer` extension block that keeps the exact document.
Stack: Tauri 2 (Rust shell) + React 19 + TypeScript + Vite. Window decorations are custom.

## Rules

- This repo is open source. Never commit company or employer information, personal names, emails,
  machine paths, hostnames, private notes, keys or signing material. Samples and tests use made-up
  data. Domain examples stay generic (clk, req, ack, data); no product or protocol names tied to an employer.
- Commits: plain English, imperative subject. Never mention Claude; no `Co-Authored-By` or
  "Generated with" trailers. Author is `radic2682 <radic2682@users.noreply.github.com>` (repo-local
  git config). Commit freely; pushing, tags, renames and releases need the owner's explicit OK.
- UI text lives in `src/i18n` (Korean `ko.ts` is the source of truth, English `en.ts` mirrors it) and follows `docs/copy-guide.md` (fixed glossary). Review every new string.
- Never weaken the CSP or widen Tauri capabilities without a written reason. Keep styles in CSS files
  (`src/ui/`), no runtime `<style>` injection.
- Release secrets live outside the repo (`C:\Workspace\.waveformer-release\release.env`). Never create or
  print keys in the repo.

## Commands

- `npm run tauri dev`: desktop app (Vite on http://localhost:5175)
- `npm run dev`: browser preview, file saving falls back to a download
- `npm run typecheck`, `npm test` (vitest), `npm run build`
- `npx tauri build`: NSIS installer
- `node scripts/release-scan.mjs`: pre-release scan for personal and company information
- `node scripts/release-local.mjs`: dry run of the local release (`--build`, `--publish` for real)
- `npm run setup:dev [-- --demo-existing=0.4.3 --demo-running --demo-fail --demo-update --demo-uninstall]`: the custom setup window with a fake backend. Never run the real setup or uninstall on this PC.
- `node scripts/build-setup.mjs`: build and sign the custom setup exe (`npm run test:scripts` tests the release scripts)
- `scripts/drive.mjs`, `scripts/drive-desktop.mjs`: drive the app with Playwright and take screenshots

## Folder map

- `src/core/`: pure logic (model, geometry, WaveJSON conversion, draft storage, theme) with tests next to it
- `src/app/`: React screens (`App.tsx`, `WaveEditor.tsx`, `WaveLayers.tsx` shared with image export)
- `src/bridge/`: Tauri access with browser fallbacks
- `src/ui/`: CSS (`tokens.css`, `app.css`)
- `src-tauri/`: Rust shell, `tauri.conf.json`, `capabilities/`, `installer/` (NSIS hooks)
- `setup/`: the custom setup window crate (`waveformer-setup`) and its UI; it runs the NSIS installer silently
- `scripts/`: dev drivers and release scripts
- `docs/`: `copy-guide.md`, `manual/ko.md`, `manual/en.md`, `images/`

## Checks before calling something done

- `npm run typecheck && npm test && node scripts/release-scan.mjs`
- UI changes: look at every changed screen at 2x in light and dark before reporting. An agent's
  "verified" is not enough.
