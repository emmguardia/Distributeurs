import { useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { centsRound, dateFr, daysSince } from '../lib/format.js';
import { Link, navigate } from '../lib/router.jsx';
import { Empty, ErrorNote, Loading, PageHeader, Tabs, toast } from '../components/ui.jsx';
import { IconChevron, IconPlus } from '../components/icons.jsx';
import MachineForm from '../components/MachineForm.jsx';
import { MACHINE_CATALOG, MACHINE_OPTIONS, catalogLabel } from '../../shared/machineCatalog.js';

export const TYPES = { snack: 'Snacks', boisson: 'Boissons', cafe: 'Café', mixte: 'Snacks et boissons' };
export const STATUS = { active: ['En service', 'chip-ok'], stock: ['En stock', 'chip-mute'], panne: ['En panne', 'chip-bad'] };

/** Crée la machine, puis sa grille d'emplacements si le modèle du catalogue en propose une. */
async function createMachine(body, model) {
  const { id } = await api.post('/machines', body);
  if (model?.trays && model?.perTray) {
    const slots = [];
    for (let r = 0; r < model.trays; r++) {
      for (let c = 1; c <= model.perTray; c++) slots.push({ code: `${String.fromCharCode(65 + r)}${c}`, product_id: null, capacity: 8 });
    }
    await api.put(`/machines/${id}/slots`, { slots });
  }
  return id;
}

export default function Machines() {
  const { data, error, reload } = useApi('/machines');
  const [creating, setCreating] = useState(null); // null | '' | id du modèle
  const [tab, setTab] = useState('nos');

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading />;

  return (
    <div>
      <PageHeader title="Machines" subtitle="Vos distributeurs, et les modèles qu'on peut acheter chez AS Loisirs ou KDA."
        actions={<button className="btn-primary" onClick={() => setCreating('')}><IconPlus width={16} height={16} /> Ajouter</button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'nos', label: `Nos machines (${data.length})` }, { id: 'catalogue', label: `Catalogue (${MACHINE_CATALOG.length})` }]} />

      {tab === 'nos' && (
        <>
          {!data.length && <Empty title="Aucune machine">Ajoute une machine, ou choisis un modèle dans l'onglet Catalogue.</Empty>}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data.map((m) => {
              const fill = m.capacity ? m.units / m.capacity : 0;
              const since = daysSince(m.last_refill);
              const [label, chip] = STATUS[m.status];
              const photo = MACHINE_CATALOG.find((x) => x.id === m.model)?.image;
              return (
                <Link key={m.id} to={`/machines/${m.id}`} className="panel panel-pad block transition hover:border-ink-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {photo && <img src={`/machines/${photo}`} alt="" className="h-14 w-11 shrink-0 rounded-lg object-cover" />}
                      <div className="min-w-0">
                        <div className="font-semibold">{m.name}</div>
                        <div className="text-sm text-ink-3">{TYPES[m.type]}{m.location ? ` · ${m.location}` : ''}</div>
                      </div>
                    </div>
                    <span className="flex flex-col items-end gap-1">
                      <span className={chip}>{label}</span>
                      {m.open_issues > 0 && <span className="chip-bad">{m.open_issues} souci{m.open_issues > 1 ? 's' : ''}</span>}
                    </span>
                  </div>
                  <div className="mt-4">
                    <div className="mb-1 flex justify-between text-xs text-ink-3">
                      <span>{m.units} / {m.capacity} produits</span>
                      <span className="tabular">{Math.round(fill * 100)} %</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-paper-2">
                      <div className={`h-full rounded-full ${fill < 0.3 ? 'bg-bad-500' : fill < 0.6 ? 'bg-warn-500' : 'bg-brand-500'}`} style={{ width: `${Math.min(100, fill * 100)}%` }} />
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-ink-3">
                    <span>{m.last_refill ? `Rempli le ${dateFr(m.last_refill)}${since > 0 ? ` (il y a ${since} j)` : ''}` : 'Jamais remplie'}</span>
                    <span className="flex items-center gap-1">{m.slot_count} empl. <IconChevron /></span>
                  </div>
                  {m.purchase_price_cents > 0 && <div className="mt-1 text-xs text-ink-4">Achetée {centsRound(m.purchase_price_cents)}</div>}
                </Link>
              );
            })}
          </div>
        </>
      )}

      {tab === 'catalogue' && <Catalogue onPick={(id) => setCreating(id)} />}

      {creating !== null && (
        <MachineForm initialModel={creating || undefined} onClose={() => setCreating(null)} onSave={async (body, model) => {
          const id = await createMachine(body, model);
          toast('Machine ajoutée');
          await reload();
          navigate(`/machines/${id}`);
        }} />
      )}
    </div>
  );
}

function Catalogue({ onPick }) {
  const [type, setType] = useState('tout');
  const list = MACHINE_CATALOG.filter((m) => type === 'tout' || (type === 'cafe' ? m.type === 'cafe' : m.type !== 'cafe'));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {[['tout', 'Tout'], ['snack', 'Snacks et boissons'], ['cafe', 'Café']].map(([id, label]) => (
          <button key={id} onClick={() => setType(id)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${type === id ? 'border-ink bg-ink text-white' : 'border-paper-3 bg-white text-ink-3'}`}>{label}</button>
        ))}
        <span className="text-xs text-ink-4">AS Loisirs : prix HT, options lecteur CB +{MACHINE_OPTIONS['AS Loisirs'].cb} €, monnayeur +{MACHINE_OPTIONS['AS Loisirs'].monnayeur} €, lecteur de billets +{MACHINE_OPTIONS['AS Loisirs'].billets} €. KDA : sur devis.</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {list.map((m) => (
          <article key={m.id} className="flex flex-col overflow-hidden rounded-3xl border border-paper-3 bg-white shadow-sm">
            <div className="aspect-[4/5] bg-paper">
              {m.image
                ? <img src={`/machines/${m.image}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                : <div className="flex h-full items-center justify-center text-sm text-ink-4">Pas de photo</div>}
            </div>
            <div className="flex flex-1 flex-col gap-1 p-4">
              <div className="text-xs font-medium text-ink-3">{m.supplier}</div>
              <h3 className="font-semibold leading-tight">{catalogLabel(m)}</h3>
              <div className="text-xs text-ink-3">{TYPES[m.type]}{m.selections ? ` · ${m.selections} sélections` : ''}</div>
              {m.capacity && <div className="text-xs text-ink-4">{m.capacity}</div>}
              <div className="mt-2 text-xl font-bold tabular">{m.price ? `${m.price.toLocaleString('fr-FR')} €` : 'Sur devis'}{m.price && <span className="ml-1 text-xs font-medium text-ink-3">HT</span>}</div>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                <button className="btn-primary min-w-[96px] flex-1 px-2 py-2 text-xs" onClick={() => onPick(m.id)}>On la prend</button>
                <a className="btn-ghost min-w-[96px] flex-1 px-2 py-2 text-xs" href={m.url} target="_blank" rel="noreferrer">Voir le site</a>
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
