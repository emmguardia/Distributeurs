import { useEffect, useState } from 'react';
import { useApi } from '../lib/useApi.js';
import { api } from '../lib/api.js';
import { useApp, useMe } from '../lib/app.jsx';
import { ConfirmButton, ErrorNote, Field, Loading, NumberInput, PageHeader, Panel, toast } from '../components/ui.jsx';
import { dateFr } from '../lib/format.js';
import { IconTrash } from '../components/icons.jsx';

export default function Reglages() {
  const { settings, reloadSettings, user } = useApp();
  const [s, setS] = useState(null);
  const [newMember, setNewMember] = useState('');
  const [error, setError] = useState(null);
  useEffect(() => { if (settings) setS(settings); }, [settings]);
  if (!s) return <Loading />;

  const save = async (patch = s) => {
    setError(null);
    try {
      await api.put('/settings', patch);
      await reloadSettings();
      toast('Réglages enregistrés');
    } catch (e) { setError(e.message); }
  };
  const num = (k, label, o = {}) => (
    <Field label={label} hint={o.hint}>
      <NumberInput value={s[k]} scale={o.pct ? 100 : 1} suffix={o.pct ? '%' : o.suffix} min={0} onChange={(v) => setS({ ...s, [k]: o.int ? Math.round(v) : v })} />
    </Field>
  );
  const members = s.members || [];

  return (
    <div>
      <PageHeader title="Réglages" subtitle="Associés, taux utilisés par le tableau de bord et la compta, commandes et intégrations." />
      <ErrorNote>{error}</ErrorNote>
      <div className="mt-3 grid gap-5 lg:grid-cols-2">
        <Panel title="Associés">
          <p className="mb-3 text-sm text-ink-3">Ces prénoms servent à noter qui a fait chaque remplissage, achat, réparation ou opération.</p>
          <ul className="mb-3 space-y-2">
            {members.map((m) => (
              <li key={m} className="flex items-center justify-between rounded-xl bg-paper px-3 py-2">
                <span className="flex items-center gap-2 font-medium">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-white">{m.charAt(0)}</span>{m}
                </span>
                {members.length > 1 && (
                  <button className="btn-icon h-8 w-8" aria-label={`Retirer ${m}`} onClick={() => save({ ...s, members: members.filter((x) => x !== m) })}><IconTrash /></button>
                )}
              </li>
            ))}
          </ul>
          <form className="flex gap-2" onSubmit={(e) => {
            e.preventDefault();
            const n = newMember.trim();
            if (!n || members.includes(n)) return;
            setNewMember('');
            save({ ...s, members: [...members, n] });
          }}>
            <input className="field" maxLength={40} value={newMember} onChange={(e) => setNewMember(e.target.value)} placeholder="Prénom" />
            <button className="btn-ghost" disabled={!newMember.trim()}>Ajouter</button>
          </form>
          <p className="mt-3 text-xs text-ink-4">Retirer un prénom n'efface pas l'historique. Pour donner l'accès à l'app, ajoute la personne au groupe « GRP Distributeurs » dans Authentik.</p>
        </Panel>

        <Panel title="Exploitation">
          <div className="grid gap-3 sm:grid-cols-2">
            {num('commissionRate', 'Commission de l\'école', { pct: true })}
            {num('cotisationRate', 'Cotisations URSSAF', { pct: true, hint: 'Vente : 12,3 % + 0,1 % formation' })}
            {num('cardFeeCentsPerSale', 'Frais CB par vente', { suffix: 'cts', int: true })}
            {num('associates', 'Parts du bénéfice', { int: true, hint: 'Nombre de personnes qui se partagent le bénéfice' })}
          </div>
          <div className="mt-4 border-t border-paper-2 pt-3 text-xs font-semibold uppercase tracking-wider text-ink-4">Commandes</div>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            {num('leadDays', 'Délai de livraison', { suffix: 'j', int: true })}
            {num('horizonDays', 'Couverture', { suffix: 'j', int: true })}
            {num('windowDays', 'Rythme calculé sur', { suffix: 'j', int: true })}
          </div>
          <button className="btn-primary mt-4 w-full" onClick={() => save()}>Enregistrer</button>
        </Panel>

        <Panel title="Contrat avec l'école">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Début"><input type="date" className="field" value={s.contractStart || ''} onChange={(e) => setS({ ...s, contractStart: e.target.value || null })} /></Field>
            <Field label="Fin" hint="Rappel 60 jours avant"><input type="date" className="field" value={s.contractEnd || ''} onChange={(e) => setS({ ...s, contractEnd: e.target.value || null })} /></Field>
            {num('commissionDueDay', 'Commission à verser avant le', { suffix: 'du mois', int: true, hint: 'Pour le mois précédent' })}
            {num('expiryWarnDays', 'Alerte péremption', { suffix: 'jours', int: true, hint: 'Avant la date limite d\'un lot' })}
          </div>
          <button className="btn-primary mt-4 w-full" onClick={() => save()}>Enregistrer</button>
        </Panel>

        <Notifications s={s} setS={setS} save={save} />

        <Connector members={members} />

        <Panel title="Paiements par carte">
          <div className="space-y-3 text-sm">
            {[['SumUp', 'Lecteur SumUp Solo ou Air : remontée des ventes et des versements, comme sur Quisine.'],
              ['Stripe', 'Stripe Terminal : même principe, frais différents.']].map(([name, text]) => (
              <div key={name} className="flex items-start justify-between gap-3 rounded-xl bg-paper px-3 py-3">
                <div><div className="font-semibold">{name}</div><div className="text-ink-3">{text}</div></div>
                <span className="chip-mute shrink-0">À brancher</span>
              </div>
            ))}
            <p className="text-xs text-ink-4">Dis-moi lequel vous prenez : la clé API sera rangée dans le cluster, jamais dans l'app ni dans le dépôt.</p>
          </div>
        </Panel>

        <Panel title="Compte">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink-3">Connecté</dt><dd className="font-medium">{user?.name || '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-3">E-mail</dt><dd>{user?.email || '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-3">Connexion</dt><dd>Authentik (access.zenixweb.fr)</dd></div>
          </dl>
        </Panel>
      </div>
    </div>
  );
}

function Notifications({ s, setS, save }) {
  const status = useApi('/notifications');
  const configured = status.data?.configured;
  return (
    <Panel title="Notifications">
      <div className="space-y-3 text-sm">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-paper px-3 py-3">
          <div>
            <div className="font-semibold">Discord</div>
            <div className="text-ink-3">Un point chaque jour (ruptures, machines pas remplies, dates limites, commission, contrat) et un message dès qu'un souci est signalé.</div>
          </div>
          <span className={configured ? 'chip-ok shrink-0' : 'chip-mute shrink-0'}>{configured ? 'Branché' : 'À brancher'}</span>
        </div>
        <Field label="Heure du point quotidien">
          <NumberInput value={s.notifyHour} suffix="h" min={0} max={23} onChange={(v) => setS({ ...s, notifyHour: Math.round(v) })} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={() => save()}>Enregistrer l'heure</button>
          <button className="btn-ghost" disabled={!configured} onClick={async () => {
            try { await api.post('/notifications/test'); toast('Message envoyé sur Discord'); } catch (e) { toast(e.message, 'bad'); }
          }}>Envoyer un test</button>
        </div>
        {!configured && <p className="text-xs text-ink-4">Il faut l'adresse du webhook d'un salon Discord (Paramètres du salon → Intégrations → Webhooks). Elle sera rangée dans le cluster, jamais dans l'app. En attendant, tout reste visible dans « À faire » sur le tableau de bord.</p>}
      </div>
    </Panel>
  );
}

/* ── Connecteur Claude (MCP) : un lien personnel par associé ── */
function Connector({ members }) {
  const links = useApi('/mcp-tokens');
  const config = useApi('/mcp-tokens/config');
  const me = useMe();
  const [person, setPerson] = useState(me || members[0] || '');
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState(null);
  useEffect(() => { if (me) setPerson(me); }, [me]);

  const create = async () => {
    try {
      const r = await api.post('/mcp-tokens', { person, label: label || null });
      setFresh(r.url);
      setLabel('');
      links.reload();
    } catch (e) { toast(e.message, 'bad'); }
  };
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast('Copié'); } catch { toast('Copie impossible, sélectionne le texte', 'bad'); }
  };

  return (
    <Panel title="Connecteur Claude" className="lg:col-span-2">
      <div className="space-y-4 text-sm">
        <p className="text-ink-3">
          Chacun a son lien personnel : Claude peut alors lire les chiffres, le stock, les machines et la compta,
          proposer une commande Promocash, et signaler un souci (noté au nom de la personne du lien).
          Le lien donne accès à tout le site : ne le partage pas, et révoque-le s'il a fuité.
        </p>

        {config.data?.oauth && (
          <div className="space-y-3 rounded-2xl border border-paper-3 bg-paper p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">Avec connexion Authentik (conseillé)</div>
              <span className="chip-ok">Recommandé</span>
            </div>
            <p className="text-ink-3">Claude ouvre la page de connexion Zenix : chacun se connecte avec son compte (enzo, a.gressel). Rien à garder secret, et retirer quelqu'un du groupe GRP Distributeurs lui coupe l'accès.</p>
            <ol className="list-decimal space-y-1 pl-5 text-ink-2">
              <li>Claude (site ou appli) : Paramètres → Connecteurs → <b>Ajouter un connecteur personnalisé</b>.</li>
              <li>Nom : « Distributeurs ». URL :</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <code className="min-w-0 flex-1 break-all rounded-xl bg-white px-3 py-2 text-xs">{config.data.url}</code>
              <button className="btn-ghost" onClick={() => copy(config.data.url)}>Copier</button>
            </div>
            <ol start={3} className="list-decimal space-y-1 pl-5 text-ink-2">
              <li>Ouvre <b>Paramètres avancés</b> et colle l'identifiant client OAuth ci-dessous. Laisse le secret vide.</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <code className="min-w-0 flex-1 break-all rounded-xl bg-white px-3 py-2 text-xs">{config.data.clientId}</code>
              <button className="btn-ghost" onClick={() => copy(config.data.clientId)}>Copier</button>
            </div>
            <ol start={4} className="list-decimal space-y-1 pl-5 text-ink-2">
              <li>Ajouter, puis <b>Se connecter</b> : la page Authentik s'ouvre, connecte-toi.</li>
            </ol>
          </div>
        )}

        <div className="pt-1 font-semibold">{config.data?.oauth ? 'Ou avec un lien personnel (Claude Code, autres outils)' : 'Lien personnel'}</div>

        {fresh ? (
          <div className="space-y-3 rounded-2xl border border-brand-100 bg-brand-50 p-4">
            <div className="font-semibold text-brand-700">Lien créé. Il ne sera plus affiché ensuite : copie-le maintenant.</div>
            <div className="flex flex-wrap gap-2">
              <code className="min-w-0 flex-1 break-all rounded-xl bg-white px-3 py-2 text-xs">{fresh}</code>
              <button className="btn-primary" onClick={() => copy(fresh)}>Copier</button>
            </div>
            <div className="space-y-1 text-ink-2">
              <div><b>Claude (site ou appli)</b> : Paramètres → Connecteurs → Ajouter un connecteur personnalisé → nom « Distributeurs », coller le lien.</div>
              <div><b>Claude Code</b> :</div>
              <div className="flex flex-wrap gap-2">
                <code className="min-w-0 flex-1 break-all rounded-xl bg-white px-3 py-2 text-xs">{`claude mcp add --transport http distributeurs ${fresh}`}</code>
                <button className="btn-ghost" onClick={() => copy(`claude mcp add --transport http distributeurs ${fresh}`)}>Copier</button>
              </div>
            </div>
            <button className="text-xs text-ink-3 underline" onClick={() => setFresh(null)}>J'ai copié, masquer</button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="Pour qui">
              <select className="field" value={person} onChange={(e) => setPerson(e.target.value)}>
                {members.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Nom du lien (facultatif)"><input className="field" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex. Claude sur le téléphone" /></Field>
            <button className="btn-primary" disabled={!person} onClick={create}>Créer un lien</button>
          </div>
        )}

        {links.data?.length > 0 && (
          <ul className="divide-y divide-paper-2 rounded-2xl border border-paper-3">
            {links.data.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="font-medium">{l.person}{l.label ? ` · ${l.label}` : ''}</div>
                  <div className="text-xs text-ink-3">créé le {dateFr(l.created_at)}{l.created_by ? ` par ${l.created_by}` : ''} · {l.last_used_at ? `utilisé le ${dateFr(l.last_used_at)}` : 'jamais utilisé'}</div>
                </div>
                <ConfirmButton className="btn-ghost px-3 py-1.5 text-xs text-bad-700" question="Confirmer" onConfirm={async () => {
                  try { await api.del(`/mcp-tokens/${l.id}`); toast('Lien révoqué'); links.reload(); } catch (e) { toast(e.message, 'bad'); }
                }}>Révoquer</ConfirmButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
