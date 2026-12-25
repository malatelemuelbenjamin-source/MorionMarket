// MorionMarket — Unified Vercel Serverless Function for Digital Products & Verified Services APIs.
// Supports both vercel.json rewrites (?__mm_prefix=...&__mm_path=...) and native catch-all routes
// (/api/digital/[...path].js and /api/services/[...path].js).

const { handleDigitalApi } = require('../digital-backend');
const { handleServicesApi } = require('../services-backend');
const { handleJobsApi } = require('../jobs-backend');
const { handleAppApi } = require('../app-backend');
const { handleChatApi } = require('../chat-backend');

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

function safeDecode(seg) {
  try { return decodeURIComponent(seg); } catch (e) { return seg; }
}

function resolveRequestUrl(req, forcedPrefix) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const proto = req.headers['x-forwarded-proto'] === 'http' ? 'http' : 'https';
  const urlObj = new URL(req.url || '/', `${proto}://${host}`);

  if (urlObj.searchParams.get('__mm_block') === '1') {
    return { blocked: true };
  }

  const mmRoute = urlObj.searchParams.get('__mm_route');
  const prefix = forcedPrefix || urlObj.searchParams.get('__mm_prefix');
  let urlPath;
  if (mmRoute === 'apk') {
    urlPath = '/downloads/morionmarket.apk';
  } else if (mmRoute === 'assetlinks') {
    urlPath = '/.well-known/assetlinks.json';
  } else if (prefix === 'digital' || prefix === 'services' || prefix === 'jobs' || prefix === 'app' || prefix === 'chat') {
    const fromRewrite = urlObj.searchParams.getAll('__mm_path').filter(Boolean);
    const fromQuery = req.query && req.query.path
      ? (Array.isArray(req.query.path) ? req.query.path : [req.query.path]).filter(Boolean)
      : [];
    const expectedBase = `/api/${prefix}/`;
    if (fromRewrite.length) {
      urlPath = expectedBase + safeDecode(fromRewrite.join('/').replace(/^\/+/, ''));
    } else if (fromQuery.length) {
      urlPath = expectedBase + (fromQuery.map(s => safeDecode(String(s)))).join('/').replace(/^\/+/, '');
    } else if (urlObj.pathname.startsWith(expectedBase)) {
      urlPath = safeDecode(urlObj.pathname);
    } else {
      urlPath = `/api/${prefix}`;
    }
    urlObj.searchParams.delete('__mm_prefix');
    urlObj.searchParams.delete('__mm_path');
    urlObj.searchParams.delete('path');
  } else {
    urlPath = safeDecode(urlObj.pathname);
  }
  urlObj.searchParams.delete('__mm_route');
  urlObj.searchParams.delete('__mm_block');

  if (urlPath.length > 1) urlPath = urlPath.replace(/\/+$/, '');
  urlObj.pathname = urlPath;
  return { blocked: false, urlPath, urlObj };
}

async function handler(req, res, forcedPrefix) {
  let parsed;
  try {
    parsed = resolveRequestUrl(req, forcedPrefix);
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
  if (urlPath.startsWith('/api/jobs/')) {
    return handleJobsApi(req, res, urlPath, urlObj);
  }
  if (urlPath.startsWith('/api/app/') || urlPath === '/downloads/morionmarket.apk' || urlPath === '/.well-known/assetlinks.json') {
    return handleAppApi(req, res, urlPath, urlObj);
  }
  if (urlPath === '/api/chat' || urlPath.startsWith('/api/chat/')) {
    return handleChatApi(req, res, urlPath, urlObj);
  }

  res.writeHead(404, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify({ error: 'API route not found.' }));
}

handler.config = {
  api: {
    bodyParser: false
  }
};

module.exports = handler;
