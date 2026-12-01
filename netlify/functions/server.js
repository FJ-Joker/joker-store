'use strict';
const serverless = require('serverless-http');
const app = require('../../server');
module.exports.handler = serverless(app, { binary: ['image/*', 'application/octet-stream'] });
