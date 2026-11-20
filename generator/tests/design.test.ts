
import {describe, it, expect} from 'vitest'
import chroma from 'chroma-js'

import {resolve_colors, resolve_font_configs, resolve_font_families, generate_palette,
    tinted_contrast_text, pick_vivid_tint, synthesize_fill, blend_regions, region_hex,
    all_image_regions, darken_hsl, mix_hsl, avoid_olive, auto_pattern_color, VECTOR_BG_AUTO_COLOR,
    edge_band_colors} from '../src/design.js'
import {edge_mirrored} from '../src/data_file.js'
import type {RegionStats, ImageRegions, PaletteScheme} from '../src/design.js'
import {make_schema} from './helpers.js'

const WHITE = 'hsl(0deg, 0%, 100%)'
const NEAR_BLACK = 'hsl(0deg, 0%, 10%)'

/** A sampled image region — saturation/lightness are 0-1 fractions, as chroma uses */
function region(hue:number, saturation:number, lightness:number, spread = 0):RegionStats {
    return {hue, saturation, lightness, lightness_spread: spread}
}

/** An ImageRegions where every slot samples the same color */
function uniform_regions(r:RegionStats):ImageRegions {
    return {front_top: r, front_bottom: r, front_top_full: r, front_bottom_full: r,
        back: r, spine: r}
}

/** WCAG contrast ratio, for asserting a derived text color is actually readable */
function contrast(a:string, b:string):number {
    const [la, lb] = [chroma(a).luminance(), chroma(b).luminance()].sort((x, y) => y - x)
    return (la + 0.05) / (lb + 0.05)
}

/** The lightness of a color as a 0-1 fraction */
function lightness(color:string):number {
    return chroma(color).hsl()[2] || 0
}

/** A color's OKLCH hue in degrees */
function oklch_hue(color:string):number {
    return chroma(color).oklch()[2]
}

/** Whether an OKLCH hue is one that reads as olive or khaki when not light (see avoid_olive),
 *  with a degree's slack at each edge, since a gradient end stopped at an edge comes back through
 *  rounded hsl() text */
function in_olive_hues(hue:number):boolean {
    return hue > 76 && hue < 134
}


