(() => {
  'use strict';

  const SELECTORS = Object.freeze({
    accountButton: '#signOutBtn',
    accountMenu: '#shellAccountMenu',
    moreSheet: '#shellMoreSheet',
    moreBackdrop: '#shellMoreBackdrop',
  });

  function query(selector, root = document) {
    return root.querySelector(selector);
  }

  function currentPage() {
    return location.pathname.split('/').pop() || 'app.html';
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(
      /[&<>"']/g,
      (character) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#039;',
        })[character],
    );
  }

  function translate(text) {
    return window.SMD21I18N?.translateExact?.(text) || text;
  }

  function account() {
    return window.SMD21Auth?.getAccount?.() || {
      email: 'Local account',
      provider: 'local',
    };
  }

  function activeNavigationKey() {
    const page = currentPage();
    const hash = (location.hash || '').replace('#', '');

    if (page === 'anatomy.html') return 'anatomy';
    if (page === 'ai.html') return 'ai';

    if (page === 'app.html') {
      return !hash || hash === 'home' || hash === 'mainContent' ? 'home' :
        ['selected', 'bookmarks', 'history'].includes(hash) ? 'more' : 'dictionary';
    }

    return 'more';
  }

  function navigationItem({ key, href = '', label, button = false }) {
    const isActive = activeNavigationKey() === key;
    const tag = button ? 'button' : 'a';
    const navigationAttribute = button
      ? 'type="button" data-shell-more aria-haspopup="dialog" aria-expanded="false"'
      : `href="${href}"`;
    const activeAttributes = isActive ? ' class="active" aria-current="page"' : '';

    return `
      <${tag} ${navigationAttribute} data-shell-key="${key}"${activeAttributes}>
        <span class="shell-nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${iconPaths[key]}</svg></span>
        <span class="shell-nav-label">${escapeHtml(label)}</span>
      </${tag}>
    `;
  }

  const iconPaths = {
    home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-7h6v7"/>',
    dictionary: '<path d="M12 5v16M3 4h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3z"/>',
    anatomy: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>',
    ai: '<path d="M11 3a9 9 0 0 0 7 7 9 9 0 0 0-7 7 9 9 0 0 0-7-7 9 9 0 0 0 7-7ZM19 15v6m-3-3h6"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  };

  function renderBottomNavigation() {
    const items = [
      { key: 'home', href: 'app.html#home', label: 'Home' },
      { key: 'dictionary', href: 'app.html#dictionary', label: 'Dictionary' },
      { key: 'anatomy', href: 'anatomy.html', label: '3D Anatomy' },
      { key: 'ai', href: 'ai.html', label: 'AI Study' },
      { key: 'more', label: 'More', button: true },
    ];

    document.querySelectorAll('nav.bottom-nav').forEach((navigation) => {
      navigation.classList.add('shell-bottom-nav');
      navigation.innerHTML = items.map(navigationItem).join('');
      window.SMD21I18N?.translateTree?.(navigation);
    });
  }

  function accountSummary() {
    const currentAccount = account();
    const email = currentAccount.email || 'Local account';
    const providerLabel =
      currentAccount.provider === 'google'
        ? 'Google / Supabase session'
        : 'Local browser account';

    return `
      <div class="shell-account-summary">
        <span class="avatar">${escapeHtml(email.slice(0, 1).toUpperCase() || 'S')}</span>
        <span>
          <strong>${escapeHtml(email)}</strong>
          <small>${escapeHtml(providerLabel)}</small>
        </span>
      </div>
    `;
  }

  let moreTrigger;

  function createMoreSheet() {
    if (query(SELECTORS.moreSheet)) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'shell-more-backdrop';
    backdrop.id = 'shellMoreBackdrop';

    const sheet = document.createElement('section');
    sheet.className = 'shell-more-sheet';
    sheet.id = 'shellMoreSheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', 'More navigation');
    sheet.inert = true;

    sheet.innerHTML = `
      <div class="shell-more-head">
        <strong>More</strong>
        <button
          class="btn-ui shell-more-close"
          type="button"
          data-shell-more-close
          aria-label="Close"
        >×</button>
      </div>
      ${accountSummary()}
      <div class="shell-more-grid">
        <a href="app.html#selected">✓ Selected</a>
        <a href="app.html#bookmarks">☆ Bookmarks</a>
        <a href="app.html#history">◷ History</a>
        <a href="offline.html">⇩ Offline Packs</a>
        <a href="settings.html">⚙ Settings</a>
        <a href="about.html">ⓘ About</a>
        <a href="settings.html#backupRestore">↥ Backup & restore</a>
        <button type="button" class="shell-danger" data-shell-signout>↪ Sign out</button>
      </div>
    `;

    document.body.append(backdrop, sheet);
    window.SMD21I18N?.translateTree?.(sheet);
  }

  function setMoreSheetOpen(open) {
    const sheet = query(SELECTORS.moreSheet);
    const backdrop = query(SELECTORS.moreBackdrop);

    if (!sheet || !backdrop) return;

    if (!open && !sheet.classList.contains('open')) return;
    sheet.inert = !open;
    sheet.classList.toggle('open', open);
    backdrop.classList.toggle('show', open);

    document.querySelectorAll('[data-shell-more]').forEach((button) => {
      button.setAttribute('aria-expanded', String(open));
    });

    if (open) {
      sheet.querySelector('[data-shell-more-close]')?.focus();
    } else {
      moreTrigger?.focus();
    }
  }

  function createAccountMenu() {
    const accountButton = query(SELECTORS.accountButton);
    if (!accountButton || query(SELECTORS.accountMenu)) return;

    accountButton.title = translate('Account');
    const avatar = accountButton.querySelector('.avatar');
    if (avatar) avatar.textContent = account().email?.charAt(0).toUpperCase() || 'S';
    accountButton.setAttribute('aria-haspopup', 'menu');
    accountButton.setAttribute('aria-expanded', 'false');

    const description = accountButton.querySelector('small');
    if (description) {
      description.textContent = translate('Medical learner · Account');
    }

    const menu = document.createElement('div');
    menu.className = 'account-menu';
    menu.id = 'shellAccountMenu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `
      ${accountSummary()}
      <a role="menuitem" href="settings.html">⚙ Settings</a>
      <a role="menuitem" href="settings.html#backupRestore">↥ Backup & restore</a>
      <a role="menuitem" href="about.html">ⓘ About</a>
      <button role="menuitem" type="button" class="shell-danger" data-shell-signout>
        ↪ Sign out
      </button>
    `;

    document.body.append(menu);
    window.SMD21I18N?.translateTree?.(menu);

    accountButton.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        const open = !menu.classList.contains('open');
        menu.classList.toggle('open', open);
        accountButton.setAttribute('aria-expanded', String(open));
      },
    );
  }

  function closeAccountMenu() {
    const menu = query(SELECTORS.accountMenu);
    const accountButton = query(SELECTORS.accountButton);

    menu?.classList.remove('open');
    accountButton?.setAttribute('aria-expanded', 'false');
  }

  async function signOut() {
    try {
      await window.SMD21Auth?.signOut?.();
    } finally {
      location.replace('index.html');
    }
  }

  function handleDocumentClick(event) {
    const trigger = event.target.closest('[data-shell-more]');
    if (trigger) {
      moreTrigger = trigger;
      event.preventDefault();
      setMoreSheetOpen(true);
      return;
    }

    if (
      event.target.closest('[data-shell-more-close]') ||
      event.target.id === 'shellMoreBackdrop'
    ) {
      event.preventDefault();
      setMoreSheetOpen(false);
      return;
    }

    if (event.target.closest('#shellMoreSheet a')) setMoreSheetOpen(false);

    if (event.target.closest('[data-shell-signout]')) {
      event.preventDefault();
      signOut();
      return;
    }

    const menu = query(SELECTORS.accountMenu);
    const accountButton = query(SELECTORS.accountButton);

    if (
      menu?.classList.contains('open') &&
      !menu.contains(event.target) &&
      !accountButton?.contains(event.target)
    ) {
      closeAccountMenu();
    }
  }

  function handleDocumentKeydown(event) {
    const sheet = query(SELECTORS.moreSheet);
    if (event.key === 'Tab' && sheet?.classList.contains('open')) {
      const focusable = [...sheet.querySelectorAll('a, button')];
      const first = focusable.at(0);
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    if (event.key !== 'Escape') return;

    setMoreSheetOpen(false);
    closeAccountMenu();
  }

  function refreshTranslatedAccountLabel() {
    renderBottomNavigation();

    const accountButton = query(SELECTORS.accountButton);
    if (!accountButton) return;

    accountButton.title = translate('Account');
    const description = accountButton.querySelector('small');

    if (description) {
      description.textContent = translate('Medical learner · Account');
    }
  }

  function bindEvents() {
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('keydown', handleDocumentKeydown);
    window.addEventListener('hashchange', renderBottomNavigation);
    window.addEventListener('smd21:languagechange', refreshTranslatedAccountLabel);
  }

  function bindWorkspacePanels() {
    const select = query('[data-panel-select]');
    if (!select) return;

    const panels = [...document.querySelectorAll('[data-panel]')];
    const viewport = query('.workspace-panels');
    function changePanel() {
      panels.forEach((panel) => { panel.hidden = panel.dataset.panel !== select.value; });
      viewport.scrollTop = 0;
    }
    function followAnchor() {
      if (location.hash !== '#backupRestore') return;
      select.value = 'advanced';
      changePanel();
      const backup = query('#backupRestore');
      if (backup) {
        backup.closest('details').open = true;
        requestAnimationFrame(() => backup.scrollIntoView({block:'nearest'}));
      }
    }
    select.addEventListener('change', changePanel);
    window.addEventListener('hashchange', followAnchor);
    changePanel();
    followAnchor();
  }

  function initialize() {
    renderBottomNavigation();
    createMoreSheet();
    createAccountMenu();
    bindWorkspacePanels();
    bindEvents();
  }

  document.addEventListener('DOMContentLoaded', initialize);

  window.SMD21ShellNavigation = {
    renderBottomNav: renderBottomNavigation,
    openMore: setMoreSheetOpen,
    activeKey: activeNavigationKey,
  };
})();
