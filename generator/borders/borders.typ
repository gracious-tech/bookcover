// Title-page and cover borders, offered to users as "frames" (called borders in code since
// bookcover-core's frame.ts already names something else). Each border is a function drawing
// into whatever area it's placed in (title pages pass the page's margin box, covers the front
// face inset from its edges), with a colour and a `scale` multiplying its size. Everything is
// sized from the area's shorter side, so a border never stretches: straight runs lengthen with
// the area and ornaments keep their shape. `border(id)` draws one by its id (see `border_ids`).
//
// The SVG artworks some borders use come from `border_svg_text()`: the source imports it from
// _border_svgs.typ, which reads svgs/; the bundled copy (.bin/gen_typst_borders) inlines them.

#import "_border_svgs.typ": border_svg_text


// One of the borders' SVG artworks by name, recoloured (fills default to black when unset)
#let recoloured_svg(name, color) = {
    let svg = border_svg_text(name)
    let svg = svg.replace("#000000", color.to-hex())
    // Patterns without an explicit fill inherit black, so give the root a fill too
    let svg = svg.replace("<svg ", "<svg fill=\"" + color.to-hex() + "\" ")
    bytes(svg)
}


// Place one corner piece in all four corners, mirrored. `piece` is drawn for the top-left
#let four_corners(piece) = {
    place(top + left, piece)
    place(top + right, scale(x: -100%, piece))
    place(bottom + left, scale(y: -100%, piece))
    place(bottom + right, scale(x: -100%, y: -100%, piece))
}


// A filled rectangle at (x, y) of size (bw, bh). Drawn as a polygon rather than a `rect`, which
// Typst's PNG export snaps to whole pixels unsmoothed, so a thin bar would come out heavier than
// the smoothed SVG artwork it joins
#let bar(x, y, bw, bh, color) = place(top + left, dx: x, dy: y,
    polygon(fill: color, (0pt, 0pt), (bw, 0pt), (bw, bh), (0pt, bh)))


// A rectangle outline of line weight `t`, its outside edge `o` in from the area's edge
#let outline_rect(w, h, o, t, color) = place(top + left, dx: o + t / 2, dy: o + t / 2,
    rect(width: w - 2 * o - t, height: h - 2 * o - t, stroke: t + color))


// A corner artwork at a third of the shorter side, mirrored into each corner with nothing joining
// them (subtle and twist)
#let corner_only_border(name, color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let s = calc.min(area.width, area.height) * scale / 3
    four_corners(image(recoloured_svg(name, color), width: s, height: s))
})))


// Subtle: a light flourish in each corner
#let border_subtle(color: black, scale: 1) = corner_only_border("subtle", color: color, scale: scale)


// Twist: an interlaced knot in each corner
#let border_twist(color: black, scale: 1) = corner_only_border("twist", color: color, scale: scale)


// Straight: a thick outer rule and a thinner inner rule all the way round, with a rosette
// nested inside the inner rule's corners. Measurements are in units of the rosette's 1600
// viewBox, drawn at a third of the shorter side
#let border_straight(color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let u = calc.min(w, h) * scale / 3 / 1600
    let outer = 24.5 * u   // Outer rule's weight
    let inner = 19 * u     // Inner rule's weight
    let gap = 20.5 * u     // Between the rules, and between the inner rule and the rosette
    outline_rect(w, h, 0pt, outer, color)
    outline_rect(w, h, outer + gap, inner, color)

    // Rosette, its artwork's top-left (45.2, 47.4 in the viewBox) moved to one gap inside the
    // inner rule. Both dimensions given, as Typst misjudges this SVG's aspect from width alone
    let inset = outer + gap + inner + gap
    let rosette = recoloured_svg("straight_rosette", color)
    four_corners(box(width: inset + 420 * u, height: inset + 420 * u,
        place(top + left, dx: inset - 45.2 * u, dy: inset - 47.4 * u,
            image(rosette, width: 1600 * u, height: 1600 * u))))
})))


// Path: two parallel bars all the way round. At each corner the inner bar forms a square ring
// (the corner of the inner rectangle), and the outer bar steps inward around it, crossing the
// inner bar, so it meets itself in a square corner. Proportions are in units of the bar's
// thickness
#let border_path(color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let t = calc.min(w, h) * scale * 0.01484  // Bar thickness
    let g = t * 1.3    // The one gap between any two bars
    let a = t + g      // Inner bar's offset from the edge (the ring's hole is the gap)
    let b = a + t      // Ring size, and where the inner bar's far side lies
    let c = b + g      // Where the outer bar turns inward, one gap past the ring
    let d = c + t      // Far side of the turned-in step

    // A bar in this border's colour
    let fill(x, y, bw, bh) = bar(x, y, bw, bh, color)

    // One corner, drawn for the top-left: the ring's top and left sides, then the outer bar's
    // step (down from the top bar, across from the left bar), meeting in a square corner
    let corner = box(width: d, height: d, {
        fill(0pt, 0pt, b, t)
        fill(0pt, 0pt, t, b)
        fill(c, 0pt, t, d)
        fill(0pt, c, d, t)
    })
    four_corners(corner)

    // Inner bars: the ring's bottom and right sides, running edge to edge
    fill(0pt, a, w, t)
    fill(0pt, h - b, w, t)
    fill(a, 0pt, t, h)
    fill(w - b, 0pt, t, h)

    // Outer bars: between the hooks at either end
    fill(c, 0pt, w - 2 * c, t)
    fill(c, h - t, w - 2 * c, t)
    fill(0pt, c, t, h - 2 * c)
    fill(w - t, c, t, h - 2 * c)
})))


