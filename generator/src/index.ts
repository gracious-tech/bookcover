
// Public API for the paper cover generator

import {cover_schema, is_framed_coverage, gradient_allowed} from './schema.js'
import {resolve_dimensions, faces_apart} from './dimensions.js'
import type {GetDimensionsResult} from './dimensions.js'
import type {CoverSchema} from './schema.js'
import {default_spine_title, warn_unknown} from './utils.js'
import {calculate_font_sizes} from './font_sizes.js'
import {resolve_colors, resolve_font_configs, darken_hsl, auto_pattern_color, generate_palette,
    synthesize_fill, all_image_regions, parse_color} from './design.js'
import type {ImageRegions} from './design.js'
import {build_cover_files} from './build_files.js'
import type {Templates, ImageInput} from './build_files.js'
import {DEFAULT_TEMPLATES} from './generated/templates_data.js'
import {SCHEMA_DEFAULTS} from './defaults.js'
import {resolve_icon, load_icon} from './icon_cache.js'
import {style_icon, icon_palette} from './icon_style.js'
import {find_preset_icon_split} from './preset_icons_svg.js'
import {find_pattern_svg} from './patterns_svg.js'
import {find_vector_background, load_vector_background_svg, recolor_vector_svg} from './vector_backgrounds.js'
import type {FrameImageFn} from './frame.js'
import {resolve_fallback_chain, cjk_segments, cjk_family, font_style} from 'typst-fonts'
import type {CjkVariant, FontStyle} from 'typst-fonts'
import {resolve_field_cjk_variant, collect_fallback_fonts} from './fonts.js'
import type {FontConfig} from './schema.js'
import {escape_typst_str} from 'typst-utils'

export type {CoverSchema, TitlePosition, FontConfig, BgImageEdge, BgImageCoverage, FramedCoverage}
    from './schema.js'
export {BG_IMAGE_EDGES, BG_IMAGE_COVERAGES, INSET_COVERAGES, is_framed_coverage, gradient_allowed}
    from './schema.js'
export {default_spine_title} from './utils.js'
export {collect_fonts, collect_all_fonts, collect_fallback_fonts, collect_light_fonts,
    all_fonts_bundled, resolve_cjk_variant, resolve_field_cjk_variant} from './fonts.js'
export {TRACKING_OPTIONS, is_connected_font, effective_tracking} from './tracking.js'
export type {TrackingOption} from './tracking.js'
export {asset_path, FRAMES_DIR, BACKGROUNDS_DIR} from './assets.js'
export {DEFAULT_TEMPLATES} from './generated/templates_data.js'
// Pattern metadata only — the SVG payload is deliberately NOT re-exported here, so importing
// this barrel (as the widget's main thread does) never pulls it in. Reach it via the
// 'bookcover-core/patterns-svg' subpath instead
export {list_patterns, find_pattern} from './patterns.js'
export type {PatternDef, PatternId} from './patterns.js'
// Border ids only — their Typst module is behind the 'bookcover-core/borders-typst' subpath
export {BORDER_IDS, BORDER_PATTERN_PREFIX, is_border_id, border_reach, border_typst_call}
    from './borders.js'
export type {BorderId} from './borders.js'
// Each vector background's SVG loads lazily, one chunk per design (see vector_backgrounds.ts)
export {list_vector_backgrounds, find_vector_background, load_vector_background_svg,
    recolor_vector_svg} from './vector_backgrounds.js'
export {list_builtin_icons, find_builtin_icon} from './builtin_icons.js'
// Preset icon metadata only — same split as patterns above. The SVG payload is behind
// 'bookcover-core/preset-icons-svg'
export {icon_categories, suggested_icons} from './preset_icons.js'
export type {IconCategory} from './preset_icons.js'
export type {VectorBackgroundDef} from './vector_backgrounds.js'
export {generate_palette} from './design.js'
export type {PaletteScheme} from './design.js'
export {tinted_contrast_text, pick_vivid_tint, synthesize_fill, blend_regions, region_hex,
    all_image_regions, VECTOR_BG_AUTO_COLOR} from './design.js'
export type {RegionStats, ImageRegions} from './design.js'
export {make_blank_form_values, upgrade_record} from './form_state.js'
export type {FormState, EmbedFormState} from './form_state.js'
export {SCHEMA_VERSION, RENDER_VERSION, SCHEMA_DEFAULTS, FORM_DEFAULTS} from './defaults.js'
export {warn_unknown} from './utils.js'
export {build_schema, curly_quotes, parse_font_family, normalize_font_family,
    font_families_in_form} from './form_schema.js'
