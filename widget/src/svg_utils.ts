
// SVG and general utility functions shared across widget components

/** Convert an SVG string to a base64 data URL for use as an img src */
export function svg_data_url(svg:string):string {
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)))
}

/** Convert an SVG string to a CSS `url('…')` value for background-image. encodeURIComponent()
 *  leaves `'` alone, and one (e.g. an apostrophe in an SVG comment) would end the quoted string */
export function svg_css_url(svg:string):string {
    return 'url(\'data:image/svg+xml,' + encodeURIComponent(svg).replace(/'/g, '%27') + '\')'
}

/** White or black, whichever contrasts more against a hex color (ITU-R BT.601) — a cheap
 *  perceptual-luma check for UI swatch labels, not the WCAG-based math bookcover-core uses for
 *  actual cover print colors (see is_dark_color there) */
export function contrast_color(hex:string):string {
    const [r, g, b] = hex_to_rgb(hex).map(c => c / 255) as [number, number, number]
    return (0.299 * r + 0.587 * g + 0.114 * b) > 0.5 ? '#000000' : '#ffffff'
}

/** Parse a 6-digit hex color (with or without '#') into 0-255 [r, g, b] channels */
function hex_to_rgb(hex:string):[number, number, number] {
    const stripped = hex.replace('#', '')
    return [0, 2, 4].map(i => parseInt(stripped.slice(i, i + 2), 16)) as [number, number, number]
}

// Below this "redmean" distance (0 to ~765) two colors read as one at thumbnail size
const MIN_VISIBLE_DISTANCE = 100

/** `fill`, unless it's too close to `bg` to see on it, in which case black or white (whichever
 *  contrasts with `bg`) — for picker thumbnails, which must show each option's shape even when
 *  the chosen color would hide it. Uses the cheap "redmean" approximation of perceived distance */
export function visible_fill(fill:string, bg:string):string {
    const [r1, g1, b1] = hex_to_rgb(fill)
    const [r2, g2, b2] = hex_to_rgb(bg)
    const r_mean = (r1 + r2) / 2
    const distance = Math.sqrt(
        (2 + r_mean / 256) * (r1 - r2) ** 2
        + 4 * (g1 - g2) ** 2
        + (2 + (255 - r_mean) / 256) * (b1 - b2) ** 2,
    )
    return distance < MIN_VISIBLE_DISTANCE ? contrast_color(bg) : fill
}

// Zoom range and sensitivity shared by all preview components
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 2.0
export const ZOOM_SENS = 0.001

/** Returns a wheel event handler that adjusts zoom within bounds and calls back with the new value */
export function make_zoom_wheel_handler(get_zoom:() => number, set_zoom:(v:number) => void):(e:WheelEvent) => void {
    return (e:WheelEvent) => {
        set_zoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, get_zoom() - e.deltaY * ZOOM_SENS)))
    }
}

/** Standard debounce — delays fn until ms have elapsed since last call */
export function debounce(fn:() => void, ms:number):() => void {
    let timer:ReturnType<typeof setTimeout>
    return () => {
        clearTimeout(timer)
        timer = setTimeout(fn, ms)
    }
}
