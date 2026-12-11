import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { errorHandler } from './lib/errors.js';
import { applySecurity, requireAuth, requireSameOrigin } from './middleware/security.js';
import { authRouter } from './routes/auth.js';
import { scenariosRouter } from './routes/scenarios.js';
import { productsRouter } from './routes/products.js';
import { machinesRouter } from './routes/machines.js';
import { refillsRouter } from './routes/refills.js';
import { stockRouter } from './routes/stock.js';
import { dashboardRouter } from './routes/dashboard.js';
import { eventsRouter } from './routes/events.js';
import { documentsRouter } from './routes/documents.js';
import { comptaRouter } from './routes/compta.js';
import { mcpTokensRouter } from './routes/mcpTokens.js';
import { mcpRouter, wellKnownRouter } from './mcp/server.js';
import { seed } from './services/seed.js';

const here = dirname(fileURLToPath(import.meta.url));

export function createApp(db) {
  seed(db);
  const app = express();
  applySecurity(app);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', requireSameOrigin);

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', authRouter(db));

  const auth = requireAuth(db);
  app.use('/api/scenarios', auth, scenariosRouter(db));
  app.use('/api/products', auth, productsRouter(db));
  app.use('/api/machines', auth, machinesRouter(db));
  app.use('/api/refills', auth, refillsRouter(db));
  app.use('/api/stock', auth, stockRouter(db));
  app.use('/api/machine-events', auth, eventsRouter(db));
  app.use('/api/documents', auth, documentsRouter(db));
  app.use('/api/compta', auth, comptaRouter(db));
  app.use('/api/mcp-tokens', auth, mcpTokensRouter(db));
  app.use('/api', auth, dashboardRouter(db));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Route introuvable' }));

  /* Connecteur Claude (MCP) : lien personnel /mcp/<jeton>, voir Réglages */
  app.use('/mcp', mcpRouter(db));
  app.use('/.well-known', wellKnownRouter());

  /* Version construite du front (npm run build), servie par le backend. */
  const dist = resolve(here, '../dist');
  if (env.serveFront && existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('/{*path}', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
