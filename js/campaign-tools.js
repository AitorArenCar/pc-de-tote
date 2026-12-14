const CAMPAIGN_ALLOWED_ACCOUNTS = new Set(['aitorarencar', 'aitorarencar2']);

let campaignUserKey = '';
let campaignState = null;
let battleActiveId = null;

function campaignAccountAllowed(email) {
    const clean = String(email || '').trim().toLowerCase();
    const localPart = clean.split('@')[0];
    return CAMPAIGN_ALLOWED_ACCOUNTS.has(clean) ||
        CAMPAIGN_ALLOWED_ACCOUNTS.has(localPart);
}

function campaignStorageKey() {
    return `pokebox_campaign_v1_${campaignUserKey || 'guest'}`;
}

function campaignDefaultState() {
    return {
        masterNotes: '',
        encounters: [],
        battle: {
            participants: []
        }
    };
}

function loadCampaignState() {
    if (!campaignUserKey) {
        campaignState = campaignDefaultState();
        return campaignState;
    }
    try {
        const raw = JSON.parse(localStorage.getItem(campaignStorageKey()) || 'null');
        campaignState = raw && typeof raw === 'object'
            ? { ...campaignDefaultState(), ...raw, battle: { participants: [], ...(raw.battle || {}) } }
            : campaignDefaultState();
    } catch {
        campaignState = campaignDefaultState();
    }
    return campaignState;
}

function saveCampaignState() {
    if (!campaignUserKey || !campaignState) return;
    localStorage.setItem(campaignStorageKey(), JSON.stringify(campaignState));
}

function escapeCampaignHtml(value) {
    return escapeHtml(String(value ?? ''));
}

function refreshCampaignVisibility(allowed) {
    document.querySelectorAll('.campaign-feature').forEach(button => {
        button.hidden = !allowed;
    });
}

async function getCampaignUser() {
    try {
        return await window.Supa?.getUser?.();
    } catch {
        return null;
    }
}

function setCampaignUser(user) {
    const email = String(user?.email || '').trim();
    const allowed = !!user && campaignAccountAllowed(email);
    if (allowed) {
        campaignUserKey = String(user.id || email).trim();
        loadCampaignState();
    } else {
        campaignUserKey = '';
        campaignState = campaignDefaultState();
    }
    refreshCampaignVisibility(allowed);
}

function setupCampaignTools() {
    const closeMaster = document.getElementById('closeMasterNotes');
    const closeEncounters = document.getElementById('closeEncounters');
    const closeBattle = document.getElementById('closeBattle');

    closeMaster?.addEventListener('click', () => document.getElementById('masterNotesDialog')?.close());
    closeEncounters?.addEventListener('click', () => document.getElementById('encountersDialog')?.close());
    closeBattle?.addEventListener('click', () => document.getElementById('battleDialog')?.close());

    document.getElementById('sideMasterBtn')?.addEventListener('click', openMasterNotes);
    document.getElementById('sideEncountersBtn')?.addEventListener('click', openEncounters);
    document.getElementById('sideBattleBtn')?.addEventListener('click', openBattle);

    setupEncounterForm();
    setupBattleForm();

    getCampaignUser().then(setCampaignUser);
    window.sb?.auth?.onAuthStateChange((_event, session) => setCampaignUser(session?.user || null));
}

function openMasterNotes() {
    if (!campaignUserKey) return;
    const dialog = document.getElementById('masterNotesDialog');
    const textarea = document.getElementById('masterNotesText');
    textarea.value = campaignState.masterNotes || '';
    dialog.showModal();
}

document.addEventListener('DOMContentLoaded', () => {
    const textarea = document.getElementById('masterNotesText');
    textarea?.addEventListener('input', () => {
        if (!campaignState) return;
        campaignState.masterNotes = textarea.value;
        saveCampaignState();
    });
});

