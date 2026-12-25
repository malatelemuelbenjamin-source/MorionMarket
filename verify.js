// MorionMarket — trust and verification.
// A store, a rider or a Sakay driver sends documents here.
// Only the admin can approve the set and give the verified badge.

const DOC_SETS = {
  store: [
    { key: 'permit', name: "Mayor's / business permit", req: true, hint: 'A clear photo of your valid business permit.' },
    { key: 'dti', name: 'DTI or SEC registration', req: false, hint: 'Optional. It adds trust to your store.' },
    { key: 'govId', name: 'Owner valid ID', req: true, hint: 'Any government ID with your photo.' },
    { key: 'selfie', name: 'Selfie holding your ID', req: true, hint: 'Your face and the ID must be clear.', capture: 'user' },
    { key: 'storefront', name: 'Store front photo', req: true, hint: 'Your stall or shop with the sign visible.', capture: 'environment' },
    { key: 'clearance', name: 'Barangay clearance', req: true, hint: 'Clearance for the address of your store.' }
  ],
  rider: [
    { key: 'govId', name: 'Other government ID', req: true, hint: 'Any other government ID with your photo and number.' },
    { key: 'license', name: "Driver's license", req: true, hint: 'Front side, with the number clear.' },
    { key: 'orcr', name: 'OR/CR of your motorcycle / vehicle', req: true, hint: 'Official receipt and certificate of registration, for the unit you use for delivery.' },
    { key: 'selfie', name: 'Selfie with your license', req: true, hint: 'Hold the license next to your face.', capture: 'user' },
    { key: 'clearance', name: 'Barangay or police clearance', req: false, hint: 'Optional. It adds trust.' }
  ],
  driver: [
    { key: 'govId', name: 'Other government ID', req: true, hint: 'Any other government ID with your photo and number.' },
    { key: 'license', name: "Driver's license", req: true, hint: 'Front side, with the number clear.' },
    { key: 'orcr', name: 'OR/CR of your vehicle', req: true, hint: 'Official receipt and certificate of registration.' },
    { key: 'franchise', name: 'Tricycle or van franchise', req: false, hint: 'Optional. A copy of your franchise.' },
    { key: 'selfie', name: 'Selfie with your license', req: true, hint: 'Hold the license next to your face.', capture: 'user' },
    { key: 'clearance', name: 'Barangay or police clearance', req: false, hint: 'Optional. It adds trust.' }
  ]
};

const VERIFY_LABEL = {
  none: 'Not sent yet',
  pending: 'Waiting for the admin',
  approved: 'Verified',
  rejected: 'Needs a new file'
};

function docSet(kind) { return DOC_SETS[kind] || DOC_SETS.store; }

function verifyOf(rec) {
  const v = (rec && rec.verify) || {};
  return {
    status: v.status || 'none',
    docs: v.docs || {},
    note: v.note || '',
    sent: v.sent || '',
    reviewed: v.reviewed || ''
  };
}

function isVerified(rec) { return !!(rec && rec.verified); }
function docDone(rec, key) { return !!verifyOf(rec).docs[key]; }

function missingDocs(kind, rec) {
  const docs = verifyOf(rec).docs;
  return docSet(kind).filter(d => d.req && !docs[d.key]);
}

function verifyBadge(rec, label) {
  if (!isVerified(rec)) return '';
  const text = String(label || 'Verified').replace(/^✔\s*/, '');
  return `<span class="vbadge" title="The admin checked the documents of this account">${esc(text)}</span>`;
}

function verifyStatusBadge(rec) {
  const st = verifyOf(rec).status;
  return `<span class="badge ${st === 'approved' ? 'approved' : st === 'rejected' ? 'declined' : 'pending'}">${esc(VERIFY_LABEL[st] || st)}</span>`;
}

/* ---------- image help ---------- */

function pickImage(capture) {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    if (capture) inp.setAttribute('capture', capture);
    inp.onchange = () => resolve(inp.files && inp.files[0] ? inp.files[0] : null);
    inp.oncancel = () => resolve(null);
    inp.click();
  });
}

