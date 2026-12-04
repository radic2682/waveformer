// Build a Windows release of Waveformer on this PC and, if asked, publish it with the GitHub CLI.
//
//   node scripts/release-local.mjs                    dry run: print the plan and what is missing (default)
//   node scripts/release-local.mjs --build            checks, tauri build, custom setup build, collect dist-release/v<version>/
//   node scripts/release-local.mjs --build --publish  the same, then `gh release create --verify-tag`
//   --skip-checks         skip typecheck, tests and the release scan (only for re-running a build you just checked)
//   --draft               create the GitHub release as a draft
//   --clobber             with --publish: upload over an existing release's files
//
// Secrets come from the environment or from an env file outside the repo, given by WAVEFORMER_RELEASE_ENV
// (default C:\Workspace\.waveformer-release\release.env). Values already set in the environment win.
// The env file holds KEY=VALUE lines:
//   TAURI_SIGNING_PRIVATE_KEY            the updater private key (the text), or
//   TAURI_SIGNING_PRIVATE_KEY_PATH       a file that holds it
//   TAURI_SIGNING_PRIVATE_KEY_PASSWORD   its password (may be empty)
//   WAVEFORMER_UPDATER_PUBLIC_KEY        the matching public key (the .pub text)
// Secret values are never printed. This script never creates, moves or pushes tags.
import { spawnSync, execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY, UPDATER_CONFIG, isMain, repoPath, repoRoot, runMain } from './release-common.mjs'

export const DEFAULT_ENV_FILE = 'C:\\Workspace\\.waveformer-release\\release.env'
export const SECRET_KEYS = ['TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD', 'WAVEFORMER_UPDATER_PUBLIC_KEY']

export function chooseEnvFile(env) {
  return env.WAVEFORMER_RELEASE_ENV?.trim() || DEFAULT_ENV_FILE
}

/** KEY=VALUE lines, # comments, blank lines, optional `export`. Matching outer quotes are removed. */
export function parseEnvFile(text) {
  const out = {}
  for (const rawLine of text.replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/u.exec(line)
    if (match === null) continue
    let value = match[2].trim()
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1)
    out[match[1]] = value
  }
  return out
}

/**
 * Process env wins over the env file. The private key is the value itself or the content of
 * TAURI_SIGNING_PRIVATE_KEY_PATH. Returns { values, missing }; `missing` holds key names only.
 */
export function resolveSecrets(fileEnv, processEnv, readKeyFile = (path) => readFileSync(path, 'utf8')) {
  const pick = (key) => {
    if (processEnv[key] !== undefined && processEnv[key] !== '') return processEnv[key]
    return fileEnv[key] ?? ''
  }
  const values = {}
  const missing = []
  let privateKey = pick('TAURI_SIGNING_PRIVATE_KEY').trim()
  if (privateKey === '') {
    const keyPath = pick('TAURI_SIGNING_PRIVATE_KEY_PATH').trim()
    if (keyPath !== '') {
      try {
        privateKey = readKeyFile(keyPath).trim()
      } catch {
        missing.push('TAURI_SIGNING_PRIVATE_KEY_PATH (file not readable)')
      }
    }
  }
  if (privateKey !== '') values.TAURI_SIGNING_PRIVATE_KEY = privateKey
  else if (missing.length === 0) missing.push('TAURI_SIGNING_PRIVATE_KEY (or TAURI_SIGNING_PRIVATE_KEY_PATH)')
  // The key password may be empty.
  values.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = pick('TAURI_SIGNING_PRIVATE_KEY_PASSWORD')
  const publicKey = pick('WAVEFORMER_UPDATER_PUBLIC_KEY').trim()
  if (publicKey !== '') values.WAVEFORMER_UPDATER_PUBLIC_KEY = publicKey
  else missing.push('WAVEFORMER_UPDATER_PUBLIC_KEY')
  return { values, missing }
}

export function parseArgs(argv) {
  const options = { build: false, publish: false, clobber: false, draft: false, skipChecks: false }
  for (const arg of argv) {
    if (arg === '--dry-run') options.build = false
    else if (arg === '--build') options.build = true
    else if (arg === '--publish') options.publish = true
    else if (arg === '--clobber') options.clobber = true
    else if (arg === '--draft') options.draft = true
    else if (arg === '--skip-checks') options.skipChecks = true
    else throw new Error(`Unknown argument: ${arg}`)
  }
  if (argv.includes('--dry-run') && argv.includes('--build')) throw new Error('--dry-run and --build exclude each other.')
  if (options.publish && !options.build) throw new Error('--publish needs --build (a dry run never publishes).')
  if (options.clobber && !options.publish) throw new Error('--clobber only makes sense together with --publish.')
  return options
}

/** Environment the release build always runs with (same as .github/workflows/release.yml). */
export function fixedEnv() {
  return { WAVEFORMER_REQUIRE_UPDATER: '1' }
}

export const tagFor = (version) => `v${version}`
export const distDir = (root, version) => join(root, 'dist-release', tagFor(version))

