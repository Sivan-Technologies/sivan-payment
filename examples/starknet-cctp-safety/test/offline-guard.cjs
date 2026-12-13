// Isolated suites must install explicit in-memory responses. Never reach a
// provider, signer, database socket or live payment API from these tests.
const deny = () => { throw new Error('Network disabled for isolated CCTP tests'); };
globalThis.fetch = async () => deny();
require('node:http').request = deny;
require('node:http').get = deny;
require('node:https').request = deny;
require('node:https').get = deny;
require('node:net').Socket.prototype.connect = deny;
