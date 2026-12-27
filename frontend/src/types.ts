export interface Prefs {
  favourite_teams?: string[];
  favourite_players?: string[];
  commentary_language?: 'en' | 'hi';
}

export interface User {
  id: number;
  email: string;
  name: string;
  role: 'fan' | 'admin';
  prefs?: Prefs;
}

export interface TeamMeta {
  name: string;
  short: string;
  color: string;
}

export interface BatterLine {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dots: number;
  strike_rate: number;
  out: boolean;
  dismissal: string;
  on_strike?: boolean;
  position?: number;
  boundary_pct?: number;
}

export interface BowlerLine {
  name: string;
  legal_balls: number;
  overs: string;
  runs: number;
  wickets: number;
  dots: number;
  wides: number;
  noballs: number;
  economy: number;
  maidens: number;
  fours: number;
  sixes: number;
  dot_pct: number;
}

export interface OverSummaryItem {
  over: number;
  runs: number;
  wickets: number;
  legal_balls: number;
  cum_runs: number;
  cum_wickets: number;
  badges: string[];
  bowler: string;
  completed: boolean;
  bucket: '0-5' | '6-10' | '11+';
  charged: number;
  first_seq: number;
  last_seq: number;
  boundaries: number;
  dots: number;
}

export interface FallOfWicket {
  wicket: number;
  score: number;
  overs: string;
  player: string;
  player_runs: number;
  seq: number;
  dismissal: string;
}

export interface Partnership {
  players: string;
  runs: number;
  balls: number;
  from_score: number;
  contributions: Array<{ name: string; runs: number; balls: number }>;
  active?: boolean;
}

export interface InningsData {
  runs: number;
  wickets: number;
  legal_balls: number;
  overs: string;
  overs_float: number;
  completed_overs: number;
  run_rate: number;
  batting_team: string;
  bowling_team: string;
  extras: number;
  extras_breakdown: { wide: number; noball: number; bye: number; legbye: number; penalty: number };
  fours: number;
  sixes: number;
  dots: number;
  dot_pct: number;
  boundary_pct: number;
  batting_card: BatterLine[];
  top_scorers: BatterLine[];
  bowling_card: BowlerLine[];
  fall_of_wickets: FallOfWicket[];
  partnerships: Partnership[];
  over_summary: OverSummaryItem[];
  powerplay: { from: number; to: number; runs: number; wickets: number; complete: boolean };
  last_five: { overs: number; runs: number; wickets: number; run_rate: number | null };
  max_overs: number;
  last_started_over: number;
}

export interface BallEvent {
  id: number;
  match_id: string;
  seq: number;
  loop_number: number;
  innings: number;
  over_number: number;
  ball_in_over: number;
  display_over: string;
  is_legal: boolean;
  batting_team: string;
  bowling_team: string;
  batsman: string;
  non_striker: string;
  bowler: string;
  runs_bat: number;
  extras: number;
  extra_type: 'wide' | 'noball' | 'bye' | 'legbye' | 'penalty' | null;
  wides: number;
  noballs: number;
  byes: number;
  legbyes: number;
  is_free_hit: boolean;
  next_striker: string | null;
  next_non_striker: string | null;
  detail_level: 'tracked' | 'event' | 'estimated';
  tracking: { source: string; ball: number[][]; players: Record<string, number[][]> } | null;
  replayed?: boolean;
  total_runs: number;
  is_wicket: boolean;
  wicket_type: string | null;
  dismissed_player: string | null;
  fielder: string | null;
  ball_speed_kph: number | null;
  shot_type: string | null;
  shot_region: string | null;
  shot_angle: number | null;
  shot_distance: number | null;
  pitch_x: number | null;
  pitch_y: number | null;
  commentary: string;
  commentary_provider: string;
  commentary_ready: boolean;
  turning_point: boolean;
  score_runs: number;
  score_wickets: number;
  legal_balls_total: number;
  overs: string;
  run_rate: number;
  win_prob_a: number;
  timestamp: string | null;
  badge: string;
}

