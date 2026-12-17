const state = {
  config: null,
  games: [],
  selectedGame: null,
  selectedProduct: null,
  selectedPayment: 'QRIS',
  paymentAccounts: [],
  verifiedNickname: null,
  activeCategory: 'ALL',
  searchQuery: '',
  adminUnlocked: false,
  adminToken:
    localStorage.getItem('tomsky_admin_token') ||
    sessionStorage.getItem('tomsky_admin_token') ||
    '',
  buyerToken:
    localStorage.getItem('tomsky_buyer_token') ||
    sessionStorage.getItem('tomsky_buyer_token') ||
    '',
  buyer: null,
  prepaidCache: [],
  transactions: [],
  webhooks: [],
  activeReceiptRefId: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function formatRp(num) {
  return 'Rp ' + (Number(num) || 0).toLocaleString('id-ID');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readAndCompressImage(file, maxWidth = 960) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(String(reader.result || ''));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function showToast(msg, type = 'ok') {
  const box = $('#toast-container');
  box.innerHTML = '';
  const el = document.createElement('div');
  el.className = `toast ${type === 'err' ? 'err' : 'ok'}`;
  el.textContent = msg;
  el.title = 'Klik untuk tutup';
  el.addEventListener('click', () => el.remove());
  box.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function statusTagClass(statusText) {
  const s = String(statusText || '').toLowerCase();
  if (s === 'sukses' || s === 'valid') return 'sukses';
  if (s === 'gagal' || s === 'error' || s === 'invalid') return 'gagal';
  return 'pending';
}

async function apiFetch(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(state.buyerToken ? { Authorization: `Bearer ${state.buyerToken}` } : {}),
    ...(state.adminToken ? { 'x-admin-token': state.adminToken } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (data?.securityWarning && typeof window.showSecurityWarningModal === 'function') {
    window.showSecurityWarningModal(data.securityMessage || '');
  }
  return { ok: res.ok, status: res.status, data };
}

// --- Navigation ---
function switchView(viewName) {
  const prevActive = $('.view-section.active');
  const viewChanged = !prevActive || prevActive.id !== `view-${viewName}`;
  $$('.nav-tab').forEach((btn) =>
    btn.classList.toggle('active', btn.dataset.view === viewName)
  );
  $$('.view-section').forEach((sec) =>
    sec.classList.toggle('active', sec.id === `view-${viewName}`)
  );
  if (viewChanged) {
    window.scrollTo(0, 0);
  }
  if (viewName === 'buyerpanel') {
    if (state.buyerToken) loadBuyerProfile();
    ensureTurnstileRendered();
  }
  if (viewName === 'tracker') {
    loadTransactions();
  }
  if (viewName === 'admin' && state.adminUnlocked) {
    loadAdminData();
  }
  if (viewName === 'pricelist') {
    loadPublicPriceTable();
  }
}

function switchAdminTab(tabName) {
  let activeLabel = '';
  $$('.subtab-btn').forEach((btn) => {
    const isMatch = btn.dataset.admintab === tabName;
    btn.classList.toggle('active', isMatch);
    if (isMatch) activeLabel = btn.textContent.replace(/\d+$/, '').trim();
  });
  $$('.admintab-panel').forEach((panel) =>
    panel.classList.toggle('active', panel.id === `admintab-${tabName}`)
  );
  const titleEl = $('#admin-active-title');
  if (titleEl && activeLabel) titleEl.textContent = activeLabel;
  $('#admin-sidebar')?.classList.remove('open');
  if (state.adminUnlocked && (tabName === 'transactions' || tabName === 'buyers')) {
    loadAdminTransactions();
    if (tabName === 'buyers') loadAdminBuyers();
  }
  if (state.adminUnlocked && tabName === 'flashsale') {
    renderAdminFlashSaleTab();
  }
  if (state.adminUnlocked && tabName === 'manualcatalog') {
    renderCustomGamesAdminList();
    renderAdminManualCatalogTab();
  }
  if (state.adminUnlocked && tabName === 'settings') {
    loadShopeePayStatus({ verify: false });
  }
}

function showAuthMode(mode = 'login') {
  const loginCard = $('#buyer-login-card');
  const regCard = $('#buyer-register-card');
  if (loginCard) loginCard.hidden = mode !== 'login';
  if (regCard) regCard.hidden = mode !== 'register';
  ensureTurnstileRendered();
}

function navigateRoute(route) {
  const clean = route.startsWith('#') ? route : `#${route}`;
  if (window.location.hash !== clean) {
    window.location.hash = clean;
  }
  applyRoute(clean);
}

function applyRoute(rawHash) {
  const h = (rawHash || window.location.hash || '#/').replace(/^#/, '');
  const p = window.location.pathname;

  if (h === '/admin' || h === 'admin' || p === '/admin' || new URLSearchParams(window.location.search).has('admin')) {
    switchView('admin');
    return;
  }
  if (h === '/login' || p === '/login') {
    if (state.buyer) {
      switchView('buyer');
      return;
    }
    if (state.adminUnlocked) {
      switchView('admin');
      return;
    }
    showAuthMode('login');
    switchView('buyerpanel');
    return;
  }
  if (h === '/register' || p === '/register') {
    if (state.buyer) {
      switchView('buyer');
      return;
    }
    showAuthMode('register');
    switchView('buyerpanel');
    return;
  }
  const PROFILE_ROUTE_TABS = {
    '/profile': 'overview',
    '/profile/pengaturan': 'settings',
    '/profile/isi-saldo': 'deposit',
    '/profile/riwayat-saldo': 'balance',
    '/profile/membership': 'membership',
    '/profile/riwayat-transaksi': 'transactions',
    '/profile/gift-card': 'giftcard',
  };
  if (PROFILE_ROUTE_TABS[h] || PROFILE_ROUTE_TABS[p]) {
    const tab = PROFILE_ROUTE_TABS[h] || PROFILE_ROUTE_TABS[p] || 'overview';
    if (!state.buyer) {
      showAuthMode('login');
    }
    switchView('buyerpanel');
    switchBuyerTab(tab, false);
    return;
  }
  if (h === '/tracker' || p === '/tracker') {
    if (state.adminUnlocked) {
      switchView('tracker');
    } else if (state.buyer) {
      switchView('buyerpanel');
    } else {
      switchView('buyer');
    }
    return;
  }
  if (h === '/daftar-harga' || p === '/daftar-harga') {
    switchView('pricelist');
    return;
  }
  if (h === '/syarat-ketentuan' || p === '/syarat-ketentuan') {
    switchView('terms');
    return;
  }
  if (h === '/kebijakan-refund' || p === '/kebijakan-refund') {
    switchView('refund');
    return;
  }
  if (h === '/faq' || p === '/faq') {
    switchView('faq');
    return;
  }
  if (h === '/kontak' || p === '/kontak') {
    switchView('contact');
    return;
  }
  if (h.startsWith('/invoice/')) {
    const refId = decodeURIComponent(h.slice('/invoice/'.length));
    switchView('invoice');
    loadInvoicePage(refId);
    return;
  }
  const orderMatch =
    h.match(/^\/(?:order|game|topup)\/([^/?#]+)$/) ||
    p.match(/^\/(?:order|game|topup)\/([^/?#]+)$/);
  if (orderMatch) {
    const gid = decodeURIComponent(orderMatch[1]);
    switchView('buyer');
    const found = (state.games || []).find((g) => g.id === gid || g.slug === gid);
    if (found) {
      state.pendingOrderGameId = null;
      openGameOrder(found.id, false);
    } else {
      state.pendingOrderGameId = gid;
    }
    return;
  }
  state.pendingOrderGameId = null;
  if ($('#buyer-catalog-view')) $('#buyer-catalog-view').hidden = false;
  if ($('#buyer-order-view')) $('#buyer-order-view').hidden = true;
  const storeName = state.siteSettings?.store_name || 'Tomsky Shop';
  document.title = `${storeName} — Top-Up Game Instan`;
  switchView('buyer');
}

function applySiteSettings(s) {
  state.siteSettings = s;
  if (s.store_name) {
    const brandTitle = $('.brand-text h1');
    if (brandTitle) brandTitle.textContent = s.store_name;
    document.title = `${s.store_name} — Top-Up Game Instan`;
  }
  if (s.logo_url) {
    const logoImg = $('.brand-mark img');
    if (logoImg) {
      logoImg.src = s.logo_url;
      logoImg.style.display = 'block';
    }
  }
  const heroImg = $('.hero-bg-img');
  if (heroImg) {
    const nextSrc = String(s.hero_banner_url || '').trim() || '/images/hero-banner.jpg';
    if (heroImg.getAttribute('src') !== nextSrc) {
      heroImg.src = nextSrc;
    }
    heroImg.hidden = false;
    heroImg.style.display = 'block';
  }
  const heroSub = $('.hero-copy p');
  if (heroSub && s.hero_subtitle) heroSub.textContent = s.hero_subtitle;

  if ($('#set-store-name')) $('#set-store-name').value = s.store_name || 'Tomsky Shop';
  if ($('#set-logo-url')) $('#set-logo-url').value = s.logo_url || '';
  if ($('#set-hero-banner')) $('#set-hero-banner').value = s.hero_banner_url || '';
  if ($('#set-hero-title')) $('#set-hero-title').value = s.hero_title || '';
  if ($('#set-hero-subtitle')) $('#set-hero-subtitle').value = s.hero_subtitle || '';
  if ($('#set-flash-enabled')) $('#set-flash-enabled').checked = Boolean(s.flash_sale_enabled);
  if ($('#set-flash-end')) $('#set-flash-end').value = s.flash_sale_end || '';
  if ($('#set-tg-chat-id')) $('#set-tg-chat-id').value = s.telegram_chat_id || '';
  if ($('#set-tg-token-hint')) {
    $('#set-tg-token-hint').textContent = s.hasTelegramToken
      ? 'Bot Token tersimpan.'
      : 'Belum ada Bot Token tersimpan.';
  }
}

function saveBuyerHint(buyer) {
  try {
    localStorage.removeItem('tomsky_buyer_hint');
    sessionStorage.removeItem('tomsky_buyer_hint');
    if (buyer && typeof buyer === 'object') {
      const store = localStorage.getItem('tomsky_buyer_token') ? localStorage : sessionStorage;
      store.setItem(
        'tomsky_buyer_hint',
        JSON.stringify({
          id: buyer.id,
          name: buyer.name,
          username: buyer.username,
          whatsapp: buyer.whatsapp || '',
          balance: Number(buyer.balance || 0),
          membershipTier: buyer.membershipTier || 'regular',
        })
      );
    }
  } catch {}
}

function saveBuyerSession(token, rememberMe = true) {
  state.buyerToken = token || '';
  localStorage.removeItem('tomsky_buyer_token');
  sessionStorage.removeItem('tomsky_buyer_token');
  if (token) {
    (rememberMe ? localStorage : sessionStorage).setItem('tomsky_buyer_token', token);
  } else {
    saveBuyerHint(null);
  }
}

function saveAdminSession(token, rememberMe = true) {
  state.adminToken = token || '';
  localStorage.removeItem('tomsky_admin_token');
  sessionStorage.removeItem('tomsky_admin_token');
  if (token) {
    (rememberMe ? localStorage : sessionStorage).setItem('tomsky_admin_token', token);
  }
}

function isOnAdminRoute() {
  if ($('#view-admin')?.classList.contains('active')) return true;
  const h = String(window.location.hash || '').toLowerCase();
  const p = String(window.location.pathname || '').toLowerCase();
  return h.startsWith('#/admin') || p.startsWith('/admin');
}

function hydrateInitialSessionFast() {
  try {
    localStorage.removeItem('tomsky_cached_site_settings');
    localStorage.removeItem('tomsky_cached_games');
  } catch {}

  if (state.buyerToken) {
    try {
      const rawHint =
        localStorage.getItem('tomsky_buyer_hint') ||
        sessionStorage.getItem('tomsky_buyer_hint');
      if (rawHint) {
        const parsed = JSON.parse(rawHint);
        if (parsed && parsed.username) state.buyer = parsed;
      }
    } catch {}
  } else {
    saveBuyerHint(null);
  }

  if (state.adminToken && state.adminToken.includes('.')) {
    try {
      const b64 = state.adminToken.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64 + '==='.slice((b64.length + 3) % 4);
      const payload = JSON.parse(atob(pad));
      if (payload?.exp && payload.exp >= Date.now()) {
        state.adminUnlocked = true;
      } else {
        state.adminUnlocked = false;
        saveAdminSession('');
      }
    } catch {
      state.adminUnlocked = false;
    }
  }
  updateBuyerUI();
}

async function restoreAdminSession() {
  if (!state.adminToken) return;
  const res = await apiFetch('/api/admin/me');
  if (res.data?.ok) {
    state.adminUnlocked = true;
    updateBuyerUI();
    $('#admin-lock-screen').hidden = true;
    $('#admin-dashboard-content').hidden = false;
    if (isOnAdminRoute()) {
      loadAdminData();
    }
  } else {
    state.adminUnlocked = false;
    saveAdminSession('');
    updateBuyerUI();
  }
}

function initGoogleSignIn(clientId) {
  const loginWrap = $('#google-signin-login-wrap');
  const regWrap = $('#google-signin-register-wrap');
  if (!clientId) {
    if (loginWrap) loginWrap.hidden = true;
    if (regWrap) regWrap.hidden = true;
    return;
  }
  if (!window.google?.accounts?.id) {
    setTimeout(() => initGoogleSignIn(clientId), 500);
    return;
  }
  window.google.accounts.id.initialize({
    client_id: clientId,
    callback: handleGoogleCredentialResponse,
  });
  const loginBox = $('#google-signin-login-box');
  const regBox = $('#google-signin-register-box');
  if (loginBox && loginWrap) {
    loginWrap.hidden = false;
    loginBox.innerHTML = '';
    window.google.accounts.id.renderButton(loginBox, {
      theme: 'filled_black',
      size: 'large',
      width: 340,
      text: 'signin_with',
    });
  }
  if (regBox && regWrap) {
    regWrap.hidden = false;
    regBox.innerHTML = '';
    window.google.accounts.id.renderButton(regBox, {
      theme: 'filled_black',
      size: 'large',
      width: 340,
      text: 'signup_with',
    });
  }
}

function initTurnstileWidgets(siteKey) {
  state.turnstileSiteKey = siteKey || '';
  const fallback = $('#gc-captcha-fallback');
  if (!siteKey) {
    if (fallback) fallback.hidden = false;
    return;
  }
  if (fallback) fallback.hidden = true;
  ensureTurnstileRendered();
}

function ensureTurnstileRendered() {
  const siteKey = state.turnstileSiteKey || state.config?.turnstileSiteKey || '';
  if (!siteKey) return;
  if (!window.turnstile) {
    setTimeout(ensureTurnstileRendered, 400);
    return;
  }
  state.turnstileTokens = state.turnstileTokens || { login: '', register: '', redeem: '' };
  state.turnstileWidgets = state.turnstileWidgets || {};

  const slots = [
    { key: 'login', sel: '#turnstile-login' },
    { key: 'register', sel: '#turnstile-register' },
    { key: 'redeem', sel: '#turnstile-gc-redeem' },
  ];
  for (const s of slots) {
    const el = $(s.sel);
    if (!el || el.offsetParent === null) continue;
    if (state.turnstileWidgets[s.key] !== undefined) continue;
    state.turnstileWidgets[s.key] = window.turnstile.render(el, {
      sitekey: siteKey,
      theme: 'dark',
      callback: (token) => {
        state.turnstileTokens[s.key] = token;
      },
      'expired-callback': () => {
        state.turnstileTokens[s.key] = '';
      },
    });
  }
}

function resetTurnstileWidget(key) {
  if (state.turnstileTokens) state.turnstileTokens[key] = '';
  const wid = state.turnstileWidgets?.[key];
  if (wid !== undefined && window.turnstile) {
    try {
      window.turnstile.reset(wid);
    } catch {
      // ignore
    }
  }
}

async function handleGoogleCredentialResponse(response) {
  if (!response?.credential) return;
  const res = await apiFetch('/api/buyer/google-login', {
    method: 'POST',
    body: JSON.stringify({ credential: response.credential }),
  });
  if (res.data?.ok) {
    saveBuyerSession(res.data.token, true);
    state.buyer = res.data.buyer || null;
    saveBuyerHint(state.buyer);
    updateBuyerUI();
    showToast(`Selamat datang, ${res.data.buyer.name}!`);
    navigateRoute('/');
    if (res.data.buyer?.membershipTier && res.data.buyer.membershipTier !== 'regular') {
      loadConfigAndStore();
    }
  } else {
    showToast(res.data?.error || 'Login Google gagal', 'err');
  }
}

function renderGamesSkeleton() {
  // Render Flash Sale strip
  renderFlashSaleSection();

  const grid = $('#games-grid');
  if (!grid) return;
  grid.innerHTML = Array.from({ length: 8 })
    .map(
      () => `
      <article class="skeleton-card" aria-hidden="true">
        <div class="skeleton-thumb skeleton-shimmer"></div>
        <div class="skeleton-line skeleton-shimmer"></div>
        <div class="skeleton-line short skeleton-shimmer"></div>
        <div class="skeleton-btn skeleton-shimmer"></div>
      </article>
    `
    )
    .join('');
}

function applyBootstrapConfig(cfgData) {
  if (!cfgData) return;
  state.config = cfgData;
  $('#testing-mode-badge').hidden = true;
  $('#cred-status-pill').hidden = true;
  $('#buyer-no-cred-alert').hidden = true;

  $('#cfg-username').value = state.config.username || '';
  $('#cfg-apikey-hint').textContent = state.config.hasApiKey
    ? `Production Key tersimpan: ${state.config.apiKeyMasked}`
    : 'Belum ada Production API Key tersimpan.';
  $('#cfg-dev-apikey-hint').textContent = state.config.hasDevApiKey
    ? `Dev Key tersimpan: ${state.config.devApiKeyMasked}`
    : 'Belum ada Development Key (opsional untuk Mode Testing).';
  $('#cfg-testing-mode').checked = Boolean(state.config.testingMode);
  if ($('#set-sheets-webhook-url')) {
    $('#set-sheets-webhook-url').value = state.config.sheetsWebhookUrl || '';
  }
  $('#margin-type').value = state.config.profitMarginType || 'percent';
  $('#margin-value').value = state.config.profitMarginValue ?? 15;
  if ($('#cfg-google-client-id')) {
    $('#cfg-google-client-id').value = state.config.googleClientId || '';
  }
  if ($('#cfg-ochi-apikey-hint')) {
    $('#cfg-ochi-apikey-hint').textContent = state.config.hasOchiStoreApiKey
      ? `API Key OchiStore tersimpan: ${state.config.ochiStoreApiKeyMasked}`
      : 'Belum ada API Key OchiStore tersimpan.';
  }
  if ($('#cfg-ochi-proxy-url')) {
    $('#cfg-ochi-proxy-url').value = state.config.ochiStoreProxyUrl || '';
  }
  populatePromoPopupAdminForm(state.config.promoPopup || {});
  const mc = state.config.membershipConfig || {};
  if ($('#adm-mbr-tom-disc')) $('#adm-mbr-tom-disc').value = mc.tom?.discountPercent ?? 1;
  if ($('#adm-mbr-tom-price')) $('#adm-mbr-tom-price').value = mc.tom?.price ?? 50000;
  if ($('#adm-mbr-tomtom-disc')) $('#adm-mbr-tomtom-disc').value = mc.tomtom?.discountPercent ?? 2;
  if ($('#adm-mbr-tomtom-price')) $('#adm-mbr-tomtom-price').value = mc.tomtom?.price ?? 100000;
  if ($('#adm-mbr-tomtomtom-disc')) $('#adm-mbr-tomtomtom-disc').value = mc.tomtomtom?.discountPercent ?? 3;
  if ($('#adm-mbr-tomtomtom-price')) $('#adm-mbr-tomtomtom-price').value = mc.tomtomtom?.price ?? 300000;
  initGoogleSignIn(state.config.googleClientId || '');
  initTurnstileWidgets(state.config.turnstileSiteKey || '');

  const disabledPays = new Set((state.config.disabledPayments || []).map((x) => String(x).toUpperCase()));
  $$('.adm-pay-toggle').forEach((chk) => {
    chk.checked = !disabledPays.has(chk.value.toUpperCase());
  });
  if (disabledPays.has(String(state.selectedPayment || '').toUpperCase())) {
    const fallbackOrder = ['QRIS', 'SALDO_BUYER', 'DANA', 'GOPAY', 'BCA', 'BRI', 'MANDIRI', 'BNI', 'OVO', 'IPAYMU'];
    state.selectedPayment = fallbackOrder.find((m) => !disabledPays.has(m)) || 'QRIS';
    updatePaymentTriggerUI();
  }
}

// --- Initial Load (Single-Call Bootstrap, Tanpa Stale Cache) ---
async function loadConfigAndStore() {
  try {
    localStorage.removeItem('tomsky_cached_site_settings');
    localStorage.removeItem('tomsky_cached_games');
  } catch {}
  if (state.games.length === 0) {
    renderGamesSkeleton();
  }

  const bootRes = await apiFetch('/api/bootstrap');
  if (!bootRes.data?.ok) {
    renderFlashSaleSection();
    if (state.games.length === 0) {
      const grid = $('#games-grid');
      if (grid) {
        grid.innerHTML = `<div class="empty-state">Gagal memuat produk dari server. <button type="button" class="btn btn-primary btn-xs" onclick="loadConfigAndStore()">Coba Lagi</button></div>`;
      }
    }
    return;
  }

  const d = bootRes.data;
  if (d.settings) applySiteSettings(d.settings);
  if (Array.isArray(d.paymentAccounts)) {
    state.paymentAccounts = d.paymentAccounts;
  }
  if (d.config) applyBootstrapConfig(d.config);

  if (state.adminToken && !d.isAdmin) {
    state.adminUnlocked = false;
    saveAdminSession('');
  } else {
    state.adminUnlocked = Boolean(d.isAdmin);
    if (state.adminUnlocked) {
      if ($('#admin-lock-screen')) $('#admin-lock-screen').hidden = true;
      if ($('#admin-dashboard-content')) $('#admin-dashboard-content').hidden = false;
    }
  }

  if (d.buyer) {
    state.buyer = d.buyer;
    saveBuyerHint(d.buyer);
  } else {
    state.buyer = null;
    if (state.buyerToken) saveBuyerSession('');
    else saveBuyerHint(null);
  }
  updateBuyerUI();
  maybeShowInitialPromoPopup();

  state.games = d.games || [];
  renderGamesGrid();
  populatePromoPopupGamesSelect();
  if (state.pendingOrderGameId) {
    const pendingMatch = state.games.find(
      (g) => g.id === state.pendingOrderGameId || g.slug === state.pendingOrderGameId
    );
    if (pendingMatch) {
      state.pendingOrderGameId = null;
      openGameOrder(pendingMatch.id, false);
    }
  }
  if (state.selectedGame) {
    const updated = state.games.find((g) => g.id === state.selectedGame.id);
    if (updated) {
      state.selectedGame = updated;
      renderOrderProducts();
    }
  }
}

function populatePromoPopupGamesSelect() {
  const sel = $('#set-promo-popup-game');
  if (!sel) return;
  const prev = sel.value || state.config?.promoPopup?.targetGameId || '';
  sel.innerHTML =
    '<option value="">-- Pilih Game --</option>' +
    (state.games || [])
      .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.shortName || g.name)}</option>`)
      .join('');
  if (prev) sel.value = prev;
}

function syncPromoPopupTargetInputs() {
  const type = $('#set-promo-popup-target-type')?.value || 'game';
  if ($('#set-promo-popup-game-wrap')) $('#set-promo-popup-game-wrap').hidden = type !== 'game';
  if ($('#set-promo-popup-url-wrap')) $('#set-promo-popup-url-wrap').hidden = type !== 'url';
}

function populatePromoPopupAdminForm(promo = {}) {
  if ($('#set-promo-popup-enabled')) $('#set-promo-popup-enabled').checked = Boolean(promo.enabled);
  if ($('#set-promo-popup-badge')) $('#set-promo-popup-badge').value = promo.badge || 'PROMO SPESIAL';
  if ($('#set-promo-popup-title')) $('#set-promo-popup-title').value = promo.title || '';
  if ($('#set-promo-popup-subtitle')) $('#set-promo-popup-subtitle').value = promo.subtitle || '';
  if ($('#set-promo-popup-img')) $('#set-promo-popup-img').value = promo.imageUrl || '';
  if ($('#set-promo-popup-cta')) $('#set-promo-popup-cta').value = promo.ctaText || 'Lihat Promo Sekarang';
  if ($('#set-promo-popup-target-type')) {
    $('#set-promo-popup-target-type').value = promo.targetType || 'game';
  }
  if ($('#set-promo-popup-game') && promo.targetGameId) {
    $('#set-promo-popup-game').value = promo.targetGameId;
  }
  if ($('#set-promo-popup-url')) $('#set-promo-popup-url').value = promo.targetUrl || '';
  const prevImg = $('#set-promo-popup-preview');
  if (prevImg) {
    if (promo.imageUrl) {
      prevImg.src = promo.imageUrl;
      prevImg.hidden = false;
    } else {
      prevImg.hidden = true;
    }
  }
  syncPromoPopupTargetInputs();
}

let activePromoPopupData = null;
let activePromoPopupIsPreview = false;

function closePromoPopupModal() {
  const modal = $('#promo-popup-modal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.style.overflow = '';
}

function navigatePromoPopupTarget(promo) {
  const t = String(promo?.targetType || 'game').toLowerCase();
  closePromoPopupModal();
  if (t === 'game') {
    if (promo?.targetGameId) openGameOrder(promo.targetGameId);
    else navigateRoute('/');
  } else if (t === 'topup') {
    navigateRoute('/profile/isi-saldo');
  } else if (t === 'membership') {
    navigateRoute('/profile/membership');
  } else if (t === 'giftcard') {
    navigateRoute('/profile/gift-card');
  } else if (t === 'pricelist') {
    navigateRoute('/daftar-harga');
  } else if (t === 'url') {
    const rawUrl = String(promo?.targetUrl || '').trim();
    if (/^https?:\/\//i.test(rawUrl)) {
      window.open(rawUrl, '_blank', 'noopener,noreferrer');
    } else if (rawUrl) {
      navigateRoute(rawUrl);
    } else {
      navigateRoute('/');
    }
  }
}

function openPromoPopupModal(promo, { isPreview = false } = {}) {
  const modal = $('#promo-popup-modal');
  if (!modal || !promo) return;
  activePromoPopupData = promo;
  activePromoPopupIsPreview = Boolean(isPreview);

  const imgWrap = $('#promo-popup-img-wrap');
  const imgEl = $('#promo-popup-img');
  const badgeEl = $('#promo-popup-badge');
  const titleEl = $('#promo-popup-title');
  const subEl = $('#promo-popup-subtitle');
  const dontShowChk = $('#chk-promo-popup-dont-show');
  if (dontShowChk) dontShowChk.checked = false;

  const imgUrl = String(promo.imageUrl || '').trim();
  if (imgWrap && imgEl) {
    imgWrap.hidden = !imgUrl;
    if (imgUrl) {
      imgEl.fetchPriority = 'high';
      imgEl.decoding = 'async';
      imgEl.src = imgUrl;
    }
  }
  if (badgeEl) {
    const b = String(promo.badge || '').trim();
    badgeEl.textContent = b;
    badgeEl.hidden = !b;
  }
  if (titleEl) {
    const ttl = String(promo.title || '').trim();
    titleEl.textContent = ttl;
    titleEl.hidden = !ttl;
  }
  if (subEl) {
    const sub = String(promo.subtitle || '').trim();
    subEl.textContent = sub;
    subEl.hidden = !sub;
  }
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
}

function maybeShowInitialPromoPopup() {
  if (state.promoPopupShownThisSession) return;
  const promo = state.config?.promoPopup;
  if (!promo || !promo.enabled) return;
  if (!String(promo.imageUrl || '').trim() && !String(promo.title || '').trim()) return;
  const h = String(window.location.hash || '').toLowerCase();
  const p = String(window.location.pathname || '').toLowerCase();
  if (h.startsWith('#/admin') || p.startsWith('/admin')) return;
  const dismissedVer = localStorage.getItem('tomsky_promo_popup_dismissed') || '';
  const curVer = String(promo.version || '1');
  if (dismissedVer === curVer) return;

  state.promoPopupShownThisSession = true;
  openPromoPopupModal(promo, { isPreview: false });
}

// --- Flash Sale Section ---
let flashSaleTimerStarted = false;

function startFlashSaleTimer() {
  if (flashSaleTimerStarted) return;
  flashSaleTimerStarted = true;
  const update = () => {
    const now = new Date();
    const rawEnd = state.config?.flashSaleConfig?.endsAt;
    let end = rawEnd ? new Date(rawEnd) : null;
    if (!end || Number.isNaN(end.getTime())) {
      end = new Date(now);
      end.setHours(23, 59, 59, 999);
    }
    const diff = Math.max(0, Math.floor((end.getTime() - now.getTime()) / 1000));
    const hh = String(Math.floor(diff / 3600)).padStart(2, '0');
    const mm = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
    const ss = String(diff % 60).padStart(2, '0');
    if ($('#fs-hh')) $('#fs-hh').textContent = hh;
    if ($('#fs-mm')) $('#fs-mm').textContent = mm;
    if ($('#fs-ss')) $('#fs-ss').textContent = ss;
  };
  update();
  setInterval(update, 1000);
}

function renderFlashSaleSection() {
  const sec = $('#flash-sale-section');
  const track = $('#flash-sale-track');
  if (!sec || !track) return;

  const lang = localStorage.getItem('tomsky_lang') === 'en' ? 'en' : 'id';
  const fsCfg = state.config?.flashSaleConfig;
  if (!fsCfg || !fsCfg.enabled || !Array.isArray(fsCfg.items) || fsCfg.items.length === 0) {
    sec.hidden = true;
    track.innerHTML = '';
    return;
  }

  if (fsCfg.endsAt) {
    const endMs = new Date(fsCfg.endsAt).getTime();
    if (!Number.isFinite(endMs) || endMs <= Date.now()) {
      sec.hidden = true;
      track.innerHTML = '';
      return;
    }
  }

  const deals = [];
  const itemMap = new Map(fsCfg.items.map((it) => [it.sku, it]));
  for (const g of state.games || []) {
    for (const p of g.products || []) {
      const fsItem = itemMap.get(p.buyer_sku_code);
      if (!fsItem) continue;
      const newP = Number(p.sell_price || fsItem.flashPrice || 0);
      const orig = Number(p.original_price || p.sell_price || newP);
      deals.push({
        type: 'game',
        gameId: g.id,
        gameName: g.name,
        thumb: g.thumbnail || `/images/games/${g.id}.jpg`,
        productName: p.product_name,
        oldPrice: orig > newP ? orig : Math.round(newP * 1.15),
        newPrice: newP,
        saveAmount: Math.max(0, (orig > newP ? orig : Math.round(newP * 1.15)) - newP),
        stock: Number(fsItem.stock || 20),
      });
    }
  }

  if (deals.length === 0) {
    sec.hidden = true;
    return;
  }

  sec.hidden = false;
  startFlashSaleTimer();

  track.innerHTML = deals
    .slice(0, 6)
    .map(
      (d, idx) => `
      <article class="flash-card" data-fs-idx="${idx}">
        <div>
          <div class="flash-card-top">
            <img class="flash-card-thumb" src="${escapeHtml(d.thumb)}" alt="${escapeHtml(d.gameName)}" onerror="this.src='/images/logo.png'" />
            <div class="flash-card-info">
              <div class="flash-card-game">${escapeHtml(d.gameName)}</div>
              <div class="flash-card-name">${escapeHtml(d.productName)}</div>
            </div>
          </div>
          <div class="flash-card-prices">
            <span class="flash-price-old">${formatRp(d.oldPrice)}</span>
            <span class="flash-price-new">${formatRp(d.newPrice)}</span>
          </div>
          <div class="flash-stock-bar">${lang === 'en' ? 'Remaining' : 'Tersisa'} ${d.stock}</div>
        </div>
        <div class="flash-card-foot">
          <span>${lang === 'en' ? 'Save' : 'Hemat'} ${formatRp(d.saveAmount)}</span>
          <span>&#9889;</span>
        </div>
      </article>
    `
    )
    .join('');

  track.querySelectorAll('.flash-card').forEach((el) => {
    el.addEventListener('click', () => {
      const item = deals[Number(el.dataset.fsIdx)];
      if (!item) return;
      if (item.type === 'membership') {
        navigateRoute('/profile/membership');
      } else if (item.gameId) {
        openGameOrder(item.gameId);
      }
    });
  });
}

function getEffectivePopularGames(activeGames) {
  const configuredIds = Array.isArray(state.config?.popularGameIds)
    ? state.config.popularGameIds
    : [];
  if (configuredIds.length > 0) {
    const out = [];
    for (const pid of configuredIds) {
      const found = activeGames.find((g) => g.id === pid);
      if (found && !out.some((x) => x.id === found.id)) out.push(found);
      if (out.length >= 12) break;
    }
    if (out.length > 0) return out;
  }
  const priorityIds = [
    'mobile-legends',
    'mlbb-gift-skin',
    'mlbb-via-login',
    'free-fire',
    'pubg-mobile',
    'valorant',
  ];
  const picked = [];
  for (const pid of priorityIds) {
    const found = activeGames.find((g) => g.id === pid);
    if (found) picked.push(found);
  }
  for (const g of activeGames) {
    if (picked.length >= 6) break;
    if (!picked.some((x) => x.id === g.id)) picked.push(g);
  }
  return picked.slice(0, 6);
}

function renderSnowCap(variant) {
  const counts = { pop: 6, cat: 5, nom: 4 };
  const total = counts[variant] || 0;
  if (!total) return '';
  let clumps = '';
  for (let i = 1; i <= total; i += 1) {
    clumps +=
      `<div class="snow-clump snow-clump-${i}">` +
      `<img class="snow-es" src="/images/snow/${variant}-es-${i}.svg" alt="" />` +
      `<img class="snow-white" src="/images/snow/${variant}-salju-${i}.svg" alt="" />` +
      `<img class="snow-flake snow-flake-1" src="/images/snow/serpihan-1.svg" alt="" />` +
      `<img class="snow-flake snow-flake-2" src="/images/snow/serpihan-2.svg" alt="" />` +
      `</div>`;
  }
  return `<div class="snow-cap snow-cap-${variant}" aria-hidden="true">${clumps}</div>`;
}

function updateSnowInputStep(inputEl) {
  const wrap = inputEl?.closest?.('.snow-input-wrap');
  if (!wrap) return;
  const len = String(inputEl.value || '').trim().length;
  const step = len >= 4 ? 4 : len;
  wrap.setAttribute('data-snow-step', String(step));
}

function syncSnowInputs() {
  document.querySelectorAll('.snow-input-wrap input').forEach(updateSnowInputStep);
}

function initSnowInputs() {
  document.querySelectorAll('.snow-input-wrap input').forEach((inputEl) => {
    ['input', 'change', 'focus', 'blur'].forEach((evt) => {
      inputEl.addEventListener(evt, () => updateSnowInputStep(inputEl));
    });
    updateSnowInputStep(inputEl);
  });
}

function renderPopularGamesStrip() {
  const sec = $('#popular-section');
  const grid = $('#popular-games-grid');
  if (!sec || !grid) return;
  if ($('#btn-edit-popular-games')) {
    $('#btn-edit-popular-games').hidden = !state.adminUnlocked;
  }
  const active = (state.games || []).filter((g) => !g.disabled);
  const q = state.searchQuery.trim();
  if (!active.length || q) {
    sec.hidden = true;
    return;
  }
  const picked = getEffectivePopularGames(active);
  sec.hidden = picked.length === 0;
  grid.innerHTML = picked
    .map((g, idx) => {
      const thumb = g.thumbnail || `/images/games/${g.id}.jpg`;
      return `
        <article class="popular-card" data-game-id="${escapeHtml(g.id)}" style="animation-delay:${idx * 55}ms;">
          <div class="popular-card-bg-clip"><div class="popular-card-bg" style="background-image:url('${escapeHtml(thumb)}');"></div></div>
          <img class="popular-card-thumb" src="${escapeHtml(thumb)}" alt="${escapeHtml(g.name)}" onerror="this.src='/images/logo.png'" />
          <div class="popular-card-info">
            <h4>${escapeHtml(g.shortName || g.name)}</h4>
            <small>${escapeHtml(g.publisher || g.category || 'Instan')}</small>
          </div>
          <span class="popular-card-badge">${escapeHtml(g.badge || 'Populer')}</span>
          ${renderSnowCap('pop')}
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('.popular-card').forEach((card) => {
    card.addEventListener('click', () => openGameOrder(card.dataset.gameId));
  });
}

// --- Buyer Storefront ---
function renderGamesGrid() {
  // Render Flash Sale strip & Popular strip
  renderFlashSaleSection();
  renderPopularGamesStrip();

  const grid = $('#games-grid');
  const q = state.searchQuery.trim().toLowerCase();
  const cat = state.activeCategory;

  const filtered = state.games.filter((g) => {
    if (g.disabled) return false;
    const matchCat = cat === 'ALL' || g.category === cat;
    const matchQ =
      !q ||
      g.name.toLowerCase().includes(q) ||
      g.publisher.toLowerCase().includes(q) ||
      g.category.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Tidak ada game yang cocok dengan pencarian Anda.</div>`;
    if ($('#games-show-more-wrap')) $('#games-show-more-wrap').hidden = true;
    return;
  }

  const isReorder = Boolean(state.adminUnlocked && state.reorderMode);
  const w = window.innerWidth;
  const twoRowLimit =
    w <= 380
      ? 4
      : w <= 1024
        ? 6
        : (grid.clientWidth > 0 ? Math.max(2, Math.floor((grid.clientWidth + 18) / (240 + 18))) : 5) * 2;
  const shouldPaginate = !isReorder && !q && filtered.length > twoRowLimit;
  const visibleGames = shouldPaginate && !state.showAllGames ? filtered.slice(0, twoRowLimit) : filtered;
  const showMoreWrap = $('#games-show-more-wrap');
  const showMoreBtn = $('#btn-show-more-games');
  if (showMoreWrap && showMoreBtn) {
    showMoreWrap.hidden = !shouldPaginate;
    if (shouldPaginate) {
      const langNow = localStorage.getItem('tomsky_lang') === 'en' ? 'en' : 'id';
      showMoreBtn.textContent = state.showAllGames
        ? langNow === 'en'
          ? 'Show Less'
          : 'Tampilkan Lebih Sedikit'
        : langNow === 'en'
          ? 'Show More...'
          : 'Tampilkan Lainnya...';
    }
  }

  const lang = localStorage.getItem('tomsky_lang') === 'en' ? 'en' : 'id';
  const prodLabel = lang === 'en' ? 'Products' : 'Produk';
  const ctaLabel = lang === 'en' ? 'Top Up' : 'Topup';
  grid.innerHTML = visibleGames
    .map((g) => {
      const prices = (g.products || [])
        .filter((p) => p.active !== false && Number(p.sell_price || p.price) > 0)
        .map((p) => Number(p.sell_price || p.price));
      const minPrice = prices.length ? Math.min(...prices) : 0;
      const ctaText = minPrice > 0 ? `Mulai ${formatRp(minPrice)}` : 'Top Up Sekarang';

      const pubDisplay = /^non[-_\s]*digiflazz$/i.test(String(g.publisher || '').trim()) ? 'Tomsky Shop' : g.publisher;
      return `
      <article class="game-card ${isReorder ? 'reorder-active' : ''}" data-game-id="${escapeHtml(g.id)}" ${isReorder ? 'draggable="true"' : ''}>
        <div class="game-card-banner" style="background: linear-gradient(135deg, ${escapeHtml(g.accent)}44, #0b1628);">
          <img class="game-banner-img" src="${escapeHtml(g.thumbnail || `/images/games/${g.id}.jpg`)}" alt="${escapeHtml(g.name)}" loading="lazy" onload="this.parentElement.classList.add('has-img')" onerror="this.style.display='none'" />
          ${g.badge ? `<span class="game-badge">${escapeHtml(g.badge)}</span>` : ''}
          ${
            isReorder
              ? `<div class="game-card-reorder-ctrl">
                  <button type="button" class="btn-move-card" data-id="${escapeHtml(g.id)}" data-dir="-1" title="Geser Kiri">&larr;</button>
                  <button type="button" class="btn-move-card" data-id="${escapeHtml(g.id)}" data-dir="1" title="Geser Kanan">&rarr;</button>
                </div>`
              : ''
          }
          <div class="game-icon" style="background:${escapeHtml(g.accent)}">${escapeHtml(g.icon)}</div>
        </div>
        <div class="game-card-body">
          <h3>${escapeHtml(g.name)}</h3>
          <p>${escapeHtml(pubDisplay)} &bull; ${g.productCount} ${prodLabel}</p>
          <div class="game-card-foot">
            <div class="game-card-cta">${ctaLabel}</div>
          </div>
        </div>
        ${renderSnowCap('cat')}
      </article>
    `;
    })
    .join('');

  if (isReorder) {
    const moveGameInState = (fromId, toIndexOrDelta, isAbsolute = false) => {
      const idx = state.games.findIndex((x) => x.id === fromId);
      if (idx === -1) return;
      const targetIdx = isAbsolute
        ? Math.max(0, Math.min(state.games.length - 1, toIndexOrDelta))
        : Math.max(0, Math.min(state.games.length - 1, idx + toIndexOrDelta));
      if (idx === targetIdx) return;
      const [item] = state.games.splice(idx, 1);
      state.games.splice(targetIdx, 0, item);
      renderGamesGrid();
    };
    grid.querySelectorAll('.btn-move-card').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        moveGameInState(btn.dataset.id, Number(btn.dataset.dir || 0), false);
      });
    });
    let dragSrcId = null;
    grid.querySelectorAll('.game-card').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        dragSrcId = card.dataset.gameId;
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        card.classList.add('drag-over');
      });
      card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        card.classList.remove('drag-over');
        const targetId = card.dataset.gameId;
        if (!dragSrcId || dragSrcId === targetId) return;
        const targetIdx = state.games.findIndex((x) => x.id === targetId);
        if (targetIdx !== -1) moveGameInState(dragSrcId, targetIdx, true);
      });
    });
  } else {
    $$('.game-card').forEach((card) => {
      card.addEventListener('click', () => openGameOrder(card.dataset.gameId));
    });
  }
}

function resolveEffectiveOrderInput(game, product = null) {
  const dd = product?.dropdownConfig || {};
  const mode = ['digiflazz', 'nondigiflazz', 'via_login'].includes(dd.validationMode)
    ? dd.validationMode
    : 'inherit';
  const isViaLogin =
    mode === 'via_login'
      ? true
      : mode === 'digiflazz' || mode === 'nondigiflazz'
        ? false
        : Boolean(game.needsPassword || game.inputMode === 'via_login');
  const needsServer = isViaLogin
    ? false
    : typeof dd.needsServer === 'boolean'
      ? dd.needsServer
      : Boolean(game.needsServer);
  const checkSku =
    mode === 'nondigiflazz' || isViaLogin
      ? ''
      : mode === 'digiflazz'
        ? String(dd.checkSku || game.checkSku || '').trim()
        : String(game.checkSku || '').trim();
  const idLabel =
    dd.idLabel || game.idLabel || (isViaLogin ? 'Email / Akun Login' : 'User ID');
  const serverLabel = dd.serverLabel || game.serverLabel || 'Server / Zone ID';
  const extraLabel = dd.extraLabel || game.extraLabel || '';
  const needsExtra = Boolean(dd.extraLabel) || Boolean(game.needsExtra && game.extraLabel);
  const helperText =
    dd.helperText ||
    game.helperText ||
    (isViaLogin
      ? 'Masukkan email & password akun game Anda dengan benar.'
      : '');
  const idPlaceholder = dd.idLabel
    ? `Masukkan ${dd.idLabel}`
    : isViaLogin
      ? 'contoh@gmail.com'
      : game.idPlaceholder || 'Masukkan User ID';
  const serverPlaceholder = dd.serverLabel
    ? `Masukkan ${dd.serverLabel}`
    : game.serverPlaceholder || 'Contoh: 2134';
  const extraPlaceholder = dd.extraLabel
    ? `Masukkan ${dd.extraLabel}`
    : game.extraPlaceholder || `Masukkan ${extraLabel || 'info tambahan'}`;

  return {
    validationMode: mode,
    isViaLogin,
    needsServer,
    checkSku,
    idLabel,
    serverLabel,
    extraLabel,
    needsExtra,
    helperText,
    idPlaceholder,
    serverPlaceholder,
    extraPlaceholder,
  };
}

function applyOrderInputConfig(game, product = null, { preserveValues = false } = {}) {
  if (!game) return;
  const eff = resolveEffectiveOrderInput(game, product);

  $('#order-helper-text').textContent = eff.helperText;
  $('#order-id-label').textContent = eff.idLabel;
  $('#order-user-id').placeholder = eff.idPlaceholder;
  if (!preserveValues) {
    $('#order-user-id').value = '';
  }

  const serverField = $('#order-server-field');
  const zoneInput = $('#order-zone-id');
  const zoneSelect = $('#order-zone-select');
  const passField = $('#order-password-field');
  const passInput = $('#order-login-password');
  const btnCheckId = $('#btn-check-game-id');

  if (passField && passInput) {
    passField.hidden = !eff.isViaLogin;
    if (!preserveValues) passInput.value = '';
    passInput.required = eff.isViaLogin;
  }

  const extraField = $('#order-extra-field');
  const extraInput = $('#order-extra-input');
  const extraLabel = $('#order-extra-label');
  if (extraField && extraInput) {
    extraField.hidden = !eff.needsExtra;
    if (!preserveValues) extraInput.value = '';
    extraInput.required = false;
    if (extraLabel && eff.extraLabel) extraLabel.textContent = eff.extraLabel;
    extraInput.placeholder = eff.extraPlaceholder;
  }

  if (btnCheckId) {
    btnCheckId.hidden = eff.isViaLogin || !eff.checkSku;
  }

  if (eff.needsServer) {
    serverField.hidden = false;
    $('#order-server-label').textContent = eff.serverLabel;
    if (game.serverType === 'select' && Array.isArray(game.serverOptions) && typeof product?.dropdownConfig?.needsServer !== 'boolean') {
      zoneInput.hidden = true;
      zoneSelect.hidden = false;
      zoneSelect.innerHTML = game.serverOptions
        .map((opt) => `<option value="${escapeHtml(opt.value)}">${escapeHtml(opt.label)}</option>`)
        .join('');
    } else {
      zoneInput.hidden = false;
      zoneSelect.hidden = true;
      if (!preserveValues) zoneInput.value = '';
      zoneInput.placeholder = eff.serverPlaceholder;
    }
  } else {
    serverField.hidden = true;
    if (!preserveValues) zoneInput.value = '';
  }

  $('#order-check-sku-hint').textContent =
    eff.validationMode === 'nondigiflazz'
      ? 'Input Manual (Tanpa Cek ID Digiflazz)'
      : eff.checkSku
        ? `SKU Cek: ${eff.checkSku}`
        : 'SKU Cek ID belum diset di Admin';
  if (!preserveValues || !eff.checkSku) {
    $('#check-id-result').hidden = true;
    if (!eff.checkSku) state.verifiedNickname = null;
  }
  syncSnowInputs();
}

function openGameOrder(gameId, updateUrl = true) {
  const game = state.games.find((g) => g.id === gameId);
  if (!game) return;

  if (updateUrl) {
    const targetHash = `#/order/${encodeURIComponent(game.id)}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }
  const storeName = state.siteSettings?.store_name || 'Tomsky Shop';
  document.title = `${game.name} — ${storeName}`;

  state.selectedGame = game;
  state.selectedProduct = null;
  state.verifiedNickname = null;

  $('#buyer-catalog-view').hidden = true;
  $('#buyer-order-view').hidden = false;

  $('#order-game-header').textContent = `${game.name} (${game.publisher})`;
  applyOrderInputConfig(game, null, { preserveValues: false });
  $('#order-product-search').value = '';

  syncManualOrderContactRequirement();
  syncOrderDropdowns();
  renderOrderProducts();
  updateCheckoutSummary();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  autoSyncStorePrices(gameId);
}

async function autoSyncStorePrices(gameId) {
  try {
    const syncRes = await apiFetch('/api/store/sync-prices', { method: 'POST' });
    if (!syncRes.data?.ok || !syncRes.data?.synced) return;

    const storeRes = await apiFetch('/api/store/games');
    if (!storeRes.data?.ok) return;

    state.games = storeRes.data.games || [];
    renderGamesGrid();

    if (state.selectedGame?.id === gameId) {
      const updatedGame = state.games.find((g) => g.id === gameId);
      if (updatedGame) {
        state.selectedGame = updatedGame;
        if (state.selectedProduct) {
          const updatedProd = (updatedGame.products || []).find(
            (p) => p.buyer_sku_code === state.selectedProduct.buyer_sku_code
          );
          if (updatedProd) state.selectedProduct = updatedProd;
        }
        renderOrderProducts();
        updateCheckoutSummary();
      }
    }
  } catch {
    // Abaikan error auto-sync background agar pengalaman user tidak terganggu
  }
}

function getZoneValue() {
  const serverField = $('#order-server-field');
  if (!serverField || serverField.hidden) return '';
  const zoneSelect = $('#order-zone-select');
  if (zoneSelect && !zoneSelect.hidden) return zoneSelect.value;
  return $('#order-zone-id')?.value.trim() || '';
}

function renderOrderProducts() {
  const game = state.selectedGame;
  if (!game) return;

  const q = ($('#order-product-search').value || '').trim().toLowerCase();
  const list = (game.products || []).filter(
    (p) =>
      !q ||
      p.product_name.toLowerCase().includes(q) ||
      p.buyer_sku_code.toLowerCase().includes(q) ||
      String(p.dropdownConfig?.groupName || '').toLowerCase().includes(q)
  );

  const emptyEl = $('#order-products-empty');
  const grid = $('#order-products-grid');

  if (game.products.length === 0) {
    emptyEl.hidden = false;
    grid.innerHTML = '';
    return;
  }

  emptyEl.hidden = true;
  if (list.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Tidak ada nominal yang cocok.</div>`;
    return;
  }

  const renderProductCardHtml = (p) => {
    const selected = state.selectedProduct?.buyer_sku_code === p.buyer_sku_code;
    return `
      <div class="product-card ${selected ? 'selected' : ''} ${!p.is_active ? 'disabled' : ''}" data-sku="${escapeHtml(p.buyer_sku_code)}">
        ${p.image_url ? `<img src="${escapeHtml(p.image_url)}" alt="" style="width:40px;height:40px;border-radius:8px;object-fit:cover;margin-bottom:6px;" />` : ''}
        <div class="prod-name">${escapeHtml(p.product_name)}</div>
        ${!p.is_active ? '<div class="prod-sku">(Sedang Gangguan)</div>' : ''}
        <div class="prod-price">
          ${p.original_price ? `<span class="prod-orig-price">${formatRp(p.original_price)}</span>` : ''}
          ${formatRp(p.sell_price)}
          ${p.isAdminCostPrice ? '<span class="admin-cost-pill">Modal</span>' : ''}
        </div>
        ${renderSnowCap('nom')}
      </div>
    `;
  };

  const hasGroups = list.some((p) => String(p.dropdownConfig?.groupName || '').trim() !== '');
  if (!hasGroups) {
    grid.innerHTML = list.map(renderProductCardHtml).join('');
  } else {
    const grouped = new Map();
    const ungrouped = [];
    for (const p of list) {
      const grp = String(p.dropdownConfig?.groupName || '').trim();
      if (!grp) {
        ungrouped.push(p);
      } else {
        if (!grouped.has(grp)) grouped.set(grp, []);
        grouped.get(grp).push(p);
      }
    }
    if (ungrouped.length > 0) {
      grouped.set('Lainnya', ungrouped);
    }
    let html = '';
    for (const [groupLabel, items] of grouped.entries()) {
      html += `<div class="prod-group-heading"><span>${escapeHtml(groupLabel)}</span></div>`;
      html += items.map(renderProductCardHtml).join('');
    }
    grid.innerHTML = html;
  }

  $$('#order-products-grid .product-card').forEach((card) => {
    card.addEventListener('click', () => {
      if (card.classList.contains('disabled')) return;
      const prod = game.products.find(
        (p) => p.buyer_sku_code === card.dataset.sku
      );
      if (!prod) return;
      state.selectedProduct = prod;
      applyOrderInputConfig(game, prod, { preserveValues: true });
      syncManualOrderContactRequirement();
      syncOrderDropdowns();
      renderOrderProducts();
      updateCheckoutSummary();
    });
  });
}

function syncOrderDropdowns() {
  const g = state.selectedGame;
  const p = state.selectedProduct;
  const pdd = p?.dropdownConfig || {};
  const opt1 = Array.isArray(pdd.options1) && pdd.options1.length
    ? pdd.options1
    : Array.isArray(g?.dropdownOptions) ? g.dropdownOptions : [];
  const lbl1 = (Array.isArray(pdd.options1) && pdd.options1.length ? pdd.label1 : '') || g?.dropdownLabel || 'Pilih Variasi';

  const opt2 = Array.isArray(pdd.options2) && pdd.options2.length
    ? pdd.options2
    : Array.isArray(g?.dropdown2Options) ? g.dropdown2Options : [];
  const lbl2 = (Array.isArray(pdd.options2) && pdd.options2.length ? pdd.label2 : '') || g?.dropdown2Label || 'Pilih Opsi';

  state.orderDropdownOptions = { 1: opt1, 2: opt2 };
  state.orderDropdownLabels = { 1: lbl1, 2: lbl2 };

  const f1 = $('#order-dropdown1-field');
  const s1 = $('#order-dropdown1-select');
  const l1 = $('#order-dropdown1-label');
  const t1 = $('#order-dropdown1-text');
  if (f1 && s1) {
    f1.hidden = opt1.length === 0;
    if (l1) l1.textContent = lbl1;
    s1.innerHTML = opt1.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('');
    if (t1) t1.textContent = s1.value || opt1[0] || '-';
  }

  const f2 = $('#order-dropdown2-field');
  const s2 = $('#order-dropdown2-select');
  const l2 = $('#order-dropdown2-label');
  const t2 = $('#order-dropdown2-text');
  if (f2 && s2) {
    f2.hidden = opt2.length === 0;
    if (l2) l2.textContent = lbl2;
    s2.innerHTML = opt2.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('');
    if (t2) t2.textContent = s2.value || opt2[0] || '-';
  }
}

let activeDdPickerSlot = null;

function renderDdPickerList(query = '') {
  const listEl = $('#dd-picker-list');
  const countEl = $('#dd-picker-count');
  if (!listEl || !activeDdPickerSlot) return;
  const slot = activeDdPickerSlot;
  const opts = state.orderDropdownOptions?.[slot] || [];
  const currentVal = $(`#order-dropdown${slot}-select`)?.value || '';
  const q = String(query || '').trim().toLowerCase();
  const matched = q ? opts.filter((o) => o.toLowerCase().includes(q)) : opts;

  if (countEl) {
    countEl.textContent = q
      ? `Menampilkan ${matched.length} dari ${opts.length} pilihan`
      : `${opts.length} pilihan tersedia`;
  }

  if (matched.length === 0) {
    listEl.innerHTML = `<div class="dd-picker-empty">Tidak ada pilihan yang cocok dengan "${escapeHtml(query)}".</div>`;
    return;
  }

  listEl.innerHTML = matched
    .map(
      (opt) =>
        `<button type="button" class="dd-picker-item ${opt === currentVal ? 'active' : ''}" data-dd-val="${escapeHtml(opt)}"><span>${escapeHtml(opt)}</span>${opt === currentVal ? '<span>✓</span>' : ''}</button>`
    )
    .join('');
}

function openDdPicker(slot) {
  const modal = $('#dd-picker-modal');
  const opts = state.orderDropdownOptions?.[slot] || [];
  if (!modal || opts.length === 0) return;
  activeDdPickerSlot = slot;
  const titleEl = $('#dd-picker-title');
  if (titleEl) titleEl.textContent = state.orderDropdownLabels?.[slot] || 'Pilih Variasi';
  const searchEl = $('#dd-picker-search');
  if (searchEl) searchEl.value = '';
  renderDdPickerList('');
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => {
    const activeItem = modal.querySelector('.dd-picker-item.active');
    if (activeItem) activeItem.scrollIntoView({ block: 'nearest' });
    if (window.innerWidth > 640 && searchEl) searchEl.focus();
  });
}

function closeDdPicker() {
  const modal = $('#dd-picker-modal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.style.overflow = '';
  activeDdPickerSlot = null;
}

function updateCheckoutSummary() {
  const g = state.selectedGame;
  const userId = $('#order-user-id').value.trim();
  const zoneId = getZoneValue();
  const dd1 = !$('#order-dropdown1-field')?.hidden ? ($('#order-dropdown1-select')?.value || '').trim() : '';
  const dd2 = !$('#order-dropdown2-field')?.hidden ? ($('#order-dropdown2-select')?.value || '').trim() : '';
  const baseTarget = zoneId ? `${userId} (${zoneId})` : userId || '-';
  const target = [baseTarget, dd1, dd2].filter((x) => x && x !== '-').join(' • ') || '-';

  $('#sum-game').textContent = g ? g.shortName : '-';
  $('#sum-product').textContent = state.selectedProduct
    ? state.selectedProduct.product_name
    : 'Belum dipilih';
  $('#sum-target').textContent = target;
  $('#sum-nick').textContent = state.verifiedNickname || 'Belum dicek';

  const baseSell = state.selectedProduct ? Number(state.selectedProduct.sell_price || 0) : 0;
  let promoDisc = 0;
  const promoRow = $('#sum-promo-row');
  if (
    state.appliedPromo &&
    state.selectedProduct &&
    state.appliedPromo.sku === state.selectedProduct.buyer_sku_code
  ) {
    promoDisc = Number(state.appliedPromo.discountAmount || 0);
    if (promoRow) {
      promoRow.hidden = false;
      $('#sum-promo-val').textContent = `-${formatRp(promoDisc)}`;
    }
  } else if (promoRow) {
    promoRow.hidden = true;
  }

  const finalDisplayPrice = Math.max(0, baseSell - promoDisc);
  $('#sum-price').textContent = state.selectedProduct
    ? `${formatRp(finalDisplayPrice)}${state.selectedProduct.isAdminCostPrice ? ' (Harga Asli Admin)' : ''}`
    : 'Rp 0';

  const passVal = $('#order-login-password')?.value || '';
  const eff = g ? resolveEffectiveOrderInput(g, state.selectedProduct) : null;
  const canOrder = Boolean(
    g &&
      eff &&
      state.selectedProduct &&
      userId &&
      (!eff.needsServer || zoneId) &&
      (!eff.isViaLogin || passVal)
  );
  $('#btn-submit-order').disabled = !canOrder;
  updatePaymentTriggerUI();
}

function getPaymentMethodMeta(code) {
  const c = String(code || 'QRIS').toUpperCase();
  const map = {
    SALDO_BUYER: {
      code: 'SALDO_BUYER',
      badge: 'WALLET',
      badgeClass: 'is-wallet',
      name: 'Saldo Tomsky',
      sub: state.buyer ? `Saldo: ${formatRp(state.buyer.balance)}` : 'Login untuk pakai saldo',
    },
    QRIS: {
      code: 'QRIS',
      badge: 'QRIS',
      badgeClass: '',
      name: 'QRIS (Support All Payment)',
      sub: 'Cukup dengan 1 HP, Unduh dan unggah QR kode ke Ewallet/mBanking milikmu.',
    },
    IPAYMU: {
      code: 'IPAYMU',
      badge: 'IPAYMU',
      badgeClass: 'is-wallet',
      name: 'iPaymu (QRIS / VA / E-Wallet Otomatis)',
      sub: 'Pembayaran otomatis & instan via iPaymu Payment Gateway.',
    },
    DANA: { code: 'DANA', badge: 'DANA', badgeClass: 'is-dana', name: 'DANA', sub: 'Transfer Manual E-Wallet' },
    GOPAY: { code: 'GOPAY', badge: 'GOPAY', badgeClass: 'is-gopay', name: 'GoPay', sub: 'Transfer Manual E-Wallet' },
    OVO: { code: 'OVO', badge: 'OVO', badgeClass: 'is-ovo', name: 'OVO', sub: 'Transfer Manual E-Wallet' },
    BCA: { code: 'BCA', badge: 'BCA', badgeClass: 'is-bank', name: 'Transfer BCA', sub: 'Transfer Manual Bank' },
    BRI: { code: 'BRI', badge: 'BRI', badgeClass: 'is-bank', name: 'Transfer BRI', sub: 'Transfer Manual Bank' },
    MANDIRI: { code: 'MANDIRI', badge: 'MDR', badgeClass: 'is-bank', name: 'Transfer Mandiri', sub: 'Transfer Manual Bank' },
    BNI: { code: 'BNI', badge: 'BNI', badgeClass: 'is-bank', name: 'Transfer BNI', sub: 'Transfer Manual Bank' },
  };
  return map[c] || map.QRIS;
}

function updatePaymentTriggerUI() {
  const badgeEl = $('#pay-trigger-badge');
  const nameEl = $('#pay-trigger-name');
  const subEl = $('#pay-trigger-sub');
  const priceEl = $('#pay-trigger-price');
  if (!badgeEl || !nameEl || !subEl || !priceEl) return;

  const meta = getPaymentMethodMeta(state.selectedPayment);
  badgeEl.className = `pay-mini-badge ${meta.badgeClass}`.trim();
  badgeEl.textContent = meta.badge;
  nameEl.textContent = meta.name;
  subEl.textContent = meta.sub;
  priceEl.textContent = state.selectedProduct ? formatRp(state.selectedProduct.sell_price) : '';
}

function openPaymentModal() {
  const modal = $('#payment-modal');
  const body = $('#payment-modal-body');
  if (!modal || !body) return;

  const price = state.selectedProduct ? Number(state.selectedProduct.sell_price || 0) : 0;
  const priceLabel = price > 0 ? formatRp(price) : 'Pilih produk';
  const buyerBal = state.buyer ? Number(state.buyer.balance || 0) : 0;
  const walletLoggedIn = Boolean(state.buyer);
  const walletEnough = walletLoggedIn && (price === 0 || buyerBal >= price);
  const disabledSet = new Set((state.config?.disabledPayments || []).map((x) => String(x).toUpperCase()));

  const walletRowHtml = !disabledSet.has('SALDO_BUYER')
    ? `
    <div class="pay-modal-group-title">Saldo Tomsky</div>
    <div class="pay-option-row ${!walletEnough ? 'is-disabled' : ''} ${state.selectedPayment === 'SALDO_BUYER' ? 'active' : ''}" data-pay-option="${walletEnough ? 'SALDO_BUYER' : ''}">
      <div class="pay-option-left">
        <span class="pay-mini-badge is-wallet">WALLET</span>
        <div class="pay-option-info">
          <strong>Saldo Tomsky</strong>
          <small>${walletLoggedIn ? `Saldo Anda: ${formatRp(buyerBal)}` : 'Saldo terpotong otomatis'}</small>
        </div>
      </div>
      <div class="pay-option-right">
        ${
          !walletLoggedIn
            ? `<span class="pay-insufficient">Belum login</span><button type="button" class="btn-pay-topup" data-pay-action="login">Masuk</button>`
            : !walletEnough
              ? `<span class="pay-insufficient">Saldo tidak cukup</span><button type="button" class="btn-pay-topup" data-pay-action="topup">Top Up</button>`
              : `<span class="pay-option-price">${escapeHtml(priceLabel)}</span>`
        }
      </div>
    </div>
  `
    : '';

  const qrisMeta = getPaymentMethodMeta('QRIS');
  const ipaymuMeta = getPaymentMethodMeta('IPAYMU');
  const ipaymuRowHtml =
    state.config?.hasIpaymu && !disabledSet.has('IPAYMU')
      ? `
    <div class="pay-modal-group-title">Pembayaran Otomatis (iPaymu)</div>
    <button type="button" class="pay-option-row ${state.selectedPayment === 'IPAYMU' ? 'active' : ''}" data-pay-option="IPAYMU">
      <div class="pay-option-left">
        <span class="pay-mini-badge is-wallet">IPAYMU</span>
        <div class="pay-option-info">
          <strong>${escapeHtml(ipaymuMeta.name)}</strong>
          <small>${escapeHtml(ipaymuMeta.sub)}</small>
        </div>
      </div>
      <div class="pay-option-right">
        <span class="pay-option-price">${escapeHtml(priceLabel)}</span>
      </div>
    </button>`
      : '';

  const qrisSingleHtml = !disabledSet.has('QRIS')
    ? `
    <div class="pay-modal-group-title">QRIS (Rekomendasi)</div>
    <button type="button" class="pay-option-row ${state.selectedPayment === 'QRIS' ? 'active' : ''}" data-pay-option="QRIS">
      <span class="pay-ribbon-cheapest">TERMURAH</span>
      <div class="pay-option-left">
        <span class="pay-mini-badge">QRIS</span>
        <div class="pay-option-info">
          <strong>${escapeHtml(qrisMeta.name)}</strong>
          <small>${escapeHtml(qrisMeta.sub)}</small>
        </div>
      </div>
      <div class="pay-option-right">
        <span class="pay-option-price">${escapeHtml(priceLabel)}</span>
      </div>
    </button>
  `
    : '';

  const qrisRowHtml = `${ipaymuRowHtml}${qrisSingleHtml}`;

  const otherCodes = ['DANA', 'GOPAY', 'OVO', 'BCA', 'BRI', 'MANDIRI', 'BNI'].filter(
    (c) => !disabledSet.has(c)
  );
  const otherRowsHtml = otherCodes.length
    ? `
    <div class="pay-modal-group-title">E-Wallet / Dompet Digital &amp; Transfer Bank</div>
    ${otherCodes
      .map((code) => {
        const m = getPaymentMethodMeta(code);
        return `
          <button type="button" class="pay-option-row ${state.selectedPayment === code ? 'active' : ''}" data-pay-option="${code}">
            <div class="pay-option-left">
              <span class="pay-mini-badge ${m.badgeClass}">${escapeHtml(m.badge)}</span>
              <div class="pay-option-info">
                <strong>${escapeHtml(m.name)}</strong>
                <small>${escapeHtml(m.sub)}</small>
              </div>
            </div>
            <div class="pay-option-right">
              <span class="pay-option-price">${escapeHtml(priceLabel)}</span>
            </div>
          </button>
        `;
      })
      .join('')}
  `
    : '';

  body.innerHTML = walletRowHtml + qrisRowHtml + otherRowsHtml;

  body.querySelectorAll('[data-pay-option]').forEach((el) => {
    const code = el.getAttribute('data-pay-option');
    if (!code) return;
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-pay-action]')) return;
      state.selectedPayment = code;
      updatePaymentTriggerUI();
      updateCheckoutSummary();
      modal.hidden = true;
    });
  });

  body.querySelectorAll('[data-pay-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.getAttribute('data-pay-action');
      modal.hidden = true;
      if (action === 'topup') navigateRoute('/profile/isi-saldo');
      if (action === 'login') navigateRoute('/login');
    });
  });

  modal.hidden = false;
}

async function handleCheckGameId(e) {
  e.preventDefault();
  if (state.isCheckingGameId) return;
  const g = state.selectedGame;
  if (!g) return;

  const eff = resolveEffectiveOrderInput(g, state.selectedProduct);
  if (eff.validationMode === 'nondigiflazz' || eff.isViaLogin) {
    showToast('Produk ini menggunakan mode input manual / tanpa cek ID Digiflazz.', 'err');
    return;
  }

  const userId = $('#order-user-id').value.trim();
  const zoneId = getZoneValue();
  if (!state.checkedIdResults) state.checkedIdResults = {};
  const clientCacheKey = `${eff.checkSku || g.id}:${userId}:${zoneId}`;

  let res;
  if (state.checkedIdResults[clientCacheKey]) {
    res = { data: state.checkedIdResults[clientCacheKey] };
  } else {
    const btn = $('#btn-check-game-id');
    state.isCheckingGameId = true;
    btn.disabled = true;
    btn.textContent = 'Mengecek ID...';
    try {
      res = await apiFetch('/api/game/check-id', {
        method: 'POST',
        body: JSON.stringify({
          gameId: g.id,
          userId,
          zoneId,
          buyer_sku_code: state.selectedProduct?.buyer_sku_code || '',
        }),
      });
      if (res.data?.ok && res.data?.valid) {
        state.checkedIdResults[clientCacheKey] = res.data;
      }
    } finally {
      state.isCheckingGameId = false;
      btn.disabled = false;
      btn.textContent = 'Cek Nickname';
    }
  }

  const box = $('#check-id-result');
  box.hidden = false;

  if (!res.data?.ok && !res.data?.raw) {
    $('#id-result-nick').textContent = 'Gagal Cek ID';
    $('#id-result-meta').textContent = res.data?.error || 'Terjadi kesalahan.';
    $('#id-result-badge').className = 'status-tag gagal';
    $('#id-result-badge').textContent = 'Error';
    $('#id-result-raw').textContent = JSON.stringify(res.data, null, 2);
    showToast(res.data?.error || 'Gagal cek ID', 'err');
    return;
  }

  const d = res.data;
  state.verifiedNickname = d.nickname || null;
  $('#id-result-nick').textContent =
    d.nickname ||
    (d.valid
      ? 'ID Valid'
      : d.pending
        ? 'Sedang mengecek ID...'
        : 'ID tidak ditemukan');
  $('#id-result-meta').textContent = `ID Akun: ${d.customerNo}`;
  $('#id-result-badge').className = `status-tag ${statusTagClass(d.status)}`;
  $('#id-result-badge').textContent = d.valid ? 'Valid' : d.pending ? 'Proses' : 'Gagal';
  updateCheckoutSummary();

  if (d.valid) showToast(`ID Valid! Nickname: ${d.nickname || d.customerNo}`);
  else showToast(d.pending ? 'Sedang mengecek ID...' : 'ID tidak ditemukan', d.pending ? 'ok' : 'err');
}

function syncManualOrderContactRequirement() {
  const g = state.selectedGame;
  const p = state.selectedProduct;
  const isManual = Boolean(
    g?.isManualGame || g?.inputMode === 'via_login' || p?.provider_type === 'MANUAL'
  );
  const input = $('#order-contact');
  const badge = $('#order-contact-badge');
  const hint = $('#order-contact-hint');
  if (input) {
    input.required = isManual;
    if (isManual && !input.value.trim() && state.buyerProfile?.whatsapp) {
      input.value = state.buyerProfile.whatsapp;
    }
  }
  if (badge) {
    badge.textContent = isManual ? 'Wajib' : 'Opsional';
    badge.style.color = isManual ? '#f87171' : '';
    badge.style.borderColor = isManual ? 'rgba(248,113,113,0.4)' : '';
  }
  if (hint) {
    hint.style.display = isManual ? 'block' : 'none';
  }
  return isManual;
}

async function handleSubmitOrder() {
  const g = state.selectedGame;
  const p = state.selectedProduct;
  if (!g || !p) return;

  const isManual = syncManualOrderContactRequirement();
  const contactVal = ($('#order-contact')?.value || '').trim();
  if (isManual && contactVal.replace(/\D+/g, '').length < 8) {
    showToast('Nomor WhatsApp wajib diisi untuk Orderan Manual agar notifikasi terkirim otomatis!', 'err');
    $('#order-contact')?.focus();
    return;
  }

  const btn = $('#btn-submit-order');
  btn.disabled = true;
  btn.textContent = 'Memproses pesanan...';

  const res = await apiFetch('/api/transaction', {
    method: 'POST',
    body: JSON.stringify({
      gameId: g.id,
      buyer_sku_code: p.buyer_sku_code,
      userId: $('#order-user-id').value.trim(),
      zoneId: getZoneValue(),
      loginPassword: $('#order-login-password')?.value || '',
      extraInput: $('#order-extra-input')?.value.trim() || '',
      dropdown1Value: !$('#order-dropdown1-field')?.hidden ? ($('#order-dropdown1-select')?.value || '').trim() : '',
      dropdown2Value: !$('#order-dropdown2-field')?.hidden ? ($('#order-dropdown2-select')?.value || '').trim() : '',
      promoCode: state.appliedPromo?.sku === p.buyer_sku_code ? state.appliedPromo.code : '',
      paymentMethod: state.selectedPayment,
      buyerContact: $('#order-contact').value.trim(),
      verifiedNickname: state.verifiedNickname,
    }),
  });

  btn.disabled = false;
  btn.textContent = 'Beli Sekarang';

  if (res.data?.transaction) {
    const txRes = res.data.transaction;
    state.activeInvoice = {
      transaction: txRes,
      paymentAccount: res.data.paymentAccount || null,
    };
    if (res.data.manualPayment) {
      showToast(`Order dibuat! Transfer ${formatRp(txRes.total_transfer)}`);
    } else if (String(txRes.status || '').toLowerCase() === 'gagal') {
      showToast('Transaksi gagal. Saldo telah dikembalikan ke akun Anda.', 'err');
    } else {
      showToast(`Transaksi diproses (${txRes.ref_id})`);
    }
    if (state.buyerToken) loadBuyerProfile();
    navigateRoute(`/invoice/${encodeURIComponent(txRes.ref_id)}`);
  } else {
    showToast(res.data?.error || 'Transaksi gagal', 'err');
  }
}

async function loadInvoicePage(refId) {
  const wrap = $('#invoice-page-content');
  if (!wrap) return;
  if (state.invoiceTimer) {
    clearInterval(state.invoiceTimer);
    state.invoiceTimer = null;
  }
  if (state.qrisPollTimer) {
    clearInterval(state.qrisPollTimer);
    state.qrisPollTimer = null;
  }

  if (state.activeInvoice?.transaction?.ref_id === refId) {
    renderInvoicePage(state.activeInvoice.transaction, state.activeInvoice.paymentAccount);
  } else {
    wrap.innerHTML = `<div class="inv-card">Memuat invoice <code>${escapeHtml(refId)}</code>...</div>`;
  }

  const res = await apiFetch(`/api/orders/${encodeURIComponent(refId)}/invoice`);
  if (res.data?.ok && res.data.transaction) {
    state.activeInvoice = {
      transaction: res.data.transaction,
      paymentAccount: res.data.paymentAccount || null,
    };
    renderInvoicePage(res.data.transaction, res.data.paymentAccount || null);
  } else if (!state.activeInvoice || state.activeInvoice.transaction?.ref_id !== refId) {
    wrap.innerHTML = `
      <div class="inv-card">
        <h3>Invoice Tidak Ditemukan</h3>
        <p style="color:var(--text-muted);">${escapeHtml(res.data?.error || 'Pastikan Anda sudah login dengan akun pembuat pesanan.')}</p>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.location.hash='#/'">Kembali ke Beranda</button>
      </div>
    `;
  }
}

function renderInvoicePage(tx, paymentAccount = null) {
  const wrap = $('#invoice-page-content');
  if (!wrap || !tx) return;
  if (state.invoiceTimer) {
    clearInterval(state.invoiceTimer);
    state.invoiceTimer = null;
  }
  if (state.qrisPollTimer) {
    clearInterval(state.qrisPollTimer);
    state.qrisPollTimer = null;
  }

  const isPendingPay = tx.flow_status === 'PENDING_PAYMENT';
  const isWaitingVerif = tx.flow_status === 'WAITING_VERIFICATION';
  const acc =
    paymentAccount ||
    (state.paymentAccounts || []).find((a) => a.code === (tx.bank_channel || tx.payment_method));
  const payMeta = getPaymentMethodMeta(tx.bank_channel || tx.payment_method);

  const gameObj = (state.games || []).find((g) => g.id === tx.gameId);
  const thumbUrl = gameObj?.thumbnail || '/images/logo.png';

  const statusLabel = isPendingPay
    ? 'Belum Dibayar'
    : isWaitingVerif
      ? 'Menunggu Verifikasi'
      : tx.status;
  const statusCls = isPendingPay ? 'pending' : statusTagClass(tx.status);

  const totalBayar = Number(tx.total_transfer || tx.sell_price || 0);
  const hargaLayanan = Number(tx.sell_price || 0);
  const kodeUnik = Number(tx.unique_code || 0);

  const countdownHtml = isPendingPay
    ? `
      <div class="inv-card inv-countdown-card">
        <div class="inv-countdown-title">Selesaikan Pembayaran Dalam:</div>
        <div class="inv-countdown-boxes" id="inv-countdown-timer">
          <span class="inv-time-pill" id="inv-min">--</span> Menit
          <span class="inv-time-pill" id="inv-sec">--</span> Detik
        </div>
      </div>`
    : '';

  let paymentCardHtml = '';
  if (isPendingPay && tx.payment_method === 'IPAYMU' && tx.paymentUrl) {
    paymentCardHtml = `
      <div class="inv-card inv-pay-card">
        <p class="inv-pay-note">Klik tombol di bawah untuk menyelesaikan pembayaran otomatis melalui iPaymu:</p>
        <a href="${escapeHtml(tx.paymentUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="display:inline-flex;align-items:center;gap:8px;font-size:0.95rem;">
          💳 Bayar Sekarang via iPaymu (${formatRp(totalBayar)})
        </a>
        <div style="margin-top:12px;">
          <button type="button" id="btn-inv-refresh-top" class="btn btn-secondary btn-sm">Refresh Status Pembayaran</button>
        </div>
      </div>`;
  } else if (isPendingPay && acc) {
    paymentCardHtml = `
      <div class="inv-card inv-pay-card">
        <p class="inv-pay-note">Mohon bayar sesuai nominal yang tertera agar pesanan cepat diproses</p>
        <div style="margin-bottom:8px;">
          <span class="pay-mini-badge ${payMeta.badgeClass}" style="height:34px;font-size:0.85rem;padding:0 14px;">${escapeHtml(acc.label)}</span>
        </div>
        ${tx.dynamicQrImage || acc.qrImage ? `<img src="${escapeHtml(tx.dynamicQrImage || acc.qrImage)}" alt="QRIS Tomsky Shop" class="inv-qris-img" />` : ''}
        ${tx.dynamicQrImage ? '<div style="font-size:0.78rem;color:#34d399;margin-bottom:8px;">✨ QRIS Dinamis — Nominal otomatis terisi saat di-scan!</div>' : ''}
        ${acc.code === 'QRIS' && tx.hasQrisAutoCheck ? `<div style="margin-bottom:10px;"><button type="button" id="btn-check-qris-auto" class="btn btn-primary btn-sm">🔄 Cek Pembayaran Otomatis</button><div id="qris-auto-hint" style="font-size:0.74rem;color:var(--text-muted);margin-top:4px;">Mengecek pelunasan QRIS otomatis setiap 6 detik...</div></div>` : ''}
        <div class="inv-transfer-box">
          <div class="inv-copy-row">
            <span>Tujuan / No. Rekening</span>
            <div>
              <strong>${escapeHtml(acc.accountNo)}</strong>
              ${acc.accountNo && acc.accountNo !== 'SCAN QRIS' ? `<button type="button" class="btn btn-ghost btn-xs btn-inv-copy" data-copy="${escapeHtml(acc.accountNo)}" style="margin-left:6px;">Salin</button>` : ''}
            </div>
          </div>
          <div class="inv-copy-row">
            <span>Atas Nama</span>
            <strong>${escapeHtml(acc.accountName)}</strong>
          </div>
          <div class="inv-copy-row">
            <span>Nominal Transfer (Persis)</span>
            <div>
              <span class="inv-total-highlight">${formatRp(totalBayar)}</span>
              <button type="button" class="btn btn-ghost btn-xs btn-inv-copy" data-copy="${totalBayar}" style="margin-left:6px;">Salin Nominal</button>
            </div>
          </div>
          ${kodeUnik > 0 ? `<div class="inv-copy-row"><span>Kode Unik</span><small style="color:var(--text-muted);">+${kodeUnik} (sudah termasuk di nominal)</small></div>` : ''}
        </div>
        <form id="inv-upload-proof-form" class="inv-upload-form">
          <label style="font-size:0.82rem;font-weight:600;">Upload Bukti Transfer (JPG/PNG, maks 2MB):</label>
          <input type="file" id="inv-proof-file" accept="image/jpeg,image/png" required />
          <button type="submit" id="btn-inv-upload-proof" class="btn btn-primary btn-sm">Kirim Bukti Pembayaran</button>
        </form>
      </div>`;
  } else if (isWaitingVerif) {
    paymentCardHtml = `
      <div class="inv-card inv-pay-card">
        <p class="inv-pay-note" style="color:#fde047;font-weight:700;">Bukti pembayaran sudah diterima. Menunggu verifikasi Admin.</p>
      </div>`;
  } else if (tx.status === 'Sukses') {
    paymentCardHtml = `
      <div class="inv-card inv-pay-card">
        <p class="inv-pay-note" style="color:#34d399;font-weight:700;">Pembayaran Lunas &amp; Pesanan Sukses!</p>
        ${tx.sn ? `<div class="inv-transfer-box"><div class="inv-copy-row"><span>SN / Token</span><div><code>${escapeHtml(tx.sn)}</code> <button type="button" class="btn btn-ghost btn-xs btn-inv-copy" data-copy="${escapeHtml(tx.sn)}">Salin</button></div></div></div>` : ''}
      </div>`;
  } else if (tx.status === 'Gagal') {
    paymentCardHtml = `
      <div class="inv-card inv-pay-card">
        <p class="inv-pay-note" style="color:#f87171;font-weight:700;">${
          tx.refundedToWallet || tx.flow_status === 'REFUNDED'
            ? 'Transaksi Gagal — Dana telah dikembalikan ke Saldo Tomsky.'
            : 'Transaksi Gagal.'
        }</p>
      </div>`;
  } else {
    paymentCardHtml = `
      <div class="inv-card inv-pay-card">
        <p class="inv-pay-note">Pesanan sedang diproses oleh sistem. Klik Refresh Status untuk cek pembaruan.</p>
        <button type="button" id="btn-inv-refresh-top" class="btn btn-secondary btn-sm">Refresh Status</button>
      </div>`;
  }

  wrap.innerHTML = `
    <div class="inv-main-col">
      ${countdownHtml}
      ${paymentCardHtml}
      <div class="inv-card">
        <div class="inv-summary-head">
          <h3>Ringkasan Pesanan</h3>
          <div style="display:flex;gap:8px;">
            <button type="button" id="btn-inv-refresh" class="btn btn-ghost btn-xs">Refresh Status</button>
            <button type="button" id="btn-inv-print" class="btn btn-secondary btn-xs">Cetak Faktur</button>
          </div>
        </div>
        <div class="inv-meta-lines">
          <div>Nomor Faktur : <code>${escapeHtml(tx.ref_id)}</code> <button type="button" class="btn btn-ghost btn-xs btn-inv-copy" data-copy="${escapeHtml(tx.ref_id)}">Salin</button></div>
          <div>Tanggal Pemesanan : <span>${escapeHtml(new Date(tx.createdAt).toLocaleString('id-ID'))}</span></div>
          <div>Status : <span class="status-tag ${statusCls}">${escapeHtml(statusLabel)}</span></div>
        </div>
        <div class="inv-item-box">
          <img src="${escapeHtml(thumbUrl)}" alt="" class="inv-item-thumb" onerror="this.style.display='none'" />
          <div>
            <strong>${escapeHtml(tx.gameName || 'Produk Digital')}</strong>
            <div style="font-size:0.84rem;color:var(--text-muted);">${escapeHtml(tx.product_name)}</div>
          </div>
        </div>
        <div class="inv-kv-list">
          <div class="inv-kv-row"><span>Data</span><strong>${escapeHtml(tx.customer_no)}${tx.verifiedNickname ? ` (${escapeHtml(tx.verifiedNickname)})` : ''}</strong></div>
          ${tx.buyerContact ? `<div class="inv-kv-row"><span>Nomor WhatsApp</span><strong>${escapeHtml(tx.buyerContact)}</strong></div>` : ''}
          <div class="inv-kv-row"><span>Metode Pembayaran</span><strong>${escapeHtml(payMeta.name)}</strong></div>
          <div class="inv-kv-divider"></div>
          <div class="inv-kv-row"><span>Harga Layanan</span><strong>${formatRp(hargaLayanan)}</strong></div>
          ${kodeUnik > 0 ? `<div class="inv-kv-row"><span>Kode Unik</span><strong>+${formatRp(kodeUnik)}</strong></div>` : ''}
          <div class="inv-kv-row inv-kv-total"><span>Total Pembayaran</span><strong>${formatRp(totalBayar)}</strong></div>
        </div>
      </div>
    </div>

    <aside class="inv-side-col">
      <div class="inv-side-banner">
        <h4>Gabung Komunitas</h4>
        <p>Dapatkan info promo dan update stok terbaru Tomsky Shop lewat WhatsApp.</p>
        <a href="https://wa.me/6281284290477" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Gabung Sekarang</a>
      </div>
      <div class="inv-side-banner">
        <h4>Ada Kendala?</h4>
        <p>Jika ada kendala pemesanan atau pembayaran, silakan hubungi CS kami!</p>
        <a href="https://wa.me/6281284290477" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Pusat Bantuan</a>
      </div>
      <div class="inv-side-banner">
        <h4>Ikuti sosial media kami!</h4>
        <div class="inv-social-row">
          <a href="https://www.instagram.com/mlbbid_storee" target="_blank" rel="noopener noreferrer" class="inv-social-btn" title="Instagram">IG</a>
          <a href="https://www.facebook.com/tomskyshop" target="_blank" rel="noopener noreferrer" class="inv-social-btn" title="Facebook">FB</a>
          <a href="https://wa.me/6281284290477" target="_blank" rel="noopener noreferrer" class="inv-social-btn" title="WhatsApp">WA</a>
        </div>
      </div>
    </aside>
  `;

  if (isPendingPay) {
    const expiresMs = tx.expires_at
      ? new Date(tx.expires_at).getTime()
      : new Date(tx.createdAt).getTime() + 30 * 60 * 1000;
    const tick = () => {
      const diff = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
      const mEl = $('#inv-min');
      const sEl = $('#inv-sec');
      if (!mEl || !sEl) return;
      mEl.textContent = String(Math.floor(diff / 60)).padStart(2, '0');
      sEl.textContent = String(diff % 60).padStart(2, '0');
    };
    tick();
    state.invoiceTimer = setInterval(tick, 1000);

    if (acc?.code === 'QRIS' && tx.hasQrisAutoCheck) {
      const checkQrisPaid = async (manual = false) => {
        if (!window.location.hash.includes(tx.ref_id)) {
          if (state.qrisPollTimer) clearInterval(state.qrisPollTimer);
          return;
        }
        const r = await apiFetch(`/api/orders/${encodeURIComponent(tx.ref_id)}/check-qris`, {
          method: 'POST',
        });
        if (r.data?.expired) {
          clearInterval(state.qrisPollTimer);
          state.qrisPollTimer = null;
          const hint = $('#qris-auto-hint');
          if (hint) hint.textContent = 'Pesanan kedaluwarsa (30 menit) & dibatalkan otomatis.';
          if (r.data.transaction) {
            state.activeInvoice = { transaction: r.data.transaction, paymentAccount: acc };
            renderInvoicePage(r.data.transaction, acc);
            if (state.buyerToken) loadBuyerProfile();
          }
          return;
        }
        if (r.data?.paid && r.data.transaction) {
          clearInterval(state.qrisPollTimer);
          state.qrisPollTimer = null;
          showToast('Pembayaran QRIS terdeteksi lunas! Pesanan diproses.');
          state.activeInvoice = { transaction: r.data.transaction, paymentAccount: acc };
          renderInvoicePage(r.data.transaction, acc);
          if (state.buyerToken) loadBuyerProfile();
        } else if (manual) {
          showToast(
            r.data?.authExpired
              ? 'Detector ShopeePay perlu pembaruan token di Admin/VPS.'
              : 'Pembayaran belum masuk. Coba beberapa detik lagi.'
          );
        }
      };
      const btnAutoQris = $('#btn-check-qris-auto');
      if (btnAutoQris) btnAutoQris.addEventListener('click', () => checkQrisPaid(true));
      state.qrisPollTimer = setInterval(() => checkQrisPaid(false), 6000);
    }
  }

  wrap.querySelectorAll('.btn-inv-copy').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.getAttribute('data-copy') || '');
        showToast('Disalin ke clipboard!');
      } catch {
        showToast('Gagal menyalin', 'err');
      }
    });
  });

  const btnPrint = $('#btn-inv-print');
  if (btnPrint) btnPrint.addEventListener('click', () => window.print());

  const refreshHandler = async () => {
    await loadInvoicePage(tx.ref_id);
    if (state.buyerToken) loadBuyerProfile();
    showToast('Status invoice diperbarui.');
  };
  const btnRef = $('#btn-inv-refresh');
  if (btnRef) btnRef.addEventListener('click', refreshHandler);
  const btnRefTop = $('#btn-inv-refresh-top');
  if (btnRefTop) btnRefTop.addEventListener('click', refreshHandler);

  const upForm = $('#inv-upload-proof-form');
  if (upForm) {
    upForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = $('#inv-proof-file')?.files?.[0];
      if (!file) return;
      const btn = $('#btn-inv-upload-proof');
      btn.disabled = true;
      btn.textContent = 'Mengupload...';
      const fd = new FormData();
      fd.append('proof', file);
      const up = await apiFetch(`/api/orders/${encodeURIComponent(tx.ref_id)}/upload-proof`, {
        method: 'POST',
        body: fd,
      });
      btn.disabled = false;
      btn.textContent = 'Kirim Bukti Pembayaran';
      if (up.data?.ok && up.data.transaction) {
        showToast(up.data.message || 'Bukti transfer berhasil dikirim!');
        state.activeInvoice = { transaction: up.data.transaction, paymentAccount: acc };
        renderInvoicePage(up.data.transaction, acc);
      } else {
        showToast(up.data?.error || 'Gagal upload bukti', 'err');
      }
    });
  }
}

