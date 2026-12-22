// The postMessage embed protocol end to end: a host page on another origin iframes the widget,
// answers its 'ready' with an InitMessage, and receives its data/finished/cancelled/error and
// background-suggestion messages (see embed.ts, and embed_types.ts in generator-web)

import {existsSync} from 'node:fs'
import {test, expect} from './fixtures'
import type {Page, FrameLocator} from '@playwright/test'
import {watch, wait_ready, print_svg, wait_for_new_cover, repo_url, repo_file} from './helpers'
import {chromium_args} from './coverage'
import fr from '../src/locales/fr'

// The fake host's origin, served entirely by page.route()
const HOST = 'http://host.test'

// Where Playwright's webServer serves the widget (playwright.config.ts)
const WIDGET = 'http://localhost:5399'

// A font file from the gitignored fonts tree, for seeding custom fonts
const SEED_FONT = 'assets/fonts/Special Elite/SpecialElite-Regular.ttf'

/** How the fake host behaves. `init` is the InitMessage minus its binaries; the binaries are
 *  named here instead and built as real Files/Uint8Arrays in the host page */
interface HostConfig {
    init:Record<string, unknown>
    // Fixture path (under the host origin) to send as InitMessage.bg_image
    bg_image?:string
    // Seed InitMessage.custom_fonts with one family made from the host's /font.ttf
    seed_font?:{family:string, style:'serif' | 'sans'}
    // How to answer 'bg_suggestion_selected': with /fixture.jpg, with null, or not at all
    resolve?:'file' | 'null' | 'never'
    // How to answer 'bg_collection_selected': with /fixture.jpg, with the low-resolution
    // /thumb.jpg, or with null (it failed)
    collection?:'file' | 'thumb' | 'null'
    // What to say of the largest copy of that image
    collection_large?:{url:string, longest_side?:number}
    // Answer 'ready' only after this long, as a busy host page or slow device would
    init_delay_ms?:number
}

/** A message as the host recorded it — Files and byte arrays reduced to comparable summaries */
interface Received {
    origin:string
    msg:{type:string, [key:string]:unknown}
}

/** The host page: builds its InitMessage (Files included) BEFORE creating the iframe, so the init
 *  can be answered at once (or after `init_delay_ms`, to test an init that misses the widget's
 *  300ms no-init fallback) */
function host_html(config:HostConfig):string {
    return `<!doctype html>
<html><head><meta charset="utf-8"><title>Host</title>
<style>body{margin:0} iframe{border:0;width:100vw;height:100vh;display:block}</style></head>
<body><script type="module">
const WIDGET = ${JSON.stringify(WIDGET)}
const CONFIG = ${JSON.stringify(config)}
window.received = []

// Fetch a fixture from this host as a File
async function fixture(name, type) {
    const response = await fetch('/' + name)
    return new File([await response.blob()], name, {type})
}

// Reduce Files and byte arrays to summaries the test can compare
function summarise(value) {
    if (value instanceof File) return {file: value.name, size: value.size, type: value.type}
    if (value instanceof Uint8Array) return {bytes: value.length}
    if (Array.isArray(value)) return value.map(summarise)
    if (value && typeof value === 'object')
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, summarise(v)]))
    return value
}

const init = {type: 'init', ...CONFIG.init}
if (CONFIG.bg_image) init.bg_image = await fixture(CONFIG.bg_image, 'image/jpeg')
if (CONFIG.seed_font) {
    const bytes = new Uint8Array(await (await fetch('/font.ttf')).arrayBuffer())
    init.custom_fonts = [{...CONFIG.seed_font, files: [bytes]}]
}

const frame = document.createElement('iframe')
frame.id = 'widget'
window.post = msg => frame.contentWindow.postMessage(msg, WIDGET)

window.addEventListener('message', async event => {
    if (event.source !== frame.contentWindow) return
    const msg = event.data
    window.received.push({origin: event.origin, msg: summarise(msg)})
    if (msg.type === 'ready' && CONFIG.init_delay_ms)
        setTimeout(() => window.post(init), CONFIG.init_delay_ms)
    else if (msg.type === 'ready')
        window.post(init)
    if (msg.type === 'bg_suggestion_selected' && CONFIG.resolve === 'file')
        window.post({type: 'bg_suggestion_resolved', id: msg.id,
            bg_image: await fixture('fixture.jpg', 'image/jpeg')})
    if (msg.type === 'bg_suggestion_selected' && CONFIG.resolve === 'null')
        window.post({type: 'bg_suggestion_resolved', id: msg.id, bg_image: null})
    if (msg.type === 'bg_collection_selected')
        window.post({type: 'bg_collection_resolved', collection_id: msg.collection_id,
            image_id: msg.image_id,
            bg_image: CONFIG.collection === 'null' ? null : CONFIG.collection === 'thumb'
                ? await fixture('thumb.jpg', 'image/jpeg') : await fixture('fixture.jpg', 'image/jpeg'),
            bg_image_large: CONFIG.collection_large})
})

frame.src = WIDGET + '/'
document.body.append(frame)
</script></body></html>`
}

