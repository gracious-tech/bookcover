
// Pure functions for building the cover generator schema from form state

import {pm_to_typst, typst_renderer} from 'pm-to-typst'
import type {PmDoc, PmNode} from 'pm-to-typst'
import {escape_typst} from 'typst-utils'
import type {FontStyle} from 'typst-fonts'
import type {EmbedFormState} from './form_state.js'
import {upgrade_record} from './form_state.js'
import {hex_override_to_hsl} from './colors.js'
import {find_pattern} from './patterns.js'
import {is_border_id, BORDER_PATTERN_PREFIX} from './borders.js'
import {warn_unknown, text_dir} from './utils.js'

/** Minimal shape build_schema needs to style custom fonts — typst-fonts' CustomFont is
 *  assignable, so callers can pass their uploaded-font store directly */
export interface CustomFontStyle {
    family:string
    style:FontStyle
}

/** Options for build_schema beyond the form itself */
export interface BuildSchemaOptions {
    /**
     * Typst markup to put in place of marker text in the blurb, keyed by marker — plain text
     * exactly as the user sees it in the editor (e.g. 'AUTO-COPYRIGHT'). Every occurrence is
     * replaced, including one inside other text; a marker the user styled only part of is split
     * across text nodes and is NOT replaced, nor is one inside inline code. The form is never
     * changed. Values are trusted, inserted verbatim, and must follow the rules below.
     *
     * - Multi-line markup must be wrapped in one `#[…];` block (the `;` ends the expression, so
     *   text after the marker can't continue it), or the marker put alone in its own paragraph:
     *   a bare newline would break a list item, heading, or bold/italic span around the marker.
     * - Set your own direction (`#set text(dir: rtl)`) if the text needs it: the blurb's
     *   direction per paragraph comes from the marker's text, which reads left-to-right.
     * - Keep text as escaped content, not string literals: each CJK run in the blurb is wrapped
     *   in a #text(font:) span after this, which would break a string literal around it.
     * - Use no images or named fonts. The compile has no files beyond the cover's own, and
     *   loads only the fonts the blurb's text (substitutions included) resolves to.
     */
    typst_substitutions?:Record<string, string>
}

