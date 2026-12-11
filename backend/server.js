import { env } from './config/env.js';
import { openDatabase } from './db/database.js';
import { createApp } from './app.js';
import { startNotifier } from './services/notify.js';

const db = openDatabase();
startNotifier(db);
createApp(db).listen(env.port, env.host, () => {
  console.log(`[distributeurs] http://${env.host}:${env.port} — connexion : ${env.authMode === 'oidc' ? 'Authentik' : 'locale (127.0.0.1 uniquement)'}`);
});
