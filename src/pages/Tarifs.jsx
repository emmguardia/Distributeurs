import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { useApp } from '../lib/app.jsx';
import { cents } from '../lib/format.js';
import { Empty, ErrorNote, Loading, PageHeader, ProductThumb, Toggle, toast } from '../components/ui.jsx';

const MAX = 500;   // 5 €
const STEP = 5;    // 5 centimes
const FILTERS = [['tout', 'Tout'], ['boisson', 'Boissons'], ['snack', 'Snacks'], ['cafe', 'Café']];

/** Bénéfice d'une vente après commission de l'école, URSSAF et frais CB (montants en centimes). */
function netOf(price, cost, s) {
  if (!s) return price - cost;
  return price - cost - price * s.commissionRate - price * s.cotisationRate - s.cardFeeCentsPerSale;
}

export default function Tarifs() {
  const products = useApi('/products');
  const { settings } = useApp();
  const [filter, setFilter] = useState('tout');
  const [showInactive, setShowInactive] = useState(false);
  const [prices, setPrices] = useState({});     // prix en cours de réglage, par produit
  const timers = useRef({});

  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);

  const list = useMemo(() => (products.data || []).filter((p) => (showInactive || p.active) && (filter === 'tout' || p.category === filter)),
    [products.data, filter, showInactive]);

  if (products.error) return <ErrorNote>{products.error}</ErrorNote>;
  if (!products.data) return <Loading />;

  // Enregistre 0,6 s après le dernier mouvement du curseur
  const change = (p, value) => {
    setPrices((x) => ({ ...x, [p.id]: value }));
    clearTimeout(timers.current[p.id]);
    timers.current[p.id] = setTimeout(async () => {
      try {
        await api.put(`/products/${p.id}/price`, { sale_price_cents: value });
        products.setData((d) => d.map((x) => (x.id === p.id ? { ...x, sale_price_cents: value } : x)));
      } catch (e) { toast(e.message, 'bad'); }
    }, 600);
  };

  const avg = list.length
    ? list.reduce((t, p) => t + netOf(prices[p.id] ?? p.sale_price_cents, p.unit_cost_cents, settings), 0) / list.length
    : 0;

  return (
    <div>
      <PageHeader title="Tarifs" subtitle="Règle le prix de vente de chaque produit. Le curseur part du prix d'achat et va jusqu'à 5 €. Enregistré automatiquement." />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${filter === id ? 'border-ink bg-ink text-white' : 'border-paper-3 bg-white text-ink-3 hover:text-ink'}`}>
            {label}
          </button>
        ))}
        <Toggle checked={showInactive} onChange={setShowInactive} label="Inactifs" />
        <div className="ml-auto text-sm text-ink-3">
          Bénéfice net moyen : <span className="font-semibold text-ink tabular">{cents(avg)}</span> par vente
        </div>
      </div>

      <p className="mb-4 text-xs text-ink-3">
        « Net » = prix − achat − commission école ({Math.round((settings?.commissionRate ?? 0) * 100)} %) − URSSAF ({((settings?.cotisationRate ?? 0) * 100).toFixed(1).replace('.', ',')} %) − frais CB. Prix d'achat hors TVA.
      </p>

      {!list.length && <Empty title="Aucun produit" />}
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((p) => {
          const price = prices[p.id] ?? p.sale_price_cents;
          const cost = p.unit_cost_cents;
          const min = Math.min(MAX, Math.ceil(cost / STEP) * STEP);
          const gross = price - cost;
          const net = netOf(price, cost, settings);
          const pct = MAX > min ? ((price - min) / (MAX - min)) * 100 : 0;
          const tone = net < 0 ? 'text-bad-700' : net < 30 ? 'text-warn-700' : 'text-brand-700';
          return (
            <div key={p.id} className="panel flex items-center gap-4 p-4">
              <ProductThumb image={p.image} name={p.name} size={64} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold leading-snug">{p.name}</h3>
                  <span className="shrink-0 text-xl font-bold tabular">{cents(price)}</span>
                </div>
                <input type="range" min={min} max={MAX} step={STEP} value={Math.max(min, price)}
                  onChange={(e) => change(p, Number(e.target.value))}
                  aria-label={`Prix de vente de ${p.name}`}
                  className="price-range mt-2 w-full"
                  style={{ '--pct': `${pct}%` }} />
                <div className="mt-1 flex justify-between text-[11px] text-ink-4 tabular">
                  <span>achat {cents(cost)}</span><span>5,00 €</span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-xl bg-paper px-2 py-1.5"><div className="text-ink-3">Achat</div><div className="font-semibold tabular">{cents(cost)}</div></div>
                  <div className="rounded-xl bg-paper px-2 py-1.5"><div className="text-ink-3">Brut</div><div className="font-semibold tabular">{cents(gross)}</div></div>
                  <div className="rounded-xl bg-paper px-2 py-1.5"><div className="text-ink-3">Net</div><div className={`font-semibold tabular ${tone}`}>{cents(net)}</div></div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
