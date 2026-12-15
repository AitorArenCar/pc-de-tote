let campaignUserKey = '';
let campaignState = null;
let activeBattleRoom = null;
let campaignBattlesSubscription = null;
let campaignBattleDialogGeneration = 0;
let campaignBattleRooms = [];
let campaignBattleUsers = [];
let pendingBattleInvitees = [];
let battleReturnTo = null;
let battleRoomRequest = 0;
let battleConnection = 'Conectando…';
let battleViewScroll = {};
const battleTasks = new Set();
let battleDetailContext = null;
let selectedMasterNoteId = '';
let masterNotesListScroll = 0;
let campaignReminderDay = '';

function campaignAccountAllowed(email) {
    return !!String(email || '').trim();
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
    const nextUserKey = allowed ? String(user.id || email).trim() : '';
    const changedUser = campaignUserKey !== nextUserKey;
    if (changedUser) {
        resetCampaignBattleSession();
        const dialog = document.getElementById('battleDialog');
        battleReturnTo = null;
        if (dialog?.open) dialog.close();
    }
    if (allowed) {
        campaignUserKey = nextUserKey;
        if (changedUser) loadCampaignState();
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
    document.getElementById('battleDialog')?.addEventListener('close', event => {
        const returnTo = battleReturnTo;
        battleReturnTo = null;
        resetCampaignBattleSession();
        if (event.currentTarget.returnValue !== 'mobile-navigation') returnTo?.();
    });
    document.getElementById('detailDialog')?.addEventListener('close', () => {
        if (!editMode) refreshBattleDetailParticipant();
    });
    document.getElementById('addDialog')?.addEventListener('close', () => {
        if (battleDetailContext) battleDetailContext = null;
    });
    document.addEventListener('pokemon-updated', () => refreshBattleDetailParticipant());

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
    if (dialog.open) return;
    document.getElementById('newMasterNoteDate').value = localDateKey();
    masterNotesListScroll = 0;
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

    RichText.attach(textarea, { toolbarContainer: document.getElementById('masterNoteFormat') });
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
        titleInput.focus({ preventScroll: true });
        titleInput.select();
    });

    document.getElementById('backToMasterNotesBtn')?.addEventListener('click', () => showMasterNotesList(true));
    document.getElementById('deleteMasterNoteBtn')?.addEventListener('click', () => {
        const note = getSelectedMasterNote();
        if (!note || !confirm('¿Eliminar esta nota?')) return;
        campaignState.masterNotes = campaignState.masterNotes.filter(entry => entry.id !== note.id);
        selectedMasterNoteId = '';
        saveCampaignState();
        showMasterNotesList(true);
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
    const listView = document.getElementById('masterNotesListView');
    const editorView = document.getElementById('masterNoteEditorView');
    const back = document.getElementById('backToMasterNotesBtn');
    masterNotesListScroll = listView.scrollTop;
    selectedMasterNoteId = note.id;
    listView.hidden = true;
    editorView.hidden = false;
    back.hidden = false;
    document.getElementById('masterNoteOptions').open = false;
    document.getElementById('masterNoteFormat').open = false;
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
    editorView.scrollTop = 0;
    back.focus({ preventScroll: true });
}

function showMasterNotesList(restoreFocus = false) {
    const previousNoteId = selectedMasterNoteId;
    document.getElementById('masterNoteEditorView').hidden = true;
    document.getElementById('backToMasterNotesBtn').hidden = true;
    const listView = document.getElementById('masterNotesListView');
    listView.hidden = false;
    selectedMasterNoteId = '';
    renderMasterNotesList();
    listView.scrollTop = masterNotesListScroll;
    if (restoreFocus) {
        const noteButton = [...listView.querySelectorAll('.master-note-card')].find(button => button.dataset.id === previousNoteId);
        (noteButton || document.getElementById('newMasterNoteBtn')).focus({ preventScroll: true });
    }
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
                <time datetime="${escapeCampaignHtml(note.date)}">${escapeCampaignHtml(new Date(`${note.date}T12:00:00`).toLocaleDateString('es-ES'))}</time>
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

function battleRealName(pokemon) {
     return cap(pokemon?.name || 'Pokémon');
}

function battleEligiblePokemon(side) {
     if (side === 'master') return db.slice();
     const eligibleIds = new Set();
     db.filter(pokemon => pokemon.inTeam).forEach(pokemon => {
         linkedPokemon(pokemon).forEach(linked => eligibleIds.add(linked.id));
     });
     return db.filter(pokemon => eligibleIds.has(pokemon.id));
}

function battleReplacementOptions(participant, participants) {
     const activePokemonIds = new Set(
         participants
             .filter(entry => entry.id !== participant.id)
             .map(entry => entry.pokemonId)
             .filter(Boolean)
     );
     return battleEligiblePokemon(participant.side).filter(pokemon =>
         pokemon.id !== participant.pokemonId && !activePokemonIds.has(pokemon.id)
     );
}

function battlePokemonFingerprint(pokemon) {
     if (!pokemon) return '';
     const sprite = pokemon.shiny
         ? pokemon.spriteShiny || pokemon.sprite_shiny || pokemon.sprite
         : pokemon.sprite;
     return JSON.stringify({
         name: pokemon.name,
         nickname: pokemon.nickname || '',
         dexId: pokemon.dexId,
         sprite: sprite || '',
         speed: Number(pokemon.stats?.spe || 0)
     });
}

async function refreshBattleDetailParticipant() {
     const context = battleDetailContext;
     if (!context) return;
     battleDetailContext = null;
     const room = activeBattleRoom;
     const participant = campaignState?.battle?.participants?.find(entry => entry.id === context.participantId);
     const pokemon = db.find(entry => entry.id === context.pokemonId);
     if (!room || room.id !== context.roomId || !participant ||
         participant.ownerUserId !== campaignUserKey || !pokemon ||
         context.fingerprint === battlePokemonFingerprint(pokemon)) return;
     try {
         await replaceBattleParticipantPokemon(room.id, participant.id, pokemon, false);
     } catch (error) {
         console.error('Error sincronizando los cambios de la ficha con la batalla', error);
         toast(`No se pudieron actualizar los datos en batalla: ${error.message}`, 'error');
     }
}

async function replaceBattleParticipantPokemon(roomId, participantId, pokemon, keepDetailContext = true) {
     const updatedRoom = await window.Supa.replaceCampaignBattleParticipant(
         roomId,
         participantId,
         pokemon.id
     );
     if (activeBattleRoom?.id !== roomId) return;
     const updatedParticipant = updatedRoom.data?.participants?.find(entry => entry.id === participantId);
     if (keepDetailContext && updatedParticipant) {
         battleDetailContext = {
             roomId,
             participantId,
             pokemonId: pokemon.id,
             fingerprint: battlePokemonFingerprint(pokemon)
         };
     }
     applyBattleRoomUpdate(updatedRoom);
}

function renumberMasterDuplicates(participants) {
     const counts = new Map();
     participants.forEach(participant => {
         if (participant.side !== 'master') return;
         const key = String(participant.dexId || participant.realName || participant.name).toLocaleLowerCase('es');
         const number = (counts.get(key) || 0) + 1;
         counts.set(key, number);
         participant.copyNumber = number;
     });
}

function normalizeBattleParticipants(participants) {
     for (let index = participants.length - 1; index >= 0; index -= 1) {
         const participant = participants[index];
         if (!participant || typeof participant !== 'object' || Array.isArray(participant)) {
             participants.splice(index, 1);
         }
     }
     participants.forEach(participant => {
         if (participant.side !== 'policia' && participant.side !== 'master') {
             participant.side = 'master';
         }
     });
     renumberMasterDuplicates(participants);
}

function battleParticipantLabel(participant) {
     const realName = String(participant.realName || participant.name || 'Pokémon');
     const nickname = String(participant.nickname || '').trim();
     const suffix = participant.side === 'master' ? ` #${Number(participant.copyNumber || 1)}` : '';
     return {
         primary: nickname || `${realName}${suffix}`,
         secondary: nickname ? `${realName}${suffix}` : ''
     };
}

function battleIsMaster() {
     return !!activeBattleRoom && activeBattleRoom.host_user_id === campaignUserKey;
}

function battleAssignedSide(room, userId) {
    const side = room?.team_assignments?.[userId];
    if (side === 'policia' || side === 'master') return side;
    return room?.host_user_id === userId ? 'master' : 'policia';
}

const BATTLE_STATUS_LABELS = {
    sleep: 'Dormido',
    freeze: 'Congelado',
    burn: 'Quemado',
    poison: 'Envenenado',
    toxic: 'Gravemente envenenado',
    paralysis: 'Paralizado'
};

function battleStatusNames(conditions) {
    return conditions.filter(condition => Object.hasOwn(BATTLE_STATUS_LABELS, condition))
        .map(condition => BATTLE_STATUS_LABELS[condition]);
}

function renderBattleStatusNotice(participant, ongoing, cured) {
    const ongoingNames = battleStatusNames(ongoing);
    const curedNames = battleStatusNames(cured);
    if (!ongoingNames.length && !curedNames.length) return;
    const name = battleParticipantLabel(participant).primary;
    const notice = battleElement('battleStatusNotice');
    battleElement('battleStatusNoticeTitle').textContent = curedNames.length
        ? `${name} se ha curado`
        : `${name} sigue bajo estos estados`;
    const messages = [];
    if (curedNames.length) messages.push(`Estados curados: ${curedNames.join(', ')}.`);
    if (ongoingNames.length) messages.push(`Estados que siguen activos: ${ongoingNames.join(', ')}.`);
    battleElement('battleStatusNoticeBody').replaceChildren(...messages.map(message => {
        const paragraph = document.createElement('p');
        paragraph.textContent = message;
        return paragraph;
    }));
    notice.showModal();
}

function battleOwnedParticipant(roomId, participantId, pokemonId) {
    if (activeBattleRoom?.id !== roomId) return null;
    return campaignState?.battle?.participants.find(participant =>
        participant.id === participantId && participant.pokemonId === pokemonId &&
        participant.ownerUserId === campaignUserKey);
}

async function changeBattlePokemonStatModifier(roomId, participantId, pokemonId, stat, delta) {
    if (!BATTLE_MODIFIABLE_STATS.includes(stat) || ![-1, 1].includes(delta)) return;
    if (!battleOwnedParticipant(roomId, participantId, pokemonId)) {
        throw new Error('Este Pokémon ya no está en la sala.');
    }

    const currentModifier = battlePokemonStatModifiers(activeBattleRoom, participantId, pokemonId)[stat];
    const updatedRoom = await window.Supa.setCampaignBattleStatStage(
        roomId, participantId, pokemonId, stat, currentModifier, currentModifier + delta
    );
    applyBattleRoomUpdate(updatedRoom);
}

function battleOrderParticipants(participants, room) {
    const entries = room?.data?.statStages
        ? participants.map(participant => battleParticipantWithEffectiveSpeed(participant, room))
        : [...participants];
    return entries.sort((a, b) =>
        Number(b.total || 0) - Number(a.total || 0) ||
        String(a.nickname || a.realName || a.name).localeCompare(String(b.nickname || b.realName || b.name), 'es')
    );
}

function battleTurnState(room, orderedParticipants) {
    const data = room?.data || {};
    const completed = new Set(Array.isArray(data.actedParticipantIds) ? data.actedParticipantIds : []);
    const pending = orderedParticipants.filter(participant => !completed.has(participant.id));
    const startNewRound = orderedParticipants.length > 0 && !pending.length;
    const available = startNewRound ? orderedParticipants : pending;
    const current = pending.find(participant => participant.id === data.turnParticipantId) || available[0];
    const next = available.find(participant => participant.id !== current?.id) || orderedParticipants[0];
    const round = Number(data.turnRound);
    const sequence = Number(data.turnSequence);
    return {
        round: (Number.isSafeInteger(round) && round > 0 ? round : 1) + Number(startNewRound),
        sequence: Number.isSafeInteger(sequence) && sequence >= 0 ? sequence : 0,
        acted: startNewRound ? new Set() : completed,
        current,
        next: orderedParticipants.length > 1 ? next : undefined
    };
}

function battleCanAdvanceTurn(room, userId, currentParticipant) {
    return !!userId && !!currentParticipant &&
        (room?.host_user_id === userId || currentParticipant.ownerUserId === userId);
}

function battleSpeedDoubles(participant, participants) {
    const speed = Number(participant.total);
    if (!Number.isFinite(speed)) return [];
    return participants.filter(other => {
        const otherSpeed = Number(other.total);
        return other.id !== participant.id &&
            Number.isFinite(otherSpeed) &&
            otherSpeed > 0 &&
            speed > otherSpeed &&
            speed >= otherSpeed * 2;
    });
}

const battleElement = id => document.getElementById(id);

function showBattleView(view, { focus = true, restore = true } = {}) {
    const dialog = battleElement('battleDialog');
    if (!dialog) return;
    const content = dialog.querySelector('.battle-content');
    battleViewScroll[dialog.dataset.view] = content.scrollTop;
    dialog.dataset.view = view;
    dialog.querySelectorAll('[data-battle-view]').forEach(section => {
        section.hidden = section.dataset.battleView !== view;
    });
    const title = battleElement('battleDialogTitle');
    title.textContent = {
        lobby: 'Batallas',
        room: 'Batalla',
        create: 'Crear sala',
        prepare: battleIsMaster() ? 'Gestionar batalla' : 'Preparar batalla',
        team: 'Equipo activo'
    }[view];
    const back = battleElement('battleViewBack');
    back.hidden = view === 'lobby';
    back.textContent = view === 'room' || view === 'create' ? 'Salas' : 'Atrás';
    content.scrollTop = restore ? (battleViewScroll[view] || 0) : 0;
    if (focus) title.focus({ preventScroll: true });
}

function renderBattleInvitees() {
    const list = battleElement('battleInviteeList');
    const createButton = battleElement('createBattleBtn');
    if (!list || !createButton) return;
    list.innerHTML = pendingBattleInvitees.map(player =>
        `<span class="battle-invitee">${escapeCampaignHtml(player.email)}</span>`
    ).join('');
    createButton.disabled = pendingBattleInvitees.length === 0 || battleTasks.has('create');
    createButton.textContent = battleTasks.has('create') ? 'Creando…' : 'Crear sala';
}

async function loadBattlePlayers() {
    const generation = campaignBattleDialogGeneration;
    const status = battleElement('battlePlayersStatus');
    if (status) status.textContent = 'Cargando jugadores…';
    try {
        const users = await window.Supa.listUsers();
        if (generation !== campaignBattleDialogGeneration) return;
        const eligibleById = new Map(users
            .filter(user => user?.id && String(user.id) !== campaignUserKey && campaignAccountAllowed(user.email))
            .map(user => [String(user.id), user]));
        campaignBattleUsers = [...eligibleById.values()]
            .sort((a, b) => String(a.email).localeCompare(String(b.email), 'es'));
        const picker = battleElement('battlePlayerSelect');
        if (picker) picker.innerHTML = campaignBattleUsers.map(user => `
            <label class="battle-player-option">
                <input type="checkbox" value="${escapeCampaignHtml(user.id)}">
                <span>${escapeCampaignHtml(user.email)}</span>
            </label>
        `).join('');
        if (status) status.textContent = campaignBattleUsers.length ? '' : 'No hay jugadores disponibles.';
        if (battleIsMaster()) renderBattleAssignments();
    } catch (error) {
        if (generation !== campaignBattleDialogGeneration) return;
        if (status) status.textContent = `No se pudieron cargar los jugadores. ${error.message}`;
        console.error('Error cargando jugadores para batalla', error);
    }
}

function renderBattleRooms() {
    const list = battleElement('battleRoomList');
    if (!list) return;
    if (!campaignBattleRooms.length) {
        list.innerHTML = '<p class="muted">No hay salas activas.</p>';
        return;
    }
    const ordered = [...campaignBattleRooms].sort((a, b) =>
        Number(a.host_user_id === campaignUserKey) - Number(b.host_user_id === campaignUserKey));
    list.innerHTML = ordered.map(room => {
        const isHost = room.host_user_id === campaignUserKey;
        return `
            <button type="button" class="battle-room-entry" data-room-id="${escapeCampaignHtml(room.id)}">
                <span>
                    <strong>${isHost ? 'Sala propia' : 'Invitación a batalla'}</strong>
                    <small>Máster: ${escapeCampaignHtml(room.host_email || 'Jugador anfitrión')}</small>
                </span>
                <span class="battle-live-indicator">Activa</span>
            </button>
        `;
    }).join('');
    list.querySelectorAll('button[data-room-id]').forEach(button => {
        button.addEventListener('click', () => {
            const room = campaignBattleRooms.find(entry => entry.id === button.dataset.roomId);
            if (room) openBattleRoom(room);
        });
    });
}

async function refreshCampaignBattleRooms() {
    const request = ++battleRoomRequest;
    const generation = campaignBattleDialogGeneration;
    const rooms = await window.Supa.listCampaignBattles();
    if (request !== battleRoomRequest || generation !== campaignBattleDialogGeneration) return [];
    campaignBattleRooms = rooms;
    renderBattleRooms();
    if (typeof updateSocialRooms === 'function') updateSocialRooms(campaignUserKey, rooms);
    return rooms;
}

async function refreshCurrentBattleRoom() {
    const rooms = await refreshCampaignBattleRooms();
    const current = rooms.find(room => room.id === activeBattleRoom?.id);
    if (current) applyBattleRoomUpdate(current);
}

function renderBattleConnection() {
    const status = battleElement('battleRoomStatus');
    if (!status || !activeBattleRoom) return;
    const side = battleAssignedSide(activeBattleRoom, campaignUserKey);
    const team = side === 'policia' ? 'Policía' : side === 'master' ? 'Máster' : 'Sin asignar';
    status.textContent = `${battleConnection} · Tu equipo: ${team}`;
}

function renderBattleRoom() {
   const addControls = battleElement('battleAddControls');
   const assignmentControls = battleElement('battleAssignmentControls');
   const readOnlyMessage = battleElement('battleReadOnlyMessage');
   if (!addControls || !activeBattleRoom || !campaignState) return;
   const isMaster = battleIsMaster();
   const assignedSide = battleAssignedSide(activeBattleRoom, campaignUserKey);
   const participants = campaignState.battle.participants || [];
   normalizeBattleParticipants(participants);
   assignmentControls.hidden = !isMaster;
   addControls.hidden = assignedSide !== 'policia' && assignedSide !== 'master';
   readOnlyMessage.hidden = !addControls.hidden;
   if (addControls.hidden) {
       readOnlyMessage.textContent = isMaster
           ? 'Asígnate un equipo para añadir tus Pokémon.'
           : 'El Máster aún no te ha asignado un equipo.';
   }
   battleElement('battleActions').hidden = !isMaster;
   battleElement('openBattlePreparation').textContent = isMaster ? 'Gestionar' : 'Preparar';
   renderBattleConnection();
   if (isMaster) renderBattleAssignments();
   renderBattlePokemonSelect();
   const list = document.getElementById('battleOrder');
   if (!list) return;
   const ordered = battleOrderParticipants(participants, activeBattleRoom);
   const turn = battleTurnState(activeBattleRoom, ordered);
   const roundStatus = battleElement('battleRoundStatus');
   if (roundStatus) {
       roundStatus.hidden = !ordered.length;
       roundStatus.textContent = `Ronda ${turn.round}`;
   }
   const nextTurnButton = document.getElementById('nextBattleTurn');
   if (nextTurnButton) {
       const canAdvance = battleCanAdvanceTurn(activeBattleRoom, campaignUserKey, turn.current);
       const available = !!turn.next && canAdvance;
       nextTurnButton.hidden = !available;
       nextTurnButton.disabled = !available || battleTasks.has('turn');
       nextTurnButton.title = ordered.length < 2
           ? 'La batalla necesita al menos dos Pokémon'
           : canAdvance ? 'Avanzar al siguiente turno' : 'Solo puedes avanzar el turno de tus Pokémon';
   }
   list.innerHTML = ordered.length ? ordered.map((participant, index) => {
       const side = participant.side === 'policia' ? 'policia' : 'master';
       const label = battleParticipantLabel({ ...participant, side });
       const displayName = label.primary;
       const canApplyStatus = participant.ownerUserId !== campaignUserKey && side !== assignedSide;
       const statuses = activeBattleRoom.data?.participantStatuses?.[participant.id];
       const conditions = Array.isArray(statuses)
           ? statuses.filter(condition => Object.hasOwn(BATTLE_STATUS_LABELS, condition))
           : [];
       const statusIcons = conditions.length ? `
           <span class="battle-status-dots">${conditions.map(condition => `
               <span class="battle-status-dot" data-condition="${condition}" role="img"
                   title="${BATTLE_STATUS_LABELS[condition]}" aria-label="${BATTLE_STATUS_LABELS[condition]}">${condition === 'toxic' ? '×' : ''}</span>
           `).join('')}</span>` : '';
       const detailsLabel = [`Ver ficha de ${displayName}`, ...battleStatusNames(conditions)].join('. ');
       const sideLabel = side === 'policia' ? 'Policía' : 'Máster';
       const isFirst = index === 0;
       const isCurrentTurn = participant.id === turn.current?.id;
       const turnMarker = isCurrentTurn ? '<span class="battle-turn-marker">Turno actual</span>'
           : turn.acted.has(participant.id) ? '<span class="battle-acted-marker">Ya actuó</span>' : '';
       const image = participant.sprite
           ? `<img src="${escapeCampaignHtml(participant.sprite)}" alt="" loading="lazy" />`
           : '<span class="battle-no-icon" aria-hidden="true">?</span>';
       const doubledTargets = battleSpeedDoubles(participant, ordered);
       const doubledNames = doubledTargets.map(target => battleParticipantLabel(target).primary);
       const speedBubbles = doubledTargets.length ? `
           <span class="battle-speed-doubles"
               role="img"
               title="Duplica o supera el doble de velocidad de ${escapeCampaignHtml(doubledNames.join(', '))}"
               aria-label="Duplica o supera el doble de velocidad de ${escapeCampaignHtml(doubledNames.join(', '))}">
               ${doubledTargets.map(target => target.sprite
                   ? `<span class="battle-speed-double-bubble"><img src="${escapeCampaignHtml(target.sprite)}" alt="" loading="lazy" /></span>`
                   : '<span class="battle-speed-double-bubble battle-speed-double-empty" aria-hidden="true">?</span>'
               ).join('')}
           </span>
       ` : '';
       const pokemon = participant.ownerUserId === campaignUserKey
           ? db.find(entry => entry.id === participant.pokemonId)
           : null;
       const baseSpeed = Number(participant.baseSpeed ?? participant.speed ?? 0);
       const roll = Number(participant.roll || 0);
       const modifier = participant.speedModifier;
       const speedModifier = modifier ? formatBattleStatModifier(modifier) : '';
       const speedHtml = `
           <span class="battle-card-speed" aria-label="Velocidad total ${Number(participant.total || 0)}; base ${baseSpeed} más dado ${roll}${modifier ? ', modificador ' + speedModifier : ''}">
               <strong>${Number(participant.total || 0)}</strong>
               <small>${baseSpeed} + ${roll}${modifier ? ` <b class="battle-speed-${modifier > 0 ? 'bonus' : 'penalty'}">${speedModifier}</b>` : ''}</small>
               ${speedBubbles}
           </span>`;
       const detailsButton = pokemon
           ? `<button type="button" class="battle-card-open" data-id="${escapeCampaignHtml(participant.id)}" aria-label="${escapeCampaignHtml(detailsLabel)}">
               ${image}
               <span class="battle-card-name">
                   <span class="battle-side-label${isFirst ? ' battle-first-marker' : ''}">${isFirst ? '1.º · ' : ''}${sideLabel}</span>
                   ${turnMarker}
                   <strong>${escapeCampaignHtml(label.primary)}</strong>
                   ${label.secondary ? `<small>${escapeCampaignHtml(label.secondary)}</small>` : ''}
                   ${statusIcons}
               </span>
               ${speedHtml}
           </button>`
           : `<div class="battle-card-info">
               ${image}
               <span class="battle-card-name">
                   <span class="battle-side-label${isFirst ? ' battle-first-marker' : ''}">${isFirst ? '1.º · ' : ''}${sideLabel}</span>
                   ${turnMarker}
                   <strong>${escapeCampaignHtml(label.primary)}</strong>
                   ${label.secondary ? `<small>${escapeCampaignHtml(label.secondary)}</small>` : ''}
                   ${statusIcons}
               </span>
               ${speedHtml}
           </div>`;
       return `
           <article class="battle-card ${side}${isFirst ? ' is-first' : ''}${isCurrentTurn ? ' is-current-turn' : ''}" data-id="${escapeCampaignHtml(participant.id)}">
               ${detailsButton}
               <div class="battle-card-actions">
                   ${canApplyStatus ? `<button type="button" class="btn battle-status-open" data-id="${escapeCampaignHtml(participant.id)}" aria-label="Aplicar estado a ${escapeCampaignHtml(displayName)}">Estado</button>` : ''}
                   ${isMaster || participant.ownerUserId === campaignUserKey ? `<button type="button" class="battle-remove" data-id="${escapeCampaignHtml(participant.id)}" aria-label="Quitar ${escapeCampaignHtml(displayName)}"${battleTasks.has(`remove:${participant.id}`) ? ' disabled' : ''}>×</button>` : ''}
               </div>
           </article>
       `;
   }).join('') : '<p class="muted">Añade Pokémon para crear el orden de velocidad.</p>';
   list.querySelectorAll('.battle-card-open').forEach(button => {
       button.addEventListener('click', () => {
           const participant = campaignState.battle.participants.find(entry => entry.id === button.dataset.id);
           const pokemon = participant && db.find(entry => entry.id === participant.pokemonId);
           if (!participant || !pokemon) return;
           battleDetailContext = {
               roomId: activeBattleRoom.id,
               participantId: participant.id,
               pokemonId: pokemon.id,
               fingerprint: battlePokemonFingerprint(pokemon)
           };
           const roomId = activeBattleRoom.id;
           const detailOptions = {
               getStatModifiers: pokemonId => battleOwnedParticipant(roomId, participant.id, pokemonId)
                   ? battlePokemonStatModifiers(activeBattleRoom, participant.id, pokemonId)
                   : {},
               onStatModifierChange: (stat, delta, pokemonId) => changeBattlePokemonStatModifier(
                   roomId, participant.id, pokemonId, stat, delta
               ),
               getBattleReplacementOptions: () => {
                   const participants = campaignState?.battle?.participants || [];
                   const current = participants.find(entry => entry.id === participant.id);
                   return current
                       ? battleReplacementOptions(current, participants)
                       : [];
               },
               onBattleReplace: target => replaceBattleParticipantPokemon(
                   roomId,
                   participant.id,
                   target
               ),
               onLinkedPokemonChange: async (_source, target) => {
                   const participants = campaignState?.battle?.participants || [];
                   const current = participants.find(entry => entry.id === participant.id);
                   if (!current || !battleReplacementOptions(current, participants)
                       .some(entry => entry.id === target.id)) {
                       throw new Error('Ese Pokémon ya está en la batalla o no está disponible en tu equipo');
                   }
                   await replaceBattleParticipantPokemon(roomId, participant.id, target);
               }
           };
           showDetails(pokemon, { battle: detailOptions });
       });
   });
   list.querySelectorAll('.battle-remove').forEach(button => {
       button.addEventListener('click', async () => {
           const room = activeBattleRoom;
           if (!room || button.disabled) return;
           const task = `remove:${button.dataset.id}`;
           if (battleTasks.has(task)) return;
           battleTasks.add(task);
           button.disabled = true;
           try {
               const updatedRoom = await window.Supa.removeCampaignBattleParticipant(room.id, button.dataset.id);
               applyBattleRoomUpdate(updatedRoom);
           } catch (error) {
               console.error('Error quitando un Pokémon de la batalla', error);
               toast(`No se pudo quitar el Pokémon: ${error.message}`, 'error');
           } finally {
               battleTasks.delete(task);
               button.disabled = false;
               document.querySelectorAll('.battle-remove').forEach(remove => {
                   if (remove.dataset.id === button.dataset.id) remove.disabled = false;
               });
           }
       });
   });
}

function renderBattlePokemonSelect() {
    const select = battleElement('battlePokemonSelect');
    if (!select) return;
    const side = activeBattleRoom ? battleAssignedSide(activeBattleRoom, campaignUserKey) : '';
    const options = side ? battleEligiblePokemon(side) : [];
    const selected = select.value;
    select.replaceChildren(...options.map(pokemon => new Option(
        pokemon.nickname?.trim()
            ? `${battleName(pokemon)} · ${battleRealName(pokemon)}`
            : battleRealName(pokemon),
        pokemon.id
    )));
    if (options.some(pokemon => String(pokemon.id) === selected)) select.value = selected;
    if (!options.length) select.add(new Option('No hay Pokémon disponibles', ''));
    select.disabled = !options.length;
    battleElement('battleNoPokemon').hidden = side !== 'policia' || options.length > 0;
    const addButton = battleElement('addBattleParticipant');
    addButton.hidden = !side;
    addButton.disabled = !options.length || !activeBattleRoom || battleTasks.has('add');
}

function renderBattleAssignments() {
    const list = document.getElementById('battleAssignments');
    if (!list || !activeBattleRoom) return;
    const userIds = [activeBattleRoom.host_user_id, ...(activeBattleRoom.member_user_ids || [])];
    const edits = new Map([...list.querySelectorAll('select[data-user-id]')]
        .filter(select => select.value !== select.dataset.savedSide)
        .map(select => [select.dataset.userId, select.value]));
    const activeControl = list.contains(document.activeElement) ? document.activeElement.dataset.userId : '';
    list.innerHTML = userIds.map(userId => {
        const user = campaignBattleUsers.find(entry => String(entry.id) === String(userId));
        const email = userId === activeBattleRoom.host_user_id
            ? activeBattleRoom.host_email || user?.email || 'Máster'
            : user?.email || String(userId);
        const savedSide = battleAssignedSide(activeBattleRoom, userId);
        const side = edits.get(String(userId)) || savedSide;
        return `
            <label class="battle-assignment-row">
                <span>${escapeCampaignHtml(email)}</span>
                <select data-user-id="${escapeCampaignHtml(userId)}" data-saved-side="${escapeCampaignHtml(savedSide)}" aria-label="Equipo de ${escapeCampaignHtml(email)}">
                    <option value="policia" ${side === 'policia' ? 'selected' : ''}>Policía</option>
                    <option value="master" ${side === 'master' ? 'selected' : ''}>Máster</option>
                </select>
            </label>
        `;
    }).join('');
    if (activeControl) {
        [...list.querySelectorAll('select[data-user-id]')]
            .find(select => select.dataset.userId === activeControl)?.focus({ preventScroll: true });
    }
}

function openBattleRoom(room) {
    if (room.host_user_id !== campaignUserKey && !room.member_user_ids?.includes(campaignUserKey)) {
        toast('No tienes acceso a esta batalla', 'error');
        return;
    }
    const previousRoomId = activeBattleRoom?.id;
    if (previousRoomId !== room.id) {
        const assignments = battleElement('battleAssignments');
        if (assignments) assignments.replaceChildren();
        battleElement('battleActions').open = false;
        battleElement('battleSpeedRoll').value = '0';
        delete battleViewScroll.room;
        delete battleViewScroll.prepare;
    }
    activeBattleRoom = room;
    applyBattleRoomUpdate(room);
    showBattleView('room', { restore: previousRoomId === room.id });
    if (typeof markSocialRoomVisited === 'function') markSocialRoomVisited(room.id);
}

function applyBattleRoomUpdate(room) {
    if (!room || activeBattleRoom?.id !== room.id || !battleElement('battleDialog')?.open) return;
    if (room.updated_at && activeBattleRoom.updated_at && room.updated_at < activeBattleRoom.updated_at) return;
    activeBattleRoom = room;
    campaignState.battle = {
        participants: Array.isArray(room.data?.participants)
            ? room.data.participants.filter(participant =>
                participant && typeof participant === 'object' && !Array.isArray(participant))
            : []
    };
    renderBattleRoom();
    document.querySelector('#detailDialog[open] .pokemon-stats-block')
        ?.dispatchEvent(new Event('battle-stat-modifiers-change'));
}

async function handleCampaignBattleEvent(payload) {
    if (!campaignUserKey || !battleElement('battleDialog')?.open) return;
    const room = payload.new || payload.old || {};
    if (payload.eventType === 'INSERT' && room.host_user_id !== campaignUserKey) {
        toast('Te han invitado a una batalla', 'info');
    }
    if (activeBattleRoom?.id === room.id) {
        if (room.status === 'closed') {
            activeBattleRoom = null;
            showBattleView('lobby');
            toast('El Máster cerró la sala', 'info');
        } else {
            applyBattleRoomUpdate(room);
        }
    }
    try {
        await refreshCampaignBattleRooms();
    } catch (error) {
        console.error('Error actualizando salas de batalla', error);
    }
}

async function startCampaignBattleSubscription() {
    if (campaignBattlesSubscription) return;
    const generation = campaignBattleDialogGeneration;
    const stillOpen = () => generation === campaignBattleDialogGeneration && battleElement('battleDialog')?.open;
    const subscription = await window.Supa.subscribeCampaignBattles(
        handleCampaignBattleEvent,
        error => {
            if (!stillOpen()) return;
            battleConnection = 'Conexión interrumpida';
            renderBattleConnection();
            toast(`Se perdió la conexión en directo. ${error.message}`, 'error');
        }
    );
    if (!stillOpen()) {
        subscription.ready.catch(() => {});
        await subscription.unsubscribe();
        return;
    }
    campaignBattlesSubscription = subscription;
    try {
        await subscription.ready;
    } catch (error) {
        if (campaignBattlesSubscription === subscription) campaignBattlesSubscription = null;
        await subscription.unsubscribe();
        if (stillOpen()) throw error;
        return;
    }
    if (!stillOpen()) return;
    battleConnection = 'En directo';
    renderBattleConnection();
    await refreshCurrentBattleRoom();
}

async function createSharedBattle() {
    if (!campaignUserKey || !pendingBattleInvitees.length || battleTasks.has('create')) return;
    const generation = campaignBattleDialogGeneration;
    const invitees = pendingBattleInvitees.map(player => player.id);
    const teamAssignments = Object.fromEntries([
        [campaignUserKey, 'master'],
        ...invitees.map(userId => [userId, 'policia'])
    ]);
    battleTasks.add('create');
    renderBattleInvitees();
    const fields = battleElement('battleCreateFields');
    fields.disabled = true;
    try {
        const room = await window.Supa.createCampaignBattle(invitees, teamAssignments);
        if (generation !== campaignBattleDialogGeneration) return;
        pendingBattleInvitees = [];
        battleElement('battlePlayerSelect').querySelectorAll('input').forEach(input => { input.checked = false; });
        if (battleElement('battleDialog').dataset.view === 'create') openBattleRoom(room);
        else toast('Sala creada', 'success');
        await refreshCampaignBattleRooms();
    } catch (error) {
        console.error('Error creando la sala de batalla', error);
        toast(`No se pudo completar la creación de la sala. ${error.message}`, 'error');
    } finally {
        fields.disabled = false;
        battleTasks.delete('create');
        renderBattleInvitees();
    }
}

async function saveBattleAssignments() {
    if (!battleIsMaster() || !campaignState || battleTasks.has('assign')) return;
    const list = battleElement('battleAssignments');
    const button = battleElement('saveBattleAssignments');
    const assignments = Object.fromEntries(
        [...list.querySelectorAll('select[data-user-id]')].map(select => [select.dataset.userId, select.value])
    );
    if (Object.values(assignments).some(side => side !== 'policia' && side !== 'master')) {
        toast('Selecciona un equipo válido para cada jugador', 'info');
        return;
    }
    battleTasks.add('assign');
    button.disabled = true;
    try {
        const updatedRoom = await window.Supa.setCampaignBattleTeams(activeBattleRoom.id, assignments);
        applyBattleRoomUpdate(updatedRoom);
        toast('Equipos actualizados', 'success');
    } catch (error) {
        console.error('Error guardando los equipos de batalla', error);
        toast(`No se pudieron guardar los equipos. ${error.message}`, 'error');
    } finally {
        battleTasks.delete('assign');
        button.disabled = false;
    }
}

async function closeSharedBattle() {
    if (!battleIsMaster() || battleTasks.has('close')) return;
    if (!confirm('¿Cerrar esta sala para todos los participantes?')) return;
    const roomId = activeBattleRoom.id;
    const closeButton = battleElement('closeSharedBattleBtn');
    closeButton.disabled = true;
    battleTasks.add('close');
    try {
        await window.Supa.closeCampaignBattle(roomId);
        if (activeBattleRoom?.id === roomId) {
            activeBattleRoom = null;
            showBattleView('lobby');
        }
        await refreshCampaignBattleRooms();
    } catch (error) {
        console.error('Error cerrando la sala de batalla', error);
        toast(`No se pudo cerrar la sala. ${error.message}`, 'error');
    } finally {
        battleTasks.delete('close');
        closeButton.disabled = false;
    }
}

async function openBattle({ roomId = '', returnTo = null } = {}) {
    if (!campaignUserKey) {
        const user = await getCampaignUser();
        if (user) setCampaignUser(user);
    }
    if (!campaignUserKey) {
        returnTo?.();
        return;
    }
    const dialog = battleElement('battleDialog');
    if (!dialog || dialog.open) return;
    battleReturnTo = returnTo;
    battleConnection = 'Conectando…';
    const generation = ++campaignBattleDialogGeneration;
    const list = battleElement('battleRoomList');
    list.innerHTML = '<p class="muted" role="status">Cargando salas…</p>';
    dialog.showModal();
    showBattleView('lobby', { restore: false });
    loadBattlePlayers();
    try {
        const rooms = await refreshCampaignBattleRooms();
        if (generation !== campaignBattleDialogGeneration || !dialog.open) return;
        if (roomId) {
            const room = rooms.find(entry => entry.id === roomId);
            if (room) openBattleRoom(room);
            else toast('Esta sala ya no está disponible.', 'info');
        }
    } catch (error) {
        if (generation !== campaignBattleDialogGeneration) return;
        console.error('Error cargando salas de batalla', error);
        list.innerHTML = '<p class="muted">No se pudieron cargar las salas.</p>';
    }
    if (generation !== campaignBattleDialogGeneration || !dialog.open) return;
    try {
        await startCampaignBattleSubscription();
    } catch (error) {
        if (generation !== campaignBattleDialogGeneration || !dialog.open) return;
        battleConnection = 'Sin conexión en directo';
        renderBattleConnection();
        console.error('Error conectando a tiempo real con las batallas', error);
        toast(`No se pudo conectar a las batallas en directo. ${error.message}`, 'error');
    }
}

function resetCampaignBattleSession() {
    campaignBattleDialogGeneration += 1;
    const subscription = campaignBattlesSubscription;
    campaignBattlesSubscription = null;
    if (subscription?.unsubscribe) {
        subscription.unsubscribe().catch(error => console.error('Error cerrando la suscripción de batalla', error));
    }
    activeBattleRoom = null;
    battleDetailContext = null;
    campaignBattleRooms = [];
    campaignBattleUsers = [];
    pendingBattleInvitees = [];
    battleViewScroll = {};
    document.querySelectorAll?.('#battlePlayerSelect input').forEach(input => { input.checked = false; });
    const lobby = battleElement('battleLobby');
    const view = battleElement('battleRoomView');
    if (lobby) lobby.hidden = false;
    if (view) view.hidden = true;
    renderBattleRooms();
    renderBattleInvitees();
}

function renderBattleTeam() {
    const list = battleElement('battleTeamPokemon');
    const count = teamCount();
    battleElement('battleTeamCount').textContent = `${count} de 6 en el equipo activo`;
    list.innerHTML = db.length ? db.map(pokemon => `
        <button type="button" class="btn battle-team-option" data-pokemon-id="${escapeCampaignHtml(pokemon.id)}"
                aria-pressed="${!!pokemon.inTeam}">
            ${teamIconSVG(pokemon.inTeam)}
            <span>${escapeCampaignHtml(battleName(pokemon))}</span>
        </button>
    `).join('') : '<p class="muted">La caja está vacía. Añade un Pokémon a la caja antes de preparar el equipo.</p>';
}

function backInBattle() {
    const view = battleElement('battleDialog').dataset.view;
    if (view === 'team') {
        renderBattlePokemonSelect();
        showBattleView('prepare');
    } else if (view === 'prepare') {
        showBattleView('room');
    } else if (view === 'lobby') {
        battleElement('battleDialog').close();
    } else {
        activeBattleRoom = null;
        showBattleView('lobby');
    }
}

function setupBattleForm() {
    const dialog = battleElement('battleDialog');
    if (!dialog) return;
    const statusDialog = battleElement('battleStatusDialog');
    const statusForm = battleElement('battleStatusForm');
    const statusError = battleElement('battleStatusError');
    const applyStatus = battleElement('applyBattleStatus');
    const conditions = battleElement('battleStatusCondition');
    conditions.replaceChildren(...Object.entries(BATTLE_STATUS_LABELS)
        .map(([value, name]) => new Option(name, value)));
    battleElement('cancelBattleStatus').addEventListener('click', () => statusDialog.close());
    let statusTarget;
    battleElement('battleOrder').addEventListener('click', event => {
        const button = event.target.closest('.battle-status-open');
        const participant = button && campaignState?.battle?.participants.find(entry => entry.id === button.dataset.id);
        if (!participant || !activeBattleRoom || applyStatus.disabled) return;
        statusTarget = { roomId: activeBattleRoom.id, id: participant.id, pokemonId: participant.pokemonId };
        statusForm.reset();
        statusError.hidden = true;
        battleElement('battleStatusTitle').textContent = `Aplicar estado a ${battleParticipantLabel(participant).primary}`;
        statusDialog.showModal();
    });
    statusForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!statusTarget || applyStatus.disabled) return;
        const { roomId, id, pokemonId } = statusTarget;
        const formData = new FormData(statusForm);
        applyStatus.disabled = true;
        statusError.hidden = true;
        try {
            const room = await window.Supa.setCampaignBattleStatus(
                roomId, id, pokemonId, formData.get('condition'), Number(formData.get('turns'))
            );
            applyBattleRoomUpdate(room);
            statusDialog.close();
        } catch (error) {
            statusError.textContent = `No se pudo aplicar el estado. ${error.message}`;
            statusError.hidden = false;
        } finally {
            applyStatus.disabled = false;
        }
    });
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        backInBattle();
    });
    battleElement('battleViewBack').addEventListener('click', backInBattle);
    battleElement('openBattleCreate').addEventListener('click', () => {
        const user = campaignBattleRooms.find(room => room.host_user_id === campaignUserKey)?.host_email;
        battleElement('battleInviteeHost').textContent = user ? `Máster: ${user}` : 'Tú (Máster)';
        renderBattleInvitees();
        showBattleView('create');
        if (!campaignBattleUsers.length) loadBattlePlayers();
    });
    battleElement('openBattlePreparation').addEventListener('click', () => {
        battleElement('battleActions').open = false;
        renderBattleRoom();
        showBattleView('prepare');
    });
    battleElement('manageBattleTeam').addEventListener('click', () => {
        renderBattleTeam();
        showBattleView('team');
    });
    battleElement('returnToBattlePreparation').addEventListener('click', backInBattle);
    battleElement('battleTeamPokemon').addEventListener('click', event => {
        const button = event.target.closest('[data-pokemon-id]');
        if (!button) return;
        const pokemon = db.find(entry => String(entry.id) === button.dataset.pokemonId);
        if (!pokemon) return;
        toggleTeam(pokemon);
        button.setAttribute('aria-pressed', String(!!pokemon.inTeam));
        button.querySelector('.team-icon').outerHTML = teamIconSVG(pokemon.inTeam);
        battleElement('battleTeamCount').textContent = `${teamCount()} de 6 en el equipo activo`;
    });
    battleElement('battlePlayerSelect').addEventListener('change', event => {
        const ids = new Set([...event.currentTarget.querySelectorAll('input:checked')].map(input => input.value));
        pendingBattleInvitees = campaignBattleUsers.filter(user => ids.has(String(user.id)));
        renderBattleInvitees();
    });
    battleElement('createBattleBtn').addEventListener('click', createSharedBattle);
    battleElement('saveBattleAssignments').addEventListener('click', saveBattleAssignments);
    battleElement('closeSharedBattleBtn').addEventListener('click', closeSharedBattle);
    battleElement('nextBattleTurn').addEventListener('click', async event => {
        if (battleTasks.has('turn')) return;
        const button = event.currentTarget;
        const room = activeBattleRoom;
        if (!room) return;
        const ordered = battleOrderParticipants(campaignState?.battle?.participants || [], room);
        const { current, next, sequence } = battleTurnState(room, ordered);
        if (!next || !battleCanAdvanceTurn(room, campaignUserKey, current)) return;
        battleTasks.add('turn');
        button.disabled = true;
        try {
            const result = await window.Supa.nextCampaignBattleTurn(room.id, current.id, next.id, sequence);
            applyBattleRoomUpdate(result.room);
            if (dialog.open && activeBattleRoom?.id === room.id) {
                renderBattleStatusNotice(current, result.ongoing, result.cured);
            }
        } catch (error) {
            if (error?.code === '40001') {
                try {
                    await refreshCurrentBattleRoom();
                    toast('El turno ya había cambiado.', 'info');
                } catch (refreshError) {
                    console.error('Error actualizando el turno de batalla', refreshError);
                    toast('No se pudo actualizar el turno.', 'error');
                }
            } else {
                console.error('Error avanzando el turno de batalla', error);
                toast(`No se pudo avanzar el turno. ${error.message}`, 'error');
            }
        } finally {
            battleTasks.delete('turn');
            renderBattleRoom();
        }
    });

    battleElement('addBattleParticipant').addEventListener('click', async event => {
        const room = activeBattleRoom;
        if (!room || !campaignState || battleTasks.has('add')) return;
        const side = battleAssignedSide(room, campaignUserKey);
        if (side !== 'policia' && side !== 'master') {
            toast('El Máster debe asignarte un equipo antes de añadir Pokémon', 'info');
            return;
        }
        const pokemon = battleEligiblePokemon(side).find(entry =>
            String(entry.id) === battleElement('battlePokemonSelect').value
        );
        if (!pokemon) {
            toast('Selecciona un Pokémon válido para este equipo', 'info');
            return;
        }
        if (side === 'policia' && campaignState.battle.participants.some(entry =>
            entry.ownerUserId === campaignUserKey && entry.side === 'policia' && entry.pokemonId === pokemon.id
        )) {
            toast('Ya has añadido ese Pokémon a tu equipo', 'info');
            return;
        }
        const roll = Number(battleElement('battleSpeedRoll').value || 0);
        if (!Number.isFinite(roll) || roll < 0) {
            toast('El dado de velocidad debe ser un número igual o mayor que cero', 'info');
            return;
        }
        battleTasks.add('add');
        event.currentTarget.disabled = true;
        try {
            const updatedRoom = await window.Supa.addCampaignBattleParticipant(room.id, { pokemonId: pokemon.id, roll });
            applyBattleRoomUpdate(updatedRoom);
            if (activeBattleRoom?.id === room.id && dialog.dataset.view === 'prepare') showBattleView('room');
        } catch (error) {
            console.error('Error añadiendo un Pokémon a la batalla', error);
            toast(`No se pudo añadir el Pokémon. ${error.message}`, 'error');
        } finally {
            battleTasks.delete('add');
            renderBattlePokemonSelect();
        }
    });
}
