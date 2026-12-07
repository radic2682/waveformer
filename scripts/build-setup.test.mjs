import assert from 'node:assert/strict'
import test from 'node:test'
import { installedFiles, lockMismatches, lockedVersion, payloadManifest, setupOutputName, signingEnv } from './build-setup.mjs'
import { readmeBadgeErrors } from './release-preflight.mjs'
import { selectWindowsArtifacts, uploadList } from './release-local.mjs'

test('installedFiles lists the app binary, and maps resources to install-dir paths', () => {
  assert.deepEqual(installedFiles().map((f) => f.rel), ['waveformer.exe'])
  const files = installedFiles(['data/x.bin', '../LICENSE'])
  assert.deepEqual(files.map((f) => f.rel), ['data/x.bin', '_up_/LICENSE', 'waveformer.exe'])
  assert.equal(files.at(-1).src, 'target/release/waveformer.exe')
  assert.equal(files[1].src, '../LICENSE')
})

test('payloadManifest pairs each rel with its size', () => {
  const files = [{ rel: 'waveformer.exe', src: 'a' }, { rel: '_up_/LICENSE', src: 'b' }]
  assert.deepEqual(payloadManifest(files, (src) => (src === 'a' ? 10 : 3)), [
    { rel: 'waveformer.exe', size: 10 }, { rel: '_up_/LICENSE', size: 3 },
  ])
})

test('setupOutputName follows the NSIS naming the updater manifest needs', () => {
  assert.equal(setupOutputName('0.4.4'), 'Waveformer_0.4.4_x64-setup.exe')
})

const lock = (tauri, build) => `[[package]]\nname = "tauri"\nversion = "${tauri}"\n\n[[package]]\r\nname = "tauri-build"\r\nversion = "${build}"\n`

test('lockedVersion reads a package version', () => {
  assert.equal(lockedVersion(lock('2.12.3', '2.7.2'), 'tauri'), '2.12.3')
  assert.equal(lockedVersion(lock('2.12.3', '2.7.2'), 'tauri-build'), '2.7.2')
  assert.equal(lockedVersion('', 'tauri'), null)
})

test('lockMismatches flags differing or missing tauri crates', () => {
  assert.deepEqual(lockMismatches(lock('2.12.3', '2.7.2'), lock('2.12.3', '2.7.2')), [])
  assert.equal(lockMismatches(lock('2.12.3', '2.7.2'), lock('2.12.4', '2.7.2')).length, 1)
  assert.equal(lockMismatches(lock('2.12.3', '2.7.2'), '').length, 2)
})

test('signingEnv prefers the process env over the env file and reports names only', () => {
  const file = 'TAURI_SIGNING_PRIVATE_KEY=filekey\nTAURI_SIGNING_PRIVATE_KEY_PASSWORD=pw\nWAVEFORMER_UPDATER_PUBLIC_KEY=pub\n'
  const a = signingEnv({ WAVEFORMER_RELEASE_ENV: 'x.env' }, () => file, () => true)
  assert.equal(a.missing.length, 0)
  assert.equal(a.env.TAURI_SIGNING_PRIVATE_KEY, 'filekey')
  const b = signingEnv({ WAVEFORMER_RELEASE_ENV: 'x.env', TAURI_SIGNING_PRIVATE_KEY: 'envkey' }, () => file, () => true)
  assert.equal(b.env.TAURI_SIGNING_PRIVATE_KEY, 'envkey')
  const c = signingEnv({ WAVEFORMER_RELEASE_ENV: 'x.env' }, () => '', () => false)
  assert.ok(c.missing.length >= 2)
  assert.ok(c.missing.every((m) => !m.includes('=')))
})

test('release picks only the custom setup from bundle/setup', () => {
  const names = ['Waveformer_0.4.4_x64-setup.exe', 'Waveformer_0.4.4_x64-setup.exe.sig', 'Waveformer_0.4.3_x64-setup.exe']
  const w = selectWindowsArtifacts(names, '0.4.4')
  assert.deepEqual(w, { setup: 'Waveformer_0.4.4_x64-setup.exe', setupSig: 'Waveformer_0.4.4_x64-setup.exe.sig' })
  assert.deepEqual(uploadList({ windows: w }), ['Waveformer_0.4.4_x64-setup.exe', 'Waveformer_0.4.4_x64-setup.exe.sig', 'latest.json'])
  assert.throws(() => selectWindowsArtifacts(['Waveformer_0.4.4_x64-setup.exe'], '0.4.4'), /signature/)
  assert.throws(() => selectWindowsArtifacts([], '0.4.4'), /not generated/)
})

test('readmeBadgeErrors flags a stale or missing version badge', () => {
  const badge = (v) => `<img alt="Version ${v}" src="https://img.shields.io/badge/version-${v}-2563eb">`
  assert.deepEqual(readmeBadgeErrors('0.4.6', { 'a.md': badge('0.4.6'), 'b.md': badge('0.4.6') }), [])
  assert.deepEqual(readmeBadgeErrors('0.4.6', { 'a.md': badge('0.4.5') }), ['a.md: version badge says 0.4.5, package.json says 0.4.6'])
  assert.deepEqual(readmeBadgeErrors('0.4.6', { 'a.md': 'none' }), ['a.md: no version badge found'])
})
