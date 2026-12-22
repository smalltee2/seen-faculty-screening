import { describe, expect, it } from 'vitest'
import { preparePubs } from './classify'
import { conferenceGroups } from './pending'
import { evaluatePub, type Settings } from './rules'
import type { ConferenceEntry, Faculty, Override, RawPub, WorkCheck } from './types'
import { workItems } from './webapp/inboxItems'
import { reviewQueue as queue } from './workReview'

const S: Settings = { year: 2026, period: 'academic', countPosters: true, strict: true, screenConferences: true }
const P = { nameEn: 'A', degreeYear: null } as unknown as Faculty
const row = (title: string, venue: string, year: number | null): RawPub => ({ line: 1, source: 'scholar', key: 'A', year, title, authors: 'A', venue, cites: 0 })
const thai = row('การประเมินศักยภาพการผลิตไฟฟ้า อำเภอพาน', 'ประชุมสัมมนาวิชาการรูปแบบพลังงานทดแทนสู่ชุมชนแห่งประเทศไทยครั้งที่ 19,', 2026)
const check = (key: string, over: Partial<WorkCheck> = {}): WorkCheck => ({
  key, title: 't', foundType: 'proceeding', venue: 'การประชุม', year: 2026, organiser: '', association: '', associationRole: 'unknown', field: '',
  relatedField: 'unknown', confidence: 'high', evidenceUrl: '', note: '', checkedAt: '2026-12-22T00:00:00Z', checkedBy: 'test', ...over,
})
const decision = (key: string, d: 'count' | 'no_count'): ConferenceEntry => ({
  key, displayName: key, conferenceName: '', organiser: '', association: '', associationRole: 'unknown', field: '', relatedField: 'unknown',
  confidence: 'low', evidenceUrl: '', checkedAt: '', checkedBy: '', note: '', decision: d, decidedBy: 'admin', decidedAt: '2026-12-22', decisionNote: '',
})

describe('works the classifier cannot settle (option A, 2026-12-22)', () => {
  it('an unrecognised venue waits for an admin and is not counted', () => {
    const [p] = preparePubs([thai], [])
    expect(p.type).toBe('unknown')
    expect(p.review?.key).toBe(`work:${p.titleNorm}`)
    expect(p.review?.decision).toBe('')
    expect(p.typeReason).toContain('รอผู้ดูแลตัดสิน')
    expect(evaluatePub(p, P, S).eligible).toBe('no')
  })

  it('นับ counts it as the type the AI found, with the conference passed', () => {
    const key = `work:${preparePubs([thai], [])[0].titleNorm}`
    const [p] = preparePubs([thai], [], [decision(key, 'count')], [], [check(key)])
    expect(p.type).toBe('proceeding')
    expect(p.conference?.verdict).toBe('count')
    expect(evaluatePub(p, P, S).eligible).toBe('yes')
  })

  it('ไม่นับ excludes it', () => {
    const key = `work:${preparePubs([thai], [])[0].titleNorm}`
    const [p] = preparePubs([thai], [], [decision(key, 'no_count')], [], [check(key)])
    expect(p.type).toBe('exclude')
    expect(evaluatePub(p, P, S).eligible).toBe('no')
  })

  it('a work with no year takes the year the AI found once counted', () => {
    const r = row('Some study', '', null)
    const key = `work:${preparePubs([r], [])[0].titleNorm}`
    const [p] = preparePubs([r], [], [decision(key, 'count')], [], [check(key, { foundType: 'journal', year: 2025 })])
    expect(p.type).toBe('journal')
    expect(p.year).toBe(2025)
    expect(evaluatePub(p, P, S).eligible).toBe('yes')
  })

  it('settled works get no review: a clear journal, a thesis, a hand exclude', () => {
    const journal = row('A paper', 'Journal of Things 12 (3), 1-10', 2025)
    const thesis = row('A thesis', 'Chiang Mai University thesis', 2024)
    const handEx = row('Old diss', '', null)
    const ov: Override[] = [{ key: 'A', titleNormalized: preparePubs([handEx], [])[0].titleNorm, type: 'exclude', isResearch: null, ownDegree: null, note: '' }]
    const ps = preparePubs([journal, thesis, handEx], ov)
    expect(ps.map((p) => !!p.review)).toEqual([false, false, false])
  })

  it('a hand-typed journal with no year still goes to review (it cannot count without a year)', () => {
    const r = row('Verified paper', 'Journal of Things 1 (1)', null)
    const ov: Override[] = [{ key: 'A', titleNormalized: preparePubs([r], [])[0].titleNorm, type: 'journal', isResearch: null, ownDegree: null, note: '' }]
    expect(preparePubs([r], ov)[0].review).toBeTruthy()
  })

  it('the inbox lists one item per work and keeps it out of the conference register', () => {
    const co = { ...thai, key: 'B' }
    const key = `work:${preparePubs([thai], [])[0].titleNorm}`
    const ps = preparePubs([thai, co], [], [], [], [check(key)])
    const items = workItems(ps, 2021)
    expect(items).toHaveLength(1)
    expect(items[0].kind === 'work' && items[0].pubs.length).toBe(2)
    expect(items[0].status).toBe('pending')
    expect(conferenceGroups(ps, [], 2021)).toHaveLength(0)
  })

  it('the inbox leaves out a work the AI dated before the window, and an unchecked undated one', () => {
    const r = row('Old work', '', null)
    const key = `work:${preparePubs([r], [])[0].titleNorm}`
    expect(workItems(preparePubs([r], []), 2021)).toHaveLength(0)
    expect(workItems(preparePubs([r], [], [], [], [check(key, { year: 2010 })]), 2021)).toHaveLength(0)
    expect(workItems(preparePubs([r], [], [], [], [check(key, { year: null, foundType: 'not_found' })]), 2021)).toHaveLength(1)
  })

  it('the AI queue skips checked, decided and old works', () => {
    const old = row('Very old', '', 2010)
    const ps = preparePubs([thai, old, row('Undated', '', null)], [])
    const q = queue(ps, new Set(), 2021)
    expect(q.map((t) => t.pubs[0].title)).toEqual([thai.title, 'Undated'])
    expect(queue(ps, new Set([q[0].key]), 2021)).toHaveLength(1)
  })
})
