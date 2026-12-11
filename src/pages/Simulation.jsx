import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api } from '../lib/api.js';
import { euros, euros2, int, dec, percent } from '../lib/format.js';
import { simulate, sensitivity, unitCost, machineMix } from '../../shared/simulation.js';
import {
  ConfirmButton, Empty, ErrorNote, Field, Loading, NumberInput, PageHeader, Panel, ProductThumb, Stat, Tabs, Toggle, toast,
} from '../components/ui.jsx';
import { C, ChartBox, axisProps, kEuro, legendProps, tooltipProps } from '../components/charts.jsx';
import { IconPlus, IconTrash } from '../components/icons.jsx';
import { MACHINE_CATALOG, MACHINE_OPTIONS, catalogLabel } from '../../shared/machineCatalog.js';

const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export default function Simulation() {
  const [list, setList] = useState(null);
  const [currentId, setCurrentId] = useState(null);
  const [draft, setDraft] = useState(null); // { name, data }
  const [saveState, setSaveState] = useState('saved');
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('resultats');
  const [mode, setMode] = useState('achat');
  const [factor, setFactor] = useState(1);
  const timer = useRef(null);
  const pending = useRef(null);   // modification pas encore envoyée : { id, body }
  const draftRef = useRef(null);
  const idRef = useRef(null);

  const select = (s) => {
    idRef.current = s.id;
    draftRef.current = { name: s.name, data: s.data };
    setCurrentId(s.id);
    setDraft(draftRef.current);
  };

  /* Envoie tout de suite la modification en attente (avant de changer de scénario ou de page). */
  const flush = async ({ keepalive = false } = {}) => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    clearTimeout(timer.current);
    setSaveState('saving');
    try {
      const saved = await api.put(`/scenarios/${p.id}`, p.body, { keepalive });
      setList((l) => l && l.map((s) => (s.id === saved.id ? saved : s)));
      if (!pending.current) setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      toast(`Simulation non enregistrée : ${e.message}`, 'bad');
    }
  };

  const load = async (selectId) => {
    try {
      await flush();
      const l = await api.get('/scenarios');
      setList(l);
      const pick = l.find((s) => s.id === selectId) || l.find((s) => s.is_reference) || l[0];
      if (pick) select(pick);
      setSaveState('saved');
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Enregistrement automatique 0,8 s après la dernière modification
  const update = (fn) => {
    const next = fn(structuredClone(draftRef.current));
    draftRef.current = next;
    setDraft(next);
    pending.current = { id: idRef.current, body: { name: next.name.trim() || 'Sans nom', data: next.data } };
    setSaveState('pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 800);
  };

  // En quittant la page ou l'onglet, rien ne doit se perdre
  useEffect(() => {
    const onHide = () => flush({ keepalive: true });
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      flush({ keepalive: true });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (fn) => async () => {
    try { await fn(); } catch (e) { toast(e.message, 'bad'); }
  };

  const scenario = draft?.data;
  const results = useMemo(() => scenario && {
    achat: simulate(scenario, 'achat', factor),
    location: simulate(scenario, 'location', factor),
  }, [scenario, factor]);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!list || !draft) return <Loading />;
  const r = results[mode];

  const createFrom = async (data, name) => {
    await flush();
    const s = await api.post('/scenarios', { name: name.slice(0, 80), data });
    await load(s.id);
    toast('Scénario créé');
  };

  return (
    <div>
      <PageHeader
        title="Simulation avant d'investir"
        subtitle="Tout se recalcule à chaque modification. Les montants sont avant impôt sur le revenu."
      />

      {/* Choix du scénario */}
      <div className="panel mb-4 flex flex-wrap items-end gap-3 px-4 py-3">
        <Field label="Scénario" className="min-w-[240px] flex-[2]">
          <select className="field" value={currentId} onChange={(e) => { const target = Number(e.target.value); run(() => load(target))(); }}>
            {list.map((s) => <option key={s.id} value={s.id}>{s.is_reference ? '★ ' : ''}{s.name}</option>)}
          </select>
        </Field>
        <Field label="Nom" className="min-w-[220px] flex-[2]">
          <input className="field" value={draft.name} maxLength={80} placeholder="Sans nom"
            onChange={(e) => { const v = e.target.value; update((d) => ({ ...d, name: v })); }} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={run(() => createFrom(draft.data, `${draft.name.trim() || 'Sans nom'} (copie)`))}>Dupliquer</button>
          <button className="btn-ghost" onClick={run(async () => createFrom(await api.get('/scenarios/default'), 'Nouveau scénario'))}>Repartir du tableau</button>
          {!list.find((s) => s.id === currentId)?.is_reference && (
            <button className="btn-ghost" onClick={run(async () => { await flush(); await api.post(`/scenarios/${currentId}/reference`); await load(currentId); toast('Scénario de référence changé'); })}>
              Prendre comme référence
            </button>
          )}
          {list.length > 1 && (
            <ConfirmButton question="Supprimer ?" onConfirm={run(async () => { pending.current = null; clearTimeout(timer.current); await api.del(`/scenarios/${currentId}`); await load(); })}>
              Supprimer
            </ConfirmButton>
          )}
        </div>
        <div className="w-full text-xs text-ink-4">
          {saveState === 'saved' && 'Enregistré'}
          {(saveState === 'pending' || saveState === 'saving') && 'Enregistrement…'}
          {saveState === 'error' && <span className="text-bad-700">Non enregistré</span>}
          {list.find((s) => s.id === currentId)?.is_reference ? ' · Scénario de référence (★) : comparé aux ventes réelles sur le tableau de bord.' : ' · Le scénario de référence (★) sert de comparaison sur le tableau de bord.'}
        </div>
      </div>

      {/* Chiffres clés */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg bg-paper-2 p-1">
          {['achat', 'location'].map((m) => (
            <button key={m} onClick={() => setMode(m)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${mode === m ? 'bg-white shadow-sm' : 'text-ink-3'}`}>
              {m === 'achat' ? 'Achat (apport + prêt)' : 'Location'}
            </button>
          ))}
        </div>
        <div className="flex flex-1 items-center gap-3 text-sm">
          <span className="whitespace-nowrap text-ink-3">Et si les ventes étaient à</span>
          <input type="range" min={0.25} max={2} step={0.05} value={factor} onChange={(e) => setFactor(Number(e.target.value))}
            className="w-full max-w-xs accent-brand-500" aria-label="Niveau de ventes" />
          <span className="w-16 shrink-0 whitespace-nowrap font-semibold tabular">{Math.round(factor * 100)} %</span>
          {factor !== 1 && <button className="text-xs text-brand-600 underline" onClick={() => setFactor(1)}>100 %</button>}
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Par associé et par mois (an 1)" value={euros(r.parAssocie.parMois)}
          hint={`${euros(r.parAssocie.parAn)} par an, avant remboursement du prêt`} tone={r.parAssocie.parMois >= 0 ? 'good' : 'bad'} />
        <Stat label={`Gain total sur ${scenario.params.anneesContrat} ans`} value={euros(r.gainAvecRevente)}
          hint={mode === 'achat' ? `apport récupéré, revente comprise (${euros(r.revente)})` : 'à partager entre associés'}
          tone={r.gainAvecRevente >= 0 ? 'good' : 'bad'} />
        <Stat label="Apport récupéré" value={r.moisRentable ? `au mois ${r.moisRentable}` : 'jamais'}
          hint={r.moisRentable ? `${r.mois[r.moisRentable - 1].moisNom}, année ${r.mois[r.moisRentable - 1].annee}` : 'sur la durée du contrat'}
          tone={r.moisRentable ? undefined : 'bad'} />
        <Stat label="Ventes par jour nécessaires" value={r.seuilInvest ? dec(r.seuilInvest) : '—'}
          hint={`pour tout rembourser · prévu : ${dec(r.ventesJourTotal)} / jour`}
          tone={r.seuilInvest && r.ventesJourTotal >= r.seuilInvest ? 'good' : 'warn'} />
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'resultats', label: 'Résultats' },
        { id: 'hypotheses', label: 'Hypothèses' },
        { id: 'machines', label: `Machines (${scenario.machines.length})` },
        { id: 'produits', label: `Produits (${scenario.products.filter((p) => p.actif).length})` },
      ]} />

      {tab === 'resultats' && <Results scenario={scenario} results={results} mode={mode} />}
      {tab === 'hypotheses' && <Hypotheses params={scenario.params} update={update} />}
      {tab === 'machines' && <MachinesEditor scenario={scenario} update={update} />}
      {tab === 'produits' && <ProductsEditor scenario={scenario} update={update} />}
    </div>
  );
}

/* ─────────────────────────── Résultats ─────────────────────────── */

function Results({ scenario, results, mode }) {
  const r = results[mode];
  const cash = r.mois.map((m, i) => ({
    label: m.label, achat: Math.round(results.achat.mois[i].cumul), location: Math.round(results.location.mois[i].cumul),
  }));
  const sens = useMemo(() => sensitivity(scenario, mode).map((s) => ({ ...s, label: String(Math.round(s.ventesJour)) })), [scenario, mode]);
  const y = r.year1;
  const pret = Math.min(12, r.financement.dureePret) * r.financement.mensualite;
  const flows = [
    { name: 'Achat des produits', value: y.achats, color: C.cost },
    { name: 'Commission école', value: y.commission, color: C.commission },
    { name: 'Cotisations URSSAF', value: y.cotisations, color: C.cotisations },
    { name: 'Frais CB', value: y.fraisCB, color: C.fees },
    { name: 'Pertes', value: y.pertes, color: C.losses },
    { name: 'Frais fixes', value: r.fixesAn, color: C.fixed },
    ...(mode === 'achat' ? [{ name: 'Prêt (an 1)', value: pret, color: C.loan }] : []),
  ];
  const reste = y.ca - flows.reduce((s, f) => s + f.value, 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Trésorerie des associés, mois par mois">
          <p className="mb-3 text-xs text-ink-3">Part de l'apport (négatif au départ), puis argent qui rentre chaque mois après tous les frais et le prêt. Pas de ventes en été.</p>
          <ChartBox height={250}>
            <LineChart data={cash} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <XAxis dataKey="label" {...axisProps} interval={11} tickFormatter={(l) => `Année ${l.split(" A")[1]}`} />
              <YAxis {...axisProps} tickFormatter={kEuro} width={56} />
              <ReferenceLine y={0} stroke={C.axis} strokeDasharray="3 3" />
              <Tooltip {...tooltipProps} formatter={(v, n) => [euros(v), n === 'achat' ? 'Achat' : 'Location']} />
              <Legend {...legendProps} formatter={(v) => legendProps.formatter(v === 'achat' ? 'Achat' : 'Location')} />
              <Line type="monotone" dataKey="achat" stroke={C.revenue} strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="location" stroke={C.location} strokeWidth={2} strokeDasharray="5 4" dot={false} />
            </LineChart>
          </ChartBox>
        </Panel>

        <Panel title={`Gain sur ${scenario.params.anneesContrat} ans selon les ventes`}>
          <p className="mb-3 text-xs text-ink-3">En bas : ventes par jour, toutes machines confondues. La barre foncée correspond aux hypothèses actuelles.</p>
          <ChartBox height={250}>
            <BarChart data={sens} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <XAxis dataKey="label" {...axisProps} interval={0} />
              <YAxis {...axisProps} tickFormatter={kEuro} width={56} />
              <ReferenceLine y={0} stroke={C.axis} />
              <Tooltip {...tooltipProps} formatter={(v) => [euros(v), 'Gain total']} labelFormatter={(l) => `${l} ventes par jour`} />
              <Bar dataKey="gain" radius={[4, 4, 0, 0]}>
                {sens.map((s) => (
                  <Cell key={s.facteur} fill={s.gain < 0 ? C.losses : s.facteur === 1 ? C.revenue : C.margin} />
                ))}
              </Bar>
            </BarChart>
          </ChartBox>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel title="Où va l'argent (année 1)" className="lg:col-span-3">
          <div className="mb-3 flex h-7 w-full overflow-hidden rounded-md bg-paper-2">
            {[...flows, { name: 'Reste aux associés', value: Math.max(0, reste), color: C.net }].map((f) => (
              <div key={f.name} title={`${f.name} : ${euros(f.value)}`} style={{ width: `${(Math.max(0, f.value) / Math.max(1, y.ca)) * 100}%`, background: f.color }} />
            ))}
          </div>
          <table className="table">
            <tbody>
              <tr><td className="font-medium">Chiffre d'affaires</td><td className="num font-semibold">{euros(y.ca)}</td><td className="num w-16 text-ink-3">100 %</td></tr>
              {flows.map((f) => (
                <tr key={f.name}>
                  <td><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: f.color }} />{f.name}</td>
                  <td className="num">− {euros(f.value)}</td>
                  <td className="num text-ink-3">{y.ca ? percent(f.value / y.ca) : '—'}</td>
                </tr>
              ))}
              <tr>
                <td className="font-semibold"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: C.net }} />Reste aux associés</td>
                <td className={`num font-semibold ${reste < 0 ? 'text-bad-700' : 'text-brand-700'}`}>{euros(reste)}</td>
                <td className="num text-ink-3">{y.ca ? percent(reste / y.ca) : '—'}</td>
              </tr>
            </tbody>
          </table>
        </Panel>

        <div className="space-y-4 lg:col-span-2">
          <Panel title="Repères">
            <dl className="space-y-2 text-sm">
              <Row k="Ventes par an" v={int(y.ventes)} />
              <Row k="Gain moyen par vente" v={euros2(r.contribution)} hint="après produits, commission, cotisations, CB, pertes" />
              <Row k="Frais fixes par an" v={euros(r.fixesAn)} />
              <Row k="Seuil : couvrir les frais fixes" v={r.seuilFixes ? `${dec(r.seuilFixes)} ventes / jour` : '—'} />
              <Row k="Seuil : tout rembourser" v={r.seuilInvest ? `${dec(r.seuilInvest)} ventes / jour` : '—'} />
            </dl>
          </Panel>
          {mode === 'achat' && (
            <Panel title="Investissement et prêt">
              <dl className="space-y-2 text-sm">
                <Row k="Machines" v={euros(r.investissement.prixMachines)} />
                <Row k="Lecteurs CB" v={euros(r.investissement.lecteurs)} />
                <Row k="Transport" v={euros(r.investissement.transport)} />
                <Row k="Total" v={euros(r.investissement.total)} strong />
                <Row k="Apport" v={euros(r.financement.apport)} />
                <Row k="À emprunter" v={euros(r.financement.emprunt)} />
                <Row k={`Mensualité (${r.financement.dureePret} mois)`} v={euros2(r.financement.mensualite)} />
                <Row k="Intérêts au total" v={euros2(r.financement.interets)} />
              </dl>
            </Panel>
          )}
        </div>
      </div>

      <Panel title="Par machine (année 1)" pad={false}>
        <div className="overflow-x-auto">
          <table className="table table-cards">
            <thead>
              <tr><th>Machine</th><th className="num">Ventes / an</th><th className="num">Prix moyen</th><th className="num">Coût moyen</th><th className="num">Chiffre d'affaires</th><th className="num">Gain après frais variables</th></tr>
            </thead>
            <tbody>
              {r.parMachine.map((m) => (
                <tr key={m.id}>
                  <td className="font-medium">{m.name}</td>
                  <td data-label="Ventes / an" className="num">{int(m.ventes)}</td>
                  <td data-label="Prix moyen" className="num">{euros2(m.mix.prixMoyen)}</td>
                  <td data-label="Coût moyen" className="num">{euros2(m.mix.coutMoyen)}</td>
                  <td data-label="Chiffre d'affaires" className="num">{euros(m.ca)}</td>
                  <td data-label="Gain après frais variables" className="num font-medium">{euros(m.margeVariable)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Résultat mois par mois">
        <ChartBox height={220}>
          <AreaChart data={r.mois.map((m) => ({ label: m.label, net: Math.round(m.net) }))} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" {...axisProps} interval={11} tickFormatter={(l) => `Année ${l.split(" A")[1]}`} />
            <YAxis {...axisProps} tickFormatter={kEuro} width={56} />
            <ReferenceLine y={0} stroke={C.axis} />
            <Tooltip {...tooltipProps} formatter={(v) => [euros(v), 'Résultat du mois']} />
            <Area type="stepAfter" dataKey="net" stroke={C.revenue} fill={C.margin} fillOpacity={0.35} />
          </AreaChart>
        </ChartBox>
      </Panel>
    </div>
  );
}

function Row({ k, v, hint, strong }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-3">{k}{hint && <span className="block text-xs text-ink-4">{hint}</span>}</dt>
      <dd className={`tabular ${strong ? 'font-semibold' : ''}`}>{v}</dd>
    </div>
  );
}

/* ─────────────────────────── Hypothèses ─────────────────────────── */

const GROUPS = [
  {
    title: 'Calendrier',
    fields: [
      ['joursParMois', 'Jours de cours par mois', { suffix: 'j' }],
      ['moisParAn', 'Mois de cours par an', { suffix: 'mois', hint: 'De septembre à juin = 10', min: 0, max: 12 }],
      ['anneesContrat', 'Durée du contrat avec l\'école', { suffix: 'ans', min: 1, max: 10 }],
      ['croissanceVentesAn', 'Évolution des ventes chaque année', { pct: true, hint: 'Ex. 5 % si l\'école grandit' }],
    ],
  },
  {
    title: 'Associés et financement',
    fields: [
      ['associes', 'Nombre d\'associés', { min: 1 }],
      ['apport', 'Apport personnel total', { suffix: '€' }],
      ['tauxPret', 'Taux du prêt (annuel)', { pct: true, hint: '0 % pour un prêt d\'honneur' }],
      ['dureePretMois', 'Durée du prêt', { suffix: 'mois', min: 1 }],
    ],
  },
  {
    title: 'Frais proportionnels aux ventes',
    fields: [
      ['commissionEcole', 'Commission de l\'école', { pct: true, hint: 'Part du chiffre d\'affaires' }],
      ['tauxCotisations', 'Cotisations URSSAF', { pct: true, hint: 'Micro-entreprise, vente : 12,3 % + 0,1 %' }],
      ['fraisCBParVente', 'Frais CB par vente', { suffix: '€' }],
      ['pertesTaux', 'Pertes (périmés, casse, vol)', { pct: true, hint: 'Part du chiffre d\'affaires' }],
    ],
  },
  {
    title: 'Frais fixes',
    fields: [
      ['abonnementLecteurMois', 'Abonnement lecteur CB, par machine', { suffix: '€/mois' }],
      ['assuranceAn', 'Assurance responsabilité civile pro', { suffix: '€/an' }],
      ['entretienAn', 'Pannes et entretien', { suffix: '€/an' }],
      ['electriciteAn', 'Électricité (si facturée)', { suffix: '€/an' }],
      ['autresFraisAn', 'Autres frais', { suffix: '€/an' }],
    ],
  },
  {
    title: 'Investissement de départ',
    fields: [
      ['prixLecteur', 'Prix d\'un lecteur CB', { suffix: '€', hint: 'Pour les machines marquées « lecteur à acheter »' }],
      ['transport', 'Transport et installation', { suffix: '€' }],
      ['valeurRevente', 'Valeur de revente à la fin', { pct: true, hint: 'Part du prix d\'achat des machines' }],
    ],
  },
];

function Hypotheses({ params, update }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {GROUPS.map((g) => (
        <Panel key={g.title} title={g.title}>
          <div className="grid gap-3 sm:grid-cols-2">
            {g.fields.map(([key, label, o]) => (
              <Field key={key} label={label} hint={o.hint}>
                <NumberInput
                  value={params[key]}
                  scale={o.pct ? 100 : 1}
                  suffix={o.pct ? '%' : o.suffix}
                  min={o.min ?? 0}
                  max={o.max}
                  onChange={(v) => update((d) => { d.data.params[key] = v; return d; })}
                />
              </Field>
            ))}
          </div>
        </Panel>
      ))}
    </div>
  );
}

/* ─────────────────────────── Machines ─────────────────────────── */

function MachinesEditor({ scenario, update }) {
  const set = (i, k, v) => update((d) => { d.data.machines[i][k] = v; return d; });
  return (
    <div className="space-y-3">
      {scenario.machines.map((m, i) => {
        const mix = machineMix(m, scenario.products);
        return (
          <div key={m.id} className="panel panel-pad">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <Field label="Modèle du catalogue" className="sm:col-span-2 lg:col-span-6" hint="Remplit le nom et le prix (AS Loisirs, lecteur CB compris) ; KDA est sur devis">
                <select className="field" value={m.model || ''} onChange={(e) => {
                  const c = MACHINE_CATALOG.find((x) => x.id === e.target.value);
                  update((d) => {
                    const mm = d.data.machines[i];
                    mm.model = c?.id || undefined;
                    if (c) {
                      mm.name = catalogLabel(c);
                      if (c.price) { mm.prixAchat = c.price + (MACHINE_OPTIONS[c.supplier]?.cb || 0); mm.lecteurAAcheter = false; }
                    }
                    return d;
                  });
                }}>
                  <option value="">Saisie libre</option>
                  {['AS Loisirs', 'KDA Restore'].map((sup) => (
                    <optgroup key={sup} label={sup}>
                      {MACHINE_CATALOG.filter((c) => c.supplier === sup).map((c) => (
                        <option key={c.id} value={c.id}>{catalogLabel(c)} · {c.price ? `${c.price} € HT` : 'sur devis'}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </Field>
              <Field label="Nom" className="lg:col-span-2">
                <input className="field" value={m.name} onChange={(e) => set(i, 'name', e.target.value || 'Machine')} />
              </Field>
              <Field label="Prix d'achat (occasion)"><NumberInput value={m.prixAchat} suffix="€" min={0} onChange={(v) => set(i, 'prixAchat', v)} /></Field>
              <Field label="Loyer si location"><NumberInput value={m.loyerMois} suffix="€/mois" min={0} onChange={(v) => set(i, 'loyerMois', v)} /></Field>
              <Field label="Ventes par jour"><NumberInput value={m.ventesParJour} min={0} onChange={(v) => set(i, 'ventesParJour', v)} /></Field>
              <div className="flex items-end justify-between gap-2">
                <Toggle checked={m.lecteurAAcheter} onChange={(v) => set(i, 'lecteurAAcheter', v)} label="Lecteur CB à acheter" />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-paper-2 pt-3 text-sm text-ink-3">
              <span>
                {mix.nbProduits} produit(s) actif(s) · prix moyen {euros2(mix.prixMoyen)} · coût moyen {euros2(mix.coutMoyen)} · marge {euros2(mix.margeMoyenne)}
              </span>
              <ConfirmButton className="btn-ghost text-bad-700" question="Supprimer la machine et ses produits ?"
                onConfirm={() => update((d) => {
                  d.data.machines.splice(i, 1);
                  d.data.products = d.data.products.filter((p) => p.machineId !== m.id);
                  return d;
                })}>
                <IconTrash /> Supprimer
              </ConfirmButton>
            </div>
          </div>
        );
      })}
      <button className="btn-ghost" onClick={() => update((d) => {
        d.data.machines.push({ id: uid('m'), name: 'Nouvelle machine', prixAchat: 1000, loyerMois: 150, ventesParJour: 10, lecteurAAcheter: true });
        return d;
      })}>
        <IconPlus width={16} height={16} /> Ajouter une machine
      </button>
    </div>
  );
}

/* ─────────────────────────── Produits ─────────────────────────── */

function ProductsEditor({ scenario, update }) {
  const [filter, setFilter] = useState(scenario.machines[0]?.id || '');
  const idx = (id) => scenario.products.findIndex((p) => p.id === id);
  const set = (id, k, v) => update((d) => { d.data.products[idx(id)][k] = v; return d; });
  const machine = scenario.machines.find((m) => m.id === filter);
  const mix = machine ? machineMix(machine, scenario.products) : null;
  const shares = new Map((mix?.produits || []).map((p) => [p.id, p.part]));
  const rows = scenario.products.filter((p) => p.machineId === filter);

  if (!scenario.machines.length) return <Empty title="Aucune machine">Ajoute d'abord une machine dans l'onglet Machines.</Empty>;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        {scenario.machines.map((m) => (
          <button key={m.id} onClick={() => setFilter(m.id)}
            className={`rounded-full border px-3 py-1 text-sm ${filter === m.id ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-paper-3 bg-white text-ink-3'}`}>
            {m.name}
          </button>
        ))}
      </div>
      <p className="mb-3 text-xs text-ink-3">
        Prix d'achat : le prix du lot et le nombre d'unités (ou le prix unitaire avec 1 unité). Popularité : 1 = normal, 2 = se vend deux fois plus.
      </p>
      <div className="panel overflow-x-auto">
        <table className="table table-cards">
          <thead>
            <tr>
              <th>Actif</th><th>Produit</th><th className="num">Prix de vente</th><th className="num">Prix du lot</th>
              <th className="num">Unités / lot</th><th className="num">Popularité</th><th className="num">Coût unitaire</th>
              <th className="num">Marge</th><th className="num">Part des ventes</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const c = unitCost(p);
              return (
                <tr key={p.id} className={p.actif ? '' : 'opacity-55'}>
                  <td data-label="Actif"><Toggle checked={p.actif} onChange={(v) => set(p.id, 'actif', v)} /></td>
                  <td><span className="flex items-center gap-2"><ProductThumb image={p.image} name={p.name} /><input className="field field-sm w-full min-w-[240px] font-medium" aria-label="Nom du produit" value={p.name} onChange={(e) => set(p.id, 'name', e.target.value || 'Produit')} /></span></td>
                  <td data-label="Prix de vente"><NumberInput small className="w-24 md:ml-auto" value={p.prixVente} suffix="€" min={0} onChange={(v) => set(p.id, 'prixVente', v)} /></td>
                  <td data-label="Prix du lot"><NumberInput small className="w-24 md:ml-auto" value={p.prixLot} suffix="€" min={0} onChange={(v) => set(p.id, 'prixLot', v)} /></td>
                  <td data-label="Unités / lot"><NumberInput small className="w-20 md:ml-auto" value={p.unitesLot} min={1} onChange={(v) => set(p.id, 'unitesLot', Math.max(1, Math.round(v)))} /></td>
                  <td data-label="Popularité"><NumberInput small className="w-20 md:ml-auto" value={p.poids} min={0} onChange={(v) => set(p.id, 'poids', v)} /></td>
                  <td data-label="Coût unitaire" className="num">{euros2(c)}</td>
                  <td data-label="Marge" className={`num font-medium ${p.prixVente - c < 0 ? 'text-bad-700' : ''}`}>{euros2(p.prixVente - c)}</td>
                  <td data-label="Part des ventes" className="num text-ink-3">{p.actif ? percent(shares.get(p.id) || 0) : '—'}</td>
                  <td className="text-right">
                    <button className="btn-icon h-8 w-8" aria-label="Supprimer le produit"
                      onClick={() => update((d) => { d.data.products.splice(idx(p.id), 1); return d; })}>
                      <IconTrash />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className="btn-ghost mt-3" onClick={() => update((d) => {
        d.data.products.push({ id: uid('p'), machineId: filter, name: 'Nouveau produit', actif: true, prixVente: 1.5, prixLot: 0.6, unitesLot: 1, poids: 1 });
        return d;
      })}>
        <IconPlus width={16} height={16} /> Ajouter un produit
      </button>
      {mix && (
        <div className="mt-4 text-sm text-ink-3">
          {machine.name} : prix moyen {euros2(mix.prixMoyen)}, coût moyen {euros2(mix.coutMoyen)}, marge moyenne {euros2(mix.margeMoyenne)} par vente.
        </div>
      )}
    </div>
  );
}
