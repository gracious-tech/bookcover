
// Node.js cover generator — writes typst files to disk and compiles to PDF, SVG, or PNG

import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import * as os from 'node:os'
import * as crypto from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {build, cover_schema, split_svg, split_png, split_pdf,
    collect_all_fonts, analyze_pixel_regions, get_builtin_bg_regions,
    resolve_dimensions, is_framed_coverage, frame_orientation, contain_size, FRAME_FILES,
    FRAMES_DIR} from 'bookcover-core'
import type {OutputFormat, FrameImageFn} from 'bookcover-core'
import type {CoverSchema, ImageRegions, GetDimensionsResult} from 'bookcover-core'
import {load_fonts_dir, write_custom_fonts,
    resolve_font_dirs as resolve_font_dirs_generic} from 'typst-fonts/node'
import type {CustomFont} from 'typst-fonts'
import sharp from 'sharp'

export type {CoverSchema, TitlePosition, FontConfig,
    OutputFormat, SplitResult, PatternDef} from 'bookcover-core'
export type {BundledFont, CustomFont} from 'typst-fonts'
export {get_fonts, get_bundled_font} from 'typst-fonts'
export {list_patterns, collect_fonts, collect_all_fonts, default_spine_title} from 'bookcover-core'

// Builtin background lookups by filename (the ID a host stores), for colors and original pixel size
export {get_builtin_bg, get_builtin_bg_regions, BG_PREVIEW_DIR} from 'bookcover-core'
export type {BuiltinBg} from 'bookcover-core'

// Form state + form->schema conversion, so hosts can derive the renderable schema server-side
export {make_blank_form_values, upgrade_record, build_schema, curly_quotes,
    parse_font_family, find_pattern, derive_colors, hex_override_to_hsl} from 'bookcover-core'
export type {FormState, EmbedFormState, CustomFontStyle, BuildSchemaOptions, ImageRegions}
    from 'bookcover-core'

// Default assets root: the repo's top-level assets/ directory (typst templates in docs/,
// fonts/, etc — the same tree deployed to the public assets bucket), resolved relative to the
// installed bookcover-core package. Only valid in this repo's workspace layout — npm
// consumers must pass assets_dir instead (see README)
const ASSETS_BASE = path.join(
    path.dirname(fileURLToPath(import.meta.resolve('bookcover-core'))),
    '..', '..', 'assets',
)

// Image extensions to try when auto-discovering a background image
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp']

// File extension for each output format
const FORMAT_EXT:Record<OutputFormat, string> = {pdf: 'pdf', svg: 'svg', png: 'png'}

export interface GenerateOptions {
    schema:unknown
    input_path:string
    output_path:string
    // Output format: 'pdf' (default), 'svg', or 'png'
    format?:OutputFormat
    // PPI for PNG output (default 144)
    ppi?:number
    // Whether to split the result into front/back/spine panels
    split?:boolean
    // For PDF output: write the front and back as two pages (no spine), each with bleed all
    // round, instead of the wraparound — for printing them separately. The faces are laid apart
    // first (see faces_apart), so each page's inner bleed carries its own face's artwork
    pdf_pages?:boolean
    // Root of the static assets tree, containing at least docs/ (the typst templates) and
    // fonts/ (default: the repo-local assets/ dir — see the README for how to obtain a copy)
    assets_dir?:string
    // Root of the fonts tree, if kept outside assets_dir (default: <assets_dir>/fonts)
    fonts_dir?:string
    // Path to the typst CLI binary (default: 'typst' resolved from PATH)
    typst_path?:string
    // User-uploaded font families (bytes + sniffed style), e.g. from the widget's embed
    // protocol — written to the work dir and scanned by typst alongside the fonts tree
    custom_fonts?:CustomFont[]
    // Pre-sampled colors from the background image (see analyze_image_regions), for callers
    // that already have them cached. When omitted, generate() samples the resolved background
    // image itself; pass null explicitly to skip auto-coloring even though an image is present.
    image_regions?:ImageRegions | null
    // Filename of the builtin background the image is (e.g. 'beach.jpg', as reported in the embed
    // protocol's bg_image_builtin). When image_regions is omitted, colors come from that builtin's
    // baked regions, whichever copy of it is being rendered — see get_builtin_bg_regions
    image_builtin?:string
}

export interface GenerateResult {
    // Path to the main (full cover) output file
    output_path:string
    // Paths to split panel files (only present when split is true and format is svg/png)
    split_paths?:{front:string, back:string, spine?:string}
}

/** Find a background image in input_path, explicit filename or auto-discovered */
async function find_background_image(
    input_path:string,
    explicit_name:string | undefined,
):Promise<{full_path:string, ext:string} | null> {
    if (explicit_name) {
        const full_path = path.join(input_path, explicit_name)
        await fs.access(full_path)
        return {full_path, ext: path.extname(explicit_name).toLowerCase()}
    }

    for (const ext of IMAGE_EXTS) {
        const full_path = path.join(input_path, `background${ext}`)
        try {
            await fs.access(full_path)
            return {full_path, ext}
        }
        catch {
            // not found, try next
        }
    }
    return null
}

