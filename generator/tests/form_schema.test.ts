
import {describe, it, expect} from 'vitest'

import {build_schema, curly_quotes, parse_font_family, normalize_font_family,
    font_families_in_form} from '../src/form_schema.js'
import {cover_schema} from '../src/schema.js'
import {FORM_DEFAULTS} from '../src/defaults.js'
import {upgrade_record} from '../src/form_state.js'
import type {EmbedFormState} from '../src/form_state.js'
import {make_form} from './helpers.js'

/** A blurb document with a single paragraph of the given text */
function blurb_doc(text:string) {
    return {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text}]}]}
}

// The fields build_schema is allowed to leave out, and only to request a derivation that
// can't be a constant. Anything else missing would make a stored record depend on a default
const DERIVED_FIELDS = new Set([
    'title1_color', 'title2_color', 'title3_color', 'subtitle_color', 'author_color',
    'blurb_color', 'blurb_bg_color', 'spine_title_color', 'spine_author_color',
    'title1_font', 'title2_font', 'title3_font', 'subtitle_font', 'author_font', 'blurb_font',
    'spine_title_font', 'spine_author_font',
    'spine_title', 'spine_author', 'blurb', 'bg_color', 'icon_id', 'icon_position', 'icon_margin_top',
    'icon_margin_bottom', 'icon_medallion', 'icon_hues', 'icon_color',
    'pattern_id', 'pattern_scale', 'pattern_color', 'bg_vector_id', 'ink_type', 'paper_type',
    'cjk_variant',
])


describe('curly_quotes', () => {

    it('opens and closes double quotes', () => {
        expect(curly_quotes('He said "hello" loudly')).toBe('He said “hello” loudly')
    })

    it('opens a quote at the start of a line and after an opening bracket', () => {
        expect(curly_quotes('"start"')).toBe('“start”')
        expect(curly_quotes('("inner")')).toBe('(“inner”)')
    })

    it('curls an apostrophe as a closing single quote', () => {
        expect(curly_quotes("don't")).toBe('don’t')
        expect(curly_quotes("'quoted'")).toBe('‘quoted’')
    })

    it('opens a quote on every line of a multi-line field', () => {
        expect(curly_quotes('"one"\n"two"')).toBe('“one”\n“two”')
    })

    it('leaves text without quotes untouched', () => {
        expect(curly_quotes('plain text')).toBe('plain text')
    })
})


describe('parse_font_family', () => {

    it('accepts a plain family name', () => {
        expect(parse_font_family('Playfair Display')).toBe('Playfair Display')
        expect(parse_font_family('  Playfair Display  ')).toBe('Playfair Display')
    })

    it('pulls the family out of a Google Fonts specimen URL', () => {
        expect(parse_font_family('https://fonts.google.com/specimen/Playwrite+AR+Guides'))
            .toBe('Playwrite AR Guides')
        expect(parse_font_family('https://fonts.google.com/specimen/Roboto?query=x')).toBe('Roboto')
    })

    it('rejects input that is neither, so it never reaches a record as a family', () => {
        // A URL stored as a family resolves in neither the WASM nor the CLI render
        for (const bad of ['', 'https://example.com/fonts', 'Font!', 'A'])
            expect(parse_font_family(bad), bad).toBeNull()
    })

    it('normalize_font_family returns an empty string for unusable input', () => {
        expect(normalize_font_family('https://fonts.google.com/specimen/Roboto')).toBe('Roboto')
        expect(normalize_font_family('nonsense!!')).toBe('')
        expect(normalize_font_family('')).toBe('')
    })
})


describe('font_families_in_form', () => {

    it('collects every family named in the form, deduped and in field order', () => {
        const form = make_form({title1_font: 'Playfair Display', title2_font: 'Playfair Display',
            author_font: 'Test Sans'})
        expect(font_families_in_form(form)).toEqual(['Playfair Display', 'Test Sans'])
    })

    it('normalises a pasted specimen URL like the rest of the form does', () => {
        const form = make_form({title1_font: 'https://fonts.google.com/specimen/Roboto'})
        expect(font_families_in_form(form)).toEqual(['Roboto'])
    })

    it('returns families this package has never heard of, rather than dropping them', () => {
        // Callers intersect against their own library — silent dropping would lose an upload
        expect(font_families_in_form(make_form({title1_font: 'Some Uploaded Family'})))
            .toEqual(['Some Uploaded Family'])
    })

    it('returns nothing for a form with no fonts chosen', () => {
        expect(font_families_in_form(make_form())).toEqual([])
    })
})


