/**
 * Renderizado del grid y tarjetas de Pokémon
 */

let draggedPokemonId = null;
let cancelPokemonTouchDrag = null;

function movePokemonToPosition(id, position) {
    const from = db.findIndex(p => p.id === id);
    if (from < 0 || !Number.isInteger(position) || position < 1 || position > db.length) return false;
    const to = position - 1;
    if (from === to) return false;
    const [pokemon] = db.splice(from, 1);
    db.splice(to, 0, pokemon);
    setDirty(true);
    render();
    const movedCard = Array.from($grid.children).find(card => card.dataset.pid === id);
    movedCard?.focus({ preventScroll: true });
    return true;
}

function insertPokemonAtCard(id, targetId, after) {
    const from = db.findIndex(entry => entry.id === id);
    const target = db.findIndex(entry => entry.id === targetId);
    if (from < 0 || target < 0) return false;
    const slot = target + (after ? 1 : 0);
    return movePokemonToPosition(id, slot - (from < slot ? 1 : 0) + 1);
}

function setupPokemonOrdering(card, p) {
    card.draggable = true;
    card.tabIndex = 0;
    card.title += ' · Arrastra para ordenar; en móvil, mantén pulsado';
    let suppressClick = false;
    let pressedButton = false;
    card.addEventListener('pointerdown', event => {
        pressedButton = !!event.target.closest('button');
    });
    card.addEventListener('click', event => {
        if (!suppressClick) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
    function clearTargets() {
        $grid.querySelectorAll('.poke-drop-before, .poke-drop-after').forEach(el => el.classList.remove('poke-drop-before', 'poke-drop-after'));
    }
    function markInsertion(target, x) {
        clearTargets();
        const rect = target.getBoundingClientRect();
        const after = x >= rect.left + rect.width / 2;
        target.classList.add(after ? 'poke-drop-after' : 'poke-drop-before');
        return after;
    }
    card.addEventListener('dragstart', event => {
        if (pressedButton || touch) { event.preventDefault(); return; }
        suppressClick = true;
        draggedPokemonId = p.id;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', p.id);
        card.classList.add('poke-dragging');
    });
    card.addEventListener('dragend', () => {
        draggedPokemonId = null;
        card.classList.remove('poke-dragging');
        clearTargets();
        setTimeout(() => { suppressClick = false; }, 350);
    });
    card.addEventListener('dragover', event => {
        if (!draggedPokemonId || draggedPokemonId === p.id) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        markInsertion(card, event.clientX);
    });
    card.addEventListener('dragleave', event => {
        if (!card.contains(event.relatedTarget)) clearTargets();
    });
    card.addEventListener('drop', event => {
        if (!draggedPokemonId) return;
        event.preventDefault();
        event.stopPropagation();
        const id = draggedPokemonId;
        const after = markInsertion(card, event.clientX);
        draggedPokemonId = null;
        clearTargets();
        insertPokemonAtCard(id, p.id, after);
    });
    // Touch scrolling stays native unless a stationary long press starts a drag.
    let touch = null;
    let timer = null;
    let ghost = null;
    let frame = null;
    let target = null;
    let insertAfter = false;
    function finishTouch(commit = false) {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        const destination = target?.dataset.pid;
        const wasDragging = !!ghost;
        ghost?.remove();
        ghost = null;
        touch = null;
        target = null;
        card.classList.remove('poke-dragging');
        clearTargets();
        if (cancelPokemonTouchDrag === finishTouch) cancelPokemonTouchDrag = null;
        if (wasDragging) {
            draggedPokemonId = null;
            setTimeout(() => { suppressClick = false; }, 350);
            if (commit && destination) insertPokemonAtCard(p.id, destination, insertAfter);
        }
    }
    function followTouch() {
        if (!ghost || !touch || !card.isConnected) { finishTouch(); return; }
        ghost.style.left = (touch.x - ghost.offsetWidth / 2) + 'px';
        ghost.style.top = (touch.y - ghost.offsetHeight / 2) + 'px';
        const navTop = document.getElementById?.('mobileNav')?.getBoundingClientRect().top || window.innerHeight;
        const speed = touch.y < 65 ? -10 : touch.y > navTop - 48 ? 10 : 0;
        if (speed) window.scrollBy(0, speed);
        clearTargets();
        target = document.elementFromPoint(touch.x, touch.y)?.closest('.poke[data-pid]');
        if (target && !$grid.contains(target)) target = null;
        if (target && target !== card) insertAfter = markInsertion(target, touch.x);
        else target = null;
        frame = requestAnimationFrame(followTouch);
    }
    card.addEventListener('touchstart', event => {
        if (event.touches.length !== 1 || event.target.closest('button')) { finishTouch(); return; }
        cancelPokemonTouchDrag?.();
        suppressClick = false;
        const point = event.touches[0];
        touch = { x: point.clientX, y: point.clientY, startX: point.clientX, startY: point.clientY };
        cancelPokemonTouchDrag = finishTouch;
        timer = setTimeout(() => {
            if (!touch || !card.isConnected) return;
            suppressClick = true;
            draggedPokemonId = p.id;
            ghost = card.cloneNode(true);
            ghost.removeAttribute('data-pid');
            ghost.classList.add('poke-drag-ghost');
            ghost.style.width = card.getBoundingClientRect().width + 'px';
            ghost.style.height = card.getBoundingClientRect().height + 'px';
            ghost.setAttribute('aria-hidden', 'true');
            document.body.append(ghost);
            card.classList.add('poke-dragging');
            followTouch();
        }, 450);
    }, { passive: true });
    card.addEventListener('touchmove', event => {
        if (!touch) return;
        if (event.touches.length !== 1) { finishTouch(); return; }
        const point = event.touches[0];
        touch.x = point.clientX;
        touch.y = point.clientY;
        if (ghost) event.preventDefault();
        else if (Math.hypot(touch.x - touch.startX, touch.y - touch.startY) > 10) finishTouch();
    }, { passive: false });
    card.addEventListener('touchend', event => {
        if (ghost) event.preventDefault();
        finishTouch(true);
    }, { passive: false });
    card.addEventListener('touchcancel', () => finishTouch());
    card.addEventListener('contextmenu', event => {
        if (touch || suppressClick) event.preventDefault();
    });
    card.addEventListener('keydown', event => {
        if (event.target !== card) return;
        if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
            event.preventDefault();
            const position = db.findIndex(entry => entry.id === p.id) + 1;
            movePokemonToPosition(p.id, position + (event.key === 'ArrowLeft' ? -1 : 1));
        } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openCollectionDetail(p);
        }
    });
}
let cardActionsId = null;

