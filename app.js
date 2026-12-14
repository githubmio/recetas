/* Mi Recetario — app sin dependencias.
   Tus cambios se guardan en el teléfono (IndexedDB) y, si conectas Google Drive, se sincronizan
   con una carpeta de tu Drive (por defecto «Datos app Recetas"). */
'use strict';

// ---------- Utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const lines = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);
const now = () => Date.now();
const fmtDate = (t) => (t ? new Date(t).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : '—');

function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

// Ajustes pequeños del dispositivo (no se sincronizan).
const local = {
  get(k, def) { try { const v = localStorage.getItem('rec.' + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem('rec.' + k, JSON.stringify(v)); } catch { /* lleno */ } },
  del(k) { try { localStorage.removeItem('rec.' + k); } catch { /* nada */ } },
};

// IndexedDB: 'meta' guarda el documento de datos; 'photos' las fotos (Blob).
const idb = (() => {
  let p;
  const open = () => (p ||= new Promise((res, rej) => {
    const r = indexedDB.open('recetario', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('recipes')) d.createObjectStore('recipes', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos');
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = async (st, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(st, mode); const req = fn(t.objectStore(st));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    all: (st) => run(st, 'readonly', (s) => s.getAll()),
    keys: (st) => run(st, 'readonly', (s) => s.getAllKeys()),
    get: (st, k) => run(st, 'readonly', (s) => s.get(k)),
    put: (st, v, k) => run(st, 'readwrite', (s) => (k === undefined ? s.put(v) : s.put(v, k))),
    del: (st, k) => run(st, 'readwrite', (s) => s.delete(k)),
  };
})();

// ---------- Datos por defecto ----------
const DEFAULT_VIDEOS = [
  ['v1', 'Receta camarones', 'https://youtu.be/61wMSSIgmww'],
  ['v2', 'Chow mein de pollo', 'https://youtu.be/hcoPJKxSGdg'],
  ['v3', 'Hacer esta comida riquísima', 'https://youtu.be/0ZG_WzWH9cQ'],
  ['v4', 'Comida 2 casa Rosa', 'https://youtu.be/VGwhRnPMQms'],
  ['v5', 'Chow mein (fideos fritos)', 'https://youtu.be/JuHgjYYiwtg'],
  ['v6', 'Camarones fritos', 'https://youtu.be/gDSEeGm-Mxs'],
];
const DEFAULT_SITES = [
  ['s1', 'Google (recetas)', 'https://www.google.com/search?q=receta+{q}', '🌐'],
  ['s2', 'YouTube', 'https://www.youtube.com/results?search_query=receta+{q}', '▶️'],
  ['s3', 'La cocina de Frabisa', 'lacocinadefrabisa.lavozdegalicia.es', '🐚'],
  ['s4', 'Directo al Paladar', 'directoalpaladar.com', '🍽️'],
  ['s5', 'RecetasGratis', 'recetasgratis.net', '🥘'],
  ['s6', 'Cookpad', 'cookpad.com/es', '👩‍🍳'],
  ['s7', 'Recetas de Escándalo', 'recetasdeescandalo.com', '🥑'],
];
const DEFAULT_FOLDER = 'Datos app Recetas';
const COLLS = ['recipes', 'videos', 'sites', 'saved', 'favs', 'hidden', 'photos'];

// ---------- Documento de datos ----------
/* Cada colección es un objeto {id: entrada}. Cada entrada lleva t (hora del último cambio).
   Un borrado se guarda como {id, del: true, t} para que se propague al sincronizar.
   Al juntar dos copias (móvil y Drive) gana, entrada a entrada, la más reciente. */
function emptyDoc() { const d = { app: 'mi-recetario', v: 2 }; COLLS.forEach((c) => (d[c] = {})); return d; }
function seedDoc(doc, links) {
  DEFAULT_VIDEOS.forEach(([id, title, url], i) => { doc.videos[id] ||= { id, title, url, c: DEFAULT_VIDEOS.length - i, t: 0 }; });
  DEFAULT_SITES.forEach(([id, name, addr, icon], i) => { doc.sites[id] ||= { id, name, addr, icon, c: i, t: 0 }; });
  (links || []).forEach((l, i) => { const id = 'l' + i; doc.saved[id] ||= { id, name: l.name, url: l.url, c: links.length - i, t: 0 }; });
  return doc;
}
function mergeDocs(a, b) {
  const out = emptyDoc();
  for (const c of COLLS) {
    const A = a?.[c] || {}, B = b?.[c] || {};
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
      const x = A[k], y = B[k];
      out[c][k] = !y ? x : !x ? y : ((y.t || 0) > (x.t || 0) ? y : x);
    }
  }
  return out;
}
const sameDoc = (a, b) => JSON.stringify(COLLS.map((c) => sortObj(a[c]))) === JSON.stringify(COLLS.map((c) => sortObj(b[c])));
function sortObj(o) { return Object.keys(o || {}).sort().map((k) => [k, o[k]]); }

// ---------- Estado ----------
const S = {
  base: [], doc: emptyDoc(), photoURL: new Map(),
  filter: { q: '', cat: 'Todas' },
  version: null, wakeLock: null,
};
const live = (c) => Object.values(S.doc[c]).filter((x) => !x.del);

async function saveDoc() {
  await idb.put('meta', S.doc, 'doc');
  Sync.schedule();
}
function putItem(coll, item) { S.doc[coll][item.id] = { ...item, t: now() }; return saveDoc(); }
function removeItem(coll, id) { S.doc[coll][id] = { id, del: true, t: now() }; return saveDoc(); }
function setFlag(coll, id, v) { S.doc[coll][id] = { id, v, t: now() }; return saveDoc(); }

function recipes() {
  const map = new Map(S.base.map((r) => [r.id, r]));
  for (const r of Object.values(S.doc.recipes)) {
    if (r.del) { if (!S.base.some((b) => b.id === r.id)) map.delete(r.id); continue; }
    map.set(r.id, { ...(map.get(r.id) || {}), ...r });
  }
  return [...map.values()].filter((r) => !S.doc.hidden[r.id]?.v);
}
const getRecipe = (id) => recipes().find((r) => r.id === id);
const isFav = (r) => { const f = S.doc.favs[r.id]; return f ? !!f.v : !!r.fav; };
const categories = () => [...new Set(recipes().map((r) => r.cat).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
const videos = () => live('videos').sort((a, b) => (b.c || 0) - (a.c || 0));
const sites = () => live('sites').sort((a, b) => (a.c || 0) - (b.c || 0));
const saved = () => live('saved').sort((a, b) => (b.c || 0) - (a.c || 0));

// ---------- Fotos ----------
function setPhotoURL(id, blob) {
  const old = S.photoURL.get(id); if (old) URL.revokeObjectURL(old);
  if (blob) S.photoURL.set(id, URL.createObjectURL(blob)); else S.photoURL.delete(id);
}
async function savePhoto(id, blob, name, page = false) {
  await idb.put('photos', blob, id); setPhotoURL(id, blob);
  S.doc.photos[id] = { id, t: now(), ...(name ? { name } : {}), ...(page ? { page: true } : {}) }; await saveDoc();
}
async function deletePhoto(id) {
  const old = S.doc.photos[id];
  await idb.del('photos', id); setPhotoURL(id, null);
  S.doc.photos[id] = { id, del: true, t: now(), ...(old?.name ? { name: old.name } : {}) }; await saveDoc();
}
function resizeImage(file, max) {
  return new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? res(b) : rej()), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(); };
    img.src = url;
  });
}
const blobToDataURL = (b) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });

// ---------- Iconos (trazo, 24×24) ----------
const ICONS = {
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M9 8h7M9 11.5h5"/>',
  play: '<rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9.2 5 2.8-5 2.8z" fill="currentColor"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c2.7 2.6 4 5.8 4 9.5s-1.3 6.9-4 9.5c-2.7-2.6-4-5.8-4-9.5s1.3-6.9 4-9.5z"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  back: '<path d="M15 4.5 7.5 12l7.5 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
  camera: '<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h2l1.6-2h5.8l1.6 2h2A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .6-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 18.5z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  people: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.6-3.7 3.1-6 6.5-6s5.9 2.3 6.5 6"/><path d="M16 5.2a3.5 3.5 0 0 1 0 6.6M18.5 14.5c1.6.9 2.7 2.8 3 5.5"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
};
const ico = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

