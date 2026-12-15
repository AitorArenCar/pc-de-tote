/**
 * Sistema de intercambios (trades)
 */

function tradeForms(pokemon, entries) {
    if (!pokemon) return [];
    return entries.filter(entry => entry.id === pokemon.id ||
        (pokemon.linkGroupId && entry.linkGroupId === pokemon.linkGroupId));
}

function tradeFormsSummary(forms) {
    return forms.map(p => `${cap(p.name || '?')}${p.nickname ? ' (' + p.nickname + ')' : ''} Nv.${p.level || '?'}`).join(' + ');
}

function tradeSnapshotFormsHtml(pokemon) {
    const forms = pokemon?.__linkedForms;
    return Array.isArray(forms) && forms.length > 1
        ? `<p class="small">Incluye ${forms.length} formas: ${escapeHtml(tradeFormsSummary(forms))}</p>` : '';
}

let __tradesSubscription = null;
let __tradesSubscribedUserId = null;
let __activeTradeTab = 'received';
let tradeListRequest = 0;
let tradeBadgeRequest = 0;
let tradeReturnTo = null;
let tradeEditorReturnTo = null;
let tradeEditorSending = false;
let tradeEditorVersion = 0;
const tradeActionsPending = new Set();

const tradeElement = id => document.getElementById(id);

function resetTradeState() {
    currentTradeState = {
        selectedUserId: '',
        selectedUserEmail: '',
        selectedUserBoxes: [],
        selectedUserBoxId: '',
        selectedUserBoxName: '',
        selectedUserPokemonList: [],
        myPokemonId: null,
        targetPokemonId: null,
        localBoxId: currentBoxId,
        boxesRequest: 0
    };
}

function tradePokemonHtml(pokemon, boxName, formsHtml = '') {
    if (!pokemon) return '<p class="muted">Pokémon no disponible</p>';
    const sprite = spriteUrlOf(pokemon);
    const types = (Array.isArray(pokemon.types) ? pokemon.types : []).map(type =>
        Object.hasOwn(TYPE_META, type) ? typeChip(type) : escapeHtml(typeEs(type))
    ).join(' ');
    return `
        <div class="trade-pokemon-preview">
            ${sprite ? `<img src="${escapeHtml(sprite)}" alt="" loading="lazy">` : '<span aria-hidden="true"></span>'}
            <div class="trade-pokemon-text">
                <strong>${escapeHtml(pokemon.nickname?.trim() || cap(pokemon.name || '?'))}
                    ${pokemon.shiny ? '<span aria-label="Shiny">★</span>' : ''}</strong>
                ${pokemon.nickname?.trim() ? `<small>${escapeHtml(cap(pokemon.name || '?'))}</small>` : ''}
                <small>Nv. ${escapeHtml(pokemon.level ?? '?')} · ${escapeHtml(boxName || 'Mi caja')}</small>
                ${types ? `<div class="trade-pokemon-types">${types}</div>` : ''}
            </div>
        </div>
        ${formsHtml}
    `;
}

function tradePairHtml(giving, receiving, givingForms = '', receivingForms = '') {
    return `
        <div class="trade-card-info">
            <section class="trade-card-pokemon">
                <h4>Tú das</h4>
                ${tradePokemonHtml(giving, giving?.__boxName, givingForms)}
            </section>
            <span class="trade-direction" aria-hidden="true">⇄</span>
            <section class="trade-card-pokemon trade-receive">
                <h4>Tú recibes</h4>
                ${tradePokemonHtml(receiving, receiving?.__boxName, receivingForms)}
            </section>
        </div>
    `;
}

function tradeStep(id, focus = true) {
    for (const step of ['tradeStep1', 'tradeStep2', 'tradeSummary']) {
        tradeElement(step).hidden = step !== id;
    }
    const current = tradeElement(id);
    current.parentElement.scrollTop = 0;
    if (focus) current.querySelector('h3').focus();
}

