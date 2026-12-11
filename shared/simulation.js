/**
 * Moteur de simulation : calcule tout à partir d'un scénario { params, machines, products }.
 * Fonctions pures, partagées entre le front (calcul instantané) et les tests.
 */

const MOIS = ['Sept', 'Oct', 'Nov', 'Déc', 'Janv', 'Févr', 'Mars', 'Avr', 'Mai', 'Juin', 'Juil', 'Août'];

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function unitCost(p) {
  return num(p.prixLot) / Math.max(1, num(p.unitesLot, 1));
}

/** Prix de vente et coût moyens d'une machine, pondérés par la popularité des produits actifs. */
export function machineMix(machine, products) {
  const list = products.filter((p) => p.machineId === machine.id && p.actif);
  const totalWeight = list.reduce((s, p) => s + Math.max(0, num(p.poids, 1)), 0);
  if (!list.length || totalWeight <= 0) {
    return { nbProduits: list.length, prixMoyen: 0, coutMoyen: 0, margeMoyenne: 0, produits: [] };
  }
  let prix = 0;
  let cout = 0;
  const produits = list.map((p) => {
    const part = Math.max(0, num(p.poids, 1)) / totalWeight;
    const c = unitCost(p);
    prix += part * num(p.prixVente);
    cout += part * c;
    return { ...p, part, coutUnitaire: c, margeUnitaire: num(p.prixVente) - c };
  });
  return { nbProduits: list.length, prixMoyen: prix, coutMoyen: cout, margeMoyenne: prix - cout, produits };
}

/** Mensualité d'un prêt amortissable. */
export function mensualite(capital, tauxAnnuel, mois) {
  if (capital <= 0 || mois <= 0) return 0;
  const r = tauxAnnuel / 12;
  if (r === 0) return capital / mois;
  return (capital * r) / (1 - (1 + r) ** -mois);
}

/** Résultat annuel d'une machine (année 1, sans croissance). */
export function machineAnnual(machine, products, params, salesFactor = 1) {
  const mix = machineMix(machine, products);
  const ventes = num(machine.ventesParJour) * salesFactor * num(params.joursParMois) * num(params.moisParAn);
  const ca = ventes * mix.prixMoyen;
  const achats = ventes * mix.coutMoyen;
  const commission = ca * num(params.commissionEcole);
  const fraisCB = ventes * num(params.fraisCBParVente);
  const cotisations = ca * num(params.tauxCotisations);
  const pertes = ca * num(params.pertesTaux);
  const margeVariable = ca - achats - commission - fraisCB - cotisations - pertes;
  return { id: machine.id, name: machine.name, mix, ventes, ca, achats, commission, fraisCB, cotisations, pertes, margeVariable };
}

function fixedCosts(params, nbMachines) {
  return {
    abonnements: num(params.abonnementLecteurMois) * 12 * nbMachines,
    assurance: num(params.assuranceAn),
    entretien: num(params.entretienAn),
    electricite: num(params.electriciteAn),
    autres: num(params.autresFraisAn),
  };
}

const sum = (o) => Object.values(o).reduce((s, v) => s + v, 0);

/**
 * Simulation complète pour un mode de financement ("achat" ou "location").
 * salesFactor multiplie toutes les ventes (analyse de sensibilité).
 */
