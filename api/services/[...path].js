// Native Vercel catch-all route for /api/services/*
const handler = require('../index');

function servicesHandler(req, res) {
  return handler(req, res, 'services');
}

servicesHandler.config = handler.config;
module.exports = servicesHandler;
