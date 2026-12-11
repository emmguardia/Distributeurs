/**
 * Machines proposées par les revendeurs (relevé du 11 déc. 2026).
 * AS Loisirs : prix HT affichés, options en plus (lecteur CB +500 €, monnayeur +300 €, lecteur de billets +300 € HT).
 * KDA Restore (Fontaine, 38) : pas de prix affiché, devis sur le configurateur.
 * trays × perTray = grille d'emplacements proposée à la création (snacks et boissons).
 */
export const MACHINE_OPTIONS = {
  'AS Loisirs': { cb: 500, monnayeur: 300, billets: 300 },
};

const ASL = 'https://www.asloisirs.fr/machine.php?cat=reconditionne&id=';
const KDA = 'https://kda-restore.fr/configurateur-de-devis/';

export const MACHINE_CATALOG = [
  // ── AS Loisirs (reconditionné, prix HT) ──
  { id: 'asl-necta-snakky', supplier: 'AS Loisirs', brand: 'Necta', model: 'Snakky', type: 'mixte', price: 2000, selections: 36, trays: 6, perTray: 6, capacity: '216 à 270 produits, jusqu\'à 33 références', dimensions: 'H170 × L70 × P85,5 cm', image: 'asl-necta-snakky.webp', url: `${ASL}29` },
  { id: 'asl-necta-snakky-ry', supplier: 'AS Loisirs', brand: 'Necta', model: 'Snakky RY', type: 'mixte', price: 2200, selections: 36, trays: 6, perTray: 6, capacity: '33 à 36 sélections, 270 à 324 produits', dimensions: 'H170 × L70 × P85,5 cm', image: 'asl-necta-snakky-ry.webp', url: `${ASL}1` },
  { id: 'asl-necta-snakky-max', supplier: 'AS Loisirs', brand: 'Necta', model: 'Snakky Max', type: 'mixte', price: 2400, selections: 42, trays: 7, perTray: 6, capacity: '38 à 42 sélections, 310 à 358 produits', dimensions: 'H183 × L73,5 × P85,5 cm', image: 'asl-necta-snakky-max.webp', url: `${ASL}30` },
  { id: 'asl-necta-melodia', supplier: 'AS Loisirs', brand: 'Necta', model: 'Melodia', type: 'mixte', price: 2500, selections: 32, trays: 6, perTray: 6, capacity: null, dimensions: null, image: 'asl-necta-melodia.webp', url: `${ASL}56` },
  { id: 'asl-necta-samba', supplier: 'AS Loisirs', brand: 'Necta', model: 'Samba', type: 'snack', price: 2600, selections: 48, trays: 8, perTray: 6, capacity: 'jusqu\'à 382 produits, 44 à 48 sélections', dimensions: 'H183 × L89 × P80 cm', image: 'asl-necta-samba.webp', url: `${ASL}31` },
  { id: 'asl-necta-kikko', supplier: 'AS Loisirs', brand: 'Necta', model: 'Kikko', type: 'cafe', price: 1700, selections: 10, capacity: '530 gobelets, 3,2 kg de grains, 10 boissons', dimensions: 'H170 × L54 × P69 cm', image: 'asl-necta-kikko.webp', url: `${ASL}32` },
  { id: 'asl-necta-kikko-max', supplier: 'AS Loisirs', brand: 'Necta', model: 'Kikko Max', type: 'cafe', price: 1900, selections: 10, capacity: '570 gobelets, 4 kg de grains, 10 recettes', dimensions: 'H183 × L54 × P65 cm', image: 'asl-necta-kikko-max.webp', url: `${ASL}33` },
  { id: 'asl-necta-astro', supplier: 'AS Loisirs', brand: 'Necta', model: 'Astro', type: 'cafe', price: 2000, selections: 10, capacity: '650 gobelets, 4,2 kg de grains, 80 à 150 boissons par jour', dimensions: 'H183 × L65 × P74,2 cm', image: 'asl-necta-astro.webp', url: `${ASL}34` },
  { id: 'asl-necta-concerto', supplier: 'AS Loisirs', brand: 'Necta', model: 'Concerto', type: 'cafe', price: 2500, selections: 20, capacity: '500 gobelets, jusqu\'à 450 boissons', dimensions: 'H170 × L60 × P74 cm', image: 'asl-necta-concerto.webp', url: `${ASL}35` },
  { id: 'asl-necta-opera', supplier: 'AS Loisirs', brand: 'Necta', model: 'Opera', type: 'cafe', price: 2800, selections: 20, capacity: '620 gobelets, 3,2 kg de grains, écran tactile', dimensions: 'H183 × L60 × P74 cm', image: 'asl-necta-opera.webp', url: `${ASL}36` },

  // ── KDA Restore (reconditionné, sur devis) ──
  { id: 'kda-necta-snakky', supplier: 'KDA Restore', brand: 'Necta', model: 'Snakky', type: 'mixte', price: null, selections: 36, trays: 6, perTray: 6, capacity: '36 sélections, 6 plateaux (snacks, frais, canettes)', dimensions: 'H170 × L70 × P85,3 cm', image: 'asl-necta-snakky.webp', url: KDA },
  { id: 'kda-necta-snakky-max', supplier: 'KDA Restore', brand: 'Necta', model: 'Snakky Max', type: 'mixte', price: null, selections: 38, trays: 7, perTray: 6, capacity: '38 sélections, 7 plateaux', dimensions: 'H183 × L73,5 × P88,5 cm', image: 'asl-necta-snakky-max.webp', url: KDA },
  { id: 'kda-necta-snakky-sl', supplier: 'KDA Restore', brand: 'Necta', model: 'Snakky SL', type: 'mixte', price: null, selections: 38, trays: 7, perTray: 6, capacity: '38 sélections, 7 plateaux ; ne marche qu\'avec une Kikko (esclave)', dimensions: 'H183 × L74 × P85,5 cm', image: null, url: KDA },
  { id: 'kda-necta-sfera', supplier: 'KDA Restore', brand: 'Necta', model: 'Sfera', type: 'mixte', price: null, selections: 32, trays: 6, perTray: 6, capacity: '32 sélections, 6 plateaux', dimensions: 'H183 × L88 × P89 cm', image: null, url: KDA },
  { id: 'kda-necta-melodia', supplier: 'KDA Restore', brand: 'Necta', model: 'Melodia', type: 'mixte', price: null, selections: 32, trays: 6, perTray: 6, capacity: '32 sélections, 6 plateaux', dimensions: 'H170 × L71,7 × P87,4 cm', image: 'asl-necta-melodia.webp', url: KDA },
  { id: 'kda-necta-kikko', supplier: 'KDA Restore', brand: 'Necta', model: 'Kikko', type: 'cafe', price: null, selections: 18, capacity: '500 gobelets, 18 sélections, 6 bacs', dimensions: 'H170 × L54 × P69 cm', image: 'asl-necta-kikko.webp', url: KDA },
  { id: 'kda-necta-kikko-max', supplier: 'KDA Restore', brand: 'Necta', model: 'Kikko Max', type: 'cafe', price: null, selections: 16, capacity: '620 gobelets, 16 sélections, 6 bacs', dimensions: 'H183 × L54 × P65 cm', image: 'asl-necta-kikko-max.webp', url: KDA },
  { id: 'kda-necta-astro', supplier: 'KDA Restore', brand: 'Necta', model: 'Astro', type: 'cafe', price: null, selections: 18, capacity: '650 gobelets, 18 sélections, 8 bacs', dimensions: 'H183 × L65 × P74,2 cm', image: 'asl-necta-astro.webp', url: KDA },
  { id: 'kda-necta-concerto', supplier: 'KDA Restore', brand: 'Necta', model: 'Concerto', type: 'cafe', price: null, selections: 18, capacity: '500 gobelets, 18 sélections, 8 bacs', dimensions: 'H170 × L60 × P74 cm', image: 'asl-necta-concerto.webp', url: KDA },
  { id: 'kda-necta-opera', supplier: 'KDA Restore', brand: 'Necta', model: 'Opera', type: 'cafe', price: null, selections: 18, capacity: '620 gobelets, 18 sélections, 9 bacs', dimensions: 'H183 × L60 × P74 cm', image: 'asl-necta-opera.webp', url: KDA },
];

export const catalogLabel = (m) => `${m.brand} ${m.model}`;
export const findModel = (id) => MACHINE_CATALOG.find((m) => m.id === id) || null;
