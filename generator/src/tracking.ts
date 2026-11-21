// Letter-spacing (Typst's `tracking`) for the front's text and the spine title: the options an
// editor offers, and when spacing is left out because it would break the text apart

import {get_bundled_font} from 'typst-fonts'


/** The letter-spacing options an editor offers, in em. Tight is a visible step in from normal
 *  for most fonts, though heavy serif capitals (Bevan) start to touch at it */
export const TRACKING_OPTIONS = {
    tight: -0.05,
    normal: 0,
    wide: 0.15,
    wider: 0.22,
} as const

export type TrackingOption = keyof typeof TRACKING_OPTIONS


// Text whose letters are all in scripts that take letter-spacing well: cased alphabets, Hebrew,
// and the CJK scripts. Letters of any other script (Arabic, Indic, Thai...) join or stack, and
// spacing them out breaks them apart. Anything that isn't a letter (digits, punctuation,
// combining marks) doesn't decide it
const SPACEABLE = new RegExp('^(?:\\P{L}|[' + ['Latin', 'Greek', 'Cyrillic', 'Armenian',
    'Georgian', 'Hebrew', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Bopomofo']
    .map(script => `\\p{Script=${script}}`).join('') + '])*$', 'u')


/** Whether a font family's letters join (a connected script), so it takes no letter-spacing */
export function is_connected_font(family:string):boolean {
    return get_bundled_font(family)?.connected === true
}


/** The letter-spacing to really apply to a piece of text: as asked, or none when its font is
 *  a connected script or its letters are in a script that spacing would break */
export function effective_tracking(text:string, tracking:number, family:string):number {
    if (!tracking || is_connected_font(family) || !SPACEABLE.test(text)){
        return 0
    }
    return tracking
}
