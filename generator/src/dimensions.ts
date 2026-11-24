
// Resolve cover dimensions from a parsed schema using printing-services

import {get_service, get_custom_dimensions} from 'printing-services'
import type {GetDimensionsArgs, GetDimensionsResult, SizeId,
    BindingTypeId, PaperTypeId, InkTypeId} from 'printing-services'
import {SCHEMA_DEFAULTS} from './defaults.js'

export type {GetDimensionsResult}

/** The size/print-related subset of CoverSchema (and, structurally, of FormState — its fields
 *  are always-populated versions of these same names) that resolve_dimensions actually reads.
 *  Narrowed to this rather than the full CoverSchema so hosts with a FormState-shaped object
 *  (the widget) can call it directly instead of duplicating this logic — see
 *  widget/src/dimensions.ts, which used to do exactly that and had drifted out of sync (it never
 *  passed paper_type/ink_type, which KDP and ctrlprint both require for an accurate spine width). */
export interface DimensionInputs {
    service_id:string
    size_id?:string
    page_count?:number
    binding_type:string
    ink_type?:string
    paper_type?:string
    custom_unit?:string
    custom_trim_width?:number
    custom_trim_height?:number
    custom_bleed?:number
    custom_spine?:number
}

// Convert a value to mm based on its unit
function to_mm(v:number, unit:'mm' | 'inch'):number {
    return unit === 'inch' ? v * 25.4 : v
}

/**
 * Compute cover dimensions from a parsed schema (or any DimensionInputs-shaped object, e.g. a
 * FormState). Uses the printing-services library to resolve dimensions from a service, or
 * builds custom dimensions directly.
 */
export function resolve_dimensions(schema:DimensionInputs):GetDimensionsResult {
    if (schema.service_id === 'custom') {
        const unit = (schema.custom_unit ?? SCHEMA_DEFAULTS.custom_unit) as 'mm' | 'inch'
        const custom_size:SizeId | {width:number, height:number} = schema.size_id
            ? schema.size_id as SizeId
            : {width: to_mm(schema.custom_trim_width!, unit), height: to_mm(schema.custom_trim_height!, unit)}
        return get_custom_dimensions({
            unit: 'mm',
            size: custom_size,
            bleed: to_mm(schema.custom_bleed ?? SCHEMA_DEFAULTS.custom_bleed, unit),
            spine: to_mm(schema.custom_spine ?? SCHEMA_DEFAULTS.custom_spine, unit),
        })
    }

    const service = get_service(schema.service_id as Parameters<typeof get_service>[0])
    const dims_args:GetDimensionsArgs = {
        size: schema.size_id ? schema.size_id as SizeId
            : {unit: schema.custom_unit as 'inch' | 'mm', width: schema.custom_trim_width!, height: schema.custom_trim_height!},
        pages: schema.page_count!,
        binding_type: schema.binding_type as BindingTypeId,
        unit: 'mm',
    }
    if (service.cover_calc_requires_paper && schema.paper_type) {
        dims_args.paper_type = schema.paper_type as PaperTypeId
    }
    if (service.cover_calc_requires_ink && schema.ink_type) {
        dims_args.ink_type = schema.ink_type as InkTypeId
    }
    return service.get_dimensions(dims_args)
}


/**
 * Lay a cover's faces apart for printing them as separate pages (generate()'s `pdf_pages`): a
 * spine twice the bleed wide takes the place of any real one, empty of spine content, so each
 * face can carry its own artwork out into its half of the gap. pdf_pages cuts each page a bleed
 * past its face, which then lands mid-gap, giving each page an inner bleed of its own art rather
 * than the other face's. A cover without bleed needs no gap, and the back face (which everything
 * else, barcode included, is measured from) stays where it was.
 */
export function faces_apart(dims:GetDimensionsResult):GetDimensionsResult {
    const gap = dims.cover_bleed.times(2)
    const shift = gap.minus(dims.cover_spine)
    return {
        ...dims,
        cover_spine: gap,
        cover_trim_width: dims.cover_trim_width.plus(shift),
        cover_total_width: dims.cover_total_width.plus(shift),
        cover_region_spine: {...dims.cover_region_spine, w: gap},
        cover_region_front: {...dims.cover_region_front, x: dims.cover_region_front.x.plus(shift)},
        cover_has_spine: false,
        cover_has_spine_text: false,
    }
}
