let campaignUserKey = '';
let campaignState = null;
let activeBattleRoom = null;
let campaignBattlesSubscription = null;
let campaignBattleDialogGeneration = 0;
let campaignBattleRooms = [];
let campaignBattleUsers = [];
let pendingBattleInvitees = [];
let battleSetupRoomId = '';
let battleSetupOpen = false;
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
        if (dialog?.open) dialog.close();
    }
    document.body.classList.toggle('mobile-ui-preview', allowed);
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
    document.getElementById('battleDialog')?.addEventListener('close', resetCampaignBattleSession);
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
     activeBattleRoom = updatedRoom;
     const updatedParticipant = updatedRoom.data?.participants?.find(entry => entry.id === participantId);
     if (keepDetailContext && updatedParticipant) {
         battleDetailContext = {
             roomId,
             participantId,
             pokemonId: pokemon.id,
             fingerprint: battlePokemonFingerprint(pokemon)
         };
     }
     openBattleRoom(updatedRoom);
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

function battleOrderParticipants(participants) {
    return [...participants].sort((a, b) =>
        Number(b.total || 0) - Number(a.total || 0) ||
        String(a.nickname || a.realName || a.name).localeCompare(String(b.nickname || b.realName || b.name), 'es')
    );
}

function battleCurrentTurnParticipantId(room, orderedParticipants) {
    const currentId = room?.data?.turnParticipantId;
    return orderedParticipants.some(participant => participant.id === currentId)
        ? currentId
        : orderedParticipants[0]?.id || '';
}

