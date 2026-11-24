import { describe, expect, it } from 'vitest'
import { createDoc } from '../../core/model'
import { type DiscardChoice, type DiscardIo, resolveDiscard } from './closeFlow'
import type { TabState } from './tabsState'

function tab(name: string): TabState {
  const doc = createDoc()
  return { id: name, doc, saved: doc, past: [], future: [], file: { path: null, name }, zoom: 48, scroll: { left: 0, top: 0 } }
}

function io(over: { one?: boolean; many?: DiscardChoice; save?: (t: TabState) => boolean }) {
  const log: string[] = []
  const api: DiscardIo = {
    nameOf: (t) => t.file.name,
    askOne: async (t) => (log.push(`one:${t.id}`), over.one ?? true),
    askMany: async (names) => (log.push(`many:${names.join(',')}`), over.many ?? 'cancel'),
    saveTab: async (t) => (log.push(`save:${t.id}`), over.save?.(t) ?? true),
  }
  return { api, log }
}

describe('resolveDiscard', () => {
  it('lets clean tabs through without asking', async () => {
    const { api, log } = io({})
    expect(await resolveDiscard([], api)).toBe(true)
    expect(log).toEqual([])
  })

  it('keeps the single-tab dialog for one dirty tab', async () => {
    const a = io({ one: true })
    expect(await resolveDiscard([tab('a')], a.api)).toBe(true)
    expect(a.log).toEqual(['one:a'])
    expect(await resolveDiscard([tab('a')], io({ one: false }).api)).toBe(false)
  })

  it('asks once for several dirty tabs, listing their names', async () => {
    const d = io({ many: 'discard' })
    expect(await resolveDiscard([tab('a'), tab('b'), tab('c')], d.api)).toBe(true)
    expect(d.log).toEqual(['many:a,b,c'])
  })

  it('cancel closes nothing and saves nothing', async () => {
    const c = io({ many: 'cancel' })
    expect(await resolveDiscard([tab('a'), tab('b')], c.api)).toBe(false)
    expect(c.log).toEqual(['many:a,b'])
  })

  it('save all saves in order and stops at the first cancelled save', async () => {
    const ok = io({ many: 'save' })
    expect(await resolveDiscard([tab('a'), tab('b')], ok.api)).toBe(true)
    expect(ok.log).toEqual(['many:a,b', 'save:a', 'save:b'])
    const stop = io({ many: 'save', save: (t) => t.id !== 'b' })
    expect(await resolveDiscard([tab('a'), tab('b'), tab('c')], stop.api)).toBe(false)
    expect(stop.log).toEqual(['many:a,b,c', 'save:a', 'save:b'])
  })
})