describe('build_schema record determinism', () => {

    it('emits every non-derived field explicitly, never relying on a default', () => {
        const schema = build_schema(make_form())
        for (const key of Object.keys(FORM_DEFAULTS)) {
            if (DERIVED_FIELDS.has(key) || key === 'schema_version' || key === 'size_mode')
                continue
            // The image (a binary, or a built-in's ID) goes to the generators out-of-band
            if (key === 'bg_image' || key === 'bg_image_builtin')
                continue
            // Size fields are mode-dependent and checked separately below
            if (key.startsWith('custom_') || key === 'size_id' || key === 'page_count')
                continue
            expect(schema[key], key).toBeDefined()
        }
    })

    it('produces a schema the validator accepts', () => {
        expect(() => cover_schema.parse(build_schema(make_form()))).not.toThrow()
    })

    it('is unaffected by a change to any SCHEMA_DEFAULTS value', () => {
        // The point of emitting everything: nothing in the output can trace back to a default
        const schema = build_schema(make_form({title1_size: 1.5, blurb_padding: 7}))
        expect(schema['title1_size']).toBe(1.5)
        expect(schema['blurb_padding']).toBe(7)
    })

    it('carries no binary — the image and font bytes travel separately', () => {
        const schema = build_schema(make_form())
        expect(schema['bg_image']).toBeUndefined()
        expect(Object.keys(schema).some(k => k.includes('image')
            && !['bg_image_coverage', 'bg_image_edge', 'bg_image_edge_lines'].includes(k))).toBe(false)
    })
})


describe('build_schema size handling', () => {

    it('sends a preset size as an id and omits the custom trim', () => {
        const schema = build_schema(make_form({size_mode: 'preset', size_id: 'us_trade'}))
        expect(schema['size_id']).toBe('us_trade')
        expect(schema['custom_trim_width']).toBeUndefined()
    })

    it('sends a custom size as trim measurements and omits the stale preset id', () => {
        const schema = build_schema(make_form({size_mode: 'custom', size_id: 'us_trade',
            custom_trim_width: 140, custom_trim_height: 216, custom_unit: 'mm'}))
        expect(schema['size_id']).toBeUndefined()
        expect(schema['custom_trim_width']).toBe(140)
        expect(schema['custom_unit']).toBe('mm')
    })

    it('sends a page count for a real service, and bleed/spine for a custom one', () => {
        const service = build_schema(make_form({service_id: 'kdp', page_count: 250}))
        expect(service['page_count']).toBe(250)
        expect(service['custom_spine']).toBeUndefined()
        const custom = build_schema(make_form({service_id: 'custom', custom_bleed: 3, custom_spine: 11}))
        expect(custom['page_count']).toBeUndefined()
        expect(custom['custom_bleed']).toBe(3)
        expect(custom['custom_spine']).toBe(11)
    })

    it('forces a plain paperback binding for the custom service, which has no binding list', () => {
        expect(build_schema(make_form({service_id: 'custom', binding_type: 'hardcover'}))
            ['binding_type']).toBe('paperback')
    })
})