// ---------- Plato de loza (para recetas sin foto) ----------
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function plateSVG(seed, emoji, cls = '') {
  const h = hash(seed), cx = 100, cy = 100, N = 12 + (h % 4) * 4, kind = (h >> 3) % 4, inner = (h >> 6) % 3;
  const pt = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)].map((v) => v.toFixed(1)).join(',');
  let rim = '';
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 - Math.PI / 2, a2 = ((i + 0.5) / N) * Math.PI * 2 - Math.PI / 2, w = Math.PI / N;
    if (kind === 0) rim += `<circle cx="${(cx + 81 * Math.cos(a)).toFixed(1)}" cy="${(cy + 81 * Math.sin(a)).toFixed(1)}" r="${(380 / N).toFixed(1)}"/>`;
    else if (kind === 1) rim += `<path d="M${pt(92, a - w * 0.8)} L${pt(92, a + w * 0.8)} L${pt(70, a)}Z"/>`;
    else if (kind === 2) rim += `<path d="M${pt(70, a)} L${pt(92, a)}" class="ln"/><circle cx="${(cx + 81 * Math.cos(a2)).toFixed(1)}" cy="${(cy + 81 * Math.sin(a2)).toFixed(1)}" r="2.6"/>`;
    else rim += `<path d="M${pt(70, a - w)} Q${pt(96, a)} ${pt(70, a + w)}" class="ln"/>`;
  }
  const inn = inner === 0 ? '<circle cx="100" cy="100" r="62" class="ln" stroke-dasharray="2 5"/>'
    : inner === 1 ? '<circle cx="100" cy="100" r="62" class="ln"/><circle cx="100" cy="100" r="57" class="ln thin"/>'
      : '<circle cx="100" cy="100" r="60" class="ln" stroke-dasharray="9 4"/>';
  return `<svg class="plate ${cls}" viewBox="0 0 200 200" aria-hidden="true">
    <circle cx="100" cy="100" r="97" class="dish"/>
    <circle cx="100" cy="100" r="95" class="ln"/><circle cx="100" cy="100" r="68" class="ln"/>
    <g class="motif">${rim}</g>${inn}
    ${emoji ? `<text x="100" y="101" text-anchor="middle" dominant-baseline="central" class="food">${esc(emoji)}</text>` : ''}
  </svg>`;
}
function photoHTML(r, big = false) {
  const src = S.photoURL.get(r.id) || r.photo || (r.userPages || []).map((p) => S.photoURL.get(p)).find(Boolean);
  if (src) return `<img src="${esc(src)}" alt="" loading="lazy">`;
  return `<div class="ph${big ? ' big' : ''}">${plateSVG(r.id, r.emoji || '🍽️')}</div>`;
}
const starBadge = () => `<span class="sticker" title="Favorita"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${'m12 2.2 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.1l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z'}"/></svg></span>`;
const monogram = (name) => esc((String(name).match(/[\p{L}\p{N}]/u) || ['·'])[0].toUpperCase());

// ---------- Vistas ----------
const view = () => $('#view');
function setTab(name) {
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name));
  document.body.dataset.view = name;
}
function rerender() { if (!S.ready) return; const y = window.scrollY; route(); window.scrollTo(0, y); }

function renderList() {
  setTab('recetas');
  const cats = categories();
  if (S.filter.cat !== 'Todas' && !cats.includes(S.filter.cat)) S.filter.cat = 'Todas';
  const favs = recipes().filter(isFav).sort((a, b) => a.title.localeCompare(b.title, 'es'));
  const total = recipes().length;
  view().innerHTML = `
    <section class="home-hero">
      ${plateSVG('recetario-hero', '', 'hero-plate')}
      <h1 class="display">¿Qué cocinamos hoy?</h1>
      <p class="lede">${total} recetas de casa, de la libreta y de las hojas con estrella.</p>
      <label class="search big">${ico('search')}
        <input id="q" type="search" placeholder="Busca una receta o un ingrediente" value="${esc(S.filter.q)}" autocomplete="off" enterkeyhint="search">
      </label>
    </section>
    <section id="fav-sec" ${S.filter.q ? 'hidden' : ''}>
      ${favs.length ? `<div class="sec-head"><h2>Favoritas</h2><span class="count">${favs.length}</span></div>
      <div class="rail">${favs.map((r) => `
        <a class="feature" href="#/receta/${encodeURIComponent(r.id)}">
          <div class="feature-pic">${photoHTML(r)}</div>
          <div class="feature-txt"><span class="feature-cat">${esc(r.cat || '')}</span><span class="feature-title">${esc(r.title)}</span></div>
          ${starBadge()}
        </a>`).join('')}</div>` : ''}
    </section>
    <section>
      <div class="sec-head"><h2 id="list-title">Todas las recetas</h2><a class="pill-btn" href="#/nueva">${ico('plus')}Nueva receta</a></div>
      <div class="chips" id="chips" role="tablist">
        ${['Todas', ...cats].map((c) => `<button class="chip${S.filter.cat === c ? ' on' : ''}" data-cat="${esc(c)}" role="tab" aria-selected="${S.filter.cat === c}">${esc(c)}</button>`).join('')}
      </div>
      <div class="grid" id="grid"></div>
    </section>`;
  const draw = () => {
    const q = norm(S.filter.q).trim();
    let list = recipes();
    if (S.filter.cat !== 'Todas') list = list.filter((r) => r.cat === S.filter.cat);
    if (q) {
      const words = q.split(/\s+/);
      list = list.filter((r) => words.every((w) => norm([r.title, r.cat, ...(r.ingredients || [])].join(' ')).includes(w)));
    }
    list.sort((a, b) => a.title.localeCompare(b.title, 'es'));
    $('#fav-sec').hidden = !!q;
    $('#list-title').textContent = q ? `${list.length} ${list.length === 1 ? 'resultado' : 'resultados'}` : 'Todas las recetas';
    $('#grid').innerHTML = list.length ? list.map((r) => `
      <a class="tile" href="#/receta/${encodeURIComponent(r.id)}">
        <div class="tile-pic">${photoHTML(r)}${isFav(r) ? starBadge() : ''}</div>
        <span class="tile-title">${esc(r.title)}</span>
        <span class="tile-cat">${esc(r.cat || '')}</span>
      </a>`).join('') : `<div class="empty">${plateSVG('vacio', '🥄')}<p>No hay ninguna receta con «${esc(S.filter.q)}».</p><a class="pill-btn solid" href="#/webs">${ico('globe')}Buscarla en tus webs</a></div>`;
  };
  draw();
  $('#q').addEventListener('input', (e) => { S.filter.q = e.target.value; local.set('lastq', e.target.value); draw(); });
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    S.filter.cat = b.dataset.cat;
    $$('.chip').forEach((c) => { c.classList.toggle('on', c === b); c.setAttribute('aria-selected', c === b); });
    draw();
  });
}

