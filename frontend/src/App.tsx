import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BarChart3, BookOpen, Box, CalendarDays, ChevronDown, ClipboardList, Download, Flame, Home as HomeIcon, Keyboard, LogIn, Menu, MessageCircleQuestion, Moon, Radio as RadioIcon, Settings2, Sun, Target, Trophy, User as UserIcon, Users, Utensils, X, type LucideIcon } from 'lucide-react';
import { inkOn, teamOf } from './lib/format';
import { setPrefs, usePrefs } from './lib/prefs';
import { usePwaInstall } from './lib/pwa';
import { lastMatch, rememberMatch, useRooms } from './lib/rooms';
import { navigate, usePath } from './lib/router';
import { Centre } from './pages/Centre';
import { Home } from './pages/Home';
import { MatchProvider, useMatch } from './state/match';
import { SessionProvider, useSession } from './state/session';
import { AdminDialog, InningsDialog, ShortcutsDialog, SignIn } from './ui/dialogs';
import { Empty, Link } from './ui/kit';
import { Alerts, FloatingReactions, Radio } from './ui/listeners';
import { Mark, Wordmark } from './ui/logo';
import { Tour } from './ui/tour';

const page = <K extends string>(load: () => Promise<Record<K, React.FC>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const Matches = page(() => import('./pages/Matches'), 'Matches');
const Scorecard = page(() => import('./pages/Scorecard'), 'Scorecard');
const Analytics = page(() => import('./pages/Analytics'), 'Analytics');
const Ask = page(() => import('./pages/Ask'), 'Ask');
const Predictions = page(() => import('./pages/Predictions'), 'Predictions');
const Leaderboard = page(() => import('./pages/Predictions'), 'Leaderboard');
const Fans = page(() => import('./pages/Fans'), 'Fans');
const Eats = page(() => import('./pages/Eats'), 'Eats');
const Profile = page(() => import('./pages/Profile'), 'Profile');
const Story = page(() => import('./pages/Story'), 'Story');
const SuperOver = page(() => import('./pages/SuperOver'), 'SuperOver');
const Status = page(() => import('./pages/Status'), 'Status');

const TABS: Array<{ key: string; label: string; short?: string; icon: LucideIcon; view: React.ComponentType }> = [
  { key: '', label: '3D view', short: '3D', icon: Box, view: Centre },
  { key: 'scorecard', label: 'Scorecard', short: 'Score', icon: ClipboardList, view: Scorecard },
  { key: 'story', label: 'Story', icon: BookOpen, view: Story },
  { key: 'analytics', label: 'Analytics', icon: BarChart3, view: Analytics },
  { key: 'ask', label: 'Ask AI', short: 'Ask', icon: MessageCircleQuestion, view: Ask },
  { key: 'predictions', label: 'Predictions', short: 'Predict', icon: Target, view: Predictions },
  { key: 'leaderboard', label: 'Leaderboard', icon: Trophy, view: Leaderboard },
  { key: 'fans', label: 'Fan zone', icon: Users, view: Fans },
];
const TOP = [
  { to: '/', label: 'Home', icon: HomeIcon },
  { to: '/matches', label: 'Live matches', icon: CalendarDays },
  { to: '/super-over', label: 'Super Over', icon: Flame },
  { to: '/eats', label: 'Stadium Eats', icon: Utensils },
];
const PROFILE = { to: '/profile', label: 'Profile', icon: UserIcon };
const TITLES: Record<string, string> = { '/': 'Krikbuzz Live', '/matches': 'Live matches', '/super-over': 'Super Over', '/eats': 'Stadium Eats', '/profile': 'Profile', '/status': 'System status' };

class Guard extends React.Component<{ children: React.ReactNode; where: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error) { console.error(e); }
  componentDidUpdate(prev: { where: string }) { if (prev.where !== this.props.where && this.state.failed) this.setState({ failed: false }); }
  render() { return this.state.failed ? <div className="mx-auto max-w-[40rem] p-6"><div className="panel"><Empty title="This screen stopped working" action={<button type="button" className="btn btn-main" onClick={() => location.reload()}>Reload</button>}>The rest of the app is fine. Reload to try it again.</Empty></div></div> : this.props.children; }
}