/** A stand-in for the image collection's chooser, served by the host: it speaks the chooser's
 *  embed protocol, shows the config it was sent and the URL it was loaded at, and offers one image */
const CHOOSER_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Chooser</title></head><body>
<p id="url"></p><p id="config"></p>
<button id="pick">Stilling the storm</button>
<script>
document.getElementById('url').textContent = location.search
window.addEventListener('message', event => {
    if (event.data?.type === 'freely-chooser-config')
        document.getElementById('config').textContent = 'passage: ' + event.data.passage
            + (event.data.current ? ', current: ' + event.data.current.image_id : '')
})
document.getElementById('pick').onclick = () => window.parent.postMessage(
    {type: 'freely-image-chosen', collection_id: 'wildbible', image_id: 'mrk_4:39',
        collection: {title: 'Wild Bible', has_4k: true}}, '*')
window.parent.postMessage({type: 'freely-chooser-ready'}, '*')
</script></body></html>`

/** Serve the fake host and its fixtures, open it, and wait for the embedded cover to render */
async function open_host(page:Page, config:HostConfig):Promise<FrameLocator> {
    await page.route(`${HOST}/**`, async route => {
        const path = new URL(route.request().url()).pathname
        if (path === '/')
            return route.fulfill({contentType: 'text/html', body: host_html(config)})
        if (path === '/fixture.jpg')
            return route.fulfill({contentType: 'image/jpeg', body: repo_file('assets/backgrounds/beach.jpg')})
        if (path === '/thumb.jpg')
            return route.fulfill({contentType: 'image/jpeg',
                body: repo_file('assets/backgrounds/thumbnails/beach.jpg')})
        if (path === '/chooser/')
            return route.fulfill({contentType: 'text/html', body: CHOOSER_HTML})
        if (path === '/font.ttf')
            return route.fulfill({contentType: 'font/ttf', body: repo_file(SEED_FONT)})
        return route.fulfill({status: 404})
    })
    await page.goto(`${HOST}/`)
    const frame = page.frameLocator('#widget')
    await wait_ready(frame)
    return frame
}

/** Everything the host has received so far, optionally only of one type */
async function received(page:Page, type?:string):Promise<Received[]> {
    const all = await page.evaluate(() => (window as unknown as {received:Received[]}).received)
    return type ? all.filter(r => r.msg.type === type) : all
}

/** Wait for the host to have received a message of a type, returning the latest one */
async function next_message(page:Page, type:string, after = 0):Promise<Received['msg']> {
    await expect.poll(async () => (await received(page, type)).length,
        {message: `host never received '${type}'`}).toBeGreaterThan(after)
    return (await received(page, type)).at(-1)!.msg
}

