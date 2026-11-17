import { describe, expect, it } from 'vitest'
import { DOC_VERSION, coerceDoc, createDoc, deleteRow, insertRow, moveRow, setRange, type WaveDoc } from './model'
import {
  flattenDomain,
  groupRows,
  groupSpan,
  moveGroup,
  pruneGroups,
  renameGroup,
  repairGroups,
  setGroupCollapsed,
  ungroup,
  validateGroups,
} from './groups'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'
import { layoutDoc } from './geometry'

/** sig0..sig4 5 행짜리 문서 */
function base(): WaveDoc {
  return { ...createDoc(), cycles: 4 }
}
const ids = (d: WaveDoc) => d.domains[0]!.rows.map((r) => r.id)
const names = (d: WaveDoc) => d.domains[0]!.rows.map((r) => r.name)
const dom = (d: WaveDoc) => d.domains[0]!

describe('groupRows', () => {
  it('groups a contiguous range and keeps row order', () => {
    const d0 = base()
    const r = groupRows(d0, dom(d0).id, 1, 3, undefined, 'g1')
    expect(r.groupId).toBe('g1')
    expect(dom(r.doc).groups).toEqual([{ id: 'g1', name: '그룹1', collapsed: false, parent: null }])
    expect(dom(r.doc).rows.map((x) => x.group ?? null)).toEqual([null, 'g1', 'g1', 'g1', null])
    expect(names(r.doc)).toEqual(names(d0))
    expect(validateGroups(dom(r.doc))).toBe(true)
  })

  it('nests a group inside a group, up to two levels', () => {
    const d0 = base()
    const a = groupRows(d0, dom(d0).id, 0, 3, 'outer', 'o')
    const b = groupRows(a.doc, dom(d0).id, 1, 2, 'inner', 'i')
    expect(dom(b.doc).groups!.find((g) => g.id === 'i')!.parent).toBe('o')
    expect(dom(b.doc).rows.map((x) => x.group ?? null)).toEqual(['o', 'i', 'i', 'o', null])
    // 세 번째 단계는 막는다
    const c = groupRows(b.doc, dom(d0).id, 1, 1, 'deep', 'x')
    expect(c.groupId).toBe('')
    expect(c.doc).toBe(b.doc)
  })

  it('wraps an existing group when the range wholly contains it', () => {
    const d0 = base()
    const a = groupRows(d0, dom(d0).id, 1, 2, 'a', 'a')
    const b = groupRows(a.doc, dom(d0).id, 0, 3, 'b', 'b')
    expect(dom(b.doc).groups!.find((g) => g.id === 'a')!.parent).toBe('b')
    expect(validateGroups(dom(b.doc))).toBe(true)
  })

  it('widens a range that cuts through another group', () => {
    const d0 = base()
    const a = groupRows(d0, dom(d0).id, 1, 3, 'a', 'a')
    // 0..1 은 그룹 a 를 반쯤 걸친다. a 전체까지 넓힌다
    const b = groupRows(a.doc, dom(d0).id, 0, 1, 'b', 'b')
    expect(b.r0).toBe(0)
    expect(b.r1).toBe(3)
    expect(dom(b.doc).groups!.find((g) => g.id === 'a')!.parent).toBe('b')
  })

  it('names new groups uniquely', () => {
    const d0 = base()
    const a = groupRows(d0, dom(d0).id, 0, 0)
    const b = groupRows(a.doc, dom(d0).id, 2, 2)
    expect(dom(b.doc).groups!.map((g) => g.name)).toEqual(['그룹1', '그룹2'])
  })
})

