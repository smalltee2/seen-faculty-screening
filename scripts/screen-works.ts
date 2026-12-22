// AI check of works the classifier could not settle (Tum, 2026-12-22, option A; src/workReview.ts):
// an unrecognised venue, a type the rules only guess, no venue, or no year. For each such work
// Claude Code (headless `claude -p` with web search, structured JSON output) finds what the work is,
// where and when it was published and, for a conference paper, who organised the conference. The
// answers go to data/work_checks.csv; the work stays uncounted until a level-2 admin presses นับ or
// ไม่นับ in "งานรอดำเนินการ".
//
//   npx tsx scripts/screen-works.ts            # check every new work
//   npx tsx scripts/screen-works.ts --list     # only print the queue
//   npx tsx scripts/screen-works.ts --limit 3  # at most 3 lookups this run
//   npx tsx scripts/screen-works.ts --model sonnet
//
// Needs `claude` on PATH and a signed-in session (`claude login`). Run after
// scripts/build-data.mjs so src/generated/data.json is current.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCsv } from './csv.mjs'
import { preparePubs } from '../src/classify'
import type { DataBundle, Pub, WorkCheck } from '../src/types'
import { reviewQueue as queue } from '../src/workReview'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REGISTER = join(ROOT, 'data/work_checks.csv')
const COLS = ['key', 'title', 'found_type', 'venue', 'year', 'organiser', 'association', 'association_role', 'field', 'related_field', 'confidence', 'evidence_url', 'note', 'checked_at', 'checked_by'] as const

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const LIST_ONLY = args.includes('--list')
const LIMIT = Number.isFinite(Number(flag('--limit'))) && Number(flag('--limit')) > 0 ? Number(flag('--limit')) : Infinity
const MODEL = flag('--model') ?? 'sonnet'