function showReceiptModal(tx, paymentAccount = null) {
  state.activeReceiptRefId = tx.ref_id;
  const isManualPending = tx.flow_status === 'PENDING_PAYMENT';
  const acc =
    paymentAccount ||
    (state.paymentAccounts || []).find((a) => a.code === (tx.bank_channel || tx.payment_method));

  const manualBox =
    isManualPending && acc
      ? `
      <div style="margin-top:12px;padding:12px;border-radius:10px;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.35);">
        <div style="font-weight:700;color:#22d3ee;margin-bottom:6px;">Instruksi Transfer Manual</div>
        ${acc.qrImage ? `<img src="${escapeHtml(acc.qrImage)}" alt="QRIS Tomsky Shop" style="max-width:240px;width:100%;border-radius:12px;margin:8px auto 12px;display:block;border:1px solid rgba(56,189,248,0.35);" />` : ''}
        <div class="sum-row"><span>Tujuan</span><strong>${escapeHtml(acc.label)} — ${escapeHtml(acc.accountNo)}</strong></div>
        <div class="sum-row"><span>Atas Nama</span><strong>${escapeHtml(acc.accountName)}</strong></div>
        <div class="sum-row"><span>Nominal PERSIS</span><strong style="color:#fde047;font-size:1.08rem;">${formatRp(tx.total_transfer || tx.sell_price)}</strong></div>
        <div class="sum-row"><span>Kode Unik</span><span>+${escapeHtml(tx.unique_code || 0)} (untuk pencocokan mutasi)</span></div>
        <form id="upload-proof-form" style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
          <label style="font-size:0.8rem;font-weight:600;">Upload Bukti Transfer (JPG/PNG, maks 2MB):</label>
          <input type="file" id="proof-file-input" accept="image/jpeg,image/png" required />
          <button type="submit" id="btn-upload-proof" class="btn btn-primary btn-sm">Kirim Bukti Pembayaran</button>
        </form>
      </div>`
      : '';

  $('#receipt-body').innerHTML = `
    <div class="sum-row"><span>Ref ID</span><code>${escapeHtml(tx.ref_id)}</code></div>
    <div class="sum-row"><span>Produk</span><strong>${escapeHtml(tx.product_name)}</strong></div>
    <div class="sum-row"><span>ID Tujuan</span><strong>${escapeHtml(tx.customer_no)}</strong></div>
    <div class="sum-row"><span>Nickname</span><strong>${escapeHtml(tx.verifiedNickname || '-')}</strong></div>
    <div class="sum-row"><span>Harga Produk</span><strong>${formatRp(tx.sell_price)}</strong></div>
    <div class="sum-row"><span>Status</span><span class="status-tag ${statusTagClass(tx.status)}">${escapeHtml(tx.status)}</span></div>
    <div class="sum-row"><span>SN / Token</span><code>${escapeHtml(tx.sn || '-')}</code></div>
    ${manualBox}
  `;

  const uploadForm = $('#upload-proof-form');
  if (uploadForm) {
    uploadForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = $('#proof-file-input')?.files?.[0];
      if (!file) return;
      const btn = $('#btn-upload-proof');
      btn.disabled = true;
      btn.textContent = 'Mengupload...';
      const fd = new FormData();
      fd.append('proof', file);
      const up = await apiFetch(`/api/orders/${encodeURIComponent(tx.ref_id)}/upload-proof`, {
        method: 'POST',
        body: fd,
      });
      btn.disabled = false;
      btn.textContent = 'Kirim Bukti Pembayaran';
      if (up.data?.ok) {
        showToast(up.data.message || 'Bukti transfer berhasil dikirim!');
        showReceiptModal(up.data.transaction, acc);
      } else {
        showToast(up.data?.error || 'Gagal upload bukti', 'err');
      }
    });
  }

  const btnRefStatus = $('#btn-receipt-check-status');
  if (btnRefStatus) btnRefStatus.hidden = false;
  $('#receipt-modal').hidden = false;
}

