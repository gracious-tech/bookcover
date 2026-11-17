// The borders' Typst module (~100KB, its SVG artworks inlined), kept off the main barrel like the
// pattern SVGs: import it from 'bookcover-core/borders-typst'. Compile it as its own file beside
// the document and `#import "<file>": border`, so its helpers never share the document's scope

export {BORDERS_TYPST} from './generated/borders_typst.js'
