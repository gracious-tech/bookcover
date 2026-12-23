
// End-to-end render tests: these actually spawn the typst binary and write real files.
//
// They need two things a bare checkout does not have — the typst CLI (.bin/setup_typst) and a
// populated fonts tree (.bin/download_fonts) — so the whole suite skips itself when either is
// missing rather than failing. Everything else in the repo's suites is pure and always runs.

import {describe, it, expect, beforeAll, afterAll} from 'vitest'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import sharp from 'sharp'
import {PDFDocument} from 'pdf-lib'

import {generate} from '../src/index.js'
import {resolve_dimensions, calculate_pixel_crop_regions, build, build_schema, cover_schema,
    make_blank_form_values, BORDER_IDS, faces_apart} from 'bookcover-core'

const exec_file = promisify(execFile)

const REPO = path.resolve(import.meta.dirname, '../..')
const ASSETS_DIR = path.join(REPO, 'assets')
const TYPST_PATH = path.join(REPO, '.bin', 'typst')

// Rendering a cover takes a few seconds per format on a cold font cache
const RENDER_TIMEOUT = 120_000

const SCHEMA = {
    title1: 'The',
    title2: 'Art of Code',
    title_position: 'top',
    subtitle: 'A journey through software craft',
    subtitle_position: 'middle',
    author: 'Alice Chen',
    author_position: 'bottom',
    blurb: 'A deep dive into the principles behind great software.',
    bg_color: 'hsl(237deg, 28%, 14%)',
    spine_color: 'hsl(234deg, 88%, 73%)',
    service_id: 'kdp',
    binding_type: 'paperback',
    ink_type: 'bw',
    paper_type: 'white',
    size_id: 'us_trade',
    page_count: 300,
    isbn: '978-3-16-148410-0',
}

const dims = resolve_dimensions(SCHEMA)
const have_typst = fsSync.existsSync(TYPST_PATH)
const have_fonts = fsSync.existsSync(path.join(ASSETS_DIR, 'fonts', 'manifest.json'))

// An empty input dir keeps generate() from auto-discovering a background image
let work_dir = ''

/** Render the sample cover into the work dir and return the result */
async function render(name:string, options:Record<string, unknown> = {}) {
    return generate({
        schema: SCHEMA,
        input_path: path.join(work_dir, 'input'),
        output_path: path.join(work_dir, name),
        assets_dir: ASSETS_DIR,
        typst_path: TYPST_PATH,
        ...options,
    })
}

/** The first bytes of a file, for format sniffing */
async function head(file:string, length:number):Promise<Uint8Array> {
    return new Uint8Array((await fs.readFile(file)).subarray(0, length))
}

/** Width and height in pixels from a PNG's IHDR chunk */
async function png_size(file:string):Promise<{width:number, height:number}> {
    const buf = await fs.readFile(file)
    return {width: buf.readUInt32BE(16), height: buf.readUInt32BE(20)}
}

/** A numeric attribute from an SVG root element */
function svg_attr(svg:string, name:string):number {
    return parseFloat(new RegExp(`${name}="([\\d.]+)`).exec(svg)![1])
}

beforeAll(async () => {
    work_dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookcover-test-'))
    await fs.mkdir(path.join(work_dir, 'input'))
})

afterAll(async () => {
    if (work_dir)
        await fs.rm(work_dir, {recursive: true, force: true})
})


