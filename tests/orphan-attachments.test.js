// Phase 8.2.3 tests for the Supabase Storage orphan attachment audit helper.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { planOrphanAttachments, collectReferencedPathsFromData, DEFAULT_GRACE_MS } = require('../scripts/audit-orphan-attachments');

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const OLD = '2026-12-20T00:00:00.000Z';
const NEW = '2026-12-23T06:00:00.000Z';

describe('collectReferencedPathsFromData', () => {
  it('collects non-deleted attachment paths from message rows and skips deleted rows', () => {
    const refs = collectReferencedPathsFromData({
      messages: [
        { attachment_path: 'conv/c1/customer@example.com/a.png', deleted_at: null },
        { attachment_path: 'conv/c1/customer@example.com/b.png', deleted_at: '2026-12-23T00:00:00.000Z' },
        { body: 'no file', attachment_path: '' }
      ],
      support_messages: [
        { attachment_path: '/support/t1/customer@example.com/c.pdf' },
        { body: 'note' }
      ]
    });
    assert.deepEqual(refs.sort(), [
      'conv/c1/customer@example.com/a.png',
      'support/t1/customer@example.com/c.pdf'
    ]);
  });

  it('handles keyed objects and empty input safely', () => {
    const refs = collectReferencedPathsFromData({ messages: { c1: { m1: { attachment_path: 'conv/c1/u@example.com/a.png' } } } });
    assert.deepEqual(refs, ['conv/c1/u@example.com/a.png']);
    assert.deepEqual(collectReferencedPathsFromData(null), []);
    assert.deepEqual(collectReferencedPathsFromData({ messages: null }), []);
  });
});

describe('planOrphanAttachments', () => {
  const files = [
    { path: 'conv/c1/customer@example.com/active.png', size: 10, updated: OLD },
    { path: 'conv/c1/customer@example.com/orphan.png', size: 20, updated: OLD },
    { path: 'conv/c1/customer@example.com/new.png', size: 30, updated: NEW },
    { path: 'support/t1/customer@example.com/old.pdf', size: 40, updated: OLD },
    { path: 'other/bad/path/file.png', size: 50, updated: OLD },
    { path: 'conv/c1/customer@example.com/unknown.png', size: 60, updated: '' }
  ];

  it('never reports a referenced file as an orphan', () => {
    const plan = planOrphanAttachments(files, ['conv/c1/customer@example.com/active.png'], { now: NOW });
    assert.ok(!plan.orphans.some(o => o.path.endsWith('/active.png')));
  });

  it('reports only unreferenced files older than the grace period as orphans', () => {
    const plan = planOrphanAttachments(files, ['conv/c1/customer@example.com/active.png'], { now: NOW });
    assert.deepEqual(plan.orphans.map(o => o.path).sort(), [
      'conv/c1/customer@example.com/orphan.png',
      'support/t1/customer@example.com/old.pdf'
    ]);
    const orphan = plan.orphans.find(o => o.path.endsWith('/orphan.png'));
    assert.equal(orphan.owner, 'customer@example.com');
    assert.equal(orphan.size, 20);
  });

  it('keeps recent and unknown-time files and reports invalid paths separately', () => {
    const plan = planOrphanAttachments(files, ['conv/c1/customer@example.com/active.png'], { now: NOW });
    assert.ok(plan.recent.some(r => r.path.endsWith('/new.png')));
    assert.ok(plan.recent.some(r => r.path.endsWith('/unknown.png')));
    assert.equal(plan.invalid.length, 1);
    assert.equal(plan.invalid[0].path, 'other/bad/path/file.png');
  });

  it('uses a 24 hours default grace period and handles empty input', () => {
    assert.equal(DEFAULT_GRACE_MS, 24 * 60 * 60 * 1000);
    assert.deepEqual(planOrphanAttachments([], [], { now: NOW }), { orphans: [], recent: [], invalid: [], referencedCount: 0 });
    assert.deepEqual(planOrphanAttachments(null, null, { now: NOW }).orphans, []);
  });
});

describe('command line safety', () => {
  const script = path.join(__dirname, '..', 'scripts', 'audit-orphan-attachments.js');
  const env = Object.assign({}, process.env);
  delete env.SUPABASE_SERVICE_ROLE_KEY;

  it('dry run is the default and make no deletion', () => {
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 15000, env });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Missing server env: SUPABASE_SERVICE_ROLE_KEY/);
  });

  it('refuses --apply without --confirm-delete and --confirm-delete alone', () => {
    for (const args of [['--apply'], ['--confirm-delete']]) {
      const r = spawnSync(process.execPath, [script].concat(args), { encoding: 'utf8', timeout: 15000, env });
      if (args.includes('--apply')) {
        assert.equal(r.status, 1);
        assert.match(r.stderr, /Refusing to delete/);
      } else {
        assert.equal(r.status, 1);
        assert.match(r.stderr, /Missing server env/);
      }
    }
  });

  it('apply with both flags still needs server credentials', () => {
    const r = spawnSync(process.execPath, [script, '--apply', '--confirm-delete'], { encoding: 'utf8', timeout: 15000, env });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Missing server env/);
  });
});
