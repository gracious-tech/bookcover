
// DPI estimation for uploaded background images — warns when a source image doesn't have
// enough pixels to print cleanly at its current bg_image_coverage size (see cover.typ's
// per-coverage placement branches for the target boxes mirrored below)

import type {FormState} from './form_state'
import {compute_cover_dims} from './dimensions'
import {i18n} from './i18n'
import {INSET_COVERAGES} from 'bookcover-web'

const {t} = i18n.global

// Below this effective DPI, print quality is visibly degraded (soft/pixelated)
const VERY_LOW_DPI = 150
// Below this, a photo's quality is below print-industry standard but often still acceptable
const LOW_DPI = 300

export type DpiLevel = 'ok' | 'low' | 'very_low'

type TargetMm = {width:number, height:number}
type CoverDims = ReturnType<typeof compute_cover_dims>

/** Full-spread target box, i.e. the 'full' bg_image_coverage placement */
function full_target_mm(dims:CoverDims):TargetMm {
    return {width: dims.cover_total_width.toNumber(), height: dims.cover_total_height.toNumber()}
}

/** Front panel + bleed target box, i.e. the 'front' bg_image_coverage placement */
function front_target_mm(dims:CoverDims):TargetMm {
    return {
        width: dims.cover_face_width.toNumber() + dims.cover_bleed.toNumber(),
        height: dims.cover_total_height.toNumber(),
    }
}

// Where a two-thirds picture's box starts (sync: cover.typ's edge_y_at and draw_shaped_picture): at
// its top edge's highest point, as a fraction of the face's height, below any lines along it, each
// a fraction of its width thick
const EDGE_TOP:Record<FormState['bg_image_edge'], number> = {straight: 1 / 3, slant: 0.147, wave: 0.233}
const EDGE_LINES_WIDTH = 2 * 0.012

/** Lower 2/3 of the front panel, i.e. the 'front_partial' bg_image_coverage placement: the box
 *  from its top edge's highest point (below any lines), out into the bleed on the right and bottom */
function front_partial_target_mm(dims:CoverDims, form:FormState):TargetMm {
    const face_w = dims.cover_face_width.toNumber()
    const face_h = dims.cover_face_height.toNumber()
    const bleed = dims.cover_bleed.toNumber()
    const top = face_h * EDGE_TOP[form.bg_image_edge]
        + (form.bg_image_edge_lines ? face_w * EDGE_LINES_WIDTH : 0)
    return {width: face_w + bleed, height: face_h + bleed - top}
}

/** Inset on the front panel, i.e. the 'feature'/'painted'/'torn' bg_image_coverage placement: the
 *  image's own aspect ratio fitted inside the inset box (sync: cover.typ's box_w/box_h) */
function feature_target_mm(dims:CoverDims, px_w:number, px_h:number):TargetMm {
    const box_w = dims.cover_face_width.toNumber() - 30
    const box_h = dims.cover_face_height.toNumber() * 0.5
    const scale = Math.min(box_w / px_w, box_h / px_h)
    return {width: px_w * scale, height: px_h * scale}
}

/** Target box (mm) for a given bg_image_coverage value and image pixel size */
function position_target_mm(
    dims:CoverDims, coverage:FormState['bg_image_coverage'], px_w:number, px_h:number,
    form:FormState,
):TargetMm {
    if (coverage === 'full')
        return full_target_mm(dims)
    if (coverage === 'front_partial')
        return front_partial_target_mm(dims, form)
    if (INSET_COVERAGES.includes(coverage))
        return feature_target_mm(dims, px_w, px_h)
    return front_target_mm(dims)
}

/** Whole pixel dimensions needed to hit a given DPI at the target box's physical size (mm).
 *  Rounded, so the size the warning shows is exactly the size the check demands */
function required_px(target_mm:TargetMm, dpi:number):{width:number, height:number} {
    return {
        width: Math.round(target_mm.width / 25.4 * dpi),
        height: Math.round(target_mm.height / 25.4 * dpi),
    }
}

/** Whether pixel size (px_w, px_h) reaches a DPI across a target box — on both axes, since
 *  "cover" fit stretches the thinner axis most (a fitted inset scales both axes alike) */
function meets_dpi(px_w:number, px_h:number, target_mm:TargetMm, dpi:number):boolean {
    const required = required_px(target_mm, dpi)
    return px_w >= required.width && px_h >= required.height
}

/** Classify a pixel size fit into a target box into a warning tier */
function dpi_level(px_w:number, px_h:number, target_mm:TargetMm):DpiLevel {
    if (!meets_dpi(px_w, px_h, target_mm, VERY_LOW_DPI))
        return 'very_low'
    if (!meets_dpi(px_w, px_h, target_mm, LOW_DPI))
        return 'low'
    return 'ok'
}

/** Format a pixel size for display, e.g. "2400×3600px" */
function format_px(width:number, height:number):string {
    return `${width}×${height}px`
}

/** Pixel dimensions needed to hit a given DPI at the target box, formatted for display */
function format_recommended_px(target_mm:TargetMm, dpi:number):string {
    const required = required_px(target_mm, dpi)
    return format_px(required.width, required.height)
}

export interface BgImageDpiWarning {
    level:DpiLevel
    title:string
    body:string
    actual_size:string
    // Only set at the 'very_low' tier — the 150dpi floor below "recommended"
    acceptable_size?:string
    recommended_size:string
}

/** Check an uploaded background image's resolution against its current bg_image_coverage
 *  placement. An illustration prints well at less than a photo needs, having little fine detail to
 *  lose, so it's only warned about when very low. Returns null when it's high enough resolution (no warning needed). When the
 *  current placement is 'full' or 'front' and a front-cover-only crop (the 'feature' box, the
 *  smallest placement) would clear the 150dpi floor, the warning notes that the image may
 *  still work if the user narrows the placement. */
export function check_bg_image_dpi(form:FormState, px_w:number, px_h:number, illustration = false)
        :BgImageDpiWarning | null {
    const dims = compute_cover_dims(form)
    const coverage = form.bg_image_coverage
    const target_mm = position_target_mm(dims, coverage, px_w, px_h, form)
    const level = dpi_level(px_w, px_h, target_mm)
    if (level === 'ok' || (level === 'low' && illustration))
        return null

    const title = level === 'very_low' ? t('dpi_warning.title_very_low') : t('dpi_warning.title_low')
    let body = level === 'very_low' ? t('dpi_warning.body_very_low') : t('dpi_warning.body_low')

    if (level === 'very_low' && (coverage === 'full' || coverage === 'front')) {
        if (meets_dpi(px_w, px_h, feature_target_mm(dims, px_w, px_h), VERY_LOW_DPI))
            body += t('dpi_warning.body_front_suffix')
    }

    return {
        level, title, body,
        actual_size: format_px(px_w, px_h),
        acceptable_size: level === 'very_low' ? format_recommended_px(target_mm, VERY_LOW_DPI) : undefined,
        recommended_size: format_recommended_px(target_mm, LOW_DPI),
    }
}
