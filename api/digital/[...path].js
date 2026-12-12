// Native Vercel catch-all route for /api/digital/*
const handler = require('../index');

function digitalHandler(req, res) {
  return handler(req, res, 'digital');
}

digitalHandler.config = handler.config;
module.exports = digitalHandler;
