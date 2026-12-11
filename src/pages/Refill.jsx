import { useEffect, useMemo, useState } from 'react';
import { useApp, useMe } from '../lib/app.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { cents, dateFr, todayIso, toCents } from '../lib/format.js';
import { Link, navigate } from '../lib/router.jsx';
import { Empty, ErrorNote, Field, Loading, PageHeader, Panel, PeoplePicker, ProductThumb, Stepper, toast } from '../components/ui.jsx';

/**
 * Saisie d'un remplissage, pensée pour le téléphone devant la machine :
 * pour chaque emplacement, combien il en reste, combien on en retire, combien on en ajoute.
 */
export default function Refill({ machineId }) {
  const machines = useApi('/machines');
  const active = (machines.data || []).filter((m) => m.status !== 'stock');

  useEffect(() => {
    if (!machineId && active.length === 1) navigate(`/remplir/${active[0].id}`, { replace: true });
  }, [machineId, active.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (machines.error) return <ErrorNote>{machines.error}</ErrorNote>;
  if (!machines.data) return <Loading />;

  if (!machineId) {
    return (
      <div>
        <PageHeader title="Remplissage" subtitle="Choisis la machine que tu remplis." />
        {!active.length && <Empty title="Aucune machine en service"><Link to="/machines" className="text-brand-600 underline">Ajoute une machine</Link> d'abord.</Empty>}
        <div className="grid gap-3 sm:grid-cols-2">
          {active.map((m) => (
            <Link key={m.id} to={`/remplir/${m.id}`} className="panel panel-pad block hover:border-ink-4">
              <div className="font-semibold">{m.name}</div>
              <div className="text-sm text-ink-3">{m.units} / {m.capacity} produits · {m.last_refill ? `dernier remplissage le ${dateFr(m.last_refill)}` : 'jamais remplie'}</div>
            </Link>
          ))}
        </div>
      </div>
    );
  }
  return <RefillForm key={machineId} machineId={machineId} />;
}

function RefillForm({ machineId }) {
  const machine = useApi(`/machines/${machineId}`);
  const products = useApi('/products');
  const [date, setDate] = useState(todayIso());
  const [lines, setLines] = useState({});
  const [cash, setCash] = useState('');
  const [card, setCard] = useState('');
  const [note, setNote] = useState('');
  const { settings } = useApp();
  const me = useMe();
  const [doneBy, setDoneBy] = useState([]);
  useEffect(() => { if (me) setDoneBy((d) => (d.length ? d : [me])); }, [me]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const slots = machine.data?.slots || [];
  useEffect(() => {
    // Par défaut : on suppose que rien n'a été vendu ; on corrige en comptant
    setLines(Object.fromEntries(slots.map((s) => [s.id, { counted: s.quantity, removed: 0, added: 0 }])));
  }, [machine.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const reserve = useMemo(() => new Map((products.data || []).map((p) => [p.id, p.reserve])), [products.data]);

  const summary = useMemo(() => {
    let sold = 0, revenue = 0, added = 0, removed = 0;
    const needs = new Map();
    for (const s of slots) {
      const l = lines[s.id];
      if (!l) continue;
      const v = Math.max(0, s.quantity - l.counted);
      sold += v;
      revenue += v * (s.sale_price_cents || 0);
      added += l.added;
      removed += l.removed;
      if (s.product_id && l.added) needs.set(s.product_id, (needs.get(s.product_id) || 0) + l.added);
    }
    const short = [...needs].filter(([pid, n]) => (reserve.get(pid) ?? 0) < n)
      .map(([pid]) => products.data?.find((p) => p.id === pid)?.name);
    return { sold, revenue, added, removed, short };
  }, [lines, slots, reserve, products.data]);

  if (machine.error) return <ErrorNote>{machine.error}</ErrorNote>;
  if (!machine.data || !products.data) return <Loading />;
  const m = machine.data;
  const set = (id, k, v) => setLines((l) => ({ ...l, [id]: { ...l[id], [k]: v } }));
  const fillAll = () => setLines((l) => Object.fromEntries(slots.map((s) => {
    const x = l[s.id];
    return [s.id, { ...x, added: s.product_id ? Math.max(0, s.capacity - (x.counted - x.removed)) : 0 }];
  })));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post('/refills', {
        machine_id: m.id, date, note, done_by: doneBy,
        cash_cents: cash.trim() ? toCents(cash) : null,
        card_cents: card.trim() ? toCents(card) : null,
        lines: slots.map((s) => ({ slot_id: s.id, counted_qty: lines[s.id].counted, removed: lines[s.id].removed, added: lines[s.id].added })),
      });
      toast(`Remplissage enregistré : ${summary.sold} vente(s)`);
      navigate(`/machines/${m.id}`);
    } catch (e) {
      setError(e.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  };

  if (!slots.length) {
    return (
      <div>
        <PageHeader title={`Remplir : ${m.name}`} />
        <Empty title="Cette machine n'a pas d'emplacement"><Link to={`/machines/${m.id}`} className="text-brand-600 underline">Crée ses emplacements</Link> d'abord.</Empty>
      </div>
    );
  }

  return (
    <div className="pb-24">
      <div className="mb-2 text-sm"><Link to="/remplir" className="text-ink-3 hover:text-ink">Remplissage</Link> <span className="text-ink-4">/</span></div>
      <PageHeader title={m.name}
        subtitle={m.last_refill ? `Dernier remplissage le ${dateFr(m.last_refill.date)}. Compte ce qui reste dans chaque emplacement.` : 'Premier remplissage : la machine est vide, indique seulement ce que tu ajoutes.'} />

      <ErrorNote>{error}</ErrorNote>

      <div className="mb-4 mt-3 grid gap-3 sm:grid-cols-3">
        <Field label="Date"><input type="date" className="field" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Monnaie relevée (€)" hint="Facultatif, pour contrôler la caisse"><input className="field" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0,00" /></Field>
        <Field label="Ventes CB depuis la dernière visite (€)" hint="Facultatif, voir l'appli du lecteur"><input className="field" inputMode="decimal" value={card} onChange={(e) => setCard(e.target.value)} placeholder="0,00" /></Field>
      </div>

      <div className="mb-3 flex items-center justify-between">
        <h2>Emplacements</h2>
        <button className="btn-ghost" onClick={fillAll}>Tout remplir au maximum</button>
      </div>

      <div className="space-y-2">
        {slots.map((s) => {
          const l = lines[s.id];
          if (!l) return null;
          const sold = s.quantity - l.counted;
          const after = l.counted - l.removed + l.added;
          return (
            <div key={s.id} className={`panel px-3 py-3 ${!s.product_id ? 'opacity-60' : ''}`}>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <ProductThumb image={s.product_image} name={s.product_name || ''} size={40} />
                  <span className="rounded bg-paper-2 px-1.5 py-0.5 text-xs font-semibold">{s.code}</span>
                  <span className="font-medium">{s.product_name || 'Vide'}</span>
                </div>
                <div className="shrink-0 text-xs text-ink-3">laissé : {s.quantity} · capacité {s.capacity}</div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <SlotInput label="Il en reste" value={l.counted} max={s.quantity} onChange={(v) => set(s.id, 'counted', v)} />
                <SlotInput label="Retirés (abîmés, périmés)" value={l.removed} max={l.counted} onChange={(v) => set(s.id, 'removed', v)} />
                <SlotInput label="Ajoutés" value={l.added} max={s.product_id ? s.capacity : 0} onChange={(v) => set(s.id, 'added', v)}
                  extra={s.product_id && <span className="text-xs text-ink-4">réserve : {reserve.get(s.product_id) ?? 0}</span>} />
              </div>
              <div className="mt-2 flex justify-between text-xs">
                <span className={sold > 0 ? 'font-medium text-brand-700' : 'text-ink-3'}>{sold} vendu(s)</span>
                <span className={after > s.capacity ? 'font-medium text-bad-700' : 'text-ink-3'}>après : {after} / {s.capacity}</span>
              </div>
            </div>
          );
        })}
      </div>

      <Panel className="mt-4"><div className="mb-3"><PeoplePicker members={settings?.members || []} value={doneBy} onChange={setDoneBy} label="Qui a rempli ?" /></div><Field label="Note"><textarea className="field" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Panne, prix changé, monnayeur plein…" /></Field></Panel>

      {/* Barre récapitulative fixée en bas */}
      <div className="fixed inset-x-0 bottom-[60px] z-30 border-t border-paper-3 bg-white/95 px-4 py-3 backdrop-blur md:bottom-0 md:left-60">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="text-sm">
            <div><span className="font-semibold tabular">{summary.sold}</span> vendu(s) · <span className="font-semibold tabular">{cents(summary.revenue)}</span></div>
            <div className="text-xs text-ink-3">{summary.added} ajouté(s){summary.removed ? ` · ${summary.removed} retiré(s)` : ''}
              {summary.short.length > 0 && <span className="text-warn-700"> · réserve insuffisante : {summary.short.join(', ')}</span>}
            </div>
          </div>
          <button className="btn-primary px-5 py-2.5" disabled={busy} onClick={submit}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </div>
    </div>
  );
}

function SlotInput({ label, value, max, onChange, extra }) {
  return (
    <div className="flex items-center justify-between gap-2 sm:block">
      <div className="text-xs text-ink-3 sm:mb-1">{label} {extra && <span className="ml-1">{extra}</span>}</div>
      <Stepper value={value} min={0} max={max} onChange={onChange} />
    </div>
  );
}
