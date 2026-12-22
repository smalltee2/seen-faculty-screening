// Works the classifier cannot settle go to an AI check and then to an admin (Tum, 2026-12-22,
// option A): an unrecognised venue, a type the rules only guess, no venue, or no year. Until an
// admin presses นับ or ไม่นับ such a work is shown but not counted. Journals in Scopus/TCI and
// proceedings of decided conferences still count on their own; uncertain proceedings and posters
// keep going through the conference register instead (src/conferences.ts).
//
// The AI result is data/work_checks.csv (scripts/screen-works.ts). The admin decision is stored
// with the conference decisions (backend confDecide/confList) under the key `work:<title>`, so it
// reaches the site at once and the hourly job writes it into data/conferences.csv.
import { inScopusJournal, matchTci, normName, tierInYear, venueName, type TciIndex } from './tci'
import type { ConferenceEntry, Pub, WorkCheck } from './types'

export interface WorkReview {
  key: string
  check: WorkCheck | null
  decision: 'count' | 'no_count' | ''
  decidedBy: string
  decidedAt: string
  /** Counted without an admin: the AI found a journal article in a journal listed in Scopus or
   *  TCI กลุ่ม 1–2 (Tum, 2026-12-22). The list it was found in, e.g. "Scopus" or "TCI 1". */
  auto?: string
  /** The venue and year the sources gave, before a decision replaced them. */
  sourceVenue: string
  sourceYear: number | null
  /** A settled record that is, or may be, this same work (settleReviews). */
  sameWork?: { key: string; title: string; venue: string; year: number | null }
}

/** The reason classify.ts gives a row without a venue. */
export const NO_VENUE_REASON = 'ไม่มีชื่อแหล่งตีพิมพ์ (no venue)'

export const workKey = (titleNorm: string) => `work:${titleNorm}`

const COUNTABLE = new Set(['journal', 'proceeding', 'poster'])

export const FOUND_TYPE_TH: Record<WorkCheck['foundType'], string> = {
  journal: 'บทความวารสาร',
  proceeding: 'บทความในรายงานการประชุม (proceedings)',
  poster: 'โปสเตอร์/บทคัดย่อ',
  thesis: 'วิทยานิพนธ์',
  book: 'หนังสือ/บทในหนังสือ',
  report: 'รายงาน',
  other: 'อื่น ๆ',
  not_found: 'หาไม่พบ',
}

/** Whether the classifier left this work unsettled. A type fixed by hand (overrides.csv) is settled,
 *  unless it is countable and the year is missing; a thesis, book, preprint … with a venue is settled as not counted. */
export function needsReview(pub: Pick<Pub, 'type' | 'typeUncertain' | 'typeReason' | 'year' | 'override'>): boolean {
  if (pub.override?.type && (pub.year !== null || pub.override.type === 'exclude')) return false
  const noVenue = pub.type === 'exclude' && pub.typeReason === NO_VENUE_REASON
  if (pub.type === 'exclude' && !pub.typeUncertain && !noVenue) return false
  if ((pub.type === 'proceeding' || pub.type === 'poster') && pub.year !== null) return false // conference register
  return pub.type === 'unknown' || pub.typeUncertain || noVenue || pub.year === null
}

/** The list a journal is in: "Scopus", "TCI 1" or "TCI 2" (กลุ่ม in the year published), else ''.
 *  The AI writes names such as "Advances in Meteorology (Wiley/Hindawi)" or "Journal X, University Y",
 *  so the name is also tried without what follows the first comma or bracket. */
