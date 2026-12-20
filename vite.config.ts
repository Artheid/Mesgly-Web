import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function mesglyBrainProxyPlugin() {
  const attachProxy = (middlewares: { use: (route: string, handler: (req: any, res: any) => void) => void }) => {
    middlewares.use('/_brain', async (req: any, res: any) => {
      try {
        const cfg = fs.readFileSync(path.resolve(import.meta.dirname, 'js/config.js'), 'utf8');
        const match = cfg.match(/const\s+API_BASE\s*=\s*['"]([^'"]+)['"]/);
        const targetBase = match?.[1];
        if (!targetBase) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Brain API base not configured' }));
          return;
        }
        const reqPath = req.url && req.url.startsWith('/') ? req.url : `/${req.url || ''}`;
        const targetUrl = `${targetBase}${reqPath}`;
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const bodyBuf = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
        const headers: Record<string, string> = {};
        if (req.headers['content-type']) {
          headers['content-type'] = String(req.headers['content-type']);
        }
        if (req.headers.authorization) {
          headers.authorization = String(req.headers.authorization);
        }
        const method = String(req.method || 'GET').toUpperCase();
        const upstream = await fetch(targetUrl, {
          method,
          headers,
          body: method !== 'GET' && method !== 'HEAD' ? bodyBuf : undefined,
        });
        res.statusCode = upstream.status;
        const ct = upstream.headers.get('content-type');
        if (ct) res.setHeader('Content-Type', ct);
        res.setHeader('Cache-Control', 'no-store');
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.end(buf);
      } catch (err: any) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err?.message || 'Brain proxy error' }));
      }
    });
  };

  return {
    name: 'mesgly-brain-proxy',
    configureServer(server: any) {
      attachProxy(server.middlewares);
    },
    configurePreviewServer(server: any) {
      attachProxy(server.middlewares);
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      mesglyBrainProxyPlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const fbConfigSrc = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
          if (fs.existsSync(distDir) && fs.existsSync(fbConfigSrc)) {
            fs.copyFileSync(fbConfigSrc, path.resolve(distDir, 'firebase-applet-config.json'));
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