// Wide enough that the embedded widget uses its desktop layout. Chrome's Local Network Access
// checks would block a "public" page (which a route-fulfilled one counts as) from framing
// localhost; real hosts and the widget are both public, so they never meet this
test.use({
    viewport: {width: 1400, height: 900},
    launchOptions: {args: chromium_args(['LocalNetworkAccessChecks'])},
})

test('a seeded form replaces the demo and the init config takes effect', async ({page}) => {
    const log = watch(page)
    const frame = await open_host(page, {init: {
        preset: {title1: 'Embedded Title', author: 'Host Author'},
        locale: 'fr-CA',
        hide_size_section: true,
        finished_mode: true,
    }})
    // 'ready' went out first, to any origin
    const first = (await received(page))[0]!
    expect(first).toEqual({origin: WIDGET, msg: {type: 'ready'}})

    // The preset, on a blank base: fields it didn't set are empty rather than the demo's
    await expect(frame.getByPlaceholder(fr.content.title_placeholder.replace('{n}', '1')))
        .toHaveValue('Embedded Title')
    await expect(frame.getByText(fr.content.author_label, {exact: true}).locator('..').getByRole('textbox'))
        .toHaveValue('Host Author')
    await expect(frame.getByText(fr.content.subtitle_label, {exact: true}).locator('..').getByRole('textbox'))
        .toHaveValue('')

    // locale: matched like a browser preference (fr-CA -> fr)
    await expect(frame.getByText(fr.sidebar.section_background, {exact: true})).toBeVisible()
    // hide_size_section
    await expect(frame.getByText(fr.sidebar.section_book_size, {exact: true})).toBeHidden()
    // finished_mode swaps Export PDF for Finished
    await expect(frame.getByRole('button', {name: fr.preview.finished_button})).toBeVisible()
    await expect(frame.getByRole('button', {name: fr.preview.export_pdf})).toBeHidden()
    expect(log.errors).toEqual([])
})

test('edits stream to the host as data messages', async ({page}) => {
    const frame = await open_host(page, {init: {preset: {title1: 'Start'}}})
    const before = (await received(page, 'data')).length
    await frame.getByPlaceholder('Line 1…').fill('Edited In Widget')
    await expect.poll(async () => (await received(page, 'data')).map(r =>
        (r.msg['data'] as {title1:string}).title1)).toContain('Edited In Widget')
    const data = (await received(page, 'data')).at(-1)!
    expect(data.origin).toBe(WIDGET)
    // No background either way, and the record is complete JSON (no binaries inside)
    expect(data.msg['bg_image']).toBeNull()
    expect(data.msg['bg_image_builtin']).toBeNull()
    expect(data.msg['data']).toMatchObject({title1: 'Edited In Widget', service_id: 'lulu'})
    expect(JSON.stringify(data.msg['data'])).not.toContain('"file"')
    expect((await received(page, 'data')).length).toBeGreaterThan(before)
})

test('a built-in background round-trips by ID, never as bytes', async ({page}) => {
    const log = watch(page)
    const frame = await open_host(page, {init: {
        preset: {title1: 'Beach Book'},
        bg_image_builtin: 'beach.jpg',
        finished_mode: true,
    }})
    // The widget renders it from the preview copy, and shows it as the current background
    expect(log.urls).toContain('https://assets.paper.bible/backgrounds/previews_2700/beach.jpg')
    await expect(frame.getByRole('img', {name: 'Current background'})).toHaveAttribute('src',
        'https://assets.paper.bible/backgrounds/thumbnails/beach.jpg')

    // Untouched, Finished hands it straight back by ID with no confirmation
    await frame.getByRole('button', {name: 'Finished'}).click()
    const finished = await next_message(page, 'finished')
    expect(finished['bg_image_builtin']).toBe('beach.jpg')
    expect(finished['bg_image']).toBeNull()
    expect(finished['data']).toMatchObject({title1: 'Beach Book'})
    expect(finished['custom_fonts']).toEqual([])
})