// A phone photo is 3 to 8 MB. Shrink it once, then keep the JPEG.
function shrinkPhoto(file, maxW, quality) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type || '')) { reject(new Error('Please choose an image file.')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxW / img.width);
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * scale));
        cv.height = Math.max(1, Math.round(img.height * scale));
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(blob => {
          if (blob) resolve(blob);
          else reject(new Error('That image could not be saved.'));
        }, 'image/jpeg', quality);
      } catch (err) { reject(err); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That image could not be read.')); };
    img.src = url;
  });
}

// A small data URL. Demo mode and the private document table use this.
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('That image could not be read.'));
    reader.readAsDataURL(blob);
  });
}

// One place for every shop photo.
// Live mode: the file goes to Supabase Storage and we keep only its URL.
// Demo mode: the file stays in this browser as a small data URL.
async function saveImage(file, opts) {
  const o = opts || {};
  const blob = await shrinkPhoto(file, o.maxW || 900, o.quality || 0.62);
  if (window.MMDB && MMDB.online) return await MMDB.uploadPhoto(blob, o.folder || 'photos');
  return await blobToDataUrl(blob);
}

// A photo that the store no longer uses is removed from Storage.
// A data URL, or a photo from another bucket, is skipped.
function dropImage(url) {
  if (!url || !/^https?:\/\//.test(url)) return;
  if (!window.MMDB || !MMDB.online) return;
  MMDB.deletePhoto(url).catch(() => {});
}

/* ---------- who owns the record ---------- */

function verifyTarget(kind, key) {
  if (kind === 'store') return state.stores.find(s => s.id === key) || null;
  const list = kind === 'rider' ? state.riders : state.drivers;
  return list.find(r => normEmail(r.email) === normEmail(key)) || null;
}

function verifyOwner(kind, rec) {
  const u = currentUser();
  if (!u || !rec) return false;
  if (kind === 'store') return normEmail(rec.ownerEmail) === normEmail(u.email);
  return normEmail(rec.email) === normEmail(u.email);
}

function verifyKeyOf(kind, rec) {
  return kind === 'store' ? rec.id : rec.email;
}

/* ---------- the form a seller, rider or driver sees ---------- */

function verifyCard(kind, rec, opts) {
  const options = opts || {};
  const set = docSet(kind);
  const v = verifyOf(rec);
  const approved = v.status === 'approved';
  const pending = v.status === 'pending';
  const missing = missingDocs(kind, rec);
  const need = set.filter(d => d.req).length;
  // An approved set is complete, even when the demo data keeps no files.
  const done = approved ? need : need - missing.length;
  const pct = Math.round((done / need) * 100);
  const note = approved
    ? `<p class="vnote ok">${verifyBadge(rec)} Documents checked${v.reviewed ? ' on ' + esc(v.reviewed) : ''}. Buyers see your badge on your page.</p>`
    : pending
      ? `<p class="vnote pend">⏳ Sent${v.sent ? ' on ' + esc(v.sent) : ''}. The admin is checking your ${need} files now. You can still replace a file.</p>`
      : v.status === 'rejected'
        ? `<p class="vnote bad">✖ The admin needs a new file.${v.note ? ' Reason: ' + esc(v.note) : ''}</p>`
        : `<p class="vnote">Send all ${need} files. The admin will check them and give you the ✔ verified badge.</p>`;
  return `<div class="panel vcard">
    <div class="block-head row" style="margin-bottom:8px">
      <div>
        <span class="kicker">${kind === 'store' ? 'Store verification' : kind === 'rider' ? 'Rider verification' : 'Driver verification'}</span>
        <h2 style="margin:0">${approved ? '✔ Verified' : 'Documents and badge'}</h2>
      </div>
      ${verifyStatusBadge(rec)}
    </div>
    ${note}
    <div class="vbar" role="img" aria-label="${done} of ${need} required files"><i style="width:${pct}%"></i></div>
    <p class="vhint">${done} of ${need} required files ${approved ? 'approved' : 'ready'}</p>
    <div class="doclist">
      ${set.map(d => {
        const doc = v.docs[d.key];
        const docSrc = doc ? safeImgSrc(doc.data) : '';
        return `<div class="docrow">
          <span class="dthumb">${docSrc ? `<img src="${esc(docSrc)}" alt="${esc(d.name)}">` : '📄'}</span>
          <div class="dinfo">
            <b>${esc(d.name)}${d.req ? ' <span class="req">required</span>' : ' <span class="opt">optional</span>'}</b>
            <small>${doc ? 'Sent ' + esc(doc.at || '') : esc(d.hint)}</small>
          </div>
          <div class="dacts">
            ${docSrc ? `<button type="button" class="btn sm line" data-viewdoc="${esc(docSrc)}" data-docname="${esc(d.name)}">View</button>` : ''}
            <button type="button" class="btn sm${doc ? ' line' : ''}" data-doc-upload="${d.key}" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}" data-capture="${d.capture || ''}">${doc ? 'Replace' : 'Upload'}</button>
            ${doc ? `<button type="button" class="btn sm bad" data-doc-remove="${d.key}" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}">Remove</button>` : ''}
          </div>
        </div>`;
      }).join('')}
    </div>
    <div class="modal-actions" style="justify-content:flex-start">
      <button type="button" class="btn" data-doc-submit="1" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}" ${missing.length ? 'disabled' : ''}>
        ${pending ? 'Send the files again' : 'Send to the admin'}
      </button>
      ${missing.length ? `<span class="formnote">Add ${missing.length} more file${missing.length > 1 ? 's' : ''} to send.</span>` : ''}
    </div>
    ${options.extra || ''}
  </div>`;
}

