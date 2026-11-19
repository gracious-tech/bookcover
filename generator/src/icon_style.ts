
// Styling the front cover's icon beyond a flat fill. An icon made of separate pieces (most
// game-icons are: a boat's sails and hull, a book's pages and cover) gets a different tone or hue
// per piece; an icon that's only one piece gets a slight drop shadow in a darker tone instead.
// Either can sit on a medallion. Every shape stays fully opaque, since
// print RIPs handle transparency badly (see the vector backgrounds' rule in the repo AGENTS.md).
// A few curated icons draw several parts as one outline (a clef merged with its stave lines), so
// they come cut into pieces by hand instead (generator/preset_icon_splits/)

import chroma from 'chroma-js'
import svgpath from 'svgpath'

import {slot_tones} from './vector_backgrounds.js'


/** The colours a styled icon is drawn in, each a hex string */
export interface IconPalette {
    pieces:string[]  // Fills for the icon's pieces, largest piece first, cycled when there are more
    shadow:string    // The drop shadow beneath an icon that's only one piece
    disc:string      // A medallion's face
    ring:string      // A medallion's rim
}

// An icon whose largest piece is at least this share of its area reads as one shape, so it gets a
// shadow instead (the rest being specks, or such small parts that colour alone can't lift it)
const ONE_SHAPE_MIN_SHARE = 0.97

// How far the shadow is nudged down and right, as a share of the icon's size: just enough to
// lift the icon off the page without looking 3D
const SHADOW_OFFSET = 0.008

// Medallion proportions within the icon's square, out of 100: the rim's outer radius, the
// face's radius, the largest the icon's box is drawn, and the least clearance left between the
// icon and the face's edge. Most icons don't fill their box's corners, so each is measured and
// drawn as large as fits (a round one at the full size, a squarish one smaller)
const MEDALLION_RIM = 50
const MEDALLION_FACE = 47.75
const MEDALLION_ICON = 76
const MEDALLION_CLEARANCE = 4

// How far each of an icon's colours on a medallion is mixed from C1 towards white
const MEDALLION_TINTS = [0.85, 0.6]

// Points sampled along each curve when measuring a piece's outline
const CURVE_SAMPLES = 8

type Point = [number, number]

/** One continuous outline of a path, as its path data and a polygon approximating it */
interface Outline {
    d:string
    points:Point[]
    area:number
}

/** A separately fillable piece: one outline plus the holes cut in it */
interface Piece {
    d:string
    area:number
}


/**
 * The colours to style an icon with, from its base colour (C1). By default the pieces take C1's
 * dark, base and light tones. With `hues` (C1, C2 and C3 of the palette) they take those hues
 * instead. On a medallion the face is C1 with a dark rim, and the icon is stamped out of it in
 * two pale tints of C1 (or light tones of C2 and C3 with hues).
 * A one-piece icon's shadow is always C1's dark tone, whether it falls on the cover or the face.
 */
export function icon_palette(base:string, hues:string[] | null, medallion:boolean):IconPalette {
    const [c1, c1_dark, c1_light] = slot_tones(base)
    const second = hues?.[1] ?? c1_dark
    const third = hues?.[2] ?? c1_light

    // Flat on the cover: the tones or hues themselves
    if (!medallion) {
        return {
            pieces: hues ? [c1, second, third] : [c1, c1_dark, c1_light],
            shadow: c1_dark, disc: c1, ring: c1_dark,
        }
    }

    // On a C1 face. C1's own tones can't stand out on it (and a cover's C1 is often dark, such
    // as an icon given the title's colour), whereas C1 was chosen to stand out on the background
    if (hues) {
        const light_of = (hex:string) => slot_tones(hex)[2]!
        return {pieces: [light_of(second), light_of(third)], shadow: c1_dark, disc: c1,
            ring: c1_dark}
    }
    // Pale tints of C1, mixed most of the way to white, stand out on its face and stay in its
    // colour family
    const tint = (amount:number) => chroma.mix(c1, '#ffffff', amount, 'rgb').hex()
    return {pieces: MEDALLION_TINTS.map(tint), shadow: c1_dark, disc: c1, ring: c1_dark}
}


/**
 * Style an icon's SVG (as resolved, still filled with `currentColor`) in the given palette,
 * optionally on a medallion, returning a new self-contained SVG. `split` is the same icon cut
 * into pieces by hand (see find_preset_icon_split()), coloured in its paths' order rather than
 * split automatically.
 */
