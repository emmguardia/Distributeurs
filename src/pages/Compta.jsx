import { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { useApp, useMe } from '../lib/app.jsx';
import { cents, centsRound, dateFr, todayIso, toCents } from '../lib/format.js';
import { Link } from '../lib/router.jsx';
import {
  ConfirmButton, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Panel, People, PeoplePicker, Stat, Tabs, toast,
} from '../components/ui.jsx';
import { IconPlus } from '../components/icons.jsx';

export const CATEGORY_LABELS = {
  ventes: 'Ventes', apport: 'Apport des associés', remboursement: 'Remboursement', autre: 'Autre',
  achat_marchandises: 'Achat de marchandises', commission: 'Commission école', urssaf: 'URSSAF', assurance: 'Assurance',
  abonnement_cb: 'Abonnement CB', entretien: 'Pannes et entretien', transport: 'Transport', pret: 'Remboursement du prêt',
  materiel: 'Matériel', banque: 'Frais bancaires',
  electricite: 'Électricité',
};
const METHODS = { especes: 'Espèces', cb: 'Carte', virement: 'Virement', sumup: 'SumUp', stripe: 'Stripe', autre: 'Autre' };
const SOURCES = { remplissage: 'Remplissage', achat: 'Achat', depense: 'Dépense', saisie: 'Saisie' };

function lastMonth() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 7);
}

function yearRange(y) {
  return y === 'tout' ? '' : `?from=${y}-01-01&to=${y}-12-31`;
}