function battleNextTurnParticipantId(orderedParticipants, currentId) {
    if (orderedParticipants.length < 2) return '';
    const currentIndex = orderedParticipants.findIndex(participant => participant.id === currentId);
    return orderedParticipants[(currentIndex < 0 ? 0 : currentIndex + 1) % orderedParticipants.length].id;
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

function renderBattleInvitees() {
   const list = document.getElementById('battleInviteeList');
   const createButton = document.getElementById('createBattleBtn');
   if (!list || !createButton) return;
   list.innerHTML = pendingBattleInvitees.map(player => `
       <span class="battle-invitee">
           ${escapeCampaignHtml(player.email)}
           <button type="button" data-user-id="${escapeCampaignHtml(player.id)}" aria-label="Quitar ${escapeCampaignHtml(player.email)}">×</button>
       </span>
   `).join('');
   createButton.disabled = pendingBattleInvitees.length === 0;
   createButton.textContent = pendingBattleInvitees.length
       ? `Crear sala (${pendingBattleInvitees.length} ${pendingBattleInvitees.length === 1 ? 'jugador' : 'jugadores'})`
       : 'Crear sala';
   list.querySelectorAll('button[data-user-id]').forEach(button => {
       button.addEventListener('click', () => {
           pendingBattleInvitees = pendingBattleInvitees.filter(player => player.id !== button.dataset.userId);
           renderBattleInvitees();
       });
   });
}

async function loadBattlePlayers() {
   const select = document.getElementById('battlePlayerSelect');
   if (!select) return;
   select.innerHTML = '<option value="">Cargando jugadores…</option>';
   try {
       const users = await window.Supa?.listUsers?.();
       if (!Array.isArray(users)) throw new Error('No se pudo cargar la lista de jugadores');
       const eligibleById = new Map(users
           .filter(user => user?.id && String(user.id) !== campaignUserKey && campaignAccountAllowed(user.email))
           .map(user => [String(user.id), user]));
       const eligible = [...eligibleById.values()]
           .sort((a, b) => String(a.email).localeCompare(String(b.email), 'es'));
       campaignBattleUsers = eligible;
       select.innerHTML = eligible.length
           ? `<option value="">Selecciona un jugador…</option>${eligible.map(user => `
               <option value="${escapeCampaignHtml(user.id)}">${escapeCampaignHtml(user.email)}</option>
           `).join('')}`
           : '<option value="">No hay jugadores disponibles</option>';
       select.disabled = eligible.length === 0;
   } catch (error) {
       select.innerHTML = '<option value="">No se pudo cargar la lista</option>';
       select.disabled = true;
       throw error;
   }
}

function renderBattleRooms() {
   const list = document.getElementById('battleRoomList');
   if (!list) return;
   if (!campaignBattleRooms.length) {
       list.innerHTML = '<p class="muted">No hay salas activas.</p>';
       return;
   }
   list.innerHTML = campaignBattleRooms.map(room => {
       const isHost = room.host_user_id === campaignUserKey;
       const inviteeCount = room.member_user_ids?.length || 0;
       const description = isHost
           ? `${inviteeCount} ${inviteeCount === 1 ? 'jugador invitado' : 'jugadores invitados'}`
           : `Invitada por ${room.host_email || 'Máster'}`;
       return `
           <button type="button" class="battle-room-entry" data-room-id="${escapeCampaignHtml(room.id)}">
               <span><strong>${isHost ? 'Sala del Máster' : 'Batalla compartida'}</strong><small>${escapeCampaignHtml(description)}</small></span>
               <span class="battle-live-indicator">En directo</span>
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
   campaignBattleRooms = await window.Supa.listCampaignBattles();
   renderBattleRooms();
}

function renderBattleRoom() {
   const lobby = document.getElementById('battleLobby');
   const view = document.getElementById('battleRoomView');
   const setupDetails = document.getElementById('battleSetupDetails');
   const addControls = document.getElementById('battleAddControls');
   const assignmentControls = document.getElementById('battleAssignmentControls');
   const readOnlyMessage = document.getElementById('battleReadOnlyMessage');
   const closeButton = document.getElementById('closeSharedBattleBtn');
   const status = document.getElementById('battleRoomStatus');
   if (!lobby || !view || !activeBattleRoom || !campaignState) return;
   const isMaster = battleIsMaster();
   const assignedSide = battleAssignedSide(activeBattleRoom, campaignUserKey);
   const participants = campaignState.battle.participants || [];
   normalizeBattleParticipants(participants);
   if (setupDetails) {
       if (battleSetupRoomId !== activeBattleRoom.id) {
           battleSetupRoomId = activeBattleRoom.id;
           battleSetupOpen = participants.length === 0;
       }
       setupDetails.hidden = false;
       setupDetails.open = battleSetupOpen;
       const summary = setupDetails.querySelector('summary');
       if (summary) {
           summary.textContent = battleSetupOpen
               ? 'Ocultar controles de preparación'
               : 'Gestionar equipos y Pokémon';
       }
   }
   lobby.hidden = true;
   view.hidden = false;
   assignmentControls.hidden = !isMaster;
   addControls.hidden = assignedSide !== 'policia' && assignedSide !== 'master';
   readOnlyMessage.hidden = !addControls.hidden;
   if (addControls.hidden) {
       readOnlyMessage.textContent = isMaster
           ? 'Asígnate un equipo para añadir tus Pokémon.'
           : 'El Máster aún no te ha asignado un equipo.';
   }
   closeButton.hidden = !isMaster;
   const inviteeCount = activeBattleRoom.member_user_ids?.length || 0;
   status.textContent = isMaster
       ? `Máster · ${inviteeCount} ${inviteeCount === 1 ? 'jugador invitado' : 'jugadores invitados'}`
       : `En directo con ${activeBattleRoom.host_email || 'el Máster'}`;
   renderBattleAssignments();
   const assignedTeam = document.getElementById('battleAssignedTeam');
   if (assignedTeam) {
       assignedTeam.textContent = assignedSide === 'policia'
           ? 'Tu equipo: Policía'
           : assignedSide === 'master' ? 'Tu equipo: Máster' : '';
   }
   renderBattlePokemonSelect();
   const list = document.getElementById('battleOrder');
   if (!list) return;
   const ordered = battleOrderParticipants(participants);
   const currentTurnId = battleCurrentTurnParticipantId(activeBattleRoom, ordered);
   const currentTurnParticipant = ordered.find(participant => participant.id === currentTurnId);
   const nextTurnButton = document.getElementById('nextBattleTurn');
   if (nextTurnButton) {
       const canAdvance = battleCanAdvanceTurn(activeBattleRoom, campaignUserKey, currentTurnParticipant);
       const available = ordered.length > 1 && canAdvance;
       nextTurnButton.hidden = !available;
       nextTurnButton.disabled = !available;
       nextTurnButton.title = ordered.length < 2
           ? 'La batalla necesita al menos dos Pokémon'
           : canAdvance ? 'Avanzar al siguiente turno' : 'Solo puedes avanzar el turno de tus Pokémon';
   }
   list.innerHTML = ordered.length ? ordered.map((participant, index) => {
       const side = participant.side === 'policia' ? 'policia' : 'master';
       const label = battleParticipantLabel({ ...participant, side });
       const displayName = label.primary;
       const sideLabel = side === 'policia' ? 'Policía' : 'Máster';
       const isFirst = index === 0;
       const isCurrentTurn = participant.id === currentTurnId;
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
       const detailsButton = pokemon
           ? `<button type="button" class="battle-card-open" data-id="${escapeCampaignHtml(participant.id)}" aria-label="Ver ficha de ${escapeCampaignHtml(displayName)}">
               ${image}
               <span class="battle-card-name">
                   <span class="battle-side-label${isFirst ? ' battle-first-marker' : ''}">${isFirst ? '1.º · ' : ''}${sideLabel}</span>
                   ${isCurrentTurn ? '<span class="battle-turn-marker">Turno actual</span>' : ''}
                   <strong>${escapeCampaignHtml(label.primary)}</strong>
                   ${label.secondary ? `<small>${escapeCampaignHtml(label.secondary)}</small>` : ''}
               </span>
               <span class="battle-card-speed" aria-label="Velocidad total ${Number(participant.total || 0)}; estadística ${Number(participant.speed || 0)} más dado ${Number(participant.roll || 0)}">
                   <strong>${Number(participant.total || 0)}</strong>
                   <small>${Number(participant.speed || 0)} + ${Number(participant.roll || 0)}</small>
                   ${speedBubbles}
               </span>
           </button>`
           : `<div class="battle-card-info">
               ${image}
               <span class="battle-card-name">
                   <span class="battle-side-label${isFirst ? ' battle-first-marker' : ''}">${isFirst ? '1.º · ' : ''}${sideLabel}</span>
                   ${isCurrentTurn ? '<span class="battle-turn-marker">Turno actual</span>' : ''}
                   <strong>${escapeCampaignHtml(label.primary)}</strong>
                   ${label.secondary ? `<small>${escapeCampaignHtml(label.secondary)}</small>` : ''}
               </span>
               <span class="battle-card-speed" aria-label="Velocidad total ${Number(participant.total || 0)}; estadística ${Number(participant.speed || 0)} más dado ${Number(participant.roll || 0)}">
                   <strong>${Number(participant.total || 0)}</strong>
                   <small>${Number(participant.speed || 0)} + ${Number(participant.roll || 0)}</small>
                   ${speedBubbles}
               </span>
           </div>`;
       return `
           <article class="battle-card ${side}${isFirst ? ' is-first' : ''}${isCurrentTurn ? ' is-current-turn' : ''}" data-id="${escapeCampaignHtml(participant.id)}">
               ${detailsButton}
               ${isMaster || participant.ownerUserId === campaignUserKey ? `<button type="button" class="battle-remove" data-id="${escapeCampaignHtml(participant.id)}" aria-label="Quitar ${escapeCampaignHtml(displayName)}">×</button>` : ''}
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
           button.disabled = true;
           try {
               const updatedRoom = await window.Supa.removeCampaignBattleParticipant(
                   activeBattleRoom.id,
                   button.dataset.id
               );
               battleSetupOpen = false;
               openBattleRoom(updatedRoom);
           } catch (error) {
               console.error('Error quitando un Pokémon de la batalla', error);
               toast(`No se pudo quitar el Pokémon: ${error.message}`, 'error');
               button.disabled = false;
           }
       });
   });
}

