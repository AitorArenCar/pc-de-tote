let socialUserId = '';
let socialTrades = [];
let socialRooms = [];
let socialRoomRequest = 0;
let visitedSocialRooms = new Set();

function socialDialog() {
    return document.getElementById('socialDialog');
}

function socialRoomStorageKey() {
    return `pokebox_social_visited_rooms_${socialUserId}`;
}

function socialRoomIsInvitation(room) {
    return room.host_user_id !== socialUserId && !visitedSocialRooms.has(room.id);
}

function markSocialRoomVisited(roomId) {
    if (!roomId || !socialUserId) return;
    visitedSocialRooms.add(roomId);
    try {
        localStorage.setItem(socialRoomStorageKey(), JSON.stringify([...visitedSocialRooms].slice(-150)));
    } catch { }
    renderSocial();
}

function updateSocialTrades(userId, trades) {
    if (userId !== socialUserId) return;
    socialTrades = trades;
    renderSocial();
}

function updateSocialRooms(userId, rooms) {
    if (userId !== socialUserId) return;
    socialRooms = rooms.filter(room => room.host_user_id === userId || room.member_user_ids?.includes(userId));
    renderSocial();
}

async function refreshSocialRooms() {
    const userId = socialUserId;
    if (!userId) return;
    const request = ++socialRoomRequest;
    const loading = document.getElementById('socialRoomLoading');
    if (loading) {
        loading.hidden = false;
        loading.textContent = 'Cargando salas…';
    }
    try {
        const rooms = await window.Supa.listCampaignBattles();
        if (request !== socialRoomRequest) return;
        updateSocialRooms(userId, rooms);
        if (loading) loading.hidden = true;
    } catch (error) {
        if (request !== socialRoomRequest) return;
        console.warn('No se pudieron cargar las salas sociales:', error);
        if (loading) loading.textContent = 'No se pudieron cargar las salas.';
    }
}

function setSocialUser(user) {
    const userId = user?.id || '';
    if (userId === socialUserId) return;
    socialUserId = userId;
    socialRoomRequest += 1;
    socialTrades = [];
    socialRooms = [];
    visitedSocialRooms = new Set();
    if (userId) {
        try {
            const saved = JSON.parse(localStorage.getItem(socialRoomStorageKey()) || '[]');
            if (Array.isArray(saved)) visitedSocialRooms = new Set(saved);
        } catch { }
    }
    renderSocial();
    const loading = document.getElementById('socialRoomLoading');
    if (loading) loading.hidden = !userId;
    if (userId) {
        setTimeout(() => {
            if (userId !== socialUserId) return;
            updatePendingTradesBadge();
            refreshSocialRooms();
        }, 0);
    }
}

function renderSocial() {
    const invitations = socialRooms.filter(socialRoomIsInvitation);
    const total = socialTrades.length + invitations.length;
    document.querySelectorAll('[data-social-count]').forEach(badge => {
        badge.textContent = String(total);
        badge.hidden = total === 0;
        badge.setAttribute('aria-label', `${total} avisos pendientes`);
    });

    const dialog = socialDialog();
    if (!dialog) return;
    document.getElementById('socialGuest').hidden = !!socialUserId;
    const alertList = document.getElementById('socialAlerts');
    const roomList = document.getElementById('socialRooms');
    alertList.hidden = total === 0;
    roomList.hidden = !socialRooms.length;
    const alerts = [
        ...socialTrades.map(trade => `
            <button type="button" class="battle-room-entry" data-trade="${escapeHtml(trade.id)}">
                <span><strong>Solicitud de intercambio</strong><small>De ${escapeHtml(trade.initiator_email || 'otro jugador')}</small></span>
                <span aria-hidden="true">→</span>
            </button>`),
        ...invitations.map(room => socialRoomHtml(room, 'Invitación a batalla'))
    ];
    alertList.querySelector('.battle-room-list').innerHTML = alerts.join('');
    roomList.querySelector('.battle-room-list').innerHTML = socialRooms.map(room =>
        socialRoomHtml(room, room.host_user_id === socialUserId ? 'Sala propia' : 'Batalla compartida')
    ).join('');
}

function socialRoomHtml(room, title) {
    return `
        <button type="button" class="battle-room-entry" data-room="${escapeHtml(room.id)}">
            <span><strong>${title}</strong><small>Máster: ${escapeHtml(room.host_email || 'Jugador anfitrión')}</small></span>
            <span class="battle-live-indicator">Activa</span>
        </button>
    `;
}

function openSocial() {
    const dialog = socialDialog();
    if (!dialog.open) {
        dialog.returnValue = '';
        dialog.showModal();
        dialog.querySelector('.content').scrollTop = 0;
    }
    renderSocial();
    if (socialUserId) {
        updatePendingTradesBadge();
        refreshSocialRooms();
    }
}

function setupSocial() {
    const dialog = document.createElement('dialog');
    dialog.id = 'socialDialog';
    dialog.className = 'social-dialog';
    dialog.setAttribute('aria-labelledby', 'socialTitle');
    dialog.innerHTML = `
        <div class="modal">
            <header><h2 id="socialTitle">Social</h2><button type="button" class="btn" data-social-close>Cerrar</button></header>
            <div class="content">
                <div class="social-links">
                    <button type="button" class="btn" data-social-battles>⚔️ Batallas</button>
                    <button type="button" class="btn" data-social-trades>🔄 Intercambios</button>
                </div>
                <p id="socialGuest" class="muted">Inicia sesión para jugar con otros jugadores.</p>
                <p id="socialRoomLoading" class="muted" role="status" hidden></p>
                <section id="socialAlerts" class="battle-rooms-section" hidden>
                    <h3>Pendientes</h3><div class="battle-room-list"></div>
                </section>
                <section id="socialRooms" class="battle-rooms-section" hidden>
                    <h3>Salas activas</h3><div class="battle-room-list"></div>
                </section>
            </div>
        </div>`;
    document.body.appendChild(dialog);
    dialog.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.hasAttribute('data-social-close')) {
            dialog.close();
            return;
        }
        dialog.close('navigate');
        if (!socialUserId) {
            if (!$authDialog.open) $authDialog.showModal();
        } else if (button.hasAttribute('data-social-battles') || button.dataset.room) {
            openBattle({ roomId: button.dataset.room || '', returnTo: openSocial });
        } else if (button.hasAttribute('data-social-trades') || button.dataset.trade) {
            openTradeInbox('received', { returnTo: openSocial, tradeId: button.dataset.trade || '' });
        }
    });
    document.querySelectorAll('[data-open-social]').forEach(button => button.addEventListener('click', openSocial));
    window.sb?.auth?.onAuthStateChange((_event, session) => setSocialUser(session?.user));
    getCampaignUser().then(setSocialUser);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && socialUserId && !document.getElementById('battleDialog')?.open) {
            refreshSocialRooms();
            updatePendingTradesBadge();
        }
    });
    setInterval(() => {
        if (!document.hidden && socialUserId && !document.getElementById('battleDialog')?.open) {
            refreshSocialRooms();
        }
    }, 30000);
}

document.addEventListener('DOMContentLoaded', setupSocial);