function renderDetail(id) {
  setTab('detalle');
  const r = getRecipe(id);
  if (!r) { view().innerHTML = `<div class="page-pad"><a class="back-link" href="#/recetas">${ico('back')}Recetas</a><div class="empty">${plateSVG('nada', '🤷')}<p>Esta receta ya no existe.</p></div></div>`; return; }
  const ideas = r.kind === 'ideas';
  const fav = isFav(r);
  const hasCustom = S.photoURL.has(r.id);
  const here = location.hash;
  const again = () => { if (location.hash === here) renderDetail(id); };
  const nIng = (r.ingredients || []).length;
  view().innerHTML = `
    <div class="detail-hero${(hasCustom || r.photo) ? '' : ' no-photo'}">
      ${photoHTML(r, true)}
      <a class="float-btn back" href="#/recetas" aria-label="Volver a recetas">${ico('back')}</a>
      <button class="float-btn fav${fav ? ' on' : ''}" id="b-fav" aria-label="${fav ? 'Quitar de favoritas' : 'Añadir a favoritas'}" aria-pressed="${fav}">${ico('star')}</button>
    </div>
    <article class="sheet">
      <span class="kicker">${esc(r.cat || 'Receta')}</span>
      <h1 class="recipe-title">${esc(r.title)}</h1>
      ${(r.serves || r.time) ? `<div class="facts">
        ${r.serves ? `<span>${ico('people')}${esc(r.serves)}</span>` : ''}
        ${r.time ? `<span>${ico('clock')}${esc(r.time)}</span>` : ''}
      </div>` : ''}
      <div class="tools">
        <button class="tool" id="b-photo">${ico('camera')}<span>${hasCustom || r.photo ? 'Cambiar foto' : 'Añadir foto'}</span></button>
        ${hasCustom ? `<button class="tool" id="b-unphoto">${ico('undo')}<span>Quitar foto</span></button>` : ''}
        <button class="tool" id="b-wake" aria-pressed="false">${ico('sun')}<span>Pantalla fija</span></button>
        <a class="tool" href="#/editar/${encodeURIComponent(r.id)}">${ico('pencil')}<span>Editar</span></a>
        <button class="tool danger" id="b-del">${ico('trash')}<span>Borrar</span></button>
      </div>
      <input type="file" id="f-photo" accept="image/*" hidden>
      ${nIng ? `
        <div class="block-head"><h2>${ideas ? 'Ideas' : 'Ingredientes'}</h2>${ideas ? '' : `<span class="count" id="ing-count">0 de ${nIng}</span>`}</div>
        <ul class="ingredients${ideas ? ' ideas' : ''}">${r.ingredients.map((x, i) => ideas ? `<li><span>${esc(x)}</span></li>` : `<li><label><input type="checkbox" id="i${i}"><span class="box">${ico('check')}</span><span class="txt">${esc(x)}</span></label></li>`).join('')}</ul>` : ''}
      ${(r.steps || []).length ? `
        <div class="block-head"><h2>Preparación</h2><span class="count">Toca un paso al terminarlo</span></div>
        <ol class="steps">${r.steps.map((s, i) => `<li><span class="num">${i + 1}</span><p>${esc(s)}</p></li>`).join('')}</ol>` : ''}
      ${r.tips ? `<aside class="tip"><b>Truco</b><p>${esc(r.tips)}</p></aside>` : ''}
      ${r.source ? `<a class="source" href="${esc(r.source)}" target="_blank" rel="noopener">${ico('external')}Ver la receta en la web de origen</a>` : ''}
      ${pagesOf(r).length ? `
        <div class="block-head"><h2>${(r.userPages || []).length && !(r.pages || []).length ? 'Fotos de la receta' : 'La hoja original'}</h2></div>
        <div class="papers">${pagesOf(r).map((p, i) => `<button data-src="${esc(p)}" aria-label="Ver página ${i + 1} de la receta original" style="--tilt:${i % 2 ? 2.2 : -2.4}deg"><img src="${esc(p)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
    </article>`;
  $('#b-fav').onclick = async () => {
    const v = !isFav(r); await setFlag('favs', r.id, v);
    toast(v ? 'Añadida a favoritas' : 'Quitada de favoritas');
    again();
  };
  $('#b-photo').onclick = () => $('#f-photo').click();
  $('#f-photo').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { await savePhoto(r.id, await resizeImage(file, 1100), uniquePhotoName(cleanName(r.title), r.id)); toast('Foto guardada'); again(); }
    catch { toast('No se pudo leer la imagen. Prueba con otra foto.'); }
  };
  const un = $('#b-unphoto');
  if (un) un.onclick = async () => { await deletePhoto(r.id); toast('Foto quitada'); again(); };
  $('#b-wake').onclick = toggleWake;
  updateWakeBtn();
  $('#b-del').onclick = async () => {
    if (!confirm(`¿Borrar «${r.title}»?`)) return;
    const isBase = S.base.some((b) => b.id === r.id);
    if (isBase) { if (S.doc.recipes[r.id]) S.doc.recipes[r.id] = { id: r.id, del: true, t: now() }; await setFlag('hidden', r.id, true); }
    else {
      for (const pid of [...(r.userPages || []), r.id]) if (S.doc.photos[pid] && !S.doc.photos[pid].del) await deletePhoto(pid);
      await removeItem('recipes', r.id);
    }
    toast(isBase ? 'Receta borrada. Puedes recuperarla en «Más».' : 'Receta borrada');
    location.hash = '#/recetas';
  };
  const ic = $('#ing-count');
  if (ic) $$('.ingredients input').forEach((cb) => cb.addEventListener('change', () => { ic.textContent = `${$$('.ingredients input:checked').length} de ${nIng}`; }));
  $$('.steps li').forEach((li) => li.addEventListener('click', () => li.classList.toggle('done')));
  $$('.papers button').forEach((b) => b.addEventListener('click', () => openViewer(b.dataset.src)));
}

// ---------- Nombres de fotos (para que en Drive se entiendan) ----------
function cleanName(s) { return String(s || 'Receta').replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Receta'; }
function uniquePhotoName(base, id) {
  const used = new Set(Object.values(S.doc.photos).filter((p) => !p.del && p.id !== id && p.name).map((p) => p.name.toLowerCase()));
  let name = `${base}.jpg`, n = 2;
  while (used.has(name.toLowerCase())) name = `${base} (${n++}).jpg`;
  return name;
}
const pagesOf = (r) => [...(r.pages || []), ...(r.userPages || []).map((pid) => S.photoURL.get(pid)).filter(Boolean)];

// ---------- Lector de texto (sin internet, en el propio móvil) ----------
let ocrWorker = null;
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
async function getOCR(onProgress) {
  if (!window.Tesseract) await loadScript('vendor/tesseract/tesseract.min.js');
  if (!ocrWorker) {
    const abs = (p) => new URL(p, location.href).href;
    ocrWorker = await Tesseract.createWorker('spa', 1, {
      workerPath: abs('vendor/tesseract/worker.min.js'),
      corePath: abs('vendor/tesseract/'),
      langPath: abs('vendor/tesseract'),
      logger: (m) => onProgress && onProgress(m),
    });
  }
  return ocrWorker;
}
function parseRecipeText(text) {
  const tidy = (l) => l
    .replace(/[|¦]/g, ' ')
    .replace(/^[^\p{L}\p{N}¿¡(]+/u, '')            // basura al principio (viñetas, iconos)
    .replace(/^(?:(?:\p{Ll}{1,2}|\p{Lu})\s+)+(?=[\p{Lu}\d])/u, '') // letras sueltas de un icono antes del texto
    .replace(/([.?!):])\s+\p{L}{1,2}$/u, '$1')        // letra suelta tras el final de la frase
    .replace(/\s+[^\p{L}\p{N}.)!?]{1,3}$/u, '')         // basura al final
    .replace(/\s+/g, ' ').trim();
  const raw = text.split('\n').map(tidy).filter((l) => l.length > 1 && /\p{L}{2}/u.test(l));
  const isIng = (l) => /^ingredientes?\b/i.test(l);
  const isSteps = (l) => [l, l.replace(/^\S{1,2}\s+/, '')].some((x) => /^(preparaci[oó]n|elaboraci[oó]n|pasos|instrucciones|modo de (preparaci[oó]n|hacerlo)|proceso|¿?c[oó]mo (se hace|hacer|lo preparo|preparar))/i.test(x));
  const cutTail = (l) => l.replace(/\s+\p{L}{1,2}:?$/u, '').trim(); // ruido de iconos al final de la línea
  let title = '', extra = '';
  const ing = [], steps = [];
  let mode = 'head';
  for (const l of raw) {
    if (isIng(l)) { mode = 'ing'; const rest = l.replace(/^ingredientes?\s*[:.]?\s*/i, ''); if (rest && !/^(para\s)?\d+\s*(personas|raciones)/i.test(rest)) ing.push(rest); else if (rest) extra = cutTail(rest); continue; }
    if (isSteps(l)) { mode = 'steps'; continue; }
    if (mode === 'head') { if (!title) title = l; else steps.push(l); }
    else if (mode === 'ing') ing.push(cutTail(l));
    else steps.push(l);
  }
  // Juntar líneas cortadas: un paso nuevo empieza por número o la línea anterior acaba en punto.
  const joined = [];
  for (const l of steps) {
    const numbered = /^\d+\s*[.)\-–:]/.test(l);
    const prev = joined[joined.length - 1];
    if (prev && !numbered && !/[.!?:]$/.test(prev)) joined[joined.length - 1] = prev + ' ' + l;
    else joined.push(l.replace(/^\d+\s*[.)\-–:]+\s*/, ''));
  }
  const pretty = (t) => (t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t);
  return { title: pretty(title.replace(/[:.]$/, '')), ingredients: ing, steps: joined, serves: extra };
}