/* What the admin checked, as a public list. The pictures stay private. */
function verifySummary(rec) {
  const v = verifyOf(rec);
  if (v.status !== 'approved') return '';
  const names = docSet('store').filter(d => d.req).map(d => d.name);
  return `<div class="vsummary">
    <b>✔ Checked by the MorionMarket admin</b>
    <ul>${names.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    ${v.reviewed ? `<small>Verified on ${esc(v.reviewed)}</small>` : ''}
  </div>`;
}

/* ---------- admin review ---------- */

function adminVerifyList(kind, rec, label) {
  const v = verifyOf(rec);
  const set = docSet(kind);
  const missing = missingDocs(kind, rec);
  const name = kind === 'store' ? rec.name : rec.name;
  return `<div class="admin-item vitem">
    <span class="thumb">${kind === 'store' ? catOf(rec.cat).ico : kind === 'rider' ? '🛵' : vehOf(rec.vehicle).ico}</span>
    <div class="info">
      <b>${esc(name)}</b> ${verifyStatusBadge(rec)} ${isVerified(rec) ? verifyBadge(rec) : ''}
      <p>${esc(label)}</p>
      <p>${v.status === 'none' ? 'No file sent yet.' : `${set.filter(d => v.docs[d.key]).length} of ${set.length} files sent${v.sent ? ' · ' + esc(v.sent) : ''}`}${missing.length ? ' · missing ' + missing.length + ' required' : ''}</p>
      ${v.note ? `<p>Reason: ${esc(v.note)}</p>` : ''}
      <div class="docmini">
        ${set.map(d => {
          const doc = v.docs[d.key];
          const docSrc = doc ? safeImgSrc(doc.data) : '';
          return `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0">
            ${docSrc ? `<button type="button" class="dmini" data-viewdoc="${esc(docSrc)}" data-docname="${esc(d.name)}">
              <img src="${esc(docSrc)}" alt="${esc(d.name)}"><span>${esc(d.name)}</span></button>`
              : `<span class="formnote">${esc(d.name)}: no file yet</span>`}
            <span class="dacts">
              <button type="button" class="btn sm line" data-doc-upload="${d.key}" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}" data-capture="${d.capture || ''}">${doc ? 'Replace' : 'Upload'}</button>
              ${doc ? `<button type="button" class="btn sm bad" data-doc-remove="${d.key}" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}">Remove</button>` : ''}
            </span>
          </div>`;
        }).join('')}
      </div>
    </div>
    <div class="acts">
      ${v.status !== 'approved' ? `<button type="button" class="btn sm ok" data-vapprove="1" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}">Approve and give badge</button>` : ''}
      ${v.status !== 'rejected' ? `<button type="button" class="btn sm bad" data-vreject="1" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}">Reject</button>` : ''}
      ${isVerified(rec) ? `<button type="button" class="btn sm line" data-vbadge="off" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}">Remove badge</button>`
        : `<button type="button" class="btn sm line" data-vbadge="on" data-kind="${kind}" data-key="${esc(verifyKeyOf(kind, rec))}">Give badge only</button>`}
    </div>
  </div>`;
}

/* ---------- one click handler for every upload ---------- */

document.addEventListener('click', async e => {
  const t = e.target;

  const view = t.closest('[data-viewdoc]');
  if (view) {
    e.preventDefault();
    const imgSrc = safeImgSrc(view.dataset.viewdoc);
    if (!imgSrc) { toast('Invalid image URL.', 'bad'); return; }
    openModal(`<div class="modal-body">
      <h3>${esc(view.dataset.docname || 'Document')}</h3>
      <img class="docbig" src="${esc(imgSrc)}" alt="${esc(view.dataset.docname || 'Document')}">
      <div class="modal-actions"><button class="btn" type="button" id="contactOk">Close</button></div>
    </div>`, true);
    const ok = $('#contactOk');
    if (ok) ok.addEventListener('click', closeModal);
    return;
  }

  const up = t.closest('[data-doc-upload]');
  if (up) {
    e.preventDefault();
    const kind = up.dataset.kind;
    const rec = verifyTarget(kind, up.dataset.key);
    if (!rec) return;
    if (!verifyOwner(kind, rec) && !isAdmin()) { toast('You can only send your own files.', 'bad'); return; }
    const file = await pickImage(up.dataset.capture || '');
    if (!file) return;
    try {
      const data = await blobToDataUrl(await shrinkPhoto(file, 560, 0.55));
      rec.verify = verifyOf(rec);
      rec.verify.docs[up.dataset.docUpload] = { name: file.name || 'photo.jpg', data, at: today() };
      if (rec.verify.status === 'approved' || rec.verify.status === 'pending') {
        // A new file needs a new check.
        rec.verify.status = 'pending';
      }
      save();
      render();
      if (typeof paintAdmin === 'function' && isAdmin() && location.hash.indexOf('admin') > -1) paintAdmin();
      toast(isAdmin() ? 'File saved.' : 'File saved. Send it to the admin when every file is ready.', 'ok');
    } catch (err) {
      toast(err.message || 'That file could not be saved.', 'bad');
    }
    return;
  }

  const rm = t.closest('[data-doc-remove]');
  if (rm) {
    e.preventDefault();
    const rec = verifyTarget(rm.dataset.kind, rm.dataset.key);
    if (!rec) return;
    if (!verifyOwner(rm.dataset.kind, rec) && !isAdmin()) return;
    rec.verify = verifyOf(rec);
    delete rec.verify.docs[rm.dataset.docRemove];
    rec.verify.status = 'none';
    rec.verified = false;
    save();
    render();
    if (typeof paintAdmin === 'function' && isAdmin()) paintAdmin();
    return;
  }

  const sub = t.closest('[data-doc-submit]');
  if (sub) {
    e.preventDefault();
    const kind = sub.dataset.kind;
    const rec = verifyTarget(kind, sub.dataset.key);
    if (!rec) return;
    if (missingDocs(kind, rec).length) { toast('Add every required file first.', 'bad'); return; }
    rec.verify = verifyOf(rec);
    rec.verify.status = 'pending';
    rec.verify.sent = today();
    rec.verify.note = '';
    save();
    render();
    toast('Files sent. The admin will check them soon.', 'ok');
    return;
  }

  /* admin only below this line */
  if (!isAdmin()) return;

  const ok = t.closest('[data-vapprove]');
  if (ok) {
    e.preventDefault();
    const kind = ok.dataset.kind;
    const rec = verifyTarget(kind, ok.dataset.key);
    if (!rec) return;
    rec.verify = verifyOf(rec);
    rec.verify.status = 'approved';
    rec.verify.reviewed = today();
    rec.verify.note = '';
    rec.verified = true;
    save();
    if (typeof paintAdmin === 'function') paintAdmin();
    renderHeader();
    toast(`${kind === 'store' ? rec.name : rec.name} is verified. The badge is on.`, 'ok');
    return;
  }

  const no = t.closest('[data-vreject]');
  if (no) {
    e.preventDefault();
    const kind = no.dataset.kind;
    const rec = verifyTarget(kind, no.dataset.key);
    if (!rec) return;
    openModal(`<div class="modal-body">
      <h3>Send files back for revision</h3>
      <p class="sub">Write a short reason shown to ${esc(rec.name || 'the owner')}.</p>
      <form id="verRejectForm">
        <label class="field"><span>Reason</span>
          <textarea name="reason" rows="3" maxlength="300" required>The photo is blurry. Please send a clear one.</textarea>
        </label>
        <div class="modal-actions">
          <button class="btn line" type="button" id="verRejectCancel">Cancel</button>
          <button class="btn bad" type="submit">Send back</button>
        </div>
      </form>
    </div>`);
    $('#verRejectCancel')?.addEventListener('click', closeModal);
    $('#verRejectForm')?.addEventListener('submit', ev => {
      ev.preventDefault();
      const reason = String(new FormData(ev.target).get('reason') || '').trim() || 'The photo is blurry. Please send a clear one.';
      rec.verify = verifyOf(rec);
      rec.verify.status = 'rejected';
      rec.verify.note = reason;
      rec.verify.reviewed = today();
      rec.verified = false;
      save();
      closeModal();
      if (typeof paintAdmin === 'function') paintAdmin();
      toast('Sent back to the owner.', 'ok');
    });
    return;
  }

  const badge = t.closest('[data-vbadge]');
  if (badge) {
    e.preventDefault();
    const kind = badge.dataset.kind;
    const rec = verifyTarget(kind, badge.dataset.key);
    if (!rec) return;
    rec.verified = badge.dataset.vbadge === 'on';
    save();
    if (typeof paintAdmin === 'function') paintAdmin();
    renderHeader();
    toast(rec.verified ? 'Badge on.' : 'Badge removed.');
    return;
  }
});

/* ---------- own photos: cover, gallery, hero ---------- */

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-upload]');
  if (!t) return;
  e.preventDefault();
  const what = t.dataset.upload;

  // Check the owner and the limit first. A blocked upload must not leave a file.
  if (what === 'hero' && !isAdmin()) return;
  const store = what === 'hero' ? null
    : myStore() || (isAdmin() ? state.stores.find(s => s.id === t.dataset.store) : null);
  if (what !== 'hero' && !store) { toast('Open this from your seller page.', 'bad'); return; }
  if (what === 'hero' && (state.site.heroPhotos || []).length >= 3) {
    toast('Three hero photos is the limit. Remove one first.', 'bad'); return;
  }
  if (what === 'gallery' && (store.photos || []).length >= 4) {
    toast('Four photos is the limit. Remove one first.', 'bad'); return;
  }

  const file = await pickImage(what === 'cover' || what === 'hero' ? 'environment' : '');
  if (!file) return;
  try {
    const data = await saveImage(file, {
      maxW: what === 'gallery' ? 900 : 1200,
      quality: 0.62,
      folder: what === 'hero' ? 'hero' : what === 'gallery' ? 'gallery' : 'covers'
    });
    if (what === 'hero') {
      state.site.heroPhotos = state.site.heroPhotos || [];
      state.site.heroPhotos.push(data);
      save();
      if (typeof paintAdmin === 'function') paintAdmin();
      render();
      toast('Hero photo added.', 'ok');
      return;
    }
    if (what === 'cover') {
      const old = store.photo;
      store.photo = data;
      save();
      render();
      if (old && old !== data) dropImage(old);
      toast('New cover photo saved.', 'ok');
      return;
    }
    store.photos = store.photos || [];
    store.photos.push(data);
    save();
    render();
    toast('Photo added to your store page.', 'ok');
  } catch (err) {
    toast(err.message || 'That photo could not be saved.', 'bad');
  }
});

document.addEventListener('click', e => {
  const t = e.target.closest('[data-delphoto]');
  if (!t) return;
  e.preventDefault();
  const store = myStore() || (isAdmin() ? state.stores.find(s => s.id === t.dataset.store) : null);
  if (!store) return;
  store.photos = store.photos || [];
  const gone = store.photos.splice(Number(t.dataset.delphoto), 1)[0];
  save();
  render();
  if (gone) dropImage(gone);
  toast('Photo removed.');
});

function today() { return new Date().toISOString().slice(0, 10); }