describe('resolve_colors without an image', () => {

    it('falls back to a white cover when nothing is chosen', () => {
        expect(resolve_colors(make_schema()).front_background).toBe(WHITE)
    })

    it('auto-contrasts every text field against the background', () => {
        const dark = resolve_colors(make_schema({bg_color: 'hsl(240deg, 30%, 12%)'}))
        expect(dark.front_title1).toBe(WHITE)
        expect(dark.front_subtitle).toBe(WHITE)
        expect(dark.front_author).toBe(WHITE)
        const light = resolve_colors(make_schema({bg_color: 'hsl(40deg, 30%, 92%)'}))
        expect(light.front_title1).toBe(NEAR_BLACK)
        expect(light.front_author).toBe(NEAR_BLACK)
    })

    it('takes white on a mid-gray background, where near-black reads worse', () => {
        // The choice is made against the near-black actually emitted, not against pure black —
        // in this band (background luminance ~0.18-0.20) those disagree, and comparing against
        // black picked the weaker option: 3.94:1 where white gives 4.42:1
        const colors = resolve_colors(make_schema({bg_color: 'hsl(0deg, 0%, 47%)'}))
        expect(colors.front_title1).toBe(WHITE)
        expect(contrast(colors.front_title1, 'hsl(0, 0%, 47%)')).toBeGreaterThan(
            contrast(NEAR_BLACK, 'hsl(0, 0%, 47%)'))
    })

    it('lets an explicit color win over the derived one', () => {
        const colors = resolve_colors(make_schema({
            bg_color: 'hsl(240deg, 30%, 12%)', title1_color: 'hsl(120deg, 50%, 40%)'}))
        expect(colors.front_title1).toBe('hsl(120deg, 50%, 40%)')
        // The other fields still derive independently
        expect(colors.front_subtitle).toBe(WHITE)
    })

    it('falls titles 2 and 3 back to title 1, including an explicit override', () => {
        const derived = resolve_colors(make_schema({bg_color: 'hsl(240deg, 30%, 12%)'}))
        expect(derived.front_title2).toBe(derived.front_title1)
        expect(derived.front_title3).toBe(derived.front_title1)
        const override = resolve_colors(make_schema({title1_color: 'hsl(10deg, 50%, 40%)'}))
        expect(override.front_title2).toBe('hsl(10deg, 50%, 40%)')
    })

    it('makes the gradient start darker and cooler, and its end lighter and warmer', () => {
        const base = 'hsl(200deg, 50%, 50%)'
        const colors = resolve_colors(make_schema({bg_color: base}))
        // Perceived (OKLCH) lightness, since HSL calls a saturated cyan darker than a dull blue
        const [base_l, , base_h] = chroma(base).oklch()
        const [start_l, , start_h] = chroma(colors.front_gradient_start).oklch()
        const [end_l, , end_h] = chroma(colors.front_gradient_end).oklch()
        expect(start_l).toBeLessThan(base_l)
        expect(end_l).toBeGreaterThan(base_l)
        // A blue base turns toward violet at the dark end and away from it at the light end
        expect(start_h).toBeGreaterThan(base_h)
        expect(end_h).toBeLessThan(base_h)
    })

    it('gives pale and deep backgrounds a visible gradient, bigger on the pale one', () => {
        // A pale tint once got stops within a shade of the base, so the gradient vanished
        const step = (bg:string) => {
            const colors = resolve_colors(make_schema({bg_color: bg, bg_color_gradient: true}))
            return Math.min(...[colors.front_gradient_start, colors.front_gradient_end]
                .map(end => chroma.deltaE(bg, end)))
        }
        const pale = step('hsl(11deg, 61%, 89%)')
        const deep = step('hsl(221deg, 44%, 22%)')
        expect(pale).toBeGreaterThan(8)
        expect(deep).toBeGreaterThan(5)
        expect(pale).toBeGreaterThan(deep)
    })

    it('keeps a greyish background\'s gradient near its own hue', () => {
        // Taking a fixed amount off a low saturation once flipped it negative, turning a sage
        // green's stops pink and purple
        const colors = resolve_colors(make_schema({bg_color: 'hsl(103deg, 17%, 56%)'}))
        for (const end of [colors.front_gradient_start, colors.front_gradient_end]) {
            const hue = chroma(end).hsl()[0]
            expect(Math.min(Math.abs(hue - 103), 360 - Math.abs(hue - 103))).toBeLessThan(90)
        }
    })

    it('never turns a green or teal gradient toward olive, and darkens yellow toward amber', () => {
        // Their light ends once turned toward the warm target through khaki. A green's light end
        // is now a pale lime on purpose, which only reads as olive if it isn't light
        for (const bg of ['#c8e6c9', '#b2dfdb', '#bbdefb']) {
            const colors = resolve_colors(make_schema({bg_color: bg, bg_color_gradient: true}))
            for (const end of [colors.front_gradient_start, colors.front_gradient_end]) {
                if (chroma(end).oklch()[0] < 0.9) {
                    expect(oklch_hue(end), `${bg} ${end}`).not.toSatisfy(in_olive_hues)
                }
            }
        }
        // A yellow's dark end once turned cool, through olive
        const yellow = resolve_colors(make_schema({bg_color: '#fff9c4', bg_color_gradient: true}))
        expect(oklch_hue(yellow.front_gradient_start)).toBeLessThan(oklch_hue('#fff9c4'))
    })

    it('spreads a green or teal gradient a little wider: a bluer dark end, a pale lime light end', () => {
        // Green ends once stayed green, so the gradient looked flat
        for (const bg of ['#c8e6c9', '#b2dfdb']) {
            const colors = resolve_colors(make_schema({bg_color: bg, bg_color_gradient: true}))
            expect(oklch_hue(colors.front_gradient_start), bg)
                .toBeGreaterThan(oklch_hue(bg) + 50)
            expect(oklch_hue(colors.front_gradient_end), bg).toBeLessThan(135)
            expect(chroma(colors.front_gradient_end).oklch()[0], bg).toBeGreaterThan(0.9)
        }
    })

    it('keeps a neutral background\'s gradient neutral', () => {
        for (const bg of ['hsl(0deg, 0%, 50%)', 'hsl(0deg, 0%, 12%)']) {
            const colors = resolve_colors(make_schema({bg_color: bg}))
            expect(chroma(colors.front_gradient_start).hsl()[1] || 0).toBeLessThan(0.02)
            expect(chroma(colors.front_gradient_end).hsl()[1] || 0).toBeLessThan(0.02)
            expect(colors.front_gradient_start).not.toBe(colors.front_gradient_end)
        }
    })

    it('leaves an auto blurb background transparent on a flat colour or vector background', () => {
        for (const schema of [{bg_color: 'hsl(240deg, 30%, 12%)'}, {bg_vector_id: 'bethlehem-star'}]) {
            const colors = resolve_colors(make_schema(schema))
            expect(colors.blurb_background, JSON.stringify(schema)).toBeNull()
            expect(colors.blurb, JSON.stringify(schema)).toBe(colors.front_title1)
        }
    })

    it('treats a null blurb background as transparent and contrasts its text on the cover', () => {
        const colors = resolve_colors(make_schema({
            bg_color: 'hsl(240deg, 30%, 12%)', blurb_bg_color: null}))
        expect(colors.blurb_background).toBeNull()
        expect(colors.blurb).toBe(WHITE)
    })

    it('contrasts blurb text against an explicit blurb background, not the cover', () => {
        const colors = resolve_colors(make_schema({
            bg_color: 'hsl(240deg, 30%, 12%)', blurb_bg_color: 'hsl(0deg, 0%, 96%)'}))
        expect(colors.blurb).toBe(NEAR_BLACK)
    })

    it('mirrors spine_color into the spine background, and null means unpainted', () => {
        expect(resolve_colors(make_schema({spine_color: 'hsl(0deg, 50%, 50%)'})).spine_background)
            .toBe('hsl(0deg, 50%, 50%)')
        expect(resolve_colors(make_schema({spine_color: null})).spine_background).toBeNull()
        expect(resolve_colors(make_schema()).spine_background).toBeNull()
    })

    it('uses a neutral tan for a vector background, which has no pixels to sample', () => {
        const colors = resolve_colors(make_schema({bg_vector_id: 'big-leaf-cluster'}))
        // Compared channel-wise: the resolved value round-trips through a rounded hsl() string
        const [r, g, b] = chroma(colors.front_background).rgb()
        const [tan_r, tan_g, tan_b] = chroma(VECTOR_BG_AUTO_COLOR).rgb()
        expect(r).toBeCloseTo(tan_r, -0.5)
        expect(g).toBeCloseTo(tan_g, -0.5)
        expect(b).toBeCloseTo(tan_b, -0.5)
    })

    it('lets an explicit bg_color beat the vector fallback', () => {
        const colors = resolve_colors(make_schema({
            bg_vector_id: 'big-leaf-cluster', bg_color: 'hsl(0deg, 0%, 0%)'}))
        expect(colors.front_background).toBe('hsl(0deg, 0%, 0%)')
    })
})


