/** One match, one source of truth. Every screen reads this; nothing keeps its own score.
 *
 *  `live` is the match now. `cursor` is the ball being looked at, or null while following live.
 *  `view` is what screens should show: the live match, or the match exactly as it stood after `cursor`.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { isKey } from '../lib/format';
import { loadOfflineBalls, loadOfflineSnapshot, saveOfflineBalls, saveOfflineSnapshot } from '../lib/storage';
import { MatchSocketClient, type WsStatus } from '../lib/ws';
import type { BallEvent, ChatMsg, InningsSummaryData, MatchSnapshot } from '../types';

type Listener = (event: any) => void;
export interface MatchState {
  id: string;
  live: MatchSnapshot | null;
  view: MatchSnapshot | null;
  balls: BallEvent[];
  ball: BallEvent | null;
  cursor: number | null;
  status: WsStatus;
  rtt: number | null;
  delivery: number | null;
  viewers: number;
  stale: boolean;
  error: string | null;
  notFound: boolean;
  chat: ChatMsg[];
  missed: BallEvent[];
  summary: InningsSummaryData | null;
  reel: { seqs: number[]; index: number; title: string } | null;
  replayNonce: number;
  /** Counters: a screen refetches its own data when its number changes. */
  bumps: { picks: number; polls: number; overs: number };
  select: (seq: number) => void;
  step: (by: 1 | -1) => void;
  goLive: () => void;
  playReel: (seqs: number[], title: string) => void;
  reelNext: () => void;
  dismissMissed: () => void;
  dismissSummary: () => void;
  react: (emoji: string) => void;
  on: (f: Listener) => () => void;
}

const Ctx = createContext<MatchState | null>(null);
export function useMatch(): MatchState {
  const m = useContext(Ctx);
  if (!m) throw new Error('useMatch needs a MatchProvider');
  return m;
}

