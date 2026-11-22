// Borders: decorative frames drawn round a title page or a cover's front face, offered to users
// as "frames" (called borders in code, since frame.ts names the painted/torn image frames).
// The drawing is Typst (generator/borders/borders.typ), bundled as one self-contained module
// behind the 'bookcover-core/borders-typst' subpath; this module holds only the ids, so it's
// cheap to import anywhere. A stored design names a border by id, so ids are permanent

import {escape_typst_str} from 'typst-utils'
import {BORDER_REACH} from './generated/border_reach.js'


/** Every border id, in the order they're offered. Must match `borders` in borders.typ (tested) */
export const BORDER_IDS = [
    'line', 'double_line', 'subtle', 'twist', 'scroll', 'simple', 'short', 'vine', 'flowers',
    'burst', 'abstract', 'straight', 'signal', 'rounded_corners', 'logic_squares', 'logic', 'path',
    'fret', 'meander', 'deco', 'panels', 'flowerpanels', 'stamp', 'fish', 'bubbles',
] as const

export type BorderId = typeof BORDER_IDS[number]


/** A cover form picks a border through its pattern picker: `pattern_id` is this plus the id */
export const BORDER_PATTERN_PREFIX = 'border:'


/** How far in text must sit to clear a border: from the sides (x) and from the top and bottom (y),
  * as fractions of the shorter side of the area it's drawn in (measured by .bin/measure_borders) */
export function border_reach(id:BorderId):{x:number, y:number} {
    return BORDER_REACH[id] ?? {x: 0, y: 0}
}


/** Whether a string names a border */
export function is_border_id(id:string):id is BorderId {
    return (BORDER_IDS as readonly string[]).includes(id)
}


/** Typst code drawing a border into the area it's placed in, for a document that has imported
  * `border` from the borders module. `color` is a hex colour, `scale` multiplies its size */
export function border_typst_call(id:BorderId, color:string, scale = 1):string {
    return `border("${escape_typst_str(id)}", color: rgb("${escape_typst_str(color)}"), `
        + `scale: ${Number(scale.toFixed(4))})`
}