// --- Order Tracker ---
async function loadTransactions(refFilter = '') {
  const url = refFilter
    ? `/api/transactions?ref_id=${encodeURIComponent(refFilter)}`
    : '/api/transactions';
  const res = await apiFetch(url);
  if (!res.data?.ok) return;
  state.transactions = res.data.data || [];

  const tbody = $('#tracker-tbody');
  if (state.transactions.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted)">Belum ada transaksi.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.transactions
    .map(
      (tx) => `
      <tr>
        <td>${new Date(tx.createdAt).toLocaleString('id-ID')}</td>
        <td><code>${escapeHtml(tx.ref_id)}</code></td>
        <td>${escapeHtml(tx.product_name)}</td>
        <td><code>${escapeHtml(tx.customer_no)}</code></td>
        <td>${formatRp(tx.sell_price)}</td>
        <td><span class="status-tag ${statusTagClass(tx.status)}">${escapeHtml(tx.status)}</span></td>
        <td><code>${escapeHtml(tx.sn || tx.message || '-')}</code></td>
        <td>${tx.payment_status === 'PAID' && ['PROCESSING', 'SUCCESS', 'FAILED'].includes(String(tx.flow_status || '').toUpperCase()) ? `<button type="button" class="btn btn-secondary btn-xs btn-cek-tx" data-ref="${escapeHtml(tx.ref_id)}">Cek Status</button>` : `<span class="muted">Belum Bayar</span>`}</td>
      </tr>
    `
    )
    .join('');

  $$('.btn-cek-tx').forEach((btn) => {
    btn.addEventListener('click', () => checkTxStatus(btn.dataset.ref));
  });
}

async function checkTxStatus(refId) {
  const res = await apiFetch('/api/transaction/status', {
    method: 'POST',
    body: JSON.stringify({ ref_id: refId }),
  });
  if (res.data?.ok) {
    showToast(`Status ${refId}: ${res.data.transaction.status}`);
    if (!$('#receipt-modal').hidden && state.activeReceiptRefId === refId) {
      showReceiptModal(res.data.transaction);
    }
    loadTransactions($('#tracker-ref-input').value.trim());
    if (state.adminUnlocked) loadAdminTransactions();
  } else {
    showToast(res.data?.error || 'Gagal cek status', 'err');
  }
}

// --- Admin Dashboard ---
async function handleAdminLogin(e) {
  e.preventDefault();
  const username = $('#admin-username-input').value.trim();
  const password = $('#admin-password-input').value.trim();
  const rememberMe = Boolean($('#admin-remember-me')?.checked);
  const res = await apiFetch('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ username, password, rememberMe }),
  });
  if (res.data?.ok) {
    state.adminUnlocked = true;
    saveAdminSession(res.data.adminToken || '', rememberMe);
    updateBuyerUI();
    $('#admin-lock-screen').hidden = true;
    $('#admin-dashboard-content').hidden = false;
    showToast(rememberMe ? 'Login Admin berhasil (disimpan 30 hari)' : 'Login Admin berhasil');
    loadConfigAndStore();
    loadAdminData();
  } else {
    showToast(res.data?.error || 'Username atau Password salah', 'err');
  }
}

async function loadAdminDropdownTemplates() {
  const res = await apiFetch('/api/admin/dropdown-templates');
  if (!res.data?.ok) return;
  state.dropdownTemplates = res.data.templates || [];
  const optsHtml =
    '<option value="">-- Pilih Template --</option>' +
    state.dropdownTemplates
      .map(
        (t) =>
          `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${Array.isArray(t.options) ? t.options.length : 0} opsi)</option>`
      )
      .join('');
  if ($('#new-prod-dd-template')) $('#new-prod-dd-template').innerHTML = optsHtml;
  if ($('#pdd-template-select')) $('#pdd-template-select').innerHTML = optsHtml;
}

async function loadAdminData() {
  await Promise.all([
    loadAdminCachedPricelist(),
    loadAdminDropdownTemplates(),
    loadAdminTransactions(),
    loadAdminWebhooks(),
    loadAdminBuyers(),
    loadAdminPromos(),
  ]);
  renderAdminCheckIdTable();
  renderAdminManualOrders();
  renderAdminGameCovers();
  renderAdminFlashSaleTab();
  renderAdminManualCatalogTab();
  if (state.config?.username && state.config?.hasApiKey) {
    refreshSaldo(true);
  }
}

async function refreshSaldo(silent = false) {
  const btn = $('#btn-refresh-saldo');
  btn.disabled = true;
  btn.textContent = 'Mengecek...';
  const res = await apiFetch('/api/saldo', { method: 'POST', body: '{}' });
  btn.disabled = false;
  btn.textContent = 'Refresh Saldo Live';
  if (res.data?.ok) {
    $('#admin-saldo-value').textContent = formatRp(res.data.deposit);
    if (!silent) showToast('Saldo Digiflazz diperbarui');
  } else if (!silent) {
    showToast(res.data?.error || 'Gagal cek saldo', 'err');
  }
}

async function syncPricelist() {
  const btn = $('#btn-sync-pricelist');
  btn.disabled = true;
  btn.textContent = 'Menyinkronkan...';
  const res = await apiFetch('/api/price-list', {
    method: 'POST',
    body: JSON.stringify({ cmd: 'prepaid' }),
  });
  btn.disabled = false;
  btn.textContent = 'Sinkronisasi Pricelist Digiflazz';
  if (res.data?.ok) {
    showToast(`Berhasil sinkron ${res.data.data.length} produk!`);
    await loadConfigAndStore();
    await loadAdminCachedPricelist();
    renderAdminCheckIdTable();
  } else {
    showToast(res.data?.error || 'Gagal sinkronisasi pricelist', 'err');
  }
}

