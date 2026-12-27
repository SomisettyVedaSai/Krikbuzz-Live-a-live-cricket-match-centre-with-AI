import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Compass, ExternalLink, Flame, MessageCircleQuestion, Play } from 'lucide-react';
import { api } from '../lib/api';
import { ballClass, ballText, plural, teamOf, timeAgo } from '../lib/format';
import { useRooms } from '../lib/rooms';
import { MatchStage } from '../stage/MatchStage';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import type { MatchSnapshot, WorldLiveResponse } from '../types';
import { Empty, Link, ModeTag } from '../ui/kit';
import { startTour } from '../ui/tour';

/** Editorial score card: clean hairline surface, aligned team rows, live recent-ball pips, thin win bar. */
export const MatchRow: React.FC<{ m: MatchSnapshot }> = ({ m }) => {
  const sides = [m.team_a, m.team_b] as const;
  const pct = Math.round(m.win_prob.team_a);
  const batting = teamOf(m, m.score.batting_team);
  const recent = (m.recent_balls ?? []).slice(-6);
  const statusLine = m.status === 'completed' ? m.result_text
    : m.is_paused ? 'Paused'
      : m.runs_needed != null ? `${batting.name} need ${plural(m.runs_needed, 'run')} from ${plural(m.balls_remaining, 'ball')}`
        : m.status === 'innings_break' ? 'Innings break'
          : m.score.legal_balls ? `${batting.name} batting · ${m.score.run_rate.toFixed(1)} rpo` : 'About to start';

  return (
    <Link to={`/m/${m.id}`} className="match-card flex h-full flex-col p-4">
      <span className="flex items-center justify-between gap-2 pb-3">
        <span className="lbl truncate text-xs font-medium">{m.format} · {m.venue.split(',')[0]}</span>
        <ModeTag match={m} />
      </span>

      <span className="space-y-2">
        {sides.map((t) => {
          const inn = Object.values(m.innings).find((x) => x.batting_team === t.name);
          const started = inn && (inn.legal_balls > 0 || inn.runs > 0);
          const isBat = m.status === 'live' && m.score.batting_team === t.name;
          return (
            <span key={t.name} className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2.5">
                <i className="size-2.5 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden="true" />
                <span className={`truncate text-[0.98rem] ${isBat ? 'font-bold text-ink' : 'font-semibold text-soft'}`}>{t.name}</span>
                {isBat && <span className="bg-accent-wash text-accent shrink-0 rounded px-1.5 py-0.5 text-[0.65rem] font-bold">Bat</span>}
              </span>
              <span className="shrink-0 text-right">
                <span className={`num text-[1.15rem] ${isBat ? 'text-ink' : 'text-soft'}`}>{started ? `${inn.runs}/${inn.wickets}` : '–'}</span>
                {started && <span className="tnum text-faint ml-1.5 text-xs">({inn.overs})</span>}
              </span>
            </span>
          );
        })}
      </span>

      <span className="text-soft mt-3 text-sm leading-snug">{statusLine}</span>

      {recent.length > 0 && (
        <span className="mt-2.5 flex items-center gap-1" aria-hidden="true">
          {recent.map((b) => (
            <span key={b.seq} className={`${ballClass(b)} !h-5 !min-w-5 !px-1 !text-[0.66rem]`}>{ballText(b)}</span>
          ))}
        </span>
      )}

      {m.status === 'live' && m.score.legal_balls > 0 && (
        <span className="border-line mt-auto block border-t pt-3">
          <span className="bg-raised flex h-1.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`Chance of winning: ${m.team_a.name} ${pct}%, ${m.team_b.name} ${100 - pct}%`}>
            <span className="transition-[width] duration-500" style={{ width: `${pct}%`, background: m.team_a.color }} />
            <span className="flex-1" style={{ background: m.team_b.color }} />
          </span>
          <span className="lbl mt-1.5 flex justify-between text-xs">
            <span className="tnum font-semibold">{m.team_a.short} {pct}%</span>
            <span>Win chance</span>
            <span className="tnum font-semibold">{100 - pct}% {m.team_b.short}</span>
          </span>
        </span>
      )}
    </Link>
  );
};

const GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3';

