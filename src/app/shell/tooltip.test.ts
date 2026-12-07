import { describe, expect, it } from 'vitest'
import { splitTip } from './TooltipLayer'

describe('splitTip', () => {
  it('turns a trailing shortcut into keys', () => {
    expect(splitTip('새로 만들기 (Ctrl+N)')).toEqual({ text: '새로 만들기', kbd: 'Ctrl+N' })
    expect(splitTip('Zoom in (Ctrl+=)')).toEqual({ text: 'Zoom in', kbd: 'Ctrl+=' })
    expect(splitTip('Shift left (Alt+Shift+←)')).toEqual({ text: 'Shift left', kbd: 'Alt+Shift+←' })
    expect(splitTip('Shortcuts (?)')).toEqual({ text: 'Shortcuts', kbd: '?' })
  })
  it('leaves other parentheses in the text', () => {
    expect(splitTip('Edit clock period (ns)')).toEqual({ text: 'Edit clock period (ns)' })
    expect(splitTip('Just text')).toEqual({ text: 'Just text' })
  })
})