/** Replace straight quotes with typographic curly quotes */
export function curly_quotes(text:string):string {
    return text
        // Opening double quote: after start-of-line, whitespace, or opening bracket
        .replace(/(^|[\s([{])"(?=\S)/gm, '$1“')
        // Remaining double quotes become closing
        .replace(/"/g, '”')
        // Opening single quote: after start-of-line, whitespace, or opening bracket
        .replace(/(^|[\s([{])'(?=\S)/gm, '$1‘')
        // Remaining single quotes become closing (also covers apostrophes)
        .replace(/'/g, '’')
}

// Collect the raw text of a ProseMirror node and its descendants
function pm_text(node:PmNode):string {
    return node.type === 'text' ? node.text ?? '' : (node.content ?? []).map(pm_text).join('')
}

/**
 * Render the blurb document to Typst markup. pm_to_typst escapes the text and the blurb is
 * emitted as a Typst content block (see data_file.ts), so Typst's own smartquote curls the
 * quotes — no manual curling needed here, unlike the plain-string title fields below.
 * Each top-level block (paragraph, heading, whole list, quote) takes its base direction from
 * its own first strong letter, so an RTL paragraph gets RTL punctuation, list markers and
 * justified last line while its LTR neighbours are untouched. Blocks nested inside a list or
 * quote follow the enclosing block's direction.
 * Marker text is replaced with its substitution (see BuildSchemaOptions) as each text node is
 * rendered, so the marker is matched as the user typed it and only the text around it escaped.
 * Returns undefined when the blurb is empty.
 */
function build_blurb(doc:PmDoc, substitutions:Record<string, string> = {}):string | undefined {
    const marker_regex = substitution_regex(substitutions)
    const typst = pm_to_typst(doc, {text: node => {
        // Inline code is literal, so a marker inside it stays as typed
        if (!marker_regex || (node.marks ?? []).some(mark => mark.type === 'code'))
            return typst_renderer.text(node)
        // Splitting on a capturing regex alternates text, marker, text, … (text may be empty)
        return (node.text ?? '').split(marker_regex)
            .map((piece, i) => i % 2 ? substitutions[piece] : escape_typst(piece)).join('')
    }, nodes: {
        doc: (node, ctx) => (node.content ?? []).map(child => {
            const rendered = ctx.node(child)
            return text_dir(pm_text(child)) === 'rtl'
                ? `#[#set text(dir: rtl)\n${rendered}\n];` : rendered
        }).join('\n\n'),
    }})
    return typst.trim() ? typst : undefined
}

// One capturing regex matching any marker, longest first so a marker containing another wins.
// Null when there is nothing to replace
function substitution_regex(substitutions:Record<string, string>):RegExp | null {
    const markers = Object.keys(substitutions).filter(marker => marker)
        .sort((a, b) => b.length - a.length)
    if (markers.length === 0)
        return null
    return new RegExp(`(${markers.map(m => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`)
}

/** Parse a font family name from user input. Accepts:
 *  - Plain font name: "Playwrite AR Guides"
 *  - Specimen URL:    https://fonts.google.com/specimen/Playwrite+AR+Guides
 */
export function parse_font_family(text:string):string | null {
    text = text.trim()

    // Specimen page URL: fonts.google.com/specimen/Font+Name[?...]
    const specimen = text.match(/fonts\.google\.com\/specimen\/([\w+%]+)/)
    if (specimen) {
        return decodeURIComponent(specimen[1].replace(/\+/g, ' '))
    }

    // Plain font name: letters, spaces, numbers only
    if (/^[A-Za-z0-9][A-Za-z0-9 ]+$/.test(text)) {
        return text
    }

    return null
}

/** Normalise a font field's raw input to a bare family name, for storing. Editors should call
 *  this when the field is committed so a pasted Google Fonts URL never reaches the record — a
 *  URL stored as a family resolves in neither the WASM nor the CLI render. Returns '' when the
 *  input is empty or unrecognisable (meaning "use the default family"). */
export function normalize_font_family(text:string):string {
    return parse_font_family(text) ?? ''
}

/** Every font family named anywhere in a form, deduped, in field order. Returned UNFILTERED —
 *  callers that care about which families they can supply (e.g. to snapshot uploaded fonts with
 *  a saved version) intersect against their own library, so families this package doesn't know
 *  about are never silently dropped. */
export function font_families_in_form(form:EmbedFormState):string[] {
    const families:string[] = []
    for (const [key, value] of Object.entries(form)) {
        if (!key.endsWith('_font') || typeof value !== 'string')
            continue
        const family = parse_font_family(value)
        if (family && !families.includes(family))
            families.push(family)
    }
    return families
}

/** Build an optional FontConfig from a raw font name or Google Fonts URL.
 *  Returns undefined when the string is empty or unrecognisable. */
function build_font_config(
    raw:string,
    custom_fonts?:CustomFontStyle[],
):{family:string, style?:'serif' | 'sans'} | undefined {
    if (!raw.trim())
        return undefined
    const family = parse_font_family(raw)
    if (!family)
        return undefined
    // Custom fonts aren't in the curated manifest, so pass their sniffed serif/sans style
    // for the generator's Noto fallback selection (bundled fonts carry their own)
    const custom = custom_fonts?.find(f => f.family === family)
    return custom ? {family, style: custom.style} : {family}
}

/**
 * Assemble the full flat schema object from form values.
 *
 * Every field backed by a fixed default is emitted EXPLICITLY — this function knows nothing
 * about default values and never omits a field for matching one. That is what makes a stored
 * record deterministic: the render can't drift when a default in this package changes, and the
 * schema alone (plus RENDER_VERSION) determines the output.
 *
 * A field is left out only to request a DERIVATION that can't be a constant because it depends
 * on other fields — auto-contrast text colors, the blurb background, spine text falling back to
 * the titles, an icon color sampled from the image. Each of those is driven by an explicit
 * sentinel in the form ('auto'/null/''), never by a missing key in the record.
 *
 * custom_fonts supplies the sniffed serif/sans style of user-uploaded families (their bytes
 * travel separately to the compiler). Never reads a background image — that too is passed to
 * the generators out-of-band. options.typst_substitutions replaces marker text in the blurb for
 * this render only (see BuildSchemaOptions).
 */
export function build_schema(
    record:EmbedFormState,
    custom_fonts?:CustomFontStyle[],
    options:BuildSchemaOptions = {},
):Record<string, unknown> {
    const q = curly_quotes

    // Hosts pass stored records straight in, so one saved in an older shape is upgraded first
    const form = upgrade_record(record)

    // Size/print fields. A 'custom' service has no print spec, so bleed and spine come from the
    // form; every real service computes them from the page count instead
    const size_fields:Record<string, unknown> = {}
    if (form.service_id === 'custom') {
        size_fields['custom_bleed'] = form.custom_bleed
        size_fields['custom_spine'] = form.custom_spine
        size_fields['custom_unit'] = form.custom_unit
    } else {
        size_fields['page_count'] = form.page_count
    }
    if (form.size_mode === 'custom') {
        size_fields['custom_trim_width'] = form.custom_trim_width
        size_fields['custom_trim_height'] = form.custom_trim_height
        size_fields['custom_unit'] = form.custom_unit
    } else {
        size_fields['size_id'] = form.size_id
    }

    // Pattern ID resolves to its tile size here; the generator resolves the ID to SVG. A
    // `border:<id>` pattern ID picks a border instead, which takes the pattern's colour (borders
    // have no size option, so the pattern's scale doesn't apply)
    let pattern_fields:Record<string, unknown> = {}
    if (form.pattern_id?.startsWith(BORDER_PATTERN_PREFIX)) {
        const border = form.pattern_id.slice(BORDER_PATTERN_PREFIX.length)
        if (is_border_id(border)) {
            pattern_fields = {
                border,
                border_color: hex_override_to_hsl(form.pattern_color) ?? undefined,
            }
        } else {
            warn_unknown('pattern_id', form.pattern_id)
        }
    } else if (form.pattern_id) {
        const pat = find_pattern(form.pattern_id)
        if (pat) {
            pattern_fields = {
                pattern: form.pattern_id,
                pattern_tile_mm: pat.tile_mm * form.pattern_scale,
            }
        } else {
            warn_unknown('pattern_id', form.pattern_id)
        }
    }

    return {
        // Text
        title1: q(form.title1),
        title1_font: build_font_config(form.title1_font, custom_fonts),
        title1_size: form.title1_size,
        title1_weight: form.title1_weight,
        title1_italic: form.title1_italic,
        title1_tracking: form.title1_tracking,
        title1_color: hex_override_to_hsl(form.title1_color) ?? undefined,

        title2: q(form.title2),
        title2_font: build_font_config(form.title2_font, custom_fonts),
        title2_size: form.title2_size,
        title2_weight: form.title2_weight,
        title2_italic: form.title2_italic,
        title2_tracking: form.title2_tracking,
        title2_color: hex_override_to_hsl(form.title2_color) ?? undefined,

        title3: q(form.title3),
        title3_font: build_font_config(form.title3_font, custom_fonts),
        title3_size: form.title3_size,
        title3_weight: form.title3_weight,
        title3_italic: form.title3_italic,
        title3_tracking: form.title3_tracking,
        title3_color: hex_override_to_hsl(form.title3_color) ?? undefined,

        title_alignment: form.title_alignment,
        title_position: form.title_position,
        title_spacing: form.title_spacing,
        title_margin_top: form.title_margin_top,
        title_margin_bottom: form.title_margin_bottom,
        title_shrink_together: form.title_shrink_together,
        auto_text_tint: form.auto_text_tint,

        subtitle: q(form.subtitle),
        subtitle_font: build_font_config(form.subtitle_font, custom_fonts),
        subtitle_size: form.subtitle_size,
        subtitle_weight: form.subtitle_weight,
        subtitle_italic: form.subtitle_italic,
        subtitle_tracking: form.subtitle_tracking,
        subtitle_color: hex_override_to_hsl(form.subtitle_color) ?? undefined,
        subtitle_alignment: form.subtitle_alignment,
        subtitle_position: form.subtitle_position,
        subtitle_spacing: form.subtitle_spacing,
        subtitle_margin_top: form.subtitle_margin_top,
        subtitle_margin_bottom: form.subtitle_margin_bottom,

        author: q(form.author),
        author_font: build_font_config(form.author_font, custom_fonts),
        author_size: form.author_size,
        author_weight: form.author_weight,
        author_italic: form.author_italic,
        author_tracking: form.author_tracking,
        author_color: hex_override_to_hsl(form.author_color) ?? undefined,
        author_alignment: form.author_alignment,
        author_position: form.author_position,
        author_margin_top: form.author_margin_top,
        author_margin_bottom: form.author_margin_bottom,

        // An empty blurb stays absent — there is nothing to render, not a default to apply
        blurb: build_blurb(form.blurb, options.typst_substitutions),
        blurb_font: build_font_config(form.blurb_font, custom_fonts),
        blurb_size: form.blurb_size,
        blurb_color: hex_override_to_hsl(form.blurb_color) ?? undefined,
        // 'auto' asks resolve_colors() to derive it; null is an explicit transparent
        blurb_bg_color: form.blurb_bg_color === 'auto'
            ? undefined
            : form.blurb_bg_color === null
                ? null
                : hex_override_to_hsl(form.blurb_bg_color) ?? undefined,
        blurb_alignment: form.blurb_alignment,
        blurb_padding: form.blurb_padding,
        blurb_width: form.blurb_width,
        blurb_spacing: form.blurb_spacing,

        // Empty spine text asks the generator to derive it from the titles/author
        spine_title: form.spine_title || undefined,
        spine_title_font: build_font_config(form.spine_title_font, custom_fonts),
        spine_title_size: form.spine_title_size,
        spine_title_weight: form.spine_title_weight,
        spine_title_italic: form.spine_title_italic,
        spine_title_tracking: form.spine_title_tracking,
        spine_title_color: hex_override_to_hsl(form.spine_title_color) ?? undefined,

        spine_author: form.spine_author || undefined,
        spine_author_font: build_font_config(form.spine_author_font, custom_fonts),
        spine_author_size: form.spine_author_size,
        spine_author_weight: form.spine_author_weight,
        spine_author_italic: form.spine_author_italic,
        spine_author_color: hex_override_to_hsl(form.spine_author_color) ?? undefined,

        // Size & print
        service_id: form.service_id,
        binding_type: form.service_id === 'custom' ? 'paperback' : form.binding_type,
        ink_type: form.ink_type || undefined,
        paper_type: form.paper_type || undefined,
        ...size_fields,

        margin_front: form.margin_front,
        margin_back: form.margin_back,
        home_print_margin: form.home_print_margin,

        // Background
        bg_image_coverage: form.bg_image_coverage,
        bg_image_edge: form.bg_image_edge,
        bg_image_edge_lines: form.bg_image_edge_lines,
        bg_color: hex_override_to_hsl(form.bg_color) ?? undefined,
        bg_color_gradient: form.bg_color_gradient,

        // The icon's placement only means something with an icon; icon_color unset is derived
        // from the image/background rather than defaulted
        ...(form.icon_id ? {
            icon_id: form.icon_id,
            icon_position: form.icon_position,
            icon_margin_top: form.icon_margin_top,
            icon_margin_bottom: form.icon_margin_bottom,
            icon_medallion: form.icon_medallion,
            icon_hues: form.icon_hues,
        } : {}),
        icon_size: form.icon_size,
        icon_color: form.icon_color || undefined,
        icon_spine: form.icon_spine,

        ...pattern_fields,
        pattern_color: form.pattern_color || undefined,

        bg_vector_id: form.bg_vector_id || undefined,

        spine_color: hex_override_to_hsl(form.spine_color),

        // Other
        isbn: form.isbn,
        cjk_variant: form.cjk_variant !== 'auto' ? form.cjk_variant : undefined,
    }
}
