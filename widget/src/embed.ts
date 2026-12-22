
// Embed API — lets a parent frame preset the form, receive live updates, and control the
// primary button / Book Size section via postMessage. No-ops entirely when not in an iframe.
// The message types are published from bookcover-web (embed_types.ts) so hosts share them.
// The background image (an upload's File, or a built-in's ID with no bytes) and custom font
// bytes ride as structured-clone fields beside the pure-JSON form values — see WidgetMessage's
// doc comment for the send policy.

import {ref, watch, toRaw, nextTick} from 'vue'
import type {Ref} from 'vue'
import {warn_unknown, make_blank_form_values, upgrade_record} from 'bookcover-web'
import type {EmbedFormState, HostMessage, WidgetMessage, BgSuggestion, BgCollection,
    BgImageLarge} from 'bookcover-web'
import type {CustomFont} from 'typst-fonts'
import type {FormState} from './form_state'
import {add_custom_fonts, custom_font_families} from './fonts'
import {adopt_bg_image, bg_image_is_illustration, fetch_bg_file, is_builtin_bg, set_large_copy}
    from './services/backgrounds'
import {collection_image_large, collection_image_preview_url} from './services/collection'
import {debounce} from './svg_utils'
import {set_error_report_origin} from './error_report'
import {resolve_initial_locale} from './i18n'
import {set_typst_substitutions} from './schema'

// Swaps the primary export button into a "Finished" signal instead of a PDF download
export const finished_mode = ref(false)

// Hides the Book Size sidebar section entirely
export const hide_size_section = ref(false)

// Parent-provided locale override, captured from the 'init' message — read by main.ts before
// the app mounts, via resolve_initial_locale()
export const embed_locale = ref<string | null>(null)

// True when the parent's init message seeded the form (preset and/or explicit bg image) —
// read by App.vue so the standalone demo background never fires over a seeded form, where an
// absent image means the cover deliberately has none
export const embed_seeded = ref(false)

// True when running inside an iframe — standalone usage no-ops the whole embed API
export const embedded = window.parent !== window

// Trusted parent origin, captured from the first validated 'init' message
let parent_origin:string | null = null

// Preset + binaries captured by wait_for_embed_init(), applied once the form exists (in
// init_embed). bg_image distinguishes absent (undefined) from an explicit null
let pending_preset:Partial<EmbedFormState> | null = null
let pending_bg_image:File | null | undefined
let pending_bg_builtin:string | null | undefined
let pending_fonts:CustomFont[] | undefined

// The live form, captured by init_embed so messages arriving after mount can act on it
let current_form:FormState | null = null

/** Post a message to the parent frame, once its origin is known. Only 'ready' goes out before
 *  that (to '*'): anything else would describe the demo cover the widget mounts with when no
 *  init has arrived yet, which a host could mistake for the user's edits to its own record */
function post(msg:WidgetMessage):void {
    if (parent_origin === null && msg.type !== 'ready')
        return
    window.parent.postMessage(msg, parent_origin ?? '*')
}


// IMAGES FROM THE HOST — background images the widget asks the host for by key, the host
// answering with the image's bytes: a suggestion (by its id) or an image picked in the host's
// collection chooser (by its ids). Only the latest request of all is pending, so a slow answer
// can never overwrite a later choice, and an answer that never comes is a failure

/** One kind of image asked of the host: the key awaiting an answer, the key whose last answer
 *  failed (for a quiet inline error), and how to ask and to take the answer */
interface HostImageRequests {
    pending:Ref<string | null>
    failed:Ref<string | null>
    request:(key:string) => void
    resolve:(key:string, file:File | null) => void
    // Drop the pending request without marking it failed, as when another kind supersedes it
    drop:() => void
}

// Every kind, so a request of one supersedes any other's
const host_image_kinds:HostImageRequests[] = []

/** Requests of one kind: `ask` posts the host the request for a key, `kind_of` says whether the key
 *  is a suggestion id (for adopt_bg_image's tile highlight) or a collection illustration's */