async function initiateTrade({ returnTo = null } = {}) {
    if ($tradeInitDialog.open) return;
    tradeEditorReturnTo = returnTo;
    const version = ++tradeEditorVersion;
    resetTradeState();
    tradeStep('tradeStep1', false);
    const select = tradeElement('tradeUserSelect');
    const status = tradeElement('tradeUserPokemon');
    select.replaceChildren(new Option('Cargando jugadores…', ''));
    select.disabled = true;
    tradeElement('tradeUserBoxField').hidden = true;
    tradeElement('tradeStep1Next').disabled = true;
    status.textContent = '';
    $tradeInitDialog.returnValue = '';
    $tradeInitDialog.showModal();

    try {
        const users = await window.Supa.listUsers();
        if (version !== tradeEditorVersion || !$tradeInitDialog.open) return;
        select.replaceChildren(new Option('Selecciona un jugador', ''));
        for (const user of users) {
            select.add(new Option(user.email || `Jugador ${String(user.id).slice(0, 8)}`, user.id));
        }
        select.disabled = users.length === 0;
        if (!users.length) status.textContent = 'No hay otros jugadores disponibles.';
    } catch (error) {
        if (version !== tradeEditorVersion || !$tradeInitDialog.open) return;
        select.replaceChildren(new Option('Jugadores no disponibles', ''));
        status.textContent = `No se pudieron cargar los jugadores. ${error.message}`;
    }
}

async function selectTradeRecipient(select) {
    const state = currentTradeState;
    const request = ++state.boxesRequest;
    const userId = select.value;
    const status = tradeElement('tradeUserPokemon');
    const boxField = tradeElement('tradeUserBoxField');
    const boxes = tradeElement('tradeUserBoxSelect');
    state.selectedUserId = userId;
    state.selectedUserEmail = select.selectedOptions[0]?.textContent || '';
    state.selectedUserBoxes = [];
    boxField.hidden = true;
    boxes.replaceChildren(new Option('Selecciona una caja', ''));
    selectTradeBox('');
    if (!userId) return;
    status.textContent = 'Cargando cajas del destinatario…';
    try {
        const userBoxes = await window.Supa.listUserBoxes(userId);
        if (state !== currentTradeState || request !== state.boxesRequest) return;
        state.selectedUserBoxes = Array.isArray(userBoxes) ? userBoxes : [];
        for (const box of state.selectedUserBoxes) {
            const count = Array.isArray(box.data?.entries) ? box.data.entries.length : 0;
            boxes.add(new Option(`${box.name || box.data?.boxName || 'Mi caja'} (${count})`, box.id));
        }
        boxField.hidden = !state.selectedUserBoxes.length;
        status.textContent = state.selectedUserBoxes.length ? '' : 'Este jugador no tiene cajas guardadas.';
    } catch (error) {
        if (state !== currentTradeState || request !== state.boxesRequest) return;
        status.textContent = `No se pudieron cargar las cajas. ${error.message}`;
    }
}

function selectTradeBox(boxId) {
    const state = currentTradeState;
    const box = state.selectedUserBoxes.find(candidate => String(candidate.id) === boxId);
    const pokemon = Array.isArray(box?.data?.entries) ? box.data.entries : [];
    state.selectedUserBoxId = boxId;
    state.selectedUserBoxName = box?.name || box?.data?.boxName || '';
    state.selectedUserPokemonList = pokemon;
    state.targetPokemonId = null;
    tradeElement('tradeStep1Next').disabled = !pokemon.length;
    tradeElement('tradeUserPokemon').textContent = box
        ? `${pokemon.length} Pokémon disponibles en ${state.selectedUserBoxName || 'la caja seleccionada'}.`
        : '';
}

function tradeSearchKey(value) {
    return String(value ?? '').toLocaleLowerCase('es').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim();
}