export const MatchProvider: React.FC<{ id: string; initialBall?: number | null; children: React.ReactNode }> = ({ id, initialBall = null, children }) => {
  const [live, setLive] = useState<MatchSnapshot | null>(() => loadOfflineSnapshot(id));
  const [past, setPast] = useState<MatchSnapshot | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>(() => loadOfflineBalls(id).balls);
  const [kept, setKept] = useState<BallEvent[] | null>(null); // the finished match, while someone is still looking at it
  const [cursor, setCursor] = useState<number | null>(initialBall);
  const [status, setStatus] = useState<WsStatus>('connecting');
  const [rtt, setRtt] = useState<number | null>(null);
  const [delivery, setDelivery] = useState<number | null>(null);
  const [viewers, setViewers] = useState(0);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [missed, setMissed] = useState<BallEvent[]>([]);
  const [summary, setSummary] = useState<InningsSummaryData | null>(null);
  const [reel, setReel] = useState<MatchState['reel']>(null);
  const [replayNonce, setNonce] = useState(0);
  const [bumps, setBumps] = useState({ picks: 0, polls: 0, overs: 0 });

  const lastSeq = useRef(0);
  const loop = useRef(0);
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const ballsRef = useRef(balls);
  ballsRef.current = balls;
  const catching = useRef<{ until: number; got: BallEvent[] } | null>(null);
  const socket = useRef<MatchSocketClient | null>(null);
  const listeners = useRef(new Set<Listener>());

  const on = useCallback((f: Listener) => { listeners.current.add(f); return () => { listeners.current.delete(f); }; }, []);
  const bump = useCallback((k: keyof MatchState['bumps']) => setBumps((b) => ({ ...b, [k]: b[k] + 1 })), []);

  useEffect(() => {
    let gone = false;
    let retry = 0;

    const newLoop = (n: number) => {
      if (cursorRef.current != null) setKept((k) => k ?? ballsRef.current);
      loop.current = n;
      setBalls([]);
      bump('picks');
      bump('polls');
    };

    const receive = (m: any) => {
      if (gone) return;
      switch (m.type) {
        case 'connected':
          if (typeof m.viewers === 'number') setViewers(m.viewers);
          catching.current = m.replay_count > 0 && ballsRef.current.length ? { until: m.last_seq, got: [] } : null;
          return;
        case 'viewers': setViewers(m.viewers); return;
        case 'ball': {
          const b = m as BallEvent;
          if (b.seq <= lastSeq.current) return;
          lastSeq.current = b.seq;
          if (b.loop_number !== loop.current) newLoop(b.loop_number);
          if (typeof m.server_ts_ms === 'number' && !b.replayed) setDelivery(Math.max(0, Date.now() - m.server_ts_ms));
          setBalls((prev) => { const next = [...prev, b]; saveOfflineBalls(id, next, b.seq); return next; });
          if (catching.current && b.replayed) {
            catching.current.got.push(b);
            if (b.seq >= catching.current.until) {
              const got = catching.current.got.filter((x) => x.loop_number === b.loop_number);
              if (got.length >= 4) setMissed(got);
              catching.current = null;
              void api.getMatch(id).then((s) => { if (!gone) { setLive(s); saveOfflineSnapshot(id, s); } }).catch(() => {});
            }
          }
          break;
        }
        case 'score_update':
        case 'innings_start':
          setLive((prev) => {
            const next = { ...prev, ...m.snapshot, innings: { ...prev?.innings, ...m.snapshot.innings } } as MatchSnapshot;
            saveOfflineSnapshot(id, next);
            return next;
          });
          if (m.type === 'innings_start') { bump('overs'); bump('picks'); }
          else if (m.snapshot.over_complete || m.snapshot.status !== 'live') { bump('overs'); bump('picks'); }
          break;
        case 'match_reset':
          if (m.loop_number !== loop.current) newLoop(m.loop_number);
          setLive((prev) => ({ ...prev, ...m.snapshot, innings_summaries: [] }) as MatchSnapshot);
          setMissed([]);
          bump('overs');
          break;
        case 'commentary_update':
          setBalls((prev) => prev.map((b) => (b.seq === m.seq ? { ...b, commentary: m.commentary, commentary_provider: m.commentary_provider, commentary_ready: true } : b)));
          break;
        case 'ball_updated': setBalls((prev) => prev.map((b) => (b.seq === m.ball.seq ? m.ball : b))); break;
        case 'chat': setChat((prev) => (prev.some((c) => c.id === m.id) ? prev : [...prev.slice(-120), m as ChatMsg])); break;
        case 'predictions_scored': bump('picks'); break;
        case 'poll_update': bump('polls'); break;
        case 'innings_summary': {
          const s = m as InningsSummaryData;
          setLive((prev) => (prev ? { ...prev, innings_summaries: [...(prev.innings_summaries ?? []).filter((x) => x.innings !== s.innings), s] } : prev));
          setSummary(s);
          break;
        }
        default: break;
      }
      listeners.current.forEach((f) => f(m));
    };

    const start = async () => {
      try {
        const [snap, feed] = await Promise.all([api.getMatch(id), api.getBalls(id, 0, true)]);
        if (gone) return;
        const last = feed.balls.length ? feed.balls[feed.balls.length - 1].seq : feed.last_seq;
        const before = loadOfflineBalls(id);
        const back = feed.balls.filter((b) => b.seq > before.lastSeq);
        // Back within the same match after a while: offer the moments that went by
        if (before.balls.length && back.length >= 6 && before.balls[before.balls.length - 1].loop_number === snap.loop_number) setMissed(back);
        lastSeq.current = last;
        loop.current = snap.loop_number;
        setLive(snap);
        setBalls(feed.balls);
        setViewers(snap.viewers ?? 0);
        setStale(false);
        setError(null);
        saveOfflineSnapshot(id, snap);
        saveOfflineBalls(id, feed.balls, last);
        void api.getChat(id).then((r) => { if (!gone) setChat(r.messages); }).catch(() => {});
      } catch (e: any) {
        if (gone) return;
        if (e.status === 404) { setNotFound(true); return; }
        setStale(true);
        const cached = loadOfflineBalls(id);
        if (!loadOfflineSnapshot(id)) setError(e.message);
        lastSeq.current = cached.lastSeq;
        loop.current = cached.balls[cached.balls.length - 1]?.loop_number ?? 0;
        if (!cached.balls.length) { retry = window.setTimeout(start, 4000); return; }
      }
      const client = new MatchSocketClient(id, {
        onStatus: (s) => { if (!gone) { setStatus(s); if (s === 'live') setStale(false); } },
        onLatency: (r) => { if (r > 0) setRtt(r); },
        onInstance: () => {},
        getLastSeq: () => lastSeq.current,
        onMessage: receive,
      });
      socket.current = client;
      client.start();
    };
    void start();
    return () => { gone = true; clearTimeout(retry); socket.current?.stop(); socket.current = null; };
  }, [id, bump]);

  // The scorecard for the ball being looked at comes from the server, so it is computed by the same engine
  useEffect(() => {
    if (cursor == null) { setPast(null); return; }
    let gone = false;
    const t = window.setTimeout(() => {
      api.getMatch(id, cursor).then((s) => { if (!gone) setPast(s); }).catch((e) => { if (!gone && e.status === 404) { setCursor(null); setKept(null); } });
    }, 90);
    return () => { gone = true; clearTimeout(t); };
  }, [id, cursor]);

  const shown = cursor != null && kept ? kept : balls;
  const ball = useMemo(() => (cursor == null ? balls[balls.length - 1] ?? null : shown.find((b) => b.seq === cursor) ?? null), [balls, shown, cursor]);

  // A shared link can point at a ball from an earlier run of the match: fetch that ball on its own
  useEffect(() => {
    if (cursor == null || ball || !balls.length) return;
    api.getBalls(id, cursor - 1).then((r) => {
      const first = r.balls[0];
      if (first?.seq === cursor) setKept(r.balls.filter((b) => b.loop_number === first.loop_number)); else setCursor(null);
    }).catch(() => setCursor(null));
  }, [id, cursor, ball, balls.length]);

  const select = useCallback((seq: number) => { setReel(null); setCursor(seq); setNonce((n) => n + 1); }, []);
  const goLive = useCallback(() => { setReel(null); setKept(null); setCursor(null); setNonce((n) => n + 1); }, []);
  const step = useCallback((by: 1 | -1) => {
    setReel(null);
    const list = cursorRef.current != null && kept ? kept : ballsRef.current;
    const at = cursorRef.current ?? list[list.length - 1]?.seq;
    const i = list.findIndex((b) => b.seq === at);
    const next = list[i + by];
    if (next) { setCursor(next.seq); setNonce((n) => n + 1); } else if (by === 1) goLive();
  }, [kept, goLive]);
  const playReel = useCallback((seqs: number[], title: string) => { if (seqs.length) { setReel({ seqs, index: 0, title }); setCursor(seqs[0]); setNonce((n) => n + 1); setMissed([]); } }, []);
  const reelNext = useCallback(() => setReel((r) => {
    if (!r) return r;
    if (r.index + 1 >= r.seqs.length) return null;
    setCursor(r.seqs[r.index + 1]);
    setNonce((n) => n + 1);
    return { ...r, index: r.index + 1 };
  }), []);
  const react = useCallback((emoji: string) => socket.current?.sendReaction(emoji), []);

  const view = cursor == null ? live : past ? { ...past, squads: past.squads ?? live?.squads } : live;
  const value: MatchState = {
    id, live, view, balls: shown, ball, cursor, status, rtt, delivery, viewers, stale, error, notFound, chat, missed, summary, reel, replayNonce, bumps,
    select, step, goLive, playReel, reelNext, react, on, dismissMissed: () => setMissed([]), dismissSummary: () => setSummary(null),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const keyBalls = (balls: BallEvent[], limit = 6): number[] =>
  balls.filter(isKey).sort((a, b) => Number(b.is_wicket) * 3 + b.runs_bat - (Number(a.is_wicket) * 3 + a.runs_bat)).slice(0, limit).sort((a, b) => a.seq - b.seq).map((b) => b.seq);