// A single line round the whole area, with an existing corner pattern set in a little from it
// in each corner. `size` scales the pattern relative to its old size (its square drawn at a
// third of the shorter side); the line and gap stay the same whatever the size. `weight`
// multiplies the line's thickness, the gap staying the same from its inner edge. `aspect` is the
// pattern's height over its width, for one that isn't square (its width is then the size)
#let ruled_corner_border(name, size: 1, weight: 1, aspect: 1, color: black, scale: 1) = place(
        top + left, layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let base = calc.min(w, h) * scale / 3  // The scale everything is measured against
    let s = base * size  // Pattern's width
    let t = base * 0.01 * weight  // Line weight
    let g = base * 0.06  // Gap between the line and the pattern

    // The outer line, its outside edge on the area's edge
    place(top + left, dx: t / 2, dy: t / 2,
        rect(width: w - t, height: h - t, stroke: t + color))

    // Pattern corners, inset from the line. Both dimensions given, so the pattern is never
    // squeezed into a box of another shape
    four_corners(pad(t + g, image(recoloured_svg(name, color), width: s, height: s * aspect)))
})))


// A corner pattern (one of the SVG artworks) at a third of the shorter side, its arms continued as
// straight lines to the next corner. `vb` is the pattern's viewBox size. `top_arm` is (where the line starts along the
// edge, its centre's distance from the edge, its thickness) for the horizontal arm, in viewBox
// units, and `side_arm` the same for the vertical one
#let joined_corner_border(name, vb, top_arm, side_arm, color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let u = calc.min(w, h) * scale / 3 / vb
    four_corners(image(recoloured_svg(name, color), width: vb * u, height: vb * u))

    // Lines along the top and bottom, then down both sides
    let (start, centre, t) = top_arm.map(v => v * u)
    for y in (centre - t / 2, h - centre - t / 2) {
        bar(start, y, w - 2 * start, t, color)
    }
    let (start, centre, t) = side_arm.map(v => v * u)
    for x in (centre - t / 2, w - centre - t / 2) {
        bar(x, start, t, h - 2 * start, color)
    }
})))


// Simple: corners whose arms each end in a spike tapering to a point, and a line running from
// under the spike to the next corner's
#let border_simple(color: black, scale: 1) = joined_corner_border("simple", 1600,
    (1200, 188.75, 12.5), (1200, 188.9, 12.5), color: color, scale: scale)


// Short: leafy corners, a line a little heavier than the stem running from each arm's
// end ball to the next corner's, so the balls sit on it like beads
#let border_short(color: black, scale: 1) = joined_corner_border("short", 1200,
    (881, 218, 10), (891, 210.5, 10), color: color, scale: scale)


// Vine: bordered, the vines at 60% of their old size
#let border_vine(color: black, scale: 1) = ruled_corner_border("vine", size: 0.6, color: color,
    scale: scale)


// Abstract: bordered with a double-weight line, the pattern at its old size
#let border_abstract(color: black, scale: 1) = ruled_corner_border("abstract", weight: 2, color: color,
    scale: scale)


// Burst: bordered with a double-weight line, the pattern at its old size
#let border_burst(color: black, scale: 1) = ruled_corner_border("burst", weight: 2, color: color,
    scale: scale)


