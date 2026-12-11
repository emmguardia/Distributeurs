import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { useApi } from '../lib/useApi.js';
import { useApp, useMe } from '../lib/app.jsx';
import { cents, centsRound, dateFr, daysSince, int, monthLabel } from '../lib/format.js';
import { Link } from '../lib/router.jsx';
import { simulate } from '../../shared/simulation.js';
import { Empty, ErrorNote, Loading, People, ProductThumb } from '../components/ui.jsx';
import { C, ChartBox, axisProps, kEuro, legendProps, tooltipProps } from '../components/charts.jsx';
import { IconCart, IconRefill, IconWrench } from '../components/icons.jsx';

const PERIODS = [['year', 'Année scolaire'], ['90', '90 jours'], ['30', '30 jours'], ['all', 'Tout']];

function rangeFor(id) {
  const d = new Date();
  const iso = (x) => x.toISOString().slice(0, 10);
  if (id === '30' || id === '90') return `?from=${iso(new Date(d.getTime() - Number(id) * 86_400_000))}`;
  if (id === 'year') {
    const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
    return `?from=${y}-09-01&to=${y + 1}-08-31`;
  }
  return '';
}

const ACTIVITY = {
  remplissage: ['a rempli', (a) => `${a.label} · ${a.qty} vendu(s) compté(s)`],
  achat: ['a fait les courses', (a) => `${a.label} · ${cents(a.qty)}`],
  machine_panne: ['a signalé un souci', (a) => a.label],
  machine_reparation: ['a réparé', (a) => a.label],
  machine_entretien: ['a fait l\'entretien', (a) => a.label],
  machine_nettoyage: ['a nettoyé', (a) => a.label],
  machine_autre: ['a noté', (a) => a.label],
};