/**
 * Picks the custom setup .exe and its updater .sig for `version` from the file names in
 * bundle/setup (never bundle/nsis: the inner NSIS installer is not a release asset).
 */
export function selectWindowsArtifacts(names, version) {
  const exe = `Waveformer_${version}_x64-setup.exe`
  if (!names.includes(exe)) throw new Error(`Setup ${exe} was not generated (run scripts/build-setup.mjs).`)
  if (!names.includes(`${exe}.sig`)) throw new Error(`Updater signature was not generated for ${exe}.`)
  return { setup: exe, setupSig: `${exe}.sig` }
}

/** Release asset names relative to the dist folder; latest.json goes last. */
export function uploadList({ windows }) {
  return [windows.setup, windows.setupSig, 'latest.json']
}

export function ghCreateArgs({ tag, dir, files, notesFile = null, draft = false }) {
  return [
    'release', 'create', tag, '--repo', REPOSITORY, '--verify-tag', '--title', `Waveformer ${tag}`,
    ...(notesFile === null ? ['--generate-notes'] : ['--notes-file', notesFile]),
    ...(draft ? ['--draft'] : ['--latest']),
    ...files.map((name) => join(dir, name)),
  ]
}

export function ghUploadArgs({ tag, dir, files }) {
  return ['release', 'upload', tag, '--repo', REPOSITORY, '--clobber', ...files.map((name) => join(dir, name))]
}

export function buildSteps({ publish, clobber, skipChecks }) {
  const steps = []
  if (!skipChecks) {
    steps.push(
      'node scripts/release-scan.mjs',
      'npm ci, npm run typecheck, npm test',
      'cargo check (src-tauri)',
    )
  }
  steps.push(
    'node scripts/release-preflight.mjs (WAVEFORMER_REQUIRE_UPDATER=1)',
    `node scripts/write-updater-config.mjs -> ${UPDATER_CONFIG}`,
    'npm run tauri -- build --config src-tauri/tauri.updater.conf.json (inner NSIS installer, never uploaded)',
    'node scripts/build-setup.mjs --no-main-build (custom setup window with the NSIS installer inside, signed)',
    'collect Waveformer_<version>_x64-setup.exe and its .sig from bundle/setup into dist-release/v<version>/',
    'write latest.json (windows-x86_64)',
  )
  if (publish) steps.push(clobber ? 'gh release upload --clobber (create if missing)' : 'gh release create --verify-tag (fails if it already exists)')
  else steps.push('stop before uploading (no --publish)')
  return steps
}

// ---- runner ----

function run(command, args, { env = process.env, cwd } = {}) {
  console.log(`\n> ${command} ${args.join(' ')}`)
  const shell = process.platform === 'win32' && (command === 'npm' || command === 'npx')
  const result = spawnSync(command, args, { stdio: 'inherit', env, cwd, shell })
  if (result.status !== 0) throw new Error(`Command failed (${result.status ?? result.signal}): ${command} ${args.join(' ')}`)
}