// Logic: a maze-like piece in each corner on a grid of square cells, every bar one cell thick
// and every gap between parallel bars two cells, inside a plain one-cell border line two cells
// away from it. Each corner's outer line steps inward around a small ring and runs a short way
// along each side. An arm hangs off it on each side: a loop, then a long bar ending in a foot. A
// second ring sits free on the diagonal. The cell is 8.858 300ths of a third of the shorter side
#let border_logic(color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let g = calc.min(w, h) * scale / 3 * 8.858 / 300  // One grid cell

    // Border line round the whole area, the corner pieces inset two cells inside it
    outline_rect(w, h, 0pt, g, color)
    let inset = 3 * g

    // A bar along row `r` from column `c0` to `c1`, inclusive, and its counterpart down column
    // `c` from row `r0` to `r1`
    let hbar(r, c0, c1) = bar(c0 * g, r * g, (c1 - c0 + 1) * g, g, color)
    let vbar(c, r0, r1) = bar(c * g, r0 * g, g, (r1 - r0 + 1) * g, color)
    // A square ring of bars from cell (`c`, `r`) to (`c` + 3, `r` + 3)
    let ring(c, r) = {
        hbar(r, c, c + 3)
        hbar(r + 3, c, c + 3)
        vbar(c, r, r + 3)
        vbar(c + 3, r, r + 3)
    }

    // One corner, drawn for the top-left
    let corner = box(width: 28 * g, height: 28 * g, {
        // Corner ring, and the outer line's step around it and its run along each side
        ring(0, 0)
        vbar(6, 0, 6)
        hbar(6, 0, 6)
        hbar(0, 6, 27)
        vbar(0, 6, 27)
        // Top arm: down from the outer line, back into a loop, then the long bar and its foot
        vbar(15, 0, 6)
        hbar(6, 9, 15)
        vbar(9, 3, 6)
        hbar(3, 9, 21)
        vbar(21, 3, 6)
        // Left arm, the top arm mirrored across the diagonal
        hbar(15, 0, 6)
        vbar(6, 9, 15)
        hbar(9, 3, 6)
        vbar(3, 9, 21)
        hbar(21, 3, 6)
        // The free ring on the diagonal
        ring(9, 9)
    })
    four_corners(pad(inset, corner))
})))


// Logic squares: logic's corner ring with the outer line stepping round it and joining the
// corners, and two more rings of the same size either side of the step, instead of the arms
#let border_logic_squares(color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let g = calc.min(w, h) * scale / 3 * 8.858 / 300  // One grid cell, as in logic

    // A filled rectangle `cw` × `ch` cells at cell (`c`, `r`)
    let cells(c, r, cw, ch) = bar(c * g, r * g, cw * g, ch * g, color)
    // A square ring of one-cell bars from cell (`c`, `r`) to (`c` + 3, `r` + 3)
    let ring(c, r) = {
        cells(c, r, 4, 1)
        cells(c, r + 3, 4, 1)
        cells(c, r, 1, 4)
        cells(c + 3, r, 1, 4)
    }

    // One corner, drawn for the top-left: the corner ring, the outer line's step around it,
    // then the pair of rings either side of the step
    let corner = box(width: 13 * g, height: 13 * g, {
        ring(0, 0)
        cells(6, 0, 1, 7)
        cells(0, 6, 7, 1)
        ring(9, 3)
        ring(3, 9)
    })
    four_corners(corner)

    // Outer line between the corners' steps
    bar(6 * g, 0pt, w - 12 * g, g, color)
    bar(6 * g, h - g, w - 12 * g, g, color)
    bar(0pt, 6 * g, g, h - 12 * g, color)
    bar(w - g, 6 * g, g, h - 12 * g, color)
})))