function renderForm(id) {
  setTab('recetas');
  const r = id ? getRecipe(id) : null;
  if (id && !r) { location.hash = '#/recetas'; return; }
  const cats = categories();
  const back = r ? '#/receta/' + encodeURIComponent(r.id) : '#/recetas';
  // Fotos de la hoja: las ya guardadas (pid) y las nuevas (blob).
  const pages = (r?.userPages || []).filter((pid) => S.photoURL.has(pid)).map((pid) => ({ pid, url: S.photoURL.get(pid) }));
  const removed = [];
  view().innerHTML = `
    <div class="page-pad">
      <a class="back-link" href="${back}">${ico('back')}${r ? 'Volver a la receta' : 'Recetas'}</a>
      <h1 class="page-title">${r ? 'Editar receta' : 'Nueva receta'}</h1>
      <section class="scan">
        <h2>Fotos de la receta</h2>
        <p class="note">Haz una foto a la hoja, la libreta o el libro. Se guarda con la receta y, si tienes Drive conectado, también en tu carpeta de Drive.</p>
        <div class="scan-pages" id="scan-pages"></div>
        <input type="file" id="f-pages" accept="image/*" multiple hidden>
        <div class="scan-ocr" id="ocr-box" hidden>
          <button type="button" class="pill-btn" id="b-ocr">${ico('search')}Leer el texto de las fotos</button>
          <p class="note" id="ocr-status">Rellena los campos con el texto de la foto para que solo tengas que repasarlo. Funciona bien con letra impresa; con letra a mano, poco.</p>
        </div>
      </section>
      <form id="form" class="form" autocomplete="off">
        <label class="field"><span>Nombre</span><input type="text" name="title" required value="${esc(r?.title)}" placeholder="Tortilla de patatas"></label>
        <label class="field"><span>Categoría</span>
          <input type="text" name="cat" list="cats" value="${esc(r?.cat || '')}" placeholder="Elige una o escribe otra">
          <datalist id="cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
        </label>
        <div class="two">
          <label class="field"><span>Raciones</span><input type="text" name="serves" value="${esc(r?.serves || '')}" placeholder="4 personas"></label>
          <label class="field"><span>Tiempo</span><input type="text" name="time" value="${esc(r?.time || '')}" placeholder="30 min"></label>
        </div>
        <label class="field"><span>Ingredientes</span><small>Uno por línea. Puedes dejarlo vacío si la receta está en la foto.</small><textarea name="ingredients" placeholder="4 huevos&#10;500 g de patatas">${esc((r?.ingredients || []).join('\n'))}</textarea></label>
        <label class="field"><span>Pasos</span><small>Uno por línea, en orden</small><textarea name="steps" class="tall" placeholder="Pela y corta las patatas.&#10;Fríelas a fuego medio.">${esc((r?.steps || []).join('\n'))}</textarea></label>
        <label class="field"><span>Truco o nota</span><input type="text" name="tips" value="${esc(r?.tips || '')}"></label>
        <label class="field"><span>Enlace de origen</span><input type="url" name="source" value="${esc(r?.source || '')}" placeholder="https://…"></label>
        ${r ? '' : `<label class="field"><span>Foto del plato</span><small>La que se ve en la lista de recetas</small><input type="file" name="photo" accept="image/*"></label>`}
        <div class="form-actions"><a class="pill-btn" href="${back}">Cancelar</a><button class="pill-btn solid" type="submit">${r ? 'Guardar cambios' : 'Guardar receta'}</button></div>
      </form>
    </div>`;

  const drawPages = () => {
    $('#scan-pages').innerHTML = pages.map((p, i) => `
      <div class="scan-page" style="--tilt:${i % 2 ? 1.8 : -2}deg">
        <img src="${esc(p.url)}" alt="Foto ${i + 1} de la receta">
        <button type="button" class="scan-del" data-i="${i}" aria-label="Quitar la foto ${i + 1}">${ico('trash')}</button>
      </div>`).join('') + `
      <label class="scan-add" for="f-pages">${ico('camera')}<span>${pages.length ? 'Añadir otra foto' : 'Hacer foto o elegir de la galería'}</span></label>`;
    $('#ocr-box').hidden = !pages.length;
  };
  drawPages();
  $('#f-pages').onchange = async (e) => {
    for (const file of e.target.files) {
      try { const blob = await resizeImage(file, 1800); pages.push({ blob, url: URL.createObjectURL(blob) }); }
      catch { toast('Una de las fotos no se pudo leer'); }
    }
    e.target.value = ''; drawPages();
  };
  $('#scan-pages').addEventListener('click', (e) => {
    const b = e.target.closest('.scan-del'); if (!b) return;
    const [p] = pages.splice(Number(b.dataset.i), 1);
    if (p.pid) removed.push(p.pid); else URL.revokeObjectURL(p.url);
    drawPages();
  });
  $('#b-ocr').onclick = async () => {
    const st = $('#ocr-status'), btn = $('#b-ocr'); const form = $('#form').elements;
    btn.disabled = true;
    try {
      let current = 0;
      st.textContent = 'Preparando el lector (la primera vez tarda un poco)…';
      const w = await getOCR((m) => {
        if (m.status === 'recognizing text') st.textContent = `Leyendo la foto ${current + 1} de ${pages.length}… ${Math.round(m.progress * 100)} %`;
      });
      let text = '';
      for (current = 0; current < pages.length; current++) {
        const p = pages[current];
        const blob = p.blob || (await idb.get('photos', p.pid));
        const { data } = await w.recognize(blob);
        text += '\n' + data.text;
      }
      const parsed = parseRecipeText(text);
      if (!parsed.ingredients.length && !parsed.steps.length && !parsed.title) { st.textContent = 'No se ha podido leer texto en las fotos. Escribe la receta a mano o guárdala solo con la foto.'; return; }
      const filled = form.ingredients.value.trim() || form.steps.value.trim();
      if (filled && !confirm('¿Sustituir los ingredientes y pasos que ya hay por el texto leído?')) { st.textContent = 'No se ha cambiado nada.'; return; }
      if (!form.title.value.trim() && parsed.title) form.title.value = parsed.title;
      if (!form.serves.value.trim() && parsed.serves) form.serves.value = parsed.serves;
      form.ingredients.value = parsed.ingredients.join('\n');
      form.steps.value = parsed.steps.join('\n');
      st.textContent = 'Listo. Repasa el texto: puede haber letras mal leídas.';
      form.title.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      console.warn(err);
      st.textContent = 'No se pudo leer el texto. Comprueba que tienes conexión la primera vez que usas el lector.';
    } finally { btn.disabled = false; }
  };

  $('#form').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const id2 = r?.id || uid();
    const title = f.get('title').trim();
    if (!title) return;
    // Guardar las fotos nuevas de la hoja.
    const keep = [];
    let n = 0;
    for (const p of pages) {
      n++;
      if (p.pid) { keep.push(p.pid); continue; }
      const pid = `${id2}~p${Date.now().toString(36)}${n}`;
      await savePhoto(pid, p.blob, uniquePhotoName(`${cleanName(title)} - hoja ${n}`, pid), true);
      keep.push(pid);
    }
    for (const pid of removed) await deletePhoto(pid, true);
    const data = {
      id: id2, title, cat: f.get('cat').trim() || 'Otras',
      serves: f.get('serves').trim(), time: f.get('time').trim(), tips: f.get('tips').trim(), source: f.get('source').trim(),
      ingredients: lines(f.get('ingredients')), steps: lines(f.get('steps')),
      emoji: r?.emoji || '🍽️', kind: r?.kind || 'receta', pages: r?.pages || [], userPages: keep, photo: r?.photo || null, fav: r?.fav || false,
    };
    await putItem('recipes', data);
    const file = f.get('photo');
    if (file && file.size) {
      try { await savePhoto(id2, await resizeImage(file, 1100), uniquePhotoName(cleanName(title), id2)); } catch { toast('La receta se guardó, pero la foto del plato no. Prueba a añadirla de nuevo.'); }
    }
    toast(r ? 'Cambios guardados' : 'Receta guardada');
    location.hash = '#/receta/' + encodeURIComponent(id2);
  };
}