test('an unknown built-in ID is ignored rather than trusted', async ({page}) => {
    const warnings:string[] = []
    page.on('console', message => {
        if (message.type() === 'warning') warnings.push(message.text())
    })
    const frame = await open_host(page, {init: {
        preset: {title1: 'Nope'},
        bg_image_builtin: '../../etc/passwd.jpg',
        finished_mode: true,
    }})
    await expect(frame.getByRole('img', {name: 'Current background'})).toHaveCount(0)
    expect(warnings.some(w => w.includes('unknown bg_image_builtin'))).toBe(true)
    await frame.getByRole('button', {name: 'Finished'}).click()
    const finished = await next_message(page, 'finished')
    expect(finished['bg_image_builtin']).toBeNull()
})

test('an uploaded background round-trips as the very File the host sent', async ({page}) => {
    const frame = await open_host(page, {
        init: {preset: {title1: 'Upload Book'}, finished_mode: true},
        bg_image: 'fixture.jpg',
    })
    await expect(frame.getByRole('img', {name: 'Current background'})).toHaveAttribute('src', /^blob:/)
    await frame.getByRole('button', {name: 'Finished'}).click()
    const finished = await next_message(page, 'finished')
    expect(finished['bg_image']).toEqual({
        file: 'fixture.jpg',
        size: repo_file('assets/backgrounds/beach.jpg').length,
        type: 'image/jpeg',
    })
    expect(finished['bg_image_builtin']).toBeNull()
})

test('Finished with edits asks first: Save sends the edits', async ({page}) => {
    const frame = await open_host(page, {init: {preset: {title1: 'Before'}, finished_mode: true}})
    const svg = await print_svg(frame)
    await frame.getByPlaceholder('Line 1…').fill('After')
    await wait_for_new_cover(frame, svg)
    await frame.getByRole('button', {name: 'Finished'}).click()
    const dialog = frame.getByRole('dialog')
    await expect(dialog.getByText('Save changes to cover?')).toBeVisible()
    await dialog.getByRole('button', {name: 'Save', exact: true}).click()
    const finished = await next_message(page, 'finished')
    expect(finished['data']).toMatchObject({title1: 'After'})
    expect(await received(page, 'cancelled')).toEqual([])
})

test('Finished with edits asks first: Discard cancels', async ({page}) => {
    const frame = await open_host(page, {init: {preset: {title1: 'Before'}, finished_mode: true}})
    await frame.getByPlaceholder('Line 1…').fill('Thrown away')
    await frame.getByRole('button', {name: 'Finished'}).click()
    await frame.getByRole('dialog').getByRole('button', {name: 'Discard'}).click()
    await next_message(page, 'cancelled')
    expect(await received(page, 'finished')).toEqual([])
})

test('a host suggestion is fetched from the host on click and adopted as an upload', async ({page}) => {
    const frame = await open_host(page, {
        init: {
            preset: {title1: 'Suggested'},
            bg_suggestions: [
                {id: 'other-book', url: `${HOST}/thumb.jpg`, label: 'My other book'},
                {nonsense: true},
            ],
        },
        resolve: 'file',
    })
    const svg = await print_svg(frame)
    await frame.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await expect(frame.getByText('Recent images', {exact: true})).toBeVisible()
    // The malformed entry is dropped, leaving one tile
    const tile = frame.getByRole('button', {name: 'My other book'})
    await expect(tile).toHaveCount(1)
    await tile.click()

    const selected = await next_message(page, 'bg_suggestion_selected')
    expect(selected).toEqual({type: 'bg_suggestion_selected', id: 'other-book'})
    await frame.getByRole('button', {name: 'Done', exact: true}).click()
    await wait_for_new_cover(frame, svg)
    await expect.poll(async () => (await received(page, 'data')).at(-1)?.msg['bg_image'])
        .toMatchObject({file: 'fixture.jpg'})
    expect((await received(page, 'data')).at(-1)!.msg['bg_image_builtin']).toBeNull()
})

