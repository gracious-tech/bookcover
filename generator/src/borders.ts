// Borders: decorative frames drawn round a title page or a cover's front face, offered to users
// as "frames" (called borders in code, since frame.ts names the painted/torn image frames).
// The drawing is Typst (generator/borders/borders.typ), bundled as one self-contained module
// behind the 'bookcover-core/borders-typst' subpath; this module holds only the ids, so it's
// cheap to import anywhere. A stored design names a border by id, so ids are permanent

import {escape_typst_str} from 'typst-utils'


/** Every border id, in the order they're offered. Must match `borders` in borders.typ (tested) */
export const BORDER_IDS = [
    'subtle', 'simple', 'short', 'twist', 'vine', 'abstract', 'burst', 'straight', 'path',
    'logic', 'logic_squares', 'scroll', 'deco',
] as const

export type BorderId = typeof BORDER_IDS[number]


/** A cover form picks a border through its pattern picker: `pattern_id` is this plus the id */
export const BORDER_PATTERN_PREFIX = 'border:'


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
