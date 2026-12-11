import { useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { dateFr } from '../lib/format.js';
import { ConfirmButton, Empty, ErrorNote, Field, Loading, Modal, PageHeader, toast } from '../components/ui.jsx';
import { IconFile, IconPlus } from '../components/icons.jsx';

export const DOC_CATEGORIES = {
  contrat: 'Contrat', facture: 'Facture', justificatif: 'Ticket / justificatif', notice: 'Notice machine', administratif: 'Administratif', autre: 'Autre',
};
const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp';
const MAX = 15 * 1024 * 1024;
const size = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` : `${Math.ceil(b / 1024)} Ko`);

export default function Documents() {
  const docs = useApi('/documents');
  const machines = useApi('/machines');
  const [uploading, setUploading] = useState(false);
  const [filter, setFilter] = useState('tout');

  if (docs.error) return <ErrorNote>{docs.error}</ErrorNote>;
  if (!docs.data) return <Loading />;
  const list = docs.data.filter((d) => filter === 'tout' || d.category === filter);

  return (
    <div>
      <PageHeader title="Documents" subtitle="Contrat avec l'école, factures Promocash, tickets, notices des machines. PDF ou photo, 15 Mo maximum."
        actions={<button className="btn-primary" onClick={() => setUploading(true)}><IconPlus width={16} height={16} /> Ajouter</button>} />

      <div className="mb-4 flex flex-wrap gap-1.5">
        {[['tout', 'Tout'], ...Object.entries(DOC_CATEGORIES)].map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${filter === id ? 'border-ink bg-ink text-white' : 'border-paper-3 bg-white text-ink-3'}`}>{label}</button>
        ))}
      </div>

      {!list.length && <Empty title="Aucun document">Prends en photo un ticket de caisse ou ajoute un PDF.</Empty>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {list.map((d) => (
          <article key={d.id} className="flex flex-col overflow-hidden rounded-3xl border border-paper-3 bg-white shadow-sm">
            <a href={`/api/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="flex aspect-[4/3] items-center justify-center bg-paper">
              {d.mime.startsWith('image/')
                ? <img src={`/api/documents/${d.id}/file`} alt="" loading="lazy" className="h-full w-full object-cover" />
                : <span className="flex flex-col items-center gap-1 text-ink-3"><IconFile width={36} height={36} /><span className="text-xs font-semibold">PDF</span></span>}
            </a>
            <div className="flex flex-1 flex-col gap-1 p-3">
              <div className="line-clamp-2 text-sm font-semibold leading-tight">{d.title}</div>
              <div className="text-xs text-ink-3">{DOC_CATEGORIES[d.category]}{d.machine_name ? ` · ${d.machine_name}` : ''}</div>
              <div className="text-xs text-ink-4">{dateFr(d.created_at)} · {size(d.size)}{d.uploaded_by ? ` · ${d.uploaded_by}` : ''}</div>
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                <a className="btn-ghost min-w-[96px] flex-1 px-2 py-1.5 text-xs" href={`/api/documents/${d.id}/file?download=1`}>Télécharger</a>
                <ConfirmButton className="btn-ghost min-w-[96px] flex-1 px-2 py-1.5 text-xs text-bad-700" question="Confirmer" onConfirm={async () => {
                  try { await api.del(`/documents/${d.id}`); docs.reload(); } catch (e) { toast(e.message, 'bad'); }
                }}>Supprimer</ConfirmButton>
              </div>
            </div>
          </article>
        ))}
      </div>

      {uploading && <UploadForm machines={machines.data || []} onClose={() => setUploading(false)} onSaved={() => { setUploading(false); docs.reload(); }} />}
    </div>
  );
}

function UploadForm({ machines, onClose, onSaved }) {
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('facture');
  const [machineId, setMachineId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const pick = (f) => {
    setError(null);
    if (!f) return;
    if (!ACCEPT.split(',').includes(f.type)) return setError('Seulement des PDF ou des photos (PNG, JPEG, WebP).');
    if (f.size > MAX) return setError('Fichier trop lourd (15 Mo maximum).');
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ''));
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/documents', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': file.type,
          'x-title': encodeURIComponent(title),
          'x-category': category,
          'x-filename': encodeURIComponent(file.name),
          ...(machineId ? { 'x-machine-id': machineId } : {}),
        },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, data.error || `Erreur ${res.status}`);
      toast('Document ajouté');
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Ajouter un document" onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-primary" disabled={!file || !title.trim() || busy} onClick={send}>{busy ? 'Envoi…' : 'Ajouter'}</button></>}>
      <div className="space-y-3">
        <button type="button" onClick={() => input.current?.click()}
          className="flex w-full flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-paper-3 px-4 py-6 text-sm text-ink-3 hover:border-brand-500">
          <IconFile width={28} height={28} />
          {file ? <span className="font-medium text-ink">{file.name} ({size(file.size)})</span> : <span>Choisir un fichier ou prendre une photo</span>}
        </button>
        <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        <Field label="Titre"><input className="field" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Facture Promocash du 12/09" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type">
            <select className="field" value={category} onChange={(e) => setCategory(e.target.value)}>
              {Object.entries(DOC_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Machine (facultatif)">
            <select className="field" value={machineId} onChange={(e) => setMachineId(e.target.value)}>
              <option value="">Aucune</option>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
        </div>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}
