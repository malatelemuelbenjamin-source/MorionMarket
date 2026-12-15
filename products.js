// MorionMarket — product list and product photos.
// A seller edits the products of their own store.
// The admin edits every store, from Admin → Stores → Products.

let productModalStore = '';

function canEditStore(store) {
  const u = currentUser();
  if (!u || !store) return false;
  if (isAdmin()) return true;
  return !!(store.ownerEmail && normEmail(store.ownerEmail) === normEmail(u.email));
}

function productThumb(store, p) {
  const src = p[2] ? safeImgSrc(p[2]) : '';
  if (src) return `<img src="${esc(src)}" alt="${esc(p[0])}">`;
  return catOf(store.cat).ico;
}

/* The manage list: one row for each product, with its own photo. */
function productsPanel(store) {
  const list = store.products || [];
  const can = canEditStore(store);
  return `<div class="panel pmanager">
    <div class="block-head row" style="margin-bottom:10px">
      <div>
        <h2 style="margin:0">Products &amp; prices</h2>
        <p>${list.length ? list.length + ' product' + (list.length === 1 ? '' : 's') : 'No product yet.'}${can ? ' Add a photo of the real item for each one.' : ''}</p>
      </div>
      ${can ? `<button class="btn sm" data-prod="add" data-store="${store.id}">Add product</button>` : ''}
    </div>
    ${list.length ? `<div class="prow-list">${list.map((p, i) => `<div class="prow">
      <span class="pthumb">${productThumb(store, p)}</span>
      <div class="pinfo"><b>${esc(p[0])}</b><small>${peso(p[1])}</small></div>
      ${can ? `<div class="pacts">
        <button class="btn sm line" data-pphoto="${i}" data-store="${store.id}">${p[2] ? 'Change photo' : 'Add photo'}</button>
        <button class="btn sm line" data-prod="edit" data-store="${store.id}" data-i="${i}">Edit</button>
        <button class="btn sm bad" data-prod="del" data-store="${store.id}" data-i="${i}">Delete</button>
      </div>` : ''}
    </div>`).join('')}</div>` : '<p class="formnote">Each product shows as a card on the store page. A photo makes it stand out.</p>'}
  </div>`;
}

/* The cards that buyers see on the store page. */
function productCards(store) {
  const ico = catOf(store.cat).ico;
  return (store.products || []).map((p, i) => {
    const src = p[2] ? safeImgSrc(p[2]) : '';
    return `<article class="pcard" style="--i:${i}">
      <div class="pimg">${src
        ? `<img src="${esc(src)}" alt="${esc(p[0])}" loading="lazy">`
        : `<span class="pemoji">${ico}</span>`}</div>
      <div class="pbody">
        <h3>${esc(p[0])}</h3>
        <div class="pfoot">
          <span class="pprice">${peso(p[1])}</span>
          <a class="porder" href="#/deliver?store=${encodeURIComponent(store.id)}">Order →</a>
        </div>
      </div>
      <i class="pshine"></i>
    </article>`;
  }).join('');
}

/* A slow moving strip of the product photos. It stops when the pointer is on it. */
function productShowcase(store) {
  const shown = (store.products || []).filter(p => p[2] && safeImgSrc(p[2]));
  if (!shown.length) return '';
  const tile = p => `<div class="pslide"><img src="${esc(safeImgSrc(p[2]))}" alt="${esc(p[0])}" loading="lazy"><span>${esc(p[0])}</span></div>`;
  // Repeat the photos so one half of the strip is wider than the panel.
  const reps = Math.max(1, Math.ceil(6 / shown.length));
  const half = Array.from({ length: reps }, () => shown.map(tile).join('')).join('');
  return `<div class="pshow" aria-label="Photos of the products">
    <div class="ptrack"><div class="phalf">${half}</div><div class="phalf" aria-hidden="true">${half}</div></div>
  </div>`;
}

