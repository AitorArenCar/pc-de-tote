/** Navegación móvil sobre las mismas vistas que usa la cabecera de escritorio. */
function setupMobileNavigation() {
    const nav = document.getElementById('mobileNav');
    if (!nav) return;

    for (const placeholder of nav.querySelectorAll('[data-nav-icon]')) {
        const button = document.getElementById(placeholder.dataset.navIcon);
        if (button?.firstElementChild) placeholder.replaceChildren(button.firstElementChild.cloneNode(true));
    }

    nav.addEventListener('click', event => {
        const trigger = event.target.closest('[data-nav-trigger]');
        if (trigger) document.getElementById(trigger.dataset.navTrigger)?.click();
        if (event.target.closest('[data-section="box"]')) {
            closeBoxSwitchMenu();
            window.scrollTo({ top: 0 });
        }
    });

    const selectors = {
        team: '#teamDialog[open], #detailDialog[open][data-origin="team"], body:has(#detailDialog[data-origin="team"]) #addDialog[open]',
        bag: '#bagDialog[open]',
        social: '#socialDialog[open], #tradeInitDialog[open], #tradePendingDialog[open], #battleDialog[open]',
        more: '#sideMenu[open], #masterNotesDialog[open], #authDialog[open]'
    };

    function syncSection() {
        const section = Object.keys(selectors).find(name => document.querySelector(selectors[name])) || 'box';
        for (const button of nav.querySelectorAll('[data-section]')) {
            if (button.dataset.section === section) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        }
        const more = nav.querySelector('[data-section="more"]');
        more.setAttribute('aria-expanded', String(!!document.querySelector('#sideMenu[open]')));
    }

    const observer = new MutationObserver(syncSection);
    for (const dialog of document.querySelectorAll('dialog')) {
        observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    }
}
