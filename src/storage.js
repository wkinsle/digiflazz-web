const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { DEFAULT_DROPDOWN_TEMPLATES } = require('./dropdownTemplates');

// Muat file .env di root project (untuk localhost)
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const IS_SERVERLESS = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME
);

const dbUrl = process.env.DATABASE_URL || process.env.NETLIFY_DB_URL;

/** @type {PrismaClient} */
const prisma =
  globalThis.__digiflazzPrisma ||
  new PrismaClient(dbUrl ? { datasourceUrl: dbUrl } : undefined);

if (process.env.NODE_ENV !== 'production') {
  globalThis.__digiflazzPrisma = prisma;
}

function getDefaultConfig() {
  return {
    username: process.env.DIGIFLAZZ_USERNAME || '',
    apiKey: process.env.DIGIFLAZZ_API_KEY || '',
    devApiKey: process.env.DIGIFLAZZ_DEV_KEY || '',
    webhookSecret: process.env.DIGIFLAZZ_WEBHOOK_SECRET || '',
    testingMode: process.env.DIGIFLAZZ_TESTING === 'true',
    adminUsername: process.env.ADMIN_USERNAME || 'admin',
    adminPassword: process.env.ADMIN_PASSWORD || '',
    profitMarginType: 'percent', // 'percent' | 'fixed'
    profitMarginValue: 15,
    gameCheckSkus: {}, // { [gameId]: { sku: 'mlcekk', format: 'concat' } }
    disabledGames: [],
    membershipConfig: {
      tom: { id: 'tom', name: 'Tier Tom', discountPercent: 1, price: 50000 },
      tomtom: { id: 'tomtom', name: 'Tier TomTom', discountPercent: 2, price: 100000 },
      tomtomtom: { id: 'tomtomtom', name: 'Tier TomTomTom', discountPercent: 3, price: 300000 },
    },
  };
}

function mergeConfigWithEnv(saved = {}) {
  const defaults = getDefaultConfig();
  return {
    ...defaults,
    ...saved,
    username: process.env.DIGIFLAZZ_USERNAME || saved.username || '',
    apiKey: process.env.DIGIFLAZZ_API_KEY || saved.apiKey || '',
    devApiKey: process.env.DIGIFLAZZ_DEV_KEY || saved.devApiKey || '',
    webhookSecret:
      process.env.DIGIFLAZZ_WEBHOOK_SECRET !== undefined &&
      process.env.DIGIFLAZZ_WEBHOOK_SECRET !== ''
        ? process.env.DIGIFLAZZ_WEBHOOK_SECRET
        : saved.webhookSecret || '',
    testingMode:
      process.env.DIGIFLAZZ_TESTING !== undefined &&
      process.env.DIGIFLAZZ_TESTING !== ''
        ? process.env.DIGIFLAZZ_TESTING === 'true'
        : Boolean(saved.testingMode),
    adminUsername: process.env.ADMIN_USERNAME || saved.adminUsername || 'admin',
    adminPassword: process.env.ADMIN_PASSWORD || saved.adminPassword || '',
    gameCheckSkus: {
      ...(defaults.gameCheckSkus || {}),
      ...(saved.gameCheckSkus && typeof saved.gameCheckSkus === 'object'
        ? saved.gameCheckSkus
        : {}),
    },
    disabledGames: Array.isArray(saved.disabledGames)
      ? saved.disabledGames
      : defaults.disabledGames,
    disabledPayments: Array.isArray(saved.membershipConfig?._disabledPayments)
      ? saved.membershipConfig._disabledPayments
      : [],
    promoCodes: Array.isArray(saved.membershipConfig?._promoCodes)
      ? saved.membershipConfig._promoCodes
      : [],
    productDiscounts:
      saved.membershipConfig?._productDiscounts &&
      typeof saved.membershipConfig._productDiscounts === 'object'
        ? saved.membershipConfig._productDiscounts
        : {},
    flashSaleConfig:
      saved.membershipConfig?._flashSaleConfig &&
      typeof saved.membershipConfig._flashSaleConfig === 'object'
        ? saved.membershipConfig._flashSaleConfig
        : { enabled: false, endsAt: '', items: [] },
    productDropdowns:
      saved.membershipConfig?._productDropdowns &&
      typeof saved.membershipConfig._productDropdowns === 'object'
        ? saved.membershipConfig._productDropdowns
        : {},
    sheetsWebhookUrl:
      typeof saved.membershipConfig?._sheetsWebhookUrl === 'string'
        ? saved.membershipConfig._sheetsWebhookUrl
        : '',
    bannedBuyers:
      saved.membershipConfig?._bannedBuyers &&
      typeof saved.membershipConfig._bannedBuyers === 'object'
        ? saved.membershipConfig._bannedBuyers
        : {},
    gameOrder: Array.isArray(saved.membershipConfig?._gameOrder)
      ? saved.membershipConfig._gameOrder
      : [],
    qrisPaymentMeta:
      saved.membershipConfig?._qrisPaymentMeta &&
      typeof saved.membershipConfig._qrisPaymentMeta === 'object'
        ? saved.membershipConfig._qrisPaymentMeta
        : {},
    dropdownTemplates:
      Array.isArray(saved.membershipConfig?._dropdownTemplates) &&
      saved.membershipConfig._dropdownTemplates.length > 0
        ? saved.membershipConfig._dropdownTemplates
        : DEFAULT_DROPDOWN_TEMPLATES,
    ochistoreApiKey:
      process.env.OCHISTORE_API_KEY ||
      (typeof saved.membershipConfig?._ochistoreApiKey === 'string'
        ? saved.membershipConfig._ochistoreApiKey
        : ''),
    ochistoreProxyUrl:
      process.env.OCHISTORE_PROXY_URL ||
      (typeof saved.membershipConfig?._ochistoreProxyUrl === 'string'
        ? saved.membershipConfig._ochistoreProxyUrl
        : ''),
    ochistoreProxyKey:
      process.env.OCHISTORE_PROXY_KEY ||
      (typeof saved.membershipConfig?._ochistoreProxyKey === 'string'
        ? saved.membershipConfig._ochistoreProxyKey
        : ''),
    ochistoreMeta:
      saved.membershipConfig?._ochistoreMeta &&
      typeof saved.membershipConfig._ochistoreMeta === 'object'
        ? saved.membershipConfig._ochistoreMeta
        : {},
    promoPopup:
      saved.membershipConfig?._promoPopup &&
      typeof saved.membershipConfig._promoPopup === 'object'
        ? saved.membershipConfig._promoPopup
        : {
            enabled: false,
            badge: 'PROMO SPESIAL',
            title: '',
            subtitle: '',
            imageUrl: '',
            ctaText: 'Lihat Promo',
            targetType: 'game',
            targetGameId: '',
            targetUrl: '',
            version: '',
          },
    popularGameIds: Array.isArray(saved.membershipConfig?._popularGameIds)
      ? saved.membershipConfig._popularGameIds
      : [],
    membershipConfig: {
      tom: {
        ...defaults.membershipConfig.tom,
        ...(saved.membershipConfig?.tom || {}),
      },
      tomtom: {
        ...defaults.membershipConfig.tomtom,
        ...(saved.membershipConfig?.tomtom || {}),
      },
      tomtomtom: {
        ...defaults.membershipConfig.tomtomtom,
        ...(saved.membershipConfig?.tomtomtom || {}),
      },
    },
    googleClientId: process.env.GOOGLE_CLIENT_ID || saved.googleClientId || '',
  };
}

async function getConfig() {
  const saved = await prisma.appConfig.findUnique({ where: { id: 'default' } });
  return mergeConfigWithEnv(saved || {});
}