describe.skipIf(!have_typst || !have_fonts)('rendering a cover', () => {

    it('writes a PDF', {timeout: RENDER_TIMEOUT}, async () => {
        const result = await render('cover.pdf')
        expect(result.output_path).toBe(path.join(work_dir, 'cover.pdf'))
        const magic = await head(result.output_path, 5)
        expect(new TextDecoder().decode(magic)).toBe('%PDF-')
        expect((await fs.stat(result.output_path)).size).toBeGreaterThan(1000)
    })

    it('writes an SVG sized to the full cover', {timeout: RENDER_TIMEOUT}, async () => {
        const result = await render('cover.svg', {format: 'svg'})
        const svg = await fs.readFile(result.output_path, 'utf8')
        expect(svg).toContain('<svg')
        // Typst emits pt; 1mm = 72/25.4pt
        const to_pt = (mm:number) => mm / 25.4 * 72
        expect(svg_attr(svg, 'width')).toBeCloseTo(to_pt(dims.cover_total_width.toNumber()), 0)
        expect(svg_attr(svg, 'height')).toBeCloseTo(to_pt(dims.cover_total_height.toNumber()), 0)
    })

    it('writes a PNG at the requested PPI', {timeout: RENDER_TIMEOUT}, async () => {
        const result = await render('cover.png', {format: 'png', ppi: 150})
        const signature = await head(result.output_path, 8)
        expect([...signature]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        const {width, height} = await png_size(result.output_path)
        const expected_w = dims.cover_total_width.toNumber() / 25.4 * 150
        const expected_h = dims.cover_total_height.toNumber() / 25.4 * 150
        expect(width).toBeCloseTo(expected_w, -0.5)
        expect(height).toBeCloseTo(expected_h, -0.5)
    })

    it('renders a cover whose text needs a Noto fallback', {timeout: RENDER_TIMEOUT}, async () => {
        // Exercises collect_all_fonts → resolve_font_dirs → typst actually finding the files
        const result = await render('multilingual.pdf', {
            schema: {...SCHEMA, title1: 'שלום', title2: '日本語', author: '홍길동'}})
        expect((await fs.stat(result.output_path)).size).toBeGreaterThan(1000)
    })

    it('renders every border round the front face', {timeout: RENDER_TIMEOUT}, async () => {
        // Each compiles, and draws something: pixels change against the same cover without one
        const plain = await sharp((await render('no_border.png', {format: 'png', ppi: 30}))
            .output_path).raw().toBuffer()
        for (const border of BORDER_IDS) {
            const result = await render(`border_${border}.png`, {format: 'png', ppi: 30,
                schema: {...SCHEMA, border, border_color: 'hsl(40deg, 60%, 60%)'}})
            const pixels = await sharp(result.output_path).raw().toBuffer()
            expect(pixels.equals(plain), border).toBe(false)
        }
    })
})


// Flattens the blurb's evaluated content back to plain text, so a test can compare what Typst
// actually made of the markup against the text the user typed
const BLURB_TEXT_PROBE = `#import "_data.typ": blurb
#let plain(it) = {
    if type(it) == str { it }
    else if it.func() == [ ].func() { " " }
    else if it.func() == parbreak { "\\n\\n" }
    else if it.func() == smartquote { if it.double { "\\"" } else { "'" } }
    else if it.has("text") { plain(it.text) }
    else if it.has("children") { it.children.map(plain).sum(default: "") }
    else if it.has("child") { plain(it.child) }
    else if it.has("body") { plain(it.body) }
    else { "" }
}
#metadata(plain(blurb)) <blurb_text>
`

/** A blurb document of one paragraph, from [text, mark?] pieces */
function blurb_doc(...pieces:[string, string?][]) {
    const content = pieces.map(([text, mark]) => ({type: 'text', text,
        ...mark ? {marks: [{type: mark}]} : {}}))
    return {type: 'doc', content: [{type: 'paragraph', content}]}
}

/** The schema a host would send for a blurb document, via the stored-form path */
function schema_with_blurb(blurb:ReturnType<typeof blurb_doc>) {
    return {...SCHEMA, blurb: build_schema({...make_blank_form_values(), blurb})['blurb']}
}

/** Run typst over the blurb probe beside a schema's _data.typ and return the blurb's text */
async function blurb_text(schema:Record<string, unknown>, dir:string):Promise<string> {
    const {files} = await build(cover_schema.parse(schema))
    await fs.mkdir(dir, {recursive: true})
    await fs.writeFile(path.join(dir, '_data.typ'), files.get('_data.typ')!)
    await fs.writeFile(path.join(dir, 'probe.typ'), BLURB_TEXT_PROBE)
    const {stdout} = await exec_file(TYPST_PATH, ['query', '--ignore-system-fonts',
        path.join(dir, 'probe.typ'), '<blurb_text>', '--field', 'value', '--one'])
    return JSON.parse(stdout) as string
}


describe.skipIf(!have_typst || !have_fonts)('blurb text straight after an embedded expression', () => {

    // Each case puts `(`, `[`, `.ident` or `;` right after a #text CJK span or a #mark[…]/#raw
    // call — all of which Typst would read as continuing the expression if it weren't ended
    const CASES:[string, [string, string?][]][] = [
        ['a CJK run then (', [['新改訳新約聖書(1965年版) — public domain']]],
        ['a CJK run then [', [['日本語[注]']]],
        ['a CJK run then .ident', [['日本語.example']]],
        ['a Korean run then (', [['값없이 받았으니(freely.giving/free)']]],
        ['a CJK run then a literal ;', [['日本語;続き']]],
        ['an underline then (', [['see', 'underline'], ['(p.1).end']]],
        ['inline code then .ident', [['x', 'code'], ['.y']]],
        ['CJK inside inline code', [['前 '], ['日本語', 'code']]],
    ]

    for (const [name, pieces] of CASES) {
        it(`renders ${name}`, {timeout: RENDER_TIMEOUT}, async () => {
            const schema = schema_with_blurb(blurb_doc(...pieces))
            const slug = name.replace(/\W+/g, '_')
            const result = await render(`seam_${slug}.pdf`, {schema})
            expect((await fs.stat(result.output_path)).size).toBeGreaterThan(1000)
            const text = await blurb_text(schema, path.join(work_dir, `probe_${slug}`))
            expect(text).toBe(pieces.map(([piece]) => piece).join(''))
        })
    }

    it('renders a CJK run then [ in markup passed straight in', {timeout: RENDER_TIMEOUT},
        async () => {
            // The form path escapes `[`, but a CoverSchema blurb is markup and may hold a bare one
            const schema = {...SCHEMA, blurb: '日本語[注]'}
            const result = await render('seam_markup_bracket.pdf', {schema})
            expect((await fs.stat(result.output_path)).size).toBeGreaterThan(1000)
            expect(await blurb_text(schema, path.join(work_dir, 'probe_markup_bracket')))
                .toBe('日本語[注]')
        })
})


describe.skipIf(!have_typst || !have_fonts)('a blurb with a line break', () => {

    const BREAK = {type: 'hardBreak'}
    const ONE = {type: 'text', text: 'One'}

    // The blurb goes straight into brackets, so a break it ends on mustn't disturb the closing one
    const CASES = {
        'between words': [ONE, BREAK, ONE],
        'at the end': [ONE, BREAK],
        'and nothing else': [BREAK],
    }

    for (const [name, content] of Object.entries(CASES)) {
        it(`renders one ${name}`, {timeout: RENDER_TIMEOUT}, async () => {
            const schema = schema_with_blurb({type: 'doc', content: [{type: 'paragraph', content}]})
            const result = await render(`break_${name.replaceAll(' ', '_')}.pdf`, {schema})
            expect((await fs.stat(result.output_path)).size).toBeGreaterThan(1000)
        })
    }
})


// The host's replacement as a host like Paper Bible writes it: one #[…]; block with blank lines,
// a direction of its own and escaped content (see BuildSchemaOptions.typst_substitutions)
const SUBSTITUTION = '#[#set text(dir: ltr)\nCopyright \\(c\\) 2026 _Host_\n\nLicensed 版权所有\n];'
const SUBSTITUTED_TEXT = 'Copyright (c) 2026 Host\n\nLicensed 版权所有'

describe.skipIf(!have_typst || !have_fonts)('a multi-paragraph typst substitution', () => {

    const para = (...content:object[]) => ({type: 'paragraph', content})
    const text = (value:string, mark?:string) => ({type: 'text', text: value,
        ...mark ? {marks: [{type: mark}]} : {}})
    const marker = (mark?:string) => text('AUTO-COPYRIGHT', mark)

    // Each case puts the marker in a context a bare newline in the replacement would break
    const CASES:[string, object, string][] = [
        ['alone in its paragraph', para(marker()), SUBSTITUTED_TEXT],
        // The newline before the block's `]` is a space, as anywhere in markup
        ['inside text, then (', para(text('See '), marker(), text('(below)')),
            `See ${SUBSTITUTED_TEXT} (below)`],
        ['inside bold', para(marker('bold')), SUBSTITUTED_TEXT],
        ['inside italic', para(marker('italic')), SUBSTITUTED_TEXT],
        ['in a list item', {type: 'bulletList', content: [
            {type: 'listItem', content: [para(marker())]}]}, SUBSTITUTED_TEXT],
        ['in a heading', {type: 'heading', attrs: {level: 2}, content: [marker()]},
            SUBSTITUTED_TEXT],
        ['in a quote', {type: 'blockquote', content: [para(marker())]}, SUBSTITUTED_TEXT],
        ['in an RTL paragraph', para(text('שלום '), marker()), `שלום ${SUBSTITUTED_TEXT}`],
    ]

    for (const [name, block, expected] of CASES) {
        it(`renders the marker ${name}`, {timeout: RENDER_TIMEOUT}, async () => {
            const form = {...make_blank_form_values(), blurb: {type: 'doc', content: [block]}}
            const blurb = build_schema(form, undefined,
                {typst_substitutions: {'AUTO-COPYRIGHT': SUBSTITUTION}})['blurb']
            const schema = {...SCHEMA, blurb}
            const slug = name.replace(/\W+/g, '_')
            const result = await render(`subst_${slug}.pdf`, {schema})
            expect((await fs.stat(result.output_path)).size).toBeGreaterThan(1000)
            const rendered = await blurb_text(schema, path.join(work_dir, `subst_probe_${slug}`))
            expect(rendered.trim()).toBe(expected)
        })
    }
})


/** How many text runs and images an SVG cover draws (Typst emits one typst-text group per run
 *  and nothing at all for hidden content) */
function drawn_counts(svg:string):{text:number, images:number} {
    return {
        text: svg.match(/class="typst-text"/g)?.length ?? 0,
        images: svg.match(/<image\b/g)?.length ?? 0,
    }
}


describe.skipIf(!have_typst || !have_fonts)('blurb spacing', () => {

    const BLURBS = {
        'the lines of one paragraph': blurb_doc(['A deep dive into great software. '.repeat(12)]),
        'one-line paragraphs': {type: 'doc', content: ['One', 'Two', 'Three'].flatMap(
            text => blurb_doc([text]).content)},
    }

    for (const [name, blurb] of Object.entries(BLURBS)) {
        it(`spreads out ${name}`, {timeout: RENDER_TIMEOUT}, async () => {
            const heights = []
            for (const blurb_spacing of [0.5, 1, 2]) {
                const schema = {...schema_with_blurb(blurb), blurb_spacing,
                    blurb_color: 'hsl(0deg, 100%, 50%)', bg_color: 'hsl(0deg, 0%, 100%)'}
                const result = await render(`${name.replaceAll(' ', '_')}_${blurb_spacing}.png`,
                    {format: 'png', ppi: 100, schema})
                heights.push((await colour_bounds(result.output_path, schema, RED, 100, 'back'))
                    .height)
            }
            expect(heights[1]).toBeGreaterThan(heights[0] * 1.2)
            expect(heights[2]).toBeGreaterThan(heights[1] * 1.2)
        })
    }
})


describe.skipIf(!have_typst || !have_fonts)('an icon stacked with the front text', () => {

    // The front's position boxes are laid out twice, drawing the icon then the text, with
    // everything else hidden in each pass (see cover.typ). Anything not hidden in one pass would
    // be drawn twice, which looks the same but duplicates text in the PDF for search, copying
    // and screen readers. SCHEMA has text in every box, so each position shares one with text
    for (const icon_position of ['top', 'middle', 'bottom']) {
        it(`draws each text run and the icon once, in the ${icon_position} box`,
            {timeout: RENDER_TIMEOUT}, async () => {
                const plain = await render(`stack_none_${icon_position}.svg`, {format: 'svg'})
                const with_icon = await render(`stack_icon_${icon_position}.svg`, {format: 'svg',
                    schema: {...SCHEMA, icon_id: 'builtin:cross', icon_position}})
                const before = drawn_counts(await fs.readFile(plain.output_path, 'utf8'))
                const after = drawn_counts(await fs.readFile(with_icon.output_path, 'utf8'))
                expect(before.text).toBeGreaterThan(0)
                expect(after).toEqual({text: before.text, images: before.images + 1})
            })
    }
})


describe.skipIf(!have_typst || !have_fonts)('splitting a rendered cover', () => {

    it('writes three SVG panels, each cropped to its own region',
        {timeout: RENDER_TIMEOUT}, async () => {
            const result = await render('split.svg', {format: 'svg', split: true})
            expect(result.split_paths).toBeDefined()
            const {front, back, spine} = result.split_paths!
            for (const file of [front, back, spine!])
                expect(fsSync.existsSync(file), file).toBe(true)

            const to_pt = (mm:number) => mm / 25.4 * 72
            const front_svg = await fs.readFile(front, 'utf8')
            expect(svg_attr(front_svg, 'width'))
                .toBeCloseTo(to_pt(dims.cover_region_front.w.toNumber()), 1)
            // The spine panel is much narrower than a face
            const spine_svg = await fs.readFile(spine!, 'utf8')
            expect(svg_attr(spine_svg, 'width')).toBeLessThan(svg_attr(front_svg, 'width'))
        })

    it('writes PNG panels cropped to the pixel regions',
        {timeout: RENDER_TIMEOUT}, async () => {
            const ppi = 150
            const result = await render('split.png', {format: 'png', ppi, split: true})
            const regions = calculate_pixel_crop_regions(dims, ppi)
            const by_label = (label:string) => regions.find(r => r.label === label)!
            for (const label of ['front', 'back', 'spine'] as const) {
                const file = result.split_paths![label]!
                const {width, height} = await png_size(file)
                expect(width, label).toBe(by_label(label).width)
                expect(height, label).toBe(by_label(label).height)
            }
        })

    it('writes a CropBox-cropped PDF per panel beside the full cover',
        {timeout: RENDER_TIMEOUT}, async () => {
            const result = await render('split.pdf', {split: true})
            expect(fsSync.existsSync(result.output_path)).toBe(true)
            const {front, back, spine} = result.split_paths!
            expect([front, back, spine]).toEqual(['front', 'back', 'spine']
                .map(label => path.join(work_dir, `split_${label}.pdf`)))
            for (const file of [front, back, spine!]) {
                const pdf = await fs.readFile(file, 'latin1')
                expect(pdf.startsWith('%PDF-'), file).toBe(true)
                expect(pdf, file).toContain('/CropBox')
            }
        })

    it('writes the front and back as two PDF pages, each with bleed all round, and no spine',
        {timeout: RENDER_TIMEOUT}, async () => {
            const to_pt = (mm:number) => mm / 25.4 * 72
            const pdf = await PDFDocument.load(
                await fs.readFile((await render('pages.pdf', {pdf_pages: true})).output_path))
            const [front, back] = pdf.getPages().map(page => page.getMediaBox())
            // The sample cover has a spine, which gets no page of its own: the faces are cut from
            // the layout with them apart (see faces_apart)
            expect(dims.cover_has_spine).toBe(true)
            expect(pdf.getPageCount()).toBe(2)
            const bleed = dims.cover_bleed.toNumber()
            expect(bleed).toBeGreaterThan(0)
            const apart = faces_apart(dims)
            for (const [box, region] of [[front, apart.cover_region_front],
                    [back, apart.cover_region_back]] as const) {
                expect(box?.x).toBeCloseTo(to_pt(region.x.toNumber() - bleed), 0)
                expect(box?.y).toBeCloseTo(0, 0)
                expect(box?.width).toBeCloseTo(to_pt(region.w.toNumber() + bleed * 2), 0)
                expect(box?.height).toBeCloseTo(to_pt(region.h.toNumber() + bleed * 2), 0)
            }
        })

    it('leaves out the spine panel for a cover without a spine', {timeout: RENDER_TIMEOUT},
        async () => {
            // A saddle-stitched booklet has no spine for a panel to come from
            const schema = {...SCHEMA, service_id: 'lulu', binding_type: 'paperback_stitch',
                size_id: 'digest', page_count: 32, ink_type: 'bw', paper_type: 'white'}
            const result = await render('nospine.svg', {schema, format: 'svg', split: true})
            expect(result.split_paths?.spine).toBeUndefined()
            expect(fsSync.existsSync(path.join(work_dir, 'nospine_spine.svg'))).toBe(false)
        })
})


describe.skipIf(!have_typst || !have_fonts)('rendering a background image', () => {

    it('embeds a background.png found in the input dir', {timeout: RENDER_TIMEOUT}, async () => {
        const input_path = path.join(work_dir, 'input_with_image')
        await fs.mkdir(input_path, {recursive: true})
        const png = await sharp({create: {width: 64, height: 96, channels: 3,
            background: {r: 200, g: 40, b: 40}}}).png().toBuffer()
        await fs.writeFile(path.join(input_path, 'background.png'), png)
        const result = await render('with_image.svg', {format: 'svg', input_path})
        expect(await fs.readFile(result.output_path, 'utf8')).toContain('data:image/png;base64,')
    })

    // A picture that reaches the front's edges runs out into the bleed there (round the whole
    // spread for a full wrap), so trimming can't leave a sliver of background colour. Checked a
    // pixel in from each edge, since the cover isn't a whole number of pixels across
    const BLEED_CASES = [['full', 'straight'], ['front', 'straight'], ['front_partial', 'straight'],
        ['front_partial', 'slant'], ['front_partial', 'wave']] as const
    for (const [coverage, edge] of BLEED_CASES) {
        it(`runs a ${coverage} picture into the bleed (${edge} edge)`, {timeout: RENDER_TIMEOUT},
            async () => {
                const input_path = path.join(work_dir, 'input_bleed')
                await fs.mkdir(input_path, {recursive: true})
                const png = await sharp({create: {width: 60, height: 40, channels: 3,
                    background: {r: 255, g: 0, b: 0}}}).png().toBuffer()
                await fs.writeFile(path.join(input_path, 'background.png'), png)
                const schema = {...SCHEMA, bg_color: 'hsl(0deg, 0%, 100%)', subtitle: '',
                    author: '', bg_image_coverage: coverage, bg_image_edge: edge,
                    bg_image_edge_lines: true}
                const result = await render(`bleed_${coverage}_${edge}.png`, {format: 'png',
                    ppi: 100, input_path, schema})
                const {data, info} = await sharp(result.output_path).removeAlpha().raw()
                    .toBuffer({resolveWithObject: true})
                const is_red = (x:number, y:number) => {
                    const i = (y * info.width + x) * 3
                    return data[i]! > 240 && data[i + 1]! < 15 && data[i + 2]! < 15
                }
                // The bottom-right corner, the right edge low on the front, and the bottom edge
                // just past the spine
                const [right, bottom] = [info.width - 2, info.height - 2]
                expect(is_red(right, bottom)).toBe(true)
                expect(is_red(right, Math.round(info.height * 0.8))).toBe(true)
                expect(is_red(Math.round(info.width * 0.6), bottom)).toBe(true)
                // A picture over the whole front reaches its top too, and a full wrap the back's
                if (coverage !== 'front_partial')
                    expect(is_red(right, 1)).toBe(true)
                if (coverage === 'full') {
                    expect(is_red(1, 1)).toBe(true)
                    expect(is_red(1, bottom)).toBe(true)
                }
            })
    }

    // A two-thirds picture and the lines along its top edge stop at the spine fold: a wave's
    // shape once closed with a curve that bowed out across the spine
    for (const [edge, align] of [['straight', 'center'], ['slant', 'right'], ['slant', 'left'],
        ['wave', 'left'], ['wave', 'right']] as const) {
        it(`keeps a two-thirds picture off the spine (${edge} edge, ${align} title)`,
            {timeout: RENDER_TIMEOUT}, async () => {
                const input_path = path.join(work_dir, 'input_spine')
                await fs.mkdir(input_path, {recursive: true})
                const png = await sharp({create: {width: 60, height: 40, channels: 3,
                    background: {r: 255, g: 0, b: 0}}}).png().toBuffer()
                await fs.writeFile(path.join(input_path, 'background.png'), png)
                const schema = {...SCHEMA, bg_color: 'hsl(0deg, 0%, 100%)', spine_color: undefined,
                    title1: '', title2: '', subtitle: '', author: '', spine_title: '',
                    spine_author: '', bg_image_coverage: 'front_partial', bg_image_edge: edge,
                    bg_image_edge_lines: true, title_alignment: align}
                const result = await render(`spine_${edge}_${align}.png`, {format: 'png', ppi: 60,
                    input_path, schema})
                const spine = calculate_pixel_crop_regions(resolve_dimensions(schema), 60)
                    .find(region => region.label === 'spine')!
                const {data, info} = await sharp(result.output_path).removeAlpha().raw()
                    .toBuffer({resolveWithObject: true})
                // Every spine pixel short of the fold's anti-aliased column stays white
                let coloured = 0
                for (let y = 0; y < info.height; y++) {
                    for (let x = spine.x; x < spine.x + spine.width - 1; x++) {
                        const i = (y * info.width + x) * 3
                        if (data[i]! < 240 || data[i + 1]! < 240 || data[i + 2]! < 240)
                            coloured++
                    }
                }
                expect(coloured).toBe(0)
            })
    }

    // Painted/feature insets keep the image's own aspect ratio inside their box
    for (const coverage of ['painted', 'feature', 'torn'] as const) {
        for (const [shape, img_w, img_h] of [['wide', 300, 100], ['tall', 100, 300]] as const) {
            it(`keeps a ${shape} image's aspect ratio in a ${coverage} inset`,
                {timeout: RENDER_TIMEOUT}, async () => {
                    const input_path = path.join(work_dir, `input_${shape}`)
                    await fs.mkdir(input_path, {recursive: true})
                    const png = await sharp({create: {width: img_w, height: img_h, channels: 3,
                        background: {r: 255, g: 0, b: 0}}}).png().toBuffer()
                    await fs.writeFile(path.join(input_path, 'background.png'), png)
                    const result = await render(`${coverage}_${shape}.png`, {format: 'png',
                        ppi: 100, input_path, schema: {...SCHEMA, bg_image_coverage: coverage}})
                    const box = await red_bbox(result.output_path)
                    // Within a pixel or two of the source's 3:1 or 1:3 (feature's corners
                    // are rounded but its bounding box is not)
                    expect(box.width / box.height).toBeCloseTo(img_w / img_h, 1)
                })
        }
    }
})


/** Bounding box of the pure-red pixels in a rendered PNG */
async function red_bbox(file:string):Promise<{width:number, height:number}> {
    const {data, info} = await sharp(file).removeAlpha().raw().toBuffer({resolveWithObject: true})
    let [min_x, min_y, max_x, max_y] = [Infinity, Infinity, -1, -1]
    for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
            const i = (y * info.width + x) * 3
            if (data[i] > 240 && data[i + 1] < 15 && data[i + 2] < 15) {
                min_x = Math.min(min_x, x)
                min_y = Math.min(min_y, y)
                max_x = Math.max(max_x, x)
                max_y = Math.max(max_y, y)
            }
        }
    }
    return {width: max_x - min_x + 1, height: max_y - min_y + 1}
}


