// Saving and exporting from the preview toolbar: every tab's Save button and the PDF export
// produce real files of the right type (checked by their magic bytes), not just a click

import {test, expect} from './fixtures'
import type {Page} from '@playwright/test'
import {PDFDocument} from 'pdf-lib'
import {watch, open_widget, print_svg, wait_for_new_cover, download, starts_with, MAGIC,
    canvas_colours} from './helpers'

/** Switch the preview pane to one of its tabs by label */
async function show_tab(page:Page, label:string):Promise<void> {
    await page.getByRole('button', {name: label, exact: true}).click()
}

/** The file names stored in a zip, read from its central directory */
function zip_names(zip:Buffer):string[] {
    const names:string[] = []
    // Central directory file headers start with PK\x01\x02; the name follows a 46-byte header
    for (let i = zip.indexOf('PK\x01\x02'); i !== -1; i = zip.indexOf('PK\x01\x02', i + 4)) {
        const length = zip.readUInt16LE(i + 28)
        names.push(zip.subarray(i + 46, i + 46 + length).toString('utf8'))
    }
    return names.sort()
}

test('Export PDF downloads a print-ready PDF', async ({page}) => {
    const log = watch(page)
    await open_widget(page)
    const file = await download(page, page.getByRole('button', {name: 'Export PDF'}))
    expect(file.name).toBe('cover.pdf')
    expect(starts_with(file.bytes, MAGIC.pdf)).toBe(true)
    expect(file.bytes.length).toBeGreaterThan(20_000)
    // The last file stays downloadable from the toolbar
    await expect(page.getByRole('link', {name: 'Download last file'})).toHaveAttribute('download',
        'cover.pdf')
    expect(log.errors).toEqual([])
})

test('a PDF export renders a built-in photo from its original, not the preview copy', async ({page}) => {
    const log = watch(page)
    await open_widget(page)
    const before = await print_svg(page)
    await page.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await page.getByRole('tab', {name: 'Photos'}).click()
    await page.locator('[data-bg-builtin="beach.jpg"]').click()
    await page.getByRole('button', {name: 'Done', exact: true}).click()
    await wait_for_new_cover(page, before)
    const original = 'https://assets.paper.bible/backgrounds/beach.jpg'
    expect(log.urls).not.toContain(original)

    const file = await download(page, page.getByRole('button', {name: 'Export PDF'}))
    expect(starts_with(file.bytes, MAGIC.pdf)).toBe(true)
    expect(log.urls).toContain(original)
})

test('the Print tab saves the full print SVG, from the original background', async ({page}) => {
    const log = watch(page)
    await open_widget(page)
    await page.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await page.getByRole('tab', {name: 'Photos'}).click()
    await page.locator('[data-bg-builtin="beach.jpg"]').click()
    await page.getByRole('button', {name: 'Done', exact: true}).click()
    await show_tab(page, 'Print')
    const original = 'https://assets.paper.bible/backgrounds/beach.jpg'
    expect(log.urls).not.toContain(original)
    const file = await download(page, page.getByRole('button', {name: 'Save Image'}))
    expect(log.urls).toContain(original)
    expect(file.name).toBe('cover_print.svg')
    expect(file.bytes.toString('utf8')).toMatch(/^<svg\b/)
})

test('the Parts tab saves each face as an SVG in a zip', async ({page}) => {
    await open_widget(page)
    await show_tab(page, 'Parts')
    const file = await download(page, page.getByRole('button', {name: 'Save Images'}))
    expect(file.name).toBe('cover_parts.zip')
    expect(starts_with(file.bytes, MAGIC.zip)).toBe(true)
    expect(zip_names(file.bytes)).toEqual(['back.svg', 'front.svg', 'spine.svg'])
})

test('the Parts tab exports the front and back covers as a two-page PDF', async ({page}) => {
    await open_widget(page)
    await show_tab(page, 'Parts')
    const file = await download(page, page.getByRole('button', {name: 'Front & Back PDF'}))
    expect(file.name).toBe('cover_parts.pdf')
    expect(starts_with(file.bytes, MAGIC.pdf)).toBe(true)
    // Just the front and back, though the demo cover has a spine (Save Images keeps that)
    expect((await PDFDocument.load(file.bytes)).getPageCount()).toBe(2)
})

test('the 3D tab saves a large PNG of the book, from the original background', async ({page}) => {
    const log = watch(page)
    await open_widget(page)
    const before = await print_svg(page)
    await page.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await page.getByRole('tab', {name: 'Photos'}).click()
    await page.locator('[data-bg-builtin="beach.jpg"]').click()
    await page.getByRole('button', {name: 'Done', exact: true}).click()
    await wait_for_new_cover(page, before)
    await show_tab(page, '3D')
    const original = 'https://assets.paper.bible/backgrounds/beach.jpg'
    expect(log.urls).not.toContain(original)
    const file = await download(page, page.getByRole('button', {name: 'Save 3D Image'}))
    expect(file.name).toBe('cover_3d.png')
    expect(starts_with(file.bytes, MAGIC.png)).toBe(true)
    expect(log.urls).toContain(original)
    // The size in its header, whatever the window's
    expect(Math.max(file.bytes.readUInt32BE(16), file.bytes.readUInt32BE(20))).toBe(3000)
    expect(file.bytes.length).toBeGreaterThan(10_000)
})

test('the 3D tab saves the view as shown when it can\'t be drawn large', async ({page}) => {
    await page.route('https://assets.paper.bible/backgrounds/beach.jpg', route => route.abort())
    await open_widget(page)
    const before = await print_svg(page)
    await page.getByRole('button', {name: 'Choose suggested background'}).first().click()
    await page.getByRole('tab', {name: 'Photos'}).click()
    await page.locator('[data-bg-builtin="beach.jpg"]').click()
    await page.getByRole('button', {name: 'Done', exact: true}).click()
    await wait_for_new_cover(page, before)
    await show_tab(page, '3D')
    const file = await download(page, page.getByRole('button', {name: 'Save 3D Image'}))
    expect(starts_with(file.bytes, MAGIC.png)).toBe(true)
    const canvas = page.locator('canvas#preview-canvas')
    expect(file.bytes.readUInt32BE(20))
        .toBe(await canvas.evaluate((el:HTMLCanvasElement) => el.height))
})

test('the Mockup tab saves a PNG of the photo composite', async ({page}) => {
    await open_widget(page)
    await show_tab(page, 'Mockup')
    // The canvas shows before the photo is composited onto it, and saving then saves it blank
    await expect.poll(() => canvas_colours(page.locator('canvas#photo-canvas'))).toBeGreaterThan(50)
    const file = await download(page, page.getByRole('button', {name: 'Save Mockup'}))
    expect(file.name).toBe('cover_mockup.png')
    expect(starts_with(file.bytes, MAGIC.png)).toBe(true)
    expect(file.bytes.length).toBeGreaterThan(10_000)
})
