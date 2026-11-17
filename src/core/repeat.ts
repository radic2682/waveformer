/**
 * Repeat syntax for wave strings: `p*4156`, `0*100`, `(01)*8`, `((01)*2 1)*3`.
 *
 *   item  := atom [ '*' count ]
 *   atom  := '(' item* ')' | any other character
 *
 * The expansion is plain text, so everything that reads a wave string (WaveJSON import, the MCP wave DSL,
 * pattern fill) just calls expandRepeats first. Text without `*` or parentheses is returned untouched,
 * which keeps every WaveDrom string (WaveDrom has no repeat syntax) exactly as it was.
 * Whitespace is skipped everywhere; `_` too when asked (the MCP DSL ignores it).
 * Pure functions, no i18n: callers turn the error code into a message.
 */

export type RepeatErrorCode =
  /** `*` with nothing before it: "*4", "(*3)" */
  | 'noTarget'
  /** `*` not followed by a number: "p*", "p*x" */
  | 'noCount'
  /** count is 0, or too many digits */
  | 'badCount'
  /** unmatched "(" or ")" */
  | 'paren'
  /** "()" */
  | 'emptyGroup'
  /** groups nested too deep */
  | 'depth'
  /** the result would be longer than the limit */
  | 'tooLong'

export interface RepeatError {
  code: RepeatErrorCode
  /** 1-based position in the original text */
  pos: number
}

export type RepeatResult = { ok: true; text: string; repeated: boolean } | { ok: false; error: RepeatError }

export interface RepeatOptions {
  /** Longest result in characters (default 1,000,000). */
  maxLength?: number
  /** Also skip "_" (default false). */
  skipUnderscore?: boolean
}

export const REPEAT_MAX_DEPTH = 8
export const REPEAT_MAX_COUNT = 9_999_999
export const REPEAT_DEFAULT_MAX = 1_000_000

type Node = { kind: 'ch'; ch: string; rep: number } | { kind: 'grp'; items: Node[]; rep: number; pos: number }

class Fail extends Error {
  constructor(readonly error: RepeatError) {
    super(error.code)
  }
}

/** True when the text uses the repeat syntax at all. */
export function hasRepeat(text: string): boolean {
  return text.includes('*') || text.includes('(') || text.includes(')')
}

interface Tok {
  ch: string
  pos: number
  /** whitespace (or a skipped _) came right before this character */
  gap: boolean
}

function tokens(text: string, skipUnderscore: boolean): Tok[] {
  const out: Tok[] = []
  let pos = 0
  let gap = false
  for (const ch of text) {
    pos += 1
    if (/\s/.test(ch) || (skipUnderscore && ch === '_')) {
      gap = true
      continue
    }
    out.push({ ch, pos, gap })
    gap = false
  }
  return out
}

function parse(toks: Tok[]): Node[] {
  let i = 0
  const parseSeq = (depth: number, top: boolean): Node[] => {
    const items: Node[] = []
    while (i < toks.length) {
      const tk = toks[i]!
      if (tk.ch === ')') {
        if (top) throw new Fail({ code: 'paren', pos: tk.pos })
        return items
      }
      let node: Node
      if (tk.ch === '*') throw new Fail({ code: 'noTarget', pos: tk.pos })
      if (tk.ch === '(') {
        if (depth >= REPEAT_MAX_DEPTH) throw new Fail({ code: 'depth', pos: tk.pos })
        i += 1
        const inner = parseSeq(depth + 1, false)
        if (i >= toks.length) throw new Fail({ code: 'paren', pos: tk.pos })
        i += 1 // ")"
        if (inner.length === 0) throw new Fail({ code: 'emptyGroup', pos: tk.pos })
        node = { kind: 'grp', items: inner, rep: 1, pos: tk.pos }
      } else {
        i += 1
        node = { kind: 'ch', ch: tk.ch, rep: 1 }
      }
      if (i < toks.length && toks[i]!.ch === '*') {
        const star = toks[i]!
        i += 1
        let digits = ''
        let last = star.pos
        // the first digit may follow a space ("0 * 3"); a space after that ends the count ("0*3 1" is three 0s then a 1)
        while (i < toks.length && toks[i]!.ch >= '0' && toks[i]!.ch <= '9' && (digits === '' || !toks[i]!.gap)) {
          digits += toks[i]!.ch
          last = toks[i]!.pos
          i += 1
        }
        if (digits === '') throw new Fail({ code: 'noCount', pos: star.pos })
        const n = Number(digits)
        if (n < 1 || n > REPEAT_MAX_COUNT) throw new Fail({ code: 'badCount', pos: last })
        node.rep = n
        // "p*2*3" is almost certainly a typo
        if (i < toks.length && toks[i]!.ch === '*') throw new Fail({ code: 'noTarget', pos: toks[i]!.pos })
      }
      items.push(node)
    }
    return items
  }
  const nodes = parseSeq(0, true)
  return nodes
}

function lengthOf(nodes: Node[], max: number, pos: number): number {
  let n = 0
  for (const node of nodes) {
    const one = node.kind === 'ch' ? 1 : lengthOf(node.items, max, node.pos)
    n += one * node.rep
    if (n > max) throw new Fail({ code: 'tooLong', pos })
  }
  return n
}

function emit(nodes: Node[]): string {
  let out = ''
  for (const node of nodes) {
    const one = node.kind === 'ch' ? node.ch : emit(node.items)
    out += node.rep === 1 ? one : one.repeat(node.rep)
  }
  return out
}

