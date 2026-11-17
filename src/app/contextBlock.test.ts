import { describe, expect, it } from 'vitest'
import { installContextBlocker, isEditableTarget, shouldBlockContextMenu } from './contextBlock'

const el = (tagName: string, extra: Record<string, unknown> = {}) => ({ tagName, ...extra }) as unknown as EventTarget

describe('isEditableTarget', () => {
  it('accepts text inputs and textareas', () => {
    expect(isEditableTarget(el('INPUT', { type: 'text' }))).toBe(true)
    expect(isEditableTarget(el('INPUT'))).toBe(true)
    expect(isEditableTarget(el('INPUT', { type: 'number' }))).toBe(true)
    expect(isEditableTarget(el('TEXTAREA'))).toBe(true)
  })
  it('rejects inputs that are not text fields', () => {
    expect(isEditableTarget(el('INPUT', { type: 'checkbox' }))).toBe(false)
    expect(isEditableTarget(el('INPUT', { type: 'range' }))).toBe(false)
    expect(isEditableTarget(el('INPUT', { type: 'button' }))).toBe(false)
  })
  it('accepts contenteditable', () => {
    expect(isEditableTarget(el('DIV', { isContentEditable: true }))).toBe(true)
    expect(isEditableTarget(el('SPAN', { closest: () => ({}) }))).toBe(true)
  })
  it('rejects everything else', () => {
    expect(isEditableTarget(el('DIV', { closest: () => null }))).toBe(false)
    expect(isEditableTarget(el('svg'))).toBe(false)
    expect(isEditableTarget(null)).toBe(false)
  })
})

describe('installContextBlocker', () => {
  function fake() {
    let handler: ((e: Event) => void) | null = null
    let capture: unknown
    const doc = {
      addEventListener: (_t: string, h: (e: Event) => void, c?: unknown) => {
        handler = h
        capture = c
      },
      removeEventListener: () => {
        handler = null
      },
    }
    return {
      doc,
      fire: (target: EventTarget) => {
        let prevented = false
        handler?.({ target, preventDefault: () => (prevented = true) } as unknown as Event)
        return prevented
      },
      capture: () => capture,
      attached: () => handler !== null,
    }
  }
  it('prevents the native menu except on text fields, in the capture phase', () => {
    const f = fake()
    const off = installContextBlocker(f.doc as never)
    expect(f.capture()).toBe(true)
    expect(f.fire(el('DIV'))).toBe(true)
    expect(f.fire(el('BUTTON'))).toBe(true)
    expect(f.fire(el('INPUT', { type: 'text' }))).toBe(false)
    expect(f.fire(el('TEXTAREA'))).toBe(false)
    off()
    expect(f.attached()).toBe(false)
  })
  it('shouldBlockContextMenu mirrors the check', () => {
    expect(shouldBlockContextMenu({ target: el('DIV') })).toBe(true)
    expect(shouldBlockContextMenu({ target: el('INPUT') })).toBe(false)
  })
})