function setupPokemonCollection() {
    const controls = document.getElementById('collectionControls');
    const filters = document.getElementById('collectionFilters');
    const type = controls.elements.type;
    const types = Object.entries(TYPE_META).sort((a, b) => a[1].es.localeCompare(b[1].es, 'es'));
    for (const [id, meta] of types) type.add(new Option(meta.es, id));

    controls.addEventListener('submit', event => event.preventDefault());
    controls.addEventListener('input', render);
    document.getElementById('clearCollectionFilters').addEventListener('click', () => {
        for (const field of filters.querySelectorAll('input, select')) field.value = '';
        render();
    });
    document.addEventListener('click', event => {
        if (filters.open && !filters.contains(event.target) && event.target.id !== 'collectionQuery') {
            filters.open = false;
        }
    });
    filters.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        filters.open = false;
        filters.querySelector('summary').focus();
    });

    const actions = document.getElementById('cardActionsPopover');
    actions.addEventListener('click', event => {
        const action = event.target.closest('[data-card-action]')?.dataset.cardAction;
        if (!action) return;
        const pokemon = db.find(p => p.id === cardActionsId);
        actions.hidePopover();
        if (!pokemon) return;
        if (action === 'edit') startEdit(pokemon);
        if (action === 'duplicate') duplicatePokemonEntry(pokemon);
        if (action === 'move') openMovePokemonDialog(pokemon);
        if (action === 'delete') removePokemonEntry(pokemon);
    });
}

