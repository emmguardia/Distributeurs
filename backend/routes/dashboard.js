import { Router } from 'express';
import { z } from 'zod';
import { date } from '../lib/validate.js';
import { getSettings, saveSettings } from '../services/settings.js';
import { dashboardData } from '../services/dashboard.js';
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
  memberAccounts: z.record(z.string().trim().min(1).max(40), z.array(z.string().trim().min(1).max(120)).max(10)),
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
    res.json(dashboardData(db, from, to));
  });

  return router;
}