function renderBattlePokemonSelect() {
   const select = document.getElementById('battlePokemonSelect');
   if (!select) return;
   const side = activeBattleRoom ? battleAssignedSide(activeBattleRoom, campaignUserKey) : '';
   const options = side ? battleEligiblePokemon(side) : [];
   select.innerHTML = options.length
       ? options.map(pokemon => {
           const label = pokemon.nickname?.trim()
               ? `${battleName(pokemon)} · ${battleRealName(pokemon)}`
               : battleRealName(pokemon);
           return `<option value="${escapeCampaignHtml(pokemon.id)}">${escapeCampaignHtml(label)}</option>`;
       }).join('')
       : `<option value="">${side === 'policia' ? 'No tienes Pokémon activos o enlazados' : side === 'master' ? 'No hay Pokémon en el inventario' : 'El Máster debe asignarte un equipo'}</option>`;
   select.disabled = !options.length;
   const addButton = document.getElementById('addBattleParticipant');
   if (addButton) addButton.disabled = !options.length || !activeBattleRoom;
}

function renderBattleAssignments() {
    const list = document.getElementById('battleAssignments');
    if (!list || !activeBattleRoom) return;
    const userIds = [activeBattleRoom.host_user_id, ...(activeBattleRoom.member_user_ids || [])];
    list.innerHTML = userIds.map(userId => {
        const user = campaignBattleUsers.find(entry => String(entry.id) === String(userId));
        const email = userId === activeBattleRoom.host_user_id
            ? activeBattleRoom.host_email || user?.email || 'Máster'
            : user?.email || String(userId);
        const side = battleAssignedSide(activeBattleRoom, userId);
        return `
            <label class="battle-assignment-row">
                <span>${escapeCampaignHtml(email)}</span>
                <select data-user-id="${escapeCampaignHtml(userId)}" aria-label="Equipo de ${escapeCampaignHtml(email)}">
                    <option value="policia" ${side === 'policia' ? 'selected' : ''}>Policía</option>
                    <option value="master" ${side === 'master' ? 'selected' : ''}>Máster</option>
                </select>
            </label>
        `;
    }).join('');
}

