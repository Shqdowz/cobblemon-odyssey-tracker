(() => {
  'use strict';

  const DATA = window.TRACKER_DATA;
  const UPDATES = window.TRACKER_UPDATES || {};
  const STORE_KEY = 'cobblemon-odyssey-tracker:v1';

  // ---------- helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = s => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const slug = s => fold(String(s).replace(/\u2640/g, ' f').replace(/\u2642/g, ' m')).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  // ---------- game data ----------
  const RARITY_ORDER = ['Common', 'Uncommon', 'Rare', 'Ultra Rare', 'N/A'];
  const RARITY_LABEL = { 'N/A': 'No rarity' };
  const rarityLabel = r => RARITY_LABEL[r] || r;
  const rarityRank = r => { const i = RARITY_ORDER.indexOf(r); return i < 0 ? RARITY_ORDER.length : i; };
  const RARITY_CLASS = { 'Common': 'r-common', 'Uncommon': 'r-uncommon', 'Rare': 'r-rare', 'Ultra Rare': 'r-ultra-rare', 'N/A': 'r-na' };
  const rarityClass = r => RARITY_CLASS[r] || 'r-na';

  const TYPES = ['Land', 'Water', 'Fishing', 'Honey Tree'];
  const spawnType = area => {
    if (/^honey tree/i.test(area)) return 'Honey Tree';
    if (/\(fishing\)/i.test(area)) return 'Fishing';
    if (/\(water\)/i.test(area)) return 'Water';
    return 'Land';
  };

  const spawns = DATA.cobblemon.map(c => ({
    id: slug(c.name),
    name: c.name,
    rarity: c.rarity,
    area: c.area,
    type: spawnType(c.area),
    key: slug(c.name) + '@' + slug(c.area),
    sheetName: c.sheetName || '',
    hay: fold([c.name, c.area, rarityLabel(c.rarity), c.rarity, spawnType(c.area)].join(' ')),
  }));

  const species = new Map();   // id -> { id, name, rarity, spawns[] }
  for (const s of spawns) {
    if (!species.has(s.id)) species.set(s.id, { id: s.id, name: s.name, spawns: [] });
    species.get(s.id).spawns.push(s);
  }
  for (const sp of species.values()) {
    sp.rarity = sp.spawns.map(s => s.rarity).sort((a, b) => rarityRank(a) - rarityRank(b))[0];
  }

  const sheetAlias = new Map(spawns.filter(s => s.sheetName).map(s => [slug(s.sheetName), s.id]));

  const areas = new Map();     // area name -> { name, spawns[], ids:Set, order[] }
  for (const s of spawns) {
    if (!areas.has(s.area)) areas.set(s.area, { name: s.area, spawns: [], ids: new Set() });
    const a = areas.get(s.area);
    a.spawns.push(s);
    a.ids.add(s.id);
  }
  const areaNames = [...areas.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const a of areas.values()) a.spawns.sort(bySpawn);

  const rarities = [...new Set(spawns.map(s => s.rarity))].sort((a, b) => rarityRank(a) - rarityRank(b));
  const speciesByRarity = new Map(rarities.map(r => [r, new Set(spawns.filter(s => s.rarity === r).map(s => s.id))]));

  const loot = [];
  for (const l of DATA.lootBalls) {
    loot.push({ id: slug(l.area), area: l.area, red: l.red, gold: l.gold, sheetName: l.sheetName || '', multiple: !!l.multiple, hay: fold(l.area), n: loot.length });
  }

  function bySpawn(a, b) {
    return rarityRank(a.rarity) - rarityRank(b.rarity) || a.name.localeCompare(b.name);
  }

  // ---------- saved progress ----------
  const prog = { caught: new Set(), loot: {}, seenNews: '', name: '' };
  let canSave = true;

  function probeStorage() {
    try { localStorage.setItem(STORE_KEY + ':probe', '1'); localStorage.removeItem(STORE_KEY + ':probe'); return true; }
    catch (e) { return false; }
  }

  function applyRenames() {
    let changed = false;
    for (const [from, to] of Object.entries(UPDATES.renames || {})) {
      const a = slug(from), b = slug(to);
      if (a !== b && prog.caught.has(a)) { prog.caught.delete(a); prog.caught.add(b); changed = true; }
    }
    return changed;
  }

  function adopt(obj) {
    prog.caught = new Set(Array.isArray(obj.caught) ? obj.caught.filter(x => typeof x === 'string') : []);
    prog.loot = {};
    for (const [id, v] of Object.entries(obj.loot || {})) {
      if (v && typeof v === 'object') prog.loot[id] = { red: Math.max(0, v.red | 0), gold: Math.max(0, v.gold | 0) };
    }
    prog.seenNews = typeof obj.seenNews === 'string' ? obj.seenNews : prog.seenNews;
    prog.name = typeof obj.name === 'string' ? obj.name.slice(0, 24) : prog.name;
    return applyRenames();
  }

  function load() {
    canSave = probeStorage();
    let raw = null;
    if (canSave) { try { raw = localStorage.getItem(STORE_KEY); } catch (e) { canSave = false; } }
    const newestNews = latestNewsDate();
    if (raw) {
      try { if (adopt(JSON.parse(raw))) save(); } catch (e) { /* corrupted: start fresh */ }
    } else {
      prog.seenNews = newestNews;   // first visit: nothing to flag as new
    }
  }

  function save() {
    if (!canSave) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, caught: [...prog.caught], loot: prog.loot, seenNews: prog.seenNews, name: prog.name }));
    } catch (e) {
      canSave = false;
      $('#storage-notice').hidden = false;
    }
  }

  window.addEventListener('storage', e => {
    if (e.key !== STORE_KEY || !e.newValue) return;
    try { adopt(JSON.parse(e.newValue)); renderAll(); } catch (err) { /* ignore */ }
  });

  // ---------- view state ----------
  const state = {
    tab: 'cobblemon',
    q: '', status: 'all', area: '', group: 'area',
    rarities: new Set(), types: new Set(),
    lq: '', lsort: 'name', lhide: false,
  };

  const isCaught = id => prog.caught.has(id);
  const pct = (n, total) => total ? Math.floor(n / total * 100) : 0;

  function areaStats(name) {
    const a = areas.get(name);
    let c = 0;
    for (const id of a.ids) if (isCaught(id)) c++;
    return { caught: c, total: a.ids.size };
  }

  function totals() {
    let c = 0;
    for (const id of species.keys()) if (isCaught(id)) c++;
    return { caught: c, total: species.size };
  }

  const lootGet = l => {
    const v = prog.loot[l.id] || { red: 0, gold: 0 };
    return { red: Math.min(v.red, l.red), gold: Math.min(v.gold, l.gold) };
  };

  // ---------- rendering: cobblemon ----------
  const segs = (list) => '<span class="segs" aria-hidden="true">' +
    list.map(s => `<i class="${rarityClass(s.rarity)}${isCaught(s.id) ? ' on' : ''}"></i>`).join('') + '</span>';

  function renderHero() {
    const t = totals();
    $('#h-caught').textContent = t.caught;
    $('#h-total').textContent = t.total;
    $('#h-pct').textContent = t.caught === t.total && t.total ? 'Every Cobblemon caught' : pct(t.caught, t.total) + '% complete';

    const cells = [...species.values()].sort((a, b) => rarityRank(a.rarity) - rarityRank(b.rarity) || a.name.localeCompare(b.name));
    const m = $('#mosaic');
    m.setAttribute('aria-label', `${t.caught} of ${t.total} Cobblemon caught`);
    m.innerHTML = cells.map(sp =>
      `<i class="${rarityClass(sp.rarity)}${isCaught(sp.id) ? ' on' : ''}" title="${esc(sp.name)}${isCaught(sp.id) ? '' : ' (not caught)'}"></i>`).join('');

    $('#rarity-bars').innerHTML = rarities.map(r => {
      const ids = speciesByRarity.get(r);
      let c = 0; for (const id of ids) if (isCaught(id)) c++;
      const w = ids.size ? (c / ids.size * 100) : 0;
      return `<li class="${rarityClass(r)}"><span class="rl">${esc(rarityLabel(r))}</span><span class="track"><i style="width:${w}%"></i></span><span class="rn">${c}/${ids.size}</span></li>`;
    }).join('');
  }

  function renderAreaList() {
    const t = totals();
    const item = (name, label, caught, total, list) => {
      const active = state.area === name;
      return `<li><button type="button" class="area${active ? ' active' : ''}" data-area="${esc(name)}" aria-pressed="${active}">
        <span class="a-top"><span class="a-name">${esc(label)}</span><span class="a-pct">${pct(caught, total)}%</span></span>
        <span class="a-bot">${list ? segs(list) : '<span class="segs"></span>'}<span class="a-n">${caught}/${total}</span></span></button></li>`;
    };
    $('#area-list').innerHTML =
      item('', 'All areas', t.caught, t.total, null) +
      areaNames.map(n => { const st = areaStats(n); return item(n, n, st.caught, st.total, areas.get(n).spawns); }).join('');

    const sel = $('#f-area');
    sel.innerHTML = '<option value="">All areas</option>' + areaNames.map(n => {
      const st = areaStats(n);
      return `<option value="${esc(n)}">${esc(n)} (${st.caught}/${st.total}, ${pct(st.caught, st.total)}%)</option>`;
    }).join('');
    sel.value = state.area;
  }

  function matches(s) {
    if (state.area && s.area !== state.area) return false;
    if (state.rarities.size && !state.rarities.has(s.rarity)) return false;
    if (state.types.size && !state.types.has(s.type)) return false;
    const got = isCaught(s.id);
    if (state.status === 'missing' && got) return false;
    if (state.status === 'caught' && !got) return false;
    const q = fold(state.q).trim();
    if (q) for (const tok of q.split(/\s+/)) if (!s.hay.includes(tok)) return false;
    return true;
  }

  function rowHTML(s, mode) {
    const got = isCaught(s.id);
    return `<label class="row${got ? ' got' : ''}">
      <input type="checkbox" data-id="${esc(s.id)}" data-key="${esc(s.key)}"${got ? ' checked' : ''}>
      <span class="box" aria-hidden="true"></span>
      <span class="name">${esc(s.name)}</span>
      ${mode === 'rarity' ? '' : `<span class="pill ${rarityClass(s.rarity)}">${esc(rarityLabel(s.rarity))}</span>`}
      ${mode === 'area' ? '' : `<span class="where">${esc(s.area)}</span>`}
    </label>`;
  }

  function renderList() {
    const rows = spawns.filter(matches);
    const mode = state.group;
    const uniq = new Set(rows.map(r => r.id));
    const filtering = anyFilter();

    $('#result-info').textContent = rows.length
      ? (filtering ? `${rows.length} ${rows.length === 1 ? 'result' : 'results'}` : '')
      : '';

    if (!rows.length) {
      $('#list').innerHTML = `<div class="empty"><p><strong>Nothing matches.</strong></p><p>${filtering ? 'Try a shorter search or remove a filter.' : 'There is no data yet.'}</p>${filtering ? '<button type="button" class="btn" data-act="clear">Clear filters</button>' : ''}</div>`;
      return;
    }

    let html = '';
    if (mode === 'none') {
      const sorted = rows.slice().sort((a, b) => a.name.localeCompare(b.name) || a.area.localeCompare(b.area));
      html = `<div class="group flat">${sorted.map(s => rowHTML(s, 'none')).join('')}</div>`;
    } else if (mode === 'rarity') {
      for (const r of rarities) {
        const part = rows.filter(s => s.rarity === r).sort((a, b) => a.name.localeCompare(b.name) || a.area.localeCompare(b.area));
        if (!part.length) continue;
        const ids = speciesByRarity.get(r);
        let c = 0; for (const id of ids) if (isCaught(id)) c++;
        html += `<section class="group"><header><h3><span class="pill ${rarityClass(r)}">${esc(rarityLabel(r))}</span></h3><span class="count">${c} of ${ids.size} · ${pct(c, ids.size)}%</span></header>${part.map(s => rowHTML(s, 'rarity')).join('')}</section>`;
      }
    } else {
      for (const name of areaNames) {
        const part = rows.filter(s => s.area === name).sort(bySpawn);
        if (!part.length) continue;
        const st = areaStats(name);
        html += `<section class="group"><header><h3>${esc(name)}</h3>${segs(areas.get(name).spawns)}<span class="count">${st.caught} of ${st.total} · ${pct(st.caught, st.total)}%</span></header>${part.map(s => rowHTML(s, 'area')).join('')}</section>`;
      }
    }
    $('#list').innerHTML = html;
  }

  function anyFilter() {
    return !!(state.q.trim() || state.status !== 'all' || state.area || state.rarities.size || state.types.size);
  }

  function syncControls() {
    $$('#toolbar [data-status]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.status === state.status)));
    $$('#chips-rarity button').forEach(b => b.setAttribute('aria-pressed', String(state.rarities.has(b.dataset.v))));
    $$('#chips-type button').forEach(b => b.setAttribute('aria-pressed', String(state.types.has(b.dataset.v))));
    $('#f-group').value = state.group;
    $('#f-clear').hidden = !anyFilter();
  }

  function renderCobblemon() {
    renderHero();
    renderAreaList();
    renderList();
    syncControls();
  }

  // ---------- rendering: loot ----------
  function renderLoot() {
    let fr = 0, fg = 0, tr = 0, tg = 0;
    for (const l of loot) { const v = lootGet(l); fr += v.red; fg += v.gold; tr += l.red; tg += l.gold; }
    $('#l-red-n').textContent = `${fr} of ${tr}`;
    $('#l-gold-n').textContent = `${fg} of ${tg}`;
    $('#l-red-bar').style.width = (tr ? fr / tr * 100 : 0) + '%';
    $('#l-gold-bar').style.width = (tg ? fg / tg * 100 : 0) + '%';
    const all = tr + tg, got = fr + fg;
    $('#l-pct').textContent = all && got === all ? 'Every loot ball found' : `${pct(got, all)}% complete`;

    const q = fold(state.lq).trim();
    let list = loot.filter(l => {
      const v = lootGet(l);
      if (state.lhide && v.red >= l.red && v.gold >= l.gold) return false;
      if (q) for (const tok of q.split(/\s+/)) if (!l.hay.includes(tok)) return false;
      return true;
    });
    const left = l => { const v = lootGet(l); return (l.red - v.red) + (l.gold - v.gold); };
    const byName = (a, b) => a.area.localeCompare(b.area, 'en', { numeric: true });
    if (state.lsort === 'most') list.sort((a, b) => left(b) - left(a) || byName(a, b));
    else if (state.lsort === 'least') list.sort((a, b) => (left(a) || Infinity) - (left(b) || Infinity) || byName(a, b));   // finished areas last
    else list.sort(byName);

    $('#l-info').textContent = (q || state.lhide) ? `${list.length} of ${loot.length} areas` : '';

    if (!list.length) {
      $('#loot-list').innerHTML = `<div class="empty"><p><strong>No areas to show.</strong></p><p>${state.lhide && !q ? 'Every area is finished.' : 'Try a different search.'}</p></div>`;
      return;
    }

    const stepper = (l, kind, have, max) => `
      <div class="step ${kind}">
        <span class="sl">${kind === 'red' ? 'Red' : 'Gold'}</span>
        <button type="button" data-loot="${esc(l.id)}" data-kind="${kind}" data-d="-1" aria-label="One less ${kind} ball in ${esc(l.area)}"${have <= 0 ? ' disabled' : ''}>−</button>
        <output aria-label="${kind} balls found in ${esc(l.area)}">${have}<span>/${max}</span></output>
        <button type="button" data-loot="${esc(l.id)}" data-kind="${kind}" data-d="1" aria-label="One more ${kind} ball in ${esc(l.area)}"${have >= max ? ' disabled' : ''}>+</button>
      </div>`;

    $('#loot-list').innerHTML = list.map(l => {
      const v = lootGet(l), rem = left(l);
      const tipId = 'tip-' + l.id;
      const info = l.multiple ? `<span class="tipwrap"><button type="button" class="info" aria-label="Why these numbers differ" aria-describedby="${esc(tipId)}">i</button><span class="tip" role="tooltip" id="${esc(tipId)}">There are multiple "${esc(l.area)}" areas contributing to the "${esc(l.area)}" Loot Ball count. This is why the numbers don't match the main area's numbers.</span></span>` : '';
      return `<div class="lrow${rem === 0 ? ' done' : ''}">
        <h3>${esc(l.area)}${info}</h3>
        ${stepper(l, 'red', v.red, l.red)}
        ${stepper(l, 'gold', v.gold, l.gold)}
        <span class="left"><strong>${pct(v.red + v.gold, l.red + l.gold)}%</strong><span>${rem === 0 ? 'Done' : rem + ' left'}</span></span>
      </div>`;
    }).join('');
  }

  // ---------- rendering: updates ----------
  function latestNewsDate() {
    const c = UPDATES.changelog || [];
    return c.length ? c[0].date : '';
  }

  function renderNews() {
    const c = UPDATES.changelog || [];
    $('#news').innerHTML = c.length
      ? c.map(e => `<article class="entry"><h3>${esc(e.title || 'Update')}</h3><time datetime="${esc(e.date)}">${esc(fmtDate(e.date))}</time><ul>${(e.items || []).map(i => `<li>${esc(i)}</li>`).join('')}</ul></article>`).join('')
      : '<p>Nothing new yet.</p>';
    const stamp = latestNewsDate();
    $('#data-date').textContent = stamp ? fmtDate(stamp) : '';
    const unseen = stamp && prog.seenNews !== stamp;
    $('#news-dot').hidden = !unseen;
    $('#news-dot-label').hidden = !unseen;
  }

  function fmtDate(d) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
    if (!m) return d || '';
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  // ---------- tabs ----------
  function showTab() {
    const name = (location.hash || '#cobblemon').slice(1);
    state.tab = ['cobblemon', 'loot', 'updates'].includes(name) ? name : 'cobblemon';
    $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + state.tab; });
    $$('.tabs a').forEach(a => { if (a.dataset.tab === state.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (state.tab === 'updates') {
      const stamp = latestNewsDate();
      if (prog.seenNews !== stamp) { prog.seenNews = stamp; save(); renderNews(); }
    }
    renderAll();
  }

  function renderAll() {
    if (state.tab === 'cobblemon') renderCobblemon();
    else if (state.tab === 'loot') renderLoot();
    else renderNews();
  }

  // ---------- events ----------
  function keepFocus(fn) {
    const el = document.activeElement;
    const sel = el && el.matches && (
      el.matches('#list input[data-key]') ? `#list input[data-key="${CSS.escape(el.dataset.key)}"]` :
      el.matches('#loot-list button[data-loot]') ? `#loot-list button[data-loot="${CSS.escape(el.dataset.loot)}"][data-kind="${el.dataset.kind}"][data-d="${el.dataset.d}"]` : null);
    fn();
    if (sel) {
      const again = $(sel);
      if (again && !again.disabled) again.focus({ preventScroll: true });
      else if (el.dataset.loot) { const other = $(`#loot-list button[data-loot="${CSS.escape(el.dataset.loot)}"][data-kind="${el.dataset.kind}"]:not([disabled])`); if (other) other.focus({ preventScroll: true }); }
    }
  }

  function bind() {
    window.addEventListener('hashchange', showTab);

    $('#list').addEventListener('change', e => {
      const box = e.target.closest('input[data-id]');
      if (!box) return;
      if (box.checked) prog.caught.add(box.dataset.id); else prog.caught.delete(box.dataset.id);
      save();
      keepFocus(renderCobblemon);
    });

    $('#list').addEventListener('click', e => { if (e.target.closest('[data-act="clear"]')) clearFilters(); });

    $('#f-q').addEventListener('input', e => { state.q = e.target.value; renderList(); syncControls(); });
    $('#toolbar').addEventListener('click', e => {
      const st = e.target.closest('[data-status]');
      if (st) { state.status = st.dataset.status; renderList(); syncControls(); return; }
      const chip = e.target.closest('.chips button');
      if (chip) {
        const set = chip.parentElement.id === 'chips-rarity' ? state.rarities : state.types;
        const v = chip.dataset.v;
        if (set.has(v)) set.delete(v); else set.add(v);
        renderList(); syncControls();
      }
    });
    $('#f-group').addEventListener('change', e => { state.group = e.target.value; renderList(); });
    $('#f-area').addEventListener('change', e => { state.area = e.target.value; renderAreaList(); renderList(); syncControls(); });
    $('#f-clear').addEventListener('click', clearFilters);
    $('#area-list').addEventListener('click', e => {
      const b = e.target.closest('[data-area]');
      if (!b) return;
      state.area = state.area === b.dataset.area ? '' : b.dataset.area;
      renderAreaList(); renderList(); syncControls();
    });

    $('#l-q').addEventListener('input', e => { state.lq = e.target.value; renderLoot(); });
    $('#l-sort').addEventListener('change', e => { state.lsort = e.target.value; renderLoot(); });
    $('#l-hide').addEventListener('change', e => { state.lhide = e.target.checked; renderLoot(); });
    $('#loot-list').addEventListener('click', e => {
      const b = e.target.closest('button[data-loot]');
      if (!b) return;
      const l = loot.find(x => x.id === b.dataset.loot);
      const cur = lootGet(l);
      const kind = b.dataset.kind;
      const next = Math.max(0, Math.min(l[kind], cur[kind] + (+b.dataset.d)));
      prog.loot[l.id] = { ...cur, [kind]: next };
      save();
      keepFocus(renderLoot);
    });

    // [i] notes: hover and keyboard focus are handled in CSS; a click or tap toggles them for touch screens
    document.addEventListener('click', e => {
      const btn = e.target.closest('.info');
      $$('.tipwrap.open').forEach(w => { if (!btn || w !== btn.parentElement) w.classList.remove('open'); });
      if (btn) btn.parentElement.classList.toggle('open');
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') $$('.tipwrap.open').forEach(w => w.classList.remove('open'));
    });

    document.addEventListener('keydown', e => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.matches('input, textarea, select') || t.isContentEditable)) return;
      const box = state.tab === 'loot' ? $('#l-q') : state.tab === 'cobblemon' ? $('#f-q') : null;
      if (box) { e.preventDefault(); box.focus(); }
    });

    bindBackup();
    bindShare();
  }

  function clearFilters() {
    state.q = ''; state.status = 'all'; state.area = '';
    state.rarities.clear(); state.types.clear();
    $('#f-q').value = '';
    renderCobblemon();
  }


  // ---------- share ----------
  function shareStats() {
    const t = totals();
    const byRarity = rarities.map(r => {
      const ids = speciesByRarity.get(r);
      let c = 0; for (const id of ids) if (isCaught(id)) c++;
      return { r, c, n: ids.size };
    });
    let areasDone = 0;
    for (const n of areaNames) { const st = areaStats(n); if (st.total && st.caught === st.total) areasDone++; }
    let fr = 0, fg = 0, tr = 0, tg = 0, lootDone = 0;
    for (const l of loot) {
      const v = lootGet(l);
      fr += v.red; fg += v.gold; tr += l.red; tg += l.gold;
      if (v.red >= l.red && v.gold >= l.gold) lootDone++;
    }
    return { t, byRarity, areasDone, areaTotal: areaNames.length, fr, fg, tr, tg, lootDone, lootTotal: loot.length };
  }

  const siteUrl = () => /^https?:$/.test(location.protocol) ? location.origin + location.pathname.replace(/index\.html$/, '') : '';

  function shareText() {
    const s = shareStats();
    const who = prog.name.trim();
    const lines = [
      who ? `${who}'s Cobblemon Odyssey progress` : 'My Cobblemon Odyssey progress',
      `Cobblemon: ${s.t.caught}/${s.t.total} (${pct(s.t.caught, s.t.total)}%)`,
      s.byRarity.map(x => `${rarityLabel(x.r)} ${x.c}/${x.n}`).join(' | '),
      `Areas completed: ${s.areasDone}/${s.areaTotal}`,
      `Loot balls: Red ${s.fr}/${s.tr} | Gold ${s.fg}/${s.tg} (${pct(s.fr + s.fg, s.tr + s.tg)}%)`,
      `Loot areas finished: ${s.lootDone}/${s.lootTotal}`,
    ];
    const url = siteUrl();
    if (url) lines.push(url);
    return lines.join('\n');
  }

  function drawShare(canvas) {
    const W = 1200, H = 630, S = 2;
    canvas.width = W * S; canvas.height = H * S;
    const c = canvas.getContext('2d');
    c.scale(S, S);
    const css = getComputedStyle(document.documentElement);
    const col = n => css.getPropertyValue(n).trim();
    const FONT = '"Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", sans-serif';
    const font = (w, px) => { c.font = `${w} ${px}px ${FONT}`; };
    const rr = (x, y, w, h, r) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); };
    const rarityColor = r => col({ 'Common': '--common', 'Uncommon': '--uncommon', 'Rare': '--rare', 'Ultra Rare': '--ultra-rare' }[r] || '--na');
    const s = shareStats();
    const who = prog.name.trim();

    c.fillStyle = col('--bg'); c.fillRect(0, 0, W, H);
    rr(24, 24, W - 48, H - 48, 22); c.fillStyle = col('--panel'); c.fill();
    c.lineWidth = 1.5; c.strokeStyle = col('--line'); c.stroke();

    // header
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    font(800, 32); c.fillStyle = col('--text');
    const title = 'Cobblemon Odyssey';
    c.fillText(title, 64, 82);
    const tw = c.measureText(title + ' ').width;
    font(300, 32); c.fillStyle = col('--muted'); c.fillText('Tracker', 64 + tw, 82);
    if (who) { font(700, 30); c.fillStyle = col('--accent'); c.textAlign = 'right'; c.fillText(who, W - 64, 82); c.textAlign = 'left'; }
    c.fillStyle = col('--line'); c.fillRect(64, 106, W - 128, 1.5);

    // left column: headline numbers
    font(800, 96); c.fillStyle = col('--text'); c.fillText(String(s.t.caught), 64, 214);
    font(500, 28); c.fillStyle = col('--muted'); c.fillText(`of ${s.t.total} Cobblemon caught`, 64, 254);
    font(700, 28); c.fillStyle = col('--accent');
    c.fillText(s.t.total && s.t.caught === s.t.total ? 'Every Cobblemon caught' : `${pct(s.t.caught, s.t.total)}% complete`, 64, 294);

    // rarity bars
    let y = 346;
    for (const x of s.byRarity) {
      font(500, 19); c.fillStyle = col('--muted'); c.textAlign = 'left'; c.fillText(rarityLabel(x.r), 64, y + 6);
      rr(184, y - 8, 150, 10, 5); c.fillStyle = '#0b151b'; c.fill();
      if (x.n && x.c) { rr(184, y - 8, Math.max(10, 150 * x.c / x.n), 10, 5); c.fillStyle = rarityColor(x.r); c.fill(); }
      font(500, 19); c.fillStyle = col('--muted'); c.textAlign = 'right'; c.fillText(`${x.c}/${x.n}`, 404, y + 6);
      c.textAlign = 'left';
      y += 36;
    }
    font(500, 20); c.fillStyle = col('--muted');
    c.fillText(`Areas completed: ${s.areasDone} of ${s.areaTotal}`, 64, y + 20);

    // mosaic: one square per species, filled once caught
    const cells = [...species.values()].sort((a, b) => rarityRank(a.rarity) - rarityRank(b.rarity) || a.name.localeCompare(b.name));
    const mx = 460, my = 132, mw = W - 64 - mx, mh = 262, gap = 4;
    let size = 20, cols = 1;
    for (; size > 7; size--) {
      cols = Math.max(1, Math.floor((mw + gap) / (size + gap)));
      if (Math.ceil(cells.length / cols) * (size + gap) - gap <= mh) break;
    }
    cells.forEach((sp, i) => {
      const x = mx + (i % cols) * (size + gap), yy = my + Math.floor(i / cols) * (size + gap);
      const rc = rarityColor(sp.rarity);
      rr(x, yy, size, size, Math.max(2, size * 0.25));
      if (isCaught(sp.id)) { c.fillStyle = rc; c.fill(); }
      else { c.globalAlpha = 0.16; c.fillStyle = rc; c.fill(); c.globalAlpha = 0.3; c.lineWidth = 1; c.strokeStyle = rc; c.stroke(); c.globalAlpha = 1; }
    });

    // loot balls
    const bars = [
      ['Red balls', s.fr, s.tr, col('--red')],
      ['Gold balls', s.fg, s.tg, col('--gold')],
    ];
    let ly = 446;
    for (const [label, have, total, color] of bars) {
      font(600, 22); c.fillStyle = col('--text'); c.textAlign = 'left'; c.fillText(label, mx, ly);
      c.textAlign = 'right'; c.fillText(`${have} of ${total}`, W - 64, ly); c.textAlign = 'left';
      rr(mx, ly + 12, mw, 12, 6); c.fillStyle = '#0b151b'; c.fill();
      if (total && have) { rr(mx, ly + 12, Math.max(12, mw * have / total), 12, 6); c.fillStyle = color; c.fill(); }
      ly += 58;
    }
    font(500, 20); c.fillStyle = col('--muted');
    c.fillText(`Loot areas finished: ${s.lootDone} of ${s.lootTotal}`, mx, ly + 8);
    font(700, 20); c.fillStyle = col('--accent'); c.textAlign = 'right';
    c.fillText(`${pct(s.fr + s.fg, s.tr + s.tg)}% complete`, W - 64, ly + 8); c.textAlign = 'left';

    // footer
    const url = siteUrl().replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (url) { font(400, 18); c.fillStyle = col('--muted'); c.fillText(url, 64, H - 48); }
  }

  async function renderShare() {
    try {
      await Promise.all([document.fonts.load('800 40px "Bricolage Grotesque"'), document.fonts.load('400 20px "Bricolage Grotesque"')]);
    } catch (e) { /* fall back to system font */ }
    drawShare($('#share-canvas'));
  }

  const canvasBlob = () => new Promise(res => $('#share-canvas').toBlob(res, 'image/png'));

  function bindShare() {
    const dlg = $('#share');
    const say = (msg, bad) => { const el = $('#s-status'); el.textContent = msg; el.classList.toggle('bad', !!bad); };
    const FILE = 'cobblemon-odyssey-progress.png';

    $('#open-share').addEventListener('click', async () => {
      say('');
      $('#share-name').value = prog.name;
      dlg.showModal();
      await renderShare();
      try {
        const probe = new File([new Blob(['x'], { type: 'image/png' })], FILE, { type: 'image/png' });
        $('#s-share').hidden = !(navigator.canShare && navigator.canShare({ files: [probe] }));
      } catch (e) { $('#s-share').hidden = true; }
    });
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

    $('#share-name').addEventListener('input', e => {
      prog.name = e.target.value.slice(0, 24);
      save();
      renderShare();
    });

    $('#s-download').addEventListener('click', async () => {
      const blob = await canvasBlob();
      if (!blob) return say('Could not make the image in this browser. Use Copy as text instead.', true);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = FILE;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      say('Image downloaded.');
    });

    $('#s-copy-image').addEventListener('click', async () => {
      try {
        const blob = await canvasBlob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        say('Image copied. Paste it into your chat.');
      } catch (e) { say('This browser would not copy the image. Use Download image instead.', true); }
    });

    $('#s-copy-text').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(shareText()); say('Text copied. Paste it into your chat.'); }
      catch (e) { say('This browser would not copy the text.', true); }
    });

    $('#s-share').addEventListener('click', async () => {
      try {
        const blob = await canvasBlob();
        await navigator.share({ files: [new File([blob], FILE, { type: 'image/png' })], text: shareText() });
      } catch (e) { if (e && e.name !== 'AbortError') say('Sharing did not work. Use Download image instead.', true); }
    });
  }

  // ---------- backup dialog ----------
  function snapshot() {
    return JSON.stringify({ app: 'cobblemon-odyssey-tracker', v: 1, caught: [...prog.caught].sort(), loot: prog.loot, name: prog.name }, null, 2);
  }

  function say(msg, bad) {
    const el = $('#b-status');
    el.textContent = msg;
    el.classList.toggle('bad', !!bad);
  }

  function restoreFrom(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { return say('That is not a valid backup. Paste the full text or choose the file again.', true); }
    if (!obj || !Array.isArray(obj.caught)) return say('That text is not a tracker backup.', true);
    adopt(obj);
    save();
    renderAll();
    const t = totals();
    say(`Restored. ${t.caught} of ${t.total} Cobblemon marked as caught.`);
  }

  function importSheet(text) {
    const renames = {};
    for (const [from, to] of Object.entries(UPDATES.renames || {})) renames[slug(from)] = slug(to);
    let newly = 0, lootAreas = 0;
    const unknown = [], seen = {};
    for (const line of text.split(/\r?\n/)) {
      const cols = line.split('\t').map(c => c.trim());
      if (cols.length < 2) continue;
      if (/^(true|false)$/i.test(cols[0])) {
        if (!/^true$/i.test(cols[0])) continue;
        let id = slug(cols[1]);
        id = renames[id] || sheetAlias.get(id) || id;
        if (!species.has(id)) { if (cols[1]) unknown.push(cols[1]); continue; }
        if (!prog.caught.has(id)) { prog.caught.add(id); newly++; }
      } else if (cols.length >= 3 && /^\d+$/.test(cols[1]) && /^\d+$/.test(cols[2])) {
        let id = slug(cols[0]);
        seen[id] = (seen[id] || 0) + 1;
        if (seen[id] > 1) id += '-' + seen[id];
        const l = loot.find(x => x.id === id || (x.sheetName && slug(x.sheetName) === id));
        if (!l) { unknown.push(cols[0]); continue; }
        id = l.id;
        prog.loot[id] = { red: Math.min(l.red, +cols[1]), gold: Math.min(l.gold, +cols[2]) };
        lootAreas++;
      }
    }
    if (!newly && !lootAreas && !unknown.length) return say('Nothing to import. Copy the columns from the sheet, including the TRUE and FALSE cells, and paste again.', true);
    save();
    renderAll();
    const bits = [];
    if (newly) bits.push(`${newly} Cobblemon marked as caught`);
    if (lootAreas) bits.push(`loot balls set for ${lootAreas} areas`);
    let msg = bits.length ? 'Imported: ' + bits.join(', ') + '.' : 'No new Cobblemon to mark.';
    if (unknown.length) msg += ` Not found here: ${[...new Set(unknown)].slice(0, 8).join(', ')}${unknown.length > 8 ? ', and more' : ''}.`;
    say(msg, !bits.length);
  }

  function bindBackup() {
    const dlg = $('#backup');
    $('#open-backup').addEventListener('click', () => { say(''); dlg.showModal(); });
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

    $('#b-download').addEventListener('click', () => {
      const blob = new Blob([snapshot()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'cobblemon-odyssey-progress.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      say('Backup file downloaded.');
    });
    $('#b-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(snapshot()); say('Backup copied. Paste it somewhere safe.'); }
      catch (e) { $('#b-text').value = snapshot(); $('#b-text').select(); say('Could not copy automatically. The text is selected below: copy it yourself.', true); }
    });
    $('#b-file').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (f) restoreFrom(await f.text());
      e.target.value = '';
    });
    $('#b-restore').addEventListener('click', () => {
      const t = $('#b-text').value.trim();
      if (!t) return say('Paste your backup text first.', true);
      restoreFrom(t);
    });
    $('#b-import').addEventListener('click', () => {
      const t = $('#b-sheet').value;
      if (!t.trim()) return say('Paste the copied sheet data first.', true);
      importSheet(t);
    });

    let armed = null;
    $('#b-reset').addEventListener('click', e => {
      const btn = e.currentTarget;
      if (!armed) {
        btn.textContent = 'Click again to confirm';
        armed = setTimeout(() => { armed = null; btn.textContent = 'Reset all progress'; }, 4000);
        return;
      }
      clearTimeout(armed); armed = null;
      btn.textContent = 'Reset all progress';
      prog.caught = new Set(); prog.loot = {};
      save(); renderAll();
      say('All progress cleared.');
    });
  }

  // ---------- start ----------
  function buildChips() {
    $('#chips-rarity').innerHTML = rarities.map(r => `<button type="button" class="chip ${rarityClass(r)}" data-v="${esc(r)}" aria-pressed="false"><i></i>${esc(rarityLabel(r))}</button>`).join('');
    const present = TYPES.filter(t => spawns.some(s => s.type === t));
    $('#chips-type').innerHTML = present.map(t => `<button type="button" class="chip plain" data-v="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('');
  }

  load();
  $('#storage-notice').hidden = canSave;
  buildChips();
  renderNews();
  bind();
  showTab();
})();