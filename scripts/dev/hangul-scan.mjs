// Lists Hangul that is not inside a comment (outside src/i18n and tests).
import fs from 'node:fs'
import path from 'node:path'
const root = 'src'
const out = []
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) { if (p.split(path.sep).join('/') !== 'src/i18n') walk(p) }
    else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) scan(p)
  }
}
function strip(src) {
  let res = '', i = 0, n = src.length
  while (i < n) {
    const c = src[i], d = src[i + 1]
    if (c === '/' && d === '*') { const j = src.indexOf('*/', i + 2); const k = j < 0 ? n : j + 2; res += src.slice(i, k).replace(/[^\n]/g, ' '); i = k; continue }
    if (c === '/' && d === '/' && src[i - 1] !== ':') { let j = src.indexOf('\n', i); if (j < 0) j = n; res += ' '.repeat(j - i); i = j; continue }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      while (j < n && src[j] !== c) { if (src[j] === '\\') j++; if (c !== '`' && src[j] === '\n') break; j++ }
      res += src.slice(i, j + 1); i = j + 1; continue
    }
    res += c; i++
  }
  return res
}
function scan(p) {
  const lines = strip(fs.readFileSync(p, 'utf8')).split('\n')
  lines.forEach((l, i) => { if (/[가-힣ㄱ-ㅎ]/.test(l)) out.push(`${p.split(path.sep).join('/')}:${i + 1}: ${l.trim()}`) })
}
walk(root)
if (process.argv.includes('--list')) console.log(out.join('\n'))
console.log(`hangul lines outside comments: ${out.length}`)
