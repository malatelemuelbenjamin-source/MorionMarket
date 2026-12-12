// MorionMarket — phone helpers. This file loads last, after portals.js and admin.js.

/* Copy each column head to its cells, so a table can stack as small cards on a phone. */
function labelTables() {
  document.querySelectorAll('table.table').forEach(t => {
    const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
    [...t.querySelectorAll('tbody td')].forEach(td => { td.dataset.label = heads[td.cellIndex] || ''; });
  });
}

/* Tables are drawn again when the page or a tab changes, so watch for new ones. */
document.addEventListener('DOMContentLoaded', () => {
  const view = document.getElementById('view');
  if (view) new MutationObserver(labelTables).observe(view, { childList: true, subtree: true });
  labelTables();
  // The first draw can run before this file is ready. Re-draw only if boot already completed.
  if (window.__mmBooted && typeof render === 'function') render();
});
