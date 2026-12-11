import { useEffect, useState } from 'react';
import { useApp, useMe } from '../lib/app.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { cents, centsRound, dateFr, int, todayIso, toCents } from '../lib/format.js';
import { Link, navigate } from '../lib/router.jsx';
import { ConfirmButton, Empty, ErrorNote, Field, Loading, Modal, NumberInput, PageHeader, Panel, People, PeoplePicker, ProductThumb, Stat, toast } from '../components/ui.jsx';
import { IconPlus, IconTrash } from '../components/icons.jsx';
import MachineForm from '../components/MachineForm.jsx';
import { STATUS, TYPES } from './Machines.jsx';

export default function MachineDetail({ id }) {
  const machine = useApi(`/machines/${id}`);
  const products = useApi('/products');
  const refills = useApi(`/refills?machine_id=${id}`);
  const [editing, setEditing] = useState(false);

  if (machine.error) return <ErrorNote>{machine.error}</ErrorNote>;
  if (!machine.data || !products.data) return <Loading />;
  const m = machine.data;
  const [label, chip] = STATUS[m.status];
  const units = m.slots.reduce((s, x) => s + x.quantity, 0);
  const capacity = m.slots.reduce((s, x) => s + x.capacity, 0);
  const sold = (refills.data || []).reduce((s, r) => s + r.sold, 0);
  const revenue = (refills.data || []).reduce((s, r) => s + r.revenue_cents, 0);

  return (
    <div>
      <div className="mb-2 text-sm"><Link to="/machines" className="text-ink-3 hover:text-ink">Machines</Link> <span className="text-ink-4">/</span></div>
      <PageHeader
        title={m.name}
        subtitle={<>{TYPES[m.type]}{m.location ? ` · ${m.location}` : ''} · <span className={chip}>{label}</span></>}
        actions={<>
          <button className="btn-ghost" onClick={() => setEditing(true)}>Modifier</button>
          <Link to={`/remplir/${m.id}`} className="btn-primary">Remplir</Link>
        </>}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Remplissage" value={capacity ? `${Math.round((units / capacity) * 100)} %` : '—'} hint={`${units} / ${capacity} produits`} />
        <Stat label="Ventes comptées" value={int(sold)} hint={`${(refills.data || []).length} visites`} />
        <Stat label="Chiffre d'affaires" value={centsRound(revenue)} />
        <Stat label="Prix d'achat" value={centsRound(m.purchase_price_cents)} hint={m.purchase_date ? `le ${dateFr(m.purchase_date)}` : m.card_reader ? 'lecteur CB installé' : 'sans lecteur CB'} />
      </div>

      <Logbook machineId={m.id} />

      <div className="mt-5"><CashFloat machineId={m.id} /></div>

      <div className="mt-5"><SlotsEditor machine={m} products={products.data} onSaved={(d) => machine.setData(d)} /></div>

      <Panel title="Historique des remplissages" pad={false} className="mt-5">
        {!refills.data?.length ? (
          <div className="p-5 text-sm text-ink-3">Aucun remplissage. Le premier sert à noter ce que tu mets dans la machine vide.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table table-cards">
              <thead><tr><th>Date</th><th>Qui</th><th className="num">Vendus</th><th className="num">Ajoutés</th><th className="num">Retirés</th><th className="num">Chiffre d'affaires</th><th className="num">Argent relevé</th><th /></tr></thead>
              <tbody>
                {refills.data.map((r, i) => (
                  <tr key={r.id}>
                    <td className="font-medium">{dateFr(r.date)}{r.note && <div className="text-xs font-normal text-ink-3">{r.note}</div>}</td>
                    <td data-label="Qui"><People list={r.done_by} /></td>
                    <td data-label="Vendus" className="num">{r.sold}</td>
                    <td data-label="Ajoutés" className="num">{r.added}</td>
                    <td data-label="Retirés" className="num">{r.removed || '—'}</td>
                    <td data-label="Chiffre d'affaires" className="num">{cents(r.revenue_cents)}</td>
                    <td data-label="Argent relevé" className="num">{r.cash_cents !== null || r.card_cents !== null ? cents((r.cash_cents || 0) + (r.card_cents || 0)) : '—'}</td>
                    <td className="text-right">
                      {i === 0 && (
                        <ConfirmButton className="btn-ghost text-xs" question="Annuler ce remplissage ?" onConfirm={async () => {
                          try {
                            await api.del(`/refills/${r.id}`);
                            toast('Remplissage annulé');
                            refills.reload(); machine.reload();
                          } catch (e) { toast(e.message, 'bad'); }
                        }}>Annuler</ConfirmButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {m.notes && <Panel title="Notes" className="mt-5"><p className="whitespace-pre-wrap text-sm">{m.notes}</p></Panel>}

      <div className="mt-6">
        <ConfirmButton className="btn-ghost text-bad-700" question="Supprimer définitivement ?" onConfirm={async () => {
          try { await api.del(`/machines/${m.id}`); toast('Machine supprimée'); navigate('/machines'); } catch (e) { toast(e.message, 'bad'); }
        }}>Supprimer la machine</ConfirmButton>
      </div>

      {editing && <MachineForm machine={m} onClose={() => setEditing(false)} onSave={async (b) => { await api.put(`/machines/${m.id}`, b); toast('Enregistré'); machine.reload(); }} />}
    </div>
  );
}

function SlotsEditor({ machine, products, onSaved }) {
  const toRows = (slots) => slots.map((s) => ({ id: s.id, code: s.code, product_id: s.product_id, capacity: s.capacity, quantity: s.quantity }));
  const [rows, setRows] = useState(() => toRows(machine.slots));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState({ rows: 4, cols: 6, capacity: 10 });
  useEffect(() => { setRows(toRows(machine.slots)); setDirty(false); }, [machine]);

  const change = (i, k, v) => { setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x))); setDirty(true); };

  const save = async () => {
    setBusy(true);
    try {
      const d = await api.put(`/machines/${machine.id}/slots`, {
        slots: rows.map((r) => ({ id: r.id || null, code: r.code, product_id: r.product_id || null, capacity: r.capacity })),
      });
      onSaved(d);
      toast('Emplacements enregistrés');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };

  const generate = () => {
    const existing = new Set(rows.map((r) => r.code));
    const add = [];
    for (let i = 0; i < gen.rows; i++) {
      for (let j = 1; j <= gen.cols; j++) {
        const code = `${String.fromCharCode(65 + i)}${j}`;
        if (!existing.has(code)) add.push({ id: null, code, product_id: null, capacity: gen.capacity, quantity: 0 });
      }
    }
    setRows([...rows, ...add]);
    setDirty(true);
  };

  return (
    <Panel title="Emplacements" actions={dirty && <button className="btn-primary" disabled={busy} onClick={save}>Enregistrer</button>} pad={false}>
      {!rows.length ? (
        <div className="p-5">
          <Empty title="Aucun emplacement">Crée la grille de la machine d'un coup, puis choisis le produit de chaque emplacement.</Empty>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="text-sm"><span className="label">Rangées (A, B, C…)</span><NumberInput small className="w-20" value={gen.rows} min={1} max={26} onChange={(v) => setGen({ ...gen, rows: Math.round(v) })} /></label>
            <label className="text-sm"><span className="label">Colonnes</span><NumberInput small className="w-20" value={gen.cols} min={1} max={20} onChange={(v) => setGen({ ...gen, cols: Math.round(v) })} /></label>
            <label className="text-sm"><span className="label">Capacité par emplacement</span><NumberInput small className="w-20" value={gen.capacity} min={1} onChange={(v) => setGen({ ...gen, capacity: Math.round(v) })} /></label>
            <button className="btn-ghost" onClick={generate}>Créer la grille</button>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table table-cards">
            <thead><tr><th>Code</th><th>Produit</th><th className="num">Capacité</th><th className="num">Dedans</th><th /></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id || `n${i}`}>
                  <td data-label="Code"><input className="field field-sm w-20 uppercase" maxLength={12} value={r.code} onChange={(e) => change(i, 'code', e.target.value.toUpperCase())} /></td>
                  <td data-label="Produit">
                    <span className="flex items-center gap-2">
                    <ProductThumb image={products.find((p) => p.id === r.product_id)?.image} name={products.find((p) => p.id === r.product_id)?.name || ''} />
                    <select className="field field-sm min-w-[200px]" value={r.product_id || ''} disabled={r.quantity > 0}
                      title={r.quantity > 0 ? 'Vide l\'emplacement (remplissage) avant de changer de produit' : ''}
                      onChange={(e) => change(i, 'product_id', e.target.value ? Number(e.target.value) : null)}>
                      <option value="">— Vide —</option>
                      {products.filter((p) => p.active || p.id === r.product_id).map((p) => (
                        <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (inactif)'}</option>
                      ))}
                    </select>
                    </span>
                  </td>
                  <td data-label="Capacité"><NumberInput small className="w-20 md:ml-auto" value={r.capacity} min={0} onChange={(v) => change(i, 'capacity', Math.round(v))} /></td>
                  <td data-label="Dedans" className="num">{r.quantity}</td>
                  <td className="text-right">
                    <button className="btn-icon h-8 w-8" disabled={r.quantity > 0} aria-label="Supprimer l'emplacement"
                      title={r.quantity > 0 ? 'Emplacement non vide' : 'Supprimer'}
                      onClick={() => { setRows(rows.filter((_, j) => j !== i)); setDirty(true); }}>
                      <IconTrash />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-2 border-t border-paper-2 p-3">
            <button className="btn-ghost" onClick={() => { setRows([...rows, { id: null, code: `X${rows.length + 1}`, product_id: null, capacity: 10, quantity: 0 }]); setDirty(true); }}>
              <IconPlus width={16} height={16} /> Ajouter un emplacement
            </button>
            {dirty && <button className="btn-primary" disabled={busy} onClick={save}>Enregistrer les emplacements</button>}
          </div>
        </div>
      )}
      {dirty && !rows.length && <div className="p-3"><button className="btn-primary" onClick={save}>Enregistrer</button></div>}
    </Panel>
  );
}

/* ── Carnet de la machine : soucis, réparations, entretien ────────── */

export const EVENT_TYPES = {
  panne: ['Panne / souci', 'chip-bad'],
  reparation: ['Réparation', 'chip-ok'],
  entretien: ['Entretien', 'chip-mute'],
  nettoyage: ['Nettoyage', 'chip-mute'],
  autre: ['Autre', 'chip-mute'],
};

function Logbook({ machineId }) {
  const events = useApi(`/machine-events?machine_id=${machineId}`);
  const { settings } = useApp();
  const me = useMe();
  const [adding, setAdding] = useState(false);
  const [resolving, setResolving] = useState(null);
  const open = (events.data || []).filter((e) => e.status === 'ouvert');

  return (
    <Panel title={<span>Carnet de la machine {open.length > 0 && <span className="chip-bad ml-2">{open.length} souci{open.length > 1 ? 's' : ''} en cours</span>}</span>}
      actions={<button className="btn-primary" onClick={() => setAdding(true)}>Noter</button>} pad={false}>
      {!events.data ? <Loading /> : !events.data.length ? (
        <div className="p-5 text-sm text-ink-3">Rien pour l'instant. Note ici chaque panne, réparation ou entretien, avec la date et qui s'en est occupé.</div>
      ) : (
        <ol className="divide-y divide-paper-2">
          {events.data.map((e) => {
            const [label, chip] = EVENT_TYPES[e.type] || EVENT_TYPES.autre;
            return (
              <li key={e.id} className="flex flex-wrap items-start gap-3 px-4 py-3 md:px-5">
                <div className="w-20 shrink-0 text-sm font-medium tabular text-ink-2">{dateFr(e.date)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={chip}>{label}</span>
                    <span className="font-medium">{e.title}</span>
                    {e.status === 'ouvert' && <span className="chip-warn">En cours</span>}
                    {e.status === 'resolu' && e.type === 'panne' && <span className="chip-ok">Réglé le {dateFr(e.resolved_at)}</span>}
                  </div>
                  {e.details && <p className="mt-1 whitespace-pre-wrap text-sm text-ink-3">{e.details}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-ink-3">
                    <People list={e.done_by} />
                    {e.cost_cents > 0 && <span>Coût : {cents(e.cost_cents)}</span>}
                  </div>
                </div>
                <div className="flex gap-2">
                  {e.status === 'ouvert' && <button className="btn-ghost text-xs" onClick={() => setResolving(e)}>C'est réglé</button>}
                  <ConfirmButton className="btn-ghost px-2 py-1 text-xs text-bad-700" question="Confirmer" onConfirm={async () => {
                    try { await api.del(`/machine-events/${e.id}`); events.reload(); } catch (err) { toast(err.message, 'bad'); }
                  }}>Supprimer</ConfirmButton>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {adding && <EventForm machineId={machineId} members={settings?.members || []} me={me} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); events.reload(); }} />}
      {resolving && <ResolveForm event={resolving} members={settings?.members || []} me={me} onClose={() => setResolving(null)} onSaved={() => { setResolving(null); events.reload(); }} />}
    </Panel>
  );
}

function EventForm({ machineId, members, me, onClose, onSaved }) {
  const [f, setF] = useState({ date: todayIso(), type: 'panne', title: '', details: '', cost: '', status: 'ouvert', done_by: me ? [me] : [] });
  const [error, setError] = useState(null);
  const save = async () => {
    try {
      await api.post('/machine-events', {
        machine_id: Number(machineId), date: f.date, type: f.type, title: f.title, details: f.details,
        cost_cents: f.cost ? toCents(f.cost) : 0, status: f.type === 'panne' ? f.status : 'resolu', done_by: f.done_by,
      });
      toast('Noté dans le carnet');
      onSaved();
    } catch (e) { setError(e.message); }
  };
  return (
    <Modal title="Noter dans le carnet" onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-primary" disabled={!f.title.trim()} onClick={save}>Enregistrer</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type">
          <select className="field" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            {Object.entries(EVENT_TYPES).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Date"><input type="date" className="field" value={f.date} max={todayIso()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="En bref" className="sm:col-span-2"><input className="field" maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ex. Spirale B3 bloquée, monnayeur plein…" /></Field>
        <Field label="Détails" className="sm:col-span-2"><textarea className="field" rows={3} maxLength={2000} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} placeholder="Ce qui s'est passé, ce qui a été fait, pièce changée…" /></Field>
        <Field label="Coût (€)" hint="Pièce, technicien… facultatif"><input className="field" inputMode="decimal" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} placeholder="0,00" /></Field>
        {f.type === 'panne' && (
          <Field label="État">
            <select className="field" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="ouvert">Pas encore réglé</option><option value="resolu">Déjà réglé</option>
            </select>
          </Field>
        )}
        <div className="sm:col-span-2"><PeoplePicker members={members} value={f.done_by} onChange={(v) => setF({ ...f, done_by: v })} /></div>
        <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div>
      </div>
    </Modal>
  );
}

function ResolveForm({ event, members, me, onClose, onSaved }) {
  const [date, setDate] = useState(todayIso());
  const [doneBy, setDoneBy] = useState(me ? [me] : []);
  const [error, setError] = useState(null);
  return (
    <Modal title={`Réglé : ${event.title}`} onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-primary" onClick={async () => {
        try { await api.post(`/machine-events/${event.id}/resolve`, { date, done_by: doneBy }); toast('Souci marqué comme réglé'); onSaved(); } catch (e) { setError(e.message); }
      }}>Enregistrer</button></>}>
      <div className="space-y-3">
        <Field label="Réglé le"><input type="date" className="field" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} /></Field>
        <PeoplePicker members={members} value={doneBy} onChange={setDoneBy} label="Qui l'a réglé ?" />
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

/* ── Fond de caisse du monnayeur ──────────────────────────────────── */

const FLOAT_KINDS = { ajout: 'Monnaie ajoutée', retrait: 'Monnaie reprise', comptage: 'Comptage' };

function CashFloat({ machineId }) {
  const data = useApi(`/machines/${machineId}/float`);
  const { settings } = useApp();
  const me = useMe();
  const [f, setF] = useState(null);
  const [error, setError] = useState(null);
  if (!data.data) return null;
  const open = (kind) => { setError(null); setF({ kind, date: todayIso(), amount: '', note: '', done_by: me ? [me] : [] }); };
  const save = async () => {
    try {
      await api.post(`/machines/${machineId}/float`, { kind: f.kind, date: f.date, amount_cents: toCents(f.amount), note: f.note, done_by: f.done_by });
      toast('Fond de caisse mis à jour');
      setF(null);
      data.reload();
    } catch (e) { setError(e.message); }
  };
  return (
    <Panel title="Fond de caisse du monnayeur" pad={false}
      actions={<div className="flex flex-wrap gap-2">
        <button className="btn-ghost text-xs" onClick={() => open('ajout')}>Ajouter</button>
        <button className="btn-ghost text-xs" onClick={() => open('retrait')}>Reprendre</button>
        <button className="btn-ghost text-xs" onClick={() => open('comptage')}>Compter</button>
      </div>}>
      <div className="flex items-baseline gap-3 px-4 py-4 md:px-5">
        <span className="text-3xl font-bold tabular">{cents(data.data.balance)}</span>
        <span className="text-sm text-ink-3">de monnaie laissée pour rendre la monnaie (à ne pas compter comme une vente)</span>
      </div>
      {data.data.moves.length > 0 && (
        <ul className="divide-y divide-paper-2 border-t border-paper-2 text-sm">
          {data.data.moves.slice(0, 8).map((mv) => (
            <li key={mv.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 md:px-5">
              <span className="w-20 tabular text-ink-3">{dateFr(mv.date)}</span>
              <span className="flex-1">{FLOAT_KINDS[mv.kind]}{mv.kind === 'comptage' ? ` : ${cents(mv.counted_cents)} comptés` : ''}{mv.note ? ` · ${mv.note}` : ''}</span>
              <People list={mv.done_by} />
              <span className={`w-20 text-right font-semibold tabular ${mv.amount_cents < 0 ? 'text-bad-700' : 'text-brand-700'}`}>{mv.amount_cents > 0 ? '+' : ''}{cents(mv.amount_cents)}</span>
            </li>
          ))}
        </ul>
      )}
      {f && (
        <Modal title={FLOAT_KINDS[f.kind]} onClose={() => setF(null)}
          footer={<><button className="btn-ghost" onClick={() => setF(null)}>Annuler</button><button className="btn-primary" disabled={!f.amount} onClick={save}>Enregistrer</button></>}>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date"><input type="date" className="field" value={f.date} max={todayIso()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
              <Field label={f.kind === 'comptage' ? 'Montant compté dans le monnayeur (€)' : 'Montant (€)'}>
                <input className="field" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0,00" />
              </Field>
            </div>
            {f.kind === 'comptage' && <p className="text-xs text-ink-3">L'écart avec les {cents(data.data.balance)} attendus est enregistré.</p>}
            <Field label="Note"><input className="field" maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Ex. 20 pièces de 1 €, 20 de 50 cts" /></Field>
            <PeoplePicker members={settings?.members || []} value={f.done_by} onChange={(v) => setF({ ...f, done_by: v })} />
            <ErrorNote>{error}</ErrorNote>
          </div>
        </Modal>
      )}
    </Panel>
  );
}