async function loadAdminCachedPricelist() {
  const [cacheRes, dbProdRes] = await Promise.all([
    apiFetch('/api/price-list/cache?cmd=prepaid'),
    apiFetch('/api/admin/products'),
  ]);
  if (cacheRes.data?.ok) {
    state.prepaidCache = cacheRes.data.data || [];
    $('#admin-total-products').textContent = state.prepaidCache.length.toLocaleString('id-ID');
    $('#admin-last-sync').textContent = cacheRes.data.meta?.fetchedAt
      ? 'Sync: ' + new Date(cacheRes.data.meta.fetchedAt).toLocaleString('id-ID')
      : 'Belum disinkron';
  }
  if (dbProdRes.data?.ok) {
    state.adminProducts = dbProdRes.data.products || [];
  }
  const gameSel = $('#new-prod-game');
  if (gameSel && state.games?.length) {
    gameSel.innerHTML = state.games
      .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.shortName || g.name)}</option>`)
      .join('');
  }
  renderCustomGamesAdminList();
  renderAdminProductsTable();
  renderPromoProductsChecklist();
}

function renderPromoProductsChecklist() {
  const wrap = $('#promo-products-checklist');
  if (!wrap) return;
  const q = ($('#promo-prod-search')?.value || '').trim().toLowerCase();
  const prods = (state.adminProducts || []).filter(
    (p) =>
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku_code.toLowerCase().includes(q) ||
      p.game_id.toLowerCase().includes(q)
  );
  if (!prods.length) {
    wrap.innerHTML = `<div style="color:var(--text-muted);font-size:0.8rem;">Tidak ada produk yang cocok.</div>`;
    return;
  }
  const checkedSet = state.promoSelectedSkus || new Set();
  wrap.innerHTML = prods
    .slice(0, 150)
    .map(
      (p) => `
      <label class="promo-chk-item">
        <input type="checkbox" class="promo-prod-chk" value="${escapeHtml(p.sku_code)}" ${checkedSet.has(p.sku_code) ? 'checked' : ''} />
        <span>${escapeHtml(p.name)} <small style="color:var(--text-muted)">(${escapeHtml(p.sku_code)})</small></span>
      </label>`
    )
    .join('');

  wrap.querySelectorAll('.promo-prod-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      state.promoSelectedSkus = state.promoSelectedSkus || new Set();
      if (chk.checked) state.promoSelectedSkus.add(chk.value);
      else state.promoSelectedSkus.delete(chk.value);
    });
  });
}

async function loadAdminPromos() {
  const tbody = $('#admin-promos-tbody');
  if (!tbody) return;
  const res = await apiFetch('/api/admin/promos');
  if (!res.data?.ok) return;
  const promos = res.data.promos || [];
  tbody.innerHTML = promos.length
    ? promos
        .map(
          (pr) => `
      <tr>
        <td><code>${escapeHtml(pr.code)}</code></td>
        <td><strong>${pr.discountType === 'percent' ? `${pr.discountValue}%` : formatRp(pr.discountValue)}</strong></td>
        <td><small>${pr.productSkus?.length ? `${pr.productSkus.length} Produk (${escapeHtml(pr.productSkus.slice(0, 3).join(', '))}${pr.productSkus.length > 3 ? '...' : ''})` : 'Semua Produk'}</small></td>
        <td>${Number(pr.usedCount || 0)} / ${pr.maxUses > 0 ? pr.maxUses : '∞'}</td>
        <td><span class="status-tag ${pr.isActive ? 'sukses' : 'gagal'}">${pr.isActive ? 'Aktif' : 'Nonaktif'}</span></td>
        <td>
          <div class="btn-group">
            <button type="button" class="btn btn-secondary btn-xs btn-toggle-promo" data-id="${escapeHtml(pr.id)}" data-active="${pr.isActive ? '1' : '0'}">${pr.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
            <button type="button" class="btn btn-ghost btn-xs btn-del-promo" data-id="${escapeHtml(pr.id)}">Hapus</button>
          </div>
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">Belum ada kode promo.</td></tr>`;

  tbody.querySelectorAll('.btn-toggle-promo').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextActive = btn.dataset.active !== '1';
      await apiFetch(`/api/admin/promos/${encodeURIComponent(btn.dataset.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: nextActive }),
      });
      loadAdminPromos();
    });
  });
  tbody.querySelectorAll('.btn-del-promo').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Hapus kode promo ini?')) return;
      await apiFetch(`/api/admin/promos/${encodeURIComponent(btn.dataset.id)}`, {
        method: 'DELETE',
      });
      loadAdminPromos();
    });
  });
}

function resetCustomGameForm() {
  const form = $('#add-custom-game-form');
  if (form) form.reset();
  if ($('#cg-edit-id')) $('#cg-edit-id').value = '';
  if ($('#cg-edit-banner')) $('#cg-edit-banner').hidden = true;
  if ($('#cg-submit-btn')) $('#cg-submit-btn').textContent = 'Simpan Kategori Game';
  if ($('#cg-input-count')) $('#cg-input-count').value = '2';
  if ($('#cg-server-wrap')) $('#cg-server-wrap').hidden = false;
  if ($('#cg-extra-wrap')) $('#cg-extra-wrap').hidden = true;
}

function openEditCustomGameForm(g) {
  if (!g) return;
  openAdminAddModal('game');
  if ($('#cg-edit-id')) $('#cg-edit-id').value = g.id;
  if ($('#cg-edit-banner')) $('#cg-edit-banner').hidden = false;
  if ($('#cg-edit-name-label')) $('#cg-edit-name-label').textContent = g.name;
  if ($('#cg-submit-btn')) $('#cg-submit-btn').textContent = 'Simpan Perubahan';
  if ($('#cg-name')) $('#cg-name').value = g.name || '';
  const modeVal = g.inputMode === 'via_login' ? 'via_login' : g.defaultCheckSku ? 'id_digiflazz' : 'id_server';
  if ($('#cg-mode')) $('#cg-mode').value = modeVal;
  const cnt = g.extraLabel ? 3 : g.serverLabel ? 2 : 1;
  if ($('#cg-input-count')) $('#cg-input-count').value = String(cnt);
  if ($('#cg-server-wrap')) $('#cg-server-wrap').hidden = cnt < 2;
  if ($('#cg-extra-wrap')) $('#cg-extra-wrap').hidden = cnt < 3;
  if ($('#cg-id-preset')) {
    const opts = Array.from($('#cg-id-preset').options).map((o) => o.value);
    $('#cg-id-preset').value = opts.includes(g.idLabel) ? g.idLabel : 'Custom';
  }
  if ($('#cg-id-label')) $('#cg-id-label').value = g.idLabel || '';
  if ($('#cg-server-label')) $('#cg-server-label').value = g.serverLabel || '';
  if ($('#cg-extra-label')) $('#cg-extra-label').value = g.extraLabel || '';
  if ($('#cg-publisher')) $('#cg-publisher').value = g.publisher && !/^non[-_\s]*digiflazz$/i.test(g.publisher) ? g.publisher : 'Tomsky Shop';
  if ($('#cg-check-sku')) $('#cg-check-sku').value = g.defaultCheckSku || '';
  if ($('#cg-format')) $('#cg-format').value = g.customerNoFormat || 'id_only';
  if ($('#cg-thumb')) $('#cg-thumb').value = g.thumbnail || '';
  if ($('#cg-helper')) $('#cg-helper').value = g.helperText || '';
  if ($('#cg-dd1-label')) $('#cg-dd1-label').value = g.dropdownLabel || '';
  if ($('#cg-dd1-options')) $('#cg-dd1-options').value = Array.isArray(g.dropdownOptions) ? g.dropdownOptions.join('\n') : '';
  if ($('#cg-dd2-label')) $('#cg-dd2-label').value = g.dropdown2Label || '';
  if ($('#cg-dd2-options')) $('#cg-dd2-options').value = Array.isArray(g.dropdown2Options) ? g.dropdown2Options.join('\n') : '';
}

function renderCustomGamesAdminList() {
  const wrap = $('#admin-custom-games-list');
  if (!wrap) return;
  const editable = [...(state.games || [])].sort((a, b) => {
    const score = (g) => (g.isManualGame || g.isCustomGame ? 0 : g.isAutoDigiflazzGame ? 1 : 2);
    return score(a) - score(b);
  });
  if (!editable.length) {
    wrap.innerHTML = '';
    return;
  }
  wrap.innerHTML = `
    <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:6px;">Semua Kategori Game (Manual, Custom &amp; Auto-Digiflazz — Klik ✏️ untuk edit):</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      ${editable
        .map(
          (g) => `
          <span class="status-tag ${g.isManualGame || g.isCustomGame ? 'pending' : 'sukses'}" style="display:inline-flex;align-items:center;gap:6px;">
            ${escapeHtml(g.name)} (${escapeHtml(g.inputMode || 'id_server')})
            <button type="button" class="btn btn-ghost btn-xs btn-edit-custom-game" data-id="${escapeHtml(g.id)}" title="Edit Kategori" style="padding:0 4px;">✏️</button>
            ${g.isCustomGame ? `<button type="button" class="btn btn-ghost btn-xs btn-del-custom-game" data-id="${escapeHtml(g.id)}" title="Hapus" style="padding:0 4px;">&times;</button>` : ''}
          </span>`
        )
        .join('')}
    </div>
  `;
  wrap.querySelectorAll('.btn-edit-custom-game').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = (state.games || []).find((x) => x.id === btn.dataset.id);
      if (g) openEditCustomGameForm(g);
    });
  });
  wrap.querySelectorAll('.btn-del-custom-game').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Hapus kategori game custom ini?')) return;
      const r = await apiFetch(`/api/admin/games/${encodeURIComponent(btn.dataset.id)}`, {
        method: 'DELETE',
      });
      if (r.data?.ok) {
        showToast('Kategori game dihapus.');
        await loadConfigAndStore();
        renderCustomGamesAdminList();
      } else {
        showToast(r.data?.error || 'Gagal menghapus game', 'err');
      }
    });
  });
}

function toLocalDatetimeInputValue(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function populateFlashSaleProductSelect(gameId) {
  const prodSel = $('#fs-admin-product');
  if (!prodSel) return;
  const g = (state.games || []).find((x) => x.id === gameId);
  const prods = g?.products || [];
  if (!prods.length) {
    prodSel.innerHTML = '<option value="">(Tidak ada produk di kategori ini)</option>';
    return;
  }
  prodSel.innerHTML = prods
    .map(
      (p) =>
        `<option value="${escapeHtml(p.buyer_sku_code)}" data-price="${Number(p.sell_price || 0)}">${escapeHtml(p.product_name)} — ${formatRp(p.sell_price || 0)} [${escapeHtml(p.buyer_sku_code)}]</option>`
    )
    .join('');
}

function renderAdminFlashSaleTab() {
  const fsCfg = state.config?.flashSaleConfig || { enabled: false, endsAt: '', items: [] };
  const enEl = $('#fs-admin-enabled');
  const endEl = $('#fs-admin-ends-at');
  if (enEl) enEl.checked = Boolean(fsCfg.enabled);
  if (endEl) endEl.value = toLocalDatetimeInputValue(fsCfg.endsAt);

  const gameSel = $('#fs-admin-game');
  if (gameSel) {
    const prevVal = gameSel.value;
    const gamesWithProds = (state.games || []).filter((g) => (g.products || []).length > 0);
    gameSel.innerHTML = gamesWithProds
      .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${(g.products || []).length})</option>`)
      .join('');
    if (prevVal && gamesWithProds.some((g) => g.id === prevVal)) {
      gameSel.value = prevVal;
    }
    populateFlashSaleProductSelect(gameSel.value);
  }

  const tbody = $('#admin-flashsale-tbody');
  if (!tbody) return;
  const items = Array.isArray(fsCfg.items) ? fsCfg.items : [];
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:16px;">Belum ada produk di daftar Flash Sale. Tambahkan melalui form di atas.</td></tr>';
    return;
  }
  tbody.innerHTML = items
    .map((it) => {
      const g = (state.games || []).find((x) => x.id === it.gameId) || (state.games || []).find((x) => (x.products || []).some((p) => p.buyer_sku_code === it.sku));
      const p = g?.products?.find((x) => x.buyer_sku_code === it.sku);
      return `
        <tr>
          <td>${escapeHtml(g?.name || it.gameId || '-')}</td>
          <td><strong>${escapeHtml(p?.product_name || it.sku)}</strong><div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(it.sku)}</div></td>
          <td>${p ? formatRp(p.original_price || p.sell_price || 0) : '-'}</td>
          <td><strong style="color:var(--accent);">${formatRp(it.flashPrice)}</strong></td>
          <td>${Number(it.stock || 0)}</td>
          <td><button type="button" class="btn btn-danger btn-xs btn-del-fs-item" data-sku="${escapeHtml(it.sku)}">Hapus</button></td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('.btn-del-fs-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sku = btn.dataset.sku;
      const cur = state.config?.flashSaleConfig || { enabled: false, endsAt: '', items: [] };
      const next = {
        ...cur,
        items: (cur.items || []).filter((x) => x.sku !== sku),
      };
      const res = await apiFetch('/api/config', {
        method: 'POST',
        body: JSON.stringify({ flashSaleConfig: next }),
      });
      if (res.data?.ok) {
        if (state.config) state.config.flashSaleConfig = next;
        renderAdminFlashSaleTab();
        renderFlashSaleSection();
        showToast('Produk dihapus dari Flash Sale.');
        await loadConfigAndStore();
        renderAdminFlashSaleTab();
      } else {
        showToast(res.data?.error || 'Gagal menghapus item Flash Sale', 'err');
      }
    });
  });
}

function renderAdminProductsTable() {
  const tbody = $('#admin-products-tbody');
  if (!tbody) return;
  const q = ($('#admin-prod-filter')?.value || '').trim().toLowerCase();
  const gameFilter = $('#admin-prod-game-filter')?.value || 'ALL';

  const dfProds = (state.adminProducts || []).filter((p) => p.provider_type !== 'MANUAL');

  const gameFilterSel = $('#admin-prod-game-filter');
  if (gameFilterSel) {
    const uniqueGames = [...new Set(dfProds.map((p) => p.game_id).filter(Boolean))].sort();
    const prevVal = gameFilterSel.value || 'ALL';
    gameFilterSel.innerHTML =
      `<option value="ALL">Semua Game (${uniqueGames.length})</option>` +
      uniqueGames.map((gid) => `<option value="${escapeHtml(gid)}">${escapeHtml(gid)}</option>`).join('');
    if (uniqueGames.includes(prevVal)) gameFilterSel.value = prevVal;
  }

  const list = dfProds.filter((p) => {
    const matchQ =
      !q ||
      p.sku_code.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.game_id.toLowerCase().includes(q);
    const matchGame = gameFilter === 'ALL' || p.game_id === gameFilter;
    return matchQ && matchGame;
  });

  const countEl = $('#admin-prod-count');
  if (countEl) countEl.textContent = `${list.length} dari ${dfProds.length} produk Digiflazz`;

  renderProductRowsAndBind(tbody, list);
  renderAdminManualCatalogTab();
}

function renderAdminManualCatalogTab() {
  const tbody = $('#admin-manual-products-tbody');
  if (!tbody) return;
  const q = ($('#manual-prod-filter')?.value || '').trim().toLowerCase();
  const gameFilter = $('#manual-prod-game-filter')?.value || 'ALL';

  const manualProds = (state.adminProducts || []).filter((p) => p.provider_type === 'MANUAL');

  const gameFilterSel = $('#manual-prod-game-filter');
  if (gameFilterSel) {
    const uniqueGames = [...new Set(manualProds.map((p) => p.game_id).filter(Boolean))].sort();
    const prevVal = gameFilterSel.value || 'ALL';
    gameFilterSel.innerHTML =
      `<option value="ALL">Semua Kategori (${uniqueGames.length})</option>` +
      uniqueGames.map((gid) => `<option value="${escapeHtml(gid)}">${escapeHtml(gid)}</option>`).join('');
    if (uniqueGames.includes(prevVal)) gameFilterSel.value = prevVal;
  }

  const list = manualProds.filter((p) => {
    const matchQ =
      !q ||
      p.sku_code.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.game_id.toLowerCase().includes(q);
    const matchGame = gameFilter === 'ALL' || p.game_id === gameFilter;
    return matchQ && matchGame;
  });

  const countEl = $('#admin-manual-prod-count');
  if (countEl) countEl.textContent = `${list.length} dari ${manualProds.length} produk manual`;

  renderProductRowsAndBind(tbody, list);
}

function syncPddValidationFields() {
  const mode = $('#pdd-validation-mode')?.value || 'inherit';
  const digiBox = $('#pdd-digiflazz-opts');
  const inpBox = $('#pdd-input-opts');
  const srvWrap = $('#pdd-needs-server-wrap');
  if (digiBox) digiBox.hidden = mode !== 'digiflazz';
  if (inpBox) inpBox.hidden = mode === 'inherit';
  if (srvWrap) srvWrap.hidden = mode === 'via_login';
}

function renderProductRowsAndBind(tbody, list) {
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:var(--text-muted)">Tidak ada produk yang cocok dengan filter.</td></tr>`;
    return;
  }

  const vModeBadge = (p) => {
    const m = p.dropdownConfig?.validationMode;
    if (m === 'digiflazz') return `<span class="status-tag sukses" style="font-size:0.64rem;margin-left:4px;">Cek Digiflazz</span>`;
    if (m === 'nondigiflazz') return `<span class="status-tag info" style="font-size:0.64rem;margin-left:4px;">Non-Digiflazz</span>`;
    if (m === 'via_login') return `<span class="status-tag pending" style="font-size:0.64rem;margin-left:4px;">Via Login</span>`;
    return '';
  };

  tbody.innerHTML = list
    .map((p) => {
      const isManual = p.provider_type === 'MANUAL';
      const base = Number(p.base_price || 0);
      const sell = Number(p.sell_price || 0);
      const marginRp = sell - base;
      const marginPct = base > 0 ? Math.round((marginRp / base) * 100) : sell > 0 ? 100 : 0;
      const ddCount = (p.dropdownConfig?.options1?.length || 0) + (p.dropdownConfig?.options2?.length || 0);
      return `
        <tr data-pid="${escapeHtml(p.id)}">
          <td>
            ${
              isManual
                ? `<input type="text" class="ep-sku" data-id="${escapeHtml(p.id)}" value="${escapeHtml(p.sku_code)}" style="width:95px;font-size:0.78rem;" />`
                : `<code>${escapeHtml(p.sku_code)}</code>`
            }
          </td>
          <td>
            <input type="text" class="ep-name" data-id="${escapeHtml(p.id)}" value="${escapeHtml(p.name)}" style="min-width:145px;font-size:0.82rem;" />
            <div style="display:flex;align-items:center;gap:6px;margin-top:4px;">
              <input type="text" class="ep-img" data-id="${escapeHtml(p.id)}" value="${escapeHtml(p.image_url || '')}" placeholder="URL Foto" style="width:95px;font-size:0.7rem;" />
              <input type="file" class="ep-img-file" data-id="${escapeHtml(p.id)}" accept="image/jpeg,image/png,image/webp" style="width:86px;font-size:0.68rem;" />
            </div>
          </td>
          <td>
            <span style="font-weight:600;">${escapeHtml(p.game_id)}</span>
            <br><span class="status-tag ${isManual ? 'pending' : p.provider_type === 'OCHISTORE' ? 'info' : 'sukses'}" style="font-size:0.66rem;">${isManual ? 'Manual' : p.provider_type === 'OCHISTORE' ? 'OchiStore' : 'Digiflazz'}</span>${vModeBadge(p)}
            ${p.dropdownConfig?.groupName ? `<span class="status-tag info" style="font-size:0.64rem;margin-left:4px;">${escapeHtml(p.dropdownConfig.groupName)}</span>` : ''}
            ${isManual ? `<div style="margin-top:5px;"><button type="button" class="btn btn-secondary btn-xs btn-prod-dd" data-id="${escapeHtml(p.id)}" title="Edit Kategori, Mode Validasi ID/Server, Grup & Dropdown">⚙️ Edit Lengkap${ddCount ? ` (${ddCount})` : ''}</button></div>` : ''}
          </td>
          <td>
            ${
              isManual
                ? `<input type="number" class="ep-base" data-id="${escapeHtml(p.id)}" value="${base}" style="width:78px;font-size:0.8rem;" />`
                : formatRp(base)
            }
          </td>
          <td>
            <input type="number" class="ep-sell" data-id="${escapeHtml(p.id)}" value="${sell}" style="width:85px;font-size:0.82rem;font-weight:700;" />
          </td>
          <td>
            <div class="prod-margin-cell">
              <span class="prod-margin-rp">${formatRp(marginRp)}</span>
              <span class="prod-margin-pct">${marginPct}%</span>
            </div>
          </td>
          <td>
            <input type="number" class="ep-discount" data-id="${escapeHtml(p.id)}" value="${Number(p.discount_amount || 0)}" min="0" step="100" style="width:82px;font-size:0.8rem;" placeholder="0" />
          </td>
          <td>
            <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-size:0.78rem;">
              <input type="checkbox" class="ep-active" data-id="${escapeHtml(p.id)}" ${p.is_active ? 'checked' : ''} />
              <span>${p.is_active ? 'Aktif' : 'Off'}</span>
            </label>
          </td>
          <td>
            <div class="btn-group">
              <button type="button" class="btn btn-primary btn-xs btn-save-prod" data-id="${escapeHtml(p.id)}">Simpan</button>
              ${isManual ? `<button type="button" class="btn btn-ghost btn-xs btn-del-prod" data-id="${escapeHtml(p.id)}">Hapus</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('.ep-img-file').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const f = inp.files?.[0];
      if (!f) return;
      const dataUrl = await readAndCompressImage(f, 512);
      const el = tbody.querySelector(`.ep-img[data-id="${inp.dataset.id}"]`);
      if (el) el.value = dataUrl;
    });
  });

  tbody.querySelectorAll('.btn-save-prod').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const payload = {
        name: tbody.querySelector(`.ep-name[data-id="${id}"]`)?.value.trim(),
        sell_price: Number(tbody.querySelector(`.ep-sell[data-id="${id}"]`)?.value || 0),
        discount_amount: Number(tbody.querySelector(`.ep-discount[data-id="${id}"]`)?.value || 0),
        image_url: tbody.querySelector(`.ep-img[data-id="${id}"]`)?.value.trim() || '',
        is_active: Boolean(tbody.querySelector(`.ep-active[data-id="${id}"]`)?.checked),
      };
      const skuEl = tbody.querySelector(`.ep-sku[data-id="${id}"]`);
      if (skuEl) payload.sku_code = skuEl.value.trim();
      const baseEl = tbody.querySelector(`.ep-base[data-id="${id}"]`);
      if (baseEl) payload.base_price = Number(baseEl.value || 0);

      btn.disabled = true;
      const r = await apiFetch(`/api/admin/products/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      btn.disabled = false;
      if (r.data?.ok) {
        showToast('Produk diperbarui!');
        await loadAdminCachedPricelist();
        await loadConfigAndStore();
      } else {
        showToast(r.data?.error || 'Gagal menyimpan produk', 'err');
      }
    });
  });

  tbody.querySelectorAll('.btn-prod-dd').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = (state.adminProducts || []).find((x) => x.id === btn.dataset.id);
      if (!prod) return;
      const dd = prod.dropdownConfig || {};
      if ($('#pdd-prod-id')) $('#pdd-prod-id').value = prod.id;
      if ($('#pdd-prod-name')) $('#pdd-prod-name').textContent = prod.name;
      const gameSel = $('#pdd-game-id');
      if (gameSel) {
        const gamesList = [...(state.games || [])];
        if (prod.game_id && !gamesList.some((g) => g.id === prod.game_id)) {
          gamesList.unshift({ id: prod.game_id, name: prod.game_id });
        }
        gameSel.innerHTML = gamesList
          .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name || g.id)} (${escapeHtml(g.id)})</option>`)
          .join('');
        gameSel.value = prod.game_id || '';
      }
      if ($('#pdd-validation-mode')) {
        $('#pdd-validation-mode').value = ['inherit', 'digiflazz', 'nondigiflazz', 'via_login'].includes(dd.validationMode)
          ? dd.validationMode
          : 'inherit';
      }
      if ($('#pdd-check-sku')) $('#pdd-check-sku').value = dd.checkSku || '';
      if ($('#pdd-format')) $('#pdd-format').value = dd.customerNoFormat || '';
      if ($('#pdd-needs-server')) {
        $('#pdd-needs-server').value =
          dd.needsServer === true ? 'yes' : dd.needsServer === false ? 'no' : 'inherit';
      }
      if ($('#pdd-id-label')) $('#pdd-id-label').value = dd.idLabel || '';
      if ($('#pdd-server-label')) $('#pdd-server-label').value = dd.serverLabel || '';
      if ($('#pdd-extra-label')) $('#pdd-extra-label').value = dd.extraLabel || '';
      if ($('#pdd-helper-text')) $('#pdd-helper-text').value = dd.helperText || '';
      if ($('#pdd-akun')) $('#pdd-akun').value = dd.akun || '';
      if ($('#pdd-diamond')) $('#pdd-diamond').value = dd.diamond > 0 ? String(dd.diamond) : '';
      if ($('#pdd-group-name')) $('#pdd-group-name').value = dd.groupName || '';
      if ($('#pdd-label1')) $('#pdd-label1').value = dd.label1 || '';
      if ($('#pdd-options1')) $('#pdd-options1').value = Array.isArray(dd.options1) ? dd.options1.join('\n') : '';
      if ($('#pdd-label2')) $('#pdd-label2').value = dd.label2 || '';
      if ($('#pdd-options2')) $('#pdd-options2').value = Array.isArray(dd.options2) ? dd.options2.join('\n') : '';
      syncPddValidationFields();
      if ($('#admin-prod-dd-modal')) $('#admin-prod-dd-modal').hidden = false;
    });
  });

  tbody.querySelectorAll('.btn-del-prod').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Hapus produk manual ini?')) return;
      const r = await apiFetch(`/api/admin/products/${encodeURIComponent(btn.dataset.id)}`, {
        method: 'DELETE',
      });
      if (r.data?.ok) {
        showToast('Produk manual dihapus.');
        await loadAdminCachedPricelist();
        await loadConfigAndStore();
      } else {
        showToast(r.data?.error || 'Gagal menghapus', 'err');
      }
    });
  });
}

function renderAdminCheckIdTable() {
  const tbody = $('#admin-checkid-tbody');
  tbody.innerHTML = state.games
    .map(
      (g) => `
      <tr data-game-id="${escapeHtml(g.id)}">
        <td>
          <strong>${escapeHtml(g.shortName)}</strong>
          <div style="font-size:0.74rem;color:var(--text-muted)">${escapeHtml(g.category)}</div>
        </td>
        <td>
          <input type="text" class="admin-check-sku-input" data-game="${escapeHtml(g.id)}" value="${escapeHtml(g.checkSku || '')}" placeholder="Contoh: mlcekk" />
        </td>
        <td>
          <select class="admin-check-fmt-select" data-game="${escapeHtml(g.id)}">
            <option value="id_only" ${g.customerNoFormat === 'id_only' ? 'selected' : ''}>User ID saja</option>
            <option value="concat" ${g.customerNoFormat === 'concat' ? 'selected' : ''}>UserID + ZoneID (gabung)</option>
            <option value="pipe" ${g.customerNoFormat === 'pipe' ? 'selected' : ''}>UserID|ZoneID</option>
            <option value="pipe_server_first" ${g.customerNoFormat === 'pipe_server_first' ? 'selected' : ''}>Server|UserID</option>
            <option value="paren" ${g.customerNoFormat === 'paren' ? 'selected' : ''}>UserID(ZoneID)</option>
          </select>
        </td>
        <td>
          <div style="display:flex;gap:6px;">
            <input type="text" class="admin-test-uid" data-game="${escapeHtml(g.id)}" placeholder="${escapeHtml(g.idLabel)}" style="min-width:110px;" />
            ${g.needsServer ? `<input type="text" class="admin-test-zid" data-game="${escapeHtml(g.id)}" placeholder="${escapeHtml(g.serverLabel)}" style="min-width:85px;" />` : ''}
          </div>
        </td>
        <td>
          <button type="button" class="btn btn-secondary btn-xs btn-admin-test-hit" data-game="${escapeHtml(g.id)}">Test Hit</button>
        </td>
      </tr>
    `
    )
    .join('');

  $$('.btn-admin-test-hit').forEach((btn) => {
    btn.addEventListener('click', () => testHitCheckIdFromAdmin(btn.dataset.game));
  });
}

async function testHitCheckIdFromAdmin(gameId) {
  const sku = $(`.admin-check-sku-input[data-game="${gameId}"]`).value.trim();
  const fmt = $(`.admin-check-fmt-select[data-game="${gameId}"]`).value;
  const userId = $(`.admin-test-uid[data-game="${gameId}"]`).value.trim();
  const zidEl = $(`.admin-test-zid[data-game="${gameId}"]`);
  const zoneId = zidEl ? zidEl.value.trim() : '';

  const res = await apiFetch('/api/game/check-id', {
    method: 'POST',
    body: JSON.stringify({
      gameId,
      userId,
      zoneId,
      checkSkuCode: sku,
      formatOverride: fmt,
    }),
  });

  const box = $('#admin-test-checkid-output');
  box.hidden = false;
  const d = res.data;
  $('#admin-test-nick').textContent = d.nickname || d.error || d.message || '-';
  $('#admin-test-meta').textContent = `Customer No: ${d.customerNo || '-'} | SKU: ${d.skuUsed || sku} | RC: ${d.rc || '-'}`;
  $('#admin-test-badge').className = `status-tag ${statusTagClass(d.status || (d.ok ? 'Sukses' : 'Gagal'))}`;
  $('#admin-test-badge').textContent = d.status || (d.ok ? 'OK' : 'Error');
  $('#admin-test-raw').textContent = JSON.stringify(d.raw || d, null, 2);
}

async function saveGameSkus() {
  const gameCheckSkus = {};
  $$('.admin-check-sku-input').forEach((inp) => {
    const id = inp.dataset.game;
    const fmt = $(`.admin-check-fmt-select[data-game="${id}"]`).value;
    gameCheckSkus[id] = { sku: inp.value.trim(), format: fmt };
  });

  const res = await apiFetch('/api/config', {
    method: 'POST',
    body: JSON.stringify({ gameCheckSkus }),
  });

  if (res.data?.ok) {
    showToast('Mapping SKU Cek ID semua game berhasil disimpan!');
    await loadConfigAndStore();
    renderAdminCheckIdTable();
  } else {
    showToast(res.data?.error || 'Gagal menyimpan mapping', 'err');
  }
}

async function openLoginVaultModal(refId) {
  const res = await apiFetch(`/api/admin/orders/${encodeURIComponent(refId)}/credentials`);
  if (!res.data?.ok) {
    showToast(res.data?.error || 'Gagal membuka data login', 'err');
    return;
  }
  const body = $('#receipt-body');
  if (!body) return;
  body.innerHTML = `
    <div style="padding:10px;border-radius:8px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.3);margin-bottom:12px;font-size:0.82rem;color:#34d399;">
      🔒 Kredensial didekripsi khusus Admin. Hapus setelah order selesai!
    </div>
    <div class="sum-row"><span>Invoice</span><code>${escapeHtml(refId)}</code></div>
    <div class="sum-row"><span>Email / Akun</span><div><code>${escapeHtml(res.data.email)}</code> <button type="button" class="btn btn-ghost btn-xs btn-copy-cred" data-val="${escapeHtml(res.data.email)}">Salin</button></div></div>
    <div class="sum-row"><span>Password</span><div><code>${escapeHtml(res.data.password)}</code> <button type="button" class="btn btn-ghost btn-xs btn-copy-cred" data-val="${escapeHtml(res.data.password)}">Salin</button></div></div>
    <div style="margin-top:14px;">
      <button type="button" id="btn-wipe-vault" class="btn btn-danger btn-sm">🗑️ Hapus Data Login (Sudah Selesai)</button>
    </div>
  `;
  body.querySelectorAll('.btn-copy-cred').forEach((b) => {
    b.addEventListener('click', async () => {
      await navigator.clipboard.writeText(b.dataset.val || '');
      showToast('Disalin!');
    });
  });
  const btnWipe = $('#btn-wipe-vault');
  if (btnWipe) {
    btnWipe.addEventListener('click', async () => {
      if (!confirm('Hapus permanen data email & password dari order ini?')) return;
      const wr = await apiFetch(`/api/admin/orders/${encodeURIComponent(refId)}/credentials`, {
        method: 'DELETE',
      });
      if (wr.data?.ok) {
        showToast('Data login dihapus permanen!');
        $('#receipt-modal').hidden = true;
        loadAdminTransactions();
      } else {
        showToast(wr.data?.error || 'Gagal menghapus data login', 'err');
      }
    });
  }
  const btnRefStatus = $('#btn-receipt-check-status');
  if (btnRefStatus) btnRefStatus.hidden = true;
  $('#receipt-modal').hidden = false;
}

async function loadAdminTransactions() {
  const res = await apiFetch('/api/transactions');
  if (!res.data?.ok) return;
  const list = res.data.data || [];
  state.transactions = list;
  renderAdminManualOrders();

  let successCount = 0;
  let revenue = 0;
  let profit = 0;
  for (const tx of list) {
    if (String(tx.status).toLowerCase() === 'sukses') {
      successCount++;
      revenue += Number(tx.sell_price || 0);
      profit += Number(tx.sell_price || 0) - Number(tx.base_price || 0);
    }
  }

  $('#admin-total-tx').textContent = list.length;
  $('#admin-success-tx').textContent = `${successCount} Sukses`;
  $('#admin-total-revenue').textContent = formatRp(revenue);
  $('#admin-total-profit').textContent = `Profit: ${formatRp(profit)}`;

  const tbody = $('#admin-tx-tbody');
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:var(--text-muted)">Belum ada transaksi.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map(
      (tx) => `
      <tr>
        <td>${new Date(tx.createdAt).toLocaleString('id-ID')}</td>
        <td><code>${escapeHtml(tx.ref_id)}</code></td>
        <td>${escapeHtml(tx.product_name)}</td>
        <td><code>${escapeHtml(tx.customer_no)}</code></td>
        <td>${formatRp(tx.base_price)}</td>
        <td>${formatRp(tx.sell_price)}</td>
        <td><span class="status-tag ${statusTagClass(tx.status)}">${escapeHtml(tx.status)}</span></td>
        <td><code>${escapeHtml(tx.sn || tx.message || '-')}</code></td>
        <td>
          <div class="btn-group">
            ${tx.payment_status === 'PAID' && ['PROCESSING', 'SUCCESS', 'FAILED'].includes(String(tx.flow_status || '').toUpperCase()) ? `<button type="button" class="btn btn-secondary btn-xs btn-admin-cek-tx" data-ref="${escapeHtml(tx.ref_id)}">Cek Status</button>` : `<span class="muted" style="font-size:0.75rem;">Belum Lunas</span>`}
            ${tx.hasLoginVault ? `<button type="button" class="btn btn-primary btn-xs btn-view-vault" data-ref="${escapeHtml(tx.ref_id)}">🔐 Akun</button>` : ''}
            ${['PROCESSING', 'PAID'].includes(String(tx.flow_status || '').toUpperCase()) && (tx.isManualOrder || tx.hasLoginVault || String(tx.status).toLowerCase().includes('manual')) ? `<button type="button" class="btn btn-primary btn-xs btn-manual-complete" data-ref="${escapeHtml(tx.ref_id)}" data-act="success">✅ Sukses</button><button type="button" class="btn btn-ghost btn-xs btn-manual-complete" data-ref="${escapeHtml(tx.ref_id)}" data-act="fail">❌ Batal</button>` : ''}
          </div>
        </td>
      </tr>
    `
    )
    .join('');

  tbody.querySelectorAll('.btn-view-vault').forEach((btn) => {
    btn.addEventListener('click', () => openLoginVaultModal(btn.dataset.ref));
  });

  tbody.querySelectorAll('.btn-manual-complete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      const sn = act === 'success' ? prompt('Masukkan SN / Catatan (opsional):', '') : '';
      if (act === 'success' && sn === null) return;
      if (act === 'fail' && !confirm('Gagalkan order ini & refund saldo buyer?')) return;
      const r = await apiFetch(`/api/admin/orders/${encodeURIComponent(btn.dataset.ref)}/complete`, {
        method: 'POST',
        body: JSON.stringify({ action: act, sn: sn || '' }),
      });
      if (r.data?.ok) {
        showToast(r.data.message);
        loadAdminTransactions();
      } else {
        showToast(r.data?.error || 'Gagal memperbarui order', 'err');
      }
    });
  });

  $$('.btn-admin-cek-tx').forEach((btn) => {
    btn.addEventListener('click', () => checkTxStatus(btn.dataset.ref));
  });
}

