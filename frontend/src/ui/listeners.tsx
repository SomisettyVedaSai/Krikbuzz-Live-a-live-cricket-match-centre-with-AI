/** Things that react to the match without being a screen: radio, alerts, floating emoji. */
import React, { useEffect, useRef, useState } from 'react';
import { hindiLine, isKey, plural } from '../lib/format';
import { getPrefs } from '../lib/prefs';
import { showLocalNotification } from '../lib/push';
import { speakText, speaking, stopSpeaking } from '../lib/sound';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import type { BallEvent, MatchSnapshot } from '../types';

const say = (b: BallEvent) => {
  const { radio, language } = getPrefs();
  if (!radio) return;
  if (speaking() && !isKey(b)) return; // never talk over a line, except for something bigger
  if (language === 'hi') speakText(hindiLine(b), 1.05, 'hi-IN');
  else speakText(b.commentary, 1.12);
};

export const Radio: React.FC<{ withStage: boolean }> = ({ withStage }) => {
  const { on } = useMatch();
  useEffect(() => {
    // Beside the 3D view the voice waits for the ball to be played out; elsewhere it follows the feed
    const played = (e: Event) => say((e as CustomEvent<BallEvent>).detail);
    if (withStage) { window.addEventListener('kb:result', played); return () => { window.removeEventListener('kb:result', played); stopSpeaking(); }; }
    const off = on((m) => { if (m.type === 'ball' && !m.replayed) say(m as BallEvent); });
    return () => { off(); stopSpeaking(); };
  }, [on, withStage]);
  return null;
};

export const Alerts: React.FC<{ onStage: boolean }> = ({ onStage }) => {
  const { on, id } = useMatch();
  const { user, toast } = useSession();
  const seen = useRef<Record<string, number>>({});
  useEffect(() => { seen.current = {}; }, [id]);
  useEffect(() => on((m) => {
    const { alerts } = getPrefs();
    // On screen it is a short message; in the background it is a notification
    const tell = (head: string, body: string, tag: string, seq?: number) => {
      if (document.hidden) {
        if (alerts.on) showLocalNotification(head, body, tag, { matchId: id, ...(seq ? { seq } : {}) });
      } else {
        toast(`${head}. ${body}`);
      }
    };
    if (m.type === 'predictions_scored') {
      const mine = user && m.results.find((r: { user_id: number }) => r.user_id === user.id);
      if (mine && (alerts.picks || !alerts.on)) tell(mine.points_awarded ? `Your pick scored ${mine.points_awarded}` : 'Your pick missed', `Over ${m.over} brought ${plural(mine.actual_runs, 'run')}`, `kb-${id}-pick-${m.over}`);
    }
    if (m.type === 'ball' && !m.replayed && alerts.on) {
      const kind = m.is_wicket ? 'wicket' : m.runs_bat === 6 ? 'six' : m.runs_bat === 4 ? 'four' : null;
      if (kind && alerts[kind] && (document.hidden || !onStage)) tell(kind === 'wicket' ? `Wicket: ${m.dismissed_player}` : kind === 'six' ? `Six by ${m.batsman}` : `Four by ${m.batsman}`, `${m.batting_team} ${m.score_runs}/${m.score_wickets}`, `kb-${id}-${m.seq}`, m.seq);
    }
    if (m.type === 'score_update') {
      for (const b of (m.snapshot as MatchSnapshot).on_crease ?? []) {
        const before = seen.current[b.name];
        const mark = [100, 50].find((x) => b.runs >= x && before != null && before < x);
        seen.current[b.name] = b.runs;
        if (mark && alerts.milestones) tell(`${mark === 100 ? 'Hundred' : 'Fifty'} for ${b.name}`, `${b.runs} off ${b.balls}`, `kb-${id}-${b.name}-${mark}`);
      }
    }
    if (m.type === 'match_reset') seen.current = {};
  }), [on, user, toast, id, onStage]);
  return null;
};

export const FloatingReactions: React.FC = () => {
  const { on } = useMatch();
  const [list, setList] = useState<Array<{ id: number; emoji: string; x: number }>>([]);
  const n = useRef(0);
  useEffect(() => on((m) => { if (m.type === 'reaction') setList((l) => [...l.slice(-18), { id: ++n.current, emoji: m.emoji, x: 4 + Math.random() * 20 }]); }), [on]);
  return <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 h-0" aria-hidden="true">{list.map((r) => <span key={r.id} className="rise absolute bottom-0 text-3xl" style={{ right: `${r.x}%` }} onAnimationEnd={() => setList((l) => l.filter((x) => x.id !== r.id))}>{r.emoji}</span>)}</div>;
};
