import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import dotenv from 'dotenv';
import apiRouter from './routes/api.js';
import { setupSocketServer } from './socket.js';
import { checkDbHealth, dbConfigured } from './db.js';
import { runMigrations } from './migrate.js';
import { runSeed } from './seed.js';
import { rehydrateActiveAuctions } from './auctionEngine.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '6mb' }));

app.use('/api', apiRouter);

// Serve built frontend in production
const distPath = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const server = http.createServer(app);
setupSocketServer(server, CLIENT_ORIGIN);

async function bootstrap() {
  if (dbConfigured) {
    const health = await checkDbHealth();
    if (health.ok) {
      try {
        await runMigrations({ closePool: false });
        await runSeed({ closePool: false });
        await rehydrateActiveAuctions();
      } catch (err) {
        console.warn('[server] Auto-migrate/seed warning:', err.message);
      }
    } else {
      console.warn(`[server] PostgreSQL unreachable (${health.error}). Update DATABASE_URL in .env and restart.`);
    }
  } else {
    console.warn('[server] DATABASE_URL not configured yet. Copy .env.example to .env and set your local PostgreSQL password.');
  }

  server.listen(PORT, () => {
    console.log(`[server] RCG Arena API + Socket.io running at http://localhost:${PORT}`);
  });
}

bootstrap();