// Scroll: a tulip pointing out of each corner between two leaves, with a scroll along each edge
// growing from its base (a large spiral, then a smaller one curling the other way), from which a
// thin line runs on to the next corner, and a small four-pointed star inside the corner.
// Designed in units where the corner spans ~80, its outermost points at 10, then drawn mirrored
// across the diagonal for the left arm
#let border_scroll(color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let u = calc.min(w, h) * scale / 250  // One design unit
    let o = 10  // The design's outermost extent, placed on the area's edge
    let scroll_weight = 1.8 * u
    let line_weight = 1.1 * u

    // Adding, scaling and mirroring design points
    let add(p, q) = (p.at(0) + q.at(0), p.at(1) + q.at(1))
    let sub(p, q) = (p.at(0) - q.at(0), p.at(1) - q.at(1))
    let mul(p, k) = (p.at(0) * k, p.at(1) * k)
    let swap(p) = (p.at(1), p.at(0))

    // A point at angle `a` on a scroll's spiral round `c`, starting at radius `r0` at angle `a0`
    // (radians, 0 pointing right, increasing clockwise on the page) and ending at `a1` with
    // `e` of that radius. Its outer ring stays nearly round, then it tightens quickly into the
    // middle, as a hand-drawn scroll does
    let spiral_at(c, r0, a0, a1, e, a) = {
        let t = calc.abs(a - a0) / calc.abs(a1 - a0)
        let r = r0 * (1 - calc.pow(t, 1.6) * (1 - e))
        (c.at(0) + r * calc.cos(a), c.at(1) + r * calc.sin(a))
    }

    // That spiral as cubic segments (c1, c2, end), one per eighth of a turn
    let spiral(c, r0, a0, a1, e) = {
        let pt(a) = spiral_at(c, r0, a0, a1, e, a)
        let slope(a) = mul(sub(pt(a + 0.001), pt(a - 0.001)), 1 / 0.002)
        let n = calc.max(1, int(calc.round(calc.abs(a1 - a0) / (calc.pi / 4))))
        range(n).map(i => {
            let a = a0 + (a1 - a0) * i / n
            let b = a0 + (a1 - a0) * (i + 1) / n
            let step = (b - a) / 3
            (add(pt(a), mul(slope(a), step)), sub(pt(b), mul(slope(b), step)), pt(b))
        })
    }

    // A design point's position in the area
    let at(p) = ((p.at(0) - o) * u, (p.at(1) - o) * u)

    // Draw a design-unit path, `start` then cubic segments, through `tf` (identity or swap)
    let draw(start, segs, tf: p => p, stroke: none, fill: none) = place(top + left,
        curve(stroke: stroke, fill: fill,
            curve.move(at(tf(start))),
            ..segs.map(((c1, c2, end)) => curve.cubic(at(tf(c1)), at(tf(c2)), at(tf(end)))),
            ..if fill != none { (curve.close(),) }))
    let pen = (paint: color, thickness: scroll_weight, cap: "round", join: "round")

    // A filled dot of radius `r` at a design point
    let dot(p, r) = place(top + left, dx: at(p).at(0) - r * u, dy: at(p).at(1) - r * u,
        circle(radius: r * u, fill: color))

    // The top arm's scroll: a lead from the knot at the flower's base into the bottom of the
    // large spiral, which curls up and over to the left and in; from its right side a branch
    // rises into the small spiral, curling the other way. The thin line leaves the small
    // spiral's right side
    let knot = (35.5, 35.8)
    let turns = 1.35 * 2 * calc.pi
    let big_c = (53, 29.5)
    let big_r = 11.5
    let big_a0 = calc.pi / 2
    let big = spiral(big_c, big_r, big_a0, big_a0 - turns, 0.2)
    let big_start = (big_c.at(0), big_c.at(1) + big_r)
    let lead = ((add(knot, (4, 3)), sub(big_start, (6, 0)), big_start),)
    let small_c = (75.5, 26.5)
    let small_r = 8.4
    let small_a0 = 1.5 * calc.pi
    let small_turns = 1.2 * 2 * calc.pi
    let small = spiral(small_c, small_r, small_a0, small_a0 + small_turns, 0.15)
    let small_start = (small_c.at(0), small_c.at(1) - small_r)
    let branch_start = spiral_at(big_c, big_r, big_a0, big_a0 - turns, 0.2, 0)
    let branch = ((add(branch_start, (0.6, -6)), sub(small_start, (5.5, 0)), small_start),)
    let line_start = spiral_at(small_c, small_r, small_a0, small_a0 + small_turns, 0.15,
        2 * calc.pi - 0.3)

    // A leaf: a crescent from the knot to a tip near the top edge, bulging away from the tulip
    let leaf_start = (33.6, 34.5)
    let leaf = (
        ((31, 27), (30.5, 17), (35.8, 10.6)),
        ((35, 16.5), (35.8, 26), (37.6, 34)),
    )

    // The tulip, pointing out along the diagonal: a stem swelling into a rounded cup, with a
    // petal curling out either side and a pointed one in the centre. Points are (along the
    // diagonal, across it) from the knot
    let along = (-calc.sqrt(0.5), -calc.sqrt(0.5))
    let across = (calc.sqrt(0.5), -calc.sqrt(0.5))
    let tp(a, c) = add(add(knot, mul(along, a)), mul(across, c))
    let tulip_start = tp(2, -1.2)
    let tulip = (
        (tp(4, -1.2), tp(5, -1.2), tp(6.5, -1.5)),     // Stem
        (tp(9, -4), tp(13, -4.4), tp(16, -4.2)),       // The cup's rounded side
        (tp(18, -4.6), tp(20.5, -5.6), tp(22.5, -6.2)), // Out to a side petal's tip
        (tp(21.5, -4.6), tp(20.5, -3), tp(20, -2.2)),  // Back in to the notch
        (tp(21.5, -1.8), tp(23, -0.8), tp(24.5, 0)),   // Up to the centre petal's tip
        (tp(23, 0.8), tp(21.5, 1.8), tp(20, 2.2)),     // Down to the other notch
        (tp(20.5, 3), tp(21.5, 4.6), tp(22.5, 6.2)),   // Out to the other side petal's tip
        (tp(20.5, 5.6), tp(18, 4.6), tp(16, 4.2)),     // Back to the cup
        (tp(13, 4.4), tp(9, 4), tp(6.5, 1.5)),         // The cup's other side
        (tp(5, 1.2), tp(4, 1.2), tp(2, 1.2)),          // Stem
    )

    // The star: a square's corners on the diagonals, its sides curving in
    let star_c = (51, 51)
    let star_points = ((-1, -1), (1, -1), (1, 1), (-1, 1)).map(d => add(star_c, mul(d, 4.8)))
    let star = range(4).map(i => {
        let p = star_points.at(i)
        let q = star_points.at(calc.rem(i + 1, 4))
        (add(star_c, mul(sub(p, star_c), 0.6)), add(star_c, mul(sub(q, star_c), 0.6)), q)
    })

    // One corner, drawn for the top-left: both arms' scrolls (with a dot where each spiral ends)
    // and leaves, then the shared tulip, knot and star
    let corner = box(width: 90 * u, height: 90 * u, {
        for tf in (p => p, swap) {
            draw(knot, lead + big, tf: tf, stroke: pen)
            draw(branch_start, branch + small, tf: tf, stroke: pen)
            dot(tf(big.last().last()), 1.6)
            dot(tf(small.last().last()), 1.6)
            draw(leaf_start, leaf, tf: tf, fill: color)
        }
        draw(tulip_start, tulip, fill: color)
        dot(knot, 3.2)
        draw(star_points.at(0), star, fill: color)
    })
    four_corners(corner)

    // Thin lines from each small spiral to the next corner's
    let (x0, y0) = line_start.map(v => (v - o) * u)
    let t = line_weight
    bar(x0, y0 - t / 2, w - 2 * x0, t, color)
    bar(x0, h - y0 - t / 2, w - 2 * x0, t, color)
    bar(y0 - t / 2, x0, t, h - 2 * x0, color)
    bar(w - y0 - t / 2, x0, t, h - 2 * x0, color)
})))


