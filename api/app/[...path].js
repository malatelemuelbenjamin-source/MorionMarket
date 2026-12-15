const apiHandler = require('../index');

function appCatchAllHandler(req, res) {
  return apiHandler(req, res, 'app');
}

appCatchAllHandler.config = apiHandler.config;
module.exports = appCatchAllHandler;
