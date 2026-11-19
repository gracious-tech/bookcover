// Tests for letter-spacing: the editor's options and when spacing is left out

import {describe, it, expect, beforeAll} from 'vitest'

import {TRACKING_OPTIONS, effective_tracking, is_connected_font} from '../src/tracking.js'
import {init_test_fonts} from './helpers.js'

beforeAll(init_test_fonts)


describe('TRACKING_OPTIONS', () => {

    it('runs from slightly tight to wide, with normal as none', () => {
        expect(TRACKING_OPTIONS).toEqual({tight: -0.05, normal: 0, wide: 0.15, wider: 0.22})
    })
})


describe('is_connected_font', () => {

    it('is true only for a curated font flagged as a connected script', () => {
        expect(is_connected_font('Test Script')).toBe(true)
        expect(is_connected_font('Test Sans')).toBe(false)
        expect(is_connected_font('Some Upload')).toBe(false)
    })
})


describe('effective_tracking', () => {

    it('keeps the spacing for cased, Hebrew and CJK scripts, digits and punctuation included', () => {
        for (const text of ['1 & 2 PETER', 'ΨΑΛΜΟΙ', 'ПСАЛТИРЬ', 'תהלים', '詩篇', 'Ça, élan!', '']) {
            expect(effective_tracking(text, 0.22, 'Test Sans'), text).toBe(0.22)
        }
    })

    it('drops it for scripts whose letters join or stack', () => {
        for (const text of ['المزامير', 'भजन संहिता', 'สดุดี', 'PSALMS ܡܙܡܘܪܐ']) {
            expect(effective_tracking(text, 0.22, 'Test Sans'), text).toBe(0)
        }
    })

    it('drops it for a connected script font, tightening included', () => {
        expect(effective_tracking('Psalms', 0.15, 'Test Script')).toBe(0)
        expect(effective_tracking('Psalms', -0.03, 'Test Script')).toBe(0)
    })

    it('passes tight spacing through like any other', () => {
        expect(effective_tracking('PSALMS', -0.03, 'Test Sans')).toBe(-0.03)
    })
})
