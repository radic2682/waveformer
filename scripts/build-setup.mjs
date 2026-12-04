// Builds the Waveformer setup window and signs it for release.
//
//   node scripts/build-setup.mjs                  build the main app (updater config), then the setup window
//   node scripts/build-setup.mjs --no-main-build  the main app's NSIS installer already exists (release-local does this)
//
//   1. (unless --no-main-build) release-preflight, write-updater-config, tauri build -> the inner NSIS installer
//   2. npm run setup:ui
//   3. build waveformer-setup without the payload -> stage/uninstall-ui.exe
//   4. write stage/manifest.json (files the NSIS installer puts in the install dir, with sizes)
//   5. build waveformer-setup with --features payload (embeds the NSIS exe, uninstall-ui.exe, manifest)
//   6. copy it to <main target>/release/bundle/setup/Waveformer_<v>_x64-setup.exe
//   7. tauri signer sign -> <exe>.sig
//
// The signing key comes from the environment or from the release env file (see release-local.mjs);
// secret values are never printed. The inner NSIS installer is never a release asset: only the exe
// in bundle/setup is.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseEnvFile, parseEnvFile, resolveSecrets } from './release-local.mjs'
import { isMain, repoRoot, runMain } from './release-common.mjs'

/** tauri.conf bundle.resources -> files the NSIS installer writes. A "../x" resource lands in "_up_/x". */
export function installedFiles(resources = []) {
  const files = resources.map((src) => ({ rel: src.replace(/^(\.\.\/)+/u, (m) => '_up_/'.repeat(m.length / 3)), src }))
  files.push({ rel: 'waveformer.exe', src: 'target/release/waveformer.exe' })
  return files
}

export function payloadManifest(files, statSize) {
  return files.map(({ rel, src }) => ({ rel, size: statSize(src) }))
}

export function setupOutputName(version) {
  return `Waveformer_${version}_x64-setup.exe`
}

/** Version of `name` in a Cargo.lock text, or null. */
export function lockedVersion(lockText, name) {
  const re = new RegExp(`\\[\\[package\\]\\]\\r?\\nname = "${name}"\\r?\\nversion = "([^"]+)"`, 'u')
  return re.exec(lockText)?.[1] ?? null
}

/** Problems when the setup crate's tauri crates differ from the main app's (the tauri CLI refuses that). */
export function lockMismatches(mainLock, setupLock) {
  return ['tauri', 'tauri-build']
    .map((name) => ({ name, main: lockedVersion(mainLock, name), setup: lockedVersion(setupLock, name) }))
    .filter(({ main, setup }) => main === null || setup === null || main !== setup)
    .map(({ name, main, setup }) => `${name}: main app ${main ?? 'missing'}, setup ${setup ?? 'missing'}`)
}

/** Signing environment: process env wins over the release env file. Returns { env, missing } (names only). */
export function signingEnv(processEnv, readFile = (path) => readFileSync(path, 'utf8'), exists = existsSync) {
  const envFile = chooseEnvFile(processEnv)
  const fileEnv = exists(envFile) ? parseEnvFile(readFile(envFile)) : {}
  const { values, missing } = resolveSecrets(fileEnv, processEnv)
  return { env: { ...processEnv, ...values }, missing, envFile }
}

// ---- runner ----

function run(command, args, { env = process.env, cwd } = {}) {
  console.log(`\n> ${command} ${args.join(' ')}`)
  const result = spawnSync(command, args, { stdio: 'inherit', env, cwd, shell: process.platform === 'win32' && command === 'npm' })
  if (result.status !== 0) throw new Error(`Command failed (${result.status ?? result.signal}): ${command} ${args.join(' ')}`)
}