export const RoomGrid: React.FC<{ only?: (m: MatchSnapshot) => boolean; sort?: 'default' | 'overs' | 'score' }> = ({ only, sort = 'default' }) => {
  const { rooms, error, refresh } = useRooms();
  const { user } = useSession();
  if (!rooms) {
    return error
      ? <div className="panel"><Empty title="The match list didn't load" action={<button type="button" className="btn" onClick={refresh}>Try again</button>}>{error}</Empty></div>
      : <div className={GRID}>{[0, 1, 2].map((i) => <div key={i} className="skeleton h-48" />)}</div>;
  }
  const mine = user?.prefs?.favourite_teams ?? [];
  const rank = (m: MatchSnapshot) => (mine.includes(m.team_a.name) || mine.includes(m.team_b.name) ? 0 : 1);
  const scoreOf = (m: MatchSnapshot) => m.innings['1'].runs + m.innings['2'].runs;
  const oversOf = (m: MatchSnapshot) => m.innings['1'].legal_balls + m.innings['2'].legal_balls;
  const list = rooms.filter(only ?? (() => true)).slice().sort((a, b) => (sort === 'score' ? scoreOf(b) - scoreOf(a) : sort === 'overs' ? oversOf(b) - oversOf(a) : rank(a) - rank(b)));
  return list.length ? <div className={GRID}>{list.map((m) => <MatchRow key={m.id} m={m} />)}</div> : <div className="panel"><Empty title="None right now" /></div>;
};

/** Compact real-world live scores feed sourced straight from /api/world/live (ESPNcricinfo RSS). */
const WorldStrip: React.FC = () => {
  const [world, setWorld] = useState<WorldLiveResponse | null>(null);
  useEffect(() => {
    let gone = false;
    api.worldLive().then((w) => { if (!gone) setWorld(w); }).catch(() => {});
    return () => { gone = true; };
  }, []);
  if (!world?.matches.length) return null;
  const shown = world.matches.slice(0, 4);
  return (
    <section aria-labelledby="world-heading">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="world-heading" className="text-xl font-bold">Around the world</h2>
          <p className="text-soft mt-0.5 text-sm">Real scores from {world.source_label}, updated {timeAgo(world.fetched_at_iso) === 'now' ? 'just now' : `${timeAgo(world.fetched_at_iso)} ago`}.</p>
        </div>
        <Link to="/matches" className="text-accent inline-flex items-center gap-1 text-sm font-semibold hover:underline">All world scores <ArrowRight size={15} aria-hidden /></Link>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {shown.map((m) => (
          <article key={m.id} className="panel flex flex-col p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="lbl truncate">{m.match_type || m.series}</span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 font-semibold ${m.is_live ? 'bg-leather-wash text-leather' : 'bg-raised text-soft'}`}>
                {m.is_live ? 'Live' : m.is_completed ? 'Final' : 'Soon'}
              </span>
            </div>
            <div className="mt-2.5 space-y-1 text-sm">
              {[m.team_a, m.team_b].map((t) => (
                <div key={t.name} className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">{t.short || t.name}</span>
                  <span className="tnum shrink-0 font-bold text-ink">{t.score || '–'}</span>
                </div>
              ))}
            </div>
            <p className="lbl mt-2 line-clamp-1 text-xs">{m.status}</p>
            {m.link && (
              <a href={m.link} target="_blank" rel="noreferrer" className="text-accent mt-auto inline-flex items-center gap-1 pt-2.5 text-xs font-semibold hover:underline">
                Full scorecard <ExternalLink size={11} aria-hidden />
              </a>
            )}
          </article>
        ))}
      </div>
    </section>
  );
};

