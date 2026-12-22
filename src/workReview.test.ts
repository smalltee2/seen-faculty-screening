import { describe, expect, it } from 'vitest'
import { preparePubs } from './classify'
import { conferenceGroups } from './pending'
import { evaluatePub, type Settings } from './rules'
import { buildTciIndex } from './tci'
import type { ConferenceEntry, Faculty, Override, RawPub, TciJournal, WorkCheck } from './types'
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

describe('AI-found journals listed in Scopus or TCI count on their own (2026-12-22)', () => {
  const idx = buildTciIndex(
    [{ nameEng: 'Golden Teak Science and Technology Journal', nameLocal: '', abbrev: '', issn: '', eissn: '', tier: '2' } as unknown as TciJournal],
    [{ issn: '1234-5678', name: 'Heliyon' }],
  )
  const r = row('Unplaced study', 'University of Phayao', 2024)
  const key = `work:${preparePubs([r], [])[0].titleNorm}`

  it('a Scopus journal counts without an admin', () => {
    const [p] = preparePubs([r], [], [], [], [check(key, { foundType: 'journal', venue: 'Heliyon', year: 2024, confidence: 'medium' })], idx)
    expect(p.review?.auto).toBe('Scopus')
    expect(p.venue).toBe('Heliyon')
    expect(p.review?.sourceVenue).toBe('University of Phayao')
    expect(evaluatePub(p, P, S).eligible).toBe('yes')
    expect(workItems([p], 2021)[0].status).toBe('decided')
  })

  it('a TCI กลุ่ม 2 journal named with its publisher after a comma counts', () => {
    const [p] = preparePubs([r], [], [], [], [check(key, { foundType: 'journal', venue: 'The Golden Teak: Science and Technology Journal (GTSJ), Kamphaeng Phet Rajabhat University', year: 2026 })], idx)
    expect(p.review?.auto).toBe('TCI 2')
  })

  it('not on low confidence, not outside the lists, and ไม่นับ still wins', () => {
    const low = preparePubs([r], [], [], [], [check(key, { foundType: 'journal', venue: 'Heliyon', confidence: 'low' })], idx)[0]
    expect(low.review?.auto).toBeUndefined()
    const other = preparePubs([r], [], [], [], [check(key, { foundType: 'journal', venue: 'Some Local Bulletin' })], idx)[0]
    expect(evaluatePub(other, P, S).eligible).toBe('no')
    const no = preparePubs([r], [], [decision(key, 'no_count')], [], [check(key, { foundType: 'journal', venue: 'Heliyon' })], idx)[0]
    expect(no.review?.auto).toBeUndefined()
    expect(evaluatePub(no, P, S).eligible).toBe('no')
  })
})

describe('duplicates of works already on record (2026-12-22)', () => {
  const idx = buildTciIndex([], [{ issn: '1', name: 'Epigenomes' }])
  const good = { ...row('Pathogenesis of PM2.5-Related Disorders in Different Age Groups: Children, Adults, and the Elderly', 'Epigenomes 8 (2), 13, 2024', 2024) }
  const variant = row('Pathogenesis of PM2. 5-related disorders in different age groups: children, adults, and the elderly. Epigenomes 8 (2): 13', '', 2024)
  const vkey = `work:${preparePubs([variant], [])[0].titleNorm}`
  const ai = check(vkey, { foundType: 'journal', venue: 'Epigenomes', year: 2024 })

  it('a variant record of the same lecturer is a duplicate, not counted twice and not reviewed', () => {
    const ps = preparePubs([good, variant], [], [], [], [ai], idx)
    const v = ps.find((p) => p.title === variant.title)!
    expect(v.review).toBeUndefined()
    expect(v.type).toBe('exclude')
    expect(v.typeReason).toContain('ซ้ำกับผลงานที่มีอยู่แล้ว')
    expect(ps.filter((p) => evaluatePub(p, P, S).eligible === 'yes')).toHaveLength(1)
  })

  it('the same work under another lecturer is left for the admin with that record shown', () => {
    const ps = preparePubs([{ ...good, key: 'B' }, variant], [], [], [], [ai], idx)
    const v = ps.find((p) => p.title === variant.title)!
    expect(v.review?.sameWork?.key).toBe('B')
    expect(v.review?.auto).toBeUndefined()
  })

  it('Thai titles match without the marks Scholar drops', () => {
    const tci = row('การศึกษาศักยภาพชีวมวลสำหรับผลิตกระแสไฟฟ้า อำเภอแม่เมาะ จังหวัดลำปาง', 'The Golden Teak : Science and Technology Journal 7 (2), 1-11, 2020', 2020)
    const sch = row('การ ศึกษา ศักยภาพ ชีว มวล สํา ห รับ ผลิต กระแส ไฟ ฟ า อํา เภ อ แม เมาะ จังหวัด ลํา ปาง', '', null)
    const ps = preparePubs([tci, sch], [])
    expect(ps.find((p) => p.title === sch.title)!.typeReason).toContain('ซ้ำ')
  })

  it('a row titled with only the journal name is not counted on its own', () => {
    const junk = row('Energy Reports', '', 2021)
    const k = `work:${preparePubs([junk], [])[0].titleNorm}`
    const [p] = preparePubs([junk], [], [], [], [check(k, { foundType: 'journal', venue: 'Energy Reports', year: 2021 })], buildTciIndex([], [{ issn: '1', name: 'Energy Reports' }]))
    expect(p.review?.auto).toBeUndefined()
  })
})

