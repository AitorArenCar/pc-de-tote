/**
 * Vista de detalle de Pokémon
 */

function renderExpBlock(p) {
    window.POKE_INDEX.set(p.id, p);
    ensureExpFields(p);
    const pct = Math.max(0, Math.min(100, (p.exp / p.expMax) * 100));
    return `
    <div class="exp-box" data-pid="${p.id}">
      <div class="exp-row">
        <div class="exp-bar">
          <div class="exp-fill" style="width:${pct}%"></div>
        </div>
        <div class="exp-num">${p.exp} / ${p.expMax}</div>
        <div class="exp-ctrl">
          <input type="number" class="exp-add" value="1" min="1" max="${p.expMax}" />
          <button class="btn btn-primary exp-add-btn">+EXP</button>
          <button class="btn exp-lvlup-btn">Subir nivel (+10)</button>
        </div>
      </div>
    </div>
  `;
}

function setPokemonTeraActive(p, active) {
    p.teraActive = !!active && !!p.teraType;
    if (p.teraActive) {
        db.forEach(entry => {
            if (entry.id !== p.id) entry.teraActive = false;
        });
    }
    setDirty(true);
}

function setupBattleDetailControls(p, battleOptions) {
    if (!battleOptions) return;
    const options = battleOptions.getBattleReplacementOptions();
    const section = document.createElement('section');
    section.className = 'battle-detail-switch';
    document.querySelector('#pokemonDetailOverview .pokemon-summary-controls').prepend(section);

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = 'btn';
    const icon = document.createElement('span');
    icon.textContent = '🔄';
    icon.setAttribute('aria-hidden', 'true');
    const buttonLabel = document.createElement('span');
    buttonLabel.textContent = 'Cambiar';
    openButton.append(icon, buttonLabel);
    openButton.disabled = options.length === 0;
    openButton.title = options.length ? 'Cambiar por otro Pokémon disponible' : 'No hay otros Pokémon disponibles';
    openButton.setAttribute('aria-expanded', 'false');
    if (!options.length) {
        const emptyMessage = document.createElement('span');
        emptyMessage.className = 'muted small';
        emptyMessage.textContent = 'Todos tus Pokémon disponibles ya están en batalla.';
        section.append(openButton, emptyMessage);
        return;
    }

    const picker = document.createElement('div');
    picker.className = 'battle-detail-switch-picker';
    picker.hidden = true;

    const label = document.createElement('label');
    label.textContent = 'Elegir Pokémon de tu equipo';
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Pokémon disponible para cambiar');
    options.forEach(entry => {
        const option = new Option(
            entry.nickname?.trim()
                ? `${entry.nickname} · ${cap(entry.name)}`
                : cap(entry.name),
            entry.id
        );
        select.add(option);
    });
    label.append(select);

    const confirmButton = document.createElement('button');
    confirmButton.type = 'button';
    confirmButton.className = 'btn btn-primary';
    confirmButton.textContent = 'Confirmar cambio';
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'btn';
    cancelButton.textContent = 'Cancelar';
    picker.append(label, confirmButton, cancelButton);
    section.append(openButton, picker);

    openButton.addEventListener('click', () => {
        picker.hidden = false;
        openButton.setAttribute('aria-expanded', 'true');
        select.focus();
    });
    cancelButton.addEventListener('click', () => {
        picker.hidden = true;
        openButton.setAttribute('aria-expanded', 'false');
    });
    confirmButton.addEventListener('click', async () => {
        const target = options.find(entry => entry.id === select.value);
        if (!target) return;
        confirmButton.disabled = true;
        try {
            await battleOptions.onBattleReplace(target);
            await showDetails(target, { battle: battleOptions });
        } catch (error) {
            console.error('Error cambiando un Pokémon de la batalla', error);
            toast(`No se pudo cambiar el Pokémon: ${error.message}`, 'error');
            confirmButton.disabled = false;
        }
    });
}

