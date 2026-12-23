import { describe, expect, it } from 'vitest'
import { createDoc } from '../../core/model'
import { createDumpDoc } from '../../vcd/dumpDoc'
import type { TabState } from '../tabs/tabsState'
import { type AppApi, createAppHost } from './bridgeImpl'
import { createMcp } from './dispatch'
import { createFakeHost } from './fakeHost'

const dump = () => createDumpDoc({ name: 'dump.vcd', start: 0, end: 100, tick: 1e-9 })

/** One dump tab in front: `stored` is what the tab list holds, `live` what the screen shows. */
function app(stored = dump(), live = stored) {
  const tab: TabState = { id: 'v', kind: 'vcd', vcd: { name: 'dump.vcd', size: 1, path: null, session: null }, doc: stored, saved: stored, past: [], future: [], file: { path: null, name: 'dump.vcd' }, zoom: 48, scroll: { left: 0, top: 0 } }
  const api = {
    tabs: () => ({ tabs: [tab], activeId: 'v' }),
    history: () => ({ getState: () => ({ past: [], present: live, future: [] }) }),
    live: () => ({ saved: tab.saved, file: tab.file, zoom: 48 }),
    startOpen: () => false,
    vcdOpen: () => live.dump !== undefined,
  } as unknown as AppApi
  return createAppHost(() => api)
}

describe('the app host', () => {
  it('a tab just converted to a diagram is a document that can be edited', () => {
    const host = app(dump(), createDoc())
    expect(host.docs().map((d) => [d.id, d.viewMode])).toEqual([['v', false]])
    expect(host.dumpDocs()).toEqual([])
  })

  it('a dump tab is listed for pictures only', async () => {
    const host = app()
    expect(host.docs()).toEqual([])
    expect(host.dumpDocs().map((d) => [d.id, d.active, d.viewMode])).toEqual([['v', true, true]])
    const mcp = createMcp(host)
    const edit = await mcp.callTool('set_wave', { row: 'req', wave: '01', doc_id: 'v' })
    expect(edit.isError).toBe(true)
  })

  it('an edit waits until the person has closed their undo group', async () => {
    let group = 3
    let applied = false
    const doc = createDoc()
    const host = createAppHost(() => ({ history: () => ({ inGroup: () => (group -= 1) > 0 }) }) as unknown as AppApi)
    await expect(host.settle()).resolves.toBe(true)
    expect(group).toBeLessThanOrEqual(0)

    const fake = createFakeHost()
    fake.newDoc(doc)
    const apply = fake.applyDoc
    fake.applyDoc = (id, next) => ((applied = true), apply(id, next))
    fake.settle = async () => false
    const r = await createMcp(fake).callTool('set_wave', { row: 'sig0', wave: '1111' })
    expect(r.isError).toBe(true)
    expect(applied).toBe(false)
  })

  it('render and export reach the dump tab', async () => {
    const seen: string[] = []
    const host = app()
    host.settings = () => ({ edge_style: 'square' }) as ReturnType<typeof host.settings>
    host.buildExport = async (doc, _o, extra) => {
      seen.push(`${extra.docId}:${doc.dump ? 'dump' : 'diagram'}`)
      return { svg: '<svg/>', width: 1, height: 1 }
    }
    const mcp = createMcp(host)
    for (const args of [{}, { doc_id: 'v' }, { doc_id: 'dump.vcd', whole_file: true }]) {
      const r = await mcp.callTool('render_svg', args)
      expect(r.isError, JSON.stringify(r.content)).toBeFalsy()
    }
    expect(seen).toEqual(['v:dump', 'v:dump', 'v:dump'])
  })
})
