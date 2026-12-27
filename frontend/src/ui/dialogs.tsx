import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Radio, Shield, Sparkles, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { shareCard } from '../lib/card';
import { inkOn, teamOf } from '../lib/format';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import { Dialog, Segmented } from './kit';

export const SignIn: React.FC = () => {
  const { dialog, close, signIn, signUp } = useSession();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { if (mode === 'in') await signIn(f.email, f.password); else await signUp(f.email, f.password, f.name); setF({ name: '', email: '', password: '' }); setShowPw(false); } catch (x) { setError(x instanceof ApiError ? x.message : 'Something went wrong. Try again.'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={dialog.open} onClose={() => { close(); setError(''); setShowPw(false); }} title={mode === 'in' ? 'Sign in' : 'Create an account'}>
      {dialog.reason && <p className="text-soft mb-4 text-sm">{dialog.reason}</p>}
      <Segmented label="Account" value={mode} onChange={(m) => { setMode(m); setError(''); }} options={[{ id: 'in', label: 'Sign in' }, { id: 'up', label: 'New account' }]} />
      <form onSubmit={go} className="mt-4 space-y-3.5">
        {mode === 'up' && <label className="block"><span className="mb-1 block text-sm font-medium">Name others will see</span><input className="field" required minLength={2} maxLength={40} autoComplete="nickname" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>}
        <label className="block"><span className="mb-1 block text-sm font-medium">Email</span><input className="field" type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Password{mode === 'up' && <span className="text-faint font-normal">, 6 characters or more</span>}</span>
          <span className="relative block">
            <input className="field !pr-11" type={showPw ? 'text' : 'password'} required minLength={mode === 'up' ? 6 : 1} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            <button type="button" className="icon-btn absolute top-1/2 right-1 !size-8 -translate-y-1/2" aria-pressed={showPw} aria-label={showPw ? 'Hide characters' : 'Reveal characters'} title="Show or hide password" onClick={() => setShowPw((v) => !v)}>{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </span>
        </label>
        {error && <p className="text-leather text-sm font-medium" role="alert">{error}</p>}
        <button type="submit" className="btn btn-main w-full" disabled={busy}>{busy ? 'One moment' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
      </form>
      <p className="lbl mt-4 flex items-center gap-1.5 text-xs"><Shield size={13} className="text-accent shrink-0" aria-hidden />Passwords are hashed server-side. Roles are strictly enforced.</p>
    </Dialog>
  );
};

export const InningsDialog: React.FC = () => {
  const { summary: s, dismissSummary, live, id } = useMatch();
  const { toast } = useSession();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [s]);
  if (!s || !live) return null;
  const team = teamOf(live, s.batting_team);
  const card = async () => {
    const done = await shareCard({
      heading: s.batting_team,
      body: s.headline,
      score: s.score_line.match(/\d+\/\d+/)?.[0] ?? '',
      footer: live.title,
      colour: team.color,
      source: live.mode === 'simulated' ? 'Simulated match' : 'Data: Cricsheet',
    }, `krikbuzz-${id}-innings-${s.innings}`, `${location.origin}/m/${id}/scorecard`).catch(() => null);
    if (done === 'saved') toast('Picture saved to your downloads');
  };
  if (!open) {
    return (
      <div className="panel fixed right-3 bottom-20 left-3 z-40 flex items-center gap-3 p-3 shadow-xl sm:left-auto sm:w-[27.5rem] lg:bottom-5" role="status">
        <span className="num shrink-0 rounded-lg px-2.5 py-1 text-lg" style={{ background: team.color, color: inkOn(team.color) }}>{s.score_line.match(/\d+\/\d+/)?.[0]}</span>
        <p className="min-w-0 flex-1 text-sm leading-snug font-medium">{s.headline}</p>
        <button type="button" className="btn btn-main btn-small" onClick={() => setOpen(true)}>Summary</button>
        <button type="button" className="icon-btn !size-8" aria-label="Dismiss" onClick={dismissSummary}><X size={16} /></button>
      </div>
    );
  }
  return (
    <Dialog open onClose={dismissSummary} title={`End of innings ${s.innings}`}>
      <div className="rounded-xl p-4" style={{ background: team.color, color: inkOn(team.color) }}>
        <p className="font-bold">{s.batting_team}</p>
        <p className="num mt-0.5 text-3xl">{s.score_line}</p>
      </div>
      <p className="mt-4 text-lg font-semibold">{s.headline}</p>
      <ul className="text-soft mt-3 space-y-2">{s.highlights.map((h) => <li key={h} className="bg-raised rounded-lg px-3.5 py-2.5 text-sm">{h}</li>)}</ul>
      {s.top_performer && <p className="mt-4 text-sm"><b>Standout:</b> {s.top_performer}</p>}
      <p className="lbl mt-4 flex items-center gap-1.5 text-xs"><Sparkles size={13} className="text-accent shrink-0" aria-hidden />{s.provider === 'match-data' ? 'Written from the scorecard.' : `Written by AI (${s.provider}) from the scorecard, numbers checked.`}</p>
      <div className="mt-5 flex flex-wrap gap-2"><button type="button" className="btn btn-main" onClick={() => void card()}>Save as a picture</button><button type="button" className="btn" onClick={dismissSummary}>Close</button></div>
    </Dialog>
  );
};

const BALLS: Array<{ label: string; tone: 'base' | 'four' | 'six' | 'extra' | 'wkt'; body: Parameters<typeof api.simulate>[1] }> = [
  { label: 'Dot ball', tone: 'base', body: { runs: 0 } },
  { label: 'Single', tone: 'base', body: { runs: 1 } },
  { label: 'Four', tone: 'four', body: { runs: 4 } },
  { label: 'Six', tone: 'six', body: { runs: 6 } },
  { label: 'Wide', tone: 'extra', body: { extra_type: 'wide' } },
  { label: 'No-ball', tone: 'extra', body: { extra_type: 'noball' } },
  { label: 'Bowled', tone: 'wkt', body: { wicket: true, wicket_type: 'bowled' } },
  { label: 'Caught', tone: 'wkt', body: { wicket: true, wicket_type: 'caught' } },
  { label: 'LBW', tone: 'wkt', body: { wicket: true, wicket_type: 'lbw' } },
  { label: 'Run out', tone: 'wkt', body: { wicket: true, wicket_type: 'runout' } },
  { label: 'Stumped', tone: 'wkt', body: { wicket: true, wicket_type: 'stumped' } },
];
const TONE_STYLE = {
  base: undefined,
  four: { borderColor: 'color-mix(in srgb, var(--four) 50%, transparent)', color: 'var(--four)' },
  six: { borderColor: 'color-mix(in srgb, var(--accent) 50%, transparent)', color: 'var(--accent)' },
  extra: { borderColor: 'color-mix(in srgb, var(--willow) 50%, transparent)', color: 'var(--willow)' },
  wkt: { borderColor: 'color-mix(in srgb, var(--leather) 50%, transparent)', color: 'var(--leather)' },
};
const STORIES = [
  { id: 'boundary-burst', label: 'Boundary burst' },
  { id: 'collapse', label: 'Batting collapse' },
  { id: 'extras-lesson', label: 'Every kind of extra' },
  { id: 'every-dismissal', label: 'Every kind of dismissal' },
];

export const AdminDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { id, live } = useMatch();
  const { toast } = useSession();
  const [busy, setBusy] = useState(false);
  if (!live) return null;
  const run = async (body: Parameters<typeof api.simulate>[1], done: string) => { setBusy(true); try { await api.simulate(id, body); toast(done); } catch (e) { toast(e instanceof ApiError ? e.message : 'It did not work'); } finally { setBusy(false); } };
  const real = live.mode !== 'simulated';
  return (
    <Dialog open={open} onClose={onClose} title="Match controls" wide>
      <div className="bg-raised flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm">
        <span className="inline-flex items-center gap-2 font-semibold"><Radio size={15} className="text-accent" aria-hidden />{live.title}</span>
        <span className="num text-base">{live.score.runs}/{live.score.wickets} ({live.score.overs})</span>
      </div>
      <p className="text-soft mt-3 text-sm">{live.mode === 'live' ? 'A real live match can only be watched.' : real ? 'A real match being replayed. You can pause it, move it on or start again, but not change what happened.' : 'Every ball you add goes through the same scorer and WebSocket hub as the rest.'}</p>
      {live.mode !== 'live' && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-main" disabled={busy} onClick={() => void run({ action: live.is_paused ? 'resume' : 'pause' }, live.is_paused ? 'Play resumed' : 'Play paused')}>{live.is_paused ? 'Resume play' : 'Pause play'}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void run({ action: 'bowl', count: 1 }, 'Ball bowled')}>Bowl next ball</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void run({ action: 'complete_over' }, 'Over completed')}>Finish the over</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void run({ action: 'reset' }, 'Match restarted')}>Start again</button>
        </div>
      )}
      {!real && (
        <>
          <h3 className="mt-6 mb-2.5">Bowl a particular ball</h3>
          <div className="flex flex-wrap gap-2">
            {BALLS.map((b) => <button key={b.label} type="button" className="btn btn-small" style={TONE_STYLE[b.tone]} disabled={busy} onClick={() => void run({ action: 'bowl', ...b.body }, `${b.label} added`)}>{b.label}</button>)}
          </div>
          <h3 className="mt-6 mb-2.5">Play out a passage</h3>
          <div className="flex flex-wrap gap-2">
            {STORIES.map((s) => <button key={s.id} type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ action: 'scenario', scenario: s.id }, `${s.label} played`)}>{s.label}</button>)}
          </div>
        </>
      )}
    </Dialog>
  );
};