async function loadAdminWebhooks() {
  const res = await apiFetch('/api/webhooks');
  if (!res.data?.ok) return;
  const list = res.data.data || [];
  const tbody = $('#admin-webhooks-tbody');
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted)">Belum ada log webhook.</td></tr>`;
    return;
  }
  tbody.innerHTML = list
    .slice(0, 50)
    .map(
      (w) => `
      <tr>
        <td>${new Date(w.receivedAt).toLocaleString('id-ID')}</td>
        <td>${escapeHtml(w.txType)}</td>
        <td><code>${escapeHtml(w.event)}</code></td>
        <td><span class="status-tag ${statusTagClass(w.signatureStatus)}">${escapeHtml(w.signatureStatus)}</span></td>
        <td><code>${escapeHtml(JSON.stringify(w.payload).slice(0, 120))}</code></td>
      </tr>
    `
    )
    .join('');
}

// --- Buyer Panel & Wallet ---
function updateBuyerUI() {
  const pill = $('#buyer-wallet-pill');
  const paySaldoBtn = $('#pay-saldo-buyer');
  const authMenuWrap = $('#auth-menu-wrap');
  const userMenuWrap = $('#user-menu-wrap');
  const ddBtnAdmin = $('#dd-btn-admin');
  const ddBtnProfile = $('#dd-btn-profile');
  const btnHeroLogin = $('#btn-hero-login');
  const heroHeadline = $('#hero-headline');

  const isLoggedIn = Boolean(state.buyer || state.adminUnlocked);
  if (userMenuWrap) userMenuWrap.hidden = !isLoggedIn;
  if (authMenuWrap) authMenuWrap.hidden = isLoggedIn;
  if (ddBtnAdmin) ddBtnAdmin.hidden = !state.adminUnlocked;
  if ($('#admin-sort-bar')) $('#admin-sort-bar').hidden = !state.adminUnlocked;
  if ($('#btn-edit-popular-games')) $('#btn-edit-popular-games').hidden = !state.adminUnlocked;
  if (!state.adminUnlocked && state.reorderMode) {
    state.reorderMode = false;
  }
  if (ddBtnProfile) ddBtnProfile.hidden = !state.buyer;
  const navMyHistory = $('#nav-my-history');
  if (navMyHistory) navMyHistory.hidden = !state.buyer;

  if (state.buyer) {
    pill.hidden = false;
    pill.textContent = `Saldo: ${formatRp(state.buyer.balance)}`;
    $('#user-pill-name').textContent = state.buyer.name;
    $('#dd-user-name').textContent = state.buyer.name;
    $('#dd-user-sub').textContent = state.buyer.whatsapp || `@${state.buyer.username}`;
    if (btnHeroLogin) btnHeroLogin.hidden = true;
    if (heroHeadline) heroHeadline.textContent = `Halo, ${state.buyer.name}! Pilih game favoritmu`;
    if (paySaldoBtn) {
      paySaldoBtn.textContent = `Saldo Tomsky (${formatRp(state.buyer.balance)})`;
    }
    $('#buyer-auth-screen').hidden = true;
    $('#buyer-dashboard-content').hidden = false;
    $('#bp-name').textContent = state.buyer.name;
    $('#bp-username').textContent = `@${state.buyer.username}`;
    $('#bp-balance').textContent = formatRp(state.buyer.balance);
  } else if (state.adminUnlocked) {
    pill.hidden = true;
    $('#user-pill-name').textContent = 'Admin';
    $('#dd-user-name').textContent = 'Admin Tomsky';
    $('#dd-user-sub').textContent = 'Administrator';
    if (btnHeroLogin) btnHeroLogin.hidden = true;
    if (heroHeadline) heroHeadline.textContent = 'Mode Admin Aktif';
    if (paySaldoBtn) paySaldoBtn.textContent = 'Saldo Tomsky (Login)';
    $('#buyer-auth-screen').hidden = false;
    $('#buyer-dashboard-content').hidden = true;
  } else {
    pill.hidden = true;
    if (btnHeroLogin) btnHeroLogin.hidden = false;
    if (heroHeadline) heroHeadline.textContent = 'Masuk untuk mulai top up!';
    if (paySaldoBtn) paySaldoBtn.textContent = 'Saldo Tomsky (Login)';
    $('#buyer-auth-screen').hidden = false;
    $('#buyer-dashboard-content').hidden = true;
  }
  updatePaymentTriggerUI();
}

async function loadBuyerProfile() {
  if (!state.buyerToken) {
    state.buyer = null;
    saveBuyerHint(null);
    updateBuyerUI();
    return;
  }
  const res = await apiFetch('/api/buyer/me');
  if (!res.data?.ok) {
    state.buyerToken = '';
    state.buyer = null;
    saveBuyerSession('');
    updateBuyerUI();
    return;
  }
  state.buyer = res.data.buyer;
  saveBuyerHint(state.buyer);
  updateBuyerUI();

  const deposits = res.data.deposits || [];
  const txs = res.data.transactions || [];
  const membershipRequests = res.data.membershipRequests || [];
  const giftCards = res.data.giftCards || [];
  $('#bp-total-tx').textContent = txs.length;

  // Profile summary, tier badge & edit fields
  const tier = String(state.buyer.membershipTier || 'regular').toLowerCase();
  const mc = state.config?.membershipConfig || {};
  const tierMap = {
    regular: { label: 'Regular', disc: 0, cls: '' },
    tom: { label: mc.tom?.name || 'Tier Tom', disc: mc.tom?.discountPercent ?? 1, cls: 'tier-tom' },
    tomtom: { label: mc.tomtom?.name || 'Tier TomTom', disc: mc.tomtom?.discountPercent ?? 2, cls: 'tier-tomtom' },
    tomtomtom: { label: mc.tomtomtom?.name || 'Tier TomTomTom', disc: mc.tomtomtom?.discountPercent ?? 3, cls: 'tier-tomtomtom' },
  };
  const tierInfo = tierMap[tier] || tierMap.regular;

  if ($('#bp-avatar-initial')) {
    $('#bp-avatar-initial').textContent = (state.buyer.name || 'T').charAt(0).toUpperCase();
  }
  if ($('#bp-tier-badge')) {
    $('#bp-tier-badge').className = `bp-tier-badge ${tierInfo.cls}`.trim();
    $('#bp-tier-badge').textContent = tierInfo.label;
  }
  if ($('#bp-mbr-badge-lg')) {
    $('#bp-mbr-badge-lg').className = `bp-tier-badge ${tierInfo.cls}`.trim();
    $('#bp-mbr-badge-lg').textContent = tierInfo.label;
  }
  if ($('#bp-mbr-current')) {
    $('#bp-mbr-current').textContent = `${tierInfo.label} (Potongan ${tierInfo.disc}% setiap transaksi)`;
  }
  if ($('#bp-phone-text')) $('#bp-phone-text').textContent = `📱 ${state.buyer.whatsapp || '-'}`;
  if ($('#bp-email-text')) $('#bp-email-text').textContent = `✉️ ${state.buyer.email || '-'}`;
  if ($('#bp-edit-name')) $('#bp-edit-name').value = state.buyer.name || '';
  if ($('#bp-edit-email')) $('#bp-edit-email').value = state.buyer.email || '';
  if ($('#bp-edit-wa')) $('#bp-edit-wa').value = state.buyer.whatsapp || '';

  // Transaction counters
  const cntPending = txs.filter((t) => String(t.status).toLowerCase() === 'pending').length;
  const cntSuccess = txs.filter((t) => String(t.status).toLowerCase() === 'sukses').length;
  const cntFailed = txs.filter((t) => String(t.status).toLowerCase() === 'gagal').length;
  if ($('#bp-cnt-pending')) $('#bp-cnt-pending').textContent = cntPending;
  if ($('#bp-cnt-success')) $('#bp-cnt-success').textContent = cntSuccess;
  if ($('#bp-cnt-failed')) $('#bp-cnt-failed').textContent = cntFailed;

  const depBody = $('#bp-deposits-tbody');
  depBody.innerHTML = deposits.length
    ? deposits
        .map(
          (d) => `
      <tr>
        <td><code>${escapeHtml(d.id)}</code></td>
        <td><strong>${formatRp(d.amount)}</strong></td>
        <td>${escapeHtml(d.paymentMethod)}</td>
        <td>
          <span class="status-tag ${statusTagClass(d.status)}">${escapeHtml(d.status)}</span>
          ${d.status === 'Pending' ? `<button type="button" class="btn btn-ghost btn-xs btn-view-dep-pay" data-id="${escapeHtml(d.id)}" style="margin-left:6px;">Cara Bayar</button>` : ''}
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="4" style="text-align:center;color:var(--text-muted)">Belum ada riwayat isi saldo.</td></tr>`;

  $$('.btn-view-dep-pay').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dep = deposits.find((x) => x.id === btn.dataset.id);
      if (dep) showDepositModal(dep);
    });
  });

  const txBody = $('#bp-tx-tbody');
  txBody.innerHTML = txs.length
    ? txs
        .map(
          (t) => `
      <tr>
        <td>${new Date(t.createdAt).toLocaleString('id-ID')}</td>
        <td><a href="#/invoice/${encodeURIComponent(t.ref_id)}" style="color:#2dd4bf;text-decoration:none;"><code>${escapeHtml(t.ref_id)}</code></a></td>
        <td>${escapeHtml(t.product_name)}</td>
        <td><code>${escapeHtml(t.customer_no)}</code></td>
        <td>${formatRp(t.sell_price)}</td>
        <td>
          <span class="status-tag ${statusTagClass(t.status)}">${escapeHtml(t.status)}</span>
          ${t.refundedToWallet || t.flow_status === 'REFUNDED' ? '<br><small style="color:#34d399;">Dikembalikan ke saldo Tomsky</small>' : ''}
        </td>
        <td><code>${escapeHtml(t.sn || '-')}</code></td>
        <td>
          <a href="#/invoice/${encodeURIComponent(t.ref_id)}" class="btn ${t.flow_status === 'PENDING_PAYMENT' ? 'btn-primary' : 'btn-secondary'} btn-xs" style="text-decoration:none;white-space:nowrap;">
            ${t.flow_status === 'PENDING_PAYMENT' ? '💳 Bayar / Buka' : '📄 Buka Invoice'}
          </a>
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="8" style="text-align:center;color:var(--text-muted)">Belum ada transaksi top-up.</td></tr>`;

  renderMembershipSection(membershipRequests);
  renderGiftCardsSection(giftCards);
}

const TAB_TO_PROFILE_HASH = {
  overview: '#/profile',
  settings: '#/profile/pengaturan',
  deposit: '#/profile/isi-saldo',
  balance: '#/profile/riwayat-saldo',
  membership: '#/profile/membership',
  transactions: '#/profile/riwayat-transaksi',
  giftcard: '#/profile/gift-card',
};

function switchBuyerTab(tabName, updateHash = true) {
  $$('.bp-nav-btn[data-bptab]').forEach((btn) =>
    btn.classList.toggle('active', btn.dataset.bptab === tabName)
  );
  $$('.bp-tab-panel').forEach((panel) =>
    panel.classList.toggle('active', panel.id === `bptab-${tabName}`)
  );
  const activeBpBtn = $(`.bp-nav-btn[data-bptab="${tabName}"]`);
  if (activeBpBtn && activeBpBtn.parentElement && activeBpBtn.parentElement.scrollWidth > activeBpBtn.parentElement.clientWidth) {
    const parent = activeBpBtn.parentElement;
    parent.scrollLeft = Math.max(0, activeBpBtn.offsetLeft - (parent.clientWidth - activeBpBtn.clientWidth) / 2);
  }
  if (updateHash && TAB_TO_PROFILE_HASH[tabName] && window.location.hash !== TAB_TO_PROFILE_HASH[tabName]) {
    history.replaceState(null, '', TAB_TO_PROFILE_HASH[tabName]);
  }
  if (tabName === 'giftcard') {
    if (!state.gcCaptchaToken) loadGiftCardCaptcha();
    ensureTurnstileRendered();
  }
}

function renderMembershipSection(requests = []) {
  const grid = $('#bp-membership-tiers');
  if (!grid) return;
  const mc = state.config?.membershipConfig || {};
  const tiers = [
    { id: 'tom', name: mc.tom?.name || 'Tier Tom', disc: mc.tom?.discountPercent ?? 1, price: mc.tom?.price ?? 50000 },
    { id: 'tomtom', name: mc.tomtom?.name || 'Tier TomTom', disc: mc.tomtom?.discountPercent ?? 2, price: mc.tomtom?.price ?? 100000 },
    { id: 'tomtomtom', name: mc.tomtomtom?.name || 'Tier TomTomTom', disc: mc.tomtomtom?.discountPercent ?? 3, price: mc.tomtomtom?.price ?? 300000 },
  ];

  grid.innerHTML = tiers
    .map(
      (t) => `
      <button type="button" class="mbr-tier-card ${state.selectedUpgradeTier === t.id ? 'active' : ''}" data-tier="${t.id}" data-price="${t.price}">
        <strong>${escapeHtml(t.name)}</strong>
        <span class="mbr-tier-disc">Potongan ${escapeHtml(t.disc)}% setiap transaksi</span>
        <span class="mbr-tier-price">${formatRp(t.price)}</span>
      </button>`
    )
    .join('');

  const submitBtn = $('#btn-bp-mbr-submit');
  const syncBtn = () => {
    const picked = tiers.find((x) => x.id === state.selectedUpgradeTier);
    if (submitBtn) {
      submitBtn.disabled = !picked;
      submitBtn.textContent = picked
        ? `Upgrade ke ${picked.name} (${formatRp(picked.price)})`
        : 'Pilih Tier Dulu';
    }
  };
  syncBtn();

  grid.querySelectorAll('.mbr-tier-card').forEach((card) => {
    card.addEventListener('click', () => {
      state.selectedUpgradeTier = card.dataset.tier;
      grid.querySelectorAll('.mbr-tier-card').forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      syncBtn();
    });
  });

  const reqBody = $('#bp-mbr-requests-tbody');
  if (reqBody) {
    reqBody.innerHTML = requests.length
      ? requests
          .map(
            (r) => `
        <tr>
          <td><code>${escapeHtml(r.id)}</code></td>
          <td>${escapeHtml(r.targetTier.toUpperCase())}</td>
          <td>${formatRp(r.amount)}</td>
          <td>${escapeHtml(r.paymentMethod)}</td>
          <td><span class="status-tag ${statusTagClass(r.status)}">${escapeHtml(r.status)}</span></td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted)">Belum ada permintaan upgrade.</td></tr>`;
  }
}

async function loadGiftCardCaptcha() {
  const res = await apiFetch('/api/captcha');
  if (res.data?.ok) {
    state.gcCaptchaToken = res.data.captchaToken;
    const img = $('#gc-captcha-img');
    if (img) img.src = res.data.svgDataUri;
    if ($('#gc-captcha-answer')) $('#gc-captcha-answer').value = '';
  }
}

function initScratchCanvas(canvas) {
  if (!canvas || canvas.dataset.init === '1') return;
  canvas.dataset.init = '1';
  const ctx = canvas.getContext('2d');
  const w = (canvas.width = 280);
  const h = (canvas.height = 54);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#94a3b8');
  grad.addColorStop(0.5, '#e2e8f0');
  grad.addColorStop(1, '#64748b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 2;
  for (let x = -20; x < w + 20; x += 18) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 24, h);
    ctx.stroke();
  }

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('✨ GOSOK DI SINI UNTUK LIHAT KODE ✨', w / 2, h / 2);

  let scratching = false;
  let moves = 0;
  const scratchAt = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * w;
    const y = ((e.clientY - rect.top) / rect.height) * h;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, 16, 0, Math.PI * 2);
    ctx.fill();
    moves++;
    if (moves % 6 === 0) {
      const data = ctx.getImageData(0, 0, w, h).data;
      let cleared = 0;
      for (let i = 3; i < data.length; i += 16) {
        if (data[i] < 128) cleared++;
      }
      if (cleared / (data.length / 16) > 0.42) {
        canvas.classList.add('is-revealed');
      }
    }
  };

  canvas.addEventListener('pointerdown', (e) => {
    scratching = true;
    canvas.setPointerCapture(e.pointerId);
    scratchAt(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (scratching) scratchAt(e);
  });
  canvas.addEventListener('pointerup', () => (scratching = false));
  canvas.addEventListener('pointercancel', () => (scratching = false));
}

function renderGiftCardsSection(giftCards = []) {
  const wrap = $('#bp-giftcards-list');
  if (!wrap) return;
  if (!giftCards.length) {
    wrap.innerHTML = `<div style="color:var(--text-muted);font-size:0.86rem;">Belum ada Gift Card. Beli Gift Card baru di bawah!</div>`;
    return;
  }

  wrap.innerHTML = giftCards
    .map((gc) => {
      const isApproved = gc.status === 'Approved' && gc.code;
      const isRedeemed = gc.status === 'Redeemed';
      return `
        <div class="gc-scratch-card">
          <div class="gc-scratch-head">
            <strong>${formatRp(gc.amount)}</strong>
            <span class="status-tag ${statusTagClass(gc.status)}">${escapeHtml(gc.status)}</span>
          </div>
          ${
            isApproved
              ? `
            <div class="gc-scratch-box">
              <span class="gc-code-secret">${escapeHtml(gc.code)}</span>
              <canvas class="gc-scratch-canvas" data-gcid="${escapeHtml(gc.id)}"></canvas>
            </div>
            <div style="display:flex;gap:8px;margin-top:8px;">
              <button type="button" class="btn btn-ghost btn-xs btn-gc-reveal-fast" data-gcid="${escapeHtml(gc.id)}">Gosok Cepat</button>
              <button type="button" class="btn btn-secondary btn-xs btn-gc-copy" data-code="${escapeHtml(gc.code)}">Salin Kode</button>
            </div>`
              : isRedeemed
                ? `<div style="font-size:0.8rem;color:var(--text-muted);">Kode: <code>${escapeHtml(gc.code || '-')}</code> (Sudah diklaim oleh @${escapeHtml(gc.redeemedByUsername || '-')})</div>`
                : `<div style="font-size:0.8rem;color:var(--text-muted);">Menunggu konfirmasi Admin (${escapeHtml(gc.paymentMethod)}). Kode akan muncul otomatis setelah disetujui.</div>`
          }
        </div>
      `;
    })
    .join('');

  wrap.querySelectorAll('.gc-scratch-canvas').forEach(initScratchCanvas);
  wrap.querySelectorAll('.btn-gc-reveal-fast').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cv = wrap.querySelector(`.gc-scratch-canvas[data-gcid="${btn.dataset.gcid}"]`);
      if (cv) cv.classList.add('is-revealed');
    });
  });
  wrap.querySelectorAll('.btn-gc-copy').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.code || '');
        showToast('Kode Gift Card disalin!');
      } catch {
        showToast('Gagal menyalin kode', 'err');
      }
    });
  });
}

async function handleBuyerLogin(e) {
  e.preventDefault();
  const username = $('#buyer-login-username').value.trim();
  const password = $('#buyer-login-password').value.trim();
  const rememberMe = Boolean($('#buyer-remember-me')?.checked);
  const submitBtn = e.target?.querySelector('button[type="submit"]');
  const origBtnText = submitBtn ? submitBtn.textContent : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Memproses...';
  }

  try {
    const res = await apiFetch('/api/buyer/login', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        turnstileToken: state.turnstileTokens?.login || '',
      }),
    });
    resetTurnstileWidget('login');
    if (res.data?.ok) {
      saveBuyerSession(res.data.token, rememberMe);
      state.buyer = res.data.buyer || null;
      saveBuyerHint(state.buyer);
      updateBuyerUI();
      showToast(`Selamat datang, ${res.data.buyer.name}!`);
      navigateRoute('/');
      if (res.data.buyer?.membershipTier && res.data.buyer.membershipTier !== 'regular') {
        loadConfigAndStore();
      }
      return;
    }

    // Jika bukan buyer, cek apakah akun Admin yang login
    const adminRes = await apiFetch('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, rememberMe }),
    });
    if (adminRes.data?.ok) {
      state.adminUnlocked = true;
      saveAdminSession(adminRes.data.adminToken || '', rememberMe);
      updateBuyerUI();
      $('#admin-lock-screen').hidden = true;
      $('#admin-dashboard-content').hidden = false;
      showToast(rememberMe ? 'Login Admin berhasil (disimpan 30 hari)' : 'Login Admin berhasil');
      loadConfigAndStore();
      loadAdminData();
      navigateRoute('/admin');
      return;
    }

    showToast(res.data?.error || 'Login buyer gagal', 'err');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = origBtnText;
    }
  }
}

async function handleBuyerRegister(e) {
  e.preventDefault();
  const submitBtn = e.target?.querySelector('button[type="submit"]');
  const origBtnText = submitBtn ? submitBtn.textContent : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Mendaftar...';
  }

  try {
    const res = await apiFetch('/api/buyer/register', {
      method: 'POST',
      body: JSON.stringify({
        name: $('#buyer-reg-name').value.trim(),
        username: $('#buyer-reg-username').value.trim(),
        whatsapp: $('#buyer-reg-wa').value.trim(),
        password: $('#buyer-reg-password').value.trim(),
        turnstileToken: state.turnstileTokens?.register || '',
      }),
    });
    resetTurnstileWidget('register');
    if (res.data?.ok) {
      saveBuyerSession(res.data.token, true);
      state.buyer = res.data.buyer || null;
      saveBuyerHint(state.buyer);
      updateBuyerUI();
      showToast('Akun Buyer berhasil dibuat!');
      navigateRoute('/');
    } else {
      showToast(res.data?.error || 'Registrasi gagal', 'err');
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = origBtnText;
    }
  }
}

async function handleBuyerDeposit(e) {
  e.preventDefault();
  const res = await apiFetch('/api/buyer/deposit', {
    method: 'POST',
    body: JSON.stringify({
      amount: Number($('#bp-deposit-amount').value || 0),
      paymentMethod: $('#bp-deposit-method').value,
      note: $('#bp-deposit-note').value.trim(),
    }),
  });
  if (res.data?.ok) {
    showToast(`Permintaan deposit ${res.data.deposit.id} dibuat!`);
    $('#bp-deposit-note').value = '';
    showQrisTransferModal({
      title: 'Instruksi Transfer Isi Saldo',
      refLabel: 'ID Deposit',
      refId: res.data.deposit.id,
      baseAmount: res.data.deposit.amount,
      uniqueCode: res.data.uniqueCode || 0,
      totalTransfer: res.data.totalTransfer || res.data.deposit.amount,
      status: res.data.deposit.status,
      paymentMethod: res.data.deposit.paymentMethod,
      paymentAccount: res.data.paymentAccount || null,
      dynamicQris: res.data.dynamicQris || null,
      hasQrisAutoCheck: Boolean(res.data.hasQrisAutoCheck),
      checkEndpoint: `/api/buyer/deposit/${encodeURIComponent(res.data.deposit.id)}/check-qris`,
      onPaid: async () => {
        showToast('Pembayaran QRIS terdeteksi! Saldo wallet Anda telah bertambah.');
        await loadBuyerProfile();
      },
    });
    loadBuyerProfile();
  } else {
    showToast(res.data?.error || 'Gagal mengajukan isi saldo', 'err');
  }
}

let walletQrisPollTimer = null;

function stopWalletQrisPoll() {
  if (walletQrisPollTimer) {
    clearInterval(walletQrisPollTimer);
    walletQrisPollTimer = null;
  }
}

function showQrisTransferModal({
  title,
  refLabel,
  refId,
  baseAmount,
  uniqueCode = 0,
  totalTransfer,
  status = 'Pending',
  paymentMethod = 'QRIS',
  paymentAccount = null,
  dynamicQris = null,
  hasQrisAutoCheck = false,
  checkEndpoint = '',
  onPaid = null,
}) {
  stopWalletQrisPoll();
  const acc =
    paymentAccount ||
    (state.paymentAccounts || []).find((a) => a.code === String(paymentMethod || '').toUpperCase()) ||
    (state.paymentAccounts || [])[0];
  const qrImgSrc = dynamicQris?.qrImage || acc?.qrImage || '';
  const finalTotal = Number(totalTransfer || baseAmount || 0);

  state.activeReceiptRefId = null;
  $('#receipt-body').innerHTML = `
    <div class="sum-row"><span>${escapeHtml(refLabel)}</span><code>${escapeHtml(refId)}</code></div>
    <div class="sum-row"><span>Nominal</span><strong>${formatRp(baseAmount)}</strong></div>
    ${uniqueCode > 0 ? `<div class="sum-row"><span>Kode Unik</span><strong>+${uniqueCode}</strong></div>` : ''}
    <div class="sum-row"><span>Total Transfer</span><strong style="color:#fde047;font-size:1.12rem;">${formatRp(finalTotal)}</strong></div>
    <div class="sum-row"><span>Status</span><span id="wallet-qris-status-tag" class="status-tag ${statusTagClass(status)}">${escapeHtml(status)}</span></div>
    ${
      acc
        ? `
      <div style="margin-top:12px;padding:12px;border-radius:10px;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.35);">
        <div style="font-weight:700;color:#22d3ee;margin-bottom:6px;">${escapeHtml(title)}</div>
        ${qrImgSrc ? `<img src="${escapeHtml(qrImgSrc)}" alt="QRIS Tomsky Shop" style="max-width:240px;width:100%;border-radius:12px;margin:8px auto 12px;display:block;border:1px solid rgba(56,189,248,0.35);" />` : ''}
        <div class="sum-row"><span>Metode / Bank</span><strong>${escapeHtml(acc.label)}</strong></div>
        <div class="sum-row"><span>No. Rekening / ID</span><strong style="color:#67e8f9;">${escapeHtml(acc.accountNo)}</strong></div>
        <div class="sum-row"><span>Atas Nama</span><strong>${escapeHtml(acc.accountName)}</strong></div>
        ${
          acc.code === 'QRIS' && hasQrisAutoCheck && checkEndpoint
            ? `<div style="margin-top:10px;">
                <button type="button" id="btn-check-wallet-qris" class="btn btn-primary btn-sm">🔄 Cek Pembayaran Otomatis</button>
                <div id="wallet-qris-hint" style="font-size:0.74rem;color:var(--text-muted);margin-top:4px;">Mengecek pelunasan QRIS ShopeePay otomatis setiap 6 detik...</div>
              </div>`
            : ''
        }
        <p style="margin:10px 0 0;font-size:0.78rem;color:var(--text-muted);">
          Transfer persis sesuai <b>Total Transfer</b> di atas${acc.code === 'QRIS' && hasQrisAutoCheck ? ' agar sistem ShopeePay memverifikasi otomatis dalam hitungan detik.' : '.'}
        </p>
      </div>`
        : ''
    }
  `;
  const btnRefStatus = $('#btn-receipt-check-status');
  if (btnRefStatus) btnRefStatus.hidden = true;
  $('#receipt-modal').hidden = false;

  if (acc?.code === 'QRIS' && hasQrisAutoCheck && checkEndpoint) {
    let checking = false;
    const runCheck = async (manual = false) => {
      if ($('#receipt-modal').hidden) {
        stopWalletQrisPoll();
        return;
      }
      if (checking) return;
      checking = true;
      const hint = $('#wallet-qris-hint');
      if (manual && hint) hint.textContent = 'Memeriksa mutasi ShopeePay...';
      try {
        const r = await apiFetch(checkEndpoint, { method: 'POST' });
        if (r.data?.paid) {
          stopWalletQrisPoll();
          const tag = $('#wallet-qris-status-tag');
          if (tag) {
            tag.textContent = 'Lunas (Otomatis)';
            tag.className = 'status-tag success';
          }
          if (hint) hint.textContent = 'Pembayaran lunas & terverifikasi otomatis!';
          if (typeof onPaid === 'function') await onPaid(r.data);
          return;
        }
        if (r.data?.authExpired && hint) {
          hint.textContent = 'Detector ShopeePay perlu pembaruan token di Admin/VPS.';
        } else if (manual && hint) {
          hint.textContent = 'Pembayaran belum terdeteksi. Coba lagi sebentar.';
        }
      } finally {
        checking = false;
      }
    };
    $('#btn-check-wallet-qris')?.addEventListener('click', () => runCheck(true));
    walletQrisPollTimer = setInterval(() => runCheck(false), 6000);
  }
}

async function renderAdminManualOrders() {
  const tbody = $('#admin-manual-orders-tbody');
  if (!tbody) return;
  const list = (state.transactions || []).filter((t) =>
    ['PENDING_PAYMENT', 'PAYMENT_UPLOADED', 'PAID', 'FAILED'].includes(t.flow_status)
  );
  const waitingCount = list.filter((t) => ['PAYMENT_UPLOADED', 'PAID'].includes(t.flow_status)).length;
  const badge = $('#admin-pending-badge');
  if (badge) {
    badge.hidden = waitingCount === 0;
    badge.textContent = String(waitingCount);
  }
  const defaultFollowNicks = [
    'Bingkong',
    'Quenitoj',
    'Scared',
    'Aerichandesu',
    'Valter',
    'Van',
    'WOOLWICH',
    'いちご',
    'biistillearning',
  ];
  let savedCustomNicks = [];
  try {
    const raw = JSON.parse(localStorage.getItem('tomsky_custom_follow_nicks') || '[]');
    if (Array.isArray(raw)) savedCustomNicks = raw;
  } catch {}
  const allFollowNicks = [...new Set([...defaultFollowNicks, ...savedCustomNicks])];
  const followNickOptionsHtml =
    '<option value="">-- Pilih Akun Follow (Gift Skin) --</option>' +
    allFollowNicks.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('') +
    '<option value="__CUSTOM__">+ Tambah Nickname Lain...</option>';

  tbody.innerHTML = list.length
    ? list
        .map(
          (t) => `
      <tr>
        <td><code>${escapeHtml(t.ref_id)}</code><br><small>${new Date(t.createdAt).toLocaleString('id-ID')}</small></td>
        <td><code>@${escapeHtml(t.buyerUsername || '-')}</code><br><small>${escapeHtml(t.customer_no)}</small>${t.buyerContact ? `<br><small style="color:var(--accent);">WA: ${escapeHtml(t.buyerContact)}</small>` : ''}</td>
        <td>${escapeHtml(t.product_name)}</td>
        <td>
          <strong>${formatRp(t.total_transfer || t.sell_price)}</strong><br>
          <small>${escapeHtml(t.bank_channel || t.payment_method)} (+${escapeHtml(t.unique_code || 0)})</small>
        </td>
        <td>
          <span class="status-tag ${statusTagClass(t.status)}">${escapeHtml(t.flow_status)}</span>
          ${t.needs_extra_review ? '<br><small style="color:#fbbf24;">Review Ekstra</small>' : ''}
          ${t.hasProof ? `<br><button type="button" class="btn btn-ghost btn-xs btn-view-proof" data-ref="${escapeHtml(t.ref_id)}" style="margin-top:4px;">Lihat Bukti</button>` : '<br><small>Belum upload</small>'}
          ${t.hasLoginVault ? `<br><button type="button" class="btn btn-primary btn-xs btn-view-vault" data-ref="${escapeHtml(t.ref_id)}" style="margin-top:4px;">🔐 Akun Login</button>` : ''}
        </td>
        <td>
          ${
            ['PAYMENT_UPLOADED', 'PENDING_PAYMENT', 'PAID'].includes(t.flow_status)
              ? `<div style="display:flex;flex-direction:column;gap:4px;">
                  ${t.flow_status !== 'PAID' ? `<input type="text" class="mutasi-input" data-ref="${escapeHtml(t.ref_id)}" placeholder="No. Ref Mutasi (opsional)" style="padding:4px 8px;font-size:0.78rem;" />` : ''}
                  ${!t.hasLoginVault ? `
                    <select class="follow-nick-select" data-ref="${escapeHtml(t.ref_id)}" style="padding:4px 8px;font-size:0.78rem;">${followNickOptionsHtml}</select>
                    <input type="text" class="follow-nick-input" data-ref="${escapeHtml(t.ref_id)}" placeholder="Ketik nickname lain..." style="padding:4px 8px;font-size:0.78rem;" hidden />
                  ` : ''}
                  <div class="btn-group">
                    <button type="button" class="btn btn-primary btn-xs btn-confirm-manual" data-ref="${escapeHtml(t.ref_id)}">${t.flow_status === 'PAID' ? 'Proses &amp; Kirim WA' : 'Konfirmasi &amp; Proses'}</button>
                    ${t.flow_status !== 'PAID' ? `<button type="button" class="btn btn-ghost btn-xs btn-reject-manual" data-ref="${escapeHtml(t.ref_id)}">Tolak</button>` : ''}
                  </div>
                </div>`
              : '-'
          }
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">Tidak ada order transfer manual yang menunggu verifikasi.</td></tr>`;

  tbody.querySelectorAll('.btn-view-vault').forEach((btn) => {
    btn.addEventListener('click', () => openLoginVaultModal(btn.dataset.ref));
  });

  $$('.btn-view-proof').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const refId = btn.dataset.ref;
      const r = await apiFetch(`/api/admin/orders/${encodeURIComponent(refId)}/proof`);
      if (r.data?.ok && r.data.proofData) {
        const modal = $('#proof-preview-modal');
        const img = $('#proof-preview-img');
        const title = $('#proof-preview-title');
        if (img) img.src = r.data.proofData;
        if (title) title.textContent = `Bukti Transfer — ${refId}`;
        if (modal) modal.hidden = false;
      } else {
        showToast(r.data?.error || 'Gagal memuat bukti', 'err');
      }
    });
  });

  const proofModal = $('#proof-preview-modal');
  const closeProofModal = () => {
    if (proofModal) proofModal.hidden = true;
    if ($('#proof-preview-img')) $('#proof-preview-img').src = '';
  };
  $('#btn-close-proof-modal')?.addEventListener('click', closeProofModal);
  $('#btn-proof-modal-done')?.addEventListener('click', closeProofModal);
  proofModal?.addEventListener('click', (e) => {
    if (e.target === proofModal) closeProofModal();
  });

  $$('.follow-nick-select').forEach((sel) => {
    sel.addEventListener('change', () => {
      const inp = document.querySelector(`.follow-nick-input[data-ref="${sel.dataset.ref}"]`);
      if (!inp) return;
      const isCustom = sel.value === '__CUSTOM__';
      inp.hidden = !isCustom;
      if (isCustom) inp.focus();
      else inp.value = '';
    });
  });

  $$('.btn-confirm-manual').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const refId = btn.dataset.ref;
      const mutasi = document.querySelector(`.mutasi-input[data-ref="${refId}"]`)?.value.trim() || `ADMIN-ACC-${Date.now()}`;
      const selNick = document.querySelector(`.follow-nick-select[data-ref="${refId}"]`)?.value || '';
      const customNick = document.querySelector(`.follow-nick-input[data-ref="${refId}"]`)?.value.trim() || '';
      const followNickname = selNick === '__CUSTOM__' ? customNick : selNick || customNick;
      if (selNick === '__CUSTOM__' && customNick) {
        try {
          const prev = JSON.parse(localStorage.getItem('tomsky_custom_follow_nicks') || '[]');
          const next = [...new Set([...(Array.isArray(prev) ? prev : []), customNick])];
          localStorage.setItem('tomsky_custom_follow_nicks', JSON.stringify(next));
        } catch {}
      }
      btn.disabled = true;
      const r = await apiFetch(`/api/admin/orders/${encodeURIComponent(refId)}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ bankMutationRef: mutasi, followNickname }),
      });
      btn.disabled = false;
      if (r.data?.ok) {
        showToast(r.data.message || 'Order dikonfirmasi & diproses!');
        await loadAdminTransactions();
        renderAdminManualOrders();
      } else {
        showToast(r.data?.error || 'Gagal konfirmasi', 'err');
      }
    });
  });

  $$('.btn-reject-manual').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const refId = btn.dataset.ref;
      const reason = prompt('Alasan penolakan:', 'Mutasi transfer tidak ditemukan');
      if (reason === null) return;
      const r = await apiFetch(`/api/admin/orders/${encodeURIComponent(refId)}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      if (r.data?.ok) {
        showToast('Pembayaran ditolak.');
        await loadAdminTransactions();
        renderAdminManualOrders();
      } else {
        showToast(r.data?.error || 'Gagal menolak', 'err');
      }
    });
  });
}

