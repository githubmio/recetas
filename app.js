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
const CAT_COLORS = {
  'Arroces y pasta': ['#F7E1B5', '#EDC27A'], 'Carnes': ['#F3D2C4', '#E3A58C'], 'Pescados': ['#D6E6EE', '#A9C8D8'],
  'Verduras': ['#DDE8CB', '#B8CF96'], 'Postres': ['#F5D9E2', '#E6AFC1'], 'Desayunos': ['#FBE8C8', '#F1CB8A'],
  'Recetas antiguas': ['#E9DDCB', '#CDB797'], 'Salsas y entrantes': ['#F6D8C8', '#EAAE8E'], 'Masas y pizzas': ['#F3E3C3', '#DFC08A'],
  'Entrantes': ['#F6D8C8', '#EAAE8E'],
};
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

function photoHTML(r, big = false) {
  const src = S.photoURL.get(r.id) || r.photo;
  if (src) return `<img src="${esc(src)}" alt="${esc(r.title)}" loading="lazy">`;
  const [a, b] = CAT_COLORS[r.cat] || ['#F3D9C6', '#E9B9A0'];
  return `<div class="ph${big ? ' big' : ''}" style="--ph:linear-gradient(135deg,${a},${b})">${esc(r.emoji || '🍽️')}</div>`;
}

// ---------- Fotos ----------
function setPhotoURL(id, blob) {
  const old = S.photoURL.get(id); if (old) URL.revokeObjectURL(old);
  if (blob) S.photoURL.set(id, URL.createObjectURL(blob)); else S.photoURL.delete(id);
}
async function savePhoto(id, blob) {
  await idb.put('photos', blob, id); setPhotoURL(id, blob);
  S.doc.photos[id] = { id, t: now() }; await saveDoc();
}
async function deletePhoto(id) {
  await idb.del('photos', id); setPhotoURL(id, null);
  S.doc.photos[id] = { id, del: true, t: now() }; await saveDoc();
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

// ---------- Vistas ----------
const view = () => $('#view');
function setTab(name) { $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name)); }
function rerender() { if (!S.ready) return; const y = window.scrollY; route(); window.scrollTo(0, y); }

