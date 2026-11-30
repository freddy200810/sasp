import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { initDb } from './server/db.ts';
import { registerApiRoutes } from './server/routes.ts';
import { initDoaDb } from './doa/server/db.ts';
import { createDoaApiRouter, createDoaUploadsHandler } from './doa/server/routes.ts';

async function startServer(): Promise<void> {
  initDb();
  initDoaDb();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // Mount independent DOA portal under /doa/ (strictly separated from METRO)
  const doaDistDir = path.resolve(process.cwd(), 'doa', 'dist');
  app.get('/doa/uploads/:filename', createDoaUploadsHandler());
  app.use('/doa/api', createDoaApiRouter('/doa/uploads'));
  app.use('/doa/api', (_req, res) => {
    res.status(404).json({ error: 'Route API DOA introuvable.' });
  });
  app.use('/doa', (req, res, next) => {
    if (req.originalUrl === '/doa' || req.originalUrl.startsWith('/doa?')) {
      res.redirect(302, req.originalUrl.replace(/^\/doa/, '/doa/'));
      return;
    }
    next();
  });
  app.use('/doa', express.static(doaDistDir));
  app.get('/doa/*', (_req, res) => {
    const doaIndex = path.join(doaDistDir, 'index.html');
    if (fs.existsSync(doaIndex)) {
      res.sendFile(doaIndex);
      return;
    }
    res.status(503).send('DOA build manquant. Exécutez npm run build.');
  });

  registerApiRoutes(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      try {
        const url = req.originalUrl;
        if (url.startsWith('/api') || url.startsWith('/uploads') || url.startsWith('/doa')) {
          next();
          return;
        }
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (err) {
        next(err);
      }
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SASP METRO Portal listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