async function showDetails(p, options = {}) {
    ensureExpFields(p);
    window.POKE_INDEX?.set(p.id, p);

    let displayName = p.nickname?.trim() ? p.nickname : cap(p.name);
    if (p.gender === 'male') displayName += ' ♂️';
    else if (p.gender === 'female') displayName += ' ♀️';
    if (p.shiny) displayName += ' ★';

    const $detailTitle = document.getElementById('detailTitle');
    $detailTitle.innerHTML = `<span class="detail-title-name">${escapeHtml(displayName)}</span> <span class="chip">Nv. <span class="detail-level detail-level-title">${p.level}</span></span>`;

    const natUp = p.nature?.up || null, natDown = p.nature?.down || null;
    const natName = p.nature?.nameEs || '—';
    const abilityName = p.ability?.nameEs || '—';
    const abilityId = p.ability?.id || '';

    ensureHp(p);

    const healButtonsHtml = Object.entries(ITEM_CATALOG).map(([key, def]) => {
        const cnt = bagCountByEsName(def.name);
        return cnt > 0 ? `<button class="btn heal-btn" data-key="${key}">${def.name} (${cnt})</button>` : '';
    }).join('');

    const hpSection = `
    <div class="hp-box">
      <div class="hp-row">
        <div class="hp-bar"><div class="hp-fill"></div><div class="hp-markers" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => `<span class="hp-marker ${i % 2 ? 'hp-marker-quarter' : 'hp-marker-eighth'}" style="left:${(i + 1) * 12.5}%"></span>`).join('')}</div></div>
        <div class="hp-num"></div>
        <div class="hp-ctrl">
          <button class="btn hp-minus">−</button>
          <input type="number" class="hp-input" min="0" value="0">
          <button class="btn hp-plus">＋</button>
          <button class="btn hp-full" title="Curar este">Curar</button>
        </div>
      </div>
      <div class="heal-row">${healButtonsHtml}</div>
    </div>
  `;

    const ballHtml = p.ball?.id
        ? `<img class="ball-icon" alt="" src="${ballSpriteUrl(p.ball.id)}" onerror="this.style.display='none'">`
        : '';

    const teamHtml = teamIconSVG(!!p.inTeam);
    const gender = { male: 'Macho', female: 'Hembra' }[p.gender] || 'Desconocido';
    const heldItemName = escapeHtml(p.heldItem?.nameEs || '—');
    const battle = options.battle;
    const hasStages = typeof battle?.getStatStages === 'function';
    const canAdjustStages = typeof battle?.onStatStageChange === 'function';
    const readStages = () => hasStages ? battle.getStatStages(p.id) || {} : undefined;

    const rows = statOrder().map(id => {
        const v = p.stats?.[id] ?? 0;
        const label = statLabel(id);
        const plus = (id === 'atk' && natUp === 'attack') || (id === 'def' && natUp === 'defense') ||
            (id === 'spa' && natUp === 'special-attack') || (id === 'spd' && natUp === 'special-defense') ||
            (id === 'spe' && natUp === 'speed');
        const minus = (id === 'atk' && natDown === 'attack') || (id === 'def' && natDown === 'defense') ||
            (id === 'spa' && natDown === 'special-attack') || (id === 'spd' && natDown === 'special-defense') ||
            (id === 'spe' && natDown === 'speed');
        const nature = `${plus ? '<span class="plus">+</span>' : ''}${minus ? '<span class="minus">–</span>' : ''}`;
        if (!hasStages || !BATTLE_STAGE_STATS.includes(id)) {
            return `<span class="stat-badge">${label}: <strong>${escapeHtml(v)}</strong> ${nature}</span>`;
        }

        return `<span class="stat-badge" data-battle-stat="${id}">
          <span>${label}: <strong data-stat-value>${escapeHtml(v)}</strong> ${nature}</span>
          <span class="battle-stat-adjust">
            ${canAdjustStages ? `<button class="btn" type="button" data-stat-delta="-1" aria-label="Bajar etapa de ${label}">−</button>` : ''}
            <span class="muted battle-stat-stage" aria-live="polite">Etapa 0</span>
            ${canAdjustStages ? `<button class="btn" type="button" data-stat-delta="1" aria-label="Subir etapa de ${label}">＋</button>` : ''}
          </span>
        </span>`;
    }).join('');

    const $detailContent = document.getElementById('detailContent');
    const overview = document.getElementById('pokemonDetailOverview');
    const panels = document.getElementById('pokemonDetailPanels');
    overview.innerHTML = `
      <div class="pokemon-summary">
        <img class="pokemon-summary-sprite" width="120" height="120" alt="${escapeHtml(cap(p.name))}" src="${escapeHtml(spriteUrlOf(p))}" />
        <div class="pokemon-summary-name">
          <div class="name-row-header">
            <span class="pkname">${escapeHtml(cap(p.name))}${p.shiny ? ' ★' : ''}</span>
            <span class="muted">#${escapeHtml(p.dexId)}</span>
            ${teamHtml}
          </div>
          <div class="chips">${(p.types || []).map(typeChip).join('')}</div>
          <label class="pokemon-form-selector" hidden>Forma enlazada</label>
        </div>
      </div>
      <div class="pokemon-summary-controls">
        ${hpSection}
        <div class="pokemon-summary-status small">Estado <strong id="pokemonHpStatus"></strong></div>
        <div class="pokemon-summary-item small">Objeto equipado
          ${p.heldItem?.id
            ? `<button class="helditem-link linklike" type="button" aria-controls="pokemonHeldItemInfo" aria-expanded="false">${heldItemName}</button>`
            : `<strong>${heldItemName}</strong>`}
          <div id="pokemonHeldItemInfo" class="pokemon-info-description" hidden></div>
        </div>
        ${renderExpBlock(p)}
      </div>`;
    panels.innerHTML = `
    <section id="pokemonSummaryPanel" class="pokemon-summary-sections" role="tabpanel" aria-labelledby="pokemonSummaryTab">
        <section class="pokemon-section pokemon-summary-block pokemon-stats-block">
          <h3>Estadísticas</h3>
          <div class="pokemon-section-body detail-stats${hasStages ? ' detail-battle-stats' : ''}">${rows}</div>
          ${canAdjustStages && hasStages ? '<p class="small battle-stat-error" role="status" hidden></p>' : ''}
        </section>
        <section class="pokemon-section pokemon-summary-block">
          <h3>Naturaleza y habilidad</h3>
          <div class="pokemon-section-body small">
            <div>Naturaleza <strong>${escapeHtml(natName)}</strong></div>
            <div>Habilidad
              ${abilityId
                ? `<button class="ability-link linklike" type="button" aria-controls="pokemonAbilityInfo" aria-expanded="false">${escapeHtml(abilityName)}</button>`
                : `<strong>${escapeHtml(abilityName)}</strong>`}
              <div id="pokemonAbilityInfo" class="pokemon-info-description" hidden></div>
            </div>
          </div>
        </section>
        <section class="pokemon-section pokemon-summary-block">
          <h3>Altura y peso</h3>
          <div class="pokemon-section-body small">
            <div>Altura <strong id="pokemonDetailHeight"></strong></div>
            <div>Peso <strong id="pokemonDetailWeight"></strong></div>
          </div>
        </section>
        <section class="pokemon-section pokemon-summary-block">
          <h3>Número personal</h3>
          <div class="pokemon-section-body small"><strong>${escapeHtml(p.num || '—')}</strong></div>
        </section>
        <section class="pokemon-section pokemon-summary-block">
          <h3>Poké Ball y género</h3>
          <div class="pokemon-section-body small">
            <div class="pokemon-detail-ball">Poké Ball ${ballHtml}<strong>${escapeHtml(p.ball?.nameEs || p.ball?.id || '—')}</strong></div>
            <div>Género <strong>${gender}</strong></div>
          </div>
        </section>
    </section>
    <section id="pokemonAttacksPanel" role="tabpanel" aria-labelledby="pokemonAttacksTab" hidden>
      <div class="moves-grid" aria-live="polite"></div>
    </section>
    <section id="pokemonNotesPanel" role="tabpanel" aria-labelledby="pokemonNotesTab" hidden>
      <details class="rich-format-toggle"><summary>Formato de notas</summary></details>
      <textarea id="notesBox" placeholder="Escribe tus notas…"></textarea>
    </section>`;

    const heightLabel = $detailContent.querySelector('#pokemonDetailHeight');
    const weightLabel = $detailContent.querySelector('#pokemonDetailWeight');
    const updateMeasurements = () => {
        heightLabel.textContent = measurementLabel(p.height, 'm');
        weightLabel.textContent = measurementLabel(p.weight, 'kg');
    };
    updateMeasurements();
    if ((p.height == null || p.weight == null) && (p.dexId || p.name)) {
        fetchPokemonCore(p.dexId || p.name).then(fresh => {
            if (!db.includes(p)) return;
            p.height = fresh.height;
            p.weight = fresh.weight;
            setDirty(true);
            updateMeasurements();
        }).catch(error => console.warn('No se pudo completar height/weight', error));
    }

    setupPokemonLinks(p, $detailContent, options);
    setupBattleDetailControls(p, battle);
    const refreshDamage = setupPokemonDetailTabs($detailContent, panels, p, readStages);
    if (hasStages) {
        setupBattleDetailStats(p, panels.querySelector('.pokemon-stats-block'), battle, readStages, refreshDamage);
    }
    if (p.teraType && Object.hasOwn(TYPE_META, p.teraType)) {
        const label = document.createElement('label');
        label.className = 'tera-toggle';
        const toggle = document.createElement('input');
        toggle.type = 'checkbox';
        toggle.checked = !!p.teraActive;
        label.append(toggle, document.createTextNode(` Activar Tera: ${typeEs(p.teraType)} (ofensivo)`));
        $detailContent.querySelector('.chips').after(label);
        toggle.addEventListener('change', () => {
            setPokemonTeraActive(p, toggle.checked);
            toggle.checked = !!p.teraActive;
            $detailContent.querySelectorAll('.move-damage-btn[aria-expanded=true]').forEach(button => button.click());
        });
    }

    const $notes = document.getElementById('notesBox');
    if ($notes) {
        $notes.value = p.notes || '';
        RichText.attach($notes, { toolbarContainer: $notes.previousElementSibling });
        $notes.addEventListener('input', (e) => {
            const val = e.target.value;
            p.notes = val;
            const idx = db.findIndex(x => x.id === p.id);
            if (idx !== -1) db[idx].notes = val;
            setDirty(true);
            try {
                const bg = (window.getBackgroundDataUrl && window.getBackgroundDataUrl()) || null;
                const bagState = window.Bag?.getState?.() || null;
                const payload = { version: 2, entries: db, bg, bag: bagState };
                localStorage.setItem('pokebox_autosave_v2', JSON.stringify(payload));
            } catch { }
        });
    }

    $detailContent.setAttribute('data-pid', p.id);

    // HP UI setup
    const box = $detailContent.querySelector('.hp-box');
    const $input = box.querySelector('.hp-input');
    const $minus = box.querySelector('.hp-minus');
    const $plus = box.querySelector('.hp-plus');
    const $full = box.querySelector('.hp-full');

    function redrawHpUI() {
        refreshHpUI(p, box);
        const hpStatus = $detailContent.querySelector('#pokemonHpStatus');
        hpStatus.textContent = computeMaxHp(p) === 0 ? '—' : p.hpCurrent > 0 ? 'Consciente' : 'Debilitado';
    }

    $input.addEventListener('input', () => {
        const v = Number($input.value || 0);
        p.hpCurrent = Math.min(Math.max(0, v), computeMaxHp(p));
        syncLinkedPokemonState(p);
        setDirty(true);
        redrawHpUI();
    });
    $minus.addEventListener('click', () => {
        p.hpCurrent = Math.max(0, (p.hpCurrent || 0) - 1);
        syncLinkedPokemonState(p);
        setDirty(true);
        redrawHpUI();
    });
    $plus.addEventListener('click', () => {
        p.hpCurrent = Math.min(computeMaxHp(p), (p.hpCurrent || 0) + 1);
        syncLinkedPokemonState(p);
        setDirty(true);
        redrawHpUI();
    });
    $full.addEventListener('click', () => {
        p.hpCurrent = computeMaxHp(p);
        syncLinkedPokemonState(p);
        setDirty(true);
        redrawHpUI();
    });

    function applyHealByItemKey(key) {
        const def = ITEM_CATALOG[key];
        if (!def) return;

        const stock = bagCountByEsName(def.name);
        if (stock <= 0) return;

        const maxHp = computeMaxHp(p);
        const cur = Math.max(0, p.hpCurrent || 0);
        const next = def.heal === 'full' ? maxHp : Math.min(maxHp, cur + def.heal);
        if (next === cur) return;

        if (!bagConsumeByEsName(def.name)) return;

        p.hpCurrent = next;
        syncLinkedPokemonState(p);
        setDirty(true);
        redrawHpUI();

        $detailContent.querySelectorAll('.heal-btn').forEach(btn => {
            const k = btn.dataset.key;
            const c = bagCountByEsName(ITEM_CATALOG[k].name);
            btn.textContent = `${ITEM_CATALOG[k].name} (${c})`;
            btn.disabled = c <= 0;
        });
    }

    $detailContent.querySelectorAll('.heal-btn').forEach(btn => {
        btn.addEventListener('click', () => applyHealByItemKey(btn.dataset.key));
    });

    setupPokemonDescription($detailContent, '.ability-link', async () => {
        const { text } = await getAbilityInfoEs(abilityId);
        return escapeHtml(text || 'Sin descripción disponible.');
    });
    setupPokemonDescription($detailContent, '.helditem-link', () =>
        RichText.render((p.heldItem?.effectText || '').trim() || 'Sin descripción disponible.'));

    const menu = document.getElementById('detailActions');
    menu.open = false;
    $detailDialog.onclick = event => {
        if (!menu.contains(event.target)) menu.open = false;
    };
    $detailDialog.oncancel = event => {
        if (!menu.open) return;
        event.preventDefault();
        menu.open = false;
        menu.querySelector('summary').focus();
    };

    const edit = document.getElementById('editDetail');
    const combatEdit = document.getElementById('editBattleDetail');
    const deleteButton = document.getElementById('deleteDetail');
    edit.hidden = !!options.battle;
    combatEdit.hidden = !options.battle;
    deleteButton.hidden = !!options.battle;
    edit.onclick = combatEdit.onclick = () => startEdit(p);
    deleteButton.onclick = () => {
        if (removePokemonEntry(p)) $detailDialog.close();
    };
    document.getElementById('duplicateDetail').onclick = () => {
        const copy = JSON.parse(JSON.stringify(p));
        copy.id = uuid();
        delete copy.linkGroupId;
        copy.inTeam = false;
        copy.teraActive = false;
        copy.nickname = (p.nickname || cap(p.name)) + ' (copia)';
        copy.heldItem = p.heldItem ? window.Bag?.equipDiff?.(null, p.heldItem.id) || null : null;
        db.push(copy);
        setDirty(true);
        render();
        startEdit(copy);
    };

    redrawHpUI();
    if (!$detailDialog.open) $detailDialog.showModal();
}

