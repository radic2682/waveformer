// Dev only: write long test documents for checking the editor with very long diagrams.
//   node scripts/dev/gen-long.mjs [outDir]
// Makes `long-50x10k.json` (50 rows, 10,000 cycles) and `long-4x100k.json` (4 rows, 100,000 cycles).
// Each file is a Waveformer document ({ "waveformer": { doc } }) with run-length packed values, so it is small
// and opens like any saved file. The browser preview can also load one through the session key, see drive-long.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const small = process.argv.includes('--small') // 512 cycles: the old limit, for before/after comparisons
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '.tmp/v022-long'
mkdirSync(out, { recursive: true })

/** Small deterministic random numbers, so every run produces the same files. */
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const runs = (values) => {
  const out = []
  for (const v of values) {
    const last = out[out.length - 1]
    if (last && last[0] === v) last[1] += 1
    else out.push([v, 1])
  }
  return out
}

function bitRow(name, slots, kind, rand) {
  const v = new Array(slots).fill('0')
  if (kind === 'toggle') {
    // a fast signal: flips every few half cycles
    const step = 2 + Math.floor(rand() * 6)
    for (let i = 0; i < slots; i += 1) v[i] = Math.floor(i / step) % 2 ? '1' : '0'
  } else if (kind === 'pulses') {
    // mostly idle, now and then a short pulse
    for (let i = 0; i < slots; ) {
      i += 20 + Math.floor(rand() * 900)
      const w = 2 + Math.floor(rand() * 10)
      for (let k = 0; k < w && i + k < slots; k += 1) v[i + k] = '1'
      i += w
    }
  } else if (kind === 'bursts') {
    // quiet stretches and busy stretches
    let on = false
    for (let i = 0; i < slots; ) {
      const len = on ? 40 + Math.floor(rand() * 400) : 200 + Math.floor(rand() * 2400)
      for (let k = 0; k < len && i + k < slots; k += 1) v[i + k] = on ? (Math.floor((i + k) / 2) % 2 ? '1' : '0') : '0'
      i += len
      on = !on
    }
  } else {
    // random level changes
    let cur = '0'
    for (let i = 0; i < slots; i += 1) {
      if (rand() < 0.02) cur = cur === '0' ? '1' : '0'
      v[i] = cur
    }
  }
  return { id: `r-${name}`, name, kind: 'bit', width: 1, color: null, runs: runs(v) }
}

function busRow(name, slots, rand, dense) {
  const v = new Array(slots).fill('x')
  let i = 0
  let n = 0
  while (i < slots) {
    const len = dense ? 2 + Math.floor(rand() * 8) : 6 + Math.floor(rand() * 200)
    const val = rand() < 0.04 ? 'x' : (n++ * 7 + Math.floor(rand() * 4096)).toString(16).toUpperCase().padStart(4, '0')
    for (let k = 0; k < len && i + k < slots; k += 1) v[i + k] = val
    i += len
  }
  return { id: `r-${name}`, name, kind: 'bus', width: 16, color: null, radix: 'hex', runs: runs(v) }
}

function makeDoc(cycles, rows, seed) {
  const rand = rng(seed)
  const slots = cycles * 2
  const list = rows.map((spec, i) => (spec.bus ? busRow(spec.name, slots, rand, spec.dense) : bitRow(spec.name, slots, spec.kind, rand)))
  return {
    version: 3,
    cycles,
    domains: [{ id: 'd-main', name: 'clk', period: 10, clock: true, rows: list }],
    arrows: [],
    markers: [
      { id: 'm1', t: cycles * 10 * 0.31 },
      { id: 'm2', t: cycles * 10 * 0.32 },
    ],
  }
}

const kinds = ['toggle', 'pulses', 'bursts', 'random']
const rows50 = []
for (let i = 0; i < 50; i += 1) {
  if (i % 5 === 4) rows50.push({ name: `data${i}`, bus: true, dense: i % 10 === 4 })
  else rows50.push({ name: `sig${i}`, kind: kinds[i % kinds.length] })
}
const rows4 = [
  { name: 'busy', kind: 'toggle' },
  { name: 'req', kind: 'pulses' },
  { name: 'burst', kind: 'bursts' },
  { name: 'data', bus: true, dense: false },
]

const files = [
  [small ? 'small-50x512.json' : 'long-50x10k.json', makeDoc(small ? 512 : 10_000, rows50, 7)],
  [small ? 'small-4x512.json' : 'long-4x100k.json', makeDoc(small ? 512 : 100_000, rows4, 11)],
]
for (const [name, doc] of files) {
  writeFileSync(join(out, name), JSON.stringify({ waveformer: { version: 3, doc } }))
  console.log(`wrote ${join(out, name)} (${doc.domains[0].rows.length} rows, ${doc.cycles} cycles)`)
}