describe.skipIf(!have_typst || !have_fonts)('failure handling', () => {

    it('rejects an invalid schema before spawning typst', async () => {
        await expect(render('bad.pdf', {schema: {...SCHEMA, bg_color: 'red'}})).rejects.toThrow()
    })

    it('reports a missing typst binary rather than writing a broken file', async () => {
        // A failed render deliberately preserves its work dir for debugging, so the path is
        // captured off the log and cleaned up here rather than left behind in the temp dir
        const logged:string[] = []
        const original = console.error
        console.error = (...args:unknown[]) => logged.push(args.join(' '))
        try {
            await expect(render('missing.pdf', {typst_path: '/nonexistent/typst'})).rejects.toThrow()
        } finally {
            console.error = original
        }
        for (const line of logged) {
            const preserved = /(\/\S*paper_cover_\S+)/.exec(line)?.[1]
            if (preserved)
                await fs.rm(preserved, {recursive: true, force: true})
        }
    })
})


/** Bounds of the pixels close to a pure colour in a rendered PNG, within the front or back panel */
async function colour_bounds(file:string, schema:Record<string, unknown>, rgb:[number, number, number],
    ppi:number, label:'front' | 'back' = 'front',
):Promise<{top:number, bottom:number, height:number}> {
    const face = calculate_pixel_crop_regions(resolve_dimensions(schema), ppi)
        .find(region => region.label === label)!
    const {data, info} = await sharp(file).removeAlpha().raw().toBuffer({resolveWithObject: true})
    let [top, bottom] = [Infinity, -1]
    for (let y = face.y; y < face.y + face.height; y++) {
        for (let x = face.x; x < face.x + face.width; x++) {
            const i = (y * info.width + x) * 3
            if (rgb.every((value, c) => Math.abs(data[i + c] - value) < 20)) {
                top = Math.min(top, y)
                bottom = Math.max(bottom, y)
            }
        }
    }
    return {top, bottom, height: bottom - top + 1}
}

