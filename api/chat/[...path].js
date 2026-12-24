// Native Vercel catch-all route for /api/chat/*
const { handleChatApi } = require('../../chat-backend');

module.exports = function chatHandler(req, res) {
  const urlPath = String((req.url || '').split('?')[0]);
  return handleChatApi(req, res, urlPath, null);
};

// Keep the raw request stream for binary attachment uploads.
module.exports.config = {
  api: {
    bodyParser: false
  }
};
