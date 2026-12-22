<template lang="pug">

//- The Bible collection's chooser, filling its tab of the background picker. Each image clicked
//- there is fetched and applied, so the user can try one after another
div(class="relative h-full min-h-0")
    //- Keyed by attempt, so Try again loads the chooser afresh
    iframe(
        ref="frame"
        :key="attempt"
        :src="src"
        :title="t('background.bible_label')"
        class="block w-full h-full border-0 rounded"
    )
    //- Hides the chooser until it's ready
    div(
        v-if="!ready"
        class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm bg-(--ui-bg-elevated)"
        :role="failed ? 'alert' : 'status'"
    )
        template(v-if="failed")
            p {{ t('background.collection_load_failed') }}
            UButton(type="button" color="primary" variant="solid" size="sm" @click="retry") {{ t('common.try_again') }}
        UIcon(v-else name="material-symbols:progress-activity" class="w-6 h-6 animate-spin")
    //- The clicked image on its way from the host, or why it didn't come. Doesn't block the
    //- chooser, since clicking another image supersedes it
    div(
        v-if="ready && (pending_collection_key || failed_collection_key)"
        class="absolute bottom-2 start-2 flex items-center gap-1.5 rounded px-2 py-1 text-xs shadow bg-(--ui-bg-elevated)"
        role="status"
    )
        UIcon(v-if="pending_collection_key" name="material-symbols:progress-activity" class="w-4 h-4 animate-spin")
        span(v-else class="text-red-600 dark:text-red-400") {{ t('background.suggestion_failed') }}

</template>

<script setup lang="ts">
// Embeds the Bible collection's chooser (Freely's embed protocol: it says it's ready, is sent
// its config, and reports each image clicked) and fetches each clicked image (see embed.ts)

import {ref, onMounted, onUnmounted} from 'vue'
import {useI18n} from 'vue-i18n'
import {useDark} from '@vueuse/core'
import type {BgCollection} from 'bookcover-web'
import {select_bg_collection_image, pending_collection_key, failed_collection_key}
    from '../../embed'
import {COLLECTION_CHOOSER_URL} from '../../services/collection'

// An embedding host's settings for the chooser, if any
const props = defineProps<{settings:BgCollection | null}>()

const {t, locale} = useI18n()
const is_dark = useDark()

// The chooser iframe
const frame = ref<HTMLIFrameElement | null>(null)

// Whether this load of the chooser has said it's ready (and been sent its config), or never did
const ready = ref(false)
const failed = ref(false)

// Which load of the chooser this is, bumped by Try again to remount the iframe
const attempt = ref(0)

// Longest wait for the chooser to say it's ready, before offering Try again
const READY_TIMEOUT_MS = 20 * 1000
let ready_timer:ReturnType<typeof setTimeout> | undefined

// The chooser's address, the host's if it gave one
const base_url = props.settings?.url ?? COLLECTION_CHOOSER_URL

// Only the chooser's own origin is listened to
const origin = new URL(base_url).origin

// The chooser's address, in the widget's language and colour scheme. Fixed at the first load,
// since a change would reload the chooser and lose the user's place in it
const src = (() => {
    const url = new URL(base_url)
    url.searchParams.set('locale', locale.value)
    url.searchParams.set('theme', is_dark.value ? 'dark' : 'light')
    if (props.settings?.hide_tags?.length)
        url.searchParams.set('hide_tags', props.settings.hide_tags.join(','))
    return url.toString()
})()

/** Start a fresh load: not ready until it says so, and failed if it never does */
function start_load():void {
    clearTimeout(ready_timer)
    ready.value = false
    failed.value = false
    ready_timer = setTimeout(() => { failed.value = true }, READY_TIMEOUT_MS)
}

/** Load the chooser again after it failed to arrive */
function retry():void {
    attempt.value += 1
    start_load()
}

/** Handle the chooser's messages — only from its origin AND this component's own iframe, since
 *  any frame could post a choice. Its ids are checked by whatever fetches the image */
function on_message(event:MessageEvent):void {
    const frame_window = frame.value?.contentWindow
    if (event.origin !== origin || !frame_window || event.source !== frame_window)
        return
    const data = event.data as {type?:unknown, collection_id?:unknown, image_id?:unknown,
        collection?:{has_4k?:unknown} | null} | null
    if (data?.type === 'freely-chooser-ready') {
        clearTimeout(ready_timer)
        failed.value = false
        ready.value = true
        // Copied out field by field: the settings are reactive (bg_collection is a deep ref), and
        // structured clone can't serialize a Vue proxy
        const current = props.settings?.current
        frame_window.postMessage({
            type: 'freely-chooser-config',
            ...(props.settings?.passage ? {passage: props.settings.passage} : {}),
            current: current
                ? {collection_id: current.collection_id, image_id: current.image_id} : null,
        }, origin)
    }
    else if (data?.type === 'freely-image-chosen' && typeof data.collection_id === 'string'
            && typeof data.image_id === 'string') {
        select_bg_collection_image(data.collection_id, data.image_id,
            data.collection?.has_4k === true)
    }
}

onMounted(() => {
    start_load()
    window.addEventListener('message', on_message)
})

onUnmounted(() => {
    clearTimeout(ready_timer)
    window.removeEventListener('message', on_message)
})
</script>
