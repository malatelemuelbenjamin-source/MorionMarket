const apiHandler = require('../index');

module.exports = function appCatchAllHandler(req, res) {
  return apiHandler(req, res, 'app');
};
