import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { getSessionUser } from '../routes/auth.js';
import { DOC_TYPES } from '../routes/documents.js';

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/* Noms d'hôte acceptés dans l'en-tête Host : l'adresse de l'app et la machine elle-même. */
const allowedHostnames = new Set([env.appUrl.hostname, ...LOOPBACK]);

/* Origines acceptées pour les écritures. localhost et 127.0.0.1 désignent la même machine. */
const allowedOrigins = new Set([env.appUrl.origin]);
if (LOOPBACK.includes(env.appUrl.hostname)) {
  for (const h of LOOPBACK) {
    const u = new URL(env.appUrl.href);
    u.hostname = h;
    allowedOrigins.add(u.origin);
  }
}

function hostnameOf(hostHeader = '') {
  if (hostHeader.startsWith('[')) return hostHeader.slice(0, hostHeader.indexOf(']') + 1);
  return hostHeader.split(':')[0].toLowerCase();
}

/**
 * Bloque le « DNS rebinding » : un site malveillant qui ferait pointer son propre nom
 * vers 127.0.0.1 pour lire l'app depuis le navigateur. Son en-tête Host serait le sien.
 */
export function requireKnownHost(req, res, next) {
  // Les sondes de Kubernetes appellent /api/health avec l'IP du pod comme hôte.
  if (req.method === 'GET' && req.path === '/api/health') return next();
  if (!allowedHostnames.has(hostnameOf(req.headers.host))) {
    return res.status(421).json({ error: 'Hôte non autorisé' });
  }
  next();
}

/*
 * Derrière Cloudflare Tunnel puis Traefik, l'adresse du visiteur est dans CF-Connecting-IP
 * (posé par Cloudflare, écrasé s'il est envoyé par le visiteur). En local, on prend l'IP de la connexion.
 */
const clientKey = (req) => (env.behindCloudflare && req.headers['cf-connecting-ip']) || req.socket.remoteAddress || 'inconnu';
const limiterBase = {
  windowMs: 15 * 60 * 1000,
  keyGenerator: clientKey,
  validate: { xForwardedForHeader: false, trustProxy: false, ip: false },
};

export function applySecurity(app) {
  app.disable('x-powered-by');
  app.use(requireKnownHost);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'", ...(env.oidc.issuer ? [new URL(env.oidc.issuer).origin] : [])],
      },
    },
    crossOriginEmbedderPolicy: false,
    // HSTS n'a de sens qu'en HTTPS ; en local (http) il gênerait les autres apps sur localhost.
    strictTransportSecurity: env.secureCookies,
  }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', rateLimit({
    ...limiterBase,
    max: 3000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de requêtes, réessaie dans quelques minutes' },
  }));
  app.use('/api/auth/login', rateLimit({
    ...limiterBase,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Trop de tentatives de connexion, réessaie dans quelques minutes' },
  }));
}

/**
 * Écritures : même origine obligatoire (protection CSRF en plus du cookie SameSite=Lax),
 * corps JSON obligatoire (un formulaire d'un autre site ne peut pas en envoyer sans CORS).
 */
export function requireSameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ error: 'Origine refusée' });
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    return res.status(403).json({ error: 'Origine refusée' });
  }
  const hasBody = Number(req.headers['content-length'] || 0) > 0 || req.headers['transfer-encoding'];
  // Envoi de document : corps brut, seulement PDF ou image (un formulaire d'un autre site ne peut pas
  // envoyer ces types sans demande préalable du navigateur, que le serveur n'accepte pas).
  const isUpload = req.method === 'POST' && req.path === '/documents' && DOC_TYPES[req.headers['content-type']];
  if (hasBody && !isUpload && !req.is('application/json')) {
    return res.status(415).json({ error: 'JSON attendu' });
  }
  next();
}

export function requireAuth(db) {
  return (req, res, next) => {
    const user = getSessionUser(db, req);
    if (!user) return res.status(401).json({ error: 'Non connecté' });
    req.user = user;
    next();
  };
}
