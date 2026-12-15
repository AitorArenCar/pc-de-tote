// bag.module.js - Mochila con bolsillos por iconos, detalle de objeto y customs editables.
// Depende de: items.api.js (ItemsAPI)

(() => {
  /** @typedef {{ id:string, nameEs:string, qty:number, sprite?:string|null, effectText?:string|null, desc?:null, pocket?:string, custom?:boolean, displayName?:string, machineMove?:string, machineMoveEs?:string, machineMoveType?:string, searchText?:string }} ItemPack */

  const BAG_STORAGE_KEY = 'pcdetote_bag_v1';
  const BAG_ACTIVE_POCKET_KEY = 'pcdetote_bag_active_pocket_v1';
  const ITEM_SPRITE_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/';
  const CUSTOM_DEFAULT_ICON = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2230%22 height=%2230%22 viewBox=%220 0 30 30%22%3E%3Crect width=%2230%22 height=%2230%22 rx=%226%22 fill=%22%231a2448%22/%3E%3Cpath d=%22M11 10a4 4 0 1 1 6.6 3c-1.4 1.1-2.1 1.7-2.1 3.5%22 fill=%22none%22 stroke=%22%23e6eefb%22 stroke-width=%222.4%22 stroke-linecap=%22round%22/%3E%3Ccircle cx=%2215%22 cy=%2222%22 r=%221.5%22 fill=%22%23e6eefb%22/%3E%3C/svg%3E';

  const POCKET_META = {
    pokeballs: { title: 'Poké Balls', icon: `${ITEM_SPRITE_BASE}poke-ball.png` },
    medicine:  { title: 'Medicina',   icon: `${ITEM_SPRITE_BASE}potion.png` },
    berries:   { title: 'Bayas',      icon: `${ITEM_SPRITE_BASE}nanab-berry.png` },
    battle:    { title: 'Objetos',    icon: `${ITEM_SPRITE_BASE}x-attack.png` },
    machines:  { title: 'MT/MO',      icon: `${ITEM_SPRITE_BASE}tm-normal.png` },
    key:       { title: 'Clave',      icon: `${ITEM_SPRITE_BASE}town-map.png` },
  };
  const POCKET_KEYS = Object.keys(POCKET_META);

  function bagStorageKey() {
    return window.getScopedStorageKey ? window.getScopedStorageKey(BAG_STORAGE_KEY) : BAG_STORAGE_KEY;
  }

  function createEmptyBag() {
    return {
      wallet: [],
      pockets: {
        pokeballs: {},
        medicine: {},
        berries: {},
        battle: {},
        machines: {},
        key: {},
      }
    };
  }

  const $ = sel => document.querySelector(sel);
  const norm = s => (s || '').toLowerCase();
  const slugify = s => norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const clampQty = qty => Math.max(0, Math.min(999, Number(qty || 0)));
  const isKnownPocket = pocket => POCKET_KEYS.includes(pocket);
  const isCustomItem = item => !!item?.custom || String(item?.id || '').startsWith('custom-');

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function attr(value) {
    return escapeHtml(value).replace(/`/g, '&#96;');
  }

  function normalizePocket(pocket, item = null) {
    const p = String(pocket || '').toLowerCase();
    if (isKnownPocket(p)) return p;
    if (p === 'custom') return 'key';
    if (p === 'machine' || p === 'machines' || p.includes('tm') || p.includes('hm')) return 'machines';
    if (p === 'misc' || p === 'items') return 'battle';
    if (isCustomItem(item)) return 'key';
    return 'battle';
  }

  function createCleanPack(id, it, pocket) {
    const cleanId = String(it?.id ?? id);
    const custom = isCustomItem({ ...it, id: cleanId });
    const nameEs = String(it?.nameEs ?? it?.displayName ?? cleanId);
    const machineMoveEs = it?.machineMoveEs ? String(it.machineMoveEs) : '';
    const machineMove = it?.machineMove ? String(it.machineMove) : '';
    const machineMoveType = it?.machineMoveType ? String(it.machineMoveType) : '';
    const displayName = it?.displayName ? String(it.displayName) : formatMachineLabel({ nameEs, machineMoveEs });

    return {
      id: cleanId,
      nameEs,
      qty: clampQty(it?.qty),
      sprite: it?.sprite ?? (custom ? CUSTOM_DEFAULT_ICON : null),
      effectText: it?.effectText ?? null,
      descriptionEdited: !!it?.descriptionEdited,
      desc: null,
      pocket,
      custom,
      displayName,
      machineMove,
      machineMoveEs,
      machineMoveType,
      searchText: it?.searchText ? String(it.searchText) : '',
    };
  }

  function sanitizeLoadedBag(raw) {
    const fresh = createEmptyBag();
    try {
      const b = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!b || typeof b !== 'object' || !b.pockets) return fresh;
      if (Array.isArray(b.wallet)) {
        let balance = 0;
        for (const entry of b.wallet) {
          if (!Number.isSafeInteger(entry?.amount) || !entry.amount ||
              !Number.isSafeInteger(balance + entry.amount) ||
              !Number.isFinite(entry.date) || !Number.isFinite(new Date(entry.date).getTime())) continue;
          balance += entry.amount;
          fresh.wallet.push({ amount: entry.amount, date: entry.date, name: String(entry.name || '').slice(0, 80) });
        }
      }

      for (const [sourcePocket, dict] of Object.entries(b.pockets || {})) {
        if (!dict || typeof dict !== 'object') continue;
        for (const [id, it] of Object.entries(dict)) {
          if (!it || typeof it !== 'object') continue;
          const pocket = normalizePocket(sourcePocket === 'custom' ? it.pocket : sourcePocket, it);
          const pack = createCleanPack(id, it, pocket);
          if (pack.qty <= 0) continue;
          fresh.pockets[pocket][pack.id] = pack;
        }
      }
      return fresh;
    } catch (_e) {
      return fresh;
    }
  }

  function loadBagFromStorage() {
    try {
      const raw = localStorage.getItem(bagStorageKey());
      if (!raw) return createEmptyBag();
      return sanitizeLoadedBag(raw);
    } catch (_e) {
      return createEmptyBag();
    }
  }

  function saveBagToStorage(state) {
    try {
      localStorage.setItem(bagStorageKey(), JSON.stringify(state));
      window.dispatchEvent(new CustomEvent('bag:saved'));
      return true;
    } catch (_e) { return false; }
  }

  /** @type {{ pockets: Record<string, Record<string, ItemPack>>, wallet: Array<{amount:number, name:string, date:number}> }} */
  let bag = loadBagFromStorage();
  let activePocket = (() => {
    try {
      const saved = localStorage.getItem(BAG_ACTIVE_POCKET_KEY);
      return isKnownPocket(saved) ? saved : 'pokeballs';
    } catch {
      return 'pokeballs';
    }
  })();
  let viewMode = 'list';
  let detailId = null;
  const pocketScroll = new Map();
  const refreshingMachinePacks = new Set();
  let _onChange = null;

  function getState() { return bag; }

  const notify = () => {
    if (!saveBagToStorage(getState())) return false;
    try {
      _onChange && _onChange(getState());
    } catch (_e) {}
    return true;
  };

  function rememberPocket() {
    try { localStorage.setItem(BAG_ACTIVE_POCKET_KEY, activePocket); } catch {}
  }

  function formatMachineLabel(item) {
    const base = item?.nameEs || item?.displayName || item?.id || '';
    const move = item?.machineMoveEs || item?.machineMove || '';
    if (!move) return base;
    if (norm(base).includes(norm(move))) return base;
    return `${base} - ${move}`;
  }

  function displayName(pack) {
    if (!pack) return '';
    return pack.displayName || formatMachineLabel(pack) || pack.nameEs || pack.id;
  }

  function searchText(pack) {
    return [
      pack.id,
      pack.nameEs,
      pack.displayName,
      pack.machineMove,
      pack.machineMoveEs,
      pack.machineMoveType,
      pack.effectText,
      pack.searchText,
      pack.pocket,
    ].filter(Boolean).join(' ').toLowerCase();
  }

  function iconForPack(pack) {
    if (pack?.sprite) return pack.sprite;
    if (isCustomItem(pack)) return CUSTOM_DEFAULT_ICON;
    return POCKET_META[pack?.pocket]?.icon || POCKET_META.battle.icon;
  }

  function mapPocketFromApi(p = '') {
    const c = (p || '').toLowerCase();
    if (c.includes('pokeball')) return 'pokeballs';
    if (c.includes('medicine')) return 'medicine';
    if (c.includes('berry') || c.includes('berries')) return 'berries';
    if (c.includes('key')) return 'key';
    if (c.includes('battle')) return 'battle';
    if (c.includes('machine') || c.includes('tm') || c.includes('hm')) return 'machines';
    return '';
  }

  function pocketFromCategory(cat = '') {
    const c = norm(cat);
    if (c.includes('machine') || c.includes('tm') || c.includes('hm')) return 'machines';
    if (c.includes('ball')) return 'pokeballs';
    if (c.includes('medicine') || c.includes('healing')) return 'medicine';
    if (c.includes('berry')) return 'berries';
    if (c.includes('key')) return 'key';
    if (c.includes('vitamin') || c.includes('held') || c.includes('battle')) return 'battle';
    return 'battle';
  }

  function findItemLocation(id) {
    for (const [pocket, dict] of Object.entries(bag.pockets)) {
      if (dict?.[id]) return { pocket, pack: dict[id] };
    }
    return null;
  }

  function addItemPack(pocket, item){
    const targetPocket = normalizePocket(pocket, item);
    const bucket = bag.pockets[targetPocket] || (bag.pockets[targetPocket] = {});
    const prev = bucket[item.id] || {
      id: item.id,
      nameEs: item.nameEs,
      qty: 0,
      sprite: item.sprite ?? null,
      effectText: item.effectText ?? null,
      descriptionEdited: !!item.descriptionEdited,
      desc: null,
      pocket: targetPocket,
      custom: !!item.custom,
    };

    bucket[item.id] = {
      ...prev,
      nameEs: item.nameEs || prev.nameEs || item.id,
      qty: Math.min(999, Number(prev.qty || 0) + Number(item.qty || 1)),
      sprite: item.sprite ?? prev.sprite ?? (isCustomItem(item) ? CUSTOM_DEFAULT_ICON : null),
      effectText: prev.descriptionEdited ? prev.effectText : (item.effectText ?? prev.effectText ?? null),
      descriptionEdited: !!item.descriptionEdited || !!prev.descriptionEdited,
      desc: null,
      pocket: targetPocket,
      custom: !!item.custom || !!prev.custom || String(item.id || '').startsWith('custom-'),
      machineMove: item.machineMove ?? prev.machineMove ?? '',
      machineMoveEs: item.machineMoveEs ?? prev.machineMoveEs ?? '',
      machineMoveType: item.machineMoveType ?? prev.machineMoveType ?? '',
      displayName: item.displayName || formatMachineLabel(item) || prev.displayName || prev.nameEs,
      searchText: item.searchText ?? prev.searchText ?? '',
    };
    notify();
  }

  async function addByIdPokeApi(id, qty){
    const owner = bagStorageKey();
    const full = await window.ItemsAPI.getItemFull(id);
    if (owner !== bagStorageKey()) return false;
    const pocketReal = mapPocketFromApi(full.pocket);
    const pocket = pocketReal || pocketFromCategory(full.category);
    const nameEs = full.nameEs || full.name;
    const display = full.displayName || formatMachineLabel({ nameEs, machineMoveEs: full.machineMoveEs, machineMove: full.machineMove });

    addItemPack(pocket, {
      id: String(full.id),
      nameEs,
      qty,
      sprite: full.sprite,
      effectText: pocket === 'machines' ? (full.effectText ?? '') : (full.effectText || null),
      pocket,
      custom: false,
      machineMove: full.machineMove || '',
      machineMoveEs: full.machineMoveEs || '',
      machineMoveType: full.machineMoveType || '',
      displayName: display,
      searchText: full.searchText || '',
    });
    return true;
  }

  function mergeMachineFullIntoPack(id, full) {
    const loc = findItemLocation(String(id));
    if (!loc || loc.pocket !== 'machines' || !full) return false;

    const pack = loc.pack;
    const next = {
      nameEs: full.nameEs || full.name || pack.nameEs,
      sprite: full.sprite ?? pack.sprite,
      effectText: pack.descriptionEdited ? pack.effectText : (full.effectText ?? ''),
      machineMove: full.machineMove || pack.machineMove || '',
      machineMoveEs: full.machineMoveEs || pack.machineMoveEs || '',
      machineMoveType: full.machineMoveType || pack.machineMoveType || '',
      displayName: full.displayName || formatMachineLabel(full) || pack.displayName,
      searchText: full.searchText || pack.searchText || '',
    };

    let changed = false;
    for (const [key, value] of Object.entries(next)) {
      if (pack[key] !== value) {
        pack[key] = value;
        changed = true;
      }
    }
    if (changed) notify();
    return changed;
  }

  function refreshMachinePack(id) {
    const key = String(id || '');
    if (!key || refreshingMachinePacks.has(key) || !window.ItemsAPI?.getItemFull) return;
    const loc = findItemLocation(key);
    if (!loc || loc.pocket !== 'machines') return;

    refreshingMachinePacks.add(key);
    window.ItemsAPI.getItemFull(key).then(full => {
      const changed = mergeMachineFullIntoPack(key, full);
      if (changed && detailId === key && !$('#bagContent .bag-detail-edit')?.open) render();
    }).catch(() => {}).finally(() => {
      refreshingMachinePacks.delete(key);
    });
  }

  function uniqueCustomId(name) {
    const base = slugify(name) || String(Date.now());
    let id = `custom-${base}`;
    let i = 2;
    while (findItemLocation(id)) {
      id = `custom-${base}-${i}`;
      i += 1;
    }
    return id;
  }

  function addCustom(name, desc = '', qty = 1, pocket = 'key', sprite = CUSTOM_DEFAULT_ICON) {
    const cleanName = (name || 'Custom').trim();
    addItemPack(normalizePocket(pocket), {
      id: uniqueCustomId(cleanName),
      nameEs: cleanName,
      qty,
      sprite: sprite || CUSTOM_DEFAULT_ICON,
      effectText: (desc || '').trim(),
      pocket: normalizePocket(pocket),
      custom: true,
      displayName: cleanName,
    });
  }

  function updateCustom(id, { name, desc, pocket, sprite }) {
    const loc = findItemLocation(id);
    if (!loc || !isCustomItem(loc.pack)) return false;

    const targetPocket = normalizePocket(pocket || loc.pocket, loc.pack);
    const updated = {
      ...loc.pack,
      nameEs: (name || loc.pack.nameEs || id).trim(),
      displayName: (name || loc.pack.nameEs || id).trim(),
      effectText: (desc || '').trim(),
      sprite: sprite || CUSTOM_DEFAULT_ICON,
      pocket: targetPocket,
      custom: true,
    };

    delete bag.pockets[loc.pocket][id];
    bag.pockets[targetPocket][id] = updated;
    notify();
    return true;
  }

  function inc(pocket, id) {
    const loc = findItemLocation(id);
    if (!loc) return;
    loc.pack.qty = Math.min(999, Number(loc.pack.qty || 0) + 1);
    notify();
  }

  function dec(pocket, id) {
    const loc = findItemLocation(id);
    if (!loc) return;
    loc.pack.qty = Math.max(0, Number(loc.pack.qty || 0) - 1);
    if (loc.pack.qty === 0) delete bag.pockets[loc.pocket][id];
    notify();
  }

  function equipReserve(id) {
    for (const [pocket, dict] of Object.entries(bag.pockets)) {
      if (dict[id]?.qty > 0) {
        const pack = dict[id];
        const out = {
          id,
          nameEs: displayName(pack) || pack.nameEs || id,
          pocket,
          effectText: pack.effectText ?? null,
          descriptionEdited: !!pack.descriptionEdited,
          sprite: pack.sprite ?? null,
          custom: !!pack.custom,
          machineMove: pack.machineMove || '',
          machineMoveEs: pack.machineMoveEs || '',
          machineMoveType: pack.machineMoveType || '',
        };
        dict[id].qty -= 1;
        if (dict[id].qty === 0) delete dict[id];
        notify();
        return out;
      }
    }
    return null;
  }

  function equipRelease(item) {
    if (!item) return;
    const pocket = normalizePocket(item.pocket || (String(item.id || '').startsWith('custom-') ? 'key' : 'battle'), item);
    const nameEs = item.nameEs || item.displayName || item.id;
    addItemPack(pocket, {
      id: item.id,
      nameEs,
      qty: 1,
      sprite: item.sprite ?? null,
      effectText: item.effectText ?? null,
      descriptionEdited: !!item.descriptionEdited,
      pocket,
      custom: !!item.custom || String(item.id || '').startsWith('custom-'),
      machineMove: item.machineMove || '',
      machineMoveEs: item.machineMoveEs || '',
      machineMoveType: item.machineMoveType || '',
      displayName: item.displayName || formatMachineLabel(item) || nameEs,
    });
  }

  function listEquipables() {
    /** @type {ItemPack[]} */
    const all = [];
    for (const [pocket, dict] of Object.entries(bag.pockets)) {
      for (const it of Object.values(dict || {})) {
        if ((it?.qty || 0) > 0) all.push({ ...it, pocket });
      }
    }
    return all.sort((a,b) => displayName(a).localeCompare(displayName(b), 'es'));
  }

  function getItemById(id) {
    const loc = findItemLocation(id);
    return loc ? { ...loc.pack, pocket: loc.pocket } : null;
  }

  function setupBagAutocomplete(inp, list, { maxResults = 10, minLength = 0, onSelect } = {}) {
    if (!inp || !list) return;
    const closeList = () => { list.hidden = true; list.innerHTML = ''; };
    const render = (query = '') => {
      const q = norm(query);
      const items = listEquipables().filter(it => !q || searchText(it).includes(q)).slice(0, maxResults);
      if (!items.length) { closeList(); return; }
      list.innerHTML = items.map(it => `
        <button class="combo-item" data-id="${attr(it.id)}" title="${attr((it.effectText||'').replace(/\s+/g,' ').trim())}">
          <span class="label">${escapeHtml(displayName(it))}</span>
          <span class="muted">(${escapeHtml(POCKET_META[it.pocket]?.title || it.pocket)} · x${Number(it.qty || 0)})</span>
        </button>
      `).join('');
      list.hidden = false;
      list.querySelectorAll('.combo-item').forEach(btn => {
        btn.onclick = () => {
          const id = btn.dataset.id;
          const chosen = getItemById(id);
          inp.value = chosen ? displayName(chosen) : '';
          inp.dataset.selectedId = id || '';
          list.hidden = true;
          list.innerHTML = '';
          onSelect && onSelect(chosen || null);
        };
      });
    };
    inp.addEventListener('input', () => {
      const val = inp.value || '';
      if (val.length < minLength) { closeList(); return; }
      render(val);
    });
    inp.addEventListener('focus', () => {
      if ((inp.value || '').length >= minLength) render(inp.value);
    });
    document.addEventListener('click', (e) => {
      if (!list.contains(e.target) && e.target !== inp) closeList();
    });
  }

  function equipDiff(prevItem, nextItemId) {
    const prevId = prevItem?.id || null;
    const nextId = nextItemId || null;

    if (prevId && nextId && prevId === nextId) {
      return prevItem;
    }

    if (prevItem) equipRelease(prevItem);

    if (nextId) {
      const reserved = equipReserve(nextId);
      if (reserved) {
        const meta = getItemById(nextId) || reserved;
        return {
          id: nextId,
          nameEs: displayName(meta) || reserved.nameEs,
          pocket: meta.pocket || reserved.pocket,
          effectText: meta.effectText || reserved.effectText || null,
          descriptionEdited: !!meta.descriptionEdited || !!reserved.descriptionEdited,
          sprite: meta.sprite || reserved.sprite || null,
          custom: !!meta.custom || !!reserved.custom,
          machineMove: meta.machineMove || reserved.machineMove || '',
          machineMoveEs: meta.machineMoveEs || reserved.machineMoveEs || '',
          machineMoveType: meta.machineMoveType || reserved.machineMoveType || '',
        };
      }
    }
    return null;
  }

  const $title = () => document.querySelector('#bagTitle');
  const $content = () => document.querySelector('#bagContent');
  const $tabs = () => document.querySelector('#bagTabs');
  const $scroll = () => $('#bagScroll');
  const $actions = () => $('#bagActions');
  const $addOptions = () => $('#bagAddOptions');

  function showPocket(pocket = activePocket, focusId = null) {
    activePocket = pocket;
    viewMode = 'list';
    detailId = null;
    rememberPocket();
    render();
    if (focusId) {
      const item = [...$content().querySelectorAll('.bag-item')].find(row => row.dataset.id === focusId);
      (item || $tabs()?.querySelector('.active'))?.focus({ preventScroll: true });
    }
  }

  function count(dict) {
    return Object.values(dict || {}).reduce((n, it) => n + Number(it?.qty || 0), 0);
  }

  function currentTitle() {
    if (viewMode === 'wallet') return 'Mochila · Monedero';
    if (viewMode === 'add') return 'Mochila · Añadir objeto';
    if (viewMode === 'custom-create') return 'Mochila · Crear custom';
    return `Mochila · ${POCKET_META[activePocket].title}`;
  }

  function renderTitle() {
    const title = $title();
    if (title) title.textContent = currentTitle();
  }

  function renderTabs() {
    const tabs = $tabs();
    if (!tabs) return;
    tabs.innerHTML = POCKET_KEYS.map(key => {
      const meta = POCKET_META[key];
      const n = count(bag.pockets[key] || {});
      const isActive = viewMode !== 'wallet' && key === activePocket;
      return `<button type="button" class="bag-tab ${isActive ? 'active' : ''}" data-pocket="${key}" aria-current="${isActive}" title="${attr(meta.title)}" aria-label="${attr(`${meta.title}, ${n} objetos`)}">
        <img src="${attr(meta.icon)}" alt="" />
        <span class="count">${n}</span>
      </button>`;
    }).join('');

    tabs.querySelectorAll('.bag-tab').forEach(btn => {
      btn.onclick = () => {
        showPocket(btn.dataset.pocket);
        $tabs()?.querySelector('.active')?.focus({ preventScroll: true });
      };
    });
  }

  function pocketOptions(selectedPocket = 'key') {
    return POCKET_KEYS.map(key => `<option value="${key}" ${key === selectedPocket ? 'selected' : ''}>${escapeHtml(POCKET_META[key].title)}</option>`).join('');
  }

  function itemRow(pocket, pack) {
    return `
      <button class="bag-item" data-pocket="${attr(pocket)}" data-id="${attr(pack.id)}" type="button">
        <span class="bag-item-icon"><img loading="lazy" src="${attr(iconForPack(pack))}" alt="" /></span>
        <span class="bag-item-name">${escapeHtml(displayName(pack))}</span>
        <span class="bag-item-qty">x${Number(pack.qty || 0)}</span>
      </button>
    `;
  }

  function renderListView() {
    const dict = bag.pockets[activePocket] || {};
    const items = Object.values(dict).sort((a, b) => displayName(a).localeCompare(displayName(b), 'es'));
    if (!items.length) {
      return `<div class="bag-empty">No hay objetos en ${escapeHtml(POCKET_META[activePocket]?.title || 'este bolsillo')}.</div>`;
    }
    return `<section id="pocket-${attr(activePocket)}" class="bag-list" data-pocket="${attr(activePocket)}">
      ${items.map(p => itemRow(activePocket, p)).join('')}
    </section>`;
  }

  function renderStepper(pack) {
    return `
      <div class="bag-detail-stepper" data-id="${attr(pack.id)}">
        <button class="bag-detail-dec" type="button" aria-label="Quitar uno">-</button>
        <strong aria-live="polite" aria-label="Cantidad">${Number(pack.qty || 0)}</strong>
        <button class="bag-detail-inc" type="button" aria-label="Añadir uno">+</button>
      </div>
    `;
  }

  function iconPickerHtml({ inputId, listId, previewId, selectedSprite = CUSTOM_DEFAULT_ICON }) {
    return `
      <div class="bag-icon-picker">
        <label for="${attr(inputId)}">Icono</label>
        <div class="bag-icon-picker-row">
          <span class="bag-icon-preview"><img id="${attr(previewId)}" src="${attr(selectedSprite || CUSTOM_DEFAULT_ICON)}" alt="" /></span>
          <div class="combo">
            <input id="${attr(inputId)}" type="text" placeholder="Buscar objeto para usar su icono" autocomplete="off" data-icon-sprite="${attr(selectedSprite || CUSTOM_DEFAULT_ICON)}" />
            <div id="${attr(listId)}" class="combo-list" hidden></div>
          </div>
          <button class="btn bag-icon-reset" type="button" data-input="${attr(inputId)}" data-preview="${attr(previewId)}">?</button>
        </div>
      </div>
    `;
  }

  function renderDetailView({ pack, pocket }) {
    const pocketTitle = POCKET_META[pocket].title;
    const effect = (pack.effectText || '').trim();
    const isCustom = isCustomItem(pack);
    const editor = isCustom ? `
      <label for="customEditName">Nombre</label>
      <input id="customEditName" type="text" value="${attr(pack.nameEs)}" />
      <label for="customEditDesc">Descripción</label>
      <textarea id="customEditDesc" rows="4">${escapeHtml(effect)}</textarea>
      <label for="customEditPocket">Bolsillo</label>
      <select id="customEditPocket">${pocketOptions(pocket)}</select>
      ${iconPickerHtml({ inputId: 'customEditIcon', listId: 'customEditIconList', previewId: 'customEditIconPreview', selectedSprite: pack.sprite || CUSTOM_DEFAULT_ICON })}
      <button id="customSaveBtn" class="btn btn-primary" type="button">Guardar cambios</button>
    ` : `
      <label for="itemEditDesc">Descripción</label>
      <textarea id="itemEditDesc" rows="4">${escapeHtml(effect)}</textarea>
      <button id="itemSaveDesc" class="btn btn-primary" type="button">Guardar descripción</button>
    `;

    return `
      <section class="bag-detail">
        <button class="bag-back btn" type="button">&larr; ${escapeHtml(POCKET_META[activePocket].title)}</button>
        <div class="bag-detail-head">
          <img src="${attr(iconForPack(pack))}" alt="" />
          <div>
            <h3>${escapeHtml(displayName(pack))}</h3>
            <p>${escapeHtml(pocketTitle)}</p>
          </div>
          ${renderStepper(pack)}
        </div>
        <div class="bag-detail-text">${RichText.render(effect) || '<span class="muted">Sin descripción.</span>'}</div>
        <details class="bag-detail-edit">
          <summary class="btn">${isCustom ? 'Editar objeto' : 'Editar descripción'}</summary>
          <div class="bag-custom-editor">${editor}</div>
        </details>
      </section>
    `;
  }

  function renderAddView() {
    return `
      <section class="bag-add-view">
        <button class="bag-back btn" type="button">&larr; Volver</button>
        <div class="field">
          <label for="itemSearchInput">Buscar objeto</label>
          <div class="combo bag-add-combo">
            <input id="itemSearchInput" type="text" placeholder="Poké Ball, MT24, Ronquido..." autocomplete="off" />
            <div id="itemSearchList" class="combo-list" hidden></div>
          </div>
        </div>
        <div class="bag-add-row">
          <label for="itemQtyInput">Cantidad</label>
          <input id="itemQtyInput" type="number" min="1" max="999" value="1" />
          <button id="addToBagBtn" class="btn btn-primary" type="button">Añadir</button>
        </div>
        <div id="bagAddStatus" class="muted" role="status"></div>
      </section>
    `;
  }

  function renderCreateCustomView() {
    return `
      <section class="bag-add-view bag-custom-editor">
        <button class="bag-back btn" type="button">&larr; Volver</button>
        <label for="customCreateName">Nombre</label>
        <input id="customCreateName" type="text" placeholder="Piedra misteriosa" />
        <label for="customCreateDesc">Descripción</label>
        <textarea id="customCreateDesc" rows="4" placeholder="¿Para qué sirve?"></textarea>
        <label for="customCreatePocket">Bolsillo</label>
        <select id="customCreatePocket">${pocketOptions('key')}</select>
        ${iconPickerHtml({ inputId: 'customCreateIcon', listId: 'customCreateIconList', previewId: 'customCreateIconPreview', selectedSprite: CUSTOM_DEFAULT_ICON })}
        <label for="customCreateQty">Cantidad</label>
        <input id="customCreateQty" type="number" min="1" max="999" value="1" />
        <button id="customCreateBtn" class="btn btn-primary" type="button">Crear objeto</button>
        <div id="customError" class="muted"></div>
      </section>
    `;
  }

  function wireListHandlers() {
    document.querySelectorAll('#bagContent .bag-item').forEach(row => {
      row.onclick = () => {
        detailId = row.dataset.id;
        viewMode = 'detail';
        render();
        $('#bagContent .bag-back')?.focus({ preventScroll: true });
      };
    });
  }

  function wireDetailHandlers() {
    const itemDesc = document.querySelector('#itemEditDesc');
    RichText.attach(itemDesc);
    const saveDesc = document.querySelector('#itemSaveDesc');
    if (saveDesc) saveDesc.onclick = () => {
      const loc = findItemLocation(detailId);
      if (!loc) return;
      loc.pack.effectText = itemDesc.value;
      loc.pack.descriptionEdited = true;
      notify();
      render();
      $('#bagContent .bag-detail-edit summary')?.focus({ preventScroll: true });
    };
    RichText.attach(document.querySelector('#customEditDesc'));
    refreshMachinePack(detailId);

    const back = document.querySelector('#bagContent .bag-back');
    if (back) back.onclick = () => showPocket(activePocket, detailId);

    const stepper = document.querySelector('#bagContent .bag-detail-stepper');
    if (stepper) {
      const id = stepper.dataset.id;
      const updateQuantity = () => {
        const loc = findItemLocation(id);
        if (!loc) {
          showPocket(activePocket, id);
          return;
        }
        stepper.querySelector('strong').textContent = loc.pack.qty;
        renderTabs();
      };
      stepper.querySelector('.bag-detail-inc')?.addEventListener('click', () => {
        inc(activePocket, id);
        updateQuantity();
      });
      stepper.querySelector('.bag-detail-dec')?.addEventListener('click', () => {
        dec(activePocket, id);
        updateQuantity();
      });
    }

    const save = document.querySelector('#customSaveBtn');
    if (save) {
      wireCustomIconPicker('customEditIcon', 'customEditIconList', 'customEditIconPreview');
      save.onclick = () => {
        const name = (document.querySelector('#customEditName')?.value || '').trim();
        const desc = (document.querySelector('#customEditDesc')?.value || '').trim();
        const pocket = document.querySelector('#customEditPocket')?.value || 'key';
        const sprite = document.querySelector('#customEditIcon')?.dataset.iconSprite || CUSTOM_DEFAULT_ICON;
        if (!name) return;
        updateCustom(detailId, { name, desc, pocket, sprite });
        render();
        $('#bagContent .bag-detail-edit summary')?.focus({ preventScroll: true });
      };
    }
  }

  function wireCustomIconPicker(inputId, listId, previewId) {
    const input = document.querySelector(`#${inputId}`);
    const list = document.querySelector(`#${listId}`);
    const preview = document.querySelector(`#${previewId}`);
    if (!input || !list || !preview || !window.ItemsAPI) return;

    window.ItemsAPI.init({ lang: 'es' }).then(() => {
      window.ItemsAPI.setupAutocomplete(input, list, { minLength: 1, maxResults: 8 });
    }).catch(() => {});

    list.addEventListener('click', () => {
      setTimeout(async () => {
        const id = input.dataset.selectedId;
        if (!id) return;
        try {
          const full = await window.ItemsAPI.getItemFull(id);
          const sprite = full?.sprite || CUSTOM_DEFAULT_ICON;
          input.dataset.iconSprite = sprite;
          preview.src = sprite;
        } catch (_e) {
          input.dataset.iconSprite = CUSTOM_DEFAULT_ICON;
          preview.src = CUSTOM_DEFAULT_ICON;
        }
      }, 0);
    });

    const reset = document.querySelector(`.bag-icon-reset[data-input="${inputId}"]`);
    if (reset) {
      reset.onclick = () => {
        input.value = '';
        input.dataset.selectedId = '';
        input.dataset.iconSprite = CUSTOM_DEFAULT_ICON;
        preview.src = CUSTOM_DEFAULT_ICON;
      };
    }
  }

  function wireAddViewHandlers() {
    const back = document.querySelector('#bagContent .bag-back');
    if (back) back.onclick = cancelAdd;

    const inp = document.querySelector('#itemSearchInput');
    const list = document.querySelector('#itemSearchList');
    const qty = document.querySelector('#itemQtyInput');
    const btn = document.querySelector('#addToBagBtn');
    const status = document.querySelector('#bagAddStatus');
    if (!inp || !list || !qty || !btn || !window.ItemsAPI) return;

    window.ItemsAPI.init({ lang: 'es' }).then(() => {
      window.ItemsAPI.setupAutocomplete(inp, list, { minLength: 1, maxResults: 10 });
    }).catch(() => {});

    btn.onclick = async () => {
      const id = inp.dataset.selectedId;
      const n = Math.max(1, Math.min(999, Number(qty.value || 1)));
      if (!id) return;
      btn.disabled = true;
      status.textContent = 'Añadiendo objeto…';
      try {
        const added = await addByIdPokeApi(id, n);
        if (added && btn.isConnected && $('#bagDialog')?.open) {
          const loc = findItemLocation(String(id));
          showPocket(loc?.pocket, String(id));
        }
        status.textContent = '';
      } catch {
        status.textContent = 'No se pudo añadir el objeto. Inténtalo de nuevo.';
      } finally {
        btn.disabled = false;
      }
    };
  }

  function wireCreateCustomHandlers() {
    RichText.attach(document.querySelector('#customCreateDesc'));
    const back = document.querySelector('#bagContent .bag-back');
    if (back) back.onclick = cancelAdd;

    const btn = document.querySelector('#customCreateBtn');
    if (!btn) return;
    wireCustomIconPicker('customCreateIcon', 'customCreateIconList', 'customCreateIconPreview');
    btn.onclick = () => {
      const name = (document.querySelector('#customCreateName')?.value || '').trim();
      const desc = (document.querySelector('#customCreateDesc')?.value || '').trim();
      const pocket = document.querySelector('#customCreatePocket')?.value || 'key';
      const qty = Math.max(1, Math.min(999, Number(document.querySelector('#customCreateQty')?.value || 1)));
      const sprite = document.querySelector('#customCreateIcon')?.dataset.iconSprite || CUSTOM_DEFAULT_ICON;
      const err = document.querySelector('#customError');
      if (!name) {
        if (err) err.textContent = 'Ponle un nombre al objeto.';
        return;
      }
      addCustom(name, desc, qty, pocket, sprite);
      showPocket(normalizePocket(pocket));
      $addOptions()?.querySelector('summary')?.focus({ preventScroll: true });
    };
  }

  function cancelAdd() {
    showPocket();
    $addOptions()?.querySelector('summary')?.focus({ preventScroll: true });
  }

  function openAddView(mode) {
    const options = $addOptions();
    if (options) options.open = false;
    viewMode = mode;
    detailId = null;
    render();
    $('#bagContent .bag-back')?.focus({ preventScroll: true });
  }

  const money = new Intl.NumberFormat('es-ES', { useGrouping: true });
  const movementDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

  function walletBalance() {
    return bag.wallet.reduce((sum, entry) => sum + entry.amount, 0);
  }

  function renderWallet(content) {
    const balance = walletBalance();
    const history = bag.wallet.slice().reverse().map(({ amount, name, date }) => `
      <li>
        <div><strong>${escapeHtml(name || (amount > 0 ? 'Ingreso' : 'Gasto'))}</strong>
          <small>${movementDate.format(date)}</small>
        </div>
        <b class="${amount > 0 ? 'wallet-plus' : 'wallet-minus'}">${amount > 0 ? '+' : ''}${money.format(amount)} ₽</b>
      </li>`).join('');
    content.innerHTML = `
      <section class="bag-wallet">
        <div class="wallet-heading">
          <button type="button" class="btn" id="walletBack">← Volver</button>
          <div>Saldo actual<output aria-live="polite">${money.format(balance)} ₽</output></div>
        </div>
        <form id="walletForm">
          <label>Concepto (opcional)
            <input type="text" name="concept" maxlength="80" placeholder="Ej. Compra de pociones">
          </label>
          <label>Cantidad
            <input type="text" name="amount" inputmode="numeric" pattern="[0-9]+" required placeholder="0" autocomplete="off">
          </label>
          <button class="btn wallet-plus" type="submit" value="add">+ Sumar</button>
          <button class="btn wallet-minus" type="submit" value="subtract">− Restar</button>
          <div role="alert"></div>
        </form>
        <h3>Historial</h3>
        ${history ? `<ul>${history}</ul>` : '<p class="muted">Aquí aparecerán tus ingresos y gastos.</p>'}
      </section>`;
    $('#walletBack').onclick = () => {
      showPocket();
      $('#bagWallet').focus({ preventScroll: true });
    };
    const form = $('#walletForm');
    form.onsubmit = event => {
      event.preventDefault();
      const error = form.querySelector('[role="alert"]');
      const value = Number(form.elements.amount.value);
      if (!Number.isSafeInteger(value) || value <= 0) {
        error.textContent = 'Introduce una cantidad entera mayor que cero.';
        return;
      }
      const amount = event.submitter?.value === 'subtract' ? -value : value;
      if (!Number.isSafeInteger(balance + amount)) {
        error.textContent = 'La cantidad supera el límite del monedero.';
        return;
      }
      bag.wallet.push({ amount, name: form.elements.concept.value.trim(), date: Date.now() });
      if (!notify()) {
        bag.wallet.pop();
        error.textContent = 'No se pudo guardar el movimiento. Comprueba el espacio disponible.';
        return;
      }
      render();
      $('#walletBack').focus({ preventScroll: true });
    };
  }

  function render({ reopening = false } = {}) {
    const content = $content();
    const scroll = $scroll();
    if (!content || !scroll) return;
    const oldList = content.querySelector('.bag-list');
    if (oldList && !reopening && $('#bagDialog')?.open) {
      pocketScroll.set(oldList.dataset.pocket, scroll.scrollTop);
    }
    const detail = viewMode === 'detail' ? findItemLocation(detailId) : null;
    if (viewMode === 'detail' && !detail) {
      viewMode = 'list';
      detailId = null;
    }
    renderTitle();
    renderTabs();
    const actions = $actions();
    if (actions) actions.hidden = viewMode !== 'list';
    if (viewMode !== 'list') scroll.scrollTop = 0;

    if (viewMode === 'wallet') {
      renderWallet(content);
      return;
    }
    const wallet = $('#bagWallet');
    if (wallet) wallet.textContent = `Monedero · ${money.format(walletBalance())} ₽`;

    if (detail) {
      content.innerHTML = renderDetailView(detail);
      wireDetailHandlers();
      return;
    }

    if (viewMode === 'add') {
      content.innerHTML = renderAddView();
      wireAddViewHandlers();
      return;
    }

    if (viewMode === 'custom-create') {
      content.innerHTML = renderCreateCustomView();
      wireCreateCustomHandlers();
      return;
    }

    content.innerHTML = renderListView();
    scroll.scrollTop = pocketScroll.get(activePocket) || 0;
    wireListHandlers();
  }

  function open() {
    const dialog = document.querySelector('#bagDialog');
    if (!dialog || dialog.open) return;
    dialog.showModal();
    viewMode = 'list';
    detailId = null;
    render({ reopening: true });
    $('#closeBag')?.focus({ preventScroll: true });
  }

  function init() {
    bag = loadBagFromStorage();
    const dialog = $('#bagDialog');
    const options = $addOptions();
    const wallet = $('#bagWallet');
    if (wallet) wallet.onclick = () => {
      viewMode = 'wallet';
      render();
      $('#walletBack').focus({ preventScroll: true });
    };
    const close = $('#closeBag');
    if (close) close.onclick = () => dialog?.close();
    const add = $('#openBagAddBtn');
    if (add) add.onclick = () => openAddView('add');
    const custom = $('#openCustomItemBtn');
    if (custom) custom.onclick = () => openAddView('custom-create');
    if (!dialog || !options) return;
    dialog.onclick = event => {
      if (!options.contains(event.target)) options.open = false;
    };
    dialog.oncancel = event => {
      if (!options.open) return;
      event.preventDefault();
      options.open = false;
      options.querySelector('summary')?.focus({ preventScroll: true });
    };
    const scroll = $scroll();
    if (scroll) scroll.onscroll = () => {
      const currentList = $content()?.querySelector('.bag-list');
      if (currentList && dialog.open) pocketScroll.set(currentList.dataset.pocket, scroll.scrollTop);
    };
    dialog.onclose = () => { options.open = false; };
  }

  window.Bag = {
    init, open, render,
    addCustom, updateCustom,
    equipReserve, equipRelease,
    listEquipables, getItemById,
    setupBagAutocomplete,
    equipDiff,
    getState: () => bag,
    setState: (state, opts = {}) => {
      if (state && state.pockets) {
        bag = sanitizeLoadedBag(state);
        saveBagToStorage(bag);
        render();
        if (!opts.silent) notify();
      }
    },
    loadFromStorage: () => {
      bag = loadBagFromStorage();
      render();
    },
    onChange: (cb) => { _onChange = cb; },
  };
})();
