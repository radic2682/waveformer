import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { layoutDoc } from '../core/geometry'
import { groupRows, setGroupCollapsed } from '../core/groups'
import { createDoc, setRowKind } from '../core/model'
import { GroupsBody, SCREEN_PAL } from './WaveLayers'

describe('GroupsBody', () => {
  it('shows the edges of a derived clock row on a collapsed group, with and without a draw window', () => {
    let doc = createDoc()
    const domain = doc.domains[0]!
    const id = domain.rows[0]!.id
    doc = setRowKind(doc, id, 'clock')
    const grouped = groupRows(doc, domain.id, 0, 0)
    doc = setGroupCollapsed(grouped.doc, grouped.groupId!, true)
    const layout = layoutDoc(doc, 40)
    const ticks = (win?: { x0: number; x1: number }) => /<path d="(M[^"]*)"/.exec(renderToStaticMarkup(createElement(GroupsBody, { layout, pal: SCREEN_PAL, win })))?.[1]
    expect(ticks()).toBeTruthy()
    expect(ticks({ x0: 0, x1: layout.width })).toBe(ticks())
  })
})
