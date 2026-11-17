// One border (--input border=<id>) filling a 100×150mm page, for .bin/measure_borders to find how
// far in it reaches

#import "borders.typ": border

#set page(width: 100mm, height: 150mm, margin: 0mm, fill: none)
#border(sys.inputs.at("border"))