async function saveConfig(partial) {
  const current = await getConfig();
  const merged = {
    ...current,
    ...partial,
  };
  const nextMembershipCfg = {
    ...(merged.membershipConfig || {}),
    _disabledPayments: Array.isArray(merged.disabledPayments)
      ? merged.disabledPayments
      : [],
    _promoCodes: Array.isArray(merged.promoCodes)
      ? merged.promoCodes
      : [],
    _productDiscounts:
      merged.productDiscounts && typeof merged.productDiscounts === 'object'
        ? merged.productDiscounts
        : {},
    _flashSaleConfig:
      merged.flashSaleConfig && typeof merged.flashSaleConfig === 'object'
        ? merged.flashSaleConfig
        : { enabled: false, endsAt: '', items: [] },
    _productDropdowns:
      merged.productDropdowns && typeof merged.productDropdowns === 'object'
        ? merged.productDropdowns
        : {},
    _sheetsWebhookUrl: String(merged.sheetsWebhookUrl || '').trim(),
    _bannedBuyers:
      merged.bannedBuyers && typeof merged.bannedBuyers === 'object'
        ? merged.bannedBuyers
        : {},
    _gameOrder: Array.isArray(merged.gameOrder) ? merged.gameOrder : [],
    _qrisPaymentMeta:
      merged.qrisPaymentMeta && typeof merged.qrisPaymentMeta === 'object'
        ? merged.qrisPaymentMeta
        : {},
    ...(Array.isArray(merged.dropdownTemplates)
      ? { _dropdownTemplates: merged.dropdownTemplates }
      : {}),
    _ochistoreApiKey: String(merged.ochistoreApiKey || '').trim(),
    _ochistoreProxyUrl: String(merged.ochistoreProxyUrl || '').trim(),
    _ochistoreProxyKey: String(merged.ochistoreProxyKey || '').trim(),
    _ochistoreMeta:
      merged.ochistoreMeta && typeof merged.ochistoreMeta === 'object'
        ? merged.ochistoreMeta
        : {},
    _promoPopup:
      merged.promoPopup && typeof merged.promoPopup === 'object'
        ? merged.promoPopup
        : { enabled: false },
    _popularGameIds: Array.isArray(merged.popularGameIds) ? merged.popularGameIds : [],
  };

  const saved = await prisma.appConfig.upsert({
    where: { id: 'default' },
    create: {
      id: 'default',
      username: String(merged.username || ''),
      apiKey: String(merged.apiKey || ''),
      devApiKey: String(merged.devApiKey || ''),
      webhookSecret: String(merged.webhookSecret || ''),
      testingMode: Boolean(merged.testingMode),
      adminUsername: String(merged.adminUsername || 'admin'),
      adminPassword: String(merged.adminPassword || ''),
      profitMarginType: String(merged.profitMarginType || 'percent'),
      profitMarginValue: Number(merged.profitMarginValue ?? 15),
      gameCheckSkus: merged.gameCheckSkus || {},
      disabledGames: Array.isArray(merged.disabledGames) ? merged.disabledGames : [],
      membershipConfig: nextMembershipCfg,
      googleClientId: String(merged.googleClientId || '').trim(),
    },
    update: {
      username: String(merged.username || ''),
      apiKey: String(merged.apiKey || ''),
      devApiKey: String(merged.devApiKey || ''),
      webhookSecret: String(merged.webhookSecret || ''),
      testingMode: Boolean(merged.testingMode),
      adminUsername: String(merged.adminUsername || 'admin'),
      adminPassword: String(merged.adminPassword || ''),
      profitMarginType: String(merged.profitMarginType || 'percent'),
      profitMarginValue: Number(merged.profitMarginValue ?? 15),
      gameCheckSkus: merged.gameCheckSkus || {},
      disabledGames: Array.isArray(merged.disabledGames) ? merged.disabledGames : [],
      membershipConfig: nextMembershipCfg,
      googleClientId: String(merged.googleClientId || '').trim(),
    },
  });

  return mergeConfigWithEnv(saved);
}

// --- Buyers ---
async function listBuyers() {
  return prisma.buyer.findMany({ orderBy: { createdAt: 'desc' } });
}

async function findBuyerByToken(token) {
  if (!token) return null;
  return prisma.buyer.findUnique({ where: { token } });
}

async function findBuyerByUsername(username) {
  if (!username) return null;
  return prisma.buyer.findUnique({ where: { username } });
}

async function findBuyerByGoogleOrEmail({ googleId, email }) {
  const or = [];
  if (googleId) or.push({ googleId: String(googleId) });
  if (email) or.push({ email: String(email).toLowerCase() });
  if (or.length === 0) return null;
  return prisma.buyer.findFirst({ where: { OR: or } });
}

async function findBuyerById(id) {
  if (!id) return null;
  return prisma.buyer.findUnique({ where: { id } });
}

async function createBuyer(data) {
  return prisma.buyer.create({ data });
}

async function updateBuyer(id, data) {
  return prisma.buyer.update({ where: { id }, data });
}

async function adjustBuyerBalance(id, delta, { allowNegative = true } = {}) {
  return prisma.$transaction(async (tx) => {
    const buyer = await tx.buyer.findUnique({ where: { id } });
    if (!buyer) return null;
    const rawNext = Number(buyer.balance || 0) + Number(delta || 0);
    const nextBalance = allowNegative ? rawNext : Math.max(0, rawNext);
    return tx.buyer.update({
      where: { id },
      data: { balance: nextBalance },
    });
  });
}

async function deductBuyerBalanceIfEnough(id, amount) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.buyer.updateMany({
      where: {
        id,
        balance: { gte: amount },
      },
      data: {
        balance: { decrement: amount },
      },
    });
    return updated.count > 0;
  });
}

async function refundBuyerOrderIfEligible(refId, reason = 'Transaksi gagal oleh server') {
  return prisma.$transaction(async (tx) => {
    const alreadyLogged = await tx.auditLog.findFirst({
      where: {
        action: 'WALLET_REFUNDED',
        targetType: 'ORDER',
        targetId: String(refId),
      },
      select: { id: true },
    });
    if (alreadyLogged) {
      return { refunded: false, reason: 'ALREADY_REFUNDED' };
    }

    const updated = await tx.transaction.updateMany({
      where: {
        provider_ref_id: String(refId),
        payment_status: 'PAID',
        paid_at: { not: null },
        user_id: { not: null },
        flow_status: { in: ['PAID', 'PROCESSING', 'FAILED'] },
      },
      data: {
        flow_status: 'REFUNDED',
        order_status: 'FAILED',
        status: 'Gagal',
      },
    });
    if (!updated || updated.count === 0) {
      return { refunded: false };
    }
    const order = await tx.transaction.findUnique({
      where: { provider_ref_id: String(refId) },
    });
    const refundAmt = Number(order?.amount || 0);
    if (!order || !order.user_id || refundAmt <= 0) {
      return { refunded: false };
    }
    const buyer = await tx.buyer.update({
      where: { id: order.user_id },
      data: { balance: { increment: refundAmt } },
    });
    await tx.auditLog.create({
      data: {
        actorRole: 'SYSTEM',
        actorName: 'auto-refund',
        action: 'WALLET_REFUNDED',
        targetType: 'ORDER',
        targetId: String(refId),
        oldValue: { balance: buyer.balance - refundAmt },
        newValue: {
          balance: buyer.balance,
          refundedAmount: refundAmt,
          reason: String(reason || ''),
        },
      },
    });
    return {
      refunded: true,
      amount: refundAmt,
      buyerBalance: buyer.balance,
      order,
    };
  });
}