function capture(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

const listDir = (dir) => (existsSync(dir) ? readdirSync(dir) : [])

function loadSecrets() {
  const envFile = chooseEnvFile(process.env)
  const fileFound = existsSync(envFile)
  const fileEnv = fileFound ? parseEnvFile(readFileSync(envFile, 'utf8')) : {}
  return { envFile, fileFound, ...resolveSecrets(fileEnv, process.env) }
}

function secretsProblem(secrets) {
  if (secrets.missing.length === 0) return null
  if (!secrets.fileFound) {
    return `Secrets missing (${secrets.missing.join(', ')}) and no env file at ${secrets.envFile}.\n`
      + `    Set them in the environment or create that file with KEY=VALUE lines for: ${SECRET_KEYS.join(', ')}\n`
      + '    (TAURI_SIGNING_PRIVATE_KEY_PATH may replace the private key; the password may be empty.)'
  }
  return `Missing secrets in ${secrets.envFile}: ${secrets.missing.join(', ')}`
}

function gitState(root, version) {
  const tag = tagFor(version)
  const problems = []
  if (capture('git', ['status', '--porcelain'], root) !== '') problems.push('Working tree is not clean. Commit or stash your changes first.')
  let head = ''
  try { head = capture('git', ['rev-parse', 'HEAD'], root) } catch { /* no commits */ }
  let tagCommit = ''
  try { tagCommit = capture('git', ['rev-list', '-n', '1', tag], root) } catch { /* tag missing */ }
  if (tagCommit === '') {
    problems.push(`Tag ${tag} does not exist. Create and push it yourself (this script never does):\n    git tag ${tag}\n    git push origin ${tag}`)
  } else if (tagCommit !== head) {
    problems.push(`Tag ${tag} does not point at HEAD (tag ${tagCommit.slice(0, 7)}, HEAD ${head.slice(0, 7)}).`)
  }
  return problems
}

const tagPushed = (root, tag) => capture('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], root) !== ''
const releaseExists = (root, tag) => spawnSync('gh', ['release', 'view', tag, '--repo', REPOSITORY], { cwd: root, stdio: 'ignore' }).status === 0

async function main() {
  const root = repoRoot()
  const options = parseArgs(process.argv.slice(2))
  const version = JSON.parse(readFileSync(repoPath(root, 'package.json'), 'utf8')).version
  const tag = tagFor(version)
  const dir = distDir(root, version)
  const secrets = loadSecrets()
  const problems = []
  const secretIssue = secretsProblem(secrets)
  if (secretIssue !== null) problems.push(secretIssue)
  const gitProblems = gitState(root, version)
  if (options.publish) problems.push(...gitProblems)

  if (!options.build) {
    const has = (key) => !secrets.missing.some((m) => m.startsWith(key))
    console.log(`Waveformer local release plan for ${tag} (dry run; add --build to run it)`)
    console.log(`  env file: ${secrets.envFile} (${secrets.fileFound ? 'found' : 'not found'})`)
    for (const key of ['TAURI_SIGNING_PRIVATE_KEY', 'WAVEFORMER_UPDATER_PUBLIC_KEY']) console.log(`  ${key}: ${has(key) ? 'set' : 'MISSING'}`)
    console.log(`  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${secrets.values.TAURI_SIGNING_PRIVATE_KEY_PASSWORD === '' ? 'empty' : 'set'}`)
    console.log(`  output: ${dir}`)
    console.log('  steps:')
    buildSteps(options).forEach((step, i) => console.log(`    ${i + 1}. ${step}`))
    if (gitProblems.length > 0 && !options.publish) console.log(`\nBefore --publish:\n${gitProblems.map((p) => `- ${p}`).join('\n')}`)
    if (problems.length > 0) {
      console.error(`\nProblems that would stop a real run:\n${problems.map((p) => `- ${p}`).join('\n')}`)
      process.exitCode = 1
    }
    return
  }

  if (problems.length > 0) throw new Error(problems.join('\n'))
  if (options.publish) {
    if (!tagPushed(root, tag)) throw new Error(`Tag ${tag} is not on origin. Push it yourself first:\n    git push origin ${tag}`)
    if (releaseExists(root, tag) && !options.clobber) throw new Error(`Release ${tag} already exists. Use --clobber to overwrite its files.`)
  }

  const env = { ...process.env, ...secrets.values, ...fixedEnv() }
  console.log(`Releasing ${tag}`)
  if (!options.skipChecks) {
    run('node', [join(root, 'scripts', 'release-scan.mjs')], { cwd: root })
    run('npm', ['ci'], { cwd: root })
    run('npm', ['run', 'typecheck'], { cwd: root })
    run('npm', ['test'], { cwd: root })
    run('cargo', ['check', '--locked'], { cwd: join(root, 'src-tauri') })
  }

  run('node', [join(root, 'scripts', 'release-preflight.mjs')], { env, cwd: root })
  run('node', [join(root, 'scripts', 'write-updater-config.mjs')], { env, cwd: root })
  run('npm', ['run', 'tauri', '--', 'build', '--config', 'src-tauri/tauri.updater.conf.json'], { env, cwd: root })

  const target = process.env.CARGO_TARGET_DIR?.trim() || join(root, 'src-tauri', 'target')
  run('node', [join(root, 'scripts', 'build-setup.mjs'), '--no-main-build'], { env, cwd: root })
  const setupDir = join(target, 'release', 'bundle', 'setup')
  const windows = selectWindowsArtifacts(listDir(setupDir), version)

  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  copyFileSync(join(setupDir, windows.setup), join(dir, windows.setup))
  copyFileSync(join(setupDir, windows.setupSig), join(dir, windows.setupSig))

  const pubDate = new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z')
  run('node', [join(root, 'scripts', 'write-update-manifest.mjs')], {
    env: {
      ...process.env,
      WAVEFORMER_UPDATER_BUNDLE: join(dir, windows.setup),
      WAVEFORMER_RELEASE_TAG: tag,
      GITHUB_REPOSITORY: REPOSITORY,
      WAVEFORMER_UPDATE_PUB_DATE: pubDate,
      WAVEFORMER_UPDATE_MANIFEST: join(dir, 'latest.json'),
    },
    cwd: root,
  })

  const files = uploadList({ windows })
  console.log(`\nPrepared ${dir}:\n${files.map((f) => `  ${f}`).join('\n')}`)
  if (!options.publish) {
    console.log('\nNot published (no --publish).')
    return
  }
  const notes = repoPath(root, `docs/releases/${tag}.md`)
  if (releaseExists(root, tag)) run('gh', ghUploadArgs({ tag, dir, files }), { cwd: root })
  else run('gh', ghCreateArgs({ tag, dir, files, notesFile: existsSync(notes) ? notes : null, draft: options.draft }), { cwd: root })
  console.log(`\nPublished https://github.com/${REPOSITORY}/releases/tag/${tag}`)
}

if (isMain(import.meta.url)) await runMain(main)