test('a host that fails a suggestion leaves the background alone and says so', async ({page}) => {
    const frame = await open_host(page, {
        init: {preset: {title1: 'Suggested'},
            bg_suggestions: [{id: 'gone', url: `${HOST}/thumb.jpg`, label: 'Gone book'}]},
        resolve: 'null',
    })
    await frame.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await frame.getByRole('button', {name: 'Gone book'}).click()
    await expect(frame.getByText('Could not load that image')).toBeVisible()
    await expect(frame.getByRole('img', {name: 'Current background'})).toHaveCount(0)
})

test("a host's image collection is a tab of the picker, and each image clicked there applies at once", async ({page}) => {
    const frame = await open_host(page, {
        init: {preset: {title1: 'Collected'}, bg_collection: {url: `${HOST}/chooser/`,
            passage: 'Mark 4:35-41', current: {collection_id: 'wildbible', image_id: 'mrk_4:38'}}},
        collection: 'file',
    })
    const svg = await print_svg(frame)
    await frame.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await frame.getByRole('tab', {name: 'Bible'}).click()

    // The chooser gets the widget's language, the host's passage and its current image (sent as
    // plain data, not the reactive settings, which can't be structured-cloned)
    const chooser = frame.frameLocator('iframe[title="Bible"]')
    await expect(chooser.locator('#url')).toContainText('locale=en')
    await expect(chooser.locator('#config')).toHaveText('passage: Mark 4:35-41, current: mrk_4:38')
    await chooser.getByRole('button', {name: 'Stilling the storm'}).click()

    expect(await next_message(page, 'bg_collection_selected')).toEqual(
        {type: 'bg_collection_selected', collection_id: 'wildbible', image_id: 'mrk_4:39'})
    await wait_for_new_cover(frame, svg)
    await expect.poll(async () => (await received(page, 'data')).at(-1)?.msg['bg_image'])
        .toMatchObject({file: 'fixture.jpg'})
    // The picker stays open for trying another
    await expect(frame.getByText('Choose a background', {exact: true})).toBeVisible()
})

test("a host that fails a collection image leaves the background alone and says so", async ({page}) => {
    const frame = await open_host(page, {
        init: {preset: {title1: 'Collected'}, bg_collection: {url: `${HOST}/chooser/`}},
        collection: 'null',
    })
    await frame.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await frame.getByRole('tab', {name: 'Bible'}).click()
    await frame.frameLocator('iframe[title="Bible"]')
        .getByRole('button', {name: 'Stilling the storm'}).click()
    await expect(frame.getByText('Could not load that image')).toBeVisible()
    await expect(frame.getByRole('img', {name: 'Current background'})).toHaveCount(0)
})

test('a low-resolution Bible image is warned about in the picker, without a popup that closes it', async ({page}) => {
    const frame = await open_host(page, {
        init: {preset: {title1: 'Collected'}, bg_collection: {url: `${HOST}/chooser/`}},
        collection: 'thumb',
    })
    const heading = frame.getByText('Choose a background', {exact: true})
    await frame.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await frame.getByRole('tab', {name: 'Bible'}).click()
    await frame.frameLocator('iframe[title="Bible"]')
        .getByRole('button', {name: 'Stilling the storm'}).click()

    // The picker's footer says so (the sidebar's copy is behind the picker), and no dialog
    // interrupts
    const warning = frame.getByRole('button', {name: 'Very low resolution - should change'}).last()
    await expect(warning).toBeVisible()
    await expect(frame.getByText('Very low resolution image')).toHaveCount(0)

    // The details open from the warning, and dismissing them leaves the picker open
    await warning.click()
    await expect(frame.getByText('Very low resolution image')).toBeVisible()
    await frame.getByRole('button', {name: 'Understood'}).click()
    await expect(frame.getByText('Very low resolution image')).toHaveCount(0)
    await expect(heading).toBeVisible()
})