function setupTradePicker(id, getEntries, getBoxName, stateKey) {
    const picker = tradeElement(id);
    const search = picker.querySelector('input');
    const searchField = picker.querySelector('.trade-selection-search');
    const results = picker.querySelector('.trade-selection-results');
    const preview = picker.querySelector('.trade-selection-preview');
    const change = picker.querySelector('.trade-selection-change');
    const resultPageSize = 12;
    let limit = resultPageSize;

    function renderResults() {
        const query = tradeSearchKey(search.value).replace(/^#/, '');
        const matches = getEntries().filter(p => !query ||
            [p.name, p.nickname, p.dexId, p.num].some(value => tradeSearchKey(value).includes(query)));
        results.innerHTML = matches.length
            ? matches.slice(0, limit).map(p => `
                <button type="button" class="btn trade-pokemon-option" data-pokemon-id="${escapeHtml(p.id)}">
                    <span>${escapeHtml(p.nickname?.trim() || cap(p.name || '?'))}${p.shiny ? ' ★' : ''}</span>
                    <small>${escapeHtml(p.nickname?.trim() ? cap(p.name || '?') + ' · ' : '')}Nv. ${escapeHtml(p.level ?? '?')} · #${escapeHtml(p.dexId ?? '?')}</small>
                </button>`).join('')
            : '<p class="muted" role="status">No hay Pokémon que coincidan.</p>';
        if (matches.length > limit) {
            results.insertAdjacentHTML('beforeend', '<button type="button" class="btn" data-more-results>Ver más resultados</button>');
        }
    }

    function renderSelection() {
        const pokemon = getEntries().find(p => String(p.id) === currentTradeState[stateKey]);
        preview.hidden = change.hidden = !pokemon;
        searchField.hidden = !!pokemon;
        preview.innerHTML = pokemon ? tradePokemonHtml(pokemon, getBoxName(pokemon)) : '';
        if (!pokemon) {
            search.value = '';
            limit = resultPageSize;
            renderResults();
        }
        tradeElement('tradeStep2Next').disabled = !currentTradeState.myPokemonId || !currentTradeState.targetPokemonId;
    }

    search.addEventListener('input', () => {
        limit = resultPageSize;
        renderResults();
    });
    results.addEventListener('click', event => {
        const option = event.target.closest('[data-pokemon-id]');
        if (option) {
            currentTradeState[stateKey] = option.dataset.pokemonId;
            renderSelection();
            change.focus();
        } else if (event.target.closest('[data-more-results]')) {
            const oldLimit = limit;
            limit += resultPageSize;
            renderResults();
            results.querySelectorAll('[data-pokemon-id]')[oldLimit]?.focus();
        }
    });
    change.addEventListener('click', () => {
        currentTradeState[stateKey] = null;
        renderSelection();
        search.focus();
    });
    return renderSelection;
}

async function sendTradeRequest(button) {
    if (tradeEditorSending) return;
    const state = currentTradeState;
    const myPokemon = db.find(p => String(p.id) === state.myPokemonId);
    const targetPokemon = state.selectedUserPokemonList.find(p => String(p.id) === state.targetPokemonId);
    if (!myPokemon || !targetPokemon || currentBoxId !== state.localBoxId) {
        toast('Vuelve a seleccionar los Pokémon de las cajas actuales.', 'info');
        return;
    }
    tradeEditorSending = true;
    const close = tradeElement('closeTradeInit');
    const back = tradeElement('tradeConfirmBack');
    close.disabled = back.disabled = button.disabled = true;
    button.textContent = 'Enviando…';
    try {
        const row = await saveToSupabase({ reason: 'trade-send' });
        if (!currentCloudBoxId || (currentBoxId !== state.localBoxId && row?.id !== currentCloudBoxId)) {
            throw new Error('Guarda tu caja actual en la nube y vuelve a intentarlo.');
        }
        await window.Supa.createTrade({
            targetUserId: state.selectedUserId,
            initiatorPokemonId: myPokemon.id,
            targetPokemonId: targetPokemon.id,
            initiatorBoxId: currentCloudBoxId,
            targetBoxId: state.selectedUserBoxId,
            initiator_pokemon_data: {
                ...myPokemon,
                __boxId: currentBoxId,
                __cloudBoxId: currentCloudBoxId,
                __boxName: currentBoxName || 'Mi caja'
            },
            target_pokemon_data: {
                ...targetPokemon,
                __boxId: state.selectedUserBoxId,
                __cloudBoxId: state.selectedUserBoxId,
                __boxName: state.selectedUserBoxName || 'Mi caja'
            }
        });
        toast('Solicitud de intercambio enviada', 'success');
        __activeTradeTab = 'sent';
        $tradeInitDialog.close('sent');
        await updatePendingTradesBadge();
    } catch (error) {
        toast(`Error enviando solicitud. ${error.message}`, 'error');
    } finally {
        tradeEditorSending = false;
        close.disabled = back.disabled = button.disabled = false;
        button.textContent = 'Enviar solicitud';
    }
}

function openTradeInbox(tab = 'received', { returnTo = null, tradeId = '' } = {}) {
    __activeTradeTab = tab;
    tradeReturnTo = returnTo;
    if (!$tradePendingDialog.open) {
        $tradePendingDialog.returnValue = '';
        $tradePendingDialog.showModal();
        $tradePendingDialog.querySelector('.content').scrollTop = 0;
    }
    return loadPendingTrades(tradeId);
}

function setupTradeEvents() {
    if (!tradeElement('tradeMyPicker') || !tradeElement('tradeTargetPicker')) return;
    const refreshMine = setupTradePicker('tradeMyPicker', () => db, () => currentBoxName, 'myPokemonId');
    const refreshTarget = setupTradePicker('tradeTargetPicker',
        () => currentTradeState.selectedUserPokemonList, () => currentTradeState.selectedUserBoxName, 'targetPokemonId');
    tradeElement('tradeUserSelect').addEventListener('change', event => selectTradeRecipient(event.currentTarget));
    tradeElement('tradeUserBoxSelect').addEventListener('change', event => selectTradeBox(event.currentTarget.value));
    tradeElement('tradeStep1Next').addEventListener('click', () => {
        if (!db.length) {
            toast('Añade un Pokémon a tu caja para poder intercambiar.', 'info');
            return;
        }
        refreshMine();
        refreshTarget();
        tradeStep('tradeStep2');
    });
    tradeElement('tradeStep2Back').addEventListener('click', () => tradeStep('tradeStep1'));
    tradeElement('tradeStep2Next').addEventListener('click', () => {
        const state = currentTradeState;
        const mine = db.find(p => String(p.id) === state.myPokemonId);
        const theirs = state.selectedUserPokemonList.find(p => String(p.id) === state.targetPokemonId);
        if (!mine || !theirs) return;
        const mineForms = tradeForms(mine, db);
        const theirForms = tradeForms(theirs, state.selectedUserPokemonList);
        tradeElement('summaryTargetUser').textContent = `Destinatario: ${state.selectedUserEmail}`;
        tradeElement('tradeSummaryPair').innerHTML = tradePairHtml(
            { ...mine, __boxName: currentBoxName },
            { ...theirs, __boxName: state.selectedUserBoxName },
            tradeSnapshotFormsHtml({ __linkedForms: mineForms }),
            tradeSnapshotFormsHtml({ __linkedForms: theirForms })
        );
        tradeStep('tradeSummary');
    });
    tradeElement('tradeConfirmBack').addEventListener('click', () => tradeStep('tradeStep2'));
    tradeElement('tradeConfirmSend').addEventListener('click', event => sendTradeRequest(event.currentTarget));
    tradeElement('closeTradeInit').addEventListener('click', () => $tradeInitDialog.close('back'));
    tradeElement('closeTradePending').addEventListener('click', () => $tradePendingDialog.close('back'));

    $tradeInitDialog.addEventListener('cancel', event => {
        event.preventDefault();
        if (!tradeEditorSending) $tradeInitDialog.close('back');
    });
    $tradeInitDialog.addEventListener('close', () => {
        tradeEditorVersion += 1;
        resetTradeState();
        const returnTo = tradeEditorReturnTo;
        tradeEditorReturnTo = null;
        if ($tradeInitDialog.returnValue !== 'mobile-navigation') returnTo?.($tradeInitDialog.returnValue);
    });
    $tradePendingDialog.addEventListener('close', () => {
        tradeListRequest += 1;
        const returnTo = tradeReturnTo;
        tradeReturnTo = null;
        if (!['create', 'mobile-navigation'].includes($tradePendingDialog.returnValue)) returnTo?.();
    });
    tradeElement('newTradeBtn').addEventListener('click', () => {
        const tab = __activeTradeTab;
        const returnTo = tradeReturnTo;
        $tradePendingDialog.close('create');
        initiateTrade({ returnTo: result => openTradeInbox(result === 'sent' ? 'sent' : tab, { returnTo }) });
    });
    tradeElement('tradeRequestTabs').addEventListener('click', event => {
        const tab = event.target.closest('[data-tab]');
        if (!tab || tab.dataset.tab === __activeTradeTab) return;
        __activeTradeTab = tab.dataset.tab;
        $tradePendingDialog.querySelector('.content').scrollTop = 0;
        loadPendingTrades();
    });
    tradeElement('tradePendingList').addEventListener('click', async event => {
        const button = event.target.closest('[data-trade-id]');
        if (!button) return;
        const id = button.dataset.tradeId;
        if (tradeActionsPending.has(id)) return;
        tradeActionsPending.add(id);
        const buttons = button.closest('.trade-card-actions').querySelectorAll('button');
        buttons.forEach(action => { action.disabled = true; });
        try {
            if (button.classList.contains('accept-trade')) await acceptPendingTrade(id);
            else await rejectPendingTrade(id);
        } finally {
            tradeActionsPending.delete(id);
            tradeElement('tradePendingList').querySelectorAll('[data-trade-id]').forEach(action => {
                if (action.dataset.tradeId === id) action.disabled = false;
            });
        }
    });
}

async function loadPendingTrades(focusTradeId = '') {
    const list = tradeElement('tradePendingList');
    if (!list || !$tradePendingDialog.open) return;
    const tab = __activeTradeTab;
    const request = ++tradeListRequest;
    for (const button of tradeElement('tradeRequestTabs').querySelectorAll('[data-tab]')) {
        const active = button.dataset.tab === tab;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = '<p class="muted">Cargando solicitudes…</p>';
    try {
        const user = await window.Supa.getUser();
        const trades = tab === 'history'
            ? await window.Supa.getUserTrades({ includeClosed: true })
            : await window.Supa.getPendingTrades();
        if (request !== tradeListRequest || !$tradePendingDialog.open) return;
        const emptyMessage = {
            received: 'No tienes solicitudes recibidas pendientes.',
            sent: 'No tienes solicitudes enviadas pendientes.',
            history: 'Todavía no hay historial de intercambios.'
        };
        const rows = trades.filter(trade => {
            if (tab === 'history') return trade.status !== 'pending';
            return trade.status === 'pending' &&
                (tab === 'received' ? trade.target_user_id === user?.id : trade.initiator_id === user?.id);
        });
        list.innerHTML = rows.length ? rows.map(trade => tradeRequestHtml(trade, user?.id)).join('')
            : `<p class="muted">${emptyMessage[tab]}</p>`;
        if (focusTradeId) {
            const card = Array.from(list.children).find(entry => entry.dataset.requestId === focusTradeId);
            card?.focus();
        }
        if (tab !== 'history') updatePendingTradesBadge(trades, user);
        else updatePendingTradesBadge();
    } catch (error) {
        if (request !== tradeListRequest) return;
        console.error('Error cargando solicitudes:', error);
        list.innerHTML = '<p class="muted">No se pudieron cargar las solicitudes.</p>';
    } finally {
        if (request === tradeListRequest) list.setAttribute('aria-busy', 'false');
    }
}

function tradeRequestHtml(trade, userId) {
    const isReceiver = trade.target_user_id === userId;
    const isInitiator = trade.initiator_id === userId;
    const giving = isReceiver ? trade.target_pokemon_data : trade.initiator_pokemon_data;
    const receiving = isReceiver ? trade.initiator_pokemon_data : trade.target_pokemon_data;
    const otherId = isReceiver ? trade.initiator_id : trade.target_user_id;
    const otherEmail = isReceiver ? trade.initiator_email : trade.target_email || trade.target_user_email;
    const otherPlayer = otherEmail || `Jugador ${String(otherId || '').slice(0, 8)}`;
    const id = escapeHtml(trade.id);
    const disabled = tradeActionsPending.has(String(trade.id)) ? ' disabled' : '';
    let actions = '';
    if (trade.status === 'pending' && isReceiver && trade.receiver_status === 'pending') {
        actions = `
            <button type="button" class="btn deny-trade" data-trade-id="${id}"${disabled}>Rechazar</button>
            <button type="button" class="btn btn-primary accept-trade" data-trade-id="${id}"${disabled}>Aceptar</button>`;
    } else if (trade.status === 'pending' && isInitiator) {
        actions = `<button type="button" class="btn deny-trade" data-trade-id="${id}"${disabled}>Cancelar solicitud</button>`;
    }
    return `
        <article class="trade-card" data-request-id="${id}" tabindex="-1">
            <div class="trade-card-header">
                <div>
                    <strong>${isReceiver ? 'De' : 'Para'} ${escapeHtml(otherPlayer)}</strong>
                    <p class="small muted">${tradeSubtitle(trade, { isReceiver, isInitiator })}</p>
                </div>
            </div>
            ${tradePairHtml(giving, receiving, tradeSnapshotFormsHtml(giving), tradeSnapshotFormsHtml(receiving))}
            ${actions ? `<div class="trade-card-actions">${actions}</div>` : ''}
        </article>`;
}

function tradeSubtitle(trade, { isReceiver, isInitiator }) {
    if (trade.status === 'completed') return 'intercambio completado';
    if (trade.status === 'rejected') return 'intercambio cancelado o rechazado';
    if (isReceiver) return 'te ha enviado una solicitud';
    if (isInitiator) return 'esperando a que el receptor acepte';
    return 'solicitud de intercambio';
}

const __acceptingTrades = new Set();

async function refreshActiveTradeBox(trade) {
    const boxIds = [trade.initiator_box_id, trade.target_box_id,
        trade.initiator_pokemon_data?.__cloudBoxId, trade.target_pokemon_data?.__cloudBoxId];
    const boxId = currentCloudBoxId;
    if (!boxId || !boxIds.some(id => String(id || '') === String(boxId))) return;
    // Do not erase edits made while the request was in flight.
    if (dirty || __autosaveInFlight) return;
    const row = await window.Supa.getBoxById(boxId);
    if (String(currentCloudBoxId) !== String(boxId) || dirty || __autosaveInFlight) return;
    if (!row?.data) throw new Error('No se pudo recargar la caja del intercambio.');
    rememberCloudRow(row);
    applyAppState(row.data, { silent: true });
}

async function acceptPendingTrade(tradeId, role = 'receiver') {
    if (__acceptingTrades.has(tradeId)) return;
    __acceptingTrades.add(tradeId);
    let completed = false;
    try {
        const trade = await window.Supa.getTradeById(tradeId);
        const user = await window.Supa.getUser();
        if (!trade) throw new Error('Intercambio no encontrado');
        if (role !== 'receiver' || trade.target_user_id !== user?.id) {
            throw new Error('Solo el receptor puede aceptar este intercambio.');
        }
        if (trade.status !== 'pending' && trade.status !== 'completed') {
            throw new Error('El intercambio ya no está pendiente.');
        }
        if (dirty || __cloudSavePromise) await saveToSupabase({ reason: 'trade-accept' });

        // A failed or ambiguous RPC must never trigger client-side transfers.
        await window.Supa.acceptBoxTrade(tradeId);
        completed = true;
        await refreshActiveTradeBox(trade);
        toast('Intercambio completado', 'success');
        await loadPendingTrades();
        await updatePendingTradesBadge();
    } catch (e) {
        const message = completed
            ? 'El intercambio se completó, pero no se pudo actualizar la vista. Recarga la caja: '
            : 'No se pudo confirmar el intercambio. Consulta el historial antes de reintentar: ';
        toast(message + e.message, 'error');
    } finally {
        __acceptingTrades.delete(tradeId);
    }
}
async function rejectPendingTrade(tradeId) {
    try {
        await window.Supa?.rejectTrade?.(tradeId);
        toast('Solicitud de intercambio cerrada', 'info');
        await loadPendingTrades();
        await updatePendingTradesBadge();
    } catch (e) {
        toast('Error rechazando intercambio: ' + e.message, 'error');
    }
}

async function updatePendingTradesBadge(existingTrades = null, existingUser = null) {
    const request = ++tradeBadgeRequest;
    try {
        const user = existingUser || await window.Supa?.getUser?.();
        const trades = user ? (existingTrades || await window.Supa?.getPendingTrades?.() || []) : [];
        if (request !== tradeBadgeRequest) return;
        const incoming = trades.filter(t =>
            t.status === 'pending' && t.target_user_id === user?.id && t.receiver_status === 'pending');
        const sent = trades.filter(t => t.status === 'pending' && t.initiator_id === user?.id);
        for (const [tab, count] of [['received', incoming.length], ['sent', sent.length]]) {
            const badge = document.querySelector(`#tradeRequestTabs [data-tab="${tab}"] .social-count`);
            if (!badge) continue;
            badge.textContent = String(count);
            badge.hidden = count === 0;
        }
        if (typeof updateSocialTrades === 'function') updateSocialTrades(user?.id, incoming);
    } catch (error) {
        console.warn('No se pudo actualizar el contador de intercambios:', error);
    }
}

async function setupTradesSubscription() {
    try {
        const user = await window.Supa?.getUser?.();
        if (!user) return;
        if (__tradesSubscription && __tradesSubscribedUserId === user.id) return;

        if (__tradesSubscription?.unsubscribe) {
            await __tradesSubscription.unsubscribe();
        }

        __tradesSubscribedUserId = user.id;
        __tradesSubscription = await window.Supa?.subscribeTrades?.(async (payload) => {
            const row = payload.new || payload.old || {};
            const isOpen = $tradePendingDialog && !$tradePendingDialog.open ? false : !!$tradePendingDialog?.open;

            await updatePendingTradesBadge();

            if (payload.eventType === 'INSERT' && row.target_user_id === user.id) {
                const from = row.initiator_email || 'otro jugador';
                toast(`Has recibido una solicitud de intercambio de ${from}`, 'info', 5000);
            } else if (row.status === 'completed') {
                await refreshActiveTradeBox(row);
                toast('Intercambio completado. Si tienes cambios locales pendientes, exporta y recarga la caja.', 'success', 5000);
            } else if (row.status === 'rejected') {
                toast('Una solicitud de intercambio fue cancelada o rechazada.', 'info', 5000);
            }

            if (isOpen) await loadPendingTrades();
        });

        await updatePendingTradesBadge();
    } catch (e) {
        console.warn('[trades] no se pudo iniciar Realtime:', e);
    }
}
