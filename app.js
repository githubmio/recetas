/* Mi Recetario — app sin dependencias. Datos del usuario: localStorage + IndexedDB (solo en este teléfono). */
'use strict';

// ---------- Utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const lines = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);

function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

const store = {
  get(k, def) { try { const v = localStorage.getItem('rec.' + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem('rec.' + k, JSON.stringify(v)); } catch { toast('No se pudo guardar (memoria llena)'); } },
};

// IndexedDB mínimo: recetas propias/editadas y fotos.
const idb = (() => {
  let p;
  const open = () => (p ||= new Promise((res, rej) => {
    const r = indexedDB.open('recetario', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('recipes', { keyPath: 'id' }); r.result.createObjectStore('photos'); };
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
  { id: 'v1', title: 'Receta camarones', url: 'https://youtu.be/61wMSSIgmww' },
  { id: 'v2', title: 'Chow mein de pollo', url: 'https://youtu.be/hcoPJKxSGdg' },
  { id: 'v3', title: 'Hacer esta comida riquísima', url: 'https://youtu.be/0ZG_WzWH9cQ' },
  { id: 'v4', title: 'Comida 2 casa Rosa', url: 'https://youtu.be/VGwhRnPMQms' },
  { id: 'v5', title: 'Chow mein (fideos fritos)', url: 'https://youtu.be/JuHgjYYiwtg' },
  { id: 'v6', title: 'Camarones fritos', url: 'https://youtu.be/gDSEeGm-Mxs' },
];
const DEFAULT_SITES = [
  { id: 's1', name: 'Google (recetas)', addr: 'https://www.google.com/search?q=receta+{q}', icon: '🌐' },
  { id: 's2', name: 'YouTube', addr: 'https://www.youtube.com/results?search_query=receta+{q}', icon: '▶️' },
  { id: 's3', name: 'La cocina de Frabisa', addr: 'lacocinadefrabisa.lavozdegalicia.es', icon: '🐚' },
  { id: 's4', name: 'Directo al Paladar', addr: 'directoalpaladar.com', icon: '🍽️' },
  { id: 's5', name: 'RecetasGratis', addr: 'recetasgratis.net', icon: '🥘' },
  { id: 's6', name: 'Cookpad', addr: 'cookpad.com/es', icon: '👩‍🍳' },
  { id: 's7', name: 'Recetas de Escándalo', addr: 'recetasdeescandalo.com', icon: '🥑' },
];
const CAT_COLORS = {
  'Arroces y pasta': ['#F7E1B5', '#EDC27A'], 'Carnes': ['#F3D2C4', '#E3A58C'], 'Pescados': ['#D6E6EE', '#A9C8D8'],
  'Verduras': ['#DDE8CB', '#B8CF96'], 'Postres': ['#F5D9E2', '#E6AFC1'], 'Desayunos': ['#FBE8C8', '#F1CB8A'],
  'Recetas antiguas': ['#E9DDCB', '#CDB797'], 'Salsas y entrantes': ['#F6D8C8', '#EAAE8E'], 'Masas y pizzas': ['#F3E3C3', '#DFC08A'],
  'Entrantes': ['#F6D8C8', '#EAAE8E'],
};

// ---------- Estado ----------
const S = {
  base: [], user: new Map(), photos: new Map(), links: [],
  favs: store.get('favs', {}), hidden: store.get('hidden', []),
  videos: store.get('videos', null) || DEFAULT_VIDEOS,
  sites: store.get('sites', null) || DEFAULT_SITES,
  saved: store.get('saved', null),
  filter: { q: '', cat: 'Todas' },
  version: null, wakeLock: null,
};

function recipes() {
  const map = new Map(S.base.map((r) => [r.id, r]));
  for (const [id, r] of S.user) map.set(id, { ...(map.get(id) || {}), ...r });
  return [...map.values()].filter((r) => !S.hidden.includes(r.id));
}
const getRecipe = (id) => recipes().find((r) => r.id === id);
const isFav = (r) => (r.id in S.favs ? S.favs[r.id] : !!r.fav);
const categories = () => [...new Set(recipes().map((r) => r.cat).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

function photoHTML(r, big = false) {
  const custom = S.photos.get(r.id);
  const src = custom || r.photo;
  if (src) return `<img src="${esc(src)}" alt="${esc(r.title)}" loading="lazy">`;
  const [a, b] = CAT_COLORS[r.cat] || ['#F3D9C6', '#E9B9A0'];
  return `<div class="ph${big ? ' big' : ''}" style="--ph:linear-gradient(135deg,${a},${b})">${esc(r.emoji || '🍽️')}</div>`;
}

// ---------- Vistas ----------
const view = () => $('#view');
function setTab(name) { $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name)); }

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
  const hasCustom = S.photos.has(r.id);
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
      ${hasCustom ? '<button class="btn" id="b-unphoto">↩︎ Foto original</button>' : ''}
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
  $('#b-fav').onclick = () => {
    S.favs[r.id] = !isFav(r); store.set('favs', S.favs);
    toast(S.favs[r.id] ? 'Añadida a favoritas' : 'Quitada de favoritas');
    renderDetail(id);
  };
  $('#b-photo').onclick = () => $('#f-photo').click();
  $('#f-photo').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const blob = await resizeImage(file, 1100);
      await idb.put('photos', blob, r.id);
      setPhotoURL(r.id, blob);
      toast('Foto guardada');
      renderDetail(id);
    } catch { toast('No se pudo leer la imagen'); }
  };
  const un = $('#b-unphoto');
  if (un) un.onclick = async () => { await idb.del('photos', r.id); setPhotoURL(r.id, null); toast('Foto quitada'); renderDetail(id); };
  $('#b-wake').onclick = toggleWake;
  updateWakeBtn();
  $('#b-del').onclick = async () => {
    if (!confirm(`¿Borrar «${r.title}»?`)) return;
    const isBase = S.base.some((b) => b.id === r.id);
    await idb.del('recipes', r.id).catch(() => {});
    S.user.delete(r.id);
    if (isBase) { S.hidden.push(r.id); store.set('hidden', S.hidden); }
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
  view().innerHTML = `
    <a class="back" href="${r ? '#/receta/' + encodeURIComponent(r.id) : '#/recetas'}">‹ Volver</a>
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
      <div class="row end"><a class="btn ghost" href="${r ? '#/receta/' + encodeURIComponent(r.id) : '#/recetas'}">Cancelar</a><button class="btn primary" type="submit">Guardar</button></div>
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
      edited: Date.now(),
    };
    if (!data.title) return;
    await idb.put('recipes', data);
    S.user.set(data.id, data);
    const file = f.get('photo');
    if (file && file.size) {
      try { const blob = await resizeImage(file, 1100); await idb.put('photos', blob, data.id); setPhotoURL(data.id, blob); } catch { toast('La foto no se pudo guardar'); }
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
    $('#vlist').innerHTML = S.videos.length ? S.videos.map((v) => {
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
  $('#vlist').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const v = S.videos.find((x) => x.id === b.dataset.del);
    if (!v || !confirm(`¿Borrar el vídeo «${v.title}»?`)) return;
    S.videos = S.videos.filter((x) => x !== v); store.set('videos', S.videos); draw(); toast('Vídeo borrado');
  });
  $('#vform').onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    let url = f.get('url').trim();
    const yid = ytId(url); if (yid) url = 'https://youtu.be/' + yid;
    S.videos.unshift({ id: uid(), title: f.get('title').trim(), url });
    store.set('videos', S.videos); e.target.reset(); $('#add-video').open = false; draw(); toast('Vídeo guardado');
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
      <input id="wq" type="search" placeholder="Ej.: lentejas con chorizo" value="${esc(store.get('lastq', ''))}" autocomplete="off" enterkeyhint="search">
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
    $('#slist').innerHTML = S.sites.length ? S.sites.map((s) => `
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
    $('#llist').innerHTML = S.saved.length ? S.saved.map((l) => `
      <div class="item">
        <div class="site-ico">🔗</div>
        <a class="grow" href="${esc(l.url)}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;min-width:0">
          <div class="name">${esc(l.name)}</div><div class="url">${esc(l.url.replace(/^https?:\/\//, ''))}</div>
        </a>
        <button class="icon-btn" data-ldel="${esc(l.id)}" aria-label="Borrar">🗑</button>
      </div>`).join('') : `<div class="empty">No hay enlaces guardados.</div>`;
  };
  drawSites(); drawLinks();
  $('#wq').addEventListener('input', () => store.set('lastq', q()));
  $('#wq').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); toast('Ahora elige una web'); } });
  $('#slist').addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]'), ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
    if (go) {
      const s = S.sites.find((x) => x.id === go.dataset.go);
      window.open(q() ? siteSearchURL(s, q()) : siteHome(s), '_blank', 'noopener');
    } else if (ed) {
      const s = S.sites.find((x) => x.id === ed.dataset.edit); const f = $('#sform').elements;
      f.sid.value = s.id; f.name.value = s.name; f.addr.value = s.addr;
      $('#add-site').open = true; $('#add-site summary').textContent = 'Editar web'; f.name.focus();
    } else if (del) {
      const s = S.sites.find((x) => x.id === del.dataset.del);
      if (!confirm(`¿Quitar «${s.name}» de tus webs?`)) return;
      S.sites = S.sites.filter((x) => x !== s); store.set('sites', S.sites); drawSites(); toast('Web quitada');
    }
  });
  $('#sform').onsubmit = (e) => {
    e.preventDefault();
    const form = e.target; const f = form.elements; const id = f.sid.value;
    const data = { name: f.name.value.trim(), addr: f.addr.value.trim() };
    if (id) Object.assign(S.sites.find((x) => x.id === id), data);
    else S.sites.push({ id: uid(), icon: '🔗', ...data });
    store.set('sites', S.sites); form.reset(); f.sid.value = '';
    $('#add-site').open = false; $('#add-site summary').textContent = 'Añadir web';
    drawSites(); toast('Web guardada');
  };
  $('#sreset').onclick = () => { $('#sform').elements.sid.value = ''; $('#add-site').open = false; $('#add-site summary').textContent = 'Añadir web'; };
  $('#llist').addEventListener('click', (e) => {
    const d = e.target.closest('[data-ldel]'); if (!d) return;
    const l = S.saved.find((x) => x.id === d.dataset.ldel);
    if (!confirm(`¿Borrar el enlace «${l.name}»?`)) return;
    S.saved = S.saved.filter((x) => x !== l); store.set('saved', S.saved); drawLinks(); toast('Enlace borrado');
  });
  $('#lform').onsubmit = (e) => {
    e.preventDefault(); const f = e.target.elements;
    S.saved.unshift({ id: uid(), name: f.name.value.trim(), url: f.url.value.trim() });
    store.set('saved', S.saved); e.target.reset(); $('#add-link').open = false; drawLinks(); toast('Enlace guardado');
  };
}