describe('group edits', () => {
  it('ungroup hands rows and child groups to the parent', () => {
    const d0 = base()
    let d = groupRows(d0, dom(d0).id, 0, 3, 'o', 'o').doc
    d = groupRows(d, dom(d0).id, 1, 2, 'i', 'i').doc
    const u = ungroup(d, 'o')
    expect(dom(u).groups).toEqual([{ id: 'i', name: 'i', collapsed: false, parent: null }])
    expect(dom(u).rows.map((x) => x.group ?? null)).toEqual([null, 'i', 'i', null, null])
    const all = ungroup(u, 'i')
    expect(dom(all).groups).toBeUndefined()
    expect(dom(all).rows.every((r) => !r.group)).toBe(true)
  })

  it('rename and collapse', () => {
    const d0 = base()
    const d = groupRows(d0, dom(d0).id, 0, 1, 'a', 'a').doc
    expect(dom(renameGroup(d, 'a', '  버스  ')).groups![0]!.name).toBe('버스')
    expect(renameGroup(d, 'a', ' ')).toBe(d)
    expect(setGroupCollapsed(d, 'a', true).domains[0]!.groups![0]!.collapsed).toBe(true)
    expect(setGroupCollapsed(d, 'a', false)).toBe(d)
  })

  it('deleting the last row of a group removes the group', () => {
    const d0 = base()
    const d = groupRows(d0, dom(d0).id, 1, 1, 'a', 'a').doc
    const gone = deleteRow(d, ids(d)[1]!)
    expect(dom(gone).groups).toBeUndefined()
  })

  it('moveGroup moves the whole block and picks the neighbours group', () => {
    const d0 = base()
    const d = groupRows(d0, dom(d0).id, 0, 1, 'a', 'a').doc
    const m = moveGroup(d, 'a', 5)
    expect(names(m)).toEqual(['sig2', 'sig3', 'sig4', 'sig0', 'sig1'])
    expect(groupSpan(dom(m), 'a')).toEqual({ first: 3, last: 4 })
    // 자기 자리 안으로는 옮기지 않는다
    expect(moveGroup(d, 'a', 1)).toBe(d)
  })

  it('moveGroup between rows of another group nests it', () => {
    const d0 = base()
    let d = groupRows(d0, dom(d0).id, 0, 1, 'a', 'a').doc
    d = groupRows(d, dom(d0).id, 3, 4, 'b', 'b').doc
    const m2 = moveGroup(d, 'a', 4)
    expect(dom(m2).groups!.find((g) => g.id === 'a')!.parent).toBe('b')
    expect(validateGroups(dom(m2))).toBe(true)
  })

  it('moveRow keeps groups valid: out of a group, into a group', () => {
    const d0 = base()
    const d = groupRows(d0, dom(d0).id, 1, 3, 'a', 'a').doc
    const rid = ids(d)
    // sig2(그룹 가운데)를 맨 앞으로: 그룹 밖
    const out = moveRow(d, rid[2]!, 0)
    expect(dom(out).rows[0]!.group ?? null).toBeNull()
    expect(validateGroups(dom(out))).toBe(true)
    // sig4 를 그룹 가운데로: 그룹 안
    const into = moveRow(d, rid[4]!, 2)
    expect(dom(into).rows.find((r) => r.id === rid[4])!.group).toBe('a')
    expect(validateGroups(dom(into))).toBe(true)
    // 명시한 그룹이 우선
    const forced = moveRow(d, rid[4]!, 1, 'a')
    expect(dom(forced).rows.find((r) => r.id === rid[4])!.group).toBe('a')
    expect(validateGroups(dom(forced))).toBe(true)
  })

  it('insertRow joins the surrounding group', () => {
    const d0 = base()
    const d = groupRows(d0, dom(d0).id, 1, 3, 'a', 'a').doc
    const inside = insertRow(d, dom(d).id, 2).doc
    expect(dom(inside).rows[2]!.group).toBe('a')
    const edge = insertRow(d, dom(d).id, 1).doc
    expect(edge.domains[0]!.rows[1]!.group ?? null).toBeNull()
    const explicit = insertRow(d, dom(d).id, 1, 'bit', 'zz', 'a').doc
    expect(dom(explicit).rows[1]!.group).toBe('a')
  })
})

describe('flatten and layout', () => {
  it('orders group headers before their rows and marks hidden rows', () => {
    const d0 = base()
    let d = groupRows(d0, dom(d0).id, 0, 3, 'o', 'o').doc
    d = groupRows(d, dom(d0).id, 1, 2, 'i', 'i').doc
    const flat = flattenDomain(dom(d)).map((e) => (e.type === 'group' ? `G:${e.group.id}` : `R:${e.row.name}`))
    expect(flat).toEqual(['G:o', 'R:sig0', 'G:i', 'R:sig1', 'R:sig2', 'R:sig3', 'R:sig4'])
    const folded = setGroupCollapsed(d, 'i', true)
    const lay = layoutDoc(folded, 40)
    expect(Object.keys(lay.hidden).sort()).toEqual([ids(d)[1]!, ids(d)[2]!].sort())
    expect(lay.groups.map((g) => g.group.id)).toEqual(['o', 'i'])
    expect(lay.items.filter((i) => i.kind === 'row')).toHaveLength(3)
    const all = layoutDoc(setGroupCollapsed(folded, 'o', true), 40)
    expect(all.groups.map((g) => g.group.id)).toEqual(['o'])
    expect(Object.keys(all.hidden)).toHaveLength(4)
  })

  it('layout without groups has no group items', () => {
    const lay = layoutDoc(base(), 40)
    expect(lay.groups).toEqual([])
    expect(lay.items.filter((i) => i.kind === 'row')).toHaveLength(5)
  })
})

