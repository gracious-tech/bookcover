
// Golden snapshots of the generated _data.typ, plus the shape of the virtual filesystem.
//
// The snapshots are the regression net for render determinism: _data.typ carries every value
// the Typst template renders from, so an accidental change to a default or a derivation shows
// up here as a diff. A DELIBERATE change to one is a RENDER_VERSION bump (see defaults.ts) —
// update the snapshot and bump the version together.

import {describe, it, expect, beforeAll, vi} from 'vitest'

import {build, resolve_colors, generate_palette} from '../src/index.js'
import type {FrameImageFn} from '../src/frame.js'
import {make_schema, make_dims, init_test_fonts} from './helpers.js'
import type {CoverSchema} from '../src/schema.js'
import chroma from 'chroma-js'
import {slot_tones} from '../src/vector_backgrounds.js'

const decoder = new TextDecoder()

/** Build a cover and return its _data.typ as text */
async function build_data(schema:CoverSchema):Promise<string> {
    const {files} = await build(schema)
    return decoder.decode(files.get('_data.typ'))
}

/** Read one #let binding's value out of a _data.typ */
function binding(data:string, name:string):string | undefined {
    return new RegExp(`^#let ${name} = (.*)$`, 'm').exec(data)?.[1]
}

beforeAll(() => {
    init_test_fonts()
})


describe('_data.typ golden snapshots', () => {

    it('matches for a plain text-only cover', async () => {
        expect(await build_data(make_schema())).toMatchSnapshot()
    })

    it('matches for a fully styled cover', async () => {
        const schema = make_schema({
            title3: 'Volume Two',
            title1_font: {family: 'Playfair Display'},
            title1_size: 1.4,
            title1_weight: 900,
            title1_italic: true,
            title1_color: 'hsl(40deg, 80%, 60%)',
            title_alignment: 'left',
            title_spacing: 5,
            title_margin_top: 6,
            subtitle_font: {family: 'Test Sans'},
            subtitle_weight: 300,
            subtitle: 'A journey\nthrough software craft',
            author_alignment: 'right',
            blurb_alignment: 'justified',
            blurb_padding: 6,
            blurb_width: 80,
            blurb_spacing: 1.4,
            blurb_bg_color: 'hsl(0deg, 0%, 96%)',
            bg_color: 'hsl(237deg, 28%, 14%)',
            bg_color_gradient: true,
            spine_color: 'hsl(234deg, 88%, 73%)',
            margin_front: 10,
            margin_back: 7,
            home_print_margin: true,
        })
        expect(await build_data(schema)).toMatchSnapshot()
    })

    it('matches for a cover carrying assets and a custom size', async () => {
        const schema = make_schema({
            service_id: 'custom',
            size_id: undefined,
            page_count: undefined,
            binding_type: 'paperback_coil',
            custom_unit: 'mm',
            custom_trim_width: 148,
            custom_trim_height: 210,
            custom_bleed: 3,
            custom_spine: 12,
            icon_id: 'builtin:cross',
            icon_position: 'top',
            icon_margin_top: 5,
            icon_margin_bottom: 2,
            icon_size: 1.5,
            icon_spine: true,
            pattern: 'bamboo',
            pattern_tile_mm: 40,
            pattern_color: 'hsl(200deg, 30%, 40%)',
        })
        expect(await build_data(schema)).toMatchSnapshot()
    })

    it('matches for a multilingual cover with per-field font fallbacks', async () => {
        const schema = make_schema({
            title1: '日本語',
            title2: 'の本',
            subtitle: 'שלום',
            author: '홍길동',
            blurb: '日本語のテキストです。这是简体中文。',
            cjk_variant: 'auto',
        })
        expect(await build_data(schema)).toMatchSnapshot()
    })
})