export const Home: React.FC = () => {
  const { id, live, balls } = useMatch();
  const told = useRooms().rooms?.filter((m) => m.mode === 'replay').sort((a, b) => b.innings['1'].legal_balls + b.innings['2'].legal_balls - a.innings['1'].legal_balls - a.innings['2'].legal_balls)[0]?.id ?? id;
  const first = balls.find((b) => b.innings === 2 && b.batsman === 'V Kohli' && b.bowler === 'TA Boult' && b.runs_bat === 4);
  const best = first ?? balls.filter((b) => b.runs_bat === 6 || b.is_wicket).pop();
  const label = first ? 'Watch Kohli face Boult' : best ? (best.is_wicket ? `Watch ${best.bowler} strike` : `Watch ${best.batsman}'s six`) : 'Watch in 3D';

  return (
    <div className="mx-auto max-w-[88rem] space-y-12 px-4 pt-6 pb-8 sm:px-6 lg:pt-8">
      {/* Editorial 2-column hero: typography cleanly beside the live framed ground (zero awkward masking) */}
      <section className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.22fr)] lg:gap-10">
        <div>
          <h1 className="text-[clamp(2.35rem,4.3vw,3.75rem)] leading-[1.02] font-extrabold tracking-tight">Real cricket, rebuilt in 3D</h1>
          <p className="text-soft mt-4 max-w-[46ch] text-[1.06rem] leading-relaxed">
            Follow live deliveries under a second with guaranteed catch-up replay, step inside real matches ball by ball, or face six balls yourself in Super Over.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to={best ? `/m/${id}?ball=${best.seq}` : `/m/${id}`} className="btn btn-main !min-h-11 !px-5">
              <Play size={16} fill="currentColor" aria-hidden /> {label}
            </Link>
            <Link to="/super-over" className="btn !min-h-11 !px-5">
              Play a Super Over
            </Link>
          </div>
          <button type="button" onClick={startTour} className="text-accent mt-4 inline-flex items-center gap-2 text-sm font-semibold underline decoration-current/40 hover:decoration-current">
            <Compass size={16} aria-hidden /> Take the one-minute tour
          </button>

          {live && (
            <dl className="border-line mt-7 grid grid-cols-3 gap-4 border-t pt-5 text-sm">
              <div>
                <dt className="lbl text-xs">Featured match</dt>
                <dd className="mt-0.5 font-bold">{live.team_a.short} v {live.team_b.short}</dd>
              </div>
              <div>
                <dt className="lbl text-xs">Current score</dt>
                <dd className="num mt-0.5 text-base">{live.score.runs}/{live.score.wickets} <span className="text-faint text-xs font-normal">({live.score.overs})</span></dd>
              </div>
              <div>
                <dt className="lbl text-xs">Run rate</dt>
                <dd className="num mt-0.5 text-base">{live.score.run_rate.toFixed(2)}</dd>
              </div>
            </dl>
          )}
        </div>

        <div className="border-line overflow-hidden rounded-2xl border bg-[#101b16] shadow-lg">
          <MatchStage ambient />
        </div>
      </section>

      {/* Match rooms */}
      <section aria-labelledby="rooms-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="rooms-heading" className="text-2xl font-bold">Match rooms</h2>
            <p className="text-soft mt-0.5 max-w-[64ch] text-sm">Four real India T20 internationals replayed from Cricsheet open records, and two always-on simulated rooms.</p>
          </div>
          <Link to="/matches" className="text-accent inline-flex items-center gap-1 text-sm font-semibold hover:underline">Filter & sort all rooms <ArrowRight size={15} aria-hidden /></Link>
        </div>
        <RoomGrid />
      </section>

      {/* Real live scores worldwide */}
      <WorldStrip />

      {/* Three quiet editorial feature doors */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-3" aria-label="Explore features">
        <Link to="/super-over" className="panel flex flex-col p-5 transition-all hover:-translate-y-0.5 hover:border-[var(--line-strong)] hover:shadow-[var(--lift)]">
          <span className="bg-willow-wash text-willow mb-3 grid size-10 place-items-center rounded-xl"><Flame size={20} aria-hidden /></span>
          <h3 className="text-lg font-bold">Super Over</h3>
          <p className="text-soft mt-1.5 text-sm leading-relaxed">Six balls, two wickets. Read the field, pick a gap, and time the swing on today's shared over.</p>
          <span className="text-accent mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold">Take guard <ArrowRight size={15} aria-hidden /></span>
        </Link>
        <Link to={`/m/${told}/story`} className="panel flex flex-col p-5 transition-all hover:-translate-y-0.5 hover:border-[var(--line-strong)] hover:shadow-[var(--lift)]">
          <span className="bg-leather-wash text-leather mb-3 grid size-10 place-items-center rounded-xl"><BookOpen size={20} aria-hidden /></span>
          <h3 className="text-lg font-bold">Match story</h3>
          <p className="text-soft mt-1.5 text-sm leading-relaxed">The defining knock, spell, partnership, and turning point as swipeable cards ready to watch in 3D.</p>
          <span className="text-accent mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold">Read the story <ArrowRight size={15} aria-hidden /></span>
        </Link>
        <Link to={`/m/${id}/ask`} className="panel flex flex-col p-5 transition-all hover:-translate-y-0.5 hover:border-[var(--line-strong)] hover:shadow-[var(--lift)]">
          <span className="bg-accent-wash text-accent mb-3 grid size-10 place-items-center rounded-xl"><MessageCircleQuestion size={20} aria-hidden /></span>
          <h3 className="text-lg font-bold">Ask the match</h3>
          <p className="text-soft mt-1.5 text-sm leading-relaxed">Verified answers calculated directly from stored balls with clickable evidence — never invented numbers.</p>
          <span className="text-accent mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold">Ask a question <ArrowRight size={15} aria-hidden /></span>
        </Link>
      </section>
    </div>
  );
};
