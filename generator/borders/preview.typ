// Preview sheet for the borders (see .bin/preview_borders). With no inputs, every border on an A5
// title page, three to a row; with --input border=<id>, that one border on several page shapes.
// --input color=<hex> and --input scale=<number> are passed to the borders

#import "borders.typ": border, border_ids

#let one = sys.inputs.at("border", default: none)
#let color = rgb(sys.inputs.at("color", default: "#000000"))
#let scale = float(sys.inputs.at("scale", default: "1"))

#set page(width: auto, height: auto, margin: 10mm, fill: luma(225))
#set text(font: ("Libertinus Serif", "New Computer Modern"))

// A mock page: white trim with the border drawn as paper.bible draws a title page's, halfway out
// into its margins `m` (no nearer the trim than 6mm), a demo title in the middle
#let mock_page(id, label, w, h, m) = stack(spacing: 4mm,
    box(width: w, height: h, fill: white, inset: calc.max(6mm, m / 2), {
        border(id, color: color, scale: scale)
        place(center + horizon, stack(spacing: h / 210mm * 6mm,
            align(center, text(size: h / 210mm * 30pt, weight: 700)[The Gospel of John]),
            align(center, text(size: h / 210mm * 15pt)[Berean Standard Bible])))
    }),
    align(center, text(size: 18pt, weight: 700, label)),
)

#if one == none {
    grid(columns: 3, column-gutter: 12mm, row-gutter: 12mm,
        ..border_ids.map(id => mock_page(id, id, 148mm, 210mm, 15mm)))
} else {
    // Page shapes: (label, width, height, margin)
    let shapes = (
        ("A5", 148mm, 210mm, 15mm),
        ("6×9in", 152.4mm, 228.6mm, 16mm),
        ("4×6in", 101.6mm, 152.4mm, 11mm),
        ("Square", 180mm, 180mm, 15mm),
        ("Landscape", 210mm, 148mm, 15mm),
    )
    stack(dir: ltr, spacing: 10mm, ..shapes.map(((label, w, h, m)) => mock_page(one, label, w, h, m)))
}
