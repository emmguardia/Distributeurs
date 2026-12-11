/**
 * Réglages de l'exploitation réelle (différents des hypothèses de simulation).
 */
export const DEFAULT_SETTINGS = {
  commissionRate: 0.10,       // part du CA reversée à l'école
  cotisationRate: 0.124,      // URSSAF micro-entreprise, vente de marchandises
  cardFeeCentsPerSale: 3,     // frais CB moyens par vente
  leadDays: 3,                // délai entre la commande et la livraison
  horizonDays: 14,            // nombre de jours de ventes que la commande doit couvrir
  windowDays: 60,             // période observée pour calculer le rythme de ventes
  associates: 2,
  members: ['Enzo', 'Alexandre'],   // prénoms proposés pour « qui a fait »
  // Identifiants Authentik (ou e-mails) de chaque associé, pour savoir qui est connecté
  memberAccounts: { Enzo: ['enzo', 'Admin'], Alexandre: ['a.gressel'] },
  expiryWarnDays: 14,         // alerte quand un lot périme dans moins de N jours
  contractStart: null,        // contrat avec l'école (AAAA-MM-JJ)
  contractEnd: null,
  commissionDueDay: 10,       // commission du mois précédent à verser avant ce jour
  notifyHour: 9,              // heure du récapitulatif quotidien (Discord)
};

export function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) out[r.key] = JSON.parse(r.value);
  return out;
}

export function saveSettings(db, values) {
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(values)) if (k in DEFAULT_SETTINGS) stmt.run(k, JSON.stringify(v));
  return getSettings(db);
}
