import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, Search } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { timeAgo } from '../lib/format';
import { useRooms } from '../lib/rooms';
import { navigate } from '../lib/router';
import { useSession } from '../state/session';
import type { WorldLiveResponse, WorldMatchItem } from '../types';
import { Empty, Segmented } from '../ui/kit';
import { RoomGrid } from './Home';

const WorldRow: React.FC<{ m: WorldMatchItem; admin: boolean }> = ({ m, admin }) => {
  const { toast } = useSession();
  const [busy, setBusy] = useState(false);
  const follow = async () => {
    setBusy(true);
    try { const r = await api.follow(m.follow!.provider, m.follow!.provider_match_id); navigate(`/m/${r.match_id}`); } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not follow it'); } finally { setBusy(false); }
  };
  return (
    <li>
      <article className="match-card flex h-full flex-col p-4">
        <div className="flex items-center justify-between gap-2 pb-3">
          <span className="lbl truncate text-xs font-medium">{[m.series, m.match_type].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ')}</span>
          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.76rem] font-semibold ${m.is_live ? 'bg-leather-wash text-leather' : 'bg-raised text-soft'}`}>
            {m.is_live && <span className="live-dot" />}
            {m.is_live ? 'Live' : m.is_completed ? 'Final' : m.is_upcoming ? 'Upcoming' : 'Scheduled'}
          </span>
        </div>
        <div className="space-y-2">
          {[m.team_a, m.team_b].map((t) => (
            <div key={t.name} className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2"><i className="size-2.5 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden /><span className="truncate text-sm font-semibold">{t.name}</span></span>
              <span className="num text-base">{t.score || '–'}</span>
            </div>
          ))}
        </div>
        <p className="text-soft mt-3 text-sm">{m.status}</p>
        {m.venue && <p className="lbl mt-0.5 text-xs">{m.venue}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-3 pt-3.5">
          {admin && m.follow && m.is_live && <button type="button" className="btn btn-main btn-small" disabled={busy} onClick={() => void follow()}>{busy ? 'Opening' : 'Follow in 3D'}</button>}
          {m.link && <a className="text-accent inline-flex items-center gap-1 text-sm font-semibold hover:underline" href={m.link} target="_blank" rel="noreferrer">Scorecard <ExternalLink size={13} aria-hidden /></a>}
        </div>
      </article>
    </li>
  );
};

export const Matches: React.FC = () => {
  const { user } = useSession();
  const { rooms } = useRooms();
  const [roomMode, setRoomMode] = useState<'all' | 'live' | 'simulated' | 'replay'>('all');
  const [sortBy, setSortBy] = useState<'default' | 'overs' | 'score'>('default');
  const [world, setWorld] = useState<WorldLiveResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | 'live' | 'done'>('all');
  const [search, setSearch] = useState('');
  const load = async (fresh = false) => { setBusy(true); try { setWorld(await (fresh ? api.worldRefresh() : api.worldLive())); setError(''); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60000); return () => clearInterval(t); }, []);
  const list = useMemo(() => (world?.matches ?? []).filter((m) => (filter === 'all' || (filter === 'live' ? m.is_live : m.is_completed)) && `${m.name} ${m.series}`.toLowerCase().includes(search.trim().toLowerCase())), [world, filter, search]);
  const counts = useMemo(() => ({
    all: rooms?.length ?? 0,
    live: rooms?.filter((r) => r.mode === 'live').length ?? 0,
    simulated: rooms?.filter((r) => r.mode === 'simulated').length ?? 0,
    replay: rooms?.filter((r) => r.mode === 'replay').length ?? 0,
  }), [rooms]);
  return (
    <div className="mx-auto max-w-[88rem] space-y-12 px-4 py-6 sm:px-6 lg:py-8">
      <section>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1>Live matches</h1>
            <p className="text-soft mt-1 max-w-[64ch] text-sm">Every room opens in 3D with live scorecard, analytics, chat, and predictions.</p>
          </div>
          {rooms && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter match rooms">
                {([
                  ['all', `All (${counts.all})`],
                  ...(counts.live ? [['live', `Live (${counts.live})`]] as const : []),
                  ['simulated', `Simulated (${counts.simulated})`],
                  ['replay', `Replays (${counts.replay})`],
                ] as Array<[typeof roomMode, string]>).map(([k, label]) => (
                  <button key={k} type="button" className="chip" aria-pressed={roomMode === k} onClick={() => setRoomMode(k)}>{label}</button>
                ))}
              </div>
              <label className="sr-only" htmlFor="room-sort">Sort matches</label>
              <select id="room-sort" className="field !min-h-8.5 !w-auto !py-0 !text-sm" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
                <option value="default">Default order</option>
                <option value="overs">Most overs</option>
                <option value="score">Highest score</option>
              </select>
            </div>
          )}
        </div>
        <RoomGrid only={roomMode === 'all' ? undefined : (m) => m.mode === roomMode} sort={sortBy} />
      </section>
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold">Scores around the world</h2>
            <p className="text-soft mt-0.5 text-sm">{world ? `From ${world.source_label}, ${timeAgo(world.fetched_at_iso) === 'now' ? 'just now' : `${timeAgo(world.fetched_at_iso)} ago`}. ` : ''}Scores only.</p>
          </div>
          <button type="button" className="btn btn-small" onClick={() => void load(true)} disabled={busy}><RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Refresh</button>
        </div>
        {world?.notice && <p className="bg-willow-wash text-willow mt-3 rounded-xl px-4 py-2.5 text-sm">{world.notice}</p>}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Segmented label="Show" value={filter} onChange={setFilter} options={[{ id: 'all', label: 'All' }, { id: 'live', label: 'Live' }, { id: 'done', label: 'Finished' }]} />
          <label className="relative flex-1 sm:max-w-xs">
            <span className="sr-only">Search matches</span>
            <Search size={15} className="text-faint pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" aria-hidden />
            <input type="search" className="field !pl-9" placeholder="Search team or series" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
        <div className="mt-4">
          {!world && !error ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-40" />)}</div>
            : !list.length ? <div className="panel"><Empty title={error ? "World scores didn't load" : world?.matches.length ? 'Nothing matches that search' : 'No scores from the feed right now'}>{error || (world?.matches.length ? 'Try a different team or show all.' : 'The feed is empty or out of reach. The matches above still work.')}</Empty></div>
              : <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{list.map((m) => <WorldRow key={m.id} m={m} admin={user?.role === 'admin'} />)}</ul>}
        </div>
      </section>
    </div>
  );
};
