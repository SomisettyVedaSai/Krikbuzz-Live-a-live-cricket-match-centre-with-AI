/** Live engineering telemetry dashboard measured by the running server and browser. */
import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api } from '../lib/api';
import { useMatch } from '../state/match';
import type { TelemetryData } from '../types';
import { Bar, Empty, Panel } from '../ui/kit';

const Row: React.FC<{ k: string; v: React.ReactNode }> = ({ k, v }) => <div className="border-line flex items-baseline justify-between gap-4 border-t py-2.5 first:border-0"><dt className="text-soft text-sm">{k}</dt><dd className="tnum text-right font-semibold">{v}</dd></div>;
const ms = (n: number | null | undefined) => (n == null ? 'No samples' : `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`);

export const Status: React.FC = () => {
  const { live, status, rtt, delivery } = useMatch();
  const [t, setT] = useState<(TelemetryData & { live_feeds?: Record<string, { configured: boolean; poll_seconds: number }> }) | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { const f = () => api.telemetry().then((x) => { setT(x); setError(''); }).catch((e) => setError(e.message)); void f(); const i = setInterval(f, 3000); return () => clearInterval(i); }, []);
  const copySnapshot = async () => {
    if (!t) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify({ checked_at: new Date().toISOString(), status, rtt_ms: rtt, last_delivery_ms: delivery, hub: t.hub, llm_configured: t.llm.configured_count }, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };
  return (
    <div className="mx-auto max-w-[88rem] px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4">
        <div>
          <h1>System status</h1>
          <p className="text-soft mt-1">Measured live by the server and your browser every 3 seconds.</p>
        </div>
        {t && (
          <button type="button" className="btn btn-small" onClick={() => void copySnapshot()}>
            {copied ? <><Check size={15} className="text-live" aria-hidden /> Copied JSON</> : <><Copy size={15} aria-hidden /> Copy snapshot</>}
          </button>
        )}
      </div>
      {!t ? error ? <Panel><Empty title="The server didn't answer">{error}</Empty></Panel> : <div className="skeleton h-80" /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="panel p-4"><p className="lbl">Connection</p><p className="mt-1 flex items-center gap-2 text-lg font-bold"><i className="size-2.5 rounded-full" style={{ background: status === 'live' ? 'var(--live-fill)' : 'var(--willow)' }} />{{ live: 'Live', connecting: 'Connecting', reconnecting: 'Retrying', offline: 'Offline' }[status]}</p></div>
            <div className="panel p-4"><p className="lbl">Round trip</p><p className="num mt-1 text-3xl">{ms(rtt)}</p></div>
            <div className="panel p-4"><p className="lbl">Fans connected</p><p className="num mt-1 text-3xl">{t.hub.total_clients}</p></div>
            <div className="panel p-4"><p className="lbl">Delivery p95</p><p className="num mt-1 text-3xl" style={{ color: t.hub.delivery_p95_ms != null && t.hub.delivery_p95_ms < 1000 ? 'var(--live)' : undefined }}>{ms(t.hub.delivery_p95_ms)}</p></div>
          </div>

          {t.hub.delivery_p95_ms != null && (
            <Panel title="Under-1s fan-out SLA" aside={<span className="text-live text-sm font-bold">{t.hub.delivery_p95_ms < 1000 ? 'Passing' : 'Over target'} ({Math.round(t.hub.delivery_p95_ms)} / 1000 ms)</span>}>
              <Bar value={(t.hub.delivery_p95_ms / 1000) * 100} color={t.hub.delivery_p95_ms < 500 ? 'var(--live-fill)' : t.hub.delivery_p95_ms < 1000 ? 'var(--sun)' : 'var(--leather-fill)'} label={`p95 delivery ${Math.round(t.hub.delivery_p95_ms)} ms out of 1000 ms target`} />
              <p className="lbl mt-2 text-xs">Target: every ball delivered to every fan within 1,000 ms. Measured across {t.hub.delivery_samples} delivery samples ({t.hub.total_broadcasts} broadcasts).</p>
            </Panel>
          )}

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            <Panel title="This connection"><dl><Row k="Match" v={live?.title ?? '–'} /><Row k="Last ball, server to screen" v={ms(delivery)} /><Row k="Round trip" v={ms(rtt)} /></dl><p className="lbl mt-2">Server-to-screen compares two clocks, so it includes any clock skew.</p></Panel>
            <Panel title="Real-time hub"><dl><Row k="Instance" v={t.hub.instance_id} /><Row k="Multi-instance Redis" v={t.hub.redis_connected ? 'Connected' : 'Single server'} /><Row k="Delivery median (p50)" v={ms(t.hub.delivery_p50_ms)} /><Row k="Delivery p95" v={ms(t.hub.delivery_p95_ms)} /><Row k="Gaps repaired from DB" v={t.hub.gaps_repaired} /><Row k="Slow clients dropped" v={t.hub.slow_clients_dropped} /></dl></Panel>
          </div>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            <Panel title="AI providers" flush>
              <p className="text-soft px-4 pt-3 pb-3 text-sm">{t.llm.configured_count ? `${t.llm.configured_count} free-tier provider(s) configured with daily budgets.` : 'No AI key configured. Answers and commentary run directly from stored match data.'}</p>
              <div className="table-wrapper" tabIndex={0}>
                <table>
                  <thead className="t-head"><tr><th scope="col">Provider</th><th scope="col">Status</th><th scope="col">Today</th><th scope="col">Errors</th><th scope="col">Last</th></tr></thead>
                  <tbody>
                    {t.llm.providers.map((p) => {
                      const state = !p.configured ? ['No key', 'var(--raised)', 'var(--faint)'] : p.cooldown_sec > 0 ? [`Cooldown ${Math.ceil(p.cooldown_sec)} s`, 'var(--willow-wash)', 'var(--willow)'] : p.available ? ['Ready', 'var(--live-wash)', 'var(--live)'] : ['Budget hit', 'var(--leather-wash)', 'var(--leather)'];
                      return (
                        <tr key={p.name} className="t-row">
                          <th scope="row"><span className="font-semibold">{p.name}</span><span className="lbl block text-xs font-normal">{p.model}</span></th>
                          <td><span className="inline-flex rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap" style={{ background: state[1], color: state[2] }}>{state[0]}</span></td>
                          <td>{p.calls}/{p.daily_limit}</td>
                          <td>{p.errors}</td>
                          <td>{p.last_latency_ms ? ms(p.last_latency_ms) : '–'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
            <Panel title="Live feeds & alerts"><dl>{Object.entries(t.live_feeds ?? {}).map(([k, f]) => <Row key={k} k={k === 'cricketdata' ? 'CricketData.org' : 'Sportmonks'} v={f.configured ? `Polling every ${f.poll_seconds} s` : 'No key'} />)}<Row k="Web Push (VAPID)" v={t.push.enabled ? 'Ready' : 'Off'} /></dl></Panel>
          </div>
        </div>
      )}
    </div>
  );
};
