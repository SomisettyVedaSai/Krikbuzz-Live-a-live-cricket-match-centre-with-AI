import type { BallEvent, MatchSnapshot } from '../types';

export const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;
export const rupees = (paise: number): string => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(paise / 100);
export const teamOf = (m: MatchSnapshot, name: string) => (name === m.team_a.name ? m.team_a : m.team_b);
export const surname = (n: string): string => n.split(' ').pop() ?? n;
export const ballClass = (b: Pick<BallEvent, 'is_wicket' | 'runs_bat' | 'extra_type' | 'total_runs'>): string =>
  b.is_wicket ? 'ball ball-w' : b.runs_bat === 6 ? 'ball ball-6' : b.runs_bat === 4 ? 'ball ball-4' : b.extra_type ? 'ball ball-x' : b.total_runs === 0 ? 'ball ball-dot' : 'ball';
export const ballText = (b: BallEvent): string => (b.is_wicket ? 'W' : b.total_runs === 0 ? '•' : b.badge);

export function outcome(b: BallEvent): string {
  if (b.is_wicket) return `Wicket: ${b.dismissed_player}`;
  if (b.runs_bat === 6) return 'Six';
  if (b.runs_bat === 4) return 'Four';
  if (b.extra_type) return { wide: 'Wide', noball: 'No-ball', bye: plural(b.byes, 'bye'), legbye: plural(b.legbyes, 'leg bye'), penalty: 'Penalty runs' }[b.extra_type] + (b.total_runs > 1 && (b.extra_type === 'wide' || b.extra_type === 'noball') ? `, ${b.total_runs} runs` : '');
  return b.runs_bat === 0 ? 'No run' : plural(b.runs_bat, 'run');
}

/** Balls worth stopping for. */
export const isKey = (b: BallEvent): boolean => b.is_wicket || b.runs_bat >= 4 || b.turning_point;

export function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`).getTime()) / 1000);
  return s < 45 ? 'now' : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`;
}

/** Hindi commentary, built from the same ball record as the English line and just as strict about it. */
export function hindiLine(b: BallEvent): string {
  const { batsman: bat, bowler: bowl, fielder } = b;
  const out = b.dismissed_player ?? bat;
  if (b.is_wicket) {
    switch (b.wicket_type) {
      case 'caught': return fielder && fielder !== bowl ? `आउट! ${bowl} की गेंद पर ${fielder} ने ${out} का कैच पकड़ा।` : `आउट! ${bowl} ने अपनी ही गेंद पर ${out} का कैच पकड़ा।`;
      case 'bowled': return `बोल्ड! ${bowl} की गेंद सीधे ${out} के स्टंप्स पर।`;
      case 'lbw': return `एलबीडब्ल्यू! ${bowl} ने ${out} को पगबाधा आउट किया।`;
      case 'stumped': return `स्टंप आउट! ${out} क्रीज़ से बाहर थे${fielder ? `, ${fielder} ने गिल्लियाँ बिखेर दीं` : ''}।`;
      case 'runout': return `रन आउट! ${out} क्रीज़ तक नहीं पहुँच सके।`;
      default: return `आउट! ${out} को पवेलियन लौटना होगा।`;
    }
  }
  if (b.extra_type === 'wide') return `वाइड गेंद, ${bowl} की ओर से ${b.extras} अतिरिक्त रन।`;
  if (b.extra_type === 'noball') return `नो बॉल! अगली गेंद पर फ़्री हिट मिलेगी।${b.runs_bat ? ` ${bat} ने ${b.runs_bat} रन भी लिए।` : ''}`;
  if (b.extra_type === 'bye') return `बाई के ${b.extras} रन।`;
  if (b.extra_type === 'legbye') return `लेग बाई के ${b.extras} रन।`;
  if (b.runs_bat === 6) return `छक्का! ${bat} ने ${bowl} की गेंद को सीमा रेखा के पार भेजा।`;
  if (b.runs_bat === 4) return `चौका! ${bowl} की गेंद पर ${bat} के चार रन।`;
  if (b.runs_bat === 0) return `कोई रन नहीं। ${bowl} की गेंद, सामने ${bat}।`;
  return `${bat} ने ${bowl} की गेंद पर ${b.runs_bat} रन लिए।`;
}

/** White or near-black, whichever reads better on a team's colour. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.24 ? '#10181a' : '#ffffff';
}