test('a smaller copy is judged by its largest, which is fetched only to export', async ({page}) => {
    // The host's largest copy, on an origin of its own
    const large = 'https://images.test/4k.jpg'
    const fetched:string[] = []
    await page.route('https://images.test/**', route => {
        fetched.push(route.request().url())
        return route.fulfill({contentType: 'image/jpeg',
            headers: {'access-control-allow-origin': '*'},
            body: repo_file('assets/backgrounds/beach.jpg')})
    })
    const frame = await open_host(page, {
        init: {preset: {title1: 'Collected'}, bg_collection: {url: `${HOST}/chooser/`}},
        collection: 'thumb', collection_large: {url: large, longest_side: 3840},
    })
    const svg = await print_svg(frame)
    await frame.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await frame.getByRole('tab', {name: 'Bible'}).click()
    await frame.frameLocator('iframe[title="Bible"]')
        .getByRole('button', {name: 'Stilling the storm'}).click()
    await frame.getByRole('button', {name: 'Done', exact: true}).click()
    await wait_for_new_cover(frame, svg)
    await expect(frame.getByRole('button', {name: /low resolution/i})).toHaveCount(0)
    expect(fetched).toEqual([])

    const download = page.waitForEvent('download')
    await frame.getByRole('button', {name: 'Export PDF'}).click()
    await download
    expect(fetched).toEqual([large])
})

test('a largest copy of unknown size is measured only when the smaller falls short', async ({page}) => {
    const fetched:string[] = []
    await page.route('https://images.test/**', route => {
        fetched.push(route.request().url())
        return route.fulfill({contentType: 'image/jpeg',
            headers: {'access-control-allow-origin': '*'},
            body: repo_file('assets/backgrounds/beach.jpg')})
    })
    const frame = await open_host(page, {
        init: {preset: {title1: 'Collected'}, bg_collection: {url: `${HOST}/chooser/`}},
        collection: 'thumb', collection_large: {url: 'https://images.test/full.jpg'},
    })
    await frame.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await frame.getByRole('tab', {name: 'Bible'}).click()
    await frame.frameLocator('iframe[title="Bible"]')
        .getByRole('button', {name: 'Stilling the storm'}).click()
    await expect.poll(() => fetched).toEqual(['https://images.test/full.jpg'])
    await expect(frame.getByRole('button', {name: /low resolution/i})).toHaveCount(0)
})

test('without chooser settings from the host, the widget fetches a Bible image itself', async ({page}) => {
    // The production chooser and collection, stood in for
    await page.route('https://images.freely.giving/chooser/**', route =>
        route.fulfill({contentType: 'text/html', body: CHOOSER_HTML}))
    const fetched:string[] = []
    await page.route('https://collection.images.freely.giving/**', route => {
        fetched.push(route.request().url())
        return route.fulfill({contentType: 'image/jpeg',
            headers: {'access-control-allow-origin': '*'},
            body: repo_file('assets/backgrounds/beach.jpg')})
    })
    const frame = await open_host(page, {init: {preset: {title1: 'Plain'}}})
    const svg = await print_svg(frame)
    await frame.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await expect(frame.getByRole('tab')).toHaveText(['Photos', 'Illustrations', 'Bible'])
    await frame.getByRole('tab', {name: 'Bible'}).click()
    await frame.frameLocator('iframe[title="Bible"]')
        .getByRole('button', {name: 'Stilling the storm'}).click()

    await wait_for_new_cover(frame, svg)
    expect(fetched).toEqual(['https://collection.images.freely.giving/wildbible/mrk_4:39/4k.jpg'])
    expect(await received(page, 'bg_collection_selected')).toEqual([])
    await expect.poll(async () => (await received(page, 'data')).at(-1)?.msg['bg_image'])
        .toMatchObject({file: 'mrk_4:39.jpg'})
})