function openProductManager(store) {
  if (!canEditStore(store)) return;
  productModalStore = store.id;
  openModal(`<div class="modal-body">${productsPanel(store)}</div>`, true);
}

/* After a change, paint the open manager window again. */
function refreshProductModal() {
  const dlg = $('#modal');
  if (!productModalStore || !dlg || !dlg.open) return;
  const store = state.stores.find(x => x.id === productModalStore);
  if (!store) return;
  $('#modalBody').innerHTML = `<div class="modal-body">${productsPanel(store)}</div>`;
}

document.addEventListener('click', async e => {
  const t = e.target;

  const manage = t.closest('[data-manage]');
  if (manage) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === manage.dataset.manage);
    if (store) openProductManager(store);
    return;
  }

  const adm = t.closest('[data-admproducts]');
  if (adm) {
    e.preventDefault();
    if (!isAdmin()) return;
    const store = state.stores.find(x => x.id === adm.dataset.admproducts);
    if (store) openProductManager(store);
    return;
  }

  const prod = t.closest('[data-prod]');
  if (prod) {
    e.preventDefault();
    const s = state.stores.find(x => x.id === prod.dataset.store);
    if (!s) return;
    if (!canEditStore(s)) { toast('You can edit only your own store.', 'bad'); return; }
    const i = prod.dataset.i != null ? Number(prod.dataset.i) : -1;
    const act = prod.dataset.prod;
    if (act === 'del') {
      const pname = (s.products[i] && s.products[i][0]) || 'this product';
      openConfirmModal('Delete product?', `Remove "${pname}" from ${s.name}?`, () => {
        const gone = s.products.splice(i, 1)[0];
        save(); render(); refreshProductModal();
        if (gone && gone[2]) dropImage(gone[2]);
        toast('Product deleted.');
      }, 'Delete');
      return;
    }
    const p = i >= 0 ? s.products[i] : ['', '', ''];
    openModal(`<div class="modal-body">
      <h3>${i >= 0 ? 'Edit product' : 'Add product'}</h3>
      <form id="prodForm" data-store="${s.id}" data-i="${i}">
        <label class="field"><span>Product name</span><input name="name" required value="${esc(p[0])}" placeholder="e.g. Pork belly (1 kg)"></label>
        <label class="field"><span>Price (₱)</span><input name="price" type="number" min="0" required value="${p[1] !== '' ? esc(p[1]) : ''}"></label>
        <div class="modal-actions"><button class="btn" type="submit">Save</button></div>
      </form>
      <p class="formnote">${i >= 0
        ? 'Use Change photo on the product row to send a photo of the real item.'
        : 'Save it first, then add a photo from the product row.'}</p>
    </div>`, false);
    $('#prodForm').addEventListener('submit', ev => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const name = String(fd.get('name')).trim();
      const price = Number(fd.get('price')) || 0;
      if (!name) { toast('Add a product name.', 'bad'); return; }
      if (i >= 0) s.products[i] = [name, price, p[2] || ''];
      else s.products.push([name, price, '']);
      save(); closeModal(); render(); refreshProductModal();
      toast('Product saved.', 'ok');
    });
    return;
  }

  const ph = t.closest('[data-pphoto]');
  if (ph) {
    e.preventDefault();
    const s = state.stores.find(x => x.id === ph.dataset.store);
    if (!s) return;
    if (!canEditStore(s)) { toast('You can edit only your own store.', 'bad'); return; }
    const i = Number(ph.dataset.pphoto);
    const p = s.products[i];
    if (!p) return;
    const file = await pickImage('environment');
    if (!file) return;
    try {
      const data = await saveImage(file, { maxW: 900, quality: 0.62, folder: 'products' });
      const old = p[2];
      s.products[i] = [p[0], p[1], data];
      save(); render(); refreshProductModal();
      if (old && old !== data) dropImage(old);
      toast('Product photo saved. It shows on your store page.', 'ok');
    } catch (err) {
      toast(err.message || 'That photo could not be saved.', 'bad');
    }
  }
});
