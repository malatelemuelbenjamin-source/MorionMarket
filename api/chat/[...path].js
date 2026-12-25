// Native Vercel catch-all route for /api/chat/*
// Delegates to the shared API resolver so /api/chat/* uses the same routing,
// blocking and error handling as /api/digital, /api/services, /api/jobs and /api/app.
const handler = require('../index');

function chatHandler(req, res) {
  return handler(req, res, 'chat');
}

chatHandler.config = handler.config || { api: { bodyParser: false } };
module.exports = chatHandler;
