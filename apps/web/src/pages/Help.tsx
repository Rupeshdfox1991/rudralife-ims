// ============================================================================
// Help Center — full-page experience. Hub-and-spoke pattern (Stripe / Linear
// docs style):
//
//   • /help              — Hub landing. Brand-tinted hero with search +
//                          card-grid of section tiles + Contact CTA.
//   • /help/:sectionId   — Section detail. Sticky breadcrumb, two-column
//                          layout (left TOC + right article cards), per-
//                          article anchor links for shareable deep links.
//
// All content lives in src/components/helpContent.tsx. Pages just consume.
// ============================================================================

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Search, BookOpen, ChevronRight, Link as LinkIcon, MessageCircle } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { Card } from '@/components/ui'
import { ENTRIES, SECTION_META, countBySection, searchEntries, type HelpEntry } from '@/components/helpContent'

// First word of the user's display name — strips honorifics like "Dr." so
// the hero greets "Tanay" instead of "Dr.". Falls back to "there".
function firstName(full?: string): string {
  if (!full) return 'there'
  const parts = full.trim().split(/\s+/).filter((p) => !/^(dr\.?|mr\.?|mrs\.?|ms\.?|smt\.?|shri)$/i.test(p))
  return parts[0] ?? 'there'
}

// ----------------------------------------------------------------------------
// Hub — landing at /help
// ----------------------------------------------------------------------------
export default function HelpHub() {
  const { user } = useAuth()
  const [q, setQ] = useState('')
  const matches = useMemo(() => searchEntries(q), [q])
  const sectionsWithMatches = useMemo(() => {
    if (!q.trim()) return null
    const sids = new Set(matches.map((m) => m.section))
    return SECTION_META.filter((s) => sids.has(s.id))
  }, [q, matches])

  return (
    <div>
      {/* Hero — gradient brand background + big search. */}
      <div className="rounded-2xl bg-gradient-to-br from-brand-50 via-amber-50 to-rose-50 border border-brand-100 px-6 sm:px-10 py-10 mb-6 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/70 border border-brand-100 text-xs font-medium text-brand-700 mb-3">
          <BookOpen size={13} /> Help Center
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-ink-900 tracking-tight">How can we help, {firstName(user?.name)}?</h1>
        <p className="text-sm text-ink-600 mt-2 max-w-xl mx-auto">Walkthroughs, lifecycle concepts, FAQ, and contact — every answer in one place.</p>
        <div className="relative max-w-2xl mx-auto mt-5">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by topic, page, or keyword (e.g. cheque, walk-in, repack…)"
            className="w-full rounded-xl border border-ink-200 bg-white pl-11 pr-4 py-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-300 focus:border-brand-400"
          />
          {q.trim() && (
            <div className="mt-2 text-xs text-ink-500">
              <strong className="text-ink-700">{matches.length}</strong> article{matches.length === 1 ? '' : 's'} match "{q}"
              {matches.length === 0 && <span className="ml-2 text-rose-600">No results.</span>}
            </div>
          )}
        </div>
      </div>

      {/* Search results — flat list of matched articles with section breadcrumb. */}
      {q.trim() && matches.length > 0 && (
        <div className="mb-8">
          <div className="text-xs font-semibold uppercase tracking-widest text-ink-400 mb-2">Top matches</div>
          <Card className="divide-y divide-ink-100">
            {matches.slice(0, 10).map((m) => {
              const meta = SECTION_META.find((s) => s.id === m.section)!
              return (
                <Link key={m.id} to={`/help/${m.section}#${m.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-brand-50">
                  <span className={`grid place-items-center h-9 w-9 rounded-lg ${meta.tint} shrink-0`}>{meta.icon}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-ink-900">{m.title}</div>
                    <div className="text-[11px] text-ink-500 mt-0.5">{meta.label}</div>
                  </div>
                  <ArrowRight size={15} className="text-ink-400 mt-2 shrink-0" />
                </Link>
              )
            })}
          </Card>
        </div>
      )}

      {/* Section tile grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        {(sectionsWithMatches ?? SECTION_META).map((s) => {
          const count = countBySection(s.id)
          const preview = ENTRIES.filter((e) => e.section === s.id).slice(0, 3)
          return (
            <Link key={s.id} to={`/help/${s.id}`} className="group">
              <Card className="p-5 h-full hover:border-brand-400 hover:shadow-lift transition">
                <div className="flex items-start gap-3 mb-3">
                  <span className={`grid place-items-center h-11 w-11 rounded-xl ${s.tint} shrink-0`}>{s.icon}</span>
                  <div className="flex-1">
                    <div className="font-semibold text-ink-900 text-base">{s.label}</div>
                    <div className="text-[11px] text-ink-400 mt-0.5">{count} article{count === 1 ? '' : 's'}</div>
                  </div>
                </div>
                <div className="text-sm text-ink-600 leading-relaxed mb-3">{s.description}</div>
                <ul className="text-[12px] text-ink-500 space-y-0.5 mb-3">
                  {preview.map((a) => (
                    <li key={a.id} className="flex items-center gap-1.5"><ChevronRight size={11} className="text-ink-300 shrink-0" /> <span className="truncate">{a.title}</span></li>
                  ))}
                </ul>
                <div className="flex items-center gap-1 text-xs font-semibold text-brand-700 group-hover:underline">
                  Browse <ArrowRight size={12} />
                </div>
              </Card>
            </Link>
          )
        })}
      </div>

      {/* Contact CTA */}
      <Card className="p-6 bg-gradient-to-br from-ink-50 to-white border-ink-100">
        <div className="flex flex-wrap items-start gap-4">
          <span className="grid place-items-center h-12 w-12 rounded-xl bg-fuchsia-50 text-fuchsia-700"><MessageCircle size={20} /></span>
          <div className="flex-1 min-w-[220px]">
            <div className="font-semibold text-ink-900 text-base">Still stuck?</div>
            <div className="text-sm text-ink-600 mt-0.5">Reach the DFOX MEDIA team that built this for you. We respond within one business day.</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="mailto:sachin@dfoxmedia.com" className="btn-primary"><MessageCircle size={14} /> Email DFOX</a>
            <a href="tel:+918898002303" className="btn-ghost">+91 88980 02303</a>
          </div>
        </div>
      </Card>
    </div>
  )
}

// ----------------------------------------------------------------------------
// Section detail — /help/:sectionId
// ----------------------------------------------------------------------------
export function HelpSection() {
  const { sectionId = '' } = useParams<{ sectionId: string }>()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const meta = SECTION_META.find((s) => s.id === sectionId)
  const articles = useMemo(() => ENTRIES.filter((e) => e.section === sectionId), [sectionId])
  const visible = useMemo(() => {
    const query = q.trim().toLowerCase()
    if (!query) return articles
    const tokens = query.split(/\s+/)
    return articles.filter((e) => {
      const haystack = `${e.title.toLowerCase()} ${e.tags.join(' ').toLowerCase()}`
      return tokens.every((tok) => haystack.includes(tok))
    })
  }, [articles, q])

  // Smooth-scroll to the anchor (#articleId) on mount when the URL has one.
  // Plain location.hash doesn't account for the sticky header, so we offset.
  useEffect(() => {
    if (!window.location.hash) return
    const id = window.location.hash.slice(1)
    requestAnimationFrame(() => {
      const el = document.getElementById(id)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }, [sectionId])

  if (!meta) {
    return (
      <div>
        <Card className="p-8 text-center">
          <div className="text-sm text-ink-500 mb-3">That section doesn't exist.</div>
          <button onClick={() => navigate('/help')} className="btn-primary"><ArrowLeft size={14} /> Back to Help Center</button>
        </Card>
      </div>
    )
  }

  return (
    <div>
      {/* Breadcrumb + section header */}
      <div className="flex items-start gap-4 mb-6 flex-wrap">
        <span className={`grid place-items-center h-12 w-12 rounded-xl ${meta.tint} shrink-0`}>{meta.icon}</span>
        <div className="flex-1 min-w-[260px]">
          <div className="text-xs text-ink-500 mb-1">
            <Link to="/help" className="text-brand-700 hover:underline">Help Center</Link>
            <span className="mx-1.5 text-ink-300">›</span>
            <span>{meta.label}</span>
          </div>
          <h1 className="text-2xl font-bold text-ink-900 tracking-tight">{meta.label}</h1>
          <p className="text-sm text-ink-600 mt-1">{meta.description}</p>
        </div>
        <Link to="/help" className="btn-ghost text-sm"><ArrowLeft size={14} /> All sections</Link>
      </div>

      <div className="grid lg:grid-cols-4 gap-6">
        {/* Sticky TOC + section search (left) */}
        <aside className="lg:col-span-1 space-y-3 lg:sticky lg:top-20 self-start">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter this section…"
              className="input pl-9 text-sm"
            />
          </div>
          <Card className="p-2">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-ink-400 px-2 py-1.5">In this section</div>
            <nav className="space-y-0.5">
              {visible.map((a) => (
                <a key={a.id} href={`#${a.id}`} className="block rounded-lg px-2 py-1.5 text-sm text-ink-700 hover:bg-brand-50 hover:text-brand-700">
                  {a.title}
                </a>
              ))}
              {visible.length === 0 && (
                <div className="px-2 py-2 text-xs text-ink-400">No matches in this section.</div>
              )}
            </nav>
          </Card>
        </aside>

        {/* Article body (right) */}
        <main className="lg:col-span-3 space-y-4">
          {visible.length === 0 ? (
            <Card className="p-8 text-center text-sm text-ink-500">
              No articles match "{q}" in this section.
            </Card>
          ) : (
            visible.map((a) => <ArticleCard key={a.id} entry={a} />)
          )}

          {/* Inline contact card at the bottom — same CTA as on the hub. */}
          <Card className="p-5 bg-gradient-to-br from-ink-50 to-white border-ink-100">
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid place-items-center h-9 w-9 rounded-lg bg-fuchsia-50 text-fuchsia-700"><MessageCircle size={16} /></span>
              <div className="flex-1 min-w-[200px]">
                <div className="font-semibold text-ink-900 text-sm">Didn't find what you needed?</div>
                <div className="text-[12px] text-ink-500">Email <a className="text-brand-700 hover:underline" href="mailto:sachin@dfoxmedia.com">sachin@dfoxmedia.com</a> — we usually reply within a business day.</div>
              </div>
            </div>
          </Card>
        </main>
      </div>
    </div>
  )
}

function ArticleCard({ entry }: { entry: HelpEntry }) {
  const [copied, setCopied] = useState(false)
  const copyLink = () => {
    const url = `${window.location.origin}${window.location.pathname}#${entry.id}`
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  // Render a plain div (not Card) so we can set an id for the anchor + a generous
  // scroll-margin so the sticky header doesn't obscure the heading on jump.
  return (
    <div id={entry.id} className="card p-5 scroll-mt-24">
      <div className="flex items-start justify-between gap-3 mb-3">
        <h2 className="text-lg font-semibold text-ink-900 leading-snug">{entry.title}</h2>
        <button
          onClick={copyLink}
          className="text-xs text-ink-400 hover:text-brand-700 flex items-center gap-1 shrink-0"
          title="Copy link to this article"
        >
          {copied ? <span className="text-emerald-600">Copied ✓</span> : <><LinkIcon size={12} /> Copy link</>}
        </button>
      </div>
      <div className="prose-help text-sm text-ink-700 leading-relaxed">{entry.body}</div>
    </div>
  )
}