// ----- Más / ajustes -----
function renderSettings() {
  setTab('ajustes');
  const v = S.version || {};
  const hiddenList = S.hidden.map((id) => S.base.find((b) => b.id === id)).filter(Boolean);
  const last = store.get('lastCheck', null);
  view().innerHTML = `
    <h1>Más</h1>
    <h2>Versión</h2>
    <div class="panel">
      <dl class="kv">
        <dt>Versión</dt><dd>v${esc(v.version || '?')}</dd>
        <dt>Publicada</dt><dd>${esc(v.fecha || '—')}</dd>
        <dt>Comprobada</dt><dd>${last ? new Date(last).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</dd>
      </dl>
      ${(v.notas || []).length ? `<p style="margin:12px 0 0;font-weight:600">Novedades</p><ul class="changelog">${v.notas.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <p class="note" style="margin-top:12px">La app se actualiza sola cuando hay una versión nueva en GitHub (al abrirla con internet).</p>
      <button class="btn" id="b-check">🔄 Buscar actualización ahora</button>
    </div>
    <h2>Copia de seguridad</h2>
    <div class="panel">
      <p class="note" style="margin-top:0">Tus recetas nuevas, fotos, favoritas, vídeos y webs se guardan solo en este teléfono. Haz una copia de vez en cuando o para pasarlas a otro móvil.</p>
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
  $('#b-check').onclick = () => checkForUpdate(true);
  $('#b-export').onclick = exportBackup;
  $('#b-import').onclick = () => $('#f-import').click();
  $('#f-import').onchange = (e) => e.target.files[0] && importBackup(e.target.files[0]);
  $$('[data-restore]').forEach((b) => b.onclick = () => {
    S.hidden = S.hidden.filter((x) => x !== b.dataset.restore); store.set('hidden', S.hidden); toast('Receta restaurada'); renderSettings();
  });
}

// ---------- Fotos ----------
function setPhotoURL(id, blob) {
  const old = S.photos.get(id); if (old) URL.revokeObjectURL(old);
  if (blob) S.photos.set(id, URL.createObjectURL(blob)); else S.photos.delete(id);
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

// ---------- Copia de seguridad ----------
async function exportBackup() {
  const photos = {};
  for (const k of await idb.keys('photos')) photos[k] = await blobToDataURL(await idb.get('photos', k));
  const data = {
    app: 'mi-recetario', exportado: new Date().toISOString(),
    recipes: await idb.all('recipes'), photos,
    favs: S.favs, hidden: S.hidden, videos: S.videos, sites: S.sites, saved: S.saved,
  };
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
    if (!confirm('Se añadirán las recetas y fotos de la copia y se sustituirán tus vídeos, webs y favoritas. ¿Continuar?')) return;
    for (const r of d.recipes || []) { await idb.put('recipes', r); S.user.set(r.id, r); }
    for (const [k, v] of Object.entries(d.photos || {})) { const b = await (await fetch(v)).blob(); await idb.put('photos', b, k); setPhotoURL(k, b); }
    for (const k of ['favs', 'hidden', 'videos', 'sites', 'saved']) if (d[k]) { S[k] = d[k]; store.set(k, d[k]); }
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
  if (name !== 'recetas') window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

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
    store.set('lastCheck', Date.now());
    if (S.version && remote.version !== S.version.version) {
      toast(`Nueva versión v${remote.version}. Actualizando…`, 4000);
      setTimeout(() => location.reload(), 1500);
    } else if (manual) { toast('Ya tienes la última versión'); renderSettings(); }
  } catch { if (manual) toast('Sin conexión: no se pudo comprobar'); }
}

// ---------- Arranque ----------
async function init() {
  try {
    const [ver, data] = await Promise.all([
      fetch('version.json').then((r) => r.json()).catch(() => null),
      fetch('data/recetas.json').then((r) => r.json()),
    ]);
    S.version = ver; S.base = data.recipes;
    if (!S.saved) { S.saved = data.links.map((l, i) => ({ id: 'l' + i, name: l.name, url: l.url })); store.set('saved', S.saved); }
    $('#version-badge').textContent = ver ? 'v' + ver.version : 'v?';
    const userRecipes = await idb.all('recipes').catch(() => []);
    userRecipes.forEach((r) => S.user.set(r.id, r));
    for (const k of await idb.keys('photos').catch(() => [])) setPhotoURL(k, await idb.get('photos', k));
  } catch (e) {
    view().innerHTML = `<div class="empty"><div class="big">⚠️</div>No se pudieron cargar las recetas. Comprueba la conexión y vuelve a abrir la app.</div>`;
    return;
  }
  route();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Solo recargar si ya había una versión anterior controlando la página.
      if (reloaded || !init.hadController) return; reloaded = true; location.reload();
    });
  }
  setTimeout(() => checkForUpdate(false), 3000);
  setInterval(() => checkForUpdate(false), 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (Date.now() - store.get('lastCheck', 0) > 5 * 60 * 1000) checkForUpdate(false);
    }
  });
}
init.hadController = !!navigator.serviceWorker?.controller;
init();
