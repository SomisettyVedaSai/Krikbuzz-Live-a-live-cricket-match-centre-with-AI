import React, { useCallback, useEffect, useId, useState } from 'react';
import { ArrowRight, Bot, Check, Lock, Medal, Trophy } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { plural, teamOf } from '../lib/format';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import type { LeaderboardEntry, PredictionState } from '../types';
import { Empty, Link, Panel } from '../ui/kit';

type Bucket = '0-5' | '6-10' | '11+';
const BUCKETS: Array<{ id: Bucket; name: string; text: string; accent: string; ink: string; border: string; bar: string }> = [
  { id: '0-5', name: '0–5', text: 'Tight over', accent: '#101916', ink: '#f1f4f2', border: '#27342e', bar: '#4d6359' },
  { id: '6-10', name: '6–10', text: 'Ticking along', accent: '#0e6245', ink: '#ffffff', border: '#147a56', bar: '#0e6245' },
  { id: '11+', name: '11+', text: 'Big over', accent: '#c98a1a', ink: '#111815', border: '#a87010', bar: '#c98a1a' },
];

export const Predictions: React.FC = () => {
  const { id, live, bumps } = useMatch();
  const { user, ask, toast } = useSession();
  const [p, setP] = useState<PredictionState | null>(null);
  const [ahead, setAhead] = useState(0);
  const [busy, setBusy] = useState<Bucket | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.getPredictions(id).then(setP).catch((e) => setError(e.message)), [id]);
  const started = live?.score.last_started_over;
  useEffect(() => { void load(); }, [load, bumps.picks, user?.id, started, live?.current_innings, live?.status]);
  useEffect(() => { setError(''); }, [started, ahead]);

  if (!live) return <div className="mx-auto max-w-[72rem] p-4"><div className="skeleton h-80" /></div>;
  const innings = live.status === 'innings_break' ? 2 : live.current_innings;
  const open = Math.max(p?.next_open_over ?? live.score.next_open_over, live.score.next_open_over), over = open + ahead, max = live.overs_per_innings;
  const noMore = live.status === 'completed' || over > max;
  const mine = p?.my_predictions.find((x) => x.innings === innings && x.over === over);
  const team = innings === live.current_innings ? live.score.batting_team : live.score.bowling_team;
  const completedOvers = (live.innings[String(innings) as '1' | '2']?.over_summary ?? []).filter((o) => o.completed);
  const pick = async (b: Bucket) => {
    if (!user) { ask('Sign in to lock in your pick.'); return; }
    setBusy(b); setError('');
    try { await api.submitPrediction(id, innings, over, b); toast(`Locked in: ${BUCKETS.find((x) => x.id === b)!.name} in over ${over}`); } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not save your pick.'); }
    await load(); setBusy(null);
  };
  return (
    <div className="mx-auto max-w-[88rem] space-y-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-1">
        <div>
          <h1>Predictions</h1>
          <p className="text-soft mt-1 max-w-[66ch]">Say how many runs the next over will bring, before it starts. Exact bucket earns <b className="text-ink">10 points</b>. Adjacent bucket earns <b className="text-ink">3</b>.</p>
        </div>
        {!noMore && open < max && (
          <div className="seg" role="group" aria-label="Which over">
            {[0, 1, 2].filter((n) => open + n <= max).map((n) => <button key={n} type="button" aria-pressed={ahead === n} onClick={() => setAhead(n)}>Over {open + n}</button>)}
          </div>
        )}
      </div>

      {noMore && id !== 'demo' && (
        <div className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ background: 'var(--willow-wash)', color: 'var(--willow)' }}>
          <p className="text-sm font-semibold">Want to play live predictions right now? The Demo room is always open with an over every 16 seconds.</p>
          <Link to="/m/demo/predictions" className="btn btn-main btn-small">Open Demo predictions <ArrowRight size={15} aria-hidden /></Link>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Panel
          title={noMore ? 'Picks are closed' : `Over ${over}, ${teamOf(live, team).name} batting`}
          aside={!noMore ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold" style={mine ? { background: 'var(--live-wash)', color: 'var(--live)', borderColor: 'color-mix(in srgb, var(--live) 35%, transparent)' } : { background: 'var(--accent-wash)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 30%, transparent)' }}>
              {mine ? <><Lock size={12} aria-hidden />Locked in</> : <><span className="live-dot live-dot--ok" />Open · locks at ball 1</>}
            </span>
          ) : undefined}
        >
          {noMore ? (
            <Empty title={live.status === 'completed' ? 'This match is over' : 'No overs left in this innings'}>
              {live.status === 'completed' ? 'Picks open again when the next match starts here.' : live.current_innings === 1 ? 'Picks open again for the second innings.' : 'That is every over of the match.'}
            </Empty>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                {BUCKETS.map((b) => {
                  const chosen = mine?.bucket === b.id;
                  const share = ahead === 0 && p && p.total_votes > 0 ? p.distribution[b.id].pct : null;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={!!mine || !!busy}
                      aria-pressed={chosen}
                      onClick={() => void pick(b.id)}
                      className="relative overflow-hidden rounded-[18px] border px-3 pt-5 pb-4 text-left transition-transform duration-150 enabled:hover:-translate-y-1 sm:px-6 sm:pt-7 sm:pb-5"
                      style={{
                        background: b.accent,
                        borderColor: b.border,
                        color: b.ink,
                        opacity: mine && !chosen ? 0.42 : 1,
                        boxShadow: chosen ? '0 0 0 3px var(--panel), 0 0 0 6px var(--live)' : undefined,
                      }}
                    >
                      <span className="num block text-4xl leading-none sm:text-6xl">{b.name}</span>
                      <span className="mt-1.5 block text-sm leading-tight font-semibold sm:text-base">{b.text}</span>
                      {share != null && (
                        <span className="mt-3 block text-xs font-bold opacity-85 tnum">{Math.round(share)}% crowd</span>
                      )}
                      {chosen && <Check className="absolute top-3 right-3" size={22} aria-hidden />}
                    </button>
                  );
                })}
              </div>
              <p className="mt-4 text-sm" role="status">
                {error ? <span className="text-leather font-medium">{error}</span>
                  : mine ? <>Locked in <b>{BUCKETS.find((b) => b.id === mine.bucket)!.name}</b> for over {over}. Scored automatically when the over ends.</>
                    : <span className="text-soft">One pick per over. Locked at the first ball and cannot be changed.</span>}
              </p>
              {ahead === 0 && p && p.total_votes > 0 && (
                <div className="border-line mt-5 border-t pt-4">
                  <p className="lbl mb-3 font-semibold">Crowd split for over {p.next_open_over} (bots included)</p>
                  <div className="space-y-2.5">
                    {BUCKETS.map((b) => (
                      <div key={b.id} className="grid grid-cols-[4rem_1fr_5rem] items-center gap-3 text-sm">
                        <span className="font-semibold">{b.name}</span>
                        <div className="bg-raised h-2.5 overflow-hidden rounded-full"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${p.distribution[b.id].pct}%`, background: b.bar }} /></div>
                        <span className="tnum text-right">{plural(p.distribution[b.id].count, 'pick')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </Panel>

        <Panel flush title="Your picks">
          {!user ? (
            <Empty title="Sign in to play" action={<button type="button" className="btn btn-main" onClick={() => ask('Sign in to make predictions.')}>Sign in</button>}>Your picks and points are kept on your account.</Empty>
          ) : !p?.my_predictions.length ? (
            <Empty title="No picks in this match yet">Choose a run band and it will show here.</Empty>
          ) : (
            <ul>
              {p.my_predictions.map((x) => (
                <li key={x.id} className="border-line flex items-center justify-between gap-3 border-t px-4 py-3 first:border-t-0">
                  <span><b className="text-sm">Over {x.over}</b><span className="lbl block text-xs">Innings {x.innings}, you said {BUCKETS.find((b) => b.id === x.bucket)!.name}</span></span>
                  <span className="text-right">
                    {x.scored ? (
                      <><span className="num text-2xl" style={{ color: x.points_awarded === 10 ? 'var(--live)' : x.points_awarded === 3 ? 'var(--willow)' : undefined }}>+{x.points_awarded}</span><span className="lbl block text-xs">{plural(x.actual_runs ?? 0, 'run')} came</span></>
                    ) : (
                      <span className="bg-raised border-line rounded-full border px-2.5 py-0.5 text-xs font-medium">{x.void ? 'Not bowled' : 'Waiting'}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {completedOvers.length > 0 && (
        <Panel title={`Completed overs · ${teamOf(live, team).name}`} aside={<span className="lbl text-xs">{plural(completedOvers.length, 'over')} settled</span>}>
          <div className="no-bar flex gap-2 overflow-x-auto pb-1">
            {completedOvers.slice(-12).map((o) => {
              const b = BUCKETS.find((x) => x.id === o.bucket)!;
              return (
                <div key={o.over} className="bg-raised border-line flex min-w-[5.25rem] shrink-0 flex-col rounded-xl border px-3 py-2 text-center">
                  <span className="lbl text-[0.72rem]">Over {o.over}</span>
                  <span className="num mt-0.5 text-xl">{o.runs}<span className="text-faint text-xs font-medium">/{o.wickets}</span></span>
                  <span className="mt-1 rounded-full px-1.5 py-0.5 text-[0.66rem] font-bold" style={{ background: b.accent, color: b.ink }}>{b.name}</span>
                </div>
              );
            })}
          </div>
        </Panel>
      )}
    </div>
  );
};

const BOTS: Record<string, string> = {
  'Steady Bot': 'Always picks 6 to 10',
  'Fireworks Bot': 'Always picks 11 or more',
  'Model Bot': 'Picks from the run model used for projections',
};
const MEDAL_COLOR: Record<number, string> = { 1: '#c98a1a', 2: '#64748b', 3: '#a86428' };

export const Leaderboard: React.FC = () => {
  const { id, bumps } = useMatch();
  const { user, ask } = useSession();
  const [rows, setRows] = useState<LeaderboardEntry[] | null>(null);
  const [error, setError] = useState('');
  const [people, setPeople] = useState(false);
  const captionId = useId();
  const load = useCallback(() => api.getLeaderboard(id).then((r) => { setRows(r.leaderboard); setError(''); }).catch((e) => setError(e.message)), [id]);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 15000); return () => clearInterval(t); }, [load, bumps.picks]);
  const me = rows?.find((r) => r.user_id === user?.id);
  const bots = rows?.filter((r) => r.is_bot) ?? [];
  const shown = (rows ?? []).filter((r) => !people || !r.is_bot);
  const podium = shown.length >= 3 ? [shown[1], shown[0], shown[2]] : [];
  const beaten = me ? bots.filter((b) => b.points < me.points).length : 0;
  return (
    <div className="mx-auto max-w-[88rem] space-y-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-1">
        <div>
          <h1>Leaderboard</h1>
          <p className="text-soft mt-1 max-w-[62ch]">Every point comes from a pick settled by a real over. Can you beat the bots?</p>
        </div>
        <label className="bg-raised border-line flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium">
          <input type="checkbox" checked={people} onChange={(e) => setPeople(e.target.checked)} className="size-4 accent-[var(--accent)]" /> Hide bots
        </label>
      </div>
      {me ? (
        <p className="panel px-4 py-3 text-sm" style={{ background: 'var(--accent-wash)', borderColor: 'color-mix(in srgb, var(--accent) 32%, var(--line))' }}>
          You are ranked <b>#{me.rank}</b> with <b className="tnum">{plural(me.points, 'point')}</b>{bots.length ? <>, ahead of {beaten} of {bots.length} bots</> : ''}.
        </p>
      ) : !user && (
        <p className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
          <span>Sign in and lock in a pick to join the board.</span>
          <button type="button" className="btn btn-main btn-small" onClick={() => ask('Sign in to join the leaderboard.')}>Sign in</button>
        </p>
      )}

      {podium.length === 3 && (
        <div className="grid grid-cols-3 items-end gap-2.5 sm:gap-4" aria-label="Top three">
          {podium.map((r, idx) => {
            const first = idx === 1;
            const c = MEDAL_COLOR[r.rank] ?? '#64748b';
            return (
              <div
                key={r.user_id}
                className={`panel flex flex-col items-center p-3 text-center sm:p-5 ${first ? 'pb-5 sm:pb-7' : ''}`}
                style={first ? { borderColor: 'color-mix(in srgb, var(--brass) 55%, var(--line))', background: 'color-mix(in srgb, var(--willow-wash) 45%, var(--panel))' } : undefined}
              >
                <span className="grid size-9 place-items-center rounded-full sm:size-11" style={{ background: `color-mix(in srgb, ${c} 16%, transparent)`, color: c }}>
                  {first ? <Trophy size={20} aria-hidden /> : <Medal size={19} aria-hidden />}
                </span>
                <p className="mt-2 max-w-full truncate text-sm font-bold sm:text-base">{r.name}</p>
                <p className="num mt-0.5 text-2xl sm:text-4xl" style={{ color: first ? 'var(--willow)' : 'var(--ink)' }}>{r.points}</p>
                <p className="lbl text-[0.72rem] sm:text-xs">{r.exact_hits} exact · {r.best_streak} streak</p>
              </div>
            );
          })}
        </div>
      )}

      <Panel flush>
        {error && !rows ? <Empty title="The board didn't load">{error}</Empty>
          : !rows ? <div className="skeleton m-4 h-64" />
            : !shown.length ? <Empty title="Nobody has scored yet">Points appear when the first picked over ends.</Empty>
              : (
                <div className="table-wrapper" role="region" aria-labelledby={captionId} tabIndex={0}>
                  <table>
                    <caption id={captionId} className="sr-only">Prediction leaderboard</caption>
                    <thead className="t-head"><tr><th scope="col">Player</th><th scope="col">Points</th><th scope="col">Exact</th><th scope="col">Close</th><th scope="col">Picks</th><th scope="col">Streak</th></tr></thead>
                    <tbody>
                      {shown.map((r) => {
                        const isMe = r.user_id === user?.id;
                        const medal = MEDAL_COLOR[r.rank];
                        const bg = isMe ? { background: 'color-mix(in srgb, var(--live) 11%, var(--panel))' } : undefined;
                        return (
                          <tr key={r.user_id} className="t-row">
                            <th scope="row" style={bg}>
                              <span className="flex items-center gap-3">
                                <span className="grid size-7 shrink-0 place-items-center rounded-full text-sm font-extrabold" style={medal ? { background: `color-mix(in srgb, ${medal} 20%, transparent)`, color: medal } : undefined}>
                                  {r.rank <= 3 ? <Medal size={16} aria-hidden /> : r.rank}
                                </span>
                                <span>
                                  <span className="flex items-center gap-1.5 font-semibold whitespace-nowrap">{r.is_bot && <Bot size={16} className="text-willow" aria-label="Bot" />}{r.name}{isMe && <span className="text-live text-xs">(you)</span>}</span>
                                  {r.is_bot && <span className="lbl block text-xs font-normal">{BOTS[r.name] ?? 'Automatic player'}</span>}
                                </span>
                              </span>
                            </th>
                            <td className="num text-2xl leading-6" style={bg}>{r.points}</td>
                            <td style={bg}>{r.exact_hits}</td>
                            <td style={bg}>{r.close_hits}</td>
                            <td style={bg}>{r.total_predictions}</td>
                            <td style={bg}>{r.best_streak}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
      </Panel>
    </div>
  );
};