function openMovePokemonDialog(pokemon) {
    const sourceBox = getActiveBoxRecord();
    const destinations = getVisibleBoxCatalog().filter(box =>
        box.id !== sourceBox.id && (__isLoggedIn || !box.cloudId));
    const dialog = document.getElementById('movePokemonDialog');
    const select = document.getElementById('movePokemonBox');
    const status = document.getElementById('movePokemonStatus');
    const form = dialog.querySelector('form');
    const submit = form.querySelector('[type="submit"]');
    const cancel = document.getElementById('cancelMovePokemon');
    select.replaceChildren(...destinations.map(box => new Option(box.name, box.id)));
    select.disabled = submit.disabled = !destinations.length;
    status.textContent = 'No hay otra caja disponible.';
    status.hidden = destinations.length > 0;
    cancel.onclick = () => dialog.close();
    dialog.oncancel = event => {
        if (cancel.disabled) event.preventDefault();
    };
    form.onsubmit = async event => {
        event.preventDefault();
        const destination = destinations.find(box => box.id === select.value);
        if (submit.disabled || !destination) return;

        select.disabled = submit.disabled = cancel.disabled = true;
        status.hidden = false;
        status.textContent = 'Moviendo Pokémon…';
        try {
            await movePokemonEntry(pokemon.id, sourceBox.id, destination);
            dialog.close();
            toast(`Pokémon movido a ${destination.name}`, 'success');
        } catch (error) {
            status.textContent = error.message || 'No se pudo mover el Pokémon.';
        } finally {
            select.disabled = submit.disabled = cancel.disabled = false;
        }
    };
    dialog.showModal();
}

function normalizeCollectionSearch(value) {
    return String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '')
        .toLowerCase().replace(/[-_]/g, ' ').trim();
}

