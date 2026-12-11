import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { personForToken } from '../routes/mcpTokens.js';
import { oauthEnabled, personFromBearer, protectedResourceMetadata, resourceUrl } from './oauth.js';
import { dashboardData } from '../services/dashboard.js';
import { forecast, stockLevels } from '../services/stock.js';
import { getSettings } from '../services/settings.js';
import { cashFloat, commissionByMonth, expiringLots, extraAlerts, partnerBalances } from '../services/alerts.js';
import { ledger } from '../routes/compta.js';
import { notifyIssue } from '../services/notify.js';
import { parseDoneBy } from '../lib/people.js';
import { simulate } from '../../shared/simulation.js';
import { MACHINE_CATALOG, MACHINE_OPTIONS, catalogLabel } from '../../shared/machineCatalog.js';

/*
 * Connecteur Claude (MCP) de l'app : chaque associé a son lien personnel /mcp/<jeton>
 * (Réglages → Connecteur Claude). Lecture de tout le site, plus « signaler un souci ».
 * Montants rendus en euros.
 */

const PROMOCASH_MIN = { drive: 200, livraison: 250 };
const e = (c) => Math.round(c) / 100;              // centimes → euros
const fmt = (c) => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const today = () => new Date().toISOString().slice(0, 10);

function period(p, from, to) {
  if (from || to) return [from || '0000-01-01', to || '9999-12-31'];
  const d = new Date();
  const iso = (x) => x.toISOString().slice(0, 10);
  if (p === '30j' || p === '90j') return [iso(new Date(d.getTime() - Number.parseInt(p, 10) * 86_400_000)), '9999-12-31'];
  if (p === 'annee_scolaire') {
    const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
    return [`${y}-09-01`, `${y + 1}-08-31`];
  }
  return ['0000-01-01', '9999-12-31'];
}

const json = (data, summary) => ({
  content: [{ type: 'text', text: summary ? `${summary}\n\n${JSON.stringify(data, null, 2)}` : JSON.stringify(data, null, 2) }],
});

function findMachine(db, ref) {
  const all = db.prepare('SELECT * FROM machines').all();
  const n = String(ref).trim().toLowerCase();
  return all.find((m) => String(m.id) === n) || all.find((m) => m.name.toLowerCase() === n)
    || all.find((m) => m.name.toLowerCase().includes(n)) || null;
}

const PERIODE = z.enum(['annee_scolaire', '30j', '90j', 'tout']).default('annee_scolaire')
  .describe('Période : année scolaire en cours (par défaut), 30 ou 90 derniers jours, ou tout');
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const RO = { readOnlyHint: true, openWorldHint: false };