describe('build_schema derivation sentinels', () => {

    it('curls the quotes in every plain-text field', () => {
        const schema = build_schema(make_form({title1: '"Quoted"', author: "O'Brien"}))
        expect(schema['title1']).toBe('“Quoted”')
        expect(schema['author']).toBe('O’Brien')
    })

    it('sets an RTL direction on each top-level blurb block that starts with RTL text', () => {
        const list = {type: 'bulletList', content: [
            {type: 'listItem', content: [blurb_doc('פריט').content[0]]},
        ]}
        const blurb = {type: 'doc', content: [
            blurb_doc('English (with עברית).').content[0],
            blurb_doc('"עברית" with English.').content[0],
            list,
            blurb_doc('مرحبا').content[0],
        ]}
        expect(build_schema(make_form({blurb}))['blurb']).toBe([
            'English (with עברית).',
            '#[#set text(dir: rtl)\n"עברית" with English.\n];',
            '#[#set text(dir: rtl)\n- פריט\n];',
            '#[#set text(dir: rtl)\nمرحبا\n];',
        ].join('\n\n'))
    })

    it('renders the blurb document to Typst markup', () => {
        const schema = build_schema(make_form({blurb: blurb_doc('A blurb.')}))
        expect(schema['blurb']).toBe('A blurb.')
    })

    it('leaves an empty blurb out — there is nothing to render', () => {
        expect(build_schema(make_form())['blurb']).toBeUndefined()
    })

    it('omits empty spine text so the generator derives it from the titles', () => {
        const derived = build_schema(make_form({spine_title: '', spine_author: ''}))
        expect(derived['spine_title']).toBeUndefined()
        expect(derived['spine_author']).toBeUndefined()
        const explicit = build_schema(make_form({spine_title: 'On The Spine'}))
        expect(explicit['spine_title']).toBe('On The Spine')
    })

    it('maps the blurb background sentinels onto omitted, null, and a color', () => {
        expect(build_schema(make_form({blurb_bg_color: 'auto'}))['blurb_bg_color']).toBeUndefined()
        expect(build_schema(make_form({blurb_bg_color: null}))['blurb_bg_color']).toBeNull()
        expect(build_schema(make_form({blurb_bg_color: '#ff0000'}))['blurb_bg_color'])
            .toBe('hsl(0deg, 100%, 50%)')
    })

    it('converts every explicit color override from hex to the schema HSL form', () => {
        const schema = build_schema(make_form({title1_color: '#ff0000', bg_color: '#0000ff'}))
        expect(schema['title1_color']).toBe('hsl(0deg, 100%, 50%)')
        expect(schema['bg_color']).toBe('hsl(240deg, 100%, 50%)')
    })

    it('omits an unset color so it auto-contrasts at render time', () => {
        const schema = build_schema(make_form({title1_color: null, bg_color: null}))
        expect(schema['title1_color']).toBeUndefined()
        expect(schema['bg_color']).toBeUndefined()
    })

    it('omits an auto cjk_variant, and passes an explicit one through', () => {
        expect(build_schema(make_form({cjk_variant: 'auto'}))['cjk_variant']).toBeUndefined()
        expect(build_schema(make_form({cjk_variant: 'JP'}))['cjk_variant']).toBe('JP')
    })

    it('sends the icon\'s position and margins only alongside an icon', () => {
        const placement = {icon_position: 'top', icon_margin_top: 5, icon_margin_bottom: 2} as const
        const none = build_schema(make_form({icon_id: null, ...placement}))
        expect(none['icon_id']).toBeUndefined()
        expect(none['icon_position']).toBeUndefined()
        expect(none['icon_margin_top']).toBeUndefined()
        const some = build_schema(make_form({icon_id: 'game-icons:sailboat', ...placement}))
        expect(some['icon_id']).toBe('game-icons:sailboat')
        expect(some).toMatchObject(placement)
    })

    it('upgrades a record that still places its icon with the old icon_mode', () => {
        // A record saved before icon_position existed: no position or icon margins at all
        const legacy = (icon_mode:string) => {
            const {icon_position: _p, icon_margin_top: _t, icon_margin_bottom: _b, ...rest} =
                make_form({icon_id: 'game-icons:sailboat'})
            return {...rest, icon_mode} as unknown as EmbedFormState
        }
        for (const [mode, position] of [['center', 'middle'], ['offset', 'offset'], ['echo', 'offset']]) {
            const schema = build_schema(legacy(mode))
            expect(schema['icon_position'], mode).toBe(position)
            expect(schema['icon_margin_top']).toBe(FORM_DEFAULTS.icon_margin_top)
            expect(schema['icon_margin_bottom']).toBe(FORM_DEFAULTS.icon_margin_bottom)
            expect(schema).not.toHaveProperty('icon_mode')
        }
    })

    it('upgrades a record from before a two-thirds picture\'s top edge, keeping it plain', () => {
        // New forms start with lines along the edge, but an older cover had none
        const {bg_image_edge: _e, bg_image_edge_lines: _l, ...rest} =
            make_form({bg_image_coverage: 'front_partial'})
        const upgraded = upgrade_record(rest as unknown as EmbedFormState)
        expect(upgraded.bg_image_edge).toBe('straight')
        expect(upgraded.bg_image_edge_lines).toBe(false)
        expect(make_form().bg_image_edge_lines).toBe(true)
    })

    it('leaves a current record exactly as it was when upgrading', () => {
        const form = make_form({icon_id: 'game-icons:sailboat'})
        expect(upgrade_record(form)).toBe(form)
    })
})