function pokemonMatchesCollection(p, { query, type, minLevel, maxLevel, shiny, team, item }) {
    if (query) {
        const term = normalizeCollectionSearch(query).replace(/^#\s*/, '');
        if (![p.name, p.nickname, p.dexId, p.num].some(value => normalizeCollectionSearch(value).includes(term))) {
            return false;
        }
    }
    const level = Number(p.level);
    return (!type || (p.types || []).includes(type))
        && (!minLevel || level >= Number(minLevel))
        && (!maxLevel || (level > 0 && level <= Number(maxLevel)))
        && (!shiny || !!p.shiny === (shiny === 'yes'))
        && (!team || !!p.inTeam === (team === 'yes'))
        && (!item || !!p.heldItem === (item === 'yes'));
}

function editPersonalNumber(p) {
    const next = prompt('Nuevo número personal (deja vacío para quitarlo):', p.num ?? '');
    if (next === null) return;
    p.num = next.trim() || null;
    setDirty(true);
    render();
}

function openCollectionDetail(p) {
    if ($detailDialog.open) return;
    const scrollTop = window.scrollY;
    function restoreCollectionPosition(event) {
        if (event.currentTarget.returnValue === 'mobile-navigation') return;
        const card = Array.from($grid.children).find(entry => entry.dataset.pid === String(p.id));
        card?.focus({ preventScroll: true });
        window.scrollTo(0, scrollTop);
    }
    $detailDialog.addEventListener('close', event => {
        if ($dialog.open) $dialog.addEventListener('close', restoreCollectionPosition, { once: true });
        else restoreCollectionPosition(event);
    }, { once: true });
    showDetails(p);
}

function renderPokemonCard(p) {
    const card = document.createElement('div');
    card.className = 'poke collection-card';
    card.dataset.pid = p.id;

    const displayName = p.nickname?.trim() || cap(p.name);
    const types = (p.types || []).map(typeEs).join(' / ');
    card.title = `#${p.dexId} · ${cap(p.name)} (${types})`;
    card.setAttribute('aria-label', `Ver ficha de ${displayName}`);
    card.setAttribute('role', 'group');

    const controls = document.createElement('div');
    controls.className = 'card-controls';
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = p.num == null || p.num === '' ? `#${p.dexId}` : p.num;
    tag.title = 'Doble clic para editar número personal';
    tag.addEventListener('click', event => event.stopPropagation());
    tag.addEventListener('dblclick', event => {
        event.stopPropagation();
        editPersonalNumber(p);
    });

    const teamButton = document.createElement('button');
    teamButton.type = 'button';
    teamButton.className = p.inTeam ? 'team team-si' : 'team team-no';
    const teamLabel = p.inTeam ? 'Quitar del equipo' : 'Añadir al equipo';
    teamButton.title = teamLabel;
    teamButton.setAttribute('aria-label', teamLabel);
    teamButton.innerHTML = teamIconSVG(!!p.inTeam);
    teamButton.addEventListener('click', event => {
        event.stopPropagation();
        toggleTeam(p);
    });

    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'card-more';
    more.textContent = '⋯';
    more.title = 'Acciones de Pokémon';
    more.setAttribute('aria-label', `Acciones de ${displayName}`);
    more.setAttribute('popovertarget', 'cardActionsPopover');
    more.addEventListener('click', event => {
        event.stopPropagation();
        cardActionsId = p.id;
        const menu = document.getElementById('cardActionsPopover');
        const anchor = more.getBoundingClientRect();
        // Keep the drop-down within the viewport, including the last row of cards.
        const margin = 8;
        const below = window.innerHeight - anchor.bottom;
        menu.style.left = `${Math.max(margin, anchor.right - Math.min(208, window.innerWidth - 2 * margin))}px`;
        menu.style.top = below >= 188 || below >= anchor.top ? `${anchor.bottom}px` : 'auto';
        menu.style.bottom = menu.style.top === 'auto' ? `${window.innerHeight - anchor.top}px` : 'auto';
    });
    controls.append(tag, teamButton, more);

    const image = document.createElement('img');
    image.className = 'card-sprite';
    image.alt = '';
    image.loading = 'lazy';
    image.draggable = false;
    const sprite = spriteUrlOf(p);
    if (sprite) image.src = sprite;

    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = displayName;
    name.title = displayName;

    const meta = document.createElement('div');
    meta.className = 'card-meta muted';
    if (p.level != null && Number.isFinite(Number(p.level))) {
        const level = document.createElement('span');
        level.innerHTML = 'Nv. <span class="poke-level"></span>';
        level.lastElementChild.textContent = p.level;
        meta.append(level);
    }
    if (p.shiny) meta.append('★');
    if (p.gender === 'male') meta.append('♂️');
    if (p.gender === 'female') meta.append('♀️');

    card.addEventListener('click', () => openCollectionDetail(p));
    card.append(controls, image, name, meta);
    setupPokemonOrdering(card, p);
    return card;
}

function render() {
    document.getElementById('cardActionsPopover')?.hidePopover();
    cancelPokemonTouchDrag?.();
    draggedPokemonId = null;

    const controls = document.getElementById('collectionControls');
    const filters = controls ? Object.fromEntries(new FormData(controls)) : {};
    const { query, ...attributes } = filters;
    const filterCount = Object.values(attributes).filter(Boolean).length;
    const counter = document.getElementById('collectionFilterCount');
    if (counter) {
        counter.hidden = !filterCount;
        counter.textContent = filterCount ? `(${filterCount})` : '';
    }

    const cards = document.createDocumentFragment();
    let matches = 0;
    for (const p of db) {
        ensureExpFields?.(p);
        window.POKE_INDEX?.set(p.id, p);
        if (!pokemonMatchesCollection(p, filters)) continue;
        cards.append(renderPokemonCard(p));
        matches++;
    }
    $grid.replaceChildren(cards);
    $empty.hidden = !!db.length;
    const noResults = document.getElementById('collectionNoResults');
    if (noResults) noResults.hidden = !db.length || !!matches;
    updateTeamBtnLabel();
}