describe('near-duplicate titles never count on their own (2026-12-22)', () => {
  const idx = buildTciIndex([], [{ issn: '1', name: 'Journal of Ecological Engineering' }])
  const run = (old: RawPub, neu: RawPub) => {
    const k = `work:${preparePubs([neu], [])[0].titleNorm}`
    const ai = check(k, { foundType: 'journal', venue: 'Journal of Ecological Engineering', year: 2026 })
    return preparePubs([old, neu], [], [], [], [ai], idx).find((p) => p.title === neu.title)!
  }
  it('a paper under its revised title waits for the admin with the other record shown', () => {
    const p = run(
      row('Modulatory effects of paraquat-tolerant cyanobacteria on herbicide toxicity in rice seedlings', 'Journal of Ecological Engineering 27 (4), 1-10, 2026', 2026),
      row('Divergent effects of paraquat-tolerant cyanobacteria in modulating herbicide toxicity in rice seedlings', '', 2026),
    )
    expect(p.review?.auto).toBeUndefined()
    expect(p.review?.sameWork?.title).toContain('Modulatory')
  })
  it('a Thai title spelled with another letter is a duplicate', () => {
    const p = run(
      row('ดีมานต์ เรสปอนส์ อัลกอริทึม สำหรับระบบการจัดการพลังงานในอาคาร', 'วารสารวิจัย 12 (1), 1-10, 2018', 2018),
      row('ดี มา น ต์ เร ส ปอน ส์ อั ล กอ ลิ ทึม สำหรับ ระบบ การ จัดการ พลังงาน ใน อาคาร', '', null),
    )
    expect(p.typeReason).toContain('ซ้ำ')
  })
  it('two papers that differ only in the period are not merged', () => {
    const p = run(
      row('Phytoplankton diversity and water quality in Kwan Phayao during 2017 to 2018', 'Journal of X 1 (1), 1-10, 2024', 2024),
      row('Phytoplankton diversity and water quality in Kwan Phayao during 2019 to 2020', '', 2024),
    )
    expect(p.review?.sameWork).toBeTruthy()
  })
  it('two records of one work, both under review, count once', () => {
    const a = row('Some entirely new study of duck bone biochar adsorption', '', 2025)
    const b = row('Some entirely new study of duck bone biochar adsorption. J Ecol Eng', '', 2025)
    const c = (r: RawPub) => check(`work:${preparePubs([r], [])[0].titleNorm}`, { foundType: 'journal', venue: 'Journal of Ecological Engineering', year: 2025 })
    const ps = preparePubs([a, b], [], [], [], [c(a), c(b)], idx)
    expect(ps.filter((p) => evaluatePub(p, P, S).eligible === 'yes')).toHaveLength(1)
  })
})