/** Per column of the front panel, the lowest pixel close to one colour and the highest close to
 *  another (undefined where a column has none), for checking text clears a shaped edge */
async function column_extents(file:string, schema:Record<string, unknown>, ppi:number,
    above:[number, number, number], below:[number, number, number],
):Promise<{above_bottom:number | undefined, below_top:number | undefined}[]> {
    const front = calculate_pixel_crop_regions(resolve_dimensions(schema), ppi)
        .find(region => region.label === 'front')!
    const {data, info} = await sharp(file).removeAlpha().raw().toBuffer({resolveWithObject: true})
    const near = (i:number, rgb:[number, number, number]) =>
        rgb.every((value, c) => Math.abs(data[i + c] - value) < 20)
    const columns = []
    for (let x = front.x; x < front.x + front.width; x++) {
        let [above_bottom, below_top]:(number | undefined)[] = [undefined, undefined]
        for (let y = front.y; y < front.y + front.height; y++) {
            const i = (y * info.width + x) * 3
            if (near(i, above))
                above_bottom = y
            if (below_top === undefined && near(i, below))
                below_top = y
        }
        columns.push({above_bottom, below_top})
    }
    return columns
}

const RED:[number, number, number] = [255, 0, 0]
const BLUE:[number, number, number] = [0, 0, 255]
const GREEN:[number, number, number] = [0, 255, 0]