function measurementLabel(value, unit) {
    return Number(value) > 0 ? `${(value / 10).toFixed(1)} ${unit}` : '—';
}

function removePokemonEntry(p) {
    if (!db.some(entry => entry.id === p.id)) return false;
    const displayName = (p.nickname?.trim() || cap(p.name))
        + (typeof p.level === 'number' ? ` Nv.: ${p.level}` : '')
        + (p.gender === 'male' ? ' ♂️' : p.gender === 'female' ? ' ♀️' : '')
        + (p.shiny ? ' ★' : '');
    if (!confirm(`¿Eliminar ${displayName}?`)) return false;
    if (p.heldItem) {
        try { window.Bag?.equipRelease?.(p.heldItem); } catch { }
    }
    db = db.filter(entry => entry.id !== p.id);
    setDirty(true);
    render();
    return true;
}

function setupPokemonDescription(root, selector, loadHtml) {
    const button = root.querySelector(selector);
    if (!button) return;
    const panel = root.querySelector('#' + button.getAttribute('aria-controls'));
    let loading = false;
    button.onclick = async () => {
        panel.hidden = !panel.hidden;
        button.setAttribute('aria-expanded', String(!panel.hidden));
        if (panel.hidden || panel.dataset.loaded || loading) return;
        loading = true;
        panel.textContent = 'Cargando descripción…';
        try {
            panel.innerHTML = await loadHtml();
            panel.dataset.loaded = 'true';
        } catch {
            panel.textContent = 'No se pudo cargar la descripción.';
        } finally {
            loading = false;
        }
    };
}

