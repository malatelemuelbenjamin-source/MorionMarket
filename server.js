// MorionMarket — tiny static server with no dependencies.
// Use it for a local preview, or when a host such as Google AI Studio Build,
// Render, Railway or Cloud Run runs "npm start" and expects a Node process.
// Vercel does not use this file: vercel.json serves the folder as static files.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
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
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (e) {
    return send(res, 400, 'Bad request');
  }

  // Keep every request inside this folder.
  const target = path.normalize(path.join(ROOT, urlPath));
  if (!target.startsWith(ROOT)) return send(res, 403, 'Forbidden');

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
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    out.writeHead(200, {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(file).on('error', () => out.end()).pipe(out);
  }
});

server.listen(PORT, HOST, () => {
  console.log('MorionMarket is running on http://' + HOST + ':' + PORT);
});
