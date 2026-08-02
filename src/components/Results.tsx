import { useCallback, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Analysis, Connection } from '../lib/parse/schema'
import { filterConnections, sortConnections, type SortMode } from '../lib/analyze'
import { copyText, downloadText, formatAge, toCsv, toPlainList } from '../lib/export'

/**
 * Results, built to read like Instagram's own follower list: avatar, handle in
 * semibold, muted second line, action on the right. The list is virtualized
 * because a large account puts tens of thousands of rows on this screen.
 */

type TabId = 'notFollowingBack' | 'youDontFollowBack' | 'mutuals' | 'pendingRequests'

const TABS: ReadonlyArray<{ id: TabId; label: string; empty: string }> = [
  { id: 'notFollowingBack', label: 'Not following back', empty: 'Everyone follows you back.' },
  { id: 'youDontFollowBack', label: 'Fans', empty: 'You follow everyone who follows you.' },
  { id: 'mutuals', label: 'Mutuals', empty: 'No mutual follows.' },
  { id: 'pendingRequests', label: 'Requested', empty: 'No requests waiting.' },
]

const ROW_HEIGHT = 62

/**
 * Instagram shows a photo here. We have no photos and the CSP blocks loading
 * any, so derive a stable colour from the handle instead. Same handle always
 * gets the same circle, which makes a long list easier to scan.
 */
function hueFor(key: string): number {
  let hash = 0
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) % 360
  return hash
}

function Avatar({ username }: { username: string }) {
  const hue = hueFor(username.toLowerCase())
  return (
    <span
      aria-hidden="true"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold text-white/90"
      style={{
        background: `linear-gradient(135deg, hsl(${hue} 62% 42%), hsl(${(hue + 45) % 360} 68% 32%))`,
      }}
    >
      {username.slice(0, 1).toUpperCase()}
    </span>
  )
}

function Row({ connection }: { connection: Connection }) {
  return (
    <div className="flex h-full items-center gap-3 px-1">
      <Avatar username={connection.username} />
      <div className="min-w-0 flex-1">
        <a
          href={connection.href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="block truncate font-semibold hover:underline"
        >
          {connection.username}
        </a>
        <p className="truncate text-muted">{formatAge(connection.timestamp)}</p>
      </div>
      <a
        href={connection.href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="shrink-0 rounded-(--radius-ig) bg-raised px-4 py-1.5 font-semibold transition-colors hover:bg-line"
      >
        View
      </a>
    </div>
  )
}

export function Results({ analysis, onReset }: { analysis: Analysis; onReset: () => void }) {
  const [tab, setTab] = useState<TabId>('notFollowingBack')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortMode>('oldest')
  const [copied, setCopied] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Whether the tab strip is scrolled fully right. The fade itself lives in CSS
  // behind a media query; this only reports scroll position, so there is no
  // measurement to fall out of date.
  const [tabsAtEnd, setTabsAtEnd] = useState(false)
  const handleTabScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget
    setTabsAtEnd(el.scrollWidth - el.clientWidth - el.scrollLeft <= 4)
  }, [])

  const active = TABS.find((t) => t.id === tab) ?? TABS[0]!

  const rows = useMemo(
    () => sortConnections(filterConnections(analysis[tab], query), sort),
    [analysis, tab, query, sort],
  )

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  })

  async function handleCopy() {
    if (await copyText(toPlainList(rows))) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <section>
      {/* Counts, laid out like the stat row on an Instagram profile. */}
      <div className="flex items-center gap-8 pb-6">
        <span>
          <strong className="font-semibold">{analysis.counts.following.toLocaleString()}</strong>{' '}
          <span className="text-muted">following</span>
        </span>
        <span>
          <strong className="font-semibold">{analysis.counts.followers.toLocaleString()}</strong>{' '}
          <span className="text-muted">followers</span>
        </span>
        <button
          type="button"
          onClick={onReset}
          className="ml-auto text-brand font-semibold hover:text-fg"
        >
          Start over
        </button>
      </div>

      <div
        onScroll={handleTabScroll}
        data-at-end={tabsAtEnd}
        role="tablist"
        aria-label="Result categories"
        className="tab-strip no-scrollbar flex gap-6 overflow-x-auto border-t border-line sm:gap-10"
      >
        {TABS.map((t) => {
          const selected = tab === t.id
          return (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={selected}
              aria-controls="result-panel"
              onClick={() => setTab(t.id)}
              className={[
                'ig-tab-label relative shrink-0 py-4 whitespace-nowrap transition-colors',
                selected ? 'ig-tab-on text-fg' : 'text-muted hover:text-fg',
              ].join(' ')}
            >
              <span className="tabular-nums">{analysis.counts[t.id].toLocaleString()}</span>{' '}
              {t.label}
            </button>
          )
        })}
      </div>

      <div id="result-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <div className="flex flex-wrap items-center gap-2 py-4">
          <label className="min-w-40 flex-1">
            <span className="sr-only">Search this list by username</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              className="w-full rounded-(--radius-ig) bg-surface px-3 py-2 placeholder:text-muted"
            />
          </label>

          <label>
            <span className="sr-only">Sort order</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              className="rounded-(--radius-ig) bg-surface px-3 py-2 text-muted"
            >
              <option value="oldest">Oldest first</option>
              <option value="newest">Newest first</option>
              <option value="username">A to Z</option>
            </select>
          </label>

          <button
            type="button"
            onClick={handleCopy}
            disabled={rows.length === 0}
            className="rounded-(--radius-ig) px-3 py-2 font-semibold text-brand disabled:opacity-40"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={() => downloadText(`${tab}.csv`, toCsv(rows), 'text/csv')}
            disabled={rows.length === 0}
            className="rounded-(--radius-ig) px-3 py-2 font-semibold text-brand disabled:opacity-40"
          >
            CSV
          </button>
        </div>

        {rows.length === 0 ? (
          <p className="border-t border-line py-16 text-center text-muted">
            {query ? `No results for "${query}"` : active.empty}
          </p>
        ) : (
          <div ref={scrollRef} className="max-h-[60vh] overflow-y-auto border-t border-line pt-2">
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((item) => (
                <div
                  key={item.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: item.size,
                    transform: `translateY(${item.start}px)`,
                  }}
                >
                  <Row connection={rows[item.index]!} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