// Downscale target (longest edge, px) for a live pixel decode — plenty of resolution for a
// dominant-color read while keeping the pixel scan cheap
const IMAGE_REGIONS_MAX_DIM = 400

/**
 * Sample a background image's dominant colors, under both interpretations at once — see
 * analyze_pixel_regions for what `dims` does. Always decodes via sharp — a builtin background's
 * baked regions come from get_builtin_bg_regions() by its ID instead. Exported so hosts can
 * sample ahead of generate() and pass the result back in via GenerateOptions.image_regions.
 */
export async function analyze_image_regions(
    data:Uint8Array,
    dims:GetDimensionsResult | null,
):Promise<ImageRegions> {
    const buf = Buffer.from(data)
    const meta = await sharp(buf).metadata()
    if (!meta.width || !meta.height) throw new Error('[generator-node] Could not read image dimensions')
    const scale = Math.min(1, IMAGE_REGIONS_MAX_DIM / Math.max(meta.width, meta.height))
    const w = Math.max(1, Math.round(meta.width * scale))
    const h = Math.max(1, Math.round(meta.height * scale))
    const {data: pixels} = await sharp(buf).resize(w, h).ensureAlpha().raw()
        .toBuffer({resolveWithObject: true})
    const rgba = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength)
    return analyze_pixel_regions(rgba, w, h, dims)
}

// Resolve the on-disk font directories a schema needs, via typst-fonts/node — one per family,
// curated fonts under fonts_root/<family>/, Noto fallback families under
// fonts_root/_noto/<family>/. Passed to typst as one --font-path per directory so it only
// scans the fonts actually referenced, instead of the whole fonts/ tree (which can hold
// 150+ MB of Noto CJK fallback fonts).
function resolve_font_dirs(schema:CoverSchema, fonts_root:string):string[] {
    return resolve_font_dirs_generic(fonts_root, collect_all_fonts(schema))
}

// Load the curated font manifest once per fonts root — every function that resolves fonts
// (collect_all_fonts, resolve_font_dirs, ...) requires this to have run first
const fonts_loaded = new Map<string, Promise<void>>()
function ensure_fonts_loaded(fonts_root:string):Promise<void> {
    let loaded = fonts_loaded.get(fonts_root)
    if (!loaded) {
        loaded = load_fonts_dir(fonts_root)
        fonts_loaded.set(fonts_root, loaded)
    }
    return loaded
}

/** Spawn typst compile in the given directory with the specified format */
async function run_typst(
    work_dir:string,
    format:OutputFormat,
    ppi:number,
    font_dirs:string[] = [],
    typst_path = 'typst',
):Promise<void> {
    const ext = FORMAT_EXT[format]
    // Only the fonts given, as in the browser (generator-web loads no others): the machine's own
    // fonts and Typst's embedded ones would otherwise quietly fill in for missing glyphs, so a
    // cover could render here with characters the browser can't draw
    const args = ['compile', '--ignore-system-fonts', '--ignore-embedded-fonts']

    // One font path per needed family's directory (typst accepts --font-path repeated)
    for (const font_dir of font_dirs) {
        args.push('--font-path', font_dir)
    }

    args.push('cover.typ', `_output.${ext}`)

    // PNG format accepts a --ppi flag for resolution
    if (format === 'png') {
        args.push('--ppi', String(ppi))
    }

    return new Promise((resolve, reject) => {
        const proc = spawn(typst_path, args, {
            cwd: work_dir,
            stdio: ['ignore', 'ignore', 'pipe'],
        })

        const stderr_lines:string[] = []
        proc.stderr.on('data', (chunk:Buffer) => {
            stderr_lines.push(chunk.toString())
        })

        proc.on('close', (code) => {
            if (code === 0) {
                resolve()
            }
            else {
                reject(new Error(
                    `typst exited with code ${code}.\n` +
                    `Work dir preserved at: ${work_dir}\n\n` +
                    stderr_lines.join('')
                ))
            }
        })

        proc.on('error', (err) => {
            reject(new Error(
                `Failed to spawn ${typst_path}: ${err.message}\nIs typst on your PATH?`))
        })
    })
}

/** Move a file, falling back to copy + delete for cross-device renames */
async function move_file(src:string, dest:string):Promise<void> {
    try {
        await fs.rename(src, dest)
    }
    catch (err:unknown) {
        if ((err as NodeJS.ErrnoException).code === 'EXDEV') {
            await fs.copyFile(src, dest)
            await fs.unlink(src)
        }
        else {
            throw err
        }
    }
}

