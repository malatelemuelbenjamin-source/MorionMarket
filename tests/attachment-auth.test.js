// Phase 8.2.3 unit tests for attachment membership and path checks (no network).
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { attachmentTargetError, parseAttachmentPath } = require('../chat-backend');

describe('attachmentTargetError (conversation)', () => {
  const conv = { id: 'c1', customer_email: 'Customer@Example.com', seller_email: 'seller@example.com' };

  it('allows the customer and the seller', () => {
    assert.equal(attachmentTargetError('conv', conv, 'customer@example.com', false), null);
    assert.equal(attachmentTargetError('conv', conv, 'seller@example.com', false), null);
  });

  it('compares emails without case or outer spaces', () => {
    assert.equal(attachmentTargetError('conv', conv, '  CUSTOMER@example.com ', false), null);
    assert.equal(attachmentTargetError('conv', conv, ' SELLER@EXAMPLE.COM', false), null);
  });

  it('rejects a non-member with 403', () => {
    const err = attachmentTargetError('conv', conv, 'outsider@example.com', false);
    assert.equal(err.status, 403);
  });

  it('allows an admin', () => {
    assert.equal(attachmentTargetError('conv', conv, 'owner@example.com', true), null);
  });

  it('returns 404 when the conversation is missing', () => {
    assert.equal(attachmentTargetError('conv', null, 'customer@example.com', false).status, 404);
    assert.equal(attachmentTargetError('conv', null, 'owner@example.com', true).status, 404);
  });

  it('uses owner_email when seller_email is not set', () => {
    assert.equal(attachmentTargetError('conv', { customer_email: 'c@example.com', owner_email: 's@example.com' }, 's@example.com', false), null);
  });
});

describe('attachmentTargetError (support ticket)', () => {
  const ticket = { id: 't1', customer_email: 'customer@example.com' };

  it('allows only the ticket customer', () => {
    assert.equal(attachmentTargetError('support', ticket, 'customer@example.com', false), null);
    assert.equal(attachmentTargetError('support', ticket, 'seller@example.com', false).status, 403);
    assert.equal(attachmentTargetError('support', ticket, 'outsider@example.com', false).status, 403);
  });

  it('allows an admin', () => {
    assert.equal(attachmentTargetError('support', ticket, 'owner@example.com', true), null);
  });

  it('returns 404 when the ticket is missing', () => {
    assert.equal(attachmentTargetError('support', null, 'customer@example.com', false).status, 404);
  });
});

describe('parseAttachmentPath', () => {
  it('accepts conversation and support paths', () => {
    const conv = parseAttachmentPath('conv/11111111-1111-1111-1111-111111111111/customer@example.com/a.png');
    assert.equal(conv.kind, 'conv');
    assert.equal(conv.id, '11111111-1111-1111-1111-111111111111');
    assert.equal(conv.owner, 'customer@example.com');
    assert.equal(conv.fileName, 'a.png');
    const sup = parseAttachmentPath('/support/t1/customer@example.com/file_1.pdf');
    assert.equal(sup.kind, 'support');
    assert.equal(sup.owner, 'customer@example.com');
  });

  it('rejects bad kinds, bad shapes and traversal', () => {
    assert.equal(parseAttachmentPath('other/c1/u@example.com/a.png'), null);
    assert.equal(parseAttachmentPath('conv/c1/a.png'), null);
    assert.equal(parseAttachmentPath('conv/c1/u@example.com/../a.png'), null);
    assert.equal(parseAttachmentPath('conv/c1/u@example.com/a/b.png'), null);
    assert.equal(parseAttachmentPath('conv//u@example.com/a.png'), null);
    assert.equal(parseAttachmentPath(''), null);
    assert.equal(parseAttachmentPath(null), null);
  });
});