describe('resolve_colors with an image', () => {

    it('derives the cover background from the sampled regions', () => {
        const regions = uniform_regions(region(200, 0.5, 0.6))
        const colors = resolve_colors(make_schema(), regions)
        expect(colors.front_background).not.toBe(WHITE)
        expect(chroma(colors.front_background).hsl()[0]).toBeCloseTo(200, 0)
    })

    it('keeps front text readable against the region it actually sits on', () => {
        const regions = uniform_regions(region(30, 0.4, 0.75))
        const colors = resolve_colors(make_schema({bg_image_coverage: 'front'}), regions)
        // Top-positioned title sits on the sampled front_top region
        expect(contrast(colors.front_title1, region_hex(regions.front_top))).toBeGreaterThan(4.5)
    })

    it('reads the back and spine off the image only under full-wrap coverage', () => {
        const dark_back = region(0, 0, 0.05)
        const regions:ImageRegions = {...uniform_regions(region(0, 0, 0.95)),
            back: dark_back, spine: dark_back}
        const wrapped = resolve_colors(
            make_schema({bg_image_coverage: 'full', bg_color: 'hsl(0deg, 0%, 100%)'}), regions)
        expect(wrapped.blurb).toBe(WHITE)
        expect(wrapped.spine_title).toBe(WHITE)
        // The same dark back/spine regions are invisible when the image is front-only
        const front_only = resolve_colors(
            make_schema({bg_image_coverage: 'front', bg_color: 'hsl(0deg, 0%, 100%)'}), regions)
        expect(front_only.blurb).toBe(NEAR_BLACK)
        expect(front_only.spine_title).toBe(NEAR_BLACK)
    })

    it('gives an auto blurb a container only when the photo wraps behind the back', () => {
        const regions = uniform_regions(region(200, 0.5, 0.3))
        const wrapped = resolve_colors(make_schema({bg_image_coverage: 'full'}), regions)
        // Banded dark from the back region's colour, keeping its hue
        const [h, , l] = chroma(wrapped.blurb_background ?? '').hsl()
        // Both go via hex and hsl rounding, so they're not exact
        expect(Math.abs(h - 200)).toBeLessThan(2)
        expect(l).toBeLessThan(0.26)
        for (const coverage of ['front', 'front_partial', 'feature', 'painted', 'torn'] as const)
            expect(resolve_colors(make_schema({bg_image_coverage: coverage}), regions)
                .blurb_background, coverage).toBeNull()
        // Without sampled back/spine regions there's no evidence the photo reaches the back
        expect(resolve_colors(make_schema({bg_image_coverage: 'full'}),
            {...regions, back: null, spine: null}).blurb_background).toBeNull()
    })

    it('keeps an explicit blurb background or transparency over a full-wrap photo', () => {
        const regions = uniform_regions(region(200, 0.5, 0.3))
        expect(resolve_colors(make_schema({bg_image_coverage: 'full', blurb_bg_color: null}),
            regions).blurb_background).toBeNull()
        expect(resolve_colors(make_schema(
            {bg_image_coverage: 'full', blurb_bg_color: 'hsl(0deg, 0%, 96%)'}), regions)
            .blurb_background).toBe('hsl(0deg, 0%, 96%)')
    })

    it('ignores the image for inset coverages, where text sits on the flat background', () => {
        // A dark image inset into a white cover — front text must stay dark, not flip to white
        const regions = uniform_regions(region(0, 0, 0.03))
        for (const coverage of ['painted', 'feature'] as const) {
            const colors = resolve_colors(make_schema(
                {bg_image_coverage: coverage, bg_color: 'hsl(0deg, 0%, 100%)'}), regions)
            expect(colors.front_title1, coverage).toBe(NEAR_BLACK)
        }
    })

    it('treats only the top of a front_partial cover as flat background', () => {
        const regions = uniform_regions(region(0, 0, 0.03))
        const schema = {bg_image_coverage: 'front_partial' as const, bg_color: 'hsl(0deg, 0%, 100%)'}
        expect(resolve_colors(make_schema({...schema, title_position: 'top'}), regions).front_title1)
            .toBe(NEAR_BLACK)
        // Bottom-positioned text sits on the image itself, which is nearly black
        expect(resolve_colors(make_schema({...schema, author_position: 'bottom'}), regions)
            .front_author).toBe(WHITE)
    })

    it('makes auto front text plain white or near-black with auto_text_tint off', () => {
        // Saturated regions, where the tint would otherwise be a vivid hue
        for (const [backdrop, expected] of [[region(220, 0.8, 0.2), WHITE],
            [region(40, 0.8, 0.8), NEAR_BLACK]] as const) {
            const colors = resolve_colors(make_schema(
                {bg_image_coverage: 'front', auto_text_tint: false}), uniform_regions(backdrop))
            expect(colors.front_title1).toBe(expected)
            expect(colors.front_subtitle).toBe(expected)
            expect(colors.front_author).toBe(expected)
        }
        // A tint is still the default
        const tinted = resolve_colors(make_schema({bg_image_coverage: 'front'}),
            uniform_regions(region(220, 0.8, 0.2)))
        expect([WHITE, NEAR_BLACK]).not.toContain(tinted.front_title1)
    })

    it('contrasts plain text with the band above a front_partial picture', () => {
        // A dark picture under a white band: the top title sits on the band, so it's dark
        const colors = resolve_colors(make_schema({bg_image_coverage: 'front_partial',
            bg_color: 'hsl(0deg, 0%, 100%)', auto_text_tint: false}), uniform_regions(region(0, 0, 0.05)))
        expect(colors.front_title1).toBe(NEAR_BLACK)
    })

    it('still honours explicit colors when an image is present', () => {
        const colors = resolve_colors(
            make_schema({title1_color: 'hsl(300deg, 50%, 50%)'}), uniform_regions(region(0, 0, 0.5)))
        expect(colors.front_title1).toBe('hsl(300deg, 50%, 50%)')
    })

    it('treats a null image_regions exactly like no image at all', () => {
        expect(resolve_colors(make_schema(), null).front_background).toBe(WHITE)
    })
})