describe('build_schema patterns and fonts', () => {

    it('resolves a pattern id to its tile size, scaled by the form', () => {
        const schema = build_schema(make_form({pattern_id: 'bamboo', pattern_scale: 2}))
        expect(schema['pattern']).toBe('bamboo')
        expect(schema['pattern_tile_mm']).toBeGreaterThan(0)
        const unscaled = build_schema(make_form({pattern_id: 'bamboo', pattern_scale: 1}))
        expect(schema['pattern_tile_mm']).toBe((unscaled['pattern_tile_mm'] as number) * 2)
    })

    it('warns and drops a pattern id this version no longer has', () => {
        // A pruned asset id means a stored cover can't be reproduced — never silently
        const warnings:unknown[] = []
        const original = console.warn
        console.warn = (...args:unknown[]) => warnings.push(args)
        try {
            const schema = build_schema(make_form({pattern_id: 'no-such-pattern'}))
            expect(schema['pattern']).toBeUndefined()
        } finally {
            console.warn = original
        }
        expect(warnings).toHaveLength(1)
        expect(String(warnings[0])).toContain('no-such-pattern')
    })

    it('picks a border from a border pattern id, with the pattern colour but not its scale', () => {
        const schema = build_schema(make_form({pattern_id: 'border:deco', pattern_scale: 2,
            pattern_color: '#336699'}))
        expect(schema['border']).toBe('deco')
        expect(schema['border_color']).toMatch(/^hsl\(/)
        expect(schema['pattern']).toBeUndefined()
        expect(schema['pattern_tile_mm']).toBeUndefined()
        // No colour chosen leaves it to follow the title
        expect(build_schema(make_form({pattern_id: 'border:deco'}))['border_color']).toBeUndefined()
    })

    it('warns and drops a border id this version doesn\'t have', () => {
        const warnings:unknown[] = []
        const original = console.warn
        console.warn = (...args:unknown[]) => warnings.push(args)
        try {
            const schema = build_schema(make_form({pattern_id: 'border:no-such-border'}))
            expect(schema['border']).toBeUndefined()
            expect(schema['pattern']).toBeUndefined()
        } finally {
            console.warn = original
        }
        expect(warnings).toHaveLength(1)
        expect(String(warnings[0])).toContain('no-such-border')
    })

    it('builds a font config from a family name, and none from an empty field', () => {
        expect(build_schema(make_form({title1_font: 'Playfair Display'}))['title1_font'])
            .toEqual({family: 'Playfair Display'})
        expect(build_schema(make_form({title1_font: ''}))['title1_font']).toBeUndefined()
    })

    it('attaches a custom family\'s sniffed style, which the manifest can\'t supply', () => {
        const custom = [{family: 'Uploaded Sans', style: 'sans' as const}]
        expect(build_schema(make_form({title1_font: 'Uploaded Sans'}), custom)['title1_font'])
            .toEqual({family: 'Uploaded Sans', style: 'sans'})
    })

    it('leaves a bundled family without a style, so the manifest classifies it', () => {
        const custom = [{family: 'Uploaded Sans', style: 'sans' as const}]
        expect(build_schema(make_form({title1_font: 'Playfair Display'}), custom)['title1_font'])
            .toEqual({family: 'Playfair Display'})
    })
})


describe('build_schema typst_substitutions', () => {

    const BLOCK = '#[© 2026 *Host*\n\nSecond paragraph];'
    const subs = {'AUTO-COPYRIGHT': BLOCK}

    /** The blurb markup for a document, rendered with the given substitutions */
    function blurb_with(doc:object, typst_substitutions?:Record<string, string>) {
        return build_schema(make_form({blurb: doc}), undefined, {typst_substitutions})['blurb']
    }

    /** A paragraph from [text, mark?] pieces */
    function para(...pieces:[string, string?][]) {
        return {type: 'paragraph', content: pieces.map(([text, mark]) => ({type: 'text', text,
            ...mark ? {marks: [{type: mark}]} : {}}))}
    }

    it('replaces a marker that is the whole paragraph', () => {
        expect(blurb_with(blurb_doc('AUTO-COPYRIGHT'), subs)).toBe(BLOCK)
    })

    it('replaces a marker inside other text, escaping only the text around it', () => {
        expect(blurb_with(blurb_doc('See: AUTO-COPYRIGHT (end-note)'), subs))
            .toBe(`See: ${BLOCK} (end\\-note)`)
    })

    it('replaces every occurrence', () => {
        expect(blurb_with(blurb_doc('AUTO-COPYRIGHT and AUTO-COPYRIGHT'), subs))
            .toBe(`${BLOCK} and ${BLOCK}`)
    })

    it('replaces each of several markers, the longest first when one contains another', () => {
        const typst = blurb_with(blurb_doc('MARK MARK-LONG'), {'MARK': 'a', 'MARK-LONG': 'b'})
        expect(typst).toBe('a b')
    })

    it('leaves a blurb without the marker exactly as it renders with no map', () => {
        const doc = blurb_doc('No marker - here [1]')
        expect(blurb_with(doc, subs)).toBe(blurb_with(doc))
        expect(blurb_with(doc)).toBe('No marker \\- here \\[1\\]')
    })

    it('changes nothing for an empty or missing map, or an empty marker', () => {
        const doc = blurb_doc('AUTO-COPYRIGHT')
        expect(blurb_with(doc, {})).toBe('AUTO\\-COPYRIGHT')
        expect(blurb_with(doc, undefined)).toBe('AUTO\\-COPYRIGHT')
        expect(blurb_with(doc, {'': 'x'})).toBe('AUTO\\-COPYRIGHT')
    })

    it('matches a marker as typed, whatever escaping its characters need', () => {
        expect(blurb_with(blurb_doc('[*MARK*]'), {'[*MARK*]': 'ok'})).toBe('ok')
    })

    it('replaces a marker styled as a whole, inside the mark', () => {
        expect(blurb_with({type: 'doc', content: [para(['AUTO-COPYRIGHT', 'bold'])]}, subs))
            .toBe(`*${BLOCK}*`)
    })

    it('leaves a marker the user styled only part of', () => {
        const doc = {type: 'doc', content: [para(['AUTO', 'bold'], ['-COPYRIGHT'])]}
        expect(blurb_with(doc, subs)).toBe('*AUTO*\\-COPYRIGHT')
    })

    it('leaves a marker inside inline code', () => {
        const doc = {type: 'doc', content: [para(['AUTO-COPYRIGHT', 'code'])]}
        expect(blurb_with(doc, subs)).toBe('#raw("AUTO-COPYRIGHT");')
    })

    it('never changes the form', () => {
        const form = make_form({blurb: blurb_doc('AUTO-COPYRIGHT')})
        const before = structuredClone(form)
        build_schema(form, undefined, {typst_substitutions: subs})
        expect(form).toEqual(before)
    })

    it('leaves every other field as it renders with no map', () => {
        const form = make_form({title1: 'AUTO-COPYRIGHT', blurb: blurb_doc('x')})
        expect(build_schema(form, undefined, {typst_substitutions: subs})).toEqual(build_schema(form))
    })
})