function renderAdminGameCovers() {
  const tbody = $('#admin-game-covers-tbody');
  if (!tbody) return;
  tbody.innerHTML = (state.games || [])
    .map(
      (g) => `
      <tr>
        <td><strong>${escapeHtml(g.shortName || g.name)}</strong><br><small><code>${escapeHtml(g.id)}</code></small></td>
        <td>
          <input type="text" class="cover-url-input" data-game="${escapeHtml(g.id)}" value="${escapeHtml(g.thumbnail || '')}" placeholder="https://... atau upload file" style="width:100%;margin-bottom:4px;" />
          <input type="file" class="cover-file-input" data-game="${escapeHtml(g.id)}" accept="image/jpeg,image/png,image/webp" />
        </td>
        <td>
          <button type="button" class="btn btn-primary btn-xs btn-save-cover" data-game="${escapeHtml(g.id)}">Simpan Foto</button>
        </td>
      </tr>
    `
    )
    .join('');

  $$('.cover-file-input').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      const dataUrl = await readAndCompressImage(file, 900);
      const urlInput = document.querySelector(`.cover-url-input[data-game="${inp.dataset.game}"]`);
      if (urlInput) urlInput.value = dataUrl;
    });
  });

  $$('.btn-save-cover').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const gameId = btn.dataset.game;
      const thumbnail = document.querySelector(`.cover-url-input[data-game="${gameId}"]`)?.value.trim() || '';
      btn.disabled = true;
      const r = await apiFetch(`/api/admin/games/${encodeURIComponent(gameId)}/thumbnail`, {
        method: 'POST',
        body: JSON.stringify({ thumbnail }),
      });
      btn.disabled = false;
      if (r.data?.ok) {
        showToast(`Foto cover ${gameId} disimpan!`);
        await loadConfigAndStore();
      } else {
        showToast(r.data?.error || 'Gagal menyimpan foto', 'err');
      }
    });
  });
}

