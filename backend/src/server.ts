import http from 'http';
import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { ensureDefaultCategories, ensureInitialAdmin } from './utils/auth.js';
import { ensurePdfStorageDir } from './services/pdfService.js';
import { initSocketServer } from './services/socketService.js';

async function start() {
  await connectDatabase();
  await ensurePdfStorageDir();
  await ensureInitialAdmin();
  await ensureDefaultCategories();

  const app = createApp();
  const server = http.createServer(app);
  initSocketServer(server);

  server.listen(env.port, '0.0.0.0', () => {
    console.log(`[Server] Running on http://0.0.0.0:${env.port} (${env.nodeEnv})`);
  });
}

start().catch((err) => {
  console.error('[Startup Error]', err);
  process.exit(1);
});
