
// Browser cover generator — compiles typst files via WebAssembly, supports PDF/SVG/PNG output

import {createTypstCompiler, CompileFormatEnum} from '@myriaddreamin/typst.ts/compiler'
import {createTypstRenderer} from '@myriaddreamin/typst.ts/renderer'
import type {TypstCompiler} from '@myriaddreamin/typst.ts/compiler'
import type {TypstRenderer} from '@myriaddreamin/typst.ts/renderer'
import {loadFonts} from '@myriaddreamin/typst.ts'
import {build, cover_schema, split_svg, split_png, split_pdf, frame_image, frame_asset_path,
    is_framed_coverage,
    collect_all_fonts, collect_light_fonts, analyze_pixel_regions, get_builtin_bg_regions,
    resolve_dimensions} from 'bookcover-core'
import type {OutputFormat, SplitResult, ImageRegions, GetDimensionsResult} from 'bookcover-core'
import {base_font} from 'typst-fonts'
import {load_fonts_prefix, font_urls_for as build_font_urls, fetch_font_bytes,
    fonts_to_blob_urls, revoke_blob_urls} from 'typst-fonts/web'

export type {CoverSchema, TitlePosition, FontConfig,
    OutputFormat, SplitResult, PatternDef, VectorBackgroundDef, PaletteScheme} from 'bookcover-core'
// Background image placements and a two-thirds picture's top edges
export {BG_IMAGE_COVERAGES, INSET_COVERAGES, is_framed_coverage, gradient_allowed, BG_IMAGE_EDGES}
    from 'bookcover-core'
export type {BgImageCoverage, FramedCoverage, BgImageEdge} from 'bookcover-core'
export type {BundledFont, CjkVariant, CustomFont} from 'typst-fonts'
export {font_file_url} from 'typst-fonts/web'
export {get_fonts, get_bundled_font, is_light_file} from 'typst-fonts'
// Letter-spacing: the options an editor offers, and fonts that take none
export {TRACKING_OPTIONS, is_connected_font} from 'bookcover-core'
export type {TrackingOption} from 'bookcover-core'
export {list_patterns, collect_fonts, collect_all_fonts, default_spine_title,
    list_vector_backgrounds, find_vector_background, load_vector_background_svg, recolor_vector_svg,
    list_builtin_icons, find_builtin_icon, icon_categories, suggested_icons, generate_palette,
    cover_schema} from 'bookcover-core'
export type {IconCategory} from 'bookcover-core'
// Border ids (the frames offered in the pattern picker); thumbnails are on their own subpath
export {BORDER_IDS, BORDER_PATTERN_PREFIX, is_border_id} from 'bookcover-core'
export type {BorderId} from 'bookcover-core'
export {tinted_contrast_text, pick_vivid_tint, synthesize_fill, blend_regions, region_hex,
    all_image_regions, analyze_pixel_regions, get_builtin_bg, get_builtin_bg_regions,
    BG_PREVIEW_DIR, VECTOR_BG_AUTO_COLOR, resolve_colors, darken_hsl, auto_pattern_color,
} from 'bookcover-core'
export type {RegionStats, ImageRegions, ResolvedColors, BuiltinBg} from 'bookcover-core'

// Form state + form->schema conversion, so hosts can derive the renderable schema themselves
export {make_blank_form_values, upgrade_record, build_schema, curly_quotes,
    parse_font_family, find_pattern, derive_colors, hex_override_to_hsl, hex_to_hsl,
    is_dark_color, warn_unknown} from 'bookcover-core'
export type {FormState, EmbedFormState, CustomFontStyle, BuildSchemaOptions, DerivedColors}
    from 'bookcover-core'

// Dimension resolution, so hosts can locate cover panels (e.g. for background-image analysis)
export {resolve_dimensions} from 'bookcover-core'
export type {GetDimensionsResult, DimensionInputs} from 'bookcover-core'

// Embed protocol types for iframing the widget
export type {InitMessage, HostMessage, WidgetMessage, BgSuggestion, BgCollection,
    BgImageLarge} from './embed_types.js'

const decoder = new TextDecoder()

