// MorionMarket — OpenStreetMap view.
// Leaflet draws the map and OpenStreetMap gives the tiles and the place data.
// Every map needs the credit line, so the attribution stays on.

const MAP_TILE = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const MAP_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
const MAP_ISLAND = [13.38, 121.94];

let mmMap = null;

function mapReady() { return typeof window.L !== 'undefined' && typeof window.L.map === 'function'; }

/* A few hundred meters of spread, so two stores in one town do not hide each other. */
function storePoint(s) {
  const p = TOWN_POINT[s.town] || MAP_ISLAND;
  const seed = String(s.id).split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
  return [p[0] + ((seed % 13) - 6) * 0.0032, p[1] + ((seed % 11) - 5) * 0.0032];
}

function storeIcon(verified) {
  return L.divIcon({
    className: 'mmpin' + (verified ? ' ok' : ''),
    html: '<span>' + (verified ? '✔' : '🎭') + '</span>',
    iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -16]
  });
}

function townIcon() {
  return L.divIcon({ className: 'mmpin town', html: '<span>📍</span>', iconSize: [26, 26], iconAnchor: [13, 13] });
}

function buildMap(el, center, zoom) {
  const map = L.map(el, { scrollWheelZoom: false, zoomControl: true }).setView(center, zoom);
  L.tileLayer(MAP_TILE, { maxZoom: 19, attribution: MAP_ATTR }).addTo(map);
  return map;
}

function destroyMap() {
  if (mmMap) { try { mmMap.remove(); } catch (e) { /* already gone */ } mmMap = null; }
}

function storePopup(s) {
  return `<div class="mpop"><b>${esc(s.name)}</b>
    <small>${esc(catOf(s.cat).name)} · ${esc(s.barangay)}, ${esc(s.town)}</small>
    ${isVerified(s) ? '<small class="mpok">✔ Verified seller</small>' : ''}
    <a class="btn sm" href="#/store/${encodeURIComponent(s.id)}">Open store</a></div>`;
}

function mountMaps() {
  destroyMap();
  const el = document.querySelector('[data-map]');
  if (!el || !mapReady()) return;
  const kind = el.dataset.map;

  if (kind === 'market') {
    mmMap = buildMap(el, MAP_ISLAND, 10);
    const live = liveStores();
    live.forEach(s => {
      L.marker(storePoint(s), { icon: storeIcon(isVerified(s)), title: s.name })
        .addTo(mmMap).bindPopup(storePopup(s));
    });
    if (!live.length) mmMap.setView(MAP_ISLAND, 10);
    return;
  }

  if (kind === 'store') {
    const s = state.stores.find(x => x.id === el.dataset.store);
    if (!s) return;
    mmMap = buildMap(el, storePoint(s), 14);
    L.marker(storePoint(s), { icon: storeIcon(isVerified(s)) }).addTo(mmMap).bindPopup(storePopup(s)).openPopup();
    L.circle(storePoint(s), { radius: 350, color: '#b0202f', weight: 1, opacity: .5, fillOpacity: .08 }).addTo(mmMap);
    return;
  }

  if (kind === 'route') {
    const form = document.getElementById('sakayBook');
    const a = form ? form.from.value : 'Boac';
    const b = form ? form.to.value : 'Gasan';
    const pa = TOWN_POINT[a] || MAP_ISLAND, pb = TOWN_POINT[b] || MAP_ISLAND;
    mmMap = buildMap(el, [ (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2 ], 10);
    L.marker(pa, { icon: townIcon() }).addTo(mmMap).bindPopup(`<b>Pick-up</b><br>${esc(a)}`);
    L.marker(pb, { icon: townIcon() }).addTo(mmMap).bindPopup(`<b>Drop-off</b><br>${esc(b)}`);
    L.polyline([pa, pb], { color: '#b0202f', weight: 3, dashArray: '6 8', opacity: .8 }).addTo(mmMap);
    mmMap.fitBounds(L.latLngBounds([pa, pb]).pad(0.5));
    return;
  }

  if (kind === 'drop') {
    const form = document.getElementById('deliverBook');
    const store = form ? state.stores.find(x => x.id === form.storeId.value) : null;
    const town = form ? form.town.value : 'Boac';
    const ps = store ? storePoint(store) : MAP_ISLAND;
    const pt = TOWN_POINT[town] || MAP_ISLAND;
    mmMap = buildMap(el, [ (ps[0] + pt[0]) / 2, (ps[1] + pt[1]) / 2 ], 11);
    if (store) L.marker(ps, { icon: storeIcon(isVerified(store)) }).addTo(mmMap).bindPopup(storePopup(store));
    L.marker(pt, { icon: townIcon() }).addTo(mmMap).bindPopup(`<b>Drop-off</b><br>${esc(town)}`);
    L.polyline([ps, pt], { color: '#b0202f', weight: 3, dashArray: '6 8', opacity: .8 }).addTo(mmMap);
    mmMap.fitBounds(L.latLngBounds([ps, pt]).pad(0.4));
    return;
  }
}

/* ---------- the map page ---------- */

function viewMap() {
  const live = liveStores();
  const good = live.filter(isVerified);
  return `<section class="block wrap">
    <div class="block-head">
      <span class="kicker">Marinduque on the map</span>
      <h2>Where the suki are</h2>
      <p>Every live store of MorionMarket, pinned on its town. A ✔ pin means the admin checked the documents.</p>
    </div>
    <div class="towns" style="margin-bottom:14px">
      ${TOWNS.map(t => `<a class="town has" href="#/stores?town=${encodeURIComponent(t)}">📍 ${esc(t)} <span class="n">${live.filter(s => s.town === t).length}</span></a>`).join('')}
    </div>
    <div class="map" data-map="market"></div>
    <p class="formnote">Map data and tiles: © OpenStreetMap contributors. The pins show the town center, not the exact door of the shop.</p>
    <div class="block-head row" style="margin-top:18px">
      <div><h2>✔ Verified sellers</h2><p>Business permit, ID and store photo, checked by the admin.</p></div>
      <a class="btn sm line" href="#/stores">All stores</a>
    </div>
    <div class="stores">${good.length ? good.map(storeCard).join('') : '<p style="color:var(--muted)">No verified store yet. The admin gives the badge after the check.</p>'}</div>
  </section>`;
}
