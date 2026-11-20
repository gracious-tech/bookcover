
// Reactive "colors currently in this cover" list — every explicit *_color field plus the
// colors resolve_colors() would auto-derive right now, split into "chosen"/"auto" groups and
// deduplicated within each. Fed into Coloris's swatchGroups option (see coloris.ts) so every
// color picker in the sidebar shows the same reusable palette, grouped under "Chosen"/"Auto"
// labels. A single global cache, matching image_regions_cache.ts/fonts.ts's singleton pattern
// — this app assumes one form instance per JS context
//
// Each field is only included while its associated content is actually going to render — e.g.
// icon_color is skipped while no icon is selected, spine colors are skipped once the spine is
// too narrow for printing-services to place anything on it — so the palette never suggests a
// color for something that isn't currently part of the cover.

import {ref, watch} from 'vue'
import {resolve_colors, cover_schema, hex_override_to_hsl, darken_hsl, auto_pattern_color,
    synthesize_fill, all_image_regions, generate_palette, gradient_allowed} from 'bookcover-web'
import type {ResolvedColors} from 'bookcover-web'
import type {FormState} from './form_state'
import {build_schema} from './schema'
import {blurb_has_text} from './blurb_text'
import {image_regions} from './image_regions_cache'
import {compute_cover_dims} from './dimensions'
import {debounce} from './svg_utils'
import {find_vector_background} from './services/vector_backgrounds'

/** True once the blurb's ProseMirror doc actually contains text (the blank-form doc is a
 *  single empty paragraph, which flattens to an empty string) */
function has_blurb_text(form:FormState):boolean {
    return blurb_has_text(form.blurb)
}

/** True while the spine is wide enough for printing-services to place spine text on it —
 *  mirrors the cover_has_spine_text flag generator-node/PreviewPane.vue already key off */
function has_spine_text(form:FormState):boolean {
    try {
        return compute_cover_dims(form).cover_has_spine_text
    } catch {
        return true // dims not resolvable yet (mid-edit) — don't suppress
    }
}

/** True while the cover has a spine panel at all (some custom/binding configurations don't) */
function has_spine(form:FormState):boolean {
    try {
        return compute_cover_dims(form).cover_has_spine
    } catch {
        return true
    }
}

// One entry per *_color field: which FormState key holds its explicit value, which
// resolve_colors() key(s) hold its auto-derived value, and when it's actually in play
interface ColorFieldSpec {
    form_key:'title1_color' | 'title2_color' | 'title3_color' | 'subtitle_color' | 'author_color'
        | 'blurb_color' | 'blurb_bg_color' | 'spine_title_color' | 'spine_author_color'
        | 'spine_color' | 'bg_color' | 'pattern_color' | 'icon_color'
    // The single colours (a shaped picture edge's bands are added separately below)
    resolved_keys:Exclude<keyof ResolvedColors, 'front_edge'>[]
    active:(form:FormState) => boolean
}

const COLOR_FIELDS:ColorFieldSpec[] = [
    {form_key: 'title1_color', resolved_keys: ['front_title1'], active: () => true},
    {form_key: 'title2_color', resolved_keys: ['front_title2'], active: form => !!form.title2},
    {form_key: 'title3_color', resolved_keys: ['front_title3'], active: form => !!form.title3},
    {form_key: 'subtitle_color', resolved_keys: ['front_subtitle'], active: form => !!form.subtitle},
    {form_key: 'author_color', resolved_keys: ['front_author'], active: form => !!form.author},
    {form_key: 'blurb_color', resolved_keys: ['blurb'], active: has_blurb_text},
    {form_key: 'blurb_bg_color', resolved_keys: ['blurb_background'], active: has_blurb_text},
    {form_key: 'spine_title_color', resolved_keys: ['spine_title'], active: has_spine_text},
    {form_key: 'spine_author_color', resolved_keys: ['spine_author'], active: has_spine_text},
    {form_key: 'spine_color', resolved_keys: ['spine_background'], active: has_spine},
    {form_key: 'bg_color', resolved_keys: ['front_background', 'back_background'], active: () => true},
    // Auto values handled separately below (not part of ResolvedColors) — see recompute_now
    {form_key: 'pattern_color', resolved_keys: [], active: form => !!form.pattern_id},
    {form_key: 'icon_color', resolved_keys: [], active: form => !!form.icon_id},
]

/** Normalize a color to hsl(...) form — pattern/icon auto colors can come back as plain hex
 *  (an explicit override, or synthesize_fill()'s image-sampled result) or already-hsl (the
 *  darken_hsl()/front_background fallbacks), and every suggestion needs the same format or
 *  dedup against the rest of the list silently misses matches */
function to_hsl_str(color:string):string {
    return color.startsWith('hsl(') ? color : hex_override_to_hsl(color) ?? color
}

/** Dedupe a color list case-insensitively, keeping first occurrence order */
function dedupe(colors:string[]):string[] {
    const seen = new Set<string>()
    const out:string[] = []
    for (const color of colors) {
        const key = color.toLowerCase()
        if (seen.has(key))
            continue
        seen.add(key)
        out.push(color)
    }
    return out
}

