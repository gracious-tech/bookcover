// The borders' picker thumbnails (~40KB together), kept off the main barrel like the pattern SVGs:
// import them from 'bookcover-core/border-thumbnails'. Each is a 2:3 black-on-transparent PNG data
// URI, meant to be shown as a CSS mask over the colour the border will be drawn in

import {BORDER_THUMBNAIL_DATA} from './generated/border_thumbnails.js'
import type {BorderId} from './borders.js'

/** Each border's thumbnail as a PNG data URI */
export const BORDER_THUMBNAILS = BORDER_THUMBNAIL_DATA as Record<BorderId, string>
