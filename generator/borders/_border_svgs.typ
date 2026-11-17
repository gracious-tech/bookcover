// The borders' SVG artworks by name, read from svgs/. Only the source uses this file: the bundled
// borders (.bin/gen_typst_borders) replace it with the same function over inlined text
#let border_svg_text(name) = read("svgs/" + name + ".svg")