test('only the first init is honoured', async ({page}) => {
    const frame = await open_host(page, {init: {preset: {title1: 'First'}, finished_mode: true}})
    await page.evaluate(() => (window as unknown as {post:(msg:unknown) => void}).post(
        {type: 'init', preset: {title1: 'Second'}, finished_mode: false}))
    // Give the message a chance to (wrongly) land
    await expect(frame.getByRole('button', {name: 'Finished'})).toBeVisible()
    await expect(frame.getByPlaceholder('Line 1…')).toHaveValue('First')
})

test('uncaught widget errors are relayed to the host', async ({page}) => {
    await open_host(page, {init: {preset: {title1: 'Errors'}}})
    const widget = page.frames().find(f => f.url().startsWith(WIDGET))!
    await widget.evaluate(() => {
        setTimeout(() => { throw new Error('boom from the e2e test') })
    })
    const error = await next_message(page, 'error')
    expect(error['message']).toMatch(/^Error: boom from the e2e test/)
    // A production build names its commit
    expect(error['build']).toMatch(/^[0-9a-f]{7,}(-dirty)?$/)
    expect((await received(page, 'error')).at(-1)!.origin).toBe(WIDGET)
})

test('seeded custom fonts are offered and returned', async ({page}) => {
    test.skip(!existsSync(repo_url(SEED_FONT)), 'needs the fonts tree — run .bin/download_fonts')
    const frame = await open_host(page, {
        init: {preset: {title1: 'Fonts'}, finished_mode: true},
        seed_font: {family: 'Host Seeded Font', style: 'serif'},
    })
    await frame.getByRole('button', {name: 'Line 1 style'}).click()
    await frame.getByRole('dialog').getByText('Font', {exact: true}).locator('..').getByRole('button')
        .first().click()
    await expect(frame.getByText('Uploaded', {exact: true})).toBeVisible()
    await expect(frame.getByText('Host Seeded Font', {exact: true}).first()).toBeVisible()

    await page.keyboard.press('Escape')
    await frame.getByRole('button', {name: 'Finished'}).click()
    const finished = await next_message(page, 'finished')
    expect(finished['custom_fonts']).toEqual([
        {family: 'Host Seeded Font', style: 'serif', files: [{bytes: repo_file(SEED_FONT).length}]},
    ])
})

// The editor stack loads only once a blurb has text or the modal opens (see AGENTS.md)
test('a blank embedded blurb never loads the editor stack', async ({page}) => {
    const log = watch(page)
    const frame = await open_host(page, {init: {preset: {title1: 'Blank blurb'}}})
    await wait_ready(frame)
    expect([...log.chunks].filter(chunk => chunk.startsWith('BlurbEditorModal'))).toEqual([])
})

test('an init that misses the 300ms fallback still seeds the form', async ({page}) => {
    // The widget mounts with the demo cover first, and its size watchers are live by then
    const frame = await open_host(page, {init_delay_ms: 1500, init: {
        preset: {title1: 'Late Title', service_id: 'kdp', size_id: 'digest'},
    }})
    await expect(frame.getByPlaceholder('Line 1…')).toHaveValue('Late Title')
    await wait_ready(frame)
    // Nothing describing the demo cover reached the host, and the preset isn't echoed back
    expect(await received(page, 'data')).toEqual([])

    // The first edit reports the preset on the blank base, its size intact despite the
    // service change that makes SizeSection reset the size
    await frame.getByPlaceholder('Line 1…').fill('Late Title Edited')
    const data = (await next_message(page, 'data'))['data'] as Record<string, unknown>
    expect(data).toMatchObject({title1: 'Late Title Edited', title2: '', service_id: 'kdp',
        size_id: 'digest'})
})