function setupEncounterForm() {
    document.getElementById('addEncounterBtn')?.addEventListener('click', () => {
        if (!campaignUserKey) return;
        const nameInput = document.getElementById('encounterName');
        const outcome = document.getElementById('encounterOutcome');
        const notes = document.getElementById('encounterNotes');
        const name = nameInput.value.trim();
        if (!name) {
            toast('Escribe un nombre o lugar', 'info');
            return;
        }
        campaignState.encounters.unshift({
            id: window.crypto?.randomUUID?.() || `encounter-${Date.now()}`,
            name,
            outcome: outcome.value,
            notes: notes.value.trim(),
            createdAt: new Date().toISOString()
        });
        nameInput.value = '';
        notes.value = '';
        outcome.value = 'pending';
        saveCampaignState();
        renderEncounters();
    });
}

function openEncounters() {
    if (!campaignUserKey) return;
    renderEncounters();
    document.getElementById('encountersDialog')?.showModal();
}

function renderEncounters() {
    const list = document.getElementById('encounterList');
    if (!list) return;
    const labels = {
        pending: 'Pendiente',
        won: 'Resuelto',
        escaped: 'Escapó',
        captured: 'Capturado'
    };
    if (!campaignState.encounters.length) {
        list.innerHTML = '<p class="muted">No hay encuentros registrados.</p>';
        return;
    }
    list.innerHTML = campaignState.encounters.map(encounter => `
        <article class="encounter-card" data-id="${escapeCampaignHtml(encounter.id)}">
            <div>
                <strong>${escapeCampaignHtml(encounter.name)}</strong>
                <span class="encounter-status">${labels[encounter.outcome] || 'Pendiente'}</span>
            </div>
            ${encounter.notes ? `<p>${escapeCampaignHtml(encounter.notes)}</p>` : ''}
            <button type="button" class="btn danger encounter-delete">Eliminar</button>
        </article>
    `).join('');
    list.querySelectorAll('.encounter-delete').forEach(button => {
        button.addEventListener('click', () => {
            const card = button.closest('.encounter-card');
            campaignState.encounters = campaignState.encounters.filter(entry => entry.id !== card.dataset.id);
            saveCampaignState();
            renderEncounters();
        });
    });
}

function battleName(pokemon) {
    if (!pokemon) return '';
    return pokemon.nickname?.trim() ? pokemon.nickname : cap(pokemon.name);
}

function battlePokemonSprite(pokemon) {
    return pokemon ? spriteUrlOf(pokemon) : '';
}

function setupBattleForm() {
    const side = document.getElementById('battleSide');
    const pokemonSelect = document.getElementById('battlePokemonSelect');
    const enemyName = document.getElementById('battleEnemyName');
    const enemySpeed = document.getElementById('battleEnemySpeed');

    function syncBattleInputs() {
        const enemy = side.value === 'enemy';
        pokemonSelect.hidden = enemy;
        enemyName.hidden = !enemy;
        enemySpeed.hidden = !enemy;
        pokemonSelect.innerHTML = db.map(pokemon => `
            <option value="${escapeCampaignHtml(pokemon.id)}">${escapeCampaignHtml(battleName(pokemon))} · Vel. ${Number(pokemon.stats?.spe || 0)}</option>
        `).join('');
    }

    side?.addEventListener('change', syncBattleInputs);
    syncBattleInputs();

    document.getElementById('addBattleParticipant')?.addEventListener('click', async () => {
        if (!campaignUserKey) return;
        const roll = Number(document.getElementById('battleSpeedRoll').value || 0);
        if (side.value === 'enemy') {
            const name = enemyName.value.trim();
            if (!name) {
                toast('Escribe el nombre del enemigo', 'info');
                return;
            }
            let dexId = null;
            let sprite = '';
            try {
                const response = await fetchPokemonCore(name);
                dexId = response.dexId;
                sprite = response.sprite || '';
            } catch {
                sprite = '';
            }
            campaignState.battle.participants.push({
                id: window.crypto?.randomUUID?.() || `enemy-${Date.now()}`,
                side: 'enemy',
                name,
                dexId,
                sprite,
                speed: Number(enemySpeed.value || 0),
                roll,
                total: Number(enemySpeed.value || 0) + roll,
                acted: false
            });
        } else {
            const pokemon = db.find(entry => entry.id === pokemonSelect.value);
            if (!pokemon) {
                toast('Selecciona un Pokémon propio', 'info');
                return;
            }
            campaignState.battle.participants.push({
                id: window.crypto?.randomUUID?.() || `ally-${Date.now()}`,
                side: 'ally',
                pokemonId: pokemon.id,
                name: battleName(pokemon),
                dexId: pokemon.dexId,
                sprite: battlePokemonSprite(pokemon),
                speed: Number(pokemon.stats?.spe || 0),
                roll,
                total: Number(pokemon.stats?.spe || 0) + roll,
                acted: false
            });
        }
        saveCampaignState();
        renderBattle();
    });

    document.getElementById('clearBattleBtn')?.addEventListener('click', () => {
        campaignState.battle.participants = [];
        battleActiveId = null;
        saveCampaignState();
        renderBattle();
    });
}

