// Writes the gitignored Tauri config override src-tauri/tauri.updater.conf.json.
//
// Without WAVEFORMER_REQUIRE_UPDATER the override is empty, so a plain build can never update from a
// wrong place. With WAVEFORMER_REQUIRE_UPDATER=1 it carries the fixed GitHub endpoint and the public key
// from WAVEFORMER_UPDATER_PUBLIC_KEY, and turns on updater artifacts (the build then needs
// TAURI_SIGNING_PRIVATE_KEY). The private key is never written anywhere.
//
//   WAVEFORMER_REQUIRE_UPDATER=1 WAVEFORMER_UPDATER_PUBLIC_KEY=... node scripts/write-updater-config.mjs
//   npx tauri build --config src-tauri/tauri.updater.conf.json
import { writeFile } from 'node:fs/promises'
import { UPDATER_CONFIG, UPDATER_ENDPOINT, enabled, isMain, realValue, repoPath, repoRoot, runMain } from './release-common.mjs'

export function createUpdaterConfig(env) {
  if (!enabled(env.WAVEFORMER_REQUIRE_UPDATER)) return {}
  if (!realValue(env.WAVEFORMER_UPDATER_PUBLIC_KEY)) {
    throw new Error('WAVEFORMER_UPDATER_PUBLIC_KEY is missing or a placeholder. Run node scripts/release-preflight.mjs for details.')
  }
  return {
    bundle: { createUpdaterArtifacts: true },
    plugins: {
      updater: {
        endpoints: [UPDATER_ENDPOINT],
        pubkey: env.WAVEFORMER_UPDATER_PUBLIC_KEY.trim(),
        windows: { installMode: 'passive' },
      },
    },
  }
}

async function main() {
  const config = createUpdaterConfig(process.env)
  await writeFile(repoPath(repoRoot(), UPDATER_CONFIG), `${JSON.stringify(config, null, 2)}\n`, 'utf8')
  console.log(`Updater build override written to ${UPDATER_CONFIG} (${Object.keys(config).length === 0 ? 'inactive' : 'active'}).`)
}

if (isMain(import.meta.url)) await runMain(main)