// ----- Vídeos -----
function ytId(url) {
  const m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/);
  return m ? m[1] : null;
}
function renderVideos() {
  setTab('videos');
  view().innerHTML = `
    <div class="page-pad">
      <h1 class="page-title">Vídeos</h1>
      <p class="lede">Recetas para ver paso a paso. Se abren en YouTube.</p>
      <details class="adder" id="add-video">
        <summary>${ico('plus')}Añadir un vídeo</summary>
        <form id="vform" class="form" autocomplete="off">
          <label class="field"><span>Enlace de YouTube</span><input type="url" name="url" required placeholder="https://youtu.be/…"></label>
          <label class="field"><span>Nombre</span><input type="text" name="title" required placeholder="Croquetas de la abuela"></label>
          <div class="form-actions"><button class="pill-btn solid" type="submit">Guardar vídeo</button></div>
        </form>
      </details>
      <div class="videos" id="vlist"></div>
    </div>`;
  const draw = () => {
    if (!$('#vlist')) return;
    const vs = videos();
    $('#vlist').innerHTML = vs.length ? vs.map((v) => {
      const yid = ytId(v.url);
      return `<div class="video">
        <a href="${esc(v.url)}" target="_blank" rel="noopener" class="video-pic">
          ${yid ? `<img src="https://i.ytimg.com/vi/${yid}/hqdefault.jpg" alt="" loading="lazy">` : plateSVG(v.id, '🎬')}
          <span class="play">${ico('play')}</span>
        </a>
        <div class="video-row">
          <a href="${esc(v.url)}" target="_blank" rel="noopener" class="video-title">${esc(v.title)}</a>
          <button class="icon-btn" data-del="${esc(v.id)}" aria-label="Borrar el vídeo ${esc(v.title)}">${ico('trash')}</button>
        </div>
      </div>`;
    }).join('') : `<div class="empty">${plateSVG('sinvideo', '🎬')}<p>Aún no hay vídeos. Añade el primero con el botón de arriba.</p></div>`;
  };
  draw();
  $('#vlist').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const v = S.doc.videos[b.dataset.del];
    if (!v || !confirm(`¿Borrar el vídeo «${v.title}»?`)) return;
    await removeItem('videos', v.id); draw(); toast('Vídeo borrado');
  });
  $('#vform').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    let url = f.url.value.trim();
    const yid = ytId(url); if (yid) url = 'https://youtu.be/' + yid;
    await putItem('videos', { id: uid(), title: f.title.value.trim(), url, c: now() });
    e.target.reset(); if ($('#add-video')) $('#add-video').open = false; draw(); toast('Vídeo guardado');
  };
}

// ----- Webs -----
function siteSearchURL(site, q) {
  const a = site.addr.trim();
  if (a.includes('{q}')) return a.replace('{q}', encodeURIComponent(q).replace(/%20/g, '+'));
  const dom = a.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return 'https://www.google.com/search?q=' + encodeURIComponent(`site:${dom} ${q}`);
}
function siteHome(site) {
  const a = site.addr.trim();
  if (a.includes('{q}')) { try { return new URL(a.replace('{q}', '')).origin; } catch { return a; } }
  return /^https?:\/\//.test(a) ? a : 'https://' + a;
}
const shortAddr = (a) => a.replace(/^https?:\/\/(www\.)?/, '').replace(/[/?].*$/, '');
function renderWebs() {
  setTab('webs');
  view().innerHTML = `
    <div class="page-pad">
      <h1 class="page-title">Buscar en tus webs</h1>
      <p class="lede">Escribe qué te apetece y toca la web donde quieras buscarlo.</p>
      <label class="search big">${ico('search')}
        <input id="wq" type="search" placeholder="Lentejas con chorizo" value="${esc(local.get('lastq', ''))}" autocomplete="off" enterkeyhint="search">
      </label>
      <div class="sites" id="slist"></div>
      <details class="adder" id="add-site">
        <summary>${ico('plus')}<span id="site-sum">Añadir una web</span></summary>
        <form id="sform" class="form" autocomplete="off">
          <input type="hidden" name="sid">
          <label class="field"><span>Nombre</span><input type="text" name="name" required placeholder="Karlos Arguiñano"></label>
          <label class="field"><span>Dirección</span><small>Basta con la dirección, por ejemplo hogarmania.com. Si la web tiene buscador propio, pega su enlace de búsqueda con {q} donde va el texto.</small><input type="text" name="addr" required placeholder="hogarmania.com" inputmode="url"></label>
          <div class="form-actions"><button class="pill-btn" type="reset" id="sreset">Cancelar</button><button class="pill-btn solid" type="submit">Guardar web</button></div>
        </form>
      </details>
      <div class="sec-head"><h2>Enlaces guardados</h2></div>
      <div class="links" id="llist"></div>
      <details class="adder" id="add-link">
        <summary>${ico('plus')}Guardar un enlace</summary>
        <form id="lform" class="form" autocomplete="off">
          <label class="field"><span>Nombre</span><input type="text" name="name" required placeholder="Bizcocho de la tía"></label>
          <label class="field"><span>Enlace</span><input type="url" name="url" required placeholder="https://…"></label>
          <div class="form-actions"><button class="pill-btn solid" type="submit">Guardar enlace</button></div>
        </form>
      </details>
    </div>`;
  const q = () => $('#wq').value.trim();
  const drawSites = () => {
    if (!$('#slist')) return;
    const ss = sites();
    $('#slist').innerHTML = ss.length ? ss.map((s) => `
      <div class="site">
        <button class="site-go" data-go="${esc(s.id)}">
          <span class="mono" style="--h:${hash(s.id) % 360}">${monogram(s.name)}</span>
          <span class="site-txt"><span class="site-name">${esc(s.name)}</span><span class="site-addr">${esc(shortAddr(s.addr))}</span></span>
          ${ico('search', 'go')}
        </button>
        <button class="icon-btn" data-edit="${esc(s.id)}" aria-label="Editar ${esc(s.name)}">${ico('pencil')}</button>
        <button class="icon-btn" data-del="${esc(s.id)}" aria-label="Quitar ${esc(s.name)}">${ico('trash')}</button>
      </div>`).join('') : `<div class="empty"><p>No tienes webs guardadas. Añade una aquí debajo.</p></div>`;
  };
  const drawLinks = () => {
    if (!$('#llist')) return;
    const ls = saved();
    $('#llist').innerHTML = ls.length ? ls.map((l) => `
      <div class="site">
        <a class="site-go" href="${esc(l.url)}" target="_blank" rel="noopener">
          <span class="mono link">${ico('link')}</span>
          <span class="site-txt"><span class="site-name">${esc(l.name)}</span><span class="site-addr">${esc(shortAddr(l.url))}</span></span>
        </a>
        <button class="icon-btn" data-ldel="${esc(l.id)}" aria-label="Borrar ${esc(l.name)}">${ico('trash')}</button>
      </div>`).join('') : `<div class="empty"><p>No hay enlaces guardados.</p></div>`;
  };
  drawSites(); drawLinks();
  $('#wq').addEventListener('input', () => local.set('lastq', q()));
  $('#wq').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); toast('Ahora toca la web donde quieres buscar'); } });
  $('#slist').addEventListener('click', async (e) => {
    const go = e.target.closest('[data-go]'), ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
    if (go) {
      const s = S.doc.sites[go.dataset.go];
      window.open(q() ? siteSearchURL(s, q()) : siteHome(s), '_blank', 'noopener');
    } else if (ed) {
      const s = S.doc.sites[ed.dataset.edit]; const f = $('#sform').elements;
      f.sid.value = s.id; f.name.value = s.name; f.addr.value = s.addr;
      $('#add-site').open = true; $('#site-sum').textContent = 'Editar web'; f.name.focus();
    } else if (del) {
      const s = S.doc.sites[del.dataset.del];
      if (!confirm(`¿Quitar «${s.name}» de tus webs?`)) return;
      await removeItem('sites', s.id); drawSites(); toast('Web quitada');
    }
  });
  $('#sform').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target; const f = form.elements; const id = f.sid.value;
    const data = { name: f.name.value.trim(), addr: f.addr.value.trim() };
    if (id) await putItem('sites', { ...S.doc.sites[id], ...data });
    else await putItem('sites', { id: uid(), icon: '🔗', c: now(), ...data });
    form.reset(); f.sid.value = '';
    if ($('#add-site')) { $('#add-site').open = false; $('#site-sum').textContent = 'Añadir una web'; }
    drawSites(); toast('Web guardada');
  };
  $('#sreset').onclick = () => { $('#sform').elements.sid.value = ''; $('#add-site').open = false; $('#site-sum').textContent = 'Añadir una web'; };
  $('#llist').addEventListener('click', async (e) => {
    const d = e.target.closest('[data-ldel]'); if (!d) return;
    const l = S.doc.saved[d.dataset.ldel];
    if (!confirm(`¿Borrar el enlace «${l.name}»?`)) return;
    await removeItem('saved', l.id); drawLinks(); toast('Enlace borrado');
  });
  $('#lform').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target.elements;
    await putItem('saved', { id: uid(), name: f.name.value.trim(), url: f.url.value.trim(), c: now() });
    e.target.reset(); if ($('#add-link')) $('#add-link').open = false; drawLinks(); toast('Enlace guardado');
  };
}

