import { useEffect, useMemo, useState } from 'react';
import { getListArtistsQueryKey, getSearchCatalogQueryKey, useListArtists, useSearchCatalog, type Track } from '@workspace/api-client-react';
import { Search } from 'lucide-react';
import type { DeckId, MixerEngine } from '@/lib/mixer/engine';
import { isMixable } from '@/lib/mixer/mixable';

function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

function Cover({ track }: { track: Track }) {
  const [failed, setFailed] = useState(false);
  if (track.coverUrl && !failed) return <img src={track.coverUrl} alt="" loading="lazy" onError={() => setFailed(true)} className="h-10 w-10 shrink-0 border-2 border-foreground object-cover" />;
  return <div className="h-10 w-10 shrink-0 border-2 border-foreground" style={{ background: track.color }} />;
}

export function TrackBrowser({ engine, loaded }: { engine: MixerEngine; loaded: Record<DeckId, string | null> }) {
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim());
  const searchParams = { q, limit: 12 };
  const search = useSearchCatalog(searchParams, { query: { queryKey: getSearchCatalogQueryKey(searchParams), enabled: q.length > 0 } });
  const artistParams = { limit: 50 };
  const artists = useListArtists(artistParams, { query: { queryKey: getListArtistsQueryKey(artistParams), enabled: q.length === 0 } });

  const tracks = useMemo<Track[]>(() => {
    if (q) return search.data?.tracks ?? [];
    return (artists.data ?? []).map(a => a.topTrack).filter((t): t is Track => Boolean(t) && isMixable(t));
  }, [q, search.data, artists.data]);

  const loading = q ? search.isLoading : artists.isLoading;
  return (
    <section className="ink-border bg-card p-4 md:p-6" aria-label="Track browser" data-testid="track-browser">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="zine-label">Crate</p>
          <h2 className="display mt-1 text-3xl">Pick your tracks</h2>
        </div>
        <label className="flex w-full items-center gap-2 border-2 border-foreground bg-background px-3 py-2 sm:max-w-sm">
          <Search size={16} aria-hidden />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search songs or artists" className="min-w-0 flex-1 bg-transparent text-sm outline-none" aria-label="Search tracks" data-testid="input-mixer-search" />
        </label>
      </div>
      <p className="zine-label mb-3 text-muted-foreground">Only 30-second preview clips can be mixed. Tracks without one are greyed out.</p>
      {loading && <p className="zine-label py-6 text-center">Digging through the crate...</p>}
      {!loading && tracks.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{q ? 'No songs matched that search.' : 'No mixable tracks yet.'}</p>}
      <ul className="grid gap-2 md:grid-cols-2">
        {tracks.map(t => {
          const ok = isMixable(t);
          return (
            <li key={t.id} className={`flex items-center gap-3 border-2 border-foreground bg-background p-2 ${ok ? '' : 'opacity-50'}`} data-testid={`row-mixer-track-${t.id}`}>
              <Cover track={t} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{t.title}</p>
                <p className="truncate text-xs text-muted-foreground">{t.artistName} / {t.genre}</p>
              </div>
              {(['A', 'B'] as const).map(id => (
                <button
                  key={id}
                  disabled={!ok}
                  onClick={() => void engine.load(id, t)}
                  title={ok ? `Load on deck ${id}` : 'No mixable preview for this track'}
                  aria-label={`Load ${t.title} on deck ${id}`}
                  className="grid h-9 w-9 shrink-0 place-items-center border-2 border-foreground text-xs font-bold text-black hover:brightness-95 disabled:cursor-not-allowed"
                  style={{ background: id === 'A' ? '#c7ff23' : '#ff3b9d', outline: loaded[id] === t.id ? '3px solid currentColor' : undefined }}
                  data-testid={`button-load-${id}-${t.id}`}
                >{id}</button>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