/** Global dark broadcast scoreboard strip running cleanly across the top of the app. */
const GlobalTicker: React.FC<{ activeId: string; tab: string | null }> = ({ activeId, tab }) => {
  const { rooms } = useRooms();
  if (!rooms?.length) return null;
  return (
    <div className="hidden h-9 border-b border-[var(--ticker-line)] bg-[var(--ticker)] text-[var(--ticker-ink)] md:block" aria-label="Live scores strip">
      <div className="no-bar mx-auto flex h-full max-w-[88rem] items-center overflow-x-auto px-4 sm:px-6">
        {rooms.map((m, idx) => {
          const b = teamOf(m, m.score.batting_team);
          const active = tab != null && m.id === activeId;
          const isSimLive = m.status === 'live' && m.mode !== 'replay';
          return (
            <React.Fragment key={m.id}>
              {idx > 0 && <span className="mx-3 h-3.5 w-px shrink-0 bg-[var(--ticker-line)]" aria-hidden="true" />}
              <Link
                to={`/m/${m.id}${tab ? `/${tab}` : ''}`}
                className={`inline-flex shrink-0 items-center gap-2 rounded px-1.5 py-0.5 text-[0.78rem] transition-colors ${active ? 'bg-white/12 text-white' : 'hover:bg-white/8 text-[#dce4df]'}`}
              >
                <span className="size-1.5 shrink-0 rounded-full" style={{ background: isSimLive ? '#3ed49d' : m.status === 'completed' ? '#6d7e74' : '#74b0fa' }} aria-hidden="true" />
                <span className="font-semibold tracking-wide whitespace-nowrap">{m.team_a.short} v {m.team_b.short}</span>
                <span className="tnum font-bold text-white whitespace-nowrap">
                  {m.score.legal_balls ? `${b.short} ${m.score.runs}/${m.score.wickets}` : m.mode === 'simulated' ? 'Live' : 'Replay'}
                </span>
                {m.score.legal_balls > 0 && <span className="tnum text-[0.72rem] text-[var(--ticker-muted)]">{m.score.overs}</span>}
              </Link>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

/** Clean architectural primary navigation bar (56px). */
const PrimaryHeader: React.FC<{ path: string; tab: string | null; onAdmin: () => void; onShortcuts: () => void }> = ({ path, tab, onAdmin, onShortcuts }) => {
  const { user, ask, toast } = useSession();
  const { status, rtt } = useMatch();
  const prefs = usePrefs();
  const pwa = usePwaInstall();
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-line bg-[var(--chrome)]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[88rem] items-center gap-3 px-4 sm:px-6">
        <Link to="/" className="mr-2 flex shrink-0 items-center gap-2.5" aria-label="Krikbuzz Live, home"><Mark size={34} /><Wordmark /></Link>

        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {TOP.map((t) => (
            <Link key={t.to} to={t.to} aria-current={path === t.to ? 'page' : undefined} className="top-link">
              {t.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
          <Link
            to="/status"
            className="bg-raised text-soft hover:text-ink hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors sm:inline-flex"
            title="Live connection telemetry"
          >
            <span className={`size-1.5 rounded-full ${status === 'live' ? 'bg-accent' : status === 'offline' ? 'bg-leather-fill' : 'bg-willow-fill'}`} aria-hidden="true" />
            <span className="tnum">{status === 'live' ? (rtt != null ? `${Math.round(rtt)} ms` : 'Live') : status === 'reconnecting' ? 'Retrying' : status === 'offline' ? 'Offline' : 'Connecting'}</span>
          </Link>

          {pwa.canInstall && (
            <button
              type="button"
              className="btn btn-small hidden xl:inline-flex"
              onClick={() => void pwa.install().then((r) => { if (r === 'accepted') toast('Krikbuzz Live installed'); })}
            >
              <Download size={14} aria-hidden /> Install
            </button>
          )}

          <button type="button" className="icon-btn" aria-pressed={prefs.radio} aria-label={prefs.radio ? 'Turn radio off' : 'Listen to commentary'} title="Commentary radio" onClick={() => setPrefs({ radio: !prefs.radio })} style={prefs.radio ? { background: 'var(--accent-fill)', color: '#fff' } : undefined}><RadioIcon size={17} /></button>
          <button type="button" className="icon-btn" aria-label={prefs.theme === 'light' ? 'Use night colours' : 'Use day colours'} title="Switch theme" onClick={() => setPrefs({ theme: prefs.theme === 'light' ? 'dark' : 'light' })}>{prefs.theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}</button>
          <button type="button" className="icon-btn hidden lg:inline-grid" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={onShortcuts}><Keyboard size={17} /></button>

          {user?.role === 'admin' && (
            <button type="button" className="btn btn-small hidden sm:inline-flex" aria-label="Match controls" onClick={onAdmin}>
              <Settings2 size={15} aria-hidden /> Match controls
            </button>
          )}
          {user?.role === 'admin' && (
            <button type="button" className="icon-btn sm:hidden" aria-label="Match controls" onClick={onAdmin}><Settings2 size={17} /></button>
          )}

          {tab != null && user && (
            <Link to="/profile" className="bg-accent-fill grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white lg:hidden" aria-label={`Profile, ${user.name}`}>{user.name[0].toUpperCase()}</Link>
          )}
          {user ? (
            <Link to="/profile" aria-current={path === '/profile' ? 'page' : undefined} className={`top-link ${tab != null ? 'hidden lg:inline-flex' : ''}`} aria-label={`Profile, ${user.name}`}>
              <span className="bg-accent-fill grid size-6 shrink-0 place-items-center rounded-full text-[0.7rem] font-bold text-white">{user.name[0].toUpperCase()}</span>
              <span className="hidden max-w-[9rem] truncate sm:inline">{user.name}</span>
            </Link>
          ) : (
            <button type="button" className="btn btn-main btn-small ml-0.5" onClick={() => ask()}><LogIn size={14} className="hidden sm:inline" aria-hidden />Sign in</button>
          )}
        </div>
      </div>
    </header>
  );
};

/** Contextual match bar shown only inside /m/:id routes — underlined tabs + quick switcher. */
const MatchSubNav: React.FC<{ tab: string }> = ({ tab }) => {
  const { id, live, view } = useMatch();
  const { rooms } = useRooms();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [id]);
  const batting = view?.score ? teamOf(view, view.score.batting_team) : null;
  if (!live) return null;
  return (
    <div className="border-line bg-panel sticky top-14 z-20 border-b">
      <div className="mx-auto flex max-w-[88rem] items-center gap-3 px-4 sm:px-6">
        <div className="relative flex shrink-0 items-center gap-2 py-1.5">
          {view && batting && tab !== '' && (
            <span className="num rounded-md px-2 py-0.5 text-sm" style={{ background: batting.color, color: inkOn(batting.color) }}>{view.score.runs}/{view.score.wickets}</span>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="hover:bg-raised flex items-center gap-1.5 rounded-lg px-2 py-1 text-left transition-colors"
          >
            <span className="text-sm font-bold whitespace-nowrap">{live.team_a.short} v {live.team_b.short}</span>
            <ChevronDown size={14} className={`text-faint transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {open && rooms && (
            <ul className="panel absolute top-full left-0 z-40 mt-1 w-64 space-y-0.5 p-1.5 shadow-xl" role="list" aria-label="Switch match">
              {rooms.map((r) => {
                const b = teamOf(r, r.score.batting_team);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => { setOpen(false); navigate(`/m/${r.id}${tab ? `/${tab}` : ''}`); }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${r.id === id ? 'bg-accent-wash font-bold text-accent' : 'hover:bg-raised text-soft hover:text-ink'}`}
                    >
                      <span className="truncate font-semibold">{r.team_a.short} v {r.team_b.short}</span>
                      <span className="tnum shrink-0">{r.score.legal_balls ? `${b.short} ${r.score.runs}/${r.score.wickets}` : r.mode === 'simulated' ? 'Live' : 'Replay'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <span className="bg-line h-5 w-px shrink-0" aria-hidden="true" />
        <nav className="no-bar flex flex-1 items-center gap-1 overflow-x-auto" aria-label="This match">
          {TABS.map((t) => (
            <Link key={t.key} to={`/m/${id}${t.key ? `/${t.key}` : ''}`} aria-current={tab === t.key ? 'page' : undefined} className="sub-tab">
              <t.icon size={15} aria-hidden />
              <span>{t.label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
};

const BottomNav: React.FC<{ path: string; tab: string | null }> = ({ path, tab }) => {
  const { id } = useMatch();
  const [more, setMore] = useState(false);
  useEffect(() => { setMore(false); }, [path]);
  useEffect(() => { if (!more) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setMore(false); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [more]);
  const main = tab == null
    ? [TOP[0], TOP[1], { to: `/m/${id}`, label: '3D match', icon: Box }, TOP[2]]
    : ['', 'scorecard', 'ask', 'predictions'].map((k) => { const t = TABS.find((x) => x.key === k)!; return { to: `/m/${id}${k ? `/${k}` : ''}`, label: t.short!, icon: t.icon }; });
  const cell = 'flex min-h-[3.7rem] flex-1 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-semibold transition-colors';
  return (
    <div className="lg:hidden">
      {more && <button type="button" className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]" aria-label="Close menu" onClick={() => setMore(false)} />}
      {more && (
        <nav className="bg-panel border-line fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t px-3 pt-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] shadow-2xl" aria-label="All pages">
          <p className="lbl px-3 pb-1.5 text-xs font-semibold">This match</p>
          <div className="grid grid-cols-2 gap-1">{TABS.map((t) => <Link key={t.key} to={`/m/${id}${t.key ? `/${t.key}` : ''}`} aria-current={tab === t.key ? 'page' : undefined} onClick={() => setMore(false)} className="hover:bg-raised aria-[current]:bg-accent-wash aria-[current]:text-accent flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold"><t.icon size={17} />{t.label}</Link>)}</div>
          <p className="lbl border-line mt-3 border-t px-3 pt-3 pb-1.5 text-xs font-semibold">Everything else</p>
          <div className="grid grid-cols-2 gap-1">{[...TOP, PROFILE].map((t) => <Link key={t.to} to={t.to} aria-current={path === t.to ? 'page' : undefined} onClick={() => setMore(false)} className="hover:bg-raised aria-[current]:bg-accent-wash aria-[current]:text-accent flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold"><t.icon size={17} />{t.label}</Link>)}</div>
        </nav>
      )}
      <nav className="border-line fixed inset-x-0 bottom-0 z-50 flex border-t bg-[var(--chrome)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md" aria-label="Shortcuts">
        {main.map((t) => (
          <Link key={t.to} to={t.to} aria-current={path === t.to ? 'page' : undefined} className={`text-soft aria-[current]:text-accent ${cell}`}>
            <t.icon size={19} />
            <span>{t.label}</span>
          </Link>
        ))}
        <button type="button" className={`text-soft ${cell}`} aria-expanded={more} onClick={() => setMore((m) => !m)}>{more ? <X size={19} /> : <Menu size={19} />}{more ? 'Close' : 'More'}</button>
      </nav>
    </div>
  );
};

const Shell: React.FC<{ path: string; tab: string | null }> = ({ path, tab }) => {
  const { message } = useSession();
  const { stale, error, notFound, live, id } = useMatch();
  const [admin, setAdmin] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const known = tab != null ? TABS.find((t) => t.key === tab) : null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '?' && !(e.target as HTMLElement).closest('input,textarea,select,dialog') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShortcuts((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { document.title = known ? `${known.label}${live ? `, ${live.team_a.short} v ${live.team_b.short}` : ''} | Krikbuzz Live` : path === '/' ? 'Krikbuzz Live' : `${TITLES[path] ?? 'Page not found'} | Krikbuzz Live`; }, [path, known, live?.team_a.short, live?.team_b.short]); // eslint-disable-line react-hooks/exhaustive-deps
  const lost = <div className="mx-auto max-w-[40rem] p-6"><div className="panel"><Empty title={notFound && tab != null ? "There's no match here" : "There's no page here"} action={<Link to="/matches" className="btn btn-main">See the matches</Link>}>{notFound && tab != null ? 'It may have been removed, or the link is wrong.' : 'The link may be wrong or out of date.'}</Empty></div></div>;
  let body: React.ReactNode;
  if (tab != null) body = notFound || !known ? lost : error && !live ? <div className="mx-auto max-w-[40rem] p-6"><div className="panel"><Empty title="The match didn't load">{error} Trying again every few seconds.</Empty></div></div> : <known.view />;
  else body = path === '/' ? <Home /> : path === '/matches' ? <Matches /> : path === '/super-over' ? <SuperOver /> : path === '/eats' ? <Eats /> : path === '/profile' ? <Profile /> : path === '/status' ? <Status /> : lost;
  const fullBleed = tab === '' || tab === 'story' || path === '/super-over';
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="btn btn-main fixed top-2 left-2 z-[60] -translate-y-24 focus:translate-y-0">Skip to content</a>
      <GlobalTicker activeId={id} tab={tab} />
      <PrimaryHeader path={path} tab={tab} onAdmin={() => setAdmin(true)} onShortcuts={() => setShortcuts(true)} />
      {tab != null && !notFound && known && <MatchSubNav tab={tab} />}
      {stale && <p className="border-line border-b px-4 py-2 text-center text-sm font-medium" style={{ background: 'var(--willow-wash)', color: 'var(--willow)' }} role="status">You're offline. This is the match as you last saw it.</p>}
      <main id="main" className={`flex-1 ${fullBleed ? 'pb-16 lg:pb-0' : ''}`}><Guard where={path}><Suspense fallback={<div className="mx-auto max-w-[88rem] p-6"><div className="skeleton h-[55vh]" /></div>}>{body}</Suspense></Guard></main>
      {!fullBleed && (
        <footer className="text-faint border-line mt-14 border-t bg-[var(--chrome)]">
          <div className="mx-auto flex max-w-[88rem] flex-wrap items-center justify-between gap-4 px-4 py-6 pb-24 text-sm sm:px-6 lg:pb-6">
            <p className="max-w-[72ch]">Real match data from Cricsheet (ODC-BY 1.0). Simulated matches use invented squads. Not affiliated with any cricket board or broadcaster.</p>
            <div className="flex items-center gap-5">
              <button type="button" className="hover:text-ink font-semibold underline underline-offset-4" onClick={() => setShortcuts(true)}>Shortcuts</button>
              <Link to="/status" className="hover:text-ink font-semibold underline underline-offset-4">System status</Link>
              <Link to="/profile" className="hover:text-ink font-semibold underline underline-offset-4">Settings</Link>
            </div>
          </div>
        </footer>
      )}
      <BottomNav path={path} tab={tab} />
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-6">{message && <p key={message.id} className="bg-ink text-page max-w-[34rem] rounded-xl px-4 py-2.5 text-sm font-semibold shadow-2xl">{message.text}</p>}</div>
      <Radio withStage={tab === ''} />{path !== '/super-over' && <Alerts onStage={tab === ''} />}{tab != null && <FloatingReactions />}<Tour />
      <SignIn />{tab != null && <InningsDialog />}<AdminDialog open={admin} onClose={() => setAdmin(false)} /><ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
    </div>
  );
};

const BallLink: React.FC<{ ball: number | null }> = ({ ball }) => {
  const { select } = useMatch();
  useEffect(() => { if (ball) select(ball); }, [ball, select]);
  return null;
};

const HOME_MATCH = 'ind-nz-2017';

const Routes: React.FC = () => {
  const { path, query } = usePath();
  const prefs = usePrefs();
  useEffect(() => { document.documentElement.dataset.theme = prefs.theme; document.querySelector('meta[name="theme-color"]')?.setAttribute('content', prefs.theme === 'dark' ? '#080c0a' : '#101916'); }, [prefs.theme]);
  const parts = path.split('/').filter(Boolean);
  const inMatch = parts[0] === 'm' && parts[1];
  const id = inMatch ? decodeURIComponent(parts[1]) : path === '/' ? HOME_MATCH : lastMatch();
  useEffect(() => { if (inMatch) rememberMatch(id); }, [inMatch, id]);
  const ball = Number(query.get('ball')) || null;
  return <MatchProvider key={id} id={id} initialBall={ball}><BallLink ball={ball} /><Shell path={path} tab={inMatch ? parts.slice(2).join('/') : null} /></MatchProvider>;
};

const App: React.FC = () => <SessionProvider><Routes /></SessionProvider>;
export default App;
