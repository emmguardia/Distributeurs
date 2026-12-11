import { getSettings } from './settings.js';
import { stockLevels } from './stock.js';
import { parseDoneBy } from '../lib/people.js';

const DAY = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const daysUntil = (d) => Math.ceil((new Date(d).getTime() - new Date(today()).getTime()) / DAY);

/**
 * Lots avec une date limite encore en stock. Le reste de chaque lot est estimé en
 * « premier acheté, premier vendu » : le stock actuel d'un produit est attribué
 * d'abord aux lots les plus récents.
 */
export function expiringLots(db, warnDays = getSettings(db).expiryWarnDays) {
  const totals = new Map(stockLevels(db).map((p) => [p.id, { total: Math.max(0, p.total), name: p.name, image: p.image }]));
  const lines = db.prepare(`SELECT l.id, l.product_id, l.units, l.expiry_date, pu.date AS purchase_date
    FROM purchase_lines l JOIN purchases pu ON pu.id = l.purchase_id
    ORDER BY l.product_id, pu.date DESC, l.id DESC`).all();
  const left = new Map([...totals].map(([id, t]) => [id, t.total]));
  const out = [];
  for (const l of lines) {
    const remaining = Math.min(l.units, left.get(l.product_id) ?? 0);
    left.set(l.product_id, (left.get(l.product_id) ?? 0) - remaining);
    if (!l.expiry_date || remaining <= 0) continue;
    const days = daysUntil(l.expiry_date);
    if (days > warnDays) continue;
    const p = totals.get(l.product_id);
    out.push({ line_id: l.id, product_id: l.product_id, name: p?.name, image: p?.image, expiry_date: l.expiry_date, days, remaining, purchase_date: l.purchase_date });
  }
  return out.sort((a, b) => a.days - b.days);
}

/** Commission due à l'école, mois par mois, et ce qui a été versé (opérations « commission »). */
export function commissionByMonth(db) {
  const s = getSettings(db);
  const sales = db.prepare(`SELECT substr(r.date, 1, 7) AS month, SUM(l.sold * l.unit_price_cents) AS revenue
    FROM refill_lines l JOIN refills r ON r.id = l.refill_id GROUP BY month`).all();
  const paid = new Map(db.prepare(`SELECT COALESCE(period, substr(date, 1, 7)) AS month, SUM(amount_cents) AS paid
    FROM ledger_entries WHERE direction = 'depense' AND category = 'commission' GROUP BY month`).all().map((r) => [r.month, r.paid]));
  const months = [...new Set([...sales.map((r) => r.month), ...paid.keys()])].sort();
  return months.map((month) => {
    const revenue = sales.find((r) => r.month === month)?.revenue || 0;
    const due = Math.round(revenue * s.commissionRate);
    const p = paid.get(month) || 0;
    const [y, m] = month.split('-').map(Number);
    const deadline = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, s.commissionDueDay)).toISOString().slice(0, 10);
    return { month, revenue, due, paid: p, rest: Math.max(0, due - p), deadline, late: due - p > 0 && today() > deadline };
  });
}

/** Contrat avec l'école : jours restants avant la fin. */
export function contractStatus(db) {
  const s = getSettings(db);
  if (!s.contractEnd) return { start: s.contractStart, end: null, daysLeft: null };
  return { start: s.contractStart, end: s.contractEnd, daysLeft: daysUntil(s.contractEnd) };
}

/**
 * Qui a avancé quoi. Chaque associé a « mis » : ses apports, ce qu'il a payé de sa poche
 * (achats, dépenses), et ce qu'il a remboursé aux autres ; il a « reçu » ce qu'on lui a remboursé.
 * Tout le monde devrait avoir mis la même part : l'écart dit qui doit combien à qui.
 */
export function partnerBalances(db) {
  const members = getSettings(db).members;
  const put = Object.fromEntries(members.map((m) => [m, 0]));
  const detail = Object.fromEntries(members.map((m) => [m, { apports: 0, avances: 0, rembourse: 0, recu: 0 }]));
  const add = (who, k, v) => { if (who in put) { put[who] += k === 'recu' ? -v : v; detail[who][k] += v; } };

  for (const r of db.prepare(`SELECT pu.paid_by, COALESCE(SUM(l.units * l.unit_cost_cents), 0) AS total FROM purchases pu
      JOIN purchase_lines l ON l.purchase_id = pu.id WHERE pu.paid_by IS NOT NULL GROUP BY pu.id`).all()) add(r.paid_by, 'avances', r.total);
  for (const r of db.prepare('SELECT paid_by, amount_cents FROM expenses WHERE paid_by IS NOT NULL').all()) add(r.paid_by, 'avances', r.amount_cents);
  for (const r of db.prepare('SELECT paid_by, direction, category, amount_cents FROM ledger_entries WHERE paid_by IS NOT NULL').all()) {
    if (r.direction === 'recette' && r.category === 'apport') add(r.paid_by, 'apports', r.amount_cents);
    else if (r.direction === 'depense') add(r.paid_by, 'avances', r.amount_cents);
  }
  const transfers = db.prepare('SELECT * FROM partner_transfers ORDER BY date DESC, id DESC').all();
  for (const t of transfers) { add(t.from_person, 'rembourse', t.amount_cents); add(t.to_person, 'recu', t.amount_cents); }

  const total = Object.values(put).reduce((a, b) => a + b, 0);
  const share = members.length ? total / members.length : 0;
  const balances = members.map((m) => ({ person: m, put: put[m], balance: Math.round(put[m] - share), ...detail[m] }));

  // Qui doit combien à qui (le plus endetté rembourse le plus avancé, jusqu'à équilibre)
  const debtors = balances.filter((b) => b.balance < 0).map((b) => ({ ...b }));
  const creditors = balances.filter((b) => b.balance > 0).map((b) => ({ ...b }));
  const settle = [];
  for (const d of debtors) {
    for (const c of creditors) {
      const amt = Math.min(-d.balance, c.balance);
      if (amt > 0) { settle.push({ from: d.person, to: c.person, amount_cents: amt }); d.balance += amt; c.balance -= amt; }
    }
  }
  return { members, total, share: Math.round(share), balances, settle, transfers };
}

/** Fond de caisse de chaque machine (monnaie laissée dans le monnayeur). */
export function cashFloat(db, machineId) {
  const moves = db.prepare('SELECT * FROM cash_float_moves WHERE machine_id = ? ORDER BY date DESC, id DESC').all(machineId)
    .map((m) => ({ ...m, done_by: parseDoneBy(m.done_by) }));
  return { balance: moves.reduce((t, m) => t + m.amount_cents, 0), moves };
}

/** Tout ce qui mérite une alerte (tableau de bord et notifications). */
export function extraAlerts(db) {
  const s = getSettings(db);
  const commissions = commissionByMonth(db);
  return {
    expiring: expiringLots(db, s.expiryWarnDays),
    commissionLate: commissions.filter((c) => c.late),
    contract: contractStatus(db),
    openIssues: db.prepare(`SELECT e.id, e.title, e.date, m.name AS machine FROM machine_events e JOIN machines m ON m.id = e.machine_id
      WHERE e.status = 'ouvert' ORDER BY e.date`).all(),
  };
}