describe('repair and load', () => {
  it('drops dangling and non-contiguous groups', () => {
    const d0 = base()
    const rows = dom(d0).rows.map((r, i) => (i === 0 || i === 2 ? { ...r, group: 'a' } : i === 3 ? { ...r, group: 'ghost' } : r))
    const broken = { ...dom(d0), rows, groups: [{ id: 'a', name: 'a', collapsed: false, parent: null }] }
    expect(validateGroups(broken)).toBe(false)
    const fixed = repairGroups(broken)
    expect(validateGroups(fixed)).toBe(true)
    expect(fixed.groups).toBeUndefined()
  })

  it('pruneGroups returns the same object when nothing changes', () => {
    const d0 = base()
    const d = groupRows(d0, dom(d0).id, 0, 1, 'a', 'a').doc
    expect(pruneGroups(dom(d))).toBe(dom(d))
  })

  it('old (v2) files load without groups', () => {
    const old = JSON.parse(JSON.stringify(base()))
    old.version = 2
    const back = coerceDoc(old)!
    expect(back.domains[0]!.groups).toBeUndefined()
    expect(back.dims).toBeUndefined()
    expect(back.version).toBe(DOC_VERSION)
  })
})

describe('WaveJSON groups', () => {
  type G = [string, ...unknown[]]
  function grouped() {
    let d = setRange(base(), dom(base()).rows[0]!.id, 0, 4, '1')
    d = groupRows(d, dom(d).id, 1, 3, 'bus', 'a').doc
    d = groupRows(d, dom(d).id, 2, 3, 'inner', 'b').doc
    return d
  }

  it('exports groups as nested WaveDrom arrays', () => {
    const json = toWaveJson(grouped())
    const domain = json.signal[0] as unknown as G
    expect(domain[0]).toBe('clk')
    expect((domain[2] as { name: string }).name).toBe('sig0')
    const g = domain[3] as G
    expect(g[0]).toBe('bus')
    expect((g[1] as { name: string }).name).toBe('sig1')
    const inner = g[2] as G
    expect(inner[0]).toBe('inner')
    expect(inner.slice(1).map((x) => (x as { name: string }).name)).toEqual(['sig2', 'sig3'])
    expect((domain[4] as { name: string }).name).toBe('sig4')
  })

  it('round-trips losslessly, including collapsed state', () => {
    const d = setGroupCollapsed(grouped(), 'a', true)
    const back = parseWaveFile(serializeDoc(d))
    expect(dom(back).groups).toEqual(dom(d).groups)
    expect(dom(back).rows.map((r) => r.group ?? null)).toEqual(dom(d).rows.map((r) => r.group ?? null))
    expect(back.domains[0]!.rows.map((r) => r.id)).toEqual(ids(d))
  })

  it('imports nested WaveDrom arrays as groups', () => {
    const doc = parseWaveFile(`{signal: [
      {name: 'clk', wave: 'p....'},
      ['Bus', {name: 'a', wave: '01..0'}, ['Lane', {name: 'b', wave: '0.1..'}, {name: 'c', wave: '1.0..'}]],
      {name: 'd', wave: '0.1..'},
    ]}`)
    expect(doc.domains).toHaveLength(1)
    const d = dom(doc)
    expect(d.rows.map((r) => r.name)).toEqual(['a', 'b', 'c', 'd'])
    const nameOf = (id: string | null | undefined) => (id ? d.groups!.find((g) => g.id === id)!.name : null)
    expect(d.groups!.map((g) => [g.name, nameOf(g.parent)])).toEqual([
      ['Bus', null],
      ['Lane', 'Bus'],
    ])
    expect(d.rows.map((r) => nameOf(r.group))).toEqual(['Bus', 'Lane', 'Lane', null])
    expect(validateGroups(d)).toBe(true)
  })

  it('a clockless array next to loose signals is a group, not a domain', () => {
    const doc = parseWaveFile(`{signal: [{name: 'x', wave: '0101'}, ['G', {name: 'y', wave: '1010'}]]}`)
    expect(doc.domains).toHaveLength(1)
    expect(dom(doc).groups![0]!.name).toBe('G')
  })

  it('arrays that hold their own clock still become domains', () => {
    const doc = parseWaveFile(
      `{signal: [['A', {name: 'c1', wave: 'p..'}, {name: 'x', wave: '010'}], ['B', {name: 'c2', wave: 'p..'}, {name: 'y', wave: '010'}]]}`,
    )
    expect(doc.domains.map((d) => d.name)).toEqual(['A', 'B'])
  })

  it('beyond two levels flattens into the inner group', () => {
    const doc = parseWaveFile(`{signal: [{name: 'clk', wave: 'p..'}, ['A', ['B', ['C', {name: 'z', wave: '010'}]]]]}`)
    expect(validateGroups(dom(doc))).toBe(true)
    expect(dom(doc).groups).toHaveLength(2)
  })

  it('edited-outside files keep collapsed state by group name', () => {
    const d = setGroupCollapsed(grouped(), 'a', true)
    const text = serializeDoc(d).replace('"wave":"1111"', '"wave":"1011"')
    const back = parseWaveFile(text)
    expect(dom(back).groups!.find((g) => g.name === 'bus')!.collapsed).toBe(true)
  })
})
