
<template lang="pug">

//- A row of joined buttons choosing one value, the chosen one filled in, each as wide as its text.
//- Small ones are a size down with the chosen one only tinted, as options under a bigger choice
UFieldGroup(role="group" :aria-label="label" class="w-fit")
    UButton(
        v-for="item in items"
        :key="String(item.value)"
        type="button"
        color="neutral"
        :variant="modelValue === item.value ? (small ? 'subtle' : 'solid') : 'outline'"
        :aria-pressed="modelValue === item.value"
        :disabled="disabled || item.disabled"
        :size="small ? 'xs' : 'sm'"
        @click="$emit('update:modelValue', item.value)"
    ) {{ item.label }}

</template>

<script setup lang="ts" generic="T extends string | number">
// ToggleGroup — single-choice toggle buttons, a compact alternative to a select for a few options

// One choice: its button text, the value it sets, and whether it can't be chosen
export interface ToggleItem<V> {
    label:string
    value:V
    disabled?:boolean
}

defineProps<{
    modelValue:T
    items:ToggleItem<T>[]
    label:string
    disabled?:boolean
    small?:boolean
}>()

defineEmits<{
    'update:modelValue': [value:T]
}>()

</script>
