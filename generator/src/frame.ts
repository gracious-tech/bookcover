
// Apply a decorative PNG frame mask to an image using the Canvas API

// Platform-injectable frame processing function — generator-web passes frame_image, generator-node
// its sharp version (sharp_frame_image). The output keeps the image's own aspect ratio, as large as
// fits within max_width x max_height pixels.
export type FrameImageFn = (
    image:Blob, frame_data:Blob, bg:string, max_width:number, max_height:number) => Promise<Blob>

import {asset_path, FRAMES_DIR} from './assets.js'

// Frame filenames within the assets/frames/ directory
export const FRAME_FILES:Record<'painted'|'torn', string> = {
    'painted': 'painted.png',
    'torn': 'torn.png',
}

// Build a path to a frame asset file
export function frame_asset_path(base:string, frame:'painted'|'torn'):string {
    return asset_path(base, FRAMES_DIR, FRAME_FILES[frame])
}

/** Create a 2D canvas — a DOM element on the main thread, OffscreenCanvas inside a worker */
function make_canvas(width:number, height:number):HTMLCanvasElement|OffscreenCanvas {
    if (typeof document === 'undefined') {
        return new OffscreenCanvas(width, height)
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
}

// JPEG quality for the framed picture: high enough to keep the edge's fine brushwork clean
const JPEG_QUALITY = 0.92

/** Export a canvas' contents as a JPEG Blob (handles both canvas types) */
function canvas_jpeg_blob(canvas:HTMLCanvasElement|OffscreenCanvas):Promise<Blob> {
    if ('convertToBlob' in canvas) {
        return canvas.convertToBlob({type: 'image/jpeg', quality: JPEG_QUALITY})
    }
    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob)
                resolve(blob)
            else
                reject(new Error('canvas.toBlob returned null'))
        }, 'image/jpeg', JPEG_QUALITY)
    })
}

/**
 * Compute source crop rect so the image covers the canvas (like CSS object-fit: cover),
 * centered with no distortion.
 */
function cover_crop(
    iw:number, ih:number, cw:number, ch:number,
):{sx:number, sy:number, sw:number, sh:number} {
    const scale = Math.max(cw / iw, ch / ih)
    const sw = cw / scale
    const sh = ch / scale
    const sx = (iw - sw) / 2
    const sy = (ih - sh) / 2
    return {sx, sy, sw, sh}
}

/** Largest whole-pixel size at the image's aspect ratio that fits within the max box
 *  (like CSS object-fit: contain) */
export function contain_size(
    iw:number, ih:number, max_w:number, max_h:number,
):{width:number, height:number} {
    const scale = Math.min(max_w / iw, max_h / ih)
    return {
        width: Math.max(1, Math.round(iw * scale)),
        height: Math.max(1, Math.round(ih * scale)),
    }
}

/** How the frame is turned and mirrored to fit a width x height picture (the canvas and sharp
 *  versions both draw it this way: mirrored, then turned by quarter_turns quarter turns) */
export function frame_orientation(frame_width:number, frame_height:number, width:number,
        height:number):{quarter_turns:number, mirror_h:boolean, mirror_v:boolean} {
    // NOTE RANDOMNESS DISABLED
    // Randomness was added in anticipation of multi-image books, but annoying for cover
    // for the frame to always be changing
    const random_num = 0  // Set to Math.random() for multi-image books

    // Constrain rotation so the frame's orientation aligns with the canvas:
    // matching orientations (both portrait or both landscape) → 0° or 180°;
    // mismatched orientations → 90° or 270° to bring them into alignment.
    const frame_portrait  = frame_height >= frame_width
    const canvas_portrait = height >= width
    const rot_candidates  = frame_portrait === canvas_portrait ? [0, 2] : [1, 3]
    return {
        quarter_turns: rot_candidates[Math.floor(random_num * 2)]!,
        mirror_h: random_num < 0.5,
        mirror_v: random_num < 0.5,
    }
}

/**
 * Apply a decorative frame to an image.
 *
 * The output canvas takes the image's own aspect ratio, as large as fits within
 * max_width x max_height, so the image is never cropped or stretched.
 *
 * The frame PNG has a white (opaque) border and transparent center.
 * The opaque border is used to cut away the image edges (destination-out blend), and the
 * background colour then fills in beneath what's left, so the result is opaque: printers
 * flatten any transparency left in a PDF, and Lulu's flattening turned the see-through edge a
 * visibly different shade from the cover around it.
 *
 * Rotation is constrained so the frame's natural orientation matches the canvas:
 * same orientation (both portrait or both landscape) → 0° or 180°;
 * different orientations → 90° or 270°. Horizontal and vertical flips are always random.
 * This ensures the frame always covers the canvas edges correctly.
 *
 * @param image      - Source image as a Blob
 * @param frame_data - Frame PNG as a Blob (loaded by the platform wrapper from assets)
 * @param bg         - CSS colour of the cover behind the picture, filled in under its edge
 * @param max_width  - Largest output canvas width in pixels
 * @param max_height - Largest output canvas height in pixels
 * @returns JPEG Blob with frame applied
 */
export async function frame_image(
    image:Blob,
    frame_data:Blob,
    bg:string,
    max_width:number,
    max_height:number,
):Promise<Blob> {

    // Size the output canvas to the image's aspect ratio within the max box
    const img_bitmap = await createImageBitmap(image)
    const {width, height} = contain_size(img_bitmap.width, img_bitmap.height, max_width, max_height)

    // Create output canvas (worker-safe)
    const canvas = make_canvas(width, height)
    const ctx = (canvas as HTMLCanvasElement).getContext('2d')!

    // Draw image covering canvas (only trims the rounding of contain_size, no distortion)
    const {sx, sy, sw, sh} = cover_crop(img_bitmap.width, img_bitmap.height, width, height)
    ctx.drawImage(img_bitmap, sx, sy, sw, sh, 0, 0, width, height)
    img_bitmap.close()

    // Load frame PNG from caller-provided data
    const frame_bitmap = await createImageBitmap(frame_data)

    const {quarter_turns: rot_steps, mirror_h, mirror_v} = frame_orientation(
        frame_bitmap.width, frame_bitmap.height, width, height)
    const angle_rad = rot_steps * (Math.PI / 2)
    const scale_x   = mirror_h ? -1 : 1
    const scale_y   = mirror_v ? -1 : 1

    // When rotated 90°/270° the draw dimensions must be swapped so the frame
    // fills the canvas in screen space (the rotation exchanges width and height).
    const draw_w = rot_steps % 2 === 1 ? height : width
    const draw_h = rot_steps % 2 === 1 ? width  : height

    // Draw frame with destination-out: opaque frame pixels erase image pixels beneath them,
    // leaving transparent where the frame border is and image visible through the center
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.translate(width / 2, height / 2)
    ctx.rotate(angle_rad)
    ctx.scale(scale_x, scale_y)
    ctx.drawImage(frame_bitmap, -draw_w / 2, -draw_h / 2, draw_w, draw_h)
    ctx.restore()
    frame_bitmap.close()

    // destination-over: the background fills in beneath what's left, softly through the edge's
    // partly erased pixels
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, width, height)

    return canvas_jpeg_blob(canvas)
}
