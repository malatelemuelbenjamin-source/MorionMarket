// MorionMarket — page motion.
// A short entrance for each page, and a small stagger for the blocks on it.
// The CSS does the work. This file only restarts the entrance and sets the delay.

(function () {
  const view = document.getElementById('view');
  if (!view) return;

  function enter() {
    view.classList.remove('view-in');
    void view.offsetWidth; // restart the entrance animation
    view.classList.add('view-in');
  }

  function stagger() {
    const blocks = view.querySelectorAll('.panel, .mini, .admin-item, .statbox, .review, .dp-kpi, .dp-pipe-item');
    blocks.forEach((el, i) => el.style.setProperty('--d', String(Math.min(i, 8))));

    const grids = view.querySelectorAll('.stores, .dp-grid, .dp-seller-grid, .sv-grid, .sv-prov-grid');
    grids.forEach(grid => {
      const cards = grid.querySelectorAll(':scope > .store, :scope > .dp-card, :scope > .dp-seller-card, :scope > .sv-card, :scope > .sv-prov-card');
      cards.forEach((card, i) => card.style.setProperty('--d', String(Math.min(i, 10))));
    });
  }

  enter();
  stagger();

  // The router and the admin tabs replace the page content. Watch for that.
  new MutationObserver(list => {
    if (list.some(m => m.target === view)) enter();
    stagger();
  }).observe(view, { childList: true, subtree: true });
})();
