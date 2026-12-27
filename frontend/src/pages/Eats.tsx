import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, Minus, Plus, Search, ShoppingBag, UtensilsCrossed, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { plural, rupees, timeAgo } from '../lib/format';
import { useSession } from '../state/session';
import type { FoodOrder, Menu, MenuItem } from '../types';
import { Empty, Panel, Segmented } from '../ui/kit';

const CART = 'krikbuzz_cart_v2';
const read = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(CART) ?? '{}'); } catch { return {}; } };

const Art: React.FC<{ kind: string }> = ({ kind }) => {
  const body: Record<string, React.ReactNode> = {
    bun: <><path d="M14 38c0-13 9-19 22-19s22 6 22 19z" fill="#d99a4e" /><path d="M12 40h48v6H12z" fill="#8a4b22" /><path d="M14 47h44c0 6-4 9-9 9H23c-5 0-9-3-9-9z" fill="#e6b26a" /></>,
    burger: <><path d="M13 32c0-11 10-16 23-16s23 5 23 16z" fill="#d99a4e" /><path d="M11 33h50l-6 6-6-3-7 4-8-4-7 4-8-4z" fill="#69a84f" /><rect x="13" y="39" width="46" height="8" rx="4" fill="#6e3b20" /><path d="M14 49h44c0 5-4 8-9 8H23c-5 0-9-3-9-8z" fill="#e6b26a" /></>,
    samosa: <><path d="M36 14l22 38H14z" fill="#d08a3c" /><path d="M36 14l22 38H40z" fill="#b87430" /><ellipse cx="55" cy="54" rx="9" ry="4" fill="#5c2a17" /></>,
    bowl: <><ellipse cx="36" cy="33" rx="24" ry="9" fill="#d5692e" /><path d="M12 33c0 15 10 24 24 24s24-9 24-24c-4 6-13 9-24 9s-20-3-24-9z" fill="#cfd8d3" /><circle cx="30" cy="32" r="2.5" fill="#69a84f" /><circle cx="41" cy="34" r="2.5" fill="#f2e2b0" /></>,
    roll: <><rect x="25" y="12" width="22" height="46" rx="11" transform="rotate(28 36 35)" fill="#dba861" /><path d="M22 34l30 16-8 12c-8 4-26-4-30-14z" fill="#cfd8d3" /></>,
    box: <><path d="M14 28h44l-4 28H18z" fill="#b0452e" /><path d="M12 22h48v7H12z" fill="#e6c587" /><path d="M22 22c2-8 26-8 28 0z" fill="#f1d9a0" /></>,
    tub: <><path d="M18 30h36l-5 28H23z" fill="#b83b27" /><path d="M27 30h6l1 28h-5zM41 30h6l-3 28h-5z" fill="#fff" /><g fill="#f4e3ad"><circle cx="24" cy="26" r="7" /><circle cx="35" cy="21" r="8" /><circle cx="47" cy="26" r="7" /></g></>,
    tray: <><path d="M12 38h48l-6 18H18z" fill="#cfd8d3" /><g fill="#e2ab3c"><path d="M18 38l8-20 5 20zM30 38l7-24 6 24zM42 38l9-18 4 18z" /></g></>,
    cup: <><path d="M20 24h28l-4 32H24z" fill="#cfd8d3" /><path d="M21 30h26l-1 8H22z" fill="#a8682f" /><path d="M48 30c10 0 10 14-2 14" fill="none" stroke="#cfd8d3" strokeWidth="4" /></>,
    glass: <><path d="M22 18h28l-4 40H26z" fill="#cfe5dc" /><path d="M23 28h26l-3 30H26z" fill="#e9b94a" /><path d="M42 8l-6 22" stroke="#b83b27" strokeWidth="3.5" /></>,
    bottle: <><rect x="31" y="10" width="10" height="7" fill="#1f69b0" /><path d="M29 18h14c5 6 6 10 6 16v20c0 3-2 5-5 5H28c-3 0-5-2-5-5V34c0-6 1-10 6-16z" fill="#a9d4ee" /><rect x="23" y="34" width="26" height="11" fill="#1f69b0" /></>,
    kulfi: <><path d="M26 14c0-6 20-6 20 0l4 30H22z" fill="#f0dfae" /><rect x="33" y="44" width="6" height="18" rx="3" fill="#a87945" /><circle cx="32" cy="24" r="1.8" fill="#69a84f" /><circle cx="40" cy="33" r="1.8" fill="#69a84f" /></>,
  };
  return (
    <div className="border-line grid size-[5.5rem] shrink-0 place-items-center rounded-xl border" style={{ background: 'linear-gradient(145deg, var(--willow-wash), var(--raised))' }}>
      <svg viewBox="0 0 72 72" className="size-[4.65rem] drop-shadow-sm" aria-hidden="true">{body[kind] ?? body.bowl}</svg>
    </div>
  );
};
const Veg: React.FC<{ veg: boolean }> = ({ veg }) => <span role="img" aria-label={veg ? 'Vegetarian' : 'Not vegetarian'} title={veg ? 'Vegetarian' : 'Not vegetarian'} className="inline-grid size-4 shrink-0 place-items-center rounded-[3px] border-[1.5px]" style={{ borderColor: veg ? '#148a4a' : 'var(--leather)' }}><i className="size-2 rounded-full" style={{ background: veg ? '#148a4a' : 'var(--leather)' }} /></span>;