function host_image_requests(ask:(key:string) => void, timeout_ms:number,
        kind_of:'suggestion' | 'illustration'):HostImageRequests {
    const pending = ref<string | null>(null)
    const failed = ref<string | null>(null)
    let timer:ReturnType<typeof setTimeout> | null = null

    const clear_timer = ():void => {
        if (timer !== null) {
            clearTimeout(timer)
            timer = null
        }
    }

    // An explicit null answer and the timeout are deliberately indistinguishable to the user
    const fail = ():void => {
        clear_timer()
        if (pending.value === null)
            return
        failed.value = pending.value
        pending.value = null
    }

    const drop = ():void => {
        clear_timer()
        pending.value = null
    }

    const request = (key:string):void => {
        for (const kind of host_image_kinds)
            kind.drop()
        pending.value = key
        failed.value = null
        ask(key)
        timer = setTimeout(fail, timeout_ms)
    }

    const resolve = (key:string, file:File | null):void => {
        if (key !== pending.value)
            return
        // A null image means this request failed — never "clear the background". An answer with
        // no form to put it on is treated the same way, though the user can't click an image
        // before the app has mounted
        if (!file || !current_form) {
            fail()
            return
        }
        clear_timer()
        pending.value = null
        failed.value = null
        // Adopted as an upload, not a built-in: bg_image_builtin stays null and the image gets no
        // published region metadata. user_upload arms the low-resolution check, whose verdict
        // can differ from the other cover's when this book is a different trim size
        adopt_bg_image(current_form, {file}, {user_upload: true,
            ...(kind_of === 'suggestion' ? {suggestion: key} : {illustration: true})})
    }

    const kind = {pending, failed, request, resolve, drop}
    host_image_kinds.push(kind)
    return kind
}


// BACKGROUND SUGGESTIONS — candidate images the host offers alongside the built-ins. The widget
// only ever holds {id, url, label}; picking one asks the host to resolve the actual bytes. See
// BgSuggestion in generator-web's embed_types.ts for the trust boundary

// Validated suggestions from the init message, in the host's order (empty = feature off)
export const bg_suggestions = ref<BgSuggestion[]>([])

const suggestion_requests = host_image_requests(
    id => post({type: 'bg_suggestion_selected', id}), 15 * 1000, 'suggestion')

// Suggestion awaiting bytes from the host, and the one whose last resolution failed or timed out
export const pending_suggestion_id = suggestion_requests.pending
export const failed_suggestion_id = suggestion_requests.failed

/** Ask the host for the bytes behind a suggestion the user clicked */
export const select_bg_suggestion = suggestion_requests.request


// IMAGE COLLECTION — the Bible illustrations chooser, the background picker's "Bible" tab (see
// services/collection.ts). An embedding host that sends InitMessage.bg_collection answers each
// image clicked there (see BgCollection in generator-web's embed_types.ts); otherwise the widget
// fetches the image itself

// The host's settings for the chooser, validated, or null when the widget fetches images itself
export const bg_collection = ref<BgCollection | null>(null)

// A collection image as a request key: its ids, which can't contain a newline
const collection_key = (collection_id:string, image_id:string):string =>
    `${collection_id}\n${image_id}`

// Whether the last clicked image's collection has 4K copies. Not part of its key, as a host answers
// by ids alone (and knows for itself)
let collection_has_4k = false

/** Fetch a collection image the host isn't supplying: its smaller copy, noting where the largest
 *  is. A host that sent an init gets the largest itself, since it stores whatever File it's sent
 *  and knows nothing of there being two */
async function fetch_collection_image(collection_id:string, image_id:string):Promise<File> {
    const large = collection_image_large(collection_id, image_id, collection_has_4k)
    const name = `${image_id}.jpg`
    if (init_received)
        return fetch_bg_file(large.url, name)
    const file = await fetch_bg_file(collection_image_preview_url(collection_id, image_id), name)
    set_large_copy(file, large)
    return file
}

// An image can be slow to arrive, so it gets longer than a suggestion
const collection_requests = host_image_requests(key => {
    const [collection_id = '', image_id = ''] = key.split('\n')
    if (bg_collection.value) {
        post({type: 'bg_collection_selected', collection_id, image_id})
        return
    }
    fetch_collection_image(collection_id, image_id).then(
        file => collection_requests.resolve(key, file),
        (error:unknown) => {
            console.warn(error)
            collection_requests.resolve(key, null)
        })
}, 60 * 1000, 'illustration')

// Collection image on its way, and the one whose last request failed
export const pending_collection_key = collection_requests.pending
export const failed_collection_key = collection_requests.failed

/** Fetch an image the user clicked in the collection chooser, by its ids, and adopt it. `has_4k` is
 *  whether its collection has 4K copies */
export function select_bg_collection_image(collection_id:string, image_id:string,
        has_4k = false):void {
    collection_has_4k = has_4k
    collection_requests.request(collection_key(collection_id, image_id))
}

