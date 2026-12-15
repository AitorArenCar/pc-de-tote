/**
 * Estado de la aplicación y actualización de UI
 */

function setDirty(v) {
    dirty = v;
    if (v && !__applyingRemoteSync) {
        __lastLocalChangeAt = new Date().toISOString();
    }
    updateStatus();
    backup();
    updateCloudStatus();
    if (v && !__applyingRemoteSync && typeof queueCloudSync === 'function') {
        queueCloudSync();
    }
}

function updateStatus() {
    const text = currentFileName
        ? `${currentFileName}${dirty ? ' • cambios sin guardar' : ''}`
        : `Sin archivo abierto${dirty ? ' • cambios sin guardar' : ''}`;
    if ($statusBtn) {
        $statusBtn.textContent = text;
        $statusBtn.title = text;
    }
}

function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[ch]);
}

function updateBoxSwitchUI() {
    const label = currentBoxName || 'Mi caja';
    if ($boxSwitchBtn) {
        $boxSwitchBtn.title = `Cambiar caja: ${label}`;
        $boxSwitchBtn.setAttribute('aria-label', `Cambiar caja: ${label}`);
        $boxSwitchBtn.innerHTML = `
            <svg aria-hidden="true" viewBox="0 0 24 24" class="header-svg-icon">
                <ellipse cx="12" cy="5" rx="7" ry="3"></ellipse>
                <path d="M5 5v6c0 1.7 3.1 3 7 3s7-1.3 7-3V5"></path>
                <path d="M5 11v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"></path>
            </svg>
            <span class="box-switch-label">${escapeHtml(label)}</span>
        `;
    }
}

function updateCloudStatus() {
    const account = document.getElementById('cloudAccount');
    const label = __cloudEmail || 'Sesión iniciada';
    if (account) account.textContent = dirty ? `${label} • sincronizando cambios` : label;
    if ($cloudBtn) $cloudBtn.hidden = __isLoggedIn;
    if ($cloudMenu) $cloudMenu.hidden = !__isLoggedIn;
}

// Equipo

function teamCount() {
    return db.reduce((n, p) => n + (p.inTeam ? 1 : 0), 0);
}

function updateTeamBtnLabel() {
    if (!$teamBtn) return;

    const count = teamCount();
    const label = `Ver equipo (${count})`;
    const icon = teamIconSVG(count > 0);
    $teamBtn.title = label;
    $teamBtn.setAttribute('aria-label', label);
    $teamBtn.dataset.count = String(count);
    $teamBtn.innerHTML = icon;

    const mobileTeam = document.querySelector('#mobileNav [data-section="team"]');
    if (mobileTeam) {
        mobileTeam.setAttribute('aria-label', label);
        mobileTeam.querySelector('.mobile-nav-icon').innerHTML = icon;
    }
}

function toggleTeam(p) {
    if (p.inTeam) {
        p.inTeam = false;
        setDirty(true);
        render();
        return;
    }
    if (teamCount() >= 6) {
        alert('Tu equipo ya tiene 6 Pokémon. Quita uno para añadir otro.');
        return;
    }
    p.inTeam = true;
    setDirty(true);
    render();
}

function showTeamList(restore = {}) {
    const content = document.getElementById('teamContent');
    const scrollRegion = content.parentElement;
    const team = db.filter(p => p.inTeam);
    content.innerHTML = team.map(p => {
        const name = p.nickname?.trim() || cap(p.name);
        return `
            <button type="button" class="team-item" data-id="${escapeHtml(p.id)}" title="${escapeHtml(name)}">
                <img src="${escapeHtml(spriteUrlOf(p))}" alt="" width="64" height="64" />
                <span class="team-name">${escapeHtml(name)}${p.shiny ? ' ★' : ''}
                    <span class="muted">#${escapeHtml(p.dexId)}</span>
                </span>
            </button>
        `;
    }).join('') || '<p class="muted team-empty">Añade Pokémon al equipo desde la caja.</p>';

    if (!$teamDialog.open) $teamDialog.showModal();

    for (const button of content.querySelectorAll('.team-item')) {
        button.addEventListener('click', () => {
            const pokemon = db.find(p => String(p.id) === button.dataset.id);
            if (!pokemon) return;
            const returnState = { id: button.dataset.id, scrollTop: scrollRegion.scrollTop };
            function returnToTeam(event) {
                delete $detailDialog.dataset.origin;
                if (event.currentTarget.returnValue !== 'mobile-navigation') showTeamList(returnState);
            }
            $detailDialog.dataset.origin = 'team';
            $detailDialog.addEventListener('close', event => {
                if ($dialog.open) $dialog.addEventListener('close', returnToTeam, { once: true });
                else returnToTeam(event);
            }, { once: true });
            $teamDialog.close();
            showDetails(pokemon);
        });
    }

    if (restore.id) {
        const button = Array.from(content.querySelectorAll('.team-item')).find(entry => entry.dataset.id === restore.id);
        (button || document.getElementById('closeTeam')).focus({ preventScroll: true });
        scrollRegion.scrollTop = restore.scrollTop;
    }
}
