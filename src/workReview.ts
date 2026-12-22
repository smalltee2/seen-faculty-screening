// Works the classifier cannot settle go to an AI check and then to an admin (Tum, 2026-12-22,
// option A): an unrecognised venue, a type the rules only guess, no venue, or no year. Until an
// admin presses นับ or ไม่นับ such a work is shown but not counted. Journals in Scopus/TCI and
// proceedings of decided conferences still count on their own; uncertain proceedings and posters
// keep going through the conference register instead (src/conferences.ts).
//
// The AI result is data/work_checks.csv (scripts/screen-works.ts). The admin decision is stored
// with the conference decisions (backend confDecide/confList) under the key `work:<title>`, so it
// reaches the site at once and the hourly job writes it into data/conferences.csv.
import type { ConferenceEntry, Pub, WorkCheck } from './types'

export interface WorkReview {
  key: string
  check: WorkCheck | null
  decision: 'count' | 'no_count' | ''
  decidedBy: string
  decidedAt: string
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

/** Attaches the review to an unsettled work and applies the admin decision. Called by preparePubs
 *  after overrides. `entry` is the register row under the work key (decisions applied). */
export function applyReview(pub: Pub, check: WorkCheck | null, entry: ConferenceEntry | null): void {
  const key = workKey(pub.titleNorm)
  const decision = entry?.decision ?? ''
  pub.review = { key, check, decision, decidedBy: entry?.decidedBy ?? '', decidedAt: entry?.decidedAt ?? '' }
  if (decision === 'count') {
    // The type the AI found, else the rules' own guess when it is countable; a work no one could
    // place counts as a journal article only because an admin said it counts.
    const type = pub.override?.type && COUNTABLE.has(pub.override.type) ? pub.override.type : check && COUNTABLE.has(check.foundType) ? (check.foundType as Pub['type']) : COUNTABLE.has(pub.type) ? pub.type : 'journal'
    pub.type = type
    pub.typeUncertain = false
    pub.typeReason = `ผู้ดูแลยืนยันให้นับ${check ? ` (AI พบว่าเป็น${FOUND_TYPE_TH[check.foundType]})` : ''}`
    if (pub.year === null && check?.year) pub.year = check.year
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
