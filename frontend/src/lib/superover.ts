/** Super Over, browser side: turns a delivery and a result from the server into something the ground can play. */
import type { BallEvent, SquadPlayer, SuperOverBall, SuperOverDelivery, SuperOverGame } from '../types';
import { planBall, type Plan } from '../three/recon';
import { plural } from './format';

/** Slow motion from the bowler's hand to the bat: a real ball leaves half a second, which is no game on a trackpad. */
export const SLOW = 0.42;
/** Past this many milliseconds the ball has gone by. Kept in step with POOR in backend/app/superover.py. */
export const TOO_LATE = 255;

const BLANK: Omit<BallEvent, 'seq' | 'bowler' | 'display_over' | 'ball_in_over'> = {
  id: 0, match_id: 'superover', loop_number: 1, innings: 2, over_number: 1, is_legal: true, batting_team: 'You', bowling_team: 'Bowlers', batsman: 'You', non_striker: 'Partner',
  runs_bat: 0, extras: 0, extra_type: null, wides: 0, noballs: 0, byes: 0, legbyes: 0, is_free_hit: false, next_striker: null, next_non_striker: null, detail_level: 'event', tracking: null,
  total_runs: 0, is_wicket: false, wicket_type: null, dismissed_player: null, fielder: null, ball_speed_kph: null, shot_type: 'play and miss', shot_region: null, shot_angle: null, shot_distance: null,
  pitch_x: null, pitch_y: null, commentary: '', commentary_provider: 'instant', commentary_ready: true, turning_point: false, score_runs: 0, score_wickets: 0, legal_balls_total: 0, overs: '0.0', run_rate: 0, win_prob_a: 50, timestamp: null, badge: '',
};

const bowlers = (d: SuperOverDelivery): SquadPlayer[] => [{ name: d.bowler, full_name: d.bowler, role: 'bowl', bat_hand: 'R', bowl_arm: d.arm, bowl_kind: d.kind, bowl_style: null }];

/** With no result yet, the ball on its way. With one, the whole of what happened. */
export function planDelivery(d: SuperOverDelivery, result?: Partial<SuperOverBall>): Plan {
  const caught = result?.wicket === 'caught';
  const ball: BallEvent = {
    ...BLANK, seq: d.ball, ball_in_over: d.ball, display_over: `0.${d.ball}`, bowler: d.bowler, ball_speed_kph: d.speed, pitch_x: d.line, pitch_y: d.length,
    shot_type: result?.shot ?? BLANK.shot_type, shot_angle: result?.angle ?? null, shot_distance: result?.distance ?? null,
    runs_bat: result?.runs ?? 0, total_runs: result?.runs ?? 0, is_wicket: Boolean(result?.wicket), wicket_type: result?.wicket ?? null, dismissed_player: result?.wicket ? 'You' : null, fielder: caught ? result!.fielder! : null,
  };
  return planBall(ball, { squad: [{ name: 'You', full_name: 'You', role: 'bat', bat_hand: 'R', bowl_arm: null, bowl_kind: null, bowl_style: null }], bowlers: bowlers(d), powerplay: false, field: d.field });
}

/** The shot a swing in that direction turns into, so the batter can start it before the server has answered. */
export function shotFor(angle: number, lofted: boolean): string {
  const rows: Array<[number, string, string]> = [[22, 'ramp', 'ramp'], [62, 'late cut', 'ramp'], [104, 'square cut', 'square cut'], [148, 'cover drive', 'lofted drive'], [188, 'straight drive', 'lofted drive'], [218, 'on drive', 'lofted drive'], [256, 'flick', 'slog sweep'], [302, 'pull', 'pull'], [361, 'glance', 'ramp']];
  const r = rows.find(([hi]) => ((angle % 360) + 360) % 360 < hi)!;
  return lofted ? r[2] : r[1];
}

export const token = (b: SuperOverBall): string => (b.wicket ? 'W' : String(b.runs));
export function shareText(g: SuperOverGame, url: string): string {
  const day = new Date(`${g.day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const icon = (b: SuperOverBall) => (b.wicket ? '🟥' : b.runs === 6 ? '🟨' : b.runs === 4 ? '🟦' : b.runs ? '⬜' : '⬛');
  const head = g.mode === 'daily' ? `Super Over, ${day}: ${g.runs}/${g.wickets}, par ${g.target}` : `Super Over, level ${g.level}: ${g.runs}/${g.wickets} chasing ${g.target}`;
  return `${head}\n${g.balls.map(icon).join('')}\n${url}`;
}
export const need = (g: SuperOverGame): string => {
  const left = g.target - g.runs;
  return left <= 0 ? (g.mode === 'daily' ? 'Past par. Every run counts now' : 'You did it') : `${plural(left, 'run')} ${g.mode === 'daily' ? 'to par' : 'to win'} from ${plural(g.balls_left, 'ball')}`;
};
