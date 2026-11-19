
// Raw SVG payload for the bundled preset icons, split out from preset_icons.ts so the
// metadata (which the widget's picker needs on the main thread) can be imported without
// pulling the whole SVG payload in with it — same split as patterns.ts / patterns_svg.ts.
// The data comes from generator/preset_icon_svgs/ (downloaded from Iconify by the
// maintainer-only .bin/fetch_preset_icons, baked in by .bin/gen_preset_icons).

import {PRESET_ICON_SVGS, PRESET_ICON_SPLITS} from './generated/preset_icons_svg_data.js'

export {PRESET_ICON_SVGS, PRESET_ICON_SPLITS}

/** Raw SVG text for a bundled preset icon, keyed by its full Iconify id
 *  (e.g. "game-icons:dead-wood") — undefined for anything outside the curated preset list */
export function find_preset_icon_svg(id:string):string | undefined {
    return PRESET_ICON_SVGS[id]
}

/** A preset icon cut by hand into separately coloured pieces (from generator/preset_icon_splits/,
 *  one `<path>` per piece in colour order), for the few whose parts are merged into one outline
 *  in the original — undefined for every other icon */
export function find_preset_icon_split(id:string):string | undefined {
    return PRESET_ICON_SPLITS[id]
}
