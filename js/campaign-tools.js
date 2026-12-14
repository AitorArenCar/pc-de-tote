const CAMPAIGN_ALLOWED_ACCOUNTS = new Set(['aitorarencar', 'aitorarencar2']);

let campaignUserKey = '';
let campaignState = null;
let battleActiveId = null;
let selectedMasterNoteId = '';
let campaignReminderDay = '';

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
        masterNotes: [],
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
            ? {
                ...campaignDefaultState(),
                ...raw,
                masterNotes: migrateMasterNotes(raw),
                battle: { participants: [], ...(raw.battle || {}) }
            }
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
    const closeBattle = document.getElementById('closeBattle');

    closeMaster?.addEventListener('click', () => document.getElementById('masterNotesDialog')?.close());
    closeBattle?.addEventListener('click', () => document.getElementById('battleDialog')?.close());

    document.getElementById('sideMasterBtn')?.addEventListener('click', openMasterNotes);
    document.getElementById('sideBattleBtn')?.addEventListener('click', openBattle);

    setupMasterNotes();
    setupBattleForm();

    getCampaignUser().then(setCampaignUser);
    window.sb?.auth?.onAuthStateChange((_event, session) => setCampaignUser(session?.user || null));
    campaignReminderDay = localDateKey();
    setInterval(() => {
        const today = localDateKey();
        if (today === campaignReminderDay) return;
        campaignReminderDay = today;
        if (document.getElementById('masterNotesDialog')?.open &&
            !document.getElementById('masterNotesListView')?.hidden) {
            renderMasterNotesList();
        }
    }, 60 * 1000);
}

function openMasterNotes() {
    if (!campaignUserKey) return;
    const dialog = document.getElementById('masterNotesDialog');
    document.getElementById('newMasterNoteDate').value = localDateKey();
    showMasterNotesList();
    dialog.showModal();
}