export function style_icon(svg:string, palette:IconPalette, medallion:boolean,
        split?:string):string {
    const icon = parse_icon(svg)
    const pieces = split ? hand_pieces(split) : automatic_pieces(icon.d)
    const shadowed = pieces.length === 0

    // The icon drawn on top: each piece in its own colour, or the whole icon in the first. Hand
    // cut pieces meet edge to edge, so they're laid over the whole icon in the first colour,
    // which keeps a hairline of background from showing along the cuts when anti-aliased
    const fill = (i:number) => palette.pieces[i % palette.pieces.length]!
    const under = shadowed || split ? recolor(icon.content, fill(0)) : ''
    const top = under + pieces.map((d, i) =>
        `<path fill-rule="evenodd" fill="${fill(i)}" d="${d}"/>`).join('')
    const defs = [`<symbol id="top" viewBox="${icon.view_box}">${top}</symbol>`]
    if (shadowed)
        defs.push(`<symbol id="shadow" viewBox="${icon.view_box}">${
            recolor(icon.content, palette.shadow)}</symbol>`)

    // Where the icon sits in the output's 100x100 square, leaving room for the shadow's nudge
    const area = medallion ? Math.min(MEDALLION_ICON,
        2 * (MEDALLION_FACE - MEDALLION_CLEARANCE) / icon_reach(icon.view_box, icon.d)) : 100
    const offset = (100 - area) / 2
    const size = shadowed ? area / (1 + SHADOW_OFFSET) : area
    const nudge = area - size

    // Medallion first, then the shadow, then the icon itself
    const body:string[] = []
    if (medallion) {
        body.push(`<circle cx="50" cy="50" r="${MEDALLION_RIM}" fill="${palette.ring}"/>`)
        body.push(`<circle cx="50" cy="50" r="${MEDALLION_FACE}" fill="${palette.disc}"/>`)
    }
    if (shadowed)
        body.push(use('shadow', offset + nudge, offset + nudge, size))
    body.push(use('top', offset, offset, size))

    return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"'
        + ` viewBox="0 0 100 100"><defs>${defs.join('')}</defs>${body.join('')}</svg>`
}


/** An icon's pieces, largest first, from its path data; none when it reads as one shape or
 *  can't be split, so it's to be shadowed */
function automatic_pieces(d:string | null):string[] {
    const pieces = d === null ? [] : split_pieces(d)
    const total = pieces.reduce((sum, piece) => sum + piece.area, 0)
    if (!pieces.length || pieces[0]!.area >= total * ONE_SHAPE_MIN_SHARE)
        return []
    return pieces.map(piece => piece.d)
}

/** How far an icon's artwork reaches from the middle of its box, as a share of half the box's
 *  size: 1 reaches the middle of an edge, √2 a corner. One that can't be measured (strokes or
 *  other shapes) is taken to fill its corners */
function icon_reach(view_box:string, d:string | null):number {
    if (d === null)
        return Math.SQRT2
    const [x, y, width, height] = view_box.split(/[\s,]+/).map(Number) as
        [number, number, number, number]
    const [cx, cy] = [x + width / 2, y + height / 2]
    let reach = 0
    for (const outline of trace_outlines(d)) {
        for (const [px, py] of outline.points)
            reach = Math.max(reach, Math.hypot(px - cx, py - cy))
    }
    return reach / (Math.max(width, height) / 2)
}

/** A hand-split icon's pieces: the path data of each of its paths, in order */
function hand_pieces(split:string):string[] {
    return [...split.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)].map(match => match[1]!)
}

/** A placed copy of one of the styled icon's symbols */
function use(id:string, x:number, y:number, size:number):string {
    const n = (value:number) => +value.toFixed(3)
    return `<use xlink:href="#${id}" x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}"/>`
}

/** Fill an icon's content with one colour in place of `currentColor` */
function recolor(content:string, color:string):string {
    return content.replace(/currentColor/g, color)
}


/**
 * An icon SVG's viewBox and content, with the root's own fill/stroke attributes carried onto a
 * wrapping group so the content still draws the same outside it. `d` is all of its path data,
 * or null when it holds anything but filled paths (strokes or other shapes), which can't be split
 */
