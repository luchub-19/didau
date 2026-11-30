import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const FRONTEND_DATA_DIR = path.resolve(__dirname, '../database/frontend/data');

function serveDataDir(dataDir: string) {
  const resolvedRoot = path.resolve(dataDir);
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathname = (req.url ?? '').split('?')[0];
    if (!pathname.startsWith('/data/')) {
      next();
      return;
    }

    const relPath = decodeURIComponent(pathname.slice('/data/'.length));
    const targetPath = path.resolve(resolvedRoot, relPath);
    if (
      !targetPath.startsWith(resolvedRoot + path.sep) ||
      !fs.existsSync(targetPath) ||
      !fs.statSync(targetPath).isFile()
    ) {
      next();
      return;
    }

    if (targetPath.endsWith('.geojson') || targetPath.endsWith('.json')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    fs.createReadStream(targetPath).pipe(res);
  };
}

function databaseFrontendDataPlugin(): Plugin {
  return {
    name: 'database-frontend-data',
    configureServer(server) {
      server.middlewares.use(serveDataDir(FRONTEND_DATA_DIR));
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveDataDir(FRONTEND_DATA_DIR));
    },
    writeBundle(options) {
      if (!fs.existsSync(FRONTEND_DATA_DIR)) return;
      const outDir = options.dir ?? path.resolve(__dirname, 'dist');
      const targetDir = path.join(outDir, 'data');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.cpSync(FRONTEND_DATA_DIR, targetDir, { recursive: true });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), databaseFrontendDataPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    watch: {
      usePolling: true,
    },
    proxy: {
      '/api': {
        target: process.env.VITE_BACKEND_URL || 'http://localhost:8000',
        changeOrigin: true,
      },
      '/ws': {
        target: process.env.VITE_BACKEND_URL || 'http://localhost:8000',
        ws: true,
      },
    },
  },
});