export interface WormPoint {
  seq: number;
  innings: number;
  over_label: string;
  score: number;
  wickets: number;
  win_prob_a: number;
  is_wicket: boolean;
  runs: number;
}

export interface WagonPoint {
  seq: number;
  runs: number;
  angle: number;
  distance: number;
  batsman: string;
  shot_type: string;
  is_wicket: boolean;
}

export interface PitchPoint {
  seq: number;
  x: number;
  y: number;
  runs: number;
  is_wicket: boolean;
  speed: number;
  bowler: string;
}

export interface InningsSummaryData {
  innings: number;
  batting_team: string;
  score_line: string;
  headline: string;
  highlights: string[];
  top_performer: string;
  provider: string;
}

export interface SquadPlayer {
  name: string;
  full_name: string;
  role: 'bat' | 'wk' | 'all' | 'bowl' | null;
  bat_hand: 'R' | 'L' | null;
  bowl_arm: 'R' | 'L' | null;
  bowl_kind: 'pace' | 'spin' | null;
  bowl_style: string | null;
  keeper?: boolean;
}

export interface MatchInfo {
  played_on?: string;
  official_result?: string;
  player_of_match?: string | null;
  umpires?: string[];
  source_url?: string;
  poll_seconds?: number;
  agrees_with_provider?: boolean;
  provider_status?: string;
  synced_at?: number;
}

export interface MatchSnapshot {
  mode: 'simulated' | 'replay' | 'live';
  provider: string;
  attribution: string;
  interval_seconds: number;
  squads?: Record<string, SquadPlayer[]>;
  info?: MatchInfo;
  viewers?: number;
  new_batter_due: boolean;
  over_complete: boolean;
  free_hit_next: boolean;
  projection: { low: number; mid: number; high: number } | null;
  next_ball: { phase: string; wickets_down: string; sample_balls: number; wicket_pct: number; boundary_pct: number; six_pct: number; dot_pct: number } | null;
  as_of?: { seq: number; live: boolean };
  id: string;
  title: string;
  series: string;
  venue: string;
  format: string;
  status: 'live' | 'innings_break' | 'completed' | 'paused';
  is_looping: boolean;
  is_paused: boolean;
  loop_number: number;
  overs_per_innings: number;
  current_innings: number;
  last_seq: number;
  toss_text: string;
  batting_first: string;
  target_runs: number | null;
  runs_needed: number | null;
  balls_remaining: number;
  required_run_rate: number | null;
  result_text: string | null;
  team_a: TeamMeta;
  team_b: TeamMeta;
  score: {
    runs: number;
    wickets: number;
    overs: string;
    legal_balls: number;
    run_rate: number;
    required_run_rate: number | null;
    batting_team: string;
    bowling_team: string;
    completed_overs: number;
    current_over: number;
    last_started_over: number;
    next_open_over: number;
    prediction_innings: number;
  };
  innings: {
    '1': InningsData;
    '2': InningsData;
  };
  on_crease: BatterLine[];
  current_bowler: BowlerLine | null;
  recent_balls?: BallEvent[];
  win_prob: {
    team_a: number;
    team_b: number;
    team_a_short: string;
    team_b_short: string;
  };
  pressure: {
    index: number;
    label: string;
  };
  worm?: WormPoint[];
  wagon_wheel?: WagonPoint[];
  pitch_map?: PitchPoint[];
  innings_summaries?: InningsSummaryData[];
  total_balls_in_loop: number;
  updated_at: string | null;
}

export interface PredictionItem {
  id: number;
  innings: number;
  over: number;
  bucket: '0-5' | '6-10' | '11+';
  actual_runs: number | null;
  actual_bucket: string | null;
  points_awarded: number | null;
  scored: boolean;
  void: boolean;
}

export interface PredictionState {
  match_id: string;
  loop_number: number;
  innings: number;
  last_started_over: number;
  next_open_over: number;
  overs_per_innings: number;
  total_votes: number;
  distribution: Record<'0-5' | '6-10' | '11+', { count: number; pct: number }>;
  my_predictions: PredictionItem[];
}

