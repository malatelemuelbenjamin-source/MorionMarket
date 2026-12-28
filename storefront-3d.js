// MorionMarket — premium 3D storefront layer.
// Adds a floating 3D hero scene, tilt and glare to product/store cards.
// It only enhances the view after render. It never saves or changes data.

(function () {
  'use strict';

  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const escFn = typeof esc === 'function' ? esc : (s => String(s == null ? '' : s));

  function heroScene(store) {
    const c = typeof catOf === 'function' ? catOf(store.cat) : { ico: '🛍️' };
    const logo = store.photo && typeof safeImgSrc === 'function' ? safeImgSrc(store.photo) : '';
    const icons = [c.ico, '🛒', '⭐', '📍', '✅', '🎭'];
    const faces = icons.map((ic, i) => {
      const inner = logo && (i === 0 || i === 2) ? `<img src="${escFn(logo)}" alt="">` : ic;
      return `<span class="sf-cube-face f${i + 1}">${inner}</span>`;
    }).join('');
    const list = (store.products || [])
      .map((p, i) => ({ p, i }))
      .filter(x => x.p && x.p[0] && x.p[4] !== false)
      .slice(0, 3);
    const cards = list.map(({ p }, idx) => {
      const src = p[2] && typeof safeImgSrc === 'function' ? safeImgSrc(p[2]) : '';
      const name = escFn(p[0]);
      const price = typeof peso === 'function' ? peso(p[1]) : '₱' + p[1];
      return `<div class="sf-float sf-float-${idx + 1}">
        <span class="sf-float-img">${src ? `<img src="${escFn(src)}" alt="" loading="lazy">` : c.ico}</span>
        <span class="sf-float-txt"><b>${name}</b><small>${price}</small></span>
      </div>`;
    }).join('');
    const rating = typeof storeRating === 'function' ? Number(storeRating(store)) || 0 : 0;
    const verified = typeof isVerified === 'function' && isVerified(store);
    const chip = rating > 0
      ? `★ <b>${rating.toFixed(1)}</b>`
      : verified ? `✔ <b>Verified</b>` : `🏪 <b>Local</b>`;
    return `<div class="sf-scene" aria-hidden="true">
      <span class="sf-stage"></span>
      <span class="sf-glow"></span>
      <span class="sf-orbit sf-orbit-a"></span>
      <span class="sf-orbit sf-orbit-b"></span>
      <span class="sf-spark s1"></span>
      <span class="sf-spark s2"></span>
      <span class="sf-spark s3"></span>
      <span class="sf-spark s4"></span>
      <span class="sf-spark s5"></span>
      <div class="sf-cube">${faces}</div>
      <span class="sf-chip-float">${chip}</span>
      ${cards}
    </div>`;
  }

  function currentStore() {
    const m = /^#\/storefront\/([^?]+)/.exec(location.hash || '');
    if (!m) return null;
    let slug = m[1];
    try { slug = decodeURIComponent(slug); } catch (e) {}
    if (typeof sfFindStore === 'function') return sfFindStore(slug);
    const stores = (typeof state === 'object' && state && state.stores) || [];
    return stores.find(s => String(s.slug || '').toLowerCase() === slug.toLowerCase()) || null;
  }

  function enhance() {
    const view = document.getElementById('view');
    if (!view) return;

    view.querySelectorAll('.sf-pcard, .sf-dcard').forEach(el => {
      if (!el.hasAttribute('data-sf-tilt')) el.setAttribute('data-sf-tilt', '');
      if (!el.querySelector('.sf-glare')) {
        const g = document.createElement('span');
        g.className = 'sf-glare';
        g.setAttribute('aria-hidden', 'true');
        el.insertBefore(g, el.firstChild);
      }
    });

    const hero = view.querySelector('.sf-hero');
    if (!hero) return;
    if (!hero.hasAttribute('data-sf-tilt')) hero.setAttribute('data-sf-tilt', '');
    if (!hero.querySelector('.sf-scene')) {
      const store = currentStore();
      if (store) {
        const inner = hero.querySelector('.sf-hero-inner');
        const holder = document.createElement('div');
        holder.innerHTML = heroScene(store);
        const scene = holder.firstElementChild;
        if (scene) hero.insertBefore(scene, inner || null);
      }
    }
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; enhance(); });
  }

  function startTilt() {
    if (reduce) return;
    if (!window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let active = null;
    const reset = () => {
      if (!active) return;
      active.style.removeProperty('--rx');
      active.style.removeProperty('--ry');
      active.style.removeProperty('--mx');
      active.style.removeProperty('--my');
      active = null;
    };
    document.addEventListener('pointermove', e => {
      const t = e.target;
      const el = t && t.closest ? t.closest('[data-sf-tilt]') : null;
      if (!el) { reset(); return; }
      if (active && active !== el) reset();
      active = el;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      el.style.setProperty('--rx', ((0.5 - py) * 10).toFixed(2) + 'deg');
      el.style.setProperty('--ry', ((px - 0.5) * 12).toFixed(2) + 'deg');
      el.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
      el.style.setProperty('--my', (py * 100).toFixed(1) + '%');
    }, { passive: true });
    document.addEventListener('pointerdown', reset, { passive: true });
    document.addEventListener('scroll', reset, { passive: true });
  }

  function start() {
    const view = document.getElementById('view');
    if (!view) return;
    enhance();
    new MutationObserver(schedule).observe(view, { childList: true, subtree: true });
    window.addEventListener('hashchange', schedule);
    startTilt();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
