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
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// --- Navigation ---
function switchView(viewName) {
  $$('.nav-tab').forEach((btn) =>
    btn.classList.toggle('active', btn.dataset.view === viewName)
  );
  $$('.view-section').forEach((sec) =>
    sec.classList.toggle('active', sec.id === `view-${viewName}`)
  );
  if (viewName === 'buyerpanel' && state.buyerToken) {
    loadBuyerProfile();
  }
  if (viewName === 'tracker') {
    loadTransactions();
  }
  if (viewName === 'admin' && state.adminUnlocked) {
    loadAdminData();
  }
}

function switchAdminTab(tabName) {
  $$('.subtab-btn').forEach((btn) =>
    btn.classList.toggle('active', btn.dataset.admintab === tabName)
  );
  $$('.admintab-panel').forEach((panel) =>
    panel.classList.toggle('active', panel.id === `admintab-${tabName}`)
  );
}

function showAuthMode(mode = 'login') {
  const loginCard = $('#buyer-login-card');
  const regCard = $('#buyer-register-card');
  if (loginCard) loginCard.hidden = mode !== 'login';
  if (regCard) regCard.hidden = mode !== 'register';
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
  if (h === '/profile' || p === '/profile') {
    if (!state.buyer) {
      showAuthMode('login');
    }
    switchView('buyerpanel');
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
  if (s.hero_banner_url) {
    const heroImg = $('.hero-bg-img');
    if (heroImg) {
      heroImg.src = s.hero_banner_url;
      heroImg.style.display = 'block';
    }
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

function saveBuyerSession(token, rememberMe = true) {
  state.buyerToken = token || '';
  localStorage.removeItem('tomsky_buyer_token');
  sessionStorage.removeItem('tomsky_buyer_token');
  if (token) {
    (rememberMe ? localStorage : sessionStorage).setItem('tomsky_buyer_token', token);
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

async function restoreAdminSession() {
  if (!state.adminToken) return;
  const res = await apiFetch('/api/admin/me');
  if (res.data?.ok) {
    state.adminUnlocked = true;
    updateBuyerUI();
    $('#admin-lock-screen').hidden = true;
    $('#admin-dashboard-content').hidden = false;
    loadAdminData();
  } else {
    state.adminUnlocked = false;
    saveAdminSession('');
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

async function handleGoogleCredentialResponse(response) {
  if (!response?.credential) return;
  const res = await apiFetch('/api/buyer/google-login', {
    method: 'POST',
    body: JSON.stringify({ credential: response.credential }),
  });
  if (res.data?.ok) {
    saveBuyerSession(res.data.token, true);
    showToast(`Selamat datang, ${res.data.buyer.name}!`);
    loadBuyerProfile();
    navigateRoute('/');
  } else {
    showToast(res.data?.error || 'Login Google gagal', 'err');
  }
}

// --- Initial Load ---
async function loadConfigAndStore() {
  const [cfgRes, storeRes, payRes, siteRes] = await Promise.all([
    apiFetch('/api/config'),
    apiFetch('/api/store/games'),
    apiFetch('/api/payment-accounts'),
    apiFetch('/api/site-settings'),
  ]);
  if (payRes.data?.ok) {
    state.paymentAccounts = payRes.data.accounts || [];
  }
  if (siteRes.data?.ok && siteRes.data.settings) {
    applySiteSettings(siteRes.data.settings);
  }

  if (cfgRes.data?.ok) {
    state.config = cfgRes.data.config;
    $('#testing-mode-badge').hidden = true;
    $('#cred-status-pill').hidden = true;
    $('#buyer-no-cred-alert').hidden = true;

    // Populate settings form
    $('#cfg-username').value = state.config.username || '';
    $('#cfg-apikey-hint').textContent = state.config.hasApiKey
      ? `Production Key tersimpan: ${state.config.apiKeyMasked}`
      : 'Belum ada Production API Key tersimpan.';
    $('#cfg-dev-apikey-hint').textContent = state.config.hasDevApiKey
      ? `Dev Key tersimpan: ${state.config.devApiKeyMasked}`
      : 'Belum ada Development Key (opsional untuk Mode Testing).';
    $('#cfg-testing-mode').checked = Boolean(state.config.testingMode);
    $('#margin-type').value = state.config.profitMarginType || 'percent';
    $('#margin-value').value = state.config.profitMarginValue ?? 15;
    if ($('#cfg-google-client-id')) {
      $('#cfg-google-client-id').value = state.config.googleClientId || '';
    }
    initGoogleSignIn(state.config.googleClientId || '');
  }

  if (storeRes.data?.ok) {
    state.games = storeRes.data.games || [];
    renderGamesGrid();
    if (state.selectedGame) {
      const updated = state.games.find((g) => g.id === state.selectedGame.id);
      if (updated) {
        state.selectedGame = updated;
        renderOrderProducts();
      }
    }
  }
}

// --- Buyer Storefront ---
function renderGamesGrid() {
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
    return;
  }

  grid.innerHTML = filtered
    .map((g) => {
      const prices = (g.products || [])
        .filter((p) => p.active !== false && Number(p.sell_price || p.price) > 0)
        .map((p) => Number(p.sell_price || p.price));
      const minPrice = prices.length ? Math.min(...prices) : 0;
      const ctaText = minPrice > 0 ? `Mulai ${formatRp(minPrice)}` : 'Top Up Sekarang';

      return `
      <article class="game-card" data-game-id="${escapeHtml(g.id)}">
        <div class="game-card-banner" style="background: linear-gradient(135deg, ${escapeHtml(g.accent)}44, #0b1628);">
          <img class="game-banner-img" src="${escapeHtml(g.thumbnail || `/images/games/${g.id}.jpg`)}" alt="${escapeHtml(g.name)}" loading="lazy" onload="this.parentElement.classList.add('has-img')" onerror="this.style.display='none'" />
          ${g.badge ? `<span class="game-badge">${escapeHtml(g.badge)}</span>` : ''}
          <div class="game-icon" style="background:${escapeHtml(g.accent)}">${escapeHtml(g.icon)}</div>
        </div>
        <div class="game-card-body">
          <h3>${escapeHtml(g.name)}</h3>
          <p>${escapeHtml(g.publisher)} &bull; ${g.productCount} Produk</p>
          <div class="game-card-foot">
            <div class="game-card-cta">Topup</div>
          </div>
        </div>
      </article>
    `;
    })
    .join('');

  $$('.game-card').forEach((card) => {
    card.addEventListener('click', () => openGameOrder(card.dataset.gameId));
  });
}

function openGameOrder(gameId) {
  const game = state.games.find((g) => g.id === gameId);
  if (!game) return;

  state.selectedGame = game;
  state.selectedProduct = null;
  state.verifiedNickname = null;

  $('#buyer-catalog-view').hidden = true;
  $('#buyer-order-view').hidden = false;

  $('#order-game-header').textContent = `${game.name} (${game.publisher})`;
  $('#order-helper-text').textContent = game.helperText;
  $('#order-id-label').textContent = game.idLabel;
  $('#order-user-id').placeholder = game.idPlaceholder;
  $('#order-user-id').value = '';

  const serverField = $('#order-server-field');
  const zoneInput = $('#order-zone-id');
  const zoneSelect = $('#order-zone-select');

  if (game.needsServer) {
    serverField.hidden = false;
    $('#order-server-label').textContent = game.serverLabel;
    if (game.serverType === 'select' && Array.isArray(game.serverOptions)) {
      zoneInput.hidden = true;
      zoneSelect.hidden = false;
      zoneSelect.innerHTML = game.serverOptions
        .map((opt) => `<option value="${escapeHtml(opt.value)}">${escapeHtml(opt.label)}</option>`)
        .join('');
    } else {
      zoneInput.hidden = false;
      zoneSelect.hidden = true;
      zoneInput.value = '';
      zoneInput.placeholder = game.serverPlaceholder;
    }
  } else {
    serverField.hidden = true;
    zoneInput.value = '';
  }

  $('#order-check-sku-hint').textContent = game.checkSku
    ? `SKU Cek: ${game.checkSku}`
    : 'SKU Cek ID belum diset di Admin';
  $('#check-id-result').hidden = true;
  $('#order-product-search').value = '';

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
  const g = state.selectedGame;
  if (!g || !g.needsServer) return '';
  if (g.serverType === 'select') return $('#order-zone-select').value;
  return $('#order-zone-id').value.trim();
}

function renderOrderProducts() {
  const game = state.selectedGame;
  if (!game) return;

  const q = ($('#order-product-search').value || '').trim().toLowerCase();
  const list = (game.products || []).filter(
    (p) =>
      !q ||
      p.product_name.toLowerCase().includes(q) ||
      p.buyer_sku_code.toLowerCase().includes(q)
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

  grid.innerHTML = list
    .map((p) => {
      const selected = state.selectedProduct?.buyer_sku_code === p.buyer_sku_code;
      return `
        <div class="product-card ${selected ? 'selected' : ''} ${!p.is_active ? 'disabled' : ''}" data-sku="${escapeHtml(p.buyer_sku_code)}">
          ${p.image_url ? `<img src="${escapeHtml(p.image_url)}" alt="" style="width:40px;height:40px;border-radius:8px;object-fit:cover;margin-bottom:6px;" />` : ''}
          <div class="prod-name">${escapeHtml(p.product_name)}</div>
          ${!p.is_active ? '<div class="prod-sku">(Sedang Gangguan)</div>' : ''}
          <div class="prod-price">${formatRp(p.sell_price)}</div>
        </div>
      `;
    })
    .join('');

  $$('#order-products-grid .product-card').forEach((card) => {
    card.addEventListener('click', () => {
      if (card.classList.contains('disabled')) return;
      const prod = game.products.find(
        (p) => p.buyer_sku_code === card.dataset.sku
      );
      if (!prod) return;
      state.selectedProduct = prod;
      renderOrderProducts();
      updateCheckoutSummary();
    });
  });
}

function updateCheckoutSummary() {
  const g = state.selectedGame;
  const userId = $('#order-user-id').value.trim();
  const zoneId = getZoneValue();
  const target = zoneId ? `${userId} (${zoneId})` : userId || '-';

  $('#sum-game').textContent = g ? g.shortName : '-';
  $('#sum-product').textContent = state.selectedProduct
    ? state.selectedProduct.product_name
    : 'Belum dipilih';
  $('#sum-target').textContent = target;
  $('#sum-nick').textContent = state.verifiedNickname || 'Belum dicek';
  $('#sum-price').textContent = state.selectedProduct
    ? formatRp(state.selectedProduct.sell_price)
    : 'Rp 0';

  const canOrder = Boolean(
    g && state.selectedProduct && userId && (!g.needsServer || zoneId)
  );
  $('#btn-submit-order').disabled = !canOrder;
}

async function handleCheckGameId(e) {
  e.preventDefault();
  const g = state.selectedGame;
  if (!g) return;

  const userId = $('#order-user-id').value.trim();
  const zoneId = getZoneValue();
  const btn = $('#btn-check-game-id');
  btn.disabled = true;
  btn.textContent = 'Mengecek ID...';

  const res = await apiFetch('/api/game/check-id', {
    method: 'POST',
    body: JSON.stringify({ gameId: g.id, userId, zoneId }),
  });

  btn.disabled = false;
  btn.textContent = 'Cek Nickname';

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

async function handleSubmitOrder() {
  const g = state.selectedGame;
  const p = state.selectedProduct;
  if (!g || !p) return;

  const btn = $('#btn-submit-order');
  btn.disabled = true;
  btn.textContent = 'Memproses ke Digiflazz...';

  const res = await apiFetch('/api/transaction', {
    method: 'POST',
    body: JSON.stringify({
      gameId: g.id,
      buyer_sku_code: p.buyer_sku_code,
      userId: $('#order-user-id').value.trim(),
      zoneId: getZoneValue(),
      paymentMethod: state.selectedPayment,
      buyerContact: $('#order-contact').value.trim(),
      verifiedNickname: state.verifiedNickname,
    }),
  });

  btn.disabled = false;
  btn.textContent = 'Beli Sekarang';

  if (res.data?.transaction) {
    showReceiptModal(res.data.transaction, res.data.paymentAccount || null);
    showToast(
      res.data.manualPayment
        ? `Order dibuat! Transfer ${formatRp(res.data.transaction.total_transfer)}`
        : `Transaksi diproses (${res.data.transaction.ref_id})`
    );
    if (state.buyerToken) loadBuyerProfile();
  } else {
    showToast(res.data?.error || 'Transaksi gagal', 'err');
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
    <div class="sum-row"><span>RC / Pesan</span><span>${escapeHtml(tx.rc || '-')} — ${escapeHtml(tx.message || '-')}</span></div>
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
        <td><button type="button" class="btn btn-secondary btn-xs btn-cek-tx" data-ref="${escapeHtml(tx.ref_id)}">Cek Status</button></td>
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
    loadAdminData();
  } else {
    showToast(res.data?.error || 'Username atau Password salah', 'err');
  }
}

async function loadAdminData() {
  await Promise.all([
    loadAdminCachedPricelist(),
    loadAdminTransactions(),
    loadAdminWebhooks(),
    loadAdminBuyers(),
  ]);
  renderAdminCheckIdTable();
  renderAdminManualOrders();
  renderAdminGameCovers();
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
  renderAdminProductsTable();
}

function renderAdminProductsTable() {
  const tbody = $('#admin-products-tbody');
  const q = ($('#admin-prod-filter').value || '').trim().toLowerCase();
  const list = (state.adminProducts || []).filter(
    (p) =>
      !q ||
      p.sku_code.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.game_id.toLowerCase().includes(q)
  );

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted)">Belum ada produk. Klik Sinkronisasi Pricelist Digiflazz atau Tambah Produk Manual.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const isManual = p.provider_type === 'MANUAL';
      return `
        <tr data-pid="${escapeHtml(p.id)}">
          <td>
            ${p.image_url ? `<img src="${escapeHtml(p.image_url)}" alt="" style="width:36px;height:36px;border-radius:6px;object-fit:cover;display:block;margin-bottom:4px;" />` : ''}
            <input type="text" class="ep-img" data-id="${escapeHtml(p.id)}" value="${escapeHtml(p.image_url || '')}" placeholder="URL Foto" style="width:120px;font-size:0.75rem;" />
            <input type="file" class="ep-img-file" data-id="${escapeHtml(p.id)}" accept="image/jpeg,image/png,image/webp" style="width:120px;font-size:0.7rem;margin-top:2px;" />
          </td>
          <td>
            ${
              isManual
                ? `<input type="text" class="ep-sku" data-id="${escapeHtml(p.id)}" value="${escapeHtml(p.sku_code)}" style="width:110px;font-size:0.78rem;" />`
                : `<code>${escapeHtml(p.sku_code)}</code>`
            }
            <br><span class="status-tag ${isManual ? 'pending' : 'sukses'}" style="font-size:0.68rem;">${isManual ? 'Manual' : 'Digiflazz'}</span>
            <br><small style="color:var(--text-muted)">${escapeHtml(p.game_id)}</small>
          </td>
          <td>
            <input type="text" class="ep-name" data-id="${escapeHtml(p.id)}" value="${escapeHtml(p.name)}" style="min-width:160px;font-size:0.82rem;" />
          </td>
          <td>
            ${
              isManual
                ? `<input type="number" class="ep-base" data-id="${escapeHtml(p.id)}" value="${Number(p.base_price || 0)}" style="width:85px;font-size:0.8rem;" />`
                : formatRp(p.base_price)
            }
          </td>
          <td>
            <input type="number" class="ep-sell" data-id="${escapeHtml(p.id)}" value="${Number(p.sell_price || 0)}" style="width:95px;font-size:0.82rem;font-weight:700;" />
          </td>
          <td>
            <input type="checkbox" class="ep-active" data-id="${escapeHtml(p.id)}" ${p.is_active ? 'checked' : ''} />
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

  $$('.ep-img-file').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const f = inp.files?.[0];
      if (!f) return;
      const dataUrl = await readAndCompressImage(f, 512);
      const el = document.querySelector(`.ep-img[data-id="${inp.dataset.id}"]`);
      if (el) el.value = dataUrl;
    });
  });

  $$('.btn-save-prod').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const payload = {
        name: document.querySelector(`.ep-name[data-id="${id}"]`)?.value.trim(),
        sell_price: Number(document.querySelector(`.ep-sell[data-id="${id}"]`)?.value || 0),
        image_url: document.querySelector(`.ep-img[data-id="${id}"]`)?.value.trim() || '',
        is_active: Boolean(document.querySelector(`.ep-active[data-id="${id}"]`)?.checked),
      };
      const skuEl = document.querySelector(`.ep-sku[data-id="${id}"]`);
      if (skuEl) payload.sku_code = skuEl.value.trim();
      const baseEl = document.querySelector(`.ep-base[data-id="${id}"]`);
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

  $$('.btn-del-prod').forEach((btn) => {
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

async function loadAdminTransactions() {
  const res = await apiFetch('/api/transactions');
  if (!res.data?.ok) return;
  const list = res.data.data || [];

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
        <td><button type="button" class="btn btn-secondary btn-xs btn-admin-cek-tx" data-ref="${escapeHtml(tx.ref_id)}">Cek Status</button></td>
      </tr>
    `
    )
    .join('');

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
}

async function loadBuyerProfile() {
  if (!state.buyerToken) {
    state.buyer = null;
    updateBuyerUI();
    return;
  }
  const res = await apiFetch('/api/buyer/me');
  if (!res.data?.ok) {
    state.buyerToken = '';
    state.buyer = null;
    localStorage.removeItem('tomsky_buyer_token');
    updateBuyerUI();
    return;
  }
  state.buyer = res.data.buyer;
  updateBuyerUI();

  const deposits = res.data.deposits || [];
  const txs = res.data.transactions || [];
  $('#bp-total-tx').textContent = txs.length;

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
        <td><code>${escapeHtml(t.ref_id)}</code></td>
        <td>${escapeHtml(t.product_name)}</td>
        <td><code>${escapeHtml(t.customer_no)}</code></td>
        <td>${formatRp(t.sell_price)}</td>
        <td><span class="status-tag ${statusTagClass(t.status)}">${escapeHtml(t.status)}</span></td>
        <td><code>${escapeHtml(t.sn || t.message || '-')}</code></td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="7" style="text-align:center;color:var(--text-muted)">Belum ada transaksi top-up.</td></tr>`;
}

async function handleBuyerLogin(e) {
  e.preventDefault();
  const username = $('#buyer-login-username').value.trim();
  const password = $('#buyer-login-password').value.trim();
  const rememberMe = Boolean($('#buyer-remember-me')?.checked);

  const res = await apiFetch('/api/buyer/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  if (res.data?.ok) {
    saveBuyerSession(res.data.token, rememberMe);
    showToast(`Selamat datang, ${res.data.buyer.name}!`);
    loadBuyerProfile();
    navigateRoute('/');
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
    loadAdminData();
    navigateRoute('/admin');
    return;
  }

  showToast(res.data?.error || 'Login buyer gagal', 'err');
}

async function handleBuyerRegister(e) {
  e.preventDefault();
  const res = await apiFetch('/api/buyer/register', {
    method: 'POST',
    body: JSON.stringify({
      name: $('#buyer-reg-name').value.trim(),
      username: $('#buyer-reg-username').value.trim(),
      whatsapp: $('#buyer-reg-wa').value.trim(),
      password: $('#buyer-reg-password').value.trim(),
    }),
  });
  if (res.data?.ok) {
    saveBuyerSession(res.data.token, true);
    showToast('Akun Buyer berhasil dibuat!');
    loadBuyerProfile();
    navigateRoute('/');
  } else {
    showToast(res.data?.error || 'Registrasi gagal', 'err');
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
    showDepositModal(res.data.deposit, res.data.paymentAccount || null);
    loadBuyerProfile();
  } else {
    showToast(res.data?.error || 'Gagal mengajukan isi saldo', 'err');
  }
}

function showDepositModal(dep, paymentAccount = null) {
  const acc =
    paymentAccount ||
    (state.paymentAccounts || []).find((a) => a.code === String(dep.paymentMethod || '').toUpperCase()) ||
    (state.paymentAccounts || [])[0];

  state.activeReceiptRefId = null;
  $('#receipt-body').innerHTML = `
    <div class="sum-row"><span>ID Deposit</span><code>${escapeHtml(dep.id)}</code></div>
    <div class="sum-row"><span>Nominal Transfer</span><strong style="color:#fde047;font-size:1.08rem;">${formatRp(dep.amount)}</strong></div>
    <div class="sum-row"><span>Status</span><span class="status-tag ${statusTagClass(dep.status)}">${escapeHtml(dep.status)}</span></div>
    ${
      acc
        ? `
      <div style="margin-top:12px;padding:12px;border-radius:10px;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.35);">
        <div style="font-weight:700;color:#22d3ee;margin-bottom:6px;">Instruksi Transfer Isi Saldo</div>
        ${acc.qrImage ? `<img src="${escapeHtml(acc.qrImage)}" alt="QRIS Tomsky Shop" style="max-width:240px;width:100%;border-radius:12px;margin:8px auto 12px;display:block;border:1px solid rgba(56,189,248,0.35);" />` : ''}
        <div class="sum-row"><span>Metode / Bank</span><strong>${escapeHtml(acc.label)}</strong></div>
        <div class="sum-row"><span>No. Rekening / ID</span><strong style="color:#67e8f9;">${escapeHtml(acc.accountNo)}</strong></div>
        <div class="sum-row"><span>Atas Nama</span><strong>${escapeHtml(acc.accountName)}</strong></div>
        <p style="margin:10px 0 0;font-size:0.78rem;color:var(--text-muted);">
          Silakan transfer sesuai nominal di atas. Setelah transfer, saldo wallet Anda akan masuk setelah diverifikasi oleh Admin.
        </p>
      </div>`
        : ''
    }
  `;
  const btnRefStatus = $('#btn-receipt-check-status');
  if (btnRefStatus) btnRefStatus.hidden = true;
  $('#receipt-modal').hidden = false;
}

function showDepositModal(dep, paymentAccount = null) {
  const acc =
    paymentAccount ||
    (state.paymentAccounts || []).find((a) => a.code === String(dep.paymentMethod || '').toUpperCase()) ||
    (state.paymentAccounts || [])[0];

  state.activeReceiptRefId = null;
  $('#receipt-body').innerHTML = `
    <div class="sum-row"><span>ID Deposit</span><code>${escapeHtml(dep.id)}</code></div>
    <div class="sum-row"><span>Nominal Transfer</span><strong style="color:#fde047;font-size:1.08rem;">${formatRp(dep.amount)}</strong></div>
    <div class="sum-row"><span>Status</span><span class="status-tag ${statusTagClass(dep.status)}">${escapeHtml(dep.status)}</span></div>
    ${
      acc
        ? `
      <div style="margin-top:12px;padding:12px;border-radius:10px;background:rgba(6,182,212,0.1);border:1px solid rgba(6,182,212,0.35);">
        <div style="font-weight:700;color:#22d3ee;margin-bottom:6px;">Instruksi Transfer Isi Saldo</div>
        ${acc.qrImage ? `<img src="${escapeHtml(acc.qrImage)}" alt="QRIS Tomsky Shop" style="max-width:240px;width:100%;border-radius:12px;margin:8px auto 12px;display:block;border:1px solid rgba(56,189,248,0.35);" />` : ''}
        <div class="sum-row"><span>Metode / Bank</span><strong>${escapeHtml(acc.label)}</strong></div>
        <div class="sum-row"><span>No. Rekening / ID</span><strong style="color:#67e8f9;">${escapeHtml(acc.accountNo)}</strong></div>
        <div class="sum-row"><span>Atas Nama</span><strong>${escapeHtml(acc.accountName)}</strong></div>
        <p style="margin:10px 0 0;font-size:0.78rem;color:var(--text-muted);">
          Silakan transfer sesuai nominal di atas. Setelah transfer, saldo wallet Anda akan masuk setelah diverifikasi oleh Admin.
        </p>
      </div>`
        : ''
    }
  `;
  $('#receipt-modal').hidden = false;
}

async function renderAdminManualOrders() {
  const tbody = $('#admin-manual-orders-tbody');
  if (!tbody) return;
  const list = (state.transactions || []).filter((t) =>
    ['PENDING_PAYMENT', 'PAYMENT_UPLOADED', 'PAID', 'FAILED'].includes(t.flow_status)
  );
  const waitingCount = list.filter((t) => t.flow_status === 'PAYMENT_UPLOADED').length;
  const badge = $('#admin-pending-badge');
  if (badge) {
    badge.hidden = waitingCount === 0;
    badge.textContent = String(waitingCount);
  }
  tbody.innerHTML = list.length
    ? list
        .map(
          (t) => `
      <tr>
        <td><code>${escapeHtml(t.ref_id)}</code><br><small>${new Date(t.createdAt).toLocaleString('id-ID')}</small></td>
        <td><code>@${escapeHtml(t.buyerUsername || '-')}</code><br><small>${escapeHtml(t.customer_no)}</small></td>
        <td>${escapeHtml(t.product_name)}</td>
        <td>
          <strong>${formatRp(t.total_transfer || t.sell_price)}</strong><br>
          <small>${escapeHtml(t.bank_channel || t.payment_method)} (+${escapeHtml(t.unique_code || 0)})</small>
        </td>
        <td>
          <span class="status-tag ${statusTagClass(t.status)}">${escapeHtml(t.flow_status)}</span>
          ${t.needs_extra_review ? '<br><small style="color:#fbbf24;">Review Ekstra</small>' : ''}
          ${t.hasProof ? `<br><button type="button" class="btn btn-ghost btn-xs btn-view-proof" data-ref="${escapeHtml(t.ref_id)}" style="margin-top:4px;">Lihat Bukti</button>` : '<br><small>Belum upload</small>'}
        </td>
        <td>
          ${
            t.flow_status === 'PAYMENT_UPLOADED'
              ? `<div style="display:flex;flex-direction:column;gap:4px;">
                  <input type="text" class="mutasi-input" data-ref="${escapeHtml(t.ref_id)}" placeholder="No. Ref Mutasi Bank" style="padding:4px 8px;font-size:0.78rem;" />
                  <div class="btn-group">
                    <button type="button" class="btn btn-primary btn-xs btn-confirm-manual" data-ref="${escapeHtml(t.ref_id)}">Konfirmasi &amp; Proses</button>
                    <button type="button" class="btn btn-ghost btn-xs btn-reject-manual" data-ref="${escapeHtml(t.ref_id)}">Tolak</button>
                  </div>
                </div>`
              : '-'
          }
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">Tidak ada order transfer manual yang menunggu verifikasi.</td></tr>`;

  $$('.btn-view-proof').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const r = await apiFetch(`/api/admin/orders/${encodeURIComponent(btn.dataset.ref)}/proof`);
      if (r.data?.ok && r.data.proofData) {
        const w = window.open('');
        if (w) w.document.write(`<img src="${r.data.proofData}" style="max-width:100%;" />`);
      } else {
        showToast(r.data?.error || 'Gagal memuat bukti', 'err');
      }
    });
  });

  $$('.btn-confirm-manual').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const refId = btn.dataset.ref;
      const mutasi = document.querySelector(`.mutasi-input[data-ref="${refId}"]`)?.value.trim();
      if (!mutasi) {
        showToast('Isi nomor referensi mutasi bank terlebih dahulu!', 'err');
        return;
      }
      btn.disabled = true;
      const r = await apiFetch(`/api/admin/orders/${encodeURIComponent(refId)}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ bankMutationRef: mutasi }),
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
        <td><code>@${escapeHtml(b.username)}</code></td>
        <td>${escapeHtml(b.whatsapp || '-')}</td>
        <td><strong>${formatRp(b.balance)}</strong></td>
        <td>${new Date(b.createdAt).toLocaleDateString('id-ID')}</td>
        <td>
          <button type="button" class="btn btn-secondary btn-xs btn-add-bal" data-id="${escapeHtml(b.id)}" data-amt="50000">+ Rp 50rb</button>
        </td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">Belum ada akun buyer terdaftar.</td></tr>`;

  $$('.btn-add-bal').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const r = await apiFetch('/api/admin/buyer/adjust-balance', {
        method: 'POST',
        body: JSON.stringify({ buyerId: btn.dataset.id, amount: Number(btn.dataset.amt) }),
      });
      if (r.data?.ok) {
        showToast(`Saldo ${r.data.buyer.username} ditambah!`);
        loadAdminBuyers();
        if (state.buyerToken) loadBuyerProfile();
      }
    });
  });
}

