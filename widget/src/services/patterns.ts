
// Widget-side pattern helpers — built on top of the generator's list_patterns()
//
// Pattern METADATA (id/name/tile_mm/aspect_ratio) is tiny and loads with the app. The SVG
// payload is ~220KB and only the preview swatches need it, so it lives behind a dynamic
// import and is fetched off the critical path (see load_pattern_svgs below).

import {ref} from 'vue'
import {list_patterns, BORDER_IDS, BORDER_PATTERN_PREFIX} from 'bookcover-web'
import type {PatternDef, BorderId} from 'bookcover-web'
import {report_error} from '../error_report'
import {svg_css_url} from '../svg_utils'

export type {PatternDef}

export const PATTERNS:PatternDef[] = list_patterns()

// Diverse patterns shown as the trigger strip when no pattern is selected
const PREVIEW_PATTERN_IDS = ['boxes', 'brick-wall', 'bubbles', 'circuit-board']
export const PREVIEW_PATTERNS:PatternDef[] = PREVIEW_PATTERN_IDS
    .map(id => PATTERNS.find(p => p.id === id))
    .filter(Boolean) as PatternDef[]

// The SVG payload once loaded, keyed by pattern id — empty until load_pattern_svgs() resolves.
// Reactive so the swatches (which render blank meanwhile) fill in when it arrives
const pattern_svgs = ref<Record<string, string>>({})

// A border (decorative frame round the front face) as the picker offers it: listed before the
// tiled patterns, chosen by setting pattern_id to its `pattern_id`
export interface BorderTile {
    id:BorderId
    pattern_id:string
    name:string
}

export const BORDER_TILES:BorderTile[] = BORDER_IDS.map(id => ({
    id,
    pattern_id: BORDER_PATTERN_PREFIX + id,
    // Like the patterns' names, a plain English label from the id ("logic_squares" → "Logic squares")
    name: id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' '),
}))

// The borders' thumbnails once loaded (with the pattern SVGs), keyed by border id
const border_thumbnails = ref<Record<string, string>>({})

// Kept so concurrent callers share one import rather than racing
let svgs_promise:Promise<void> | null = null

/**
 * Load the pattern SVG payload on demand. Safe to call repeatedly — the chunk is fetched once.
 * Callers don't need to await it: swatches render blank until it resolves and then fill in.
 */
export function load_pattern_svgs():Promise<void> {
    if (!svgs_promise) {
        svgs_promise = Promise.all([
            import('bookcover-web/patterns-svg'),
            import('bookcover-web/border-thumbnails'),
        ]).then(([patterns, borders]) => {
            pattern_svgs.value = patterns.PATTERN_SVGS
            border_thumbnails.value = borders.BORDER_THUMBNAILS
        }).catch((error:unknown) => {
            // Leave the swatches blank rather than breaking the picker — patterns still
            // apply to the cover itself, since the worker resolves the SVG independently
            console.error('Failed to load pattern SVGs:', error)
            report_error(error, 'Failed to load pattern SVGs')
            svgs_promise = null
        })
    }
    return svgs_promise
}

/** The border a pattern_id picks, if it picks one */
export function find_border_tile(pattern_id:string | null):BorderTile | undefined {
    return BORDER_TILES.find(b => b.pattern_id === pattern_id)
}

/** CSS for a border's thumbnail drawn in `fill`: the thumbnail is a mask over that colour, fitted
  * inside the element (put it on an inner element, so the tile keeps its own background) */
export function get_border_preview_style(border:BorderTile, fill:string):Record<string, string> {
    const url = border_thumbnails.value[border.id]
    if (!url)
        return {}
    return {
        backgroundColor: fill,
        maskImage: `url(${url})`,
        maskSize: 'contain',
        maskRepeat: 'no-repeat',
        maskPosition: 'center',
    }
}

/** Look up a pattern by ID */
export function find_pattern(id:string):PatternDef | undefined {
    return PATTERNS.find(p => p.id === id)
}

/** Generate a CSS background-image value for the preview swatch by substituting the fill color */
export function get_preview_url(pattern:PatternDef | undefined, fill = '#ffffff'):string {
    if (!pattern)
        return ''
    const svg = pattern_svgs.value[pattern.id]
    if (!svg)
        return ''
    return svg_css_url(svg.replace(/currentColor/g, fill))
}

/** Return a CSS background-size string using tile_mm directly as pixels, preserving aspect ratio */
export function get_preview_size(pattern:PatternDef | undefined):string {
    if (!pattern)
        return '80px 80px'
    const w = pattern.tile_mm * 2
    return `${w}px ${Math.round(w / pattern.aspect_ratio)}px`
}