export default function Compta() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(String(thisYear));
  const [view, setView] = useState('tout');
  const [section, setSection] = useState('operations');
  const data = useApi(`/compta${yearRange(year)}`);
  const docs = useApi('/documents');
  const [adding, setAdding] = useState(null);
  const [attach, setAttach] = useState(null);

  const rows = useMemo(() => {
    const r = data.data?.rows || [];
    if (view === 'recettes') return r.filter((x) => x.direction === 'recette');
    if (view === 'achats') return r.filter((x) => x.direction === 'depense');
    if (view === 'sans') return r.filter((x) => x.direction === 'depense' && x.source !== 'saisie' && !x.document_id);
    return r;
  }, [data.data, view]);

  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  if (!data.data) return <Loading />;
  const d = data.data;
  const docById = new Map((docs.data || []).map((x) => [x.id, x]));

  return (
    <div>
      <PageHeader title="Comptabilité"
        subtitle="Livre des recettes et registre des achats de la micro-entreprise. Les remplissages et les achats arrivent ici tout seuls."
        actions={<>
          <a className="btn-ghost" href={`/api/compta/export.csv${yearRange(year)}`}>Exporter (Excel)</a>
          <button className="btn-primary" onClick={() => setAdding('depense')}><IconPlus width={16} height={16} /> Opération</button>
        </>} />

      <Tabs value={section} onChange={setSection} tabs={[
        { id: 'operations', label: 'Opérations' },
        { id: 'associes', label: 'Entre associés' },
        { id: 'commission', label: 'Commission école' },
      ]} />
      {section === 'associes' && <Partners />}
      {section === 'commission' && <Commission onPay={() => setAdding('commission')} />}
      {section === 'operations' && <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {[String(thisYear), String(thisYear - 1), 'tout'].map((y) => (
          <button key={y} onClick={() => setYear(y)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${year === y ? 'border-ink bg-ink text-white' : 'border-paper-3 bg-white text-ink-3'}`}>
            {y === 'tout' ? 'Tout' : y}
          </button>
        ))}
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Recettes" value={centsRound(d.totals.recette)} tone="good" hint={`dont ventes ${centsRound(d.chiffreAffaires)}`} />
        <Stat label="Dépenses" value={centsRound(d.totals.depense)} />
        <Stat label="Solde" value={centsRound(d.solde)} tone={d.solde >= 0 ? 'good' : 'bad'} hint="recettes − dépenses" />
        <Stat label="URSSAF à prévoir" value={centsRound(d.cotisationsEstimees)} tone="warn"
          hint={d.sansJustificatif ? `${d.sansJustificatif} dépense(s) sans justificatif` : 'sur les ventes encaissées'} />
      </div>

      <Panel pad={false}
        title={(
          <div className="flex flex-wrap gap-1">
            {[['tout', 'Tout'], ['recettes', 'Livre des recettes'], ['achats', 'Registre des achats'], ['sans', 'Sans justificatif']].map(([id, label]) => (
              <button key={id} onClick={() => setView(id)}
                className={`rounded-lg px-2.5 py-1 text-sm ${view === id ? 'bg-paper-2 font-semibold text-ink' : 'font-normal text-ink-3'}`}>{label}</button>
            ))}
          </div>
        )}>
        {!rows.length ? <div className="p-5"><Empty title="Aucune opération">Les remplissages avec l'argent relevé, les achats et les dépenses apparaîtront ici.</Empty></div> : (
          <div className="overflow-x-auto">
            <table className="table table-cards">
              <thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th>Qui</th><th>Justificatif</th><th className="num">Montant</th><th /></tr></thead>
              <tbody>
                {rows.slice().reverse().map((r) => {
                  const doc = r.document_id && docById.get(r.document_id);
                  return (
                    <tr key={r.key}>
                      <td className="whitespace-nowrap font-medium tabular">{dateFr(r.date)}</td>
                      <td data-label="Libellé"><div className="min-w-[200px]">{r.label}<div className="text-xs text-ink-4">{SOURCES[r.source]} · {METHODS[r.method] || r.method}</div></div></td>
                      <td data-label="Catégorie">{CATEGORY_LABELS[r.category] || r.category}</td>
                      <td data-label="Qui"><People list={r.done_by} /></td>
                      <td data-label="Justificatif">
                        {doc ? <a className="text-brand-600 underline" href={`/api/documents/${doc.id}/file`} target="_blank" rel="noreferrer">{doc.title}</a>
                          : r.direction === 'depense' && (r.source === 'achat' || r.source === 'depense')
                            ? <button className="text-xs text-warn-700 underline" onClick={() => setAttach(r)}>Ajouter</button>
                            : <span className="text-ink-4">—</span>}
                      </td>
                      <td data-label="Montant" className={`num font-semibold ${r.direction === 'recette' ? 'text-brand-700' : ''}`}>
                        {r.direction === 'recette' ? '+' : '−'} {cents(r.amount_cents)}
                      </td>
                      <td className="text-right">
                        {r.source === 'saisie' && (
                          <ConfirmButton className="btn-ghost px-2 py-1 text-xs text-bad-700" question="Confirmer" onConfirm={async () => {
                            try { await api.del(`/compta/entries/${r.source_id}`); data.reload(); } catch (e) { toast(e.message, 'bad'); }
                          }}>Supprimer</ConfirmButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Encaissements par carte" className="mt-5">
        <p className="text-sm text-ink-3">
          SumUp ou Stripe pourront remonter ici les ventes par carte automatiquement, comme sur Quisine. En attendant, note les ventes CB
          au moment du remplissage (champ « Ventes CB »). À brancher quand vous aurez choisi le lecteur : <Link to="/reglages" className="text-brand-600 underline">Réglages</Link>.
        </p>
      </Panel>
      </>}

      {adding && <EntryForm direction={adding} docs={docs.data || []} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); data.reload(); }} />}
      {attach && <AttachForm row={attach} docs={docs.data || []} onClose={() => setAttach(null)} onSaved={() => { setAttach(null); data.reload(); }} />}
    </div>
  );
}

function EntryForm({ direction: initialRaw, docs, onClose, onSaved }) {
  const initial = initialRaw === 'commission' ? 'depense' : initialRaw;
  const { settings } = useApp();
  const me = useMe();
  const [f, setF] = useState({
    direction: initial, date: todayIso(), category: initialRaw === 'commission' ? 'commission' : initial === 'recette' ? 'apport' : 'assurance',
    label: initialRaw === 'commission' ? 'Commission école' : '', amount: '', method: initialRaw === 'commission' ? 'virement' : 'cb', document_id: '', done_by: me ? [me] : [],
    paid_by: '', period: lastMonth(),
  });
  const [error, setError] = useState(null);
  const cats = f.direction === 'recette'
    ? ['ventes', 'apport', 'remboursement', 'autre']
    : ['assurance', 'abonnement_cb', 'entretien', 'transport', 'commission', 'urssaf', 'pret', 'materiel', 'banque', 'achat_marchandises', 'autre'];
  const save = async () => {
    try {
      await api.post('/compta/entries', {
        date: f.date, direction: f.direction, category: f.category, label: f.label, amount_cents: toCents(f.amount),
        method: f.method, document_id: f.document_id ? Number(f.document_id) : null, done_by: f.done_by,
        paid_by: f.paid_by || null, period: f.category === 'commission' ? f.period : null,
      });
      toast('Opération enregistrée');
      onSaved();
    } catch (e) { setError(e.message); }
  };
  return (
    <Modal title="Nouvelle opération" onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-primary" disabled={!f.label.trim() || !f.amount} onClick={save}>Enregistrer</button></>}>
      <div className="space-y-3">
        <div className="inline-flex rounded-xl bg-paper-2 p-1">
          {[['depense', 'Dépense'], ['recette', 'Recette']].map(([id, label]) => (
            <button key={id} onClick={() => setF({ ...f, direction: id, category: id === 'recette' ? 'apport' : 'assurance' })}
              className={`rounded-lg px-4 py-1.5 text-sm font-medium ${f.direction === id ? 'bg-white shadow-sm' : 'text-ink-3'}`}>{label}</button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date"><input type="date" className="field" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Montant (€)"><input className="field" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0,00" /></Field>
          <Field label="Catégorie">
            <select className="field" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {cats.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          </Field>
          <Field label="Moyen">
            <select className="field" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
              {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Libellé" className="sm:col-span-2"><input className="field" maxLength={200} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Ex. Assurance RC pro 2027, apport d'Alexandre…" /></Field>
          {f.category === 'commission' && (
            <Field label="Commission du mois"><input type="month" className="field" value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })} /></Field>
          )}
          <Field label={f.direction === 'recette' && f.category === 'apport' ? 'Apporté par' : 'Payé avec'} hint="Une carte perso compte comme avance">
            <select className="field" value={f.paid_by} onChange={(e) => setF({ ...f, paid_by: e.target.value })}>
              <option value="">{f.direction === 'recette' ? 'Non précisé' : "L'argent commun"}</option>
              {(settings?.members || []).map((m) => <option key={m} value={m}>{f.direction === 'recette' ? m : `La carte de ${m}`}</option>)}
            </select>
          </Field>
          <Field label="Justificatif" className="sm:col-span-2" hint="Ajoute d'abord le fichier dans Documents">
            <select className="field" value={f.document_id} onChange={(e) => setF({ ...f, document_id: e.target.value })}>
              <option value="">Aucun</option>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
            </select>
          </Field>
        </div>
        <PeoplePicker members={settings?.members || []} value={f.done_by} onChange={(v) => setF({ ...f, done_by: v })} />
        <p className="text-xs text-ink-3">La commission de l'école et l'URSSAF sont déjà estimées sur le tableau de bord : les saisir ici sert à garder la trace des paiements réels.</p>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

function AttachForm({ row, docs, onClose, onSaved }) {
  const [docId, setDocId] = useState('');
  const [error, setError] = useState(null);
  return (
    <Modal title={`Justificatif : ${row.label}`} onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-primary" disabled={!docId} onClick={async () => {
        try {
          await api.put('/compta/justificatif', { source: row.source, source_id: row.source_id, document_id: Number(docId) });
          toast('Justificatif rattaché');
          onSaved();
        } catch (e) { setError(e.message); }
      }}>Rattacher</button></>}>
      {!docs.length ? (
        <Empty title="Aucun document">Ajoute la facture ou le ticket dans <Link to="/documents" className="text-brand-600 underline">Documents</Link>, puis reviens ici.</Empty>
      ) : (
        <Field label="Document">
          <select className="field" value={docId} onChange={(e) => setDocId(e.target.value)}>
            <option value="">Choisir…</option>
            {docs.map((d) => <option key={d.id} value={d.id}>{dateFr(d.created_at)} · {d.title}</option>)}
          </select>
        </Field>
      )}
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
    </Modal>
  );
}

/* ── Entre associés ───────────────────────────────────────────────── */

function Partners() {
  const data = useApi('/compta/partners');
  const [transfer, setTransfer] = useState(null);
  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  if (!data.data) return <Loading />;
  const d = data.data;
  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-3">
        Ce que chacun a mis de sa poche : apports, achats et dépenses payés avec sa carte, remboursements faits à l'autre.
        L'idéal : tout le monde a mis la même part ({cents(d.share)} chacun pour l'instant).
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {d.balances.map((b) => (
          <div key={b.person} className="rounded-3xl border border-paper-3 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-lg font-semibold">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">{b.person.charAt(0)}</span>{b.person}
              </span>
              <span className={`text-xl font-bold tabular ${b.balance > 0 ? 'text-brand-700' : b.balance < 0 ? 'text-bad-700' : ''}`}>
                {b.balance > 0 ? '+' : ''}{cents(b.balance)}
              </span>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div><dt className="text-ink-3">Apports</dt><dd className="tabular">{cents(b.apports)}</dd></div>
              <div><dt className="text-ink-3">Avances (sa carte)</dt><dd className="tabular">{cents(b.avances)}</dd></div>
              <div><dt className="text-ink-3">A remboursé</dt><dd className="tabular">{cents(b.rembourse)}</dd></div>
              <div><dt className="text-ink-3">A reçu</dt><dd className="tabular">{cents(b.recu)}</dd></div>
            </dl>
          </div>
        ))}
      </div>

      <Panel title="Pour être quittes">
        {!d.settle.length ? <p className="text-sm text-ink-3">Personne ne doit rien à personne.</p> : (
          <ul className="space-y-2">
            {d.settle.map((t, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3">
                <span><b>{t.from}</b> doit <b className="tabular">{cents(t.amount_cents)}</b> à <b>{t.to}</b></span>
                <button className="btn-primary" onClick={() => setTransfer({ ...t, date: todayIso(), note: '' })}>C'est remboursé</button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {d.transfers.length > 0 && (
        <Panel title="Remboursements entre vous" pad={false}>
          <ul className="divide-y divide-paper-2 text-sm">
            {d.transfers.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 md:px-5">
                <span className="w-20 tabular text-ink-3">{dateFr(t.date)}</span>
                <span className="flex-1">{t.from_person} → {t.to_person}{t.note ? ` · ${t.note}` : ''}</span>
                <span className="font-semibold tabular">{cents(t.amount_cents)}</span>
                <ConfirmButton className="btn-ghost px-2 py-1 text-xs text-bad-700" question="Confirmer" onConfirm={async () => {
                  try { await api.del(`/compta/transfers/${t.id}`); data.reload(); } catch (e) { toast(e.message, 'bad'); }
                }}>Supprimer</ConfirmButton>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {transfer && (
        <Modal title="Remboursement" onClose={() => setTransfer(null)}
          footer={<><button className="btn-ghost" onClick={() => setTransfer(null)}>Annuler</button><button className="btn-primary" onClick={async () => {
            try {
              await api.post('/compta/transfers', { date: transfer.date, from_person: transfer.from, to_person: transfer.to, amount_cents: transfer.amount_cents, note: transfer.note });
              toast('Remboursement noté');
              setTransfer(null);
              data.reload();
            } catch (e) { toast(e.message, 'bad'); }
          }}>Enregistrer</button></>}>
          <div className="space-y-3">
            <p className="text-sm">{transfer.from} rembourse <b className="tabular">{cents(transfer.amount_cents)}</b> à {transfer.to}.</p>
            <Field label="Date"><input type="date" className="field" value={transfer.date} onChange={(e) => setTransfer({ ...transfer, date: e.target.value })} /></Field>
            <Field label="Note"><input className="field" maxLength={300} value={transfer.note} onChange={(e) => setTransfer({ ...transfer, note: e.target.value })} placeholder="Ex. virement Lydia" /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ── Commission de l'école ────────────────────────────────────────── */

function Commission({ onPay }) {
  const data = useApi('/compta/commission');
  const { settings } = useApp();
  if (data.error) return <ErrorNote>{data.error}</ErrorNote>;
  if (!data.data) return <Loading />;
  const rows = data.data.slice().reverse();
  const rest = data.data.reduce((t, m) => t + m.rest, 0);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Taux" value={`${Math.round((settings?.commissionRate ?? 0) * 100)} %`} hint="du chiffre d'affaires" />
        <Stat label="Reste à verser" value={centsRound(rest)} tone={rest > 0 ? 'warn' : 'good'} />
        <Stat label="À verser avant le" value={`${settings?.commissionDueDay ?? 10} du mois`} hint="pour le mois précédent" />
        <Stat label="Contrat" value={settings?.contractEnd ? `jusqu'au ${dateFr(settings.contractEnd)}` : 'à renseigner'} hint={settings?.contractStart ? `depuis le ${dateFr(settings.contractStart)}` : 'Réglages → Contrat'} />
      </div>
      <div className="flex justify-end"><button className="btn-primary" onClick={onPay}>Noter un versement</button></div>
      {!rows.length ? <Empty title="Pas encore de ventes">La commission se calcule à partir des ventes comptées aux remplissages.</Empty> : (
        <div className="panel overflow-x-auto">
          <table className="table table-cards">
            <thead><tr><th>Mois</th><th className="num">Ventes</th><th className="num">Commission due</th><th className="num">Versé</th><th className="num">Reste</th><th>État</th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.month}>
                  <td className="font-medium">{new Date(`${m.month}-01`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</td>
                  <td data-label="Ventes" className="num">{cents(m.revenue)}</td>
                  <td data-label="Commission due" className="num">{cents(m.due)}</td>
                  <td data-label="Versé" className="num">{cents(m.paid)}</td>
                  <td data-label="Reste" className="num font-semibold">{cents(m.rest)}</td>
                  <td data-label="État">{m.rest === 0 ? <span className="chip-ok">Réglé</span> : m.late ? <span className="chip-bad">En retard (le {dateFr(m.deadline)})</span> : <span className="chip-warn">Avant le {dateFr(m.deadline)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
