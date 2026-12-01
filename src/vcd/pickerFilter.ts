/**
 * Filtering of the signal picker: the search text, the kind filter and "hide shown". Pure, so it is tested without
 * the dialog.
 *
 * The search is a list of words separated by spaces; every word must match the signal's full path (case does not
 * matter). A plain word matches anywhere in the path. A word with `*` (any text) or `?` (one character) is a glob,
 * matched anywhere in the path as well, so `u0.*en` finds `top.u0.cmd_en` and `psel*` finds `top.psel_0`.
 */

export type KindFilter = 'all' | 'bit' | 'bus'

/** Does a signal of this kind pass the filter? Reals and vectors are buses. */
export function kindPasses(kind: 'bit' | 'vec' | 'real', f: KindFilter): boolean {
  return f === 'all' || (f === 'bit' ? kind === 'bit' : kind !== 'bit')
}

function wordTest(word: string): (path: string) => boolean {
  if (!/[*?]/.test(word)) return (p) => p.includes(word)
  const src = word
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*+/g, '.*')
    .replace(/\?/g, '.')
  try {
    const re = new RegExp(src)
    return (p) => re.test(p)
  } catch {
    return (p) => p.includes(word)
  }
}

/** A test for a lower-cased path, or null when the text holds no words (everything matches). */
export function compileQuery(text: string): ((lowerPath: string) => boolean) | null {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return null
  const tests = words.map(wordTest)
  return (p) => {
    for (const t of tests) if (!t(p)) return false
    return true
  }
}

/** Compact change count for a row of the list: 980, 1.2k, 34k, 5.6M. */
export function compactCount(n: number): string {
  if (n < 1000) return String(n)
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  if (n < 1e6) return `${Math.round(n / 1000)}k`
  if (n < 1e7) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  return `${Math.round(n / 1e6)}M`
}
