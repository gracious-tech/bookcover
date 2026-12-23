
// TypeScript interfaces and Zod validation schema for the cover generator input

import {z} from 'zod'
import type {CjkVariant} from 'typst-fonts'
import {BORDER_IDS} from './borders.js'
import type {BorderId} from './borders.js'

// -- Font and layout types --

export type TitlePosition = 'top' | 'middle' | 'bottom'

export interface FontConfig {
    // Font family name as used in Typst (e.g. 'Noto Serif', 'Playfair Display')
    family:string
    // Serif/sans classification for Noto fallback selection — only needed for custom fonts
    // that aren't in the curated manifest (bundled fonts carry their own classification)
    style?:'serif' | 'sans'
}

export type IconPosition = 'top' | 'middle' | 'bottom' | 'offset'

/** How the background image is placed: wrapping the whole cover, filling the front, the front's
 *  lower two thirds, or inset on the front with rounded corners ('feature') or a painted or torn
 *  edge (an INSET_COVERAGES one, whose frame is FRAMED_COVERAGES') */
export const BG_IMAGE_COVERAGES = ['full', 'front', 'painted', 'feature', 'front_partial', 'torn'] as const
export type BgImageCoverage = typeof BG_IMAGE_COVERAGES[number]
export const INSET_COVERAGES:readonly BgImageCoverage[] = ['feature', 'painted', 'torn']
export const FRAMED_COVERAGES = ['painted', 'torn'] as const
export type FramedCoverage = typeof FRAMED_COVERAGES[number]

/** Whether a placement frames its inset with a painted or torn edge */
export function is_framed_coverage(coverage:BgImageCoverage | undefined):coverage is FramedCoverage {
    return (FRAMED_COVERAGES as readonly string[]).includes(coverage ?? '')
}

/** Whether the background may be a gradient: not behind a painted or torn picture, whose edge is
 *  filled in with the plain background colour (see frame.ts) and would show as a flat box */
export function gradient_allowed(coverage:BgImageCoverage | undefined, has_image:boolean):boolean {
    return !(has_image && is_framed_coverage(coverage))
}

/** The top edge of a lower-two-thirds ('front_partial') picture: straight across, a diagonal
 *  ('slant') or an S-curve ('wave'), any of them with two lines of the background's palette along
 *  it (bg_image_edge_lines) */
export const BG_IMAGE_EDGES = ['straight', 'slant', 'wave'] as const
export type BgImageEdge = typeof BG_IMAGE_EDGES[number]

// -- Flat top-level schema --

export interface CoverSchema {

    // TEXT

    title1:string
    title1_font?:FontConfig
    title1_size?:number      // Relative font size multiplier (default 1.0)
    title1_weight?:number    // CSS-style numeric weight (default 700)
    title1_italic?:boolean
    title1_tracking?:number   // Letter-spacing in em (default 0), see tracking.ts
    title1_color?:string     // Defaults to white/black for contrast against bg_color

    title2:string
    title2_font?:FontConfig
    title2_size?:number
    title2_weight?:number
    title2_italic?:boolean
    title2_tracking?:number
    title2_color?:string     // Defaults to title1_color

    title3:string
    title3_font?:FontConfig
    title3_size?:number
    title3_weight?:number
    title3_italic?:boolean
    title3_tracking?:number
    title3_color?:string     // Defaults to title1_color

    title_alignment?:'center'|'left'|'right'
    title_position:TitlePosition
    title_spacing?:number  // Gap between title1/title2 and title2/title3 as percent of trim height
    title_margin_top?:number  // All margins are a percent of trim height
    title_margin_bottom?:number
    // When a title line is too wide, shrink every line (and the gaps) with it, so lines keep
    // their sizes relative to each other (default false: each line shrinks on its own)
    title_shrink_together?:boolean
    // Unset front text colours (titles, subtitle, author) take a tint sampled from the image
    // (default true); false makes them plain white or near-black, whichever reads better
    auto_text_tint?:boolean

    subtitle:string
    subtitle_font?:FontConfig
    subtitle_size?:number
    subtitle_weight?:number
    subtitle_italic?:boolean
    subtitle_tracking?:number
    subtitle_color?:string
    subtitle_alignment?:'center'|'left'|'right'
    subtitle_position:TitlePosition
    subtitle_spacing?:number  // Gap between subtitle lines as percent of trim height
    subtitle_margin_top?:number
    subtitle_margin_bottom?:number

    author:string
    author_font?:FontConfig
    author_size?:number
    author_weight?:number
    author_italic?:boolean
    author_tracking?:number
    author_color?:string
    author_alignment?:'center'|'left'|'right'
    author_position:TitlePosition
    author_margin_top?:number
    author_margin_bottom?:number

    blurb:string
    blurb_font?:FontConfig
    blurb_size?:number
    blurb_color?:string
    // undefined = auto (derived over a full-wrap photo, else transparent); null = transparent
    blurb_bg_color?:string | null
    blurb_alignment?:'center'|'left'|'right'|'justified'
    blurb_padding?:number
    blurb_width?:number  // Percent of face_width, clamped to back content width
    blurb_spacing?:number  // Multiplier for the gaps between lines and paragraphs

