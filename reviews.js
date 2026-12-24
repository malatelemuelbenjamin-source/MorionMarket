// MorionMarket — Phase 4 Customer Feedback & Reviews.
// Additive module. Exposes MMReviews.

window.MMReviews = (function () {
  const norm = (e) => (typeof normEmail === 'function' ? normEmail(e) : String(e || '').trim().toLowerCase());
  const uidl = (p) => (typeof newUuid === 'function' ? newUuid() : (typeof uid === 'function' ? uid(p) : p + Math.random().toString(36).slice(2, 8)));

  function productReviews(productId, storeId) {
    return (state.productReviews || []).filter(r =>
      (!productId || r.productId === productId) && (!storeId || r.storeId === storeId) && r.status !== 'deleted'
    );
  }
  function sellerReviews(storeId) {
    return (state.sellerReviews || []).filter(r => (!storeId || r.storeId === storeId) && r.status !== 'deleted');
  }
  function replies(reviewType, reviewId) {
    return (state.reviewReplies || []).filter(r => r.reviewType === reviewType && r.reviewId === reviewId);
  }
  function avgStars(list) {
    if (!list || !list.length) return 0;
    return list.reduce((s, r) => s + (Number(r.stars) || 0), 0) / list.length;
  }

  function submitProductReview(data) {
    const em = norm(data.customerEmail);
    if (!em || !data.productId) return false;
    const existing = (state.productReviews || []).find(r => r.productId === data.productId && norm(r.customerEmail) === em && r.status !== 'deleted');
    if (existing) return false;
    const r = {
      id: uidl('pr'),
      productId: data.productId,
      storeId: data.storeId || null,
      customerEmail: em,
      customerName: data.customerName || '',
      stars: Math.max(1, Math.min(5, Number(data.stars) || 5)),
      title: data.title || '',
      text: data.text || '',
      qualityRating: data.qualityRating || null,
      serviceRating: data.serviceRating || null,
      deliveryRating: data.deliveryRating || null,
      verifiedPurchase: data.verifiedPurchase != null ? !!data.verifiedPurchase : isVerifiedPurchase(em, data.storeId, data.productId, data.orderId),
      orderId: data.orderId || null,
      photos: Array.isArray(data.photos) ? data.photos : [],
      status: 'published',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.productReviews = state.productReviews || [];
    state.productReviews.unshift(r);
    if (typeof save === 'function') save();
    return r;
  }

  function submitSellerReview(data) {
    const em = norm(data.customerEmail);
    if (!em || !data.storeId) return false;
    const existing = (state.sellerReviews || []).find(r => r.storeId === data.storeId && norm(r.customerEmail) === em && r.status !== 'deleted');
    if (existing) return false;
    const r = {
      id: uidl('sr'),
      storeId: data.storeId,
      customerEmail: em,
      customerName: data.customerName || '',
      stars: Math.max(1, Math.min(5, Number(data.stars) || 5)),
      text: data.text || '',
      communicationRating: data.communicationRating || null,
      fulfillmentRating: data.fulfillmentRating || null,
      verifiedPurchase: data.verifiedPurchase != null ? !!data.verifiedPurchase : isVerifiedPurchase(em, data.storeId, data.productId, data.orderId),
      orderId: data.orderId || null,
      status: 'published',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.sellerReviews = state.sellerReviews || [];
    state.sellerReviews.unshift(r);
    if (typeof save === 'function') save();
    return r;
  }

  function replyToReview(reviewType, reviewId, sellerEmail, storeId, text) {
    const em = norm(sellerEmail);
    if (!em || !text) return false;
    const r = {
      id: uidl('rr'),
      reviewType,
      reviewId,
      sellerEmail: em,
      storeId: storeId || null,
      text: String(text).trim(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.reviewReplies = state.reviewReplies || [];
    state.reviewReplies.unshift(r);
    if (typeof save === 'function') save();
    return r;
  }

  function reportReview(reviewType, reviewId, reporterEmail, reason, details) {
    const em = norm(reporterEmail);
    if (!em || !reviewType || !reviewId || !reason) return false;
    const r = {
      id: uidl('rep'),
      reviewType,
      reviewId,
      reporterEmail: em,
      reason,
      details: details || '',
      status: 'pending',
      resolvedBy: null,
      resolvedAt: null,
      resolutionNote: '',
      createdAt: new Date().toISOString()
    };
    state.reviewReports = state.reviewReports || [];
    state.reviewReports.unshift(r);
    if (typeof save === 'function') save();
    return r;
  }

  function submitFeedback(data) {
    const em = norm(data.customerEmail);
    if (!em || !data.text) return false;
    const r = {
      id: uidl('fb'),
      customerEmail: em,
      customerName: data.customerName || '',
      category: data.category || 'general_suggestion',
      subject: data.subject || '',
      text: String(data.text).trim(),
      status: 'submitted',
      adminResponse: '',
      respondedBy: null,
      respondedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.customerFeedback = state.customerFeedback || [];
    state.customerFeedback.unshift(r);
    if (typeof save === 'function') save();
    return r;
  }

  function moderateReview(reviewType, reviewId, moderatorEmail, action, reason) {
    const em = norm(moderatorEmail);
    if (!em || !reviewType || !reviewId || !action) return false;
    const coll = reviewType === 'product' ? 'productReviews' : 'sellerReviews';
    const arr = state[coll] || [];
    const r = arr.find(x => x.id === reviewId);
    if (!r) return false;
    if (action === 'hide') r.status = 'hidden';
    else if (action === 'remove') r.status = 'removed';
    else if (action === 'restore') r.status = 'published';
    else if (action === 'approve') r.status = 'published';
    r.updatedAt = new Date().toISOString();
    state.reviewModLog = state.reviewModLog || [];
    state.reviewModLog.unshift({
      id: uidl('rml'), reviewType, reviewId, moderatorEmail: em, action, reason: reason || '',
      createdAt: new Date().toISOString()
    });
    if (typeof save === 'function') save();
    return true;
  }

  function sellerReputation(storeId) {
    const reviews = sellerReviews(storeId).filter(r => r.status === 'published');
    const productRevs = (state.productReviews || []).filter(r => r.storeId === storeId && r.status === 'published');
    const allRevs = reviews.concat(productRevs);
    const avg = avgStars(allRevs);
    const counts = { 1:0, 2:0, 3:0, 4:0, 5:0 };
    allRevs.forEach(r => { const s = Math.round(Number(r.stars) || 0); if (s >= 1 && s <= 5) counts[s]++; });
    const verified = allRevs.filter(r => r.verifiedPurchase).length;
    return {
      storeId,
      totalReviews: allRevs.length,
      avgStars: Math.round(avg * 10) / 10,
      counts,
      verifiedCount: verified,
      verifiedPct: allRevs.length ? Math.round((verified / allRevs.length) * 100) : 0
    };
  }

  function deliveredOrders(customerEmail, storeId) {
    const em = norm(customerEmail);
    return (state.deliveries || []).filter(d =>
      norm(d.buyerEmail) === em && d.status === 'delivered' && (!storeId || d.storeId === storeId)
    );
  }
  function eligibleToReview(customerEmail, storeId, productId) {
    return deliveredOrders(customerEmail, storeId).length > 0;
  }
  function isVerifiedPurchase(customerEmail, storeId, productId, orderId) {
    if (orderId) {
      const d = (state.deliveries || []).find(x => x.id === orderId);
      return !!d && d.status === 'delivered' && norm(d.buyerEmail) === norm(customerEmail);
    }
    return eligibleToReview(customerEmail, storeId, productId);
  }

  return {
    productReviews, sellerReviews, replies, avgStars,
    submitProductReview, submitSellerReview, replyToReview,
    reportReview, submitFeedback, moderateReview,
    sellerReputation, eligibleToReview, isVerifiedPurchase, deliveredOrders
  };
})();