// ----- Más / ajustes -----
function renderSettings() {
  setTab('ajustes');
  const v = S.version || {};
  const hiddenList = S.base.filter((b) => S.doc.hidden[b.id]?.v);
  const st = Sync.state();
  view().innerHTML = `
    <div class="page-pad">
      <h1 class="page-title">Más</h1>

      <section class="group">
        <h2>${ico('cloud')}Google Drive</h2>
        <div id="drive-panel">
        ${!st.clientId ? `
          <p class="note">Para guardar tus cambios en Drive, la app necesita un ID de cliente de Google. Se crea una sola vez; los pasos están en el archivo LEEME.md.</p>
          <form id="cidform" class="form" autocomplete="off">
            <label class="field"><span>ID de cliente de Google</span><input type="text" name="cid" placeholder="123456-abc.apps.googleusercontent.com" required></label>
            <div class="form-actions"><button class="pill-btn solid" type="submit">Guardar ID</button></div>
          </form>` : `
          <dl class="rows">
            <div><dt>Estado</dt><dd id="drive-status">${esc(st.label)}</dd></div>
            <div><dt>Carpeta</dt><dd>${esc(st.folder)}</dd></div>
            <div><dt>Última sincronización</dt><dd>${fmtDate(st.lastSync)}</dd></div>
          </dl>
          <div class="form-actions start">
            <button class="pill-btn solid" id="b-sync">${st.connected ? 'Sincronizar ahora' : 'Conectar con Google Drive'}</button>
            ${st.connected ? '<button class="pill-btn" id="b-disc">Desconectar</button>' : ''}
          </div>
          <form id="folderform" class="form inline" autocomplete="off">
            <label class="field"><span>Carpeta de Drive</span><input type="text" name="folder" value="${esc(st.folder)}" required></label>
            <button class="pill-btn" type="submit">Cambiar carpeta</button>
          </form>
          <p class="note">En Drive se guardan tus recetas nuevas y editadas, las fotos, las favoritas, los vídeos, las webs y los enlaces. Se sincroniza sola mientras estás conectada y con internet.</p>
          <details class="mini"><summary>ID de cliente de Google</summary>
            <form id="cidform" class="form" autocomplete="off">
              <input type="text" name="cid" value="${esc(st.clientId)}" ${st.fromConfig ? 'readonly' : ''} aria-label="ID de cliente de Google">
              ${st.fromConfig ? '<p class="note">Configurado en config.js.</p>' : '<div class="form-actions"><button class="pill-btn" type="submit">Guardar ID</button></div>'}
            </form>
          </details>`}
        </div>
      </section>

      <section class="group">
        <h2>Versión ${esc(v.version || '?')}</h2>
        <dl class="rows">
          <div><dt>Publicada</dt><dd>${esc(v.fecha || '—')}</dd></div>
          <div><dt>Comprobada</dt><dd>${fmtDate(local.get('lastCheck', null))}</dd></div>
        </dl>
        ${(v.notas || []).length ? `<ul class="changelog">${v.notas.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
        <p class="note">La app se actualiza sola cuando hay una versión nueva en GitHub y la abres con internet.</p>
        <div class="form-actions start"><button class="pill-btn" id="b-check">Buscar actualización</button></div>
      </section>

      <section class="group">
        <h2>Copia en un archivo</h2>
        <p class="note">Además de Drive, puedes descargar una copia de tus datos o recuperar una.</p>
        <div class="form-actions start"><button class="pill-btn" id="b-export">Descargar copia</button><button class="pill-btn" id="b-import">Recuperar copia</button></div>
        <input type="file" id="f-import" accept="application/json,.json" hidden>
      </section>

      ${hiddenList.length ? `<section class="group"><h2>Recetas borradas</h2><div class="links">${hiddenList.map((r) => `
        <div class="site"><span class="site-go static"><span class="site-txt"><span class="site-name">${esc(r.title)}</span></span></span><button class="pill-btn" data-restore="${esc(r.id)}">Recuperar</button></div>`).join('')}</div></section>` : ''}

      <section class="group">
        <h2>Instalar en el móvil</h2>
        <p class="note"><b>Android (Chrome):</b> menú ⋮ y «Instalar aplicación».<br><b>iPhone (Safari):</b> botón Compartir y «Añadir a pantalla de inicio».</p>
      </section>
    </div>`;

  const cid = $('#cidform');
  if (cid) cid.onsubmit = (e) => {
    e.preventDefault(); const val = e.target.elements.cid.value.trim(); if (!val) return;
    local.set('clientId', val); Sync.reset(); toast('ID guardado'); renderSettings();
  };
  const bs = $('#b-sync'); if (bs) bs.onclick = () => Sync.run({ interactive: true });
  const bd = $('#b-disc'); if (bd) bd.onclick = () => { if (confirm('¿Desconectar Google Drive en este teléfono? Tus datos siguen en el teléfono y en Drive.')) { Sync.disconnect(); renderSettings(); } };
  const ff = $('#folderform');
  if (ff) ff.onsubmit = async (e) => {
    e.preventDefault();
    const name = e.target.elements.folder.value.trim();
    if (!name || name === Sync.state().folder) return;
    await Sync.changeFolder(name);
    renderSettings();
  };
  $('#b-check').onclick = () => checkForUpdate(true);
  $('#b-export').onclick = exportBackup;
  $('#b-import').onclick = () => $('#f-import').click();
  $('#f-import').onchange = (e) => e.target.files[0] && importBackup(e.target.files[0]);
  $$('[data-restore]').forEach((b) => b.onclick = async () => {
    await setFlag('hidden', b.dataset.restore, false); toast('Receta recuperada'); renderSettings();
  });
}

// ---------- Google Drive ----------
const Sync = (() => {
  const SCOPE = 'https://www.googleapis.com/auth/drive';
  const API = 'https://www.googleapis.com/drive/v3';
  const UP = 'https://www.googleapis.com/upload/drive/v3';
  const DATA_FILE = 'recetario-datos.json';
  const PHOTOS_FOLDER = 'Fotos de recetas';
  const FOLDER_MIME = 'application/vnd.google-apps.folder';
  let tokenClient = null, gisPromise = null, running = null, timer = null, again = false;
  let status = 'idle'; // idle | syncing | ok | error | offline | login

  const clientId = () => (window.RECETARIO_CONFIG?.googleClientId || '').trim() || local.get('clientId', '');
  const token = () => { const t = local.get('gtoken', null); return t && t.exp > now() + 60000 ? t.access : null; };
  const folderName = () => local.get('folderName', DEFAULT_FOLDER);

  function state() {
    const connected = !!local.get('connected', false);
    const labels = {
      idle: connected ? 'Conectado' : 'No conectado', syncing: 'Sincronizando…', ok: 'Sincronizado ✓',
      error: 'Error al sincronizar', offline: 'Sin conexión', login: 'Toca «Sincronizar» para volver a entrar',
    };
    return {
      clientId: clientId(), fromConfig: !!window.RECETARIO_CONFIG?.googleClientId,
      connected, folder: folderName(), lastSync: local.get('lastSync', null), status, label: labels[status] || '',
    };
  }
  function setStatus(s) {
    status = s;
    const b = $('#sync-badge');
    if (b) {
      b.hidden = !clientId();
      const conn = local.get('connected', false);
      const map = { idle: 'Google Drive', syncing: 'Sincronizando…', ok: 'Guardado en Drive', error: 'Error al sincronizar', offline: 'Sin conexión', login: 'Toca para volver a entrar' };
      b.dataset.state = conn ? s : 'off';
      b.title = conn ? map[s] : 'Conectar con Google Drive';
      b.setAttribute('aria-label', b.title);
    }
    const ds = $('#drive-status'); if (ds) ds.textContent = state().label;
  }

  function loadGIS() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return (gisPromise ||= new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => res(); s.onerror = () => { gisPromise = null; rej(new Error('gis')); };
      document.head.appendChild(s);
    }));
  }
  async function login(prompt) {
    await loadGIS();
    return new Promise((res, rej) => {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId(), scope: SCOPE,
        callback: (r) => {
          if (r.error || !r.access_token) return rej(new Error(r.error || 'login'));
          local.set('gtoken', { access: r.access_token, exp: now() + (Number(r.expires_in) || 3600) * 1000 });
          local.set('connected', true);
          res(r.access_token);
        },
        error_callback: (e) => rej(new Error(e?.type || 'login')),
      });
      tokenClient.requestAccessToken({ prompt });
    });
  }

  async function api(url, opts = {}) {
    const t = token(); if (!t) throw Object.assign(new Error('login'), { code: 401 });
    const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) } });
    if (r.status === 401) { local.del('gtoken'); throw Object.assign(new Error('login'), { code: 401 }); }
    if (!r.ok) throw Object.assign(new Error('drive ' + r.status), { code: r.status });
    return r;
  }
  const qstr = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  async function findFolder(name) {
    const q = `name='${qstr(name)}' and mimeType='${FOLDER_MIME}' and trashed=false`;
    const r = await api(`${API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&orderBy=createdTime&pageSize=10`);
    return (await r.json()).files?.[0] || null;
  }
  async function createFolder(name) {
    const r = await api(`${API}/files?fields=id,name`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER_MIME }) });
    return r.json();
  }
  async function folderExists(id) {
    try { const r = await api(`${API}/files/${id}?fields=id,trashed`); const j = await r.json(); return !j.trashed; }
    catch (e) { if (e.code === 404) return false; throw e; }
  }
  async function ensureFolder() {
    const name = folderName();
    let id = local.get('folderId', null);
    if (id && local.get('folderIdName', '') === name && await folderExists(id)) return id;
    const f = (await findFolder(name)) || (await createFolder(name));
    local.set('folderId', f.id); local.set('folderIdName', name);
    return f.id;
  }
  async function listFolder(fid) {
    const files = {}; let page = '';
    do {
      const q = `'${fid}' in parents and trashed=false`;
      const r = await api(`${API}/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name)&pageSize=1000${page ? '&pageToken=' + page : ''}`);
      const j = await r.json(); (j.files || []).forEach((f) => { files[f.name] = f.id; }); page = j.nextPageToken || '';
    } while (page);
    return files;
  }
  async function upload(fid, name, blob, existingId) {
    if (existingId) {
      await api(`${UP}/files/${existingId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
      return existingId;
    }
    const meta = { name, parents: [fid] };
    const body = new FormData();
    body.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    body.append('file', blob);
    const r = await api(`${UP}/files?uploadType=multipart&fields=id`, { method: 'POST', body });
    return (await r.json()).id;
  }
  const download = (id) => api(`${API}/files/${id}?alt=media`);
  const photoName = (id) => `foto-${id.replace(/[^\w-]/g, '_')}.jpg`;

  async function ensureSubfolder(parent, name) {
    const key = 'sub:' + parent;
    const cached = local.get(key, null);
    if (cached && await folderExists(cached)) return cached;
    const q = `name='${qstr(name)}' and mimeType='${FOLDER_MIME}' and '${parent}' in parents and trashed=false`;
    const r = await api(`${API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`);
    let id = (await r.json()).files?.[0]?.id;
    if (!id) {
      const c = await api(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }) });
      id = (await c.json()).id;
    }
    local.set(key, id);
    return id;
  }

  async function doSync() {
    const fid = await ensureFolder();
    const files = await listFolder(fid);
    let remote = null;
    if (files[DATA_FILE]) { try { remote = await (await download(files[DATA_FILE])).json(); } catch { remote = null; } }
    const before = S.doc;
    const merged = mergeDocs(before, remote);

    // Fotos: las de recetas nuevas van a la subcarpeta «Fotos de recetas» con un nombre legible.
    const needSub = Object.values(merged.photos).some((p) => p.name);
    const sub = needSub ? await ensureSubfolder(fid, PHOTOS_FOLDER) : null;
    const subFiles = sub ? await listFolder(sub) : {};
    const where = (p, id) => {
      const name = p.name || photoName(id);
      return { name, fileId: subFiles[name] || files[name], parent: p.name ? sub : fid };
    };
    let photosChanged = false;
    for (const [id, p] of Object.entries(merged.photos)) {
      const mine = before.photos[id];
      const loc = where(p, id);
      if (p.del) {
        if (await idb.get('photos', id)) { await idb.del('photos', id); setPhotoURL(id, null); photosChanged = true; }
        if (loc.fileId) await api(`${API}/files/${loc.fileId}`, { method: 'DELETE' }).catch(() => {});
        continue;
      }
      const haveLocal = !!(await idb.get('photos', id));
      const remoteNewer = !mine || mine.del || (p.t > (mine.t || 0)) || !haveLocal;
      if (remoteNewer && loc.fileId) {
        const blob = await (await download(loc.fileId)).blob();
        await idb.put('photos', blob, id); setPhotoURL(id, blob); photosChanged = true;
      } else if (haveLocal && (!loc.fileId || (remote?.photos?.[id]?.t || 0) < p.t)) {
        const newId = await upload(loc.parent, loc.name, await idb.get('photos', id), loc.fileId);
        (p.name ? subFiles : files)[loc.name] = newId;
      }
    }

    const changedLocal = !sameDoc(before, merged);
    S.doc = merged;
    await idb.put('meta', S.doc, 'doc');
    if (!remote || !sameDoc(remote, merged)) {
      const blob = new Blob([JSON.stringify({ ...merged, guardado: new Date().toISOString() })], { type: 'application/json' });
      await upload(fid, DATA_FILE, blob, files[DATA_FILE]);
    }
    local.set('lastSync', now());
    return changedLocal || photosChanged;
  }

  async function run({ interactive = false } = {}) {
    if (!clientId()) { if (interactive) toast('Falta el ID de cliente de Google'); return; }
    if (!interactive && !local.get('connected', false)) return;
    if (!navigator.onLine) { setStatus('offline'); if (interactive) toast('Sin conexión'); return; }
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        if (!token()) {
          if (!interactive) { setStatus('login'); return; }
          await login(local.get('connected', false) ? '' : 'consent');
        }
        setStatus('syncing');
        const changed = await doSync();
        setStatus('ok');
        if (interactive) toast('Sincronizado con Drive');
        if (changed) rerender(); else if (location.hash.startsWith('#/ajustes')) rerender();
      } catch (e) {
        if (e.code === 401 || e.message === 'login') { setStatus('login'); if (interactive) toast('No se pudo entrar en Google'); }
        else if (!navigator.onLine) setStatus('offline');
        else { setStatus('error'); if (interactive) toast('Error al sincronizar con Drive'); console.warn(e); }
      } finally {
        running = null;
        if (again) { again = false; schedule(500); }
      }
    })();
    return running;
  }
  function schedule(ms = 3000) {
    if (!clientId() || !local.get('connected', false)) return;
    clearTimeout(timer); timer = setTimeout(() => run(), ms);
  }
  function disconnect() {
    const t = local.get('gtoken', null);
    try { if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t.access, () => {}); } catch { /* nada */ }
    local.del('gtoken'); local.set('connected', false); setStatus('idle'); toast('Drive desconectado');
  }
  function reset() { local.del('gtoken'); local.set('connected', false); gisPromise = null; setStatus('idle'); }

  async function changeFolder(newName) {
    const old = folderName();
    if (!local.get('connected', false) || !token()) {
      local.set('folderName', newName); local.del('folderId');
      toast(`Carpeta: «${newName}». Se usará al conectar con Drive.`);
      return;
    }
    try {
      setStatus('syncing');
      const existing = await findFolder(newName);
      const oldId = local.get('folderId', null);
      if (existing) {
        if (!confirm(`Ya existe una carpeta «${newName}» en tu Drive. ¿Usarla? Se juntarán sus datos con los tuyos.`)) { setStatus('idle'); return; }
        local.set('folderId', existing.id);
      } else if (oldId && confirm(`¿Cambiar el nombre de la carpeta «${old}» a «${newName}» en tu Drive?\n\nAceptar: renombrar la carpeta.\nCancelar: crear una carpeta nueva con ese nombre.`)) {
        await api(`${API}/files/${oldId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName }) });
      } else {
        local.set('folderId', (await createFolder(newName)).id);
      }
      local.set('folderName', newName); local.set('folderIdName', newName);
      await run({ interactive: true });
    } catch (e) {
      setStatus(e.code === 401 ? 'login' : 'error');
      toast('No se pudo cambiar la carpeta');
    }
  }

  return { run, schedule, state, setStatus, disconnect, reset, changeFolder };
})();

// ---------- Copia de seguridad (archivo) ----------
async function exportBackup() {
  const photos = {};
  for (const k of await idb.keys('photos')) photos[k] = await blobToDataURL(await idb.get('photos', k));
  const data = { ...S.doc, exportado: new Date().toISOString(), photoData: photos };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `recetario-copia-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Copia descargada');
}
async function importBackup(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'mi-recetario') throw new Error();
    if (!confirm('Se juntarán los datos de la copia con los de este teléfono (gana lo más reciente). ¿Continuar?')) return;
    const before = S.doc;
    S.doc = mergeDocs(before, d);
    for (const [k, v] of Object.entries(d.photoData || {})) {
      if (S.doc.photos[k] === d.photos?.[k]) { const b = await (await fetch(v)).blob(); await idb.put('photos', b, k); setPhotoURL(k, b); }
    }
    await saveDoc();
    toast('Copia importada'); renderSettings();
  } catch { toast('Ese archivo no es una copia válida'); }
}

// ---------- Pantalla encendida ----------
async function toggleWake() {
  try {
    if (S.wakeLock) { await S.wakeLock.release(); S.wakeLock = null; toast('La pantalla ya se puede apagar'); }
    else if ('wakeLock' in navigator) {
      S.wakeLock = await navigator.wakeLock.request('screen');
      S.wakeLock.addEventListener('release', () => { S.wakeLock = null; updateWakeBtn(); });
      toast('La pantalla no se apagará mientras cocinas');
    } else toast('Tu navegador no permite mantener la pantalla encendida');
  } catch { toast('No se pudo mantener la pantalla encendida'); }
  updateWakeBtn();
}
function updateWakeBtn() { const b = $('#b-wake'); if (b) { b.classList.toggle('on', !!S.wakeLock); b.setAttribute('aria-pressed', !!S.wakeLock); } }

// ---------- Visor de páginas ----------
function openViewer(src) {
  const v = $('#viewer'); v.classList.remove('zoom'); $('img', v).src = src; v.hidden = false;
  history.pushState({ viewer: 1 }, '');
}
function closeViewer() { $('#viewer').hidden = true; }
$('#viewer .viewer-close').onclick = () => history.back();
$('#viewer img').onclick = () => $('#viewer').classList.toggle('zoom');
window.addEventListener('popstate', () => { if (!$('#viewer').hidden) closeViewer(); });

// ---------- Rutas ----------
function route() {
  if (!$('#viewer').hidden) closeViewer();
  const [, name, arg] = (location.hash || '#/recetas').split('/');
  const id = arg ? decodeURIComponent(arg) : null;
  ({ recetas: renderList, receta: () => renderDetail(id), nueva: () => renderForm(null), editar: () => renderForm(id), videos: renderVideos, webs: renderWebs, ajustes: renderSettings }[name] || renderList)();
}
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });

// ---------- Versión y actualizaciones ----------
async function fetchVersion() {
  const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error();
  return r.json();
}
async function checkForUpdate(manual = false) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    reg?.update().catch(() => {});
    const remote = await fetchVersion();
    local.set('lastCheck', Date.now());
    if (S.version && remote.version !== S.version.version) {
      toast(`Nueva versión v${remote.version}. Actualizando…`, 4000);
      setTimeout(() => location.reload(), 1500);
    } else if (manual) { toast('Ya tienes la última versión'); renderSettings(); }
  } catch { if (manual) toast('Sin conexión: no se pudo comprobar'); }
}

// ---------- Migración desde la versión 1.0 ----------
async function migrateV1(doc) {
  const t = now();
  const favs = local.get('favs', null), hidden = local.get('hidden', null);
  const vids = local.get('videos', null), sts = local.get('sites', null), sav = local.get('saved', null);
  if (favs) Object.entries(favs).forEach(([id, v]) => (doc.favs[id] = { id, v, t }));
  if (hidden) hidden.forEach((id) => (doc.hidden[id] = { id, v: true, t }));
  if (vids) { Object.keys(doc.videos).forEach((id) => (doc.videos[id] = { id, del: true, t })); vids.forEach((v, i) => (doc.videos[v.id] = { ...v, c: vids.length - i, t })); }
  if (sts) { Object.keys(doc.sites).forEach((id) => (doc.sites[id] = { id, del: true, t })); sts.forEach((s, i) => (doc.sites[s.id] = { ...s, c: i, t })); }
  if (sav) { Object.keys(doc.saved).forEach((id) => (doc.saved[id] = { id, del: true, t })); sav.forEach((l, i) => (doc.saved[l.id] = { ...l, c: sav.length - i, t })); }
  for (const r of await idb.all('recipes').catch(() => [])) doc.recipes[r.id] = { ...r, t };
  for (const k of await idb.keys('photos').catch(() => [])) doc.photos[k] = { id: k, t };
  ['favs', 'hidden', 'videos', 'sites', 'saved'].forEach((k) => local.del(k));
  return doc;
}