const FOUND = ['journal', 'proceeding', 'poster', 'thesis', 'book', 'report', 'other', 'not_found'] as const
const SCHEMA = {
  type: 'object',
  properties: {
    found_type: { type: 'string', enum: FOUND },
    venue: { type: 'string' },
    year: { type: 'string' },
    organiser: { type: 'string' },
    association: { type: 'string' },
    association_role: { type: 'string', enum: ['organiser', 'co_organiser', 'none', 'unknown'] },
    field: { type: 'string' },
    related_field: { type: 'string', enum: ['yes', 'no', 'unknown'] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    evidence_url: { type: 'string' },
    note: { type: 'string' },
  },
  required: ['found_type', 'venue', 'year', 'organiser', 'association', 'association_role', 'field', 'related_field', 'confidence', 'evidence_url', 'note'],
  additionalProperties: false,
}
type Answer = {
  found_type: WorkCheck['foundType']
  venue: string
  year: string
  organiser: string
  association: string
  association_role: WorkCheck['associationRole']
  field: string
  related_field: WorkCheck['relatedField']
  confidence: WorkCheck['confidence']
  evidence_url: string
  note: string
}

function readRegister(): WorkCheck[] {
  if (!existsSync(REGISTER)) return []
  const rows = parseCsv(readFileSync(REGISTER, 'utf8'))
  if (!rows.length) return []
  const header = rows[0].map((h) => h.trim())
  return rows.slice(1).map((r) => {
    const c: Record<string, string> = {}
    header.forEach((h, i) => (c[h] = (r[i] ?? '').trim()))
    return {
      key: c.key, title: c.title, foundType: c.found_type as WorkCheck['foundType'], venue: c.venue, year: c.year ? Number(c.year) : null,
      organiser: c.organiser, association: c.association, associationRole: c.association_role as WorkCheck['associationRole'], field: c.field,
      relatedField: c.related_field as WorkCheck['relatedField'], confidence: c.confidence as WorkCheck['confidence'], evidenceUrl: c.evidence_url,
      note: c.note, checkedAt: c.checked_at, checkedBy: c.checked_by,
    }
  })
}

const csvField = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
function writeRegister(entries: WorkCheck[]): void {
  const toRow = (e: WorkCheck) => [e.key, e.title, e.foundType, e.venue, e.year === null ? '' : String(e.year), e.organiser, e.association, e.associationRole, e.field, e.relatedField, e.confidence, e.evidenceUrl, e.note, e.checkedAt, e.checkedBy]
  const lines = [COLS.join(','), ...[...entries].sort((a, b) => a.key.localeCompare(b.key)).map((e) => toRow(e).map(csvField).join(','))]
  writeFileSync(REGISTER, lines.join('\n') + '\n')
}

function prompt(pubs: Pub[]): string {
  const p = pubs[0]
  const people = [...new Set(pubs.map((x) => x.key))].join('; ')
  return `You are checking one publication for a Thai university's lecturer-qualification screening (เกณฑ์มาตรฐานหลักสูตร พ.ศ. 2565).
The record comes from Google Scholar and the screening rules could not tell what it is.
Title: "${p.title}"
Scholar venue: "${p.venue || '(none)'}"
Scholar year: ${p.year ?? '(none)'}
Authors as listed: ${p.allAuthors || p.authors || '(none)'}
Lecturer(s): ${people}, University of Phayao, Thailand
${p.doi ? `DOI: ${p.doi}\n` : ''}Thai titles on Google Scholar often have spaces between syllables; search without them as well.

Search the web (publisher, journal or ThaiJO page, conference proceedings, university repository) and report, as structured JSON only:
- found_type: "journal" (an article in a journal), "proceeding" (a full paper in conference proceedings), "poster" (a poster or abstract-only conference item), "thesis" (a thesis or dissertation), "book" (a book or book chapter), "report" (a research or project report), "other", or "not_found" when no reliable record of this work exists
- venue: the journal or conference name as published ("" if not found)
- year: the year of publication, four digits Common Era (convert a Buddhist Era year by subtracting 543), or "" if not found
- organiser, association, association_role, field, related_field: only for a proceeding or poster, about the conference. organiser = who organises it; association = the academic or professional association (สมาคมวิชาการ/วิชาชีพ) that organises or co-organises it, or ""; association_role = "organiser", "co_organiser", "none" (no association involved), or "unknown"; field = its subject field in a few words; related_field = "yes" if it is held for, or its main field is, environment or energy, "no" if the main field is something else, "unknown" if unclear. For any other type give "", "", "unknown", "", "unknown"
- confidence: "high" only when the publisher, journal, conference or repository page itself shows the work; "medium" when a reliable secondary source does; "low" otherwise
- evidence_url: the single page you relied on most ("" if none)
- note: one sentence of context (e.g. the volume and pages, or why it could not be found)
Do not guess. If nothing reliable is found, say so with found_type "not_found" and confidence "low".`
}

function ask(pubs: Pub[]): Answer {
  const out = execFileSync(
    'claude',
    ['-p', '--model', MODEL, '--allowedTools', 'WebSearch,WebFetch', '--max-turns', '15', '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA), prompt(pubs)],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 10 * 60 * 1000 },
  )
  const res = JSON.parse(out) as { is_error?: boolean; result?: string; structured_output?: Answer }
  if (res.is_error) throw new Error(`claude: ${res.result}`)
  if (!res.structured_output) throw new Error(`claude returned no structured output: ${String(res.result).slice(0, 200)}`)
  const a = res.structured_output
  // build-data stops on a value outside these lists; an answer that slipped past the schema must not be written.
  for (const [field, allowed] of [['found_type', FOUND], ['association_role', SCHEMA.properties.association_role.enum], ['related_field', SCHEMA.properties.related_field.enum], ['confidence', SCHEMA.properties.confidence.enum]] as const) {
    if (!(allowed as readonly string[]).includes(a[field])) throw new Error(`claude answered ${field} "${a[field]}"`)
  }
  const y = a.year.trim()
  if (y && !(/^\d{4}$/.test(y) && Number(y) >= 1900 && Number(y) <= 2100)) throw new Error(`claude answered year "${a.year}"`)
  return a
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(ROOT, 'src/generated/data.json'), 'utf8')) as DataBundle
  const own = data.publications.filter((p) => data.faculty.some((f) => f.nameEn === p.key))
  const register = readRegister()
  // The register is passed so works an admin already decided are left out of the queue.
  const pubs = preparePubs(own, data.overrides, data.conferences ?? [], data.crossref ?? [], register)
  // The year in Thailand (UTC+7), like the site's evaluation year.
  const minYear = new Date(Date.now() + 7 * 3600000).getUTCFullYear() - 5
  const todo = queue(pubs, new Set(register.map((e) => e.key)), minYear)
  console.log(`[screen-works] ${register.length} checked, ${todo.length} work(s) to check`)
  for (const t of todo) console.log(`  ${t.pubs[0].year ?? 'n.d.'}  ${t.pubs[0].title.slice(0, 80)}  (${[...new Set(t.pubs.map((p) => p.key))].join(', ')})`)
  if (LIST_ONLY || !todo.length) return

  let n = 0
  let failed = 0
  let failedInARow = 0
  for (const t of todo) {
    if (n >= LIMIT) break
    if (failedInARow >= 3) {
      console.log('[screen-works] three lookups failed in a row; stopping this run')
      break
    }
    n++
    process.stdout.write(`[screen-works] ${n}/${Math.min(LIMIT, todo.length)} ${t.pubs[0].title.slice(0, 70)} … `)
    try {
      const a = ask(t.pubs)
      register.push({
        key: t.key, title: t.pubs[0].title, foundType: a.found_type, venue: a.venue.trim(), year: a.year.trim() ? Number(a.year.trim()) : null,
        organiser: a.organiser, association: a.association, associationRole: a.association_role, field: a.field, relatedField: a.related_field,
        confidence: a.confidence, evidenceUrl: a.evidence_url, note: a.note, checkedAt: new Date().toISOString(), checkedBy: `claude-code (${MODEL})`,
      })
      writeRegister(register) // save after each answer so an interrupted run keeps its work
      console.log(`${a.found_type} / ${a.year || 'n.d.'} / ${a.confidence}${a.venue ? ` — ${a.venue.slice(0, 60)}` : ''}`)
      failedInARow = 0
    } catch (e) {
      failed++
      failedInARow++
      console.log(`FAILED: ${(e as Error).message.split('\n')[0]}`)
    }
  }
  if (failed) {
    console.log(`[screen-works] ${failed} of ${n} lookup(s) failed`)
    process.exitCode = 1
  }
}

main().catch((e) => {
  console.error(`[screen-works] ${(e as Error).message}`)
  process.exit(1)
})