async function main() {
  const flags = process.argv.slice(2)
  const unknown = flags.filter((f) => f !== '--no-main-build')
  if (unknown.length > 0) throw new Error(`Unknown argument: ${unknown.join(' ')}`)
  const mainBuild = !flags.includes('--no-main-build')

  const root = repoRoot()
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
  const mainTauri = join(root, 'src-tauri')
  const setupDir = join(root, 'setup')
  const setupTarget = join(setupDir, 'src-tauri', 'target')
  const cli = resolve(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')

  const signing = signingEnv(process.env)
  // The public key is only needed to build the main app with the updater config.
  const missing = signing.missing.filter((m) => mainBuild || !m.startsWith('WAVEFORMER_UPDATER_PUBLIC_KEY'))
  if (missing.length > 0) throw new Error(`Signing secrets missing (${missing.join(', ')}). Set them or fill ${signing.envFile}.`)
  const mismatches = lockMismatches(
    readFileSync(join(mainTauri, 'Cargo.lock'), 'utf8'),
    readFileSync(join(setupDir, 'src-tauri', 'Cargo.lock'), 'utf8'),
  )
  if (mismatches.length > 0) throw new Error(`Cargo.lock mismatch between the app and the setup window:\n  ${mismatches.join('\n  ')}`)

  const mainEnv = { ...signing.env, WAVEFORMER_REQUIRE_UPDATER: '1' }
  if (mainBuild) {
    run('node', [join(root, 'scripts', 'release-preflight.mjs')], { env: mainEnv, cwd: root })
    run('node', [join(root, 'scripts', 'write-updater-config.mjs')], { env: mainEnv, cwd: root })
    run('npm', ['run', 'tauri', '--', 'build', '--config', 'src-tauri/tauri.updater.conf.json'], { env: mainEnv, cwd: root })
  }

  const mainTarget = process.env.CARGO_TARGET_DIR?.trim() || join(mainTauri, 'target')
  const nsisExe = join(mainTarget, 'release', 'bundle', 'nsis', setupOutputName(version))
  if (!existsSync(nsisExe)) throw new Error(`NSIS installer for ${version} is missing: ${nsisExe}\nRun the main tauri build first.`)

  const resources = JSON.parse(readFileSync(join(mainTauri, 'tauri.conf.json'), 'utf8')).bundle.resources ?? []
  const files = installedFiles(resources).map((f) => ({
    ...f,
    // The installed app binary comes from the main target dir (it may be redirected).
    abs: f.rel === 'waveformer.exe' ? join(mainTarget, 'release', 'waveformer.exe') : join(mainTauri, f.src),
  }))
  for (const { abs } of files) {
    if (!existsSync(abs)) throw new Error(`Installed file is missing: ${abs}`)
  }

  const env = { ...signing.env, CARGO_TARGET_DIR: setupTarget }
  const builtExe = join(setupTarget, 'release', 'waveformer-setup.exe')
  const stage = join(setupTarget, 'stage')
  mkdirSync(stage, { recursive: true })

  run('npm', ['run', 'setup:ui'], { env, cwd: root })

  // The tauri CLI picks the project from its cwd, so run it inside setup/.
  run(process.execPath, [cli, 'build', '--no-bundle'], { env, cwd: setupDir })
  const uninstallUi = join(stage, 'uninstall-ui.exe')
  copyFileSync(builtExe, uninstallUi)

  const manifest = join(stage, 'manifest.json')
  const byAbs = new Map(files.map((f) => [f.src, f.abs]))
  writeFileSync(manifest, JSON.stringify(payloadManifest(files, (src) => statSync(byAbs.get(src)).size)))

  const payloadEnv = { ...env, WAVEFORMER_SETUP_NSIS: nsisExe, WAVEFORMER_SETUP_UNINSTALL_UI: uninstallUi, WAVEFORMER_SETUP_MANIFEST: manifest }
  run(process.execPath, [cli, 'build', '--no-bundle', '--features', 'payload'], { env: payloadEnv, cwd: setupDir })

  const outDir = join(mainTarget, 'release', 'bundle', 'setup')
  mkdirSync(outDir, { recursive: true })
  const out = join(outDir, setupOutputName(version))
  copyFileSync(builtExe, out)

  // The signer reads the key and password from its environment.
  run(process.execPath, [cli, 'signer', 'sign', out], { env, cwd: root })
  if (!existsSync(`${out}.sig`)) throw new Error(`Signature was not produced: ${out}.sig`)
  console.log(`\nSetup window ready: ${out}`)
}

if (isMain(import.meta.url)) await runMain(main)
