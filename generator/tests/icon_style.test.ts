
import {describe, it, expect} from 'vitest'
import chroma from 'chroma-js'

import {split_pieces, style_icon, icon_palette} from '../src/icon_style.js'
import type {IconPalette} from '../src/icon_style.js'
import {find_preset_icon_svg, PRESET_ICON_SPLITS} from '../src/preset_icons_svg.js'
import {find_builtin_icon} from '../src/builtin_icons.js'
import {suggested_icons} from '../src/preset_icons.js'
import {slot_tones} from '../src/vector_backgrounds.js'

// A palette whose every colour is distinct, so each can be found in the output
const PALETTE:IconPalette = {
    pieces: ['#111111', '#222222', '#333333'], shadow: '#444444', disc: '#555555',
    ring: '#666666',
}

/** A curated icon's SVG */
function preset(id:string):string {
    const svg = id.startsWith('builtin:') ? find_builtin_icon(id.slice(8)) : find_preset_icon_svg(id)
    if (!svg)
        throw new Error(`No preset icon ${id}`)
    return svg
}

/** A one-path icon SVG from path data */
function icon(d:string):string {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="currentColor" d="${d}"/></svg>`
}

// A square, a hole in it, and a dot inside the hole
const SQUARE = 'M0 0H100V100H0Z'
const HOLE = 'M20 20V80H80V20Z'
const DOT = 'M40 40H60V60H40Z'


describe('split_pieces', () => {

    it('keeps a hole with the outline it is cut from', () => {
        const pieces = split_pieces(SQUARE + HOLE)
        expect(pieces).toHaveLength(1)
        expect(pieces[0]!.area).toBeCloseTo(100 * 100 - 60 * 60)
    })

    it('makes a shape inside a hole a piece of its own', () => {
        const pieces = split_pieces(SQUARE + HOLE + DOT)
        expect(pieces.map(piece => Math.round(piece.area))).toEqual([6400, 400])
    })

    it('follows relative commands, and a subpath that starts without a move', () => {
        // Two separate squares, the second drawn relative to where the first closed
        const pieces = split_pieces('M0 0h10v10h-10zm20 0h10v10h-10z')
        expect(pieces.map(piece => Math.round(piece.area))).toEqual([100, 100])
    })

    it('finds the separate parts of a curated icon', () => {
        // The sails and the hull of a sailboat; a dove is one shape
        expect(split_pieces(/\sd="([^"]+)"/.exec(preset('game-icons:sailboat'))![1]!).length)
            .toBeGreaterThanOrEqual(3)
        expect(split_pieces(/\sd="([^"]+)"/.exec(preset('game-icons:dove'))![1]!)).toHaveLength(1)
    })
})


describe('style_icon', () => {

    it('colours each piece of a multi-piece icon, with no shadow', () => {
        const svg = style_icon(icon(SQUARE + 'M200 0H300V100H200Z'), PALETTE, false)
        expect(svg).toContain('fill="#111111"')
        expect(svg).toContain('fill="#222222"')
        expect(svg).not.toContain('#444444')
        expect(svg).not.toContain('id="shadow"')
    })

    it('colours small separate parts rather than shadowing, but not mere specks', () => {
        // A part 4% of the icon's area gets its own colour; one under 1% leaves it shadowed
        const part = style_icon(icon(SQUARE + 'M200 0H220V20H200Z'), PALETTE, false)
        expect(part).toContain('fill="#222222"')
        expect(part).not.toContain('id="shadow"')
        const speck = style_icon(icon(SQUARE + 'M200 0H209V9H200Z'), PALETTE, false)
        expect(speck).toContain('id="shadow"')
    })

    it('draws a hand-split icon\'s pieces in their paths\' order, over the whole icon', () => {
        const split = `<svg viewBox="0 0 100 100"><path d="${HOLE}"/><path d="${SQUARE}"/></svg>`
        const svg = style_icon(icon(SQUARE), PALETTE, false, split)
        expect(svg).toContain(`fill="#111111" d="${HOLE}"`)
        expect(svg).toContain(`fill="#222222" d="${SQUARE}"`)
        // The whole icon in the first colour goes first, beneath the pieces
        expect(svg.indexOf(`fill="#111111" d="${SQUARE}"`))
            .toBeLessThan(svg.indexOf(`d="${HOLE}"`))
        expect(svg).not.toContain('id="shadow"')
    })

    it('shadows an icon that is only one piece, beneath it', () => {
        const svg = style_icon(icon(SQUARE + HOLE), PALETTE, false)
        expect(svg).toContain('fill="#444444"')
        // The shadow comes before the icon itself, so it's drawn under it, nudged down and right
        expect(svg.indexOf('xlink:href="#shadow"')).toBeLessThan(svg.indexOf('xlink:href="#top"'))
    })

    it('shadows an icon it cannot split, such as a stroked one', () => {
        const stroked = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" d="M2 2L22 22"/></svg>'
        const svg = style_icon(stroked, PALETTE, false)
        expect(svg).toContain('id="shadow"')
        expect(svg).toContain('stroke="#111111"')
    })

    it('carries fill attributes on the root onto the content', () => {
        const svg = style_icon(`<svg viewBox="0 0 100 100" fill="currentColor"><path d="${
            SQUARE}"/></svg>`, PALETTE, false)
        expect(svg).toContain('<g fill="#111111">')
    })

    it('draws an icon on a medallion as large as keeps it inside the face', () => {
        /** The size the icon's box is drawn at, from its placement */
        const drawn = (svg:string) => Number(/xlink:href="#top"[^>]*width="([\d.]+)"/.exec(svg)![1])
        // A square reaching its box's corners is shrunk until they clear the face's edge (47.75,
        // less 4 clearance); a diamond reaching only the middle of each edge isn't
        // (each in two pieces, so neither is shadowed and drawn slightly smaller for it)
        const square = drawn(style_icon(icon(SQUARE + HOLE + DOT), PALETTE, true))
        expect(square * Math.SQRT2 / 2).toBeCloseTo(43.75, 1)
        const diamond = drawn(style_icon(icon('M50 0L100 50L50 100L0 50Z'
            + 'M50 20L80 50L50 80L20 50Z' + DOT), PALETTE, true))
        expect(diamond).toBe(76)
    })

    it('sets the icon on a rimmed disc for a medallion', () => {
        const svg = style_icon(icon(SQUARE), PALETTE, true)
        expect(svg).toMatch(/<circle[^>]*fill="#666666"/)
        expect(svg).toMatch(/<circle[^>]*fill="#555555"/)
        // The disc is drawn before the icon
        expect(svg.indexOf('<circle')).toBeLessThan(svg.indexOf('xlink:href="#top"'))
    })

    it('styles every curated icon, leaving nothing in currentColor or see-through', () => {
        for (const id of suggested_icons) {
            for (const medallion of [false, true]) {
                const svg = style_icon(preset(id), PALETTE, medallion)
                expect(svg, id).not.toContain('currentColor')
                expect(svg, id).not.toMatch(/opacity|rgba|mask/)
            }
        }
    })
})