/** An address the host gave, normalised, or null unless it's http(s) */
function valid_url(value:unknown):string | null {
    try {
        const url = typeof value === 'string' ? new URL(value) : null
        return url && ['http:', 'https:'].includes(url.protocol) ? url.toString() : null
    }
    catch {
        return null
    }
}

/** The host's chooser settings, keeping only the well-formed fields (an address must be
 *  http(s)), or null when it sent none */
function valid_collection(value:unknown):BgCollection | null {
    if (!value || typeof value !== 'object')
        return null
    const given = value as Partial<BgCollection>
    const url = valid_url(given.url)
    const current = given.current
    const hide_tags = Array.isArray(given.hide_tags)
        ? given.hide_tags.filter((tag):tag is string => typeof tag === 'string' && !!tag) : []
    return {
        ...(url ? {url} : {}),
        ...(typeof given.passage === 'string' && given.passage ? {passage: given.passage} : {}),
        ...(current && typeof current.collection_id === 'string'
            && typeof current.image_id === 'string'
            ? {current: {collection_id: current.collection_id, image_id: current.image_id}} : {}),
        ...(hide_tags.length ? {hide_tags} : {}),
    }
}

/** Where the host says an image's largest copy is, or null if it didn't or it's malformed (the
 *  address must be http(s)) */
function valid_large_copy(value:unknown):BgImageLarge | null {
    if (!value || typeof value !== 'object')
        return null
    const {longest_side} = value as Partial<BgImageLarge>
    const url = valid_url((value as Partial<BgImageLarge>).url)
    if (!url)
        return null
    return {url, ...(typeof longest_side === 'number' && longest_side > 0
        && Number.isFinite(longest_side) ? {longest_side} : {})}
}

/** Note where a host-supplied image's largest copy is, if the host said */
function note_large_copy(file:unknown, value:unknown):void {
    const large = valid_large_copy(value)
    if (file instanceof File && large)
        set_large_copy(file, large)
}

/** Keep only well-formed suggestions — a host sending junk loses those tiles, not the widget */
function valid_suggestions(value:unknown):BgSuggestion[] {
    if (!Array.isArray(value))
        return []
    return value.filter((s):s is BgSuggestion => (
        !!s && typeof s === 'object'
        && typeof (s as BgSuggestion).id === 'string'
        && typeof (s as BgSuggestion).url === 'string'
    ))
}

/** Keep only the string -> string entries of a substitution map, with non-empty markers */
function valid_substitutions(value:unknown):Record<string, string> {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return {}
    return Object.fromEntries(Object.entries(value).filter(([marker, typst]) =>
        marker !== '' && typeof typst === 'string'))
}

/** Serialize the reactive form into a JSON-safe, postMessage-able snapshot (background image
 *  excluded — it travels beside the record, as bytes or a built-in ID) */
function serialize_form(form:FormState):EmbedFormState {
    const {bg_image, bg_image_builtin, ...rest} = form
    // The JSON round-trip strips undefined values and Vue reactivity proxies
    return JSON.parse(JSON.stringify(rest)) as EmbedFormState
}

/** Raw (deproxied) snapshot of the custom font store — structured clone can't serialize Vue
 *  proxies, and identity comparisons must use the raw objects to be meaningful */
function raw_fonts():CustomFont[] {
    return toRaw(custom_font_families).map(f => toRaw(f))
}

// Last-sent state, for skipping no-op messages and omitting unchanged font bytes
let last_sent_json:string | null = null
let last_sent_bg:File | null = null
let last_sent_builtin:string | null = null
let last_sent_fonts:CustomFont[] | null = null

/** Whether the font store differs from what was last posted (by length + element identity) */
function fonts_changed():boolean {
    const current = raw_fonts()
    if (last_sent_fonts === null || last_sent_fonts.length !== current.length)
        return true
    return current.some((font, i) => font !== last_sent_fonts![i])
}

// Baseline captured after the init preset is applied, for dirty detection (Finished button)
let baseline_json:string | null = null
let baseline_bg:File | null = null
let baseline_builtin:string | null = null
let baseline_fonts:CustomFont[] = []

/** Snapshot the post-preset state as the Finished button's "no edits yet" baseline */
function set_baseline(form:FormState):void {
    baseline_json = JSON.stringify(serialize_form(form))
    baseline_bg = form.bg_image
    baseline_builtin = form.bg_image_builtin
    baseline_fonts = raw_fonts()
}

