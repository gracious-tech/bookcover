// One border's top-left corner (--input border=<id>), for its picker thumbnail (see
// .bin/gen_border_thumbnails): the border drawn on a 2:3 area, cropped to a square showing the
// corner at about 45% of the area's shorter side. Black on transparent, so a picker can show it
// in any colour by using it as a mask

#import "borders.typ": border

#let area_w = 66mm   // The area the border is drawn on (2:3)
#let edge = 1.5mm    // Space before the border's outer edge
#let side = 30mm     // The square shown

#set page(width: side, height: side, margin: 0mm, fill: none)
#place(top + left, dx: edge, dy: edge, box(width: area_w, height: area_w * 3 / 2,
    border(sys.inputs.at("border"))))