// typst_substitutions: Typst a host supplies in place of a marker in the blurb, for the widget's
// own renders only. Typst's SVG draws text as glyph outlines, so the replacement is a box in a
// fill colour nothing else on the cover uses, which the print SVG names verbatim
const MARKER_FILL = '#13579b'
const MARKER_BLURB = {type: 'doc', content: [
    {type: 'paragraph', content: [{type: 'text', text: 'AUTO-COPYRIGHT'}]},
]}
const MARKER_TYPST = `#[#box(width: 10mm, height: 4mm, fill: rgb("${MARKER_FILL}"))\n\nSecond];`

test('typst substitutions reach the preview, and the record keeps the marker', async ({page}) => {
    const frame = await open_host(page, {init: {
        preset: {title1: 'Substituted', blurb: MARKER_BLURB},
        finished_mode: true,
        typst_substitutions: {'AUTO-COPYRIGHT': MARKER_TYPST},
    }})
    expect(await print_svg(frame)).toContain(`fill="${MARKER_FILL}"`)
    // The editor shows the marker as typed
    await expect(frame.getByRole('button', {name: 'Edit back blurb'})).toContainText('AUTO-COPYRIGHT')

    await frame.getByRole('button', {name: 'Finished'}).click()
    const finished = await next_message(page, 'finished')
    expect((finished['data'] as Record<string, unknown>)['blurb']).toEqual(MARKER_BLURB)
})

test('typst substitutions from an init that misses the 300ms fallback still apply', async ({page}) => {
    const frame = await open_host(page, {init_delay_ms: 1500, init: {
        preset: {title1: 'Late Substituted', blurb: MARKER_BLURB},
        typst_substitutions: {'AUTO-COPYRIGHT': MARKER_TYPST},
    }})
    await expect(frame.getByPlaceholder('Line 1…')).toHaveValue('Late Substituted')
    await expect.poll(() => print_svg(frame), {message: 'substitution never rendered'})
        .toContain(`fill="${MARKER_FILL}"`)
})

test('a substitution that breaks the compile falls back to the marker and is reported',
    async ({page}) => {
        const frame = await open_host(page, {init: {
            preset: {title1: 'Broken Substitution', blurb: MARKER_BLURB},
            typst_substitutions: {'AUTO-COPYRIGHT': '#[#no_such_function()];'},
        }})
        // The preview still renders, with the marker as typed rather than an error
        await wait_ready(frame)
        expect(await print_svg(frame)).not.toBe('')
        const error = await next_message(page, 'error')
        expect(error['message']).toContain('typst_substitutions')
    })

test('Paste is left out only when the embedding page withholds clipboard access', async ({page}) => {
    // Served from the widget's own origin rather than HOST: a frame under an http:// page isn't a
    // secure context, so it has no clipboard API at all, whatever its policy says. A real host
    // is https, which localhost stands in for
    await page.route(`${WIDGET}/clipboard_host.html`, route => route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><body style="margin:0">
            <iframe id="denied" allow="clipboard-read 'none'" src="/" style="width:1200px;height:800px"></iframe>
            <iframe id="allowed" src="/" style="width:1200px;height:800px"></iframe></body>`,
    }))
    await page.goto(`${WIDGET}/clipboard_host.html`)
    const denied = page.frameLocator('#denied')
    const allowed = page.frameLocator('#allowed')
    await wait_ready(denied)
    await wait_ready(allowed)
    for (const id of ['denied', 'allowed']){
        const frame = await (await page.locator(`#${id}`).elementHandle())?.contentFrame()
        expect(await frame?.evaluate(() => isSecureContext)).toBe(true)
    }

    // The policy forbids a read, so the browser would refuse every click without asking anyone
    await expect(denied.getByText('Upload', {exact: true}).first()).toBeVisible()
    await expect(denied.getByRole('button', {name: 'Paste', exact: true})).toHaveCount(0)

    // Allowed, the browser may still ask the user, so the button stays
    await expect(allowed.getByRole('button', {name: 'Paste', exact: true}).first()).toBeVisible()
})