/** Build a split output path: e.g. cover.svg → cover_front.svg */
function split_path(output_path:string, label:string):string {
    const ext = path.extname(output_path)
    const base = output_path.slice(0, -ext.length)
    return `${base}_${label}${ext}`
}

/** Crop a PNG using sharp — used as the PngCropFn callback */
async function sharp_crop(
    data:Uint8Array,
    x:number,
    y:number,
    w:number,
    h:number,
):Promise<Uint8Array> {
    const buf = await sharp(data)
        .extract({left: x, top: y, width: w, height: h})
        .toBuffer()
    return new Uint8Array(buf)
}

// JPEG quality for the framed picture (sync: JPEG_QUALITY in bookcover-core's frame.ts)
const FRAME_JPEG_QUALITY = 92

/** Frame a painted/torn picture with sharp: the counterpart of bookcover-core's canvas
 *  frame_image (see it for the technique), drawn the same way so both come out alike */
export const sharp_frame_image:FrameImageFn = async (image, frame_data, bg, max_width,
        max_height) => {
    // Upright as its EXIF says (as a browser decodes it), at the image's own shape within the box
    const upright = await sharp(new Uint8Array(await image.arrayBuffer())).rotate()
        .raw().toBuffer({resolveWithObject: true})
    const {width, height} = contain_size(upright.info.width, upright.info.height, max_width,
        max_height)
    // Any transparency of the picture's own shows the background, as the canvas's fill does
    const photo = await sharp(upright.data, {raw: upright.info})
        .resize(width, height, {fit: 'cover'})
        .flatten({background: bg})
        .toColourspace('srgb')
        .raw().toBuffer({resolveWithObject: true})

    // The frame stretched, mirrored, then turned — each a pipeline of its own, as sharp applies
    // operations in a fixed order of its own rather than the order they're given. A quarter turn
    // swaps its sides, so it's stretched to the picture's turned the other way first
    const frame_png = new Uint8Array(await frame_data.arrayBuffer())
    const frame_meta = await sharp(frame_png).metadata()
    const {quarter_turns, mirror_h, mirror_v} = frame_orientation(frame_meta.width ?? 0,
        frame_meta.height ?? 0, width, height)
    const sideways = quarter_turns % 2 === 1
    const stretched = await sharp(frame_png).ensureAlpha()
        .resize(sideways ? height : width, sideways ? width : height, {fit: 'fill'})
        .raw().toBuffer({resolveWithObject: true})
    const mirrored = await sharp(stretched.data, {raw: stretched.info})
        .flop(mirror_h).flip(mirror_v)
        .raw().toBuffer({resolveWithObject: true})
    const coverage = await sharp(mirrored.data, {raw: mirrored.info})
        .rotate(quarter_turns * 90).extractChannel('alpha')
        .raw().toBuffer()

    // Wherever the frame covers the picture, the background colour, saved as an opaque JPEG
    const edge = await sharp({create: {width, height, channels: 3, background: bg}})
        .joinChannel(coverage, {raw: {width, height, channels: 1}})
        .raw().toBuffer()
    const framed = await sharp(photo.data, {raw: photo.info})
        .composite([{input: edge, raw: {width, height, channels: 4}}])
        .jpeg({quality: FRAME_JPEG_QUALITY})
        .toBuffer()
    return new Blob([new Uint8Array(framed)], {type: 'image/jpeg'})
}

/**
 * Generate a book cover from a schema.
 *
 * @param options - Generation options (schema, paths, format, split)
 * @returns Paths to the generated output file(s)
 */