// Points on a cubic Bézier, `n` + 1 of them evenly spaced in t
#let bezier_points(p0, p1, p2, p3, n) = range(n + 1).map(i => {
    let s = i / n
    let u = 1 - s
    range(2).map(k => u * u * u * p0.at(k) + 3 * u * u * s * p1.at(k)
        + 3 * u * s * s * p2.at(k) + s * s * s * p3.at(k))
})


// Unit normal of the segment from `a` to `b`
#let segment_normal(a, b) = {
    let dx = b.at(0) - a.at(0)
    let dy = b.at(1) - a.at(1)
    let len = calc.sqrt(dx * dx + dy * dy)
    (-dy / len, dx / len)
}


// A polyline offset sideways by `o`, mitred at each point so sharp bends stay sharp and the
// offset stays `o` from both segments meeting there
#let offset_polyline(pts, o) = {
    let n = pts.len()
    range(n).map(i => {
        let n1 = segment_normal(pts.at(calc.max(i - 1, 0)), pts.at(calc.max(i, 1)))
        let n2 = segment_normal(pts.at(calc.min(i, n - 2)), pts.at(calc.min(i + 1, n - 1)))
        let scale = o / (1 + n1.at(0) * n2.at(0) + n1.at(1) * n2.at(1))
        range(2).map(k => pts.at(i).at(k) + (n1.at(k) + n2.at(k)) * scale)
    })
}


// Where segment a-b crosses segment c-d, or none
#let segments_cross(a, b, c, d) = {
    let r = (b.at(0) - a.at(0), b.at(1) - a.at(1))
    let s = (d.at(0) - c.at(0), d.at(1) - c.at(1))
    let denom = r.at(0) * s.at(1) - r.at(1) * s.at(0)
    if calc.abs(denom) < 1e-12 { return none }
    let qp = (c.at(0) - a.at(0), c.at(1) - a.at(1))
    let t = (qp.at(0) * s.at(1) - qp.at(1) * s.at(0)) / denom
    let u = (qp.at(0) * r.at(1) - qp.at(1) * r.at(0)) / denom
    // A little tolerance (2% of a segment), so a crossing at or just past a segment's end still
    // counts: the mitred point at a sharp bend can stop a hair short of the line it should meet
    let e = 0.02
    if t >= -e and t <= 1 + e and u >= -e and u <= 1 + e {
        (a.at(0) + r.at(0) * t, a.at(1) + r.at(1) * t)
    }
}


// A polyline with its small loops cut out where it crosses itself. Offsetting a curve inward by
// more than its radius makes such a loop (a spike at a sharp bend, or at a tight curve's apex);
// cutting it at the crossing leaves the sharp corner the outline should have
#let remove_loops(pts, window: 90) = {
    let n = pts.len()
    let out = ()
    let i = 0
    while i < n - 1 {
        out.push(pts.at(i))
        // The furthest later segment nearby that crosses this one, if any
        let jump = none
        for j in range(i + 2, calc.min(i + window, n - 1)) {
            let x = segments_cross(pts.at(i), pts.at(i + 1), pts.at(j), pts.at(j + 1))
            if x != none {
                jump = (j, x)
            }
        }
        if jump != none {
            out.push(jump.at(1))
            i = jump.at(0) + 1
        } else {
            i += 1
        }
    }
    out.push(pts.last())
    out
}


// Distance from a point to the nearest of a polyline's points (densely sampled, so close enough)
#let distance_to(p, pts) = calc.min(..pts.map(q => calc.sqrt(
    calc.pow(p.at(0) - q.at(0), 2) + calc.pow(p.at(1) - q.at(1), 2))))


// A short step from `p` along the polyline `over` (taken at its nearest point), in whichever
// direction is closer to `dir`
#let along_nearest(p, over, dir, step) = {
    let d2 = over.map(q => calc.pow(p.at(0) - q.at(0), 2) + calc.pow(p.at(1) - q.at(1), 2))
    let i = d2.position(v => v == calc.min(..d2))
    let a = over.at(calc.max(i - 1, 0))
    let b = over.at(calc.min(i + 1, over.len() - 1))
    let tx = b.at(0) - a.at(0)
    let ty = b.at(1) - a.at(1)
    let len = calc.sqrt(tx * tx + ty * ty)
    let sign = if tx * dir.at(0) + ty * dir.at(1) < 0 { -1 } else { 1 }
    (p.at(0) + sign * tx / len * step, p.at(1) + sign * ty / len * step)
}


