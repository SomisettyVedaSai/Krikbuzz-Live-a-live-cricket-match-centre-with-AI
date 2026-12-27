import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Award, Check, ImageDown, Lock, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { ballCard, shareCard } from '../lib/card';
import { plural, surname, timeAgo } from '../lib/format';
import { navigate } from '../lib/router';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import type { Badge, MomentItem, Poll } from '../types';
import { Ball, Bar, Empty, Panel } from '../ui/kit';

export const REACTIONS = ['🔥', '👏', '🏏', '😱', '❤️', '💥'];
const NAMES: Record<string, string> = { '🔥': 'Fire', '👏': 'Applause', '🏏': 'Bat', '😱': 'Shock', '❤️': 'Heart', '💥': 'Smash' };

export const Reactions: React.FC = () => {
  const { react, status } = useMatch();
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Send a reaction">
      {REACTIONS.map((e) => (
        <button key={e} type="button" className="bg-raised border-line grid size-12 place-items-center rounded-2xl border text-xl shadow-sm transition-all hover:-translate-y-0.5 hover:border-line-strong active:scale-90 disabled:opacity-45" aria-label={NAMES[e]} disabled={status !== 'live'} onClick={() => react(e)}>{e}</button>
      ))}
    </div>
  );
};

const Chat: React.FC = () => {
  const { id, chat, viewers, status } = useMatch();
  const { user, ask } = useSession();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentTimes, setSentTimes] = useState<number[]>([]);
  const [scrolledUp, setScrolledUp] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const near = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (el && near.current) { el.scrollTop = el.scrollHeight; setScrolledUp(false); }
    else if (chat.length) setScrolledUp(true);
  }, [chat.length]);
  useEffect(() => {
    if (!sentTimes.length) return;
    const t = window.setInterval(() => { setSentTimes((ts) => ts.filter((x) => Date.now() - x < 10000)); }, 1000);
    return () => window.clearInterval(t);
  }, [sentTimes.length]);
  const remaining = Math.max(0, 5 - sentTimes.filter((x) => Date.now() - x < 10000).length);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    if (!user) { ask('Sign in to join the chat.'); return; }
    setBusy(true); setError('');
    try {
      await api.sendChat(id, t);
      setText('');
      setSentTimes((ts) => [...ts.filter((x) => Date.now() - x < 10000), Date.now()]);
      near.current = true;
      setScrolledUp(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Message not sent. Try again.');
    } finally { setBusy(false); }
  };
  return (
    <Panel flush title="Match chat" aside={<span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs font-semibold">{status === 'live' && <span className="size-1.5 rounded-full bg-live-fill" />}{status === 'live' ? `${plural(viewers, 'fan')} here` : 'Reconnecting'}</span>}>
      <div className="relative">
        <div
          ref={box}
          className="h-[27rem] overflow-y-auto px-4 py-3"
          role="log"
          aria-label="Messages"
          onScroll={(e) => {
            const el = e.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            near.current = atBottom;
            if (atBottom) setScrolledUp(false);
          }}
        >
          {!chat.length ? <Empty title="No messages yet">Say something about the last ball.</Empty> : chat.map((m, i) => {
            const same = chat[i - 1]?.user_id === m.user_id, mine = m.user_id === user?.id;
            return (
              <div key={m.id} className={`${same ? 'mt-1' : 'mt-3.5 first:mt-0'} ${mine ? 'text-right' : ''}`}>
                {!same && (
                  <p className="lbl mb-0.5 text-xs">
                    <b className={mine ? 'text-accent' : 'text-ink'}>{mine ? 'You' : m.user_name}</b>
                    {m.user_role === 'admin' && <span className="bg-willow-wash text-willow ml-1.5 rounded px-1.5 py-0.5 text-[0.65rem] font-bold">Admin</span>}
                    <span className="ml-1.5">{timeAgo(m.created_at)}</span>
                  </p>
                )}
                <p className={`inline-block max-w-[85%] rounded-2xl px-3.5 py-2 text-left text-sm break-words ${mine ? 'bg-accent-fill rounded-br-sm text-white' : 'bg-raised border-line rounded-bl-sm border'}`}>{m.text}</p>
              </div>
            );
          })}
        </div>
        {scrolledUp && (
          <button
            type="button"
            onClick={() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; near.current = true; setScrolledUp(false); }}
            className="btn btn-main btn-small absolute right-4 bottom-3 shadow-xl"
          >
            <ArrowDown size={14} aria-hidden /> Latest messages
          </button>
        )}
      </div>
      <form onSubmit={send} className="border-line border-t p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[0.76rem] text-faint">
          <span className="inline-flex items-center gap-1"><ShieldCheck size={13} className="text-live" aria-hidden /> AI moderated</span>
          <span className="tnum">{remaining}/5 messages left in 10 s</span>
        </div>
        {user && (
          <div className="no-bar mb-2 flex gap-1.5 overflow-x-auto" aria-label="Quick chat replies">
            {['What a shot!', 'Huge over!', 'Need a wicket here', 'Great bowling'].map((q) => (
              <button key={q} type="button" onClick={() => setText(q)} className="chip !min-h-7 !px-2.5 !text-xs">{q}</button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <label className="flex-1"><span className="sr-only">Message</span><input className="field" value={text} maxLength={400} onChange={(e) => { setText(e.target.value); setError(''); }} placeholder={user ? 'Say something about the match…' : 'Sign in to chat'} /></label>
          <button type="submit" className="btn btn-main !px-3.5" aria-label="Send" disabled={busy || !text.trim()}><Send size={17} /></button>
        </div>
        {error && <p className="text-leather mt-2 text-sm font-medium" role="alert">{error}</p>}
      </form>
    </Panel>
  );
};

const Polls: React.FC = () => {
  const { id, bumps } = useMatch();
  const { user, ask, toast } = useSession();
  const [polls, setPolls] = useState<Poll[] | null>(null);
  const load = useCallback(() => api.polls(id).then((r) => setPolls(r.polls)).catch(() => setPolls((p) => p ?? [])), [id]);
  useEffect(() => { void load(); }, [load, bumps.polls, bumps.overs, user?.id]);
  const vote = async (p: Poll, o: string) => { if (!user) { ask('Sign in to vote.'); return; } try { await api.vote(id, p.key, o); } catch (e) { toast(e instanceof ApiError ? e.message : 'Vote not counted'); } void load(); };
  return (
    <Panel title="Live polls">
      {!polls ? <div className="skeleton h-40" /> : !polls.length ? <p className="text-soft text-sm">No poll is open.</p> : (
        <div className="space-y-6">
          {polls.map((p) => {
            const seen = !!p.mine || p.closed;
            return (
              <fieldset key={p.key}>
                <legend className="mb-2.5 text-sm font-bold">{p.question}</legend>
                <div className="space-y-2">
                  {p.options.map((o) => {
                    const pct = p.total ? Math.round((p.votes[o] / p.total) * 100) : 0;
                    const chosen = p.mine === o;
                    return (
                      <button key={o} type="button" disabled={seen} onClick={() => void vote(p, o)} className="relative block min-h-11 w-full overflow-hidden rounded-xl border px-3.5 text-left text-sm transition-colors enabled:hover:bg-raised" style={{ borderColor: chosen ? 'var(--accent)' : 'var(--line-strong)' }}>
                        {seen && <span className="absolute inset-y-0 left-0 transition-[width] duration-500" style={{ width: `${pct}%`, background: chosen ? 'var(--accent-wash)' : 'var(--raised)' }} />}
                        <span className="relative flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1.5 font-medium">{chosen && <Check size={14} className="text-accent" aria-hidden />}{o}{chosen && <span className="text-soft"> (your vote)</span>}</span>
                          {seen && <b className="tnum">{pct}%</b>}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="lbl mt-2">{plural(p.total, 'vote')}{p.closed ? ', closed' : ''}{p.answer ? `. ${p.answer} won` : ''}{p.note ? `. ${p.note}` : ''}</p>
              </fieldset>
            );
          })}
        </div>
      )}
    </Panel>
  );
};

const PlayerBattle: React.FC = () => {
  const { live } = useMatch();
  const [pick, setPick] = useState<[string, string]>(['', '']);
  const all = useMemo(() => (live ? (['1', '2'] as const).flatMap((k) => live.innings[k].batting_card.filter((b) => b.balls)) : []), [live]);
  if (all.length < 2) return null;
  const top = [...all].sort((x, y) => y.runs - x.runs);
  const [a, b] = [all.find((x) => x.name === pick[0]) ?? top[0], all.find((x) => x.name === pick[1]) ?? top.find((x) => x.name !== (pick[0] || top[0].name))!];
  const rows: Array<[string, number, number]> = [['Runs', a.runs, b.runs], ['Balls', a.balls, b.balls], ['Strike rate', a.strike_rate, b.strike_rate], ['Fours', a.fours, b.fours], ['Sixes', a.sixes, b.sixes], ['Dot balls', a.dots, b.dots]];
  return (
    <Panel title="Batter vs batter">
      <div className="grid grid-cols-2 gap-2.5">{[a, b].map((x, i) => <label key={i}><span className="sr-only">Batter {i + 1}</span><select className="field" value={x.name} onChange={(e) => setPick((p) => (i ? [p[0] || a.name, e.target.value] : [e.target.value, p[1] || b.name]))}>{all.map((o) => <option key={o.name}>{o.name}</option>)}</select></label>)}</div>
      <dl className="mt-3">{rows.map(([k, x, y]) => <div key={k} className="border-line grid grid-cols-[3.6rem_1fr_3.6rem] items-center gap-2 border-t py-2.5 first:border-0"><dd className={`num text-xl ${x > y ? 'text-accent' : 'text-faint'}`}>{x}</dd><dt className="text-soft text-center text-sm font-semibold">{k}</dt><dd className={`num text-right text-xl ${y > x ? 'text-accent' : 'text-faint'}`}>{y}</dd></div>)}</dl>
    </Panel>
  );
};

export const Moments: React.FC = () => {
  const { user, ask, toast } = useSession();
  const [list, setList] = useState<MomentItem[] | null>(null);
  const load = useCallback(() => { if (user) api.moments().then((r) => setList(r.moments)).catch(() => setList((l) => l ?? [])); else setList(null); }, [user]);
  useEffect(load, [load]);
  const card = async (m: MomentItem) => { try { if ((await shareCard(ballCard(m.ball, m.match_title, '#0e6245', m.mode), `krikbuzz-${m.match_id}-${m.seq}`, `${location.origin}/m/${m.match_id}?ball=${m.seq}`)) === 'saved') toast('Picture saved to your downloads'); } catch { toast('Could not make the picture'); } };
  return (
    <Panel flush title="Your saved moments">
      {!user ? <Empty title="Keep the balls you want to remember" action={<button type="button" className="btn btn-main" onClick={() => ask('Sign in to keep moments.')}>Sign in</button>}>Press the bookmark under the 3D view to save one.</Empty>
        : !list ? <div className="skeleton m-4 h-24" />
          : !list.length ? <Empty title="No moments saved">Press the bookmark under the 3D view and the ball will be kept here.</Empty>
            : (
              <ul className="max-h-[30rem] overflow-y-auto">
                {list.map((m) => (
                  <li key={m.id} className="border-line flex items-start gap-3 border-t px-4 py-3 first:border-t-0">
                    <Ball ball={m.ball} />
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => navigate(`/m/${m.match_id}?ball=${m.seq}`)}>
                      <span className="line-clamp-2 text-sm font-medium">{m.ball.commentary}</span>
                      <span className="lbl mt-0.5 block">{m.match_title}, {m.ball.display_over}. {surname(m.ball.bowler)} to {surname(m.ball.batsman)}</span>
                    </button>
                    <span className="flex shrink-0">
                      <button type="button" className="icon-btn !size-9" aria-label="Make a picture to share" title="Make a picture" onClick={() => void card(m)}><ImageDown size={17} /></button>
                      <button type="button" className="icon-btn !size-9" aria-label="Remove" title="Remove" onClick={() => void api.deleteMoment(m.id).then(load)}><Trash2 size={16} /></button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
    </Panel>
  );
};

export const Badges: React.FC = () => {
  const { user } = useSession();
  const { bumps } = useMatch();
  const [list, setList] = useState<Badge[] | null>(null);
  useEffect(() => { if (user) api.badges().then((r) => setList(r.badges)).catch(() => {}); }, [user, bumps.picks, bumps.polls]);
  if (!user || !list) return null;
  return (
    <Panel title="Badges" aside={<span className="lbl font-semibold">{list.filter((b) => b.earned).length}/{list.length} earned</span>}>
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {list.map((b) => (
          <li key={b.name} className="kpi-tile" style={b.earned ? { borderColor: 'color-mix(in srgb, var(--willow) 45%, transparent)', background: 'var(--willow-wash)' } : undefined}>
            <p className={`flex items-center gap-1.5 text-sm font-bold ${b.earned ? 'text-willow' : ''}`}>
              {b.earned ? <Award size={15} aria-hidden /> : <Lock size={13} className="text-faint" aria-label="Not earned yet" />}
              {b.name}
            </p>
            <p className="lbl mt-0.5 text-xs">{b.how}</p>
            {!b.earned && <div className="mt-2 flex items-center gap-2"><Bar value={(b.progress / b.target) * 100} label={`${b.progress} of ${b.target}`} /><span className="tnum lbl">{b.progress}/{b.target}</span></div>}
          </li>
        ))}
      </ul>
    </Panel>
  );
};

export const Fans: React.FC = () => (
  <div className="mx-auto max-w-[88rem] px-4 py-6 sm:px-6 lg:py-8">
    <h1 className="mb-4">Fan zone</h1>
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-4"><Chat /><Panel title="React live"><Reactions /><p className="lbl mt-2">Everyone watching this match sees it float past.</p></Panel><Moments /></div>
      <div className="space-y-4"><Polls /><PlayerBattle /><Badges /></div>
    </div>
  </div>
);
