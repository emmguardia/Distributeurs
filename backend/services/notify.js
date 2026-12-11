import { getSettings } from './settings.js';
import { forecast } from './stock.js';
import { extraAlerts } from './alerts.js';

/*
 * Notifications sur Discord (salon du projet). Adresse du webhook dans DISCORD_WEBHOOK_URL,
 * rangée dans un secret du cluster ; sans elle, les alertes restent visibles dans l'app seulement.
 */
const URL_OK = /^https:\/\/(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/;
const webhook = () => (URL_OK.test(process.env.DISCORD_WEBHOOK_URL || '') ? process.env.DISCORD_WEBHOOK_URL : null);

export const notificationsConfigured = () => Boolean(webhook());

const euros = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const dateFr = (d) => d.split('-').reverse().join('/');

export async function sendDiscord(content) {
  const url = webhook();
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Aucune mention possible (@everyone, rôles) : le texte vient en partie des saisies
      body: JSON.stringify({ content: content.slice(0, 1900), allowed_mentions: { parse: [] }, username: 'Distributeurs' }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch (err) {
    console.warn('[notif] envoi Discord impossible :', err.message);
    return false;
  }
}

/** Envoie une seule fois par clé. */
export async function notifyOnce(db, key, content) {
  if (!webhook()) return false;
  if (db.prepare('SELECT 1 FROM notifications_sent WHERE key = ?').get(key)) return false;
  const ok = await sendDiscord(content);
  if (ok) db.prepare('INSERT OR IGNORE INTO notifications_sent (key, sent_at) VALUES (?, ?)').run(key, new Date().toISOString());
  return ok;
}

/** Récapitulatif du jour : rien n'est envoyé s'il n'y a rien à dire. */
export function buildDigest(db) {
  const lines = [];
  const fc = forecast(db);
  const rupture = fc.filter((f) => f.status === 'rupture').map((f) => f.name);
  const urgent = fc.filter((f) => f.status === 'urgent').map((f) => f.name);
  if (rupture.length) lines.push(`- Rupture : ${rupture.join(', ')}`);
  if (urgent.length) lines.push(`- Bientôt vide : ${urgent.join(', ')}`);
  const toBuy = fc.filter((f) => f.packs > 0);
  if (toBuy.length) lines.push(`- ${toBuy.length} produit(s) à racheter (≈ ${euros(toBuy.reduce((t, f) => t + f.cost_cents, 0))})`);

  const stale = db.prepare(`SELECT m.name, MAX(r.date) AS last FROM machines m LEFT JOIN refills r ON r.machine_id = m.id
    WHERE m.status = 'active' GROUP BY m.id HAVING last IS NULL OR last < date('now', '-7 days')`).all();
  for (const m of stale) lines.push(`- ${m.name} : ${m.last ? `pas remplie depuis le ${dateFr(m.last)}` : 'jamais remplie'}`);

  const x = extraAlerts(db);
  for (const l of x.expiring) lines.push(`- ${l.name} : ${l.remaining} à consommer avant le ${dateFr(l.expiry_date)}${l.days < 0 ? ' (périmé)' : ''}`);
  for (const c of x.commissionLate) lines.push(`- Commission de ${c.month} pas encore versée : ${euros(c.rest)}`);
  if (x.contract.daysLeft !== null && x.contract.daysLeft <= 60) lines.push(`- Contrat avec l'école : fin le ${dateFr(x.contract.end)} (dans ${x.contract.daysLeft} j)`);
  for (const e of x.openIssues) lines.push(`- ${e.machine} : ${e.title} (depuis le ${dateFr(e.date)})`);
  return lines;
}

export async function sendDigest(db, { force = false } = {}) {
  const lines = buildDigest(db);
  if (!lines.length && !force) return false;
  const day = new Date().toISOString().slice(0, 10);
  const text = `**Distributeurs — point du ${dateFr(day)}**\n${lines.join('\n') || 'Rien à signaler.'}`;
  return force ? sendDiscord(text) : notifyOnce(db, `digest-${day}`, text);
}

/** Une panne signalée : prévenir les autres tout de suite. */
export function notifyIssue(db, { machine, title, by }) {
  if (!webhook()) return;
  sendDiscord(`Souci sur **${machine}** : ${title}${by?.length ? ` (signalé par ${by.join(' et ')})` : ''}`).catch(() => {});
}

/** Vérifie toutes les 15 minutes s'il est l'heure du récapitulatif. */
export function startNotifier(db) {
  if (!webhook()) {
    console.log('[notif] pas de webhook Discord : alertes visibles dans l\'app seulement');
    return null;
  }
  const tick = () => {
    const { notifyHour } = getSettings(db);
    if (new Date().getHours() >= notifyHour) sendDigest(db).catch(() => {});
  };
  tick();
  return setInterval(tick, 15 * 60 * 1000);
}