export type {CustomFontStyle, BuildSchemaOptions} from './form_schema.js'
export {analyze_pixel_regions, get_builtin_bg, get_builtin_bg_regions,
    BG_PREVIEW_DIR} from './image_regions.js'
export type {BuiltinBg} from './generated/builtin_bg_regions.js'
export {derive_colors, hex_override_to_hsl, hex_to_hsl, is_dark_color} from './colors.js'
export type {DerivedColors} from './colors.js'
export type {FontSizes} from './font_sizes.js'
export type {ResolvedColors} from './design.js'
export type {ImageInput, Templates} from './build_files.js'
export type {CropRegion, PixelCropRegion, SplitResult, PngCropFn} from './split.js'
export type {FrameImageFn} from './frame.js'

export type OutputFormat = 'pdf' | 'svg' | 'png'

export interface BuildResult {
    // Virtual filesystem of filename → bytes, ready for typst compilation
    files:Map<string, Uint8Array>
    // Resolved cover dimensions from printing-services
    dims:GetDimensionsResult
}

// Re-export lower-level functions needed by generator-node and generator-web
export {cover_schema, calculate_font_sizes, resolve_colors, darken_hsl, auto_pattern_color}
export {resolve_font_families, resolve_font_configs} from './design.js'
export {resolve_dimensions, faces_apart} from './dimensions.js'
export type {GetDimensionsResult, DimensionInputs} from './dimensions.js'
export {calculate_crop_regions, calculate_pixel_crop_regions,
    split_svg, split_png, split_pdf} from './split.js'
export {resolve_icon} from './icon_cache.js'
export {frame_image, frame_asset_path, frame_orientation, contain_size, FRAME_FILES}
    from './frame.js'

// The string literal inside each #raw(…) that pm-to-typst emits for inline code and code
// blocks (escape_typst leaves no other bare `#` in blurb markup)
const RAW_STRING_REGEX = /#raw\((?:block: true, )?("(?:[^"\\]|\\.)*")\)/g

/**
 * Wrap each CJK sentence segment of the blurb markup in a #text(font:) span putting that
 * sentence's regional family first, so a blurb mixing e.g. Japanese and Chinese sentences
 * renders each language with its own glyph shapes (per-glyph font fallback alone can't tell
 * shared Han characters apart). Safe on Typst markup: the wrapped ranges contain only CJK
 * characters, which are never Typst syntax, and each span ends with `;` so whatever follows
 * it — `(`, `[` or `.ident`, all of which would otherwise continue the expression — stays
 * markup. Typst consumes that `;` without printing it. CJK inside a #raw string literal is
 * left alone, since a span there would be literal text (and its quotes would end the string).
 */
function wrap_blurb_cjk(
    markup:string,
    han_variant:CjkVariant,
    style:FontStyle,
    chain:string[],
):string {
    const segments = cjk_segments(markup, han_variant)
    if (segments.length === 0) {
        return markup
    }
    // A CJK run can't contain a `"`, so each segment lies wholly inside or outside a literal
    const raw_strings = [...markup.matchAll(RAW_STRING_REGEX)].map(match => {
        const start = match.index + match[0].indexOf('"')
        return {start, end: start + match[1].length}
    })
    let out = ''
    let pos = 0
    for (const segment of segments) {
        const family = cjk_family(segment.region, style)
        const in_raw = raw_strings.some(r => segment.start >= r.start && segment.end <= r.end)
        if (!family || in_raw) {
            continue
        }
        // The chosen font stays first (it rarely covers CJK, and wins when it does), then
        // the segment's regional family, then the rest of the field chain as a safety net
        const fonts = [chain[0], family, ...chain.slice(1).filter(f => f !== family)]
        const font_list = fonts.map(f => `"${escape_typst_str(f)}"`).join(', ')
        out += markup.slice(pos, segment.start)
        out += `#text(font: (${font_list},))[${markup.slice(segment.start, segment.end)}];`
        pos = segment.end
    }
    return out + markup.slice(pos)
}

/**
 * Validate schema, compute all derived values, and build every file needed
 * for typst compilation — entirely in memory.
 *
 * Returns the virtual filesystem (filename → bytes) and the resolved cover
 * dimensions so callers can use them for splitting without a second lookup.
 *
 * templates defaults to the cover.typ/_helpers.typ baked into this package version
 * (see generated/templates_data.ts) — pass an override only to test unreleased template changes.
 *
 * image_regions, when provided, is passed straight through to resolve_colors() to fill in any
 * color fields the schema left unset (see design.ts) — this function does no image decoding
 * itself (stays pure/no I/O); generator-node/generator-web compute image_regions (via
 * the builtin lookups or a live analyze_pixel_regions decode) and pass it in.
 *
 * pages lays the faces apart for printing them as separate pages (see faces_apart), which the
 * returned dimensions then describe.
 */