export interface LeaderboardEntry {
  rank: number;
  user_id: number;
  name: string;
  is_bot: boolean;
  points: number;
  exact_hits: number;
  close_hits: number;
  total_predictions: number;
  streak: number;
  best_streak: number;
  accuracy: number;
}

export interface ChatMsg {
  id: number;
  user_id: number;
  user_name: string;
  user_role: 'fan' | 'admin';
  text: string;
  created_at: string | null;
  moderation_provider?: string;
}

export interface AskAnswer {
  answer: string;
  grounded: boolean;
  refused: boolean;
  facts_used: string[];
  provider: string;
  verified_numbers: boolean;
  latency_ms: number;
  tool: string | null;
  sections: Array<{ kind: 'verified' | 'analysis' | 'tactical' | 'hypothetical' | 'rule'; text: string }>;
  evidence: Array<{ label: string; value: string; seq?: number }>;
  missing: string;
  as_of: { overs?: string; innings?: number; last_seq?: number; balls?: number };
  simulated: boolean;
  suggestions: string[];
}

export interface PhaseRow { phase: string; from: number; to: number; runs: number; wickets: number; balls: number; run_rate: number | null; boundaries: number; dot_pct: number | null }
export interface InningsAnalytics {
  batting_team: string; bowling_team: string; runs: number; wickets: number; overs: string; legal_balls: number; run_rate: number; fours: number; sixes: number; dots: number; dot_pct: number;
  boundary_pct: number; extras: number; batting_card: BatterLine[]; bowling_card: BowlerLine[]; partnerships: Partnership[]; over_summary: OverSummaryItem[];
  last_five: { overs: number; runs: number; wickets: number; run_rate: number | null }; fall_of_wickets: FallOfWicket[]; phases: PhaseRow[];
  run_rate_by_over: Array<{ over: number; run_rate: number }>; bowler_overs: Record<string, Array<{ over: number; runs: number; wickets: number }>>;
  dismissals: Record<string, number>; shots: Array<{ shot: string; runs: number; balls: number }>; zones: Array<{ region: string; runs: number }>; has_shot_data: boolean; has_speed_data: boolean;
}
export interface MatchupRow { innings: number; batter: string; bowler: string; runs: number; balls: number; dots: number; fours: number; sixes: number; outs: number; strike_rate: number; seqs: number[] }
export interface Analytics {
  match_id: string; loop_number: number; last_seq: number; mode: string;
  innings: { '1': InningsAnalytics; '2': InningsAnalytics };
  momentum: Array<{ seq: number; innings: number; label: string; value: number }>;
  overs: Array<{ innings: number; over: number; bowler: string; batting_team: string; swing: number; for_team: string; runs: number; wickets: number; first_seq: number; last_seq: number }>;
  turning_points: Array<{ seq: number; innings: number; over: string; swing: number; for_team: string; what: string; batter: string; bowler: string }>;
  chase: Array<{ over: number; required: number; scoring: number; need: number; balls: number }>;
  matchups: MatchupRow[];
  same_stage: { balls: number; overs: string; first: { team: string; runs: number; wickets: number }; second: { team: string; runs: number; wickets: number } } | null;
  definitions: Record<string, string>;
  model: { name: string; source: string; matches: number; tested_on_matches: number; test_from: string; last_match: string; metrics: { chase_brier: number; coin_flip_brier: number; first_innings_brier: number } };
}