    // spine_title/spine_author stay optional: undefined = derive from titles/author;
    // '' = explicitly empty spine text (different from unset)
    spine_title?:string
    spine_title_font?:FontConfig
    spine_title_size?:number
    spine_title_weight?:number
    spine_title_italic?:boolean
    spine_title_tracking?:number  // Letter-spacing in em (default 0), see tracking.ts
    spine_title_color?:string

    spine_author?:string
    spine_author_font?:FontConfig
    spine_author_size?:number
    spine_author_weight?:number
    spine_author_italic?:boolean
    spine_author_color?:string

    // SIZE & PRINT

    service_id:string
    size_id?:string
    page_count?:number
    binding_type:string
    ink_type?:string
    paper_type?:string

    custom_unit?:string
    custom_trim_width?:number
    custom_trim_height?:number
    custom_bleed?:number
    custom_spine?:number

    margin_back?:number
    margin_front?:number
    home_print_margin?:boolean    // white rounded margin for home inkjet printers

    // BACKGROUND

    bg_image_coverage?:BgImageCoverage
    // The top edge of a 'front_partial' picture: straight across, or cut in a shape whose deep
    // side follows the title (see BgImageEdge)
    bg_image_edge?:BgImageEdge
    bg_image_edge_lines?:boolean  // Two lines in the background's palette tones along that edge
    bg_color?:string
    bg_color_gradient?:boolean

    icon_id?:string          // Iconify ID (e.g. 'game-icons:sailboat') or raw SVG
    icon_position?:IconPosition  // A front box it stacks in above the text, or 'offset' (corner)
    icon_margin_top?:number      // Percent of trim height, like the text margins; not for 'offset'
    icon_margin_bottom?:number
    icon_size?:number        // Relative size multiplier (default 1.0; the widget offers 0.2–2.5)
    icon_medallion?:boolean  // Set the icon on a disc in its base colour
    icon_hues?:boolean       // Colour its pieces in the palette's three hues, not C1's tones
    icon_color?:string
    icon_spine?:boolean

    pattern?:string          // Raw SVG string tiled as background pattern
    pattern_tile_mm?:number  // Tile size in mm (square); defaults to 80
    pattern_color?:string

    border?:BorderId         // A decorative frame round the front face (see borders.ts)
    border_color?:string     // Defaults to a contrasting shade of the background

    bg_vector_id?:string     // Built-in procedural vector background ID (see vector_backgrounds.ts)

    spine_color?:string | null   // null → no separate spine color (spine uses primary)

    // OTHER

    isbn:string

    // Which regional Noto CJK font renders ambiguous Han-only text (glyph shapes differ by
    // region even for shared Han characters). Sentences containing kana or Hangul always
    // resolve to JP/KR per segment, and Han-only sentences containing region-specific
    // characters (simplified-only, traditional-only, or shinjitai-only forms) classify
    // themselves — this setting only breaks ties for sentences of purely shared characters,
    // plus picks HK over TC (which character evidence can't tell apart). An explicit value
    // applies the tiebreak cover-wide; 'auto' (or unset) resolves it per FIELD — each field's
    // own text decides where it can, inheriting the cover-wide detection only when the field
    // has no language signal of its own.
    cjk_variant?:CjkVariant | 'auto'
}

// -- Zod validation --

// hsl(Hdeg, S%, L%) — compatible with both CSS4 and Typst (color.hsl())
const hsl_color = z.string().regex(
    /^hsl\(\d+(?:\.\d+)?deg,\s*\d+(?:\.\d+)?%,\s*\d+(?:\.\d+)?%\)$/,
    'Must be an HSL color like hsl(200deg, 50%, 30%)',
)

// Reusable font config schema
const font_config = z.object({
    family: z.string().min(1),
    style: z.enum(['serif', 'sans']).optional(),
})