describe.skipIf(!have_typst || !have_fonts)('laying the faces apart for separate pages', () => {

    const PPI = 100

    // The sample cover with a red picture on a white background and nothing else drawn, its faces
    // laid apart as for pages (see faces_apart). Its spine colour and text would show in the gap
    // if anything still drew them there
    const apart_schema = (coverage:string, edge = 'straight', align = 'left') => ({...SCHEMA,
        bg_color: 'hsl(0deg, 0%, 100%)', title1: '', title2: '', subtitle: '', author: '',
        blurb: '', isbn: undefined, bg_image_coverage: coverage, bg_image_edge: edge,
        bg_image_edge_lines: true, title_alignment: align})

    // Render the faces-apart layout build() gives pages straight to a PNG
    async function render_apart(schema:Record<string, unknown>, name:string)
            :Promise<{data:Buffer, width:number}> {
        const png = await sharp({create: {width: 60, height: 40, channels: 3,
            background: {r: 255, g: 0, b: 0}}}).png().toBuffer()
        const {files} = await build(cover_schema.parse(schema),
            {data: new Uint8Array(png), ext: '.png'}, undefined, undefined, undefined, null, true)
        const dir = path.join(work_dir, name)
        await fs.mkdir(dir, {recursive: true})
        for (const [file, bytes] of files)
            await fs.writeFile(path.join(dir, file), bytes)
        const out = path.join(dir, 'cover.png')
        await exec_file(TYPST_PATH, ['compile', '--ignore-system-fonts', '--ppi', String(PPI),
            path.join(dir, 'cover.typ'), out])
        const {data, info} = await sharp(out).removeAlpha().raw().toBuffer({resolveWithObject: true})
        return {data, width: info.width}
    }

    // Whether every pixel down a column between two heights (fractions of the cover's) is red
    // or white, the column given in mm from the cover's left
    const column_is = (image:{data:Buffer, width:number}, x_mm:number, colour:'red'|'white',
            from:number, to:number, height:number) => {
        const x = Math.round(x_mm / 25.4 * PPI)
        for (let y = Math.round(height * from); y < Math.round(height * to); y++) {
            const i = (y * image.width + x) * 3
            const [r, g, b] = [image.data[i]!, image.data[i + 1]!, image.data[i + 2]!]
            const ok = colour === 'red' ? r > 240 && g < 15 && b < 15 : r > 240 && g > 240 && b > 240
            if (!ok)
                return false
        }
        return true
    }

    const CASES = [['front', 'straight', 'left'], ['front_partial', 'straight', 'left'],
        ['front_partial', 'slant', 'left'], ['front_partial', 'slant', 'right'],
        ['front_partial', 'wave', 'left'], ['front_partial', 'wave', 'right']] as const
    for (const [coverage, edge, align] of CASES) {
        it(`gives each page its own face's artwork as inner bleed (${coverage}, ${edge} edge,`
                + ` ${align} title)`, {timeout: RENDER_TIMEOUT}, async () => {
            const schema = apart_schema(coverage, edge, align)
            const dims = faces_apart(resolve_dimensions(schema))
            const image = await render_apart(schema, `apart_${coverage}_${edge}_${align}`)
            const height = Math.round(dims.cover_total_height.toNumber() / 25.4 * PPI)
            const bleed = dims.cover_bleed.toNumber()
            const front_x = dims.cover_region_front.x.toNumber()
            const back_end = dims.cover_region_back.x.plus(dims.cover_region_back.w).toNumber()
            // Low on the cover, where every picture style reaches: the front page's inner bleed
            // (just left of its face) is picture, the back page's (just right of its own) is the
            // background, a pixel in from each side of the strip
            const low = [0.75, 0.95] as const
            expect(column_is(image, front_x - bleed + 0.5, 'red', ...low, height)).toBe(true)
            expect(column_is(image, front_x - 0.5, 'red', ...low, height)).toBe(true)
            expect(column_is(image, back_end + 0.5, 'white', 0, 1, height)).toBe(true)
            expect(column_is(image, back_end + bleed - 0.5, 'white', 0, 1, height)).toBe(true)
            // A front-only picture runs the whole height of its inner bleed
            if (coverage === 'front')
                expect(column_is(image, front_x - bleed + 0.5, 'red', 0, 1, height)).toBe(true)
        })
    }
})