function setupBattleDetailStats(p, section, battle, readStages, refreshDamage) {
    const status = section.querySelector('.battle-stat-error');
    const rows = Array.from(section.querySelectorAll('[data-battle-stat]'), node => ({
        stat: node.dataset.battleStat,
        value: node.querySelector('[data-stat-value]'),
        stage: node.querySelector('.battle-stat-stage'),
        controls: node.querySelectorAll('[data-stat-delta]')
    }));
    let saving = false;

    function refresh() {
        const stages = readStages();
        const pokemon = battleEffectivePokemon(p, stages);
        for (const row of rows) {
            const stage = battleStatStage(stages[row.stat]);
            const label = `Etapa ${stage > 0 ? '+' : ''}${stage}`;
            row.value.textContent = pokemon.stats?.[row.stat] ?? 0;
            if (row.stage.textContent !== label) row.stage.textContent = label;
            for (const button of row.controls) {
                button.disabled = saving || Math.abs(stage + Number(button.dataset.statDelta)) > BATTLE_STAT_STAGE_LIMIT;
            }
        }
        refreshDamage();
    }

    section.addEventListener('battle-stat-stages-change', refresh);
    section.addEventListener('click', async event => {
        const button = event.target.closest('button[data-stat-delta]');
        if (!button || button.disabled || saving) return;
        const stat = button.closest('[data-battle-stat]').dataset.battleStat;
        status.hidden = true;
        saving = true;
        refresh();
        try {
            await battle.onStatStageChange(stat, Number(button.dataset.statDelta), p.id);
        } catch (error) {
            status.textContent = error?.message || 'No se pudo actualizar la etapa.';
            status.hidden = false;
        } finally {
            saving = false;
            if (section.isConnected) refresh();
        }
    });
    refresh();
}

