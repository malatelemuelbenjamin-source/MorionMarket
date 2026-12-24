// MorionMarket — Phase 7: Smart Order Management, Tracking & Fulfillment.
// Additive module. Extends the existing deliveries ("orders") records. Exposes MMOrders.
window.MMOrders = (function () {
  const uidl = (p) => (typeof newUuid === 'function' ? newUuid() : (typeof uid === 'function' ? uid(p) : p + Math.random().toString(36).slice(2, 8)));
  const em = (e) => (typeof normEmail === 'function' ? normEmail(e) : String(e || '').trim().toLowerCase());
  const nowIso = () => new Date().toISOString();
  const escHtml = (s) => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const money = (n) => (typeof peso === 'function' ? peso(Number(n) || 0) : '₱' + (Number(n) || 0));

  const LABEL = (typeof ORDER_STATUS_LABEL === 'object' && ORDER_STATUS_LABEL) ? ORDER_STATUS_LABEL : {
    placed: 'Order placed', awaiting_confirmation: 'Awaiting confirmation', confirmed: 'Confirmed',
    preparing: 'Preparing', ready_for_pickup: 'Ready for pickup', awaiting_handover: 'Awaiting handover',
    out_for_delivery: 'Out for delivery', delivered: 'Delivered', completed: 'Completed',
    cancelled: 'Cancelled', refund_processing: 'Refund processing', refunded: 'Refunded'
  };

  // Allowed lifecycle transitions. Pickup orders never use delivery statuses.
  const TRANSITIONS = {
    placed: ['awaiting_confirmation', 'confirmed', 'cancelled'],
    awaiting_confirmation: ['confirmed', 'cancelled'],
    confirmed: ['preparing', 'cancelled'],
    preparing: ['ready_for_pickup', 'awaiting_handover', 'out_for_delivery', 'cancelled'],
    ready_for_pickup: ['awaiting_handover', 'completed', 'cancelled'],
    awaiting_handover: ['out_for_delivery', 'completed'],
    out_for_delivery: ['delivered', 'completed'],
    delivered: ['completed'],
    completed: [],
    cancelled: ['refund_processing'],
    refund_processing: ['refunded'],
    refunded: []
  };

  const BLOCKED_FOR_METHOD = {
    pickup: ['awaiting_handover', 'out_for_delivery', 'delivered'],
    delivery: ['ready_for_pickup'],
    digital: ['preparing', 'ready_for_pickup', 'awaiting_handover', 'out_for_delivery', 'delivered'],
    service: ['preparing', 'ready_for_pickup', 'awaiting_handover', 'out_for_delivery', 'delivered']
  };

  const TERMINAL = ['completed', 'cancelled', 'refunded'];
  const ACTIVE = ['placed', 'awaiting_confirmation', 'confirmed', 'preparing', 'ready_for_pickup', 'awaiting_handover', 'out_for_delivery', 'delivered'];

  function allOrders() { return Array.isArray(state.deliveries) ? state.deliveries : []; }
  function findOrder(id) { return allOrders().find(d => String(d.id) === String(id)) || null; }
  function methodOf(o) { return o.fulfillmentMethod || 'delivery'; }
  function statusOf(o) {
    return o.orderStatus || (o.status === 'delivered' ? 'completed' : o.status === 'picked' ? 'out_for_delivery' : o.status === 'accepted' ? 'confirmed' : 'placed');
  }
  function refOf(o) {
    const id = String(o.id || '');
    return 'MM-' + id.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
  }
  function storeOwnerEmail(o) {
    const s = (state.stores || []).find(x => x.id === o.storeId);
    return s ? em(s.ownerEmail) : '';
  }
  function isCustomerOf(o, u) { return !!u && em(o.buyerEmail) === em(u.email); }
  function isSellerOf(o, u) { return !!u && !!storeOwnerEmail(o) && storeOwnerEmail(o) === em(u.email); }
  function canManage(o, u) { return !!u && (isAdmin() || isSellerOf(o, u)); }
  function canSee(o, u) { return !!u && (isAdmin() || isCustomerOf(o, u) || isSellerOf(o, u)); }

  function historyOf(orderId) {
    return (state.orderHistory || []).filter(h => String(h.orderId) === String(orderId))
      .slice().sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  }
  function notesOf(orderId) { return (state.orderNotes || []).filter(n => String(n.orderId) === String(orderId)); }
  function issuesOf(orderId) { return (state.orderIssues || []).filter(i => String(i.orderId) === String(orderId)); }
  function messagesOf(orderId) {
    return (state.orderMessages || []).filter(m => String(m.orderId) === String(orderId))
      .slice().sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  }
  function verificationsOf(orderId) { return (state.orderVerifications || []).filter(v => String(v.orderId) === String(orderId)); }
  function notificationsOf(email) { return (state.orderNotifications || []).filter(n => em(n.recipientEmail) === em(email)); }

  function genCode() {
    try {
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const b = new Uint32Array(1); crypto.getRandomValues(b);
        return String(100000 + (b[0] % 900000));
      }
    } catch (e) { /* fall through */ }
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  function pushHistory(order, from, to, actorEmail, actorRole, note) {
    state.orderHistory = state.orderHistory || [];
    const rec = {
      id: uidl('oh'), orderId: order.id, fromStatus: from || '', toStatus: to,
      actorEmail: em(actorEmail || ''), actorRole: actorRole || '', note: note || '', createdAt: nowIso()
    };
    state.orderHistory.push(rec);
    return rec;
  }

  function pushNotification(order, eventType, recipientEmail, title, body, dedupeSuffix) {
    if (!recipientEmail) return null;
    state.orderNotifications = state.orderNotifications || [];
    const dedupeKey = order.id + ':' + eventType + ':' + (dedupeSuffix || '');
    if ((state.orderNotifications || []).some(n => n.dedupeKey === dedupeKey && em(n.recipientEmail) === em(recipientEmail))) return null;
    const rec = {
      id: uidl('on'), orderId: order.id, recipientEmail: em(recipientEmail), eventType,
      title, body: body || '', dedupeKey, read: false, createdAt: nowIso()
    };
    state.orderNotifications.unshift(rec);
    if (state.orderNotifications.length > 3000) state.orderNotifications.length = 3000;
    return rec;
  }

  function notifyForStatus(order, to) {
    const buyer = order.buyerEmail || '';
    const seller = storeOwnerEmail(order);
    const map = {
      confirmed: ['order_confirmed', 'Order confirmed', 'Your order from ' + order.storeName + ' was confirmed.'],
      preparing: ['order_preparing', 'Order is being prepared', 'The seller started preparing your order.'],
      ready_for_pickup: ['ready_for_pickup', 'Ready for pickup', 'Your order is ready. Show your pickup code at the store.'],
      awaiting_handover: ['awaiting_handover', 'Waiting for pickup', 'Your order is packed and waiting for the rider.'],
      out_for_delivery: ['out_for_delivery', 'Out for delivery', 'Your order is on the way.'],
      delivered: ['order_delivered', 'Order delivered', 'Your order arrived. Confirm receipt to complete it.'],
      completed: ['order_completed', 'Order completed', 'Your order is complete. Salamat!'],
      cancelled: ['order_cancelled', 'Order cancelled', 'The order was cancelled.' + (order.cancelReason ? ' Reason: ' + order.cancelReason : '')],
      refund_processing: ['refund_processing', 'Refund processing', 'A refund for your order is being processed.'],
      refunded: ['refunded', 'Refund completed', 'Your refund was marked as completed.']
    };
    if (map[to]) {
      const [ev, title, body] = map[to];
      if (buyer) pushNotification(order, ev, buyer, title, body, to);
      if (seller && em(seller) !== em(buyer)) pushNotification(order, 'seller_' + ev, seller, title, body, to);
    }
  }

  // Record the initial "placed" event when the existing checkout creates an order.
  function onOrderCreated(order) {
    if (!order) return;
    order.orderStatus = 'placed';
    order.paymentStatus = order.paymentStatus || 'unpaid';
    order.fulfillmentMethod = order.fulfillmentMethod || 'delivery';
    order.refundStatus = order.refundStatus || 'none';
    if (order.instructions == null) order.instructions = order.note || '';
    state.orderHistory = state.orderHistory || [];
    if (!state.orderHistory.some(h => String(h.orderId) === String(order.id))) {
      pushHistory(order, '', 'placed', order.buyerEmail || '', 'customer', 'Order placed.');
    }
    const seller = storeOwnerEmail(order);
    if (seller) pushNotification(order, 'new_order', seller, 'New order', 'New order ' + refOf(order) + ' from ' + (order.buyerName || 'a customer') + '.', 'placed');
    if (typeof save === 'function') save();
  }

  function allowedNext(order, byRole) {
    const from = statusOf(order);
    const method = methodOf(order);
    const blocked = BLOCKED_FOR_METHOD[method] || [];
    return (TRANSITIONS[from] || []).filter(to => {
      if (blocked.includes(to)) return false;
      if (byRole === 'customer') return ['cancelled', 'completed', 'refund_processing'].includes(to);
      return true;
    });
  }

  // Central status change. Returns { ok, reason }.
  function applyStatus(order, to, actor, role, note, opts) {
    if (!order) return { ok: false, reason: 'Order not found.' };
    const from = statusOf(order);
    if (from === to) return { ok: false, reason: 'Order is already ' + (LABEL[to] || to) + '.' };
    const method = methodOf(order);
    if ((BLOCKED_FOR_METHOD[method] || []).includes(to)) return { ok: false, reason: 'This transition is not valid for ' + method + ' orders.' };
    if (to === 'completed' && method === 'pickup' && role !== 'admin' && !(opts && opts.codeVerified)) {
      return { ok: false, reason: 'Enter the pickup code to complete this order.' };
    }
    const directComplete = to === 'completed' && ['digital', 'service'].includes(method) && ['placed', 'awaiting_confirmation', 'confirmed'].includes(from);
    if (!directComplete && !(TRANSITIONS[from] || []).includes(to)) return { ok: false, reason: 'Cannot move from ' + (LABEL[from] || from) + ' to ' + (LABEL[to] || to) + '.' };
    if (role === 'customer' && to === 'cancelled') {
      if (!['placed', 'awaiting_confirmation', 'confirmed'].includes(from)) return { ok: false, reason: 'This order can no longer be cancelled.' };
    }
    if (role === 'customer' && to === 'completed') {
      if (!['delivered', 'ready_for_pickup', 'awaiting_handover'].includes(from)) return { ok: false, reason: 'This order is not ready to confirm yet.' };
    }
    order.orderStatus = to;
    order.updatedAt = nowIso();
    if (['delivered', 'completed'].includes(to)) order.status = 'delivered';
    if (to === 'out_for_delivery' && order.status !== 'delivered') order.status = 'picked';
    if (to === 'completed') order.completedAt = nowIso();
    if (to === 'ready_for_pickup') ensureCode(order, 'pickup');
    if (to === 'awaiting_handover' || to === 'out_for_delivery') ensureCode(order, 'delivery');
    if (to === 'cancelled') order.cancelReason = order.cancelReason || (note || '');
    if (to === 'cancelled' && order.paymentStatus === 'paid' && (!order.refundStatus || order.refundStatus === 'none')) {
      order.refundStatus = 'requested';
    }
    pushHistory(order, from, to, actor && actor.email, role, note || '');
    notifyForStatus(order, to);
    if (typeof save === 'function') save();
    return { ok: true };
  }

  function verifyAndComplete(order, actor, role, code) {
    const st = statusOf(order);
    if (['completed', 'cancelled', 'refunded'].includes(st)) return { ok: false, reason: 'This order is already closed.' };
    const kind = methodOf(order) === 'pickup' ? 'pickup' : 'delivery';
    const existing = verificationsOf(order.id).find(v => v.kind === kind);
    if (existing) return { ok: false, reason: 'This order was already verified.' };
    // Pickup handover always needs the pickup code (seller and customer). Only the admin can bypass.
    // Delivery keeps the customer "Confirm received" path without a code.
    const needCode = role !== 'admin' && (kind === 'pickup' || role !== 'customer');
    if (needCode) {
      const expected = kind === 'pickup' ? order.pickupCode : order.deliveryCode;
      if (!code || String(code).trim() !== String(expected || '').trim() || !expected) {
        return { ok: false, reason: 'Wrong verification code.' };
      }
    }
    const res = applyStatus(order, 'completed', actor, role, role === 'customer' ? 'Customer confirmed receipt.' : 'Handover verified with code.', { codeVerified: true });
    if (!res.ok) return res;
    state.orderVerifications = state.orderVerifications || [];
    state.orderVerifications.push({
      id: uidl('ov'), orderId: order.id, kind, code: String(code || ''), verifiedBy: em(actor && actor.email), verifiedAt: nowIso()
    });
    if (typeof save === 'function') save();
    return { ok: true };
  }

  // Assign the handover code at the right moment so it is never exposed too early.
  function ensureCode(order, kind) {
    if (kind === 'pickup' && !order.pickupCode) order.pickupCode = genCode();
    if (kind === 'delivery' && !order.deliveryCode) order.deliveryCode = genCode();
  }

  function addMessage(orderId, actor, role, message) {
    const text = String(message || '').trim();
    if (!text) return false;
    state.orderMessages = state.orderMessages || [];
    state.orderMessages.push({ id: uidl('om'), orderId, senderEmail: em(actor && actor.email), senderRole: role, message: text, createdAt: nowIso() });
    if (typeof save === 'function') save();
    return true;
  }

  function addIssue(orderId, actor, role, reason, details) {
    const text = String(reason || '').trim();
    if (!text) return false;
    state.orderIssues = state.orderIssues || [];
    state.orderIssues.unshift({
      id: uidl('oi'), orderId, reporterEmail: em(actor && actor.email), reporterRole: role || 'customer',
      reason: text, details: String(details || '').trim(), status: 'open', resolution: '', createdAt: nowIso(), resolvedAt: ''
    });
    if (typeof save === 'function') save();
    return true;
  }

  function resolveIssue(issueId, actor, resolution) {
    const issue = (state.orderIssues || []).find(i => i.id === issueId);
    if (!issue || issue.status === 'resolved') return false;
    issue.status = 'resolved';
    issue.resolution = String(resolution || '').trim() || 'Resolved by ' + (actor && actor.email ? actor.email : 'admin');
    issue.resolvedAt = nowIso();
    if (typeof save === 'function') save();
    return true;
  }

  function addNote(orderId, actor, note) {
    const text = String(note || '').trim();
    if (!text) return false;
    state.orderNotes = state.orderNotes || [];
    state.orderNotes.push({ id: uidl('onote'), orderId, authorEmail: em(actor && actor.email), note: text, createdAt: nowIso() });
    if (typeof save === 'function') save();
    return true;
  }

  /* ---------- shared markup ---------- */
  function badgeFor(status) {
    const cls = status === 'completed' ? 'approved'
      : status === 'cancelled' || status === 'refunded' ? 'bad'
      : ['delivered', 'ready_for_pickup'].includes(status) ? 'live'
      : 'pending';
    return `<span class="badge ${cls}">${escHtml(LABEL[status] || status)}</span>`;
  }

  function timelineHtml(order) {
    const hist = historyOf(order.id);
    const items = hist.length ? hist : [{ toStatus: statusOf(order), note: '', actorRole: '', createdAt: order.date, actorEmail: '' }];
    return `<ol class="ord-timeline">${items.map(h => {
      const who = h.actorRole ? ` by ${escHtml(h.actorRole)}` : '';
      const when = h.createdAt ? new Date(h.createdAt).toLocaleString('en-PH') : '';
      return `<li class="ord-step st-${escHtml(h.toStatus)}"><b>${escHtml(LABEL[h.toStatus] || h.toStatus)}</b>${who ? `<span class="ord-who">${who}</span>` : ''}<small>${escHtml(when)}${h.note ? ' · ' + escHtml(h.note) : ''}</small></li>`;
    }).join('')}</ol>`;
  }

  function orderCard(order) {
    const st = statusOf(order);
    const method = methodOf(order);
    const issueOpen = issuesOf(order.id).filter(i => i.status !== 'resolved').length;
    return `<div class="ord-card" data-order-card="${escHtml(order.id)}">
      <div class="ord-card-head">
        <div><b>${escHtml(order.storeName)}</b><small class="ord-ref">Ref ${escHtml(refOf(order))} · ${escHtml(order.date || '')}</small></div>
        ${badgeFor(st)}
      </div>
      <p class="ord-meta">${escHtml(order.buyerName || '')} · ${escHtml(method)} · ${escHtml(money(order.total))} · payment: ${escHtml(order.paymentStatus || 'unpaid')}${issueOpen ? ' · <span class="badge bad">' + issueOpen + ' issue</span>' : ''}</p>
      <p class="ord-note">${escHtml(order.instructions || order.note || 'No special instructions.')}</p>
      <div class="ord-card-actions"><a class="btn sm line" href="#/order/${encodeURIComponent(order.id)}">Track order</a></div>
    </div>`;
  }

  /* ---------- customer order center ---------- */
  let orderTab = 'all';
  let orderSearch = '';
  let orderSort = 'newest';

  function filteredCustomerOrders(orders) {
    const q = orderSearch.trim().toLowerCase();
    let list = orders.slice();
    if (q) {
      list = list.filter(o => [refOf(o), o.storeName, o.buyerName, o.address, o.town, o.note, o.instructions, o.id].join(' ').toLowerCase().includes(q));
    }
    if (orderSort === 'oldest') list.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    else if (orderSort === 'total_high') list.sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
    else if (orderSort === 'total_low') list.sort((a, b) => (Number(a.total) || 0) - (Number(b.total) || 0));
    else list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    return list;
  }

  function customerOrders() {
    const u = currentUser();
    if (!u) return (typeof portalGate === 'function' ? portalGate('My Orders', 'Sign in to view and track your orders.') : '<div class="panel">Sign in to view your orders.</div>');
    const all = allOrders().filter(o => isCustomerOf(o, u));
    const counts = {
      all: all.length,
      pending: all.filter(o => ['placed', 'awaiting_confirmation'].includes(statusOf(o))).length,
      active: all.filter(o => ['confirmed', 'preparing', 'ready_for_pickup', 'awaiting_handover', 'out_for_delivery', 'delivered'].includes(statusOf(o))).length,
      completed: all.filter(o => statusOf(o) === 'completed').length,
      cancelled: all.filter(o => statusOf(o) === 'cancelled').length,
      refunds: all.filter(o => ['refund_processing', 'refunded'].includes(statusOf(o)) || ['requested', 'processing', 'refunded'].includes(o.refundStatus)).length
    };
    const tabs = [
      ['all', 'All (' + counts.all + ')'],
      ['pending', 'Pending (' + counts.pending + ')'],
      ['active', 'In progress (' + counts.active + ')'],
      ['completed', 'Completed (' + counts.completed + ')'],
      ['cancelled', 'Cancelled (' + counts.cancelled + ')'],
      ['refunds', 'Refunds (' + counts.refunds + ')']
    ];
    let list = all;
    if (orderTab === 'pending') list = all.filter(o => ['placed', 'awaiting_confirmation'].includes(statusOf(o)));
    else if (orderTab === 'active') list = all.filter(o => ['confirmed', 'preparing', 'ready_for_pickup', 'awaiting_handover', 'out_for_delivery', 'delivered'].includes(statusOf(o)));
    else if (orderTab === 'completed') list = all.filter(o => statusOf(o) === 'completed');
    else if (orderTab === 'cancelled') list = all.filter(o => statusOf(o) === 'cancelled');
    else if (orderTab === 'refunds') list = all.filter(o => ['refund_processing', 'refunded'].includes(statusOf(o)) || ['requested', 'processing', 'refunded'].includes(o.refundStatus));

    const notes = notificationsOf(u.email).slice(0, 5);
    return `<section class="block wrap">
      <div class="acc-head">
        <div><span class="kicker">Order Center</span><h2 style="margin:0">My orders</h2>
        <p style="margin:2px 0 0;color:var(--muted)">Track every order from the store to your hand.</p></div>
      </div>
      ${notes.length ? `<div class="panel ord-notifs"><h3 style="margin:0 0 6px">Recent updates</h3>${notes.map(n => `<div class="ord-notif ${n.read ? '' : 'unread'}"><b>${escHtml(n.title)}</b> <small>${new Date(n.createdAt).toLocaleString('en-PH')}</small><div>${escHtml(n.body)}</div></div>`).join('')}</div>` : ''}
      <div class="tabbar ord-tabs">${tabs.map(([k, l]) => `<button class="tab ${orderTab === k ? 'on' : ''}" type="button" data-ordertab="${k}">${escHtml(l)}</button>`).join('')}</div>
      <div class="panel">
        <div class="ord-tools">
          <input class="input" id="ordSearch" type="search" placeholder="Search order, store, address…" value="${escHtml(orderSearch)}">
          <select class="input" id="ordSort">
            <option value="newest" ${orderSort === 'newest' ? 'selected' : ''}>Newest first</option>
            <option value="oldest" ${orderSort === 'oldest' ? 'selected' : ''}>Oldest first</option>
            <option value="total_high" ${orderSort === 'total_high' ? 'selected' : ''}>Total: high to low</option>
            <option value="total_low" ${orderSort === 'total_low' ? 'selected' : ''}>Total: low to high</option>
          </select>
        </div>
        ${(() => { const l = filteredCustomerOrders(list); return l.length ? `<div class="ord-list">${l.map(o => orderCard(o)).join('')}</div>` : '<p style="color:var(--muted)">No orders in this view yet.</p>'; })()}
      </div>
      <p class="formnote">Order references come from the existing checkout. Line-item lists are not stored by the current checkout, so only the order total, delivery details and instructions are shown. Status tracking uses real order events, not simulated GPS movement.</p>
    </section>`;
  }

  function orderDetail(id) {
    const u = currentUser();
    if (!u) return (typeof portalGate === 'function' ? portalGate('Order detail', 'Sign in to view this order.') : '<div class="panel">Sign in required.</div>');
    const o = findOrder(id);
    if (!o) return `<section class="block wrap"><div class="panel"><h2>Order not found</h2><a class="btn" href="#/orders">Back to orders</a></div></section>`;
    if (!canSee(o, u)) return (typeof portalDenied === 'function' ? portalDenied('Not allowed', 'You cannot view this order.') : '<div class="panel">Not allowed.</div>');
    const st = statusOf(o);
    const seller = canManage(o, u);
    const customer = isCustomerOf(o, u);
    const method = methodOf(o);
    const hist = historyOf(o.id);
    const msgs = messagesOf(o.id);
    const issues = issuesOf(o.id);
    const verifs = verificationsOf(o.id);
    const codeToShow = customer ? (method === 'pickup' ? o.pickupCode : o.deliveryCode) : '';
    const actions = [];
    if (seller) {
      if (['placed', 'awaiting_confirmation'].includes(st)) actions.push(['confirmed', 'Confirm order']);
      if (st === 'confirmed') actions.push(['preparing', 'Start preparing']);
      if (st === 'preparing') {
        if (method === 'pickup') actions.push(['ready_for_pickup', 'Mark ready for pickup']);
        else actions.push(['awaiting_handover', 'Mark awaiting handover']);
      }
      if (st === 'ready_for_pickup' || st === 'awaiting_handover') {
        if (method !== 'pickup') actions.push(['out_for_delivery', 'Mark out for delivery']);
      }
      if (st === 'out_for_delivery') actions.push(['delivered', 'Mark delivered']);
      if (['digital', 'service'].includes(method) && ['placed', 'awaiting_confirmation', 'confirmed'].includes(st)) actions.push(['completed', 'Mark completed']);
      if (['placed', 'awaiting_confirmation', 'confirmed', 'preparing', 'ready_for_pickup', 'awaiting_handover'].includes(st)) actions.push(['cancelled', 'Cancel order']);
    }
    if (customer) {
      if (['placed', 'awaiting_confirmation', 'confirmed'].includes(st)) actions.push(['cancelled', 'Cancel order']);
      if (['delivered', 'ready_for_pickup', 'awaiting_handover'].includes(st) && method !== 'pickup') actions.push(['completed', 'Confirm received']);
    }
    const canVerify = !verifs.length && ['ready_for_pickup', 'awaiting_handover', 'out_for_delivery', 'delivered'].includes(st)
      && (seller || (customer && method === 'pickup' && st === 'ready_for_pickup'));
    return `<section class="block wrap">
      <div class="acc-head">
        <div><span class="kicker">Order tracking</span><h2 style="margin:0">${escHtml(refOf(o))}</h2>
        <p style="margin:2px 0 0;color:var(--muted)">${escHtml(o.storeName)} · ${escHtml(o.date || '')}</p></div>
        <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;align-items:center">${badgeFor(st)}<a class="btn sm line" href="#/orders">All orders</a></div>
      </div>
      <div class="admin-grid">
        <div class="panel">
          <h3 style="margin:0 0 8px">Order details</h3>
          <p><b>Customer:</b> ${escHtml(o.buyerName || '')} ${o.buyerEmail ? '(' + escHtml(o.buyerEmail) + ')' : ''}</p>
          <p><b>Fulfillment:</b> ${escHtml(method)}</p>
          <p><b>Payment status:</b> ${escHtml(o.paymentStatus || 'unpaid')} · <b>Refund:</b> ${escHtml(o.refundStatus || 'none')}</p>
          <p><b>Total:</b> ${escHtml(money(o.total))}${Number(o.fee) ? ' (delivery fee ' + escHtml(money(o.fee)) + ')' : ''}</p>
          <p><b>Drop-off / pickup:</b> ${escHtml(o.address || '')}, ${escHtml(o.town || '')}</p>
          <p><b>Instructions:</b> ${escHtml(o.instructions || o.note || 'None')}</p>
          ${o.cancelReason ? `<p><b>Cancel reason:</b> ${escHtml(o.cancelReason)}</p>` : ''}
          ${codeToShow ? `<div class="ord-code"><span>Your ${escHtml(method === 'pickup' ? 'pickup' : 'delivery')} code</span><b>${escHtml(codeToShow)}</b><small>Show this to the seller or rider at handover.</small></div>` : ''}
          ${actions.length ? `<div class="ord-actions">${actions.map(([to, label]) => `<button class="btn sm ${to === 'cancelled' ? 'line' : ''}" type="button" data-order-action="${to}" data-id="${escHtml(o.id)}">${escHtml(label)}</button>`).join('')}</div>` : ''}
          ${canVerify ? `<form class="ord-form" data-order-verify="${escHtml(o.id)}" data-kind="${escHtml(method === 'pickup' ? 'pickup' : 'delivery')}">
            <label class="field"><span>Enter ${escHtml(method === 'pickup' ? 'pickup' : 'delivery')} verification code</span><input class="input" name="code" inputmode="numeric" maxlength="6" required></label>
            <button class="btn" type="submit">Verify &amp; complete</button>
          </form>` : ''}
          ${verifs.length ? `<p class="formnote">Verified: ${verifs.map(v => escHtml(v.kind) + ' code at ' + new Date(v.verifiedAt).toLocaleString('en-PH')).join(', ')}</p>` : ''}
        </div>
        <div class="panel">
          <h3 style="margin:0 0 8px">Progress timeline</h3>
          ${timelineHtml(o)}
          <p class="formnote">Status-based tracking from real order events. GPS delivery tracking is not active.</p>
        </div>
      </div>
      <div class="admin-grid">
        <div class="panel">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:8px"><h3 style="margin:0">Order messages</h3><button type="button" class="btn sm line" data-mm-order-chat="${escHtml(o.id)}">💬 Open in Messaging Center</button></div>
          <p class="formnote" style="margin:0 0 6px">Order messages here stay with the order. The Messaging Center keeps a real-time conversation history for this order.</p>
          <div class="ord-msgs">${msgs.length ? msgs.map(m => `<div class="ord-msg ${m.senderRole === 'seller' ? 'seller' : 'customer'}"><b>${escHtml(m.senderRole)}:</b> ${escHtml(m.message)} <small>${new Date(m.createdAt).toLocaleString('en-PH')}</small></div>`).join('') : '<p style="color:var(--muted)">No messages yet.</p>'}</div>
          <form class="ord-form" data-order-msg="${escHtml(o.id)}">
            <textarea class="input" name="message" rows="2" maxlength="500" placeholder="Ask about this order…" required></textarea>
            <button class="btn sm" type="submit">Send message</button>
          </form>
        </div>
        <div class="panel">
          <h3 style="margin:0 0 8px">Report an issue</h3>
          ${issues.length ? issues.map(i => `<div class="ord-issue"><b>${escHtml(i.reason)}</b> · ${escHtml(i.status)}<div>${escHtml(i.details)}</div>${i.resolution ? `<small>Resolution: ${escHtml(i.resolution)}</small>` : ''}</div>`).join('') : '<p style="color:var(--muted)">No issues reported.</p>'}
          <form class="ord-form" data-order-issue="${escHtml(o.id)}">
            <select class="input" name="reason">
              <option value="missing_item">Missing item</option>
              <option value="incorrect_item">Incorrect item</option>
              <option value="late_delivery">Late delivery</option>
              <option value="damaged">Damaged order</option>
              <option value="other">Other problem</option>
            </select>
            <textarea class="input" name="details" rows="2" maxlength="400" placeholder="Describe the problem…"></textarea>
            <button class="btn sm" type="submit">Submit issue</button>
          </form>
        </div>
      </div>
      ${seller ? `<div class="panel">
        <h3 style="margin:0 0 8px">Seller internal notes</h3>
        ${notesOf(o.id).length ? notesOf(o.id).map(n => `<div class="ord-note-row"><b>${escHtml(n.authorEmail)}</b> <small>${new Date(n.createdAt).toLocaleString('en-PH')}</small><div>${escHtml(n.note)}</div></div>`).join('') : '<p style="color:var(--muted)">No internal notes.</p>'}
        <form class="ord-form" data-order-note="${escHtml(o.id)}">
          <input class="input" name="note" maxlength="300" placeholder="Internal note (only the seller sees this)" required>
          <button class="btn sm line" type="submit">Add note</button>
        </form>
      </div>` : ''}
    </section>`;
  }

  /* ---------- seller order management center ---------- */
  let sellerTab = 'new';

  function sellerOrders(storeId) {
    const u = currentUser();
    if (!u) return (typeof portalGate === 'function' ? portalGate('Order Management', 'Sign in as a seller to manage orders.') : '<div class="panel">Sign in required.</div>');
    const store = (typeof myStore === 'function' && myStore()) || (isAdmin() ? (state.stores || []).find(s => s.id === storeId) : null);
    if (!store && !isAdmin()) return (typeof portalDenied === 'function' ? portalDenied('Seller order center', 'Only the store owner can manage these orders.') : '<div class="panel">Not allowed.</div>');
    const sid = store ? store.id : (storeId || null);
    const all = allOrders().filter(o => isAdmin() ? (sid ? o.storeId === sid : true) : o.storeId === sid);
    const groups = {
      new: ['placed', 'awaiting_confirmation'],
      preparing: ['confirmed', 'preparing'],
      ready: ['ready_for_pickup', 'awaiting_handover'],
      delivery: ['out_for_delivery', 'delivered'],
      completed: ['completed'],
      cancelled: ['cancelled', 'refund_processing', 'refunded']
    };
    const tabs = [
      ['new', 'Incoming', groups.new], ['preparing', 'Preparing', groups.preparing], ['ready', 'Ready', groups.ready],
      ['delivery', 'Delivery', groups.delivery], ['completed', 'Completed', groups.completed], ['cancelled', 'Cancelled / refund', groups.cancelled]
    ];
    const activeList = (tabs.find(t => t[0] === sellerTab) || tabs[0])[2];
    let list = all.filter(o => activeList.includes(statusOf(o)));
    const q = orderSearch.trim().toLowerCase();
    if (q) list = list.filter(o => [refOf(o), o.buyerName, o.town, o.address, o.note].join(' ').toLowerCase().includes(q));
    if (orderSort === 'oldest') list.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    else if (orderSort === 'total_high') list.sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
    else list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const awaiting = all.filter(o => groups.new.includes(statusOf(o))).length;
    return `<section class="block wrap">
      <div class="acc-head">
        <div><span class="kicker">Seller Order Management</span><h2 style="margin:0">Orders${store ? ' · ' + escHtml(store.name) : ''}</h2>
        <p style="margin:2px 0 0;color:var(--muted)">${awaiting} incoming order${awaiting === 1 ? '' : 's'} need attention.</p></div>
        <div style="margin-left:auto"><a class="btn sm line" href="#/seller">Seller dashboard</a></div>
      </div>
      <div class="tabbar ord-tabs">${tabs.map(([k, l, arr]) => { const n = all.filter(o => arr.includes(statusOf(o))).length; return `<button class="tab ${sellerTab === k ? 'on' : ''}" type="button" data-sellertab="${k}">${escHtml(l)} (${n})</button>`; }).join('')}</div>
      <div class="panel">
        <div class="ord-tools">
          <input class="input" id="ordSearch" type="search" placeholder="Search order, buyer, address…" value="${escHtml(orderSearch)}">
          <select class="input" id="ordSort">
            <option value="newest" ${orderSort === 'newest' ? 'selected' : ''}>Newest first</option>
            <option value="oldest" ${orderSort === 'oldest' ? 'selected' : ''}>Oldest first</option>
            <option value="total_high" ${orderSort === 'total_high' ? 'selected' : ''}>Total: high to low</option>
          </select>
        </div>
        ${list.length ? `<div class="ord-list">${list.map(o => orderCard(o)).join('')}</div>` : '<p style="color:var(--muted)">No orders in this category.</p>'}
      </div>
      <p class="formnote">Sellers can update fulfillment status and add internal notes. Payment records and transaction evidence stay under the existing payment workflow.</p>
    </section>`;
  }

  /* ---------- admin order monitoring ---------- */
  let adminStatusFilter = 'all';
  let adminSearch = '';

  function adminOrders() {
    const u = currentUser();
    if (!u || !isAdmin()) return '<div class="panel">Owner access only.</div>';
    let all = allOrders().slice();
    const q = adminSearch.trim().toLowerCase();
    if (q) all = all.filter(o => [refOf(o), o.id, o.storeName, o.buyerName, o.buyerEmail, o.town, o.address].join(' ').toLowerCase().includes(q));
    if (adminStatusFilter !== 'all') all = all.filter(o => statusOf(o) === adminStatusFilter);
    all.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const openIssues = (state.orderIssues || []).filter(i => i.status !== 'resolved');
    const suspicious = allOrders().filter(o => statusOf(o) === 'cancelled' || ['requested', 'processing'].includes(o.refundStatus) || (o.buyerEmail && allOrders().filter(x => em(x.buyerEmail) === em(o.buyerEmail) && statusOf(x) === 'cancelled').length >= 3));
    const statuses = ['all', 'placed', 'awaiting_confirmation', 'confirmed', 'preparing', 'ready_for_pickup', 'awaiting_handover', 'out_for_delivery', 'delivered', 'completed', 'cancelled', 'refund_processing', 'refunded'];
    return `<div class="panel">
      <h2 style="margin-top:0">Order monitoring</h2>
      <div class="stats">
        <div class="statbox"><b>${allOrders().length}</b><small>total orders</small></div>
        <div class="statbox"><b>${allOrders().filter(o => ACTIVE.includes(statusOf(o))).length}</b><small>active</small></div>
        <div class="statbox"><b>${allOrders().filter(o => statusOf(o) === 'cancelled').length}</b><small>cancelled</small></div>
        <div class="statbox"><b>${openIssues.length}</b><small>open issues</small></div>
      </div>
      <div class="ord-tools">
        <input class="input" id="ordAdminSearch" type="search" placeholder="Search ref, buyer, store…" value="${escHtml(adminSearch)}">
        <select class="input" id="ordAdminStatus">${statuses.map(s => `<option value="${s}" ${adminStatusFilter === s ? 'selected' : ''}>${s === 'all' ? 'All statuses' : escHtml(LABEL[s] || s)}</option>`).join('')}</select>
      </div>
      ${all.length ? `<table class="table"><thead><tr><th>Ref</th><th>Store</th><th>Buyer</th><th>Status</th><th>Payment</th><th>Total</th><th></th></tr></thead><tbody>
        ${all.slice(0, 100).map(o => `<tr>
          <td>${escHtml(refOf(o))}<br><small>${escHtml(o.date || '')}</small></td>
          <td>${escHtml(o.storeName)}</td>
          <td>${escHtml(o.buyerName)}<br><small>${escHtml(o.buyerEmail || '')}</small></td>
          <td>${badgeFor(statusOf(o))}</td>
          <td>${escHtml(o.paymentStatus || 'unpaid')}${o.refundStatus && o.refundStatus !== 'none' ? '<br><small>refund: ' + escHtml(o.refundStatus) + '</small>' : ''}</td>
          <td>${escHtml(money(o.total))}</td>
          <td><a class="btn sm line" href="#/order/${encodeURIComponent(o.id)}">Open</a></td>
        </tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No orders match this filter.</p>'}
    </div>
    <div class="panel">
      <h3 style="margin-top:0">Reported order issues (${openIssues.length})</h3>
      ${openIssues.length ? openIssues.map(i => `<div class="admin-item">
        <div class="info"><b>${escHtml(refOf(findOrder(i.orderId) || { id: i.orderId }))} · ${escHtml(i.reason)}</b>
          <p>${escHtml(i.details)}</p><p>${escHtml(i.reporterEmail)} · ${new Date(i.createdAt).toLocaleString('en-PH')}</p></div>
        <div class="acts"><button class="btn sm" type="button" data-order-resolve="${escHtml(i.id)}">Resolve</button></div>
      </div>`).join('') : '<p style="color:var(--muted)">No open issues.</p>'}
    </div>
    <div class="panel">
      <h3 style="margin-top:0">Cancellation &amp; refund watch</h3>
      ${suspicious.length ? `<table class="table"><thead><tr><th>Ref</th><th>Buyer</th><th>Status</th><th>Refund</th><th>Reason</th></tr></thead><tbody>
        ${suspicious.slice(0, 50).map(o => `<tr><td><a href="#/order/${encodeURIComponent(o.id)}">${escHtml(refOf(o))}</a></td><td>${escHtml(o.buyerEmail || o.buyerName)}</td><td>${badgeFor(statusOf(o))}</td><td>${escHtml(o.refundStatus || 'none')}</td><td>${escHtml(o.cancelReason || '')}</td></tr>`).join('')}
      </tbody></table>` : '<p style="color:var(--muted)">No cancellations or refunds to review.</p>'}
    </div>
    <div class="panel">
      <h3 style="margin-top:0">Audit log (latest status events)</h3>
      ${(() => { const h = (state.orderHistory || []).slice(-20).reverse(); return h.length ? `<table class="table"><thead><tr><th>Order</th><th>Event</th><th>Actor</th><th>When</th></tr></thead><tbody>${h.map(x => `<tr><td>${escHtml(refOf(findOrder(x.orderId) || { id: x.orderId }))}</td><td>${escHtml((LABEL[x.fromStatus] || x.fromStatus || '—') + ' → ' + (LABEL[x.toStatus] || x.toStatus))}</td><td>${escHtml(x.actorRole)} ${escHtml(x.actorEmail)}</td><td>${escHtml(new Date(x.createdAt).toLocaleString('en-PH'))}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No order history yet.</p>'; })()}
    </div>`;
  }

  /* ---------- analytics (real order records only) ---------- */
  function sellerInsights(storeId) {
    const all = allOrders().filter(o => !storeId || o.storeId === storeId);
    const completed = all.filter(o => statusOf(o) === 'completed');
    const cancelled = all.filter(o => statusOf(o) === 'cancelled');
    const awaiting = all.filter(o => ['placed', 'awaiting_confirmation'].includes(statusOf(o)));
    const preparing = all.filter(o => ['confirmed', 'preparing'].includes(statusOf(o)));
    const ready = all.filter(o => ['ready_for_pickup', 'awaiting_handover'].includes(statusOf(o)));
    const issues = (state.orderIssues || []).filter(i => all.some(o => String(o.id) === String(i.orderId)));
    const rate = all.length ? Math.round((completed.length / all.length) * 100) : 0;
    // Average preparation time: only from real history timestamps (confirmed -> ready/out).
    const prepMinutes = (() => {
      const spans = [];
      completed.forEach(o => {
        const h = historyOf(o.id);
        const a = h.find(x => x.toStatus === 'confirmed');
        const b = h.find(x => ['ready_for_pickup', 'awaiting_handover', 'out_for_delivery'].includes(x.toStatus));
        if (a && b) { const ms = new Date(b.createdAt) - new Date(a.createdAt); if (ms > 0) spans.push(ms / 60000); }
      });
      if (!spans.length) return null;
      return Math.round(spans.reduce((x, y) => x + y, 0) / spans.length);
    })();
    const fulfilMinutes = (() => {
      const spans = [];
      completed.forEach(o => {
        const h = historyOf(o.id);
        const a = h.find(x => x.toStatus === 'placed');
        const b = h.find(x => x.toStatus === 'completed');
        if (a && b) { const ms = new Date(b.createdAt) - new Date(a.createdAt); if (ms > 0) spans.push(ms / 60000); }
      });
      if (!spans.length) return null;
      return Math.round(spans.reduce((x, y) => x + y, 0) / spans.length);
    })();
    return `<div class="panel" style="margin-bottom:12px">
      <h3 style="margin:0 0 8px">Order operations</h3>
      <div class="stats">
        <div class="statbox"><b>${all.length}</b><small>incoming orders</small></div>
        <div class="statbox"><b>${awaiting.length}</b><small>awaiting confirmation</small></div>
        <div class="statbox"><b>${preparing.length}</b><small>being prepared</small></div>
        <div class="statbox"><b>${ready.length}</b><small>ready for handover</small></div>
        <div class="statbox"><b>${rate}%</b><small>completion rate</small></div>
        <div class="statbox"><b>${all.length ? Math.round((cancelled.length / all.length) * 100) : 0}%</b><small>cancellation rate</small></div>
        <div class="statbox"><b>${issues.length}</b><small>reported issues</small></div>
        <div class="statbox"><b>${prepMinutes == null ? '—' : prepMinutes + ' min'}</b><small>avg prep time</small></div>
        <div class="statbox"><b>${fulfilMinutes == null ? '—' : fulfilMinutes + ' min'}</b><small>avg fulfillment time</small></div>
      </div>
      <p class="formnote">Average times show "—" until real status events exist. No times are estimated.</p>
    </div>`;
  }

  function adminSummary() {
    const all = allOrders();
    return {
      total: all.length,
      active: all.filter(o => ACTIVE.includes(statusOf(o))).length,
      cancelled: all.filter(o => statusOf(o) === 'cancelled').length,
      openIssues: (state.orderIssues || []).filter(i => i.status !== 'resolved').length
    };
  }

  /* ---------- event wiring ---------- */
  function roleForOrder(o, u) {
    if (isAdmin()) return 'admin';
    if (isSellerOf(o, u)) return 'seller';
    if (isCustomerOf(o, u)) return 'customer';
    return '';
  }

  document.addEventListener('click', e => {
    const t = e.target;
    const tab = t.closest && t.closest('[data-ordertab]');
    if (tab) { orderTab = tab.dataset.ordertab; if (typeof render === 'function') render(); return; }
    const stab = t.closest && t.closest('[data-sellertab]');
    if (stab) { sellerTab = stab.dataset.sellertab; if (typeof render === 'function') render(); return; }
    const act = t.closest && t.closest('[data-order-action]');
    if (act) {
      const u = currentUser(); if (!u) return;
      const o = findOrder(act.dataset.id); if (!o) return;
      const role = roleForOrder(o, u); if (!role) { if (typeof toast === 'function') toast('You cannot manage this order.', 'bad'); return; }
      const to = act.dataset.orderAction;
      let note = '';
      if (to === 'cancelled') {
        note = (typeof prompt === 'function' ? prompt('Cancel reason (optional):', '') : '') || '';
      }
      if (to === 'completed' && ['pickup', 'delivery'].includes(methodOf(o)) && role !== 'customer') {
        const code = typeof prompt === 'function' ? prompt('Enter the verification code:', '') : '';
        const res = verifyAndComplete(o, u, role, code);
        if (typeof toast === 'function') toast(res.ok ? 'Order verified and completed.' : res.reason, res.ok ? 'ok' : 'bad');
        if (res.ok && typeof render === 'function') render();
        return;
      }
      const res = applyStatus(o, to, u, role, note);
      if (res.ok && typeof save === 'function') save();
      if (typeof toast === 'function') toast(res.ok ? 'Order updated: ' + (LABEL[to] || to) : res.reason, res.ok ? 'ok' : 'bad');
      if (res.ok && typeof render === 'function') render();
      return;
    }
    const res = t.closest && t.closest('[data-order-resolve]');
    if (res) {
      const u = currentUser(); if (!u || !isAdmin()) return;
      const note = (typeof prompt === 'function' ? prompt('Resolution note:', '') : '') || '';
      if (resolveIssue(res.dataset.orderResolve, u, note) && typeof toast === 'function') toast('Issue resolved.', 'ok');
      if (typeof render === 'function') render();
    }
  });

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'ordSearch') { orderSearch = t.value || ''; return; }
    if (t.id === 'ordAdminSearch') { adminSearch = t.value || ''; if (typeof render === 'function') render(); return; }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'ordSort') { orderSort = t.value || 'newest'; if (typeof render === 'function') render(); return; }
    if (t.id === 'ordAdminStatus') { adminStatusFilter = t.value || 'all'; if (typeof render === 'function') render(); }
  });

  document.addEventListener('submit', e => {
    const form = e.target;
    if (!form || !form.dataset) return;
    if (form.dataset.orderMsg) {
      e.preventDefault(); const u = currentUser(); if (!u) return;
      const o = findOrder(form.dataset.orderMsg); if (!o || !canSee(o, u)) return;
      const role = roleForOrder(o, u) || 'customer';
      const fd = new FormData(form);
      if (addMessage(o.id, u, role, fd.get('message'))) {
        if (typeof toast === 'function') toast('Message sent.', 'ok');
        if (typeof render === 'function') render();
      }
      return;
    }
    if (form.dataset.orderIssue) {
      e.preventDefault(); const u = currentUser(); if (!u) return;
      const o = findOrder(form.dataset.orderIssue); if (!o || !canSee(o, u)) return;
      const fd = new FormData(form);
      if (addIssue(o.id, u, roleForOrder(o, u) || 'customer', fd.get('reason'), fd.get('details'))) {
        if (typeof toast === 'function') toast('Issue reported.', 'ok');
        if (typeof render === 'function') render();
      }
      return;
    }
    if (form.dataset.orderNote) {
      e.preventDefault(); const u = currentUser(); if (!u) return;
      const o = findOrder(form.dataset.orderNote); if (!o || !canManage(o, u)) return;
      const fd = new FormData(form);
      if (addNote(o.id, u, fd.get('note'))) {
        if (typeof toast === 'function') toast('Internal note added.', 'ok');
        if (typeof render === 'function') render();
      }
      return;
    }
    if (form.dataset.orderVerify) {
      e.preventDefault(); const u = currentUser(); if (!u) return;
      const o = findOrder(form.dataset.orderVerify); if (!o || !canSee(o, u)) return;
      const role = roleForOrder(o, u); if (!role) return;
      const fd = new FormData(form);
      const res = verifyAndComplete(o, u, role, fd.get('code'));
      if (typeof toast === 'function') toast(res.ok ? 'Order verified and completed.' : res.reason, res.ok ? 'ok' : 'bad');
      if (res.ok && typeof render === 'function') render();
    }
  });

  return {
    customerOrders, orderDetail, sellerOrders, adminOrders,
    sellerInsights, adminSummary, onOrderCreated,
    statusOf, refOf, applyStatus, verifyAndComplete,
    addMessage, addIssue, resolveIssue, addNote,
    historyOf, issuesOf, messagesOf, notificationsOf, verificationsOf, notesOf, allowedNext
  };
})();
