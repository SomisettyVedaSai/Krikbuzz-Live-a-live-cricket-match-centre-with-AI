import { Award, BellRing, Download, RotateCcw, Shield, User as UserIcon } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { setPrefs, usePrefs, type DevicePrefs } from '../lib/prefs';
import { usePwaInstall } from '../lib/pwa';
import { getPushStatus, sendTestPush, subscribeToPush, unsubscribePush, type PushState } from '../lib/push';
import { lastMatch, useRooms } from '../lib/rooms';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import type { Prefs } from '../types';
import { Link, Panel, Segmented } from '../ui/kit';
import { Badges, Moments } from './Fans';

const Setting: React.FC<{ title: string; text?: React.ReactNode; children: React.ReactNode }> = ({ title, text, children }) => (
  <div className="border-line flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t py-3.5 first:border-0 first:pt-0">
    <div className="min-w-48 flex-1"><p className="font-semibold">{title}</p>{text && <p className="text-soft max-w-[56ch] text-xs leading-relaxed">{text}</p>}</div>
    {children}
  </div>
);
const Toggle: React.FC<{ on: boolean; set: (v: boolean) => void; label: string }> = ({ on, set, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} className="relative h-10 w-13 shrink-0">
    <span className="absolute inset-x-0 top-1.5 h-7 rounded-full transition-colors" style={{ background: on ? 'var(--accent-hi)' : 'var(--line-strong)' }} />
    <span className="absolute top-1/2 left-1 size-5 rounded-full bg-white shadow transition-transform" style={{ transform: `translate(${on ? 24 : 0}px, -50%)` }} />
  </button>
);

