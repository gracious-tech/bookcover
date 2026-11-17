// One border (--input border=<id>) on a transparent 2:3 page, for its picker thumbnail (see
// .bin/gen_border_thumbnails). Black on transparent, so a picker can show it in any colour by
// using it as a mask

#import "borders.typ": border

#set page(width: 40mm, height: 60mm, margin: 2mm, fill: none)
#border(sys.inputs.at("border"))
