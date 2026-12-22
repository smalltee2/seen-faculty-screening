// The task inbox of sfs_webapp.html (Tum, 2026-11-11, design A): conferences awaiting นับ/ไม่นับ,
// works the classifier could not settle (2026-12-22) and works lecturers added themselves awaiting
// approval, as one list.
import { conferenceGroups, undecidedGroups, type ConfGroup } from '../pending'
import { registerWindow } from '../pages/AdminPage'
import type { Submission } from '../submissions'
import type { Pub } from '../types'
import { reviewYear } from '../workReview'

export type InboxStatus = 'pending' | 'decided'

export type InboxItem =
  | { kind: 'conference'; id: string; title: string; status: InboxStatus; group: ConfGroup }
  | { kind: 'submission'; id: string; title: string; status: InboxStatus; sub: Submission }
  | { kind: 'work'; id: string; title: string; status: InboxStatus; pubs: Pub[] }

export const confId = (key: string) => `conf:${key}`
export const subId = (id: string) => `sub:${id}`
export const workId = (key: string) => key // already "work:<title>"

/** Works the classifier could not settle (src/workReview.ts), one item per work. Shown once the AI
 *  has checked them, or before that when their own year is in the window; a work the AI placed
 *  before the window is left out (it could not count anyway). */
export function workItems(pubs: Pub[], minYear: number): InboxItem[] {
  const groups = new Map<string, Pub[]>()
  for (const p of pubs) {
    const r = p.review
    if (!r) continue
    const y = reviewYear(p)
    if (r.check ? y !== null && y < minYear : y === null || y < minYear) continue
    groups.set(r.key, [...(groups.get(r.key) ?? []), p])
  }
  return [...groups].map(([key, ps]) => ({ kind: 'work' as const, id: workId(key), title: ps[0].title, status: ps[0].review?.decision || ps[0].review?.auto ? ('decided' as const) : ('pending' as const), pubs: ps }))
}

/** Conference groups in the register window plus self-added works (withdrawn ones left out). */
export function inboxItems(pubs: Pub[], pendingPubs: Pub[], submissions: Submission[]): InboxItem[] {
  const groups = conferenceGroups(pubs, pendingPubs, registerWindow(pubs).minYear)
  const waiting = new Set(undecidedGroups(groups))
  const conf: InboxItem[] = groups.map((g) => ({
    kind: 'conference',
    id: confId(g.match.key),
    title: g.match.entry?.conferenceName || g.pubs[0]?.venue || g.match.key,
    status: waiting.has(g) ? 'pending' : 'decided',
    group: g,
  }))
  const subs: InboxItem[] = submissions
    .filter((s) => s.status !== 'withdrawn')
    .map((s) => ({ kind: 'submission', id: subId(s.id), title: s.title, status: s.status === 'pending' ? 'pending' : 'decided', sub: s }))
  const works = workItems(pubs, registerWindow(pubs).minYear)
  // Waiting items first, then by kind (conferences, unsettled works, self-added works), then by title.
  const order = { conference: 0, work: 1, submission: 2 }
  const rank = (i: InboxItem) => (i.status === 'pending' ? 0 : 3) + order[i.kind]
  return [...conf, ...works, ...subs].sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, 'th'))
}
