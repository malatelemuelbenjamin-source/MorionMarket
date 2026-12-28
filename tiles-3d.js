// MorionMarket — 3D animated icons for the home town and category tiles.
// It upgrades the tiles after render. It never saves or changes data.

(function () {
  'use strict';

  const TOWN_ICONS = {
    boac: '🏛️', gasan: '🎭', buenavista: '🌾',
    mogpog: '⛰️', 'santa cruz': '🏝️', torrijos: '🐠'
  };
  const TOWN_ACCENTS = ['d3-a1', 'd3-a2', 'd3-a3', 'd3-a4', 'd3-a5', 'd3-a6'];

  function iconPod(emoji, idx, extraClass) {
    const ico = document.createElement('span');
    ico.className = 'ico d3-ico' + (extraClass ? ' ' + extraClass : '');
    ico.setAttribute('aria-hidden', 'true');
    ico.style.setProperty('--d3i', String(idx || 0));
    const fl = document.createElement('span');
    fl.className = 'd3-float';
    const em = document.createElement('span');
    em.className = 'd3-emoji';
    em.textContent = emoji;
    const ring = document.createElement('span');
    ring.className = 'd3-ring';
    fl.appendChild(em);
    fl.appendChild(ring);
    const shine = document.createElement('span');
    shine.className = 'd3-shine';
    ico.appendChild(fl);
    ico.appendChild(shine);
    return ico;
  }

  function enhanceTiles(view) {
    view.querySelectorAll('.cats > .cat').forEach((cat, i) => {
      const ico = cat.querySelector('.ico');
      if (!ico || ico.classList.contains('d3-ico')) return;
      const emoji = (ico.textContent || '').trim() || '🛍️';
      ico.replaceWith(iconPod(emoji, i));
    });
    view.querySelectorAll('.towns > .town').forEach((town, i) => {
      if (town.querySelector('.d3-ico')) return;
      const nEl = town.querySelector('.n');
      const count = nEl ? nEl.textContent.trim() : '';
      let name = town.dataset.town || '';
      if (!name) {
        name = Array.from(town.childNodes)
          .filter(n => n.nodeType === 3)
          .map(n => n.textContent).join(' ').replace(/📍/g, '').trim();
      }
      if (!name) return;
      const emoji = TOWN_ICONS[name.toLowerCase()] || '📍';
      town.classList.add('d3-tile');
      town.textContent = '';
      town.appendChild(iconPod(emoji, i, TOWN_ACCENTS[i % TOWN_ACCENTS.length]));
      const b = document.createElement('b');
      b.textContent = name;
      town.appendChild(b);
      if (count !== '') {
        const n = document.createElement('span');
        n.className = 'n';
        n.textContent = count;
        town.appendChild(n);
      }
    });
  }

  let queued = false;
  let view = null;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (view) enhanceTiles(view);
    });
  }

  function start() {
    view = document.getElementById('view');
    if (!view) return;
    enhanceTiles(view);
    new MutationObserver(schedule).observe(view, { childList: true, subtree: true });
    window.addEventListener('hashchange', schedule);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