export async function build(
    schema:CoverSchema,
    image?:{data:Uint8Array, ext:string},
    frame_fn?:FrameImageFn,
    frame_data?:Blob,
    templates:Templates = DEFAULT_TEMPLATES,
    image_regions?:ImageRegions | null,
    pages = false,
):Promise<BuildResult> {

    // Resolve spine text — undefined means derive from titles/author; '' means explicitly empty
    const schema_resolved:CoverSchema = {
        ...schema,
        spine_title: schema.spine_title
            ?? default_spine_title(schema.title1, schema.title2, schema.title3),
        spine_author: schema.spine_author ?? schema.author,
        // Built-in vector backgrounds are full-wrap designs — always spread them across the whole
        // cover regardless of the requested coverage (the widget hides the position option for them)
        bg_image_coverage: (!image && schema.bg_vector_id) ? 'full' : schema.bg_image_coverage,
        bg_color_gradient: schema.bg_color_gradient
            && gradient_allowed(schema.bg_image_coverage, !!image),
    }

    // Get cover dimensions from printing-services
    const dims = pages ? faces_apart(resolve_dimensions(schema)) : resolve_dimensions(schema)

    const colors = resolve_colors(schema_resolved, image_regions)
    const configs = resolve_font_configs(schema_resolved)
    const font_sizes = calculate_font_sizes(schema_resolved, dims)

    // Build each field's Typst font fallback list: the chosen family first, then one Noto
    // family per non-Latin script in that field's own text, matching the field font's
    // serif/sans style where Noto covers it (Typst tries fonts in array order and skips
    // glyphs it can't find). Han-only sentences tiebreak against the field's own region
    // in auto mode (an explicit cjk_variant applies cover-wide).
    const fallback_chain = (config:FontConfig, text:string):string[] => {
        const style = font_style(config.family, config.style)
        const cjk_variant = resolve_field_cjk_variant(schema_resolved, text)
        const extra = resolve_fallback_chain(text, cjk_variant, style)
        return [config.family, ...extra.filter(f => f !== config.family)]
    }
    const font_title1_family_arr = fallback_chain(configs.title1, schema_resolved.title1 ?? '')
    const font_title2_family_arr = fallback_chain(configs.title2, schema_resolved.title2 ?? '')
    const font_title3_family_arr = fallback_chain(configs.title3, schema_resolved.title3 ?? '')
    const font_subtitle_family_arr = fallback_chain(configs.subtitle, schema_resolved.subtitle ?? '')
    const font_author_family_arr = fallback_chain(configs.author, schema_resolved.author ?? '')
    const font_blurb_family_arr = fallback_chain(configs.blurb, schema_resolved.blurb ?? '')
    const font_spine_title_family_arr = fallback_chain(configs.spine_title, schema_resolved.spine_title ?? '')
    const font_spine_author_family_arr = fallback_chain(configs.spine_author, schema_resolved.spine_author ?? '')

    // Body is the document-wide default font list: the base family plus every fallback any
    // field chain references — a safety net for text rendered outside the field boxes that
    // never pulls in font families the fields haven't already loaded
    const font_body_family_arr = [
        configs.body.family,
        ...collect_fallback_fonts(schema_resolved).filter(f => f !== configs.body.family),
    ]

    // Resolve and recolor icon SVG variants when an icon is specified
    const encoder = new TextEncoder()
    let icon_main:{data:Uint8Array, ext:string} | undefined
    let icon_spine:{data:Uint8Array, ext:string} | undefined

    if (schema_resolved.icon_id) {
        // The icon's base colour (its C1): explicit icon_color wins; else a punchier accent
        // sampled straight from the image, when one is active; else the C1 of the palette the
        // vector backgrounds use, derived from the front background
        const image_accent_color = image_regions
            ? synthesize_fill(all_image_regions(image_regions), 0.45) : undefined
        const color_main = parse_color(schema_resolved.icon_color ?? image_accent_color
            ?? generate_palette(colors.front_background, 3, 'accent_tones')[0]!).hex()

        // It's drawn in C1's tones, or in three hues when asked: C1 and the accent tones derived
        // from it, as the vector backgrounds derive theirs from a base (see icon_style.ts)
        const medallion = schema_resolved.icon_medallion ?? SCHEMA_DEFAULTS.icon_medallion
        const icon_tones = generate_palette(color_main, 3, 'accent_tones')
        const hues = (schema_resolved.icon_hues ?? SCHEMA_DEFAULTS.icon_hues)
            ? [color_main, icon_tones[1]!, icon_tones[2]!] : null

        // A curated icon whose parts are merged in the original comes cut into pieces by hand
        const split = find_preset_icon_split(schema_resolved.icon_id)

        // The spine shows the same styled icon as the front, only smaller
        const svg = style_icon(await load_icon(schema_resolved.icon_id),
            icon_palette(color_main, hues, medallion), medallion, split)
        icon_main = {data: encoder.encode(svg), ext: '.svg'}
        icon_spine = icon_main
    }

    // Resolve and recolor pattern SVG when a pattern is specified
    // schema.pattern can be a known pattern ID or a raw SVG string
    let pattern_file:ImageInput | undefined
    if (schema_resolved.pattern) {
        // Use explicit pattern_color if set, otherwise a shade of the background
        const color_pattern = schema_resolved.pattern_color
            ?? auto_pattern_color(colors.front_background, schema_resolved.bg_color_gradient)
        const pat_svg = find_pattern_svg(schema_resolved.pattern)
        const svg = await resolve_icon(pat_svg ?? schema_resolved.pattern, color_pattern)
        // Parse natural SVG dimensions to preserve aspect ratio when tiling
        const svg_w = parseFloat(svg.match(/\bwidth="([0-9.]+)"/)?.[1] ?? '1')
        const svg_h = parseFloat(svg.match(/\bheight="([0-9.]+)"/)?.[1] ?? '1')
        const aspect_ratio = (svg_w > 0 && svg_h > 0) ? svg_w / svg_h : 1
        pattern_file = {data: encoder.encode(svg), ext: '.svg', aspect_ratio}
    }

    // Resolve a built-in vector background into SVG bytes when no photo was supplied — the
    // palette is derived from the resolved front background color so it always tracks bg_color
    let vector_image:ImageInput | undefined
    if (!image && schema_resolved.bg_vector_id) {
        const design = find_vector_background(schema_resolved.bg_vector_id)
        const svg = await load_vector_background_svg(schema_resolved.bg_vector_id)
        if (design && svg) {
            const palette = generate_palette(colors.front_background, design.color_count, design.scheme)
            vector_image = {data: encoder.encode(recolor_vector_svg(svg, palette)), ext: '.svg', is_vector: true}
        } else {
            warn_unknown('bg_vector_id', schema_resolved.bg_vector_id)
        }
    }

    // Pre-process image with frame effect when bg_image_coverage is 'painted' or 'torn' and a
    // frame_fn was injected (with that frame's data) — never applies to a generated vector
    // background (canvas framing needs a photo). The inset box is the most the frame may fill;
    // frame_fn keeps the image's aspect ratio.
    let processed_image = image ?? vector_image
    if (image && is_framed_coverage(schema_resolved.bg_image_coverage) && frame_fn) {
        const margin_mm = 15
        const painted_w = dims.cover_face_width.toNumber() - 2 * margin_mm
        const painted_h = dims.cover_face_height.toNumber() * 0.5 // sync: cover.typ box_h = face_height * 0.5
        const width_px = Math.round(painted_w / 25.4 * 300)
        const height_px = Math.round(painted_h / 25.4 * 300)
        const mime = image.ext === '.png' ? 'image/png' : 'image/jpeg'
        const src_blob = new Blob([image.data as unknown as BlobPart], {type: mime})
        const out_blob = await frame_fn(src_blob, frame_data!, colors.front_background, width_px, height_px)
        processed_image = {data: new Uint8Array(await out_blob.arrayBuffer()), ext: '.jpg'}
    }

    // Wrap mixed-language CJK sentences in the blurb with their own regional fonts. Only
    // the copy handed to file assembly is wrapped — font sizing above uses the raw text.
    const schema_files = {
        ...schema_resolved,
        blurb: wrap_blurb_cjk(
            schema_resolved.blurb ?? '',
            resolve_field_cjk_variant(schema_resolved, schema_resolved.blurb ?? ''),
            font_style(configs.blurb.family, configs.blurb.style),
            font_blurb_family_arr,
        ),
    }

    const files = build_cover_files(
        templates, schema_files, dims, colors,
        font_body_family_arr,
        font_title1_family_arr, font_title2_family_arr, font_title3_family_arr,
        font_subtitle_family_arr, font_author_family_arr, font_blurb_family_arr,
        font_spine_title_family_arr, font_spine_author_family_arr,
        font_sizes, processed_image, icon_main, icon_spine, pattern_file, pages,
    )
    return {files, dims}
}
