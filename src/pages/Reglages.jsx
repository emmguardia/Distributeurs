import { useEffect, useState } from 'react';
import { useApi } from '../lib/useApi.js';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { ErrorNote, Field, Loading, NumberInput, PageHeader, Panel, toast } from '../components/ui.jsx';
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
              <li key={m} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2">
                <span className="flex items-center gap-2 font-medium">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-white">{m.charAt(0)}</span>{m}
                </span>
                <input className="field field-sm min-w-[200px] flex-1" aria-label={`Comptes Authentik de ${m}`}
                  placeholder="Comptes Authentik (ex. enzo, Admin)"
                  defaultValue={(s.memberAccounts?.[m] || []).join(', ')}
                  onBlur={(e) => {
                    const list = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
                    if (list.join(',') === (s.memberAccounts?.[m] || []).join(',')) return;
                    save({ ...s, memberAccounts: { ...(s.memberAccounts || {}), [m]: list } });
                  }} />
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
          <p className="mt-3 text-xs text-ink-4">À côté de chaque prénom : ses identifiants Authentik (séparés par des virgules), pour reconnaître qui est connecté dans l'app et dans Claude. Retirer un prénom n'efface pas l'historique. Pour donner l'accès à l'app, ajoute la personne au groupe « GRP Distributeurs » dans Authentik.</p>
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

        <Connector />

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

/* ── Connecteur Claude (MCP) : connexion avec son compte Authentik ── */
function Connector() {
  const config = useApi('/mcp/config');
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast('Copié'); } catch { toast('Copie impossible, sélectionne le texte', 'bad'); }
  };
  const Copyable = ({ value }) => (
    <div className="flex flex-wrap gap-2">
      <code className="min-w-0 flex-1 break-all rounded-xl bg-white px-3 py-2 text-xs">{value}</code>
      <button className="btn-ghost" onClick={() => copy(value)}>Copier</button>
    </div>
  );
  const c = config.data;
  return (
    <Panel title="Connecteur Claude" className="lg:col-span-2">
      <div className="space-y-4 text-sm">
        <p className="text-ink-3">
          Claude peut lire les chiffres, le stock, les machines et la compta, proposer une commande Promocash et signaler un souci.
          Chacun se connecte avec son compte (enzo, a.gressel) ; seuls les groupes GRP Distributeurs et GRP Admins ont accès.
        </p>
        {!c ? <Loading /> : !c.oauth ? <p className="text-ink-3">Pas encore configuré.</p> : (
          <ol className="space-y-3">
            <li><b>1.</b> Dans Claude : Paramètres → Connecteurs → <b>Ajouter un connecteur personnalisé</b>, nom « Distributeurs ».</li>
            <li className="space-y-2"><div><b>2.</b> URL du serveur :</div><Copyable value={c.url} /></li>
            <li className="space-y-2">
              <div><b>3.</b> Dans les paramètres avancés, choisis l'OAuth où l'on saisit un <b>Client ID</b> et colle :</div>
              <Copyable value={c.clientId} />
              <div className="text-ink-3">Laisse le Client Secret vide. Pas d'en-têtes.</div>
            </li>
            <li><b>4.</b> Ajoute, puis <b>Se connecter</b> : la page de connexion Zenix s'ouvre, connecte-toi.</li>
          </ol>
        )}
      </div>
    </Panel>
  );
}
