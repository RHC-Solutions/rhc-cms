'use client';

// Ctrl+K search over the whole admin. Two sources, shown together:
//  - admin pages and settings (ADMIN_SEARCH_INDEX, matched instantly here);
//  - the data behind them (pages and posts with full text, form submissions,
//    leads, security checks, jobs, applications, media, integrations, users)
//    from GET /api/admin/search on the host. If the host has no such route the
//    box still searches the admin pages.
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { FaSearch, FaTimes, FaSpinner, FaExternalLinkAlt } from 'react-icons/fa';
import { useSession } from 'next-auth/react';
import { searchAdmin } from '@adminpanel/lib/admin-search';

interface Hit { type: string; title: string; subtitle?: string; snippet?: string; href: string; external?: boolean }

export default function AdminSearch() {
  const router = useRouter();
  const { data: session } = useSession();
  const role = (session?.user as any)?.role as string | undefined;
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [shortcut, setShortcut] = useState('Ctrl K');
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setShortcut('⌘K');
  }, []);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => { setIsOpen(false); setQuery(''); setRemote([]); }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
        setQuery('');
        setSelectedIndex(0);
      }
      if (e.key === 'Escape' && isOpen) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, close]);

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);

  // Admin pages: instant, filtered by role.
  const pages: Hit[] = useMemo(
    () => (query.trim() ? searchAdmin(query, role).map((i) => ({ type: 'Admin page', title: i.section ? `${i.section} › ${i.title}` : i.title, subtitle: i.description, href: i.href })) : []),
    [query, role],
  );

  // Data: debounced server search; stale answers are dropped.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setRemote([]); setLoading(false); return; }
    const ctl = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/search?q=${encodeURIComponent(q)}`, { credentials: 'include', cache: 'no-store', signal: ctl.signal });
        const j = res.ok ? await res.json() : { hits: [] };
        setRemote(Array.isArray(j.hits) ? j.hits : []);
      } catch {
        if (!ctl.signal.aborted) setRemote([]);
      } finally {
        if (!ctl.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [query]);

  const results = useMemo(() => [...pages, ...remote], [pages, remote]);
  useEffect(() => setSelectedIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${selectedIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const open = useCallback((h: Hit) => {
    if (h.external) window.open(h.href, '_blank', 'noopener');
    else if (h.href.includes('?')) window.location.assign(h.href); // e.g. /admin/pages?edit=… must re-run the page's deep link
    else router.push(h.href);
    close();
  }, [router, close]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex((i) => (i + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex((i) => (i - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); open(results[selectedIndex]); }
  };

  // Group headings in result order.
  let lastType = '';

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={`Search admin (${shortcut})`}
        className="hidden sm:flex items-center gap-2 h-9 pl-3 pr-2 rounded-lg border border-dark-border bg-dark-card text-sm text-text-muted hover:text-text-primary hover:border-[var(--adm-border-ctl)] transition-colors"
      >
        <FaSearch className="text-xs" aria-hidden="true" />
        <span className="hidden md:inline pr-6">Search…</span>
        <kbd className="hidden md:inline text-xs px-1.5 py-0.5 rounded border border-dark-border text-text-muted font-sans">{shortcut}</kbd>
      </button>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label="Search admin"
        className="sm:hidden grid place-items-center w-9 h-9 rounded-lg text-text-secondary hover:text-text-primary hover:bg-dark-lighter transition-colors"
      >
        <FaSearch aria-hidden="true" />
      </button>

      {isOpen && (
        <>
          <div onClick={close} className="fixed inset-0 bg-black/50 z-40" aria-hidden="true" />
          <div role="dialog" aria-modal="true" aria-label="Search admin" className="fixed top-16 left-1/2 -translate-x-1/2 w-full max-w-2xl z-50 px-4">
            <div className="bg-dark-card border border-dark-border rounded-xl shadow-2xl overflow-hidden">
              <div className="flex items-center border-b border-dark-border px-4 py-3">
                {loading ? <FaSpinner className="text-text-muted mr-3 animate-spin" aria-hidden="true" /> : <FaSearch className="text-text-muted mr-3" aria-hidden="true" />}
                <input
                  aria-label="Search everything in admin"
                  ref={inputRef}
                  type="text"
                  placeholder="Search pages, posts, leads, emails, security checks, jobs, media, settings…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onKeyDown}
                  className="flex-1 bg-transparent text-text-primary outline-none placeholder-text-muted"
                />
                <button onClick={close} aria-label="Close search" className="grid place-items-center w-7 h-7 rounded-md text-text-muted hover:text-text-primary hover:bg-dark-lighter">
                  <FaTimes aria-hidden="true" />
                </button>
              </div>

              <div ref={listRef} className="max-h-[60vh] overflow-y-auto" role="listbox" aria-label="Results">
                {results.length > 0 ? (
                  results.map((h, i) => {
                    const head = h.type !== lastType ? h.type : '';
                    lastType = h.type;
                    return (
                      <div key={`${h.type}-${h.href}-${i}`}>
                        {head && <div className="px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">{head}</div>}
                        <button
                          type="button"
                          data-i={i}
                          role="option"
                          aria-selected={selectedIndex === i}
                          onClick={() => open(h)}
                          onMouseEnter={() => setSelectedIndex(i)}
                          className={`w-full text-left px-4 py-2.5 border-l-2 transition-colors ${selectedIndex === i ? 'bg-cyber-green/15 border-cyber-green' : 'border-transparent hover:bg-dark-lighter'}`}
                        >
                          <p className="font-medium text-text-primary flex items-center gap-2 min-w-0">
                            <span className="truncate">{h.title}</span>
                            {h.external && <FaExternalLinkAlt className="text-[10px] text-text-muted shrink-0" aria-hidden="true" />}
                          </p>
                          {h.subtitle && <p className="text-sm text-text-muted truncate">{h.subtitle}</p>}
                          {h.snippet && <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">{h.snippet}</p>}
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <div className="px-4 py-8 text-center text-text-muted">
                    {query.trim() ? (loading ? 'Searching…' : `No results for "${query}"`) : 'Type to search everything in the admin: pages and posts (full text), form entries, leads, security checks, jobs, applications, media, integrations and users.'}
                  </div>
                )}
              </div>

              {results.length > 0 && (
                <div className="border-t border-dark-border bg-dark-lighter px-4 py-2 text-xs text-text-muted flex items-center justify-between">
                  <span>
                    <kbd className="px-2 py-1 rounded bg-dark-border mr-2">↑↓</kbd>Navigate
                    <kbd className="px-2 py-1 rounded bg-dark-border ml-2 mr-2">Enter</kbd>Open
                    <kbd className="px-2 py-1 rounded bg-dark-border ml-2 mr-2">Esc</kbd>Close
                  </span>
                  <span>{results.length} result{results.length === 1 ? '' : 's'}</span>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
