// MorionMarket — Unified Vercel Serverless Function for Digital Products & Verified Services APIs.
// Runs both backend modules in the same instance so auth sessions, private document vault,
// media storage, and the shared notification inbox stay unified on Vercel deployments.

const { handleDigitalApi } = require('../digital-backend');
const { handleServicesApi } = require('../services-backend');

function sendForbidden(res) {
  res.writeHead(403, {
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  });
  res.end('Forbidden');
}

function sendBadRequest(res) {
  res.writeHead(400, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify({ error: 'Bad request URL.' }));
}

function resolveRequestUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const proto = req.headers['x-forwarded-proto'] === 'http' ? 'http' : 'https';
  const urlObj = new URL(req.url || '/', `${proto}://${host}`);

  if (urlObj.searchParams.get('__mm_block') === '1') {
    return { blocked: true };
  }

  const prefix = urlObj.searchParams.get('__mm_prefix');
  let urlPath;
  if (prefix === 'digital' || prefix === 'services') {
    const rawParts = urlObj.searchParams.getAll('__mm_path').filter(Boolean);
    const joined = rawParts.join('/').replace(/^\/+/, '');
    urlPath = `/api/${prefix}/${decodeURIComponent(joined)}`;
    urlObj.searchParams.delete('__mm_prefix');
    urlObj.searchParams.delete('__mm_path');
  } else {
    urlPath = decodeURIComponent(urlObj.pathname);
  }
  urlObj.searchParams.delete('__mm_block');

  // Re-sync pathname on urlObj to match the decoded logical API route.
  urlObj.pathname = urlPath;
  return { blocked: false, urlPath, urlObj };
}

async function handler(req, res) {
  let parsed;
  try {
    parsed = resolveRequestUrl(req);
  } catch (e) {
    return sendBadRequest(res);
  }

  if (parsed.blocked) return sendForbidden(res);

  const { urlPath, urlObj } = parsed;
  if (urlPath.startsWith('/api/digital/')) {
    return handleDigitalApi(req, res, urlPath, urlObj);
  }
  if (urlPath.startsWith('/api/services/')) {
    return handleServicesApi(req, res, urlPath, urlObj);
  }

  res.writeHead(404, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify({ error: 'API route not found.' }));
}

// Disable Vercel's default body parser so backend handles raw JSON streaming and size limits directly.
handler.config = {
  api: {
    bodyParser: false
  }
};

module.exports = handler;