function openBattle() {
    if (!campaignUserKey) return;
    const select = document.getElementById('battlePokemonSelect');
    if (select) {
        select.innerHTML = db.map(pokemon => `
            <option value="${escapeCampaignHtml(pokemon.id)}">${escapeCampaignHtml(battleName(pokemon))} · Vel. ${Number(pokemon.stats?.spe || 0)}</option>
        `).join('');
    }
    renderBattle();
    document.getElementById('battleDialog')?.showModal();
}

function sortedBattleParticipants() {
    return [...campaignState.battle.participants].sort((a, b) =>
        b.total - a.total || String(a.name).localeCompare(String(b.name), 'es')
    );
}

function linkedBattleForms(participant) {
    if (!participant?.pokemonId) return [];
    const pokemon = db.find(entry => entry.id === participant.pokemonId);
    return pokemon ? linkedPokemon(pokemon) : [];
}

function advanceBattleTurn(participantId) {
    const ordered = sortedBattleParticipants();
    const index = ordered.findIndex(participant => participant.id === participantId);
    if (index < 0) return;
    const participant = ordered[index];
    participant.acted = true;
    const next = ordered.slice(index + 1).find(entry => !entry.acted) ||
        ordered.find(entry => !entry.acted);
    battleActiveId = next?.id || null;
    saveCampaignState();
    renderBattle();
}

