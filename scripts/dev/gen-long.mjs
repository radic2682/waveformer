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

/**
 * A document for the zoomed-out features: a counter bus, a state bus with a value name map, a sparse glitch,
 * an X and Z stretch, a clock-like row, and a regular bus. 10,000 cycles.
 */
function featureDoc() {
  const cycles = 10_000
  const slots = cycles * 2
  const rand = rng(23)
  const rows = []
  const cnt = []
  for (let i = 0; i < slots; i += 2) {
    const c = (i / 2) & 0xffff
    cnt.push(c.toString(16).toUpperCase().padStart(4, '0'), c.toString(16).toUpperCase().padStart(4, '0'))
  }
  rows.push({ id: 'r-cnt', name: 'cnt', kind: 'bus', width: 16, color: null, radix: 'hex', analog: { mode: 'step', scale: 'visible', height: 3 }, runs: runs(cnt) })
  const state = []
  for (let i = 0; i < slots; ) {
    const v = String(Math.floor(rand() * 5))
    const len = 40 + Math.floor(rand() * 400)
    for (let k = 0; k < len && i < slots; k += 1, i += 1) state.push(v)
  }
  rows.push({ id: 'r-state', name: 'state', kind: 'bus', width: 4, color: null, radix: 'dec', valueMap: 'vm-state', runs: runs(state) })
  rows.push({ id: 'r-wave', name: 'ramp', kind: 'bus', width: 8, color: null, radix: 'dec', analog: { mode: 'interp', scale: 'all', height: 2 }, runs: runs(Array.from({ length: slots }, (_, i) => String(Math.round(127 + 120 * Math.sin(i / 900))))) })
  const glitch = new Array(slots).fill('0')
  for (const at of [2_000, 6_500, 6_501, 12_000, 15_555]) glitch[at] = '1'
  rows.push({ id: 'r-glitch', name: 'glitch', kind: 'bit', width: 1, color: null, runs: runs(glitch) })
  const xz = new Array(slots).fill('0')
  for (let i = 0; i < slots; i += 1) xz[i] = i >= 5000 && i < 7000 ? 'x' : i >= 11_000 && i < 12_500 ? 'z' : Math.floor(i / 300) % 2 ? '1' : '0'
  rows.push({ id: 'r-xz', name: 'xz', kind: 'bit', width: 1, color: null, runs: runs(xz) })
  const xzbus = state.map((v, i) => (i >= 8000 && i < 9500 ? 'x' : i >= 14_000 && i < 15_000 ? 'z' : v))
  rows.push({ id: 'r-xzbus', name: 'xzbus', kind: 'bus', width: 4, color: null, radix: 'dec', colorByValue: true, runs: runs(xzbus) })
  rows.push({ id: 'r-clk100', name: 'fast', kind: 'bit', width: 1, color: null, runs: runs(Array.from({ length: slots }, (_, i) => (i >= 3000 && i < 14_000 ? String(i % 2) : '0'))) })
  rows.push(busRow('data', slots, rand, false))
  rows.push(bitRow('noise', slots, 'random', rand))
  return {
    version: 6,
    cycles,
    domains: [{ id: 'd-main', name: 'clk', period: 10, clock: true, rows }],
    arrows: [],
    markers: [],
    valueMaps: [{ id: 'vm-state', name: 'state', entries: [{ value: '0', name: 'IDLE' }, { value: '1', name: 'ADDR' }, { value: '2', name: 'DATA' }, { value: '3', name: 'WAIT' }, { value: '4', name: 'DONE' }] }],
  }
}

/**
 * A 300 MHz domain under a slow one: the base domain is 1 MHz for 1,000 cycles (1 ms), the fast domain
 * (period 3.333 ns) then has 600,000 half-cycle slots per row. Zoomed out it is drawn as summaries.
 */
function mhz300Doc() {
  const cycles = 1000
  const rand = rng(300)
  const slow = []
  for (let i = 0; i < 8; i += 1) slow.push(i % 4 === 3 ? busRow(`sdata${i}`, cycles * 2, rand, false) : bitRow(`slow${i}`, cycles * 2, kinds[i % kinds.length], rand))
  const fastSlots = 600_000
  const fast = []
  // mostly pulses and buses, as a real fast domain is; one toggling row and one burst row (saved in a session they must fit the 5 MB of localStorage)
  for (let i = 0; i < 24; i += 1) fast.push(i % 4 === 3 ? busRow(`fdata${i}`, fastSlots, rand, false) : bitRow(`fast${i}`, fastSlots, i === 0 ? 'toggle' : i === 1 ? 'bursts' : 'pulses', rand))
  return {
    version: 6,
    cycles,
    domains: [
      { id: 'd-slow', name: 'slow', period: 1000, clock: true, rows: slow },
      { id: 'd-fast', name: 'fast300', period: 10 / 3, clock: true, rows: fast },
    ],
    arrows: [],
    markers: [],
  }
}

const files = [
  ...(small ? [] : [['mhz300.json', mhz300Doc()]]),
  ...(small ? [] : [['zoomout-features.json', featureDoc()]]),
  [small ? 'small-50x512.json' : 'long-50x10k.json', makeDoc(small ? 512 : 10_000, rows50, 7)],
  [small ? 'small-4x512.json' : 'long-4x100k.json', makeDoc(small ? 512 : 100_000, rows4, 11)],
]
for (const [name, doc] of files) {
  writeFileSync(join(out, name), JSON.stringify({ waveformer: { version: 3, doc } }))
  console.log(`wrote ${join(out, name)} (${doc.domains.reduce((a, d) => a + d.rows.length, 0)} rows, ${doc.cycles} cycles)`)
}
