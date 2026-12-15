/**
 * Diálogos y confirmar adición/edición de Pokémon
 */

function addMoveSlot(move = null, focus = true) {
    const container = document.querySelector('#addDialog .moves');
    const field = document.createElement('div');
    field.className = 'move-field';
    field.innerHTML = '<input class="move-input" type="text" aria-label="Buscar ataque" /><button class="btn move-remove" type="button" title="Quitar ataque" aria-label="Quitar ataque">×</button><div class="move-list" hidden></div>';
    const input = field.querySelector('input');
    input.value = move?.nameEs || '';
    input.dataset.selectedId = move?.id || '';
    input.dataset.selectedEs = move?.nameEs || '';
    container.appendChild(field);
    field.querySelector('button').onclick = () => {
        if (container.children.length > 4) field.remove();
        else {
            input.value = '';
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }
    };
    setupMoveAutocompleteES();
    if (focus) input.focus();
}

function setMoveSlots(moves = []) {
    document.querySelector('#addDialog .moves').replaceChildren();
    for (let i = 0; i < Math.max(4, moves.length); i++) addMoveSlot(moves[i], false);
}

function setupTeraTypeSelect(value = '') {
    const select = document.getElementById('teraTypeSelect');
    select.replaceChildren(new Option('Sin teratipo', ''));
    Object.keys(TYPE_META).forEach(type => select.add(new Option(typeEs(type), type)));
    select.value = value;
}

function resetDialog(p = null) {
    resetPokemonSearch();
    setupTeraTypeSelect(p?.teraType || '');
    editMode = !!p;
    editingId = p?.id || null;
    $dialog.classList.toggle('pokemon-editing', editMode);
    document.getElementById('addDialogTitle').textContent = editMode ? 'Editar Pokémon' : 'Añadir Pokémon';
    $confirm.textContent = editMode ? 'Guardar cambios' : 'Añadir a mi base';
    for (const section of $extra.querySelectorAll('details')) {
        section.open = section.id === 'pokemonMainFields';
    }
    $dialog.querySelector('.content').scrollTop = 0;
    $query.value = '';
    $query.disabled = editMode;
    $searchBtn.disabled = editMode;
    $feedback.textContent = '';
    $matches.replaceChildren();
    $matches.hidden = true;
    $extra.hidden = true;
    $confirm.disabled = true;

    for (const id of ['nicknameInput', 'levelInput', 'numInput', 'heldItemInput', 'natureInput', 'ballInput', 'abilityInput']) {
        const input = document.getElementById(id);
        input.value = '';
        for (const key of ['selectedId', 'selectedEs', 'up', 'down']) delete input.dataset[key];
    }
    for (const stat of ['hp', 'atk', 'def', 'spa', 'spd', 'spe']) {
        const input = document.getElementById('stat_' + stat);
        input.value = input.defaultValue;
    }
    document.getElementById('genderSelect').value = 'unknown';
    document.getElementById('shinyToggle').checked = false;
    for (const id of ['natureMatches', 'ballMatches', 'abilityMatches', 'heldItemMatches']) {
        const list = document.getElementById(id);
        list.replaceChildren();
        list.hidden = true;
    }
    setMoveSlots(p?.moves || []);
    pendingBase = null;
    $result.replaceChildren();
    setupPokemonLinkEditor(p);
}