describe('pick_vivid_tint', () => {

    it('goes straight to white or near-black against a near-black or near-white backdrop', () => {
        // A hue search against so stark a backdrop returns washed mid-tones — see the gray note
        const candidates = [region(30, 0.6, 0.5), region(200, 0.5, 0.4)]
        expect(pick_vivid_tint(candidates, region(0, 0, 0.02))).toBe(chroma.hsl(0, 0, 1).hex())
        expect(pick_vivid_tint(candidates, region(0, 0, 0.98))).toBe(chroma.hsl(0, 0, 0.1).hex())
    })

    it('never returns a washed mid-gray — a neutral result goes to an extreme', () => {
        // Auto text landing on gray reads as a bug, so the grayscale fallback skips
        // tinted_contrast_text (which would plateau at mid-gray) and takes black or white
        const gray_backdrop = region(0, 0, 0.5)
        const picked = pick_vivid_tint([region(0, 0, 0.5)], gray_backdrop)
        expect(chroma(picked).hsl()[1]).toBe(0)
        expect([lightness(picked) < 0.15, lightness(picked) > 0.85]).toContain(true)
    })

    it('meets the requested contrast against the backdrop', () => {
        const backdrop = region(210, 0.3, 0.7)
        const picked = pick_vivid_tint([region(210, 0.3, 0.7), region(20, 0.8, 0.3)], backdrop, 6)
        expect(contrast(picked, region_hex(backdrop))).toBeGreaterThanOrEqual(5.9)
    })

    it('borrows a hue from another region when its own is washed out', () => {
        // A pale sky backdrop with a saturated sea elsewhere in the same photo
        const sky = region(200, 0.08, 0.8)
        const sea = region(220, 0.7, 0.3)
        const picked = pick_vivid_tint([sky, sea], sky)
        expect(chroma(picked).hsl()[1]).toBeGreaterThan(0.1)
    })

    it('penalises a warm hue forced dark, which reads as muddy brown', () => {
        // A light amber backdrop would push its own hue dark; a cleaner option should win
        const amber = region(40, 0.5, 0.75)
        const cool = region(220, 0.6, 0.45)
        const picked = pick_vivid_tint([amber, cool], amber)
        const hue = chroma(picked).hsl()[0] || 0
        expect(hue < 20 || hue > 75 || chroma(picked).hsl()[1] === 0).toBe(true)
    })
})


