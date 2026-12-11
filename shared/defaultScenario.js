/**
 * Scénario de départ, repris du tableau « Distributeurs » (Google Sheets, 9 déc. 2026, prix et lots Promocash),
 * complété des frais qui y manquaient (cotisations, abonnements CB, assurance, pertes, entretien).
 * Toutes les valeurs sont modifiables dans l'app.
 */
export const DEFAULT_PARAMS = {
  // Calendrier
  joursParMois: 20,
  moisParAn: 10,            // mois avec des cours (de septembre à juin)
  anneesContrat: 3,
  croissanceVentesAn: 0,    // ex. 0,05 = +5 % de ventes chaque année

  // Associés et financement
  associes: 2,
  apport: 2000,
  tauxPret: 0.03,
  dureePretMois: 24,

  // Frais proportionnels
  commissionEcole: 0.10,    // part du chiffre d'affaires reversée à l'école
  fraisCBParVente: 0.03,
  tauxCotisations: 0.124,   // micro-entreprise, vente de marchandises (12,3 % + 0,1 % formation)
  pertesTaux: 0.03,         // périmés, casse, vol, en part du chiffre d'affaires

  // Frais fixes
  abonnementLecteurMois: 15, // par machine équipée d'un lecteur CB
  assuranceAn: 150,
  entretienAn: 300,
  electriciteAn: 0,
  autresFraisAn: 0,

  // Investissement de départ
  prixLecteur: 300,
  transport: 300,
  valeurRevente: 0.3,       // part du prix des machines récupérée en les revendant à la fin
};

export const DEFAULT_MACHINES = [
  { id: 'snack',    name: 'Distributeur snacks',                   prixAchat: 1500, loyerMois: 150, ventesParJour: 10, lecteurAAcheter: true },
  { id: 'boissons', name: 'Distributeur boissons (dont Red Bull)', prixAchat: 1000, loyerMois: 150, ventesParJour: 10, lecteurAAcheter: true },
  { id: 'cafe',     name: 'Machine à café',                        prixAchat: 1000, loyerMois: 150, ventesParJour: 15, lecteurAAcheter: true },
];