describe('hand-split icons', () => {

    /** The path data of each path in an SVG */
    const paths_of = (svg:string) => [...svg.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)]
        .map(match => match[1]!)

    /** The area path data fills, holes subtracted */
    const area_of = (d:string) => split_pieces(d).reduce((sum, piece) => sum + piece.area, 0)

    it('cut each icon into pieces that add up to it, with no overlaps or gaps', () => {
        expect(Object.keys(PRESET_ICON_SPLITS).length).toBeGreaterThan(0)
        for (const [id, split] of Object.entries(PRESET_ICON_SPLITS)) {
            const original = preset(id)
            expect(/viewBox="([^"]+)"/.exec(split)?.[1], id)
                .toBe(/viewBox="([^"]+)"/.exec(original)?.[1])
            expect(paths_of(split).length, id).toBeGreaterThanOrEqual(2)
            // Overlapping pieces would sum to more than the icon, missing parts to less. A piece
            // marked as filling a hole in the original adds to it on purpose, so it's left out
            const pieces = paths_of(split.replace(/<path\b[^>]*\sdata-fills-hole\b[^>]*>/g, ''))
            const whole = area_of(paths_of(original).join(' '))
            const sum = pieces.reduce((total, d) => total + area_of(d), 0)
            expect(Math.abs(sum - whole) / whole, id).toBeLessThan(0.005)
        }
    })
})


describe('icon_palette', () => {

    const BASE = '#6e79ac'
    const [c1, c1_dark, c1_light] = slot_tones(BASE)

    it('draws pieces in C1\'s tones, with a shadow in its dark tone, by default', () => {
        expect(icon_palette(BASE, null, false)).toMatchObject({
            pieces: [c1, c1_dark, c1_light], shadow: c1_dark})
    })

    it('draws pieces in the three hues, with the same dark shadow, with hues', () => {
        const hues = [BASE, '#be89b3', '#76538e']
        expect(icon_palette(BASE, hues, false)).toMatchObject({pieces: hues, shadow: c1_dark})
    })

    it('stamps the icon out of a C1 face in pale tints of C1 for a medallion', () => {
        const palette = icon_palette(BASE, null, true)
        expect(palette).toMatchObject({disc: c1, ring: c1_dark, shadow: c1_dark})
        // Each tint keeps C1's hue and is lighter than the face, the first the palest
        const [palest, pale] = palette.pieces.map(hex => chroma(hex))
        expect(Math.abs(palest!.get('hsl.h') - chroma(c1).get('hsl.h'))).toBeLessThan(3)
        expect(palest!.luminance()).toBeGreaterThan(pale!.luminance())
        expect(pale!.luminance()).toBeGreaterThan(chroma(c1).luminance())
    })

    it('draws light tones of C2 and C3 on a C1 face for a medallion with hues', () => {
        const hues = [BASE, '#be89b3', '#76538e']
        expect(icon_palette(BASE, hues, true).pieces)
            .toEqual([slot_tones(hues[1]!)[2], slot_tones(hues[2]!)[2]])
    })
})