function openBattleRoom(room) {
   if (room.host_user_id !== campaignUserKey && !room.member_user_ids?.includes(campaignUserKey)) {
       toast('No tienes acceso a esta batalla', 'error');
       return;
   }
   activeBattleRoom = room;
   campaignState.battle = {
       participants: Array.isArray(room.data?.participants)
           ? room.data.participants.filter(participant =>
               participant && typeof participant === 'object' && !Array.isArray(participant))
           : []
   };
   renderBattleRoom();
}

async function handleCampaignBattleEvent(payload) {
   if (!campaignUserKey || !document.getElementById('battleDialog')?.open) return;
   const room = payload.new || payload.old || {};
   if (payload.eventType === 'INSERT' && room.host_user_id !== campaignUserKey) {
       toast('Te han invitado a una batalla', 'info');
   }
   if (activeBattleRoom?.id === room.id) {
       if (room.status === 'closed') {
           activeBattleRoom = null;
           battleSetupRoomId = '';
           battleSetupOpen = false;
           document.getElementById('battleLobby').hidden = false;
           document.getElementById('battleRoomView').hidden = true;
           toast('El Máster cerró la sala', 'info');
       } else {
           battleSetupOpen = false;
           openBattleRoom(room);
       }
   }
   try {
       await refreshCampaignBattleRooms();
   } catch (error) {
       console.error('Error actualizando salas de batalla', error);
       toast(`No se pudieron actualizar las salas: ${error.message}`, 'error');
   }
}

async function startCampaignBattleSubscription() {
   if (campaignBattlesSubscription) return;
   const generation = campaignBattleDialogGeneration;
   const subscription = await window.Supa.subscribeCampaignBattles(
       handleCampaignBattleEvent,
       error => {
           console.error('Error en la conexión en directo de batalla', error);
           toast(`Se perdió la conexión en directo: ${error.message}`, 'error');
       }
   );
   if (generation !== campaignBattleDialogGeneration ||
       !document.getElementById('battleDialog')?.open) {
       await subscription.unsubscribe();
       return;
   }
   campaignBattlesSubscription = subscription;
   try {
       await subscription.ready;
   } catch (error) {
       if (campaignBattlesSubscription === subscription) campaignBattlesSubscription = null;
       await subscription.unsubscribe();
       if (generation !== campaignBattleDialogGeneration ||
           !document.getElementById('battleDialog')?.open) return;
       throw error;
   }
   if (generation !== campaignBattleDialogGeneration ||
       !document.getElementById('battleDialog')?.open) {
       if (campaignBattlesSubscription === subscription) campaignBattlesSubscription = null;
       await subscription.unsubscribe();
       return;
   }
   await refreshCampaignBattleRooms();
}

async function createSharedBattle() {
   if (!campaignUserKey || !pendingBattleInvitees.length) return;
   const invitees = pendingBattleInvitees.map(player => player.id);
   const teamAssignments = Object.fromEntries([
       [campaignUserKey, 'master'],
       ...invitees.map(userId => [userId, 'policia'])
   ]);
   const createButton = document.getElementById('createBattleBtn');
   if (createButton) createButton.disabled = true;
   let room;
   try {
       room = await window.Supa.createCampaignBattle(invitees, teamAssignments);
       pendingBattleInvitees = [];
       renderBattleInvitees();
       openBattleRoom(room);
   } catch (error) {
       console.error('Error creando la sala de batalla', error);
       toast(`No se pudo crear la sala: ${error.message}`, 'error');
       renderBattleInvitees();
       return;
   }
   try {
       await refreshCampaignBattleRooms();
       await startCampaignBattleSubscription();
   } catch (error) {
       console.error('La sala se creó, pero no se pudo cargar el tiempo real', error);
       toast(`La sala se creó, pero no se pudo conectar en directo: ${error.message}`, 'error');
   }
}