// --- Deposits ---
async function listDeposits({ buyerId } = {}) {
  return prisma.deposit.findMany({
    where: buyerId ? { buyerId } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
}

async function findDepositById(id) {
  if (!id) return null;
  return prisma.deposit.findUnique({ where: { id } });
}

async function createDeposit(data) {
  return prisma.deposit.create({ data });
}

async function approveDeposit(depositId) {
  return prisma.$transaction(async (tx) => {
    const dep = await tx.deposit.findUnique({ where: { id: depositId } });
    if (!dep) return { error: 'NOT_FOUND' };
    if (dep.status !== 'Pending') return { error: 'ALREADY_PROCESSED', deposit: dep };

    const upd = await tx.deposit.updateMany({
      where: { id: depositId, status: 'Pending' },
      data: { status: 'Sukses' },
    });
    if (upd.count === 0) {
      const latest = await tx.deposit.findUnique({ where: { id: depositId } });
      return { error: 'ALREADY_PROCESSED', deposit: latest || dep };
    }

    const buyer = await tx.buyer.findUnique({ where: { id: dep.buyerId } });
    if (!buyer) throw new Error('BUYER_NOT_FOUND');

    const updatedBuyer = await tx.buyer.update({
      where: { id: dep.buyerId },
      data: { balance: { increment: Number(dep.amount || 0) } },
    });

    const updated = await tx.deposit.findUnique({ where: { id: depositId } });
    return { deposit: updated, buyer: updatedBuyer };
  });
}

async function rejectDeposit(depositId) {
  const upd = await prisma.deposit.updateMany({
    where: { id: depositId, status: 'Pending' },
    data: { status: 'Ditolak' },
  });
  if (upd.count === 0) return null;
  return prisma.deposit.findUnique({ where: { id: depositId } });
}

// --- Site Settings (Pengaturan Dinamis Toko, Banner, Flash Sale & Telegram) ---
async function getSiteSettings() {
  const saved = await prisma.siteSetting.findUnique({ where: { id: 'default' } });
  return {
    id: 'default',
    store_name: saved?.store_name || 'Tomsky Shop',
    logo_url: saved?.logo_url || '',
    hero_banner_url: saved?.hero_banner_url || '',
    hero_title: saved?.hero_title || 'Masuk untuk mulai top up!',
    hero_subtitle:
      saved?.hero_subtitle ||
      'Top-up game cepat, aman, dan cek ID & nickname otomatis langsung dari server.',
    flash_sale_enabled: Boolean(saved?.flash_sale_enabled),
    flash_sale_end: saved?.flash_sale_end || '',
    telegram_bot_token:
      saved?.telegram_bot_token || process.env.TELEGRAM_BOT_TOKEN || '',
    telegram_chat_id:
      saved?.telegram_chat_id || process.env.TELEGRAM_CHAT_ID || '',
    profit_margin_percent: Number(saved?.profit_margin_percent ?? 15),
    maintenance_mode: Boolean(saved?.maintenance_mode),
    updated_at: saved?.updated_at || null,
  };
}

async function getSiteSettingsLight() {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT id, store_name, hero_title, hero_subtitle, flash_sale_enabled, flash_sale_end,
            telegram_chat_id, profit_margin_percent, maintenance_mode, updated_at,
            (telegram_bot_token <> '') AS "hasTelegramToken",
            CASE WHEN logo_url LIKE 'data:image/%' THEN '/media/logo?v=' || substr(md5(logo_url), 1, 10) ELSE COALESCE(logo_url, '') END AS logo_url,
            CASE WHEN hero_banner_url LIKE 'data:image/%' THEN '/media/hero?v=' || substr(md5(hero_banner_url), 1, 10) ELSE COALESCE(hero_banner_url, '') END AS hero_banner_url
     FROM "site_settings" WHERE id = 'default'`
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return getSiteSettings();
  }
  const r = rows[0];
  return {
    id: 'default',
    store_name: r.store_name || 'Tomsky Shop',
    logo_url: r.logo_url || '',
    hero_banner_url: r.hero_banner_url || '',
    hero_title: r.hero_title || 'Masuk untuk mulai top up!',
    hero_subtitle:
      r.hero_subtitle ||
      'Top-up game cepat, aman, dan cek ID & nickname otomatis langsung dari server.',
    flash_sale_enabled: Boolean(r.flash_sale_enabled),
    flash_sale_end: r.flash_sale_end || '',
    telegram_bot_token: '',
    hasTelegramToken: Boolean(r.hasTelegramToken || process.env.TELEGRAM_BOT_TOKEN),
    telegram_chat_id: r.telegram_chat_id || process.env.TELEGRAM_CHAT_ID || '',
    profit_margin_percent: Number(r.profit_margin_percent ?? 15),
    maintenance_mode: Boolean(r.maintenance_mode),
    updated_at: r.updated_at || null,
  };
}

async function getSiteSettingMediaRaw(field) {
  const safeField = field === 'logo_url' ? 'logo_url' : 'hero_banner_url';
  const row = await prisma.siteSetting.findUnique({
    where: { id: 'default' },
    select: { [safeField]: true },
  });
  return row?.[safeField] || '';
}

async function saveSiteSettings(partial = {}) {
  const current = await getSiteSettings();
  const rawLogo = typeof partial.logo_url === 'string' ? partial.logo_url.trim() : null;
  const rawHero = typeof partial.hero_banner_url === 'string' ? partial.hero_banner_url.trim() : null;
  const next = {
    store_name:
      typeof partial.store_name === 'string' && partial.store_name.trim() !== ''
        ? partial.store_name.trim()
        : current.store_name,
    logo_url:
      rawLogo !== null && !rawLogo.startsWith('/media/')
        ? rawLogo
        : current.logo_url,
    hero_banner_url:
      rawHero !== null && !rawHero.startsWith('/media/')
        ? rawHero
        : current.hero_banner_url,
    hero_title:
      typeof partial.hero_title === 'string' && partial.hero_title.trim() !== ''
        ? partial.hero_title.trim()
        : current.hero_title,
    hero_subtitle:
      typeof partial.hero_subtitle === 'string' && partial.hero_subtitle.trim() !== ''
        ? partial.hero_subtitle.trim()
        : current.hero_subtitle,
    flash_sale_enabled:
      typeof partial.flash_sale_enabled === 'boolean'
        ? partial.flash_sale_enabled
        : current.flash_sale_enabled,
    flash_sale_end:
      typeof partial.flash_sale_end === 'string'
        ? partial.flash_sale_end.trim()
        : current.flash_sale_end,
    telegram_bot_token:
      typeof partial.telegram_bot_token === 'string' && partial.telegram_bot_token.trim() !== ''
        ? partial.telegram_bot_token.trim()
        : current.telegram_bot_token,
    telegram_chat_id:
      typeof partial.telegram_chat_id === 'string'
        ? partial.telegram_chat_id.trim()
        : current.telegram_chat_id,
    profit_margin_percent:
      partial.profit_margin_percent !== undefined &&
      !Number.isNaN(Number(partial.profit_margin_percent))
        ? Math.max(0, Number(partial.profit_margin_percent))
        : current.profit_margin_percent,
    maintenance_mode:
      typeof partial.maintenance_mode === 'boolean'
        ? partial.maintenance_mode
        : current.maintenance_mode,
  };

  return prisma.siteSetting.upsert({
    where: { id: 'default' },
    create: { id: 'default', ...next },
    update: next,
  });
}

async function updateGameThumbnail(gameId, thumbnail) {
  return prisma.game.update({
    where: { id: String(gameId) },
    data: { thumbnail: thumbnail ? String(thumbnail).trim() : null },
  });
}

function htmlAlertToWhatsApp(text) {
  return String(text || '')
    .replace(/<\/?b>/gi, '*')
    .replace(/<\/?code>/gi, '`')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function normalizeWhatsAppTarget(phone) {
  let digits = String(phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  return digits;
}

async function sendFonnteBuyerMessage(phone, message) {
  try {
    const token = String(process.env.FONNTE_TOKEN || '').trim();
    const target = normalizeWhatsAppTarget(phone);
    if (!token || !target) return { ok: false, skipped: true };

    const body = new URLSearchParams();
    body.set('target', target);
    body.set('message', String(message || '').trim());

    const res = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: token,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok && json?.status !== false, status: res.status, target, detail: json };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function sendFonnteAdminAlert(text) {
  try {
    const token = String(process.env.FONNTE_TOKEN || '').trim();
    const target = String(process.env.ADMIN_WA_NUMBER || '').trim();
    if (!token || !target) return { ok: false, skipped: true };

    const body = new URLSearchParams();
    body.set('target', target);
    body.set('message', htmlAlertToWhatsApp(text));

    const res = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: token,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function sendTelegramAlert(text) {
  const waPromise = sendFonnteAdminAlert(text);
  let tgResult = { ok: false, skipped: true };
  try {
    const s = await getSiteSettings();
    const token = (s.telegram_bot_token || '').trim();
    const chatId = (s.telegram_chat_id || '').trim();
    if (token && chatId) {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: String(text),
          parse_mode: 'HTML',
        }),
      });
      tgResult = { ok: res.ok, status: res.status };
    }
  } catch (err) {
    tgResult = { ok: false, error: err.message };
  }
  const waResult = await waPromise;
  return { ok: Boolean(tgResult.ok || waResult.ok), telegram: tgResult, whatsapp: waResult };
}

async function sendManualOrderToGoogleSheets(tx, eventName = 'MANUAL_ORDER', followNickname = '') {
  try {
    const cfg = await getConfig();
    const url = String(cfg.sheetsWebhookUrl || '').trim();
    if (!url || !/^https:\/\/script\.google\.com\//i.test(url)) {
      return { ok: false, skipped: true };
    }
    const meta = tx?.raw?.orderFormMeta || {};
    const prodDd = cfg.productDropdowns?.[tx?.buyer_sku_code] || {};
    const followClean = String(followNickname || tx?.raw?.followNickname || '').trim();
    const akunVal = String(tx?.akun || prodDd.akun || '').trim();
    const dmNum = Math.round(Number(tx?.diamond || prodDd.diamond || 0));

    const isPaidOrDone =
      tx?.payment_status === 'PAID' ||
      ['PAID', 'PROCESSING', 'SUCCESS'].includes(String(tx?.flow_status || '').toUpperCase()) ||
      eventName === 'TEST_CONNECTION';
    const sheetStatus =
      String(tx?.flow_status || '').toUpperCase() === 'SUCCESS'
        ? 'Sukses'
        : isPaidOrDone
          ? 'Lunas'
          : tx?.status || tx?.flow_status || '';
    const payload = {
      event: eventName,
      waktu: new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }),
      ref_id: tx?.provider_ref_id || tx?.invoice_number || '-',
      game: meta.gameName || tx?.gameName || '-',
      produk: tx?.product_name || tx?.buyer_sku_code || '-',
      skin: meta.extraInput || tx?.product_name || '-',
      sku: tx?.buyer_sku_code || '-',
      user_id: meta.userId || tx?.target_account || '-',
      zone_id: meta.zoneId || '',
      nickname: tx?.verifiedNickname || meta.nickname || '',
      variasi: meta.extraInput || '',
      follow_nickname: followClean,
      ...(akunVal ? { akun: akunVal } : {}),
      ...(dmNum > 0 ? { diamond: dmNum } : {}),
      whatsapp: tx?.buyerContact || '',
      buyer_username: tx?.buyerUsername || '',
      metode_bayar: tx?.payment_method || '',
      harga_modal: Number(tx?.base_price || 0),
      harga_jual: Number(tx?.total_transfer || tx?.amount || 0),
      status: sheetStatus,
    };
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    const text = await res.text().catch(() => '');
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {}
    if (parsed?.note) {
      console.log(`[GoogleSheets] ${payload.ref_id} -> ${parsed.note}`);
    }
    return { ok: res.ok && parsed?.ok !== false, status: res.status, data: parsed, body: text.slice(0, 200) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// --- Games & Products ---
async function syncGamesCatalog(gamesCatalog = [], disabledGames = []) {
  const disabledSet = new Set(Array.isArray(disabledGames) ? disabledGames : []);
  const existingRows = await prisma.game.findMany({
    where: { id: { in: gamesCatalog.map((g) => g.id) } },
    select: { id: true, input_fields: true },
  });
  const adminEditedSet = new Set(
    existingRows
      .filter((r) => r.input_fields && r.input_fields.adminEdited)
      .map((r) => r.id)
  );
  const ops = gamesCatalog.map((g) =>
    prisma.game.upsert({
      where: { id: g.id },
      create: {
        id: g.id,
        name: g.name,
        slug: g.id,
        thumbnail: g.thumbnail || null,
        input_fields: {
          needsServer: Boolean(g.needsServer),
          serverType: g.serverType || 'none',
          idLabel: g.idLabel || 'User ID',
          serverLabel: g.serverLabel || '',
          idPlaceholder: g.idPlaceholder || '',
          serverPlaceholder: g.serverPlaceholder || '',
          helperText: g.helperText || '',
          customerNoFormat: g.customerNoFormat || 'id_only',
          serverOptions: g.serverOptions || null,
        },
        is_active: !disabledSet.has(g.id),
      },
      update: adminEditedSet.has(g.id)
        ? { is_active: !disabledSet.has(g.id) }
        : {
            name: g.name,
            slug: g.id,
            input_fields: {
              needsServer: Boolean(g.needsServer),
              serverType: g.serverType || 'none',
              idLabel: g.idLabel || 'User ID',
              serverLabel: g.serverLabel || '',
              idPlaceholder: g.idPlaceholder || '',
              serverPlaceholder: g.serverPlaceholder || '',
              helperText: g.helperText || '',
              customerNoFormat: g.customerNoFormat || 'id_only',
              serverOptions: g.serverOptions || null,
            },
            is_active: !disabledSet.has(g.id),
          },
    })
  );
  if (ops.length > 0) {
    await prisma.$transaction(ops);
  }
  return prisma.game.findMany({ orderBy: { name: 'asc' } });
}

async function listGames({ onlyActive = false } = {}) {
  return prisma.game.findMany({
    where: onlyActive ? { is_active: true } : undefined,
    orderBy: { name: 'asc' },
  });
}

async function listGamesLight({ onlyActive = false } = {}) {
  const whereClause = onlyActive ? 'WHERE is_active = true' : '';
  const rows = await prisma.$queryRawUnsafe(
    `SELECT id, name, slug, input_fields, is_active,
            CASE WHEN thumbnail LIKE 'data:image/%' THEN substr(md5(thumbnail), 1, 10) ELSE NULL END AS thumb_hash,
            CASE WHEN thumbnail LIKE 'data:image/%' THEN '' ELSE COALESCE(thumbnail, '') END AS thumbnail
     FROM "games" ${whereClause} ORDER BY name ASC`
  );
  return (rows || []).map(({ thumb_hash, ...rest }) => ({
    ...rest,
    thumbnail: thumb_hash
      ? `/media/game/${encodeURIComponent(rest.id)}?v=${thumb_hash}`
      : (rest.thumbnail || ''),
  }));
}

async function getGameThumbnailRaw(gameId) {
  if (!gameId) return '';
  const row = await prisma.game.findUnique({
    where: { id: String(gameId) },
    select: { thumbnail: true },
  });
  return row?.thumbnail || '';
}

async function syncProductsToDb(mappedProducts = []) {
  if (!Array.isArray(mappedProducts) || mappedProducts.length === 0) return;

  const existingList = await prisma.product.findMany({
    select: {
      sku_code: true,
      provider_type: true,
      is_custom_price: true,
      is_custom_name: true,
    },
  });
  const existingMap = new Map(existingList.map((e) => [e.sku_code, e]));

  const ops = [];
  for (const p of mappedProducts) {
    const existing = existingMap.get(p.sku_code);
    if (existing && (existing.provider_type === 'MANUAL' || existing.provider_type === 'OCHISTORE')) {
      // Jangan timpa produk Manual atau OchiStore dengan sinkronisasi Digiflazz
      continue;
    }

    const basePrice = Math.round(Number(p.base_price || 0));
    const sellPrice = Math.round(Number(p.sell_price || 0));

    if (!existing) {
      ops.push(
        prisma.product.create({
          data: {
            game_id: p.game_id,
            sku_code: p.sku_code,
            name: p.name,
            base_price: basePrice,
            sell_price: sellPrice,
            provider_type: 'DIGIFLAZZ',
            is_active: Boolean(p.is_active),
          },
        })
      );
    } else {
      const updateData = {
        game_id: p.game_id,
        base_price: basePrice,
        is_active: Boolean(p.is_active),
      };
      if (!existing.is_custom_name) updateData.name = p.name;
      if (!existing.is_custom_price) updateData.sell_price = sellPrice;

      ops.push(
        prisma.product.update({
          where: { sku_code: p.sku_code },
          data: updateData,
        })
      );
    }
  }

  const chunkSize = 100;
  for (let i = 0; i < ops.length; i += chunkSize) {
    await prisma.$transaction(ops.slice(i, i + chunkSize));
  }
}

async function listAllProducts() {
  return prisma.product.findMany({
    orderBy: [{ game_id: 'asc' }, { sell_price: 'asc' }],
  });
}

async function listAllProductsLight() {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT id, game_id, sku_code, name, base_price, sell_price, provider_type,
            is_custom_price, is_custom_name, is_active,
            CASE WHEN image_url LIKE 'data:image/%' THEN substr(md5(image_url), 1, 10) ELSE NULL END AS image_hash,
            CASE WHEN image_url LIKE 'data:image/%' THEN '' ELSE COALESCE(image_url, '') END AS image_url
     FROM "products" ORDER BY game_id ASC, sell_price ASC`
  );
  return (rows || []).map(({ image_hash, ...rest }) => ({
    ...rest,
    image_url: image_hash
      ? `/media/product/${encodeURIComponent(rest.sku_code)}?v=${image_hash}`
      : (rest.image_url || ''),
  }));
}

async function getProductImageRaw(skuOrId) {
  if (!skuOrId) return '';
  const key = String(skuOrId);
  const bySku = await prisma.product.findUnique({
    where: { sku_code: key },
    select: { image_url: true },
  });
  if (bySku?.image_url) return bySku.image_url;
  const byId = await prisma.product.findUnique({
    where: { id: key },
    select: { image_url: true },
  });
  return byId?.image_url || '';
}

async function recalculateNonCustomProductPrices(calcFn) {
  const products = await prisma.product.findMany({
    where: { is_custom_price: false },
    select: { id: true, base_price: true, sell_price: true },
  });
  const ops = [];
  for (const p of products) {
    const nextSell = Math.max(0, Math.round(Number(calcFn(p.base_price) || 0)));
    if (nextSell !== p.sell_price) {
      ops.push(
        prisma.product.update({
          where: { id: p.id },
          data: { sell_price: nextSell },
        })
      );
    }
  }
  const chunkSize = 50;
  for (let i = 0; i < ops.length; i += chunkSize) {
    await prisma.$transaction(ops.slice(i, i + chunkSize));
  }
  return ops.length;
}

async function upsertOchiStoreProduct({
  game_id,
  sku_code,
  name,
  base_price,
  sell_price,
  is_active = true,
}) {
  const cleanSku = String(sku_code || '').trim();
  const baseNum = Math.max(0, Math.round(Number(base_price || 0)));
  const sellNum = Math.max(0, Math.round(Number(sell_price || 0)));
  const existing = await prisma.product.findUnique({ where: { sku_code: cleanSku } });
  if (!existing) {
    return prisma.product.create({
      data: {
        game_id: String(game_id).trim(),
        sku_code: cleanSku,
        name: String(name || cleanSku).trim(),
        base_price: baseNum,
        sell_price: sellNum,
        provider_type: 'OCHISTORE',
        is_custom_price: false,
        is_custom_name: false,
        is_active: Boolean(is_active),
      },
    });
  }
  const updateData = {
    game_id: String(game_id).trim(),
    base_price: baseNum,
    provider_type: 'OCHISTORE',
    is_active: Boolean(is_active),
  };
  if (!existing.is_custom_name) updateData.name = String(name || cleanSku).trim();
  if (!existing.is_custom_price) updateData.sell_price = sellNum;
  return prisma.product.update({
    where: { sku_code: cleanSku },
    data: updateData,
  });
}

async function createManualProduct({ game_id, sku_code, name, base_price, sell_price, image_url, is_active = true }) {
  return prisma.product.create({
    data: {
      game_id: String(game_id).trim(),
      sku_code: String(sku_code).trim(),
      name: String(name).trim(),
      base_price: Math.round(Number(base_price || 0)),
      sell_price: Math.round(Number(sell_price || 0)),
      image_url: String(image_url || '').trim(),
      provider_type: 'MANUAL',
      is_custom_price: true,
      is_custom_name: true,
      is_active: Boolean(is_active),
    },
  });
}

async function updateProductById(id, patch = {}) {
  const existing = await prisma.product.findUnique({ where: { id: String(id) } });
  if (!existing) return null;

  const data = {};
  if (typeof patch.name === 'string' && patch.name.trim() !== '') {
    data.name = patch.name.trim();
    data.is_custom_name = true;
  }
  if (typeof patch.sku_code === 'string' && patch.sku_code.trim() !== '' && existing.provider_type === 'MANUAL') {
    data.sku_code = patch.sku_code.trim();
  }
  if (typeof patch.game_id === 'string' && patch.game_id.trim() !== '' && existing.provider_type === 'MANUAL') {
    data.game_id = patch.game_id.trim();
  }
  if (patch.base_price !== undefined && !Number.isNaN(Number(patch.base_price))) {
    data.base_price = Math.max(0, Math.round(Number(patch.base_price)));
  }
  if (patch.sell_price !== undefined && !Number.isNaN(Number(patch.sell_price))) {
    data.sell_price = Math.max(0, Math.round(Number(patch.sell_price)));
    data.is_custom_price = true;
  }
  if (typeof patch.image_url === 'string' && !patch.image_url.trim().startsWith('/media/')) {
    data.image_url = patch.image_url.trim();
  }
  if (typeof patch.is_active === 'boolean') {
    data.is_active = patch.is_active;
  }

  return prisma.product.update({ where: { id: existing.id }, data });
}

async function deleteManualProductById(id) {
  const existing = await prisma.product.findUnique({ where: { id: String(id) } });
  if (!existing) return { error: 'NOT_FOUND' };
  if (existing.provider_type !== 'MANUAL') {
    return { error: 'CANNOT_DELETE_DIGIFLAZZ' };
  }
  await prisma.product.delete({ where: { id: existing.id } });
  return { deleted: true };
}

async function findProductBySku(skuCode) {
  if (!skuCode) return null;
  return prisma.product.findUnique({ where: { sku_code: skuCode } });
}

function mapDigiflazzStatusToOrderStatus(statusText) {
  const s = String(statusText || '').toLowerCase();
  if (s === 'sukses' || s === 'success') return 'SUCCESS';
  if (s === 'gagal' || s === 'failed') return 'FAILED';
  if (s === 'pending' || s === 'processing') return 'PROCESSING';
  return 'WAITING';
}

function formatTransactionRecord(tx) {
  if (!tx) return null;
  const { proof_data, ...rest } = tx;
  return {
    ...rest,
    hasProof: Boolean(proof_data),
    // Alias kompatibilitas untuk UI & endpoint lama
    ref_id: tx.provider_ref_id,
    buyerId: tx.user_id,
    customer_no: tx.target_account,
    sell_price: tx.amount,
    paymentMethod: tx.payment_method,
    createdAt: tx.created_at,
    updatedAt: tx.updated_at,
  };
}

// --- Rekening Pembayaran Manual Tomsky Shop ---
const PAYMENT_ACCOUNTS = [
  { code: 'QRIS', label: 'QRIS (Semua E-Wallet & M-Banking)', accountNo: 'NMID: ID1021112908947', accountName: 'Tomsky Shop', type: 'qris', qrImage: '/images/qris-tomsky.jpg' },
  { code: 'BRI', label: 'Bank BRI', accountNo: '081401023088531', accountName: 'Muhammad Pratomo', type: 'bank' },
  { code: 'BCA', label: 'Bank BCA', accountNo: '6871385316', accountName: 'Muhammad Pratomo', type: 'bank' },
  { code: 'MANDIRI', label: 'Bank Mandiri', accountNo: '1670002810538', accountName: 'Muhammad Pratomo', type: 'bank' },
  { code: 'BNI', label: 'Bank BNI', accountNo: '0946120517', accountName: 'Muhammad Pratomo', type: 'bank' },
  { code: 'OVO', label: 'OVO', accountNo: '081284290477', accountName: 'Muhammad Pratomo', type: 'ewallet' },
  { code: 'DANA', label: 'DANA', accountNo: '081284290477', accountName: 'Muhammad Pratomo', type: 'ewallet' },
  { code: 'GOPAY', label: 'GoPay', accountNo: '081284290477', accountName: 'Muhammad Pratomo', type: 'ewallet' },
];

async function expireStaleBuyerOrders(userId = null) {
  const now = new Date();
  return prisma.transaction.updateMany({
    where: {
      ...(userId ? { user_id: userId } : {}),
      flow_status: 'PENDING_PAYMENT',
      payment_status: 'PENDING',
      expires_at: { lt: now },
    },
    data: {
      flow_status: 'EXPIRED',
      payment_status: 'EXPIRED',
      order_status: 'FAILED',
      status: 'Dibatalkan (Kedaluwarsa 30 Menit)',
      message: 'Pesanan dibatalkan otomatis karena melewati batas waktu pembayaran 30 menit (tanpa refund).',
    },
  });
}

async function countPendingManualOrders(userId) {
  return prisma.transaction.count({
    where: {
      user_id: userId,
      flow_status: { in: ['PENDING_PAYMENT', 'PAYMENT_UPLOADED'] },
    },
  });
}

async function saveOrderProof({ refId, userId, proofMime, proofData, proofSha256 }) {
  const dup = await prisma.transaction.findUnique({ where: { proof_sha256: proofSha256 } });
  if (dup) return { error: 'DUPLICATE_PROOF' };

  return prisma.$transaction(async (tx) => {
    const order = await tx.transaction.findFirst({
      where: { provider_ref_id: refId, user_id: userId },
    });
    if (!order) return { error: 'NOT_FOUND' };
    if (order.flow_status !== 'PENDING_PAYMENT') {
      return { error: 'INVALID_STATUS', status: order.flow_status };
    }
    if (order.expires_at && order.expires_at < new Date()) {
      await tx.transaction.update({
        where: { id: order.id },
        data: {
          flow_status: 'EXPIRED',
          payment_status: 'EXPIRED',
          order_status: 'FAILED',
          status: 'Dibatalkan (Kedaluwarsa 30 Menit)',
          message: 'Pesanan dibatalkan otomatis karena melewati batas waktu pembayaran 30 menit (tanpa refund).',
        },
      });
      return { error: 'EXPIRED' };
    }

    const updated = await tx.transaction.updateMany({
      where: {
        id: order.id,
        user_id: userId,
        flow_status: 'PENDING_PAYMENT',
      },
      data: {
        flow_status: 'PAYMENT_UPLOADED',
        proof_mime: proofMime,
        proof_data: proofData,
        proof_sha256: proofSha256,
        status: 'Menunggu Verifikasi Admin',
      },
    });
    if (updated.count === 0) return { error: 'CONFLICT' };

    const fresh = await tx.transaction.findUnique({ where: { id: order.id } });
    return { order: formatTransactionRecord(fresh) };
  });
}

async function getOrderProofRaw(refId) {
  if (!refId) return null;
  return prisma.transaction.findFirst({
    where: { OR: [{ provider_ref_id: refId }, { invoice_number: refId }] },
    select: { provider_ref_id: true, proof_mime: true, proof_data: true },
  });
}

async function adminConfirmPaymentAtomic({ refId, bankMutationRef, adminUsername, ipAddress }) {
  if (
    bankMutationRef &&
    !String(bankMutationRef).startsWith('ADMIN-ACC-') &&
    !String(bankMutationRef).startsWith('MUSE-WA-')
  ) {
    const dup = await prisma.transaction.findUnique({ where: { bank_mutation_ref: bankMutationRef } });
    if (dup) return { error: 'DUPLICATE_MUTATION' };
  }

  return prisma.$transaction(async (tx) => {
    const order = await tx.transaction.findFirst({
      where: { OR: [{ provider_ref_id: refId }, { invoice_number: refId }] },
    });
    if (!order) return { error: 'NOT_FOUND' };
    if (order.flow_status === 'PAID' && !order.supplier_dispatched) {
      return { order: formatTransactionRecord(order) };
    }
    if (!['PAYMENT_UPLOADED', 'PENDING_PAYMENT'].includes(order.flow_status)) {
      return { error: 'INVALID_STATUS', status: order.flow_status };
    }
    if (order.flow_status === 'PENDING_PAYMENT' && order.expires_at && order.expires_at < new Date()) {
      await tx.transaction.update({
        where: { id: order.id },
        data: {
          flow_status: 'EXPIRED',
          payment_status: 'EXPIRED',
          order_status: 'FAILED',
          status: 'Dibatalkan (Kedaluwarsa 30 Menit)',
          message: 'Pesanan dibatalkan otomatis karena melewati batas waktu pembayaran 30 menit (tanpa refund).',
        },
      });
      return { error: 'EXPIRED' };
    }

    const res = await tx.transaction.updateMany({
      where: { id: order.id, flow_status: order.flow_status },
      data: {
        flow_status: 'PAID',
        payment_status: 'PAID',
        bank_mutation_ref: bankMutationRef || null,
        verified_by: adminUsername || 'admin',
        verified_at: new Date(),
        paid_at: new Date(),
        status: 'Dibayar (Siap Proses)',
      },
    });
    if (res.count === 0) return { error: 'CONFLICT' };

    await tx.auditLog.create({
      data: {
        actorRole: 'ADMIN',
        actorName: adminUsername || 'admin',
        action: 'PAYMENT_CONFIRMED',
        targetType: 'ORDER',
        targetId: order.provider_ref_id,
        oldValue: { flow_status: order.flow_status },
        newValue: { flow_status: 'PAID', bank_mutation_ref: bankMutationRef || null },
        ipAddress: ipAddress || null,
      },
    });

    const fresh = await tx.transaction.findUnique({ where: { id: order.id } });
    return { order: formatTransactionRecord(fresh) };
  });
}

async function adminRejectPaymentAtomic({ refId, reason, adminUsername, ipAddress, allowPaid = false }) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.transaction.findFirst({
      where: { OR: [{ provider_ref_id: refId }, { invoice_number: refId }] },
    });
    if (!order) return { error: 'NOT_FOUND' };
    const allowed = allowPaid
      ? ['PENDING_PAYMENT', 'PAYMENT_UPLOADED', 'PAID']
      : ['PENDING_PAYMENT', 'PAYMENT_UPLOADED'];
    if (!allowed.includes(order.flow_status)) {
      return { error: 'INVALID_STATUS', status: order.flow_status };
    }

    const res = await tx.transaction.updateMany({
      where: { id: order.id, flow_status: order.flow_status },
      data: {
        flow_status: 'REJECTED',
        payment_status: order.payment_status === 'PAID' ? 'PAID' : 'EXPIRED',
        order_status: 'FAILED',
        reject_reason: reason || 'Pembayaran ditolak oleh Admin',
        verified_by: adminUsername || 'admin',
        verified_at: new Date(),
        status: 'Ditolak',
      },
    });
    if (res.count === 0) return { error: 'CONFLICT' };

    await tx.auditLog.create({
      data: {
        actorRole: 'ADMIN',
        actorName: adminUsername || 'admin',
        action: 'PAYMENT_REJECTED',
        targetType: 'ORDER',
        targetId: order.provider_ref_id,
        oldValue: { flow_status: order.flow_status },
        newValue: { flow_status: 'REJECTED', reason },
        ipAddress: ipAddress || null,
      },
    });

    const fresh = await tx.transaction.findUnique({ where: { id: order.id } });
    return { order: formatTransactionRecord(fresh) };
  });
}

async function acquireSupplierDispatchLock(refId) {
  return prisma.$transaction(async (tx) => {
    const res = await tx.transaction.updateMany({
      where: {
        provider_ref_id: refId,
        flow_status: 'PAID',
        supplier_dispatched: false,
      },
      data: {
        flow_status: 'PROCESSING',
        order_status: 'PROCESSING',
        supplier_dispatched: true,
        processed_at: new Date(),
        status: 'Diproses ke Supplier',
      },
    });
    if (res.count === 0) return null;
    const fresh = await tx.transaction.findUnique({ where: { provider_ref_id: refId } });
    return formatTransactionRecord(fresh);
  });
}

async function listAuditLogs() {
  return prisma.auditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
}

async function createAuditLog(data) {
  return prisma.auditLog.create({ data });
}

async function getDailyReport() {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const todayOrders = await prisma.transaction.findMany({
    where: { created_at: { gte: startOfDay } },
    select: {
      amount: true,
      base_price: true,
      total_transfer: true,
      flow_status: true,
      status: true,
    },
  });

  let totalOrders = todayOrders.length;
  let totalMoneyReceived = 0;
  let totalModalUsed = 0;
  let totalSuccess = 0;
  let totalFailed = 0;
  let totalWaitingVerify = 0;

  for (const o of todayOrders) {
    if (['PAID', 'PROCESSING', 'SUCCESS'].includes(o.flow_status)) {
      totalMoneyReceived += Number(o.total_transfer || o.amount || 0);
    }
    if (o.flow_status === 'SUCCESS' || String(o.status).toLowerCase() === 'sukses') {
      totalSuccess += 1;
      totalModalUsed += Number(o.base_price || 0);
    } else if (['FAILED', 'REJECTED'].includes(o.flow_status) || String(o.status).toLowerCase() === 'gagal') {
      totalFailed += 1;
    } else if (o.flow_status === 'PAYMENT_UPLOADED') {
      totalWaitingVerify += 1;
    }
  }

  return {
    date: startOfDay.toISOString().slice(0, 10),
    totalOrders,
    totalWaitingVerify,
    totalSuccess,
    totalFailed,
    totalMoneyReceived,
    totalModalUsed,
    estimatedProfit: Math.max(0, totalMoneyReceived - totalModalUsed),
  };
}

// --- Transactions ---
async function listTransactions({ buyerId, refId } = {}) {
  const where = {};
  if (buyerId) where.user_id = buyerId;
  if (refId) {
    where.OR = [
      { provider_ref_id: { contains: refId, mode: 'insensitive' } },
      { invoice_number: { contains: refId, mode: 'insensitive' } },
    ];
  }
  const rows = await prisma.transaction.findMany({
    where,
    orderBy: { created_at: 'desc' },
    take: 500,
  });
  return rows.map(formatTransactionRecord);
}

async function findTransactionByRefId(refId) {
  if (!refId) return null;
  const tx = await prisma.transaction.findFirst({
    where: {
      OR: [{ provider_ref_id: refId }, { invoice_number: refId }],
    },
  });
  return formatTransactionRecord(tx);
}

async function createTransactionRecord(data) {
  const tx = await prisma.transaction.create({ data });
  return formatTransactionRecord(tx);
}

async function updateTransactionRecord(refId, data) {
  const tx = await prisma.transaction.update({
    where: { provider_ref_id: refId },
    data,
  });
  return formatTransactionRecord(tx);
}

// --- Webhooks ---
async function listWebhooks() {
  return prisma.webhookLog.findMany({
    orderBy: { receivedAt: 'desc' },
    take: 200,
  });
}

async function createWebhookLog(data) {
  return prisma.webhookLog.create({ data });
}

async function clearWebhooks() {
  return prisma.webhookLog.deleteMany({});
}

// --- Pricelist Cache ---
async function getPricelistCache(cmd) {
  return prisma.pricelistCache.findUnique({ where: { cmd } });
}

async function setPricelistCache(cmd, { data, meta }) {
  return prisma.pricelistCache.upsert({
    where: { cmd },
    create: { cmd, data, meta },
    update: { data, meta },
  });
}

// --- Game ID Check Cache ---
async function getGameIdCache(gameId, customerNo) {
  if (!gameId || !customerNo) return null;
  return prisma.gameIdCache.findUnique({
    where: {
      gameId_customerNo: {
        gameId: String(gameId),
        customerNo: String(customerNo),
      },
    },
  });
}

async function getGameIdCacheBySku(skuUsed, customerNo) {
  if (!skuUsed || !customerNo) return null;
  return prisma.gameIdCache.findFirst({
    where: {
      skuUsed: String(skuUsed),
      customerNo: String(customerNo),
    },
    orderBy: { updatedAt: 'desc' },
  });
}

async function saveGameIdCache({
  gameId,
  customerNo,
  nickname,
  status,
  rc,
  message,
  sn,
  skuUsed,
  raw,
}) {
  return prisma.gameIdCache.upsert({
    where: {
      gameId_customerNo: {
        gameId: String(gameId),
        customerNo: String(customerNo),
      },
    },
    create: {
      gameId: String(gameId),
      customerNo: String(customerNo),
      nickname: nickname || null,
      status: String(status || 'Sukses'),
      rc: rc || null,
      message: String(message || ''),
      sn: sn || null,
      skuUsed: String(skuUsed || ''),
      raw: raw ?? null,
    },
    update: {
      nickname: nickname || null,
      status: String(status || 'Sukses'),
      rc: rc || null,
      message: String(message || ''),
      sn: sn || null,
      skuUsed: String(skuUsed || ''),
      raw: raw ?? null,
    },
  });
}

// --- Membership Requests & Admin Member Update ---
async function listMembershipRequests({ buyerId } = {}) {
  return prisma.membershipRequest.findMany({
    where: buyerId ? { buyerId } : undefined,
    orderBy: { createdAt: 'desc' },
  });
}

async function createMembershipRequest(data) {
  return prisma.membershipRequest.create({ data });
}

async function approveMembershipRequest(id, adminUsername = 'admin') {
  return prisma.$transaction(async (tx) => {
    const reqRow = await tx.membershipRequest.findUnique({ where: { id: String(id) } });
    if (!reqRow || reqRow.status !== 'Pending') return null;
    const upd = await tx.membershipRequest.updateMany({
      where: { id: reqRow.id, status: 'Pending' },
      data: { status: 'Approved' },
    });
    if (upd.count === 0) return null;
    const updatedReq = await tx.membershipRequest.findUnique({ where: { id: reqRow.id } });
    const updatedBuyer = await tx.buyer.update({
      where: { id: reqRow.buyerId },
      data: { membershipTier: reqRow.targetTier },
    });
    await tx.auditLog.create({
      data: {
        actorRole: 'ADMIN',
        actorName: String(adminUsername || 'admin'),
        action: 'MEMBERSHIP_APPROVED',
        targetType: 'BUYER',
        targetId: reqRow.buyerId,
        oldValue: { requestId: reqRow.id },
        newValue: { membershipTier: reqRow.targetTier, amount: reqRow.amount },
      },
    });
    return { request: updatedReq, buyer: updatedBuyer };
  });
}

async function rejectMembershipRequest(id) {
  const reqRow = await prisma.membershipRequest.findUnique({ where: { id: String(id) } });
  if (!reqRow || reqRow.status !== 'Pending') return null;
  return prisma.membershipRequest.update({
    where: { id: reqRow.id },
    data: { status: 'Rejected' },
  });
}

// --- Gift Cards ---
function generateGiftCardCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const crypto = require('crypto');
  const part = () => {
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += chars[crypto.randomInt(0, chars.length)];
    }
    return out;
  };
  return `TOM-${part()}-${part()}-${part()}`;
}

async function listGiftCards({ buyerId } = {}) {
  return prisma.giftCard.findMany({
    where: buyerId ? { buyerId } : undefined,
    orderBy: { createdAt: 'desc' },
  });
}

async function createGiftCard({ id, buyerId, buyerUsername, amount, paymentMethod, status = 'Pending' }) {
  const code = status === 'Approved' ? generateGiftCardCode() : null;
  return prisma.giftCard.create({
    data: {
      id: String(id),
      code,
      buyerId: buyerId || null,
      buyerUsername: String(buyerUsername || ''),
      amount: Math.round(Number(amount || 0)),
      paymentMethod: String(paymentMethod || 'QRIS'),
      status: String(status),
    },
  });
}

async function approveGiftCard(id, adminUsername = 'admin') {
  return prisma.$transaction(async (tx) => {
    const gc = await tx.giftCard.findUnique({ where: { id: String(id) } });
    if (!gc || gc.status !== 'Pending') return null;
    const code = gc.code || generateGiftCardCode();
    const upd = await tx.giftCard.updateMany({
      where: { id: gc.id, status: 'Pending' },
      data: { status: 'Approved', code },
    });
    if (upd.count === 0) return null;
    const updated = await tx.giftCard.findUnique({ where: { id: gc.id } });
    await tx.auditLog.create({
      data: {
        actorRole: 'ADMIN',
        actorName: String(adminUsername || 'admin'),
        action: 'GIFT_CARD_APPROVED',
        targetType: 'GIFT_CARD',
        targetId: gc.id,
        newValue: { amount: gc.amount, buyerUsername: gc.buyerUsername },
      },
    });
    return updated;
  });
}

async function rejectGiftCard(id) {
  const gc = await prisma.giftCard.findUnique({ where: { id: String(id) } });
  if (!gc || gc.status !== 'Pending') return null;
  return prisma.giftCard.update({
    where: { id: gc.id },
    data: { status: 'Rejected' },
  });
}

async function redeemGiftCardAtomic({ code, buyerId, buyerUsername }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return { error: 'INVALID_CODE' };
  return prisma.$transaction(async (tx) => {
    const found = await tx.giftCard.findUnique({ where: { code: cleanCode } });
    if (!found) return { error: 'NOT_FOUND' };
    if (found.status === 'Redeemed') return { error: 'ALREADY_REDEEMED' };
    if (found.status !== 'Approved') return { error: 'NOT_APPROVED' };

    const updatedCount = await tx.giftCard.updateMany({
      where: { id: found.id, status: 'Approved' },
      data: {
        status: 'Redeemed',
        redeemedById: buyerId,
        redeemedByUsername: String(buyerUsername || ''),
        redeemedAt: new Date(),
      },
    });
    if (!updatedCount || updatedCount.count === 0) {
      return { error: 'ALREADY_REDEEMED' };
    }

    const buyer = await tx.buyer.update({
      where: { id: buyerId },
      data: { balance: { increment: found.amount } },
    });

    await tx.auditLog.create({
      data: {
        actorRole: 'BUYER',
        actorName: String(buyerUsername || buyerId),
        action: 'GIFT_CARD_REDEEMED',
        targetType: 'GIFT_CARD',
        targetId: found.id,
        newValue: { amount: found.amount, newBalance: buyer.balance },
      },
    });

    return { ok: true, amount: found.amount, buyer };
  });
}

function normalizeDropdownOptions(val) {
  if (Array.isArray(val)) {
    return val.map((x) => String(x || '').trim()).filter(Boolean);
  }
  return String(val || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
}

// --- Custom Non-Digiflazz Games ---
async function createCustomGame({
  id,
  name,
  shortName,
  publisher = 'Tomsky Shop',
  category = 'Lainnya',
  inputMode = 'via_login',
  helperText = '',
  idLabel,
  serverLabel = '',
  extraLabel = '',
  thumbnail = '',
  defaultCheckSku = '',
  customerNoFormat = '',
  dropdownLabel = '',
  dropdownOptions = [],
  dropdown2Label = '',
  dropdown2Options = [],
}) {
  const cleanId = String(id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  if (!cleanId) throw new Error('ID Game tidak valid');

  const isViaLogin = inputMode === 'via_login';
  const cleanMode = isViaLogin ? 'via_login' : 'id_server';
  const cleanCheckSku = String(defaultCheckSku || '').trim();
  const cleanFmt = String(customerNoFormat || (serverLabel ? 'concat' : 'id_only')).trim();
  const cleanExtra = String(extraLabel || '').trim();
  const inputFields = {
    isCustomGame: true,
    isManualGame: true,
    inputMode: cleanMode,
    shortName: String(shortName || name).trim(),
    publisher: String(publisher || 'Tomsky Shop').trim(),
    category: String(category || 'Lainnya').trim(),
    badge: isViaLogin ? 'Via Login' : cleanCheckSku ? 'Cek ID' : 'Manual',
    needsServer: !isViaLogin && Boolean(serverLabel),
    needsPassword: isViaLogin,
    needsExtra: Boolean(cleanExtra),
    idLabel: String(idLabel || (isViaLogin ? 'Email / Akun Login' : 'User ID')).trim(),
    serverLabel: String(serverLabel || '').trim(),
    extraLabel: cleanExtra,
    helperText: String(helperText || '').trim(),
    defaultCheckSku: cleanCheckSku,
    customerNoFormat: cleanFmt,
    dropdownLabel: String(dropdownLabel || '').trim(),
    dropdownOptions: normalizeDropdownOptions(dropdownOptions),
    dropdown2Label: String(dropdown2Label || '').trim(),
    dropdown2Options: normalizeDropdownOptions(dropdown2Options),
  };

  return prisma.game.create({
    data: {
      id: cleanId,
      name: String(name).trim(),
      slug: cleanId,
      thumbnail: String(thumbnail || '').trim() || null,
      input_fields: inputFields,
      is_active: true,
    },
  });
}

async function updateCustomGame(id, patch = {}) {
  const existing = await prisma.game.findUnique({ where: { id } });
  if (!existing) return { error: 'NOT_FOUND' };
  const prev = existing.input_fields && typeof existing.input_fields === 'object' ? existing.input_fields : {};
  const isViaLogin = (patch.inputMode || prev.inputMode) === 'via_login';
  const cleanMode = isViaLogin ? 'via_login' : 'id_server';
  const cleanName = patch.name !== undefined ? String(patch.name).trim() : existing.name;
  const cleanServer = patch.serverLabel !== undefined ? String(patch.serverLabel).trim() : String(prev.serverLabel || '');
  const cleanExtra = patch.extraLabel !== undefined ? String(patch.extraLabel).trim() : String(prev.extraLabel || '');
  const cleanCheckSku = patch.defaultCheckSku !== undefined ? String(patch.defaultCheckSku).trim() : String(prev.defaultCheckSku || '');
  const cleanFmt = patch.customerNoFormat !== undefined
    ? String(patch.customerNoFormat).trim()
    : String(prev.customerNoFormat || (cleanServer ? 'concat' : 'id_only'));

  const nextInputFields = {
    ...prev,
    adminEdited: true,
    inputMode: cleanMode,
    shortName: String(patch.shortName || cleanName || prev.shortName || existing.name).trim(),
    publisher: patch.publisher !== undefined ? String(patch.publisher || 'Tomsky Shop').trim() : prev.publisher,
    category: patch.category !== undefined ? String(patch.category || 'Lainnya').trim() : prev.category,
    badge: prev.isAutoDigiflazzGame ? (prev.badge || 'Baru') : isViaLogin ? 'Via Login' : cleanCheckSku ? 'Cek ID' : 'Manual',
    needsServer: !isViaLogin && Boolean(cleanServer),
    needsPassword: isViaLogin,
    needsExtra: Boolean(cleanExtra),
    idLabel: patch.idLabel !== undefined
      ? String(patch.idLabel || (isViaLogin ? 'Email / Akun Login' : 'User ID')).trim()
      : prev.idLabel,
    serverLabel: cleanServer,
    extraLabel: cleanExtra,
    helperText: patch.helperText !== undefined ? String(patch.helperText).trim() : String(prev.helperText || ''),
    defaultCheckSku: cleanCheckSku,
    customerNoFormat: cleanFmt,
    dropdownLabel: patch.dropdownLabel !== undefined ? String(patch.dropdownLabel || '').trim() : String(prev.dropdownLabel || ''),
    dropdownOptions: patch.dropdownOptions !== undefined ? normalizeDropdownOptions(patch.dropdownOptions) : normalizeDropdownOptions(prev.dropdownOptions),
    dropdown2Label: patch.dropdown2Label !== undefined ? String(patch.dropdown2Label || '').trim() : String(prev.dropdown2Label || ''),
    dropdown2Options: patch.dropdown2Options !== undefined ? normalizeDropdownOptions(patch.dropdown2Options) : normalizeDropdownOptions(prev.dropdown2Options),
  };

  const nextThumb =
    patch.thumbnail !== undefined && !String(patch.thumbnail || '').trim().startsWith('/media/')
      ? String(patch.thumbnail || '').trim() || null
      : existing.thumbnail;

  const game = await prisma.game.update({
    where: { id },
    data: {
      name: cleanName || existing.name,
      thumbnail: nextThumb,
      input_fields: nextInputFields,
      ...(typeof patch.is_active === 'boolean' ? { is_active: patch.is_active } : {}),
    },
  });
  return { ok: true, game };
}

async function deleteCustomGame(id) {
  const existing = await prisma.game.findUnique({ where: { id: String(id) } });
  if (!existing) return { error: 'NOT_FOUND' };
  if (!existing.input_fields?.isCustomGame) return { error: 'BUILTIN_GAME' };
  await prisma.game.delete({ where: { id: existing.id } });
  return { ok: true };
}

// --- AES-256-GCM Encrypted Vault untuk Kredensial Order Via Login ---
function getLoginVaultKey() {
  const crypto = require('crypto');
  const raw =
    process.env.LOGIN_VAULT_SECRET ||
    process.env.ADMIN_JWT_SECRET ||
    process.env.ADMIN_PASSWORD ||
    process.env.DATABASE_URL ||
    'tomsky-vault-fallback';
  return crypto.createHash('sha256').update(String(raw)).digest();
}

function encryptLoginVault(payloadObj) {
  const crypto = require('crypto');
  const key = getLoginVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payloadObj);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

function decryptLoginVault(vault) {
  if (!vault || !vault.iv || !vault.tag || !vault.data) return null;
  const crypto = require('crypto');
  const key = getLoginVaultKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(vault.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(vault.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(vault.data, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8'));
}

function maskEmailForDisplay(input) {
  const s = String(input || '').trim();
  if (!s) return '***';
  const atIdx = s.indexOf('@');
  if (atIdx > 1) {
    const local = s.slice(0, atIdx);
    const domain = s.slice(atIdx);
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***${domain}`;
  }
  return `${s.slice(0, 2)}***`;
}

async function saveQrisPaymentMeta(id, meta) {
  const cfg = await getConfig();
  const prev = cfg.qrisPaymentMeta && typeof cfg.qrisPaymentMeta === 'object' ? cfg.qrisPaymentMeta : {};
  const cutoff = Date.now() - 48 * 60 * 60 * 1000;
  const next = {};
  for (const [k, v] of Object.entries(prev)) {
    if (v && Number(v.createdAt || 0) >= cutoff) {
      next[k] = v;
    }
  }
  next[String(id)] = {
    totalTransfer: Number(meta?.totalTransfer || 0),
    uniqueCode: Number(meta?.uniqueCode || 0),
    createdAt: Date.now(),
  };
  await saveConfig({ qrisPaymentMeta: next });
}

async function getQrisPaymentMeta(id) {
  const cfg = await getConfig();
  const map = cfg.qrisPaymentMeta && typeof cfg.qrisPaymentMeta === 'object' ? cfg.qrisPaymentMeta : {};
  return map[String(id)] || null;
}

module.exports = {
  IS_SERVERLESS,
  prisma,
  getConfig,
  saveConfig,
  listBuyers,
  findBuyerByToken,
  findBuyerByUsername,
  findBuyerByGoogleOrEmail,
  findBuyerById,
  createBuyer,
  updateBuyer,
  adjustBuyerBalance,
  deductBuyerBalanceIfEnough,
  refundBuyerOrderIfEligible,
  listDeposits,
  findDepositById,
  createDeposit,
  approveDeposit,
  rejectDeposit,
  getSiteSettings,
  getSiteSettingsLight,
  getSiteSettingMediaRaw,
  saveSiteSettings,
  updateGameThumbnail,
  sendTelegramAlert,
  sendFonnteBuyerMessage,
  sendManualOrderToGoogleSheets,
  syncGamesCatalog,
  listGames,
  listGamesLight,
  getGameThumbnailRaw,
  syncProductsToDb,
  recalculateNonCustomProductPrices,
  listAllProducts,
  listAllProductsLight,
  getProductImageRaw,
  createManualProduct,
  updateProductById,
  deleteManualProductById,
  findProductBySku,
  mapDigiflazzStatusToOrderStatus,
  listTransactions,
  findTransactionByRefId,
  createTransactionRecord,
  updateTransactionRecord,
  listWebhooks,
  createWebhookLog,
  clearWebhooks,
  getPricelistCache,
  setPricelistCache,
  getGameIdCache,
  getGameIdCacheBySku,
  saveGameIdCache,
  PAYMENT_ACCOUNTS,
  expireStaleBuyerOrders,
  countPendingManualOrders,
  saveOrderProof,
  getOrderProofRaw,
  adminConfirmPaymentAtomic,
  adminRejectPaymentAtomic,
  acquireSupplierDispatchLock,
  listAuditLogs,
  createAuditLog,
  getDailyReport,
  listMembershipRequests,
  createMembershipRequest,
  approveMembershipRequest,
  rejectMembershipRequest,
  listGiftCards,
  createGiftCard,
  approveGiftCard,
  rejectGiftCard,
  redeemGiftCardAtomic,
  createCustomGame,
  updateCustomGame,
  deleteCustomGame,
  encryptLoginVault,
  decryptLoginVault,
  maskEmailForDisplay,
  saveQrisPaymentMeta,
  getQrisPaymentMeta,
  upsertOchiStoreProduct,
};