/** Whether the user has edited anything since the parent's preset was applied */
export function is_form_dirty(form:FormState):boolean {
    if (baseline_json === null)
        return true
    if (form.bg_image !== baseline_bg || form.bg_image_builtin !== baseline_builtin)
        return true
    const fonts = raw_fonts()
    if (fonts.length !== baseline_fonts.length || fonts.some((f, i) => f !== baseline_fonts[i]))
        return true
    return JSON.stringify(serialize_form(form)) !== baseline_json
}

/** Notify the parent the user is done — used by the "Finished" button's Save. Posts the final
 *  form and binaries so edits made within the debounce window before clicking aren't lost and a
 *  host that only persists on finish gets the complete state. */
export function notify_finished(form:FormState):void {
    post({
        type: 'finished',
        data: serialize_form(form),
        bg_image: form.bg_image,
        bg_image_builtin: form.bg_image_builtin,
        custom_fonts: raw_fonts(),
    })
}

/** Notify the parent the user abandoned their edits — used by the "Finished" button's Discard */
export function notify_cancelled():void {
    post({type: 'cancelled'})
}

/** Apply a parent-supplied preset (form values + background image + fonts) onto the existing
 *  reactive form. Deliberately NOT routed through adopt_bg_image: this has to tell an absent
 *  bg_image from an explicit null, and it must leave bg_vector_id alone, since the preset itself
 *  may have just set a vector background that the helper would clear. */
function apply_preset(form:FormState):void {
    if (pending_preset)
        Object.assign(form, pending_preset)

    // A built-in's ID wins over any bytes sent beside it; a name this app doesn't ship is
    // reported and ignored, leaving the bytes (if any) to stand as an upload
    const builtin = pending_bg_builtin && is_builtin_bg(pending_bg_builtin)
        ? pending_bg_builtin : null
    if (pending_bg_builtin && !builtin)
        warn_unknown('bg_image_builtin', pending_bg_builtin)
    if (builtin) {
        form.bg_image_builtin = builtin
        form.bg_image = null
    }
    else if (pending_bg_image !== undefined) {
        form.bg_image = pending_bg_image
        form.bg_image_builtin = null
        // The host names the collection image its record uses, if it does
        bg_image_is_illustration.value = !!pending_bg_image && !!bg_collection.value?.current
    }

    // Families land in the store synchronously; only preview @font-face registration is async
    if (pending_fonts?.length)
        void add_custom_fonts(pending_fonts)
}

// True once an 'init' message has been accepted — later ones are ignored, and nothing else is
// accepted before it (the origin it arrived from is what every later message is checked against)
let init_received = false

/** Apply the parent's 'init' message: config takes effect immediately, form values and binaries
 *  are held until init_embed() has a form to put them on */
function on_init(msg:Extract<HostMessage, {type: 'init'}>):void {
    if (msg.finished_mode !== undefined) finished_mode.value = msg.finished_mode
    if (msg.hide_size_section !== undefined) hide_size_section.value = msg.hide_size_section
    if (msg.locale !== undefined) embed_locale.value = msg.locale
    // A host may hold a record saved in an older shape, so the form only ever sees the current one
    if (msg.preset) pending_preset = upgrade_record(msg.preset)
    pending_bg_image = msg.bg_image
    note_large_copy(msg.bg_image, msg.bg_image_large)
    pending_bg_builtin = msg.bg_image_builtin
    if (msg.custom_fonts) pending_fonts = msg.custom_fonts
    // Suggestions are just offers — they don't seed the form, so embed_seeded ignores them
    bg_suggestions.value = valid_suggestions(msg.bg_suggestions)
    bg_collection.value = valid_collection(msg.bg_collection)
    // Render-only, so it neither seeds the form nor waits for one
    set_typst_substitutions(valid_substitutions(msg.typst_substitutions))
    if (msg.preset || msg.bg_image !== undefined || msg.bg_image_builtin) embed_seeded.value = true
}

/** Catch up with an 'init' that arrived after wait_for_embed_init's fallback let the app mount.
 *  A busy host page or a slow device can answer 'ready' that late, and dropping its preset would
 *  show the demo cover in place of the host's record. main.ts resolved the locale without it,
 *  so that's applied here; the form values are applied here only if init_embed has already run
 *  — before then, init_embed applies them itself, exactly as for a timely init */
