// Phase 3-9 frontend module contracts: each module loads with a small DOM mock,
// exposes its window global, and provides every function that app/admin call.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadModule(file, globals) {
  const listeners = [];
  const document = {
    addEventListener: (t) => listeners.push(t),
    removeEventListener: () => {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    body: { addEventListener: () => {} }
  };
  const sandbox = {
    window: { addEventListener: () => {}, removeEventListener: () => {} },
    document,
    navigator: { onLine: true, userAgent: 'node-test' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    queueMicrotask,
    setTimeout,
    clearTimeout,
    console,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
    state: { stores: [], products: [], deliveries: [] },
    normEmail: e => String(e || '').trim().toLowerCase(),
    esc: s => String(s == null ? '' : s),
    toast: () => {},
    save: () => {},
    uid: p => p + '1',
    newUuid: () => '00000000-0000-4000-8000-000000000000',
    currentUser: () => null,
    isAdmin: () => false,
    isAdminEmail: () => false,
    routeInfo: () => ({ path: '' }),
    mmConfig: {}
  };
  Object.assign(sandbox, globals || {});
  sandbox.globalThis = sandbox;
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8') + '\n;globalThis.__loaded = true;';
  vm.runInNewContext(src, sandbox, { filename: file });
  return sandbox;
}

const CONTRACTS = {
  'suki.js': ['MMSuki', ['customerCenter', 'sellerLoyalty', 'adminSuki', 'awardPoints', 'addStamp', 'claimVoucher', 'redeemVoucher', 'redeemStampCard', 'createCampaign', 'onDeliveryCompleted']],
  'reviews.js': ['MMReviews', ['productReviews', 'sellerReviews', 'replies', 'avgStars', 'submitProductReview', 'submitSellerReview', 'replyToReview', 'reportReview', 'submitFeedback', 'sellerReputation']],
  'promotions.js': ['MMPromotions', ['sellerCenter', 'customerCenter', 'mount', 'activePromotions', 'createPromotion', 'validatePromoCode', 'computeDiscount', 'redeemPromoCode', 'recordEvent']],
  'analytics.js': ['MMAnalytics', ['sellerDashboard', 'adminDashboard', 'mount', 'recordEvent', 'sellerMetrics', 'marketplaceMetrics']],
  'orders.js': ['MMOrders', ['customerOrders', 'sellerOrders', 'adminOrders', 'adminSummary', 'orderDetail', 'onOrderCreated', 'addMessage', 'addIssue', 'addNote', 'applyStatus']],
  'messages.js': ['MMMessages', ['init', 'mount', 'messagesCenter', 'sellerMessages', 'conversationView', 'supportCenter', 'supportNew', 'supportView', 'adminSection', 'startStoreChat', 'startOrderChat', 'refreshBadge', 'adminBadge']],
  'security.js': ['MMSecurity', ['adminSection', 'loadAll', 'renderSecurity']]
};

describe('Phase 3-9 modules load and expose the expected API', () => {
  for (const [file, [globalName, funcs]] of Object.entries(CONTRACTS)) {
    it(file + ' exposes window.' + globalName + ' with all required functions', () => {
      const sandbox = loadModule(file);
      assert.equal(sandbox.__loaded, true, file + ' loaded without throwing');
      const mod = sandbox.window[globalName];
      assert.ok(mod && typeof mod === 'object', globalName + ' is defined');
      for (const fn of funcs) assert.equal(typeof mod[fn], 'function', globalName + '.' + fn);
    });
  }
});

describe('frontend callers only use exported functions', () => {
  it('every MM<Module>.<fn> call in app.js, admin.js and portals.js exists in the module contract', () => {
    const all = {};
    for (const [, [globalName, funcs]] of Object.entries(CONTRACTS)) all[globalName] = new Set(funcs);
    const files = ['app.js', 'admin.js', 'portals.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    const missing = [];
    for (const m of files.matchAll(/MM(Messages|Security|Suki|Reviews|Promotions|Analytics|Orders)\.([a-zA-Z0-9_]+)/g)) {
      const globalName = 'MM' + m[1];
      if (!all[globalName] || !all[globalName].has(m[2])) missing.push(globalName + '.' + m[2]);
    }
    assert.deepEqual([...new Set(missing)], []);
  });

  it('modules load before app.js and admin.js in index.html', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const pos = name => html.indexOf('src="' + name);
    const appAt = pos('app.js');
    for (const f of ['suki.js', 'reviews.js', 'promotions.js', 'analytics.js', 'orders.js', 'messages.js', 'security.js']) {
      assert.ok(pos(f) > 0 && pos(f) < appAt, f + ' must load before app.js');
    }
  });
});
