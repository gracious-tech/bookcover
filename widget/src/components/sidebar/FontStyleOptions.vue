
<template lang="pug">

//- Reusable font style panel: size slider, weight, italic, letter spacing, font family, color

div(class="p-3 flex flex-col gap-4 w-100")

    //- Size slider (relative multiplier)
    div(class="flex flex-col gap-1")
        span(class="text-xs font-semibold") {{ t('font_style.size_label') }}
        LogSlider(
            :modelValue="size"
            :min="0.25"
            :max="4"
            log
            suffix="x"
            @update:modelValue="$emit('update:size', $event)"
        )

    //- Font family chooser
    FontChooser(
        :modelValue="font"
        :label="t('font_style.font_label')"
        :preview_text="preview_text"
        @update:modelValue="$emit('update:font', $event)"
    )

    //- Weight (Light only where the font has a Light cut) and italic
    div(class="flex items-end gap-4")
        div(class="flex flex-col gap-1")
            span(class="text-xs font-semibold") {{ t('font_style.weight_label') }}
            ToggleGroup(
                :modelValue="weight_option"
                :items="WEIGHT_ITEMS"
                :label="t('font_style.weight_label')"
                @update:modelValue="$emit('update:weight', $event)"
            )
        UCheckbox(
            :modelValue="italic"
            :label="t('font_style.italic_checkbox')"
            class="pb-1"
            @update:modelValue="$emit('update:italic', $event)"
        )

    //- Letter spacing — only for fields that have it, and never for a connected script font
    div(v-if="tracking !== undefined" class="flex flex-col gap-1")
        span(class="text-xs font-semibold") {{ t('font_style.tracking_label') }}
        ToggleGroup(
            :modelValue="tracking_option"
            :items="TRACKING_ITEMS"
            :disabled="connected"
            :label="t('font_style.tracking_label')"
            @update:modelValue="$emit('update:tracking', $event)"
        )

    //- Color override (clearable — null = use derived color)
    div
        ColorPicker(
            :modelValue="color"
            :label="color ? t('font_style.color_label') : t('font_style.color_auto_label')"
            clear_mode="auto"
            @update:modelValue="$emit('update:color', $event ?? null)"
        )

    //- Position toggle buttons (top / middle / bottom) — only shown when prop is provided
    div(v-if="position !== undefined" class="flex flex-col gap-1")
        span(class="text-xs font-semibold") {{ t('font_style.position_label') }}
        ToggleGroup(
            :modelValue="position"
            :items="POSITION_OPTIONS"
            :label="t('font_style.position_label')"
            @update:modelValue="$emit('update:position', $event)"
        )

    //- Alignment toggle buttons (left / center / right) — only shown when prop is provided
    div(v-if="alignment !== undefined" class="flex flex-col gap-1")
        span(class="text-xs font-semibold") {{ t('font_style.alignment_label') }}
        div(class="flex gap-1")
            UButton(
                type="button"
                icon="material-symbols:format-align-left"
                :color="alignment === 'left' ? 'primary' : 'neutral'"
                :variant="alignment === 'left' ? 'soft' : 'ghost'"
                size="sm"
                :aria-label="t('font_style.align_left_aria')"
                @click="$emit('update:alignment', 'left')"
            )
            UButton(
                type="button"
                icon="material-symbols:format-align-center"
                :color="alignment === 'center' ? 'primary' : 'neutral'"
                :variant="alignment === 'center' ? 'soft' : 'ghost'"
                size="sm"
                :aria-label="t('font_style.align_center_aria')"
                @click="$emit('update:alignment', 'center')"
            )
            UButton(
                type="button"
                icon="material-symbols:format-align-right"
                :color="alignment === 'right' ? 'primary' : 'neutral'"
                :variant="alignment === 'right' ? 'soft' : 'ghost'"
                size="sm"
                :aria-label="t('font_style.align_right_aria')"
                @click="$emit('update:alignment', 'right')"
            )

</template>

<script setup lang="ts">
// FontStyleOptions — reusable panel with size, weight, italic, letter spacing, font, and color

import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import {base_font, get_bundled_font, is_light_file} from 'typst-fonts'
import {TRACKING_OPTIONS, is_connected_font} from 'bookcover-web'
import FontChooser from './FontChooser.vue'
import ColorPicker from './ColorPicker.vue'
import LogSlider from '../LogSlider.vue'
import ToggleGroup from '../ToggleGroup.vue'

import type {ToggleItem} from '../ToggleGroup.vue'

const props = defineProps<{
    size:number
    italic:boolean
    weight:number
    tracking?:number
    font:string
    color:string | null
    position?:'top' | 'middle' | 'bottom'
    alignment?:'center' | 'left' | 'right'
    preview_text?:string
}>()

defineEmits<{
    'update:size': [value:number]
    'update:italic': [value:boolean]
    'update:weight': [value:number]
    'update:tracking': [value:number]
    'update:font': [value:string]
    'update:color': [value:string | null]
    'update:position': [value:'top' | 'middle' | 'bottom']
    'update:alignment': [value:'center' | 'left' | 'right']
}>()

const {t} = useI18n()

// The family the field is set in ('' is the default, Noto Serif)
const family = computed(() => props.font || base_font())

// Whether that family has a Light cut (uploaded fonts never do; their Light files are skipped)
const has_light = computed(() =>
    get_bundled_font(family.value)?.files.some(is_light_file) ?? false)

// Weight choices: Light, Regular and Bold
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const WEIGHT_ITEMS = computed<ToggleItem<number>[]>(() => [
    {label: t('font_style.weight_light'), value: 300, disabled: !has_light.value},
    {label: t('font_style.weight_regular'), value: 400},
    {label: t('font_style.weight_bold'), value: 700},
])

// The choice nearest the stored weight (records made before Light could hold any weight)
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const weight_option = computed(() => props.weight < 400 ? 300 : props.weight < 700 ? 400 : 700)

// Whether the family's letters join, so it takes no letter spacing
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const connected = computed(() => is_connected_font(family.value))

// Letter spacing choices, from slightly tight to wider
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const TRACKING_ITEMS = computed<ToggleItem<number>[]>(() => [
    {label: t('font_style.tracking_tight'), value: TRACKING_OPTIONS.tight},
    {label: t('font_style.tracking_normal'), value: TRACKING_OPTIONS.normal},
    {label: t('font_style.tracking_wide'), value: TRACKING_OPTIONS.wide},
    {label: t('font_style.tracking_wider'), value: TRACKING_OPTIONS.wider},
])

// The choice nearest the stored spacing
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const tracking_option = computed(() => {
    const values = Object.values(TRACKING_OPTIONS)
    return values.reduce((best, value) =>
        Math.abs(value - (props.tracking ?? 0)) < Math.abs(best - (props.tracking ?? 0)) ? value : best)
})

// Position options for the front cover box
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const POSITION_OPTIONS = computed<ToggleItem<'top' | 'middle' | 'bottom'>[]>(() => [
    {label: t('font_style.position_top'), value: 'top'},
    {label: t('font_style.position_middle'), value: 'middle'},
    {label: t('font_style.position_bottom'), value: 'bottom'},
])


</script>
