// The borders' ids live in TS (borders.ts) and their drawing in Typst (borders.typ, bundled into
// BORDERS_TYPST), so these hold the two together and check the bundle is self-contained

import {describe, it, expect} from 'vitest'
import {BORDER_IDS, is_border_id, border_typst_call} from '../src/borders.js'
import {BORDERS_TYPST} from '../src/borders_typst.js'

// The keys of a Typst dictionary literal `#let <name> = (...)` in the bundle
function typst_dict_keys(name:string):string[] {
    const block = BORDERS_TYPST.match(new RegExp(`#let ${name} = \\(\\n([\\s\\S]*?)\\n\\)`))?.[1]
    return [...(block ?? '').matchAll(/^ {4}(\w+):/gm)].map(m => m[1])
}

describe('borders', () => {

    it('lists the same ids, in the same order, as the Typst module', () => {
        expect(typst_dict_keys('borders')).toEqual([...BORDER_IDS])
    })

    it('bundles a module that needs no other file', () => {
        expect(BORDERS_TYPST).not.toMatch(/#import|\bread\(/)
    })

    it('inlines every SVG artwork the borders draw', () => {
        const inlined = typst_dict_keys('border_svg_texts')
        const used = [...BORDERS_TYPST.matchAll(/(?:recoloured_svg|_border)\("(\w+)"/g)]
            .map(m => m[1])
        expect(used.length).toBeGreaterThan(0)
        for (const name of used)
            expect(inlined, name).toContain(name)
    })

    it('recognises border ids', () => {
        expect(is_border_id('deco')).toBe(true)
        expect(is_border_id('boxes')).toBe(false)
    })

    it('builds a call with the colour and scale', () => {
        expect(border_typst_call('vine', '#204080', 1.25))
            .toBe('border("vine", color: rgb("#204080"), scale: 1.25)')
        expect(border_typst_call('deco', '#000000')).toBe('border("deco", color: rgb("#000000"), scale: 1)')
    })
})


describe('border thumbnails', async () => {
    const {BORDER_THUMBNAILS} = await import('../src/border_thumbnails.js')

    it('has a PNG thumbnail for every border', () => {
        expect(Object.keys(BORDER_THUMBNAILS).sort()).toEqual([...BORDER_IDS].sort())
        for (const id of BORDER_IDS)
            expect(BORDER_THUMBNAILS[id], id).toMatch(/^data:image\/png;base64,/)
    })
})