export interface InitOptions {
    // URL or path to typst_ts_web_compiler_bg.wasm — required
    wasm_url:string
    // URL or path to typst_ts_renderer_bg.wasm — required for SVG/PNG output
    renderer_wasm_url?:string
    // URL prefix for the static assets tree (e.g. '/generator_assets/' in dev,
    // 'https://assets.paper.bible/' in production). Used to load typst templates (docs/),
    // frames, backgrounds, etc.
    assets_prefix?:string
    // URL prefix for fonts — curated and Noto fallback alike (e.g. '/generator_assets/fonts'
    // in dev, 'https://assets.paper.bible/fonts' in production). Kept separate from
    // assets_prefix since the fonts tree is published separately from the app (see the repo's
    // .bin/download_fonts / .bin/deploy_assets).
    fonts_prefix?:string
}

export interface GenerateOptions {
    schema:unknown
    // Background image as a Blob (content type included). For a builtin background, name it
    // via image_builtin to get its baked colors; anything else gets a live decode.
    image?:Blob
    // Filename of the builtin background `image` is a copy of (e.g. 'beach.jpg', as reported in
    // the embed protocol's bg_image_builtin). When image_regions is omitted, colors come from
    // that builtin's baked regions whichever copy is passed — so a preview rendered from the
    // BG_PREVIEW_DIR copy gets exactly the colors the original will
    image_builtin?:string
    // Shrink `image` before compiling so it has at most this many pixels per inch of cover
    // (while still covering the whole spread) — for fast previews. Omit for final output, where
    // the image is used exactly as given. Colors are still sampled from the original
    image_max_dpi?:number
    // Output format: 'pdf' (default), 'svg', or 'png'
    format?:OutputFormat
    // PPI for PNG output (default 144)
    ppi?:number
    // Whether to split the result into front/back/spine panels
    split?:boolean
    // For PDF output: return the front and back as two pages (no spine), each with bleed all
    // round, instead of the wraparound — for printing them separately. The faces are laid apart
    // first (see faces_apart), so each page's inner bleed carries its own face's artwork
    pdf_pages?:boolean
    // Raw TTF bytes for user-uploaded custom fonts
    custom_fonts?:Uint8Array[]
    // Pre-sampled colors from the background image (see analyze_image_regions), for callers
    // that already have them cached (e.g. the widget, which samples on a debounced watcher
    // decoupled from generate() itself). When omitted, generate() samples `image` itself;
    // pass null explicitly to skip auto-coloring even though an image is present.
    image_regions?:ImageRegions | null
}

export interface GenerateResult {
    // The full cover data (PDF/PNG bytes, or SVG string) — for a PDF with pdf_pages, the front
    // and back pages instead
    data:Uint8Array | string
    // Split panel data (only present when split is true and format is svg/png)
    split?:SplitResult<Uint8Array> | SplitResult<string>
}


/** Format compilation diagnostics into a readable error */
function throw_compile_error(diagnostics:unknown):never {
    const diag = Array.isArray(diagnostics)
        ? diagnostics.map((d) => (typeof d === 'string' ? d : JSON.stringify(d))).join('\n')
        : 'unknown error'
    throw new Error(`[generator-web] Typst compilation failed:\n${diag}`)
}