describe.skipIf(!have_typst || !have_fonts)('fitting the title', () => {

    // Capitals only, so every line's ink is exactly cap height tall
    const LINES = {
        bg_color: 'hsl(0deg, 0%, 100%)',
        subtitle: '', author: '',
        title1: 'HHH', title1_size: 1.5, title1_color: 'hsl(0deg, 100%, 50%)',
        title2: 'HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH', title2_size: 1.5,
        title2_color: 'hsl(240deg, 100%, 50%)',
        title3: 'HH', title3_size: 0.75, title3_color: 'hsl(120deg, 100%, 50%)',
    }

    it('shrinks each line on its own by default', {timeout: RENDER_TIMEOUT}, async () => {
        const schema = {...SCHEMA, ...LINES}
        const result = await render('apart.png', {format: 'png', ppi: 100, schema})
        const short = await colour_bounds(result.output_path, schema, RED, 100)
        const long = await colour_bounds(result.output_path, schema, BLUE, 100)
        // The long line shrinks to fit; the short one keeps its size
        expect(short.height).toBeGreaterThan(long.height * 2)
    })

    it('keeps the lines\' relative sizes with title_shrink_together', {timeout: RENDER_TIMEOUT},
        async () => {
            const schema = {...SCHEMA, ...LINES, title_shrink_together: true}
            // At a resolution where the small line is tall enough to measure its ratio
            const result = await render('together.png', {format: 'png', ppi: 300, schema})
            const short = await colour_bounds(result.output_path, schema, RED, 300)
            const long = await colour_bounds(result.output_path, schema, BLUE, 300)
            const small = await colour_bounds(result.output_path, schema, GREEN, 300)
            // The two largest lines stay one size, and the small line half of it, within the
            // pixel or two anti-aliasing adds
            expect(Math.abs(short.height - long.height)).toBeLessThanOrEqual(2)
            expect(small.height / short.height).toBeCloseTo(0.5, 1)
        })

    it('shrinks a top title that would reach into a lower-two-thirds picture',
        {timeout: RENDER_TIMEOUT}, async () => {
            const input_path = path.join(work_dir, 'input_band')
            await fs.mkdir(input_path, {recursive: true})
            const png = await sharp({create: {width: 60, height: 40, channels: 3,
                background: {r: 0, g: 0, b: 255}}}).png().toBuffer()
            await fs.writeFile(path.join(input_path, 'background.png'), png)
            // Three big red lines, far taller than the band above the picture
            const schema = {...SCHEMA, bg_color: 'hsl(0deg, 0%, 100%)', bg_image_coverage: 'front_partial',
                subtitle: '', author: '', title_position: 'top', title_spacing: 6,
                title1: 'HH', title2: 'HH', title3: 'HH', title1_size: 2, title2_size: 2,
                title3_size: 2, title1_color: 'hsl(0deg, 100%, 50%)'}
            const result = await render('band.png', {format: 'png', ppi: 100, input_path, schema})
            const title = await colour_bounds(result.output_path, schema, RED, 100)
            const picture = await colour_bounds(result.output_path, schema, BLUE, 100)
            expect(title.bottom).toBeLessThan(picture.top)
            // Still three lines' worth of title, not shrunk to nothing
            expect(title.height).toBeGreaterThan((picture.top - title.top) / 2)
        })

    // A shaped top edge is deep on one side: a slant on the right as drawn, a wave on the left,
    // mirrored to follow the title. Its picture starts higher at the shallow end, and the title
    // keeps clear of the edge in every column it's drawn across
    for (const [edge, align, deep] of [['slant', 'right', 'right'], ['slant', 'left', 'left'],
        ['wave', 'left', 'left'], ['wave', 'right', 'right']] as const) {
        it(`cuts a two-thirds picture along a ${edge}, deep on the ${deep} under a ${align} title`,
            {timeout: RENDER_TIMEOUT}, async () => {
                const input_path = path.join(work_dir, 'input_edge')
                await fs.mkdir(input_path, {recursive: true})
                const png = await sharp({create: {width: 60, height: 40, channels: 3,
                    background: {r: 0, g: 0, b: 255}}}).png().toBuffer()
                await fs.writeFile(path.join(input_path, 'background.png'), png)
                const schema = {...SCHEMA, bg_color: 'hsl(0deg, 0%, 100%)',
                    bg_image_coverage: 'front_partial', bg_image_edge: edge, subtitle: '',
                    author: '', title_position: 'top', title_alignment: align, title_spacing: 6,
                    title1: 'HHHH', title2: 'HHHHHHHH', title3: '', title1_size: 2,
                    title2_size: 2, title1_color: 'hsl(0deg, 100%, 50%)',
                    title2_color: 'hsl(0deg, 100%, 50%)'}
                const file = `edge_${edge}_${align}.png`
                const result = await render(file, {format: 'png', ppi: 60, input_path, schema})
                const columns = await column_extents(result.output_path, schema, 60, RED, BLUE)
                // Clear of the trim edges' anti-aliasing and the bleed
                const [left, right] = [columns[2]!, columns[columns.length - 3]!]
                const [shallow, deep_side] = deep === 'right' ? [left, right] : [right, left]
                expect(deep_side.below_top! - shallow.below_top!).toBeGreaterThan(20)
                const drawn = columns.filter(column => column.above_bottom !== undefined)
                expect(drawn.length).toBeGreaterThan(columns.length / 3)
                for (const column of drawn)
                    expect(column.above_bottom!).toBeLessThan(column.below_top!)
            })
    }
})
