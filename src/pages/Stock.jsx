import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { cents, centsRound, dateFr, dec, fromCents, todayIso, toCents } from '../lib/format.js';
import { navigate, useLocation } from '../lib/router.jsx';
import {
  ConfirmButton, Empty, ErrorNote, Field, Loading, Modal, NumberInput, PageHeader, Panel, People, PeoplePicker, ProductThumb, Tabs, Toggle, toast,
} from '../components/ui.jsx';
import { useApp, useMe } from '../lib/app.jsx';
import { PRODUCT_IMAGES } from '../lib/productImages.js';
import { IconCart, IconGear, IconPlus, IconSearch, IconTrash } from '../components/icons.jsx';

const CATEGORIES = { snack: 'Snack', boisson: 'Boisson', cafe: 'Café', autre: 'Autre' };
const STATUS = {
  rupture: ['Rupture', 'chip-bad'],
  urgent: ['Bientôt vide', 'chip-warn'],
  a_commander: ['À commander', 'chip-mute'],
  ok: ['OK', 'chip-ok'],
  inutilise: ['Pas en machine', 'chip-mute'],
};

/* Commande Promocash : Drive (retrait) dès 200 €, livraison dès 250 €, sinon achat sur place. */
export const PROMOCASH_MIN = { drive: 20000, livraison: 25000 };

