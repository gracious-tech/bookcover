<template lang="pug">

//- Where the background image goes. Front 2/3 and Feature each have options, shown (when asked)
//- as smaller buttons tucked right under the chosen one: a two-thirds picture's top edge, with
//- its lines on or off, and how a featured picture's edges are finished
div(class="flex flex-col gap-1.5")
    UFieldGroup(ref="group_el" role="group" :aria-label="t('background.position_label')" class="w-fit")
        UButton(
            v-for="item in main_items"
            :key="item.value"
            type="button"
            color="neutral"
            :variant="main_value === item.value ? 'solid' : 'outline'"
            :aria-pressed="main_value === item.value"
            size="sm"
            class="min-w-12.5 justify-center"
            @click="choose_main(item.value)"
        ) {{ item.label }}
    div(
        v-if="with_options && main_value === 'front_partial'"
        ref="options_el"
        class="flex items-center gap-3 w-fit"
        :style="{marginInlineStart: `${options_offset}px`}"
    )
        ToggleGroup(
            :modelValue="form.bg_image_edge"
            :items="edge_items"
            :label="t('background.edge_label')"
            small
            @update:modelValue="choose_edge"
        )
        UCheckbox(
            v-model="form.bg_image_edge_lines"
            :label="t('background.edge_lines')"
            size="sm"
        )
    div(
        v-else-if="with_options && main_value === 'feature'"
        ref="options_el"
        class="w-fit"
        :style="{marginInlineStart: `${options_offset}px`}"
    )
        ToggleGroup(
            :modelValue="form.bg_image_coverage"
            :items="feature_items"
            :label="t('background.coverage_feature')"
            small
            @update:modelValue="form.bg_image_coverage = $event"
        )

</template>


<script setup lang="ts">
// CoverageButtons — the background image's placement, with each placement's own options below it

import {inject, ref, computed, watch, nextTick, onMounted} from 'vue'
import {useI18n} from 'vue-i18n'
import {useResizeObserver} from '@vueuse/core'
import {INSET_COVERAGES} from 'bookcover-web'
import {FORM_KEY} from '../../form_state'
import type {FormState} from '../../form_state'
import ToggleGroup from '../ToggleGroup.vue'
import type {ToggleItem} from '../ToggleGroup.vue'

const props = defineProps<{
    // Whether to show the chosen placement's options (the picker dialog's header leaves them out)
    with_options?:boolean
}>()

const form = inject(FORM_KEY)!
const {t, locale} = useI18n()

// The placements in the main row: the three inset ones share Feature, told apart below it
type MainCoverage = 'full' | 'front' | 'front_partial' | 'feature'
const main_items = computed<{label:string, value:MainCoverage}[]>(() => [
    {label: t('background.coverage_full'), value: 'full'},
    {label: t('background.coverage_front'), value: 'front'},
    {label: t('background.coverage_front_partial'), value: 'front_partial'},
    {label: t('background.coverage_feature'), value: 'feature'},
])
const main_value = computed<MainCoverage>(() =>
    INSET_COVERAGES.includes(form.bg_image_coverage) ? 'feature'
        : form.bg_image_coverage as MainCoverage)

// Choose a placement, keeping a featured picture's finish when Feature is chosen again
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
function choose_main(value:MainCoverage){
    if (value !== main_value.value)
        form.bg_image_coverage = value
}

// A two-thirds picture's top edge options
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const edge_items = computed<ToggleItem<FormState['bg_image_edge']>[]>(() => [
    {label: t('background.edge_straight'), value: 'straight'},
    {label: t('background.edge_slant'), value: 'slant'},
    {label: t('background.edge_wave'), value: 'wave'},
])

// A featured picture's finish: rounded corners, or a painted or torn edge
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const feature_items = computed<ToggleItem<FormState['bg_image_coverage']>[]>(() => [
    {label: t('background.coverage_rounded'), value: 'feature'},
    {label: t('background.coverage_painted'), value: 'painted'},
    {label: t('background.coverage_torn'), value: 'torn'},
])

// Choose a two-thirds picture's top edge. A shaped edge is deep on one side (a slant on the
// right, a wave on the left), so the text in the top box is aligned to that side to sit in the
// room it leaves; aligning it the other way afterwards mirrors the edge to follow
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
function choose_edge(edge:FormState['bg_image_edge']){
    form.bg_image_edge = edge
    if (edge === 'straight')
        return
    const side = edge === 'slant' ? 'right' : 'left'
    if (form.title_position === 'top')
        form.title_alignment = side
    if (form.subtitle_position === 'top')
        form.subtitle_alignment = side
    if (form.author_position === 'top')
        form.author_alignment = side
}

// The options row starts under its placement's button, pulled back where it would run past the
// main row's far end. Measured from the start side, so it holds for right-to-left too
const group_el = ref<{$el:HTMLElement} | null>(null)
const options_el = ref<HTMLElement | null>(null)
const options_offset = ref(0)
function place_options(){
    const group = group_el.value?.$el
    const options = options_el.value
    if (!group || !options)
        return
    const index = main_items.value.findIndex(item => item.value === main_value.value)
    const button = group.querySelectorAll('button')[index]
    if (!button)
        return
    const group_box = group.getBoundingClientRect()
    const button_box = button.getBoundingClientRect()
    const rtl = getComputedStyle(group).direction === 'rtl'
    const start = rtl ? group_box.right - button_box.right : button_box.left - group_box.left
    options_offset.value = Math.max(0, Math.min(start, group_box.width - options.offsetWidth))
}
watch([main_value, locale, () => props.with_options], () => nextTick(place_options))
onMounted(place_options)
useResizeObserver(() => group_el.value?.$el, place_options)
useResizeObserver(options_el, place_options)

</script>
