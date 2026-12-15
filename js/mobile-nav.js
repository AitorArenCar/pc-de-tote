/** Navegación móvil sobre las mismas vistas que usa la cabecera de escritorio. */
function setupMobileNavigation() {
    const nav = document.getElementById('mobileNav');
    if (!nav) return;
    const header = nav.previousElementSibling;
    const media = matchMedia('(max-width: 760px), (max-width: 950px) and (max-height: 500px) and (pointer: coarse)');
    const openDialogs = [];
    const destinations = { team: 'teamDialog', bag: 'bagDialog', social: 'socialDialog', more: 'sideMenu' };
    let navigating = false;

    for (const placeholder of nav.querySelectorAll('[data-nav-icon]')) {
        const button = document.getElementById(placeholder.dataset.navIcon);
        if (button?.firstElementChild) placeholder.replaceChildren(button.firstElementChild.cloneNode(true));
    }

    nav.addEventListener('click', async event => {
        const button = event.target.closest('[data-section]');
        if (!button) return;
        event.stopPropagation();
        if (navigating) return;
        const section = button.dataset.section;
        const current = openDialogs.at(-1);
        if (current && current.id === destinations[section]) return;
        if (openDialogs.some(dialog => dialog.id === 'tradeInitDialog') && tradeEditorSending) return;

        navigating = true;
        try {
            const closing = [...openDialogs].reverse();
            await Promise.all(closing.map(dialog => new Promise(resolve => {
                dialog.addEventListener('close', resolve, { once: true });
                dialog.close('mobile-navigation');
            })));
            for (const dialog of closing) dialog.returnValue = '';

            closeBoxSwitchMenu();
            if (section === 'box') {
                window.scrollTo({ top: 0 });
                button.focus({ preventScroll: true });
            } else {
                document.getElementById(button.dataset.navTrigger)?.click();
            }
        } finally {
            navigating = false;
        }
    });

    const selectors = {
        team: '#teamDialog[open], #detailDialog[open][data-origin="team"], body:has(#detailDialog[data-origin="team"]) #addDialog[open]',
        bag: '#bagDialog[open]',
        social: '#socialDialog[open], #tradeInitDialog[open], #tradePendingDialog[open], #battleDialog[open]',
        more: '#sideMenu[open], #masterNotesDialog[open], #authDialog[open]'
    };

    function syncNavigation(mutations = []) {
        for (const { target } of mutations) {
            const index = openDialogs.indexOf(target);
            if (index >= 0) openDialogs.splice(index, 1);
            if (target.open) openDialogs.push(target);
        }

        // A modal makes the rest of the document inert, so the same bar follows the topmost dialog.
        const dialog = media.matches ? openDialogs.at(-1) : null;
        if (dialog && nav.parentElement !== dialog) dialog.append(nav);
        else if (!dialog && nav.previousElementSibling !== header) header.after(nav);

        const section = Object.keys(selectors).find(name => document.querySelector(selectors[name])) || 'box';
        for (const button of nav.querySelectorAll('[data-section]')) {
            if (button.dataset.section === section) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        }
        const more = nav.querySelector('[data-section="more"]');
        more.setAttribute('aria-expanded', String(!!document.querySelector('#sideMenu[open]')));
    }

    const observer = new MutationObserver(syncNavigation);
    for (const dialog of document.querySelectorAll('dialog:not([data-compact-dialog])')) {
        observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    }
    media.addEventListener('change', () => syncNavigation());
    syncNavigation();
}