export function simulate(scenario, mode = 'achat', salesFactor = 1) {
  const { params, machines, products } = scenario;
  const annees = Math.max(1, Math.round(num(params.anneesContrat, 1)));
  const moisVente = Math.min(12, Math.max(0, Math.round(num(params.moisParAn))));
  const parMachine = machines.map((m) => machineAnnual(m, products, params, salesFactor));

  const year1 = parMachine.reduce((acc, m) => {
    for (const k of ['ventes', 'ca', 'achats', 'commission', 'fraisCB', 'cotisations', 'pertes', 'margeVariable']) acc[k] += m[k];
    return acc;
  }, { ventes: 0, ca: 0, achats: 0, commission: 0, fraisCB: 0, cotisations: 0, pertes: 0, margeVariable: 0 });

  const fixes = fixedCosts(params, machines.length);
  const loyersAn = mode === 'location' ? machines.reduce((s, m) => s + num(m.loyerMois) * 12, 0) : 0;
  const fixesAn = sum(fixes) + loyersAn;

  // Investissement de départ (achat uniquement)
  const prixMachines = machines.reduce((s, m) => s + num(m.prixAchat), 0);
  const lecteurs = machines.filter((m) => m.lecteurAAcheter).length * num(params.prixLecteur);
  const investissement = mode === 'achat' ? prixMachines + lecteurs + num(params.transport) : 0;
  const apportUtilise = Math.min(num(params.apport), investissement);
  const emprunt = Math.max(0, investissement - apportUtilise);
  const dureePret = Math.max(1, Math.round(num(params.dureePretMois, 1)));
  const mens = mensualite(emprunt, num(params.tauxPret), dureePret);
  const interets = Math.max(0, mens * dureePret - emprunt);
  const revente = mode === 'achat' ? prixMachines * num(params.valeurRevente) : 0;

  // Trésorerie mois par mois, du point de vue des associés (départ : -apport)
  const mois = [];
  let cumul = -apportUtilise;
  let moisRentable = null;
  for (let i = 0; i < annees * 12; i++) {
    const annee = Math.floor(i / 12);
    const croissance = (1 + num(params.croissanceVentesAn)) ** annee;
    const enCours = i % 12 < moisVente;
    const f = enCours && moisVente > 0 ? croissance / moisVente : 0;
    const ca = year1.ca * f;
    const margeVariable = year1.margeVariable * f;
    const fixesMois = fixesAn / 12;
    const pret = i < dureePret ? mens : 0;
    const net = margeVariable - fixesMois - pret;
    cumul += net;
    if (moisRentable === null && cumul >= 0) moisRentable = i + 1;
    mois.push({
      index: i + 1,
      label: `${MOIS[i % 12]} A${annee + 1}`,
      moisNom: MOIS[i % 12],
      annee: annee + 1,
      ca, margeVariable, fixes: fixesMois, pret, net, cumul,
    });
  }

  const totalNet = mois.reduce((s, m) => s + m.net, 0);
  const gainFinal = cumul + apportUtilise; // ce qui revient aux associés en plus de leur apport
  const resultatAn = year1.margeVariable - fixesAn; // avant remboursement du prêt
  const associes = Math.max(1, Math.round(num(params.associes, 1)));
  const contribution = year1.ventes > 0 ? year1.margeVariable / year1.ventes : 0;
  const joursVente = num(params.joursParMois) * moisVente;
  const ventesJourTotal = machines.reduce((s, m) => s + num(m.ventesParJour) * salesFactor, 0);

  // Ventes/jour (toutes machines) pour couvrir les frais fixes, puis pour tout rembourser sur le contrat
  const seuilFixes = contribution > 0 && joursVente > 0 ? fixesAn / contribution / joursVente : null;
  const seuilInvest = contribution > 0 && joursVente > 0
    ? (fixesAn + (investissement + interets - revente) / annees) / contribution / joursVente
    : null;

  return {
    mode,
    parMachine,
    year1,
    fixes: { ...fixes, loyers: loyersAn },
    fixesAn,
    resultatAn,
    investissement: { prixMachines, lecteurs, transport: mode === 'achat' ? num(params.transport) : 0, total: investissement },
    financement: { apport: apportUtilise, emprunt, mensualite: mens, interets, dureePret },
    revente,
    mois,
    moisRentable,
    totalNet,
    gainFinal,
    gainAvecRevente: gainFinal + revente,
    parAssocie: {
      parAn: resultatAn / associes,
      parMois: resultatAn / associes / 12,
      surContrat: (gainFinal + revente) / associes,
    },
    contribution,
    ventesJourTotal,
    seuilFixes,
    seuilInvest,
  };
}

/** Gain total sur le contrat (avec revente) selon le niveau de ventes. */
export function sensitivity(scenario, mode = 'achat', factors = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]) {
  return factors.map((f) => {
    const r = simulate(scenario, mode, f);
    return {
      facteur: f,
      ventesJour: Math.round(r.ventesJourTotal * 10) / 10,
      gain: r.gainAvecRevente,
      resultatAn: r.resultatAn,
    };
  });
}

/** Évolution du gain quand un seul paramètre varie (pour les curseurs « et si »). */
export function sweepParam(scenario, key, values, mode = 'achat') {
  return values.map((v) => {
    const s = { ...scenario, params: { ...scenario.params, [key]: v } };
    return { value: v, gain: simulate(s, mode).gainAvecRevente };
  });
}