// --- Admin: Buyers & Deposits ---
async function loadAdminBuyers() {
  const res = await apiFetch('/api/admin/buyers');
  if (!res.data?.ok) return;
  const deposits = res.data.deposits || [];
  const buyers = res.data.buyers || [];
  const membershipRequests = res.data.membershipRequests || [];
  const giftCards = res.data.giftCards || [];

  const depTbody = $('#admin-deposits-tbody');
  depTbody.innerHTML = deposits.length
    ? deposits
        .map(
          (d) => `
      <tr>
        <td>${new Date(d.createdAt).toLocaleString('id-ID')}</td>
        <td><code>${escapeHtml(d.id)}</code></td>
        <td>${escapeHtml(d.buyerName)} (<code>@${escapeHtml(d.buyerUsername)}</code>)</td>
        <td><strong>${formatRp(d.amount)}</strong></td>
        <td>${escapeHtml(d.paymentMethod)}</td>
        <td>${escapeHtml(d.note || '-')}</td>
        <td><span class="status-tag ${statusTagClass(d.status)}">${escapeHtml(d.status)}</span></td>
        <td>
          ${
            d.status === 'Pending'
              ? `<div class="btn-group">
                  <button type="button" class="btn btn-primary btn-xs btn-dep-act" data-id="${escapeHtml(d.id)}" data-act="approve">Setujui</button>
                  <button type="button" class="btn btn-ghost btn-xs btn-dep-act" data-id="${escapeHtml(d.id)}" data-act="reject">Tolak</button>
                 </div>`
              : '-'
          }
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="8" style="text-align:center;color:var(--text-muted)">Belum ada permintaan isi saldo.</td></tr>`;

  $$('.btn-dep-act').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const r = await apiFetch('/api/admin/deposit/action', {
        method: 'POST',
        body: JSON.stringify({ depositId: btn.dataset.id, action: btn.dataset.act }),
      });
      if (r.data?.ok) {
        showToast(r.data.message);
        loadAdminBuyers();
        if (state.buyerToken) loadBuyerProfile();
      } else {
        showToast(r.data?.error || 'Gagal memproses deposit', 'err');
      }
    });
  });

  const buyTbody = $('#admin-buyers-tbody');
  buyTbody.innerHTML = buyers.length
    ? buyers
        .map(
          (b) => `
      <tr>
        <td>${escapeHtml(b.name)}</td>
        <td>
          <code>@${escapeHtml(b.username)}</code>
          ${b.isBanned ? `<br><span class="status-tag gagal" style="font-size:0.68rem;">BANNED</span>${b.banInfo?.reason ? `<br><small style="color:#f87171;">${escapeHtml(b.banInfo.reason)}</small>` : ''}` : ''}
        </td>
        <td>${escapeHtml(b.whatsapp || '-')}</td>
        <td>
          <div style="display:flex;gap:6px;align-items:center;">
            <select class="adm-buyer-tier" data-id="${escapeHtml(b.id)}" style="font-size:0.78rem;padding:4px 6px;">
              <option value="regular" ${(b.membershipTier || 'regular') === 'regular' ? 'selected' : ''}>Regular (0%)</option>
              <option value="tom" ${b.membershipTier === 'tom' ? 'selected' : ''}>Tier Tom (1%)</option>
              <option value="tomtom" ${b.membershipTier === 'tomtom' ? 'selected' : ''}>Tier TomTom (2%)</option>
              <option value="tomtomtom" ${b.membershipTier === 'tomtomtom' ? 'selected' : ''}>Tier TomTomTom (3%)</option>
            </select>
            <button type="button" class="btn btn-primary btn-xs btn-save-tier" data-id="${escapeHtml(b.id)}">Simpan</button>
          </div>
        </td>
        <td>
          <div style="display:flex;gap:6px;align-items:center;">
            <input type="number" class="adm-buyer-bal-input" data-id="${escapeHtml(b.id)}" value="${Number(b.balance || 0)}" style="width:105px;font-size:0.8rem;padding:4px 6px;font-weight:700;${Number(b.balance || 0) < 0 ? 'color:#f87171;' : ''}" />
            <button type="button" class="btn btn-primary btn-xs btn-save-bal" data-id="${escapeHtml(b.id)}" data-user="${escapeHtml(b.username)}">Simpan</button>
          </div>
        </td>
        <td>${new Date(b.createdAt).toLocaleDateString('id-ID')}</td>
        <td>
          <div class="btn-group">
            <button type="button" class="btn btn-secondary btn-xs btn-adj-bal" data-id="${escapeHtml(b.id)}" data-user="${escapeHtml(b.username)}">± Saldo</button>
            <button type="button" class="btn ${b.isBanned ? 'btn-primary' : 'btn-danger'} btn-xs btn-ban-buyer" data-id="${escapeHtml(b.id)}" data-user="${escapeHtml(b.username)}" data-banned="${b.isBanned ? '1' : '0'}">${b.isBanned ? '✅ Unban' : '🚫 Ban'}</button>
          </div>
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="7" style="text-align:center;color:var(--text-muted)">Belum ada akun buyer terdaftar.</td></tr>`;

  $$('.btn-save-tier').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sel = buyTbody.querySelector(`.adm-buyer-tier[data-id="${btn.dataset.id}"]`);
      const r = await apiFetch(`/api/admin/buyers/${encodeURIComponent(btn.dataset.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ membershipTier: sel?.value || 'regular' }),
      });
      if (r.data?.ok) {
        showToast('Tier member diperbarui!');
        loadAdminBuyers();
      } else {
        showToast(r.data?.error || 'Gagal update tier', 'err');
      }
    });
  });

  const mbrReqTbody = $('#admin-mbr-requests-tbody');
  if (mbrReqTbody) {
    mbrReqTbody.innerHTML = membershipRequests.length
      ? membershipRequests
          .map(
            (mr) => `
        <tr>
          <td><code>${escapeHtml(mr.id)}</code></td>
          <td>${escapeHtml(mr.buyerName)} (<code>@${escapeHtml(mr.buyerUsername)}</code>)</td>
          <td><strong>${escapeHtml(mr.targetTier.toUpperCase())}</strong></td>
          <td>${formatRp(mr.amount)}</td>
          <td>${escapeHtml(mr.paymentMethod)}</td>
          <td><span class="status-tag ${statusTagClass(mr.status)}">${escapeHtml(mr.status)}</span></td>
          <td>
            ${
              mr.status === 'Pending'
                ? `<div class="btn-group">
                    <button type="button" class="btn btn-primary btn-xs btn-mbr-act" data-id="${escapeHtml(mr.id)}" data-act="approve">Approve</button>
                    <button type="button" class="btn btn-ghost btn-xs btn-mbr-act" data-id="${escapeHtml(mr.id)}" data-act="reject">Tolak</button>
                   </div>`
                : '-'
            }
          </td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="7" style="text-align:center;color:var(--text-muted)">Belum ada permintaan upgrade membership.</td></tr>`;

    mbrReqTbody.querySelectorAll('.btn-mbr-act').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const r = await apiFetch(`/api/admin/membership-requests/${encodeURIComponent(btn.dataset.id)}/action`, {
          method: 'POST',
          body: JSON.stringify({ action: btn.dataset.act }),
        });
        if (r.data?.ok) {
          showToast(r.data.message);
          loadAdminBuyers();
        } else {
          showToast(r.data?.error || 'Gagal memproses request', 'err');
        }
      });
    });
  }

  const gcTbody = $('#admin-giftcards-tbody');
  if (gcTbody) {
    gcTbody.innerHTML = giftCards.length
      ? giftCards
          .map(
            (gc) => `
        <tr>
          <td><code>${escapeHtml(gc.id)}</code></td>
          <td><code>@${escapeHtml(gc.buyerUsername || '-')}</code></td>
          <td><strong>${formatRp(gc.amount)}</strong></td>
          <td>${escapeHtml(gc.paymentMethod)}</td>
          <td><code>${escapeHtml(gc.code || '-')}</code></td>
          <td><span class="status-tag ${statusTagClass(gc.status)}">${escapeHtml(gc.status)}</span></td>
          <td>
            ${
              gc.status === 'Pending'
                ? `<div class="btn-group">
                    <button type="button" class="btn btn-primary btn-xs btn-gc-act" data-id="${escapeHtml(gc.id)}" data-act="approve">Approve</button>
                    <button type="button" class="btn btn-ghost btn-xs btn-gc-act" data-id="${escapeHtml(gc.id)}" data-act="reject">Tolak</button>
                   </div>`
                : '-'
            }
          </td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="7" style="text-align:center;color:var(--text-muted)">Belum ada Gift Card.</td></tr>`;

    gcTbody.querySelectorAll('.btn-gc-act').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const r = await apiFetch(`/api/admin/gift-cards/${encodeURIComponent(btn.dataset.id)}/action`, {
          method: 'POST',
          body: JSON.stringify({ action: btn.dataset.act }),
        });
        if (r.data?.ok) {
          showToast(r.data.message);
          loadAdminBuyers();
        } else {
          showToast(r.data?.error || 'Gagal memproses Gift Card', 'err');
        }
      });
    });
  }

  $$('.btn-save-bal').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const inp = buyTbody.querySelector(`.adm-buyer-bal-input[data-id="${btn.dataset.id}"]`);
      const nextBal = Math.round(Number(inp?.value));
      if (!Number.isFinite(nextBal)) {
        showToast('Nominal saldo tidak valid.', 'err');
        return;
      }
      btn.disabled = true;
      const r = await apiFetch('/api/admin/buyer/adjust-balance', {
        method: 'POST',
        body: JSON.stringify({ buyerId: btn.dataset.id, mode: 'set', balance: nextBal }),
      });
      btn.disabled = false;
      if (r.data?.ok) {
        showToast(`Saldo @${btn.dataset.user} diubah menjadi ${formatRp(r.data.buyer.balance)}!`);
        await loadAdminBuyers();
        if (state.buyerToken) await loadBuyerProfile();
      } else {
        showToast(r.data?.error || 'Gagal menyimpan saldo (pastikan sesi Admin aktif)', 'err');
      }
    });
  });

  $$('.btn-adj-bal').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const raw = prompt(`Atur saldo @${btn.dataset.user}\n(Isi angka positif untuk tambah, atau angka negatif untuk minus/penalti, contoh: -50000):`, '50000');
      if (raw === null) return;
      const amt = Math.round(Number(raw.replace(/[^\d-]/g, '')));
      if (!amt || Number.isNaN(amt)) {
        showToast('Nominal tidak valid.', 'err');
        return;
      }
      btn.disabled = true;
      const r = await apiFetch('/api/admin/buyer/adjust-balance', {
        method: 'POST',
        body: JSON.stringify({ buyerId: btn.dataset.id, amount: amt }),
      });
      btn.disabled = false;
      if (r.data?.ok) {
        showToast(`Saldo @${r.data.buyer.username} diperbarui (${formatRp(r.data.buyer.balance)})!`);
        await loadAdminBuyers();
        if (state.buyerToken) await loadBuyerProfile();
      } else {
        showToast(r.data?.error || 'Gagal mengatur saldo (pastikan sesi Admin aktif)', 'err');
      }
    });
  });

  $$('.btn-ban-buyer').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const isCurrentlyBanned = btn.dataset.banned === '1';
      let reason = '';
      if (!isCurrentlyBanned) {
        reason = prompt(`Alasan BANNED akun @${btn.dataset.user}:`, 'Percobaan eksploitasi / penyalahgunaan sistem');
        if (reason === null) return;
      } else {
        if (!confirm(`Cabut blokir (Unban) akun @${btn.dataset.user}?`)) return;
      }
      btn.disabled = true;
      const r = await apiFetch(`/api/admin/buyers/${encodeURIComponent(btn.dataset.id)}/ban`, {
        method: 'POST',
        body: JSON.stringify({ banned: !isCurrentlyBanned, reason }),
      });
      btn.disabled = false;
      if (r.data?.ok) {
        showToast(r.data.message);
        await loadAdminBuyers();
      } else {
        showToast(r.data?.error || 'Gagal memperbarui status ban', 'err');
      }
    });
  });
}

// --- Daftar Harga Publik (Reguler vs Membership) ---
async function loadPublicPriceTable() {
  const tbody = $('#pt-tbody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted)">Memuat daftar harga...</td></tr>`;
  const res = await apiFetch('/api/price-table');
  if (!res.data?.ok) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#f87171">Gagal memuat daftar harga.</td></tr>`;
    return;
  }

  state.priceTable = res.data.products || [];
  const tiers = res.data.tiers || {};
  if ($('#pt-th-tom')) $('#pt-th-tom').textContent = `${tiers.tom?.name || 'Tier Tom'} (-${tiers.tom?.discountPercent ?? 1}%)`;
  if ($('#pt-th-tomtom')) $('#pt-th-tomtom').textContent = `${tiers.tomtom?.name || 'Tier TomTom'} (-${tiers.tomtom?.discountPercent ?? 2}%)`;
  if ($('#pt-th-tomtomtom')) $('#pt-th-tomtomtom').textContent = `${tiers.tomtomtom?.name || 'Tier TomTomTom'} (-${tiers.tomtomtom?.discountPercent ?? 3}%)`;

  const sel = $('#pt-game-filter');
  if (sel) {
    const prev = sel.value || 'ALL';
    const gameMap = new Map();
    for (const p of state.priceTable) {
      if (!gameMap.has(p.game_id)) gameMap.set(p.game_id, p.game_name);
    }
    sel.innerHTML =
      `<option value="ALL">Semua Game (${gameMap.size})</option>` +
      Array.from(gameMap.entries())
        .map(([id, name]) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`)
        .join('');
    if (Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
  }

  renderPublicPriceTable();
}

function renderPublicPriceTable() {
  const tbody = $('#pt-tbody');
  if (!tbody) return;
  const gameFilter = $('#pt-game-filter')?.value || 'ALL';
  const q = ($('#pt-search-input')?.value || '').trim().toLowerCase();

  const filtered = (state.priceTable || []).filter((p) => {
    const matchGame = gameFilter === 'ALL' || p.game_id === gameFilter;
    const matchQ =
      !q ||
      p.product_name.toLowerCase().includes(q) ||
      p.sku_code.toLowerCase().includes(q) ||
      p.game_name.toLowerCase().includes(q);
    return matchGame && matchQ;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted)">Tidak ada produk yang cocok.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .slice(0, 300)
    .map(
      (p) => `
      <tr>
        <td><strong>${escapeHtml(p.game_name)}</strong></td>
        <td>${escapeHtml(p.product_name)}<br><small style="color:var(--text-muted)"><code>${escapeHtml(p.sku_code)}</code></small></td>
        <td><strong>${formatRp(p.price_regular)}</strong></td>
        <td style="color:#60a5fa;">${formatRp(p.price_tom)}</td>
        <td style="color:#fbbf24;">${formatRp(p.price_tomtom)}</td>
        <td style="color:#f472b6;font-weight:700;">${formatRp(p.price_tomtomtom)}</td>
        <td><span class="status-tag ${p.is_active ? 'sukses' : 'gagal'}">${p.is_active ? 'Tersedia' : 'Gangguan'}</span></td>
      </tr>`
    )
    .join('');
}

// --- Theme (Dark / Light) & Language (ID / EN) ---
const I18N = {
  id: {
    navHome: 'Beranda',
    navPriceList: 'Daftar Harga',
    navHistory: 'Riwayat Saya',
    btnAuth: 'Masuk ▾',
    ddLogin: '🔑 Masuk (Login)',
    ddRegister: '➕ Daftar Akun Baru',
    heroEyebrow: 'TOPUP INSTAN 24/7',
    heroTitle: 'Masuk untuk mulai top up!',
    heroSub: 'Top-up game cepat, aman, dan cek ID & nickname otomatis langsung dari server.',
    heroLoginBtn: 'Login Sekarang',
    sideBadge: 'LAYANAN KILAT 24/7',
    sideTitle: 'Top-Up Tanpa Ribet',
    feat1Title: 'Proses Instan 1–3 Detik',
    feat1Sub: 'Top-up otomatis masuk ke akun game',
    feat2Title: 'Cek Nickname Otomatis',
    feat2Sub: 'Validasi ID & Server sebelum bayar',
    feat3Title: 'Pembayaran Lengkap',
    feat3Sub: 'QRIS, E-Wallet, Transfer Bank & Saldo',
    searchPh: 'Cari game favoritmu...',
    catAll: 'Semua',
    catOther: 'Voucher & Lainnya',
    popularTitle: '🔥 Paling Banyak Dicari',
    backCatalog: '← Kembali ke Katalog Game',
    btnCheckId: 'Cek Nickname',
    btnPay: 'Lanjutkan Pembayaran',
    payModalTitle: 'Pilih Metode Pembayaran',
    priceListTitle: 'Daftar Harga Produk',
    footerQuick: 'AKSES CEPAT',
    footerFeat: 'FITUR',
    footerSupportTitle: 'DUKUNGAN PELANGGAN TOMSKY SHOP',
    footerSupportText: 'Butuh bantuan transaksi, refund, atau upgrade membership? Hubungi kami melalui kanal resmi:',
    footerContact: 'KONTAK BANTUAN',
    footerWhy: 'KEUNGGULAN KAMI',
    footerStatus: 'Layanan Aktif 24/7',
  },
  en: {
    navHome: 'Home',
    navPriceList: 'Price List',
    navHistory: 'My History',
    btnAuth: 'Sign In ▾',
    ddLogin: '🔑 Sign In',
    ddRegister: '➕ Create Account',
    heroEyebrow: '24/7 INSTANT TOPUP',
    heroTitle: 'Sign in to start topping up!',
    heroSub: 'Fast, secure game top-up with instant server-side ID & nickname verification.',
    heroLoginBtn: 'Sign In Now',
    sideBadge: '24/7 FAST SERVICE',
    sideTitle: 'Hassle-Free Top-Up',
    feat1Title: '1–3 Second Instant Process',
    feat1Sub: 'Automatic top-up delivered straight to your game account',
    feat2Title: 'Auto Nickname Check',
    feat2Sub: 'Validate User ID & Server before paying',
    feat3Title: 'Complete Payments',
    feat3Sub: 'QRIS, E-Wallets, Bank Transfer & Wallet Balance',
    searchPh: 'Search your favorite game...',
    catAll: 'All',
    catOther: 'Vouchers & More',
    popularTitle: '🔥 Most Popular Games',
    backCatalog: '← Back to Game Catalog',
    btnCheckId: 'Check Nickname',
    btnPay: 'Proceed to Payment',
    payModalTitle: 'Select Payment Method',
    priceListTitle: 'Product Price List',
    footerQuick: 'QUICK ACCESS',
    footerFeat: 'FEATURES',
    footerSupportTitle: 'TOMSKY SHOP CUSTOMER SUPPORT',
    footerSupportText: 'Need help with a transaction, refund, or membership upgrade? Contact us via our official channels:',
    footerContact: 'SUPPORT CONTACT',
    footerWhy: 'WHY CHOOSE US',
    footerStatus: 'Service Active 24/7',
  },
};

function applyTheme(theme) {
  const clean = theme === 'light' ? 'light' : 'dark';
  document.body.classList.toggle('light-theme', clean === 'light');
  try {
    localStorage.setItem('tomsky_theme', clean);
  } catch {}
  const btn = $('#btn-theme-toggle');
  if (btn) {
    btn.textContent = clean === 'light' ? '☀️' : '🌙';
    btn.title = clean === 'light' ? 'Ganti ke Mode Gelap' : 'Ganti ke Mode Terang';
  }
}

function applyLanguage(lang) {
  const clean = lang === 'en' ? 'en' : 'id';
  const t = I18N[clean];
  document.documentElement.lang = clean;
  try {
    localStorage.setItem('tomsky_lang', clean);
  } catch {}

  const btnLang = $('#btn-lang-toggle');
  if (btnLang) btnLang.textContent = clean === 'en' ? '🇺🇸 EN' : '🇮🇩 ID';

  const navBuyer = $('.nav-tab[data-view="buyer"]');
  if (navBuyer) navBuyer.textContent = t.navHome;
  const navPl = $('#nav-pricelist');
  if (navPl) navPl.textContent = t.navPriceList;
  const navHist = $('#nav-my-history');
  if (navHist) navHist.textContent = t.navHistory;

  const btnAuth = $('#btn-auth-menu');
  if (btnAuth) btnAuth.textContent = t.btnAuth;
  const ddLogin = $('#dd-auth-login');
  if (ddLogin) ddLogin.textContent = t.ddLogin;
  const ddReg = $('#dd-auth-register');
  if (ddReg) ddReg.textContent = t.ddRegister;

  const searchInp = $('#buyer-search-input');
  if (searchInp) searchInp.placeholder = t.searchPh;
  const heroEyebrow = $('.hero-eyebrow');
  if (heroEyebrow) heroEyebrow.textContent = t.heroEyebrow;
  const heroHead = $('#hero-headline');
  if (heroHead && (!state.buyer || clean === 'en')) heroHead.textContent = t.heroTitle;
  const heroSub = $('.hero-copy p');
  if (heroSub) heroSub.textContent = t.heroSub;
  const heroBtn = $('#btn-hero-login');
  if (heroBtn) heroBtn.textContent = t.heroLoginBtn;

  const sideBadge = $('.hero-side-badge');
  if (sideBadge) sideBadge.textContent = t.sideBadge;
  const sideTitle = $('.hero-side-head h3');
  if (sideTitle) sideTitle.textContent = t.sideTitle;
  const featItems = $$('.hero-feature-list li');
  if (featItems[0]) {
    featItems[0].querySelector('strong').textContent = t.feat1Title;
    featItems[0].querySelector('small').textContent = t.feat1Sub;
  }
  if (featItems[1]) {
    featItems[1].querySelector('strong').textContent = t.feat2Title;
    featItems[1].querySelector('small').textContent = t.feat2Sub;
  }
  if (featItems[2]) {
    featItems[2].querySelector('strong').textContent = t.feat3Title;
    featItems[2].querySelector('small').textContent = t.feat3Sub;
  }

  const catAll = $('.cat-pill[data-cat="ALL"], .cat-pill[data-cat="all"]');
  if (catAll) catAll.textContent = t.catAll;
  const catOther = $('.cat-pill[data-cat="Voucher & Lainnya"]');
  if (catOther) catOther.textContent = t.catOther;

  const popTitle = $('.section-heading h3, .section-head h3');
  if (popTitle) popTitle.textContent = t.popularTitle;
  const fsEnds = $('#flash-ends-in-label');
  if (fsEnds) fsEnds.textContent = clean === 'en' ? 'Ends in' : 'Berakhir dalam';
  const backBtn = $('#btn-back-catalog');
  if (backBtn) backBtn.textContent = t.backCatalog;
  const checkBtn = $('#btn-check-game-id');
  if (checkBtn && !state.isCheckingGameId) checkBtn.textContent = t.btnCheckId;
  const payBtn = $('#btn-submit-order');
  if (payBtn) payBtn.textContent = t.btnPay;
  const payTitle = $('#payment-modal .modal-header h3');
  if (payTitle) payTitle.textContent = t.payModalTitle;
  const plTitle = $('#view-pricelist .panel-header h2');
  if (plTitle) plTitle.textContent = t.priceListTitle;

  const footerHeadings = $$('.site-footer .footer-heading');
  if (footerHeadings[0]) footerHeadings[0].textContent = t.footerQuick;
  if (footerHeadings[1]) footerHeadings[1].textContent = t.footerFeat;
  if (footerHeadings[2]) footerHeadings[2].textContent = t.footerSupportTitle;
  if (footerHeadings[3]) footerHeadings[3].textContent = t.footerContact;
  if (footerHeadings[4]) footerHeadings[4].textContent = t.footerWhy;
  const supText = $('.footer-support-text');
  if (supText) supText.textContent = t.footerSupportText;

  const footerTopCols = $$('.footer-top-col .footer-nav-list');
  if (footerTopCols[0]) {
    const links0 = footerTopCols[0].querySelectorAll('a');
    const labels0 = clean === 'en'
      ? ['Home', 'Price List & Services', 'Check Transaction & History', 'Redeem Gift Card', 'Upgrade Membership']
      : ['Beranda', 'Daftar Harga & Layanan', 'Cek Transaksi & Riwayat', 'Klaim Gift Card', 'Upgrade Membership'];
    links0.forEach((a, i) => { if (labels0[i]) a.textContent = labels0[i]; });
  }
  if (footerTopCols[1]) {
    const links1 = footerTopCols[1].querySelectorAll('a');
    const labels1 = clean === 'en'
      ? ['Service List', 'Sign In / Register', 'Terms & Conditions', 'Refund Policy', 'FAQ', 'Contact Us', 'Tomsky Wallet']
      : ['Daftar Layanan', 'Login / Daftar', 'Syarat & Ketentuan', 'Kebijakan Refund', 'FAQ', 'Kontak Kami', 'Tomsky Wallet'];
    links1.forEach((a, i) => { if (labels1[i]) a.textContent = labels1[i]; });
  }

  const fTag = $('.footer-tagline');
  if (fTag) {
    fTag.textContent = clean === 'en'
      ? 'Affordable, Lightning-Fast & Trusted Online Top-Up'
      : 'Topup Online Murah, Sistem Kilat, Yang Terpercaya';
  }
  const fDesc = $('.footer-desc');
  if (fDesc) {
    fDesc.textContent = clean === 'en'
      ? 'Trusted game top-up platform with the best prices, fast processing, and 24/7 service for gamers.'
      : 'Platform top-up game terpercaya dengan harga terbaik, proses cepat, dan layanan 24/7 untuk para gamer Indonesia.';
  }
  const fStatus = $('.footer-status-pill');
  if (fStatus) {
    fStatus.innerHTML = `<span class="footer-dot"></span> ${t.footerStatus}`;
  }

  const whyItems = $$('.footer-feature-list li');
  const whyData = clean === 'en'
    ? [
        ['Instant Process', 'Top-up delivered straight to your game account'],
        ['100% Safe & Trusted', 'Encrypted and verified transactions'],
        ['Affordable Prices', 'Competitive pricing with special discounts'],
        ['Multi-Platform', 'Available for all popular games'],
        ['24/7 Customer Support', 'Ready to help whenever you need us'],
      ]
    : [
        ['Proses Instan', 'Top-up langsung masuk ke akun game kamu'],
        ['100% Aman & Terpercaya', 'Transaksi terenkripsi dan terverifikasi'],
        ['Harga Terjangkau', 'Harga kompetitif dengan diskon spesial'],
        ['Multi Platform', 'Tersedia untuk berbagai game populer'],
        ['CS 24 Jam / 7 Hari', 'Siap membantu kapan pun kamu butuh'],
      ];
  whyItems.forEach((li, i) => {
    if (!whyData[i]) return;
    const st = li.querySelector('strong');
    const sm = li.querySelector('small');
    if (st) st.textContent = whyData[i][0];
    if (sm) sm.textContent = whyData[i][1];
  });

  const bottomLinks = $$('.footer-bottom .footer-links a');
  if (bottomLinks[0]) bottomLinks[0].textContent = clean === 'en' ? 'Home' : 'Beranda';
  if (bottomLinks[1]) bottomLinks[1].textContent = clean === 'en' ? 'Profile & History' : 'Profil & Riwayat';

  if (Array.isArray(state.games) && state.games.length > 0) {
    renderGamesGrid();
  }
}

// --- Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
  // Populate full-screen crystalline SVG snowfall
  const particleHost = $('#ambient-particles');
  if (particleHost && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const flakeSvgs = [
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M3.34 7l17.32 10M20.66 7L3.34 17"/><path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5M4.5 10.6L7.7 9.5 6.6 6.3M19.5 13.4L16.3 14.5l1.1 3.2M6.6 17.7L7.7 14.5 4.5 13.4M17.4 6.3L16.3 9.5l3.2 1.1"/><path d="M12 9.2l2.4 1.4v2.8L12 14.8l-2.4-1.4v-2.8z"/></svg>`,
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2"/><path d="M12 1.5v8.3M12 14.2v8.3M2.9 6.75l7.2 4.15M13.9 13.1l7.2 4.15M21.1 6.75l-7.2 4.15M10.1 13.1l-7.2 4.15M10 3.8L12 6l2-2.2M10 20.2L12 18l2 2.2M3.9 9.6L6.8 9 6.3 6M20.1 14.4L17.2 15l.5 3M6.3 18l.5-3-2.9-.6M17.7 6l-.5 3 2.9.6"/></svg>`,
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M3.34 7l17.32 10M20.66 7L3.34 17"/><path d="M10.2 4.2L12 6l1.8-1.8M10.2 7.2L12 9l1.8-1.8M10.2 19.8L12 18l1.8 1.8M10.2 16.8L12 15l1.8 1.8M4.3 9.8L6.8 9l-.6-2.5M6.9 11.3L9.4 10.5l-.6-2.5M19.7 14.2L17.2 15l.6 2.5M17.1 12.7L14.6 13.5l.6 2.5M6.2 17.5L6.8 15l-2.5-.8M8.8 16L9.4 13.5l-2.5-.8M17.8 6.5L17.2 9l2.5.8M15.2 8l-.6 2.5 2.5.8"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>`,
    ];
    const isMobileViewport = window.innerWidth <= 600;
    const totalFlakes = isMobileViewport ? 20 : 36;
    const flakes = [];
    for (let i = 0; i < totalFlakes; i += 1) {
      const left = ((i * 29 + (i % 5) * 7) % 97) + 1.5;
      let size;
      let opacity;
      let depthClass;
      let dur;
      if (i % 4 === 0) {
        depthClass = 'depth-near';
        size = 22 + (i % 5) * 2;
        opacity = (0.85 + (i % 3) * 0.05).toFixed(2);
        dur = (9 + (i % 4) * 1.4).toFixed(1);
      } else if (i % 3 === 0) {
        depthClass = 'depth-far';
        size = 10 + (i % 3) * 2;
        opacity = (0.42 + (i % 4) * 0.04).toFixed(2);
        dur = (14.5 + (i % 5) * 1.1).toFixed(1);
      } else {
        depthClass = 'depth-mid';
        size = 15 + (i % 4) * 2;
        opacity = (0.65 + (i % 4) * 0.04).toFixed(2);
        dur = (11.5 + (i % 5) * 1.3).toFixed(1);
      }
      const delay = (-((i * 1.45) % Number(dur))).toFixed(2);
      const sway = 18 + ((i * 11) % 29);
      const swayDur = (3.5 + (i % 4) * 0.9).toFixed(1);
      const swayDelay = (-((i * 0.7) % 3.5)).toFixed(2);
      const spinDur = (6 + (i % 5) * 1.8).toFixed(1);
      const spinDir = i % 2 === 0 ? 'normal' : 'reverse';
      const svgMarkup = flakeSvgs[i % flakeSvgs.length];
      flakes.push(
        `<div class="snowflake-fall" style="left:${left}%;animation-duration:${dur}s;animation-delay:${delay}s;">` +
          `<div class="snowflake-sway" style="animation-duration:${swayDur}s;animation-delay:${swayDelay}s;--sway:${sway}px;">` +
            `<span class="snowflake-spin snowflake-glyph ${depthClass}" style="width:${size}px;height:${size}px;opacity:${opacity};animation-duration:${spinDur}s;animation-direction:${spinDir};">${svgMarkup}</span>` +
          `</div>` +
        `</div>`
      );
    }
    particleHost.innerHTML = flakes.join('');
  }

  // Ctrl+K / Cmd+K quick focus to game search
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      e.preventDefault();
      navigateRoute('/');
      const searchEl = $('#buyer-search-input');
      if (searchEl) {
        searchEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        searchEl.focus();
      }
    }
  });
  // Deteksi Inspect Element / F12 / Eksploitasi (hanya untuk non-Admin)
  let lastSecAlertAt = 0;
  let lastSecReportAt = 0;
  window.showSecurityWarningModal = (customMsg = '', source = 'exploit') => {
    if (state.adminUnlocked) return;
    const now = Date.now();
    if (now - lastSecAlertAt < 4000) return;
    lastSecAlertAt = now;
    const modal = $('#security-alert-modal');
    const msgEl = $('#sec-modal-msg');
    if (msgEl && customMsg) {
      msgEl.innerHTML = `<strong>${escapeHtml(customMsg)}</strong>`;
    } else if (msgEl) {
      msgEl.innerHTML = '<strong>ID Game, Server, dan aktivitas akun Anda telah dipantau oleh sistem.</strong>';
    }
    if (modal) modal.hidden = false;
    if (state.buyerToken && now - lastSecReportAt > 60000) {
      lastSecReportAt = now;
      fetch('/api/security/report-suspicion', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${state.buyerToken}`,
        },
        body: JSON.stringify({ source }),
      }).catch(() => {});
    }
  };
  const closeSecModal = () => {
    if ($('#security-alert-modal')) $('#security-alert-modal').hidden = true;
  };
  $('#btn-close-sec-modal')?.addEventListener('click', closeSecModal);
  $('#btn-ok-sec-modal')?.addEventListener('click', closeSecModal);
  document.addEventListener('keydown', (e) => {
    if (state.adminUnlocked) return;
    const k = String(e.key || '').toUpperCase();
    const isF12 = e.key === 'F12' || e.keyCode === 123;
    const isDevCombo =
      (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].includes(k)) ||
      (e.metaKey && e.altKey && ['I', 'J', 'C'].includes(k)) ||
      (e.ctrlKey && k === 'U');
    if (isF12 || isDevCombo) {
      e.preventDefault();
      window.showSecurityWarningModal(
        'Aktivitas Inspect Element / DevTools terdeteksi! ID, Server & akun Anda telah dipantau sistem.',
        'devtools_shortcut'
      );
    }
  });

  applyTheme(localStorage.getItem('tomsky_theme') || 'dark');
  applyLanguage(localStorage.getItem('tomsky_lang') || 'id');

  $('#btn-theme-toggle')?.addEventListener('click', () => {
    const next = document.body.classList.contains('light-theme') ? 'dark' : 'light';
    applyTheme(next);
  });
  $('#btn-lang-toggle')?.addEventListener('click', () => {
    const cur = localStorage.getItem('tomsky_lang') === 'en' ? 'en' : 'id';
    applyLanguage(cur === 'id' ? 'en' : 'id');
  });

  hydrateInitialSessionFast();
  loadConfigAndStore();

  $('#webhook-endpoint-url').textContent = `${window.location.origin}/webhook/digiflazz`;

  const NAV_ROUTE_MAP = {
    buyer: '/',
    pricelist: '/daftar-harga',
    buyerpanel: '/profile/riwayat-transaksi',
    tracker: '/tracker',
    admin: '/admin',
  };
  $$('.nav-tab').forEach((btn) =>
    btn.addEventListener('click', () => {
      const view = btn.dataset.view;
      if (view === 'buyer') {
        if ($('#buyer-catalog-view')) $('#buyer-catalog-view').hidden = false;
        if ($('#buyer-order-view')) $('#buyer-order-view').hidden = true;
      }
      navigateRoute(NAV_ROUTE_MAP[view] || '/');
    })
  );

  $('#brand-home').addEventListener('click', () => {
    if ($('#buyer-catalog-view')) $('#buyer-catalog-view').hidden = false;
    if ($('#buyer-order-view')) $('#buyer-order-view').hidden = true;
    navigateRoute('/');
  });

  $('#btn-buyer-goto-admin').addEventListener('click', () => navigateRoute('/admin'));
  const btnAuthMenu = $('#btn-auth-menu');
  const authDropdown = $('#auth-dropdown');
  if (btnAuthMenu && authDropdown) {
    btnAuthMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      authDropdown.hidden = !authDropdown.hidden;
    });
    document.addEventListener('click', () => {
      authDropdown.hidden = true;
    });
  }

  const ddAuthLogin = $('#dd-auth-login');
  if (ddAuthLogin) {
    ddAuthLogin.addEventListener('click', () => {
      if (authDropdown) authDropdown.hidden = true;
      navigateRoute('/login');
      $('#buyer-login-username')?.focus();
    });
  }
  const ddAuthReg = $('#dd-auth-register');
  if (ddAuthReg) {
    ddAuthReg.addEventListener('click', () => {
      if (authDropdown) authDropdown.hidden = true;
      navigateRoute('/register');
      $('#buyer-reg-name')?.focus();
    });
  }
  $('#link-goto-register')?.addEventListener('click', (e) => {
    e.preventDefault();
    navigateRoute('/register');
  });
  $('#link-goto-login')?.addEventListener('click', (e) => {
    e.preventDefault();
    navigateRoute('/login');
  });
  const btnUserMenu = $('#btn-user-menu');
  const userDropdown = $('#user-dropdown');
  if (btnUserMenu && userDropdown) {
    btnUserMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      userDropdown.hidden = !userDropdown.hidden;
    });
    document.addEventListener('click', () => {
      userDropdown.hidden = true;
    });
  }
  const walletPill = $('#buyer-wallet-pill');
  if (walletPill) {
    walletPill.addEventListener('click', () => {
      navigateRoute('/profile');
      setTimeout(() => {
        const depEl = $('#bp-deposit-amount');
        if (depEl) {
          depEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          depEl.focus();
        }
      }, 150);
    });
  }

  const ddProfile = $('#dd-btn-profile');
  if (ddProfile) {
    ddProfile.addEventListener('click', () => {
      if (userDropdown) userDropdown.hidden = true;
      navigateRoute('/profile');
    });
  }
  const ddAdmin = $('#dd-btn-admin');
  if (ddAdmin) {
    ddAdmin.addEventListener('click', () => {
      if (userDropdown) userDropdown.hidden = true;
      navigateRoute('/admin');
    });
  }
  const performLogout = () => {
    if (userDropdown) userDropdown.hidden = true;
    state.buyer = null;
    state.adminUnlocked = false;
    state.adminProducts = [];
    state.transactions = [];
    saveBuyerSession('');
    saveAdminSession('');
    if ($('#admin-lock-screen')) $('#admin-lock-screen').hidden = false;
    if ($('#admin-dashboard-content')) $('#admin-dashboard-content').hidden = true;
    if ($('#buyer-catalog-view')) $('#buyer-catalog-view').hidden = false;
    if ($('#buyer-order-view')) $('#buyer-order-view').hidden = true;
    updateBuyerUI();
    navigateRoute('/');
    showToast('Berhasil logout.');
    loadConfigAndStore();
  };

  const ddLogout = $('#dd-btn-logout');
  if (ddLogout) {
    ddLogout.addEventListener('click', performLogout);
  }
  const btnHeroLogin = $('#btn-hero-login');
  if (btnHeroLogin) btnHeroLogin.addEventListener('click', () => navigateRoute('/login'));
  $('#btn-empty-goto-admin').addEventListener('click', () => navigateRoute('/admin'));

  const setReorderUI = (active) => {
    state.reorderMode = Boolean(active);
    if ($('#btn-toggle-reorder-mode')) $('#btn-toggle-reorder-mode').hidden = state.reorderMode;
    if ($('#reorder-hint')) $('#reorder-hint').hidden = !state.reorderMode;
    if ($('#btn-save-game-order')) $('#btn-save-game-order').hidden = !state.reorderMode;
    if ($('#btn-cancel-reorder-mode')) $('#btn-cancel-reorder-mode').hidden = !state.reorderMode;
    renderGamesGrid();
  };
  $('#btn-toggle-reorder-mode')?.addEventListener('click', () => {
    state.gamesBackupOrder = state.games.map((g) => g.id);
    setReorderUI(true);
  });
  $('#btn-cancel-reorder-mode')?.addEventListener('click', () => {
    if (Array.isArray(state.gamesBackupOrder)) {
      const rank = new Map(state.gamesBackupOrder.map((id, i) => [id, i]));
      state.games.sort((a, b) => (rank.get(a.id) ?? 99999) - (rank.get(b.id) ?? 99999));
    }
    setReorderUI(false);
  });
  $('#btn-save-game-order')?.addEventListener('click', async () => {
    const gameOrder = state.games.map((g) => g.id);
    const btn = $('#btn-save-game-order');
    if (btn) btn.disabled = true;
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({ gameOrder }),
    });
    if (btn) btn.disabled = false;
    if (res.data?.ok) {
      showToast('Urutan kartu game berhasil disimpan!');
      setReorderUI(false);
      await loadConfigAndStore();
    } else {
      showToast(res.data?.error || 'Gagal menyimpan urutan', 'err');
    }
  });

  $('#btn-show-more-games')?.addEventListener('click', () => {
    state.showAllGames = !state.showAllGames;
    renderGamesGrid();
  });

  $('#buyer-search-input').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderGamesGrid();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      e.preventDefault();
      const searchEl = $('#buyer-search-input');
      if (searchEl) {
        navigateRoute('/');
        setTimeout(() => {
          searchEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          searchEl.focus();
        }, 60);
      }
    }
  });

  $$('.cat-pill').forEach((pill) =>
    pill.addEventListener('click', () => {
      $$('.cat-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      state.activeCategory = pill.dataset.cat;
      state.showAllGames = false;
      renderGamesGrid();
    })
  );

  $('#btn-back-catalog').addEventListener('click', () => {
    navigateRoute('/');
  });

  $('#order-user-id').addEventListener('input', updateCheckoutSummary);
  $('#order-zone-id').addEventListener('input', updateCheckoutSummary);
  if ($('#order-login-password')) {
    $('#order-login-password').addEventListener('input', updateCheckoutSummary);
  }
  if ($('#order-extra-input')) {
    $('#order-extra-input').addEventListener('input', updateCheckoutSummary);
  }
  initSnowInputs();
  $('#order-zone-select').addEventListener('change', updateCheckoutSummary);
  $('#order-dropdown1-select')?.addEventListener('change', updateCheckoutSummary);
  $('#order-dropdown2-select')?.addEventListener('change', updateCheckoutSummary);

  document.addEventListener('click', (e) => {
    const openBtn = e.target.closest?.('[data-dd-open]');
    if (openBtn) {
      openDdPicker(Number(openBtn.dataset.ddOpen));
    }
  });
  $('#btn-close-dd-picker')?.addEventListener('click', closeDdPicker);
  $('#dd-picker-modal')?.addEventListener('click', (e) => {
    if (e.target === $('#dd-picker-modal')) closeDdPicker();
  });
  $('#dd-picker-search')?.addEventListener('input', (e) => {
    renderDdPickerList(e.target.value);
  });
  $('#dd-picker-list')?.addEventListener('click', (e) => {
    const item = e.target.closest?.('.dd-picker-item');
    if (!item || !activeDdPickerSlot) return;
    const val = item.dataset.ddVal || '';
    const slot = activeDdPickerSlot;
    const sel = $(`#order-dropdown${slot}-select`);
    const txt = $(`#order-dropdown${slot}-text`);
    if (sel) sel.value = val;
    if (txt) txt.textContent = val || '-';
    closeDdPicker();
    updateCheckoutSummary();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#dd-picker-modal')?.hidden) {
      closeDdPicker();
    }
    if (e.key === 'Escape' && !$('#admin-popular-modal')?.hidden) {
      $('#admin-popular-modal').hidden = true;
    }
  });

  const renderPopularAdminModalList = () => {
    const active = (state.games || []).filter((g) => !g.disabled);
    const draft = Array.isArray(state.draftPopularIds) ? state.draftPopularIds : [];
    const listEl = $('#adm-pop-list');
    const selEl = $('#adm-pop-add-select');
    if (selEl) {
      const remaining = active.filter((g) => !draft.includes(g.id));
      selEl.innerHTML = remaining.length
        ? remaining.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.shortName || g.name)}</option>`).join('')
        : '<option value="">Semua game sudah ditambahkan</option>';
    }
    if (!listEl) return;
    if (draft.length === 0) {
      listEl.innerHTML = '<div class="empty-state" style="padding:14px;">Belum ada game dipilih. Tambah dari dropdown di atas.</div>';
      return;
    }
    listEl.innerHTML = draft
      .map((id, idx) => {
        const g = active.find((x) => x.id === id) || (state.games || []).find((x) => x.id === id);
        const label = g ? g.shortName || g.name : id;
        return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;border:1px solid var(--border);background:rgba(15,23,42,0.55);">
            <span style="font-size:0.86rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx + 1}. ${escapeHtml(label)}</span>
            <div style="display:flex;gap:4px;flex-shrink:0;">
              <button type="button" class="btn btn-secondary btn-xs adm-pop-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="btn btn-secondary btn-xs adm-pop-down" data-idx="${idx}" ${idx === draft.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="btn btn-ghost btn-xs adm-pop-del" data-idx="${idx}" style="color:#f87171;">✕</button>
            </div>
          </div>
        `;
      })
      .join('');
  };

  $('#btn-edit-popular-games')?.addEventListener('click', () => {
    const active = (state.games || []).filter((g) => !g.disabled);
    state.draftPopularIds = getEffectivePopularGames(active).map((g) => g.id);
    renderPopularAdminModalList();
    if ($('#admin-popular-modal')) $('#admin-popular-modal').hidden = false;
  });
  const closePopModal = () => {
    if ($('#admin-popular-modal')) $('#admin-popular-modal').hidden = true;
  };
  $('#btn-close-popular-modal')?.addEventListener('click', closePopModal);
  $('#btn-cancel-popular-modal')?.addEventListener('click', closePopModal);
  $('#admin-popular-modal')?.addEventListener('click', (e) => {
    if (e.target === $('#admin-popular-modal')) closePopModal();
  });
  $('#btn-adm-pop-add')?.addEventListener('click', () => {
    const val = ($('#adm-pop-add-select')?.value || '').trim();
    if (!val) return;
    const draft = Array.isArray(state.draftPopularIds) ? state.draftPopularIds : [];
    if (draft.length >= 12) {
      showToast('Maksimal 12 game populer.', 'err');
      return;
    }
    if (!draft.includes(val)) {
      draft.push(val);
      state.draftPopularIds = draft;
      renderPopularAdminModalList();
    }
  });
  $('#adm-pop-list')?.addEventListener('click', (e) => {
    const up = e.target.closest?.('.adm-pop-up');
    const down = e.target.closest?.('.adm-pop-down');
    const del = e.target.closest?.('.adm-pop-del');
    const draft = Array.isArray(state.draftPopularIds) ? [...state.draftPopularIds] : [];
    if (up) {
      const i = Number(up.dataset.idx);
      if (i > 0) [draft[i - 1], draft[i]] = [draft[i], draft[i - 1]];
    } else if (down) {
      const i = Number(down.dataset.idx);
      if (i < draft.length - 1) [draft[i + 1], draft[i]] = [draft[i], draft[i + 1]];
    } else if (del) {
      const i = Number(del.dataset.idx);
      draft.splice(i, 1);
    } else {
      return;
    }
    state.draftPopularIds = draft;
    renderPopularAdminModalList();
  });
  $('#btn-save-popular-games')?.addEventListener('click', async () => {
    const popularGameIds = Array.isArray(state.draftPopularIds) ? state.draftPopularIds : [];
    const btn = $('#btn-save-popular-games');
    if (btn) btn.disabled = true;
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({ popularGameIds }),
    });
    if (btn) btn.disabled = false;
    if (res.data?.ok) {
      if (!state.config) state.config = {};
      state.config.popularGameIds = popularGameIds;
      closePopModal();
      renderPopularGamesStrip();
      showToast('Daftar Game Populer berhasil disimpan!');
    } else {
      showToast(res.data?.error || 'Gagal menyimpan Game Populer', 'err');
    }
  });

  const ptGameFilter = $('#pt-game-filter');
  if (ptGameFilter) ptGameFilter.addEventListener('change', renderPublicPriceTable);
  const ptSearchInput = $('#pt-search-input');
  if (ptSearchInput) ptSearchInput.addEventListener('input', renderPublicPriceTable);

  const addCustomGameForm = $('#add-custom-game-form');
  const addProdModal = $('#admin-add-prod-modal');
  const closeAddModal = () => {
    if (addProdModal) addProdModal.hidden = true;
  };
  window.openAdminAddModal = (mtab = 'product') => {
    if (addProdModal) addProdModal.hidden = false;
    $$('.admin-mtab').forEach((t) => t.classList.toggle('active', t.dataset.mtab === mtab));
    $$('.admin-mtab-panel').forEach((p) => p.classList.toggle('active', p.id === `admin-mtab-${mtab}`));
    const titleEl = $('#admin-add-modal-title');
    if (titleEl) {
      titleEl.textContent = mtab === 'game' ? 'Tambah / Edit Kategori Game' : 'Tambah Produk Manual';
    }
  };
  $('#btn-toggle-add-prod-drawer')?.addEventListener('click', () => {
    openAdminAddModal('product');
  });
  $('#btn-open-add-category-modal')?.addEventListener('click', () => {
    resetCustomGameForm();
    openAdminAddModal('game');
  });
  $('#btn-close-add-prod-modal')?.addEventListener('click', closeAddModal);
  $$('.btn-cancel-add-modal').forEach((b) => b.addEventListener('click', closeAddModal));
  addProdModal?.addEventListener('click', (e) => {
    if (e.target === addProdModal) closeAddModal();
  });
  $$('.admin-mtab').forEach((tab) => {
    tab.addEventListener('click', () => {
      openAdminAddModal(tab.dataset.mtab);
    });
  });
  $('#admin-prod-game-filter')?.addEventListener('change', renderAdminProductsTable);
  $('#manual-prod-filter')?.addEventListener('input', renderAdminManualCatalogTab);
  $('#manual-prod-game-filter')?.addEventListener('change', renderAdminManualCatalogTab);
  $('#cg-input-count')?.addEventListener('change', (e) => {
    const cnt = Number(e.target.value || 2);
    const sw = $('#cg-server-wrap');
    const ew = $('#cg-extra-wrap');
    if (sw) sw.hidden = cnt < 2;
    if (ew) ew.hidden = cnt < 3;
    if (cnt < 2 && $('#cg-server-label')) $('#cg-server-label').value = '';
    if (cnt < 3 && $('#cg-extra-label')) $('#cg-extra-label').value = '';
  });
  $('#cg-id-preset')?.addEventListener('change', (e) => {
    const v = e.target.value;
    if (v !== 'Custom' && $('#cg-id-label')) {
      $('#cg-id-label').value = v;
    }
  });
  $('#cg-mode')?.addEventListener('change', (e) => {
    const mode = e.target.value;
    if (mode === 'via_login') {
      if ($('#cg-id-label')) $('#cg-id-label').value = 'Email / Akun Login';
      if ($('#cg-server-label')) $('#cg-server-label').value = '';
    } else if (mode === 'id_digiflazz') {
      if ($('#cg-id-label')) $('#cg-id-label').value = 'User ID';
      if ($('#cg-server-label')) $('#cg-server-label').value = 'Zone / Server ID';
    }
  });

  $('#btn-cancel-edit-cg')?.addEventListener('click', resetCustomGameForm);

  if (addCustomGameForm) {
    addCustomGameForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = ($('#cg-edit-id')?.value || '').trim();
      const rawMode = $('#cg-mode').value;
      const payload = {
        name: $('#cg-name').value.trim(),
        inputMode: rawMode === 'via_login' ? 'via_login' : 'id_server',
        publisher: $('#cg-publisher').value.trim() || 'Tomsky Shop',
        idLabel: $('#cg-id-label').value.trim(),
        serverLabel: $('#cg-server-label')?.value.trim() || '',
        extraLabel: $('#cg-extra-label')?.value.trim() || '',
        defaultCheckSku: $('#cg-check-sku')?.value.trim() || '',
        customerNoFormat: $('#cg-format')?.value || 'id_only',
        helperText: $('#cg-helper').value.trim(),
        thumbnail: $('#cg-thumb').value.trim(),
        dropdownLabel: $('#cg-dd1-label')?.value.trim() || '',
        dropdownOptions: $('#cg-dd1-options')?.value || '',
        dropdown2Label: $('#cg-dd2-label')?.value.trim() || '',
        dropdown2Options: $('#cg-dd2-options')?.value || '',
      };
      const res = await apiFetch(
        editId ? `/api/admin/games/${encodeURIComponent(editId)}` : '/api/admin/games',
        {
          method: editId ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        }
      );
      if (res.data?.ok) {
        showToast(editId ? 'Kategori game berhasil diperbarui!' : 'Kategori game ditambahkan!');
        resetCustomGameForm();
        await loadConfigAndStore();
        await loadAdminProducts();
        renderCustomGamesAdminList();
      } else {
        showToast(res.data?.error || 'Gagal menyimpan kategori game', 'err');
      }
    });
  }

  $('#fs-admin-game')?.addEventListener('change', (e) => {
    populateFlashSaleProductSelect(e.target.value);
  });
  $$('.btn-fs-duration').forEach((btn) => {
    btn.addEventListener('click', () => {
      const hrs = Number(btn.dataset.hours || 24);
      const target = new Date(Date.now() + hrs * 3600 * 1000);
      if ($('#fs-admin-ends-at')) {
        $('#fs-admin-ends-at').value = toLocalDatetimeInputValue(target.toISOString());
      }
    });
  });
  $('#btn-save-flashsale-meta')?.addEventListener('click', async () => {
    const cur = state.config?.flashSaleConfig || { enabled: false, endsAt: '', items: [] };
    const rawDt = $('#fs-admin-ends-at')?.value || '';
    const endsAt = rawDt ? new Date(rawDt).toISOString() : '';
    const nextFs = {
      ...cur,
      enabled: Boolean($('#fs-admin-enabled')?.checked),
      endsAt,
    };
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        flashSaleConfig: nextFs,
      }),
    });
    if (res.data?.ok) {
      if (state.config) state.config.flashSaleConfig = nextFs;
      renderAdminFlashSaleTab();
      renderFlashSaleSection();
      showToast('Status & durasi Flash Sale disimpan!');
      await loadConfigAndStore();
      renderAdminFlashSaleTab();
    } else {
      showToast(res.data?.error || 'Gagal menyimpan Flash Sale', 'err');
    }
  });
  $('#admin-add-flashsale-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const gameId = $('#fs-admin-game')?.value || '';
    const sku = $('#fs-admin-product')?.value || '';
    const flashPrice = Math.round(Number($('#fs-admin-price')?.value || 0));
    const stock = Math.max(1, Math.round(Number($('#fs-admin-stock')?.value || 25)));
    if (!sku || flashPrice < 100) {
      showToast('Pilih produk dan masukkan harga Flash Sale yang valid.', 'err');
      return;
    }
    const cur = state.config?.flashSaleConfig || { enabled: false, endsAt: '', items: [] };
    const items = [...(cur.items || []).filter((x) => x.sku !== sku), { sku, gameId, flashPrice, stock }];
    const rawDt = $('#fs-admin-ends-at')?.value || '';
    const endsAt = rawDt
      ? new Date(rawDt).toISOString()
      : cur.endsAt || new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const enabled = $('#fs-admin-enabled')?.checked || !cur.items?.length ? true : Boolean(cur.enabled);
    const nextFs = { enabled, endsAt, items };
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        flashSaleConfig: nextFs,
      }),
    });
    if (res.data?.ok) {
      if (state.config) state.config.flashSaleConfig = nextFs;
      renderAdminFlashSaleTab();
      renderFlashSaleSection();
      showToast('Produk ditambahkan ke Flash Sale!');
      if ($('#fs-admin-price')) $('#fs-admin-price').value = '';
      await loadConfigAndStore();
      renderAdminFlashSaleTab();
    } else {
      showToast(res.data?.error || 'Gagal menambahkan ke Flash Sale', 'err');
    }
  });
  $('#order-product-search').addEventListener('input', renderOrderProducts);

  const btnInvBack = $('#btn-inv-back');
  if (btnInvBack) {
    btnInvBack.addEventListener('click', () => navigateRoute('/'));
  }

  const btnOpenPay = $('#btn-open-pay-modal');
  if (btnOpenPay) btnOpenPay.addEventListener('click', openPaymentModal);

  const btnApplyPromo = $('#btn-apply-promo');
  if (btnApplyPromo) {
    btnApplyPromo.addEventListener('click', async () => {
      const p = state.selectedProduct;
      if (!p) {
        showToast('Pilih produk terlebih dahulu.', 'err');
        return;
      }
      const code = ($('#order-promo-code')?.value || '').trim().toUpperCase();
      if (!code) {
        state.appliedPromo = null;
        if ($('#promo-applied-hint')) $('#promo-applied-hint').style.display = 'none';
        updateCheckoutSummary();
        return;
      }
      const r = await apiFetch('/api/promo/validate', {
        method: 'POST',
        body: JSON.stringify({
          code,
          sku_code: p.buyer_sku_code,
          price: p.sell_price,
        }),
      });
      const hint = $('#promo-applied-hint');
      if (r.data?.ok) {
        state.appliedPromo = {
          code: r.data.code,
          sku: p.buyer_sku_code,
          discountAmount: r.data.discountAmount,
        };
        if (hint) {
          hint.style.display = 'block';
          hint.style.color = '#34d399';
          hint.textContent = `Kode ${r.data.code} diterapkan! Hemat ${formatRp(r.data.discountAmount)}.`;
        }
        showToast(`Kode promo ${r.data.code} aktif!`);
      } else {
        state.appliedPromo = null;
        if (hint) {
          hint.style.display = 'block';
          hint.style.color = '#f87171';
          hint.textContent = r.data?.error || 'Kode promo tidak valid.';
        }
        showToast(r.data?.error || 'Kode promo tidak valid', 'err');
      }
      updateCheckoutSummary();
    });
  }

  const promoAllChk = $('#promo-all-products');
  const promoChecklistEl = $('#promo-products-checklist');
  if (promoAllChk && promoChecklistEl) {
    promoAllChk.addEventListener('change', () => {
      promoChecklistEl.hidden = promoAllChk.checked;
      if (!promoAllChk.checked) renderPromoProductsChecklist();
    });
  }
  const promoSearchEl = $('#promo-prod-search');
  if (promoSearchEl) {
    promoSearchEl.addEventListener('input', () => {
      if (promoAllChk && promoAllChk.checked) {
        promoAllChk.checked = false;
        if (promoChecklistEl) promoChecklistEl.hidden = false;
      }
      renderPromoProductsChecklist();
    });
  }
  const btnGenPromo = $('#btn-gen-promo-code');
  if (btnGenPromo) {
    btnGenPromo.addEventListener('click', () => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = 'TOM-';
      for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
      if ($('#promo-code-input')) $('#promo-code-input').value = code;
    });
  }
  const createPromoForm = $('#admin-create-promo-form');
  if (createPromoForm) {
    createPromoForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const useAll = Boolean($('#promo-all-products')?.checked);
      const productSkus = useAll ? [] : Array.from(state.promoSelectedSkus || []);
      if (!useAll && productSkus.length === 0) {
        showToast('Ceklis minimal 1 produk atau pilih Semua Produk.', 'err');
        return;
      }
      const res = await apiFetch('/api/admin/promos', {
        method: 'POST',
        body: JSON.stringify({
          code: ($('#promo-code-input')?.value || '').trim().toUpperCase(),
          discountType: $('#promo-type')?.value || 'percent',
          discountValue: Number($('#promo-value')?.value || 0),
          maxUses: Number($('#promo-max-uses')?.value || 0),
          productSkus,
        }),
      });
      if (res.data?.ok) {
        showToast(`Kode promo ${res.data.promo.code} berhasil dibuat!`);
        createPromoForm.reset();
        state.promoSelectedSkus = new Set();
        if (promoAllChk) promoAllChk.checked = true;
        if (promoChecklistEl) promoChecklistEl.hidden = true;
        loadAdminPromos();
      } else {
        showToast(res.data?.error || 'Gagal membuat kode promo', 'err');
      }
    });
  }
  const btnClosePay = $('#btn-close-pay-modal');
  if (btnClosePay) {
    btnClosePay.addEventListener('click', () => {
      $('#payment-modal').hidden = true;
    });
  }

  const payToggleForm = $('#admin-payments-toggle-form');
  if (payToggleForm) {
    payToggleForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const disabledPayments = Array.from($$('.adm-pay-toggle'))
        .filter((chk) => !chk.checked)
        .map((chk) => chk.value.toUpperCase());
      const res = await apiFetch('/api/config', {
        method: 'POST',
        body: JSON.stringify({ disabledPayments }),
      });
      if (res.data?.ok) {
        showToast('Pengaturan metode pembayaran disimpan!');
        await loadConfigAndStore();
      } else {
        showToast(res.data?.error || 'Gagal menyimpan metode pembayaran', 'err');
      }
    });
  }
  const payModal = $('#payment-modal');
  if (payModal) {
    payModal.addEventListener('click', (e) => {
      if (e.target === payModal) payModal.hidden = true;
    });
  }

  // Buyer Panel listeners
  $('#buyer-login-form').addEventListener('submit', handleBuyerLogin);
  $('#buyer-register-form').addEventListener('submit', handleBuyerRegister);
  $('#buyer-deposit-form').addEventListener('submit', handleBuyerDeposit);
  $('#btn-bp-refresh').addEventListener('click', loadBuyerProfile);
  $('#btn-bp-logout').addEventListener('click', performLogout);
  $$('.preset-amt').forEach((btn) =>
    btn.addEventListener('click', () => {
      $('#bp-deposit-amount').value = btn.dataset.amt;
    })
  );
  $('#btn-refresh-buyers').addEventListener('click', loadAdminBuyers);

  // Buyer sidebar & jump tabs
  $$('.bp-nav-btn[data-bptab], .bp-jump-btn[data-bptab]').forEach((btn) =>
    btn.addEventListener('click', () => switchBuyerTab(btn.dataset.bptab))
  );

  // Buyer profile & password forms
  const bpProfileForm = $('#bp-profile-form');
  if (bpProfileForm) {
    bpProfileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await apiFetch('/api/buyer/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: $('#bp-edit-name').value.trim(),
          email: $('#bp-edit-email').value.trim(),
          whatsapp: $('#bp-edit-wa').value.trim(),
        }),
      });
      if (res.data?.ok) {
        showToast('Profil berhasil diperbarui!');
        loadBuyerProfile();
      } else {
        showToast(res.data?.error || 'Gagal update profil', 'err');
      }
    });
  }

  const bpPassForm = $('#bp-password-form');
  if (bpPassForm) {
    bpPassForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const oldPassword = $('#bp-old-pass').value;
      const newPassword = $('#bp-new-pass').value;
      const confirmPass = $('#bp-confirm-pass').value;
      if (newPassword !== confirmPass) {
        showToast('Konfirmasi password baru tidak cocok.', 'err');
        return;
      }
      const res = await apiFetch('/api/buyer/password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      if (res.data?.ok) {
        showToast('Password berhasil diubah!');
        bpPassForm.reset();
      } else {
        showToast(res.data?.error || 'Gagal mengubah password', 'err');
      }
    });
  }

  // Buyer Membership upgrade form
  const bpMbrForm = $('#bp-membership-form');
  if (bpMbrForm) {
    bpMbrForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.selectedUpgradeTier) return;
      const res = await apiFetch('/api/buyer/membership/upgrade', {
        method: 'POST',
        body: JSON.stringify({
          targetTier: state.selectedUpgradeTier,
          paymentMethod: $('#bp-mbr-pay-method').value,
        }),
      });
      if (res.data?.ok) {
        showToast(res.data.message);
        if (!res.data.activated && res.data.request) {
          showQrisTransferModal({
            title: 'Instruksi Transfer Upgrade Membership',
            refLabel: 'ID Upgrade',
            refId: res.data.request.id,
            baseAmount: res.data.request.amount,
            uniqueCode: res.data.uniqueCode || 0,
            totalTransfer: res.data.totalTransfer || res.data.request.amount,
            status: res.data.request.status,
            paymentMethod: res.data.request.paymentMethod,
            paymentAccount: res.data.paymentAccount || null,
            dynamicQris: res.data.dynamicQris || null,
            hasQrisAutoCheck: Boolean(res.data.hasQrisAutoCheck),
            checkEndpoint: `/api/buyer/membership/${encodeURIComponent(res.data.request.id)}/check-qris`,
            onPaid: async () => {
              showToast('Pembayaran QRIS lunas! Membership Anda sekarang aktif.');
              await loadBuyerProfile();
              await loadConfigAndStore();
            },
          });
        }
        await loadBuyerProfile();
        await loadConfigAndStore();
      } else {
        showToast(res.data?.error || 'Gagal mengajukan upgrade', 'err');
      }
    });
  }

  // Gift Card presets, buy, captcha & redeem
  $$('.gc-preset-card[data-gcamt]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if ($('#gc-buy-amount')) $('#gc-buy-amount').value = btn.dataset.gcamt;
    })
  );
  const btnGcRefreshCap = $('#btn-gc-refresh-captcha');
  if (btnGcRefreshCap) btnGcRefreshCap.addEventListener('click', loadGiftCardCaptcha);

  // Also add Turnstile helper if not yet defined
  if (typeof window.initTurnstileWidgets !== 'function') {
    window.initTurnstileWidgets = initTurnstileWidgets;
  }

  const gcBuyForm = $('#gc-buy-form');
  if (gcBuyForm) {
    gcBuyForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await apiFetch('/api/buyer/gift-cards', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number($('#gc-buy-amount').value || 0),
          paymentMethod: $('#gc-buy-method').value,
        }),
      });
      if (res.data?.ok) {
        showToast(res.data.message);
        if (!res.data.approved && res.data.giftCard) {
          showQrisTransferModal({
            title: 'Instruksi Transfer Gift Card',
            refLabel: 'ID Gift Card',
            refId: res.data.giftCard.id,
            baseAmount: res.data.giftCard.amount,
            uniqueCode: res.data.uniqueCode || 0,
            totalTransfer: res.data.totalTransfer || res.data.giftCard.amount,
            status: res.data.giftCard.status,
            paymentMethod: res.data.giftCard.paymentMethod,
            paymentAccount: res.data.paymentAccount || null,
            dynamicQris: res.data.dynamicQris || null,
            hasQrisAutoCheck: Boolean(res.data.hasQrisAutoCheck),
            checkEndpoint: `/api/buyer/gift-cards/${encodeURIComponent(res.data.giftCard.id)}/check-qris`,
            onPaid: async (data) => {
              showToast(
                data?.giftCard?.code
                  ? `Gift Card aktif! Kode: ${data.giftCard.code}`
                  : 'Pembayaran QRIS lunas! Kode Gift Card Anda sudah aktif.'
              );
              await loadBuyerProfile();
            },
          });
        }
        loadBuyerProfile();
      } else {
        showToast(res.data?.error || 'Gagal membeli Gift Card', 'err');
      }
    });
  }

  const gcRedeemForm = $('#gc-redeem-form');
  if (gcRedeemForm) {
    gcRedeemForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await apiFetch('/api/buyer/gift-cards/redeem', {
        method: 'POST',
        body: JSON.stringify({
          code: $('#gc-redeem-code').value.trim(),
          captchaToken: state.gcCaptchaToken || '',
          captchaAnswer: $('#gc-captcha-answer').value.trim(),
          turnstileToken: state.turnstileTokens?.redeem || '',
        }),
      });
      resetTurnstileWidget('redeem');
      if (res.data?.ok) {
        showToast(res.data.message);
        gcRedeemForm.reset();
        loadGiftCardCaptcha();
        loadBuyerProfile();
      } else {
        showToast(res.data?.error || 'Gagal klaim Gift Card', 'err');
        loadGiftCardCaptcha();
      }
    });
  }

  // Admin Membership Config & Instant Gift Card
  const admMbrCfgForm = $('#admin-membership-cfg-form');
  if (admMbrCfgForm) {
    admMbrCfgForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await apiFetch('/api/config', {
        method: 'POST',
        body: JSON.stringify({
          membershipConfig: {
            tom: {
              id: 'tom',
              name: 'Tier Tom',
              discountPercent: Number($('#adm-mbr-tom-disc').value || 1),
              price: Number($('#adm-mbr-tom-price').value || 50000),
            },
            tomtom: {
              id: 'tomtom',
              name: 'Tier TomTom',
              discountPercent: Number($('#adm-mbr-tomtom-disc').value || 2),
              price: Number($('#adm-mbr-tomtom-price').value || 100000),
            },
            tomtomtom: {
              id: 'tomtomtom',
              name: 'Tier TomTomTom',
              discountPercent: Number($('#adm-mbr-tomtomtom-disc').value || 3),
              price: Number($('#adm-mbr-tomtomtom-price').value || 300000),
            },
          },
        }),
      });
      if (res.data?.ok) {
        showToast('Pengaturan Membership disimpan!');
        loadConfigAndStore();
      } else {
        showToast(res.data?.error || 'Gagal menyimpan membership', 'err');
      }
    });
  }

  const admCreateGcForm = $('#admin-create-gc-form');
  if (admCreateGcForm) {
    admCreateGcForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await apiFetch('/api/admin/gift-cards/create', {
        method: 'POST',
        body: JSON.stringify({ amount: Number($('#adm-gc-amount').value || 0) }),
      });
      if (res.data?.ok) {
        showToast(`Kode Gift Card dibuat: ${res.data.giftCard.code}`);
        admCreateGcForm.reset();
        loadAdminBuyers();
      } else {
        showToast(res.data?.error || 'Gagal membuat Gift Card', 'err');
      }
    });
  }

  $('#check-id-form').addEventListener('submit', handleCheckGameId);
  $('#btn-submit-order').addEventListener('click', handleSubmitOrder);

  $('#btn-close-receipt').addEventListener('click', () => {
    stopWalletQrisPoll();
    $('#receipt-modal').hidden = true;
  });
  $('#btn-receipt-done').addEventListener('click', () => {
    stopWalletQrisPoll();
    $('#receipt-modal').hidden = true;
  });
  $('#btn-receipt-check-status').addEventListener('click', () => {
    if (state.activeReceiptRefId) checkTxStatus(state.activeReceiptRefId);
  });

  $('#tracker-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadTransactions($('#tracker-ref-input').value.trim());
  });

  // Admin listeners
  $('#admin-login-form').addEventListener('submit', handleAdminLogin);
  $('#btn-admin-sidebar-toggle')?.addEventListener('click', () => {
    $('#admin-sidebar')?.classList.toggle('open');
  });
  $('#btn-admin-sidebar-close')?.addEventListener('click', () => {
    $('#admin-sidebar')?.classList.remove('open');
  });
  $$('.subtab-btn').forEach((btn) =>
    btn.addEventListener('click', () => switchAdminTab(btn.dataset.admintab))
  );
  $('#btn-refresh-saldo').addEventListener('click', () => refreshSaldo(false));
  $('#btn-sync-pricelist').addEventListener('click', syncPricelist);
  $('#admin-prod-filter').addEventListener('input', renderAdminProductsTable);

  $('#admin-df-deposit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#btn-df-deposit');
    btn.disabled = true;
    btn.textContent = 'Menarik Tiket...';

    const res = await apiFetch('/api/admin/digiflazz-deposit', {
      method: 'POST',
      body: JSON.stringify({
        amount: Number($('#df-dep-amount').value || 0),
        bank: $('#df-dep-bank').value,
        owner_name: $('#df-dep-owner').value.trim(),
      }),
    });

    btn.disabled = false;
    btn.textContent = 'Tarik Tiket Deposit Digiflazz';

    if (!res.data?.ok) {
      showToast(res.data?.error || 'Gagal menarik tiket deposit', 'err');
      return;
    }

    const t = res.data.ticket;
    $('#admin-df-deposit-result').hidden = false;
    $('#df-dep-res-amount').textContent = `Transfer Tepat: ${formatRp(t.amount)}`;
    $('#df-dep-res-meta').textContent =
      `Bank: ${t.bank} (${t.payment_method}) | No. Rek / VA: ${t.account_no} | Berita Transfer (Notes): ${t.notes || '-'}`;
    $('#df-dep-res-raw').textContent = JSON.stringify(res.data.raw, null, 2);
    showToast('Tiket deposit Digiflazz berhasil dibuat!');
  });

  const newProdImgFile = $('#new-prod-img-file');
  if (newProdImgFile) {
    newProdImgFile.addEventListener('change', async () => {
      const f = newProdImgFile.files?.[0];
      if (!f) return;
      const dataUrl = await readAndCompressImage(f, 512);
      if ($('#new-prod-img')) $('#new-prod-img').value = dataUrl;
    });
  }

  const addManualForm = $('#add-manual-product-form');
  if (addManualForm) {
    addManualForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await apiFetch('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          game_id: $('#new-prod-game').value,
          sku_code: $('#new-prod-sku').value.trim(),
          name: $('#new-prod-name').value.trim(),
          base_price: Number($('#new-prod-base').value || 0),
          sell_price: Number($('#new-prod-sell').value || 0),
          image_url: $('#new-prod-img').value.trim(),
          dropdownConfig: {
            validationMode: $('#new-prod-validation-mode')?.value || 'inherit',
            checkSku: $('#new-prod-check-sku')?.value.trim() || '',
            groupName: $('#new-prod-group-name')?.value.trim() || '',
            label1: $('#new-prod-dd1-label')?.value.trim() || '',
            options1: $('#new-prod-dd1-options')?.value || '',
            label2: $('#new-prod-dd2-label')?.value.trim() || '',
            options2: $('#new-prod-dd2-options')?.value || '',
          },
        }),
      });
      if (res.data?.ok) {
        addManualForm.reset();
        showToast('Produk manual berhasil ditambahkan!');
        await loadAdminCachedPricelist();
        await loadConfigAndStore();
      } else {
        showToast(res.data?.error || 'Gagal menambah produk', 'err');
      }
    });
  }

  let lastAppliedTemplateDiamond = null;
  const applyTemplateToFields = (tplId, labelEl, optionsEl, diamondEl = null) => {
    const tpl = (state.dropdownTemplates || []).find((t) => t.id === tplId);
    if (!tpl) {
      showToast('Pilih template terlebih dahulu.', 'err');
      return;
    }
    if (labelEl) labelEl.value = tpl.label || `Pilih (${tpl.name})`;
    if (optionsEl) optionsEl.value = Array.isArray(tpl.options) ? tpl.options.join('\n') : '';
    if (diamondEl && Number(tpl.diamond || 0) > 0) {
      const curDm = Number(diamondEl.value || 0);
      if (!curDm || (lastAppliedTemplateDiamond && curDm === lastAppliedTemplateDiamond)) {
        diamondEl.value = String(tpl.diamond);
      }
      lastAppliedTemplateDiamond = Number(tpl.diamond);
    }
    showToast(`Template "${tpl.name}" diterapkan.`);
  };

  $('#btn-apply-new-prod-tpl-1')?.addEventListener('click', () => {
    applyTemplateToFields(
      $('#new-prod-dd-template')?.value,
      $('#new-prod-dd1-label'),
      $('#new-prod-dd1-options')
    );
  });
  $('#btn-apply-new-prod-tpl-2')?.addEventListener('click', () => {
    applyTemplateToFields(
      $('#new-prod-dd-template')?.value,
      $('#new-prod-dd2-label'),
      $('#new-prod-dd2-options')
    );
  });
  $('#btn-apply-pdd-tpl-1')?.addEventListener('click', () => {
    applyTemplateToFields(
      $('#pdd-template-select')?.value,
      $('#pdd-label1'),
      $('#pdd-options1'),
      $('#pdd-diamond')
    );
  });
  $('#btn-apply-pdd-tpl-2')?.addEventListener('click', () => {
    applyTemplateToFields(
      $('#pdd-template-select')?.value,
      $('#pdd-label2'),
      $('#pdd-options2')
    );
  });
  $('#btn-save-pdd-tpl')?.addEventListener('click', async () => {
    const name = ($('#pdd-new-tpl-name')?.value || '').trim();
    const label = ($('#pdd-label1')?.value || '').trim();
    const options = $('#pdd-options1')?.value || '';
    const diamond = Math.max(0, Math.round(Number($('#pdd-diamond')?.value || 0)));
    if (!name || !options.trim()) {
      showToast('Isi nama template dan opsi Dropdown 1 terlebih dahulu.', 'err');
      return;
    }
    const r = await apiFetch('/api/admin/dropdown-templates', {
      method: 'POST',
      body: JSON.stringify({ name, label, diamond, options }),
    });
    if (r.data?.ok) {
      if ($('#pdd-new-tpl-name')) $('#pdd-new-tpl-name').value = '';
      await loadAdminDropdownTemplates();
      if ($('#pdd-template-select') && r.data.template?.id) {
        $('#pdd-template-select').value = r.data.template.id;
      }
      showToast(`Template "${r.data.template?.name || name}" disimpan!`);
    } else {
      showToast(r.data?.error || 'Gagal menyimpan template', 'err');
    }
  });
  $('#btn-delete-pdd-tpl')?.addEventListener('click', async () => {
    const tplId = ($('#pdd-template-select')?.value || '').trim();
    if (!tplId) {
      showToast('Pilih template yang ingin dihapus.', 'err');
      return;
    }
    if (!confirm(`Hapus template "${tplId}"?`)) return;
    const r = await apiFetch(`/api/admin/dropdown-templates/${encodeURIComponent(tplId)}`, {
      method: 'DELETE',
    });
    if (r.data?.ok) {
      await loadAdminDropdownTemplates();
      showToast('Template berhasil dihapus.');
    } else {
      showToast(r.data?.error || 'Gagal menghapus template', 'err');
    }
  });

  const pddModal = $('#admin-prod-dd-modal');
  const closePddModal = () => {
    if (pddModal) pddModal.hidden = true;
  };
  $('#btn-close-pdd-modal')?.addEventListener('click', closePddModal);
  $('#btn-cancel-pdd-modal')?.addEventListener('click', closePddModal);
  pddModal?.addEventListener('click', (e) => {
    if (e.target === pddModal) closePddModal();
  });
  $('#pdd-validation-mode')?.addEventListener('change', syncPddValidationFields);
  $('#admin-prod-dd-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#pdd-prod-id')?.value || '';
    if (!id) return;
    const nsRaw = $('#pdd-needs-server')?.value || 'inherit';
    const res = await apiFetch(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        game_id: $('#pdd-game-id')?.value || undefined,
        dropdownConfig: {
          validationMode: $('#pdd-validation-mode')?.value || 'inherit',
          checkSku: $('#pdd-check-sku')?.value.trim() || '',
          customerNoFormat: $('#pdd-format')?.value || '',
          needsServer: nsRaw === 'yes' ? true : nsRaw === 'no' ? false : null,
          idLabel: $('#pdd-id-label')?.value.trim() || '',
          serverLabel: $('#pdd-server-label')?.value.trim() || '',
          extraLabel: $('#pdd-extra-label')?.value.trim() || '',
          helperText: $('#pdd-helper-text')?.value.trim() || '',
          groupName: $('#pdd-group-name')?.value.trim() || '',
          akun: $('#pdd-akun')?.value.trim() || '',
          diamond: Math.max(0, Math.round(Number($('#pdd-diamond')?.value || 0))),
          label1: $('#pdd-label1')?.value.trim() || '',
          options1: $('#pdd-options1')?.value || '',
          label2: $('#pdd-label2')?.value.trim() || '',
          options2: $('#pdd-options2')?.value || '',
        },
      }),
    });
    if (res.data?.ok) {
      closePddModal();
      showToast('Pengaturan lengkap produk berhasil disimpan!');
      await loadAdminCachedPricelist();
      await loadConfigAndStore();
    } else {
      showToast(res.data?.error || 'Gagal menyimpan pengaturan produk', 'err');
    }
  });

  $('#margin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        profitMarginType: $('#margin-type').value,
        profitMarginValue: Number($('#margin-value').value || 0),
      }),
    });
    if (res.data?.ok) {
      showToast('Margin keuntungan disimpan!');
      await loadConfigAndStore();
      await loadAdminProducts();
    }
  });

  $('#btn-save-game-skus').addEventListener('click', saveGameSkus);
  $('#btn-refresh-tx').addEventListener('click', loadAdminTransactions);
  const btnRefManual = $('#btn-refresh-manual-orders');
  if (btnRefManual) {
    btnRefManual.addEventListener('click', async () => {
      await loadAdminTransactions();
      renderAdminManualOrders();
    });
  }

  $('#btn-sim-prepaid').addEventListener('click', async () => {
    await apiFetch('/api/webhooks/simulate', {
      method: 'POST',
      body: JSON.stringify({ kind: 'prepaid' }),
    });
    loadAdminWebhooks();
    showToast('Simulasi webhook prabayar dikirim');
  });

  $('#btn-sim-ping').addEventListener('click', async () => {
    await apiFetch('/api/webhooks/simulate', {
      method: 'POST',
      body: JSON.stringify({ kind: 'ping' }),
    });
    loadAdminWebhooks();
    showToast('Simulasi webhook ping dikirim');
  });

  $('#btn-clear-webhooks').addEventListener('click', async () => {
    await apiFetch('/api/webhooks', { method: 'DELETE' });
    loadAdminWebhooks();
    showToast('Log webhook dibersihkan');
  });

  const btnHeroBannerFile = $('#set-hero-banner-file');
  if (btnHeroBannerFile) {
    btnHeroBannerFile.addEventListener('change', async () => {
      const file = btnHeroBannerFile.files?.[0];
      if (!file) return;
      const dataUrl = await readAndCompressImage(file, 1280);
      if ($('#set-hero-banner')) $('#set-hero-banner').value = dataUrl;
    });
  }

  const appearanceForm = $('#appearance-form');
  if (appearanceForm) {
    appearanceForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        store_name: $('#set-store-name').value.trim(),
        logo_url: $('#set-logo-url').value.trim(),
        hero_banner_url: $('#set-hero-banner').value.trim(),
        hero_title: $('#set-hero-title').value.trim(),
        hero_subtitle: $('#set-hero-subtitle').value.trim(),
        flash_sale_enabled: $('#set-flash-enabled').checked,
        flash_sale_end: $('#set-flash-end').value.trim(),
        telegram_chat_id: $('#set-tg-chat-id').value.trim(),
      };
      const tgToken = $('#set-tg-token').value.trim();
      if (tgToken) payload.telegram_bot_token = tgToken;

      const res = await apiFetch('/api/site-settings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.data?.ok) {
        $('#set-tg-token').value = '';
        applySiteSettings(res.data.settings);
        showToast('Pengaturan Tampilan, Banner & Telegram disimpan!');
      } else {
        showToast(res.data?.error || 'Gagal menyimpan tampilan', 'err');
      }
    });
  }

  const btnTestTg = $('#btn-test-telegram');
  if (btnTestTg) {
    btnTestTg.addEventListener('click', async () => {
      btnTestTg.disabled = true;
      const r = await apiFetch('/api/admin/telegram/test', { method: 'POST', body: '{}' });
      btnTestTg.disabled = false;
      if (r.data?.ok) showToast(r.data.message);
      else showToast(r.data?.error || 'Gagal kirim Telegram', 'err');
    });
  }

  $('#btn-save-sheets-url')?.addEventListener('click', async () => {
    const sheetsWebhookUrl = ($('#set-sheets-webhook-url')?.value || '').trim();
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({ sheetsWebhookUrl }),
    });
    if (res.data?.ok) {
      if (state.config) state.config.sheetsWebhookUrl = sheetsWebhookUrl;
      showToast('URL Google Spreadsheet disimpan!');
    } else {
      showToast(res.data?.error || 'Gagal menyimpan URL Spreadsheet', 'err');
    }
  });

  $('#btn-test-sheets')?.addEventListener('click', async () => {
    const btn = $('#btn-test-sheets');
    if (btn) btn.disabled = true;
    const r = await apiFetch('/api/admin/sheets/test', { method: 'POST', body: '{}' });
    if (btn) btn.disabled = false;
    if (r.data?.ok) showToast(r.data.message);
    else showToast(r.data?.error || 'Gagal kirim ke Spreadsheet', 'err');
  });

  $('#set-promo-popup-target-type')?.addEventListener('change', syncPromoPopupTargetInputs);
  $('#set-promo-popup-img-file')?.addEventListener('change', async () => {
    const f = $('#set-promo-popup-img-file')?.files?.[0];
    if (!f) return;
    const dataUrl = await readAndCompressImage(f, 900);
    if ($('#set-promo-popup-img')) $('#set-promo-popup-img').value = dataUrl;
    const prevImg = $('#set-promo-popup-preview');
    if (prevImg) {
      prevImg.src = dataUrl;
      prevImg.hidden = false;
    }
  });
  $('#set-promo-popup-img')?.addEventListener('input', () => {
    const val = ($('#set-promo-popup-img')?.value || '').trim();
    const prevImg = $('#set-promo-popup-preview');
    if (prevImg) {
      prevImg.src = val;
      prevImg.hidden = !val;
    }
  });

  const readPromoPopupForm = () => ({
    enabled: Boolean($('#set-promo-popup-enabled')?.checked),
    badge: ($('#set-promo-popup-badge')?.value || '').trim() || 'PROMO SPESIAL',
    title: ($('#set-promo-popup-title')?.value || '').trim(),
    subtitle: ($('#set-promo-popup-subtitle')?.value || '').trim(),
    imageUrl: ($('#set-promo-popup-img')?.value || '').trim(),
    ctaText: ($('#set-promo-popup-cta')?.value || '').trim() || 'Lihat Promo Sekarang',
    targetType: $('#set-promo-popup-target-type')?.value || 'game',
    targetGameId: $('#set-promo-popup-game')?.value || '',
    targetUrl: ($('#set-promo-popup-url')?.value || '').trim(),
  });

  $('#btn-save-promo-popup')?.addEventListener('click', async () => {
    const btn = $('#btn-save-promo-popup');
    if (btn) btn.disabled = true;
    const promoPopup = readPromoPopupForm();
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({ promoPopup }),
    });
    if (btn) btn.disabled = false;
    if (res.data?.ok) {
      showToast('Pengaturan Popup Promosi berhasil disimpan!');
      await loadConfigAndStore();
    } else {
      showToast(res.data?.error || 'Gagal menyimpan Popup Promosi', 'err');
    }
  });

  $('#btn-preview-promo-popup')?.addEventListener('click', () => {
    openPromoPopupModal(readPromoPopupForm(), { isPreview: true });
  });

  const syncPromoDismissPref = () => {
    if (activePromoPopupIsPreview || !activePromoPopupData) return;
    const checked = Boolean($('#chk-promo-popup-dont-show')?.checked);
    const ver = String(activePromoPopupData.version || '1');
    if (checked) {
      localStorage.setItem('tomsky_promo_popup_dismissed', ver);
    } else if (localStorage.getItem('tomsky_promo_popup_dismissed') === ver) {
      localStorage.removeItem('tomsky_promo_popup_dismissed');
    }
  };

  const closePromoWithPref = () => {
    syncPromoDismissPref();
    closePromoPopupModal();
  };

  $('#btn-close-promo-popup')?.addEventListener('click', closePromoWithPref);
  $('#promo-popup-modal')?.addEventListener('click', (e) => {
    if (e.target === $('#promo-popup-modal')) closePromoWithPref();
  });
  $('#promo-popup-img-wrap')?.addEventListener('click', () => {
    syncPromoDismissPref();
    if (activePromoPopupData) navigatePromoPopupTarget(activePromoPopupData);
  });
  $('#chk-promo-popup-dont-show')?.addEventListener('change', syncPromoDismissPref);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#promo-popup-modal')?.hidden) {
      closePromoWithPref();
    }
  });

  $('#btn-copy-apps-script')?.addEventListener('click', async () => {
    const scriptCode = `function doPost(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Order Manual') || ss.insertSheet('Order Manual');
  var headers = ['Waktu', 'Ref ID', 'Game', 'Produk', 'SKU', 'User ID', 'Zone ID', 'Nickname', 'Variasi / Dropdown', 'Follow Nickname', 'WhatsApp', 'Buyer', 'Metode Bayar', 'Modal', 'Jual', 'Status'];
  if (sheet.getLastRow() === 0) sheet.appendRow(headers);
  var d = JSON.parse(e.postData.contents || '{}');
  var row = [d.waktu||'', d.ref_id||'', d.game||'', d.produk||'', d.sku||'', d.user_id||'', d.zone_id||'', d.nickname||'', d.variasi||'', d.follow_nickname||'', d.whatsapp||'', d.buyer_username||'', d.metode_bayar||'', d.harga_modal||0, d.harga_jual||0, d.status||''];
  var vals = sheet.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    if (String(vals[i][1]) === String(d.ref_id)) {
      sheet.getRange(i + 1, 1, 1, row.length).setValues([row]);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, updated: true })).setMimeType(ContentService.MimeType.JSON);
    }
  }
  sheet.appendRow(row);
  return ContentService.createTextOutput(JSON.stringify({ ok: true, appended: true })).setMimeType(ContentService.MimeType.JSON);
}`;
    try {
      await navigator.clipboard.writeText(scriptCode);
      showToast('Kode Google Apps Script berhasil disalin! Paste di Extensions > Apps Script.');
    } catch {
      prompt('Salin kode Apps Script berikut:', scriptCode);
    }
  });

  $('#btn-export-manual-csv')?.addEventListener('click', () => {
    const manualTxs = (state.transactions || []).filter((t) => t.isManualOrder || t.hasLoginVault);
    if (!manualTxs.length) {
      showToast('Belum ada order manual untuk di-export.', 'err');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Waktu', 'Ref ID', 'Game', 'Produk', 'Tujuan / Variasi', 'WA Konsumen', 'Buyer', 'Modal', 'Jual', 'Status'].join(','),
      ...manualTxs.map((t) =>
        [
          new Date(t.createdAt).toLocaleString('id-ID'),
          t.ref_id,
          t.gameName || '',
          t.product_name || '',
          t.customer_no || '',
          t.buyerContact || '',
          t.buyerUsername || '',
          t.base_price || 0,
          t.total_transfer || t.sell_price || 0,
          t.status || t.flow_status || '',
        ]
          .map(esc)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `order-manual-tomsky-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    showToast(`Exported ${manualTxs.length} order manual ke CSV!`);
  });

  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        username: $('#cfg-username').value.trim(),
        apiKey: $('#cfg-apikey').value.trim(),
        devApiKey: $('#cfg-dev-apikey').value.trim(),
        webhookSecret: $('#cfg-webhook-secret').value.trim(),
        adminUsername: $('#cfg-admin-username').value.trim(),
        adminPassword: $('#cfg-admin-password').value.trim(),
        googleClientId: $('#cfg-google-client-id')?.value.trim() || '',
        testingMode: $('#cfg-testing-mode').checked,
      }),
    });
    if (res.data?.ok) {
      $('#cfg-apikey').value = '';
      $('#cfg-dev-apikey').value = '';
      $('#cfg-webhook-secret').value = '';
      $('#cfg-admin-username').value = '';
      $('#cfg-admin-password').value = '';
      showToast('Pengaturan API berhasil disimpan!');
      await loadConfigAndStore();
      if ($('#cfg-username').value.trim()) refreshSaldo(true);
    } else {
      showToast(res.data?.error || 'Gagal menyimpan pengaturan', 'err');
    }
  });

  const setOchiStatus = (msg, isErr = false) => {
    const box = $('#ochi-status-box');
    if (!box) return;
    box.hidden = false;
    box.className = `alert-banner ${isErr ? 'warn' : 'info'}`;
    box.textContent = msg;
  };

  $('#btn-save-ochi-cfg')?.addEventListener('click', async () => {
    const btn = $('#btn-save-ochi-cfg');
    if (btn) btn.disabled = true;
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        ochistoreApiKey: $('#cfg-ochi-apikey')?.value.trim() || '',
        ochistoreProxyUrl: $('#cfg-ochi-proxy-url')?.value.trim() || '',
        ochistoreProxyKey: $('#cfg-ochi-proxy-key')?.value.trim() || '',
      }),
    });
    if (btn) btn.disabled = false;
    if (res.data?.ok) {
      if ($('#cfg-ochi-apikey')) $('#cfg-ochi-apikey').value = '';
      if ($('#cfg-ochi-proxy-key')) $('#cfg-ochi-proxy-key').value = '';
      showToast('Pengaturan OchiStore berhasil disimpan!');
      setOchiStatus('Pengaturan OchiStore tersimpan. Anda bisa cek saldo atau Sync Produk Roblox Username sekarang.');
      await loadConfigAndStore();
    } else {
      showToast(res.data?.error || 'Gagal menyimpan OchiStore', 'err');
      setOchiStatus(res.data?.error || 'Gagal menyimpan pengaturan.', true);
    }
  });

  $('#btn-ochi-balance')?.addEventListener('click', async () => {
    const btn = $('#btn-ochi-balance');
    if (btn) btn.disabled = true;
    setOchiStatus('Mengecek saldo OchiStore...');
    const res = await apiFetch('/api/admin/ochistore/balance', { method: 'POST', body: '{}' });
    if (btn) btn.disabled = false;
    if (res.data?.ok) {
      const msg = `Koneksi OchiStore Aktif! Saldo Anda: ${formatRp(res.data.balance || 0)}`;
      showToast(msg);
      setOchiStatus(msg);
    } else {
      const err = res.data?.error || 'Gagal cek saldo OchiStore.';
      showToast(err, 'err');
      setOchiStatus(err, true);
    }
  });

  $('#btn-ochi-sync-roblox')?.addEventListener('click', async () => {
    const btn = $('#btn-ochi-sync-roblox');
    if (btn) btn.disabled = true;
    setOchiStatus('Mengambil daftar produk & varian Roblox Username dari OchiStore...');
    const res = await apiFetch('/api/admin/ochistore/sync-roblox', { method: 'POST', body: '{}' });
    if (btn) btn.disabled = false;
    if (res.data?.ok) {
      const msg = `Berhasil sinkron ${res.data.syncedCount} paket Roblox Username (${res.data.productName} / ${res.data.productCode})!`;
      showToast(msg);
      setOchiStatus(msg);
      await loadAdminCachedPricelist();
      await loadConfigAndStore();
    } else {
      const err = res.data?.error || 'Gagal sinkron produk Roblox Username.';
      showToast(err, 'err');
      setOchiStatus(err, true);
    }
  });

  const setShopeePayBox = (msg, isWarn = false) => {
    const box = $('#shopeepay-status-box');
    if (!box) return;
    box.hidden = false;
    box.className = `alert-banner ${isWarn ? 'warn' : 'info'}`;
    box.textContent = msg;
  };

  window.loadShopeePayStatus = async ({ verify = false } = {}) => {
    const box = $('#shopeepay-status-box');
    if (!box) return;
    setShopeePayBox(verify ? 'Menguji sesi ShopeePay live ke server...' : 'Memeriksa status ShopeePay Detector...');
    const res = await apiFetch(`/api/admin/shopeepay/status${verify ? '?verify=1' : ''}`);
    const d = res.data;
    if (!d?.ok) {
      setShopeePayBox(d?.error || 'Gagal memeriksa status ShopeePay Detector.', true);
      return;
    }
    if (!d.configured) {
      setShopeePayBox('SHOPEEPAY_DETECTOR_URL / SHOPEEPAY_DETECTOR_API_KEY belum dikonfigurasi di environment website.', true);
      return;
    }
    if (!d.reachable) {
      setShopeePayBox(`Detector di VPS tidak dapat dijangkau: ${d.error || 'Timeout / offline'}`, true);
      return;
    }
    const h = d.health || {};
    const parts = [];
    if (h.sessionValid === true) {
      parts.push('Status sesi: AKTIF');
    } else if (h.sessionValid === false) {
      parts.push('Status sesi: KEDALUWARSA — segera paste token baru di bawah');
    } else if (h.tokenConfigured) {
      parts.push('Status sesi: Token terisi (belum diuji live)');
    } else {
      parts.push('Status sesi: Token belum diisi');
    }
    if (typeof h.recentTransactions === 'number') {
      parts.push(`Transaksi 7 hari: ${h.recentTransactions}`);
    }
    if (h.tokenSource) {
      parts.push(`Sumber: ${h.tokenSource === 'dashboard' ? 'Admin Dashboard' : h.tokenSource}`);
    }
    if (h.tokenUpdatedAt) {
      const dt = new Date(h.tokenUpdatedAt);
      if (!Number.isNaN(dt.getTime())) {
        parts.push(`Update: ${dt.toLocaleString('id-ID')}`);
      }
    }
    if (!d.supportsRemoteUpdate) {
      parts.push('⚠️ VPS masih memakai detector versi lama (perbarui server.js 1 kali di VPS untuk aktifkan update dari dashboard)');
    }
    setShopeePayBox(parts.join(' • '), h.sessionValid === false || !h.tokenConfigured || !d.supportsRemoteUpdate);
  };

  $('#btn-check-shopeepay-status')?.addEventListener('click', async () => {
    const btn = $('#btn-check-shopeepay-status');
    const orig = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Mengecek...';
    }
    try {
      await loadShopeePayStatus({ verify: true });
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  });

  $('#btn-save-shopeepay-token')?.addEventListener('click', async () => {
    const inputEl = $('#cfg-shopeepay-token');
    const btn = $('#btn-save-shopeepay-token');
    const token = (inputEl?.value || '').trim();
    if (!token) {
      showToast('Paste X-Merchant-Token terlebih dahulu.', 'err');
      inputEl?.focus();
      return;
    }
    const orig = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Memverifikasi...';
    }
    setShopeePayBox('Menguji token ke ShopeePay Partner...');
    try {
      const res = await apiFetch('/api/admin/shopeepay/token', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      if (res.data?.ok) {
        if (inputEl) inputEl.value = '';
        const dt = res.data.tokenUpdatedAt ? new Date(res.data.tokenUpdatedAt).toLocaleString('id-ID') : 'baru saja';
        const msg = `Token ShopeePay AKTIF & tersimpan! (Transaksi 7 hari: ${res.data.recentTransactions ?? 0} • Sumber: Admin Dashboard • Update: ${dt})`;
        setShopeePayBox(msg, false);
        showToast('Token ShopeePay berhasil diperbarui & aktif!');
      } else {
        const errMsg = res.data?.error || 'Gagal memperbarui token ShopeePay.';
        setShopeePayBox(errMsg, true);
        showToast(errMsg, 'err');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = orig;
      }
    }
  });

  $('#btn-goto-shopeepay-token')?.addEventListener('click', () => {
    switchAdminTab('settings');
    setTimeout(() => {
      const el = $('#cfg-shopeepay-token');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    }, 100);
  });

  // Terapkan routing & muat data Admin jika sedang di /admin
  applyRoute(window.location.hash);
  if (state.adminUnlocked && isOnAdminRoute()) {
    loadAdminData();
  }
  window.addEventListener('hashchange', () => applyRoute(window.location.hash));
});