export async function generate(options:GenerateOptions):Promise<GenerateResult> {
    const format = options.format ?? 'pdf'
    // Default to 144 PPI (2x typographic resolution, 2 × 72pt/in)
    const ppi = options.ppi ?? 144
    const split = options.split ?? false
    const assets_base = options.assets_dir ?? ASSETS_BASE
    const fonts_root = options.fonts_dir ?? path.join(assets_base, 'fonts')

    // Fonts must be loaded before anything below resolves a font family (build(), then
    // resolve_font_dirs() further down)
    await ensure_fonts_loaded(fonts_root)

    // Parse schema and get dimensions from printing-services
    const parsed = cover_schema.parse(options.schema)

    // Resolve background image from disk before calling build()
    const explicit_bg = (options.schema as {images?: {background?: string}})?.images?.background
    const found_image = await find_background_image(options.input_path, explicit_bg).catch(() => null)

    // Read image bytes if found
    let image:{data:Uint8Array, ext:string} | undefined
    if (found_image) {
        const buf = await fs.readFile(found_image.full_path)
        image = {data: new Uint8Array(buf), ext: found_image.ext}
    }

    // Colors sampled from the background image, for auto text/blurb/spine coloring. A
    // caller-supplied value is used as-is, then a named builtin's baked regions; otherwise this
    // samples the resolved image itself — best-effort, since a decode failure here would
    // otherwise take down an unrelated generate().
    const builtin_regions = options.image_builtin
        ? get_builtin_bg_regions(options.image_builtin) : null
    let image_regions:ImageRegions | null
    if (options.image_regions !== undefined) {
        image_regions = options.image_regions
    }
    else if (image && builtin_regions) {
        image_regions = builtin_regions
    }
    else if (image) {
        image_regions = await analyze_image_regions(image.data, resolve_dimensions(parsed))
            .catch(() => null)
    }
    else {
        image_regions = null
    }

    // Build all typst files in memory (templates default to the version baked into
    // bookcover-core — see its generated/templates_data.ts)
    // A painted/torn picture's frame mask, read from the assets tree
    const frame_data = is_framed_coverage(parsed.bg_image_coverage)
        ? new Blob([await fs.readFile(
            path.join(assets_base, FRAMES_DIR, FRAME_FILES[parsed.bg_image_coverage]))])
        : undefined
    // Pages printed apart get their faces laid apart first (see faces_apart in bookcover-core)
    const {files, dims} = await build(parsed, image, frame_data && sharp_frame_image, frame_data,
        undefined, image_regions, !!options.pdf_pages && format === 'pdf')

    // Write to a temp directory and compile
    const tmp_dir = path.join(os.tmpdir(), `paper_cover_${crypto.randomUUID()}`)
    await fs.mkdir(tmp_dir, {recursive: true})

    const ext = FORMAT_EXT[format]
    const tmp_output = path.join(tmp_dir, `_output.${ext}`)

    try {
        // Write every file from the virtual FS to disk
        for (const [filename, bytes] of files) {
            await fs.writeFile(path.join(tmp_dir, filename), bytes)
        }

        // Point typst at only the font directories this schema actually needs
        const font_dirs = resolve_font_dirs(parsed, fonts_root)

        // Write uploaded font families into the work dir so typst can scan them — one subdir
        // per family under _fonts/ (a name the flat virtual-FS filenames never use)
        if (options.custom_fonts?.length) {
            font_dirs.push(
                ...await write_custom_fonts(path.join(tmp_dir, '_fonts'), options.custom_fonts))
        }

        await run_typst(tmp_dir, format, ppi, font_dirs, options.typst_path)
        await move_file(tmp_output, options.output_path)
        await fs.rm(tmp_dir, {recursive: true, force: true})
    }
    catch (err) {
        console.error(`[generator-node] Work dir preserved for debugging: ${tmp_dir}`)
        throw err
    }

    const result:GenerateResult = {output_path: options.output_path}

    // Split the output into front/back/spine panels
    if (split) {
        const split_paths:{front:string, back:string, spine?:string} = {
            front: split_path(options.output_path, 'front'),
            back: split_path(options.output_path, 'back'),
        }
        if (dims.cover_has_spine && dims.cover_spine.gt(0)) {
            split_paths.spine = split_path(options.output_path, 'spine')
        }

        if (format === 'pdf') {
            // PDF: inject CropBox per panel
            const pdf = new Uint8Array(await fs.readFile(options.output_path))
            const parts = split_pdf(pdf, dims)
            await fs.writeFile(split_paths.front, parts.front)
            await fs.writeFile(split_paths.back, parts.back)
            if (parts.spine && split_paths.spine) {
                await fs.writeFile(split_paths.spine, parts.spine)
            }
        }
        else if (format === 'svg') {
            // SVG: split by adjusting viewBox
            const svg = await fs.readFile(options.output_path, 'utf-8')
            const parts = split_svg(svg, dims)
            await fs.writeFile(split_paths.front, parts.front, 'utf-8')
            await fs.writeFile(split_paths.back, parts.back, 'utf-8')
            if (parts.spine && split_paths.spine) {
                await fs.writeFile(split_paths.spine, parts.spine, 'utf-8')
            }
        }
        else {
            // PNG: crop each region with sharp
            const png = new Uint8Array(await fs.readFile(options.output_path))
            const parts = await split_png(png, dims, ppi, sharp_crop)
            await fs.writeFile(split_paths.front, parts.front)
            await fs.writeFile(split_paths.back, parts.back)
            if (parts.spine && split_paths.spine) {
                await fs.writeFile(split_paths.spine, parts.spine)
            }
        }

        result.split_paths = split_paths
    }

    // Front and back pages, cut from the wraparound once any split above has used it. Loaded on
    // demand, as it brings pdf-lib with it
    if (options.pdf_pages && format === 'pdf') {
        const {split_pdf_pages} = await import('bookcover-core/pdf-pages')
        const pdf = new Uint8Array(await fs.readFile(options.output_path))
        await fs.writeFile(options.output_path, await split_pdf_pages(pdf, dims))
    }

    return result
}