// Evento: confirmar añadir/editar Pokémon
function setupConfirmBtn() {
    if (!$confirm) return;
    $confirm.addEventListener('click', () => {
        if (!$dialog.open || !pendingBase) return;

        const moveInputs = Array.from(document.querySelectorAll('.move-input'));
        const moves = moveInputs
            .map(inp => inp.dataset.selectedId
                ? { id: inp.dataset.selectedId, nameEs: inp.dataset.selectedEs || inp.value }
                : null)
            .filter(Boolean);

        const ballInput = document.getElementById('ballInput');
        const ball = ballInput?.dataset.selectedId
            ? { id: ballInput.dataset.selectedId, nameEs: ballInput.dataset.selectedEs || ballInput.value }
            : null;

        const natureInput = document.getElementById('natureInput');
        let nature = null;
        if (natureInput?.dataset.selectedId) {
            nature = {
                id: natureInput.dataset.selectedId,
                nameEs: natureInput.dataset.selectedEs || natureInput.value,
                up: natureInput.dataset.up || null,
                down: natureInput.dataset.down || null
            };
        }

        const genderSelect = document.getElementById('genderSelect');
        const gender = genderSelect?.value || 'unknown';

        const abilityInput = document.getElementById('abilityInput');
        const abId = abilityInput?.dataset.selectedId || null;
        const ability = abId ? { id: abId, nameEs: abilityInput?.dataset.selectedEs || abilityInput?.value || abId } : null;

        const heldInp = document.getElementById('heldItemInput');
        let nextHeldId = heldInp?.dataset?.selectedId || null;
        if (heldInp && !((heldInp.value || '').trim())) {
            nextHeldId = null;
            if (heldInp.dataset) heldInp.dataset.selectedId = '';
        }

        const stats = {
            hp: Number(document.getElementById('stat_hp').value || 0),
            atk: Number(document.getElementById('stat_atk').value || 0),
            def: Number(document.getElementById('stat_def').value || 0),
            spa: Number(document.getElementById('stat_spa').value || 0),
            spd: Number(document.getElementById('stat_spd').value || 0),
            spe: Number(document.getElementById('stat_spe').value || 0)
        };

        const num = (document.getElementById('numInput')?.value || '').trim() || null;
        const nickname = (document.getElementById('nicknameInput')?.value || '').trim() || null;
        const level = Number(document.getElementById('levelInput')?.value || 0) || null;
        const shinyToggle = document.getElementById('shinyToggle');
        const shiny = !!shinyToggle?.checked;
        const selectedTeraType = document.getElementById('teraTypeSelect').value;
        const teraType = Object.hasOwn(TYPE_META, selectedTeraType) ? selectedTeraType : null;

        // EDITAR
        if (editMode && editingId) {
            const idx = db.findIndex(x => x.id === editingId);
            if (idx !== -1) {
                const old = db[idx];
                const hpRatio = hpRatioOf(old);
                const heldItemNew = window.Bag && window.Bag.equipDiff ? window.Bag.equipDiff(old.heldItem || null, nextHeldId) : (old.heldItem || null);

                db[idx] = {
                    ...old,
                    dexId: pendingBase.dexId,
                    name: pendingBase.name,
                    types: pendingBase.types,
                    sprite: pendingBase.sprite || old.sprite || '',
                    spriteShiny: pendingBase.spriteShiny || old.spriteShiny || '',
                    height: pendingBase.height,
                    weight: pendingBase.weight,
                    moves, ball, nature, gender, ability, heldItem: heldItemNew, stats, num,
                    nickname, level, shiny, teraType,
                    teraActive: !!teraType && old.teraType === teraType && !!old.teraActive
                };

                applyHpRatio(db[idx], hpRatio);

                const linkEditor = document.getElementById('pokemonLinkEditor');
                if (linkEditor?.dataset.pid === editingId) {
                    savePokemonLinks(db[idx], Array.from(linkEditor.querySelectorAll('input:checked'), input => input.value));
                } else {
                    setDirty(true);
                }
                render();
                document.dispatchEvent(new CustomEvent('pokemon-updated', {
                    detail: { id: db[idx].id }
                }));
            }

            editMode = false;
            editingId = null;
            $dialog.close();
            return;
        }

        // AÑADIR
        const heldItemNewAdd = window.Bag && window.Bag.equipDiff ? window.Bag.equipDiff(null, nextHeldId) : null;
        const entry = {
            id: uuid(),
            dexId: pendingBase.dexId,
            name: pendingBase.name,
            types: pendingBase.types,
            sprite: pendingBase.sprite,
            spriteShiny: pendingBase.spriteShiny || '',
            height: pendingBase.height,
            weight: pendingBase.weight,
            moves, ball, nature, gender, ability, heldItem: heldItemNewAdd, stats, num,
            nickname, level,
            inTeam: false,
            teraType, teraActive: false,
            shiny
        };

        const maxHpNew = computeMaxHp(entry);
        entry.hpCurrent = maxHpNew;

        db.push(entry);
        const linkEditor = document.getElementById('pokemonLinkEditor');
        if (linkEditor && !linkEditor.dataset.pid) {
            const selectedIds = Array.from(linkEditor.querySelectorAll('input:checked'), input => input.value);
            const stateSource = db.find(p => p.id === selectedIds[0]) || entry;
            savePokemonLinks(entry, selectedIds, stateSource);
        } else {
            setDirty(true);
        }
        render();
        $dialog.close();
    });
}

// Cierra listas al click fuera
function setupDialogClosers() {
    setupPokemonDialogViewport();
    $dialog.addEventListener('close', () => {
        if (!$dialog.open) resetPokemonSearch();
    });
    document.addEventListener('click', (ev) => {
        const within = el => el && (el === ev.target || el.contains(ev.target));

        document.querySelectorAll('.move-list').forEach(el => {
            if (!within(el) && !within(el.parentElement)) {
                el.hidden = true;
                el.innerHTML = '';
            }
        });

        const ballMatches = document.getElementById('ballMatches');
        const ballInput = document.getElementById('ballInput');
        if (!within(ballMatches) && !within(ballInput)) {
            ballMatches.hidden = true;
            ballMatches.innerHTML = '';
        }

        const natureMatches = document.getElementById('natureMatches');
        const natureInput = document.getElementById('natureInput');
        if (!within(natureMatches) && !within(natureInput)) {
            natureMatches.hidden = true;
            natureMatches.innerHTML = '';
        }

        const aI = document.getElementById('abilityInput');
        const aL = document.getElementById('abilityMatches');
        if (!within(aL) && !within(aI)) {
            aL.hidden = true;
            aL.innerHTML = '';
        }
    });
}

function setupPokemonDialogViewport() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const dialogs = [$dialog, $detailDialog];

    function fitDialogs() {
        for (const dialog of dialogs) {
            const focused = document.activeElement;
            const keyboardVisible = dialog.open && dialog.contains(focused)
                && focused.matches('input:not([type="checkbox"]), textarea, [contenteditable="true"]')
                && window.innerHeight - viewport.height > 100;
            dialog.classList.toggle('pokemon-keyboard-open', keyboardVisible);
            if (!keyboardVisible) {
                dialog.style.removeProperty('--pokemon-dialog-height');
                dialog.style.removeProperty('--pokemon-dialog-top');
                continue;
            }

            dialog.style.setProperty('--pokemon-dialog-top', viewport.offsetTop + 'px');
            dialog.style.setProperty('--pokemon-dialog-height', Math.max(0, viewport.height - 8) + 'px');
            const area = dialog.querySelector('.content').getBoundingClientRect();
            const field = focused.getBoundingClientRect();
            if (field.bottom > area.bottom || field.top < area.top) {
                focused.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        }
    }

    viewport.addEventListener('resize', fitDialogs);
    viewport.addEventListener('scroll', fitDialogs);
    for (const dialog of dialogs) {
        dialog.addEventListener('focusin', fitDialogs);
        dialog.addEventListener('close', fitDialogs);
    }
}