// ---------- Arranque ----------
async function init() {
  try {
    const [ver, data] = await Promise.all([
      fetch('version.json').then((r) => r.json()).catch(() => null),
      fetch('data/recetas.json').then((r) => r.json()),
    ]);
    S.version = ver; S.base = data.recipes;
    $('#version-badge').textContent = ver ? 'v' + ver.version : 'v?';
    let doc = await idb.get('meta', 'doc').catch(() => null);
    if (!doc) { doc = seedDoc(emptyDoc(), data.links); doc = await migrateV1(doc); await idb.put('meta', doc, 'doc'); }
    S.doc = seedDoc(doc, data.links);
    for (const k of await idb.keys('photos').catch(() => [])) setPhotoURL(k, await idb.get('photos', k));
  } catch (e) {
    view().innerHTML = `<div class="empty"><div class="big">⚠️</div>No se pudieron cargar las recetas. Comprueba la conexión y vuelve a abrir la app.</div>`;
    return;
  }
  S.ready = true;
  route();
  $('#sync-badge').onclick = () => (local.get('connected', false) ? Sync.run({ interactive: true }) : (location.hash = '#/ajustes'));
  Sync.setStatus('idle');
  Sync.run();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded || !init.hadController) return; reloaded = true; location.reload();
    });
  }
  setTimeout(() => checkForUpdate(false), 3000);
  setInterval(() => checkForUpdate(false), 30 * 60 * 1000);
  window.addEventListener('online', () => Sync.run());
  // Con la app abierta (por ejemplo en el ordenador), mira en Drive cada 2 minutos si hay cambios de otro móvil.
  setInterval(() => { if (document.visibilityState === 'visible') Sync.run(); }, 2 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (Date.now() - local.get('lastCheck', 0) > 5 * 60 * 1000) checkForUpdate(false);
      Sync.run();
    }
  });
}
init.hadController = !!navigator.serviceWorker?.controller;
init();
