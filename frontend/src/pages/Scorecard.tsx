import React, { useEffect, useId, useState } from 'react';
import { Award, Star } from 'lucide-react';
import { api } from '../lib/api';
import { inkOn, plural, teamOf } from '../lib/format';
import { PLAYER_PHOTOS } from '../lib/photos';
import { navigate } from '../lib/router';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import type { InningsData, MatchSnapshot, PlayerProfile, SquadPlayer } from '../types';
import { Avatar, Ball, Dialog, Empty, ModeTag, Panel, Segmented } from '../ui/kit';
import { Partnerships } from '../charts/charts';

type Open = (name: string) => void;
const Name: React.FC<{ n: string; open: Open }> = ({ n, open }) => {
  const fav = useSession().user?.prefs?.favourite_players?.includes(n);
  return (
    <button type="button" className="hover:text-accent inline-flex items-center gap-1.5 text-left font-semibold underline-offset-4 hover:underline" onClick={() => open(n)}>
      <span className="whitespace-nowrap">{n}</span>
      {fav && <Star size={13} fill="currentColor" className="text-willow shrink-0" aria-label="Favourite" />}
    </button>
  );
};

const Batting: React.FC<{ inn: InningsData; m: MatchSnapshot; active: boolean; open: Open }> = ({ inn, m, active, open }) => {
  const captionId = useId();
  const crease = active ? m.on_crease : [];
  const rows = [...inn.batting_card, ...crease.filter((c) => !inn.batting_card.some((b) => b.name === c.name))];
  const bestRuns = Math.max(0, ...rows.map((r) => r.runs));
  const squad = m.squads?.[inn.batting_team] ?? [];
  const waiting = squad.filter((p) => !rows.some((r) => r.name === p.name));
  return (
    <Panel flush title="Batting" aside={<span className="lbl font-semibold">{inn.batting_team}</span>}>
      <div className="table-wrapper" role="region" aria-labelledby={captionId} tabIndex={0}>
        <table>
          <caption id={captionId} className="sr-only">Batting, {inn.batting_team}</caption>
          <thead className="t-head"><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th><th scope="col">SR</th></tr></thead>
          <tbody>
            {rows.map((b) => {
              const now = crease.find((c) => c.name === b.name);
              const isTop = bestRuns >= 15 && b.runs === bestRuns;
              return (
                <tr key={b.name} className="t-row">
                  <th scope="row" style={now ? { background: 'color-mix(in srgb, var(--accent) 10%, var(--panel))' } : undefined}>
                    <span className="flex items-center gap-1.5"><Name n={b.name} open={open} />{now?.on_strike && <span className="bg-accent size-2 shrink-0 rounded-full" role="img" aria-label="on strike" title="On strike" />}{isTop && <span className="bg-willow-wash text-willow rounded px-1.5 py-0.5 text-[0.64rem] font-bold">Top</span>}</span>
                    <span className="lbl block font-normal">{b.out ? b.dismissal : now ? 'batting' : b.dismissal === 'retired hurt' ? 'retired hurt' : 'not out'}</span>
                  </th>
                  <td className="num text-xl leading-6" style={now ? { background: 'color-mix(in srgb, var(--accent) 10%, var(--panel))' } : undefined}>{b.runs}</td>
                  <td style={now ? { background: 'color-mix(in srgb, var(--accent) 10%, var(--panel))' } : undefined}>{b.balls}</td>
                  <td style={now ? { background: 'color-mix(in srgb, var(--accent) 10%, var(--panel))' } : undefined}>{b.fours}</td>
                  <td style={now ? { background: 'color-mix(in srgb, var(--accent) 10%, var(--panel))' } : undefined}>{b.sixes}</td>
                  <td style={now ? { background: 'color-mix(in srgb, var(--accent) 10%, var(--panel))' } : undefined}>{b.balls ? b.strike_rate.toFixed(1) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="t-row"><th scope="row"><span className="font-semibold">Extras</span><span className="lbl block font-normal">{[['wide', 'wd'], ['noball', 'nb'], ['bye', 'b'], ['legbye', 'lb'], ['penalty', 'p']].map(([k, s]) => `${s} ${inn.extras_breakdown[k as keyof typeof inn.extras_breakdown] ?? 0}`).join(', ')}</span></th><td className="num text-xl leading-6">{inn.extras}</td><td colSpan={4} /></tr>
            <tr className="t-row bg-raised/65"><th scope="row"><span className="font-bold">Total</span></th><td className="num text-2xl leading-6">{inn.runs}/{inn.wickets}</td><td colSpan={4} className="text-soft font-medium">{inn.overs} overs, {inn.run_rate.toFixed(2)} an over</td></tr>
          </tfoot>
        </table>
      </div>
      {waiting.length > 0 && inn.wickets < 10 && <p className="border-line text-soft border-t px-4 py-3 text-sm"><b className="text-ink">{active && m.status === 'live' ? 'Still to bat:' : 'Did not bat:'}</b> {waiting.map((p) => p.name).join(', ')}</p>}
    </Panel>
  );
};

const Bowling: React.FC<{ inn: InningsData; m: MatchSnapshot; active: boolean; open: Open }> = ({ inn, m, active, open }) => {
  const captionId = useId();
  const maxW = Math.max(0, ...inn.bowling_card.map((x) => x.wickets));
  return (
    <Panel flush title="Bowling" aside={<span className="lbl font-semibold">{inn.bowling_team}</span>}>
      {!inn.bowling_card.length ? <Empty title="Nobody has bowled yet" /> : (
        <div className="table-wrapper" role="region" aria-labelledby={captionId} tabIndex={0}>
          <table>
            <caption id={captionId} className="sr-only">Bowling, {inn.bowling_team}</caption>
            <thead className="t-head"><tr>{['Bowler', 'O', 'M', 'R', 'W', 'Econ', 'Dots', 'Wd', 'Nb'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>
              {[...inn.bowling_card].sort((a, b) => b.legal_balls - a.legal_balls || b.wickets - a.wickets).map((b) => {
                const isBest = maxW >= 2 && b.wickets === maxW;
                const now = active && m.status === 'live' && m.current_bowler?.name === b.name;
                const bg = now ? { background: 'color-mix(in srgb, var(--accent) 10%, var(--panel))' } : undefined;
                return (
                  <tr key={b.name} className="t-row">
                    <th scope="row" style={bg}><span className="flex items-center gap-1.5"><Name n={b.name} open={open} />{isBest && <span className="bg-leather-wash text-leather rounded px-1.5 py-0.5 text-[0.64rem] font-bold">Best</span>}</span>{now && <span className="text-accent block text-[0.72rem] font-semibold">bowling now</span>}</th>
                    <td style={bg}>{b.overs}</td><td style={bg}>{b.maidens}</td><td style={bg}>{b.runs}</td><td className="num text-xl leading-6" style={bg}>{b.wickets}</td><td style={bg}>{b.economy.toFixed(2)}</td><td style={bg}>{b.dots}</td><td style={bg}>{b.wides}</td><td style={bg}>{b.noballs}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
};

const Row: React.FC<{ k: string; v: React.ReactNode }> = ({ k, v }) => <div className="border-line flex items-baseline justify-between gap-4 border-t py-2.5 first:border-t-0"><dt className="text-soft text-sm">{k}</dt><dd className="tnum text-right font-semibold">{v}</dd></div>;

const Profile: React.FC<{ name: string; m: MatchSnapshot; onClose: () => void }> = ({ name, m, onClose }) => {
  const [p, setP] = useState<PlayerProfile | null | undefined>(undefined);
  useEffect(() => { setP(undefined); api.player(name).then(setP).catch(() => setP(null)); }, [name]);
  const inn = (['1', '2'] as const).map((k) => m.innings[k]);
  const bat = inn.flatMap((i) => i.batting_card).find((b) => b.name === name);
  const bowl = inn.flatMap((i) => i.bowling_card).find((b) => b.name === name);
  const squad = Object.entries(m.squads ?? {}).find(([, l]) => l.some((x) => x.name === name));
  const card: SquadPlayer | undefined = squad?.[1].find((x) => x.name === name);
  const colour = squad ? teamOf(m, squad[0]).color : '#444';
  const t = p?.t20i;
  return (
    <Dialog open onClose={onClose} title={p?.full_name ?? name} wide>
      <div className="bg-raised border-line flex flex-wrap items-center gap-4 rounded-xl border p-4">
        <Avatar name={p?.full_name ?? name} color={colour} size={80} photo={PLAYER_PHOTOS[name]?.src} />
        <div className="min-w-44 flex-1">
          <p className="text-lg font-bold">{squad?.[0]}</p>
          <p className="text-soft text-sm">{[p?.role_label ?? { bat: 'Batter', wk: 'Wicketkeeper-batter', all: 'All-rounder', bowl: 'Bowler' }[card?.role ?? 'bat'], card?.bat_hand && `${card.bat_hand === 'L' ? 'Left' : 'Right'}-hand bat`, card?.bowl_style ?? (card?.bowl_kind && `${card.bowl_arm === 'L' ? 'Left' : 'Right'}-arm ${card.bowl_kind}`)].filter(Boolean).join(' · ')}</p>
          {PLAYER_PHOTOS[name] && <p className="lbl mt-1">{PLAYER_PHOTOS[name].credit}</p>}
        </div>
      </div>
      <h3 className="mt-5 mb-2">This match</h3>
      <dl className="bg-raised/60 border-line rounded-xl border px-4">{bat && <Row k="Batting" v={`${bat.runs} (${bat.balls}), ${bat.dismissal}`} />}{bowl && <Row k="Bowling" v={`${bowl.wickets}/${bowl.runs} in ${bowl.overs} overs`} />}{!bat && !bowl && <p className="text-soft py-3 text-sm">Has not batted or bowled yet.</p>}</dl>
      {t ? (<>
        <h3 className="mt-5 mb-2">T20 international career</h3>
        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {([['Matches', t.batting.matches], ['Runs', t.batting.runs.toLocaleString('en-IN')], ['Average', t.batting.average], ['Strike rate', t.batting.strike_rate], ['Highest', t.batting.high], ['50s / 100s', `${t.batting.fifties} / ${t.batting.hundreds}`], ...(t.bowling ? [['Wickets', t.bowling.wickets], ['Economy', t.bowling.economy], ['Best', t.bowling.best]] : [])] as Array<[string, React.ReactNode]>).map(([k, v]) => (
            <div key={k} className="kpi-tile"><dt className="lbl">{k}</dt><dd className="num mt-0.5 text-xl">{v ?? '–'}</dd></div>
          ))}
        </dl>
        <p className="lbl mt-3">Counted from ball-by-ball data at Cricsheet (ODC-BY 1.0), up to {new Date(t.through).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}. {t.caveat}</p>
      </>) : p === null ? <p className="lbl mt-5">{m.mode === 'simulated' ? 'A character in a simulated league, so there is no career record.' : 'No verified career record is available for this player.'}</p> : <div className="skeleton mt-5 h-32" />}
    </Dialog>
  );
};

export const Scorecard: React.FC = () => {
  const { view: m, balls, cursor, ball, goLive, select, id } = useMatch();
  const [n, setN] = useState<'1' | '2' | null>(null);
  const [who, setWho] = useState<string | null>(null);
  if (!m) return <div className="mx-auto max-w-[90rem] p-4"><div className="skeleton h-96" /></div>;
  const key = n ?? (String(m.current_innings) as '1' | '2');
  const inn = m.innings[key], active = String(m.current_innings) === key;
  const second = m.innings['2'].legal_balls > 0 || m.current_innings === 2;
  const summary = m.innings_summaries?.find((s) => String(s.innings) === key);
  const last5 = inn.over_summary.filter((o) => o.completed).slice(-5);
  return (
    <div className="mx-auto max-w-[88rem] space-y-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3"><h1>Scorecard</h1><ModeTag match={m} /></div>
      {/* Clean dual-innings summary bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="group" aria-label="Innings">
        {(['1', '2'] as const).map((k) => {
          const i = m.innings[k], started = k === '1' || second, t = teamOf(m, i.batting_team || (m.team_a.name === m.innings['1'].batting_team ? m.team_b.name : m.team_a.name));
          const isSelected = key === k;
          const isLiveInn = String(m.current_innings) === k && m.status === 'live';
          return (
            <button
              key={k}
              type="button"
              aria-pressed={isSelected}
              disabled={!started}
              onClick={() => setN(k)}
              className="panel flex flex-col p-4 text-left transition-all disabled:opacity-55 sm:p-5"
              style={isSelected ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' } : undefined}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <i className="size-2.5 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden="true" />
                  <span className="truncate text-base font-bold">{t.name}</span>
                </span>
                {started && (
                  <span className={`rounded-full px-2 py-0.5 text-[0.72rem] font-semibold ${isLiveInn ? 'bg-accent-wash text-accent' : 'bg-raised text-soft'}`}>
                    {isLiveInn ? 'Batting' : m.status === 'completed' ? 'Final' : `${k === '1' ? '1st' : '2nd'} inn.`}
                  </span>
                )}
              </span>
              <span className="mt-2 flex flex-wrap items-baseline gap-x-3">
                <span className="num text-4xl leading-none sm:text-[2.8rem]">{started ? `${i.runs}/${i.wickets}` : '–'}</span>
                <span className="text-soft text-sm font-medium">{started ? `${i.overs} ov · ${i.run_rate.toFixed(2)} rpo` : 'yet to bat'}</span>
              </span>
            </button>
          );
        })}
      </div>
      {m.result_text && <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xl font-bold"><span>{m.result_text}</span>{m.info?.player_of_match && m.status === 'completed' && <span className="text-willow inline-flex items-center gap-1.5 text-lg"><Award size={19} aria-hidden /> {m.info.player_of_match}</span>}</p>}

      {cursor != null && ball && <p className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ background: 'var(--willow-wash)' }}><span>This is the scorecard <b>as it stood at ball {ball.display_over}</b> of innings {ball.innings}.</span><button type="button" className="btn btn-main btn-small" onClick={goLive}>Back to live</button></p>}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {inn.legal_balls || active ? <Batting inn={inn} m={m} active={active && m.status !== 'completed'} open={setWho} /> : <Panel><Empty title="This innings has not started" /></Panel>}
          <Bowling inn={inn} m={m} active={active} open={setWho} />
          <Panel title="Playing elevens">
            <div className="grid gap-6 sm:grid-cols-2">
              {[m.team_a, m.team_b].map((t) => (
                <div key={t.name}>
                  <h3 className="mb-2 flex items-center gap-2"><i className="inline-block h-3.5 w-1.5 rounded-full" style={{ background: t.color }} />{t.name}</h3>
                  <ul className="space-y-0.5">{(m.squads?.[t.name] ?? []).map((p) => <li key={p.name} className="border-line flex justify-between gap-3 border-t py-1.5 text-sm first:border-0"><Name n={p.name} open={setWho} /><span className="lbl">{p.keeper ? 'WK' : { bat: 'Batter', wk: 'Batter', all: 'All-rounder', bowl: 'Bowler' }[p.role ?? 'bat']}</span></li>)}</ul>
                  {!m.squads?.[t.name]?.length && <p className="text-soft text-sm">Names appear as players bat or bowl.</p>}
                </div>
              ))}
            </div>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title="At a glance">
            <dl className="grid grid-cols-2 gap-2.5">
              <div className="kpi-tile"><dt className="lbl">Run rate</dt><dd className="num mt-0.5 text-2xl">{inn.run_rate.toFixed(2)}</dd></div>
              <div className="kpi-tile"><dt className="lbl">Powerplay ({inn.powerplay.from}–{inn.powerplay.to})</dt><dd className="num mt-0.5 text-2xl">{inn.powerplay.runs}/{inn.powerplay.wickets}</dd></div>
              <div className="kpi-tile"><dt className="lbl">Last {plural(last5.length || 5, 'over')}</dt><dd className="num mt-0.5 text-2xl">{last5.length ? `${inn.last_five.runs}/${inn.last_five.wickets}` : '–'}</dd></div>
              <div className="kpi-tile"><dt className="lbl">4s / 6s</dt><dd className="num mt-0.5 text-2xl">{inn.fours} / {inn.sixes}</dd></div>
              <div className="kpi-tile"><dt className="lbl">Dot balls</dt><dd className="num mt-0.5 text-2xl">{inn.dot_pct}%</dd></div>
              {active && m.projection
                ? <div className="kpi-tile"><dt className="lbl">Projected (est.)</dt><dd className="num mt-0.5 text-2xl">{m.projection.mid}</dd></div>
                : <div className="kpi-tile"><dt className="lbl">Extras</dt><dd className="num mt-0.5 text-2xl">{inn.extras}</dd></div>}
            </dl>
            {m.target_runs != null && key === '2' && (
              <dl className="border-line mt-3 border-t pt-2">
                <Row k="Target" v={m.target_runs} />
                {m.status === 'live' && <><Row k="Needed" v={`${plural(m.runs_needed ?? 0, 'run')} from ${plural(m.balls_remaining, 'ball')}`} /><Row k="Required rate" v={m.required_run_rate?.toFixed(2) ?? '–'} /></>}
              </dl>
            )}
          </Panel>
          <Panel title="Fall of wickets">
            {!inn.fall_of_wickets.length ? <p className="text-soft text-sm">No wicket has fallen.</p> : (
              <ol>{inn.fall_of_wickets.map((w) => {
                const b = balls.find((x) => x.seq === w.seq);
                return (
                  <li key={w.wicket} className="border-line flex items-center gap-3 border-t py-2.5 first:border-0">
                    <span className="num bg-raised rounded-lg px-2.5 py-1 text-base">{w.score}/{w.wicket}</span>
                    <span className="min-w-0 flex-1 text-sm"><b>{w.player}</b> ({w.player_runs})<span className="lbl block">{w.overs} overs</span></span>
                    {b && <Ball ball={b} onClick={() => { select(b.seq); navigate(`/m/${id}`); }} />}
                  </li>
                );
              })}</ol>
            )}
          </Panel>
          <Panel title="Partnerships">
            {inn.partnerships.length ? <><Partnerships inn={inn} /><p className="lbl mt-3">Blue and green are the two batters; grey is extras.</p></> : <p className="text-soft text-sm">The first stand starts with the first ball.</p>}
          </Panel>
          {summary && (
            <Panel title="Innings summary">
              <p className="font-semibold">{summary.headline}</p>
              <ul className="text-soft mt-2.5 space-y-1.5 text-sm">{summary.highlights.map((h) => <li key={h} className="bg-raised rounded-lg px-3 py-2">{h}</li>)}</ul>
              <p className="lbl mt-3">{summary.provider === 'match-data' ? 'Written from the scorecard' : `Written by AI (${summary.provider}) from the scorecard, numbers checked`}</p>
            </Panel>
          )}
          <Panel title="Match details">
            <dl><Row k="Series" v={m.series} /><Row k="Venue" v={m.venue} /><Row k="Toss" v={m.toss_text || '–'} />{m.info?.played_on && <Row k="Played on" v={new Date(m.info.played_on).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} />}{!!m.info?.umpires?.length && <Row k="Umpires" v={m.info.umpires.join(', ')} />}</dl>
            {m.attribution && <p className="lbl mt-2">{m.attribution}. {m.info?.source_url && <a className="underline" href={m.info.source_url} target="_blank" rel="noreferrer">Source</a>}</p>}
          </Panel>
        </div>
      </div>
      {who && <Profile name={who} m={m} onClose={() => setWho(null)} />}
    </div>
  );
};
