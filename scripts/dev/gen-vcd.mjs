// Generates a large synthetic VCD (neutral signal names) for parser and viewer benchmarks.
// Usage: node scripts/dev/gen-vcd.mjs [--mb 300] [--signals 2000] [--out .tmp/big.vcd] [--seed 1]
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split('--')
    .filter(Boolean)
    .map((s) => s.trim().split(/\s+/)),
)
const targetMb = Number(args.mb ?? 300)
const nSignals = Number(args.signals ?? 2000)
const out = args.out ?? '.tmp/big.vcd'
let seed = Number(args.seed ?? 1) >>> 0 || 1

function rnd() {
  seed ^= seed << 13
  seed >>>= 0
  seed ^= seed >>> 17
  seed ^= seed << 5
  seed >>>= 0
  return seed / 4294967296
}

function idCode(i) {
  let s = ''
  let n = i
  do {
    s = String.fromCharCode(33 + (n % 94)) + s
    n = Math.floor(n / 94)
  } while (n > 0)
  return s
}

const sigs = []
const stems = ['data_bus', 'addr', 'ready', 'valid', 'req', 'ack', 'state', 'count', 'enable', 'flag', 'level', 'sel']
for (let i = 0; i < nSignals; i += 1) {
  const r = rnd()
  const kind = i === 0 || i === 1 ? 'bit' : r < 0.6 ? 'bit' : r < 0.95 ? 'vec' : 'real'
  const width = kind === 'vec' ? [2, 4, 8, 12, 16, 32][Math.floor(rnd() * 6)] : 1
  const mod = `u${Math.floor(i / 50)}`
  const name = i === 0 ? 'clk' : i === 1 ? 'rst_n' : `${stems[i % stems.length]}_${i}`
  sigs.push({ id: idCode(i), kind, width, mod, name, v: kind === 'real' ? 0 : 0 })
}

mkdirSync(dirname(out), { recursive: true })
const fd = openSync(out, 'w')
let bytes = 0
let parts = []
let partLen = 0
function emit(s) {
  parts.push(s)
  partLen += s.length
  if (partLen > 1 << 20) flush()
}
function flush() {
  const b = Buffer.from(parts.join(''), 'latin1')
  writeSync(fd, b)
  bytes += b.length
  parts = []
  partLen = 0
}

emit('$date\n  synthetic\n$end\n$version\n  gen-vcd\n$end\n$timescale 1ps $end\n')
let curMod = ''
emit('$scope module top $end\n')
for (const s of sigs) {
  if (s.mod !== curMod && s.id !== sigs[0].id) {
    if (curMod) emit('$upscope $end\n')
    curMod = s.mod
    emit(`$scope module ${curMod} $end\n`)
  }
  const type = s.kind === 'real' ? 'real' : 'wire'
  emit(`$var ${type} ${s.width} ${s.id} ${s.name}${s.width > 1 ? ` [${s.width - 1}:0]` : ''} $end\n`)
}
if (curMod) emit('$upscope $end\n')
emit('$upscope $end\n$enddefinitions $end\n#0\n$dumpvars\n')
for (const s of sigs) {
  if (s.kind === 'bit') emit(`${s.id === sigs[1].id ? 1 : 0}${s.id}\n`)
  else if (s.kind === 'vec') emit(`b${'0'.repeat(s.width)} ${s.id}\n`)
  else emit(`r0 ${s.id}\n`)
}
emit('$end\n')

function vecStr(w) {
  let s = ''
  for (let i = 0; i < w; i += 1) s += rnd() < 0.5 ? '0' : '1'
  return s.replace(/^0+(?=.)/, '')
}

const goal = targetMb * 1024 * 1024
let t = 0
let changes = 0
let clk = 0
while (bytes + partLen < goal) {
  t += 5
  emit(`#${t}\n`)
  clk ^= 1
  emit(`${clk}${sigs[0].id}\n`)
  changes += 1
  const k = 1 + Math.floor(rnd() * 6)
  for (let j = 0; j < k; j += 1) {
    const s = sigs[2 + Math.floor(rnd() * (nSignals - 2))]
    if (!s) continue
    if (s.kind === 'bit') {
      s.v ^= 1
      emit(`${s.v}${s.id}\n`)
    } else if (s.kind === 'vec') emit(`b${vecStr(s.width)} ${s.id}\n`)
    else {
      s.v += (rnd() - 0.5) * 0.2
      emit(`r${s.v.toFixed(4)} ${s.id}\n`)
    }
    changes += 1
  }
  if (rnd() < 0.002) {
    // a burst of activity on one signal
    const s = sigs[2 + Math.floor(rnd() * (nSignals - 2))]
    if (s.kind === 'bit') {
      for (let b = 0; b < 400; b += 1) {
        t += 1
        s.v ^= 1
        emit(`#${t}\n${s.v}${s.id}\n`)
        changes += 1
      }
    }
  }
}
flush()
closeSync(fd)
console.log(`${out}: ${(bytes / 1048576).toFixed(1)} MB, ${nSignals} signals, ${changes.toLocaleString()} changes, end time ${t}`)
