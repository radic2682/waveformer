// Release preflight: everything that must hold before `tauri build` makes a release.
//
// - src-tauri/tauri.conf.json has a CSP (not null)
// - package.json, tauri.conf.json and Cargo.toml agree on the version
// - the version badges in README.md and README.ko.md match package.json
// - with WAVEFORMER_REQUIRE_UPDATER set: WAVEFORMER_UPDATER_PUBLIC_KEY and TAURI_SIGNING_PRIVATE_KEY are
//   real values, and a generated tauri.updater.conf.json (if present) points at HTTPS with a public key
//
//   node scripts/release-preflight.mjs
// Errors name what is missing; secret values are never printed.
import { existsSync, readFileSync } from 'node:fs'
import { UPDATER_CONFIG, enabled, isMain, realHttpsEndpoint, realValue, repoPath, repoRoot, runMain } from './release-common.mjs'

export function validateReleaseConfiguration({ env, config, updaterConfig = null, requireUpdater = enabled(env.WAVEFORMER_REQUIRE_UPDATER) }) {
  const errors = []
  if (config?.app?.security?.csp == null) errors.push('app.security.csp in tauri.conf.json must not be null')
  if (requireUpdater) {
    if (!realValue(env.WAVEFORMER_UPDATER_PUBLIC_KEY)) errors.push('WAVEFORMER_UPDATER_PUBLIC_KEY')
    if (!realValue(env.TAURI_SIGNING_PRIVATE_KEY)) errors.push('TAURI_SIGNING_PRIVATE_KEY')
    if (updaterConfig !== null) {
      const updater = updaterConfig?.plugins?.updater
      if (!Array.isArray(updater?.endpoints) || updater.endpoints.length === 0 || !updater.endpoints.every(realHttpsEndpoint)) {
        errors.push(`${UPDATER_CONFIG}: plugins.updater.endpoints (real HTTPS URL)`)
      }
      if (!realValue(updater?.pubkey)) errors.push(`${UPDATER_CONFIG}: plugins.updater.pubkey`)
    }
  }
  return errors
}

/** Version strings from package.json, tauri.conf.json and Cargo.toml: { file: version }. */
export function collectVersions(root) {
  const read = (rel) => readFileSync(repoPath(root, rel), 'utf8')
  const cargo = /^version\s*=\s*"([^"]+)"/mu.exec(read('src-tauri/Cargo.toml'))
  const setupCargo = /^version\s*=\s*"([^"]+)"/mu.exec(read('setup/src-tauri/Cargo.toml'))
  return {
    'package.json': JSON.parse(read('package.json')).version,
    'src-tauri/tauri.conf.json': JSON.parse(read('src-tauri/tauri.conf.json')).version,
    'src-tauri/Cargo.toml': cargo?.[1],
    'setup/src-tauri/Cargo.toml': setupCargo?.[1],
  }
}

export function versionErrors(versions) {
  const distinct = new Set(Object.values(versions))
  if (distinct.size === 1 && !distinct.has(undefined)) return []
  return [`versions disagree: ${Object.entries(versions).map(([file, v]) => `${file}=${v}`).join(', ')}`]
}

/** README version badges ("version-X.Y.Z-color") that differ from the package version. */
export function readmeBadgeErrors(version, readmes) {
  return Object.entries(readmes).flatMap(([file, text]) => {
    const found = [...text.matchAll(/img\.shields\.io\/badge\/version-([0-9A-Za-z.+]+)-/gu)].map((m) => m[1])
    if (found.length === 0) return [`${file}: no version badge found`]
    return found.filter((v) => v !== version).map((v) => `${file}: version badge says ${v}, package.json says ${version}`)
  })
}

export function preflight(root, env) {
  const config = JSON.parse(readFileSync(repoPath(root, 'src-tauri/tauri.conf.json'), 'utf8'))
  const updaterPath = repoPath(root, UPDATER_CONFIG)
  const updaterConfig = existsSync(updaterPath) ? JSON.parse(readFileSync(updaterPath, 'utf8')) : null
  const version = JSON.parse(readFileSync(repoPath(root, 'package.json'), 'utf8')).version
  const readmes = Object.fromEntries(['README.md', 'README.ko.md'].map((f) => [f, readFileSync(repoPath(root, f), 'utf8')]))
  return [...validateReleaseConfiguration({ env, config, updaterConfig }), ...versionErrors(collectVersions(root)), ...readmeBadgeErrors(version, readmes)]
}

async function main() {
  const errors = preflight(repoRoot(), process.env)
  if (errors.length > 0) {
    console.error(`Release preflight failed:\n${errors.map((e) => `- ${e}`).join('\n')}`)
    process.exitCode = 1
    return
  }
  console.log('Release preflight passed.')
}

if (isMain(import.meta.url)) await runMain(main)
