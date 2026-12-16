#!/usr/bin/env node
// MorionMarket — schema drift check.
// Compares the live Supabase public tables, RLS flags and policies with supabase/schema.sql.
//
// Run with the service role key:
//   SUPABASE_SERVICE_ROLE_KEY=... npm run check:schema
// Optional: SUPABASE_URL (defaults to the URL in config.js).
// Offline check with saved inventory JSON:
//   node scripts/check-supabase-schema.js --inventory path/to/inventory.json

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const SCHEMA_PATH = path.join(ROOT, 'supabase', 'schema.sql');
const CONFIG_PATH = path.join(ROOT, 'config.js');

function parseSchema(sql) {
  const tables = new Map();
  const addTable = name => {
    if (!tables.has(name)) tables.set(name, { rls: false, policies: new Set() });
    return tables.get(name);
  };
  const text = String(sql || '');
  for (const m of text.matchAll(/create\s+table\s+if\s+not\s+exists\s+public\.([a-z0-9_]+)/gi)) {
    addTable(m[1]);
  }
  for (const m of text.matchAll(/alter\s+table\s+public\.([a-z0-9_]+)\s+enable\s+row\s+level\s+security/gi)) {
    addTable(m[1]).rls = true;
  }
  for (const m of text.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+public\.([a-z0-9_]+)/gi)) {
    addTable(m[2]).policies.add(m[1]);
  }
  return { tables };
}

function compareInventory(schema, inventory) {
  const liveTables = new Map();
  for (const t of (inventory && inventory.tables) || []) {
    if (!t || !t.name) continue;
    liveTables.set(String(t.name), { rls: !!t.rls });
  }
  const livePolicies = new Set();
  for (const p of (inventory && inventory.policies) || []) {
    if (!p || !p.table || !p.name) continue;
    livePolicies.add(String(p.table) + '::' + String(p.name));
  }

  const missingTables = [];
  const rlsDisabled = [];
  const missingPolicies = [];
  const expectedPolicyKeys = new Set();
  for (const [name, exp] of schema.tables) {
    const live = liveTables.get(name);
    if (!live) {
      missingTables.push(name);
      continue;
    }
    if (exp.rls && !live.rls) rlsDisabled.push(name);
    for (const policy of exp.policies) {
      expectedPolicyKeys.add(name + '::' + policy);
      if (!livePolicies.has(name + '::' + policy)) missingPolicies.push(name + ' :: ' + policy);
    }
  }
  const extraTables = [...liveTables.keys()].filter(name => !schema.tables.has(name)).sort();
  const extraPolicies = [...livePolicies].filter(key => !expectedPolicyKeys.has(key)).sort();

  return {
    ok: missingTables.length === 0 && rlsDisabled.length === 0 && missingPolicies.length === 0,
    missingTables,
    rlsDisabled,
    missingPolicies,
    extraTables,
    extraPolicies,
    counts: {
      expectedTables: schema.tables.size,
      liveTables: liveTables.size,
      expectedPolicies: expectedPolicyKeys.size,
      livePolicies: livePolicies.size
    }
  };
}

function readConfig() {
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(CONFIG_PATH, 'utf8'), sandbox);
    return sandbox.window.MM_CONFIG || {};
  } catch (e) {
    return {};
  }
}

async function fetchLiveInventory() {
  const cfg = readConfig();
  const url = String(process.env.SUPABASE_URL || cfg.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url) throw new Error('SUPABASE_URL is missing.');
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing. Set it in the environment before running this check.');
  const res = await fetch(url + '/rest/v1/rpc/schema_inventory', {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json'
    },
    body: '{}'
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error('Could not read the live schema inventory (HTTP ' + res.status + '). Run the latest supabase/schema.sql first. ' + text.slice(0, 200));
  }
  return res.json();
}

async function main() {
  const args = process.argv.slice(2);
  let inventoryPath = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--inventory') inventoryPath = args[++i] || '';
    else if (args[i].startsWith('--inventory=')) inventoryPath = args[i].slice('--inventory='.length);
  }
  const schema = parseSchema(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  const inventory = inventoryPath
    ? JSON.parse(fs.readFileSync(path.resolve(process.cwd(), inventoryPath), 'utf8'))
    : await fetchLiveInventory();
  const result = compareInventory(schema, inventory);

  if (result.extraTables.length) console.log('Extra live tables (not in schema.sql): ' + result.extraTables.join(', '));
  if (result.extraPolicies.length) console.log('Extra live policies (not in schema.sql): ' + result.extraPolicies.join(', '));

  if (!result.ok) {
    console.error('Schema check failed.');
    if (result.missingTables.length) console.error('Missing tables (' + result.missingTables.length + '): ' + result.missingTables.join(', '));
    if (result.rlsDisabled.length) console.error('RLS disabled (' + result.rlsDisabled.length + '): ' + result.rlsDisabled.join(', '));
    if (result.missingPolicies.length) console.error('Missing policies (' + result.missingPolicies.length + '):\n  - ' + result.missingPolicies.join('\n  - '));
    console.error('Live: ' + result.counts.liveTables + ' tables, ' + result.counts.livePolicies + ' policies. Expected: ' + result.counts.expectedTables + ' tables, ' + result.counts.expectedPolicies + ' policies.');
    process.exitCode = 1;
    return;
  }
  console.log('Schema check passed: ' + result.counts.liveTables + ' tables, ' + result.counts.livePolicies + ' policies, all RLS enabled as in supabase/schema.sql.');
}

if (require.main === module) {
  main().catch(err => {
    console.error('Schema check failed: ' + (err && err.message ? err.message : err));
    process.exitCode = 1;
  });
}

module.exports = { parseSchema, compareInventory };