const Stepper: React.FC<{ n: number; set: (n: number) => void; name: string }> = ({ n, set, name }) => n === 0
  ? <button type="button" className="btn btn-small" onClick={() => set(1)} aria-label={`Add ${name}`}>Add</button>
  : <span className="bg-raised border-line inline-flex items-center rounded-lg border"><button type="button" className="icon-btn !size-8" aria-label={`One less ${name}`} onClick={() => set(n - 1)}><Minus size={15} /></button><b className="tnum w-6 text-center text-sm" aria-live="polite">{n}</b><button type="button" className="icon-btn !size-8" aria-label={`One more ${name}`} disabled={n >= 10} onClick={() => set(n + 1)}><Plus size={15} /></button></span>;

const OrderCard: React.FC<{ o: FoodOrder; onCancel: () => void }> = ({ o, onCancel }) => (
  <li className="border-line border-t px-4 py-4 first:border-t-0">
    <div className="flex items-baseline justify-between gap-3"><b>Order #{o.id}</b><span className="lbl">{timeAgo(o.created_at) === 'now' ? 'just now' : `${timeAgo(o.created_at)} ago`}</span></div>
    <p className="text-soft mt-0.5 text-sm">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}. <b className="text-ink">{rupees(o.total_paise)}</b> (demo)</p>
    <p className="lbl">{o.location}</p>
    {o.status.index < 0 ? <p className="text-leather mt-2 text-sm font-semibold">Cancelled</p> : (
      <>
        <ol className="mt-3 flex gap-1.5" aria-label={`Simulated status: ${o.status.label}`}>
          {o.steps.map((s, i) => (
            <li key={s} className="flex-1">
              <span className="block h-1.5 rounded-full transition-colors" style={{ background: i <= o.status.index ? 'var(--live-fill)' : 'var(--raised)' }} />
              <span className={`mt-1 block text-[0.7rem] leading-tight ${i === o.status.index ? 'text-live font-bold' : 'text-faint'}`}>{s}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2.5 text-xs text-soft">
          Simulated status{o.status.eta_minutes > 0 ? `, about ${plural(o.status.eta_minutes, 'demo minute')} left` : ''}
          {o.can_cancel && <button type="button" className="text-leather ml-3 font-semibold underline underline-offset-2" onClick={onCancel}>Cancel order</button>}
        </p>
      </>
    )}
  </li>
);

export const Eats: React.FC = () => {
  const { user, ask, toast } = useSession();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [error, setError] = useState('');
  const [cart, setCart] = useState<Record<string, number>>(read);
  const [category, setCategory] = useState('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [how, setHow] = useState<'seat' | 'pickup'>('seat');
  const [where, setWhere] = useState({ stand: '', row: '', seat: '', pickup: '' });
  const [orders, setOrders] = useState<FoodOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => { api.menu().then(setMenu).catch((e) => setError(e.message)); }, []);
  useEffect(() => { try { localStorage.setItem(CART, JSON.stringify(cart)); } catch { /* private window */ } }, [cart]);
  const load = useCallback(() => { if (user) api.orders().then((r) => setOrders(r.orders)).catch(() => {}); else setOrders([]); }, [user]);
  useEffect(load, [load]);
  const active = orders.some((o) => o.status.index >= 0 && o.status.index < 3);
  useEffect(() => { if (!active) return; const t = setInterval(load, 4000); return () => clearInterval(t); }, [active, load]);
  const set = (id: string, n: number) => setCart((c) => { const next = { ...c }; if (n <= 0) delete next[id]; else next[id] = Math.min(10, n); return next; });
  const lines = useMemo(() => Object.entries(cart).map(([id, n]) => ({ item: menu?.items.find((i) => i.id === id), n })).filter((l): l is { item: MenuItem; n: number } => !!l.item), [cart, menu]);
  const total = lines.reduce((a, l) => a + l.item.price_paise * l.n, 0);
  const count = lines.reduce((a, l) => a + l.n, 0);
  const place = async () => {
    if (!user) { ask('Sign in to place a demo order.'); return; }
    if (how === 'seat' && (!where.stand || !where.row.trim() || !where.seat.trim())) { setProblem('Choose your stand and fill in your row and seat.'); return; }
    if (how === 'pickup' && !where.pickup) { setProblem('Choose where to collect it.'); return; }
    setBusy(true); setProblem('');
    try { await api.placeOrder({ items: lines.map((l) => ({ item_id: l.item.id, quantity: l.n })), fulfilment: how, stand: how === 'seat' ? where.stand : where.pickup, row: where.row, seat: where.seat }); setCart({}); toast('Demo order placed. Nothing was charged.'); load(); document.getElementById('orders')?.scrollIntoView({ behavior: 'smooth' }); } catch (e) { setProblem(e instanceof ApiError ? e.message : 'The order did not go through.'); } finally { setBusy(false); }
  };
  if (error) return <div className="mx-auto max-w-[60rem] p-4"><Panel><Empty title="The menu didn't load">{error}</Empty></Panel></div>;
  if (!menu) return <div className="mx-auto max-w-[80rem] p-4"><div className="skeleton h-96" /></div>;
  const q = search.trim().toLowerCase();
  const items = menu.items.filter((i) => (category === 'All' || i.category === category) && (!vegOnly || i.veg) && (!q || `${i.name} ${i.description} ${i.category}`.toLowerCase().includes(q)));
  const comboIds = ['vada-pav', 'fries', 'chai'];
  const comboItems = comboIds.map((cid) => menu.items.find((i) => i.id === cid)).filter((x): x is MenuItem => !!x);
  const comboTotal = comboItems.reduce((sum, item) => sum + item.price_paise, 0);
  const catCount = (c: string) => (c === 'All' ? menu.items.length : menu.items.filter((i) => i.category === c).length);
  const addCombo = () => {
    setCart((cur) => {
      const next = { ...cur };
      comboItems.forEach((item) => { next[item.id] = Math.min(10, (next[item.id] ?? 0) + 1); });
      return next;
    });
    toast('Match-day combo added to your tray');
  };
  return (
    <div className="mx-auto max-w-[88rem] px-4 py-6 sm:px-6 lg:py-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-1">
        <div>
          <h1>Stadium Eats</h1>
          <p className="text-soft mt-1">Order to your seat, or pick it up at a counter, without missing a ball.</p>
        </div>
        <p className="border-line rounded-xl border px-3.5 py-2 text-sm font-semibold" style={{ background: 'var(--willow-wash)', color: 'var(--willow)', borderColor: 'color-mix(in srgb, var(--willow) 30%, transparent)' }}>
          Demo checkout · no payment is taken and nothing is cooked
        </p>
      </div>

      {comboItems.length === 3 && (
        <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ background: 'var(--accent-wash)', borderColor: 'color-mix(in srgb, var(--accent) 28%, var(--line))' }}>
          <div className="min-w-0">
            <p className="text-sm font-bold text-ink">Match-day combo · {comboItems.map((c) => c.name).join(' + ')}</p>
            <p className="lbl text-xs">Quick add from the live menu · <span className="tnum font-semibold text-ink">{rupees(comboTotal)}</span> (demo)</p>
          </div>
          <button type="button" className="btn btn-main btn-small shrink-0" onClick={addCombo}>
            <Plus size={14} aria-hidden /> Add combo
          </button>
        </div>
      )}

      <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
        <label className="relative w-full sm:max-w-xs sm:shrink-0">
          <span className="sr-only">Search menu</span>
          <Search size={16} className="text-faint pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" aria-hidden />
          <input type="search" className="field !pl-9" placeholder="Search food or drinks" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <div className="no-bar flex w-full min-w-0 items-center gap-2 overflow-x-auto pb-0.5 sm:flex-1 sm:pb-0">
          {['All', ...menu.categories].map((c) => (
            <button key={c} type="button" className="chip shrink-0" aria-pressed={category === c} onClick={() => setCategory(c)}>
              {c} <span className="tnum ml-1 opacity-70">({catCount(c)})</span>
            </button>
          ))}
          <button type="button" className="chip shrink-0" aria-pressed={vegOnly} onClick={() => setVegOnly((v) => !v)}>Vegetarian only</button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        {items.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {items.map((i) => (
              <li key={i.id} className="match-card flex gap-3.5 p-4">
                <Art kind={i.art} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <p className="flex min-w-0 items-center gap-2 text-sm font-bold"><Veg veg={i.veg} /><span className="truncate">{i.name}</span></p>
                    <span className="lbl inline-flex shrink-0 items-center gap-1 text-[0.72rem]"><Clock size={12} aria-hidden />{i.prep_minutes}m</span>
                  </div>
                  <p className="lbl mt-1 line-clamp-2 text-xs">{i.description}</p>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                    <b className="num text-xl">{rupees(i.price_paise)}</b>
                    <Stepper n={cart[i.id] ?? 0} set={(n) => set(i.id, n)} name={i.name} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="panel"><Empty title="No dishes match that filter" action={<button type="button" className="btn btn-small" onClick={() => { setCategory('All'); setVegOnly(false); setSearch(''); }}>Clear filters</button>}>Try another search or category.</Empty></div>
        )}

        <div id="eats-cart" className="space-y-4 lg:sticky lg:top-20">
          <Panel title="Your order" aside={count > 0 ? <span className="bg-accent-wash text-accent rounded-full px-2.5 py-0.5 text-xs font-bold">{plural(count, 'item')}</span> : undefined}>
            {!lines.length ? (
              <div className="py-6 text-center">
                <UtensilsCrossed size={28} className="text-faint mx-auto mb-2 opacity-70" aria-hidden />
                <p className="text-soft text-sm font-medium">Your tray is empty</p>
                <p className="lbl mt-1 text-xs">Add snacks or drinks from the menu to try demo checkout.</p>
              </div>
            ) : (
              <>
                <ul className="space-y-2">{lines.map((l) => <li key={l.item.id} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate font-medium">{l.item.name}</span><Stepper n={l.n} set={(n) => set(l.item.id, n)} name={l.item.name} /><span className="tnum w-14 text-right font-semibold">{rupees(l.item.price_paise * l.n)}</span><button type="button" className="text-faint hover:text-ink" aria-label={`Remove ${l.item.name}`} onClick={() => set(l.item.id, 0)}><X size={15} /></button></li>)}</ul>
                <p className="border-line mt-3 flex justify-between border-t pt-3 text-lg font-bold"><span>Total</span><span className="num text-2xl">{rupees(total)}</span></p>
                <div className="mt-4"><Segmented label="How to get it" value={how} onChange={(v) => { setHow(v); setProblem(''); }} options={[{ id: 'seat', label: 'To my seat' }, { id: 'pickup', label: 'Pick up' }]} /></div>
                {how === 'seat' ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <label className="col-span-2"><span className="lbl mb-1 block font-semibold">Stand</span><select className="field" value={where.stand} onChange={(e) => setWhere({ ...where, stand: e.target.value })}><option value="">Choose</option>{menu.stands.map((s) => <option key={s}>{s}</option>)}</select></label>
                    <label><span className="lbl mb-1 block font-semibold">Row</span><input className="field" value={where.row} maxLength={8} onChange={(e) => setWhere({ ...where, row: e.target.value })} /></label>
                    <label><span className="lbl mb-1 block font-semibold">Seat</span><input className="field" value={where.seat} maxLength={8} onChange={(e) => setWhere({ ...where, seat: e.target.value })} /></label>
                  </div>
                ) : (
                  <label className="mt-3 block"><span className="lbl mb-1 block font-semibold">Collect from</span><select className="field" value={where.pickup} onChange={(e) => setWhere({ ...where, pickup: e.target.value })}><option value="">Choose</option>{menu.pickup_points.map((s) => <option key={s}>{s}</option>)}</select></label>
                )}
                {problem && <p className="text-leather mt-3 text-sm font-medium" role="alert">{problem}</p>}
                <button type="button" className="btn btn-main mt-4 w-full" disabled={busy} onClick={() => void place()}>{busy ? 'Placing…' : 'Place demo order'}</button>
                <p className="lbl mt-2 text-center">You won't be asked for payment.</p>
              </>
            )}
          </Panel>
          {orders.length > 0 && <Panel id="orders" flush title="Your demo orders"><ul>{orders.slice(0, 6).map((o) => <OrderCard key={o.id} o={o} onCancel={() => void api.cancelOrder(o.id).then(() => { toast('Order cancelled'); load(); }).catch((e) => { toast(e.message); load(); })} />)}</ul></Panel>}
          <p className="lbl px-1">Home delivery isn't offered. {menu.home_delivery.reason}</p>
        </div>
      </div>

      {count > 0 && (
        <div className="fixed inset-x-3 bottom-[4.65rem] z-30 lg:hidden">
          <button type="button" onClick={() => document.getElementById('eats-cart')?.scrollIntoView({ behavior: 'smooth' })} className="btn btn-main flex w-full justify-between px-4 shadow-2xl">
            <span className="inline-flex items-center gap-2"><ShoppingBag size={18} aria-hidden /> {plural(count, 'item')}</span>
            <span className="tnum">{rupees(total)}, view order</span>
          </button>
        </div>
      )}
    </div>
  );
};