// Split a polyline into the runs lying further than `r` from the polyline `over`, each run ending
// exactly where it reaches that distance (so it meets the edge of a ribbon of half-width `r`).
// Each cut end then turns a short way along that edge, so with a mitred join it tucks inside
// the line it meets instead of its square end poking out past it. Only points for which
// `cuts(point)` is true are cut
#let runs_outside(pts, over, r, cuts: p => true) = {
    // The end of a run turned along the edge it meets, continuing the way it was heading
    let tuck(end, from) = along_nearest(end, over,
        (end.at(0) - from.at(0), end.at(1) - from.at(1)), 0.3)
    let dist = pts.map(p => if cuts(p) { distance_to(p, over) } else { calc.inf })
    let runs = ()
    let run = ()
    for i in range(pts.len()) {
        let inside = dist.at(i) < r
        // The point between this one and the last where the distance crosses `r`
        let crossing = if i > 0 and (dist.at(i - 1) < r) != inside {
            let f = (r - dist.at(i - 1)) / (dist.at(i) - dist.at(i - 1))
            range(2).map(k => pts.at(i - 1).at(k) + (pts.at(i).at(k) - pts.at(i - 1).at(k)) * f)
        }
        if inside {
            if run.len() > 0 {
                runs.push(run + (crossing, tuck(crossing, pts.at(i - 1))))
                run = ()
            }
        } else {
            if crossing != none {
                run.push(tuck(crossing, pts.at(i)))
                run.push(crossing)
            }
            run.push(pts.at(i))
        }
    }
    if run.len() > 1 {
        runs.push(run)
    }
    runs
}


// A stroked line through densely spaced points, after mapping each through `at`
#let polyline_curve(pts, at, stroke) = {
    let q = pts.map(at)
    place(top + left, curve(stroke: stroke, curve.move(q.at(0)), ..q.slice(1).map(curve.line)))
}


// How far before a twist's bends its lines leave their straight runs, so that each line's bend
// (earlier on the inside of the turn) is drawn by the twist. The twist's lines start a little
// further back still, overlapping the runs so no seam shows where they meet
#let lead_in = 0.5


// The lines of a twist where the band's ribbons swap sides and back, as polylines in grid units
// (d, v): `d` the line number in from the area's edge (0 to 3) and `v` along the side from the
// twist's centre. At -`half` each ribbon bends sharply off its straight run, crosses the band on
// a slant, and curves round to the far side of the band at the centre (`reach` beyond its
// middle), then back the same way. `bend` is how far along the slant runs before curving, and
// `round` how far before the centre the curve begins to straighten. The inner ribbon passes over
// at both crossings, or with `alternate` the outer one does at the first. Depends only on these
// numbers, so Typst computes each twist once however many times it's drawn
#let twist_lines(half, bend, round, reach, alternate) = {
    let n = 90  // Points per half of each curve
    // A ribbon's centre line, from a short straight lead-in on its own side (`from`) across to
    // `to` at the centre and back, `dir` the slant's direction across the band (1 outward)
    let ribbon(from, to, dir) = {
        let slant = (-dir * 0.87, 0.5)
        let first = ((from, -half - lead_in - 0.25),) + bezier_points((from, -half),
            (from + slant.at(0) * bend, -half + slant.at(1) * bend), (to, -round), (to, 0), n)
        first + first.rev().slice(1).map(((d, v)) => (d, -v))
    }
    let inner = ribbon(2.5, 0.5 - reach, 1)
    let outer = ribbon(0.5, 2.5 + reach, -1)
    // Each ribbon's edges, cut where they pass under the other
    let first = p => p.at(1) < 0
    let second = p => p.at(1) > 0
    let lines = ()
    for o in (-0.5, 0.5) {
        lines += runs_outside(remove_loops(offset_polyline(inner, o)), outer, 0.5,
            cuts: if alternate { first } else { p => false })
        lines += runs_outside(remove_loops(offset_polyline(outer, o)), inner, 0.5,
            cuts: if alternate { second } else { p => true })
    }
    lines
}


// Draw a twist (see `twist_lines`), `at` mapping its grid units to the area
#let twist(half, at, stroke, bend: 1.3, round: 1.1, reach: 0.1, alternate: false) = {
    for line in twist_lines(half, bend, round, reach, alternate) {
        polyline_curve(line, at, stroke)
    }
}


