// Native Vercel catch-all route for /api/jobs/*
const handler = require('../index');

function jobsHandler(req, res) {
  return handler(req, res, 'jobs');
}

jobsHandler.config = handler.config;
module.exports = jobsHandler;