async function saveBattleAssignments() {
    if (!battleIsMaster() || !campaignState) return;
    const list = document.getElementById('battleAssignments');
    const button = document.getElementById('saveBattleAssignments');
    if (!list) return;
    const assignments = Object.fromEntries(
        [...list.querySelectorAll('select[data-user-id]')].map(select => [
            select.dataset.userId,
            select.value
        ])
    );
    if (Object.values(assignments).some(side => side !== 'policia' && side !== 'master')) {
        toast('Selecciona un equipo válido para cada jugador', 'info');
        return;
    }
    if (button) button.disabled = true;
    try {
        const updatedRoom = await window.Supa.setCampaignBattleTeams(
            activeBattleRoom.id,
            assignments
        );
        battleSetupOpen = false;
        openBattleRoom(updatedRoom);
        toast('Equipos actualizados', 'success');
    } catch (error) {
        console.error('Error guardando los equipos de batalla', error);
        toast(`No se pudieron guardar los equipos: ${error.message}`, 'error');
    } finally {
        if (button) button.disabled = false;
    }
}

async function closeSharedBattle() {
   if (!battleIsMaster()) return;
   const roomId = activeBattleRoom.id;
   const closeButton = document.getElementById('closeSharedBattleBtn');
   if (closeButton) closeButton.disabled = true;
   try {
       await window.Supa.closeCampaignBattle(roomId);
       activeBattleRoom = null;
       battleSetupRoomId = '';
       battleSetupOpen = false;
       document.getElementById('battleLobby').hidden = false;
       document.getElementById('battleRoomView').hidden = true;
       await refreshCampaignBattleRooms();
   } catch (error) {
       console.error('Error cerrando la sala de batalla', error);
       toast(`No se pudo cerrar la sala: ${error.message}`, 'error');
   } finally {
       if (closeButton) closeButton.disabled = false;
   }
}

