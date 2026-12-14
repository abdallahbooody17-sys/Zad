import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApiRouter } from './server/app.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const apiRouter = createApiRouter();
  app.use('/api', apiRouter);
  app.get('/.well-known/assetlinks.json', (req, res, next) => {
    req.url = '/assetlinks';
    apiRouter(req, res, next);
  });

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr:
          process.env.DISABLE_HMR === 'true'
            ? false
            : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'sw.js' ||
            base === 'index.html' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          }
          if (base === 'sw.js') {
            res.setHeader('Service-Worker-Allowed', '/');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Zad Al-Muslim server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
