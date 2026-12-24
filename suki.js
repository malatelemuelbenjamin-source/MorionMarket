// MorionMarket — Phase 3 Suki Rewards & Smart Loyalty.
// Additive module. Exposes MMSuki.

window.MMSuki = (function () {
  const norm = (e) => (typeof normEmail === 'function' ? normEmail(e) : String(e || '').trim().toLowerCase());
  const uidl = (p) => (typeof newUuid === 'function' ? newUuid() : (typeof uid === 'function' ? uid(p) : p + Math.random().toString(36).slice(2, 8)));

  function campaigns(storeId) {
    return (state.sukiCampaigns || []).filter(c => !storeId || c.storeId === storeId);
  }
  function accounts(customerEmail, storeId) {
    return (state.sukiAccounts || []).filter(a => (!customerEmail || norm(a.customerEmail) === norm(customerEmail)) && (!storeId || a.storeId === storeId));
  }
  function getAccount(customerEmail, storeId) {
    const em = norm(customerEmail);
    let a = (state.sukiAccounts || []).find(x => norm(x.customerEmail) === em && x.storeId === storeId);
    if (!a) {
      a = { id: uidl('sa'), customerEmail: em, storeId, points: 0, pendingPoints: 0, redeemedPoints: 0, updatedAt: new Date().toISOString() };
      state.sukiAccounts = state.sukiAccounts || [];
      state.sukiAccounts.push(a);
    }
    return a;
  }
  function vouchers(storeId) {
    return (state.sukiVouchers || []).filter(v => !storeId || v.storeId === storeId);
  }
  function stampCards(customerEmail, storeId) {
    return (state.sukiStampCards || []).filter(c => (!customerEmail || norm(c.customerEmail) === norm(customerEmail)) && (!storeId || c.storeId === storeId));
  }

  function audit(actor, action, target, details) {
    state.sukiAudit = state.sukiAudit || [];
    state.sukiAudit.unshift({ id: uidl('au'), actorEmail: norm(actor), action, target: target || '', details: details || {}, createdAt: new Date().toISOString() });
    if (state.sukiAudit.length > 500) state.sukiAudit.length = 500;
  }

  // Points award (idempotent by reference)
  function awardPoints(storeId, customerEmail, amount, reference, type) {
    const em = norm(customerEmail);
    if (!em || !storeId || amount <= 0) return false;
    const ref = reference || '';
    if (ref && (state.sukiPointsTx || []).some(t => t.reference === ref && t.type === (type || 'earn'))) return false;
    const acct = getAccount(em, storeId);
    acct.points = (acct.points || 0) + amount;
    acct.updatedAt = new Date().toISOString();
    state.sukiPointsTx = state.sukiPointsTx || [];
    state.sukiPointsTx.unshift({ id: uidl('pt'), accountId: acct.id, storeId, customerEmail: em, amount, type: type || 'earn', reference: ref, createdAt: new Date().toISOString() });
    audit(em, 'points_earned', storeId, { amount, reference: ref });
    if (typeof save === 'function') save();
    return true;
  }

  // Reverse points (refund/cancel)
  function reversePoints(storeId, customerEmail, amount, reference) {
    const em = norm(customerEmail);
    if (!em || !storeId || amount <= 0) return false;
    const acct = getAccount(em, storeId);
    acct.points = Math.max(0, (acct.points || 0) - amount);
    acct.updatedAt = new Date().toISOString();
    state.sukiPointsTx = state.sukiPointsTx || [];
    state.sukiPointsTx.unshift({ id: uidl('pt'), accountId: acct.id, storeId, customerEmail: em, amount: -amount, type: 'reverse', reference: reference || '', createdAt: new Date().toISOString() });
    audit(em, 'points_reversed', storeId, { amount, reference });
    if (typeof save === 'function') save();
    return true;
  }

  // Stamp add (idempotent by reference)
  function addStamp(campaignId, customerEmail, reference) {
    const camp = (state.sukiCampaigns || []).find(c => c.id === campaignId);
    if (!camp || camp.type !== 'stamp' || camp.status !== 'active') return false;
    const em = norm(customerEmail);
    if (!em) return false;
    const ref = reference || '';
    let card = (state.sukiStampCards || []).find(c => c.campaignId === campaignId && norm(c.customerEmail) === em && c.status === 'active');
    if (!card) {
      card = { id: uidl('sc'), campaignId, customerEmail: em, storeId: camp.storeId, stamps: 0, target: Number(camp.config && camp.config.requiredStamps) || 10, status: 'active', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      state.sukiStampCards = state.sukiStampCards || [];
      state.sukiStampCards.push(card);
    }
    if (ref && (state.sukiStampTx || []).some(t => t.cardId === card.id && t.reference === ref)) return false;
    card.stamps = (card.stamps || 0) + 1;
    card.updatedAt = new Date().toISOString();
    state.sukiStampTx = state.sukiStampTx || [];
    state.sukiStampTx.unshift({ id: uidl('st'), cardId: card.id, amount: 1, reference: ref, createdAt: new Date().toISOString() });
    if (card.stamps >= card.target) {
      card.status = 'completed';
      audit(em, 'stamp_card_completed', camp.storeId, { campaignId, cardId: card.id });
    } else {
      audit(em, 'stamp_added', camp.storeId, { campaignId, cardId: card.id });
    }
    if (typeof save === 'function') save();
    return true;
  }

  // Voucher claim
  function claimVoucher(voucherId, customerEmail) {
    const v = (state.sukiVouchers || []).find(x => x.id === voucherId);
    if (!v || v.status !== 'active') return false;
    const em = norm(customerEmail);
    if (!em) return false;
    // expiry
    if (v.validTo && new Date(v.validTo) < new Date()) return false;
    if (v.validFrom && new Date(v.validFrom) > new Date()) return false;
    const claims = (state.sukiVoucherClaims || []).filter(c => c.voucherId === voucherId);
    const mine = claims.filter(c => norm(c.customerEmail) === em);
    const limit = Number(v.perCustomerLimit) || 1;
    if (mine.length >= limit) return false;
    if (v.usageLimit && claims.length >= v.usageLimit) return false;
    state.sukiVoucherClaims = state.sukiVoucherClaims || [];
    state.sukiVoucherClaims.push({ id: uidl('vc'), voucherId, customerEmail: em, status: 'claimed', claimedAt: new Date().toISOString(), usedAt: null });
    audit(em, 'voucher_claimed', v.storeId, { voucherId });
    if (typeof save === 'function') save();
    return true;
  }

  // Voucher redeem (mark used)
  function redeemVoucher(claimId, customerEmail) {
    const claim = (state.sukiVoucherClaims || []).find(c => c.id === claimId);
    if (!claim || norm(claim.customerEmail) !== norm(customerEmail)) return false;
    if (claim.status !== 'claimed') return false;
    const v = (state.sukiVouchers || []).find(x => x.id === claim.voucherId);
    if (!v || v.status !== 'active') return false;
    if (v.validTo && new Date(v.validTo) < new Date()) { claim.status = 'expired'; if (typeof save === 'function') save(); return false; }
    claim.status = 'used';
    claim.usedAt = new Date().toISOString();
    state.sukiRedemptions = state.sukiRedemptions || [];
    state.sukiRedemptions.push({ id: uidl('rd'), customerEmail: norm(customerEmail), storeId: v.storeId, kind: 'voucher', reference: claim.id, value: Number(v.value) || 0, createdAt: new Date().toISOString() });
    audit(norm(customerEmail), 'voucher_redeemed', v.storeId, { voucherId: v.id, claimId });
    if (typeof save === 'function') save();
    return true;
  }

  // Redeem completed stamp card
  function redeemStampCard(cardId, customerEmail) {
    const card = (state.sukiStampCards || []).find(c => c.id === cardId);
    if (!card || norm(card.customerEmail) !== norm(customerEmail)) return false;
    if (card.status !== 'completed') return false;
    card.status = 'redeemed';
    card.updatedAt = new Date().toISOString();
    const camp = (state.sukiCampaigns || []).find(c => c.id === card.campaignId);
    state.sukiRedemptions = state.sukiRedemptions || [];
    state.sukiRedemptions.push({ id: uidl('rd'), customerEmail: norm(customerEmail), storeId: card.storeId, kind: 'stamp_card', reference: card.id, value: 0, createdAt: new Date().toISOString() });
    audit(norm(customerEmail), 'stamp_card_redeemed', card.storeId, { cardId, campaignId: card.campaignId, reward: camp && camp.config && camp.config.reward });
    if (typeof save === 'function') save();
    return true;
  }

  // Campaign creation (seller)
  function createCampaign(storeId, data) {
    const store = (state.stores || []).find(s => s.id === storeId);
    if (!store) return false;
    const c = {
      id: uidl('cmp'),
      storeId,
      name: String(data.name || '').trim() || 'Loyalty Campaign',
      description: String(data.description || '').trim(),
      type: data.type || 'points',
      status: 'active',
      startDate: data.startDate || null,
      endDate: data.endDate || null,
      config: data.config || {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.sukiCampaigns = state.sukiCampaigns || [];
    state.sukiCampaigns.push(c);
    audit(store.ownerEmail || '', 'campaign_created', storeId, { campaignId: c.id, type: c.type });
    if (typeof save === 'function') save();
    return c;
  }

  function createVoucher(storeId, data) {
    const store = (state.stores || []).find(s => s.id === storeId);
    if (!store) return false;
    const v = {
      id: uidl('vch'),
      storeId,
      title: String(data.title || '').trim() || 'Voucher',
      description: String(data.description || '').trim(),
      type: data.type || 'percent',
      value: Number(data.value) || 0,
      minPurchase: Number(data.minPurchase) || 0,
      maxDiscount: Number(data.maxDiscount) || 0,
      usageLimit: Number(data.usageLimit) || 0,
      perCustomerLimit: Number(data.perCustomerLimit) || 1,
      validFrom: data.validFrom || null,
      validTo: data.validTo || null,
      status: 'active',
      createdAt: new Date().toISOString()
    };
    state.sukiVouchers = state.sukiVouchers || [];
    state.sukiVouchers.push(v);
    audit(store.ownerEmail || '', 'voucher_created', storeId, { voucherId: v.id });
    if (typeof save === 'function') save();
    return v;
  }

  // Toggle campaign/voucher status
  function setCampaignStatus(id, status) {
    const c = (state.sukiCampaigns || []).find(x => x.id === id);
    if (!c) return false;
    c.status = status;
    c.updatedAt = new Date().toISOString();
    if (typeof save === 'function') save();
    return true;
  }
  function setVoucherStatus(id, status) {
    const v = (state.sukiVouchers || []).find(x => x.id === id);
    if (!v) return false;
    v.status = status;
    if (typeof save === 'function') save();
    return true;
  }

  // Award logic triggered by delivery completion: points based on store campaigns
  function onDeliveryCompleted(delivery) {
    if (!delivery || !delivery.storeId) return;
    const storeId = delivery.storeId;
    const buyerEmail = delivery.buyerEmail;
    const total = Number(delivery.total) || 0;
    if (!buyerEmail || total <= 0) return;
    // points campaigns
    const ptsCampaigns = (state.sukiCampaigns || []).filter(c => c.storeId === storeId && c.type === 'points' && c.status === 'active');
    ptsCampaigns.forEach(c => {
      const cfg = c.config || {};
      const per = Number(cfg.pointsPer) || 0;
      const every = Number(cfg.everyAmount) || 100;
      const minPurchase = Number(cfg.minPurchase) || 0;
      if (total < minPurchase) return;
      if (per <= 0 || every <= 0) return;
      const pts = Math.floor(total / every) * per;
      const maxPts = Number(cfg.maxPointsPerTx) || 0;
      const award = maxPts > 0 ? Math.min(pts, maxPts) : pts;
      if (award > 0) {
        // idempotency by delivery id
        awardPoints(storeId, buyerEmail, award, 'delivery:' + delivery.id, 'earn');
      }
    });
    // stamp campaigns
    const stampCampaigns = (state.sukiCampaigns || []).filter(c => c.storeId === storeId && c.type === 'stamp' && c.status === 'active');
    stampCampaigns.forEach(c => {
      const cfg = c.config || {};
      const eligibleCats = cfg.eligibleCategories || [];
      // simple: one stamp per completed delivery
      addStamp(c.id, buyerEmail, 'delivery:' + delivery.id);
    });
  }

  // UI helpers
  function storeName(id) { const s = (state.stores || []).find(x => x.id === id); return s ? s.name : id; }

  function customerCenter() {
    const u = typeof currentUser === 'function' ? currentUser() : null;
    if (!u) return `<section class="block wrap"><div class="panel" style="text-align:center"><h2>Sign in to see Suki Rewards</h2><button class="btn" id="accSignin">Sign in</button></div></section>`;
    const em = norm(u.email);
    const myAccounts = accounts(em);
    const totalPoints = myAccounts.reduce((a, x) => a + (x.points || 0), 0);
    const myCards = stampCards(em);
    const myClaims = (state.sukiVoucherClaims || []).filter(c => norm(c.customerEmail) === em);
    const myVouchers = myClaims.map(cl => {
      const v = (state.sukiVouchers || []).find(x => x.id === cl.voucherId);
      return { claim: cl, voucher: v };
    }).filter(x => x.voucher);
    const txs = (state.sukiPointsTx || []).filter(t => norm(t.customerEmail) === em).slice(0, 50);

    // participating stores with active campaigns
    const participating = [...new Set((state.sukiCampaigns || []).filter(c => c.status === 'active').map(c => c.storeId))];

    return `<section class="block wrap">
      <div class="block-head"><div><h2>Suki Rewards Center</h2><p>Your loyalty points, stamps and vouchers.</p></div></div>

      <div class="panel">
        <h2>Wallet</h2>
        <div class="row" style="gap:12px;flex-wrap:wrap">
          <div class="mini" style="flex:1"><span class="thumb">⭐</span><div><b>${totalPoints}</b><small>Available Suki Points</small></div></div>
          <div class="mini" style="flex:1"><span class="thumb">🎫</span><div><b>${myCards.filter(c=>c.status==='active').length}</b><small>Active stamp cards</small></div></div>
          <div class="mini" style="flex:1"><span class="thumb">🎟️</span><div><b>${myVouchers.filter(x=>x.claim.status==='claimed').length}</b><small>Active vouchers</small></div></div>
        </div>
        <p style="color:var(--muted);font-size:12px;margin-top:8px">Suki Points are loyalty rewards, not cash. They cannot be withdrawn or transferred.</p>
      </div>

      <div class="panel">
        <h2>My stamp cards</h2>
        ${myCards.length ? myCards.map(c => {
          const camp = (state.sukiCampaigns || []).find(x => x.id === c.campaignId);
          const pct = Math.min(100, Math.round((c.stamps / c.target) * 100));
          return `<div class="mini" style="flex-direction:column;align-items:stretch">
            <div><b>${esc(camp ? camp.name : 'Stamp card')}</b> <small>${esc(storeName(c.storeId))}</small></div>
            <div style="background:#eee;border-radius:8px;height:10px;margin:6px 0;overflow:hidden"><div style="width:${pct}%;height:100%;background:var(--brand)"></div></div>
            <div class="row"><small>${c.stamps}/${c.target} stamps</small>${c.status === 'completed' ? `<button class="btn sm sun" data-suki-redeem-card="${esc(c.id)}">Redeem reward</button>` : ''}</div>
          </div>`;
        }).join('') : '<p style="color:var(--muted)">No stamp cards yet. Shop at participating stores.</p>'}
      </div>

      <div class="panel">
        <h2>My vouchers</h2>
        ${myVouchers.length ? myVouchers.map(x => {
          const cl = x.claim, v = x.voucher;
          return `<div class="mini">
            <span class="thumb">🎟️</span>
            <div><b>${esc(v.title)}</b><small>${esc(storeName(v.storeId))} · ${cl.status}</small></div>
            <div class="spacer">${cl.status === 'claimed' ? `<button class="btn sm sun" data-suki-use-voucher="${esc(cl.id)}">Use</button>` : ''}</div>
          </div>`;
        }).join('') : '<p style="color:var(--muted)">No vouchers yet.</p>'}
      </div>

      <div class="panel">
        <h2>Points history</h2>
        ${txs.length ? `<div class="rowlist">${txs.map(t => `<div class="mini"><span class="thumb">${t.amount >= 0 ? '➕' : '➖'}</span><div><b>${t.amount >= 0 ? '+' : ''}${t.amount} pts</b><small>${esc(t.type)} · ${esc(t.reference || '')} · ${esc(t.createdAt)}</small></div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No points yet.</p>'}
      </div>

      <div class="panel">
        <h2>Participating stores</h2>
        ${participating.length ? participating.map(sid => {
          const s = (state.stores || []).find(x => x.id === sid);
          if (!s) return '';
          const storeCampaigns = (state.sukiCampaigns || []).filter(c => c.storeId === sid && c.status === 'active');
          const storeVouchers = (state.sukiVouchers || []).filter(v => v.storeId === sid && v.status === 'active');
          return `<div class="mini" style="flex-direction:column;align-items:stretch">
            <div><b>${esc(s.name)}</b> <small>${esc(s.town)}</small></div>
            ${storeCampaigns.map(c => `<small>• ${esc(c.name)} (${c.type})</small>`).join('')}
            ${storeVouchers.length ? `<div style="margin-top:6px">${storeVouchers.map(v => `<button class="btn sm line" data-suki-claim-voucher="${esc(v.id)}" style="margin:2px">Claim: ${esc(v.title)}</button>`).join('')}</div>` : ''}
          </div>`;
        }).join('') : '<p style="color:var(--muted)">No participating stores yet.</p>'}
      </div>
    </section>`;
  }

  function sellerLoyalty() {
    const u = typeof currentUser === 'function' ? currentUser() : null;
    if (!u) return notFound ? notFound() : '';
    const store = typeof myStore === 'function' ? myStore() : null;
    if (!store) return `<section class="block wrap"><div class="panel"><h2>No store found</h2><p>Create a store first.</p></div></section>`;
    const sid = store.id;
    const myCampaigns = campaigns(sid);
    const myVouchers = vouchers(sid);
    const members = accounts(null, sid);
    const redemptions = (state.sukiRedemptions || []).filter(r => r.storeId === sid);

    return `<section class="block wrap">
      <div class="block-head"><div><h2>Loyalty Campaign Manager</h2><p>${esc(store.name)}</p></div></div>

      <div class="panel">
        <h2>Create points campaign</h2>
        <form id="sukiPtsForm" class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" name="name" placeholder="Campaign name" required style="flex:1">
          <input class="input" name="every" type="number" placeholder="Every ₱ amount" value="100" style="width:110px">
          <input class="input" name="per" type="number" placeholder="Points earned" value="5" style="width:110px">
          <input class="input" name="min" type="number" placeholder="Min purchase" value="0" style="width:110px">
          <button class="btn sm sun" type="submit">Create</button>
        </form>
      </div>

      <div class="panel">
        <h2>Create stamp card campaign</h2>
        <form id="sukiStampForm" class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" name="name" placeholder="Campaign name (e.g. Buy 9 get 1 free)" required style="flex:1">
          <input class="input" name="required" type="number" placeholder="Stamps needed" value="10" style="width:120px">
          <input class="input" name="reward" placeholder="Reward description" style="flex:1">
          <button class="btn sm sun" type="submit">Create</button>
        </form>
      </div>

      <div class="panel">
        <h2>Create voucher</h2>
        <form id="sukiVchForm" class="row" style="gap:8px;flex-wrap:wrap">
          <input class="input" name="title" placeholder="Voucher title" required style="flex:1">
          <select class="input" name="type" style="width:130px">
            <option value="percent">Percent %</option>
            <option value="fixed">Fixed ₱</option>
            <option value="free_product">Free product</option>
            <option value="bogo">Buy 1 Get 1</option>
          </select>
          <input class="input" name="value" type="number" placeholder="Value" value="10" style="width:90px">
          <input class="input" name="minPurchase" type="number" placeholder="Min purchase" value="0" style="width:110px">
          <input class="input" name="limit" type="number" placeholder="Usage limit (0=unlimited)" value="0" style="width:150px">
          <button class="btn sm sun" type="submit">Create</button>
        </form>
      </div>

      <div class="panel">
        <h2>My campaigns (${myCampaigns.length})</h2>
        ${myCampaigns.length ? myCampaigns.map(c => `<div class="mini">
          <span class="thumb">${c.type === 'points' ? '⭐' : c.type === 'stamp' ? '🎫' : '🎟️'}</span>
          <div><b>${esc(c.name)}</b><small>${esc(c.type)} · ${esc(c.status)}</small></div>
          <div class="spacer">
            ${c.status === 'active' ? `<button class="btn sm line" data-suki-pause-camp="${esc(c.id)}">Pause</button>` : `<button class="btn sm sun" data-suki-resume-camp="${esc(c.id)}">Resume</button>`}
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No campaigns yet.</p>'}
      </div>

      <div class="panel">
        <h2>My vouchers (${myVouchers.length})</h2>
        ${myVouchers.length ? myVouchers.map(v => `<div class="mini">
          <span class="thumb">🎟️</span>
          <div><b>${esc(v.title)}</b><small>${esc(v.type)} · ${v.value} · ${esc(v.status)}</small></div>
          <div class="spacer">
            ${v.status === 'active' ? `<button class="btn sm line" data-suki-pause-vch="${esc(v.id)}">Pause</button>` : `<button class="btn sm sun" data-suki-resume-vch="${esc(v.id)}">Resume</button>`}
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No vouchers yet.</p>'}
      </div>

      <div class="panel">
        <h2>Members (${members.length})</h2>
        ${members.length ? members.map(a => `<div class="mini"><span class="thumb">👤</span><div><b>${esc(a.customerEmail)}</b><small>${a.points} pts · ${a.redeemedPoints} redeemed</small></div></div>`).join('') : '<p style="color:var(--muted)">No members yet.</p>'}
      </div>

      <div class="panel">
        <h2>Redemptions (${redemptions.length})</h2>
        ${redemptions.length ? redemptions.slice(0, 20).map(r => `<div class="mini"><span class="thumb">🎁</span><div><b>${esc(r.kind)}</b><small>${esc(r.customerEmail)} · ${esc(r.createdAt)}</small></div></div>`).join('') : '<p style="color:var(--muted)">No redemptions yet.</p>'}
      </div>
    </section>`;
  }

  function adminSuki() {
    const campaigns = state.sukiCampaigns || [];
    const accounts = state.sukiAccounts || [];
    const vouchers = state.sukiVouchers || [];
    const redemptions = state.sukiRedemptions || [];
    const audit = (state.sukiAudit || []).slice(0, 50);
    const totalPoints = accounts.reduce((a, x) => a + (x.points || 0), 0);
    return `<section class="block wrap">
      <div class="block-head"><div><h2>Suki Rewards Monitoring</h2><p>Admin overview</p></div></div>
      <div class="panel">
        <div class="row" style="gap:12px;flex-wrap:wrap">
          <div class="mini" style="flex:1"><span class="thumb">📢</span><div><b>${campaigns.length}</b><small>Campaigns</small></div></div>
          <div class="mini" style="flex:1"><span class="thumb">👤</span><div><b>${accounts.length}</b><small>Members</small></div></div>
          <div class="mini" style="flex:1"><span class="thumb">⭐</span><div><b>${totalPoints}</b><small>Outstanding points</small></div></div>
          <div class="mini" style="flex:1"><span class="thumb">🎟️</span><div><b>${vouchers.length}</b><small>Vouchers</small></div></div>
          <div class="mini" style="flex:1"><span class="thumb">🎁</span><div><b>${redemptions.length}</b><small>Redemptions</small></div></div>
        </div>
      </div>
      <div class="panel">
        <h2>Campaigns</h2>
        ${campaigns.length ? campaigns.map(c => `<div class="mini"><span class="thumb">${c.type === 'points' ? '⭐' : c.type === 'stamp' ? '🎫' : '🎟️'}</span><div><b>${esc(c.name)}</b><small>${esc(storeName(c.storeId))} · ${c.type} · ${c.status}</small></div>
          <div class="spacer">${c.status === 'active' ? `<button class="btn sm line" data-suki-admin-pause="${esc(c.id)}">Suspend</button>` : `<button class="btn sm sun" data-suki-admin-resume="${esc(c.id)}">Resume</button>`}</div></div>`).join('') : '<p style="color:var(--muted)">No campaigns.</p>'}
      </div>
      <div class="panel">
        <h2>Recent audit</h2>
        ${audit.length ? audit.map(a => `<div class="mini"><span class="thumb">📝</span><div><b>${esc(a.action)}</b><small>${esc(a.actorEmail)} · ${esc(a.target)} · ${esc(a.createdAt)}</small></div></div>`).join('') : '<p style="color:var(--muted)">No audit entries.</p>'}
      </div>
    </section>`;
  }

  function renderRoute(path, params) {
    const parts = String(path || '').split('/').filter(Boolean);
    const head = (parts[0] || '').toLowerCase();
    if (head === 'rewards') return customerCenter();
    if (head === 'seller' && parts[1] === 'loyalty') return sellerLoyalty();
    if (head === 'admin' && parts[1] === 'suki') return adminSuki();
    return '';
  }

  // Delegated event handling for all Suki buttons.
  document.addEventListener('click', (e) => {
    const t = e.target; if (!t || !t.closest) return;
    const rcard = t.closest('[data-suki-redeem-card]');
    if (rcard) { e.preventDefault(); const u = typeof currentUser === 'function' ? currentUser() : null; if (!u) return; if (redeemStampCard(rcard.dataset.sukiRedeemCard, u.email)) { if (typeof toast === 'function') toast('Reward redeemed.', 'ok'); if (typeof render === 'function') render(); } else if (typeof toast === 'function') toast('Could not redeem.', 'bad'); return; }
    const uv = t.closest('[data-suki-use-voucher]');
    if (uv) { e.preventDefault(); const u = typeof currentUser === 'function' ? currentUser() : null; if (!u) return; if (redeemVoucher(uv.dataset.sukiUseVoucher, u.email)) { if (typeof toast === 'function') toast('Voucher used.', 'ok'); if (typeof render === 'function') render(); } else if (typeof toast === 'function') toast('Could not use voucher.', 'bad'); return; }
    const cv = t.closest('[data-suki-claim-voucher]');
    if (cv) { e.preventDefault(); const u = typeof currentUser === 'function' ? currentUser() : null; if (!u) return; if (claimVoucher(cv.dataset.sukiClaimVoucher, u.email)) { if (typeof toast === 'function') toast('Voucher claimed.', 'ok'); if (typeof render === 'function') render(); } else if (typeof toast === 'function') toast('Could not claim voucher.', 'bad'); return; }
    const pc = t.closest('[data-suki-pause-camp]');
    if (pc) { e.preventDefault(); setCampaignStatus(pc.dataset.sukiPauseCamp, 'paused'); if (typeof render === 'function') render(); return; }
    const rc2 = t.closest('[data-suki-resume-camp]');
    if (rc2) { e.preventDefault(); setCampaignStatus(rc2.dataset.sukiResumeCamp, 'active'); if (typeof render === 'function') render(); return; }
    const pv = t.closest('[data-suki-pause-vch]');
    if (pv) { e.preventDefault(); setVoucherStatus(pv.dataset.sukiPauseVch, 'paused'); if (typeof render === 'function') render(); return; }
    const rv = t.closest('[data-suki-resume-vch]');
    if (rv) { e.preventDefault(); setVoucherStatus(rv.dataset.sukiResumeVch, 'active'); if (typeof render === 'function') render(); return; }
    const ap = t.closest('[data-suki-admin-pause]');
    if (ap) { e.preventDefault(); setCampaignStatus(ap.dataset.sukiAdminPause, 'paused'); if (typeof render === 'function') render(); return; }
    const ar = t.closest('[data-suki-admin-resume]');
    if (ar) { e.preventDefault(); setCampaignStatus(ar.dataset.sukiAdminResume, 'active'); if (typeof render === 'function') render(); return; }
  });
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!form || !form.id) return;
    if (form.id === 'sukiPtsForm') {
      e.preventDefault();
      const store = typeof myStore === 'function' ? myStore() : null;
      if (!store) return;
      const fd = new FormData(form);
      createCampaign(store.id, { name: fd.get('name'), type: 'points', config: { everyAmount: Number(fd.get('every')) || 100, pointsPer: Number(fd.get('per')) || 5, minPurchase: Number(fd.get('min')) || 0, maxPointsPerTx: 0 } });
      form.reset();
      if (typeof toast === 'function') toast('Points campaign created.', 'ok');
      if (typeof render === 'function') render();
    } else if (form.id === 'sukiStampForm') {
      e.preventDefault();
      const store = typeof myStore === 'function' ? myStore() : null;
      if (!store) return;
      const fd = new FormData(form);
      createCampaign(store.id, { name: fd.get('name'), type: 'stamp', config: { requiredStamps: Number(fd.get('required')) || 10, reward: String(fd.get('reward') || '') } });
      form.reset();
      if (typeof toast === 'function') toast('Stamp campaign created.', 'ok');
      if (typeof render === 'function') render();
    } else if (form.id === 'sukiVchForm') {
      e.preventDefault();
      const store = typeof myStore === 'function' ? myStore() : null;
      if (!store) return;
      const fd = new FormData(form);
      createVoucher(store.id, { title: fd.get('title'), type: fd.get('type'), value: Number(fd.get('value')) || 0, minPurchase: Number(fd.get('minPurchase')) || 0, usageLimit: Number(fd.get('limit')) || 0 });
      form.reset();
      if (typeof toast === 'function') toast('Voucher created.', 'ok');
      if (typeof render === 'function') render();
    }
  });

  return {
    campaigns, accounts, getAccount, vouchers, stampCards,
    awardPoints, reversePoints, addStamp, claimVoucher, redeemVoucher, redeemStampCard,
    createCampaign, createVoucher, setCampaignStatus, setVoucherStatus,
    onDeliveryCompleted,
    customerCenter, sellerLoyalty, adminSuki, renderRoute,
    // expose state arrays via functions
    allCampaigns: () => state.sukiCampaigns || [],
    allAccounts: () => state.sukiAccounts || [],
    allVouchers: () => state.sukiVouchers || [],
    allClaims: () => state.sukiVoucherClaims || [],
    allCards: () => state.sukiStampCards || [],
    allRedemptions: () => state.sukiRedemptions || [],
    allAudit: () => state.sukiAudit || [],
    allPointsTx: () => state.sukiPointsTx || []
  };
})();