function Minimums({ totalCents, compact }) {
  const rows = [['drive', 'Drive (retrait)', PROMOCASH_MIN.drive], ['livraison', 'Livraison', PROMOCASH_MIN.livraison]];
  if (compact) {
    const next = rows.find(([, , min]) => totalCents < min);
    return <span>{next ? `encore ${cents(next[2] - totalCents)} pour ${next[1].toLowerCase()}` : 'livraison possible'}</span>;
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {rows.map(([id, label, min]) => {
        const ok = totalCents >= min;
        return (
          <div key={id} className={`rounded-2xl border px-3 py-2.5 ${ok ? 'border-brand-100 bg-brand-50' : 'border-paper-3 bg-paper'}`}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">{label}</span>
              <span className={ok ? 'font-semibold text-brand-700' : 'text-ink-3'}>{ok ? 'possible' : `encore ${cents(min - totalCents)}`}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, (totalCents / min) * 100)}%` }} />
            </div>
            <div className="mt-1 text-xs text-ink-4">minimum {cents(min)}</div>
          </div>
        );
      })}
    </div>
  );
}

/* Panier gardé sur l'appareil : { idProduit: nombre de lots } */
const BASKET_KEY = 'distributeurs-panier';
function useBasket() {
  const [basket, setBasket] = useState(() => {
    try { return JSON.parse(localStorage.getItem(BASKET_KEY)) || {}; } catch { return {}; }
  });
  useEffect(() => { localStorage.setItem(BASKET_KEY, JSON.stringify(basket)); }, [basket]);
  const setQty = (id, n) => setBasket((b) => {
    const next = { ...b };
    if (n > 0) next[id] = n; else delete next[id];
    return next;
  });
  return { basket, setQty, clear: () => setBasket({}), addMany: (lines) => setBasket((b) => {
    const next = { ...b };
    for (const l of lines) next[l.product_id] = Math.max(next[l.product_id] || 0, l.packs);
    return next;
  }) };
}

export default function Stock() {
  const { search } = useLocation();
  const tab = new URLSearchParams(search).get('onglet') || 'produits';
  const setTab = (t) => navigate(`/stock?onglet=${t}`, { replace: true });
  const products = useApi('/products');
  const { basket, setQty, clear, addMany } = useBasket();
  const [checkout, setCheckout] = useState(null); // lignes du formulaire d'achat
  const byId = useMemo(() => new Map((products.data || []).map((p) => [p.id, p])), [products.data]);
  const basketLines = Object.entries(basket).map(([id, packs]) => ({ product_id: Number(id), packs })).filter((l) => byId.has(l.product_id));
  const basketTotal = basketLines.reduce((t, l) => t + l.packs * byId.get(l.product_id).pack_price_cents, 0);

  return (
    <div className={basketLines.length ? 'pb-24' : ''}>
      <PageHeader title="Stock et achats" subtitle="Les produits, ce qu'il reste, et le panier pour la prochaine course chez Promocash."
        actions={<button className="btn-ghost" onClick={() => setCheckout([])}><IconPlus width={16} height={16} /> Saisir un achat</button>} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'produits', label: 'Produits' },
        { id: 'commande', label: 'Commande conseillée' },
        { id: 'achats', label: 'Achats' },
        { id: 'inventaire', label: 'Inventaire' },
        { id: 'peremption', label: 'Péremption' },
        { id: 'mouvements', label: 'Mouvements' },
      ]} />
      {products.error && <ErrorNote>{products.error}</ErrorNote>}
      {!products.data ? <Loading /> : (
        <>
          {tab === 'produits' && <ProductCards products={products.data} reload={products.reload} basket={basket} setQty={setQty} />}
          {tab === 'commande' && <Forecast onOrder={(lines) => { addMany(lines); setTab('produits'); toast('Ajouté au panier'); }} />}
          {tab === 'achats' && <Purchases key={checkout === null ? 'a' : 'b'} />}
          {tab === 'inventaire' && <Levels products={products.data} reload={products.reload} />}
          {tab === 'peremption' && <Expiry />}
          {tab === 'mouvements' && <Moves />}
        </>
      )}

      {basketLines.length > 0 && checkout === null && (
        <div className="fixed inset-x-3 bottom-[72px] z-30 md:bottom-5 md:left-[calc(16rem+1.5rem)] md:right-6">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 rounded-2xl bg-ink px-4 py-3 text-white shadow-xl">
            <div className="flex items-center gap-3 text-sm">
              <IconCart />
              <div>
                <div className="whitespace-nowrap font-semibold">{basketLines.length} produit{basketLines.length > 1 ? 's' : ''} · {basketLines.reduce((t, l) => t + l.packs, 0)} lot{basketLines.reduce((t, l) => t + l.packs, 0) > 1 ? 's' : ''}</div>
                <div className="text-xs text-white/70">{cents(basketTotal)} HT · <Minimums totalCents={basketTotal} compact /></div>
              </div>
            </div>
            <div className="flex gap-2">
              <button className="hidden rounded-xl px-3 py-2 text-sm text-white/70 hover:text-white sm:block" onClick={clear}>Vider</button>
              <button className="whitespace-nowrap rounded-xl bg-white px-4 py-2 text-sm font-semibold text-ink" onClick={() => setCheckout(basketLines)}>Panier</button>
            </div>
          </div>
        </div>
      )}

      {checkout !== null && products.data && (
        <PurchaseForm products={products.data} initial={checkout} fromBasket={checkout.length > 0}
          onClose={() => setCheckout(null)}
          onSaved={() => { if (checkout.length) clear(); setCheckout(null); products.reload(); setTab('achats'); }} />
      )}
    </div>
  );
}

/* ── Produits en cartes ───────────────────────────────────────────── */

const FILTERS = [['tout', 'Tout'], ['boisson', 'Boissons'], ['snack', 'Snacks'], ['cafe', 'Café']];

function stockChip(p) {
  if (!p.active) return ['Inactif', 'chip-mute'];
  if (p.total <= 0) return p.slot_count ? ['Rupture', 'chip-bad'] : ['Pas de stock', 'chip-mute'];
  if (p.min_stock && p.total <= p.min_stock) return ['Stock bas', 'chip-warn'];
  return [`${p.total} en stock`, 'chip-ok'];
}

function ProductCards({ products, reload, basket, setQty }) {
  const [filter, setFilter] = useState('tout');
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [edit, setEdit] = useState(null);
  const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const list = products.filter((p) => (showInactive || p.active)
    && (filter === 'tout' || p.category === filter)
    && (!q || norm(p.name).includes(norm(q))));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <IconSearch width={16} height={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" />
          <input className="field pl-9" placeholder="Chercher un produit" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)}
              className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${filter === id ? 'border-ink bg-ink text-white' : 'border-paper-3 bg-white text-ink-3 hover:text-ink'}`}>
              {label}
            </button>
          ))}
        </div>
        <Toggle checked={showInactive} onChange={setShowInactive} label="Inactifs" />
        <button className="btn-ghost" onClick={() => setEdit({})}><IconPlus width={16} height={16} /> Nouveau</button>
      </div>

      {!list.length && <Empty title="Aucun produit">Change le filtre ou ajoute un produit.</Empty>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {list.map((p) => {
          const qty = basket[p.id] || 0;
          const [chipLabel, chipClass] = stockChip(p);
          const margin = p.sale_price_cents - p.unit_cost_cents;
          return (
            <article key={p.id} className={`group flex flex-col overflow-hidden rounded-3xl border bg-white shadow-sm transition hover:shadow-md ${qty ? 'border-brand-500 ring-2 ring-brand-100' : 'border-paper-3'} ${p.active ? '' : 'opacity-60'}`}>
              <div className="relative aspect-[5/4] bg-white px-4 pb-2 pt-9">
                {p.image
                  ? <img src={`/produits/${p.image}`} alt="" loading="lazy" className="h-full w-full object-contain drop-shadow-sm transition group-hover:scale-105" />
                  : <div className="flex h-full items-center justify-center text-4xl font-semibold text-ink-4">{p.name.charAt(0)}</div>}
                <span className={`absolute left-3 top-3 ${chipClass}`}>{chipLabel}</span>
                <button onClick={() => setEdit(p)} aria-label={`Modifier ${p.name}`}
                  className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-ink-3 opacity-80 shadow-sm hover:text-ink group-hover:opacity-100">
                  <IconGear width={16} height={16} />
                </button>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-4">
                <h3 className="line-clamp-2 min-h-[2.5rem] text-[15px] font-semibold leading-tight">{p.name}</h3>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold tracking-tight tabular">{cents(p.sale_price_cents)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular ${margin < 0 ? 'bg-bad-50 text-bad-700' : 'bg-brand-50 text-brand-700'}`}>{margin >= 0 ? '+' : ''}{cents(margin)}</span>
                </div>
                <div className="space-y-0.5 text-xs text-ink-3 tabular">
                  <div>{p.units_per_pack > 1 ? <>Lot de {p.units_per_pack} · {cents(p.pack_price_cents)}</> : <>À l'unité · {cents(p.pack_price_cents)}</>}</div>
                  <div>Réserve {p.reserve} · en machine {p.in_machines}</div>
                </div>
                <div className="mt-auto pt-1">
                  {qty === 0 ? (
                    <button className="btn w-full rounded-2xl border border-paper-3 bg-paper py-2.5 text-ink hover:border-brand-500 hover:bg-brand-50" onClick={() => setQty(p.id, 1)}>
                      <IconCart width={16} height={16} /> Ajouter
                    </button>
                  ) : (
                    <div className="flex items-center justify-between rounded-2xl bg-brand-50 p-1">
                      <button className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-lg font-semibold shadow-sm" onClick={() => setQty(p.id, qty - 1)} aria-label="Un lot de moins">−</button>
                      <span className="text-sm font-semibold text-brand-700 tabular">{qty} lot{qty > 1 ? 's' : ''}{p.units_per_pack > 1 ? ` · ${qty * p.units_per_pack}` : ''}</span>
                      <button className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-lg font-semibold shadow-sm" onClick={() => setQty(p.id, qty + 1)} aria-label="Un lot de plus">+</button>
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {edit && <ProductForm product={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

/* ── Niveaux de stock ─────────────────────────────────────────────── */

function Levels({ products, reload }) {
  const [adjust, setAdjust] = useState(null);
  const [take, setTake] = useState(null);
  const personal = useApi('/stock/personal');
  const list = products.filter((p) => p.active || p.total !== 0);
  const value = list.reduce((s, p) => s + Math.max(0, p.total) * p.unit_cost_cents, 0);
  if (!list.length) return <Empty title="Aucun produit">Ajoute des produits dans l'onglet Produits.</Empty>;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-3">
        <span>Valeur du stock au prix d'achat : <span className="font-semibold text-ink">{centsRound(value)}</span></span>
        {personal.data?.totals?.length > 0 && (
          <span className="flex flex-wrap items-center gap-2">
            Pris pour soi :
            {personal.data.totals.map((t) => (
              <span key={t.person} className="chip-mute">{t.person} · {t.units} ({cents(t.value_cents)})</span>
            ))}
          </span>
        )}
      </div>
      <div className="panel overflow-x-auto">
        <table className="table table-cards">
          <thead><tr><th>Produit</th><th className="num">Réserve</th><th className="num">Dans les machines</th><th className="num">Total</th><th className="num">Seuil mini</th><th className="num">Valeur</th><th /></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td className="font-medium"><span className="flex min-w-[220px] items-center gap-3"><ProductThumb image={p.image} name={p.name} /><span>{p.name}<span className="ml-2 text-xs font-normal text-ink-4">{CATEGORIES[p.category]}</span></span></span></td>
                <td data-label="Réserve" className={`num ${p.reserve < 0 ? 'font-semibold text-bad-700' : ''}`}>{p.reserve}</td>
                <td data-label="Dans les machines" className="num">{p.in_machines}</td>
                <td data-label="Total" className={`num font-semibold ${p.total <= p.min_stock ? 'text-warn-700' : ''}`}>{p.total}</td>
                <td data-label="Seuil mini" className="num text-ink-3">{p.min_stock || '—'}</td>
                <td data-label="Valeur" className="num">{cents(Math.max(0, p.total) * p.unit_cost_cents)}</td>
                <td className="text-right">
                  <span className="inline-flex flex-wrap justify-end gap-2">
                    {p.reserve > 0 && <button className="btn-ghost text-xs" onClick={() => setTake(p)}>Prendre</button>}
                    <button className="btn-ghost text-xs" onClick={() => setAdjust(p)}>Corriger</button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {adjust && <AdjustForm product={adjust} onClose={() => setAdjust(null)} onSaved={() => { setAdjust(null); reload(); }} />}
      {take && <TakeForm product={take} onClose={() => setTake(null)} onSaved={() => { setTake(null); reload(); personal.reload(); }} />}
    </>
  );
}

/* Un associé se sert dans la réserve : juste pour garder le compte, sans dette. */
function TakeForm({ product, onClose, onSaved }) {
  const { settings } = useApp();
  const me = useMe();
  const [person, setPerson] = useState(me || '');
  const [qty, setQty] = useState(1);
  const [error, setError] = useState(null);
  const save = async (who = person) => {
    try {
      await api.post('/stock/personal', { product_id: product.id, person: who, qty, date: todayIso() });
      toast(`${who} a pris ${qty} ${product.name}`);
      onSaved();
    } catch (e) { setError(e.message); }
  };
  return (
    <Modal title={`Prendre : ${product.name}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <ProductThumb image={product.image} name={product.name} size={56} />
          <p className="text-sm text-ink-3">Pris dans la réserve ({product.reserve} restant), jamais dans une machine. Compté pour la personne, sans dette ni perte.</p>
        </div>
        <Field label="Combien ?"><NumberInput value={qty} min={1} max={Math.max(1, product.reserve)} onChange={(v) => setQty(Math.max(1, Math.round(v)))} /></Field>
        <div>
          <span className="label">Qui le prend ?</span>
          <div className="grid grid-cols-2 gap-2">
            {(settings?.members || []).map((m) => (
              <button key={m} className={`btn rounded-2xl border py-3 text-base ${person === m ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-paper-3 bg-white text-ink-2'}`}
                onClick={() => { setPerson(m); save(m); }}>
                {m}
              </button>
            ))}
          </div>
        </div>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

function AdjustForm({ product, onClose, onSaved }) {
  const [reason, setReason] = useState('ajustement');
  const [counted, setCounted] = useState(Math.max(0, product.reserve));
  const [lost, setLost] = useState(1);
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const qty = reason === 'perte' ? -lost : counted - product.reserve;
  const save = async () => {
    try {
      if (qty === 0) return onClose();
      await api.post('/stock/adjust', { product_id: product.id, date: todayIso(), qty, reason, note });
      toast('Stock corrigé');
      onSaved();
    } catch (e) { setError(e.message); }
  };
  return (
    <Modal title={`Corriger : ${product.name}`} onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-primary" onClick={save}>Enregistrer</button></>}>
      <div className="space-y-4">
        <div className="inline-flex rounded-lg bg-paper-2 p-1">
          <button onClick={() => setReason('ajustement')} className={`rounded-md px-3 py-1.5 text-sm ${reason === 'ajustement' ? 'bg-white shadow-sm' : 'text-ink-3'}`}>Inventaire</button>
          <button onClick={() => setReason('perte')} className={`rounded-md px-3 py-1.5 text-sm ${reason === 'perte' ? 'bg-white shadow-sm' : 'text-ink-3'}`}>Perte</button>
        </div>
        {reason === 'ajustement' ? (
          <Field label="Quantité réellement comptée dans la réserve" hint={`Actuellement enregistré : ${product.reserve}`}>
            <NumberInput value={counted} min={0} onChange={(v) => setCounted(Math.round(v))} />
          </Field>
        ) : (
          <Field label="Nombre perdu (périmé, cassé, volé)"><NumberInput value={lost} min={1} onChange={(v) => setLost(Math.round(v))} /></Field>
        )}
        <Field label="Note"><input className="field" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

/* ── Prévision de commande ────────────────────────────────────────── */

function Forecast({ onOrder }) {
  const settings = useApi('/settings');
  const [o, setO] = useState(null);
  const p = o || (settings.data && { leadDays: settings.data.leadDays, horizonDays: settings.data.horizonDays, windowDays: settings.data.windowDays });
  const fc = useApi(p ? `/stock/forecast?leadDays=${p.leadDays}&horizonDays=${p.horizonDays}&windowDays=${p.windowDays}` : null);
  const [onlyNeeded, setOnlyNeeded] = useState(true);

  const rows = useMemo(() => (fc.data || []).filter((r) => !onlyNeeded || r.packs > 0), [fc.data, onlyNeeded]);
  const bySupplier = useMemo(() => {
    const g = new Map();
    for (const r of rows.filter((x) => x.packs > 0)) {
      const k = r.supplier || 'Sans fournisseur';
      g.set(k, (g.get(k) || 0) + r.cost_cents);
    }
    return [...g];
  }, [rows]);
  const total = rows.reduce((s, r) => s + r.cost_cents, 0);

  if (!p) return <Loading />;
  return (
    <div className="space-y-4">
      <Panel>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Délai de livraison" hint="Jours entre la commande et la réception">
            <NumberInput value={p.leadDays} suffix="j" min={0} max={120} onChange={(v) => setO({ ...p, leadDays: Math.round(v) })} />
          </Field>
          <Field label="La commande doit couvrir" hint="Jours de ventes jusqu'à la commande suivante">
            <NumberInput value={p.horizonDays} suffix="j" min={1} max={365} onChange={(v) => setO({ ...p, horizonDays: Math.round(v) })} />
          </Field>
          <Field label="Rythme calculé sur" hint="Derniers jours observés aux remplissages">
            <NumberInput value={p.windowDays} suffix="j" min={7} max={730} onChange={(v) => setO({ ...p, windowDays: Math.round(v) })} />
          </Field>
        </div>
        <p className="mt-3 text-xs text-ink-3">
          À commander = ventes par jour × (délai + couverture) + seuil mini − stock total, arrondi au lot. Avant les vacances, réduis la couverture pour ne pas garder de périmés.
        </p>
      </Panel>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Toggle checked={onlyNeeded} onChange={setOnlyNeeded} label="Seulement ce qu'il faut commander" />
        <div className="flex items-center gap-3">
          <span className="text-sm">Total : <span className="font-semibold tabular">{cents(total)}</span></span>
          <button className="btn-primary" disabled={!rows.some((r) => r.packs > 0)}
            onClick={() => onOrder(rows.filter((r) => r.packs > 0).map((r) => ({ product_id: r.product_id, packs: r.packs })))}>
            Ajouter au panier
          </button>
        </div>
      </div>

      {fc.error && <ErrorNote>{fc.error}</ErrorNote>}
      {!fc.data ? <Loading /> : !rows.length ? (
        <Empty title="Rien à commander">Le stock couvre la période choisie. {onlyNeeded && 'Décoche le filtre pour tout voir.'}</Empty>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="table table-cards">
            <thead><tr><th>Produit</th><th>État</th><th className="num">Ventes / jour</th><th className="num">Stock total</th><th className="num">Jours restants</th><th className="num">Lots à commander</th><th className="num">Unités</th><th className="num">Coût</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const [label, chip] = STATUS[r.status];
                return (
                  <tr key={r.product_id}>
                    <td className="font-medium"><span className="flex min-w-[220px] items-center gap-3"><ProductThumb image={r.image} name={r.name} /><span>{r.name}{r.supplier && <span className="ml-2 text-xs font-normal text-ink-4">{r.supplier}</span>}</span></span></td>
                    <td data-label="État"><span className={chip}>{label}</span></td>
                    <td data-label="Ventes / jour" className="num">{dec(r.per_day)}</td>
                    <td data-label="Stock total" className="num">{r.total}</td>
                    <td data-label="Jours restants" className="num">{r.days_left === null ? '—' : dec(r.days_left)}</td>
                    <td data-label="Lots à commander" className="num font-semibold">{r.packs ? `${r.packs} × ${r.units_per_pack}` : '—'}</td>
                    <td data-label="Unités" className="num">{r.units || '—'}</td>
                    <td data-label="Coût" className="num">{r.cost_cents ? cents(r.cost_cents) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {bySupplier.length > 1 && (
        <Panel title="Par fournisseur">
          <ul className="space-y-1 text-sm">{bySupplier.map(([s, c]) => <li key={s} className="flex justify-between"><span>{s}</span><span className="tabular">{cents(c)}</span></li>)}</ul>
        </Panel>
      )}
    </div>
  );
}

/* ── Achats ───────────────────────────────────────────────────────── */

function Purchases() {
  const list = useApi('/stock/purchases');
  const [open, setOpen] = useState(null);
  if (list.error) return <ErrorNote>{list.error}</ErrorNote>;
  if (!list.data) return <Loading />;
  if (!list.data.length) return <Empty title="Aucun achat">Chaque achat (Promocash, Metro, supermarché…) ajoute les produits à la réserve.</Empty>;
  return (
    <>
      <div className="panel overflow-x-auto">
        <table className="table table-cards">
          <thead><tr><th>Date</th><th>Fournisseur</th><th>Qui</th><th className="num">Produits</th><th className="num">Unités</th><th className="num">Total</th><th /></tr></thead>
          <tbody>
            {list.data.map((p) => (
              <tr key={p.id}>
                <td className="font-medium">{dateFr(p.date)}</td>
                <td data-label="Fournisseur">{p.supplier || '—'}</td>
                <td data-label="Qui"><People list={p.done_by} /></td>
                <td data-label="Produits" className="num">{p.line_count}</td>
                <td data-label="Unités" className="num">{p.units}</td>
                <td data-label="Total" className="num font-semibold">{cents(p.total_cents)}</td>
                <td className="text-right"><button className="btn-ghost text-xs" onClick={() => setOpen(p.id)}>Détail</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && <PurchaseDetail id={open} onClose={() => setOpen(null)} onDeleted={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

function PurchaseDetail({ id, onClose, onDeleted }) {
  const { data } = useApi(`/stock/purchases/${id}`);
  return (
    <Modal title={data ? `Achat du ${dateFr(data.date)}` : 'Achat'} onClose={onClose}
      footer={<ConfirmButton question="Supprimer l'achat ?" onConfirm={async () => {
        try { await api.del(`/stock/purchases/${id}`); toast('Achat supprimé'); onDeleted(); } catch (e) { toast(e.message, 'bad'); }
      }}>Supprimer</ConfirmButton>}>
      {!data ? <Loading /> : (
        <>
          <p className="mb-3 text-sm text-ink-3">{data.supplier || 'Fournisseur non précisé'}{data.note ? ` · ${data.note}` : ''}</p>
          <table className="table">
            <thead><tr><th>Produit</th><th className="num">Unités</th><th className="num">Coût unitaire</th><th className="num">Total</th></tr></thead>
            <tbody>{data.lines.map((l) => (
              <tr key={l.id}><td>{l.product_name}</td><td className="num">{l.units}</td><td className="num">{cents(l.unit_cost_cents)}</td><td className="num">{cents(l.units * l.unit_cost_cents)}</td></tr>
            ))}</tbody>
          </table>
        </>
      )}
    </Modal>
  );
}

function PurchaseForm({ products, initial, fromBasket, onClose, onSaved }) {
  const { settings } = useApp();
  const me = useMe();
  const [doneBy, setDoneBy] = useState(me ? [me] : []);
  const [paidBy, setPaidBy] = useState('');
  const active = products.filter((p) => p.active);
  const byId = new Map(products.map((p) => [p.id, p]));
  const [date, setDate] = useState(todayIso());
  const [supplier, setSupplier] = useState('Promocash');
  const [note, setNote] = useState('');
  const [updatePrices, setUpdatePrices] = useState(true);
  const [lines, setLines] = useState(() => (initial.length ? initial : [{ product_id: active[0]?.id, packs: 1 }]).map((l) => ({
    product_id: l.product_id, packs: l.packs, extra: 0, price: fromCents(byId.get(l.product_id)?.pack_price_cents || 0), expiry: '',
  })));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (i, k, v) => setLines((ls) => ls.map((l, j) => {
    if (j !== i) return l;
    const next = { ...l, [k]: v };
    if (k === 'product_id') next.price = fromCents(byId.get(v)?.pack_price_cents || 0);
    return next;
  }));
  const total = lines.reduce((s, l) => {
    const p = byId.get(l.product_id);
    if (!p) return s;
    const unit = toCents(l.price) / p.units_per_pack;
    return s + Math.round(l.packs * toCents(l.price) + l.extra * unit);
  }, 0);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post('/stock/purchases', {
        date, supplier, note, update_prices: updatePrices, done_by: doneBy,
        lines: lines.filter((l) => l.product_id).map((l) => ({ product_id: l.product_id, packs: l.packs, extra_units: l.extra, pack_price_cents: toCents(l.price), expiry_date: l.expiry || null })),
        paid_by: paidBy || null,
      });
      toast('Achat enregistré, réserve mise à jour');
      onSaved();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal wide title="Saisir un achat" onClose={onClose}
      footer={<><span className="mr-auto self-center text-sm">Total : <span className="font-semibold tabular">{cents(total)}</span></span>
        <button className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-primary" disabled={busy || !active.length || !lines.length} onClick={save}>Enregistrer</button></>}>
      {!active.length && <div className="mb-3"><ErrorNote>Aucun produit actif : crée d'abord tes produits dans l'onglet Produits.</ErrorNote></div>}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Date"><input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Fournisseur"><input className="field" list="suppliers" maxLength={120} value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Promocash, Metro…" /></Field>
        <Field label="Note"><input className="field" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <datalist id="suppliers">{[...new Set(products.map((p) => p.supplier).filter(Boolean)), 'Promocash', 'Metro', 'Leclerc', 'Lidl'].map((s) => <option key={s} value={s} />)}</datalist>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => {
          const p = byId.get(l.product_id);
          return (
            <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-2xl border border-paper-2 p-2 sm:grid-cols-[1fr_80px_100px_80px_140px_40px]">
              <Field label="Produit" className="col-span-2 sm:col-span-1">
                <select className="field field-sm" value={l.product_id || ''} onChange={(e) => set(i, 'product_id', Number(e.target.value))}>
                  {active.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </Field>
              <Field label={`Lots${p ? ` de ${p.units_per_pack}` : ''}`}><NumberInput small value={l.packs} min={0} onChange={(v) => set(i, 'packs', Math.round(v))} /></Field>
              <Field label="Prix du lot (€)"><input className="field field-sm" inputMode="decimal" value={l.price} onChange={(e) => set(i, 'price', e.target.value)} /></Field>
              <Field label="+ à l'unité"><NumberInput small value={l.extra} min={0} onChange={(v) => set(i, 'extra', Math.round(v))} /></Field>
              <Field label="Date limite"><input type="date" className="field field-sm" value={l.expiry} onChange={(e) => set(i, 'expiry', e.target.value)} /></Field>
              <button className="btn-icon h-9 w-9" aria-label="Retirer la ligne" onClick={() => setLines(lines.filter((_, j) => j !== i))}><IconTrash /></button>
            </div>
          );
        })}
      </div>
      <button className="btn-ghost mt-3" onClick={() => setLines([...lines, { product_id: active[0]?.id, packs: 1, extra: 0, price: fromCents(active[0]?.pack_price_cents || 0), expiry: '' }])}>
        <IconPlus width={16} height={16} /> Ajouter une ligne
      </button>
      <div className="mt-4">
        <div className="mb-2 text-sm font-medium">Minimums de commande Promocash <span className="font-normal text-ink-4">(sinon, à récupérer sur place au magasin)</span></div>
        <Minimums totalCents={total} />
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <PeoplePicker members={settings?.members || []} value={doneBy} onChange={setDoneBy} label="Qui a fait les courses ?" />
        <Field label="Payé avec" hint="Si c'est la carte de quelqu'un, il est compté comme avance (Compta → Entre associés)">
          <select className="field" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            <option value="">L'argent commun</option>
            {(settings?.members || []).map((m) => <option key={m} value={m}>La carte de {m}</option>)}
          </select>
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Toggle checked={updatePrices} onChange={setUpdatePrices} label="Mettre à jour le prix d'achat des produits" />
        <button type="button" className="btn-ghost" onClick={async () => {
          const text = lines.filter((l) => byId.get(l.product_id)).map((l) => {
            const p = byId.get(l.product_id);
            return `- ${l.packs} × ${p.name}${p.units_per_pack > 1 ? ` (lot de ${p.units_per_pack})` : ''}`;
          }).join('\n');
          try { await navigator.clipboard.writeText(`Courses Promocash\n${text}`); toast('Liste de courses copiée'); } catch { toast('Copie impossible', 'bad'); }
        }}>Copier la liste de courses</button>
      </div>
      {fromBasket && <p className="mt-3 text-xs text-ink-3">Une fois l'achat enregistré, le panier est vidé et la réserve mise à jour.</p>}
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
    </Modal>
  );
}

/* ── Catalogue ────────────────────────────────────────────────────── */

function ProductForm({ product, onClose, onSaved }) {
  const [f, setF] = useState({
    name: product?.name || '', category: product?.category || 'snack',
    sale: product ? fromCents(product.sale_price_cents) : '1.50', pack: product ? fromCents(product.pack_price_cents) : '',
    units: product?.units_per_pack || 1, min: product?.min_stock || 0, supplier: product?.supplier || '', active: product ? Boolean(product.active) : true,
    image: product?.image || '',
  });
  const [error, setError] = useState(null);
  const body = () => ({
    name: f.name, category: f.category, sale_price_cents: toCents(f.sale), pack_price_cents: toCents(f.pack || 0),
    units_per_pack: f.units, min_stock: f.min, supplier: f.supplier, active: f.active, image: f.image || null,
  });
  const save = async () => {
    try {
      if (product) await api.put(`/products/${product.id}`, body()); else await api.post('/products', body());
      toast('Produit enregistré');
      onSaved();
    } catch (e) { setError(e.message); }
  };
  const unit = toCents(f.pack || 0) / Math.max(1, f.units);
  return (
    <Modal title={product ? 'Modifier le produit' : 'Nouveau produit'} onClose={onClose}
      footer={<>
        {product && <ConfirmButton className="btn-ghost mr-auto text-bad-700" question="Supprimer ?" onConfirm={async () => {
          try { await api.del(`/products/${product.id}`); toast('Produit supprimé'); onSaved(); } catch (e) { setError(e.message); }
        }}>Supprimer</ConfirmButton>}
        <button className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-primary" disabled={!f.name.trim()} onClick={save}>Enregistrer</button>
      </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nom" className="sm:col-span-2"><input className="field" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="flex items-end gap-3 sm:col-span-2">
          <ProductThumb image={f.image} name={f.name} size={56} />
          <Field label="Photo" className="flex-1">
            <select className="field" value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })}>
              <option value="">Sans photo</option>
              {PRODUCT_IMAGES.map((img) => <option key={img} value={img}>{img.replace('.webp', '').replaceAll('-', ' ')}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Catégorie">
          <select className="field" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Prix de vente (€)"><input className="field" inputMode="decimal" value={f.sale} onChange={(e) => setF({ ...f, sale: e.target.value })} /></Field>
        <Field label="Prix d'achat du lot (€)"><input className="field" inputMode="decimal" value={f.pack} onChange={(e) => setF({ ...f, pack: e.target.value })} /></Field>
        <Field label="Unités par lot" hint={`Coût unitaire : ${cents(unit)} · marge : ${cents(toCents(f.sale) - unit)}`}>
          <NumberInput value={f.units} min={1} onChange={(v) => setF({ ...f, units: Math.max(1, Math.round(v)) })} />
        </Field>
        <Field label="Seuil mini (réserve + machines)" hint="En dessous, le produit passe dans la commande"><NumberInput value={f.min} min={0} onChange={(v) => setF({ ...f, min: Math.round(v) })} /></Field>
        <Field label="Fournisseur habituel"><input className="field" maxLength={120} value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Produit vendu actuellement" /></div>
        <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div>
      </div>
    </Modal>
  );
}

/* ── Mouvements ───────────────────────────────────────────────────── */

const REASONS = { achat: 'Achat', remplissage: 'Mis en machine', perte: 'Perte', ajustement: 'Inventaire', perso: 'Pris pour soi' };

function Moves() {
  const moves = useApi('/stock/moves');
  if (moves.error) return <ErrorNote>{moves.error}</ErrorNote>;
  if (!moves.data) return <Loading />;
  if (!moves.data.length) return <Empty title="Aucun mouvement">Les achats, remplissages et corrections apparaissent ici.</Empty>;
  return (
    <div className="panel overflow-x-auto">
      <table className="table table-cards">
        <thead><tr><th>Date</th><th>Produit</th><th>Type</th><th className="num">Quantité</th><th>Détail</th><th /></tr></thead>
        <tbody>
          {moves.data.map((m) => (
            <tr key={m.id}>
              <td className="font-medium">{dateFr(m.date)}</td>
              <td data-label="Produit">{m.product_name}</td>
              <td data-label="Type">{REASONS[m.reason] || m.reason}</td>
              <td data-label="Quantité" className={`num font-semibold ${m.qty < 0 ? 'text-ink-2' : 'text-brand-700'}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
              <td data-label="Détail" className="text-ink-3">{m.note || '—'}</td>
              <td className="text-right">
                {!m.ref_type && (
                  <ConfirmButton className="btn-ghost px-2 py-1 text-xs text-bad-700" question="Confirmer" onConfirm={async () => {
                    try { await api.del(`/stock/moves/${m.id}`); moves.reload(); } catch (e) { toast(e.message, 'bad'); }
                  }}><IconTrash /> Supprimer</ConfirmButton>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── Péremption ───────────────────────────────────────────────────── */

function Expiry() {
  const lots = useApi('/stock/expiry');
  const { settings } = useApp();
  if (lots.error) return <ErrorNote>{lots.error}</ErrorNote>;
  if (!lots.data) return <Loading />;
  if (!lots.data.length) return <Empty title="Aucune date limite en stock">Note la date limite de chaque lot quand tu saisis un achat.</Empty>;
  const warn = settings?.expiryWarnDays ?? 14;
  return (
    <>
      <p className="mb-3 text-sm text-ink-3">Le reste de chaque lot est estimé : on suppose que les plus anciens partent en premier. Alerte à moins de {warn} jours.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {lots.data.map((l) => {
          const tone = l.days < 0 ? 'chip-bad' : l.days <= warn ? 'chip-warn' : 'chip-ok';
          return (
            <div key={l.line_id} className="panel flex items-center gap-4 p-4">
              <ProductThumb image={l.image} name={l.name || ''} size={56} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold leading-snug">{l.name}</div>
                <div className="mt-1 text-sm text-ink-3">{l.remaining} à écouler · acheté le {dateFr(l.purchase_date)}</div>
              </div>
              <div className="text-right">
                <span className={tone}>{l.days < 0 ? 'Périmé' : l.days === 0 ? "Aujourd'hui" : `${l.days} j`}</span>
                <div className="mt-1 text-xs text-ink-3 tabular">{dateFr(l.expiry_date)}</div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