function setupPokemonDetailTabs(content, panels, p, readStages) {
    const tabList = content.querySelector('.pokemon-detail-tabs');
    const tabs = Array.from(tabList.querySelectorAll('[role=tab]'));
    const initialTab = ($detailDialog.open && tabs.find(tab => tab.getAttribute('aria-selected') === 'true')) || tabs[0];
    const scrollPositions = new Map();
    const movesGrid = content.querySelector('.moves-grid');
    let activeTab = null;
    let movesLoaded = false;
    let refreshDamage;

    function select(tab) {
        if (activeTab === tab) return;
        const currentScroll = content.scrollTop;
        const tabsStart = currentScroll + panels.getBoundingClientRect().top
            - content.getBoundingClientRect().top - tabList.offsetHeight;
        let nextScroll = 0;
        if (activeTab) {
            scrollPositions.set(activeTab, Math.max(0, currentScroll - tabsStart));
            const tabsArePinned = currentScroll >= tabsStart;
            if (tabsArePinned) panels.style.minHeight = Math.max(0, content.clientHeight - tabList.offsetHeight) + 'px';
            nextScroll = tabsArePinned ? tabsStart + (scrollPositions.get(tab) || 0) : currentScroll;
        } else {
            panels.style.removeProperty('min-height');
        }
        activeTab = tab;
        for (const candidate of tabs) {
            candidate.setAttribute('aria-selected', String(candidate === tab));
            candidate.tabIndex = candidate === tab ? 0 : -1;
            const panel = document.getElementById(candidate.getAttribute('aria-controls'));
            panel.hidden = candidate !== tab;
        }
        content.scrollTop = nextScroll;
        if (tab.dataset.detailTab === 'attacks' && !movesLoaded) {
            movesLoaded = true;
            loadPokemonDetailMoves(p, movesGrid, readStages).then(refresh => { refreshDamage = refresh; });
        }
    }

    tabList.onclick = event => {
        const tab = event.target.closest('[role=tab]');
        if (tab) select(tab);
    };
    tabList.onkeydown = event => {
        const currentIndex = tabs.indexOf(event.target);
        if (currentIndex === -1) return;
        const nextIndex = {
            ArrowLeft: (currentIndex + tabs.length - 1) % tabs.length,
            ArrowRight: (currentIndex + 1) % tabs.length,
            Home: 0,
            End: tabs.length - 1
        }[event.key];
        if (nextIndex === undefined) return;
        event.preventDefault();
        select(tabs[nextIndex]);
        tabs[nextIndex].focus({ preventScroll: true });
    };
    select(initialTab);
    return () => refreshDamage?.();
}