function renderList() {
  setTab('recetas');
  const cats = categories();
  if (S.filter.cat !== 'Todas' && S.filter.cat !== '★' && !cats.includes(S.filter.cat)) S.filter.cat = 'Todas';
  view().innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:12px">
      <h1>Recetas</h1>
      <a class="btn primary small" href="#/nueva">＋ Nueva</a>
    </div>
    <label class="search"><span aria-hidden="true">🔍</span>
      <input id="q" type="search" placeholder="Buscar receta o ingrediente…" value="${esc(S.filter.q)}" autocomplete="off">
    </label>
    <div class="chips" id="chips">
      ${['Todas', '★', ...cats].map((c) => `<button class="chip${S.filter.cat === c ? ' on' : ''}" data-cat="${esc(c)}">${c === '★' ? '★ Favoritas' : esc(c)}</button>`).join('')}
    </div>
    <div class="count" id="count"></div>
    <div class="grid" id="grid"></div>`;
  const draw = () => {
    const q = norm(S.filter.q).trim();
    let list = recipes();
    if (S.filter.cat === '★') list = list.filter(isFav);
    else if (S.filter.cat !== 'Todas') list = list.filter((r) => r.cat === S.filter.cat);
    if (q) {
      const words = q.split(/\s+/);
      list = list.filter((r) => {
        const hay = norm([r.title, r.cat, ...(r.ingredients || [])].join(' '));
        return words.every((w) => hay.includes(w));
      });
    }
    list.sort((a, b) => (isFav(b) - isFav(a)) || a.title.localeCompare(b.title, 'es'));
    $('#count').textContent = `${list.length} ${list.length === 1 ? 'receta' : 'recetas'}`;
    $('#grid').innerHTML = list.length ? list.map((r) => `
      <a class="card" href="#/receta/${encodeURIComponent(r.id)}">
        <div class="pic">${photoHTML(r)}${isFav(r) ? '<span class="fav">★</span>' : ''}</div>
        <div class="body"><div class="t">${esc(r.title)}</div><div class="c">${esc(r.cat || '')}</div></div>
      </a>`).join('') : `<div class="empty" style="grid-column:1/-1"><div class="big">🥄</div>No hay recetas que coincidan.</div>`;
  };
  draw();
  $('#q').addEventListener('input', (e) => { S.filter.q = e.target.value; draw(); });
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    S.filter.cat = b.dataset.cat;
    $$('.chip').forEach((c) => c.classList.toggle('on', c === b));
    draw();
  });
}

function renderDetail(id) {
  setTab('recetas');
  const r = getRecipe(id);
  if (!r) { view().innerHTML = `<a class="back" href="#/recetas">‹ Recetas</a><div class="empty"><div class="big">🤷</div>Esta receta no existe.</div>`; return; }
  const ideas = r.kind === 'ideas';
  const fav = isFav(r);
  const hasCustom = S.photoURL.has(r.id);
  const here = location.hash;
  const again = () => { if (location.hash === here) renderDetail(id); };
  view().innerHTML = `
    <a class="back" href="#/recetas">‹ Recetas</a>
    <div class="hero">${photoHTML(r, true)}</div>
    <div class="detail-head">
      <h1>${esc(r.title)}</h1>
      <div class="meta">
        ${r.cat ? `<span class="pill cat">${esc(r.cat)}</span>` : ''}
        ${r.serves ? `<span class="pill">👥 ${esc(r.serves)}</span>` : ''}
        ${r.time ? `<span class="pill">⏱ ${esc(r.time)}</span>` : ''}
      </div>
    </div>
    <div class="actions">
      <button class="btn${fav ? ' fav-on' : ''}" id="b-fav">${fav ? '★ Favorita' : '☆ Favorita'}</button>
      <button class="btn" id="b-photo">📷 ${hasCustom || r.photo ? 'Cambiar foto' : 'Añadir foto'}</button>
      ${hasCustom ? '<button class="btn" id="b-unphoto">↩︎ Quitar mi foto</button>' : ''}
      <button class="btn" id="b-wake">🔆 Pantalla encendida</button>
      <a class="btn" href="#/editar/${encodeURIComponent(r.id)}">✏️ Editar</a>
      <button class="btn danger" id="b-del">🗑 Borrar</button>
    </div>
    <input type="file" id="f-photo" accept="image/*" hidden>
    ${(r.ingredients || []).length ? `
      <h2>${ideas ? 'Ideas' : 'Ingredientes'}</h2>
      <ul class="ingredients">${r.ingredients.map((x, i) => ideas ? `<li><label><span>${esc(x)}</span></label></li>` : `<li><label><input type="checkbox" id="i${i}"><span>${esc(x)}</span></label></li>`).join('')}</ul>` : ''}
    ${(r.steps || []).length ? `
      <h2>Preparación</h2>
      <p class="note" style="margin:-4px 0 10px">Toca un paso para marcarlo como hecho.</p>
      <ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    ${r.tips ? `<div class="tip"><b>Truco:</b> ${esc(r.tips)}</div>` : ''}
    ${r.source ? `<p style="margin-top:16px"><a href="${esc(r.source)}" target="_blank" rel="noopener">🔗 Ver receta en la web de origen</a></p>` : ''}
    ${(r.pages || []).length ? `
      <h2>Receta original</h2>
      <div class="pages">${r.pages.map((p, i) => `<button data-src="${esc(p)}" aria-label="Página ${i + 1}"><img src="${esc(p)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
  `;
  $('#b-fav').onclick = async () => {
    const v = !isFav(r); await setFlag('favs', r.id, v);
    toast(v ? 'Añadida a favoritas' : 'Quitada de favoritas');
    again();
  };
  $('#b-photo').onclick = () => $('#f-photo').click();
  $('#f-photo').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { await savePhoto(r.id, await resizeImage(file, 1100)); toast('Foto guardada'); again(); }
    catch { toast('No se pudo leer la imagen'); }
  };
  const un = $('#b-unphoto');
  if (un) un.onclick = async () => { await deletePhoto(r.id); toast('Foto quitada'); again(); };
  $('#b-wake').onclick = toggleWake;
  updateWakeBtn();
  $('#b-del').onclick = async () => {
    if (!confirm(`¿Borrar «${r.title}»?`)) return;
    const isBase = S.base.some((b) => b.id === r.id);
    if (isBase) { if (S.doc.recipes[r.id]) S.doc.recipes[r.id] = { id: r.id, del: true, t: now() }; await setFlag('hidden', r.id, true); }
    else await removeItem('recipes', r.id);
    toast(isBase ? 'Receta borrada (puedes restaurarla en «Más»)' : 'Receta borrada');
    location.hash = '#/recetas';
  };
  $$('.steps li').forEach((li) => li.addEventListener('click', () => li.classList.toggle('done')));
  $$('.pages button').forEach((b) => b.addEventListener('click', () => openViewer(b.dataset.src)));
}

function renderForm(id) {
  setTab('recetas');
  const r = id ? getRecipe(id) : null;
  if (id && !r) { location.hash = '#/recetas'; return; }
  const cats = categories();
  const back = r ? '#/receta/' + encodeURIComponent(r.id) : '#/recetas';
  view().innerHTML = `
    <a class="back" href="${back}">‹ Volver</a>
    <h1>${r ? 'Editar receta' : 'Nueva receta'}</h1>
    <form id="form" class="panel" style="margin-top:14px" autocomplete="off">
      <label class="field"><span>Nombre</span><input type="text" name="title" required value="${esc(r?.title)}" placeholder="Ej.: Tortilla de patatas"></label>
      <label class="field"><span>Categoría</span>
        <input type="text" name="cat" list="cats" value="${esc(r?.cat || '')}" placeholder="Elige o escribe una nueva">
        <datalist id="cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      </label>
      <div class="row" style="gap:10px">
        <label class="field" style="flex:1;min-width:140px"><span>Raciones <small>(opcional)</small></span><input type="text" name="serves" value="${esc(r?.serves || '')}" placeholder="4 personas"></label>
        <label class="field" style="flex:1;min-width:140px"><span>Tiempo <small>(opcional)</small></span><input type="text" name="time" value="${esc(r?.time || '')}" placeholder="30 min"></label>
      </div>
      <label class="field"><span>Ingredientes <small>(uno por línea)</small></span><textarea name="ingredients" placeholder="4 huevos&#10;500 g de patatas">${esc((r?.ingredients || []).join('\n'))}</textarea></label>
      <label class="field"><span>Pasos <small>(uno por línea)</small></span><textarea name="steps" style="min-height:160px" placeholder="Pela y corta las patatas.&#10;Fríelas a fuego medio.">${esc((r?.steps || []).join('\n'))}</textarea></label>
      <label class="field"><span>Truco o nota <small>(opcional)</small></span><input type="text" name="tips" value="${esc(r?.tips || '')}"></label>
      <label class="field"><span>Enlace de origen <small>(opcional)</small></span><input type="url" name="source" value="${esc(r?.source || '')}" placeholder="https://…"></label>
      ${r ? '' : `<label class="field"><span>Foto del plato <small>(opcional)</small></span><input type="file" name="photo" accept="image/*"></label>`}
      <div class="row end"><a class="btn ghost" href="${back}">Cancelar</a><button class="btn primary" type="submit">Guardar</button></div>
    </form>`;
  $('#form').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const data = {
      id: r?.id || uid(),
      title: f.get('title').trim(), cat: f.get('cat').trim() || 'Otras',
      serves: f.get('serves').trim(), time: f.get('time').trim(), tips: f.get('tips').trim(), source: f.get('source').trim(),
      ingredients: lines(f.get('ingredients')), steps: lines(f.get('steps')),
      emoji: r?.emoji || '🍽️', kind: r?.kind || 'receta', pages: r?.pages || [], photo: r?.photo || null, fav: r?.fav || false,
    };
    if (!data.title) return;
    await putItem('recipes', data);
    const file = f.get('photo');
    if (file && file.size) {
      try { await savePhoto(data.id, await resizeImage(file, 1100)); } catch { toast('La foto no se pudo guardar'); }
    }
    toast('Receta guardada');
    location.hash = '#/receta/' + encodeURIComponent(data.id);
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
    <h1>Vídeos</h1>
    <p class="sub">Tus vídeos de recetas. Se abren en YouTube.</p>
    <details class="panel" style="margin:16px 0" id="add-video">
      <summary>Añadir vídeo</summary>
      <form id="vform" autocomplete="off">
        <label class="field"><span>Enlace</span><input type="url" name="url" required placeholder="https://youtu.be/…"></label>
        <label class="field"><span>Nombre</span><input type="text" name="title" required placeholder="Ej.: Croquetas de la abuela"></label>
        <div class="row end"><button class="btn primary" type="submit">Guardar vídeo</button></div>
      </form>
    </details>
    <div class="list" id="vlist"></div>`;
  const draw = () => {
    const vs = videos();
    $('#vlist').innerHTML = vs.length ? vs.map((v) => {
      const yid = ytId(v.url);
      return `<div class="item">
        <a class="video-link" href="${esc(v.url)}" target="_blank" rel="noopener">
          <div class="thumb">${yid ? `<img src="https://i.ytimg.com/vi/${yid}/hqdefault.jpg" alt="" loading="lazy">` : ''}</div>
          <div class="grow"><div class="name">${esc(v.title)}</div><div class="url">${esc(v.url.replace(/^https?:\/\//, ''))}</div></div>
        </a>
        <button class="icon-btn" data-del="${esc(v.id)}" aria-label="Borrar vídeo">🗑</button>
      </div>`;
    }).join('') : `<div class="empty"><div class="big">🎬</div>No tienes vídeos guardados.</div>`;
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
    e.target.reset(); $('#add-video').open = false; draw(); toast('Vídeo guardado');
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
function renderWebs() {
  setTab('webs');
  view().innerHTML = `
    <h1>Webs de recetas</h1>
    <p class="sub">Escribe qué quieres cocinar y elige dónde buscar.</p>
    <label class="search" style="margin-top:14px"><span aria-hidden="true">🔍</span>
      <input id="wq" type="search" placeholder="Ej.: lentejas con chorizo" value="${esc(local.get('lastq', ''))}" autocomplete="off" enterkeyhint="search">
    </label>
    <h2>Buscar en…</h2>
    <div class="list" id="slist"></div>
    <details class="panel" style="margin-top:12px" id="add-site">
      <summary>Añadir web</summary>
      <form id="sform" autocomplete="off">
        <input type="hidden" name="sid">
        <label class="field"><span>Nombre</span><input type="text" name="name" required placeholder="Ej.: Karlos Arguiñano"></label>
        <label class="field"><span>Dirección de la web</span><input type="text" name="addr" required placeholder="hogarmania.com" inputmode="url">
          <small class="note">Basta con la dirección (ej. <b>hogarmania.com</b>); la búsqueda se hace con Google dentro de esa web. Si la web tiene su propio buscador, puedes pegar su enlace de búsqueda poniendo <b>{q}</b> donde va el texto.</small></label>
        <div class="row end"><button class="btn ghost" type="reset" id="sreset">Cancelar</button><button class="btn primary" type="submit">Guardar web</button></div>
      </form>
    </details>
    <h2>Enlaces guardados</h2>
    <div class="list" id="llist"></div>
    <details class="panel" style="margin-top:12px" id="add-link">
      <summary>Guardar enlace</summary>
      <form id="lform" autocomplete="off">
        <label class="field"><span>Nombre</span><input type="text" name="name" required placeholder="Ej.: Bizcocho de la tía"></label>
        <label class="field"><span>Enlace</span><input type="url" name="url" required placeholder="https://…"></label>
        <div class="row end"><button class="btn primary" type="submit">Guardar enlace</button></div>
      </form>
    </details>`;
  const q = () => $('#wq').value.trim();
  const drawSites = () => {
    const ss = sites();
    $('#slist').innerHTML = ss.length ? ss.map((s) => `
      <div class="item">
        <div class="site-ico">${esc(s.icon || '🔗')}</div>
        <div class="grow linkbtn" role="button" tabindex="0" data-go="${esc(s.id)}">
          <div class="name">${esc(s.name)}</div><div class="url">${esc(s.addr.replace(/^https?:\/\//, ''))}</div>
        </div>
        <button class="icon-btn" data-edit="${esc(s.id)}" aria-label="Editar">✏️</button>
        <button class="icon-btn" data-del="${esc(s.id)}" aria-label="Borrar">🗑</button>
      </div>`).join('') : `<div class="empty">No tienes webs. Añade una abajo.</div>`;
  };
  const drawLinks = () => {
    const ls = saved();
    $('#llist').innerHTML = ls.length ? ls.map((l) => `
      <div class="item">
        <div class="site-ico">🔗</div>
        <a class="grow" href="${esc(l.url)}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;min-width:0">
          <div class="name">${esc(l.name)}</div><div class="url">${esc(l.url.replace(/^https?:\/\//, ''))}</div>
        </a>
        <button class="icon-btn" data-ldel="${esc(l.id)}" aria-label="Borrar">🗑</button>
      </div>`).join('') : `<div class="empty">No hay enlaces guardados.</div>`;
  };
  drawSites(); drawLinks();
  $('#wq').addEventListener('input', () => local.set('lastq', q()));
  $('#wq').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); toast('Ahora elige una web'); } });
  $('#slist').addEventListener('click', async (e) => {
    const go = e.target.closest('[data-go]'), ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
    if (go) {
      const s = S.doc.sites[go.dataset.go];
      window.open(q() ? siteSearchURL(s, q()) : siteHome(s), '_blank', 'noopener');
    } else if (ed) {
      const s = S.doc.sites[ed.dataset.edit]; const f = $('#sform').elements;
      f.sid.value = s.id; f.name.value = s.name; f.addr.value = s.addr;
      $('#add-site').open = true; $('#add-site summary').textContent = 'Editar web'; f.name.focus();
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
    $('#add-site').open = false; $('#add-site summary').textContent = 'Añadir web';
    drawSites(); toast('Web guardada');
  };
  $('#sreset').onclick = () => { $('#sform').elements.sid.value = ''; $('#add-site').open = false; $('#add-site summary').textContent = 'Añadir web'; };
  $('#llist').addEventListener('click', async (e) => {
    const d = e.target.closest('[data-ldel]'); if (!d) return;
    const l = S.doc.saved[d.dataset.ldel];
    if (!confirm(`¿Borrar el enlace «${l.name}»?`)) return;
    await removeItem('saved', l.id); drawLinks(); toast('Enlace borrado');
  });
  $('#lform').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target.elements;
    await putItem('saved', { id: uid(), name: f.name.value.trim(), url: f.url.value.trim(), c: now() });
    e.target.reset(); $('#add-link').open = false; drawLinks(); toast('Enlace guardado');
  };
}

// ----- Más / ajustes -----
function renderSettings() {
  setTab('ajustes');
  const v = S.version || {};
  const hiddenList = S.base.filter((b) => S.doc.hidden[b.id]?.v);
  const st = Sync.state();
  view().innerHTML = `
    <h1>Más</h1>

    <h2>Google Drive</h2>
    <div class="panel" id="drive-panel">
      ${!st.clientId ? `
        <p style="margin-top:0">Para guardar tus cambios en tu Drive, la app necesita un <b>ID de cliente de Google</b> (se crea una sola vez; los pasos están en el archivo LEEME.md).</p>
        <form id="cidform" autocomplete="off">
          <label class="field"><span>ID de cliente de Google</span><input type="text" name="cid" placeholder="123456-abc.apps.googleusercontent.com" required></label>
          <div class="row end"><button class="btn primary" type="submit">Guardar</button></div>
        </form>` : `
        <dl class="kv" style="margin-bottom:12px">
          <dt>Estado</dt><dd id="drive-status">${esc(st.label)}</dd>
          <dt>Carpeta</dt><dd>📁 ${esc(st.folder)}</dd>
          <dt>Última sincr.</dt><dd>${fmtDate(st.lastSync)}</dd>
        </dl>
        <div class="row">
          <button class="btn primary" id="b-sync">${st.connected ? '🔄 Sincronizar ahora' : '🔗 Conectar con Google Drive'}</button>
          ${st.connected ? '<button class="btn ghost" id="b-disc">Desconectar</button>' : ''}
        </div>
        <form id="folderform" autocomplete="off" style="margin-top:16px">
          <label class="field"><span>Nombre de la carpeta en Drive</span><input type="text" name="folder" value="${esc(st.folder)}" required></label>
          <div class="row end"><button class="btn" type="submit">Cambiar carpeta</button></div>
        </form>
        <p class="note" style="margin:0">Se guardan en Drive tus recetas nuevas y editadas, tus fotos, favoritas, vídeos, webs y enlaces. Los cambios se sincronizan solos mientras estés conectada y con internet.</p>
        <details style="margin-top:10px"><summary class="note" style="cursor:pointer">ID de cliente de Google</summary>
          <form id="cidform" autocomplete="off" style="margin-top:8px">
            <input type="text" name="cid" value="${esc(st.clientId)}" ${st.fromConfig ? 'readonly' : ''}>
            ${st.fromConfig ? '<p class="note">Configurado en config.js.</p>' : '<div class="row end" style="margin-top:8px"><button class="btn small" type="submit">Guardar</button></div>'}
          </form>
        </details>`}
    </div>

    <h2>Versión</h2>
    <div class="panel">
      <dl class="kv">
        <dt>Versión</dt><dd>v${esc(v.version || '?')}</dd>
        <dt>Publicada</dt><dd>${esc(v.fecha || '—')}</dd>
        <dt>Comprobada</dt><dd>${fmtDate(local.get('lastCheck', null))}</dd>
      </dl>
      ${(v.notas || []).length ? `<p style="margin:12px 0 0;font-weight:600">Novedades</p><ul class="changelog">${v.notas.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <p class="note" style="margin-top:12px">La app se actualiza sola cuando hay una versión nueva en GitHub (al abrirla con internet).</p>
      <button class="btn" id="b-check">🔄 Buscar actualización ahora</button>
    </div>

    <h2>Copia de seguridad</h2>
    <div class="panel">
      <p class="note" style="margin-top:0">Además de Drive, puedes descargar una copia en un archivo o recuperar una.</p>
      <div class="row"><button class="btn" id="b-export">⬇️ Exportar copia</button><button class="btn" id="b-import">⬆️ Importar copia</button></div>
      <input type="file" id="f-import" accept="application/json,.json" hidden>
    </div>

    ${hiddenList.length ? `<h2>Recetas borradas</h2><div class="list">${hiddenList.map((r) => `
      <div class="item"><div class="grow"><div class="name">${esc(r.title)}</div></div><button class="btn small" data-restore="${esc(r.id)}">Restaurar</button></div>`).join('')}</div>` : ''}

    <h2>Instalar en el móvil</h2>
    <div class="panel note">
      <p style="margin-top:0"><b>Android (Chrome):</b> menú ⋮ → «Añadir a pantalla de inicio» o «Instalar aplicación».</p>
      <p style="margin-bottom:0"><b>iPhone (Safari):</b> botón Compartir → «Añadir a pantalla de inicio».</p>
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
    await setFlag('hidden', b.dataset.restore, false); toast('Receta restaurada'); renderSettings();
  });
}

// ---------- Google Drive ----------
const Sync = (() => {
  const SCOPE = 'https://www.googleapis.com/auth/drive';
  const API = 'https://www.googleapis.com/drive/v3';
  const UP = 'https://www.googleapis.com/upload/drive/v3';
  const DATA_FILE = 'recetario-datos.json';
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
      const cid = clientId();
      b.hidden = !cid;
      const map = { idle: ['☁️', 'Google Drive'], syncing: ['🔄', 'Sincronizando'], ok: ['☁️✓', 'Sincronizado'], error: ['⚠️', 'Error'], offline: ['☁️✕', 'Sin conexión'], login: ['☁️!', 'Entrar'] };
      const [ico, title] = map[s] || map.idle;
      b.textContent = local.get('connected', false) ? ico : '☁️';
      b.title = title; b.classList.toggle('spin', s === 'syncing');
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

  async function doSync() {
    const fid = await ensureFolder();
    const files = await listFolder(fid);
    let remote = null;
    if (files[DATA_FILE]) { try { remote = await (await download(files[DATA_FILE])).json(); } catch { remote = null; } }
    const before = S.doc;
    const merged = mergeDocs(before, remote);

    // Fotos: bajar las que son más nuevas en Drive, subir las más nuevas del teléfono, borrar las borradas.
    for (const [id, p] of Object.entries(merged.photos)) {
      const mine = before.photos[id], name = photoName(id);
      if (p.del) {
        if (await idb.get('photos', id)) { await idb.del('photos', id); setPhotoURL(id, null); }
        if (files[name]) await api(`${API}/files/${files[name]}`, { method: 'DELETE' }).catch(() => {});
        continue;
      }
      const haveLocal = !!(await idb.get('photos', id));
      const remoteNewer = !mine || mine.del || (p.t > (mine.t || 0)) || !haveLocal;
      if (remoteNewer && files[name]) {
        const blob = await (await download(files[name])).blob();
        await idb.put('photos', blob, id); setPhotoURL(id, blob);
      } else if (haveLocal && (!files[name] || (remote?.photos?.[id]?.t || 0) < p.t)) {
        files[name] = await upload(fid, name, await idb.get('photos', id), files[name]);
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
    return changedLocal;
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
function updateWakeBtn() { const b = $('#b-wake'); if (b) b.classList.toggle('fav-on', !!S.wakeLock); }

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
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (Date.now() - local.get('lastCheck', 0) > 5 * 60 * 1000) checkForUpdate(false);
      Sync.run();
    }
  });
}
init.hadController = !!navigator.serviceWorker?.controller;
init();
