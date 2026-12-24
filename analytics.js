// MorionMarket — Phase 6 Smart Business Analytics, Sales Intelligence & Performance Dashboard.
// Additive module. Exposes MMAnalytics.

window.MMAnalytics = (function () {
  let _range = '30d';
  let _customFrom = '';
  let _customTo = '';
  const norm = (e) => (typeof normEmail === 'function' ? normEmail(e) : String(e || '').trim().toLowerCase());
  const uidl = (p) => (typeof newUuid === 'function' ? newUuid() : (typeof uid === 'function' ? uid(p) : p + Math.random().toString(36).slice(2, 8)));
  function escHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function now() { return new Date(); }
  function dayKey(d) { return String(d || '').slice(0, 10); }
  function peso(n) { return '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

  const RANGES = {
    today: 'Today',
    yesterday: 'Yesterday',
    '7d': 'Last 7 days',
    '30d': 'Last 30 days',
    '90d': 'Last 90 days',
    month: 'This month',
    lastmonth: 'Last month',
    year: 'This year',
    all: 'All time'
  };

  function rangeBounds(rangeKey, customFrom, customTo) {
    const t = new Date();
    const y = t.getFullYear(), m = t.getMonth();
    let from = null, to = null;
    const fmt = (d) => d.toISOString().slice(0, 10);
    if (rangeKey === 'today') { from = to = fmt(t); }
    else if (rangeKey === 'yesterday') { const d = new Date(t); d.setDate(d.getDate() - 1); from = to = fmt(d); }
    else if (rangeKey === '7d') { const d = new Date(t); d.setDate(d.getDate() - 6); from = fmt(d); to = fmt(t); }
    else if (rangeKey === '30d') { const d = new Date(t); d.setDate(d.getDate() - 29); from = fmt(d); to = fmt(t); }
    else if (rangeKey === '90d') { const d = new Date(t); d.setDate(d.getDate() - 89); from = fmt(d); to = fmt(t); }
    else if (rangeKey === 'month') { from = fmt(new Date(y, m, 1)); to = fmt(new Date(y, m + 1, 0)); }
    else if (rangeKey === 'lastmonth') { from = fmt(new Date(y, m - 1, 1)); to = fmt(new Date(y, m, 0)); }
    else if (rangeKey === 'year') { from = fmt(new Date(y, 0, 1)); to = fmt(new Date(y, 11, 31)); }
    else if (rangeKey === 'custom') { from = customFrom || null; to = customTo || null; }
    else { from = null; to = null; } // all
    return { from, to };
  }

  function inRange(dateStr, from, to) {
    const d = dayKey(dateStr);
    if (!d) return false;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  }

  function deliveriesForStore(storeId) {
    return (state.deliveries || []).filter(d => !storeId || d.storeId === storeId);
  }

  function completedDeliveries(storeId, from, to) {
    return deliveriesForStore(storeId).filter(d => d.status === 'delivered' && inRange(d.date, from, to));
  }

  function sellerMetrics(storeId, rangeKey, customFrom, customTo) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    const all = deliveriesForStore(storeId).filter(d => inRange(d.date, from, to));
    const completed = all.filter(d => d.status === 'delivered');
    const totalSales = completed.reduce((s, d) => s + (Number(d.total) || 0), 0);
    const totalOrders = completed.length;
    const totalCustomers = new Set(completed.map(d => norm(d.buyerEmail))).size;
    const avgOrderValue = totalOrders ? totalSales / totalOrders : 0;
    const pending = all.filter(d => d.status === 'requested' || d.status === 'accepted' || d.status === 'picked').length;
    const cancelled = all.filter(d => d.status === 'cancelled').length;
    // discounts from coupon redemptions
    const reds = (state.couponRedemptions || []).filter(r => (!storeId || r.storeId === storeId) && inRange(r.redeemedAt, from, to));
    const discountTotal = reds.reduce((s, r) => s + (Number(r.discountApplied) || 0), 0);
    // customers new vs returning
    const allCompleted = deliveriesForStore(storeId).filter(d => d.status === 'delivered');
    const firstByCustomer = {};
    allCompleted.forEach(d => {
      const em = norm(d.buyerEmail);
      if (!firstByCustomer[em] || String(d.date) < String(firstByCustomer[em])) firstByCustomer[em] = d.date;
    });
    let newCustomers = 0, returningCustomers = 0;
    const inRangeCustomers = new Set(completed.map(d => norm(d.buyerEmail)));
    inRangeCustomers.forEach(em => {
      if (firstByCustomer[em] && inRange(firstByCustomer[em], from, to)) newCustomers++;
      else returningCustomers++;
    });
    // repeat purchase frequency
    const freqMap = {};
    completed.forEach(d => { const em = norm(d.buyerEmail); freqMap[em] = (freqMap[em] || 0) + 1; });
    const repeatBuyers = Object.values(freqMap).filter(n => n > 1).length;
    const avgFreq = totalCustomers ? (totalOrders / totalCustomers) : 0;
    // storefront visits
    const scans = (state.qrScans || []).filter(q => (!storeId || q.storeId === storeId) && inRange(q.scannedAt, from, to));
    const uniqueVisitors = new Set(scans.map(q => q.visitorHash || q.device)).size;
    const events = (state.analyticsEvents || []).filter(e => (!storeId || e.storeId === storeId) && inRange(e.createdAt, from, to));
    const productViews = events.filter(e => e.eventType === 'product_view').length;
    const productClicks = events.filter(e => e.eventType === 'product_click').length;
    // ratings
    const reviews = (state.reviews || state.productReviews || []).filter(r => (!storeId || r.storeId === storeId) && inRange(r.createdAt || r.created_at || r.date, from, to));
    const avgRating = reviews.length ? (reviews.reduce((s, r) => s + (Number(r.stars) || 0), 0) / reviews.length) : 0;
    // promotions
    const promos = (state.promotions || []).filter(p => (!storeId || p.storeId === storeId));
    const activePromos = promos.filter(p => p.status === 'active').length;
    const promoReds = reds.length;
    return {
      totalSales, totalOrders, totalCustomers, avgOrderValue, pending, cancelled,
      discountTotal, netSales: totalSales - discountTotal,
      newCustomers, returningCustomers, repeatBuyers, avgFreq,
      storefrontVisits: scans.length, uniqueVisitors, productViews, productClicks,
      avgRating, reviewCount: reviews.length,
      activePromos, promoRedemptions: promoReds,
      deliveryFeeTotal: completed.reduce((s, d) => s + (Number(d.fee) || 0), 0)
    };
  }

  function salesByDay(storeId, rangeKey, customFrom, customTo) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    const completed = completedDeliveries(storeId, from, to);
    const map = {};
    completed.forEach(d => { const k = dayKey(d.date); map[k] = (map[k] || 0) + (Number(d.total) || 0); });
    const keys = Object.keys(map).sort();
    return keys.map(k => ({ date: k, amount: map[k] }));
  }

  function salesByTown(storeId, rangeKey, customFrom, customTo) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    const completed = completedDeliveries(storeId, from, to);
    const map = {};
    completed.forEach(d => { const t = d.town || 'Unknown'; map[t] = (map[t] || 0) + (Number(d.total) || 0); });
    return Object.keys(map).map(k => ({ town: k, amount: map[k] })).sort((a, b) => b.amount - a.amount);
  }

  function topCustomers(storeId, rangeKey, customFrom, customTo, limit) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    const completed = completedDeliveries(storeId, from, to);
    const map = {};
    completed.forEach(d => {
      const em = norm(d.buyerEmail);
      if (!map[em]) map[em] = { email: em, name: d.buyerName, orders: 0, total: 0 };
      map[em].orders++;
      map[em].total += Number(d.total) || 0;
    });
    return Object.values(map).sort((a, b) => b.total - a.total).slice(0, limit || 10);
  }

  function customerInsights(storeId, rangeKey, customFrom, customTo) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    const completed = completedDeliveries(storeId, from, to);
    const allCompleted = deliveriesForStore(storeId).filter(d => d.status === 'delivered');
    const firstByCustomer = {};
    allCompleted.forEach(d => {
      const em = norm(d.buyerEmail);
      if (!firstByCustomer[em] || String(d.date) < String(firstByCustomer[em])) firstByCustomer[em] = d.date;
    });
    const inRangeCustomers = new Set(completed.map(d => norm(d.buyerEmail)));
    const newC = [], retC = [];
    inRangeCustomers.forEach(em => {
      if (firstByCustomer[em] && inRange(firstByCustomer[em], from, to)) newC.push(em);
      else retC.push(em);
    });
    // purchase frequency distribution
    const freqMap = {};
    completed.forEach(d => { const em = norm(d.buyerEmail); freqMap[em] = (freqMap[em] || 0) + 1; });
    const dist = {};
    Object.values(freqMap).forEach(n => { dist[n] = (dist[n] || 0) + 1; });
    return { newCustomers: newC.length, returningCustomers: retC.length, frequencyDist: dist, topCustomers: topCustomers(storeId, rangeKey, customFrom, customTo, 5) };
  }

  function promotionAnalytics(storeId, rangeKey, customFrom, customTo) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    const promos = (state.promotions || []).filter(p => !storeId || p.storeId === storeId);
    const reds = (state.couponRedemptions || []).filter(r => (!storeId || r.storeId === storeId) && inRange(r.redeemedAt, from, to));
    const evs = (state.campaignEvents || []).filter(e => {
      const promo = promos.find(p => p.id === e.promotionId);
      return promo && inRange(e.createdAt, from, to);
    });
    return promos.map(p => {
      const pres = reds.filter(r => r.promotionId === p.id);
      const pevs = evs.filter(e => e.promotionId === p.id);
      const impressions = pevs.filter(e => e.eventType === 'impression').length;
      const clicks = pevs.filter(e => e.eventType === 'click' || e.eventType === 'view').length;
      const applies = pevs.filter(e => e.eventType === 'apply').length;
      const redemptions = pres.length;
      const discountTotal = pres.reduce((s, r) => s + (Number(r.discountApplied) || 0), 0);
      const conversion = clicks > 0 ? (redemptions / clicks) : 0;
      return {
        id: p.id, name: p.name, status: p.status, type: p.type,
        impressions, clicks, applies, redemptions, discountTotal,
        conversionRate: Math.round(conversion * 1000) / 1000
      };
    });
  }

  function storefrontAnalytics(storeId, rangeKey, customFrom, customTo) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    const scans = (state.qrScans || []).filter(q => (!storeId || q.storeId === storeId) && inRange(q.scannedAt, from, to));
    const uniqueVisitors = new Set(scans.map(q => q.visitorHash || q.device)).size;
    const bySource = {};
    scans.forEach(q => { const s = q.source || 'qr'; bySource[s] = (bySource[s] || 0) + 1; });
    const events = (state.analyticsEvents || []).filter(e => (!storeId || e.storeId === storeId) && inRange(e.createdAt, from, to));
    const productViews = events.filter(e => e.eventType === 'product_view').length;
    const productClicks = events.filter(e => e.eventType === 'product_click').length;
    // attributed purchases: deliveries whose buyer had a scan? We can't reliably attribute; report scans only.
    return { visits: scans.length, uniqueVisitors, bySource, productViews, productClicks };
  }

  function marketplaceMetrics(rangeKey, customFrom, customTo) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    const completed = (state.deliveries || []).filter(d => d.status === 'delivered' && inRange(d.date, from, to));
    const totalSales = completed.reduce((s, d) => s + (Number(d.total) || 0), 0);
    const totalOrders = completed.length;
    const totalCustomers = new Set(completed.map(d => norm(d.buyerEmail))).size;
    const totalSellers = new Set((state.stores || []).map(s => s.ownerEmail)).size;
    const activeSellers = new Set((state.stores || []).filter(s => !s.hidden && !s.paused).map(s => s.ownerEmail)).size;
    const totalProducts = (state.stores || []).reduce((s, st) => s + ((st.products || []).length), 0);
    const totalStores = (state.stores || []).length;
    const publishedStores = (state.stores || []).filter(s => s.storefront && s.storefront.status === 'published').length;
    const activePromos = (state.promotions || []).filter(p => p.status === 'active').length;
    const scans = (state.qrScans || []).filter(q => inRange(q.scannedAt, from, to));
    const reviews = (state.reviews || []).filter(r => inRange(r.created_at || r.createdAt || r.date, from, to));
    const avgRating = reviews.length ? (reviews.reduce((s, r) => s + (Number(r.stars) || 0), 0) / reviews.length) : 0;
    // category breakdown
    const catMap = {};
    completed.forEach(d => {
      const st = (state.stores || []).find(x => x.id === d.storeId);
      const c = st ? st.cat : 'other';
      catMap[c] = (catMap[c] || 0) + (Number(d.total) || 0);
    });
    const byCategory = Object.keys(catMap).map(k => ({ category: k, amount: catMap[k] })).sort((a, b) => b.amount - a.amount);
    return {
      totalSales, totalOrders, totalCustomers, totalSellers, activeSellers,
      totalProducts, totalStores, publishedStores, activePromos,
      storefrontVisits: scans.length, reviewCount: reviews.length, avgRating,
      byCategory
    };
  }

  function computeAlerts(storeId) {
    const alerts = [];
    const m = sellerMetrics(storeId, '30d');
    // low stock: not supported (no inventory data) — skip
    // promotion ending soon
    const soon = (state.promotions || []).filter(p => p.storeId === storeId && p.status === 'active' && p.endAt);
    const nowT = now();
    soon.forEach(p => {
      const end = new Date(p.endAt);
      const days = (end - nowT) / 86400000;
      if (days >= 0 && days <= 3) alerts.push({ type: 'promo_ending', severity: 'warning', message: `Promotion "${p.name}" ends in ${Math.ceil(days)} day(s).` });
    });
    // new feedback
    const fb = (state.customerFeedback || []).filter(f => f.storeId === storeId && (f.status === 'submitted' || f.status === 'in_review'));
    if (fb.length) alerts.push({ type: 'feedback_pending', severity: 'info', message: `${fb.length} customer feedback item(s) need attention.` });
    // rating decline
    if (m.avgRating > 0 && m.avgRating < 3.5) alerts.push({ type: 'rating_low', severity: 'warning', message: `Average rating is ${m.avgRating.toFixed(1)} — consider improvements.` });
    // sales decline vs previous month (simple)
    const cur = sellerMetrics(storeId, 'month');
    const last = sellerMetrics(storeId, 'lastmonth');
    if (last.totalSales > 0 && cur.totalSales < last.totalSales * 0.8) alerts.push({ type: 'sales_decline', severity: 'warning', message: 'Sales declined more than 20% vs last month.' });
    if (last.totalSales > 0 && cur.totalSales > last.totalSales * 1.2) alerts.push({ type: 'sales_growth', severity: 'success', message: 'Sales grew more than 20% vs last month.' });
    return alerts;
  }

  function recordEvent(storeId, type, meta) {
    const e = {
      id: uidl('ae'),
      storeId, eventType: type,
      customerEmail: meta && meta.customerEmail ? norm(meta.customerEmail) : null,
      productId: (meta && meta.productId) || null,
      source: (meta && meta.source) || null,
      metadata: meta || {},
      createdAt: new Date().toISOString()
    };
    state.analyticsEvents = state.analyticsEvents || [];
    state.analyticsEvents.unshift(e);
    if (state.analyticsEvents.length > 10000) state.analyticsEvents.length = 10000;
    if (typeof save === 'function') save();
    return e;
  }

  function createAlert(storeId, alertType, severity, message, meta) {
    const a = {
      id: uidl('ba'),
      storeId, alertType, severity: severity || 'info', message,
      metadata: meta || {}, read: false, createdAt: new Date().toISOString()
    };
    state.businessAlerts = state.businessAlerts || [];
    state.businessAlerts.unshift(a);
    if (typeof save === 'function') save();
    return a;
  }

  function exportCSV(storeId, type, rangeKey, customFrom, customTo) {
    const { from, to } = rangeBounds(rangeKey, customFrom, customTo);
    let rows = [], header = [];
    if (type === 'sales') {
      header = ['Date', 'Orders', 'Sales'];
      const series = salesByDay(storeId, rangeKey, customFrom, customTo);
      // add order counts
      const { from: f, to: t } = rangeBounds(rangeKey, customFrom, customTo);
      const completed = completedDeliveries(storeId, f, t);
      const countMap = {};
      completed.forEach(d => { const k = dayKey(d.date); countMap[k] = (countMap[k] || 0) + 1; });
      rows = series.map(s => [s.date, countMap[s.date] || 0, s.amount]);
    } else if (type === 'customers') {
      header = ['Email', 'Name', 'Orders', 'Total'];
      rows = topCustomers(storeId, rangeKey, customFrom, customTo, 1000).map(c => [c.email, c.name, c.orders, c.total]);
    } else if (type === 'promotions') {
      header = ['Promotion', 'Status', 'Type', 'Impressions', 'Clicks', 'Redemptions', 'Discount Total', 'Conversion'];
      rows = promotionAnalytics(storeId, rangeKey, customFrom, customTo).map(p => [p.name, p.status, p.type, p.impressions, p.clicks, p.redemptions, p.discountTotal, p.conversionRate]);
    } else if (type === 'storefront') {
      header = ['Source', 'Visits'];
      const sa = storefrontAnalytics(storeId, rangeKey, customFrom, customTo);
      rows = Object.keys(sa.bySource).map(k => [k, sa.bySource[k]]);
    }
    const csv = [header.join(',')].concat(rows.map(r => r.map(v => {
      const s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(','))).join('\n');
    // record
    try {
      const u = (typeof currentUser === 'function') ? currentUser() : null;
      const rec = { id: uidl('rr'), storeId: storeId || null, reportType: type, requestedBy: u ? u.email : '', dateFrom: from, dateTo: to, createdAt: new Date().toISOString() };
      state.reportRecords = state.reportRecords || [];
      state.reportRecords.unshift(rec);
      if (typeof save === 'function') save();
    } catch (e) {}
    return csv;
  }

  function downloadCSV(filename, csv) {
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function rangeSelectorHtml(selected, prefix) {
    const p = prefix || 'an';
    const sel = selected || _range;
    let html = `<select id="${p}Range" style="padding:6px;border-radius:6px;border:1px solid var(--border, #ddd)">
      ${Object.keys(RANGES).map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${RANGES[k]}</option>`).join('')}
      <option value="custom" ${sel === 'custom' ? 'selected' : ''}>Custom range</option>
    </select>`;
    if (sel === 'custom') {
      html += ` <input type="date" id="${p}From" value="${_customFrom}" style="padding:6px;border-radius:6px;border:1px solid var(--border,#ddd)"> <input type="date" id="${p}To" value="${_customTo}" style="padding:6px;border-radius:6px;border:1px solid var(--border,#ddd)">`;
    }
    return html;
  }

  function barChartHtml(series, labelKey, valueKey, maxBars) {
    const data = (series || []).slice(0, maxBars || 12);
    if (!data.length) return '<p style="color:var(--muted)">No data.</p>';
    const max = Math.max.apply(null, data.map(d => Number(d[valueKey]) || 0)) || 1;
    return `<div style="display:flex;flex-direction:column;gap:4px">
      ${data.map(d => {
        const v = Number(d[valueKey]) || 0;
        const w = Math.round((v / max) * 100);
        return `<div style="display:flex;align-items:center;gap:8px;font-size:12px">
          <div style="width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(d[labelKey])}</div>
          <div style="flex:1;background:#eee;border-radius:4px;height:14px;overflow:hidden"><div style="width:${w}%;background:var(--accent,#2563eb);height:100%"></div></div>
          <div style="width:80px;text-align:right">${peso(v)}</div>
        </div>`;
      }).join('')}
    </div>`;
  }

  function sellerDashboard(storeId) {
    const sid = storeId || (typeof myStore === 'function' && myStore() ? myStore().id : null);
    if (!sid) return `<section class="block wrap"><div class="panel"><p>No store selected.</p></div></section>`;
    const store = (state.stores || []).find(s => s.id === sid);
    const rangeKey = _range;
    const m = sellerMetrics(sid, rangeKey, _customFrom, _customTo);
    const series = salesByDay(sid, rangeKey, _customFrom, _customTo);
    const towns = salesByTown(sid, rangeKey, _customFrom, _customTo);
    const ci = customerInsights(sid, rangeKey, _customFrom, _customTo);
    const sa = storefrontAnalytics(sid, rangeKey, _customFrom, _customTo);
    const pa = promotionAnalytics(sid, rangeKey, _customFrom, _customTo);
    const alerts = computeAlerts(sid);
    const topCust = topCustomers(sid, rangeKey, _customFrom, _customTo, 5);

    const maxBar = Math.max.apply(null, series.map(s => s.amount)) || 1;
    const bars = series.map(s => {
      const h = Math.round((s.amount / maxBar) * 100);
      return `<div style="display:inline-block;width:14px;margin:0 1px;background:var(--accent,#2563eb);height:${Math.max(2, h)}px;vertical-align:bottom" title="${escHtml(s.date)}: ${peso(s.amount)}"></div>`;
    }).join('');

    return `<section class="block wrap">
      <div class="block-head"><span class="kicker">Analytics</span><h2>Business Intelligence Dashboard</h2><p>Performance for ${escHtml(store ? store.name : sid)}.</p></div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center">
        ${rangeSelectorHtml(_range, 'an')}
        <button class="btn sm" id="anRefresh">Refresh</button>
        <button class="btn sm line" data-an-export="sales">Export sales CSV</button>
        <button class="btn sm line" data-an-export="customers">Export customers CSV</button>
        <button class="btn sm line" data-an-export="promotions">Export promotions CSV</button>
      </div>

      ${typeof MMOrders === 'object' && typeof MMOrders.sellerInsights === 'function' ? MMOrders.sellerInsights(sid) : ''}

      ${alerts.length ? `<div class="panel" style="margin-bottom:12px;background:#fff7ea">
        <h3 style="margin:0 0 6px">Business alerts</h3>
        ${alerts.map(a => `<div style="padding:4px 0;font-size:13px"><b>${escHtml(a.severity.toUpperCase())}</b> — ${escHtml(a.message)}</div>`).join('')}
      </div>` : ''}

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px">
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Total sales</div><div style="font-size:20px;font-weight:700">${peso(m.totalSales)}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Completed orders</div><div style="font-size:20px;font-weight:700">${m.totalOrders}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Customers</div><div style="font-size:20px;font-weight:700">${m.totalCustomers}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Avg order value</div><div style="font-size:20px;font-weight:700">${peso(m.avgOrderValue)}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Pending orders</div><div style="font-size:20px;font-weight:700">${m.pending}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Discounts given</div><div style="font-size:20px;font-weight:700">${peso(m.discountTotal)}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Net sales</div><div style="font-size:20px;font-weight:700">${peso(m.netSales)}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Storefront visits</div><div style="font-size:20px;font-weight:700">${m.storefrontVisits}</div><div style="font-size:11px;color:var(--muted)">unique ${m.uniqueVisitors}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Avg rating</div><div style="font-size:20px;font-weight:700">${m.avgRating ? m.avgRating.toFixed(1) : '—'}</div><div style="font-size:11px;color:var(--muted)">${m.reviewCount} reviews</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Active promotions</div><div style="font-size:20px;font-weight:700">${m.activePromos}</div></div>
      </div>

      <div class="panel" style="margin-bottom:12px">
        <h3 style="margin:0 0 8px">Sales trend</h3>
        <div style="height:120px;display:flex;align-items:flex-end;gap:2px;border-bottom:1px solid #ddd;padding-bottom:2px">
          ${bars || '<span style="color:var(--muted)">No sales data.</span>'}
        </div>
        <div style="font-size:11px;color:var(--muted);margin-top:4px">${series.length} day(s) with sales</div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin-bottom:12px">
        <div class="panel">
          <h3 style="margin:0 0 8px">Sales by town</h3>
          ${barChartHtml(towns, 'town', 'amount', 8)}
        </div>
        <div class="panel">
          <h3 style="margin:0 0 8px">Customer insights</h3>
          <div style="font-size:13px">
            <div>New customers: <b>${ci.newCustomers}</b></div>
            <div>Returning customers: <b>${ci.returningCustomers}</b></div>
            <div>Repeat buyers: <b>${m.repeatBuyers}</b></div>
            <div>Avg purchase frequency: <b>${m.avgFreq.toFixed(2)}</b></div>
          </div>
          <h4 style="margin:8px 0 4px">Top customers</h4>
          ${topCust.length ? `<table class="table"><thead><tr><th>Customer</th><th>Orders</th><th>Total</th></tr></thead><tbody>${topCust.map(c => `<tr><td>${escHtml(c.name || c.email)}</td><td>${c.orders}</td><td>${peso(c.total)}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No customers.</p>'}
        </div>
        <div class="panel">
          <h3 style="margin:0 0 8px">Storefront analytics</h3>
          <div style="font-size:13px">
            <div>Visits: <b>${sa.visits}</b></div>
            <div>Unique visitors: <b>${sa.uniqueVisitors}</b></div>
            <div>Product views: <b>${sa.productViews}</b></div>
            <div>Product clicks: <b>${sa.productClicks}</b></div>
            <div>By source: ${Object.keys(sa.bySource).map(k => `${escHtml(k)}=${sa.bySource[k]}`).join(', ') || '—'}</div>
          </div>
        </div>
      </div>

      <div class="panel" style="margin-bottom:12px">
        <h3 style="margin:0 0 8px">Promotion performance</h3>
        ${pa.length ? `<table class="table"><thead><tr><th>Name</th><th>Status</th><th>Impressions</th><th>Clicks</th><th>Redemptions</th><th>Discount total</th><th>Conversion</th></tr></thead><tbody>${pa.map(p => `<tr><td>${escHtml(p.name)}</td><td>${escHtml(p.status)}</td><td>${p.impressions}</td><td>${p.clicks}</td><td>${p.redemptions}</td><td>${peso(p.discountTotal)}</td><td>${(p.conversionRate * 100).toFixed(1)}%</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No promotions.</p>'}
      </div>

      <div style="font-size:11px;color:var(--muted);margin-top:8px">
        Notes: Sales counts only delivered orders. Product-level sales are not available because orders do not store line items. Inventory and stock levels are not tracked in the current data model.
      </div>
    </section>`;
  }

  function adminDashboard() {
    const rangeKey = _range;
    const m = marketplaceMetrics(rangeKey, _customFrom, _customTo);
    const series = salesByDay(null, rangeKey, _customFrom, _customTo);
    const maxBar = Math.max.apply(null, series.map(s => s.amount)) || 1;
    const bars = series.map(s => {
      const h = Math.round((s.amount / maxBar) * 100);
      return `<div style="display:inline-block;width:14px;margin:0 1px;background:var(--accent,#2563eb);height:${Math.max(2, h)}px;vertical-align:bottom" title="${escHtml(s.date)}: ${peso(s.amount)}"></div>`;
    }).join('');
    const cats = m.byCategory;
    return `<section class="block wrap">
      <div class="block-head"><span class="kicker">Admin</span><h2>Marketplace Intelligence Dashboard</h2><p>Overall platform performance.</p></div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center">
        ${rangeSelectorHtml(_range, 'an')}
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px">
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Total sales</div><div style="font-size:20px;font-weight:700">${peso(m.totalSales)}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Completed orders</div><div style="font-size:20px;font-weight:700">${m.totalOrders}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Customers</div><div style="font-size:20px;font-weight:700">${m.totalCustomers}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Sellers</div><div style="font-size:20px;font-weight:700">${m.totalSellers}</div><div style="font-size:11px;color:var(--muted)">${m.activeSellers} active</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Stores</div><div style="font-size:20px;font-weight:700">${m.totalStores}</div><div style="font-size:11px;color:var(--muted)">${m.publishedStores} published</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Products</div><div style="font-size:20px;font-weight:700">${m.totalProducts}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Storefront visits</div><div style="font-size:20px;font-weight:700">${m.storefrontVisits}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Active promotions</div><div style="font-size:20px;font-weight:700">${m.activePromos}</div></div>
        <div class="panel"><div style="font-size:12px;color:var(--muted)">Avg rating</div><div style="font-size:20px;font-weight:700">${m.avgRating ? m.avgRating.toFixed(1) : '—'}</div><div style="font-size:11px;color:var(--muted)">${m.reviewCount} reviews</div></div>
      </div>

      <div class="panel" style="margin-bottom:12px">
        <h3 style="margin:0 0 8px">Sales trend</h3>
        <div style="height:120px;display:flex;align-items:flex-end;gap:2px;border-bottom:1px solid #ddd;padding-bottom:2px">
          ${bars || '<span style="color:var(--muted)">No sales data.</span>'}
        </div>
      </div>

      <div class="panel">
        <h3 style="margin:0 0 8px">Sales by category</h3>
        ${barChartHtml(cats, 'category', 'amount', 10)}
      </div>

      <div style="font-size:11px;color:var(--muted);margin-top:8px">
        Notes: Sales counts only delivered orders. Product-level sales are not available because orders do not store line items. Inventory and stock levels are not tracked.
      </div>
    </section>`;
  }

  function mount() {
    const rangeSel = document.getElementById('anRange');
    if (rangeSel) {
      rangeSel.addEventListener('change', () => {
        _range = rangeSel.value;
        const f = document.getElementById('anFrom');
        const t = document.getElementById('anTo');
        if (f) _customFrom = f.value;
        if (t) _customTo = t.value;
        if (typeof render === 'function') render();
      });
    }
    const fEl = document.getElementById('anFrom');
    if (fEl) fEl.addEventListener('change', () => { _customFrom = fEl.value; if (typeof render === 'function') render(); });
    const tEl = document.getElementById('anTo');
    if (tEl) tEl.addEventListener('change', () => { _customTo = tEl.value; if (typeof render === 'function') render(); });
    const refresh = document.getElementById('anRefresh');
    if (refresh) refresh.addEventListener('click', () => { if (typeof render === 'function') render(); });
    const exSales = document.getElementById('anExportSales');
    if (exSales) exSales.addEventListener('click', () => {
      const sid = (typeof myStore === 'function' && myStore()) ? myStore().id : null;
      const rk = (document.getElementById('anRange') || {}).value || '30d';
      const csv = exportCSV(sid, 'sales', rk);
      downloadCSV('sales.csv', csv);
    });
    const exCust = document.getElementById('anExportCustomers');
    if (exCust) exCust.addEventListener('click', () => {
      const sid = (typeof myStore === 'function' && myStore()) ? myStore().id : null;
      const rk = (document.getElementById('anRange') || {}).value || '30d';
      const csv = exportCSV(sid, 'customers', rk);
      downloadCSV('customers.csv', csv);
    });
    const exPromos = document.getElementById('anExportPromos');
    if (exPromos) exPromos.addEventListener('click', () => {
      const sid = (typeof myStore === 'function' && myStore()) ? myStore().id : null;
      const rk = (document.getElementById('anRange') || {}).value || '30d';
      const csv = exportCSV(sid, 'promotions', rk);
      downloadCSV('promotions.csv', csv);
    });
    // record storefront view event for the store being viewed? done by caller
    document.querySelectorAll('[data-an-event]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.store;
        const type = btn.dataset.anEvent;
        if (sid && type) recordEvent(sid, type, {});
      });
    });
  }

  // Delegated handler so range changes work even after re-render without re-mount.
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!t) return;
    if (t.id === 'anRange') { _range = t.value; const f = document.getElementById('anFrom'); const to = document.getElementById('anTo'); if (f) _customFrom = f.value; if (to) _customTo = to.value; if (typeof render === 'function') render(); }
    else if (t.id === 'anFrom') { _customFrom = t.value; if (typeof render === 'function') render(); }
    else if (t.id === 'anTo') { _customTo = t.value; if (typeof render === 'function') render(); }
  });
  document.addEventListener('click', (e) => {
    const refreshBtn = e.target.closest && e.target.closest('#anRefresh');
    if (refreshBtn) { if (typeof render === 'function') render(); return; }
    const btn = e.target.closest && e.target.closest('[data-an-export]');
    if (!btn) return;
    const type = btn.dataset.anExport;
    const sid = (typeof myStore === 'function' && myStore()) ? myStore().id : null;
    const csv = exportCSV(sid, type, _range, _customFrom, _customTo);
    const name = type + '.csv';
    downloadCSV(name, csv);
  });

  return {
    RANGES, rangeBounds, inRange, recordEvent, createAlert, computeAlerts,
    sellerMetrics, salesByDay, salesByTown, topCustomers, customerInsights,
    promotionAnalytics, storefrontAnalytics, marketplaceMetrics,
    exportCSV, downloadCSV, sellerDashboard, adminDashboard, mount
  };
})();