// Deco: four evenly spaced lines all the way round, a maze of straight lines in each corner, and
// a twist in the middle of each side where the band's two ribbons (its outer and inner pair of
// lines) swap sides round an eye and swap back. Sized from the area's shorter side: the 4 lines
// span 3 grid squares of a 34-square side, each a quarter of a square thick
#let border_deco(color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let g = calc.min(w, h) * scale / 34  // The spacing between neighbouring lines
    let t = g / 4                // Line weight
    let stroke = (paint: color, thickness: t, cap: "butt", join: "miter")

    // A grid line's centre, `k` lines in from the area's edge (0 the outermost)
    let p(k) = k * g + t / 2

    // Bars along grid row `r` from column `c0` to `c1`, and down column `c` from row `r0` to
    // `r1`, inclusive, overlapping by a line's width where they meet
    let hbar(r, c0, c1) = bar(p(c0) - t / 2, p(r) - t / 2, p(c1) - p(c0) + t, t, color)
    let vbar(c, r0, r1) = bar(p(c) - t / 2, p(r0) - t / 2, t, p(r1) - p(r0) + t, color)

    // The corner's maze, drawn for the top-left
    let corner = box(width: p(5) + t, height: p(5) + t, {
        for (r, c0, c1) in ((0, 0, 3), (1, 1, 2), (2, 1, 4), (3, 0, 4), (4, 0, 2), (4, 3, 4),
                (5, 1, 2), (5, 3, 5)) {
            hbar(r, c0, c1)
        }
        for (c, r0, r1) in ((0, 0, 3), (1, 1, 2), (2, 1, 2), (3, 0, 2), (4, 0, 4), (5, 1, 5)) {
            vbar(c, r0, r1)
        }
    })
    four_corners(corner)

    // Twists: a compact one centred on the top and bottom, a longer one on each side
    let top_half = 1.45
    let side_half = 2.35
    let top_twist = (bend: 0.9, round: 0.6, alternate: true)
    twist(top_half, ((d, v)) => (w / 2 + v * g, p(d)), stroke, ..top_twist)
    twist(top_half, ((d, v)) => (w / 2 + v * g, h - p(d)), stroke, ..top_twist)
    twist(side_half, ((d, v)) => (p(d), h / 2 + v * g), stroke)
    twist(side_half, ((d, v)) => (w - p(d), h / 2 + v * g), stroke)

    // The four lines along the top and bottom, from where each leaves the corner (the first at
    // column 4, the rest at 5) to the twist, both halves
    for (r, c) in ((0, 4), (1, 5), (2, 5), (3, 5)) {
        let len = w / 2 - (top_half + lead_in) * g - (p(c) - t / 2)
        for y in (p(r) - t / 2, h - p(r) - t / 2) {
            bar(p(c) - t / 2, y, len, t, color)
            bar(w / 2 + (top_half + lead_in) * g, y, len, t, color)
        }
    }

    // The four lines down each side, from where each leaves the corner (the first at row 4, the
    // second at 5, the inner two at 3) to the twist, both halves
    for (c, r) in ((0, 4), (1, 5), (2, 3), (3, 3)) {
        let len = h / 2 - (side_half + lead_in) * g - (p(r) - t / 2)
        for x in (p(c) - t / 2, w - p(c) - t / 2) {
            bar(x, p(r) - t / 2, t, len, color)
            bar(x, h / 2 + (side_half + lead_in) * g, t, len, color)
        }
    }
})))


// Fret: a double line all the way round, winding at each corner through a knot of three square
// frets. Every line is a third of a grid square thick, on a grid of 96 squares to the shorter
// side; the corner spans 10 grid lines
#let border_fret(color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let g = calc.min(w, h) * scale / 96  // The spacing between neighbouring grid lines
    let t = g / 3                        // Line weight

    // A grid line's centre, `k` lines in from the area's edge (0 the outermost)
    let p(k) = k * g + t / 2

    // Bars along grid row `r` from column `c0` to `c1`, and down column `c` from row `r0` to
    // `r1`, inclusive, overlapping by a line's width where they meet
    let hbar(r, c0, c1) = bar(p(c0) - t / 2, p(r) - t / 2, p(c1) - p(c0) + t, t, color)
    let vbar(c, r0, r1) = bar(p(c) - t / 2, p(r0) - t / 2, t, p(r1) - p(r0) + t, color)

    // The corner's knot, drawn for the top-left
    let corner = box(width: p(9) + t / 2, height: p(9) + t / 2, {
        for (r, c0, c1) in ((0, 0, 3), (0, 4, 7), (1, 1, 2), (1, 5, 6), (2, 1, 2), (2, 3, 6),
                (3, 0, 2), (3, 3, 7), (4, 0, 4), (4, 5, 8), (5, 1, 4), (5, 5, 9), (6, 1, 2),
                (7, 0, 3), (8, 0, 4), (9, 1, 5)) {
            hbar(r, c0, c1)
        }
        for (c, r0, r1) in ((0, 0, 3), (0, 4, 7), (1, 1, 2), (1, 5, 6), (2, 1, 4), (2, 5, 6),
                (3, 0, 4), (3, 5, 7), (4, 0, 2), (4, 3, 8), (5, 1, 2), (5, 3, 9), (6, 1, 2),
                (7, 0, 3), (8, 0, 4), (9, 1, 5)) {
            vbar(c, r0, r1)
        }
    })
    four_corners(corner)

    // The double line between the corners: the outer one leaving each knot at line 8, the
    // inner one at line 9
    for (k, from) in ((0, 8), (1, 9)) {
        let start = p(from) - t / 2
        bar(start, p(k) - t / 2, w - 2 * start, t, color)
        bar(start, h - p(k) - t / 2, w - 2 * start, t, color)
        bar(p(k) - t / 2, start, t, h - 2 * start, color)
        bar(w - p(k) - t / 2, start, t, h - 2 * start, color)
    }
})))