async function on_late_init(msg:Extract<HostMessage, {type: 'init'}>):Promise<void> {
    // Its catalog may need fetching, which the form values below needn't wait for
    if (msg.locale !== undefined)
        void resolve_initial_locale(msg.locale)
    if (!current_form)
        return
    const form = current_form

    // A seeded form starts from the blank base, not the demo one (see App.vue)
    if (embed_seeded.value)
        Object.assign(form, make_blank_form_values())
    apply_preset(form)

    // The app's watchers are live now, unlike for a timely init, and some react to the preset
    // by overwriting other preset fields (SizeSection resets the size when service_id changes).
    // Let them run, then reassert the preset; what they do then only resets invalid values
    await nextTick()
    if (pending_preset)
        Object.assign(form, pending_preset)
    await nextTick()

    // The preset is the host's own record, so it's the new baseline and isn't echoed back
    set_baseline(form)
    last_sent_json = baseline_json
    last_sent_bg = baseline_bg
    last_sent_builtin = baseline_builtin
    last_sent_fonts = baseline_fonts
}

/** Wait for the parent's 'init' message before the app mounts, so form fields set by a preset
 *  are never clobbered by child-component watchers (e.g. SizeSection resetting dependent size
 *  fields) that would already be live if the app mounted first. Falls back to a short timeout
 *  so a non-cooperating parent doesn't leave the widget blank forever. No-ops when not embedded.
 *  Call from main.ts and await it before createApp(...).mount().
 *
 *  Also installs the one persistent listener for everything the host sends later. It stays for
 *  the life of the page: 'init' is only the first message, not the only one. */
export function wait_for_embed_init():Promise<void> {
    if (!embedded)
        return Promise.resolve()

    return new Promise((resolve) => {
        let done = false
        const finish = () => { if (!done) { done = true; resolve() } }

        window.addEventListener('message', (event:MessageEvent) => {
            if (event.source !== window.parent)
                return
            const msg = event.data as HostMessage
            if (!msg || typeof msg.type !== 'string')
                return

            // 'init' is what establishes the trusted origin, so it's the only message accepted
            // before one has been seen — and only the first is honoured
            if (msg.type === 'init') {
                if (init_received)
                    return
                init_received = true
                parent_origin = event.origin
                set_error_report_origin(event.origin)
                on_init(msg)
                // Past the fallback the app is already mounting, so it has to catch up
                if (done)
                    void on_late_init(msg)
                finish()
                return
            }

            // Everything afterwards must come from the same origin that sent the init
            if (!init_received || event.origin !== parent_origin)
                return

            const file = 'bg_image' in msg && msg.bg_image instanceof File
                ? msg.bg_image : null
            if (msg.type === 'bg_suggestion_resolved')
                suggestion_requests.resolve(msg.id, file)
            else if (msg.type === 'bg_collection_resolved') {
                note_large_copy(file, msg.bg_image_large)
                collection_requests.resolve(collection_key(String(msg.collection_id),
                    String(msg.image_id)), file)
            }
        })

        setTimeout(finish, 300)
        post({type: 'ready'})
    })
}

/** Apply any preset captured by wait_for_embed_init and start reporting live form changes back
 *  to the parent. Call once from App.vue's setup, after the reactive form is created. */
export function init_embed(form:FormState):void {
    // Held for images that arrive after mount — from the host, or a collection image the widget
    // fetched itself, which it does standalone too. None can arrive before this, since the user
    // has to click an image to ask for one
    current_form = form
    if (!embedded)
        return

    apply_preset(form)
    set_baseline(form)

    // Live change notifications, deduped so unrelated re-renders don't spam the parent.
    // Font bytes are expensive to structured-clone, so they're only included when changed
    const notify_change = debounce(() => {
        const data = serialize_form(form)
        const json = JSON.stringify(data)
        const send_fonts = fonts_changed()
        const bg_unchanged = form.bg_image === last_sent_bg
            && form.bg_image_builtin === last_sent_builtin
        if (json === last_sent_json && bg_unchanged && !send_fonts)
            return
        last_sent_json = json
        last_sent_bg = form.bg_image
        last_sent_builtin = form.bg_image_builtin
        post({
            type: 'data',
            data,
            bg_image: form.bg_image,
            bg_image_builtin: form.bg_image_builtin,
            ...(send_fonts ? {custom_fonts: raw_fonts()} : {}),
        })
        if (send_fonts)
            last_sent_fonts = raw_fonts()
    }, 500)
    watch(() => form, notify_change, {deep: true})
    // Font uploads don't touch the form, so the deep form watcher alone would miss them
    watch(custom_font_families, notify_change)
}
