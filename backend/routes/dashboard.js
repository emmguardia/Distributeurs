import { Router } from 'express';
import { z } from 'zod';
import { date } from '../lib/validate.js';
import { getSettings, saveSettings } from '../services/settings.js';
import { forecast, stockLevels } from '../services/stock.js';
import { extraAlerts } from '../services/alerts.js';
import { notificationsConfigured, sendDigest } from '../services/notify.js';

const settingsBody = z.object({
  commissionRate: z.coerce.number().min(0).max(1),
  cotisationRate: z.coerce.number().min(0).max(1),
  cardFeeCentsPerSale: z.coerce.number().int().min(0).max(1000),
  leadDays: z.coerce.number().int().min(0).max(120),
  horizonDays: z.coerce.number().int().min(1).max(365),
  windowDays: z.coerce.number().int().min(7).max(730),
  associates: z.coerce.number().int().min(1).max(20),
  members: z.array(z.string().trim().min(1).max(40)).min(1).max(10),
  expiryWarnDays: z.coerce.number().int().min(1).max(120),
  contractStart: date.nullable(),
  contractEnd: date.nullable(),
  commissionDueDay: z.coerce.number().int().min(1).max(28),
  notifyHour: z.coerce.number().int().min(0).max(23),
}).partial();

export function dashboardRouter(db) {
  const router = Router();

  router.get('/settings', (_req, res) => res.json(getSettings(db)));
  router.put('/settings', (req, res) => res.json(saveSettings(db, settingsBody.parse(req.body))));

  router.get('/notifications', (_req, res) => res.json({ configured: notificationsConfigured() }));
  router.post('/notifications/test', async (req, res) => {
    if (!notificationsConfigured()) return res.status(400).json({ error: 'Webhook Discord pas configuré' });
    res.json({ ok: await sendDigest(db, { force: true }) });
  });

  router.get('/dashboard', (req, res) => {
    const from = req.query.from ? date.parse(req.query.from) : '0000-01-01';
    const to = req.query.to ? date.parse(req.query.to) : '9999-12-31';
    const s = getSettings(db);

    const monthly = db.prepare(`
      SELECT substr(r.date, 1, 7) AS month,
        SUM(l.sold) AS sold,
        SUM(l.sold * l.unit_price_cents) AS revenue,
        SUM(l.sold * l.unit_cost_cents) AS cost,
        SUM(l.removed * l.unit_cost_cents) AS losses
      FROM refill_lines l JOIN refills r ON r.id = l.refill_id
      WHERE r.date BETWEEN ? AND ? GROUP BY month ORDER BY month`).all(from, to);

    const expensesByMonth = new Map(db.prepare(`SELECT month, SUM(total) AS total FROM (
        SELECT substr(date, 1, 7) AS month, amount_cents AS total FROM expenses WHERE date BETWEEN ? AND ?
        UNION ALL
        SELECT substr(date, 1, 7), amount_cents FROM ledger_entries
          WHERE direction = 'depense' AND category NOT IN ('commission', 'urssaf', 'achat_marchandises') AND date BETWEEN ? AND ?
      ) GROUP BY month`).all(from, to, from, to).map((r) => [r.month, r.total]));
    const reserveLosses = new Map(db.prepare(`SELECT substr(date, 1, 7) AS month, SUM(-qty * unit_cost_cents) AS total
      FROM stock_moves WHERE reason = 'perte' AND date BETWEEN ? AND ? GROUP BY month`).all(from, to).map((r) => [r.month, r.total]));

    const months = [...new Set([...monthly.map((m) => m.month), ...expensesByMonth.keys(), ...reserveLosses.keys()])].sort();
    const series = months.map((month) => {
      const m = monthly.find((x) => x.month === month) || { sold: 0, revenue: 0, cost: 0, losses: 0 };
      const commission = Math.round(m.revenue * s.commissionRate);
      const cotisations = Math.round(m.revenue * s.cotisationRate);
      const cardFees = m.sold * s.cardFeeCentsPerSale;
      const losses = m.losses + (reserveLosses.get(month) || 0);
      const expenses = expensesByMonth.get(month) || 0;
      const grossMargin = m.revenue - m.cost;
      const net = grossMargin - commission - cotisations - cardFees - losses - expenses;
      return { month, sold: m.sold, revenue: m.revenue, cost: m.cost, grossMargin, commission, cotisations, cardFees, losses, expenses, net };
    });
    const totals = series.reduce((a, m) => {
      for (const k of Object.keys(m)) if (k !== 'month') a[k] = (a[k] || 0) + m[k];
      return a;
    }, { sold: 0, revenue: 0, cost: 0, grossMargin: 0, commission: 0, cotisations: 0, cardFees: 0, losses: 0, expenses: 0, net: 0 });

    const byProduct = db.prepare(`
      SELECT p.id, p.name, p.category, p.image, SUM(l.sold) AS sold,
        SUM(l.sold * l.unit_price_cents) AS revenue, SUM(l.sold * (l.unit_price_cents - l.unit_cost_cents)) AS margin
      FROM refill_lines l JOIN refills r ON r.id = l.refill_id JOIN products p ON p.id = l.product_id
      WHERE r.date BETWEEN ? AND ? GROUP BY p.id ORDER BY sold DESC`).all(from, to);

    const byMachine = db.prepare(`
      SELECT m.id, m.name, COALESCE(SUM(l.sold), 0) AS sold,
        COALESCE(SUM(l.sold * l.unit_price_cents), 0) AS revenue,
        COALESCE(SUM(l.sold * (l.unit_price_cents - l.unit_cost_cents)), 0) AS margin
      FROM machines m
      LEFT JOIN refills r ON r.machine_id = m.id AND r.date BETWEEN ? AND ?
      LEFT JOIN refill_lines l ON l.refill_id = r.id
      GROUP BY m.id ORDER BY revenue DESC`).all(from, to);

    // Écart entre l'argent relevé et les ventes comptées (vol, erreur de prix, panne du monnayeur)
    const cash = db.prepare(`
      SELECT COALESCE(SUM(COALESCE(r.cash_cents, 0) + COALESCE(r.card_cents, 0)), 0) AS collected,
        COALESCE(SUM((SELECT SUM(l.sold * l.unit_price_cents) FROM refill_lines l WHERE l.refill_id = r.id)), 0) AS expected,
        COUNT(*) AS visits
      FROM refills r WHERE (r.cash_cents IS NOT NULL OR r.card_cents IS NOT NULL) AND r.date BETWEEN ? AND ?`).get(from, to);

    const stock = stockLevels(db);
    const fc = forecast(db);
    const stale = db.prepare(`SELECT m.id, m.name, MAX(r.date) AS last FROM machines m LEFT JOIN refills r ON r.machine_id = m.id
      WHERE m.status = 'active' GROUP BY m.id
      HAVING last IS NULL OR last < date('now', '-7 days')`).all();

    res.json({
      settings: s,
      range: { from, to },
      series,
      totals,
      byProduct,
      byMachine,
      cash,
      stockValueCents: stock.reduce((sum, p) => sum + Math.max(0, p.total) * p.unit_cost_cents, 0),
      alerts: {
        rupture: fc.filter((f) => f.status === 'rupture').map((f) => f.name),
        urgent: fc.filter((f) => f.status === 'urgent').map((f) => f.name),
        toOrder: fc.filter((f) => f.packs > 0).length,
        orderCostCents: fc.reduce((sum, f) => sum + f.cost_cents, 0),
        negativeReserve: stock.filter((p) => p.reserve < 0).map((p) => p.name),
        staleMachines: stale,
        ...extraAlerts(db),
      },
      counts: {
        machines: db.prepare("SELECT COUNT(*) AS n FROM machines WHERE status = 'active'").get().n,
        products: db.prepare('SELECT COUNT(*) AS n FROM products WHERE active = 1').get().n,
        refills: db.prepare('SELECT COUNT(*) AS n FROM refills').get().n,
      },
    });
  });

  return router;
}