/** Create a 2D canvas — a DOM element on the main thread, OffscreenCanvas inside a worker */
function make_canvas(width:number, height:number):HTMLCanvasElement | OffscreenCanvas {
    if (typeof document === 'undefined') {
        return new OffscreenCanvas(width, height)
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
}

/** Encode a canvas' contents as an image Blob of the given type (handles both canvas types) */
async function canvas_blob(canvas:HTMLCanvasElement | OffscreenCanvas, type:string,
    quality?:number):Promise<Blob> {
    if ('convertToBlob' in canvas)
        return canvas.convertToBlob({type, quality})
    return new Promise<Blob>((resolve) => {
        canvas.toBlob((b) => resolve(b!), type, quality)
    })
}

/** Encode a canvas' contents as PNG bytes (handles both canvas types) */
async function canvas_png_bytes(canvas:HTMLCanvasElement | OffscreenCanvas):Promise<Uint8Array> {
    const blob = await canvas_blob(canvas, 'image/png')
    return new Uint8Array(await blob.arrayBuffer())
}

/** Crop a region from a PNG using the Canvas API — used as PngCropFn */
async function canvas_crop(
    data:Uint8Array,
    x:number,
    y:number,
    w:number,
    h:number,
):Promise<Uint8Array> {
    const blob = new Blob([data as BlobPart], {type: 'image/png'})
    const bitmap = await createImageBitmap(blob)

    const canvas = make_canvas(w, h)
    const ctx = (canvas as HTMLCanvasElement).getContext('2d')!
    ctx.drawImage(bitmap, x, y, w, h, 0, 0, w, h)
    bitmap.close()

    return canvas_png_bytes(canvas)
}

// Downscale target (longest edge, px) for a live pixel decode — plenty of resolution for a
// dominant-color read while keeping the pixel scan cheap
const IMAGE_REGIONS_MAX_DIM = 400

// Resizing is skipped when it would shrink the image by less than this fraction of its size —
// a near-target image (e.g. a built-in's preview copy, sized for a 6x9 cover) gains nothing from
// another decode and lossy re-encode
const MIN_DOWNSCALE = 0.85

// The most recent downscaled copy (see downscale_image), so repeat previews of one image at one
// size skip the decode + re-encode. Just one entry: the target size shifts with every page count
// or trim edit, and older copies would otherwise pile up
let downscaled:{image_key:string, source:Blob, size_key:string, blob:Promise<Blob>} | null = null

/** Identify an image across structured clones. A File posted to a worker arrives as a new object
 *  on every message, so identity alone would never match; its name, size, type and modified time
 *  together do. A plain Blob carries none of that beyond size/type, so it's matched by identity */
function image_key(image:Blob):string | null {
    if (!(image instanceof File))
        return null
    return `${image.name}:${image.size}:${image.type}:${image.lastModified}`
}

/** Shrink an image to the smallest size that still covers target_w x target_h — the templates
 *  place background images with fit "cover", so the LARGER of the two scale factors is the one
 *  that keeps every covered pixel. Never enlarges, and returns the image itself when it's already
 *  small enough or near enough (see MIN_DOWNSCALE). PNGs stay PNG so transparency survives;
 *  anything else is re-encoded as JPEG */
async function resize_to_cover(image:Blob, target_w:number, target_h:number):Promise<Blob> {
    const bitmap = await createImageBitmap(image)
    const scale = Math.max(target_w / bitmap.width, target_h / bitmap.height)
    if (scale >= MIN_DOWNSCALE) {
        bitmap.close()
        return image
    }
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = make_canvas(w, h)
    const ctx = (canvas as HTMLCanvasElement).getContext('2d')
    if (!ctx) throw new Error('[generator-web] 2D canvas context unavailable')
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()
    const type = image.type === 'image/png' ? 'image/png' : 'image/jpeg'
    return canvas_blob(canvas, type, 0.85)
}

/** A copy of a background image with at most max_dpi pixels per inch across the full cover
 *  spread (see GenerateOptions.image_max_dpi), reusing the last one when nothing changed */
function downscale_image(image:Blob, dims:GetDimensionsResult, max_dpi:number):Promise<Blob> {
    const target_w = Math.round(dims.cover_total_width.toNumber() / 25.4 * max_dpi)
    const target_h = Math.round(dims.cover_total_height.toNumber() / 25.4 * max_dpi)
    const size_key = `${target_w}x${target_h}`
    const key = image_key(image) ?? ''
    const same_image = downscaled !== null
        && (downscaled.source === image || (key !== '' && downscaled.image_key === key))
    if (downscaled && same_image && downscaled.size_key === size_key)
        return downscaled.blob

    // Cache the promise so concurrent calls share one resize, but drop it if the resize fails
    const blob = resize_to_cover(image, target_w, target_h)
    const entry = {image_key: key, source: image, size_key, blob}
    downscaled = entry
    blob.catch(() => {
        if (downscaled === entry)
            downscaled = null
    })
    return blob
}

// How many generate() calls to allow between forced memory resets, as a fallback for whatever
// slow growth an image-identity change alone wouldn't catch — see reset_memory_if_needed
const MEMORY_RESET_INTERVAL = 25

/**
 * Sample a background image's dominant colors, under both interpretations at once — see
 * analyze_pixel_regions for what `dims` does. Always decodes via the Canvas API — a builtin
 * background's baked regions come from get_builtin_bg_regions() by its ID instead. Exported so
 * hosts can sample ahead of generate() (e.g. the widget caches this on a debounced watcher,
 * independent of when generate() itself runs, then passes the result back in via
 * GenerateOptions.image_regions).
 */
export async function analyze_image_regions(
    image:Blob,
    dims:GetDimensionsResult | null,
):Promise<ImageRegions> {
    const bitmap = await createImageBitmap(image)
    const scale = Math.min(1, IMAGE_REGIONS_MAX_DIM / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = make_canvas(w, h)
    const ctx = (canvas as HTMLCanvasElement).getContext('2d')
    if (!ctx) throw new Error('[generator-web] 2D canvas context unavailable')
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()
    const {data} = ctx.getImageData(0, 0, w, h)

    return analyze_pixel_regions(data, w, h, dims)
}

/** Stateful cover generator — each instance owns its own compiler and renderer */
export class CoverGenerator {
    private opts:InitOptions
    // Created lazily on first generate() — the font set isn't known until a schema arrives,
    // so creating one earlier would just instantiate WASM with fonts that get replaced
    private compiler!:TypstCompiler
    private renderer:TypstRenderer | null

    // Cache key of the font set the current compiler was init'd with ('' = no compiler yet)
    private active_fonts = ''
    // Fetched font bytes keyed by URL, so a compiler reinit (any font-set change) never
    // refetches families already seen this session
    private font_bytes = new Map<string, Uint8Array>()
    // Blob URLs handed to the current compiler (bundled + custom) — revoked on reinit
    private font_blob_urls:string[] = []
    // Identity-based ids for custom font byte arrays (see custom_font_id)
    private custom_font_ids = new WeakMap<Uint8Array, number>()
    private next_custom_font_id = 1

    // Fingerprint (size:type) of the background image passed to the last generate() call, so a
    // new image (the main driver of WASM memory growth — see reset_memory_if_needed) is detected
    // without hashing bytes. null means no image.
    private last_image_key:string | null = null
    // generate() calls since the last memory reset — MEMORY_RESET_INTERVAL fallback trigger
    private generates_since_reset = 0

    constructor(opts:InitOptions, renderer:TypstRenderer | null) {
        this.opts = opts
        this.renderer = renderer
    }

    /** Build fetch URLs for the given font families against fonts_prefix — curated families
     *  live at <prefix>/<family>/, Noto fallback families at <prefix>/_noto/<family>/,
     *  mirroring the top-level fonts/ directory's own layout exactly. Light files are left out
     *  except for `light_families` (see collect_light_fonts) */
    private font_urls_for(families:string[], light_families:string[] = []):string[] {
        return build_font_urls(this.opts.fonts_prefix ?? '/fonts/', families, light_families)
    }

    /** Fetch a font file's bytes, memoised in font_bytes (failures aren't cached, so a
     *  later generate retries the fetch) */
    private async fetch_font(url:string):Promise<Uint8Array> {
        const cached = this.font_bytes.get(url)
        if (cached) {
            return cached
        }
        const bytes = await fetch_font_bytes(url)
        this.font_bytes.set(url, bytes)
        return bytes
    }

    /** Pre-fetch the given font families into the in-memory byte cache */
    async prefetch_fonts(families:string[]):Promise<void> {
        await Promise.all(this.font_urls_for(families).map(url => this.fetch_font(url)))
    }

    /** Stable id for a custom font's byte array. The widget passes the same Uint8Array
     *  references across generates, so object identity distinguishes fonts without hashing
     *  their bytes (byteLength alone could collide between two different fonts). */
    private custom_font_id(data:Uint8Array):number {
        let id = this.custom_font_ids.get(data)
        if (id === undefined) {
            id = this.next_custom_font_id
            this.next_custom_font_id += 1
            this.custom_font_ids.set(data, id)
        }
        return id
    }

    /** (Re)initialise the compiler with a different font set. Bundled font bytes come from
     *  the in-memory cache (fetched at most once per session) and everything is handed to
     *  loadFonts() as blob URLs, keeping the network out of the reinit path. The renderer
     *  never needs reinitialisation because it reads glyph outlines from compiled vector
     *  data. */
    private async reinit_compiler(font_urls:string[], custom_fonts?:Uint8Array[]):Promise<void> {
        // Fetch any fonts not yet cached, in parallel
        const bundled_bytes = await Promise.all(font_urls.map(url => this.fetch_font(url)))

        // Revoke the previous compiler's blob URLs to avoid memory leaks
        revoke_blob_urls(this.font_blob_urls)

        // One blob URL per font file (bundled + custom) for loadFonts() to read —
        // mapShadow only adds to the virtual filesystem, not the font book
        this.font_blob_urls = fonts_to_blob_urls([...bundled_bytes, ...(custom_fonts ?? [])])

        // assets:false stops typst.ts silently appending its default text fonts (NewCM,
        // Libertinus, DejaVu... fetched from jsdelivr) — all fonts we need are passed explicitly
        const compiler_font_opts = loadFonts(this.font_blob_urls, {assets: false})

        const c = createTypstCompiler()
        await c.init({
            getModule: () => ({module_or_path: this.opts.wasm_url}),
            beforeBuild: [compiler_font_opts],
        })

        this.compiler = c
    }

    /** Recreate the renderer WASM instance. Unlike the compiler, the renderer has no reset()
     *  of its own (see reset_memory_if_needed), so periodically discarding and rebuilding it is
     *  the only way to let its grown-but-unneeded WASM memory become garbage-collectable. */
    private async reinit_renderer():Promise<void> {
        if (!this.opts.renderer_wasm_url) return
        const r = createTypstRenderer()
        await r.init({
            getModule: () => ({module_or_path: this.opts.renderer_wasm_url!}),
            beforeBuild: [loadFonts([])],
        })
        this.renderer = r
    }

    /** WASM linear memory only grows, never shrinks, so a compiler/renderer kept alive across
     *  many generate() calls ratchets memory upward as it processes differently-sized inputs
     *  (chiefly the background image) — confirmed via a heap snapshot showing two
     *  WebAssembly.Memory buffers as the overwhelming majority of worker memory after cycling
     *  through many background images. There's no cheap per-compile eviction exposed by the
     *  wasm-bindgen bindings (typst's native CompilerUniverse::evict isn't part of the JS API),
     *  so this calls the heavier compiler.reset() (clears Typst's internal caches, but keeps the
     *  WASM instance and loaded fonts — much cheaper than a full reinit_compiler) plus a renderer
     *  rebuild, triggered when the background image changes (the main driver of new memory highs)
     *  or after MEMORY_RESET_INTERVAL calls as a fallback for slower accumulation. */
    private async reset_memory_if_needed(image:Blob | undefined):Promise<void> {
        const image_key = image ? `${image.size}:${image.type}` : null
        const image_changed = image_key !== this.last_image_key
        this.last_image_key = image_key
        this.generates_since_reset += 1

        if (!image_changed && this.generates_since_reset < MEMORY_RESET_INTERVAL) return

        await this.compiler.reset()
        await this.reinit_renderer()
        this.generates_since_reset = 0
    }

    /** Load the typst file map into the compiler's shadow filesystem */
    private load_files(files:Map<string, Uint8Array>):void {
        this.compiler.resetShadow()
        for (const [filename, bytes] of files) {
            const vpath = `/${filename}`
            if (filename.endsWith('.typ')) {
                this.compiler.addSource(vpath, decoder.decode(bytes))
            }
            else {
                this.compiler.mapShadow(vpath, bytes)
            }
        }
    }

    /** Compile to PDF and return raw bytes */
    private async compile_pdf():Promise<Uint8Array> {
        const result = await this.compiler.compile({
            mainFilePath: '/cover.typ',
            format: CompileFormatEnum.pdf,
        })
        if (!result.result) {
            throw_compile_error(result.diagnostics)
        }
        return result.result!
    }

    /** Compile to vector format, then render as SVG string covering the full canvas */
    private async compile_svg():Promise<string> {
        this.assert_renderer('SVG')
        const result = await this.compiler.compile({
            mainFilePath: '/cover.typ',
            format: CompileFormatEnum.vector,
        })
        if (!result.result) {
            throw_compile_error(result.diagnostics)
        }

        const svg = await this.renderer!.renderSvg({
            artifactContent: result.result!,
            format: 'vector',
            data_selection: {js: false, css: true, body: true, defs: true},
        })

        // Patch unitless width/height to add `pt` suffix (Typst SVG output uses pt) so
        // browsers render at 96 CSS px per inch, matching the split SVGs from split_svg()
        return svg.replace(/<svg([^>]*)>/, (_match, attrs:string) => {
            const patched = attrs
                .replace(/width="([\d.]+)"/, 'width="$1pt"')
                .replace(/height="([\d.]+)"/, 'height="$1pt"')
            return `<svg${patched}>`
        })
    }

    /** Compile to vector format, then render as PNG via offscreen canvas */
    private async compile_png(ppi:number, dims:GetDimensionsResult):Promise<Uint8Array> {
        this.assert_renderer('PNG')
        const result = await this.compiler.compile({
            mainFilePath: '/cover.typ',
            format: CompileFormatEnum.vector,
        })
        if (!result.result) {
            throw_compile_error(result.diagnostics)
        }

        // Render at the desired PPI (typst uses 72pt/inch). The renderer draws into a 2D context
        // (it panics on a canvas element) and never sizes the canvas, so size it to the page here
        // — the full cover spread. An OffscreenCanvas context works too, which is all a worker has
        const px_per_mm = ppi / 25.4
        const canvas = make_canvas(
            Math.round(dims.cover_total_width.toNumber() * px_per_mm),
            Math.round(dims.cover_total_height.toNumber() * px_per_mm))
        const ctx = (canvas as HTMLCanvasElement).getContext('2d')
        if (!ctx) {
            throw new Error('[generator-web] PNG output needs a 2D canvas context')
        }

        await this.renderer!.renderCanvas({
            artifactContent: result.result!,
            format: 'vector',
            canvas: ctx,
            pageOffset: 0,
            pixelPerPt: ppi / 72,
            backgroundColor: '#ffffff',
        })

        // Extract PNG from canvas
        return canvas_png_bytes(canvas)
    }

    /** Throw if the renderer was not initialised */
    private assert_renderer(format:string):void {
        if (!this.renderer) {
            throw new Error(
                `[generator-web] ${format} output requires renderer_wasm_url in init() options`
            )
        }
    }

    /** Run the compiler (and, for svg/png, the renderer) for the requested output format */
    private async compile_format(format:OutputFormat, ppi:number,
        dims:GetDimensionsResult):Promise<Uint8Array | string> {
        if (format === 'pdf') return this.compile_pdf()
        if (format === 'svg') return this.compile_svg()
        return this.compile_png(ppi, dims)
    }

    /** Generate a book cover using this instance's compiler and renderer */
    async generate(options:GenerateOptions):Promise<GenerateResult> {
        const format = options.format ?? 'pdf'
        // Default to 144 PPI (2x typographic resolution, 2 × 72pt/in)
        const ppi = options.ppi ?? 144
        const split = options.split ?? false

        // Parse schema and get dimensions from printing-services
        const parsed = cover_schema.parse(options.schema)
        const assets = this.opts.assets_prefix ?? '/assets/'

        // (Re)initialise the compiler when the set of required fonts changes — including on
        // the very first generate, since the compiler is created lazily ('' never matches).
        // Noto Serif (base font) is always included — it's not bundled in the WASM assets.
        // collect_all_fonts also includes every Noto fallback family needed to cover non-Latin
        // scripts detected in the schema's text, so only those specific families get fetched.
        const needed_fonts = collect_all_fonts(parsed)
        // Families set light need their Light files too, so they're part of the font set
        const light_fonts = collect_light_fonts(parsed)
        const custom_fonts_id = options.custom_fonts
            ? options.custom_fonts.map(b => String(this.custom_font_id(b))).join(':')
            : ''
        const cache_key = needed_fonts.join(',') + '|' + light_fonts.join(',') + '|' + custom_fonts_id
        if (cache_key !== this.active_fonts) {
            await this.reinit_compiler(this.font_urls_for(needed_fonts, light_fonts), options.custom_fonts)
            this.active_fonts = cache_key
        }

        // Bound the compiler/renderer's WASM memory growth — see reset_memory_if_needed
        await this.reset_memory_if_needed(options.image)

        // The image actually compiled — a downscaled copy for previews (see image_max_dpi), which
        // only ever feeds build(); colors and the memory-reset check above use the original
        const cover_dims = resolve_dimensions(parsed)
        const render_image = options.image && options.image_max_dpi
            ? await downscale_image(options.image, cover_dims, options.image_max_dpi)
            : options.image

        // Convert Blob to ImageInput (Uint8Array + extension) for the core builder
        let image_input:{data:Uint8Array, ext:string} | undefined
        if (render_image) {
            const blob = render_image
            const ext = '.' + (blob.type.split('/')[1] ?? 'jpg').replace('jpeg', 'jpg')
            image_input = {data: new Uint8Array(await blob.arrayBuffer()), ext}
        }

        // Load the frame PNG from assets when the schema uses a painted or torn inset
        let frame_blob:Blob | undefined
        if (is_framed_coverage(parsed.bg_image_coverage)) {
            const url = frame_asset_path(assets, parsed.bg_image_coverage)
            const resp = await fetch(url)
            frame_blob = await resp.blob()
        }

        // Colors sampled from the background image, for auto text/blurb/spine coloring. A
        // caller-supplied value (e.g. the widget's own debounced cache) is used as-is, then a
        // named builtin's baked regions; otherwise this samples the original `image` itself (see
        // analyze_image_regions) — best-effort, since a decode failure here would otherwise take
        // down an unrelated generate() call.
        const builtin_regions = options.image_builtin
            ? get_builtin_bg_regions(options.image_builtin) : null
        let image_regions:ImageRegions | null
        if (options.image_regions !== undefined) {
            image_regions = options.image_regions
        }
        else if (options.image && builtin_regions) {
            image_regions = builtin_regions
        }
        else if (options.image) {
            image_regions = await analyze_image_regions(options.image, cover_dims).catch(() => null)
        }
        else {
            image_regions = null
        }

        // Build all typst files in memory (templates default to the version baked into
        // bookcover-core — see its generated/templates_data.ts)
        // Pages printed apart get their faces laid apart first (see faces_apart in bookcover-core)
        const {files, dims} = await build(parsed, image_input, frame_image, frame_blob, undefined,
            image_regions, !!options.pdf_pages && format === 'pdf')
        this.load_files(files)

        // Compile to the requested format. iOS Safari/WebKit's WASM call stack inside a Worker
        // is shallow enough that the Typst compiler (or, for svg/png, the renderer) can throw a
        // RangeError stack overflow on a compile that succeeds on a freshly created WASM
        // instance — some internal state survives compiler.reset()/the periodic renderer
        // rebuild (see reset_memory_if_needed) as more generate() calls accumulate, regardless
        // of the schema's own complexity. A hard reinit plus a single retry recovers
        // transparently instead of hard-failing the whole session.
        let data:Uint8Array | string
        try {
            data = await this.compile_format(format, ppi, dims)
        }
        catch (error) {
            if (!(error instanceof RangeError)) throw error
            await this.reinit_compiler(this.font_urls_for(needed_fonts, light_fonts), options.custom_fonts)
            if (format !== 'pdf') await this.reinit_renderer()
            this.load_files(files)
            data = await this.compile_format(format, ppi, dims)
        }

        const result:GenerateResult = {data}

        // Split into front/back/spine panels
        if (split) {
            if (format === 'pdf') {
                result.split = split_pdf(data as Uint8Array, dims)
            }
            else if (format === 'svg') {
                result.split = split_svg(data as string, dims)
            }
            else {
                result.split = await split_png(data as Uint8Array, dims, ppi, canvas_crop)
            }
        }

        // Front and back pages, cut from the wraparound once any split above has used it. Loaded on
        // demand, as it brings pdf-lib with it
        if (options.pdf_pages && format === 'pdf') {
            const {split_pdf_pages} = await import('bookcover-core/pdf-pages')
            result.data = await split_pdf_pages(data as Uint8Array, dims)
        }

        return result
    }

    /** Revoke blob URLs and drop cached font bytes to free memory */
    destroy():void {
        revoke_blob_urls(this.font_blob_urls)
        this.font_blob_urls = []
        this.font_bytes.clear()
    }
}

/**
 * Create a CoverGenerator instance with an optional initialised WASM renderer.
 * The compiler itself is created lazily by the first generate() call, once the schema's
 * font set is known. Each instance is independent — multiple generators can run concurrently.
 */
export async function init(options:InitOptions):Promise<CoverGenerator> {
    // Load the curated font manifest before anything else below resolves a font family
    await load_fonts_prefix(options.fonts_prefix ?? '/fonts/')

    // Renderer only needs base fonts (glyph shapes are embedded in compiled vector data)
    let renderer:TypstRenderer | null = null
    if (options.renderer_wasm_url) {
        const renderer_font_opts = loadFonts([])
        const r = createTypstRenderer()
        await r.init({
            getModule: () => ({module_or_path: options.renderer_wasm_url!}),
            beforeBuild: [renderer_font_opts],
        })
        renderer = r
    }

    const gen = new CoverGenerator(options, renderer)

    // Warm the font byte cache with the always-needed base font while the rest of the app
    // finishes loading — a failure here is fine, the first generate simply refetches
    gen.prefetch_fonts([base_font()]).catch(() => {})

    return gen
}