function localDateKey(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en', {
        timeZone: 'Atlantic/Canary',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function campaignId() {
    return window.crypto?.randomUUID?.() || `campaign-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function migrateMasterNotes(raw) {
    if (Array.isArray(raw.masterNotes)) {
        return raw.masterNotes
            .filter(note => note && typeof note === 'object')
            .map(note => ({
                id: String(note.id || campaignId()),
                title: String(note.title || ''),
                date: String(note.date || localDateKey()),
                content: String(note.content || ''),
                createdAt: note.createdAt || new Date().toISOString(),
                createdDay: String(note.createdDay || localDateKey(new Date(note.createdAt || Date.now()))),
                reminderEnabled: !!note.reminderEnabled,
                reminderSeenDate: String(note.reminderSeenDate || ''),
                updatedAt: note.updatedAt || note.createdAt || new Date().toISOString()
            }));
    }

    const migrated = [];
    if (raw.masterPages && typeof raw.masterPages === 'object') {
        for (const [date, content] of Object.entries(raw.masterPages)) {
            if (typeof content !== 'string' || !content) continue;
            migrated.push({
                id: campaignId(),
                title: `Notas del ${new Date(`${date}T12:00:00`).toLocaleDateString('es-ES')}`,
                date,
                content,
                createdAt: new Date().toISOString(),
                createdDay: localDateKey(),
                reminderEnabled: false,
                updatedAt: new Date().toISOString()
            });
        }
    } else if (typeof raw.masterNotes === 'string' && raw.masterNotes) {
        migrated.push({
            id: campaignId(),
            title: 'Notas del máster',
            date: localDateKey(),
            content: raw.masterNotes,
            createdAt: new Date().toISOString(),
            createdDay: localDateKey(),
            reminderEnabled: false,
            updatedAt: new Date().toISOString()
        });
    }
    return migrated;
}

function setupMasterNotes() {
    const textarea = document.getElementById('masterNoteText');
    const titleInput = document.getElementById('masterNoteTitle');
    const dateInput = document.getElementById('masterNoteDate');
    const reminderCheckbox = document.getElementById('masterNoteReminder');
    if (!textarea || !titleInput || !dateInput) return;

    RichText.attach(textarea);
    document.getElementById('newMasterNoteBtn')?.addEventListener('click', () => {
        if (!campaignUserKey || !campaignState) return;
        const now = new Date().toISOString();
        const note = {
            id: campaignId(),
            title: 'Nueva nota',
            date: document.getElementById('newMasterNoteDate').value || localDateKey(),
            content: '',
            createdAt: now,
            createdDay: localDateKey(),
            reminderEnabled: false,
            reminderSeenDate: '',
            updatedAt: now
        };
        campaignState.masterNotes.unshift(note);
        saveCampaignState();
        openMasterNote(note.id);
    });

    document.getElementById('backToMasterNotesBtn')?.addEventListener('click', showMasterNotesList);
    document.getElementById('deleteMasterNoteBtn')?.addEventListener('click', () => {
        const note = getSelectedMasterNote();
        if (!note || !confirm('¿Eliminar esta nota?')) return;
        campaignState.masterNotes = campaignState.masterNotes.filter(entry => entry.id !== note.id);
        selectedMasterNoteId = '';
        saveCampaignState();
        showMasterNotesList();
    });

    titleInput.addEventListener('input', saveSelectedMasterNote);
    dateInput.addEventListener('change', () => saveSelectedMasterNote({ dateChanged: true }));
    textarea.addEventListener('input', saveSelectedMasterNote);
    reminderCheckbox?.addEventListener('change', () => {
        const note = getSelectedMasterNote();
        if (!note) return;
        note.reminderEnabled = reminderCheckbox.checked && isMasterNoteReminderEligible(note);
        saveSelectedMasterNote();
    });
}

function getSelectedMasterNote() {
    return campaignState?.masterNotes.find(note => note.id === selectedMasterNoteId) || null;
}

function openMasterNote(noteId) {
    const note = campaignState?.masterNotes.find(entry => entry.id === noteId);
    if (!note) return;
    selectedMasterNoteId = note.id;
    document.getElementById('masterNotesListView').hidden = true;
    document.getElementById('masterNoteEditorView').hidden = false;
    document.getElementById('masterNoteTitle').value = note.title;
    document.getElementById('masterNoteDate').value = note.date;
    const today = localDateKey();
    markMasterNoteReminderSeen(note, today);
    const reminderCheckbox = document.getElementById('masterNoteReminder');
    if (note.reminderEnabled && note.date < today) {
        note.reminderEnabled = false;
    }
    saveCampaignState();
    if (reminderCheckbox) {
        reminderCheckbox.checked = !!note.reminderEnabled;
        reminderCheckbox.disabled = !isMasterNoteReminderEligible(note);
    }
    updateMasterNoteReminderStatus(reminderStatusMessage(note));
    const textarea = document.getElementById('masterNoteText');
    textarea.value = note.content;
    const editor = document.getElementById('masterNoteText-visual');
    if (editor) editor.innerHTML = RichText.render(note.content);
    document.getElementById('masterNoteTitle').focus();
}

function showMasterNotesList() {
    document.getElementById('masterNoteEditorView').hidden = true;
    document.getElementById('masterNotesListView').hidden = false;
    selectedMasterNoteId = '';
    renderMasterNotesList();
}

function saveSelectedMasterNote({
    dateChanged = false
} = {}) {
    if (!campaignUserKey || !campaignState) return;
    const note = getSelectedMasterNote();
    if (!note) return;
    note.title = document.getElementById('masterNoteTitle').value.trim();
    note.date = document.getElementById('masterNoteDate').value || localDateKey();
    note.content = document.getElementById('masterNoteText').value;
    note.updatedAt = new Date().toISOString();
    if (dateChanged && !isMasterNoteReminderEligible(note)) note.reminderEnabled = false;
    const reminderCheckbox = document.getElementById('masterNoteReminder');
    if (reminderCheckbox) {
        reminderCheckbox.disabled = !isMasterNoteReminderEligible(note);
        reminderCheckbox.checked = !!note.reminderEnabled;
    }
    updateMasterNoteReminderStatus(reminderStatusMessage(note));
    saveCampaignState();
}

function isMasterNoteReminderEligible(note, today = localDateKey()) {
    return note.date > today && note.date > note.createdDay;
}

function isMasterNoteReminderPending(note, today = localDateKey()) {
    return !!note.reminderEnabled &&
        note.date === today &&
        note.date > note.createdDay &&
        note.reminderSeenDate !== today;
}

function markMasterNoteReminderSeen(note, today = localDateKey()) {
    if (!isMasterNoteReminderPending(note, today)) return false;
    note.reminderSeenDate = today;
    return true;
}

function updateMasterNoteReminderStatus(message, isError = false) {
    const status = document.getElementById('masterNoteReminderStatus');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('error', isError);
}

function reminderStatusMessage(note) {
    const today = localDateKey();
    if (note.reminderEnabled && note.date === today && note.date > note.createdDay) {
        return note.reminderSeenDate === today
            ? 'Recordatorio visto. El punto rojo ya se ha quitado del listado.'
            : 'Hay un recordatorio para hoy. El punto rojo desaparecerá al abrir esta nota.';
    }
    if (note.reminderEnabled) {
        return 'El día indicado aparecerá un punto rojo en el listado hasta que abras esta nota.';
    }
    if (!isMasterNoteReminderEligible(note, today)) {
        return 'Solo puedes activar el recordatorio para una fecha posterior a hoy y al día de creación de la nota.';
    }
    return 'Activa esta opción para que aparezca un punto rojo en el listado el día indicado.';
}

function masterNotePreview(note) {
    const preview = document.createElement('div');
    preview.innerHTML = RichText.render(note.content);
    return (preview.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140);
}

function renderMasterNotesList() {
    const list = document.getElementById('masterNotesList');
    if (!list || !campaignState) return;
    const notes = campaignState.masterNotes.slice().sort((a, b) =>
        b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt)
    );
    if (!notes.length) {
        list.innerHTML = '<p class="muted master-notes-empty">Todavía no hay notas. Crea una para empezar.</p>';
        return;
    }
    list.innerHTML = notes.map(note => `
        <button type="button" class="master-note-card" data-id="${escapeCampaignHtml(note.id)}">
            <span class="master-note-card-heading">
                <span class="master-note-title-wrap">
                    <strong>${escapeCampaignHtml(note.title || 'Sin título')}</strong>
                    ${isMasterNoteReminderPending(note) ? '<span class="master-note-reminder-dot" role="img" aria-label="Recordatorio pendiente" title="Recordatorio pendiente"></span>' : ''}
                </span>
                <time>${escapeCampaignHtml(new Date(`${note.date}T12:00:00`).toLocaleDateString('es-ES'))}</time>
            </span>
            <span class="master-note-preview">${escapeCampaignHtml(masterNotePreview(note) || 'Sin contenido todavía')}</span>
        </button>
    `).join('');
    list.querySelectorAll('.master-note-card').forEach(button => {
        button.addEventListener('click', () => openMasterNote(button.dataset.id));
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
