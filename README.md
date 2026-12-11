# Distributeurs

Outil du quotidien pour les distributeurs automatiques, organisé en salons :

- **Tableau de bord** : bénéfice, chiffre d'affaires, état des machines, choses à faire, qui a fait quoi, meilleures ventes.
- **Remplir** (pensé pour le téléphone) : on compte ce qui reste, on retire l'abîmé, on ajoute ; ventes déduites du comptage, argent relevé, qui a rempli.
- **Stock et achats** : produits en grandes cartes avec photo, panier pour la prochaine course Promocash (liste de courses copiable), commande conseillée, achats, inventaire, mouvements.
- **Tarifs** : un curseur par produit, du prix d'achat à 5 €, avec la marge brute et le bénéfice net (commission, URSSAF, CB).
- **Machines** : emplacements, remplissages et carnet daté (pannes, réparations, entretien, coût, qui).
- **Comptabilité** : livre des recettes et registre des achats (micro-entreprise), saisies à la main, justificatifs, export pour Excel. SumUp ou Stripe à brancher.
- **Documents** : contrats, factures, tickets, notices (PDF ou photo, 15 Mo max).
- **Réglages** : associés (pour « qui a fait »), taux, commandes, intégrations.
- **Simulation** (à part) : avant d'investir, toutes les hypothèses modifiables.

Chaque action note qui l'a faite (prénoms des associés, réglables).

## Lancer

Node 22.5 ou plus récent (base SQLite intégrée à Node, rien d'autre à installer).

```bash
npm run setup     # une fois
npm run dev       # http://localhost:5317 (front Vite + API sur 5318)
```

Version construite, servie par le backend seul sur le port 5317 :

```bash
npm start
```

Tests : `npm test`.

Les données sont dans `backend/data/distributeurs.db` (un seul fichier, à sauvegarder).

## Connexion Authentik

Sans configuration, l'app démarre en **mode local** : un seul utilisateur, sans mot de passe, et le serveur n'écoute que sur 127.0.0.1 (refus de démarrer en mode local sur une autre adresse).

Pour passer par Authentik (access.zenixweb.fr) :

1. Dans Authentik : **Applications → Providers → Create → OAuth2/OpenID Provider**
   - Client type : *Confidential*
   - Redirect URI (strict) : `http://localhost:5317/api/auth/callback`
   - Scopes : `openid`, `email`, `profile` (le scope `profile` d'Authentik envoie aussi les groupes)
   - Signing key : la clé auto-signée d'Authentik
2. **Applications → Create** : nom « Distributeurs », slug `distributeurs`, ce provider.
3. Créer le groupe **GRP Distributeurs** et y mettre les associés (ou utiliser `OIDC_ALLOWED_EMAILS`).
4. Copier `backend/.env.example` en `backend/.env`, remplir `OIDC_CLIENT_ID` et `OIDC_CLIENT_SECRET`.
5. Relancer `npm run dev` : la page de connexion propose « Se connecter avec Authentik ».

Sécurité : code d'autorisation avec PKCE, `state` et `nonce` vérifiés, ID token validé par `openid-client`, accès limité au groupe ou aux e-mails autorisés. Session dans un cookie `HttpOnly`, `SameSite=Lax` (jeton stocké haché en base). Écritures refusées si l'origine n'est pas l'app. Le secret client reste dans `backend/.env`, jamais dans le dépôt.

## Structure

```
backend/            API Express 5 (Node, SQLite via node:sqlite)
  config/env.js     configuration et choix du mode de connexion
  db/               ouverture de la base et migrations
  routes/           auth, scenarios, products, machines, refills, stock, dashboard
  services/         stock et prévisions, réglages, données de départ
  test/             tests (node --test)
shared/             moteur de simulation et scénario de départ (front + tests)
src/                front React + Vite + Tailwind, graphiques Recharts
  pages/            Tableau de bord, Simulation, Machines, Remplissage, Stock, Finances
```

## En ligne : https://distributeur.zenixweb.fr (k3s PRO, ArgoCD)

- **Déploiement** : chaque push sur `main` lance `.github/workflows/build-and-push.yml` : tests, image `ghcr.io/emmguardia/distributeurs` scannée par Trivy, digest épinglé dans `charts/distributeurs/values.yaml` (commit `[skip ci]`), puis ArgoCD (application `distributeurs`, projet `siteweb`) synchronise le namespace `distributeurs`.
- **Données** : SQLite sur un volume local, un seul exemplaire, épinglé sur ANAKIN (zone « lab »). Sauvegarde nocturne Velero ; un hook vide le journal SQLite juste avant.
- **Entrée** : tunnel Cloudflare du PRO → Traefik (websecure, CrowdSec, en-têtes de sécurité) → l'app. Seul Traefik peut joindre le pod.
- **Connexion** : application Authentik `distributeurs` (OIDC, *grant type* `authorization_code`), groupes **GRP Distributeurs** et **GRP Admins**.
- **Secrets** : `charts/distributeurs/templates/sealed-secret.yaml` (SealedSecret : client OIDC et webhook Discord), illisible sans la clé du cluster.
- **Notifications** : salon Discord 🥤-distributeurs (rôle « Distributeur »).
- Ajouter quelqu'un : groupe « GRP Distributeurs » dans Authentik, rôle « Distributeur » sur Discord.
