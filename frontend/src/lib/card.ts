/** Draws a picture of a moment to share. Made in the browser, from the ball record, with no photo in it. */
import type { BallEvent } from '../types';
import { outcome } from './format';

const FONT = '"Anek Latin Variable", system-ui, sans-serif';

export interface CardData { heading: string; body: string; score: string; footer: string; colour: string; source: string }

function wrap(g: CanvasRenderingContext2D, text: string, width: number, limit: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  if (lines.length > limit) { lines.length = limit; lines[limit - 1] = `${lines[limit - 1].replace(/[ ,.]*$/, '')}...`; }
  return lines;
}

export async function drawCard(d: CardData): Promise<Blob> {
  await document.fonts?.load(`800 80px ${FONT}`).catch(() => {});
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 1200;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0d1411';
  g.fillRect(0, 0, 1200, 1200);
  g.fillStyle = '#155038';
  g.beginPath(); g.ellipse(600, 1010, 900, 560, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.2)';
  g.lineWidth = 4;
  g.setLineDash([22, 20]);
  g.beginPath(); g.ellipse(600, 1010, 430, 262, 0, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);
  g.fillStyle = '#c8b082';
  g.beginPath(); g.moveTo(560, 850); g.lineTo(640, 850); g.lineTo(672, 1180); g.lineTo(528, 1180); g.fill();
  g.fillStyle = 'rgba(13,20,17,.66)';
  g.fillRect(0, 0, 1200, 1200);
  g.fillStyle = d.colour;
  g.fillRect(0, 0, 1200, 18);
  g.fillStyle = '#f2f5f3';
  g.textBaseline = 'alphabetic';
  let size = 200;
  do { g.font = `800 ${size}px ${FONT}`; size -= 8; } while (g.measureText(d.heading).width > 1040 && size > 60);
  g.fillText(d.heading, 84, 290);
  g.font = `500 50px ${FONT}`;
  wrap(g, d.body, 1030, 5).forEach((l, i) => g.fillText(l, 84, 400 + i * 70));
  g.font = `800 120px ${FONT}`;
  g.fillStyle = '#3ed49d';
  g.fillText(d.score, 84, 920);
  g.font = `500 38px ${FONT}`;
  g.fillStyle = '#b4c2ba';
  wrap(g, d.footer, 1030, 2).forEach((l, i) => g.fillText(l, 84, 990 + i * 50));
  g.font = `600 30px ${FONT}`;
  g.fillStyle = '#87988f';
  g.fillText(`Krikbuzz Live · ${d.source}`, 84, 1130);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not draw the card'))), 'image/png'));
}

export const ballCard = (b: BallEvent, title: string, colour: string, mode: string): CardData => ({
  heading: b.is_wicket ? 'Wicket' : b.runs_bat === 6 ? 'Six' : b.runs_bat === 4 ? 'Four' : outcome(b),
  body: b.commentary, score: `${b.score_runs}/${b.score_wickets}`, footer: `${b.batting_team}, ${b.display_over} overs. ${title}`, colour,
  source: mode === 'simulated' ? 'Simulated match' : mode === 'replay' ? 'Data: Cricsheet' : 'Live match data',
});

/** Opens the share sheet where there is one, otherwise saves the picture. */
export async function shareCard(data: CardData, name: string, url: string): Promise<'shared' | 'saved' | 'closed'> {
  const blob = await drawCard(data);
  const file = new File([blob], `${name}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file], text: `${data.heading}. ${url}` }); return 'shared'; } catch { return 'closed'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'saved';
}