function startEdit(p) {
    $detailDialog.close();
    resetDialog(p);
    $query.value = `${cap(p.name)} (#${p.dexId})`;

    pendingBase = {
        dexId: p.dexId,
        name: p.name,
        types: p.types || [],
        sprite: p.sprite || '',
        spriteShiny: p.spriteShiny || p.sprite_shiny || '',
        height: p.height,
        weight: p.weight
    };

    const shinyToggle = document.getElementById('shinyToggle');
    if (shinyToggle) shinyToggle.checked = !!p.shiny;

    renderPendingPreview();

    if (!pendingBase.spriteShiny) {
        try {
            const currentEdit = p.id;
            fetchPokemonCore(p.dexId || p.name).then(fresh => {
                if (!editMode || editingId !== currentEdit) return;
                pendingBase = {
                    ...pendingBase,
                    sprite: pendingBase.sprite || fresh.sprite || '',
                    spriteShiny: pendingBase.spriteShiny || fresh.spriteShiny || '',
                    types: (pendingBase.types && pendingBase.types.length) ? pendingBase.types : (fresh.types || pendingBase.types),
                    height: pendingBase.height ?? fresh.height ?? pendingBase.height,
                    weight: pendingBase.weight ?? fresh.weight ?? pendingBase.weight
                };
                renderPendingPreview();
            }).catch(() => { });
        } catch { }
    }

    $extra.hidden = false;
    $confirm.disabled = false;

    const ballInput = document.getElementById('ballInput');
    if (ballInput) {
        ballInput.value = p.ball?.nameEs || '';
        ballInput.dataset.selectedId = p.ball?.id || '';
        ballInput.dataset.selectedEs = p.ball?.nameEs || '';
    }

    const natureInput = document.getElementById('natureInput');
    if (natureInput) {
        natureInput.value = p.nature?.nameEs || '';
        natureInput.dataset.selectedId = p.nature?.id || '';
        natureInput.dataset.selectedEs = p.nature?.nameEs || '';
        natureInput.dataset.up = p.nature?.up || '';
        natureInput.dataset.down = p.nature?.down || '';
    }

    const abilityInput = document.getElementById('abilityInput');
    if (abilityInput) {
        abilityInput.value = p.ability?.nameEs || '';
        abilityInput.dataset.selectedId = p.ability?.id || '';
        abilityInput.dataset.selectedEs = p.ability?.nameEs || '';
    }

    const heldInp = document.getElementById('heldItemInput');
    if (heldInp) {
        if (p.heldItem) {
            heldInp.value = p.heldItem.nameEs || '';
            heldInp.dataset.selectedId = p.heldItem.id || '';
        } else {
            heldInp.value = '';
            heldInp.dataset.selectedId = '';
        }
    }

    const stats = p.stats || {};
    ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].forEach(k => {
        const el = document.getElementById('stat_' + k);
        if (el) el.value = stats[k] ?? 0;
    });

    const genderSelect = document.getElementById('genderSelect');
    if (genderSelect) genderSelect.value = p.gender || 'unknown';
    const numInput = document.getElementById('numInput');
    if (numInput) numInput.value = p.num || '';

    const nick = document.getElementById('nicknameInput');
    if (nick) nick.value = p.nickname || '';
    const lvl = document.getElementById('levelInput');
    if (lvl) lvl.value = p.level || '';

    $dialog.showModal();
    $dialog.querySelector('.content').scrollTop = 0;
}