function KPI({ label, value, hint, tone, big }) {
  const color = tone === 'bad' ? 'text-bad-700' : tone === 'good' ? 'text-brand-700' : 'text-ink';
  return (
    <div className={`rounded-3xl border border-paper-3 p-5 ${big ? 'bg-gradient-to-br from-brand-50 to-white' : 'bg-white'}`}>
      <div className="text-sm font-medium text-ink-3">{label}</div>
      <div className={`mt-2 text-2xl font-bold tracking-tight tabular md:text-3xl ${color}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-ink-3">{hint}</div>}
    </div>
  );
}

export default function Dashboard() {
  const [period, setPeriod] = useState('year');
  const { data, error } = useApi(`/dashboard${rangeFor(period)}`);
  const machines = useApi('/machines');
  const activity = useApi('/compta/activity');
  const products = useApi('/products');
  const scenarios = useApi('/scenarios');
  const me = useMe();
  const { user } = useApp();

  const expected = useMemo(() => {
    const ref = scenarios.data?.find((s) => s.is_reference);
    if (!ref) return null;
    const r = simulate(ref.data, 'achat');
    return { name: ref.name, perMonth: r.year1.ca / Math.max(1, ref.data.params.moisParAn), months: ref.data.params.moisParAn };
  }, [scenarios.data]);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading />;

  const t = data.totals;
  const hasSales = data.counts.refills > 0;
  const productImg = new Map((products.data || []).map((p) => [p.id, p.image]));
  const isSchoolMonth = (ym) => expected && ((Number(ym.slice(5, 7)) - 1 - 8 + 12) % 12) < expected.months;
  const series = data.series.map((m) => ({
    label: monthLabel(m.month), revenueE: m.revenue / 100, netE: m.net / 100,
    expectedE: isSchoolMonth(m.month) ? Math.round(expected.perMonth) : null,
  }));
  const top = data.byProduct.slice(0, 6);
  const topMax = Math.max(1, ...top.map((p) => p.sold));
  const a = data.alerts;
  const todo = [
    ...a.rupture.map((n) => ({ tone: 'bad', text: `${n} en rupture`, to: '/stock' })),
    ...a.urgent.map((n) => ({ tone: 'warn', text: `${n} bientôt vide`, to: '/stock' })),
    ...(a.toOrder ? [{ tone: 'mute', text: `${a.toOrder} produit(s) à racheter, environ ${centsRound(a.orderCostCents)}`, to: '/stock?onglet=commande' }] : []),
    ...a.staleMachines.map((m) => ({ tone: 'mute', text: `${m.name} : ${m.last ? `pas remplie depuis le ${dateFr(m.last)}` : 'jamais remplie'}`, to: `/remplir/${m.id}` })),
    ...(machines.data || []).filter((m) => m.open_issues > 0).map((m) => ({ tone: 'bad', text: `${m.name} : ${m.open_issues} souci(s) en cours`, to: `/machines/${m.id}` })),
    ...a.negativeReserve.map((n) => ({ tone: 'warn', text: `Réserve négative pour ${n} : un achat n'a pas été saisi ?`, to: '/stock?onglet=inventaire' })),
    ...(a.expiring || []).map((l) => ({ tone: l.days < 0 ? 'bad' : 'warn', text: `${l.name} : ${l.remaining} ${l.days < 0 ? 'périmé(s)' : `à écouler avant le ${dateFr(l.expiry_date)}`}`, to: '/stock?onglet=peremption' })),
    ...(a.commissionLate || []).map((c) => ({ tone: 'bad', text: `Commission de l'école pour ${c.month} pas versée (${cents(c.rest)})`, to: '/compta' })),
    ...(a.contract?.daysLeft !== null && a.contract?.daysLeft !== undefined && a.contract.daysLeft <= 60
      ? [{ tone: a.contract.daysLeft <= 15 ? 'bad' : 'warn', text: `Contrat avec l'école : fin le ${dateFr(a.contract.end)} (dans ${a.contract.daysLeft} j)`, to: '/reglages' }] : []),
  ];
  const hello = me || (user?.id === 'local' ? '' : (user?.name || '').split(' ')[0]);
  const today = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-sm text-ink-3 first-letter:uppercase">{today}</div>
          <h1 className="mt-1 text-2xl md:text-3xl">Bonjour{hello ? ` ${hello}` : ''}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/remplir" className="btn-primary rounded-2xl px-4 py-2.5"><IconRefill width={18} height={18} /> Remplir</Link>
          <Link to="/stock" className="btn-ghost rounded-2xl px-4 py-2.5"><IconCart width={18} height={18} /> Courses</Link>
        </div>
      </div>

      <div className="inline-flex flex-wrap rounded-2xl bg-paper-2 p-1">
        {PERIODS.map(([id, label]) => (
          <button key={id} onClick={() => setPeriod(id)}
            className={`rounded-xl px-3 py-1.5 text-sm font-medium ${period === id ? 'bg-white shadow-sm' : 'text-ink-3'}`}>{label}</button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KPI big label="Bénéfice net" value={centsRound(t.net)} tone={t.net >= 0 ? 'good' : 'bad'}
          hint={`${centsRound(t.net / Math.max(1, data.settings.associates))} chacun`} />
        <KPI label="Chiffre d'affaires" value={centsRound(t.revenue)} hint={`${int(t.sold)} ventes`} />
        <KPI label="Marge sur produits" value={centsRound(t.grossMargin)} hint={t.revenue ? `${Math.round((t.grossMargin / t.revenue) * 100)} % des ventes` : ' '} />
        <KPI label="Stock" value={centsRound(data.stockValueCents)} hint="réserve + machines, prix d'achat" />
      </div>

      {machines.data?.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2>Machines</h2>
            <Link to="/machines" className="text-sm text-brand-600">Tout voir</Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {machines.data.filter((m) => m.status !== 'stock').map((m) => {
              const fill = m.capacity ? m.units / m.capacity : 0;
              const since = daysSince(m.last_refill);
              return (
                <Link key={m.id} to={`/machines/${m.id}`} className="rounded-3xl border border-paper-3 bg-white p-5 transition hover:shadow-md">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold">{m.name}</div>
                    {m.open_issues > 0
                      ? <span className="chip-bad"><IconWrench width={12} height={12} className="mr-1" />{m.open_issues}</span>
                      : m.status === 'panne' ? <span className="chip-bad">En panne</span> : <span className="chip-ok">OK</span>}
                  </div>
                  <div className="mt-4 flex items-end justify-between gap-2">
                    <div className="text-3xl font-bold tabular">{Math.round(fill * 100)} %</div>
                    <div className="text-right text-xs text-ink-3">{m.last_refill ? (since === 0 ? 'rempli aujourd\'hui' : `rempli il y a ${since} j`) : 'jamais remplie'}</div>
                  </div>
                  <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-paper-2">
                    <div className={`h-full rounded-full ${fill < 0.3 ? 'bg-bad-500' : fill < 0.6 ? 'bg-warn-500' : 'bg-brand-500'}`} style={{ width: `${Math.min(100, fill * 100)}%` }} />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        <section className="rounded-3xl border border-paper-3 bg-white p-5 lg:col-span-2">
          <h2 className="mb-3">À faire</h2>
          {!todo.length ? <p className="text-sm text-ink-3">Rien d'urgent.</p> : (
            <ul className="space-y-1">
              {todo.slice(0, 10).map((x, i) => (
                <li key={i}>
                  <Link to={x.to} className="flex items-center gap-3 rounded-2xl px-3 py-2 text-sm hover:bg-paper">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${x.tone === 'bad' ? 'bg-bad-500' : x.tone === 'warn' ? 'bg-warn-500' : 'bg-ink-4'}`} />
                    {x.text}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-3xl border border-paper-3 bg-white p-5 lg:col-span-3">
          <h2 className="mb-3">Qui a fait quoi</h2>
          {!activity.data?.length ? <p className="text-sm text-ink-3">Les remplissages, courses et réparations apparaîtront ici.</p> : (
            <ul className="space-y-3">
              {activity.data.slice(0, 7).map((x) => {
                const [verb, detail] = ACTIVITY[x.kind] || ['a fait', (y) => y.label];
                return (
                  <li key={`${x.kind}-${x.id}`} className="flex items-start gap-3 text-sm">
                    <span className="w-20 shrink-0 text-ink-4 tabular">{dateFr(x.date)}</span>
                    <span className="min-w-0">
                      <span className="mr-1.5 inline-block align-middle"><People list={x.done_by} /></span>
                      <span className="text-ink-2">{verb}</span>
                      <span className="block text-ink-3">{detail(x)}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {!hasSales ? (
        <Empty title="Pas encore de ventes">
          Crée tes machines dans <Link to="/machines" className="text-brand-600 underline">Machines</Link>, fais les courses dans{' '}
          <Link to="/stock" className="text-brand-600 underline">Stock</Link>, puis note chaque <Link to="/remplir" className="text-brand-600 underline">remplissage</Link>.
          Les graphiques se rempliront tout seuls.
        </Empty>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-5">
            <section className="rounded-3xl border border-paper-3 bg-white p-5 lg:col-span-3">
              <h2>Mois par mois</h2>
              {expected && <p className="mb-3 mt-1 text-xs text-ink-3">Pointillés : prévu par la simulation « {expected.name} ».</p>}
              <ChartBox height={260}>
                <ComposedChart data={series} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={C.grid} vertical={false} />
                  <XAxis dataKey="label" {...axisProps} />
                  <YAxis {...axisProps} tickFormatter={kEuro} width={56} />
                  <Tooltip {...tooltipProps} formatter={(v, n) => [`${Math.round(v)} €`, n]} />
                  <Legend {...legendProps} />
                  <Bar dataKey="revenueE" name="Chiffre d'affaires" fill={C.revenue} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="netE" name="Bénéfice net" fill={C.margin} radius={[6, 6, 0, 0]} />
                  {expected && <Line dataKey="expectedE" name="Prévu" stroke={C.net} strokeDasharray="5 4" dot={false} />}
                </ComposedChart>
              </ChartBox>
            </section>

            <section className="rounded-3xl border border-paper-3 bg-white p-5 lg:col-span-2">
              <h2 className="mb-4">Ce qui part le mieux</h2>
              <ul className="space-y-3">
                {top.map((p) => (
                  <li key={p.id} className="flex items-center gap-3">
                    <ProductThumb image={productImg.get(p.id)} name={p.name} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="font-medium leading-snug">{p.name}</span>
                        <span className="shrink-0 tabular text-ink-3">{int(p.sold)}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper-2">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${(p.sold / topMax) * 100}%` }} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="rounded-3xl border border-paper-3 bg-white p-5">
              <h2 className="mb-3">Où va l'argent</h2>
              <table className="table">
                <tbody>
                  <Row k="Chiffre d'affaires" v={t.revenue} strong />
                  <Row k="Achat des produits vendus" v={-t.cost} />
                  <Row k={`Commission école (${Math.round(data.settings.commissionRate * 100)} %)`} v={-t.commission} />
                  <Row k={`URSSAF (${(data.settings.cotisationRate * 100).toFixed(1).replace('.', ',')} %)`} v={-t.cotisations} />
                  <Row k="Frais CB" v={-t.cardFees} />
                  <Row k="Pertes" v={-t.losses} />
                  <Row k="Autres dépenses" v={-t.expenses} />
                  <Row k="Bénéfice net" v={t.net} strong />
                </tbody>
              </table>
            </section>
            <section className="rounded-3xl border border-paper-3 bg-white p-5">
              <h2 className="mb-3">Caisse</h2>
              {!data.cash.visits ? (
                <p className="text-sm text-ink-3">Note l'argent relevé à chaque remplissage pour vérifier qu'il correspond aux ventes comptées.</p>
              ) : (
                <CashCheck cash={data.cash} />
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function CashCheck({ cash }) {
  const gap = cash.collected - cash.expected;
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between gap-3"><dt className="text-ink-3">Ventes comptées ({cash.visits} visites)</dt><dd className="tabular">{cents(cash.expected)}</dd></div>
      <div className="flex justify-between gap-3"><dt className="text-ink-3">Argent relevé (pièces + CB)</dt><dd className="tabular">{cents(cash.collected)}</dd></div>
      <div className="flex justify-between gap-3 border-t border-paper-2 pt-2 font-semibold">
        <dt>Écart</dt>
        <dd className={`tabular ${Math.abs(gap) > cash.expected * 0.05 ? 'text-bad-700' : 'text-brand-700'}`}>{cents(gap)}</dd>
      </div>
      <p className="text-xs text-ink-4">Plus de 5 % d'écart : prix mal réglé, erreur de comptage, panne ou vol.</p>
    </dl>
  );
}

function Row({ k, v, strong }) {
  return (
    <tr>
      <td className={strong ? 'font-semibold' : 'text-ink-2'}>{k}</td>
      <td className={`num ${strong ? 'font-semibold' : ''}`}>{cents(v)}</td>
    </tr>
  );
}