// [machine, produit, actif, prix de vente, prix du lot, unités par lot, popularité, photo]
// Liste Promocash du 9 déc. 2026 : prix du lot HT écotaxe comprise (la TVA n'est pas comptée).
const P = [
  ['boissons', 'Red Bull 25 cl', true, 2.5, 24.57, 24, 2, 'red-bull'],
  ['boissons', 'Red Bull Pêche blanche 25 cl', true, 2.5, 29.61, 24, 1, 'red-bull-peche-blanche'],
  ['boissons', 'Red Bull Abricot-Fraise 25 cl', true, 2.5, 29.61, 24, 1, 'red-bull-abricot-fraise'],
  ['boissons', 'Red Bull Myrtille 25 cl', true, 2.5, 31.29, 24, 1, 'red-bull-myrtille'],
  ['boissons', 'Red Bull Pistache-Fruits des bois 25 cl', true, 2.5, 29.61, 24, 1, 'red-bull-pistache'],
  ['boissons', 'Red Bull Agrumes 25 cl', true, 2.5, 29.61, 24, 1, 'red-bull-agrumes'],
  ['boissons', 'Red Bull Mûre givrée-Vanille 25 cl', true, 2.5, 29.61, 24, 1, 'red-bull-mure-vanille'],
  ['boissons', 'Monster Mango Loco 50 cl', true, 2.5, 34.94, 24, 1, 'monster-mango-loco'],
  ['boissons', 'Coca-Cola 33 cl', true, 1.5, 15.48, 24, 2, 'coca-cola'],
  ['boissons', 'Coca-Cola Zéro 33 cl', true, 1.5, 13.46, 24, 1, 'coca-cola-zero'],
  ['boissons', 'Orangina 33 cl', true, 1.5, 13.52, 24, 1, 'orangina'],
  ['boissons', 'Lipton Ice Tea pêche 33 cl', true, 1.5, 11.54, 24, 1, 'lipton-peche'],
  ['boissons', 'Lipton Ice Tea framboise 33 cl', true, 1.5, 12.98, 24, 1, 'lipton-framboise'],
  ['boissons', 'Oasis Pomme Cassis Framboise 33 cl', true, 1.5, 13.94, 24, 1, 'oasis-pomme-cassis-framboise'],
  ['boissons', 'Oasis Tropical 33 cl', true, 1.5, 12.02, 24, 1, 'oasis-tropical'],
  ['boissons', 'Oasis Pomme Poire 33 cl', true, 1.5, 14.24, 24, 1, 'oasis-pomme-poire'],
  ['boissons', 'Schweppes agrumes 33 cl', true, 1.5, 12.08, 24, 1, 'schweppes-agrumes'],
  ['boissons', 'Cristaline 50 cl', true, 1.0, 2.05, 12, 1, 'cristaline'],
  ['boissons', 'Cristaline citronnade 50 cl', true, 1.5, 3.79, 6, 1, 'cristaline-citronnade'],
  ['boissons', 'Cristaline pêche 50 cl', true, 1.5, 3.72, 6, 1, 'cristaline-peche'],
  ['boissons', 'Cristaline fraise 50 cl', true, 1.5, 3.72, 6, 1, 'cristaline-fraise'],
  ['boissons', 'Cristaline pétillante 1,5 L', true, 1.5, 2.06, 6, 1, 'cristaline-petillante'],
  ['snack', 'Kinder Bueno 43 g', true, 2.0, 28.5, 30, 2, 'kinder-bueno'],
  ['snack', 'Kinder Bueno White 39 g', true, 2.0, 28.5, 30, 1, 'kinder-bueno-white'],
  ['snack', 'Kinder Chocolat 2 barres 42 g', true, 1.5, 24, 24, 1, 'kinder-chocolat'],
  ['snack', 'Kinder Country 47 g', true, 1.8, 24.72, 24, 1, 'kinder-country'],
  ['snack', 'Kinder Maxi', true, 1.2, 18.72, 36, 1, 'kinder-maxi'],
  ['snack', 'KitKat 41,5 g', true, 1.5, 3.96, 6, 1, 'kitkat'],
  ['snack', 'KitKat Chunky 40 g', true, 1.5, 16.8, 24, 1, 'kitkat-chunky'],
  ['snack', 'Twix 50 g', true, 1.5, 21.44, 32, 1, 'twix'],
  ['snack', "M&M's Peanut 45 g", true, 1.5, 24.84, 36, 1, 'mms-peanut'],
  ['snack', "Lay's nature 45 g", true, 1.3, 12.4, 20, 2, 'lays-nature'],
  ['snack', "Lay's barbecue 45 g", true, 1.3, 13.4, 20, 1, 'lays-barbecue'],
  ['snack', 'Pringles Original 40 g', true, 2.0, 0.95, 1, 1, 'pringles-original'],
  ['snack', 'Pringles Hot Paprika 40 g', true, 2.0, 0.85, 1, 1, 'pringles-paprika'],
  ['snack', 'Pringles Crème & Oignon 40 g', true, 2.0, 1.07, 1, 1, 'pringles-creme-oignon'],
  ['snack', 'Pringles Hot & Spicy 40 g', true, 2.0, 1.03, 1, 1, 'pringles-hot-spicy'],
  ['snack', 'Haribo Tagada 120 g', true, 2.0, 1.17, 1, 1, 'haribo-tagada'],
  ['snack', 'Haribo Schtroumpfs 120 g', true, 2.0, 1.02, 1, 1, 'haribo-schtroumpf'],
  ['snack', 'Haribo Polka 120 g', true, 2.0, 1.07, 1, 1, 'haribo-polka'],
  ['snack', 'Haribo Croco 120 g', true, 2.0, 1.04, 1, 1, 'haribo-croco'],
  ['snack', 'Haribo Dragibus 120 g', true, 2.0, 0.96, 1, 1, 'haribo-dragibus'],
  ['snack', 'Haribo Chamallows 300 g', true, 2.5, 1.74, 1, 1, 'haribo-chamallows'],
  ['snack', 'Oreo 66 g', true, 1.5, 17, 20, 1, 'oreo'],
  ['snack', 'Snickers', false, 1.5, 0.5, 1, 1, null],
  ['snack', 'Barre de céréales', false, 1.2, 0.35, 1, 1, null],
  ['snack', 'Compote à boire', false, 1.2, 0.4, 1, 1, null],
  // Café Segafredo Intermezzo 1 kg (7 g par café) ; chocolat Nestlé Cacao Mix Docello 1 kg (25 g par gobelet)
  ['cafe', 'Café / expresso', true, 1.0, 18.96, 142, 3, 'segafredo-intermezzo'],
  ['cafe', 'Chocolat chaud', true, 1.0, 8.4, 40, 1, 'nestle-cacao-mix'],
  ['cafe', 'Thé', false, 1.0, 0.15, 1, 1, null], // pas de thé soluble chez Promocash
];

export const DEFAULT_PRODUCTS = P.map(([machineId, name, actif, prixVente, prixLot, unitesLot, poids, image], i) => ({
  id: `p${i + 1}`, machineId, name, actif, prixVente, prixLot, unitesLot, poids, image: image ? `${image}.webp` : null,
}));

export function defaultScenario() {
  return {
    params: { ...DEFAULT_PARAMS },
    machines: DEFAULT_MACHINES.map((m) => ({ ...m })),
    products: DEFAULT_PRODUCTS.map((p) => ({ ...p })),
  };
}