function renderBattle() {
    const order = document.getElementById('battleOrder');
    const allies = document.getElementById('battleAllies');
    const enemies = document.getElementById('battleEnemies');
    if (!order || !allies || !enemies) return;

    const participants = sortedBattleParticipants();
    if (!battleActiveId && participants.length) battleActiveId = participants[0].id;

    order.innerHTML = participants.length ? participants.map(participant => `
        <button type="button" class="battle-order-card ${participant.side} ${battleActiveId === participant.id ? 'active' : ''} ${participant.acted ? 'acted' : ''}" data-id="${escapeCampaignHtml(participant.id)}">
            ${participant.sprite ? `<img src="${escapeCampaignHtml(participant.sprite)}" alt="" />` : '<span class="battle-no-icon">?</span>'}
            <span>${escapeCampaignHtml(participant.name)}</span>
            ${participant.side === 'ally' ? `<strong>${participant.total}</strong>` : ''}
        </button>
    `).join('') : '<p class="muted">Añade participantes para crear el orden.</p>';

    order.querySelectorAll('.battle-order-card').forEach(button => {
        button.addEventListener('click', () => {
            battleActiveId = button.dataset.id;
            renderBattle();
        });
    });

    function card(participant) {
        const ownPokemon = participant.side === 'ally'
            ? db.find(entry => entry.id === participant.pokemonId)
            : null;
        const linked = linkedBattleForms(participant);
        const linkedOptions = linked.length > 1 ? linked.map(entry => `
            <option value="${escapeCampaignHtml(entry.id)}">${escapeCampaignHtml(battleName(entry))}</option>
        `).join('') : '';
        return `
            <article class="battle-card ${participant.side} ${battleActiveId === participant.id ? 'active' : ''}" data-id="${escapeCampaignHtml(participant.id)}">
                ${participant.sprite ? `<img src="${escapeCampaignHtml(participant.sprite)}" alt="" />` : '<span class="battle-no-icon">?</span>'}
                <div class="battle-card-name">
                    <strong>${escapeCampaignHtml(participant.name)}</strong>
                    ${participant.side === 'enemy' ? '<span class="muted small">Enemigo</span>' : `<span class="muted small">Vel. ${participant.speed} + dado ${participant.roll} = ${participant.total}</span>`}
                </div>
                ${ownPokemon ? `
                    <button type="button" class="btn battle-detail">Ver ficha</button>
                    ${linkedOptions ? `
                        <select class="battle-linked-select" aria-label="Forma vinculada">${linkedOptions}</select>
                        <button type="button" class="btn battle-linked">Sustituir vinculado</button>
                    ` : ''}
                    <select class="battle-change-select" aria-label="Cambiar Pokémon">
                        ${db.map(entry => `<option value="${escapeCampaignHtml(entry.id)}">${escapeCampaignHtml(battleName(entry))}</option>`).join('')}
                    </select>
                    <button type="button" class="btn battle-change">Cambiar Pokémon</button>
                ` : ''}
                <button type="button" class="btn battle-turn">Terminar turno</button>
                <button type="button" class="btn danger battle-remove">Eliminar</button>
            </article>
        `;
    }

    allies.innerHTML = participants.filter(entry => entry.side === 'ally').map(card).join('') ||
        '<p class="muted">Sin aliados.</p>';
    enemies.innerHTML = participants.filter(entry => entry.side === 'enemy').map(card).join('') ||
        '<p class="muted">Sin enemigos.</p>';

    document.querySelectorAll('.battle-card').forEach(element => {
        const participant = campaignState.battle.participants.find(entry => entry.id === element.dataset.id);
        if (!participant) return;

        element.querySelector('.battle-detail')?.addEventListener('click', () => {
            const pokemon = db.find(entry => entry.id === participant.pokemonId);
            if (pokemon) showDetails(pokemon);
        });

        element.querySelector('.battle-linked')?.addEventListener('click', () => {
            const select = element.querySelector('.battle-linked-select');
            const pokemon = db.find(entry => entry.id === select.value);
            if (!pokemon) return;
            participant.pokemonId = pokemon.id;
            participant.name = battleName(pokemon);
            participant.dexId = pokemon.dexId;
            participant.sprite = battlePokemonSprite(pokemon);
            participant.speed = Number(pokemon.stats?.spe || 0);
            participant.total = participant.speed + participant.roll;
            saveCampaignState();
            renderBattle();
        });

        element.querySelector('.battle-change')?.addEventListener('click', () => {
            const select = element.querySelector('.battle-change-select');
            const pokemon = db.find(entry => entry.id === select.value);
            if (!pokemon) return;
            participant.pokemonId = pokemon.id;
            participant.name = battleName(pokemon);
            participant.dexId = pokemon.dexId;
            participant.sprite = battlePokemonSprite(pokemon);
            participant.speed = Number(pokemon.stats?.spe || 0);
            participant.total = participant.speed + participant.roll;
            participant.acted = true;
            advanceBattleTurn(participant.id);
        });

        element.querySelector('.battle-turn')?.addEventListener('click', () => advanceBattleTurn(participant.id));
        element.querySelector('.battle-remove')?.addEventListener('click', () => {
            campaignState.battle.participants = campaignState.battle.participants.filter(entry => entry.id !== participant.id);
            if (battleActiveId === participant.id) battleActiveId = null;
            saveCampaignState();
            renderBattle();
        });
    });
}