/** Expand `*N` and `(...)*N`. */
export function expandRepeats(text: string, opts: RepeatOptions = {}): RepeatResult {
  if (!hasRepeat(text)) return { ok: true, text, repeated: false }
  const max = opts.maxLength ?? REPEAT_DEFAULT_MAX
  try {
    const nodes = parse(tokens(text, opts.skipUnderscore === true))
    lengthOf(nodes, max, 1)
    return { ok: true, text: emit(nodes), repeated: true }
  } catch (e) {
    if (e instanceof Fail) return { ok: false, error: e.error }
    throw e
  }
}

/* ── data values ─────────────────────────────────────────────────────── */

export type RepeatDataResult = { ok: true; wave: string; data: string[]; repeated: boolean } | { ok: false; error: RepeatError } | { ok: false; dataMismatch: { given: number; written: number; expanded: number } }

/**
 * Expand a wave string together with its data list.
 * `isData` picks the characters that take one value from the list (the "=" of a bus).
 * The list may be written either way:
 *   - once per "=" as written ("(=..)*3" with ["A"]): every repetition shows the same values,
 *   - once per "=" after expanding ("(=..)*3" with ["A","B","C"]): each repetition takes the next values.
 * Anything else is a mismatch, so a typo is never silently padded.
 */
export function expandWaveData(wave: string, data: readonly string[], isData: (ch: string) => boolean, opts: RepeatOptions = {}): RepeatDataResult {
  if (!hasRepeat(wave)) return { ok: true, wave, data: data.slice(), repeated: false }
  const max = opts.maxLength ?? REPEAT_DEFAULT_MAX
  let nodes: Node[]
  try {
    nodes = parse(tokens(wave, opts.skipUnderscore === true))
    lengthOf(nodes, max, 1)
  } catch (e) {
    if (e instanceof Fail) return { ok: false, error: e.error }
    throw e
  }
  const countData = (ns: Node[], expanded: boolean): number => {
    let n = 0
    for (const node of ns) {
      const one = node.kind === 'ch' ? (isData(node.ch) ? 1 : 0) : countData(node.items, expanded)
      n += expanded ? one * node.rep : one
    }
    return n
  }
  const written = countData(nodes, false)
  const expandedCount = countData(nodes, true)
  const text = emit(nodes)
  if (data.length === expandedCount) return { ok: true, wave: text, data: data.slice(), repeated: true }
  if (data.length === written) {
    // each repetition re-reads the same values
    let cursor = 0
    const out: string[] = []
    const walk = (ns: Node[]) => {
      for (const node of ns) {
        if (node.kind === 'ch') {
          if (isData(node.ch)) {
            const v = data[cursor]!
            for (let k = 0; k < node.rep; k += 1) out.push(v)
            cursor += 1
          }
          continue
        }
        const start = cursor
        for (let k = 0; k < node.rep; k += 1) {
          cursor = start
          walk(node.items)
        }
      }
    }
    walk(nodes)
    return { ok: true, wave: text, data: out, repeated: true }
  }
  return { ok: false, dataMismatch: { given: data.length, written, expanded: expandedCount } }
}

/** Short English description of an error, for the MCP tools and tests. */
export function describeRepeatError(e: RepeatError): string {
  const at = `position ${e.pos}`
  switch (e.code) {
    case 'noTarget':
      return `${at}: "*" has nothing to repeat. Put it after a symbol or a group, like "p*4" or "(01)*8".`
    case 'noCount':
      return `${at}: "*" needs a count, like "0*100".`
    case 'badCount':
      return `${at}: the repeat count must be a whole number from 1 to ${REPEAT_MAX_COUNT}.`
    case 'paren':
      return `${at}: unmatched parenthesis.`
    case 'emptyGroup':
      return `${at}: empty group "()".`
    case 'depth':
      return `${at}: groups are nested more than ${REPEAT_MAX_DEPTH} deep.`
    case 'tooLong':
      return `the repeats expand to a wave that is too long.`
  }
}

/* ── compressing ─────────────────────────────────────────────────────── */

/**
 * The inverse of expandRepeats: write runs and short periodic stretches with `*N` ("p.........." → "p.*9",
 * "0101010101" → "(01)*5"). expandRepeats(compressRepeats(x)) is always x. Used where a long wave string
 * is shown to a person or a model (the source pane, describe_diagram), never for files.
 */
export function compressRepeats(text: string, maxPeriod = 8): string {
  const chars = [...text]
  const n = chars.length
  const out: string[] = []
  let i = 0
  while (i < n) {
    let bestGain = 1
    let bestP = 0
    let bestK = 0
    for (let p = 1; p <= maxPeriod && i + 2 * p <= n; p += 1) {
      let k = 1
      outer: while (i + (k + 1) * p <= n) {
        for (let j = 0; j < p; j += 1) if (chars[i + k * p + j] !== chars[i + j]) break outer
        k += 1
      }
      if (k < 2) continue
      const written = (p === 1 ? 1 : p + 2) + 1 + String(k).length
      const gain = k * p - written
      if (gain > bestGain) {
        bestGain = gain
        bestP = p
        bestK = k
      }
    }
    if (bestP === 0) {
      out.push(chars[i]!)
      i += 1
      continue
    }
    const unit = chars.slice(i, i + bestP).join('')
    i += bestP * bestK
    // a digit right after the count would read as part of it, so a space ends the count
    out.push(`${bestP === 1 ? unit : `(${unit})`}*${bestK}${i < n && chars[i]! >= '0' && chars[i]! <= '9' ? ' ' : ''}`)
  }
  return out.join('')
}
