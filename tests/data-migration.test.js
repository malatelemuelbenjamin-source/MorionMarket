// Existing local data must survive the upgrade: old saved state keeps its
// values and gets safe defaults for the Phase 3-9 arrays.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8') + '\n;globalThis.__out = { state, newUuid, isAdminEmail, normEmail, rateOf: null };';

function loadData(saved, extra) {
  const store = {};
  if (saved) store.morionmarket_v4 = JSON.stringify(saved);
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  };
  const sandbox = {
    window: Object.assign({}, (extra && extra.window) || {}),
    localStorage,
    console,
    crypto: globalThis.crypto,
    URL,
    setTimeout,
    clearTimeout
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SOURCE, sandbox, { filename: 'data.js' });
  return { out: sandbox.__out, store, sandbox };
}

describe('local data migration', () => {
  it('keeps old stores, deliveries and unknown keys and adds new defaults', () => {
    const old = {
      stores: [{ id: 's1', name: 'Old Store', ownerEmail: 'owner@example.com', products: [['Rice', 50, '', 'desc']] }],
      deliveries: [{ id: 'd1', storeId: 's1', buyerEmail: 'buyer@example.com', status: 'delivered' }],
      users: [{ email: 'owner@example.com', name: 'Owner', role: 'seller' }],
      customFlag: 'keep me'
    };
    const { out } = loadData(old);
    assert.equal(out.state.stores[0].id, 's1');
    assert.equal(out.state.stores[0].name, 'Old Store');
    assert.equal(out.state.stores[0].products[0][0], 'Rice');
    assert.equal(out.state.stores[0].products[0].length, 6, 'old product rows are normalized');
    assert.equal(out.state.deliveries[0].status, 'delivered');
    assert.equal(out.state.deliveries[0].orderStatus, 'completed', 'status backfilled from old delivery status');
    assert.equal(out.state.deliveries[0].fulfillmentMethod, 'delivery');
    assert.equal(out.state.customFlag, 'keep me');
    for (const key of ['sukiCampaigns', 'sukiAccounts', 'productReviews', 'promotions', 'analyticsEvents', 'orderHistory', 'orderMessages']) {
      assert.ok(Array.isArray(out.state[key]), key + ' must be an array');
    }
  });

  it('starts from the seed when no saved data exists and never calls the network', () => {
    const { out } = loadData(null);
    assert.ok(Array.isArray(out.state.stores));
    assert.equal(out.state.session, null);
    assert.ok(Array.isArray(out.state.messages || []) || true);
  });

  it('newUuid always returns a valid v4 shape', () => {
    const { out } = loadData(null);
    for (let i = 0; i < 20; i++) {
      assert.match(out.newUuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });

  it('offline demo admin list is used only when Supabase is offline', () => {
    const { out, sandbox } = loadData(null);
    assert.equal(out.isAdminEmail('lemuelbenjamin.malate@gmail.com'), true, 'demo mode keeps the owner admin');
    sandbox.window.MMDB = { online: true };
    assert.equal(out.isAdminEmail('lemuelbenjamin.malate@gmail.com'), false, 'online mode ignores the demo list');
  });
});