export function listedJournal(venue: string, year: number | null, idx: TciIndex): string {
  const names = [...new Set([venue, venue.split(',')[0], venue.split(/\s[(（]/)[0]].map((v) => v.trim()).filter(Boolean))]
  for (const v of names) if (inScopusJournal({ venue: v, issn: '' }, idx)) return 'Scopus'
  for (const v of names) {
    const m = matchTci({ venue: v, issn: '' }, idx)
    const tier = m ? tierInYear(m.j, year) : ''
    if (tier === '1' || tier === '2') return `TCI ${tier}`
  }
  return ''
}

/** Attaches the review to an unsettled work and applies the admin decision. Called by preparePubs
 *  after overrides. `entry` is the register row under the work key (decisions applied). */
export function applyReview(pub: Pub, check: WorkCheck | null, entry: ConferenceEntry | null): void {
  const key = workKey(pub.titleNorm)
  const decision = entry?.decision ?? ''
  pub.review = { key, check, decision, decidedBy: entry?.decidedBy ?? '', decidedAt: entry?.decidedAt ?? '', sourceVenue: pub.venue, sourceYear: pub.year }
  if (decision === 'count') {
    // The type the AI found, else the rules' own guess when it is countable; a work no one could
    // place counts as a journal article only because an admin said it counts.
    const type = pub.override?.type && COUNTABLE.has(pub.override.type) ? pub.override.type : check && COUNTABLE.has(check.foundType) ? (check.foundType as Pub['type']) : COUNTABLE.has(pub.type) ? pub.type : 'journal'
    pub.type = type
    pub.typeUncertain = false
    pub.typeReason = `ผู้ดูแลยืนยันให้นับ${check ? ` (AI พบว่าเป็น${FOUND_TYPE_TH[check.foundType]})` : ''}`
    if (pub.year === null && check?.year) pub.year = check.year
    if (type === 'journal' && check?.foundType === 'journal' && check.venue) pub.venue = check.venue // for the Scopus/TCI tag
    if (type === 'proceeding' || type === 'poster')
      pub.conference = { entry, key, verdict: 'count', reason: 'ผู้ดูแลยืนยันให้นับผลงานนี้', by: 'admin' }
    else delete pub.conference
  } else if (decision === 'no_count') {
    pub.type = 'exclude'
    pub.typeUncertain = false
    pub.typeReason = `ผู้ดูแลตัดสินไม่นับ${entry?.decisionNote ? ` — ${entry.decisionNote}` : ''}`
    delete pub.conference
  } else {
    pub.typeReason = `${pub.typeReason} — ${check ? 'AI ตรวจแล้ว ' : ''}รอผู้ดูแลตัดสิน`
  }
}

/** Title for spotting the same work under another spelling: no tone or vowel marks (Scholar drops
 *  some in Thai titles) and no leading "Research Article" that Scholar copies from the PDF. */
const looseTitle = (titleNorm: string) => titleNorm.replace(/\p{M}/gu, '').replace(/^researcharticle/, '')

interface TitleKey {
  loose: string
  grams: Set<string>
  numbers: Set<string>
}
function titleKey(p: Pick<Pub, 'title' | 'titleNorm'>): TitleKey {
  const loose = looseTitle(p.titleNorm)
  const grams = new Set<string>()
  for (let i = 0; i + 4 <= loose.length; i++) grams.add(loose.slice(i, i + 4))
  return { loose, grams, numbers: new Set(p.title.match(/\d+/g) ?? []) }
}
const within = (a: Set<string>, b: Set<string>) => [...a].every((x) => b.has(x))

/** Whether two titles name the same work. 'same': nearly all of the shorter title's 4-letter pieces
 *  are in the other and the numbers agree ("2017 to 2018" is not "2019 - 2020"). 'maybe': much
 *  alike, or the same opening; a paper published under a revised title looks like this, and so do two
 *  papers of one series, so an admin decides. */
export function titleMatch(a: TitleKey, b: TitleKey): 'same' | 'maybe' | null {
  if (a.loose === b.loose) return 'same'
  if (a.loose.length < 25 || b.loose.length < 25) return null
  const [small, big] = a.grams.size <= b.grams.size ? [a.grams, b.grams] : [b.grams, a.grams]
  let n = 0
  for (const g of small) if (big.has(g)) n++
  const share = n / small.size
  if (share >= 0.9 && (within(a.numbers, b.numbers) || within(b.numbers, a.numbers))) return 'same'
  return share >= 0.7 || a.loose.slice(0, 40) === b.loose.slice(0, 40) ? 'maybe' : null
}

/** Second pass over all works, after applyReview (classify.ts preparePubs):
 *  - a work under review that is another record of a work the same lecturer already has (Scholar
 *    keeps variant citations such as "PM2. 5" and "PM2.5", or a title with the journal pasted on)
 *    is a duplicate: not counted and taken out of the review;
 *  - one that only may be such a record, or that another lecturer already has, is left for the
 *    admin with that record shown, and never counts on its own;
 *  - otherwise, with no admin decision, an AI-found journal article (with a year, not on low
 *    confidence) in a journal listed in Scopus or TCI กลุ่ม 1–2 counts on its own (Tum, 2026-12-22).
 *    A row whose title is only the journal's name is not a work and is left for the admin. */
export function settleReviews(pubs: Pub[], idx?: TciIndex): void {
  const settled = pubs.filter((p) => !p.review && COUNTABLE.has(p.type)).map((q) => ({ q, k: titleKey(q) }))
  for (const p of pubs) {
    const r = p.review
    if (!r) continue
    const k = titleKey(p)
    const alike = settled.map(({ q, k: qk }) => ({ q, m: titleMatch(k, qk) })).filter((x) => x.m)
    const mine = alike.find((x) => x.m === 'same' && x.q.key === p.key)?.q
    if (mine) {
      delete p.review
      delete p.conference
      p.type = 'exclude'
      p.typeUncertain = false
      p.typeReason = `ซ้ำกับผลงานที่มีอยู่แล้ว: ${mine.title}`
      continue
    }
    if (alike.length) {
      // The lecturer's own record first, then the closest match.
      const rank = (x: (typeof alike)[number]) => (x.q.key === p.key ? 0 : 2) + (x.m === 'same' ? 0 : 1)
      const q = [...alike].sort((x, y) => rank(x) - rank(y))[0].q
      r.sameWork = { key: q.key, title: q.title, venue: q.venue, year: q.year }
      continue
    }
    const c = r.check
    const year = p.year ?? c?.year ?? null
    if (r.decision || !idx || !c || c.foundType !== 'journal' || year === null || c.confidence === 'low') continue
    if (normName(p.title) === normName(venueName(c.venue)) || normName(p.title) === normName(c.venue.split(/\s[(（,]/)[0])) continue
    const auto = listedJournal(c.venue, year, idx)
    if (!auto) continue
    r.auto = auto
    p.type = 'journal'
    p.typeUncertain = false
    p.typeReason = `นับอัตโนมัติ: AI พบเป็นบทความใน ${c.venue} ซึ่งอยู่ใน ${auto}`
    p.year = year
    p.venue = c.venue
    delete p.conference
    settled.push({ q: p, k }) // a second record of this work must not count again
  }
}

/** The year a review item is filed under: the work's own, else the one the AI found. */
export const reviewYear = (pub: Pub): number | null => pub.year ?? pub.review?.check?.year ?? null

/** The AI check queue (scripts/screen-works.ts): unsettled works not checked or decided yet, one
 *  entry per work (co-authors share it), newest first. A work with a year before the evaluation
 *  window is left out; one with no year is checked, since the year is part of what the check finds. */
export function reviewQueue(pubs: Pub[], checked: Set<string>, minYear: number): { key: string; pubs: Pub[] }[] {
  const groups = new Map<string, Pub[]>()
  for (const p of pubs) {
    const r = p.review
    if (!r || r.decision || checked.has(r.key)) continue
    if (p.year !== null && p.year < minYear) continue
    groups.set(r.key, [...(groups.get(r.key) ?? []), p])
  }
  return [...groups].map(([key, ps]) => ({ key, pubs: ps })).sort((a, b) => (b.pubs[0].year ?? 0) - (a.pubs[0].year ?? 0))
}