// --- Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
  loadConfigAndStore();
  if (state.buyerToken) loadBuyerProfile();

  $('#webhook-endpoint-url').textContent = `${window.location.origin}/webhook/digiflazz`;

  $$('.nav-tab').forEach((btn) =>
    btn.addEventListener('click', () => switchView(btn.dataset.view))
  );

  $('#brand-home').addEventListener('click', () => {
    switchView('buyer');
    $('#buyer-catalog-view').hidden = false;
    $('#buyer-order-view').hidden = true;
  });

  $('#btn-buyer-goto-admin').addEventListener('click', () => switchView('admin'));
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
    saveBuyerSession('');
    saveAdminSession('');
    $('#admin-lock-screen').hidden = false;
    $('#admin-dashboard-content').hidden = true;
    updateBuyerUI();
    loadConfigAndStore();
    navigateRoute('/');
    showToast('Berhasil logout.');
  };

  const ddLogout = $('#dd-btn-logout');
  if (ddLogout) {
    ddLogout.addEventListener('click', performLogout);
  }
  const btnHeroLogin = $('#btn-hero-login');
  if (btnHeroLogin) btnHeroLogin.addEventListener('click', () => navigateRoute('/login'));
  $('#btn-empty-goto-admin').addEventListener('click', () => switchView('admin'));

  $('#buyer-search-input').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderGamesGrid();
  });

  $$('.cat-pill').forEach((pill) =>
    pill.addEventListener('click', () => {
      $$('.cat-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      state.activeCategory = pill.dataset.cat;
      renderGamesGrid();
    })
  );

  $('#btn-back-catalog').addEventListener('click', () => {
    $('#buyer-catalog-view').hidden = false;
    $('#buyer-order-view').hidden = true;
  });

  $('#order-user-id').addEventListener('input', updateCheckoutSummary);
  $('#order-zone-id').addEventListener('input', updateCheckoutSummary);
  $('#order-zone-select').addEventListener('change', updateCheckoutSummary);
  $('#order-product-search').addEventListener('input', renderOrderProducts);

  $$('.pay-card[data-pay]').forEach((card) =>
    card.addEventListener('click', () => {
      $$('.pay-card[data-pay]').forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      state.selectedPayment = card.dataset.pay;
    })
  );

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

  $('#check-id-form').addEventListener('submit', handleCheckGameId);
  $('#btn-submit-order').addEventListener('click', handleSubmitOrder);

  $('#btn-close-receipt').addEventListener('click', () => ($('#receipt-modal').hidden = true));
  $('#btn-receipt-done').addEventListener('click', () => ($('#receipt-modal').hidden = true));
  $('#btn-receipt-check-status').addEventListener('click', () => {
    if (state.activeReceiptRefId) checkTxStatus(state.activeReceiptRefId);
  });

  $('#tracker-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadTransactions($('#tracker-ref-input').value.trim());
  });

  // Admin listeners
  $('#admin-login-form').addEventListener('submit', handleAdminLogin);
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

  // Pulihkan sesi Admin & Buyer jika tersimpan, lalu terapkan routing
  restoreAdminSession();
  applyRoute(window.location.hash);
  window.addEventListener('hashchange', () => applyRoute(window.location.hash));
});