export interface Explanation { seq: number; summary: string[]; terms: Array<{ term: string; title: string; text: string }>; not_recorded: string[]; simulated: boolean }
export interface PlayerProfile extends SquadPlayer {
  role_label: string; team: string | null; style_source: string;
  t20i: null | {
    batting: { matches: number; innings: number; runs: number; average: number | null; strike_rate: number | null; high: string; fifties: number; hundreds: number; fours: number; sixes: number };
    bowling: null | { innings: number; overs: string; runs: number; wickets: number; economy: number; average: number | null; best: string };
    scope: string; through: string; caveat: string; license: string;
  };
}
export interface Poll { key: string; question: string; options: string[]; closed: boolean; answer: string | null; note?: string; votes: Record<string, number>; total: number; mine: string | null }
export interface MomentItem { id: number; match_id: string; match_title: string; mode: string; seq: number; note: string; ball: BallEvent; created_at: string }
export interface Badge { name: string; how: string; progress: number; target: number; earned: boolean }
export interface MenuItem { id: string; name: string; category: string; price_paise: number; veg: boolean; description: string; prep_minutes: number; art: string }
export interface Menu { is_demo: boolean; note: string; categories: string[]; items: MenuItem[]; stands: string[]; pickup_points: string[]; home_delivery: { available: boolean; reason: string } }
export interface FoodOrder {
  id: number; items: Array<{ item_id: string; name: string; quantity: number; price_paise: number; line_paise: number }>; total_paise: number; fulfilment: 'seat' | 'pickup'; location: string;
  is_demo: boolean; note: string; status: { key: string; label: string; index: number; eta_minutes: number }; steps: string[]; created_at: string; can_cancel: boolean;
}

export interface WorldTeamSide {
  name: string;
  short: string;
  img: string | null;
  color: string;
  score: string;
}

export interface WorldMatchItem {
  id: string;
  name: string;
  series: string;
  match_type: string;
  status: string;
  venue: string;
  date: string;
  is_live: boolean;
  is_completed: boolean;
  is_upcoming: boolean;
  team_a: WorldTeamSide;
  team_b: WorldTeamSide;
  link: string | null;
  source: string;
  follow?: { provider: string; provider_match_id: string } | null;
}

export interface WorldLiveResponse {
  source: string;
  source_label: string;
  api_key_configured: boolean;
  is_fallback: boolean;
  notice: string | null;
  matches: WorldMatchItem[];
  fetched_at_iso: string;
  cached?: boolean;
  cache_age_sec?: number;
  next_refresh_sec?: number;
  cooldown_sec?: number;
}

export interface TelemetryData {
  hub: {
    instance_id: string;
    mode: string;
    redis_connected: boolean;
    total_clients: number;
    clients_by_match: Record<string, number>;
    total_broadcasts: number;
    last_fanout_ms: number;
    max_fanout_ms: number;
    delivery_samples: number;
    delivery_p50_ms: number | null;
    delivery_p95_ms: number | null;
    slow_clients_dropped: number;
    gaps_repaired: number;
  };
  llm: {
    configured_count: number;
    fallback_mode: string;
    providers: Array<{
      name: string;
      configured: boolean;
      available: boolean;
      model: string;
      daily_limit: number;
      calls: number;
      errors: number;
      last_latency_ms: number;
      cooldown_sec: number;
      last_error: string;
    }>;
  };
  push: { enabled: boolean; public_key: string; ephemeral: boolean };
}

export interface RewriteResult { seq: number; batting_team: string; bowling_team: string; actual_pct: number; rewritten_pct: number; change: number; score_then: string; imagined: true }

/** One ball about to be bowled in Super Over. The server sets it; the browser animates it. */
export interface SuperOverDelivery { ball: number; bowler: string; kind: 'pace' | 'spin'; arm: 'L' | 'R'; speed: number; line: number; length: number; hint: string; field: Array<{ name: string; angle: number; frac: number }> }
export interface SuperOverBall { ball: number; runs: number; wicket: 'caught' | 'bowled' | null; fielder: string | null; angle: number | null; distance: number | null; shot: string; timing: 'perfect' | 'good' | 'early' | 'late' | 'miss' | 'left'; offset_ms: number | null; text: string }
export interface SuperOverGame { id: string; mode: 'daily' | 'ladder'; day: string; level: number; target: number; runs: number; wickets: number; balls_left: number; status: 'live' | 'won' | 'lost'; batter: string; balls: SuperOverBall[]; last: SuperOverBall | null; next: SuperOverDelivery | null; ranked: boolean }
export interface SuperOverRow { rank: number; name: string; you: boolean; level: number; runs: number; balls: number; won: boolean }