const SHORTCUTS: Array<{ group: string; items: Array<{ keys: string[]; label: string }> }> = [
  { group: '3D Match Centre', items: [{ keys: ['←', '→'], label: 'Step to previous or next ball' }, { keys: ['R'], label: 'Replay the current ball' }, { keys: ['C'], label: 'Cycle camera angle' }, { keys: ['L'], label: 'Jump back to live' }] },
  { group: 'Super Over', items: [{ keys: ['←', '→'], label: 'Aim shot around the field' }, { keys: ['↑', '↓'], label: 'Switch ground vs lofted' }, { keys: ['Space'], label: 'Bowl delivery / swing bat' }] },
  { group: 'Navigation', items: [{ keys: ['←', '→'], label: 'Turn Match Story cards' }, { keys: ['?'], label: 'Toggle this guide' }, { keys: ['Esc'], label: 'Close open dialog or menu' }] },
];

export const ShortcutsDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => (
  <Dialog open={open} onClose={onClose} title="Keyboard shortcuts">
    <div className="space-y-5">
      {SHORTCUTS.map((sec) => (
        <div key={sec.group}>
          <h3 className="text-soft mb-2 text-sm font-semibold">{sec.group}</h3>
          <ul className="rule border-line rounded-xl border">
            {sec.items.map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-sm">
                <span>{item.label}</span>
                <span className="flex shrink-0 items-center gap-1">{item.keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  </Dialog>
);