async function loadPokemonDetailMoves(p, grid, readStages) {
    const moves = p.moves || [];
    if (!moves.length) {
        grid.innerHTML = '<p class="muted">Este Pokémon no tiene ataques asignados.</p>';
        return;
    }
    grid.innerHTML = '<p class="muted">Cargando ataques…</p>';
    const packs = await Promise.all(moves.map(move => move?.id ? getMoveFullEs(move.id).catch(() => null) : null));
    if (!grid.isConnected) return;
    grid.innerHTML = packs.map((move, index) => {
        const meta = TYPE_META[move?.type] || {};
        const background = meta.bg || 'rgba(255,255,255,.06)';
        const color = meta.fg || '#e6eefb';
        const pp = move?.pp > 5 ? 'inf' : move?.pp ?? '—';
        const damage = move ? calcDamageTier(move.power) : '—';
        return `
        <article class="move-card">
          <header style="background:${background};color:${color}">
            <span>${escapeHtml(move?.nameEs || moves[index]?.nameEs || '—')}</span>
            <span class="move-type-tag" style="background:rgba(0,0,0,.08);color:${color};border-color:rgba(0,0,0,.15)">${escapeHtml(move?.typeEs || '—')}</span>
          </header>
          <div class="move-body">
            <div class="move-desc">${escapeHtml(move?.descEs || 'Sin datos.')}${move?.effectInfo ? ` - <b>${escapeHtml(move.effectInfo)}</b>` : ''}</div>
            <div class="move-meta">
              <div><b>PP:</b> ${pp}</div>
              <div><b>Daño:</b> ${damage}</div>
              <div><b>Tipo de daño:</b> ${escapeHtml(move?.classEs || '—')}</div>
              <div><b>Precisión:</b> ${escapeHtml(move?.accuracy ?? '—')}</div>
            </div>
            ${move ? `<button class="btn move-damage-btn" type="button" aria-expanded="false" aria-controls="pokemonDamage${index}">Calcular daño</button>
            <div id="pokemonDamage${index}" class="pokemon-info-description move-damage-view" hidden></div>` : ''}
          </div>
        </article>`;
    }).join('');

    function readDamageInputs() {
        const stages = readStages();
        return { pokemon: stages ? battleEffectivePokemon(p, stages) : p, stages };
    }

    const refreshDamageViews = [];
    grid.querySelectorAll('.move-card').forEach((card, index) => {
        const button = card.querySelector('.move-damage-btn');
        if (!button) return;
        const panel = card.querySelector('.move-damage-view');
        const refresh = ({ pokemon, stages }) => {
            if (!panel.hidden) {
                try { panel.innerHTML = renderMoveDamage(pokemon, packs[index], stages); }
                catch (error) {
                    console.warn('Error calculando daño:', error);
                    panel.textContent = 'No se pudo calcular el daño.';
                }
            }
        };
        refreshDamageViews.push(refresh);
        button.onclick = () => {
            panel.hidden = !panel.hidden;
            button.setAttribute('aria-expanded', String(!panel.hidden));
            if (!panel.hidden) refresh(readDamageInputs());
        };
    });
    return () => {
        const inputs = readDamageInputs();
        for (const refresh of refreshDamageViews) refresh(inputs);
    };
}

function renderMoveDamage(p, move, stages) {
    const info = calculateMoveDamage(p, move, stages);
    const stab = calculateStab(p, move);
    const columns = { daño: 'Daño', nivel: 'Nivel', stacks: 'Estacks', rango: 'Rango', min: 'Mín',
        max: 'Máx', promedio: 'Promedio', condicion: 'Condición', estimado: 'Estimado', 'stat+stab': 'Daño total' };
    const table = info.isVariablePower && info.table?.length
        ? `<table><thead><tr>${Object.keys(info.table[0]).map(key => `<th scope="col">${escapeHtml(columns[key] || key)}</th>`).join('')}</tr></thead>
           <tbody>${info.table.map(row => `<tr>${Object.values(row).map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
        : '';
    return `
        ${info.damage === null || table ? '' : `<strong class="move-total-damage">${info.damage} de daño</strong>`}
        <div>${escapeHtml(info.description)}</div>
        ${table}
        ${info.note ? `<small><em>${escapeHtml(info.note)}</em></small>` : ''}
        ${stab.applied ? `<div><small>${escapeHtml(stab.text)}</small></div>` : ''}`;
}
