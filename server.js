// MorionMarket — tiny static server with no dependencies.
// Use it for a local preview, or when a host such as Google AI Studio Build,
// Render, Railway or Cloud Run runs "npm start" and expects a Node process.
// Vercel does not use this file: vercel.json serves the folder as static files.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { handleDigitalApi } = require('./digital-backend');
const { handleServicesApi } = require('./services-backend');
const { handleJobsApi } = require('./jobs-backend');
const { handleAppApi } = require('./app-backend');
const { handleChatApi } = require('./chat-backend');

const ROOT = path.resolve(__dirname);
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const PRIVATE_PATHS = new Set([
  '/server.js',
  '/digital-backend.js',
  '/services-backend.js',
  '/jobs-backend.js',
  '/app-backend.js',
  '/chat-backend.js',
  '/package.json',
  '/package-lock.json',
  '/vercel.json'
]);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

function send(res, code, body, type) {
  res.writeHead(code, {
    'Content-Type': type || 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-cache'
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  let urlObj;
  let urlPath;
  try {
    const cleanReqUrl = '/' + String(req.url || '/').replace(/^\/+/, '');
    urlObj = new URL(cleanReqUrl, 'http://localhost');
    urlPath = decodeURIComponent(urlObj.pathname);
  } catch (e) {
    return send(res, 400, 'Bad request');
  }

  if (urlPath.startsWith('/api/digital/')) {
    return handleDigitalApi(req, res, urlPath, urlObj);
  }
  if (urlPath.startsWith('/api/services/')) {
    return handleServicesApi(req, res, urlPath, urlObj);
  }
  if (urlPath.startsWith('/api/jobs/')) {
    return handleJobsApi(req, res, urlPath, urlObj);
  }
  if (urlPath.startsWith('/api/app/') || urlPath === '/downloads/morionmarket.apk' || urlPath === '/.well-known/assetlinks.json') {
    return handleAppApi(req, res, urlPath, urlObj);
  }
  if (urlPath === '/api/chat' || urlPath.startsWith('/api/chat/')) {
    return handleChatApi(req, res, urlPath, urlObj);
  }

  // Block hidden files, vault/data directories, serverless handlers, and backend scripts.
  const segments = urlPath.split('/').filter(Boolean);
  const normPath = '/' + segments.join('/');
  if (segments.some(seg => seg.startsWith('.')) || segments[0] === 'supabase' || segments[0] === 'api' || segments[0] === 'tests' || segments[0] === 'docs' || PRIVATE_PATHS.has(normPath)) {
    return send(res, 403, 'Forbidden');
  }

  // Keep every request strictly inside this folder.
  const relPath = urlPath.replace(/^\/+/, '');
  const target = path.resolve(ROOT, relPath);
  if (target !== ROOT && !target.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden');

  fs.stat(target, (err, stat) => {
    if (!err && stat.isFile()) return stream(target, res);

    // "/" and "/stores" both use index.html: the routes live in the hash (#/stores).
    const index = path.join(ROOT, 'index.html');
    if (urlPath === '/' || urlPath.endsWith('/') || !path.extname(urlPath)) {
      fs.stat(index, (e2, s2) => {
        if (!e2 && s2.isFile()) return stream(index, res);
        return send(res, 404, 'Not found');
      });
      return;
    }
    return send(res, 404, 'Not found');
  });

  function stream(file, out) {
    const baseName = path.basename(file);
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const cacheHdr = baseName === 'sw.js'
      ? 'no-store, no-cache, must-revalidate'
      : 'no-cache, must-revalidate';
    out.writeHead(200, {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': cacheHdr
    });
    if (req.method === 'HEAD') return out.end();
    fs.createReadStream(file).on('error', () => out.end()).pipe(out);
  }
});

server.listen(PORT, HOST, () => {
  console.log('MorionMarket is running on http://' + HOST + ':' + PORT);
});