describe('tinted_contrast_text', () => {

    it('keeps the requested hue while clearing the contrast target', () => {
        const color = tinted_contrast_text(200, 0.6, '#ffffff', 4.5)
        expect(chroma(color).hsl()[0]).toBeCloseTo(200, 0)
        expect(contrast(color, '#ffffff')).toBeGreaterThanOrEqual(4.4)
    })

    it('stays as close to mid-lightness as the target allows', () => {
        // An easy target off a white background needs only a moderate darkening
        const easy = tinted_contrast_text(200, 0.6, '#ffffff', 3)
        const hard = tinted_contrast_text(200, 0.6, '#ffffff', 10)
        expect(lightness(easy)).toBeGreaterThan(lightness(hard))
    })

    it('returns the closest extreme when the target is unreachable', () => {
        // No color clears 15:1 against a mid-gray, so it falls back to the better extreme
        const color = tinted_contrast_text(200, 0.6, '#767676', 15)
        expect([lightness(color) <= 0.02, lightness(color) >= 0.98]).toContain(true)
    })

    it('keeps mid lightness when it already clears the target', () => {
        expect(lightness(tinted_contrast_text(200, 0.6, '#ffffff', 1.5))).toBeCloseTo(0.5, 2)
    })
})


describe('synthesize_fill', () => {

    it('falls back to white with no candidates', () => {
        expect(synthesize_fill([])).toBe('#ffffff')
    })

    it('takes its hue from the most saturated candidate', () => {
        const fill = synthesize_fill([region(0, 0.05, 0.5), region(280, 0.6, 0.5)])
        expect(chroma(fill).hsl()[0]).toBeCloseTo(280, 0)
    })

    it('bands a light source light and a dark source dark', () => {
        expect(lightness(synthesize_fill([region(200, 0.5, 0.8)]))).toBeGreaterThan(0.7)
        expect(lightness(synthesize_fill([region(200, 0.5, 0.2)]))).toBeLessThan(0.35)
    })

    it('honours an explicit target lightness for punchier accents', () => {
        expect(lightness(synthesize_fill([region(200, 0.5, 0.8)], 0.45))).toBeCloseTo(0.45, 2)
    })

    it('goes to true black for a near-black achromatic source', () => {
        // A dark band would show as washed gray, and there is no real hue to preserve
        expect(synthesize_fill([region(0, 0.01, 0.04)])).toBe('#000000')
    })

    it('goes to true black for a dark, vividly warm source that would read as brown', () => {
        expect(synthesize_fill([region(25, 0.8, 0.1)])).toBe('#000000')
    })

    it('leaves a dark but cool source as a rich color, not black', () => {
        expect(synthesize_fill([region(220, 0.8, 0.1)])).not.toBe('#000000')
    })

    it('never invents a hue for a black and white photo', () => {
        expect(chroma(synthesize_fill([region(0, 0.01, 0.6)])).hsl()[1]).toBe(0)
    })

    it('keeps the accent path out of the black shortcut', () => {
        // The shortcut is for general fills only — an accent asks for a specific lightness
        expect(synthesize_fill([region(25, 0.8, 0.1)], 0.45)).not.toBe('#000000')
    })
})