describe('build output', () => {

    it('always emits the templates and the data file, and nothing else unasked', async () => {
        const {files} = await build(make_schema({isbn: ''}))
        expect([...files.keys()].sort()).toEqual(['_data.typ', '_helpers.typ', 'cover.typ'])
    })

    it('returns the resolved dimensions alongside the files', async () => {
        const {dims} = await build(make_schema())
        expect(dims.cover_total_width.toNumber()).toBeGreaterThan(0)
    })

    it('is deterministic — the same schema builds byte-identical files', async () => {
        const first = await build(make_schema())
        const second = await build(make_schema())
        expect([...second.files.keys()]).toEqual([...first.files.keys()])
        for (const [name, bytes] of first.files)
            expect(second.files.get(name), name).toEqual(bytes)
    })

    it('adds a barcode only when there is an ISBN', async () => {
        const {files} = await build(make_schema())
        expect(files.has('barcode.svg')).toBe(true)
        expect(binding(decoder.decode(files.get('_data.typ')), 'has_barcode')).toBe('true')
        const {files: none} = await build(make_schema({isbn: ''}))
        expect(none.has('barcode.svg')).toBe(false)
    })

    it('gives the spine the same styled icon as the front', async () => {
        const {files} = await build(make_schema({icon_id: 'builtin:cross', icon_spine: true,
            spine_color: 'hsl(200deg, 50%, 40%)'}))
        const icons = [...files.keys()].filter(name => name.startsWith('icon_')).sort()
        expect(icons).toEqual(['icon_main.svg', 'icon_spine.svg'])
        const svg = (name:string) => decoder.decode(files.get(name))
        expect(svg('icon_main.svg')).toContain('<svg')
        expect(svg('icon_spine.svg')).toBe(svg('icon_main.svg'))
    })

    it('strips the deg suffix when recoloring a pattern, which resvg cannot parse', async () => {
        const {files} = await build(make_schema({pattern: 'bamboo', pattern_tile_mm: 40,
            pattern_color: 'hsl(200deg, 50%, 40%)'}))
        const svg = decoder.decode(files.get('pattern.svg'))
        expect(svg).toMatch(/hsl\(\d+, /)
        expect(svg).not.toContain('deg')
        expect(svg).not.toContain('currentColor')
    })

    it('draws an icon\'s three hues as accent tones of its own colour, not the background\'s',
            async () => {
        // A sailboat is several pieces, so its second piece takes the second hue
        const icon_color = '#2e6b8a'
        const {files} = await build(make_schema({icon_id: 'game-icons:sailboat', icon_color,
            icon_hues: true, bg_color: '#f5d0a0'}))
        const svg = decoder.decode(files.get('icon_main.svg'))
        expect(svg).toContain(generate_palette(icon_color, 3, 'accent_tones')[1])
        expect(svg).not.toContain(generate_palette('#f5d0a0', 3, 'accent_tones')[1])
    })

    it('draws the front icon in its colour\'s tones, as hex', async () => {
        const {files} = await build(make_schema({
            icon_id: 'builtin:cross', icon_color: 'hsl(200deg, 50%, 40%)'}))
        const svg = decoder.decode(files.get('icon_main.svg'))
        const [base, dark] = slot_tones(chroma.hsl(200, 0.5, 0.4).hex())
        expect(svg).toContain(base)
        expect(svg).toContain(dark)
        expect(svg).not.toMatch(/currentColor|hsl\(/)
    })

    it('resolves a pattern id to a recolored tile and records its aspect ratio', async () => {
        const {files} = await build(make_schema({pattern: 'bamboo', pattern_tile_mm: 40}))
        expect(decoder.decode(files.get('pattern.svg'))).toContain('<svg')
        const data = decoder.decode(files.get('_data.typ'))
        expect(binding(data, 'has_pattern')).toBe('true')
        // Bamboo's tile is 16x32, so the height comes out at twice the width
        expect(binding(data, 'pattern_tile_w')).toBe('40.0000mm')
        expect(binding(data, 'pattern_tile_h')).toBe('80.0000mm')
    })

    it('adds the borders module and the border\'s details when the front has a border', async () => {
        const {files} = await build(make_schema({border: 'vine', border_color: 'hsl(200deg, 50%, 40%)'}))
        expect(decoder.decode(files.get('_borders.typ'))).toContain('#let border(id')
        const data = decoder.decode(files.get('_data.typ'))
        expect(binding(data, 'has_border')).toBe('true')
        expect(binding(data, 'border_id')).toBe('"vine"')
        expect(binding(data, 'color_border')).toBe('color.hsl(200deg, 50%, 40%)')
        // Without one, nothing is added
        const {files: none} = await build(make_schema())
        expect(none.has('_borders.typ')).toBe(false)
        expect(binding(decoder.decode(none.get('_data.typ')), 'has_border')).toBe('false')
    })

    it('pushes the front\'s text inside a border, never nearer the edge than its margin', async () => {
        const mm = (data:string, name:string) => parseFloat(binding(data, name) ?? '')
        const plain = decoder.decode((await build(make_schema())).files.get('_data.typ'))
        const framed = decoder.decode((await build(make_schema({border: 'logic'}))).files
            .get('_data.typ'))
        // Logic's corners reach far down, its sides hardly in
        expect(mm(framed, 'front_margin_y')).toBeGreaterThan(mm(plain, 'front_margin_y'))
        expect(mm(framed, 'front_margin_x')).toBeGreaterThanOrEqual(mm(plain, 'front_margin_x'))
        expect(mm(framed, 'front_content_w')).toBeLessThanOrEqual(mm(plain, 'front_content_w'))
    })

    it('keeps text further from a border\'s sides than from its top and bottom', async () => {
        const mm = (data:string, name:string) => parseFloat(binding(data, name) ?? '')
        // A plain line reaches in equally (and barely) all round, so only the gaps differ
        const data = decoder.decode((await build(make_schema({border: 'line', margin_front: 0})))
            .files.get('_data.typ'))
        expect(mm(data, 'front_margin_x')).toBeGreaterThan(mm(data, 'front_margin_y') + 5)
    })

    it('emits each front field\'s letter-spacing, leaving it out where it would break text',
            async () => {
        const data = decoder.decode((await build(make_schema({
            title1: 'PSALMS', title1_tracking: 0.22,
            title2: 'المزامير', title2_tracking: 0.22,
            title3: 'Psalms', title3_font: {family: 'Test Script'}, title3_tracking: 0.15,
            subtitle: 'BEREAN STANDARD BIBLE', subtitle_tracking: -0.03,
            author: 'Anon',
        }))).files.get('_data.typ'))
        expect(binding(data, 'title1_tracking')).toBe('0.22em')
        // Arabic letters join, and so does a connected script font
        expect(binding(data, 'title2_tracking')).toBe('0em')
        expect(binding(data, 'title3_tracking')).toBe('0em')
        expect(binding(data, 'subtitle_tracking')).toBe('-0.03em')
        expect(binding(data, 'author_tracking')).toBe('0em')
        // The spine title, which is the joined title lines unless set
        expect(binding(data, 'spine_title_tracking')).toBe('0em')
    })

    it('emits the spine title\'s letter-spacing, leaving it out where it would break text',
            async () => {
        const spacing = async (spine_title:string) => binding(decoder.decode((await build(
            make_schema({spine_title, spine_title_tracking: 0.22}))).files.get('_data.typ')),
            'spine_title_tracking')
        expect(await spacing('PSALMS')).toBe('0.22em')
        expect(await spacing('المزامير')).toBe('0em')
    })

    it('renders a vector background as a stretched full-wrap image', async () => {
        const {files} = await build(make_schema({bg_vector_id: 'big-leaf-cluster'}))
        expect(files.has('background.svg')).toBe(true)
        const data = decoder.decode(files.get('_data.typ'))
        expect(binding(data, 'image_is_vector')).toBe('true')
        expect(binding(data, 'image_coverage')).toBe('"full"')
    })

    it('recolors a vector background from the resolved background color', async () => {
        const {files} = await build(make_schema({
            bg_vector_id: 'big-leaf-cluster', bg_color: 'hsl(0deg, 0%, 20%)'}))
        const svg = decoder.decode(files.get('background.svg'))
        // The placeholder colors the source SVG ships with must all be gone
        for (const placeholder of ['#6e79ac', '#be89b3', '#76538e'])
            expect(svg.toLowerCase(), placeholder).not.toContain(placeholder)
    })

    it('warns and skips a vector background id this version no longer has', async () => {
        const warnings:unknown[] = []
        const original = console.warn
        console.warn = (...args:unknown[]) => warnings.push(args)
        try {
            const {files} = await build(make_schema({bg_vector_id: 'no-such-design'}))
            expect(files.has('background.svg')).toBe(false)
        } finally {
            console.warn = original
        }
        expect(String(warnings[0])).toContain('no-such-design')
    })

    it('embeds a supplied background image under its own extension', async () => {
        const image = {data: new Uint8Array([0xff, 0xd8, 0xff]), ext: '.jpg'}
        const {files} = await build(make_schema(), image)
        expect(files.get('background.jpg')).toEqual(image.data)
        expect(binding(decoder.decode(files.get('_data.typ')), 'image_filename'))
            .toBe('"background.jpg"')
    })
})


describe('build derivations', () => {

    it('derives the spine text from the titles and author when unset', async () => {
        const data = await build_data(make_schema({title1: 'The', title2: 'Art of Code'}))
        expect(binding(data, 'spine_title')).toBe('"The Art of Code"')
        expect(binding(data, 'spine_author')).toBe('"Alice Chen"')
    })

    it('honours explicitly empty spine text, which is not the same as unset', async () => {
        const data = await build_data(make_schema({spine_title: '', spine_author: ''}))
        expect(binding(data, 'spine_title')).toBe('""')
        expect(binding(data, 'spine_author')).toBe('""')
    })

    it('escapes a quote in a text field rather than breaking the Typst string', async () => {
        const data = await build_data(make_schema({title1: 'He said "hi"'}))
        expect(binding(data, 'title1')).toBe('"He said \\"hi\\""')
    })

    it('wraps each CJK sentence of the blurb in its own regional font', async () => {
        // The chosen font stays first, then the sentence's own region, then the rest of the chain
        const data = await build_data(make_schema({blurb: '日本語です。这是简体。'}))
        expect(data).toContain('#text(font: ("Noto Serif", "Noto Serif JP", "Noto Serif SC",))[日本語です。];')
        expect(data).toContain('#text(font: ("Noto Serif", "Noto Serif SC", "Noto Serif JP",))[这是简体。];')
    })

    it('closes each CJK span so the text after it stays markup', async () => {
        // Without the `;`, the `(` would become call arguments to the #text span
        const data = await build_data(make_schema({blurb: '新改訳新約聖書(1965年版)'}))
        expect(data).toContain('[新改訳新約聖書];(1965#text(')
        expect(data).toContain('[年版];)')
    })

    it('leaves CJK inside a code span\'s string literal unwrapped', async () => {
        const data = await build_data(make_schema({blurb: '前 #raw("日本語");'}))
        expect(data).toContain(' #raw("日本語");')
    })

    it('puts each field\'s own fallback chain in its font list', async () => {
        const data = await build_data(make_schema({title1: 'שלום', subtitle: 'Latin only'}))
        expect(binding(data, 'font_title1_family')).toBe('("Noto Serif", "Noto Serif Hebrew",)')
        expect(binding(data, 'font_subtitle_family')).toBe('("Noto Serif",)')
    })

    it('gives the body font every fallback any field references', async () => {
        const data = await build_data(make_schema({title1: 'שלום', subtitle: 'テキスト'}))
        const body = binding(data, 'font_body_family')!
        expect(body).toContain('Noto Serif Hebrew')
        expect(body).toContain('Noto Serif JP')
    })

    it('reserves a spine-side margin for the punched holes of a coil binding', async () => {
        const coil = {service_id: 'custom' as const, size_id: undefined, page_count: undefined,
            custom_unit: 'mm', custom_trim_width: 148, custom_trim_height: 210, custom_spine: 12,
            custom_bleed: 3}
        const spiral = await build_data(make_schema({...coil, binding_type: 'paperback_coil'}))
        const plain = await build_data(make_schema({...coil, binding_type: 'paperback'}))
        expect(binding(spiral, 'spiral_margin')).toBe('7.0000mm')
        expect(binding(plain, 'spiral_margin')).toBe('0.0000mm')
        expect(binding(spiral, 'front_content_w')).not.toBe(binding(plain, 'front_content_w'))
    })

    it('flattens a justified blurb into a start alignment plus the justify flag', async () => {
        const data = await build_data(make_schema({blurb_alignment: 'justified'}))
        // start, not left: the last line of an RTL paragraph must end flush right
        expect(binding(data, 'blurb_alignment')).toBe('start')
        expect(binding(data, 'blurb_justify')).toBe('true')
    })

    it('gives each text field its own first-strong base direction', async () => {
        const data = await build_data(make_schema({
            title1: 'הספר', title2: 'The Book', title3: '3. فن',
            subtitle: 'English, then עברית\n"שורה" then English',
            author: 'אחמד', spine_title: '', spine_author: 'אנה',
        }))
        expect(binding(data, 'title1_dir')).toBe('rtl')
        expect(binding(data, 'title2_dir')).toBe('ltr')
        expect(binding(data, 'title3_dir')).toBe('rtl')
        expect(binding(data, 'subtitle_dirs')).toBe('(ltr, rtl, )')
        expect(binding(data, 'author_dir')).toBe('rtl')
        // An empty spine title hands the pair's direction to the author
        expect(binding(data, 'spine_title_dir')).toBe('ltr')
        expect(binding(data, 'spine_dir')).toBe('rtl')
    })

    it('lays out the spine pair in the spine title direction', async () => {
        const data = await build_data(make_schema({spine_title: 'אומנות הקוד', spine_author: 'Ann'}))
        expect(binding(data, 'spine_title_dir')).toBe('rtl')
        expect(binding(data, 'spine_author_dir')).toBe('ltr')
        expect(binding(data, 'spine_dir')).toBe('rtl')
    })

    it('marks which text fields actually have content', async () => {
        const data = await build_data(make_schema({title2: '', title3: '   ', subtitle: ''}))
        expect(binding(data, 'has_title1')).toBe('true')
        expect(binding(data, 'has_title2')).toBe('false')
        expect(binding(data, 'has_title3')).toBe('false')
        expect(binding(data, 'has_subtitle')).toBe('false')
    })

    it('clamps the blurb width to the back panel\'s content width', async () => {
        const data = await build_data(make_schema({blurb_width: 100, margin_back: 20}))
        const width = parseFloat(binding(data, 'blurb_width')!)
        const content = parseFloat(binding(data, 'back_content_w')!)
        expect(width).toBeLessThanOrEqual(content)
    })
})


describe('build background processing', () => {

    // A stand-in JPEG and the PNG a frame function hands back for it
    const JPEG = {data: new Uint8Array([0xff, 0xd8, 0xff]), ext: '.jpg'}
    const FRAMED = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const FRAME_DATA = new Blob(['frame'])

    /** A frame function that records its inputs and returns FRAMED as a PNG */
    function make_frame_fn() {
        return vi.fn<FrameImageFn>(async () => new Blob([FRAMED], {type: 'image/png'}))
    }

    it('frames a painted background, at 300 DPI over the painted area', async () => {
        const frame_fn = make_frame_fn()
        const schema = make_schema({bg_image_coverage: 'painted'})
        const {files} = await build(schema, JPEG, frame_fn, FRAME_DATA)
        expect(frame_fn).toHaveBeenCalledTimes(1)
        const [src, frame, bg, width, height] = frame_fn.mock.calls[0]
        expect(src.type).toBe('image/jpeg')
        expect(new Uint8Array(await src.arrayBuffer())).toEqual(JPEG.data)
        expect(frame).toBe(FRAME_DATA)
        expect(bg).toBe(resolve_colors(schema, undefined).front_background)
        // The max size: 15mm margins either side, and half the face's height (see cover.typ box_h)
        const dims = make_dims()
        expect(width).toBe(Math.round((dims.cover_face_width.toNumber() - 30) / 25.4 * 300))
        expect(height).toBe(Math.round(dims.cover_face_height.toNumber() * 0.5 / 25.4 * 300))
        // The framed picture (an opaque JPEG) replaces the original
        expect(files.get('background.jpg')).toEqual(FRAMED)
        expect(files.has('background.png')).toBe(false)
    })

    it('passes a PNG source to the frame function as a PNG', async () => {
        const frame_fn = make_frame_fn()
        const png = {data: FRAMED, ext: '.png'}
        await build(make_schema({bg_image_coverage: 'painted'}), png, frame_fn, FRAME_DATA)
        expect(frame_fn.mock.calls[0][0].type).toBe('image/png')
    })

    it('embeds a painted background unframed when no frame function is injected', async () => {
        const {files} = await build(make_schema({bg_image_coverage: 'painted'}), JPEG)
        expect(files.get('background.jpg')).toEqual(JPEG.data)
    })

    it('drops the gradient behind a painted or torn picture, keeping it for others', async () => {
        // The frame's edge is filled in with the plain colour, so a gradient would show a box
        const gradient = async (coverage:CoverSchema['bg_image_coverage'], with_image:boolean) => {
            const {files} = await build(make_schema({bg_image_coverage: coverage,
                bg_color_gradient: true}), with_image ? JPEG : undefined, make_frame_fn(), FRAME_DATA)
            return binding(decoder.decode(files.get('_data.typ')), 'has_front_gradient')
        }
        expect(await gradient('painted', true)).toBe('false')
        expect(await gradient('torn', true)).toBe('false')
        expect(await gradient('feature', true)).toBe('true')
        expect(await gradient('painted', false)).toBe('true')
    })

    it('only frames the painted coverage', async () => {
        const frame_fn = make_frame_fn()
        const {files} = await build(make_schema({bg_image_coverage: 'full'}), JPEG, frame_fn, FRAME_DATA)
        expect(frame_fn).not.toHaveBeenCalled()
        expect(files.get('background.jpg')).toEqual(JPEG.data)
    })

    it('never frames a generated vector background', async () => {
        const frame_fn = make_frame_fn()
        const schema = make_schema({bg_image_coverage: 'painted', bg_vector_id: 'big-leaf-cluster'})
        const {files} = await build(schema, undefined, frame_fn, FRAME_DATA)
        expect(frame_fn).not.toHaveBeenCalled()
        expect(files.has('background.svg')).toBe(true)
    })

    it('prefers a supplied photo over a vector background id', async () => {
        const {files} = await build(make_schema({bg_vector_id: 'big-leaf-cluster'}), JPEG)
        expect(files.has('background.svg')).toBe(false)
        expect(files.get('background.jpg')).toEqual(JPEG.data)
    })

    it('tiles a raw SVG pattern, taking its aspect ratio from its own size', async () => {
        const pattern = '<svg width="20" height="10"><path fill="currentColor"/></svg>'
        const {files} = await build(make_schema({pattern, pattern_tile_mm: 40,
            pattern_color: 'hsl(10deg, 50%, 50%)'}))
        expect(decoder.decode(files.get('pattern.svg'))).toContain('fill="hsl(10, 50%, 50%)"')
        const data = decoder.decode(files.get('_data.typ'))
        expect(binding(data, 'pattern_tile_w')).toBe('40.0000mm')
        expect(binding(data, 'pattern_tile_h')).toBe('20.0000mm')
    })

    it('treats a raw SVG pattern with no size as square', async () => {
        const {files} = await build(make_schema({pattern: '<svg><path/></svg>', pattern_tile_mm: 30}))
        const data = decoder.decode(files.get('_data.typ'))
        expect(binding(data, 'pattern_tile_h')).toBe('30.0000mm')
    })
})


describe('build print options', () => {

    it('turns on the home-print margin only when asked', async () => {
        expect(binding(await build_data(make_schema()), 'home_print')).toBe('false')
        expect(binding(await build_data(make_schema({home_print_margin: true})), 'home_print'))
            .toBe('true')
    })
})