export const cover_schema = z.object({

    // Text
    title1: z.string().default(''),
    title1_font: font_config.optional(),
    title1_size: z.number().positive().optional(),
    title1_weight: z.number().int().min(100).max(900).optional(),
    title1_italic: z.boolean().optional(),
    title1_tracking: z.number().min(-0.1).max(0.5).optional(),
    title1_color: hsl_color.optional(),

    title2: z.string().default(''),
    title2_font: font_config.optional(),
    title2_size: z.number().positive().optional(),
    title2_weight: z.number().int().min(100).max(900).optional(),
    title2_italic: z.boolean().optional(),
    title2_tracking: z.number().min(-0.1).max(0.5).optional(),
    title2_color: hsl_color.optional(),

    title3: z.string().default(''),
    title3_font: font_config.optional(),
    title3_size: z.number().positive().optional(),
    title3_weight: z.number().int().min(100).max(900).optional(),
    title3_italic: z.boolean().optional(),
    title3_tracking: z.number().min(-0.1).max(0.5).optional(),
    title3_color: hsl_color.optional(),

    title_alignment: z.enum(['center', 'left', 'right']).optional(),
    title_position: z.enum(['top', 'middle', 'bottom']),
    title_spacing: z.number().nonnegative().max(50).optional(),
    title_margin_top: z.number().nonnegative().max(50).optional(),
    title_margin_bottom: z.number().nonnegative().max(50).optional(),
    title_shrink_together: z.boolean().optional(),
    auto_text_tint: z.boolean().optional(),

    subtitle: z.string().default(''),
    subtitle_font: font_config.optional(),
    subtitle_size: z.number().positive().optional(),
    subtitle_weight: z.number().int().min(100).max(900).optional(),
    subtitle_italic: z.boolean().optional(),
    subtitle_tracking: z.number().min(-0.1).max(0.5).optional(),
    subtitle_color: hsl_color.optional(),
    subtitle_alignment: z.enum(['center', 'left', 'right']).optional(),
    subtitle_position: z.enum(['top', 'middle', 'bottom']),
    subtitle_spacing: z.number().nonnegative().max(50).optional(),
    subtitle_margin_top: z.number().nonnegative().max(50).optional(),
    subtitle_margin_bottom: z.number().nonnegative().max(50).optional(),

    author: z.string().default(''),
    author_font: font_config.optional(),
    author_size: z.number().positive().optional(),
    author_weight: z.number().int().min(100).max(900).optional(),
    author_italic: z.boolean().optional(),
    author_tracking: z.number().min(-0.1).max(0.5).optional(),
    author_color: hsl_color.optional(),
    author_alignment: z.enum(['center', 'left', 'right']).optional(),
    author_position: z.enum(['top', 'middle', 'bottom']),
    author_margin_top: z.number().nonnegative().max(50).optional(),
    author_margin_bottom: z.number().nonnegative().max(50).optional(),

    blurb: z.string().default(''),
    blurb_font: font_config.optional(),
    blurb_size: z.number().positive().optional(),
    blurb_color: hsl_color.optional(),
    blurb_bg_color: hsl_color.nullable().optional(),
    blurb_alignment: z.enum(['center', 'left', 'right', 'justified']).optional(),
    blurb_padding: z.number().nonnegative().max(50).optional(),
    blurb_width: z.number().positive().max(100).optional(),
    blurb_spacing: z.number().positive().max(10).optional(),

    // spine_title/spine_author stay optional — undefined means derive, '' means explicitly empty
    spine_title: z.string().optional(),
    spine_title_font: font_config.optional(),
    spine_title_size: z.number().positive().optional(),
    spine_title_weight: z.number().int().min(100).max(900).optional(),
    spine_title_italic: z.boolean().optional(),
    spine_title_tracking: z.number().min(-0.1).max(0.5).optional(),
    spine_title_color: hsl_color.optional(),

    spine_author: z.string().optional(),
    spine_author_font: font_config.optional(),
    spine_author_size: z.number().positive().optional(),
    spine_author_weight: z.number().int().min(100).max(900).optional(),
    spine_author_italic: z.boolean().optional(),
    spine_author_color: hsl_color.optional(),

    // Size & print
    service_id: z.string().min(1),
    size_id: z.string().optional(),
    page_count: z.number().int().positive().optional(),
    binding_type: z.string().min(1),
    ink_type: z.string().optional(),
    paper_type: z.string().optional(),

    custom_unit: z.string().optional(),
    custom_trim_width: z.number().positive().optional(),
    custom_trim_height: z.number().positive().optional(),
    custom_bleed: z.number().nonnegative().optional(),
    custom_spine: z.number().nonnegative().optional(),

    margin_back: z.number().nonnegative().max(50).optional(),
    margin_front: z.number().nonnegative().max(50).optional(),
    home_print_margin: z.boolean().optional(),

    // Background
    bg_image_coverage: z.enum(BG_IMAGE_COVERAGES).optional(),
    bg_image_edge: z.enum(BG_IMAGE_EDGES).optional(),
    bg_image_edge_lines: z.boolean().optional(),
    bg_color: hsl_color.optional(),
    bg_color_gradient: z.boolean().optional(),

    icon_id: z.string().optional(),
    icon_position: z.enum(['top', 'middle', 'bottom', 'offset']).optional(),
    icon_margin_top: z.number().nonnegative().max(50).optional(),
    icon_margin_bottom: z.number().nonnegative().max(50).optional(),
    icon_size: z.number().optional(),
    icon_medallion: z.boolean().optional(),
    icon_hues: z.boolean().optional(),
    icon_color: z.string().optional(),
    icon_spine: z.boolean().optional(),

    pattern: z.string().optional(),
    pattern_tile_mm: z.number().positive().optional(),
    pattern_color: z.string().optional(),

    border: z.enum(BORDER_IDS).optional(),
    border_color: hsl_color.optional(),

    bg_vector_id: z.string().optional(),

    spine_color: hsl_color.nullable().optional(),

    // Other
    isbn: z.string().default(''),
    cjk_variant: z.enum(['auto', 'JP', 'KR', 'SC', 'TC', 'HK']).optional(),
})