describe('blend_regions', () => {

    it('averages saturation and lightness', () => {
        const blended = blend_regions(region(0, 0.2, 0.2), region(0, 0.6, 0.8))
        expect(blended.saturation).toBeCloseTo(0.4, 6)
        expect(blended.lightness).toBeCloseTo(0.5, 6)
    })

    it('biases the blended hue toward the more colorful region', () => {
        const blended = blend_regions(region(0, 0.1, 0.5), region(60, 0.9, 0.5))
        expect(blended.hue).toBeGreaterThan(45)
    })

    it('takes the short way around the hue wheel', () => {
        const blended = blend_regions(region(350, 0.5, 0.5), region(10, 0.5, 0.5))
        expect(blended.hue % 360).toBeCloseTo(0, 4)
    })

    it('counts the gap between the two lightnesses as spread of its own', () => {
        // Blending a light region with a dark one is itself a reason to demand more contrast
        expect(blend_regions(region(0, 0.5, 0.1), region(0, 0.5, 0.9)).lightness_spread)
            .toBeCloseTo(0.4, 6)
    })

    it('keeps the first hue when both regions are fully desaturated', () => {
        expect(blend_regions(region(120, 0, 0.5), region(240, 0, 0.5)).hue).toBe(120)
    })
})


describe('generate_palette', () => {

    it('returns exactly the requested number of colors', () => {
        for (const count of [1, 3, 5, 8])
            expect(generate_palette('#3366cc', count, 'triadic'), `${count}`).toHaveLength(count)
    })

    it('spaces the hues by each scheme\'s own offsets', () => {
        const hue_of = (hex:string) => Math.round(chroma(hex).hsl()[0] || 0)
        const triadic = generate_palette('#ff0000', 3, 'triadic').map(hue_of)
        expect(triadic).toEqual([0, 120, 240])
        const complementary = generate_palette('#ff0000', 2, 'complementary').map(hue_of)
        expect(complementary).toEqual([0, 180])
    })

    it('varies lightness rather than repeating a tone past the scheme\'s hue count', () => {
        const colors = generate_palette('#ff0000', 4, 'complementary')
        expect(colors[2]).not.toBe(colors[0])
        expect(Math.round(chroma(colors[2]).hsl()[0] || 0)).toBe(0)
    })

    it('stays colorful even from a near-white or near-black base', () => {
        for (const base of ['#fefefe', '#010101']) {
            for (const color of generate_palette(base, 3, 'triadic')) {
                expect(lightness(color), base).toBeGreaterThan(0.3)
                expect(lightness(color), base).toBeLessThan(0.7)
            }
        }
    })

    it('softens accent_tones toward the base color instead of a hue wheel', () => {
        const tones = generate_palette('#804020', 3, 'accent_tones')
        expect(tones).toHaveLength(3)
        expect(new Set(tones).size).toBe(3)
    })

    it('lightens accent_tones against a dark base so fills stay legible', () => {
        const dark = generate_palette('#101020', 3, 'accent_tones').map(lightness)
        const light = generate_palette('#e0e0f0', 3, 'accent_tones').map(lightness)
        expect(Math.max(...dark)).toBeGreaterThan(Math.max(...light))
    })

    it('keeps accent_tones that aren\'t light out of olive', () => {
        // Yellow, orange and green bases once gave olive and khaki hills and crosses
        for (const base of ['#fff9c4', '#ffe0b2', '#c8e6c9', '#f0f4c3']) {
            for (const tone of generate_palette(base, 3, 'accent_tones')) {
                if (chroma(tone).oklch()[0] < 0.75) {
                    expect(oklch_hue(tone), `${base} ${tone}`).not.toSatisfy(in_olive_hues)
                }
            }
        }
    })

    it('keeps the first two accent_tones apart in hue when moving one out of olive', () => {
        // Moving a yellow's dark tone to amber once put it beside the terracotta second tone,
        // and moving a green's second tone to green put it on the first
        for (const base of ['#fff9c4', '#ffe0b2', '#c8e6c9']) {
            const [first, second] = generate_palette(base, 3, 'accent_tones')
            const gap = Math.abs(((oklch_hue(second) - oklch_hue(first) + 540) % 360) - 180)
            expect(gap, base).toBeGreaterThanOrEqual(49.5)
        }
    })

    it('spreads a green or teal base\'s accent_tones into warm, own and cool colors', () => {
        // Three tones near a green read as one green, so the scene looked flat
        for (const base of ['#c8e6c9', '#b2dfdb']) {
            const [first, second, third] = generate_palette(base, 3, 'accent_tones').map(oklch_hue)
            expect(Math.abs(second - 40), base).toBeLessThan(1.5)
            expect(Math.abs(third - (first + 90)), base).toBeLessThan(1.5)
        }
        // Other bases keep their own tones
        const blue = generate_palette('#bbdefb', 3, 'accent_tones').map(oklch_hue)
        expect(Math.abs(blue[1] - 40)).toBeGreaterThan(20)
    })

    it('produces valid hex for every scheme', () => {
        const schemes:PaletteScheme[] = ['triadic', 'analogous', 'split_complementary',
            'complementary', 'accent_tones']
        for (const scheme of schemes) {
            for (const color of generate_palette('#3366cc', 3, scheme))
                expect(color, scheme).toMatch(/^#[0-9a-f]{6}$/)
        }
    })
})


describe('avoid_olive', () => {

    it('moves a dark yellow toward amber and a dark yellow-green toward green', () => {
        expect(oklch_hue(avoid_olive('#9a9359'))).toBeLessThanOrEqual(75)
        expect(oklch_hue(avoid_olive('#a0b06f'))).toBeGreaterThanOrEqual(135)
    })

    it('keeps the lightness of the color it moves', () => {
        const [before] = chroma('#9a9359').oklch()
        const [after] = chroma(avoid_olive('#9a9359')).oklch()
        expect(Math.abs(after - before)).toBeLessThan(0.01)
    })

    it('leaves light tints, other hues and greys alone', () => {
        for (const color of ['#fff9c4', '#f0f4c3', '#3366cc', '#b7757a', '#808080'])
            expect(avoid_olive(color), color).toBe(color)
    })
})


describe('resolve_font_configs', () => {

    it('defaults every field to the body font', () => {
        const configs = resolve_font_configs(make_schema())
        for (const config of Object.values(configs))
            expect(config.family).toBe('Noto Serif')
    })

    it('falls titles 2 and 3, and the spine title, back to title 1', () => {
        const configs = resolve_font_configs(make_schema({title1_font: {family: 'Playfair Display'}}))
        expect(configs.title2.family).toBe('Playfair Display')
        expect(configs.title3.family).toBe('Playfair Display')
        expect(configs.spine_title.family).toBe('Playfair Display')
        // The subtitle is a separate branch of the chain
        expect(configs.subtitle.family).toBe('Noto Serif')
    })

    it('falls the author, and the spine author, back to the subtitle font', () => {
        const configs = resolve_font_configs(make_schema({subtitle_font: {family: 'Test Sans'}}))
        expect(configs.author.family).toBe('Test Sans')
        expect(configs.spine_author.family).toBe('Test Sans')
    })

    it('lets each field override its inherited font', () => {
        const configs = resolve_font_configs(make_schema({
            title1_font: {family: 'Playfair Display'}, title2_font: {family: 'Test Sans'}}))
        expect(configs.title2.family).toBe('Test Sans')
    })

    it('carries a custom font\'s sniffed style through the chain', () => {
        const configs = resolve_font_configs(make_schema({
            title1_font: {family: 'Uploaded', style: 'sans'}}))
        expect(configs.spine_title.style).toBe('sans')
    })

    it('resolve_font_families returns the same chain as bare family names', () => {
        const families = resolve_font_families(make_schema({title1_font: {family: 'Playfair Display'}}))
        expect(families.title2).toBe('Playfair Display')
        expect(families.body).toBe('Noto Serif')
    })
})


describe('color mixing helpers', () => {

    it('darkens toward black by the given opacity', () => {
        expect(darken_hsl('hsl(0deg, 0%, 100%)', 0.5)).toBe('hsl(0deg, 0%, 50%)')
        expect(darken_hsl('hsl(0deg, 0%, 100%)', 0)).toBe('hsl(0deg, 0%, 100%)')
        expect(darken_hsl('hsl(0deg, 0%, 100%)', 1)).toBe('hsl(0deg, 0%, 0%)')
    })

    it('mixes between two colors, accepting hex or hsl input', () => {
        expect(mix_hsl('hsl(0deg, 0%, 0%)', '#ffffff', 0)).toBe('hsl(0deg, 0%, 0%)')
        expect(mix_hsl('hsl(0deg, 0%, 0%)', '#ffffff', 1)).toBe('hsl(0deg, 0%, 100%)')
        expect(mix_hsl('hsl(0deg, 0%, 0%)', '#ffffff', 0.5)).toBe('hsl(0deg, 0%, 50%)')
    })
})


describe('all_image_regions', () => {

    it('flattens every sampled region, skipping the ones that came back null', () => {
        const r = region(0, 0.5, 0.5)
        expect(all_image_regions(uniform_regions(r))).toHaveLength(4)
        expect(all_image_regions({...uniform_regions(r), back: null, spine: null})).toHaveLength(2)
    })
})

describe('auto_pattern_color', () => {
    /** Sample a gradient as Typst blends it (dark end → base → light end in OKLab) and return
     *  the nearest OKLab distance from a colour to it, and where along it (0–1) that falls */
    function nearest_on_gradient(color:string, stops:string[]):{gap:number, at:number} {
        const target = chroma(color).oklab()
        let best = {gap: Infinity, at: 0}
        for (let i = 0; i <= 1000; i++) {
            const t = i / 1000
            const [a, b, u] = t < 0.5 ? [stops[0], stops[1], t * 2] : [stops[1], stops[2], t * 2 - 1]
            const p = chroma.mix(a, b, u, 'oklab').oklab()
            const gap = Math.hypot(p[0] - target[0], p[1] - target[1], p[2] - target[2])
            if (gap < best.gap) best = {gap, at: t}
        }
        return best
    }

    // Base colours across hues and lightness, including the greens with their wider gradients
    const BASES = ['#629a93', '#1f3a5f', '#6d2333', '#2f5d46', '#b5563a', '#fff9c4', '#c8e6c9',
        '#f7cfff', '#73b49f', '#e8e0d0', 'hsl(0deg, 0%, 50%)', 'hsl(0deg, 0%, 12%)',
        'hsl(0deg, 0%, 98%)']

    it('never matches a gradient anywhere, but comes close to it', () => {
        // The pattern once took the base colour itself, vanishing where the gradient crossed it
        for (const bg of BASES) {
            const colors = resolve_colors(make_schema({bg_color: bg, bg_color_gradient: true}))
            const pattern = auto_pattern_color(colors.front_background, true)
            const {gap} = nearest_on_gradient(pattern, [colors.front_gradient_start,
                colors.front_background, colors.front_gradient_end])
            expect(gap, bg).toBeGreaterThanOrEqual(0.024)
            expect(gap, bg).toBeLessThan(0.05)
        }
    })

    it('comes closest to a coloured gradient on its light half, toward the title', () => {
        for (const bg of ['#629a93', '#6d2333', '#2f5d46', '#b5563a', '#f7cfff']) {
            const colors = resolve_colors(make_schema({bg_color: bg, bg_color_gradient: true}))
            const pattern = auto_pattern_color(colors.front_background, true)
            const {at} = nearest_on_gradient(pattern, [colors.front_gradient_start,
                colors.front_background, colors.front_gradient_end])
            expect(at, bg).toBeGreaterThan(0.6)
            expect(at, bg).toBeLessThan(0.95)
        }
    })

    it('keeps a neutral gradient\'s pattern colourless', () => {
        for (const bg of ['hsl(0deg, 0%, 50%)', 'hsl(0deg, 0%, 12%)', 'hsl(0deg, 0%, 98%)']) {
            const colors = resolve_colors(make_schema({bg_color: bg, bg_color_gradient: true}))
            expect(chroma(auto_pattern_color(colors.front_background, true)).hsl()[1] || 0, bg)
                .toBeLessThan(0.02)
        }
    })

    it('darkens a plain background slightly', () => {
        expect(auto_pattern_color('hsl(200deg, 50%, 50%)', false))
            .toBe(darken_hsl('hsl(200deg, 50%, 50%)', 0.05))
    })
})


describe('a two-thirds picture\'s shaped top edge', () => {

    it('takes its bands\' colours from the background\'s palette, as vector backgrounds do', () => {
        for (const bg of ['hsl(270deg, 40%, 90%)', 'hsl(140deg, 35%, 85%)', 'hsl(220deg, 50%, 22%)']) {
            const [, second, third] = generate_palette(bg, 3, 'accent_tones')
            const bands = edge_band_colors(bg)
            // The same tones, give or take the rounding of the HSL they're written in
            bands.forEach((band, i) => expect(chroma.deltaE(chroma(band.replace('deg', '')),
                [third, second][i]!)).toBeLessThan(1))
            expect(resolve_colors(make_schema({bg_color: bg})).front_edge).toEqual(bands)
        }
        // A different background, different bands
        expect(edge_band_colors('hsl(270deg, 40%, 90%)'))
            .not.toEqual(edge_band_colors('hsl(140deg, 35%, 85%)'))
    })

    it('is mirrored so its deep side sits under the title, keeping its own way for a centred one',
        () => {
            // A slant is deep on the right as drawn, a wave on the left
            expect(edge_mirrored('slant', 'right')).toBe(false)
            expect(edge_mirrored('slant', 'center')).toBe(false)
            expect(edge_mirrored('slant', 'left')).toBe(true)
            expect(edge_mirrored('wave', 'left')).toBe(false)
            expect(edge_mirrored('wave', 'center')).toBe(false)
            expect(edge_mirrored('wave', 'right')).toBe(true)
            for (const align of ['left', 'center', 'right'] as const)
                expect(edge_mirrored('straight', align)).toBe(false)
        })
})