export const Profile: React.FC = () => {
  const { user, ask, signOut, update, toast } = useSession();
  const { live } = useMatch();
  const { rooms } = useRooms();
  const p = usePrefs();
  const pwa = usePwaInstall();
  const [mine, setMine] = useState<Prefs>(user?.prefs ?? {});
  const [busy, setBusy] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [pushState, setPushState] = useState<PushState | null>(null);
  const [stats, setStats] = useState<{ points: number; exact: number; badges: number; totalBadges: number; moments: number } | null>(null);
  useEffect(() => { setMine(user?.prefs ?? {}); }, [user]);
  useEffect(() => {
    if (!p.alerts.on) { setPushState(null); return; }
    let gone = false;
    void getPushStatus().then((st) => { if (!gone) setPushState(st); });
    return () => { gone = true; };
  }, [p.alerts.on]);
  useEffect(() => {
    if (!user) { setStats(null); return; }
    let gone = false;
    void Promise.all([api.badges().catch(() => null), api.moments().catch(() => null)]).then(([b, m]) => {
      if (gone) return;
      setStats({
        points: b?.points ?? 0,
        exact: b?.exact_hits ?? 0,
        badges: b ? b.badges.filter((x) => x.earned).length : 0,
        totalBadges: b?.badges.length ?? 0,
        moments: m?.moments.length ?? 0,
      });
    });
    return () => { gone = true; };
  }, [user]);
  const teams = useMemo(() => [...new Set((rooms ?? []).flatMap((r) => [r.team_a.name, r.team_b.name]))].sort(), [rooms]);
  const players = useMemo(() => [...new Set(Object.values(live?.squads ?? {}).flat().map((x) => x.name))], [live?.squads]);
  const savePrefs = async (next: Prefs) => { setMine(next); try { update(await api.savePrefs({ ...next, commentary_language: p.language })); } catch (e) { toast(e instanceof ApiError ? e.message : 'Not saved'); } };
  const flip = (key: 'favourite_teams' | 'favourite_players', v: string) => { const have = mine[key] ?? [], max = key === 'favourite_teams' ? 6 : 12; if (!have.includes(v) && have.length >= max) { toast(`You can choose up to ${max}`); return; } void savePrefs({ ...mine, [key]: have.includes(v) ? have.filter((x) => x !== v) : [...have, v] }); };
  const alerts = async (patch: Partial<DevicePrefs['alerts']>) => {
    const next = { ...p.alerts, ...patch };
    if (patch.on === false) { setPrefs({ alerts: next }); setPushState(null); await unsubscribePush(); toast('Alerts are off'); return; }
    if (!next.on) { setPrefs({ alerts: next }); return; }
    const kinds = (['wicket', 'six', 'four'] as const).filter((k) => next[k]);
    if (kinds.length === 0) {
      // Server push requires at least one ball event kind; keep local alerts if milestones/picks are checked.
      setPrefs({ alerts: next });
      await unsubscribePush();
      setPushState('browser-only');
      return;
    }
    setBusy(true);
    const r = await subscribeToPush(live?.id ?? lastMatch(), kinds);
    setBusy(false);
    setPushState(r);
    if (r === 'denied' || r === 'unsupported') { setPrefs({ alerts: { ...next, on: false } }); toast(r === 'denied' ? 'Notifications are blocked for this site. Allow them in the browser settings.' : 'This browser cannot show notifications.'); return; }
    setPrefs({ alerts: next });
    if (patch.on) toast(r === 'subscribed' ? 'Alerts are on, even when the app is closed' : 'Alerts are on while the app is open');
  };
  const testAlert = async () => {
    setTestingPush(true);
    const res = await sendTestPush(live?.id ?? lastMatch());
    setTestingPush(false);
    if (res === 'sent-push') toast('Test push sent through the push service');
    else if (res === 'sent-local') toast('Local test notification shown');
    else if (res === 'denied') toast('Notifications are blocked for this site.');
    else if (res === 'unsupported') toast('This browser cannot show notifications.');
    else toast('Could not send test alert. Try turning alerts off and back on.');
  };
  return (
    <div className="mx-auto max-w-[88rem] px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5">
        <div className="flex items-center gap-4">
          <div className="bg-accent-fill grid size-14 shrink-0 place-items-center rounded-2xl text-2xl font-extrabold text-white">
            {user ? user.name[0].toUpperCase() : <UserIcon size={26} aria-hidden />}
          </div>
          <div>
            <h1 className="flex flex-wrap items-center gap-2.5">{user ? user.name : 'Profile'}{user?.role === 'admin' && <span className="bg-willow-wash text-willow inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold"><Shield size={12} aria-hidden />Admin</span>}</h1>
            <p className="text-soft">{user ? user.email : 'These settings stay on this device. Sign in to keep picks, moments and favourites.'}</p>
          </div>
        </div>
        {user ? <button type="button" className="btn" onClick={signOut}>Sign out</button> : <button type="button" className="btn btn-main" onClick={() => ask()}>Sign in</button>}
      </div>
      {user && stats && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Your stats">
          <div className="panel p-3.5"><p className="lbl text-xs">Prediction points</p><p className="num mt-0.5 text-3xl text-sun">{stats.points}</p></div>
          <div className="panel p-3.5"><p className="lbl text-xs">Exact over hits</p><p className="num mt-0.5 text-3xl text-live">{stats.exact}</p></div>
          <div className="panel p-3.5"><p className="lbl flex items-center gap-1 text-xs"><Award size={13} aria-hidden />Badges earned</p><p className="num mt-0.5 text-3xl">{stats.badges}<span className="text-faint text-base font-semibold">/{stats.totalBadges}</span></p></div>
          <div className="panel p-3.5"><p className="lbl text-xs">Saved moments</p><p className="num mt-0.5 text-3xl">{stats.moments}</p></div>
        </div>
      )}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Panel title="Display">
            <Setting title="Theme"><Segmented label="Theme" value={p.theme} onChange={(theme) => setPrefs({ theme })} options={[{ id: 'dark', label: 'Night' }, { id: 'light', label: 'Day' }]} /></Setting>
            <Setting title="Match view" text="Automatic selects the right level for your GPU and falls back if slow."><label><span className="sr-only">Match view</span><select className="field !w-auto" value={p.view} onChange={(e) => setPrefs({ view: e.target.value as DevicePrefs['view'] })}><option value="auto">Automatic</option><option value="high">3D · High detail</option><option value="medium">3D · Medium detail</option><option value="low">3D · Low detail</option><option value="2d">Flat 2D</option></select></label></Setting>
            <Setting title="Less motion" text="Shows each ball as a still path instead of animated motion."><Toggle label="Less motion" on={p.motion === 'reduced'} set={(v) => setPrefs({ motion: v ? 'reduced' : 'system' })} /></Setting>
            <Setting title="Reset device defaults" text="Restores Day theme, Automatic 3D quality, sound off, and English commentary."><button type="button" className="btn btn-small" onClick={() => { setPrefs({ theme: 'light', view: 'auto', sound: false, radio: false, motion: 'system', language: 'en' }); toast('Device settings reset'); }}><RotateCcw size={14} aria-hidden /> Reset</button></Setting>
            {(pwa.canInstall || pwa.installed) && (
              <Setting title="Offline app" text={pwa.installed ? 'Krikbuzz Live is installed on this device and keeps your last scorecard offline.' : 'Install to your home screen for instant launch and offline scorecards.'}>
                {pwa.installed ? <span className="text-live text-sm font-semibold">Installed</span> : <button type="button" className="btn btn-main btn-small" onClick={() => void pwa.install().then((r) => { if (r === 'accepted') toast('Krikbuzz Live installed'); })}><Download size={15} aria-hidden /> Install</button>}
              </Setting>
            )}
          </Panel>
          <Panel title="Sound & language">
            <Setting title="Stadium sound" text="Bat crack, stump rattle, and crowd swells."><Toggle label="Stadium sound" on={p.sound} set={(sound) => setPrefs({ sound })} /></Setting>
            <Setting title="Radio commentary" text="Reads commentary aloud using your browser's speech voice."><Toggle label="Radio" on={p.radio} set={(radio) => setPrefs({ radio })} /></Setting>
            <Setting title="Commentary language" text="Hindi lines are generated deterministically from the ball record."><Segmented label="Commentary language" value={p.language} onChange={(language) => { setPrefs({ language }); if (user) void api.savePrefs({ ...mine, commentary_language: language }).then(update).catch(() => {}); }} options={[{ id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }]} /></Setting>
          </Panel>
          <Panel title="Smart alerts">
            <Setting
              title="Match alerts"
              text={
                p.alerts.on
                  ? `${pushState === 'subscribed' ? 'Background push active' : 'Open-tab alerts active'}${live ? ` for ${live.title}` : ''}.`
                  : live
                    ? `Subscribe for ${live.title}. Background alerts require HTTPS.`
                    : 'Get notified when wickets fall. Background alerts require HTTPS.'
              }
            >
              {busy ? <span className="lbl">Asking browser…</span> : <Toggle label="Match alerts" on={p.alerts.on} set={(on) => void alerts({ on })} />}
            </Setting>
            <fieldset disabled={!p.alerts.on} className="border-line flex flex-wrap gap-x-5 gap-y-1 border-t pt-3 disabled:opacity-50"><legend className="sr-only">Alert me about</legend>{([['wicket', 'Wickets'], ['six', 'Sixes'], ['four', 'Fours'], ['milestones', '50s / 100s'], ['picks', 'My picks']] as const).map(([k, l]) => <label key={k} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--accent)]" checked={p.alerts[k]} onChange={(e) => void alerts({ [k]: e.target.checked })} />{l}</label>)}</fieldset>
            {p.alerts.on && (
              <div className="border-line mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <span className="lbl text-xs">{pushState === 'subscribed' ? 'Registered with server push service.' : 'Using browser notification fallback.'}</span>
                <button type="button" className="btn btn-small" disabled={testingPush} onClick={() => void testAlert()}>
                  <BellRing size={14} aria-hidden /> {testingPush ? 'Sending…' : 'Send test alert'}
                </button>
              </div>
            )}
          </Panel>
        </div>
        <div className="space-y-4">
          <Panel title="Favourites">
            <p className="text-soft mb-3 text-sm">Favourite teams pin to the top of match lists; favourite players get starred on scorecards.</p>
            {!user ? <button type="button" className="btn" onClick={() => ask('Sign in to choose favourites.')}>Sign in to choose</button> : (
              <>
                <p className="mb-2 text-sm font-bold">Teams</p>
                <div className="flex flex-wrap gap-2">{teams.map((t) => <button key={t} type="button" className="chip" aria-pressed={!!mine.favourite_teams?.includes(t)} onClick={() => flip('favourite_teams', t)}>{t}</button>)}</div>
                {players.length > 0 && <><p className="mt-4 mb-2 text-sm font-bold">Players in {live?.title}</p><div className="flex flex-wrap gap-2">{players.map((t) => <button key={t} type="button" className="chip" aria-pressed={!!mine.favourite_players?.includes(t)} onClick={() => flip('favourite_players', t)}>{t}</button>)}</div></>}
              </>
            )}
          </Panel>
          <Badges /><Moments />
          <p className="lbl px-1"><Link to="/status" className="underline underline-offset-2 hover:text-ink">System status & telemetry</Link></p>
        </div>
      </div>
    </div>
  );
};