function parse_icon(svg:string):{view_box:string, content:string, d:string | null} {
    const root = /<svg\b([^>]*)>([\s\S]*)<\/svg>/.exec(svg)
    const attrs = root?.[1] ?? ''
    const inner = root?.[2] ?? ''
    const view_box = /\bviewBox="([^"]+)"/.exec(attrs)?.[1] ?? '0 0 24 24'

    // Presentation attributes on the root apply to everything inside it
    const inherited = [...attrs.matchAll(/\s((?:fill|stroke)[a-z-]*)="([^"]*)"/g)]
        .map(([, name, value]) => ` ${name}="${value}"`).join('')
    const content = inherited ? `<g${inherited}>${inner}</g>` : inner

    // Only filled paths can be split into pieces
    const plain = !/stroke|<(?:circle|rect|ellipse|line|polyline|polygon|use|image|text)\b/
        .test(content)
    const paths = [...inner.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)].map(match => match[1]!)
    return {view_box, content, d: plain && paths.length ? paths.join(' ') : null}
}


/** Split path data into its separately fillable pieces, largest first. Outlines nested in
 *  another are holes in it (odd depth) or pieces again inside a hole (even depth) */
export function split_pieces(d:string):Piece[] {
    const outlines = trace_outlines(d)

    // Each outline's depth: how many larger outlines enclose it
    const depth = outlines.map(outline => outlines.filter(other =>
        other.area > outline.area && inside(outline.points[0]!, other.points)).length)

    // Even-depth outlines are pieces, each with the outlines directly inside it as holes
    const pieces:Piece[] = []
    outlines.forEach((outline, i) => {
        if (depth[i]! % 2)
            return
        const holes = outlines.filter((hole, j) => depth[j] === depth[i]! + 1
            && inside(hole.points[0]!, outline.points))
        pieces.push({
            d: [outline, ...holes].map(part => part.d).join(''),
            area: outline.area - holes.reduce((sum, hole) => sum + hole.area, 0),
        })
    })
    return pieces.sort((a, b) => b.area - a.area)
}


/** Break path data into its outlines (one per subpath), in absolute commands with arcs and
 *  shorthand curves expanded, each with a polygon sampled along it */
function trace_outlines(d:string):Outline[] {
    const outlines:{d:string[], points:Point[]}[] = []
    let closed = true
    svgpath(d).abs().unarc().unshort().iterate((segment, _index, x, y) => {
        const [command, ...args] = segment as [string, ...number[]]

        // A new outline starts at a move, or at the first command after a close without one
        if (command === 'M' || closed) {
            outlines.push({d: [], points: []})
            if (command !== 'M')
                outlines.at(-1)!.d.push(`M${x} ${y}`)
        }
        closed = command === 'Z'
        const outline = outlines.at(-1)!
        outline.d.push(command + args.join(' '))

        // Sample the segment's end, and points along it for curves
        if (command === 'M' || command === 'L')
            outline.points.push([args[0]!, args[1]!])
        else if (command === 'H')
            outline.points.push([args[0]!, y])
        else if (command === 'V')
            outline.points.push([x, args[0]!])
        else if (command === 'C' || command === 'Q') {
            for (let i = 1; i <= CURVE_SAMPLES; i++)
                outline.points.push(curve_point([x, y], args, i / CURVE_SAMPLES))
        }
    })
    return outlines
        .filter(outline => outline.points.length >= 3)
        .map(outline => ({d: outline.d.join(''), points: outline.points,
            area: polygon_area(outline.points)}))
}

/** A point at `t` along a cubic (6 args) or quadratic (4 args) Bézier from `start` */
function curve_point(start:Point, args:number[], t:number):Point {
    const s = 1 - t
    if (args.length === 4) {
        const [qx, qy, ex, ey] = args as [number, number, number, number]
        return [s * s * start[0] + 2 * s * t * qx + t * t * ex,
            s * s * start[1] + 2 * s * t * qy + t * t * ey]
    }
    const [ax, ay, bx, by, ex, ey] = args as [number, number, number, number, number, number]
    return [
        s ** 3 * start[0] + 3 * s * s * t * ax + 3 * s * t * t * bx + t ** 3 * ex,
        s ** 3 * start[1] + 3 * s * s * t * ay + 3 * s * t * t * by + t ** 3 * ey,
    ]
}

/** A polygon's area, whichever way round it winds */
function polygon_area(points:Point[]):number {
    let sum = 0
    points.forEach(([x1, y1], i) => {
        const [x2, y2] = points[(i + 1) % points.length]!
        sum += x1 * y2 - x2 * y1
    })
    return Math.abs(sum) / 2
}

/** Whether a point lies inside a polygon (ray casting) */
function inside([x, y]:Point, polygon:Point[]):boolean {
    let result = false
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i]!
        const [xj, yj] = polygon[j]!
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi)
            result = !result
    }
    return result
}