async function openBattle() {
   if (!campaignUserKey) return;
   const dialog = document.getElementById('battleDialog');
   if (!dialog?.open) dialog?.showModal();
   const generation = ++campaignBattleDialogGeneration;
   activeBattleRoom = null;
   battleSetupRoomId = '';
   battleSetupOpen = false;
   document.getElementById('battleLobby').hidden = false;
   document.getElementById('battleRoomView').hidden = true;
   pendingBattleInvitees = [];
   renderBattleInvitees();
   const [playersResult, roomsResult] = await Promise.allSettled([
       loadBattlePlayers(),
       refreshCampaignBattleRooms()
   ]);
   if (playersResult.status === 'rejected') {
       console.error('Error cargando jugadores para batalla', playersResult.reason);
       toast(`No se pudieron cargar los jugadores: ${playersResult.reason.message}`, 'error');
   }
   if (roomsResult.status === 'rejected') {
       console.error('Error cargando salas de batalla', roomsResult.reason);
       toast(`No se pudieron cargar las salas: ${roomsResult.reason.message}`, 'error');
       document.getElementById('battleRoomList').innerHTML = '<p class="muted">No se pudieron cargar las salas.</p>';
       return;
   }
   if (generation !== campaignBattleDialogGeneration || !dialog?.open) return;
   try {
       await startCampaignBattleSubscription();
   } catch (error) {
       console.error('Error conectando a tiempo real con las batallas', error);
       toast(`No se pudo conectar a las batallas en directo: ${error.message}`, 'error');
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
   battleSetupRoomId = '';
   battleSetupOpen = false;
   campaignBattleRooms = [];
   campaignBattleUsers = [];
   pendingBattleInvitees = [];
   const lobby = document.getElementById('battleLobby');
   const view = document.getElementById('battleRoomView');
   if (lobby) lobby.hidden = false;
   if (view) view.hidden = true;
   renderBattleRooms();
   renderBattleInvitees();
}

function setupBattleForm() {
   const playerSelect = document.getElementById('battlePlayerSelect');
   const inviteButton = document.getElementById('addBattlePlayerBtn');
   const setupDetails = document.getElementById('battleSetupDetails');
   document.getElementById('nextBattleTurn')?.addEventListener('click', async event => {
       const button = event.currentTarget;
       const room = activeBattleRoom;
       const ordered = battleOrderParticipants(campaignState?.battle?.participants || []);
       const currentId = battleCurrentTurnParticipantId(room, ordered);
       const nextId = battleNextTurnParticipantId(ordered, currentId);
       if (!room || !nextId) return;

       button.disabled = true;
       try {
           const updatedRoom = await window.Supa.nextCampaignBattleTurn(room.id, currentId, nextId);
           openBattleRoom(updatedRoom);
       } catch (error) {
           console.error('Error avanzando el turno de batalla', error);
           toast(`No se pudo avanzar el turno: ${error.message}`, 'error');
       } finally {
           const currentRoom = activeBattleRoom;
           const currentOrder = battleOrderParticipants(campaignState?.battle?.participants || []);
           const currentId = battleCurrentTurnParticipantId(currentRoom, currentOrder);
           const currentParticipant = currentOrder.find(participant => participant.id === currentId);
           const available = currentOrder.length > 1 &&
               battleCanAdvanceTurn(currentRoom, campaignUserKey, currentParticipant);
           button.hidden = !available;
           button.disabled = !available;
       }
   });

   setupDetails?.addEventListener('toggle', () => {
       if (!activeBattleRoom || battleSetupRoomId !== activeBattleRoom.id) return;
       battleSetupOpen = setupDetails.open;
       const summary = setupDetails.querySelector('summary');
       if (summary) {
           summary.textContent = battleSetupOpen
               ? 'Ocultar controles de preparación'
               : 'Gestionar equipos y Pokémon';
       }
   });
   inviteButton?.addEventListener('click', () => {
       const option = playerSelect?.selectedOptions?.[0];
       const id = playerSelect?.value;
       if (!id || !option) return;
       if (pendingBattleInvitees.some(player => player.id === id)) {
           toast('Ese jugador ya está invitado', 'info');
           return;
       }
       pendingBattleInvitees.push({ id, email: option.textContent });
       renderBattleInvitees();
   });
   document.getElementById('createBattleBtn')?.addEventListener('click', createSharedBattle);
   document.getElementById('saveBattleAssignments')?.addEventListener('click', saveBattleAssignments);
   document.getElementById('backToBattleLobby')?.addEventListener('click', async () => {
       activeBattleRoom = null;
       battleSetupRoomId = '';
       battleSetupOpen = false;
       document.getElementById('battleLobby').hidden = false;
       document.getElementById('battleRoomView').hidden = true;
       try {
           await refreshCampaignBattleRooms();
       } catch (error) {
           console.error('Error cargando salas de batalla', error);
           toast(`No se pudieron cargar las salas: ${error.message}`, 'error');
       }
   });
   document.getElementById('closeSharedBattleBtn')?.addEventListener('click', closeSharedBattle);
   document.getElementById('addBattleParticipant')?.addEventListener('click', async () => {
       if (!activeBattleRoom || !campaignState) return;
       const sideValue = battleAssignedSide(activeBattleRoom, campaignUserKey);
       if (sideValue !== 'policia' && sideValue !== 'master') {
           toast('El Máster debe asignarte un equipo antes de añadir Pokémon', 'info');
           return;
       }
       const pokemon = battleEligiblePokemon(sideValue).find(entry =>
           entry.id === document.getElementById('battlePokemonSelect').value
       );
       if (!pokemon) {
           toast('Selecciona un Pokémon válido para este equipo', 'info');
           return;
       }
       const participants = campaignState.battle.participants;
       if (sideValue === 'policia' && participants.some(entry =>
           entry.ownerUserId === campaignUserKey &&
           entry.side === 'policia' &&
           entry.pokemonId === pokemon.id
       )) {
           toast('Ya has añadido ese Pokémon a tu equipo', 'info');
           return;
       }
       const rollValue = Number(document.getElementById('battleSpeedRoll').value || 0);
       if (!Number.isFinite(rollValue) || rollValue < 0) {
           toast('El dado de velocidad debe ser un número igual o mayor que cero', 'info');
           return;
       }
       const roll = rollValue;
       const addButton = document.getElementById('addBattleParticipant');
       if (addButton) addButton.disabled = true;
       try {
           const updatedRoom = await window.Supa.addCampaignBattleParticipant(activeBattleRoom.id, {
               pokemonId: pokemon.id,
               roll
           });
           battleSetupOpen = false;
           openBattleRoom(updatedRoom);
       } catch (error) {
           console.error('Error añadiendo un Pokémon a la batalla', error);
           toast(`No se pudo añadir el Pokémon: ${error.message}`, 'error');
       } finally {
           if (addButton) addButton.disabled = false;
       }
   });
}
