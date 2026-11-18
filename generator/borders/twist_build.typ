// The twist deco draws in the middle of each side, where the band's two ribbons swap sides
// round an eye and swap back. Working out its lines is too slow to repeat for every page, so
// .bin/gen_border_twist runs this once (`typst query`, the <twist> metadata) and writes them to
// twist.typ, which borders.typ imports. Rerun it after changing anything here.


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


// The twist deco uses, in grid units (see `twist_lines`)
#let half = 2.35
#metadata((half: half, lead_in: lead_in, lines: twist_lines(half, 1.3, 1.1, 0.1, false))) <twist>
