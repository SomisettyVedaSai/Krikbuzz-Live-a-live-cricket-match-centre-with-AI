import type {
  Analytics,
  Badge,
  Explanation,
  FoodOrder,
  Menu,
  MomentItem,
  PlayerProfile,
  Poll,
  Prefs,
  AskAnswer,
  BallEvent,
  ChatMsg,
  LeaderboardEntry,
  MatchSnapshot,
  PredictionState,
  TelemetryData,
  User,
  WorldLiveResponse,
  RewriteResult,
  SuperOverGame,
  SuperOverRow,
} from '../types';
import { getStoredToken } from './storage';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  let resp: Response;
  try {
    resp = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection.", 0);
  }
  let data: any = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  if (!resp.ok) {
    const detail = data?.detail;
    // FastAPI sends field errors as a list
    const msg = Array.isArray(detail) ? String(detail[0]?.msg ?? '').replace(/^Value error, /, '') : detail;
    throw new ApiError(msg || (resp.status >= 500 ? 'The server had a problem. Try again in a moment.' : `Something went wrong (${resp.status}).`), resp.status);
  }
  return data as T;
}

export const api = {
  getApiBase: () => API_BASE,
  health: () => request<{ status: string; instance_id: string; realtime_mode: string; ws_clients: number }>('/api/health'),
  telemetry: () => request<TelemetryData>('/api/telemetry'),

  signup: (email: string, password: string, name: string) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    }),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<User>('/api/auth/me'),

  listMatches: () => request<{ matches: MatchSnapshot[] }>('/api/matches'),
  getMatch: (matchId: string, at?: number) => request<MatchSnapshot>(`/api/matches/${encodeURIComponent(matchId)}${at ? `?at=${at}` : ''}`),
  analytics: (matchId: string, at?: number) => request<Analytics>(`/api/matches/${encodeURIComponent(matchId)}/analytics${at ? `?at=${at}` : ''}`),
  whatIf: (matchId: string, runs: number, wickets: number) =>
    request<{ batting_team: string; now_pct: number; then_pct: number; change: number; score_then: string; overs_then: string }>(`/api/matches/${encodeURIComponent(matchId)}/what-if?runs=${runs}&wickets=${wickets}`),
  explain: (matchId: string, seq: number) => request<Explanation>(`/api/matches/${encodeURIComponent(matchId)}/explain?seq=${seq}`),
  rewrite: (matchId: string, seq: number, runs: number, wicket: boolean) => request<RewriteResult>(`/api/matches/${encodeURIComponent(matchId)}/rewrite?seq=${seq}&runs=${runs}&wicket=${wicket}`),

  superOverStart: (body: { mode: 'daily' | 'ladder'; after?: string }) => request<SuperOverGame>('/api/superover', { method: 'POST', body: JSON.stringify(body) }),
  superOverSwing: (id: string, body: { ball: number; angle: number | null; lofted: boolean; offset_ms: number | null }) => request<SuperOverGame>(`/api/superover/${id}/swing`, { method: 'POST', body: JSON.stringify(body) }),
  superOverBoard: (mode: 'daily' | 'ladder') => request<{ mode: string; day: string; leaderboard: SuperOverRow[] }>(`/api/superover/leaderboard?mode=${mode}`),

  glossary: () => request<{ terms: Array<{ term: string; title: string; text: string }> }>('/api/rules'),
  player: (name: string) => request<PlayerProfile>(`/api/players/${encodeURIComponent(name)}`),

  polls: (matchId: string) => request<{ polls: Poll[] }>(`/api/matches/${encodeURIComponent(matchId)}/polls`),
  vote: (matchId: string, key: string, option: string) => request(`/api/matches/${encodeURIComponent(matchId)}/polls/${key}`, { method: 'POST', body: JSON.stringify({ option }) }),
  moments: () => request<{ moments: MomentItem[] }>('/api/moments'),
  saveMoment: (matchId: string, seq: number) => request(`/api/matches/${encodeURIComponent(matchId)}/moments`, { method: 'POST', body: JSON.stringify({ seq }) }),
  deleteMoment: (id: number) => request(`/api/moments/${id}`, { method: 'DELETE' }),
  badges: () => request<{ badges: Badge[]; points: number; exact_hits: number }>('/api/me/badges'),
  savePrefs: (prefs: Prefs) => request<User>('/api/auth/me/preferences', { method: 'PUT', body: JSON.stringify(prefs) }),

  menu: () => request<Menu>('/api/eats/menu'),
  orders: () => request<{ orders: FoodOrder[] }>('/api/eats/orders'),
  placeOrder: (body: { items: Array<{ item_id: string; quantity: number }>; fulfilment: 'seat' | 'pickup'; stand: string; row?: string; seat?: string }) =>
    request<FoodOrder>('/api/eats/orders', { method: 'POST', body: JSON.stringify(body) }),
  cancelOrder: (id: number) => request<FoodOrder>(`/api/eats/orders/${id}/cancel`, { method: 'POST' }),

  worldStatus: () => request<{ providers: Array<{ key: string; label: string; configured: boolean; poll_seconds: number }>; following: Record<string, unknown> }>('/api/world/status'),
  follow: (provider: string, id: string) => request<{ match_id: string }>('/api/world/follow', { method: 'POST', body: JSON.stringify({ provider, provider_match_id: id }) }),
  getBalls: (matchId: string, since = 0, currentLoopOnly = false) =>
    request<{ match_id: string; since: number; last_seq: number; balls: BallEvent[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}&current_loop_only=${currentLoopOnly}`
    ),

  getPredictions: (matchId: string) =>
    request<PredictionState>(`/api/matches/${encodeURIComponent(matchId)}/predictions`),
  submitPrediction: (matchId: string, innings: number, over: number, bucket: '0-5' | '6-10' | '11+') =>
    request(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body: JSON.stringify({ innings, over, bucket }),
    }),
  getLeaderboard: (matchId: string) =>
    request<{ match_id: string; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),

  getChat: (matchId: string) =>
    request<{ match_id: string; messages: ChatMsg[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=80`),
  sendChat: (matchId: string, text: string) =>
    request<ChatMsg>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  askMatch: (matchId: string, question: string) =>
    request<AskAnswer>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),
  askSuggestions: (matchId: string) =>
    request<{ suggestions: string[] }>(`/api/matches/${encodeURIComponent(matchId)}/ask/suggestions`),

  simulate: (
    matchId: string,
    body: {
      action?: 'bowl' | 'pause' | 'resume' | 'reset' | 'complete_over' | 'scenario';
      scenario?: string;
      count?: number;
      runs?: number | null;
      extra_type?: 'wide' | 'noball' | 'bye' | 'legbye' | null;
      wicket?: boolean;
      wicket_type?: 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped' | null;
    }
  ) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  pushPublicKey: () => request<{ enabled: boolean; public_key: string; ephemeral: boolean }>('/api/push/public-key'),
  pushSubscribe: (matchId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, kinds: string[]) =>
    request('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ ...sub, match_id: matchId, kinds }),
    }),
  pushUnsubscribe: (endpoint: string) =>
    request('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }),
  pushTest: (endpoint: string, matchId: string) =>
    request<{ status: string; match_id: string }>('/api/push/test', {
      method: 'POST',
      body: JSON.stringify({ endpoint, match_id: matchId }),
    }),

  worldLive: () => request<WorldLiveResponse>('/api/world/live'),
  worldRefresh: () => request<WorldLiveResponse>('/api/world/refresh', { method: 'POST' }),
};