// Meander: a band of Greek keys all the way round, between a double line on its outer side and
// a single line on its inner side, with a square spiral in a box at each corner. The band is 8
// grid squares deep (lines on grid lines 0, 1, 7 and 8, the keys between), every line half a
// square thick, on a grid of 125 squares to the shorter side. The keys repeat every 6 squares;
// each side fits as many as it holds and spreads what's left evenly between them, so the keys
// themselves are never stretched
#let border_meander(color: black, scale: 1) = place(top + left,
        layout(area => block(width: area.width, height: area.height, {
    let w = area.width
    let h = area.height
    let q = calc.min(w, h) * scale / 125  // One grid square
    let t = q / 2                         // Line weight
    let stroke = (paint: color, thickness: t, cap: "square", join: "miter")

    // A grid line's centre, `k` squares in from the area's edge
    let p(k) = k * q + t / 2

    // The outer and inner lines all the way round. The inner one also closes off each corner's
    // box, and the bands' ends meet it
    for k in (0, 8) {
        outline_rect(w, h, k * q, t, color)
    }

    // One key as a line through (v, d): `v` squares along the side from its start, `d` in from
    // the area's edge. It rises from the inner line, spirals in and out again, and ends on the
    // outer pair's inner line
    let key = ((0, 7), (0, 2), (4, 2), (4, 5), (2, 5), (2, 4), (3, 4), (3, 3), (1, 3), (1, 6),
        (5, 6), (5, 1))

    // One side's band, `len` long between its corner boxes, `at` mapping (v, d) to the area from
    // v = 0 at the first box: its two lines, a line across each end joining them (the keys'
    // depth, clear of the outer and inner lines), then the keys spread along it
    let band(len, at) = {
        let run = len / q
        for v in (0, run) {
            polyline_curve(((v, 1), (v, 7)), at, stroke)
        }
        for d in (1, 7) {
            polyline_curve(((0, d), (run, d)), at, stroke)
        }
        // As many keys as fit, each 5 squares wide, with equal gaps (ideally 1 square) between
        // them and at either end
        let n = calc.max(1, int(calc.round((run - 1) / 6)))
        let gap = (run - 5 * n) / (n + 1)
        if gap < 0.75 and n > 1 {
            n -= 1
            gap = (run - 5 * n) / (n + 1)
        }
        for i in range(n) {
            let start = gap + i * (5 + gap)
            polyline_curve(key.map(((v, d)) => (start + v, d)), at, stroke)
        }
    }
    let across = w - 2 * p(8)
    let down = h - 2 * p(8)
    band(across, ((v, d)) => (p(8) + v * q, p(d)))
    band(across, ((v, d)) => (p(8) + v * q, h - p(d)))
    band(down, ((v, d)) => (p(d), p(8) + v * q))
    band(down, ((v, d)) => (w - p(d), p(8) + v * q))

    // The corner boxes' spirals, winding in from the box's inner line, mirrored into each corner
    let spiral = ((1, 8), (1, 1), (7, 1), (7, 7), (2, 7), (2, 2), (6, 2), (6, 6), (3, 6), (3, 3),
        (5, 3), (5, 5), (4, 5), (4, 4))
    for (fx, fy) in ((false, false), (true, false), (false, true), (true, true)) {
        polyline_curve(spiral, ((x, y)) => (
            if fx { w - p(x) } else { p(x) },
            if fy { h - p(y) } else { p(y) },
        ), stroke)
    }
})))


// Flowers: flowering vines curling out of each corner along both edges, inside a line all the
// way round. The artwork (from Openclipart, public domain) is taller than it is wide
#let border_flowers(color: black, scale: 1) = ruled_corner_border("flowers", size: 0.95,
    aspect: 404.82 / 344.33, color: color, scale: scale)


// Every border by id, in the order they're offered
#let borders = (
    subtle: border_subtle,
    simple: border_simple,
    short: border_short,
    twist: border_twist,
    vine: border_vine,
    abstract: border_abstract,
    burst: border_burst,
    straight: border_straight,
    path: border_path,
    logic: border_logic,
    logic_squares: border_logic_squares,
    scroll: border_scroll,
    deco: border_deco,
    fret: border_fret,
    meander: border_meander,
    flowers: border_flowers,
)


// The border ids, in order
#let border_ids = borders.keys()


// Draw the border `id` into the area it's placed in
#let border(id, color: black, scale: 1) = (borders.at(id))(color: color, scale: scale)