export function buildServer(db, person) {
  const server = new McpServer(
    { name: 'distributeurs', version: '1.0.0' },
    {
      instructions: `Outil des distributeurs automatiques de l'école (associés : ${getSettings(db).members.join(', ')} ; connecté : ${person}). `
        + 'Montants en euros, prix d\'achat HT (Promocash). Les ventes sont comptées aux remplissages. '
        + 'Pour une commande : commande_conseillee (minimums Promocash : Drive 200 €, livraison 250 €, sinon retrait au magasin).',
    },
  );

  server.registerTool('resume', {
    title: 'Résumé de l\'activité',
    description: 'Chiffres clés : chiffre d\'affaires, marge, bénéfice net (après commission école, URSSAF, frais CB, pertes, dépenses), part de chaque associé, ventes par mois, meilleurs produits, machines, contrôle de caisse, valeur du stock.',
    inputSchema: { periode: PERIODE, du: DATE.optional().describe('Début AAAA-MM-JJ (remplace la période)'), au: DATE.optional() },
    annotations: RO,
  }, async ({ periode, du, au }) => {
    const [from, to] = period(periode, du, au);
    const d = dashboardData(db, from, to);
    const t = d.totals;
    const out = {
      periode: { du: from, au: to },
      chiffre_affaires: e(t.revenue), ventes: t.sold, achat_produits_vendus: e(t.cost), marge_produits: e(t.grossMargin),
      commission_ecole: e(t.commission), urssaf: e(t.cotisations), frais_cb: e(t.cardFees), pertes: e(t.losses), autres_depenses: e(t.expenses),
      benefice_net: e(t.net), par_associe: e(t.net / Math.max(1, d.settings.associates)),
      valeur_du_stock: e(d.stockValueCents),
      par_mois: d.series.map((m) => ({ mois: m.month, ventes: m.sold, chiffre_affaires: e(m.revenue), benefice_net: e(m.net) })),
      meilleurs_produits: d.byProduct.slice(0, 10).map((p) => ({ produit: p.name, ventes: p.sold, chiffre_affaires: e(p.revenue), marge: e(p.margin) })),
      par_machine: d.byMachine.map((m) => ({ machine: m.name, ventes: m.sold, chiffre_affaires: e(m.revenue), marge: e(m.margin) })),
      caisse: d.cash.visits ? { ventes_comptees: e(d.cash.expected), argent_releve: e(d.cash.collected), ecart: e(d.cash.collected - d.cash.expected), visites: d.cash.visits } : null,
    };
    return json(out, `Du ${from} au ${to} : ${t.sold} ventes, ${fmt(t.revenue)} de chiffre d'affaires, ${fmt(t.net)} de bénéfice net.`);
  });

  server.registerTool('a_faire', {
    title: 'Ce qu\'il y a à faire',
    description: 'Alertes du moment : ruptures, produits bientôt vides, machines pas remplies depuis 7 jours, soucis en cours, dates limites proches, commission de l\'école en retard, fin du contrat, réserve incohérente.',
    inputSchema: {},
    annotations: RO,
  }, async () => {
    const fc = forecast(db);
    const stock = stockLevels(db);
    const x = extraAlerts(db);
    const stale = db.prepare(`SELECT m.name, MAX(r.date) AS dernier_remplissage FROM machines m LEFT JOIN refills r ON r.machine_id = m.id
      WHERE m.status = 'active' GROUP BY m.id HAVING dernier_remplissage IS NULL OR dernier_remplissage < date('now', '-7 days')`).all();
    return json({
      rupture: fc.filter((f) => f.status === 'rupture').map((f) => f.name),
      bientot_vide: fc.filter((f) => f.status === 'urgent').map((f) => ({ produit: f.name, jours_restants: f.days_left })),
      produits_a_racheter: fc.filter((f) => f.packs > 0).length,
      machines_a_remplir: stale,
      soucis_en_cours: x.openIssues.map((i) => ({ machine: i.machine, souci: i.title, depuis: i.date })),
      dates_limites: x.expiring.map((l) => ({ produit: l.name, a_ecouler: l.remaining, avant_le: l.expiry_date, jours: l.days })),
      commission_en_retard: x.commissionLate.map((c) => ({ mois: c.month, reste: e(c.rest), date_limite: c.deadline })),
      contrat: x.contract.end ? { fin: x.contract.end, jours_restants: x.contract.daysLeft } : null,
      reserve_negative: stock.filter((p) => p.reserve < 0).map((p) => p.name),
    });
  });

  server.registerTool('stock', {
    title: 'Stock',
    description: 'Stock de chaque produit : réserve (chez nous), dans les machines, total, prix de vente, coût unitaire, marge, lot Promocash, seuil mini.',
    inputSchema: {
      categorie: z.enum(['boisson', 'snack', 'cafe', 'autre']).optional(),
      recherche: z.string().max(60).optional().describe('Morceau du nom du produit'),
      inclure_inactifs: z.boolean().default(false),
    },
    annotations: RO,
  }, async ({ categorie, recherche, inclure_inactifs }) => {
    const q = (recherche || '').toLowerCase();
    const list = stockLevels(db).filter((p) => (inclure_inactifs || p.active) && (!categorie || p.category === categorie) && (!q || p.name.toLowerCase().includes(q)));
    return json(list.map((p) => ({
      id: p.id, produit: p.name, categorie: p.category, actif: Boolean(p.active),
      reserve: p.reserve, en_machine: p.in_machines, total: p.total, seuil_mini: p.min_stock,
      prix_vente: e(p.sale_price_cents), cout_unitaire: e(p.unit_cost_cents), marge_par_vente: e(p.sale_price_cents - p.unit_cost_cents),
      lot: { unites: p.units_per_pack, prix_ht: e(p.pack_price_cents) }, fournisseur: p.supplier,
    })));
  });

  server.registerTool('commande_conseillee', {
    title: 'Commande conseillée',
    description: 'Ce qu\'il faut racheter chez Promocash selon le rythme de ventes réel (ventes par jour × (délai + couverture) + seuil mini − stock), arrondi au lot. Indique si la commande atteint le minimum Drive (200 €) ou livraison (250 €) et propose, sinon, des produits qui partent bien pour l\'atteindre. Donne aussi la liste de courses.',
    inputSchema: {
      delai_jours: z.number().int().min(0).max(60).optional().describe('Jours avant réception (par défaut : réglages)'),
      couverture_jours: z.number().int().min(1).max(120).optional().describe('Jours de ventes à couvrir (par défaut : réglages)'),
      mode: z.enum(['drive', 'livraison', 'magasin']).default('drive').describe('Drive (retrait, mini 200 €), livraison (mini 250 €) ou magasin (pas de minimum)'),
    },
    annotations: RO,
  }, async ({ delai_jours, couverture_jours, mode }) => {
    const o = {};
    if (delai_jours !== undefined) o.leadDays = delai_jours;
    if (couverture_jours !== undefined) o.horizonDays = couverture_jours;
    const fc = forecast(db, o);
    const s = { ...getSettings(db), ...o };
    const lines = fc.filter((f) => f.packs > 0).map((f) => ({ id: f.product_id, produit: f.name, lots: f.packs, unites: f.units, par_lot: f.units_per_pack, cout: e(f.cost_cents), ventes_par_jour: f.per_day, stock_total: f.total, etat: f.status }));
    const total = lines.reduce((t, l) => t + l.cout, 0);
    const min = PROMOCASH_MIN[mode] || 0;
    // Pour atteindre le minimum : un lot de plus des produits qui se vendent le mieux
    const complement = [];
    if (min && total < min) {
      const byId = new Map(stockLevels(db).map((p) => [p.id, p]));
      let sum = total;
      for (const f of [...fc].filter((x) => x.per_day > 0).sort((a, b) => b.per_day - a.per_day)) {
        if (sum >= min) break;
        const p = byId.get(f.product_id);
        complement.push({ produit: f.name, lots: 1, cout: e(p.pack_price_cents), ventes_par_jour: f.per_day });
        sum += p.pack_price_cents / 100;
      }
    }
    const shopping = [...lines.map((l) => `- ${l.lots} × ${l.produit}${l.par_lot > 1 ? ` (lot de ${l.par_lot})` : ''}`),
      ...complement.map((c) => `- ${c.lots} × ${c.produit} (pour atteindre le minimum)`)].join('\n');
    return json({
      reglages: { delai_jours: s.leadDays, couverture_jours: s.horizonDays, rythme_calcule_sur_jours: s.windowDays },
      a_commander: lines, total_ht: Math.round(total * 100) / 100,
      mode, minimum: min || null, minimum_atteint: !min || total >= min, il_manque: min && total < min ? Math.round((min - total) * 100) / 100 : 0,
      complement_suggere: complement,
      liste_de_courses: shopping || 'Rien à commander.',
    }, lines.length ? `${lines.length} produit(s) à racheter, ${total.toFixed(2).replace('.', ',')} € HT.` : 'Rien à racheter pour la période choisie.');
  });

  server.registerTool('machines', {
    title: 'Machines',
    description: 'Toutes les machines : état, emplacement, remplissage, dernier remplissage, soucis en cours, fond de caisse du monnayeur, prix d\'achat.',
    inputSchema: {},
    annotations: RO,
  }, async () => {
    const rows = db.prepare(`SELECT m.*,
        (SELECT COALESCE(SUM(quantity), 0) FROM slots s WHERE s.machine_id = m.id) AS units,
        (SELECT COALESCE(SUM(capacity), 0) FROM slots s WHERE s.machine_id = m.id) AS capacity,
        (SELECT MAX(date) FROM refills r WHERE r.machine_id = m.id) AS last_refill,
        (SELECT COUNT(*) FROM machine_events e WHERE e.machine_id = m.id AND e.status = 'ouvert') AS open_issues
      FROM machines m ORDER BY m.name`).all();
    return json(rows.map((m) => ({
      id: m.id, machine: m.name, type: m.type, etat: m.status, emplacement: m.location,
      remplissage: m.capacity ? `${m.units}/${m.capacity} (${Math.round((m.units / m.capacity) * 100)} %)` : null,
      dernier_remplissage: m.last_refill, soucis_en_cours: m.open_issues,
      fond_de_caisse: e(cashFloat(db, m.id).balance), prix_achat: e(m.purchase_price_cents), lecteur_cb: Boolean(m.card_reader),
    })));
  });

  server.registerTool('machine_detail', {
    title: 'Détail d\'une machine',
    description: 'Une machine : emplacements (produit, quantité, capacité), derniers remplissages (qui, ventes, argent relevé), carnet (pannes, réparations), fond de caisse.',
    inputSchema: { machine: z.string().min(1).max(120).describe('Nom (ou morceau du nom) ou numéro de la machine') },
    annotations: RO,
  }, async ({ machine }) => {
    const m = findMachine(db, machine);
    if (!m) return { content: [{ type: 'text', text: `Aucune machine ne correspond à « ${machine} ».` }], isError: true };
    const slots = db.prepare(`SELECT s.code, s.quantity, s.capacity, p.name AS produit FROM slots s LEFT JOIN products p ON p.id = s.product_id
      WHERE s.machine_id = ? ORDER BY s.position, s.code`).all(m.id);
    const refills = db.prepare(`SELECT r.date, r.done_by, r.cash_cents, r.card_cents, r.note,
        (SELECT COALESCE(SUM(sold), 0) FROM refill_lines l WHERE l.refill_id = r.id) AS sold,
        (SELECT COALESCE(SUM(sold * unit_price_cents), 0) FROM refill_lines l WHERE l.refill_id = r.id) AS revenue
      FROM refills r WHERE r.machine_id = ? ORDER BY r.date DESC, r.id DESC LIMIT 10`).all(m.id);
    const events = db.prepare('SELECT date, type, title, details, status, resolved_at, cost_cents, done_by FROM machine_events WHERE machine_id = ? ORDER BY date DESC LIMIT 20').all(m.id);
    return json({
      machine: m.name, type: m.type, etat: m.status, emplacement: m.location, notes: m.notes,
      emplacements: slots.map((s) => ({ code: s.code, produit: s.produit || 'vide', dedans: s.quantity, capacite: s.capacity })),
      remplissages: refills.map((r) => ({ date: r.date, qui: parseDoneBy(r.done_by), ventes: r.sold, chiffre_affaires: e(r.revenue),
        argent_releve: r.cash_cents !== null || r.card_cents !== null ? e((r.cash_cents || 0) + (r.card_cents || 0)) : null, note: r.note })),
      carnet: events.map((ev) => ({ date: ev.date, type: ev.type, titre: ev.title, details: ev.details, etat: ev.status, regle_le: ev.resolved_at, cout: e(ev.cost_cents), qui: parseDoneBy(ev.done_by) })),
      fond_de_caisse: e(cashFloat(db, m.id).balance),
    });
  });

  server.registerTool('tarifs', {
    title: 'Tarifs et marges',
    description: 'Pour chaque produit actif : prix de vente, prix d\'achat unitaire, marge brute, et bénéfice net par vente (après commission école, URSSAF et frais CB).',
    inputSchema: { categorie: z.enum(['boisson', 'snack', 'cafe', 'autre']).optional() },
    annotations: RO,
  }, async ({ categorie }) => {
    const s = getSettings(db);
    const list = stockLevels(db).filter((p) => p.active && (!categorie || p.category === categorie)).map((p) => {
      const net = p.sale_price_cents - p.unit_cost_cents - p.sale_price_cents * (s.commissionRate + s.cotisationRate) - s.cardFeeCentsPerSale;
      return { produit: p.name, prix_vente: e(p.sale_price_cents), achat: e(p.unit_cost_cents), marge_brute: e(p.sale_price_cents - p.unit_cost_cents), net_par_vente: e(net) };
    });
    return json(list.sort((a, b) => b.net_par_vente - a.net_par_vente));
  });

  server.registerTool('dates_limites', {
    title: 'Dates limites',
    description: 'Lots encore en stock qui ont une date limite, du plus urgent au moins urgent (reste estimé en « premier acheté, premier vendu »).',
    inputSchema: { jours: z.number().int().min(1).max(3650).default(60).describe('Afficher ce qui périme dans ce nombre de jours') },
    annotations: RO,
  }, async ({ jours }) => json(expiringLots(db, jours).map((l) => ({ produit: l.name, a_ecouler: l.remaining, date_limite: l.expiry_date, jours_restants: l.days, achete_le: l.purchase_date }))));

  server.registerTool('compta', {
    title: 'Comptabilité',
    description: 'Livre des recettes et registre des achats : totaux, solde, chiffre d\'affaires encaissé, URSSAF à prévoir, dernières opérations, commission de l\'école mois par mois, et comptes entre associés (qui a avancé quoi, qui doit combien à qui).',
    inputSchema: { annee: z.number().int().min(2020).max(2100).optional().describe('Année civile (par défaut : tout)') },
    annotations: RO,
  }, async ({ annee }) => {
    const [from, to] = annee ? [`${annee}-01-01`, `${annee}-12-31`] : ['0000-01-01', '9999-12-31'];
    const rows = ledger(db, from, to);
    const tot = rows.reduce((t, r) => { t[r.direction] += r.amount_cents; return t; }, { recette: 0, depense: 0 });
    const ventes = rows.filter((r) => r.direction === 'recette' && r.category === 'ventes').reduce((t, r) => t + r.amount_cents, 0);
    const p = partnerBalances(db);
    return json({
      periode: annee || 'tout', recettes: e(tot.recette), depenses: e(tot.depense), solde: e(tot.recette - tot.depense),
      ventes_encaissees: e(ventes), urssaf_a_prevoir: e(ventes * getSettings(db).cotisationRate),
      dernieres_operations: rows.slice(-25).reverse().map((r) => ({ date: r.date, sens: r.direction, categorie: r.category, libelle: r.label, montant: e(r.amount_cents), qui: r.done_by, paye_par: r.paid_by || null })),
      commission_ecole: commissionByMonth(db).map((c) => ({ mois: c.month, due: e(c.due), versee: e(c.paid), reste: e(c.rest), en_retard: c.late })),
      entre_associes: {
        part_de_chacun: e(p.share),
        associes: p.balances.map((b) => ({ associe: b.person, a_mis: e(b.put), apports: e(b.apports), avances: e(b.avances), solde: e(b.balance) })),
        pour_etre_quittes: p.settle.map((s) => `${s.from} doit ${fmt(s.amount_cents)} à ${s.to}`),
      },
    });
  });

  server.registerTool('simulation', {
    title: 'Simulation',
    description: 'Résultat du scénario de référence (avant d\'investir) : bénéfice par associé et par mois, gain sur la durée du contrat, mois où l\'apport est récupéré, ventes par jour nécessaires. On peut tester un niveau de ventes différent.',
    inputSchema: {
      niveau_ventes: z.number().min(0.1).max(5).default(1).describe('Multiplie toutes les ventes : 1 = hypothèses actuelles, 0,5 = moitié'),
      mode: z.enum(['achat', 'location']).default('achat'),
    },
    annotations: RO,
  }, async ({ niveau_ventes, mode }) => {
    const ref = db.prepare('SELECT * FROM scenarios ORDER BY is_reference DESC, updated_at DESC LIMIT 1').get();
    if (!ref) return { content: [{ type: 'text', text: 'Aucun scénario.' }], isError: true };
    const r = simulate(JSON.parse(ref.data), mode, niveau_ventes);
    return json({
      scenario: ref.name, mode, niveau_ventes,
      ventes_par_an: Math.round(r.year1.ventes), chiffre_affaires_an1: Math.round(r.year1.ca), resultat_an1: Math.round(r.resultatAn),
      par_associe_par_mois: Math.round(r.parAssocie.parMois), gain_total_contrat_avec_revente: Math.round(r.gainAvecRevente),
      apport_recupere_au_mois: r.moisRentable, ventes_par_jour_prevues: Math.round(r.ventesJourTotal * 10) / 10,
      ventes_par_jour_pour_tout_rembourser: r.seuilInvest ? Math.round(r.seuilInvest * 10) / 10 : null,
      investissement: Math.round(r.investissement.total), emprunt: Math.round(r.financement.emprunt), mensualite: Math.round(r.financement.mensualite * 100) / 100,
    });
  });

  server.registerTool('catalogue_machines', {
    title: 'Machines à acheter',
    description: 'Machines reconditionnées proposées par AS Loisirs (prix HT, options lecteur CB +500 €, monnayeur +300 €, billets +300 €) et KDA Restore (sur devis).',
    inputSchema: { type: z.enum(['snack', 'cafe']).optional().describe('snack = snacks et boissons') },
    annotations: RO,
  }, async ({ type }) => json(MACHINE_CATALOG.filter((m) => !type || (type === 'cafe' ? m.type === 'cafe' : m.type !== 'cafe')).map((m) => ({
    modele: catalogLabel(m), vendeur: m.supplier, type: m.type, prix_ht: m.price, options: MACHINE_OPTIONS[m.supplier] || null,
    selections: m.selections, capacite: m.capacity, dimensions: m.dimensions, lien: m.url,
  }))));

  server.registerTool('activite', {
    title: 'Qui a fait quoi',
    description: 'Derniers remplissages, achats et interventions sur les machines, avec qui les a faits.',
    inputSchema: { nombre: z.number().int().min(1).max(50).default(15) },
    annotations: RO,
  }, async ({ nombre }) => {
    const items = [
      ...db.prepare(`SELECT 'remplissage' AS quoi, r.date, r.created_at, r.done_by, m.name AS detail FROM refills r JOIN machines m ON m.id = r.machine_id ORDER BY r.created_at DESC LIMIT ?`).all(nombre),
      ...db.prepare(`SELECT 'achat' AS quoi, date, created_at, done_by, COALESCE(supplier, 'achat') AS detail FROM purchases ORDER BY created_at DESC LIMIT ?`).all(nombre),
      ...db.prepare(`SELECT e.type AS quoi, e.date, e.created_at, e.done_by, m.name || ' : ' || e.title AS detail FROM machine_events e JOIN machines m ON m.id = e.machine_id ORDER BY e.created_at DESC LIMIT ?`).all(nombre),
      ...db.prepare(`SELECT 'pris pour soi' AS quoi, m.date, m.created_at, json_array(m.taken_by) AS done_by, (-m.qty) || ' × ' || p.name AS detail FROM stock_moves m JOIN products p ON p.id = m.product_id WHERE m.reason = 'perso' ORDER BY m.created_at DESC LIMIT ?`).all(nombre),
    ].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, nombre);
    return json(items.map((i) => ({ date: i.date, quoi: i.quoi, qui: parseDoneBy(i.done_by), detail: i.detail })));
  });

  server.registerTool('signaler_souci', {
    title: 'Signaler un souci sur une machine',
    description: `Ajoute une panne au carnet de la machine, au nom de ${person}, et prévient le salon Discord. À utiliser seulement quand l'utilisateur le demande.`,
    inputSchema: {
      machine: z.string().min(1).max(120).describe('Nom (ou morceau du nom) ou numéro de la machine'),
      titre: z.string().trim().min(3).max(160).describe('Le souci en bref'),
      details: z.string().trim().max(2000).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async ({ machine, titre, details }) => {
    const m = findMachine(db, machine);
    if (!m) return { content: [{ type: 'text', text: `Aucune machine ne correspond à « ${machine} ».` }], isError: true };
    db.prepare(`INSERT INTO machine_events (machine_id, date, type, title, details, cost_cents, status, done_by, created_at)
      VALUES (?, ?, 'panne', ?, ?, 0, 'ouvert', ?, ?)`).run(m.id, today(), titre, details || null, JSON.stringify([person]), new Date().toISOString());
    notifyIssue(db, { machine: m.name, title: titre, by: [person] });
    return { content: [{ type: 'text', text: `Souci noté sur « ${m.name} » au nom de ${person} : ${titre}` }] };
  });

  return server;
}

/** Route /mcp/<jeton> : un serveur MCP sans session, recréé à chaque requête. */
export function wellKnownRouter() {
  const router = Router();
  const meta = (_req, res) => (oauthEnabled() ? res.json(protectedResourceMetadata()) : res.status(404).json({ error: 'Non configuré' }));
  router.get('/oauth-protected-resource', meta);
  router.get('/oauth-protected-resource/mcp', meta);
  return router;
}

export function mcpRouter(db) {
  const router = Router();
  router.use(rateLimit({
    windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => req.headers['cf-connecting-ip'] || req.path.split('/')[1]?.slice(0, 12) || req.socket.remoteAddress || 'inconnu',
    validate: { xForwardedForHeader: false, trustProxy: false, ip: false },
    message: { error: 'Trop de requêtes' },
  }));

  const serve = async (req, res, person) => {
    const server = buildServer(db, person);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[mcp]', err.message);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Erreur interne' }, id: null });
    }
  };

  /* /mcp : connexion par Authentik (Claude ouvre la page de connexion Zenix) */
  const challenge = (res, status, error) => {
    res.set('WWW-Authenticate', `Bearer resource_metadata="${new URL('/.well-known/oauth-protected-resource/mcp', resourceUrl()).href}"${error ? `, error="${error}"` : ''}`);
    return res.status(status).json({ error: error || 'Connexion requise' });
  };
  router.post('/', async (req, res) => {
    if (!oauthEnabled()) return res.status(404).json({ error: 'Connexion Authentik non configurée : utilise un lien personnel' });
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return challenge(res, 401);
    let person;
    try {
      person = await personFromBearer(db, auth.slice(7).trim());
    } catch (err) {
      if (err.status === 403) return challenge(res, 403, 'insufficient_scope');
      return challenge(res, 401, 'invalid_token');
    }
    return serve(req, res, person);
  });
  router.all('/', (_req, res) => res.status(405).set('Allow', 'POST').json({ error: 'Méthode non autorisée' }));

  /* /mcp/<jeton> : lien personnel (secours, ou clients sans connexion OAuth) */
  router.post('/:token', async (req, res) => {
    const person = personForToken(db, req.params.token);
    if (!person) return res.status(404).json({ error: 'Lien inconnu ou révoqué' });
    return serve(req, res, person);
  });

  // Sans session : ni flux GET ni fermeture de session
  router.all('/:token', (_req, res) => res.status(405).set('Allow', 'POST').json({ error: 'Méthode non autorisée' }));
  return router;
}
