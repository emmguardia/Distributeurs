import { useState } from 'react';
import { fromCents, toCents } from '../lib/format.js';
import { MACHINE_CATALOG, MACHINE_OPTIONS, catalogLabel, findModel } from '../../shared/machineCatalog.js';
import { ErrorNote, Field, Modal, Toggle } from './ui.jsx';

const TYPE_LABEL = { snack: 'Snacks', boisson: 'Boissons', cafe: 'Café', mixte: 'Snacks et boissons' };
const SUPPLIERS = [...new Set(MACHINE_CATALOG.map((m) => m.supplier))];

/** Prix conseillé d'un modèle du catalogue, lecteur CB compris si demandé. */
export function catalogPrice(model, withCard) {
  if (!model?.price) return null;
  return model.price + (withCard ? MACHINE_OPTIONS[model.supplier]?.cb || 0 : 0);
}

export default function MachineForm({ machine, initialModel, onSave, onClose }) {
  const start = findModel(machine?.model || initialModel || '');
  const [f, setF] = useState(() => ({
    model: start?.id || '',
    name: machine?.name || (start ? catalogLabel(start) : ''),
    type: machine?.type || start?.type || 'snack',
    location: machine?.location || '',
    status: machine?.status || 'active',
    price: machine ? fromCents(machine.purchase_price_cents) : (start?.price ? String(catalogPrice(start, true)) : ''),
    purchase_date: machine?.purchase_date || '',
    card_reader: machine ? Boolean(machine.card_reader) : Boolean(start),
    notes: machine?.notes || (start ? describe(start) : ''),
  }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });
  const model = findModel(f.model);

  const pickModel = (id) => {
    const m = findModel(id);
    if (!m) return setF({ ...f, model: '' });
    setF({
      ...f, model: m.id, name: catalogLabel(m), type: m.type,
      price: m.price ? String(catalogPrice(m, f.card_reader)) : f.price,
      notes: describe(m),
    });
  };
  const toggleCard = (v) => setF({ ...f, card_reader: v, price: model?.price && !machine ? String(catalogPrice(model, v)) : f.price });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({
        name: f.name, type: f.type, location: f.location, status: f.status,
        purchase_price_cents: toCents(f.price || 0), purchase_date: f.purchase_date || null,
        card_reader: f.card_reader, notes: f.notes, model: f.model || null,
      }, model);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal wide title={machine ? 'Modifier la machine' : 'Nouvelle machine'} onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Annuler</button><button form="machine-form" className="btn-primary" disabled={busy || !f.name.trim()}>Enregistrer</button></>}>
      <form id="machine-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Modèle" hint="Choisis un modèle si vous l'achetez chez AS Loisirs ou KDA : nom, type, prix et emplacements sont remplis tout seuls">
            <select className="field" value={f.model} onChange={(e) => pickModel(e.target.value)}>
              <option value="">Autre machine (saisie libre)</option>
              {SUPPLIERS.map((s) => (
                <optgroup key={s} label={s}>
                  {MACHINE_CATALOG.filter((m) => m.supplier === s).map((m) => (
                    <option key={m.id} value={m.id}>{catalogLabel(m)} · {TYPE_LABEL[m.type]} · {m.price ? `${m.price.toLocaleString('fr-FR')} € HT` : 'sur devis'}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          {model && (
            <div className="mt-2 flex items-center gap-3 rounded-2xl bg-paper p-3 text-sm">
              {model.image && <img src={`/machines/${model.image}`} alt="" className="h-20 w-16 shrink-0 rounded-xl object-cover" />}
              <div className="min-w-0">
                <div className="font-semibold">{catalogLabel(model)} · {model.supplier}</div>
                <div className="text-ink-3">{[model.capacity, model.dimensions].filter(Boolean).join(' · ')}</div>
                {model.trays && <div className="text-xs text-ink-4">Grille créée : {model.trays} rangées × {model.perTray} emplacements</div>}
                <a href={model.url} target="_blank" rel="noreferrer" className="text-xs text-brand-600 underline">Voir chez {model.supplier}</a>
              </div>
            </div>
          )}
        </div>
        <Field label="Nom" className="sm:col-span-2"><input className="field" required maxLength={120} value={f.name} onChange={set('name')} placeholder="Ex. Boissons hall" /></Field>
        <Field label="Type">
          <select className="field" value={f.type} onChange={set('type')}>
            {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="État">
          <select className="field" value={f.status} onChange={set('status')}>
            <option value="active">En service</option><option value="stock">En stock</option><option value="panne">En panne</option>
          </select>
        </Field>
        <Field label="Emplacement" className="sm:col-span-2"><input className="field" maxLength={160} value={f.location} onChange={set('location')} placeholder="Ex. Rez-de-chaussée, près de la cafétéria" /></Field>
        <Field label="Prix d'achat (€ HT)" hint={model?.price ? `Prix ${model.supplier} : ${model.price} € HT${f.card_reader ? ` + lecteur CB ${MACHINE_OPTIONS[model.supplier]?.cb || 0} €` : ''}` : undefined}>
          <input className="field" inputMode="decimal" value={f.price} onChange={set('price')} />
        </Field>
        <Field label="Date d'achat"><input className="field" type="date" value={f.purchase_date} onChange={set('purchase_date')} /></Field>
        <div className="sm:col-span-2"><Toggle checked={f.card_reader} onChange={toggleCard} label="Lecteur de carte bancaire" /></div>
        <Field label="Notes" className="sm:col-span-2"><textarea className="field" rows={3} maxLength={1000} value={f.notes} onChange={set('notes')} placeholder="Numéro de série, code du monnayeur, contact du technicien…" /></Field>
        <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div>
      </form>
    </Modal>
  );
}

function describe(m) {
  return [`${catalogLabel(m)} (${m.supplier}, reconditionnée)`, m.capacity, m.dimensions, m.url].filter(Boolean).join('\n');
}
