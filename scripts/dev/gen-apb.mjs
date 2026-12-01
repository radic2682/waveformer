// Dev only: a small VCD with sparse control signals, like a bus trace seen from far away.
// Usage: node scripts/dev/gen-apb.mjs [--out .tmp/apb.vcd] [--ms 120] [--extra 0] [--seed 3]
//   pclk       a fast clock (1 us period)
//   presetn    low for the first 2 us
//   psel, penable, pwrite   one 10 ns pulse at 17 ms, three 10 ns pulses near 110 ms, and a burst of
//              transfers between 40 and 48 ms (single-cycle pulses a few clocks apart)
//   paddr, pwdata, prdata   buses that change with the transfers
//   cnt        a counter bus that changes on every clock edge
//   state      a bus that changes every 2 ms
//   xline      X between 60 and 65 ms
//   zline      Z between 80 and 82 ms
//   --extra N  N more signals (sig_0..), each with a few random 10 ns pulses and sometimes a burst
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const argv = process.argv.slice(2)
const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d)
const out = opt('out', '.tmp/apb.vcd')
const ms = Number(opt('ms', 120))
const extra = Number(opt('extra', 0))
let seed = Number(opt('seed', 3)) >>> 0 || 1
const rnd = () => {
  seed ^= seed << 13
  seed >>>= 0
  seed ^= seed >>> 17
  seed ^= seed << 5
  seed >>>= 0
  return seed / 4294967296
}

const NS = (x) => Math.round(x * 1e6) // ms to ns
const end = NS(ms)
const id = (i) => {
  let s = ''
  let n = i
  do {
    s = String.fromCharCode(33 + (n % 94)) + s
    n = Math.floor(n / 94)
  } while (n > 0)
  return s
}
const sigs = []
const add = (name, width, scope = 'tb') => {
  const s = { name, width, id: id(sigs.length), scope }
  sigs.push(s)
  return s
}
const pclk = add('pclk', 1)
const presetn = add('presetn', 1)
const psel = add('psel', 1)
const penable = add('penable', 1)
const pwrite = add('pwrite', 1)
const pready = add('pready', 1)
const paddr = add('paddr', 32)
const pwdata = add('pwdata', 32)
const prdata = add('prdata', 32)
const cnt = add('cnt', 16, 'dut')
const state = add('state', 4, 'dut')
const xline = add('xline', 1, 'dut')
const zline = add('zline', 1, 'dut')
for (let i = 0; i < extra; i += 1) add(`sig_${i}`, rnd() < 0.25 ? 8 : 1, `blk${Math.floor(i / 25)}`)

// events: [time ns, signal, value text]
const ev = []
const put = (t, s, v) => ev.push([Math.round(t), s, v])
const bin = (n, w) => 'b' + (n >>> 0).toString(2).padStart(w, '0').slice(-w)
const pulse = (t, w, sigsOn) => {
  for (const s of sigsOn) {
    put(t, s, '1')
    put(t + w, s, '0')
  }
}

// the clock and the counter
const half = 500
for (let t = 0, k = 0; t < end; t += half, k += 1) {
  put(t, pclk, k % 2 === 0 ? '0' : '1')
  if (k % 2 === 1) put(t, cnt, bin((k >> 1) & 0xffff, 16))
}
put(0, presetn, '0')
put(2000, presetn, '1')
// a lone pulse at 17 ms and a few near 110 ms, 10 ns wide
pulse(NS(17), 10, [psel, penable, pwrite])
for (const t of [109.9, 110.2, 110.6]) pulse(NS(t), 10, [psel, penable, pwrite])
// a burst of transfers: psel for 2 clocks, penable in the second one
for (let t = NS(40); t < NS(48); t += 12000 + Math.floor(rnd() * 9000)) {
  const write = rnd() < 0.5
  put(t, psel, '1')
  put(t + 1000, penable, '1')
  put(t + 2000, penable, '0')
  put(t + 2000, psel, '0')
  put(t, paddr, bin(Math.floor(rnd() * 0xffff) * 4, 32))
  put(t + 1000, pready, '1')
  put(t + 2000, pready, '0')
  if (write) {
    put(t, pwrite, '1')
    put(t + 2000, pwrite, '0')
    put(t, pwdata, bin(Math.floor(rnd() * 0xffffffff), 32))
  } else put(t + 1500, prdata, bin(Math.floor(rnd() * 0xffffffff), 32))
}
for (let t = NS(2); t < end; t += NS(2)) put(t, state, bin(Math.floor(t / NS(2)) % 6, 4))
put(NS(60), xline, 'x')
put(NS(65), xline, '0')
put(NS(80), zline, 'z')
put(NS(82), zline, '0')
// the extra signals: a few lone pulses, sometimes a burst
const widths = new Map()
sigs.slice(13).forEach((s) => {
  const n = 1 + Math.floor(rnd() * 4)
  for (let i = 0; i < n; i += 1) {
    const t = Math.floor(rnd() * (end - 100))
    if (s.width === 1) pulse(t, 10 * (1 + Math.floor(rnd() * 3)), [s])
    else {
      put(t, s, bin(Math.floor(rnd() * 255), 8))
      put(t + 20, s, bin(0, 8))
    }
  }
  if (rnd() < 0.3 && s.width === 1) {
    const t0 = Math.floor(rnd() * (end - NS(3)))
    for (let k = 0; k < 40; k += 1) pulse(t0 + k * 3000, 1000 + Math.floor(rnd() * 800), [s])
  }
  widths.set(s.id, s.width)
})

ev.sort((a, b) => a[0] - b[0])
const lines = ['$timescale 1ns $end']
const scopes = [...new Set(sigs.map((s) => s.scope))]
lines.push('$scope module top $end')
for (const sc of scopes) {
  lines.push(`$scope module ${sc} $end`)
  for (const s of sigs.filter((x) => x.scope === sc)) lines.push(`$var wire ${s.width} ${s.id} ${s.name}${s.width > 1 ? ` [${s.width - 1}:0]` : ''} $end`)
  lines.push('$upscope $end')
}
lines.push('$upscope $end', '$enddefinitions $end', '#0', '$dumpvars')
for (const s of sigs) lines.push(s.width > 1 ? `b${'0'.repeat(s.width)} ${s.id}` : `0${s.id}`)
lines.push('$end')
let cur = -1
for (const [t, s, v] of ev) {
  if (t > end) continue
  if (t !== cur) {
    lines.push(`#${t}`)
    cur = t
  }
  if (s.width === 1) lines.push(`${v}${s.id}`)
  else lines.push(v === 'x' ? `bx ${s.id}` : v === 'z' ? `bz ${s.id}` : `${v} ${s.id}`)
}
lines.push(`#${end}`)
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, lines.join('\n') + '\n')
console.log(`${out}: ${sigs.length} signals, ${ev.length.toLocaleString()} events, ${ms} ms`)