// Colors currently in play on the cover, split into the two swatch groups shown in the picker
// ("Chosen" = explicit field values, "Auto" = resolve_colors()'s derived values) — for fields
// whose content is actually present. auto excludes anything already listed under chosen, so a
// color set explicitly never appears twice. Empty until the first recompute (see
// init_color_palette_cache)
export const current_cover_colors = ref<{chosen:string[], auto:string[]}>({chosen: [], auto: []})

const DEBOUNCE_MS = 300

/** Start watching a form to keep current_cover_colors up to date. Call once, alongside
 *  provide(FORM_KEY, form)/init_image_regions_cache(form) in App.vue */
export function init_color_palette_cache(form:FormState):void {
    const recompute = debounce(() => recompute_now(form), DEBOUNCE_MS)

    const recompute_now = (form:FormState) => {
        const active_fields = COLOR_FIELDS.filter(spec => spec.active(form))

        // Form fields store hex, resolve_colors() returns hsl(Xdeg, Y%, Z%) strings — normalize
        // everything to that one hsl format before dedup, or the same color in different string
        // forms (e.g. an explicit hex matching an auto-derived hsl) won't be recognized as equal.
        // blurb_bg_color's 'auto' sentinel isn't a color, its derived value is listed under auto
        const explicit = active_fields
            .map(spec => form[spec.form_key])
            .filter((value):value is string => typeof value === 'string' && value !== 'auto')
            .map(hex => hex_override_to_hsl(hex))
            .filter((value):value is string => value !== null)

        let auto:string[] = []
        try {
            const schema = cover_schema.parse(build_schema(form))
            const resolved = resolve_colors(schema, image_regions.value)
            const active_keys = new Set(active_fields.flatMap(spec => spec.resolved_keys))
            // Gradient stops only ever render when the gradient toggle is actually on, and the
            // picture's placement allows one
            const has_image = !!form.bg_image || !!form.bg_image_builtin
            const gradient = form.bg_color_gradient
                && gradient_allowed(form.bg_image_coverage, has_image)
            if (gradient) {
                active_keys.add('front_gradient_start')
                active_keys.add('front_gradient_end')
            }
            for (const key of active_keys) {
                const value = resolved[key]
                if (value !== null)
                    auto.push(value)
            }

            // Pattern/icon auto colors aren't part of ResolvedColors — they're derived later,
            // inside generate()'s build() step (see generator/src/index.ts), since they need the
            // pattern svg / sampled image regions. Mirror those same formulas here so their auto
            // value still shows as a suggestion
            if (schema.pattern) {
                auto.push(to_hsl_str(schema.pattern_color
                    ?? auto_pattern_color(resolved.front_background, gradient)))
            }
            // A border picked through the pattern picker resolves its colour with the rest
            if (schema.border)
                auto.push(resolved.front_border)
            // A two-thirds picture can have two lines along its top edge
            if (form.bg_image_coverage === 'front_partial' && form.bg_image_edge_lines
                    && (form.bg_image || form.bg_image_builtin))
                auto.push(...resolved.front_edge)
            if (schema.icon_id) {
                const image_accent = image_regions.value
                    ? synthesize_fill(all_image_regions(image_regions.value), 0.45) : undefined
                auto.push(to_hsl_str(
                    schema.icon_color ?? image_accent ?? darken_hsl(resolved.front_background, 0.4)))
            }

            // A vector background recolors itself from a small generated palette (see
            // generate_palette/find_vector_background) rather than a single auto color — mirror
            // that same derivation here so its palette shows up as suggestions too
            if (schema.bg_vector_id) {
                const design = find_vector_background(schema.bg_vector_id)
                if (design) {
                    const palette = generate_palette(resolved.front_background, design.color_count, design.scheme)
                    auto.push(...palette.map(to_hsl_str))
                }
            }
        } catch {
            // Form isn't in a resolvable state yet (mid-edit/incomplete) — explicit colors alone
        }

        const chosen = dedupe(explicit)
        const chosen_set = new Set(chosen.map(c => c.toLowerCase()))
        const auto_only = dedupe(auto).filter(c => !chosen_set.has(c.toLowerCase()))

        current_cover_colors.value = {chosen, auto: auto_only}
    }

    watch(() => [
        // Explicit color fields + the content fields their "active" checks read
        ...COLOR_FIELDS.map(spec => form[spec.form_key]),
        form.title2, form.title3, form.subtitle, form.author, form.blurb,
        form.pattern_id, form.icon_id, form.bg_color_gradient, form.bg_vector_id,
        form.bg_image_coverage, form.bg_image_edge_lines, form.bg_image, form.bg_image_builtin,
        // Dimension-affecting fields (mirrors image_regions_cache.ts) — has_spine/has_spine_text
        // depend on these, and image_regions.value alone doesn't change when there's no bg image
        form.service_id, form.size_mode, form.size_id, form.page_count, form.binding_type,
        form.paper_type, form.ink_type, form.custom_unit, form.custom_trim_width,
        form.custom_trim_height, form.custom_bleed, form.custom_spine,
        image_regions.value,
    ], recompute, {immediate: true})
}
