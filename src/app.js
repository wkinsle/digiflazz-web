const express = require('express');
const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const {
  IS_SERVERLESS,
  prisma,
  getConfig,
  saveConfig,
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
  listBuyers,
  findBuyerByToken,
  findBuyerByUsername,
  findBuyerByGoogleOrEmail,
  createBuyer,
  updateBuyer,
  adjustBuyerBalance,
  deductBuyerBalanceIfEnough,
  refundBuyerOrderIfEligible,
  listDeposits,
  createDeposit,
  approveDeposit,
  rejectDeposit,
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
  createCustomGame,
  updateCustomGame,
  deleteCustomGame,
  encryptLoginVault,
  decryptLoginVault,
  maskEmailForDisplay,
  saveQrisPaymentMeta,
  getQrisPaymentMeta,
  upsertOchiStoreProduct,
} = require('./storage');
const {
  GAMES_CATALOG,
  formatCustomerNo,
  isCheckNicknameProduct,
  matchProductToGame,
} = require('./gamesCatalog');
const {
  cekSaldo,
  fetchPriceList,
  createTransaction,
  requestDeposit,
} = require('./digiflazz');
const { createIpaymuPayment, checkIpaymuTransaction } = require('./ipaymu');
const {
  ochiBalance,
  ochiProducts,
  ochiVariants,
  ochiCheckout,
  ochiOrderStatus,
} = require('./ochistore');
const QRCode = require('qrcode');
const { buildDynamic: buildDynamicQris, isValid: isValidQris } = require('./qris');
const { DEFAULT_DROPDOWN_TEMPLATES } = require('./dropdownTemplates');

const app = express();

// SSE clients for real-time webhook updates (localhost)
const sseClients = new Set();

function broadcastWebhook(eventRecord) {
  const payload = `data: ${JSON.stringify(eventRecord)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

// Capture raw body for exact HMAC-SHA1 verification on webhook routes
app.use(
  express.json({
    limit: '10mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: false }));

// Di Netlify Functions, serverless-http menaruh body mentah (Buffer) di req.body
// dan express.json() (body-parser 2) melewatinya. Parse manual agar req.body terisi.
app.use((req, _res, next) => {
  if (Buffer.isBuffer(req.body)) {
    const buf = req.body;
    const type = String(req.headers['content-type'] || '').toLowerCase();
    if (type.includes('application/json')) {
      req.rawBody = buf;
      try {
        req.body = buf.length ? JSON.parse(buf.toString('utf8')) : {};
      } catch {
        req.body = {};
      }
    } else if (type.includes('application/x-www-form-urlencoded')) {
      req.rawBody = buf;
      req.body = Object.fromEntries(new URLSearchParams(buf.toString('utf8')));
    }
  }
  next();
});

// Normalize Netlify Functions base path if present
app.use((req, _res, next) => {
  if (req.url.startsWith('/.netlify/functions/api')) {
    req.url = req.url.replace('/.netlify/functions/api', '') || '/';
    if (!req.url.startsWith('/api') && !req.url.startsWith('/webhook') && !req.url.startsWith('/media')) {
      req.url = '/api' + (req.url.startsWith('/') ? req.url : '/' + req.url);
    }
  }
  next();
});

app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  next();
});

if (!IS_SERVERLESS) {
  app.use(
    express.static(path.join(__dirname, '..', 'public'), {
      setHeaders: (res, filePath) => {
        if (/\.(html|js|css)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
      },
    })
  );
}

function getBuyerMembershipDiscount(buyer, cfg) {
  const tier = String(buyer?.membershipTier || 'regular').toLowerCase();
  if (!tier || tier === 'regular') return 0;
  const tierCfg = cfg?.membershipConfig?.[tier];
  if (tierCfg && tierCfg.discountPercent !== undefined) {
    return Math.max(0, Number(tierCfg.discountPercent) || 0);
  }
  if (tier === 'tom') return 1;
  if (tier === 'tomtom') return 2;
  if (tier === 'tomtomtom') return 3;
  return 0;
}

function calculateSellingPrice(basePrice, cfg, discountPercent = 0) {
  const price = Number(basePrice) || 0;
  const val = Number(cfg.profitMarginValue) || 0;
  const disc = Math.max(0, Number(discountPercent) || 0);
  if (cfg.profitMarginType === 'fixed') {
    const baseSell = Math.max(0, Math.round(price + val));
    if (disc <= 0) return baseSell;
    const discounted = Math.round(baseSell * (1 - disc / 100));
    return price > 0 ? Math.max(price + 1, discounted) : Math.max(0, discounted);
  }
  const effectiveMargin = Math.max(0, val - disc);
  return Math.max(0, Math.round(price + (price * effectiveMargin) / 100));
}

function autoDetectCheckSkuForGame(game, prepaidList) {
  if (!Array.isArray(prepaidList)) return null;
  let found = prepaidList.find(
    (item) => matchProductToGame(item, game) && isCheckNicknameProduct(item)
  );
  if (
    !found &&
    (game?.id === 'mlbb-gift-skin' ||
      /mobile legends|mlbb/i.test(String(game?.name || '')))
  ) {
    const mlGame = GAMES_CATALOG.find((g) => g.id === 'mobile-legends');
    if (mlGame) {
      found = prepaidList.find(
        (item) => matchProductToGame(item, mlGame) && isCheckNicknameProduct(item)
      );
    }
  }
  return found ? found.buyer_sku_code : null;
}

function extractNicknameFromDigiflazz(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.customer_name) return String(data.customer_name).trim();
  const sn = String(data.sn || '').trim();
  if (sn && !/^[0-9a-f-]{16,}$/i.test(sn)) {
    // Format umum provider: "User ID ... Zone ... / Username Baby Blue." atau "Nickname: XYZ"
    const labeled = sn.match(/(?:username|nickname|nick|nama)\s*[:=]?\s*([^/|\n]+?)(?:\s*\.?\s*$)/i);
    if (labeled && labeled[1]) return labeled[1].trim();
    // Format lain: "NICKNAME / ..." atau "NICKNAME"
    const cleaned = sn.split('/')[0].trim();
    if (cleaned) return cleaned;
  }
  const msg = String(data.message || '').trim();
  const match = msg.match(/(?:nickname|username|nama)\s*[:=]\s*([^\n,;]+)/i);
  if (match && match[1]) return match[1].trim();
  return null;
}

// --- Health & Environment Info ---
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    version: '1.3',
    runtime: IS_SERVERLESS ? 'netlify-functions' : 'localhost-express',
    timestamp: new Date().toISOString(),
  });
});

// --- Admin Auth (Username & Password + Signed Token) ---
function getAdminTokenSecret(cfg) {
  return process.env.ADMIN_JWT_SECRET || crypto
    .createHash('sha256')
    .update(`${cfg.adminUsername || 'admin'}:${cfg.adminPassword || ''}:${cfg.apiKey || 'digiflazz'}`)
    .digest('hex');
}

function signAdminToken(username, cfg, rememberMe = false) {
  const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const payload = Buffer.from(
    JSON.stringify({ username, role: 'OWNER', exp: Date.now() + ttlMs })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAdminTokenSecret(cfg))
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

async function requireAdminToken(req, res, next) {
  const token = (req.get('x-admin-token') || '').trim();
  if (!token || !token.includes('.')) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: Admin wajib login.' });
  }
  const [payloadB64, sig] = token.split('.');
  const cfg = await getConfig();
  const expectedSig = crypto
    .createHmac('sha256', getAdminTokenSecret(cfg))
    .update(payloadB64)
    .digest('base64url');
  if (sig !== expectedSig) {
    return res.status(401).json({ ok: false, error: 'Token Admin tidak valid.' });
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Date.now()) {
      return res.status(401).json({ ok: false, error: 'Sesi Admin telah berakhir. Silakan login ulang.' });
    }
    req.admin = parsed;
    return next();
  } catch {
    return res.status(401).json({ ok: false, error: 'Token Admin rusak.' });
  }
}

app.post('/api/admin/login', async (req, res) => {
  const cfg = await getConfig();
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '').trim();
  const validUser = String(cfg.adminUsername || 'admin');
  const validPass = String(cfg.adminPassword || '');

  if (!username || !password || !validPass || username !== validUser || password !== validPass) {
    return res.status(401).json({
      ok: false,
      error: 'Username atau Password Admin salah.',
    });
  }
  const rememberMe = Boolean(req.body?.rememberMe);
  const adminToken = signAdminToken(validUser, cfg, rememberMe);
  return res.json({
    ok: true,
    message: 'Login Admin berhasil.',
    adminToken,
    rememberMe,
    admin: { username: validUser, role: 'OWNER' },
  });
});

app.get('/api/admin/me', requireAdminToken, (req, res) => {
  return res.json({
    ok: true,
    admin: { username: req.admin.username, role: req.admin.role, exp: req.admin.exp },
  });
});

// --- Buyer Helpers & Auth ---
function hashPasswordLegacy(pw) {
  return crypto.createHash('sha256').update(String(pw)).digest('hex');
}

async function verifyBuyerPassword(plain, storedHash) {
  if (!storedHash) return false;
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$')) {
    return bcrypt.compare(String(plain), storedHash);
  }
  return storedHash === hashPasswordLegacy(plain);
}

async function getBuyerFromReq(req) {
  const auth = req.get('Authorization') || '';
  const token = auth.startsWith('Bearer ')
    ? auth.slice(7).trim()
    : (req.get('x-buyer-token') || '').trim();
  if (!token) return null;
  const buyer = await findBuyerByToken(token);
  if (!buyer) return null;
  const cfg = await getConfig();
  if (cfg.bannedBuyers?.[buyer.id]) return null;
  return buyer;
}

function sanitizeBuyer(b) {
  if (!b) return null;
  return {
    id: b.id,
    name: b.name,
    username: b.username,
    email: b.email || '',
    whatsapp: b.whatsapp || '',
    balance: Number(b.balance || 0),
    membershipTier: b.membershipTier || 'regular',
    createdAt: b.createdAt,
  };
}

async function verifyTurnstileToken(token, remoteIp) {
  const secret = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) return true;
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return false;
  try {
    const body = new URLSearchParams();
    body.set('secret', secret);
    body.set('response', cleanToken);
    if (remoteIp) body.set('remoteip', String(remoteIp));
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = await res.json();
    return Boolean(json?.success);
  } catch {
    return false;
  }
}

app.post('/api/buyer/register', async (req, res) => {
  const { name, username, whatsapp, password, turnstileToken } = req.body || {};
  if (process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY) {
    const tsOk = await verifyTurnstileToken(turnstileToken, req.ip);
    if (!tsOk) {
      return res.status(400).json({
        ok: false,
        error: 'Verifikasi "Saya bukan robot" gagal atau belum dicentang.',
      });
    }
  }
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  const cleanPass = String(password || '').trim();

  if (!cleanName || !cleanUser || !cleanPass) {
    return res.status(400).json({
      ok: false,
      error: 'Nama, Username, dan Password wajib diisi.',
    });
  }
  if (cleanPass.length < 4) {
    return res.status(400).json({
      ok: false,
      error: 'Password minimal 4 karakter.',
    });
  }

  const existingBuyer = await findBuyerByUsername(cleanUser);
  if (existingBuyer) {
    return res.status(409).json({
      ok: false,
      error: 'Username sudah terdaftar. Silakan login.',
    });
  }

  const passwordHash = await bcrypt.hash(cleanPass, 10);
  const newBuyer = await createBuyer({
    id: crypto.randomUUID(),
    name: cleanName,
    username: cleanUser,
    whatsapp: String(whatsapp || '').trim(),
    passwordHash,
    balance: 0,
    token: crypto.randomBytes(24).toString('hex'),
  });

  return res.json({
    ok: true,
    token: newBuyer.token,
    buyer: sanitizeBuyer(newBuyer),
  });
});

app.post('/api/buyer/login', async (req, res) => {
  const { username, password, turnstileToken } = req.body || {};
  if (process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY) {
    const tsOk = await verifyTurnstileToken(turnstileToken, req.ip);
    if (!tsOk) {
      return res.status(400).json({
        ok: false,
        error: 'Verifikasi "Saya bukan robot" gagal atau belum dicentang.',
      });
    }
  }
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanPass = String(password || '').trim();

  const [buyer, cfgCheck] = await Promise.all([
    findBuyerByUsername(cleanUser),
    getConfigCached(),
  ]);
  if (!buyer) {
    return res.status(401).json({
      ok: false,
      error: 'Username atau Password Buyer salah.',
    });
  }

  if (buyer.lockedUntil && new Date(buyer.lockedUntil) > new Date()) {
    return res.status(429).json({
      ok: false,
      error: 'Akun dikunci sementara 15 menit karena terlalu banyak gagal login.',
    });
  }

  const isPassValid = await verifyBuyerPassword(cleanPass, buyer.passwordHash);
  if (!isPassValid) {
    const nextFails = Number(buyer.failedLogins || 0) + 1;
    await updateBuyer(buyer.id, {
      failedLogins: nextFails,
      lockedUntil: nextFails >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
    });
    return res.status(401).json({
      ok: false,
      error: 'Username atau Password Buyer salah.',
    });
  }

  const banInfo = cfgCheck.bannedBuyers?.[buyer.id];
  if (banInfo) {
    return res.status(403).json({
      ok: false,
      error: `Akun Anda diblokir (BANNED) oleh Admin. Alasan: ${banInfo.reason || 'Pelanggaran / Eksploitasi sistem'}.`,
    });
  }

  const needsBcryptUpgrade =
    !buyer.passwordHash.startsWith('$2a$') && !buyer.passwordHash.startsWith('$2b$');
  const needsUpdate =
    !buyer.token ||
    needsBcryptUpgrade ||
    Number(buyer.failedLogins || 0) > 0 ||
    Boolean(buyer.lockedUntil);

  let updatedBuyer = buyer;
  if (needsUpdate) {
    const token = buyer.token || crypto.randomBytes(24).toString('hex');
    const upgradedHash = needsBcryptUpgrade
      ? await bcrypt.hash(cleanPass, 10)
      : buyer.passwordHash;
    updatedBuyer = await updateBuyer(buyer.id, {
      token,
      passwordHash: upgradedHash,
      failedLogins: 0,
      lockedUntil: null,
    });
  }

  return res.json({
    ok: true,
    token: updatedBuyer.token,
    buyer: sanitizeBuyer(updatedBuyer),
  });
});

// --- Buyer Login via Google Identity Services (ID Token) ---
app.post('/api/buyer/google-login', async (req, res) => {
  try {
    const credential = String(req.body?.credential || '').trim();
    if (!credential) {
      return res.status(400).json({ ok: false, error: 'Google credential wajib diisi.' });
    }

    const cfg = await getConfig();
    if (!cfg.googleClientId) {
      return res.status(400).json({
        ok: false,
        error: 'Login Google belum dikonfigurasi (Google Client ID belum diisi oleh Admin).',
      });
    }

    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    const info = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || info.aud !== cfg.googleClientId || !info.email) {
      return res.status(401).json({
        ok: false,
        error: 'Token Google tidak valid atau tidak cocok dengan Client ID.',
      });
    }
    if (info.email_verified !== 'true' && info.email_verified !== true) {
      return res.status(403).json({
        ok: false,
        error: 'Email Google Anda belum terverifikasi.',
      });
    }

    const email = String(info.email).toLowerCase();
    const googleId = String(info.sub);
    let buyer = await findBuyerByGoogleOrEmail({ googleId, email });

    if (!buyer) {
      const baseSlug = email.split('@')[0].replace(/[^a-z0-9_]/gi, '').toLowerCase() || 'user';
      const uniqueUser = `${baseSlug}_${crypto.randomBytes(2).toString('hex')}`;
      const randomPassHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);
      buyer = await createBuyer({
        id: crypto.randomUUID(),
        name: String(info.name || baseSlug).trim(),
        username: uniqueUser,
        email,
        googleId,
        whatsapp: '',
        passwordHash: randomPassHash,
        balance: 0,
        token: crypto.randomBytes(24).toString('hex'),
      });
    } else {
      const cfgCheck = await getConfig();
  const banInfo = cfgCheck.bannedBuyers?.[buyer.id];
  if (banInfo) {
    return res.status(403).json({
      ok: false,
      error: `Akun Anda diblokir (BANNED) oleh Admin. Alasan: ${banInfo.reason || 'Pelanggaran / Eksploitasi sistem'}.`,
    });
  }

  const token = buyer.token || crypto.randomBytes(24).toString('hex');
      buyer = await updateBuyer(buyer.id, {
        googleId: buyer.googleId || googleId,
        email: buyer.email || email,
        token,
      });
    }

    const banInfo = cfg.bannedBuyers?.[buyer.id];
    if (banInfo) {
      return res.status(403).json({
        ok: false,
        error: `Akun Anda diblokir (BANNED) oleh Admin. Alasan: ${banInfo.reason || 'Pelanggaran / Eksploitasi sistem'}.`,
      });
    }

    return res.json({
      ok: true,
      token: buyer.token,
      buyer: sanitizeBuyer(buyer),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Gagal memverifikasi login Google: ${err.message}`,
    });
  }
});

function sanitizeTxForBuyer(tx) {
  if (!tx) return null;
  const orderSt = String(tx.order_status || '').toUpperCase();
  const flowSt = String(tx.flow_status || '').toUpperCase();
  const rawSt = String(tx.status || '').toLowerCase();

  let buyerStatus = 'Pending';
  if (orderSt === 'SUCCESS' || flowSt === 'SUCCESS' || rawSt === 'sukses') {
    buyerStatus = 'Sukses';
  } else if (
    orderSt === 'FAILED' ||
    flowSt === 'FAILED' ||
    flowSt === 'REFUNDED' ||
    rawSt.includes('gagal') ||
    rawSt.includes('ditolak') ||
    rawSt.includes('kadaluarsa')
  ) {
    buyerStatus = 'Gagal';
  }

  return {
    id: tx.id,
    ref_id: tx.ref_id || tx.provider_ref_id,
    provider_ref_id: tx.provider_ref_id || tx.ref_id,
    invoice_number: tx.invoice_number,
    gameId: tx.gameId,
    gameName: tx.gameName,
    buyer_sku_code: tx.buyer_sku_code,
    product_name: tx.product_name,
    customer_no: tx.customer_no || tx.target_account,
    verifiedNickname: tx.verifiedNickname || null,
    sell_price: Number(tx.sell_price ?? tx.amount ?? 0),
    unique_code: Number(tx.unique_code || 0),
    total_transfer: Number(tx.total_transfer || tx.amount || 0),
    payment_method: tx.payment_method,
    payment_status: tx.payment_status || 'PENDING',
    bank_channel: tx.bank_channel,
    flow_status: tx.flow_status,
    expires_at: tx.expires_at || null,
    buyerContact: tx.buyerContact || '',
    hasProof: Boolean(tx.proof_data || tx.proof_mime),
    paymentUrl: tx.raw?.ipaymu?.url || '',
    dynamicQrImage: tx.raw?.dynamicQris?.qrImage || '',
    hasQrisAutoCheck: Boolean(
      process.env.SHOPEEPAY_DETECTOR_URL && process.env.SHOPEEPAY_DETECTOR_API_KEY
    ),
    refundedToWallet: flowSt === 'REFUNDED',
    status: buyerStatus,
    sn: buyerStatus === 'Sukses' ? tx.sn || '' : '',
    message: '',
    rc: null,
    createdAt: tx.createdAt || tx.created_at,
  };
}

async function syncPendingPaidTransactions(txs, cfg) {
  const username = String(cfg?.username || '').trim();
  const apiKey = String(cfg?.apiKey || '').trim();
  if (!username || !apiKey || !Array.isArray(txs) || txs.length === 0) return false;

  const allProds = await listAllProducts();
  const manualSkuSet = new Set(
    (allProds || [])
      .filter((p) => p.provider_type === 'MANUAL')
      .map((p) => p.sku_code)
  );

  const cutoffMs = Date.now() - 48 * 60 * 60 * 1000;
  const pendingPaid = txs
    .filter((t) => {
      const flow = String(t.flow_status || '').toUpperCase();
      const ord = String(t.order_status || '').toUpperCase();
      const stLower = String(t.status || '').toLowerCase();
      const createdMs = new Date(t.createdAt || t.created_at || 0).getTime();
      const isManual =
        manualSkuSet.has(t.buyer_sku_code) ||
        stLower.includes('manual') ||
        Boolean(t.raw?.loginVault);
      return (
        !isManual &&
        flow === 'PROCESSING' &&
        ord === 'PROCESSING' &&
        t.buyer_sku_code &&
        t.customer_no &&
        createdMs >= cutoffMs
      );
    })
    .slice(0, 5);

  if (pendingPaid.length === 0) return false;

  let changed = false;
  await Promise.all(
    pendingPaid.map(async (tx) => {
      try {
        const txKey = tx.testing && cfg.devApiKey ? cfg.devApiKey.trim() : apiKey;
        const upstream = await createTransaction({
          username,
          apiKey: txKey,
          buyer_sku_code: tx.buyer_sku_code,
          customer_no: tx.customer_no,
          ref_id: tx.ref_id || tx.provider_ref_id,
          testing: Boolean(tx.testing),
        });
        const data = upstream.json?.data || {};
        if (!data.status) return;
        const nextStatus = data.status;
        const mappedOrderStatus = mapDigiflazzStatusToOrderStatus(nextStatus);
        const nextFlowStatus =
          mappedOrderStatus === 'SUCCESS'
            ? 'SUCCESS'
            : mappedOrderStatus === 'FAILED'
              ? 'FAILED'
              : tx.flow_status;

        if (
          mappedOrderStatus !== tx.order_status ||
          (data.sn && data.sn !== tx.sn) ||
          nextStatus !== tx.status
        ) {
          const guard = await prisma.transaction.updateMany({
            where: { provider_ref_id: tx.provider_ref_id, flow_status: 'PROCESSING' },
            data: {
              flow_status: nextFlowStatus,
              status: nextStatus,
              order_status: mappedOrderStatus,
              rc: data.rc || tx.rc,
              message: data.message || tx.message,
              sn: data.sn || tx.sn,
              buyer_last_saldo: data.buyer_last_saldo ?? tx.buyer_last_saldo,
              completed_at: nextFlowStatus === 'SUCCESS' ? new Date() : tx.completed_at,
              raw: upstream.json,
            },
          });
          if (guard.count > 0 && mappedOrderStatus === 'FAILED') {
            await refundBuyerOrderIfEligible(
              tx.provider_ref_id,
              data.message || nextStatus
            );
          }
          changed = true;
        }
      } catch {
        // Abaikan error per-item agar tidak memblokir halaman riwayat
      }
    })
  );
  return changed;
}

app.get('/api/buyer/me', async (req, res) => {
  let buyer = await getBuyerFromReq(req);
  if (!buyer) {
    return res.status(401).json({ ok: false, error: 'Sesi buyer tidak valid.' });
  }
  if (String(req.query.lite || '') === '1') {
    return res.json({ ok: true, buyer: sanitizeBuyer(buyer) });
  }
  await expireStaleBuyerOrders(buyer.id).catch(() => {});
  const [cfg, deposits, initialTxs, membershipRequests, giftCards] = await Promise.all([
    getConfigCached(),
    listDeposits({ buyerId: buyer.id }),
    listTransactions({ buyerId: buyer.id }),
    listMembershipRequests({ buyerId: buyer.id }),
    listGiftCards({ buyerId: buyer.id }),
  ]);
  let transactions = initialTxs;
  const didSync = await Promise.race([
    syncPendingPaidTransactions(initialTxs, cfg).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 1800)),
  ]);
  if (didSync) {
    const [freshBuyer, freshTxs] = await Promise.all([
      getBuyerFromReq(req),
      listTransactions({ buyerId: buyer.id }),
    ]);
    if (freshBuyer) buyer = freshBuyer;
    transactions = freshTxs;
  }
  return res.json({
    ok: true,
    buyer: sanitizeBuyer(buyer),
    deposits,
    transactions: transactions.map(sanitizeTxForBuyer),
    membershipRequests,
    giftCards: giftCards.map((gc) => ({
      ...gc,
      code: gc.status === 'Approved' || gc.status === 'Redeemed' ? gc.code : null,
    })),
  });
});

// --- Pengaturan Profil & Password Buyer ---
app.patch('/api/buyer/profile', async (req, res) => {
  const buyer = await getBuyerFromReq(req);
  if (!buyer) {
    return res.status(401).json({ ok: false, error: 'Wajib login terlebih dahulu.' });
  }
  if (buyer.username === 'demo_ipaymu') {
    return res.status(403).json({ ok: false, error: 'Akun demo tidak dapat diubah profilnya.' });
  }
  const patch = {};
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    patch.name = req.body.name.trim();
  }
  if (typeof req.body?.whatsapp === 'string') {
    patch.whatsapp = req.body.whatsapp.trim();
  }
  if (typeof req.body?.email === 'string') {
    patch.email = req.body.email.trim() || null;
  }
  try {
    const updated = await updateBuyer(buyer.id, patch);
    return res.json({ ok: true, buyer: sanitizeBuyer(updated) });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err.code === 'P2002' ? 'Email sudah digunakan akun lain.' : `Gagal update profil: ${err.message}`,
    });
  }
});

app.post('/api/buyer/password', async (req, res) => {
  const buyer = await getBuyerFromReq(req);
  if (!buyer) {
    return res.status(401).json({ ok: false, error: 'Wajib login terlebih dahulu.' });
  }
  if (buyer.username === 'demo_ipaymu') {
    return res.status(403).json({ ok: false, error: 'Password akun demo tidak dapat diubah.' });
  }
  const { oldPassword, newPassword } = req.body || {};
  const cleanNew = String(newPassword || '').trim();
  if (cleanNew.length < 6) {
    return res.status(400).json({ ok: false, error: 'Password baru minimal 6 karakter.' });
  }
  if (buyer.passwordHash && buyer.passwordHash !== 'GOOGLE_OAUTH_USER') {
    const match = await bcrypt.compare(String(oldPassword || ''), buyer.passwordHash);
    if (!match) {
      return res.status(400).json({ ok: false, error: 'Password lama salah.' });
    }
  }
  const hash = await bcrypt.hash(cleanNew, 10);
  await updateBuyer(buyer.id, { passwordHash: hash });
  return res.json({ ok: true, message: 'Password berhasil diperbarui.' });
});

// --- Membership Upgrade (Buyer) ---
app.post('/api/buyer/membership/upgrade', async (req, res) => {
  const buyer = await getBuyerFromReq(req);
  if (!buyer) {
    return res.status(401).json({ ok: false, error: 'Wajib login terlebih dahulu.' });
  }
  const targetTier = String(req.body?.targetTier || '').trim().toLowerCase();
  const paymentMethod = String(req.body?.paymentMethod || 'QRIS').trim().toUpperCase();
  const cfg = await getConfig();
  const disabledPayments = Array.isArray(cfg.disabledPayments) ? cfg.disabledPayments : [];
  if (disabledPayments.includes(paymentMethod)) {
    return res.status(400).json({ ok: false, error: `Metode pembayaran ${paymentMethod} sedang dinonaktifkan oleh Admin.` });
  }
  const allowedMethods = ['SALDO_BUYER', ...PAYMENT_ACCOUNTS.map((a) => a.code)];
  if (!allowedMethods.includes(paymentMethod)) {
    return res.status(400).json({ ok: false, error: 'Metode pembayaran tidak valid.' });
  }
  const tierInfo = cfg.membershipConfig?.[targetTier];
  if (!tierInfo || !['tom', 'tomtom', 'tomtomtom'].includes(targetTier)) {
    return res.status(400).json({ ok: false, error: 'Tier membership tidak valid.' });
  }

  const amount = Math.max(0, Math.round(Number(tierInfo.price || 0)));
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ ok: false, error: 'Harga tier membership tidak valid.' });
  }
  const reqId = `MBR-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  if (paymentMethod === 'SALDO_BUYER') {
    if (Number(buyer.balance || 0) < amount) {
      return res.status(400).json({ ok: false, error: 'Saldo Tomsky tidak cukup untuk upgrade membership.' });
    }
    const ok = await deductBuyerBalanceIfEnough(buyer.id, amount);
    if (!ok) {
      return res.status(400).json({ ok: false, error: 'Saldo Tomsky tidak cukup.' });
    }
    const updatedBuyer = await updateBuyer(buyer.id, { membershipTier: targetTier });
    const reqRow = await createMembershipRequest({
      id: reqId,
      buyerId: buyer.id,
      buyerUsername: buyer.username,
      buyerName: buyer.name,
      targetTier,
      amount,
      paymentMethod: 'SALDO_BUYER',
      status: 'Approved',
      note: 'Aktif instan via Saldo Tomsky',
    });
    await createAuditLog({
      actorRole: 'BUYER',
      actorName: buyer.username,
      action: 'MEMBERSHIP_UPGRADED_WALLET',
      targetType: 'BUYER',
      targetId: buyer.id,
      newValue: { targetTier, amount },
    });
    return res.json({
      ok: true,
      activated: true,
      message: `Selamat! Membership Anda aktif di ${tierInfo.name}.`,
      buyer: sanitizeBuyer(updatedBuyer),
      request: reqRow,
    });
  }

  const pendingCount = await prisma.membershipRequest.count({
    where: { buyerId: buyer.id, status: 'Pending' },
  });
  if (paymentMethod !== 'SALDO_BUYER' && pendingCount >= 3) {
    return res.status(429).json({
      ok: false,
      error: 'Maksimal 3 permintaan upgrade menunggu pembayaran. Selesaikan atau tunggu proses sebelumnya.',
    });
  }

  const paymentAccount =
    PAYMENT_ACCOUNTS.find((a) => a.code === paymentMethod) || PAYMENT_ACCOUNTS[0];
  const qrisMeta = await buildQrisPaymentPayload(paymentAccount.code, amount);
  const reqRow = await createMembershipRequest({
    id: reqId,
    buyerId: buyer.id,
    buyerUsername: buyer.username,
    buyerName: buyer.name,
    targetTier,
    amount,
    paymentMethod: paymentAccount.code,
    note: qrisMeta.uniqueCode
      ? `[Kode Unik: +${qrisMeta.uniqueCode} | Total: Rp ${qrisMeta.totalTransfer.toLocaleString('id-ID')}]`
      : '',
    status: 'Pending',
  });
  if (qrisMeta.uniqueCode) {
    await saveQrisPaymentMeta(reqId, {
      totalTransfer: qrisMeta.totalTransfer,
      uniqueCode: qrisMeta.uniqueCode,
    });
  }
  await sendTelegramAlert(
    `👑 <b>PERMINTAAN UPGRADE MEMBERSHIP</b>\nID: <code>${reqId}</code>\nBuyer: @${buyer.username} (${buyer.name})\nTier: <b>${tierInfo.name}</b>\nTotal Transfer: <b>Rp ${qrisMeta.totalTransfer.toLocaleString('id-ID')}</b>\nMetode: ${paymentAccount.label}`
  );
  return res.json({
    ok: true,
    activated: false,
    message: 'Permintaan upgrade dibuat. Silakan scan QRIS / transfer sesuai nominal unik.',
    request: reqRow,
    paymentAccount,
    uniqueCode: qrisMeta.uniqueCode,
    totalTransfer: qrisMeta.totalTransfer,
    dynamicQris: qrisMeta.dynamicQris,
    hasQrisAutoCheck: qrisMeta.hasQrisAutoCheck,
  });
});

// --- Server-Signed Math SVG Captcha + Gift Card Endpoints ---
const usedCaptchaNonces = new Map();
const giftCardRedeemFailMap = new Map();

function pruneCaptchaMaps() {
  const now = Date.now();
  for (const [k, exp] of usedCaptchaNonces.entries()) {
    if (exp < now) usedCaptchaNonces.delete(k);
  }
}

app.get('/api/captcha', async (_req, res) => {
  pruneCaptchaMaps();
  const cfg = await getConfig();
  const a = crypto.randomInt(2, 19);
  const b = crypto.randomInt(1, 15);
  const answer = String(a + b);
  const nonce = crypto.randomBytes(8).toString('hex');
  const exp = Date.now() + 5 * 60 * 1000;
  const secret = getAdminTokenSecret(cfg);
  const payload = Buffer.from(JSON.stringify({ nonce, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${payload}.${answer}`)
    .digest('base64url');
  const captchaToken = `${payload}.${sig}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="44" viewBox="0 0 150 44">
    <rect width="150" height="44" rx="8" fill="#0f172a"/>
    <line x1="8" y1="12" x2="142" y2="34" stroke="#334155" stroke-width="1.5"/>
    <line x1="12" y1="36" x2="138" y2="10" stroke="#1e293b" stroke-width="1.5"/>
    <text x="75" y="29" text-anchor="middle" font-family="monospace" font-size="20" font-weight="bold" fill="#2dd4bf" letter-spacing="2">${a} + ${b} = ?</text>
  </svg>`;
  const svgDataUri = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

  res.json({ ok: true, captchaToken, svgDataUri });
});

function verifyCaptcha(captchaToken, captchaAnswer, cfg) {
  pruneCaptchaMaps();
  const parts = String(captchaToken || '').split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  if (!parsed?.nonce || !parsed?.exp || Date.now() > parsed.exp) return false;
  if (usedCaptchaNonces.has(parsed.nonce)) return false;

  const cleanAns = String(captchaAnswer || '').trim();
  if (!cleanAns) return false;

  const secret = getAdminTokenSecret(cfg);
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${payloadB64}.${cleanAns}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  usedCaptchaNonces.set(parsed.nonce, parsed.exp);
  return true;
}

app.post('/api/buyer/gift-cards', async (req, res) => {
  const buyer = await getBuyerFromReq(req);
  if (!buyer) {
    return res.status(401).json({ ok: false, error: 'Wajib login terlebih dahulu.' });
  }
  const amount = Math.round(Number(req.body?.amount || 0));
  const paymentMethod = String(req.body?.paymentMethod || 'QRIS').trim().toUpperCase();
  if (!Number.isFinite(amount) || amount < 5000 || amount > 10000000) {
    return res.status(400).json({ ok: false, error: 'Nominal Gift Card minimal Rp 5.000 dan maksimal Rp 10.000.000.' });
  }
  const cfg = await getConfig();
  const disabledPayments = Array.isArray(cfg.disabledPayments) ? cfg.disabledPayments : [];
  if (disabledPayments.includes(paymentMethod)) {
    return res.status(400).json({ ok: false, error: `Metode pembayaran ${paymentMethod} sedang dinonaktifkan oleh Admin.` });
  }
  const allowedMethods = ['SALDO_BUYER', ...PAYMENT_ACCOUNTS.map((a) => a.code)];
  if (!allowedMethods.includes(paymentMethod)) {
    return res.status(400).json({ ok: false, error: 'Metode pembayaran tidak valid.' });
  }

  const gcId = `GC-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  if (paymentMethod === 'SALDO_BUYER') {
    if (Number(buyer.balance || 0) < amount) {
      return res.status(400).json({ ok: false, error: 'Saldo Tomsky tidak cukup.' });
    }
    const ok = await deductBuyerBalanceIfEnough(buyer.id, amount);
    if (!ok) {
      return res.status(400).json({ ok: false, error: 'Saldo Tomsky tidak cukup.' });
    }
    const gc = await createGiftCard({
      id: gcId,
      buyerId: buyer.id,
      buyerUsername: buyer.username,
      amount,
      paymentMethod: 'SALDO_BUYER',
      status: 'Approved',
    });
    return res.json({
      ok: true,
      approved: true,
      message: 'Gift Card berhasil dibeli! Gosok kartu Anda untuk melihat kode.',
      giftCard: gc,
    });
  }

  const pendingGcCount = await prisma.giftCard.count({
    where: { buyerId: buyer.id, status: 'Pending' },
  });
  if (pendingGcCount >= 3) {
    return res.status(429).json({
      ok: false,
      error: 'Maksimal 3 pembelian Gift Card menunggu pembayaran.',
    });
  }

  const paymentAccount =
    PAYMENT_ACCOUNTS.find((a) => a.code === paymentMethod) || PAYMENT_ACCOUNTS[0];
  const qrisMeta = await buildQrisPaymentPayload(paymentAccount.code, amount);
  const gc = await createGiftCard({
    id: gcId,
    buyerId: buyer.id,
    buyerUsername: buyer.username,
    amount,
    paymentMethod: paymentAccount.code,
    status: 'Pending',
  });
  if (qrisMeta.uniqueCode) {
    await saveQrisPaymentMeta(gcId, {
      totalTransfer: qrisMeta.totalTransfer,
      uniqueCode: qrisMeta.uniqueCode,
    });
  }
  await sendTelegramAlert(
    `🎁 <b>PERMINTAAN GIFT CARD BARU</b>\nID: <code>${gcId}</code>\nBuyer: @${buyer.username}\nNominal: <b>Rp ${amount.toLocaleString('id-ID')}</b>\nTotal Transfer: <b>Rp ${qrisMeta.totalTransfer.toLocaleString('id-ID')}</b>\nMetode: ${paymentAccount.label}\n\nKode akan otomatis aktif jika QRIS ShopeePay lunas atau disetujui Admin.`
  );
  return res.json({
    ok: true,
    approved: false,
    message: 'Pesanan Gift Card dibuat. Silakan scan QRIS / transfer sesuai nominal unik.',
    giftCard: { ...gc, code: null },
    paymentAccount,
    uniqueCode: qrisMeta.uniqueCode,
    totalTransfer: qrisMeta.totalTransfer,
    dynamicQris: qrisMeta.dynamicQris,
    hasQrisAutoCheck: qrisMeta.hasQrisAutoCheck,
  });
});

app.post('/api/buyer/gift-cards/redeem', async (req, res) => {
  const buyer = await getBuyerFromReq(req);
  if (!buyer) {
    return res.status(401).json({ ok: false, error: 'Wajib login terlebih dahulu.' });
  }

  const failInfo = giftCardRedeemFailMap.get(buyer.id);
  if (failInfo && failInfo.lockedUntil > Date.now()) {
    return res.status(429).json({
      ok: false,
      error: 'Terlalu banyak percobaan redeem gagal. Coba lagi beberapa menit lagi.',
    });
  }

  const cfg = await getConfig();
  const { code, captchaToken, captchaAnswer, turnstileToken } = req.body || {};
  if (process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY) {
    const tsOk = await verifyTurnstileToken(turnstileToken, req.ip);
    if (!tsOk) {
      return res.status(400).json({
        ok: false,
        error: 'Verifikasi "Saya bukan robot" gagal atau belum dicentang.',
      });
    }
  } else if (!verifyCaptcha(captchaToken, captchaAnswer, cfg)) {
    return res.status(400).json({
      ok: false,
      error: 'Verifikasi Captcha salah atau kadaluarsa. Silakan muat ulang captcha.',
    });
  }

  const result = await redeemGiftCardAtomic({
    code,
    buyerId: buyer.id,
    buyerUsername: buyer.username,
  });

  if (result.error) {
    const count = (failInfo?.count || 0) + 1;
    giftCardRedeemFailMap.set(buyer.id, {
      count,
      lockedUntil: count >= 5 ? Date.now() + 5 * 60 * 1000 : 0,
    });
    const msgMap = {
      INVALID_CODE: 'Kode Gift Card wajib diisi.',
      NOT_FOUND: 'Kode Gift Card tidak ditemukan.',
      ALREADY_REDEEMED: 'Kode Gift Card sudah pernah digunakan.',
      NOT_APPROVED: 'Gift Card belum aktif / belum disetujui Admin.',
    };
    return res.status(400).json({ ok: false, error: msgMap[result.error] || 'Gagal redeem Gift Card.' });
  }

  giftCardRedeemFailMap.delete(buyer.id);
  return res.json({
    ok: true,
    message: `Berhasil klaim Gift Card senilai Rp ${Number(result.amount).toLocaleString('id-ID')}!`,
    amount: result.amount,
    buyer: sanitizeBuyer(result.buyer),
  });
});

app.post('/api/buyer/deposit', async (req, res) => {
  const buyer = await getBuyerFromReq(req);
  if (!buyer) {
    return res.status(401).json({
      ok: false,
      error: 'Silakan login ke Buyer Panel terlebih dahulu untuk isi saldo.',
    });
  }

  const amount = Math.round(Number(req.body?.amount || 0));
  const paymentMethod = String(req.body?.paymentMethod || 'QRIS').trim();
  const note = String(req.body?.note || '').trim();

  if (!Number.isFinite(amount) || amount < 5000 || amount > 50000000) {
    return res.status(400).json({
      ok: false,
      error: 'Nominal isi saldo harus antara Rp 5.000 hingga Rp 50.000.000.',
    });
  }

  const cleanMethod = paymentMethod.toUpperCase();
  const cfg = await getConfig();
  const disabledPayments = Array.isArray(cfg.disabledPayments) ? cfg.disabledPayments : [];
  if (disabledPayments.includes(cleanMethod)) {
    return res.status(400).json({
      ok: false,
      error: `Metode pembayaran ${cleanMethod} sedang dinonaktifkan oleh Admin.`,
    });
  }
  const paymentAccount = PAYMENT_ACCOUNTS.find((a) => a.code === cleanMethod);
  if (!paymentAccount) {
    return res.status(400).json({
      ok: false,
      error: 'Metode pembayaran isi saldo tidak valid.',
    });
  }

  const pendingDepCount = await prisma.deposit.count({
    where: { buyerId: buyer.id, status: 'Pending' },
  });
  if (pendingDepCount >= 3) {
    return res.status(429).json({
      ok: false,
      error: 'Maksimal 3 permintaan isi saldo menunggu pembayaran. Selesaikan transaksi sebelumnya.',
    });
  }

  const depId = `DEP-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const qrisMeta = await buildQrisPaymentPayload(paymentAccount.code, amount);
  const fullNote = qrisMeta.uniqueCode
    ? `${note ? note + ' ' : ''}[Kode Unik: +${qrisMeta.uniqueCode} | Total: Rp ${qrisMeta.totalTransfer.toLocaleString('id-ID')}]`
    : note;

  const depositRecord = await createDeposit({
    id: depId,
    buyerId: buyer.id,
    buyerUsername: buyer.username,
    buyerName: buyer.name,
    amount,
    paymentMethod: paymentAccount.code,
    note: fullNote,
    status: 'Pending',
  });

  if (qrisMeta.uniqueCode) {
    await saveQrisPaymentMeta(depId, {
      totalTransfer: qrisMeta.totalTransfer,
      uniqueCode: qrisMeta.uniqueCode,
    });
  }

  await sendTelegramAlert(
    `💰 <b>PERMINTAAN ISI SALDO WALLET</b>\nID: <code>${depositRecord.id}</code>\nBuyer: @${buyer.username} (${buyer.name})\nNominal Saldo: <b>Rp ${amount.toLocaleString('id-ID')}</b>\nTotal Transfer: <b>Rp ${qrisMeta.totalTransfer.toLocaleString('id-ID')}</b>\nMetode: ${paymentAccount.label}\nCatatan: ${fullNote || '-'}`
  );

  return res.json({
    ok: true,
    message: 'Permintaan isi saldo berhasil dibuat. Silakan transfer sesuai nominal unik.',
    deposit: depositRecord,
    paymentAccount,
    uniqueCode: qrisMeta.uniqueCode,
    totalTransfer: qrisMeta.totalTransfer,
    dynamicQris: qrisMeta.dynamicQris,
    hasQrisAutoCheck: qrisMeta.hasQrisAutoCheck,
  });
});

// --- Admin: Kelola Buyer & Approve Deposit ---
app.get('/api/admin/buyers', requireAdminToken, async (_req, res) => {
  const [cfg, rawBuyers, deposits, membershipRequests, giftCards] = await Promise.all([
    getConfig(),
    listBuyers(),
    listDeposits(),
    listMembershipRequests(),
    listGiftCards(),
  ]);
  const bannedMap = cfg.bannedBuyers || {};
  const buyers = rawBuyers.map((b) => ({
    ...sanitizeBuyer(b),
    isBanned: Boolean(bannedMap[b.id]),
    banInfo: bannedMap[b.id] || null,
  }));
  res.json({ ok: true, buyers, deposits, membershipRequests, giftCards });
});

app.post('/api/security/report-suspicion', async (req, res) => {
  const buyer = await getBuyerFromReq(req);
  if (!buyer) return res.json({ ok: true });
  const source = String(req.body?.source || 'devtools').trim();
  await createAuditLog({
    actorRole: 'SYSTEM',
    actorName: buyer.username,
    action: 'SUSPICIOUS_ACTIVITY',
    targetType: 'BUYER',
    targetId: buyer.id,
    newValue: { source, ip: req.ip },
    ipAddress: req.ip,
  }).catch(() => {});
  return res.json({ ok: true });
});

app.post('/api/admin/buyers/:id/ban', requireAdminToken, async (req, res) => {
  const buyerId = String(req.params.id || '').trim();
  const banned = Boolean(req.body?.banned);
  const reason = String(req.body?.reason || 'Percobaan eksploitasi / pelanggaran aturan').trim();
  const buyer = await prisma.buyer.findUnique({ where: { id: buyerId } });
  if (!buyer) {
    return res.status(404).json({ ok: false, error: 'Member tidak ditemukan.' });
  }
  const cfg = await getConfig();
  const nextBanned = { ...(cfg.bannedBuyers || {}) };
  if (banned) {
    nextBanned[buyerId] = {
      reason,
      bannedAt: new Date().toISOString(),
      bannedBy: req.admin.username,
    };
    await updateBuyer(buyerId, { token: null });
  } else {
    delete nextBanned[buyerId];
  }
  await saveConfig({ bannedBuyers: nextBanned });
  await createAuditLog({
    actorRole: 'ADMIN',
    actorName: req.admin.username,
    action: banned ? 'BUYER_BANNED' : 'BUYER_UNBANNED',
    targetType: 'BUYER',
    targetId: buyerId,
    newValue: { username: buyer.username, banned, reason: banned ? reason : null },
    ipAddress: req.ip,
  });
  return res.json({
    ok: true,
    message: banned
      ? `Akun @${buyer.username} berhasil di-BANNED.`
      : `Akun @${buyer.username} berhasil di-UNBAN.`,
  });
});

app.patch('/api/admin/buyers/:id', requireAdminToken, async (req, res) => {
  const { membershipTier, name, whatsapp } = req.body || {};
  const patch = {};
  if (typeof name === 'string' && name.trim()) patch.name = name.trim();
  if (typeof whatsapp === 'string') patch.whatsapp = whatsapp.trim();
  if (['regular', 'tom', 'tomtom', 'tomtomtom'].includes(String(membershipTier || '').toLowerCase())) {
    patch.membershipTier = String(membershipTier).toLowerCase();
  }
  const updated = await updateBuyer(req.params.id, patch);
  if (!updated) {
    return res.status(404).json({ ok: false, error: 'Member tidak ditemukan.' });
  }
  await createAuditLog({
    actorRole: 'ADMIN',
    actorName: req.admin.username,
    action: 'MEMBER_UPDATED',
    targetType: 'BUYER',
    targetId: updated.id,
    newValue: patch,
  });
  return res.json({ ok: true, buyer: sanitizeBuyer(updated) });
});

app.post('/api/admin/membership-requests/:id/action', requireAdminToken, async (req, res) => {
  const { action } = req.body || {};
  if (action === 'approve') {
    const out = await approveMembershipRequest(req.params.id, req.admin.username);
    if (!out) return res.status(400).json({ ok: false, error: 'Permintaan tidak ditemukan atau sudah diproses.' });
    return res.json({ ok: true, message: 'Upgrade membership disetujui!', ...out });
  }
  const rej = await rejectMembershipRequest(req.params.id);
  if (!rej) return res.status(400).json({ ok: false, error: 'Permintaan tidak ditemukan atau sudah diproses.' });
  return res.json({ ok: true, message: 'Permintaan upgrade ditolak.', request: rej });
});

app.post('/api/admin/gift-cards/:id/action', requireAdminToken, async (req, res) => {
  const { action } = req.body || {};
  if (action === 'approve') {
    const gc = await approveGiftCard(req.params.id, req.admin.username);
    if (!gc) return res.status(400).json({ ok: false, error: 'Gift Card tidak ditemukan atau sudah diproses.' });
    return res.json({ ok: true, message: `Gift Card disetujui! Kode: ${gc.code}`, giftCard: gc });
  }
  const rej = await rejectGiftCard(req.params.id);
  if (!rej) return res.status(400).json({ ok: false, error: 'Gift Card tidak ditemukan atau sudah diproses.' });
  return res.json({ ok: true, message: 'Gift Card ditolak.', giftCard: rej });
});

app.post('/api/admin/gift-cards/create', requireAdminToken, async (req, res) => {
  const amount = Math.round(Number(req.body?.amount || 0));
  if (!amount || amount < 1000) {
    return res.status(400).json({ ok: false, error: 'Nominal minimal Rp 1.000.' });
  }
  const gc = await createGiftCard({
    id: `GC-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    buyerId: req.body?.buyerId || null,
    buyerUsername: req.body?.buyerUsername || 'ADMIN',
    amount,
    paymentMethod: 'ADMIN',
    status: 'Approved',
  });
  return res.json({ ok: true, giftCard: gc });
});

app.post('/api/admin/deposit/action', requireAdminToken, async (req, res) => {
  const { depositId, action } = req.body || {};
  if (!depositId) {
    return res.status(400).json({ ok: false, error: 'depositId wajib diisi.' });
  }

  if (action === 'approve') {
    const result = await approveDeposit(depositId);
    if (result.error === 'NOT_FOUND') {
      return res.status(404).json({ ok: false, error: 'Data deposit tidak ditemukan.' });
    }
    if (result.error === 'ALREADY_PROCESSED') {
      return res.status(400).json({
        ok: false,
        error: `Deposit sudah berstatus ${result.deposit.status}.`,
      });
    }
    if (result.error === 'BUYER_NOT_FOUND') {
      return res.status(404).json({ ok: false, error: 'Akun buyer tidak ditemukan.' });
    }
    await createAuditLog({
      actorRole: 'ADMIN',
      actorName: req.admin.username,
      action: 'DEPOSIT_APPROVED',
      targetType: 'DEPOSIT',
      targetId: result.deposit.id,
      newValue: {
        buyerId: result.deposit.buyerId,
        buyerUsername: result.deposit.buyerUsername,
        amount: result.deposit.amount,
      },
    });
    return res.json({
      ok: true,
      message: `Deposit ${result.deposit.id} disetujui. Saldo ${result.deposit.buyerUsername} bertambah.`,
      deposit: result.deposit,
    });
  }

  const deposits = await listDeposits();
  const dep = deposits.find((d) => d.id === depositId);
  if (!dep) {
    return res.status(404).json({ ok: false, error: 'Data deposit tidak ditemukan.' });
  }
  if (dep.status !== 'Pending') {
    return res.status(400).json({
      ok: false,
      error: `Deposit sudah berstatus ${dep.status}.`,
    });
  }

  const rejected = await rejectDeposit(depositId);
  if (!rejected) {
    return res.status(400).json({ ok: false, error: 'Deposit sudah diproses sebelumnya.' });
  }
  return res.json({
    ok: true,
    message: `Deposit ${rejected.id} ditolak.`,
    deposit: rejected,
  });
});

app.post('/api/admin/buyer/adjust-balance', requireAdminToken, async (req, res) => {
  const { buyerId, amount, balance, mode } = req.body || {};
  if (!buyerId) {
    return res.status(400).json({ ok: false, error: 'buyerId wajib diisi.' });
  }
  if (mode === 'set' || balance !== undefined) {
    const nextBal = Math.round(Number(balance));
    if (!Number.isFinite(nextBal)) {
      return res.status(400).json({ ok: false, error: 'Nominal saldo tidak valid.' });
    }
    const existing = await prisma.buyer.findUnique({ where: { id: buyerId } });
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Buyer tidak ditemukan.' });
    }
    const updated = await updateBuyer(buyerId, { balance: nextBal });
    await createAuditLog({
      actorRole: 'ADMIN',
      actorName: req.admin.username,
      action: 'BALANCE_SET',
      targetType: 'BUYER',
      targetId: updated.id,
      oldValue: { balance: existing.balance },
      newValue: { username: updated.username, newBalance: updated.balance },
    });
    return res.json({ ok: true, buyer: sanitizeBuyer(updated) });
  }
  const delta = Math.round(Number(amount || 0));
  if (!delta) {
    return res.status(400).json({ ok: false, error: 'Nominal wajib diisi.' });
  }
  const updated = await adjustBuyerBalance(buyerId, delta);
  if (!updated) {
    return res.status(404).json({ ok: false, error: 'Buyer tidak ditemukan.' });
  }
  await createAuditLog({
    actorRole: 'ADMIN',
    actorName: req.admin.username,
    action: 'BALANCE_ADJUSTED',
    targetType: 'BUYER',
    targetId: updated.id,
    newValue: { username: updated.username, delta, newBalance: updated.balance },
  });
  return res.json({ ok: true, buyer: sanitizeBuyer(updated) });
});

// --- Admin: Tarik Tiket Deposit Digiflazz (POST /v1/deposit) ---
app.post('/api/admin/digiflazz-deposit', requireAdminToken, async (req, res) => {
  try {
    const cfg = await getConfig();
    const username = (cfg.username || '').trim();
    const apiKey = (cfg.apiKey || '').trim();

    if (!username || !apiKey) {
      return res.status(400).json({
        ok: false,
        error: 'Username dan Production API Key Digiflazz belum diatur di Pengaturan API.',
      });
    }

    const amount = Math.round(Number(req.body?.amount || 0));
    const bank = String(req.body?.bank || '').trim();
    const owner_name = String(req.body?.owner_name || '').trim();

    if (!amount || amount < 10000) {
      return res.status(400).json({
        ok: false,
        error: 'Nominal deposit minimal Rp 10.000.',
      });
    }
    if (!bank) {
      return res.status(400).json({
        ok: false,
        error: 'Bank tujuan wajib dipilih.',
      });
    }
    if (!owner_name) {
      return res.status(400).json({
        ok: false,
        error: 'Nama pemilik rekening pengirim (owner_name) wajib diisi.',
      });
    }

    const result = await requestDeposit({
      username,
      apiKey,
      amount,
      bank,
      owner_name,
    });

    const data = result.json?.data || {};
    if (!result.ok || (data.rc && data.rc !== '00') || !data.account_no) {
      return res.status(result.ok ? 400 : result.status).json({
        ok: false,
        error:
          data.message ||
          result.json?.message ||
          'Gagal menarik tiket deposit ke Digiflazz.',
        rc: data.rc || null,
        raw: result.json,
      });
    }

    return res.json({
      ok: true,
      ticket: {
        rc: data.rc || '00',
        bank: data.bank || bank,
        payment_method: data.payment_method || 'Bank Transfer',
        account_no: data.account_no,
        amount: Number(data.amount || amount),
        notes: data.notes || '',
      },
      raw: result.json,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Gagal menghubungi API Deposit Digiflazz: ${err.message}`,
    });
  }
});

// --- Config Endpoints ---
function isValidAdminRequest(req, cfg) {
  const token = (req.get('x-admin-token') || '').trim();
  if (!token || !token.includes('.')) return false;
  const [payloadB64, sig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', getAdminTokenSecret(cfg))
    .update(payloadB64)
    .digest('base64url');
  if (sig !== expectedSig) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    return Boolean(parsed.exp && parsed.exp >= Date.now());
  } catch {
    return false;
  }
}

function buildClientConfigPayload(cfg, isAdmin) {
  const rawPromo = cfg.promoPopup || { enabled: false };
  const promoPopupClient = {
    ...rawPromo,
    imageUrl: toMediaUrl(rawPromo.imageUrl || '', '/media/promo-popup'),
  };
  if (!isAdmin) {
    return {
      googleClientId: cfg.googleClientId || '',
      profitMarginType: cfg.profitMarginType || 'percent',
      profitMarginValue: Number(cfg.profitMarginValue ?? 15),
      membershipConfig: cfg.membershipConfig || {},
      flashSaleConfig: cfg.flashSaleConfig || { enabled: false, endsAt: '', items: [] },
      promoPopup: promoPopupClient,
      popularGameIds: Array.isArray(cfg.popularGameIds) ? cfg.popularGameIds : [],
      gameOrder: Array.isArray(cfg.gameOrder) ? cfg.gameOrder : [],
      disabledPayments: Array.isArray(cfg.disabledPayments) ? cfg.disabledPayments : [],
      turnstileSiteKey: (process.env.TURNSTILE_SITE_KEY || '').trim(),
      hasIpaymu: Boolean(process.env.IPAYMU_VA && process.env.IPAYMU_API_KEY),
    };
  }
  return {
    username: cfg.username || '',
    hasApiKey: Boolean(cfg.apiKey),
    apiKeyMasked: cfg.apiKey
      ? cfg.apiKey.slice(0, 4) + '••••••••' + cfg.apiKey.slice(-4)
      : '',
    hasDevApiKey: Boolean(cfg.devApiKey),
    devApiKeyMasked: cfg.devApiKey
      ? cfg.devApiKey.slice(0, 4) + '••••••••' + cfg.devApiKey.slice(-4)
      : '',
    hasWebhookSecret: Boolean(cfg.webhookSecret),
    webhookSecretMasked: cfg.webhookSecret
      ? cfg.webhookSecret.slice(0, 2) + '••••••' + cfg.webhookSecret.slice(-2)
      : '',
    testingMode: Boolean(cfg.testingMode),
    profitMarginType: cfg.profitMarginType || 'percent',
    profitMarginValue: Number(cfg.profitMarginValue ?? 15),
    gameCheckSkus: cfg.gameCheckSkus || {},
    disabledGames: cfg.disabledGames || [],
    disabledPayments: Array.isArray(cfg.disabledPayments) ? cfg.disabledPayments : [],
    membershipConfig: cfg.membershipConfig || {},
    flashSaleConfig: cfg.flashSaleConfig || { enabled: false, endsAt: '', items: [] },
    promoPopup: promoPopupClient,
    popularGameIds: Array.isArray(cfg.popularGameIds) ? cfg.popularGameIds : [],
    gameOrder: Array.isArray(cfg.gameOrder) ? cfg.gameOrder : [],
    sheetsWebhookUrl: cfg.sheetsWebhookUrl || '',
    hasOchiStoreApiKey: Boolean(cfg.ochistoreApiKey),
    ochiStoreApiKeyMasked: cfg.ochistoreApiKey
      ? cfg.ochistoreApiKey.slice(0, 4) + '••••••••' + cfg.ochistoreApiKey.slice(-4)
      : '',
    ochiStoreProxyUrl: cfg.ochistoreProxyUrl || '',
    hasOchiStoreProxyKey: Boolean(cfg.ochistoreProxyKey),
    googleClientId: cfg.googleClientId || '',
    turnstileSiteKey: (process.env.TURNSTILE_SITE_KEY || '').trim(),
    hasIpaymu: Boolean(process.env.IPAYMU_VA && process.env.IPAYMU_API_KEY),
  };
}

app.get('/api/config', async (req, res) => {
  const cfg = await getConfig();
  const isAdmin = isValidAdminRequest(req, cfg);
  res.json({
    ok: true,
    runtime: IS_SERVERLESS ? 'netlify' : 'localhost',
    config: buildClientConfigPayload(cfg, isAdmin),
  });
});

app.post('/api/config', requireAdminToken, async (req, res) => {
  const existing = await getConfig();
  const body = req.body || {};

  const patch = {};
  if (typeof body.username === 'string') patch.username = body.username.trim();
  if (typeof body.apiKey === 'string' && body.apiKey.trim() !== '') {
    patch.apiKey = body.apiKey.trim();
  }
  if (typeof body.devApiKey === 'string' && body.devApiKey.trim() !== '') {
    patch.devApiKey = body.devApiKey.trim();
  }
  if (typeof body.webhookSecret === 'string') {
    patch.webhookSecret = body.webhookSecret.trim();
  }
  if (typeof body.testingMode === 'boolean') {
    patch.testingMode = body.testingMode;
  }
  if (typeof body.adminUsername === 'string' && body.adminUsername.trim() !== '') {
    patch.adminUsername = body.adminUsername.trim();
  }
  if (typeof body.adminPassword === 'string' && body.adminPassword.trim() !== '') {
    patch.adminPassword = body.adminPassword.trim();
  }
  if (body.profitMarginType === 'fixed' || body.profitMarginType === 'percent') {
    patch.profitMarginType = body.profitMarginType;
  }
  if (body.profitMarginValue !== undefined && !Number.isNaN(Number(body.profitMarginValue))) {
    patch.profitMarginValue = Math.max(0, Number(body.profitMarginValue));
  }
  if (body.gameCheckSkus && typeof body.gameCheckSkus === 'object') {
    patch.gameCheckSkus = {
      ...(existing.gameCheckSkus || {}),
      ...body.gameCheckSkus,
    };
  }
  if (Array.isArray(body.disabledGames)) {
    patch.disabledGames = body.disabledGames;
  }
  if (Array.isArray(body.disabledPayments)) {
    patch.disabledPayments = body.disabledPayments.map((x) => String(x).trim().toUpperCase());
  }
  if (body.membershipConfig && typeof body.membershipConfig === 'object') {
    patch.membershipConfig = {
      ...(existing.membershipConfig || {}),
      ...body.membershipConfig,
    };
  }
  if (body.flashSaleConfig && typeof body.flashSaleConfig === 'object') {
    const rawItems = Array.isArray(body.flashSaleConfig.items) ? body.flashSaleConfig.items : [];
    const seen = new Set();
    const cleanItems = [];
    for (const it of rawItems) {
      const sku = String(it?.sku || '').trim();
      const flashPrice = Math.max(0, Math.round(Number(it?.flashPrice || 0)));
      const stock = Math.max(1, Math.round(Number(it?.stock || 20)));
      if (!sku || flashPrice <= 0 || seen.has(sku)) continue;
      seen.add(sku);
      cleanItems.push({
        sku,
        gameId: String(it?.gameId || '').trim(),
        flashPrice,
        stock,
      });
    }
    patch.flashSaleConfig = {
      enabled: Boolean(body.flashSaleConfig.enabled),
      endsAt: String(body.flashSaleConfig.endsAt || '').trim(),
      items: cleanItems,
    };
  }
  if (typeof body.googleClientId === 'string') {
    patch.googleClientId = body.googleClientId.trim();
  }
  if (typeof body.sheetsWebhookUrl === 'string') {
    patch.sheetsWebhookUrl = body.sheetsWebhookUrl.trim();
  }
  if (typeof body.ochistoreApiKey === 'string' && body.ochistoreApiKey.trim() !== '') {
    patch.ochistoreApiKey = body.ochistoreApiKey.trim();
  }
  if (typeof body.ochistoreProxyUrl === 'string') {
    patch.ochistoreProxyUrl = body.ochistoreProxyUrl.trim();
  }
  if (typeof body.ochistoreProxyKey === 'string' && body.ochistoreProxyKey.trim() !== '') {
    patch.ochistoreProxyKey = body.ochistoreProxyKey.trim();
  }
  if (Array.isArray(body.gameOrder)) {
    patch.gameOrder = body.gameOrder.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (Array.isArray(body.popularGameIds)) {
    patch.popularGameIds = body.popularGameIds.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (body.promoPopup && typeof body.promoPopup === 'object') {
    const pp = body.promoPopup;
    const allowedTargets = ['game', 'topup', 'membership', 'giftcard', 'pricelist', 'url'];
    const tType = String(pp.targetType || 'game').trim().toLowerCase();
    let imgVal = String(pp.imageUrl || '').trim();
    if (imgVal.startsWith('/media/')) {
      const existingCfg = await getConfig();
      imgVal = existingCfg.promoPopup?.imageUrl || '';
    }
    patch.promoPopup = {
      enabled: Boolean(pp.enabled),
      badge: String(pp.badge || 'PROMO SPESIAL').trim(),
      title: String(pp.title || '').trim(),
      subtitle: String(pp.subtitle || '').trim(),
      imageUrl: imgVal,
      ctaText: String(pp.ctaText || 'Lihat Promo Sekarang').trim() || 'Lihat Promo Sekarang',
      targetType: allowedTargets.includes(tType) ? tType : 'game',
      targetGameId: String(pp.targetGameId || '').trim(),
      targetUrl: String(pp.targetUrl || '').trim(),
      version: String(Date.now()),
    };
  }

  const updated = await saveConfig(patch);
  if (patch.profitMarginType !== undefined || patch.profitMarginValue !== undefined) {
    await recalculateNonCustomProductPrices((basePrice) =>
      calculateSellingPrice(basePrice, updated)
    );
  }
  invalidateStoreSnapshotCache();
  res.json({
    ok: true,
    message: 'Konfigurasi berhasil disimpan.',
    config: {
      username: updated.username,
      hasApiKey: Boolean(updated.apiKey),
      hasWebhookSecret: Boolean(updated.webhookSecret),
      testingMode: Boolean(updated.testingMode),
      profitMarginType: updated.profitMarginType,
      profitMarginValue: updated.profitMarginValue,
      gameCheckSkus: updated.gameCheckSkus,
      disabledGames: updated.disabledGames,
    },
  });
});

// --- Site Settings Endpoints (Nama Toko, Logo, Banner, Flash Sale & Telegram) ---
function sanitizeSiteSettingsForClient(s) {
  const { telegram_bot_token, hasTelegramToken, ...rest } = s;
  return {
    ...rest,
    hero_banner_url: toMediaUrl(rest.hero_banner_url || '', '/media/hero'),
    logo_url: toMediaUrl(rest.logo_url || '', '/media/logo'),
    hasTelegramToken: Boolean(hasTelegramToken ?? telegram_bot_token),
  };
}

app.get('/api/site-settings', async (_req, res) => {
  const settings = await getSiteSettingsLight();
  res.json({ ok: true, settings: sanitizeSiteSettingsForClient(settings) });
});

app.post('/api/site-settings', requireAdminToken, async (req, res) => {
  const updated = await saveSiteSettings(req.body || {});
  invalidateStoreSnapshotCache();
  res.json({
    ok: true,
    message: 'Pengaturan tampilan, banner & Telegram berhasil disimpan.',
    settings: sanitizeSiteSettingsForClient(updated),
  });
});

app.post('/api/admin/telegram/test', requireAdminToken, async (_req, res) => {
  const r = await sendTelegramAlert(
    '✅ <b>Tes Notifikasi Tomsky Shop</b>\nBot Telegram berhasil terhubung ke Dashboard Admin!'
  );
  if (!r.ok) {
    return res.status(400).json({
      ok: false,
      error: r.skipped
        ? 'Telegram Bot Token dan Chat ID belum diisi.'
        : `Gagal mengirim Telegram (status ${r.status || r.error}).`,
    });
  }
  return res.json({ ok: true, message: 'Pesan tes berhasil dikirim ke Telegram Admin!' });
});

app.post('/api/admin/sheets/test', requireAdminToken, async (_req, res) => {
  const r = await sendManualOrderToGoogleSheets(
    {
      provider_ref_id: `TEST-${Date.now()}`,
      gameName: 'Mobile Legends (Gift Skin)',
      product_name: 'Preorder Skin Christmas (Tes Koneksi)',
      buyer_sku_code: 'skinnatal',
      target_account: '306274622044',
      verifiedNickname: 'Baby Blue',
      buyerContact: '081284290477',
      buyerUsername: 'admin_test',
      payment_method: 'QRIS',
      base_price: 74900,
      total_transfer: 80000,
      akun: 'Van',
      diamond: 749,
      status: 'Lunas',
      raw: {
        orderFormMeta: {
          gameName: 'Mobile Legends (Gift Skin)',
          userId: '30627462',
          zoneId: '2044',
          nickname: 'Baby Blue',
          extraInput: 'Harith – Christmas Carnival',
        },
        followNickname: 'TomskyAdmin',
      },
    },
    'TEST_CONNECTION',
    'TomskyAdmin'
  );
  if (!r.ok) {
    return res.status(400).json({
      ok: false,
      error: r.skipped
        ? 'URL Web App Google Apps Script belum diisi atau tidak valid (harus diawali https://script.google.com/).'
        : `Gagal kirim ke Google Sheets (${r.error || `HTTP ${r.status}`}).`,
    });
  }
  return res.json({
    ok: true,
    message: r.data?.note
      ? `Berhasil! (${r.data.note})`
      : 'Baris tes berhasil dikirim ke Google Spreadsheet!',
  });
});

app.post('/api/admin/games/:gameId/thumbnail', requireAdminToken, async (req, res) => {
  const gameId = String(req.params.gameId || '').trim();
  const thumbnail = String(req.body?.thumbnail || '').trim();
  if (thumbnail.startsWith('/media/')) {
    return res.json({ ok: true });
  }
  try {
    const updated = await updateGameThumbnail(gameId, thumbnail);
    invalidateStoreSnapshotCache();
    return res.json({ ok: true, game: updated });
  } catch (err) {
    return res.status(404).json({ ok: false, error: `Game tidak ditemukan: ${err.message}` });
  }
});

// --- Admin: Kelola Produk (Edit Harga/Nama/Foto Produk Digiflazz & Tambah Produk Manual) ---
function normalizeDropdownConfig(raw = {}) {
  const toArr = (v) =>
    Array.isArray(v)
      ? v.map((x) => String(x || '').trim()).filter(Boolean)
      : String(v || '')
          .split(/\r?\n/)
          .map((x) => x.trim())
          .filter(Boolean);
  const rawMode = String(raw?.validationMode || 'inherit').trim().toLowerCase();
  const validationMode = ['inherit', 'digiflazz', 'nondigiflazz', 'via_login'].includes(rawMode)
    ? rawMode
    : 'inherit';
  const rawFmt = String(raw?.customerNoFormat || '').trim().toLowerCase();
  const customerNoFormat = ['concat', 'id_only', 'dot', 'pipe'].includes(rawFmt) ? rawFmt : '';
  const needsServer =
    raw?.needsServer === true ? true : raw?.needsServer === false ? false : null;
  return {
    groupName: String(raw?.groupName || '').trim(),
    label1: String(raw?.label1 || '').trim(),
    options1: toArr(raw?.options1),
    label2: String(raw?.label2 || '').trim(),
    options2: toArr(raw?.options2),
    akun: String(raw?.akun || '').trim(),
    diamond: Math.max(0, Math.round(Number(raw?.diamond || 0))),
    validationMode,
    checkSku: String(raw?.checkSku || '').trim(),
    customerNoFormat,
    needsServer,
    idLabel: String(raw?.idLabel || '').trim(),
    serverLabel: String(raw?.serverLabel || '').trim(),
    extraLabel: String(raw?.extraLabel || '').trim(),
    helperText: String(raw?.helperText || '').trim(),
  };
}

function hasDropdownOrFormConfig(dd) {
  if (!dd || typeof dd !== 'object') return false;
  return Boolean(
    (Array.isArray(dd.options1) && dd.options1.length > 0) ||
    (Array.isArray(dd.options2) && dd.options2.length > 0) ||
    dd.akun ||
    Number(dd.diamond || 0) > 0 ||
    dd.groupName ||
    (dd.validationMode && dd.validationMode !== 'inherit') ||
    dd.checkSku ||
    dd.customerNoFormat ||
    dd.needsServer !== null ||
    dd.idLabel ||
    dd.serverLabel ||
    dd.extraLabel ||
    dd.helperText
  );
}

// --- Admin: Koneksi & Sync Produk OchiStore (Roblox Username, dll) ---
function getOchiOpts(cfg) {
  return {
    apiKey: cfg?.ochistoreApiKey || '',
    proxyUrl: cfg?.ochistoreProxyUrl || '',
    proxyKey: cfg?.ochistoreProxyKey || '',
  };
}

app.post('/api/admin/ochistore/balance', requireAdminToken, async (_req, res) => {
  try {
    const cfg = await getConfig();
    if (!cfg.ochistoreApiKey) {
      return res.status(400).json({ ok: false, error: 'API Key OchiStore belum diisi.' });
    }
    const r = await ochiBalance(getOchiOpts(cfg));
    if (!r.ok) {
      return res.status(r.status || 400).json({
        ok: false,
        error: r.json?.message || `Gagal cek saldo OchiStore (HTTP ${r.status}).`,
        raw: r.json,
      });
    }
    return res.json({
      ok: true,
      balance: Number(r.json?.data?.balance || 0),
      raw: r.json,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Gagal koneksi OchiStore: ${err.message}` });
  }
});

app.post('/api/admin/ochistore/products', requireAdminToken, async (_req, res) => {
  try {
    const cfg = await getConfig();
    if (!cfg.ochistoreApiKey) {
      return res.status(400).json({ ok: false, error: 'API Key OchiStore belum diisi.' });
    }
    const r = await ochiProducts(getOchiOpts(cfg));
    if (!r.ok) {
      return res.status(r.status || 400).json({
        ok: false,
        error: r.json?.message || `Gagal ambil daftar produk OchiStore (HTTP ${r.status}).`,
      });
    }
    return res.json({
      ok: true,
      products: Array.isArray(r.json?.data) ? r.json.data : [],
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/ochistore/sync-roblox', requireAdminToken, async (req, res) => {
  try {
    const cfg = await getConfig();
    if (!cfg.ochistoreApiKey) {
      return res.status(400).json({ ok: false, error: 'API Key OchiStore belum diisi di Pengaturan.' });
    }
    const opts = getOchiOpts(cfg);
    const prodRes = await ochiProducts(opts);
    if (!prodRes.ok) {
      return res.status(prodRes.status || 400).json({
        ok: false,
        error: prodRes.json?.message || `Gagal mengambil list produk OchiStore (HTTP ${prodRes.status}).`,
      });
    }
    const allProds = Array.isArray(prodRes.json?.data) ? prodRes.json.data : [];
    const reqCode = String(req.body?.productCode || '').trim().toLowerCase();
    let matchedProd = reqCode
      ? allProds.find((p) => String(p.code || '').trim().toLowerCase() === reqCode)
      : null;
    if (!matchedProd) {
      matchedProd =
        allProds.find((p) => {
          const n = `${p.name || ''} ${p.code || ''}`.toLowerCase();
          return n.includes('roblox') && n.includes('username');
        }) ||
        allProds.find((p) => {
          const n = `${p.name || ''} ${p.code || ''}`.toLowerCase();
          return n.includes('roblox') && !n.includes('login');
        });
    }
    if (!matchedProd) {
      return res.status(404).json({
        ok: false,
        error: 'Produk Roblox Username tidak ditemukan di daftar produk OchiStore.',
        availableProducts: allProds.map((p) => ({ code: p.code, name: p.name })),
      });
    }

    const varRes = await ochiVariants({ ...opts, code: matchedProd.code });
    if (!varRes.ok) {
      return res.status(varRes.status || 400).json({
        ok: false,
        error: varRes.json?.message || `Gagal mengambil varian ${matchedProd.code} (HTTP ${varRes.status}).`,
      });
    }
    const variants = Array.isArray(varRes.json?.data) ? varRes.json.data : [];
    const firstInput = Array.isArray(matchedProd.inputs) && matchedProd.inputs[0] ? matchedProd.inputs[0] : {};
    const firstInputName = String(firstInput.name || 'username').trim() || 'username';
    const firstInputTitle = String(firstInput.title || 'Username Roblox').trim() || 'Username Roblox';

    const gameId = 'roblox-username';
    const inputFields = {
      isCustomGame: true,
      isManualGame: false,
      isOchiStoreGame: true,
      inputMode: 'id_server',
      shortName: 'Roblox Username',
      publisher: 'Roblox Corporation',
      category: 'RPG',
      badge: 'Instan',
      needsServer: false,
      needsPassword: false,
      needsExtra: false,
      idLabel: firstInputTitle,
      serverLabel: '',
      extraLabel: '',
      helperText: 'Masukkan Username Roblox Anda (tanpa password) • Proses Otomatis.',
      customerNoFormat: 'id_only',
      defaultCheckSku: '',
    };

    const existingGame = await prisma.game.findUnique({ where: { id: gameId } });
    if (!existingGame) {
      await prisma.game.create({
        data: {
          id: gameId,
          name: 'Roblox Username',
          slug: gameId,
          thumbnail: '/images/games/roblox.jpg',
          input_fields: inputFields,
          is_active: true,
        },
      });
    } else {
      await prisma.game.update({
        where: { id: gameId },
        data: {
          name: 'Roblox Username',
          slug: gameId,
          thumbnail: existingGame.thumbnail || '/images/games/roblox.jpg',
          input_fields: inputFields,
          is_active: true,
        },
      });
    }

    const nextOchiMeta = { ...(cfg.ochistoreMeta || {}) };
    let syncedCount = 0;
    for (const v of variants) {
      const vCode = String(v.code || '').trim();
      if (!vCode) continue;
      const sku = `OCHI-${vCode}`;
      const basePrice = Math.max(0, Math.round(Number(v.price || 0)));
      const sellPrice = calculateSellingPrice(basePrice, cfg);
      await upsertOchiStoreProduct({
        game_id: gameId,
        sku_code: sku,
        name: String(v.name || vCode).trim(),
        base_price: basePrice,
        sell_price: sellPrice,
        is_active: v.isActive !== false,
      });
      nextOchiMeta[sku] = {
        variantCode: vCode,
        productCode: matchedProd.code,
        inputName: firstInputName,
      };
      syncedCount += 1;
    }

    await saveConfig({ ochistoreMeta: nextOchiMeta });
    invalidateStoreSnapshotCache();
    return res.json({
      ok: true,
      gameId,
      productCode: matchedProd.code,
      productName: matchedProd.name,
      inputName: firstInputName,
      syncedCount,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Gagal sync OchiStore: ${err.message}` });
  }
});

app.get('/api/admin/dropdown-templates', requireAdminToken, async (_req, res) => {
  const cfg = await getConfig();
  const templates =
    Array.isArray(cfg.dropdownTemplates) && cfg.dropdownTemplates.length > 0
      ? cfg.dropdownTemplates
      : DEFAULT_DROPDOWN_TEMPLATES;
  res.json({ ok: true, templates });
});

app.post('/api/admin/dropdown-templates', requireAdminToken, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const label = String(req.body?.label || '').trim() || `Pilih (${name})`;
  const diamond = Math.max(0, Math.round(Number(req.body?.diamond || 0)));
  const rawOptions = req.body?.options;
  const options = Array.isArray(rawOptions)
    ? rawOptions.map((x) => String(x || '').trim()).filter(Boolean)
    : String(rawOptions || '')
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);

  if (!name || options.length === 0) {
    return res.status(400).json({
      ok: false,
      error: 'Nama template dan minimal 1 opsi dropdown wajib diisi.',
    });
  }

  const cleanId =
    String(req.body?.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '') ||
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '') ||
    `tpl-${Date.now()}`;

  const cfg = await getConfig();
  const list = Array.isArray(cfg.dropdownTemplates)
    ? [...cfg.dropdownTemplates]
    : [...DEFAULT_DROPDOWN_TEMPLATES];
  const tpl = { id: cleanId, name, label, diamond, options };
  const idx = list.findIndex((t) => t.id === cleanId);
  if (idx !== -1) list[idx] = tpl;
  else list.unshift(tpl);

  await saveConfig({ dropdownTemplates: list });
  return res.json({ ok: true, template: tpl, templates: list });
});

app.delete('/api/admin/dropdown-templates/:id', requireAdminToken, async (req, res) => {
  const cleanId = String(req.params.id || '').trim();
  const cfg = await getConfig();
  const list = Array.isArray(cfg.dropdownTemplates)
    ? [...cfg.dropdownTemplates]
    : [...DEFAULT_DROPDOWN_TEMPLATES];
  const next = list.filter((t) => t.id !== cleanId);
  await saveConfig({ dropdownTemplates: next });
  return res.json({ ok: true, templates: next });
});

app.get('/api/admin/products', requireAdminToken, async (_req, res) => {
  const [cfg, rawProducts] = await Promise.all([getConfigCached(), listAllProductsLight()]);
  const discMap = cfg.productDiscounts || {};
  const ddMap = cfg.productDropdowns || {};
  const products = rawProducts.map((p) => ({
    ...p,
    sell_price: p.is_custom_price
      ? Number(p.sell_price)
      : calculateSellingPrice(p.base_price, cfg),
    discount_amount: Math.max(0, Number(discMap[p.sku_code] || 0)),
    dropdownConfig: ddMap[p.sku_code] || null,
  }));
  res.json({ ok: true, products });
});

app.post('/api/admin/products', requireAdminToken, async (req, res) => {
  try {
    const { game_id, sku_code, name, base_price, sell_price, image_url, is_active } = req.body || {};
    if (!game_id || !sku_code || !name || !sell_price) {
      return res.status(400).json({
        ok: false,
        error: 'Game, SKU, Nama Produk, dan Harga Jual wajib diisi.',
      });
    }
    const baseNum = Math.max(0, Math.round(Number(base_price || 0)));
    const sellNum = Math.round(Number(sell_price || 0));
    if (sellNum <= 0 || baseNum > sellNum) {
      return res.status(400).json({
        ok: false,
        error: 'Harga jual harus lebih besar dari 0 dan >= harga modal.',
      });
    }

    const created = await createManualProduct({
      game_id,
      sku_code,
      name,
      base_price: baseNum,
      sell_price: sellNum,
      image_url: image_url || '',
      is_active: is_active !== false,
    });
    if (req.body?.dropdownConfig && typeof req.body.dropdownConfig === 'object') {
      const dd = normalizeDropdownConfig(req.body.dropdownConfig);
      if (hasDropdownOrFormConfig(dd)) {
        const cfg = await getConfig();
        const nextDd = { ...(cfg.productDropdowns || {}), [created.sku_code]: dd };
        await saveConfig({ productDropdowns: nextDd });
      }
    }
    invalidateStoreSnapshotCache();
    return res.status(201).json({ ok: true, product: created });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err.code === 'P2002' ? 'SKU Code sudah digunakan oleh produk lain.' : `Gagal membuat produk: ${err.message}`,
    });
  }
});

app.patch('/api/admin/products/:id', requireAdminToken, async (req, res) => {
  try {
    const prevProd = await prisma.product.findUnique({
      where: { id: String(req.params.id) },
      select: { sku_code: true },
    });
    const updated = await updateProductById(req.params.id, req.body || {});
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Produk tidak ditemukan.' });
    }
    const skuChanged = Boolean(prevProd && prevProd.sku_code && prevProd.sku_code !== updated.sku_code);
    const hasDiscountUpdate =
      req.body?.discount_amount !== undefined && !Number.isNaN(Number(req.body.discount_amount));
    const hasDropdownUpdate =
      Boolean(req.body?.dropdownConfig && typeof req.body.dropdownConfig === 'object');

    if (skuChanged || hasDiscountUpdate || hasDropdownUpdate) {
      const cfg = await getConfig();
      const cfgPatch = {};
      if (skuChanged || hasDiscountUpdate) {
        const nextDiscounts = { ...(cfg.productDiscounts || {}) };
        if (skuChanged && nextDiscounts[prevProd.sku_code] !== undefined) {
          nextDiscounts[updated.sku_code] = nextDiscounts[prevProd.sku_code];
          delete nextDiscounts[prevProd.sku_code];
        }
        if (hasDiscountUpdate) {
          const amt = Math.max(0, Math.round(Number(req.body.discount_amount || 0)));
          if (amt > 0) nextDiscounts[updated.sku_code] = amt;
          else delete nextDiscounts[updated.sku_code];
        }
        cfgPatch.productDiscounts = nextDiscounts;
      }
      if (skuChanged || hasDropdownUpdate) {
        const nextDd = { ...(cfg.productDropdowns || {}) };
        if (skuChanged && nextDd[prevProd.sku_code] !== undefined) {
          nextDd[updated.sku_code] = nextDd[prevProd.sku_code];
          delete nextDd[prevProd.sku_code];
        }
        if (hasDropdownUpdate) {
          const dd = normalizeDropdownConfig(req.body.dropdownConfig);
          if (hasDropdownOrFormConfig(dd)) {
            nextDd[updated.sku_code] = dd;
          } else {
            delete nextDd[updated.sku_code];
          }
        }
        cfgPatch.productDropdowns = nextDd;
      }
      await saveConfig(cfgPatch);
    }
    invalidateStoreSnapshotCache();
    return res.json({ ok: true, product: updated });
  } catch (err) {
    return res.status(400).json({ ok: false, error: `Gagal update produk: ${err.message}` });
  }
});

// --- Admin & Buyer: Kode Promo ---
function computePromoDiscount(promo, price, skuCode) {
  if (!promo || !promo.isActive) return { ok: false, error: 'Kode promo tidak aktif.' };
  if (promo.maxUses > 0 && Number(promo.usedCount || 0) >= promo.maxUses) {
    return { ok: false, error: 'Kuota kode promo sudah habis.' };
  }
  const skus = Array.isArray(promo.productSkus) ? promo.productSkus : [];
  if (skus.length > 0 && skuCode && !skus.includes(String(skuCode).trim())) {
    return { ok: false, error: 'Kode promo tidak berlaku untuk produk ini.' };
  }
  const p = Math.max(0, Number(price || 0));
  const val = Math.max(0, Number(promo.discountValue || 0));
  const disc =
    promo.discountType === 'percent'
      ? Math.round((p * Math.min(100, val)) / 100)
      : Math.round(val);
  return { ok: true, discountAmount: Math.max(0, Math.min(p, disc)) };
}

app.get('/api/admin/promos', requireAdminToken, async (_req, res) => {
  const cfg = await getConfig();
  return res.json({ ok: true, promos: Array.isArray(cfg.promoCodes) ? cfg.promoCodes : [] });
});

app.post('/api/admin/promos', requireAdminToken, async (req, res) => {
  const { code, discountType, discountValue, maxUses, productSkus } = req.body || {};
  const cleanCode = String(
    code || `TOM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  )
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  const val = Number(discountValue || 0);
  if (!cleanCode || Number.isNaN(val) || val <= 0) {
    return res.status(400).json({ ok: false, error: 'Kode promo dan nilai diskon (> 0) wajib diisi.' });
  }
  const cfg = await getConfig();
  const list = Array.isArray(cfg.promoCodes) ? [...cfg.promoCodes] : [];
  if (list.some((x) => x.code === cleanCode)) {
    return res.status(409).json({ ok: false, error: `Kode promo ${cleanCode} sudah ada.` });
  }
  const newPromo = {
    id: `PROMO-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    code: cleanCode,
    discountType: discountType === 'percent' ? 'percent' : 'fixed',
    discountValue: discountType === 'percent' ? Math.min(90, val) : Math.round(val),
    maxUses: Math.max(0, Math.round(Number(maxUses || 0))),
    usedCount: 0,
    productSkus: Array.isArray(productSkus) ? productSkus.map((s) => String(s).trim()).filter(Boolean) : [],
    isActive: true,
    createdAt: new Date().toISOString(),
  };
  list.unshift(newPromo);
  await saveConfig({ promoCodes: list });
  return res.status(201).json({ ok: true, promo: newPromo });
});

app.patch('/api/admin/promos/:id', requireAdminToken, async (req, res) => {
  const cfg = await getConfig();
  const list = Array.isArray(cfg.promoCodes) ? [...cfg.promoCodes] : [];
  const idx = list.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ ok: false, error: 'Promo tidak ditemukan.' });
  if (typeof req.body?.isActive === 'boolean') {
    list[idx] = { ...list[idx], isActive: req.body.isActive };
  }
  await saveConfig({ promoCodes: list });
  return res.json({ ok: true, promo: list[idx] });
});

app.delete('/api/admin/promos/:id', requireAdminToken, async (req, res) => {
  const cfg = await getConfig();
  const list = (Array.isArray(cfg.promoCodes) ? cfg.promoCodes : []).filter(
    (p) => p.id !== req.params.id
  );
  await saveConfig({ promoCodes: list });
  return res.json({ ok: true });
});

app.post('/api/promo/validate', async (req, res) => {
  const { code, sku_code, price } = req.body || {};
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) {
    return res.status(400).json({ ok: false, error: 'Masukkan kode promo.' });
  }
  const cfg = await getConfig();
  const promo = (cfg.promoCodes || []).find((p) => p.code === cleanCode);
  if (!promo) {
    return res.status(404).json({ ok: false, error: 'Kode promo tidak ditemukan.' });
  }

  // Hitung harga asli dari server jika sku_code dikirim (abaikan manipulasi harga dari client)
  let serverPrice = Math.max(0, Number(price || 0));
  const skuClean = String(sku_code || '').trim();
  if (skuClean) {
    const buyer = await getBuyerFromReq(req);
    const isAdminBuyer = isValidAdminRequest(req, cfg);
    const discountPct = !isAdminBuyer && buyer ? getBuyerMembershipDiscount(buyer, cfg) : 0;
    const [cached, dbProduct] = await Promise.all([
      getPricelistCache('prepaid'),
      findProductBySku(skuClean),
    ]);
    const cachedProduct = (cached?.data || []).find((p) => p.buyer_sku_code === skuClean);
    const basePrice = dbProduct
      ? Number(dbProduct.base_price)
      : cachedProduct
        ? Number(cachedProduct.price) || 0
        : 0;
    let computed = isAdminBuyer && basePrice > 0
      ? basePrice
      : dbProduct?.is_custom_price
        ? Number(dbProduct.sell_price)
        : basePrice > 0
          ? calculateSellingPrice(basePrice, cfg, discountPct)
          : 0;
    if (!isAdminBuyer && dbProduct?.is_custom_price && discountPct > 0) {
      const disc = Math.round(computed * (1 - discountPct / 100));
      computed = basePrice > 0 ? Math.max(basePrice + 1, disc) : Math.max(0, disc);
    }
    if (!isAdminBuyer) {
      const prodDisc = Math.max(0, Number(cfg.productDiscounts?.[skuClean] || 0));
      if (prodDisc > 0) {
        computed = basePrice > 0 ? Math.max(basePrice + 1, computed - prodDisc) : Math.max(100, computed - prodDisc);
      }
    }
    if (computed > 0) {
      serverPrice = computed;
    }
  }

  const check = computePromoDiscount(promo, serverPrice, skuClean);
  if (!check.ok) {
    return res.status(400).json({ ok: false, error: check.error });
  }
  return res.json({
    ok: true,
    code: promo.code,
    discountType: promo.discountType,
    discountValue: promo.discountValue,
    discountAmount: check.discountAmount,
    finalPrice: Math.max(0, serverPrice - check.discountAmount),
  });
});

app.delete('/api/admin/products/:id', requireAdminToken, async (req, res) => {
  const resDel = await deleteManualProductById(req.params.id);
  if (resDel.error === 'NOT_FOUND') {
    return res.status(404).json({ ok: false, error: 'Produk tidak ditemukan.' });
  }
  if (resDel.error === 'CANNOT_DELETE_DIGIFLAZZ') {
    return res.status(400).json({
      ok: false,
      error: 'Produk Digiflazz tidak bisa dihapus permanen (nonaktifkan saja via toggle Aktif).',
    });
  }
  invalidateStoreSnapshotCache();
  return res.json({ ok: true, message: 'Produk manual berhasil dihapus.' });
});

// --- Cek Saldo Digiflazz (POST /v1/cek-saldo) ---
app.post('/api/saldo', requireAdminToken, async (req, res) => {
  try {
    const cfg = await getConfig();
    const username = (req.body?.username || cfg.username || '').trim();
    const apiKey = (req.body?.apiKey || cfg.apiKey || '').trim();

    if (!username || !apiKey) {
      return res.status(400).json({
        ok: false,
        error: 'Username dan API Key Digiflazz belum diatur.',
      });
    }

    const result = await cekSaldo({ username, apiKey });
    const deposit = result.json?.data?.deposit;
    if (!result.ok || deposit === undefined) {
      let errMsg =
        result.json?.data?.message ||
        result.json?.message ||
        'Gagal mengecek saldo Digiflazz.';
      if (String(errMsg).toLowerCase().includes('signature')) {
        errMsg += ' (Pastikan memakai Production API Key, bukan Development Key dev-..., dan Username sesuai menu Atur Koneksi API Digiflazz.)';
      }
      return res.status(result.ok ? 400 : result.status).json({
        ok: false,
        error: errMsg,
        raw: result.json,
      });
    }

    return res.json({
      ok: true,
      deposit: Number(deposit),
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Gagal menghubungi Digiflazz: ${err.message}`,
    });
  }
});

const AUTO_SYNC_COOLDOWN_MS = 2 * 60 * 1000; // 2 menit cooldown agar tidak kena rate-limit Digiflazz
let prepaidAutoSyncPromise = null;

async function autoRegisterUnmatchedDigiflazzGames(prepaidList = [], existingDbGames = []) {
  const existingIds = new Set((existingDbGames || []).map((g) => g.id));
  const existingBrandKeys = new Set();
  for (const g of GAMES_CATALOG) {
    for (const kw of g.brandKeywords || []) existingBrandKeys.add(String(kw).toUpperCase());
  }
  for (const dg of existingDbGames || []) {
    for (const kw of dg.input_fields?.brandKeywords || []) existingBrandKeys.add(String(kw).toUpperCase());
  }

  const brandSamples = new Map();
  for (const item of prepaidList || []) {
    if (isCheckNicknameProduct(item)) continue;
    const rawBrand = String(item.brand || '').trim();
    if (!rawBrand) continue;
    const upper = rawBrand.toUpperCase();
    if (existingBrandKeys.has(upper)) continue;
    if (GAMES_CATALOG.some((g) => matchProductToGame(item, g))) continue;
    if (!brandSamples.has(upper)) {
      brandSamples.set(upper, { rawBrand, category: String(item.category || '').trim() });
    }
  }

  for (const [upper, info] of brandSamples.entries()) {
    const slug = upper.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) continue;
    const gameId = `df-${slug}`;
    if (existingIds.has(gameId)) continue;
    const title = info.rawBrand
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());
    await prisma.game.upsert({
      where: { id: gameId },
      create: {
        id: gameId,
        name: title,
        slug: gameId,
        thumbnail: '',
        is_active: true,
        input_fields: {
          isAutoDigiflazzGame: true,
          isManualGame: false,
          shortName: title,
          publisher: title,
          category: 'Voucher & Lainnya',
          badge: 'Baru',
          brandKeywords: [upper],
          needsServer: false,
          needsPassword: false,
          idLabel: 'User ID / Nomor Tujuan',
          customerNoFormat: 'id_only',
        },
      },
      update: {},
    });
    existingIds.add(gameId);
  }
}

async function syncPrepaidWithCatalogAndDb(prepaidList = [], cfg) {
  await syncGamesCatalog(GAMES_CATALOG, cfg.disabledGames);
  const existingDbGames = await listGames();
  await autoRegisterUnmatchedDigiflazzGames(prepaidList, existingDbGames);
  const allGames = getAllGamesMerged(await listGames());

  const mappedProducts = [];
  for (const item of prepaidList) {
    if (isCheckNicknameProduct(item)) continue;
    const matchedGame = allGames.find((g) => matchProductToGame(item, g));
    if (!matchedGame) continue;
    const basePrice = Number(item.price || 0);
    mappedProducts.push({
      game_id: matchedGame.id,
      sku_code: String(item.buyer_sku_code || '').trim(),
      name: String(item.product_name || item.buyer_sku_code || '').trim(),
      base_price: basePrice,
      sell_price: calculateSellingPrice(basePrice, cfg),
      is_active: Boolean(item.buyer_product_status && item.seller_product_status),
    });
  }
  await syncProductsToDb(mappedProducts);
}

async function syncPrepaidPricelistFromDigiflazz({ username, apiKey, cfg, filters = {} }) {
  const upstream = await fetchPriceList({
    username,
    apiKey,
    cmd: 'prepaid',
    code: filters.code,
    brand: filters.brand,
    category: filters.category,
    type: filters.type,
  });

  const isArrayData = Array.isArray(upstream.json?.data);
  if (!upstream.ok || !isArrayData) {
    const errMsg =
      upstream.json?.data?.message ||
      upstream.json?.message ||
      `Digiflazz mengembalikan status HTTP ${upstream.status}`;
    const err = new Error(errMsg);
    err.status = upstream.ok ? 400 : upstream.status;
    err.rc = upstream.json?.data?.rc || null;
    err.raw = upstream.json;
    throw err;
  }

  const meta = {
    cmd: 'prepaid',
    endpoint: upstream.endpoint,
    fetchedAt: new Date().toISOString(),
    count: upstream.json.data.length,
    filters: {
      code: filters.code || null,
      category: filters.category || null,
      brand: filters.brand || null,
      type: filters.type || null,
    },
  };

  await setPricelistCache('prepaid', { data: upstream.json.data, meta });
  await syncPrepaidWithCatalogAndDb(upstream.json.data, cfg);

  return { data: upstream.json.data, meta };
}

app.post('/api/store/sync-prices', async (_req, res) => {
  try {
    const [cfg, cached] = await Promise.all([
      getConfig(),
      getPricelistCache('prepaid'),
    ]);
    const username = String(cfg.username || '').trim();
    const apiKey = String(cfg.apiKey || '').trim();
    if (!username || !apiKey) {
      return res.json({ ok: true, synced: false, reason: 'NO_CREDENTIALS' });
    }

    const lastFetchedMs = cached?.meta?.fetchedAt
      ? new Date(cached.meta.fetchedAt).getTime()
      : 0;
    if (lastFetchedMs && Date.now() - lastFetchedMs < AUTO_SYNC_COOLDOWN_MS) {
      return res.json({
        ok: true,
        synced: false,
        reason: 'FRESH',
        fetchedAt: cached.meta.fetchedAt,
      });
    }

    if (!prepaidAutoSyncPromise) {
      prepaidAutoSyncPromise = syncPrepaidPricelistFromDigiflazz({
        username,
        apiKey,
        cfg,
      }).finally(() => {
        prepaidAutoSyncPromise = null;
      });
    }

    const result = await prepaidAutoSyncPromise;
    return res.json({
      ok: true,
      synced: true,
      fetchedAt: result.meta.fetchedAt,
      count: result.meta.count,
    });
  } catch (err) {
    return res.json({
      ok: false,
      synced: false,
      error: err.message,
    });
  }
});

// --- Price List Endpoints (Admin Only) ---
app.get('/api/price-list/cache', requireAdminToken, async (req, res) => {
  const cmd = req.query.cmd === 'pasca' ? 'pasca' : 'prepaid';
  const cached = await getPricelistCache(cmd);
  if (!cached) {
    return res.json({ ok: true, cached: false, data: [], meta: null });
  }
  return res.json({
    ok: true,
    cached: true,
    data: cached.data || [],
    meta: cached.meta || null,
  });
});

app.post('/api/price-list', requireAdminToken, async (req, res) => {
  try {
    const cfg = await getConfig();
    const body = req.body || {};
    const username = (body.username || cfg.username || '').trim();
    const apiKey = (body.apiKey || cfg.apiKey || '').trim();
    const cmd = body.cmd === 'pasca' ? 'pasca' : 'prepaid';

    if (!username || !apiKey) {
      return res.status(400).json({
        ok: false,
        error:
          'Username dan API Key Digiflazz wajib diisi terlebih dahulu di Pengaturan API.',
      });
    }

    if (cmd === 'prepaid') {
      const result = await syncPrepaidPricelistFromDigiflazz({
        username,
        apiKey,
        cfg,
        filters: body,
      });
      return res.json({
        ok: true,
        data: result.data,
        meta: result.meta,
      });
    }

    const upstream = await fetchPriceList({
      username,
      apiKey,
      cmd,
      code: body.code,
      brand: body.brand,
      category: body.category,
      type: body.type,
    });

    const isArrayData = Array.isArray(upstream.json?.data);
    if (!upstream.ok || !isArrayData) {
      const errMsg =
        upstream.json?.data?.message ||
        upstream.json?.message ||
        `Digiflazz mengembalikan status HTTP ${upstream.status}`;
      return res.status(upstream.ok ? 400 : upstream.status).json({
        ok: false,
        error: errMsg,
        rc: upstream.json?.data?.rc || null,
        raw: upstream.json,
      });
    }

    const meta = {
      cmd,
      endpoint: upstream.endpoint,
      fetchedAt: new Date().toISOString(),
      count: upstream.json.data.length,
      filters: {
        code: body.code || null,
        category: body.category || null,
        brand: body.brand || null,
        type: body.type || null,
      },
    };

    await setPricelistCache(cmd, { data: upstream.json.data, meta });
    if (cmd === 'prepaid') {
      await syncPrepaidWithCatalogAndDb(upstream.json.data, cfg);
    }
    invalidateStoreSnapshotCache();

    return res.json({
      ok: true,
      data: upstream.json.data,
      meta,
    });
  } catch (err) {
    return res.status(err.status || 500).json({
      ok: false,
      error: err.status ? err.message : `Gagal menghubungi API Digiflazz: ${err.message}`,
      rc: err.rc || null,
      raw: err.raw || undefined,
    });
  }
});

function getActiveFlashSaleMap(cfg) {
  const fsCfg = cfg?.flashSaleConfig;
  if (!fsCfg || !fsCfg.enabled) return { active: false, endsAt: '', map: new Map() };
  if (fsCfg.endsAt) {
    const endMs = new Date(fsCfg.endsAt).getTime();
    if (!Number.isFinite(endMs) || endMs <= Date.now()) {
      return { active: false, endsAt: fsCfg.endsAt, map: new Map() };
    }
  }
  const map = new Map();
  for (const item of Array.isArray(fsCfg.items) ? fsCfg.items : []) {
    const sku = String(item?.sku || '').trim();
    const flashPrice = Math.max(0, Number(item?.flashPrice || 0));
    const stock = Math.max(0, Number(item?.stock || 0));
    if (sku && flashPrice > 0) {
      map.set(sku, { sku, gameId: String(item.gameId || ''), flashPrice, stock });
    }
  }
  return { active: true, endsAt: fsCfg.endsAt || '', map };
}

// --- Storefront Games + Synced Products ---
function getAllGamesMerged(dbGames = []) {
  const catalogIds = new Set(GAMES_CATALOG.map((g) => g.id));
  const dbMap = new Map((dbGames || []).map((dg) => [dg.id, dg]));
  const baseCatalog = GAMES_CATALOG.map((bg) => {
    const dg = dbMap.get(bg.id);
    const f = dg?.input_fields;
    if (!dg || !f?.adminEdited) return bg;
    return {
      ...bg,
      name: dg.name || bg.name,
      shortName: f.shortName || dg.name || bg.shortName,
      publisher: f.publisher || bg.publisher,
      category: f.category || bg.category,
      thumbnail: dg.thumbnail || bg.thumbnail,
      inputMode: f.inputMode || bg.inputMode,
      needsServer: f.needsServer !== undefined ? Boolean(f.needsServer) : bg.needsServer,
      needsPassword: f.needsPassword !== undefined ? Boolean(f.needsPassword) : bg.needsPassword,
      needsExtra: f.needsExtra !== undefined ? Boolean(f.needsExtra) : bg.needsExtra,
      serverType: f.needsServer ? (bg.serverType === 'select' ? 'select' : 'input') : 'none',
      idLabel: f.idLabel || bg.idLabel,
      serverLabel: f.serverLabel !== undefined ? f.serverLabel : bg.serverLabel,
      extraLabel: f.extraLabel !== undefined ? f.extraLabel : bg.extraLabel,
      extraPlaceholder: f.extraLabel ? `Masukkan ${f.extraLabel}` : bg.extraPlaceholder,
      helperText: f.helperText !== undefined ? f.helperText : bg.helperText,
      customerNoFormat: f.customerNoFormat || bg.customerNoFormat,
      defaultCheckSku: f.defaultCheckSku !== undefined ? f.defaultCheckSku : bg.defaultCheckSku,
      dropdownLabel: f.dropdownLabel || '',
      dropdownOptions: Array.isArray(f.dropdownOptions) ? f.dropdownOptions : [],
      dropdown2Label: f.dropdown2Label || '',
      dropdown2Options: Array.isArray(f.dropdown2Options) ? f.dropdown2Options : [],
    };
  });
  const customGames = (dbGames || [])
    .filter(
      (dg) =>
        !catalogIds.has(dg.id) &&
        (dg.input_fields?.isCustomGame || dg.input_fields?.isAutoDigiflazzGame)
    )
    .map((dg) => {
      const f = dg.input_fields || {};
      const isAutoDf = Boolean(f.isAutoDigiflazzGame);
      const isOchiGame = Boolean(f.isOchiStoreGame);
      return {
        id: dg.id,
        name: dg.name,
        shortName: f.shortName || dg.name,
        publisher:
          f.publisher && !/^non[-_\s]*digiflazz$/i.test(String(f.publisher).trim())
            ? f.publisher
            : isAutoDf
              ? dg.name
              : 'Tomsky Shop',
        category: f.category || (isAutoDf ? 'Voucher & Lainnya' : 'Lainnya'),
        badge: f.badge || (isAutoDf ? 'Baru' : isOchiGame ? 'Instan' : f.inputMode === 'via_login' ? 'Via Login' : 'Manual'),
        accent: isAutoDf || isOchiGame ? '#14b8a6' : '#8b5cf6',
        icon: (f.shortName || dg.name || 'GM').slice(0, 3).toUpperCase(),
        thumbnail: dg.thumbnail || '',
        brandKeywords: Array.isArray(f.brandKeywords) ? f.brandKeywords : [],
        isCustomGame: Boolean(f.isCustomGame),
        isAutoDigiflazzGame: isAutoDf,
        isOchiStoreGame: isOchiGame,
        isManualGame: isAutoDf || isOchiGame ? false : f.isManualGame !== undefined ? Boolean(f.isManualGame) : true,
        inputMode: f.inputMode || (isAutoDf ? 'id_server' : 'via_login'),
        needsServer: Boolean(f.needsServer),
        needsPassword: Boolean(f.needsPassword),
        needsExtra: Boolean(f.needsExtra),
        serverType: f.needsServer ? 'input' : 'none',
        idLabel: f.idLabel || 'Email / Akun Login',
        serverLabel: f.serverLabel || '',
        extraLabel: f.extraLabel || '',
        idPlaceholder: f.inputMode === 'via_login' ? 'contoh@gmail.com' : 'Masukkan User ID',
        serverPlaceholder: f.needsServer ? `Masukkan ${f.serverLabel || 'Server / Zone ID'}` : '',
        extraPlaceholder: f.extraLabel ? `Masukkan ${f.extraLabel}` : '',
        helperText: f.helperText || '',
        customerNoFormat: f.customerNoFormat || (f.needsServer ? 'concat' : 'id_only'),
        defaultCheckSku: f.defaultCheckSku || '',
        dropdownLabel: f.dropdownLabel || '',
        dropdownOptions: Array.isArray(f.dropdownOptions) ? f.dropdownOptions : [],
        dropdown2Label: f.dropdown2Label || '',
        dropdown2Options: Array.isArray(f.dropdown2Options) ? f.dropdown2Options : [],
      };
    });
  return [...baseCatalog, ...customGames];
}

function buildStoreGamesPayload({ cfg, cached, dbGames, dbProducts, buyer, isAdmin }) {
  const discountPct = isAdmin ? 0 : getBuyerMembershipDiscount(buyer, cfg);
  const productDiscounts = cfg.productDiscounts || {};
  const productDropdowns = cfg.productDropdowns || {};
  const fsState = getActiveFlashSaleMap(cfg);
  const prepaidList = Array.isArray(cached?.data) ? cached.data : [];
  const dbThumbMap = new Map((dbGames || []).map((g) => [g.id, g.thumbnail || '']));
  const dbProductBySku = new Map((dbProducts || []).map((p) => [p.sku_code, p]));
  const allGames = getAllGamesMerged(dbGames);

  const games = allGames.map((game) => {
    const customCheck =
      cfg.gameCheckSkus?.[game.id] ||
      (game.id === 'mlbb-gift-skin' ? cfg.gameCheckSkus?.['mobile-legends'] : null) ||
      {};
    const autoDetectedSku = autoDetectCheckSkuForGame(game, prepaidList);
    const checkSku =
      customCheck.sku !== undefined
        ? customCheck.sku
        : autoDetectedSku || game.defaultCheckSku || '';
    const customerNoFormat = customCheck.format || game.customerNoFormat;

    const seenSkus = new Set();
    const matchedProducts = prepaidList
      .filter((p) => matchProductToGame(p, game) && !isCheckNicknameProduct(p))
      .map((p) => {
        seenSkus.add(p.buyer_sku_code);
        const override = dbProductBySku.get(p.buyer_sku_code);
        const basePrice = Number(p.price) || 0;
        let sellPrice = isAdmin
          ? basePrice
          : override?.is_custom_price
            ? Number(override.sell_price)
            : calculateSellingPrice(basePrice, cfg, discountPct);
        if (!isAdmin && override?.is_custom_price && discountPct > 0) {
          const disc = Math.round(sellPrice * (1 - discountPct / 100));
          sellPrice = basePrice > 0 ? Math.max(basePrice + 1, disc) : Math.max(0, disc);
        }
        const prodDisc = !isAdmin ? Math.max(0, Number(productDiscounts[p.buyer_sku_code] || 0)) : 0;
        const originalPrice = sellPrice;
        if (prodDisc > 0) {
          sellPrice = basePrice > 0 ? Math.max(basePrice + 1, sellPrice - prodDisc) : Math.max(100, sellPrice - prodDisc);
        }
        const fsItem = !isAdmin && fsState.active ? fsState.map.get(p.buyer_sku_code) : null;
        let isFlashSale = false;
        let flashSaleStock = 0;
        if (fsItem) {
          const fsPrice = basePrice > 0 ? Math.max(basePrice + 1, fsItem.flashPrice) : Math.max(100, fsItem.flashPrice);
          if (fsPrice < sellPrice) {
            sellPrice = fsPrice;
            isFlashSale = true;
            flashSaleStock = fsItem.stock || 20;
          }
        }
        const effectiveDisc = sellPrice < originalPrice ? originalPrice - sellPrice : prodDisc;
        const isActive =
          override !== undefined
            ? Boolean(override.is_active) && Boolean(p.buyer_product_status) && Boolean(p.seller_product_status)
            : Boolean(p.buyer_product_status) && Boolean(p.seller_product_status);
        return {
          buyer_sku_code: p.buyer_sku_code,
          product_name: override?.is_custom_name ? override.name : p.product_name,
          image_url: toMediaUrl(
            override?.image_url || '',
            `/media/product/${encodeURIComponent(p.buyer_sku_code)}`
          ),
          provider_type: 'DIGIFLAZZ',
          category: p.category,
          brand: p.brand,
          type: p.type,
          base_price: basePrice,
          sell_price: sellPrice,
          original_price: sellPrice < originalPrice ? originalPrice : null,
          discount_amount: effectiveDisc,
          isFlashSale,
          flashSaleStock,
          dropdownConfig: productDropdowns[p.buyer_sku_code] || null,
          isAdminCostPrice: isAdmin,
          is_active: isActive,
          unlimited_stock: Boolean(p.unlimited_stock),
          stock: Number(p.stock || 0),
          multi: Boolean(p.multi),
          start_cut_off: p.start_cut_off || '',
          end_cut_off: p.end_cut_off || '',
          desc: p.desc || '',
        };
      });

    // Gabungkan produk Manual & OchiStore untuk game ini
    for (const mp of dbProducts || []) {
      if (
        mp.game_id === game.id &&
        (mp.provider_type === 'MANUAL' || mp.provider_type === 'OCHISTORE') &&
        !seenSkus.has(mp.sku_code)
      ) {
        const mBase = Number(mp.base_price || 0);
        let mSell =
          isAdmin && mBase > 0
            ? mBase
            : mp.provider_type === 'OCHISTORE' && !mp.is_custom_price && mBase > 0
              ? calculateSellingPrice(mBase, cfg, discountPct)
              : Number(mp.sell_price || 0);
        if (!isAdmin && discountPct > 0 && (mp.is_custom_price || mp.provider_type === 'MANUAL')) {
          const mMemberDisc = Math.round(mSell * (1 - discountPct / 100));
          mSell = mBase > 0 ? Math.max(mBase + 1, mMemberDisc) : Math.max(0, mMemberDisc);
        }
        const mDisc = !isAdmin ? Math.max(0, Number(productDiscounts[mp.sku_code] || 0)) : 0;
        const mOrig = mSell;
        if (mDisc > 0) {
          mSell = mBase > 0 ? Math.max(mBase + 1, mSell - mDisc) : Math.max(100, mSell - mDisc);
        }
        const mFsItem = !isAdmin && fsState.active ? fsState.map.get(mp.sku_code) : null;
        let mIsFlashSale = false;
        let mFsStock = 0;
        if (mFsItem) {
          const mFsPrice = mBase > 0 ? Math.max(mBase + 1, mFsItem.flashPrice) : Math.max(100, mFsItem.flashPrice);
          if (mFsPrice < mSell) {
            mSell = mFsPrice;
            mIsFlashSale = true;
            mFsStock = mFsItem.stock || 20;
          }
        }
        matchedProducts.push({
          buyer_sku_code: mp.sku_code,
          product_name: mp.name,
          image_url: toMediaUrl(
            mp.image_url || '',
            `/media/product/${encodeURIComponent(mp.sku_code)}`
          ),
          provider_type: mp.provider_type,
          category: game.category,
          brand: game.shortName,
          type: mp.provider_type === 'OCHISTORE' ? 'Otomatis' : 'Manual',
          base_price: mBase,
          sell_price: mSell,
          original_price: mSell < mOrig ? mOrig : null,
          discount_amount: mSell < mOrig ? mOrig - mSell : mDisc,
          isFlashSale: mIsFlashSale,
          flashSaleStock: mFsStock,
          dropdownConfig: productDropdowns[mp.sku_code] || null,
          isAdminCostPrice: isAdmin,
          is_active: Boolean(mp.is_active),
          unlimited_stock: true,
          stock: 999,
          multi: true,
        });
      }
    }

    matchedProducts.sort((a, b) => a.sell_price - b.sell_price);

    return {
      ...game,
      thumbnail: toMediaUrl(
        dbThumbMap.get(game.id) || game.thumbnail || '',
        `/media/game/${encodeURIComponent(game.id)}`
      ),
      disabled: (cfg.disabledGames || []).includes(game.id),
      checkSku,
      autoDetectedCheckSku: autoDetectedSku,
      customerNoFormat,
      productCount: matchedProducts.length,
      products: matchedProducts,
    };
  });

  const orderList = Array.isArray(cfg.gameOrder) ? cfg.gameOrder : [];
  if (orderList.length > 0) {
    const rank = new Map(orderList.map((id, idx) => [id, idx]));
    games.sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id) : 99999;
      const rb = rank.has(b.id) ? rank.get(b.id) : 99999;
      return ra - rb;
    });
  }

  return {
    hasCredentials: Boolean(cfg.username && cfg.apiKey),
    testingMode: Boolean(cfg.testingMode),
    lastSync: cached?.meta?.fetchedAt || null,
    totalCachedProducts: prepaidList.length,
    games,
  };
}

let storeSnapshotCache = null;
let storeSnapshotAt = 0;
let configCacheData = null;
let configCacheAt = 0;
const STORE_SNAPSHOT_TTL_MS = 30 * 1000;
const MEDIA_CACHE_TTL_MS = 5 * 60 * 1000;
const mediaBufferCache = new Map();

function isDataImageUrl(val) {
  return typeof val === 'string' && val.startsWith('data:image/');
}

function dataUrlHash(val) {
  return crypto.createHash('md5').update(val).digest('hex').slice(0, 10);
}

function toMediaUrl(rawVal, pathPrefix) {
  if (isDataImageUrl(rawVal)) {
    return `${pathPrefix}?v=${dataUrlHash(rawVal)}`;
  }
  return rawVal || '';
}

function parseDataImageUrl(rawVal) {
  if (!isDataImageUrl(rawVal)) return null;
  const m = rawVal.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  return {
    mime: m[1],
    buffer: Buffer.from(m[2], 'base64'),
    etag: dataUrlHash(rawVal),
  };
}

async function serveCachedMedia(req, res, cacheKey, loadRawFn) {
  try {
    const now = Date.now();
    let item = mediaBufferCache.get(cacheKey);
    if (!item || now - item.at >= MEDIA_CACHE_TTL_MS) {
      const rawVal = await loadRawFn();
      const parsed = parseDataImageUrl(rawVal);
      if (!parsed) {
        return res.status(404).end();
      }
      item = { ...parsed, at: now };
      mediaBufferCache.set(cacheKey, item);
    }
    const quotedEtag = `"${item.etag}"`;
    if (req.get('if-none-match') === quotedEtag) {
      return res.status(304).end();
    }
    res.setHeader('Content-Type', item.mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('ETag', quotedEtag);
    return res.send(item.buffer);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}

function invalidateStoreSnapshotCache() {
  storeSnapshotCache = null;
  storeSnapshotAt = 0;
  configCacheData = null;
  configCacheAt = 0;
  mediaBufferCache.clear();
}

async function getConfigCached() {
  const now = Date.now();
  if (storeSnapshotCache?.cfg && now - storeSnapshotAt < STORE_SNAPSHOT_TTL_MS) {
    return storeSnapshotCache.cfg;
  }
  if (configCacheData && now - configCacheAt < STORE_SNAPSHOT_TTL_MS) {
    return configCacheData;
  }
  const cfg = await getConfig();
  configCacheData = cfg;
  configCacheAt = Date.now();
  return cfg;
}

async function getStoreSnapshotCached() {
  const now = Date.now();
  if (storeSnapshotCache && now - storeSnapshotAt < STORE_SNAPSHOT_TTL_MS) {
    return storeSnapshotCache;
  }
  const [cfg, siteSettings, cached, dbGames, dbProducts] = await Promise.all([
    getConfigCached(),
    getSiteSettingsLight(),
    getPricelistCache('prepaid'),
    listGamesLight(),
    listAllProductsLight(),
  ]);
  storeSnapshotCache = { cfg, siteSettings, cached, dbGames, dbProducts };
  storeSnapshotAt = Date.now();
  return storeSnapshotCache;
}

app.get('/media/hero', (req, res) =>
  serveCachedMedia(req, res, 'site:hero', () => getSiteSettingMediaRaw('hero_banner_url'))
);

app.get('/media/logo', (req, res) =>
  serveCachedMedia(req, res, 'site:logo', () => getSiteSettingMediaRaw('logo_url'))
);

app.get('/media/promo-popup', (req, res) =>
  serveCachedMedia(req, res, 'config:promo-popup', async () => {
    const cfg = await getConfigCached();
    return cfg.promoPopup?.imageUrl || '';
  })
);

app.get('/media/game/:gameId', (req, res) => {
  const gameId = String(req.params.gameId || '').trim();
  return serveCachedMedia(req, res, `game:${gameId}`, () => getGameThumbnailRaw(gameId));
});

app.get('/media/product/:sku', (req, res) => {
  const sku = String(req.params.sku || '').trim();
  return serveCachedMedia(req, res, `product:${sku}`, () => getProductImageRaw(sku));
});

app.get('/api/bootstrap', async (req, res) => {
  try {
    const hasAuth = Boolean(req.get('authorization'));
    const [snapshot, buyer] = await Promise.all([
      getStoreSnapshotCached(),
      hasAuth ? getBuyerFromReq(req) : Promise.resolve(null),
    ]);
    const { cfg, siteSettings, cached, dbGames, dbProducts } = snapshot;
    const isAdmin = isValidAdminRequest(req, cfg);
    res.json({
      ok: true,
      runtime: IS_SERVERLESS ? 'netlify' : 'localhost',
      settings: sanitizeSiteSettingsForClient(siteSettings),
      paymentAccounts: PAYMENT_ACCOUNTS,
      config: buildClientConfigPayload(cfg, isAdmin),
      isAdmin,
      buyer: buyer ? sanitizeBuyer(buyer) : null,
      ...buildStoreGamesPayload({ cfg, cached, dbGames, dbProducts, buyer, isAdmin }),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/store/games', async (req, res) => {
  const hasAuth = Boolean(req.get('authorization'));
  const [snapshot, buyer] = await Promise.all([
    getStoreSnapshotCached(),
    hasAuth ? getBuyerFromReq(req) : Promise.resolve(null),
  ]);
  const { cfg, cached, dbGames, dbProducts } = snapshot;
  const isAdmin = isValidAdminRequest(req, cfg);
  res.json({
    ok: true,
    ...buildStoreGamesPayload({ cfg, cached, dbGames, dbProducts, buyer, isAdmin }),
  });
});

// --- Daftar Harga Publik (Reguler vs Membership Tom / TomTom / TomTomTom) ---
app.get('/api/price-table', async (_req, res) => {
  const [cfg, cached, dbGames, dbProducts] = await Promise.all([
    getConfig(),
    getPricelistCache('prepaid'),
    listGames(),
    listAllProducts(),
  ]);
  const prepaidList = Array.isArray(cached?.data) ? cached.data : [];
  const dbProductBySku = new Map((dbProducts || []).map((p) => [p.sku_code, p]));
  const allGames = getAllGamesMerged(dbGames);

  const mc = cfg.membershipConfig || {};
  const dTom = Number(mc.tom?.discountPercent ?? 1);
  const dTomTom = Number(mc.tomtom?.discountPercent ?? 2);
  const dTomTomTom = Number(mc.tomtomtom?.discountPercent ?? 3);

  const calcTier = (basePrice, customSell, discPct) => {
    if (customSell !== null) {
      if (discPct <= 0) return customSell;
      const d = Math.round(customSell * (1 - discPct / 100));
      return basePrice > 0 ? Math.max(basePrice + 1, d) : Math.max(0, d);
    }
    return calculateSellingPrice(basePrice, cfg, discPct);
  };

  const rows = [];
  for (const game of allGames) {
    if ((cfg.disabledGames || []).includes(game.id)) continue;
    const seenSkus = new Set();

    for (const p of prepaidList) {
      if (!matchProductToGame(p, game) || isCheckNicknameProduct(p)) continue;
      seenSkus.add(p.buyer_sku_code);
      const override = dbProductBySku.get(p.buyer_sku_code);
      const basePrice = Number(p.price) || 0;
      const customSell = override?.is_custom_price ? Number(override.sell_price) : null;
      const isActive =
        override !== undefined
          ? Boolean(override.is_active) && Boolean(p.buyer_product_status) && Boolean(p.seller_product_status)
          : Boolean(p.buyer_product_status) && Boolean(p.seller_product_status);

      rows.push({
        game_id: game.id,
        game_name: game.shortName || game.name,
        sku_code: p.buyer_sku_code,
        product_name: override?.is_custom_name ? override.name : p.product_name,
        is_active: isActive,
        price_regular: calcTier(basePrice, customSell, 0),
        price_tom: calcTier(basePrice, customSell, dTom),
        price_tomtom: calcTier(basePrice, customSell, dTomTom),
        price_tomtomtom: calcTier(basePrice, customSell, dTomTomTom),
      });
    }

    for (const mp of dbProducts || []) {
      if (
        mp.game_id === game.id &&
        (mp.provider_type === 'MANUAL' || mp.provider_type === 'OCHISTORE') &&
        !seenSkus.has(mp.sku_code)
      ) {
        const basePrice = Number(mp.base_price || 0);
        const customSell = mp.is_custom_price || mp.provider_type === 'MANUAL' ? Number(mp.sell_price || 0) : null;
        rows.push({
          game_id: game.id,
          game_name: game.shortName || game.name,
          sku_code: mp.sku_code,
          product_name: mp.name,
          is_active: Boolean(mp.is_active),
          price_regular: calcTier(basePrice, customSell, 0),
          price_tom: calcTier(basePrice, customSell, dTom),
          price_tomtom: calcTier(basePrice, customSell, dTomTom),
          price_tomtomtom: calcTier(basePrice, customSell, dTomTomTom),
        });
      }
    }
  }

  res.json({
    ok: true,
    tiers: {
      regular: { name: 'Regular', discountPercent: 0 },
      tom: { name: mc.tom?.name || 'Tier Tom', discountPercent: dTom },
      tomtom: { name: mc.tomtom?.name || 'Tier TomTom', discountPercent: dTomTom },
      tomtomtom: { name: mc.tomtomtom?.name || 'Tier TomTomTom', discountPercent: dTomTomTom },
    },
    products: rows,
  });
});

// --- Cek ID & Server Game via Digiflazz API ---
const checkIdInFlightMap = new Map();
const statusCheckInFlightMap = new Map();
const statusSpamTracker = new Map();

app.post('/api/game/check-id', async (req, res) => {
  try {
    const cfg = await getConfig();
    const { gameId, userId, zoneId, buyer_sku_code, checkSkuCode, formatOverride, testing } =
      req.body || {};

    const allGames = getAllGamesMerged(await listGamesLight());
    const game = allGames.find((g) => g.id === gameId);
    if (!game) {
      return res.status(400).json({
        ok: false,
        error: 'Game tidak ditemukan di katalog.',
      });
    }

    const prodDdCfg = buyer_sku_code
      ? cfg.productDropdowns?.[String(buyer_sku_code).trim()] || {}
      : {};
    if (prodDdCfg.validationMode === 'nondigiflazz' || prodDdCfg.validationMode === 'via_login') {
      return res.status(400).json({
        ok: false,
        error: 'Produk ini menggunakan mode input manual / tanpa cek ID Digiflazz.',
      });
    }

    const effectiveIdLabel = prodDdCfg.idLabel || game.idLabel || 'User ID';
    const effectiveNeedsServer =
      typeof prodDdCfg.needsServer === 'boolean'
        ? prodDdCfg.needsServer
        : Boolean(game.needsServer);
    const effectiveServerLabel = prodDdCfg.serverLabel || game.serverLabel || 'Server / Zone ID';

    if (!userId || !String(userId).trim()) {
      return res.status(400).json({
        ok: false,
        error: `${effectiveIdLabel} wajib diisi.`,
      });
    }

    if (effectiveNeedsServer && (!zoneId || !String(zoneId).trim())) {
      return res.status(400).json({
        ok: false,
        error: `${effectiveServerLabel} wajib diisi untuk ${game.shortName}.`,
      });
    }

    const username = (cfg.username || '').trim();
    const apiKey = (cfg.apiKey || '').trim();
    if (!username || !apiKey) {
      return res.status(400).json({
        ok: false,
        error:
          'Kredensial API Digiflazz belum dikonfigurasi. Silakan isi Username & API Key di Dashboard Admin > Pengaturan API.',
      });
    }

    const cached = (await getPricelistCache('prepaid')) || { data: [] };
    const prepaidList = Array.isArray(cached.data) ? cached.data : [];
    const savedDirect = cfg.gameCheckSkus?.[game.id] || {};
    const savedMl = game.id === 'mlbb-gift-skin' ? cfg.gameCheckSkus?.['mobile-legends'] || {} : {};
    const savedGameCfg = {
      sku: savedDirect.sku || savedMl.sku || '',
      format: savedDirect.format || savedMl.format || '',
    };
    const autoSku = autoDetectCheckSkuForGame(game, prepaidList);

    const isAdminCaller = isValidAdminRequest(req, cfg);
    const skuUsed = String(
      (isAdminCaller && checkSkuCode ? checkSkuCode : '') ||
        (prodDdCfg.validationMode === 'digiflazz' && prodDdCfg.checkSku ? prodDdCfg.checkSku : '') ||
        savedGameCfg.sku ||
        autoSku ||
        game.defaultCheckSku ||
        ''
    ).trim();

    if (!skuUsed) {
      return res.status(400).json({
        ok: false,
        error: `SKU Cek Nickname untuk ${game.shortName} belum tersedia.`,
      });
    }

    const fmt =
      (isAdminCaller && formatOverride ? formatOverride : '') ||
      prodDdCfg.customerNoFormat ||
      savedGameCfg.format ||
      game.customerNoFormat ||
      (effectiveNeedsServer ? 'concat' : 'id_only');
    const customerNo = formatCustomerNo(fmt, userId, zoneId);

    // Cek cache database terlebih dahulu agar tidak berulang kali hit API Digiflazz
    const forceRefresh = isAdminCaller && Boolean(req.body?.forceRefresh);
    if (!forceRefresh) {
      const cachedId =
        (await getGameIdCache(game.id, customerNo)) ||
        (game.id === 'mlbb-gift-skin' ? await getGameIdCache('mobile-legends', customerNo) : null) ||
        (await getGameIdCacheBySku(skuUsed, customerNo));
      if (cachedId) {
        return res.json({
          ok: true,
          valid: true,
          pending: false,
          cached: true,
          gameId: game.id,
          gameName: game.name,
          customerNo,
          skuUsed: cachedId.skuUsed || skuUsed,
          refId: 'CACHED',
          testing: false,
          nickname: cachedId.nickname || null,
          status: cachedId.status || 'Sukses',
          rc: cachedId.rc || '00',
          message: `${cachedId.message || 'Transaksi Sukses'} (Tersimpan di database)`,
          sn: cachedId.sn || null,
          raw: cachedId.raw || null,
        });
      }
    }

    const useTesting =
      isAdminCaller && typeof testing === 'boolean' ? testing : Boolean(cfg.testingMode);
    const txApiKey = useTesting && cfg.devApiKey ? cfg.devApiKey.trim() : apiKey;
    const inflightKey = `${skuUsed}:${customerNo}:${useTesting ? 'test' : 'prod'}`;

    let promise = !forceRefresh ? checkIdInFlightMap.get(inflightKey) : null;
    const joinedInFlight = Boolean(promise);
    if (!promise) {
      promise = (async () => {
        const refId = `CHK-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        let upstream = await createTransaction({
          username,
          apiKey: txApiKey,
          buyer_sku_code: skuUsed,
          customer_no: customerNo,
          ref_id: refId,
          testing: useTesting,
        });

        // Jika masih Pending (rc 03), polling otomatis maks 3x (jeda 1.5 dtk) dengan ref_id yang sama
        for (let attempt = 0; attempt < 3; attempt++) {
          const d = upstream.json?.data || {};
          const st = String(d.status || '').toLowerCase();
          const rcCode = String(d.rc || '');
          if (st !== 'pending' && rcCode !== '03') break;
          await new Promise((resolve) => setTimeout(resolve, 1500));
          upstream = await createTransaction({
            username,
            apiKey: txApiKey,
            buyer_sku_code: skuUsed,
            customer_no: customerNo,
            ref_id: refId,
            testing: useTesting,
          });
        }

        const data = upstream.json?.data || {};
        const statusText = String(data.status || '');
        const rc = String(data.rc || '');
        const nickname = extractNicknameFromDigiflazz(data);
        const isSuccess =
          statusText.toLowerCase() === 'sukses' || rc === '00';
        const isPending =
          statusText.toLowerCase() === 'pending' || rc === '03';

        if (isSuccess) {
          await saveGameIdCache({
            gameId: game.id,
            customerNo,
            nickname,
            status: statusText || 'Sukses',
            rc: rc || '00',
            message: data.message || upstream.json?.message || 'Transaksi Sukses',
            sn: data.sn || null,
            skuUsed,
            raw: upstream.json,
          });
        }

        return {
          httpStatus: upstream.ok ? 200 : upstream.status,
          payload: {
            ok: isSuccess || isPending,
            valid: isSuccess,
            pending: isPending,
            cached: false,
            gameId: game.id,
            gameName: game.name,
            customerNo,
            skuUsed,
            refId,
            testing: useTesting,
            nickname: nickname || null,
            status: statusText || (upstream.ok ? 'Unknown' : 'Error'),
            rc: rc || null,
            message: data.message || upstream.json?.message || 'Tidak ada pesan dari Digiflazz.',
            sn: data.sn || null,
            raw: upstream.json,
          },
        };
      })().finally(() => {
        if (checkIdInFlightMap.get(inflightKey) === promise) {
          checkIdInFlightMap.delete(inflightKey);
        }
      });

      if (!forceRefresh) {
        checkIdInFlightMap.set(inflightKey, promise);
      }
    }

    const result = await promise;
    const responsePayload = joinedInFlight
      ? { ...result.payload, cached: true, deduplicated: true }
      : result.payload;
    return res.status(result.httpStatus).json(responsePayload);
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Gagal melakukan cek ID ke API Digiflazz: ${err.message}`,
    });
  }
});

// --- Daftar Rekening Transfer Manual Tomsky Shop ---
app.get('/api/payment-accounts', (_req, res) => {
  res.json({ ok: true, accounts: PAYMENT_ACCOUNTS });
});

// --- Helper: Dispatch Idempotent ke Supplier Digiflazz ---
const SELLER_FOLLOW_IDS = {
  bingkong: '52174747',
  biistillearning: '52174747',
  quenitoj: '70264205',
  scared: '86597245',
  aerichandesu: '236776730',
  valter: '78682209',
  van: '342011068',
  woolwich: '107809328',
  'いちご': '1519421508',
};

function buildManualOrderDetailLines(tx, meta = {}) {
  const gameTitle = meta.gameName || tx.gameName || 'Game';
  const prodTitle = tx.product_name || tx.buyer_sku_code || '-';
  const inv = tx.provider_ref_id || tx.invoice_number || '-';
  const lines = [
    `• *Invoice:* ${inv}`,
    `• *Game:* ${gameTitle}`,
    ...(meta.groupName ? [`• *Kategori:* ${meta.groupName}`] : []),
    `• *Produk:* ${prodTitle}`,
  ];
  if (meta.dropdown1Value) {
    lines.push(`• *${meta.dropdown1Label || 'Variasi'}:* ${meta.dropdown1Value}`);
  }
  if (meta.dropdown2Value) {
    lines.push(`• *${meta.dropdown2Label || 'Opsi'}:* ${meta.dropdown2Value}`);
  }
  lines.push(`• *${meta.idLabel || 'User ID'}:* ${meta.userId || tx.target_account || '-'}`);
  if (meta.zoneId) {
    lines.push(`• *${meta.serverLabel || 'Server / Zone ID'}:* ${meta.zoneId}`);
  }
  if (meta.nickname || tx.verifiedNickname) {
    lines.push(`• *Nickname:* ${meta.nickname || tx.verifiedNickname}`);
  }
  const noteVal = meta.extraInputRaw || (!meta.dropdown1Value && !meta.dropdown2Value ? meta.extraInput : '');
  if (noteVal) {
    lines.push(`• *${meta.extraLabel || 'Catatan / Info Tambahan'}:* ${noteVal}`);
  }
  return lines;
}

function buildManualOrderBuyerWaMessage(tx, followNickname = '') {
  const meta = tx.raw?.orderFormMeta || {};
  const isVilog = Boolean(meta.isViaLogin || tx.raw?.loginVault);
  const buyerName = tx.buyerUsername || 'Kak';
  const gameTitle = meta.gameName || tx.gameName || 'Game';
  const prodTitle = tx.product_name || tx.buyer_sku_code || '-';
  const followNick = String(followNickname || tx.raw?.followNickname || '').trim();
  const detailLines = buildManualOrderDetailLines(tx, meta);

  if (isVilog) {
    return [
      `Halo Kak *${buyerName}*, terima kasih telah berbelanja di *Tomsky Shop*! 🎮`,
      '',
      'Pembayaran Anda untuk pesanan *Via Login (Vilog)* telah terverifikasi dan *sedang dalam proses pengerjaan* oleh tim kami:',
      ...detailLines,
      '',
      'Mohon tetap pantau *WhatsApp* Anda karena Admin kami akan segera menghubungi Anda untuk konfirmasi verifikasi / permintaan login ke akun Anda. Pastikan akun siap diproses ya Kak. 🙏',
      '',
      'Terima kasih,',
      '*Tomsky Shop*',
    ].join('\n');
  }

  const giftDetectText = `${gameTitle} ${prodTitle} ${tx.gameId || ''} ${meta.groupName || ''}`.toLowerCase();
  const isGiftSkin =
    Boolean(followNick) ||
    giftDetectText.includes('gift') ||
    giftDetectText.includes('skin');

  if (isGiftSkin) {
    const followId = followNick ? SELLER_FOLLOW_IDS[followNick.toLowerCase()] || '' : '';
    return [
      `Halo Kak *${buyerName}*, terima kasih telah berbelanja di *Tomsky Shop*! 🎁`,
      '',
      `Pembayaran Anda telah terverifikasi dan pesanan *${gameTitle}* sedang diproses sesuai format data orderan Anda:`,
      ...detailLines,
      '',
      '⚠️ *PENTING:* Harap segera *follow kembali* akun pengirim berikut:',
      `👉 *Nickname:* *${followNick || '(Akan diinfokan Admin melalui WhatsApp)'}*`,
      ...(followId ? [`🆔 *ID Akun:* \`${followId}\``] : []),
      '',
      'Jika sudah follow kembali, silakan tunggu proses pengiriman sesuai antrean. Terima kasih! 🙏',
      '*Tomsky Shop*',
    ].join('\n');
  }

  return [
    `Halo Kak *${buyerName}*, terima kasih telah berbelanja di *Tomsky Shop*! 🎮`,
    '',
    `Pembayaran Anda telah terverifikasi dan pesanan *${gameTitle}* sedang *diproses* oleh tim kami:`,
    ...detailLines,
    '',
    'Kami akan mengirimkan informasi selanjutnya melalui WhatsApp apabila pesanan sudah selesai diproses. Terima kasih atas kesabarannya! 🙏',
    '*Tomsky Shop*',
  ].join('\n');
}

function buildManualOrderCompletedWaMessage(tx) {
  const meta = tx.raw?.orderFormMeta || {};
  const buyerName = tx.buyerUsername || 'Kak';
  const detailLines = buildManualOrderDetailLines(tx, meta);
  return [
    `Halo Kak *${buyerName}*, pesanan Anda di *Tomsky Shop* sudah *SELESAI* diproses! ✅`,
    '',
    ...detailLines,
    ...(tx.sn ? [`• *SN / Ref:* \`${tx.sn}\``] : []),
    ...(tx.message ? [`• *Catatan Admin:* ${tx.message}`] : []),
    '',
    'Silakan cek akun Anda ya Kak. Terima kasih sudah order di *Tomsky Shop*! 🙏',
  ].join('\n');
}

async function dispatchOrderToDigiflazzIdempotent(refId, cfg, actorName = 'system', opts = {}) {
  const existingTx = await findTransactionByRefId(refId);
  if (!existingTx) {
    return { skipped: true, reason: 'Order tidak ditemukan.' };
  }
  const dbProdPre = await findProductBySku(existingTx.buyer_sku_code);
  const isManualPre =
    (dbProdPre && dbProdPre.provider_type === 'MANUAL') ||
    Boolean(existingTx.raw?.orderFormMeta?.isManualOrder || existingTx.raw?.loginVault);
  if (isManualPre && !opts?.adminConfirmed) {
    const updatedWaiting = await updateTransactionRecord(refId, {
      flow_status: 'PAID',
      order_status: 'WAITING',
      status: 'Dibayar — Menunggu Proses Admin (Manual)',
      message: 'Pembayaran diterima. Menunggu Admin input nickname follow & memproses order.',
    });
    await sendTelegramAlert(
      `📦 <b>ORDER MANUAL BARU (SUDAH DIBAYAR)!</b>\nInvoice: <code>${refId}</code>\nProduk: ${existingTx.product_name}\nTujuan: <code>${existingTx.target_account}</code>\nWA Konsumen: <code>${existingTx.buyerContact || '-'}</code>\nHarga: Rp ${Number(existingTx.amount || 0).toLocaleString('id-ID')}\n\n👉 Buka Dashboard Admin > Deposit & Verifikasi untuk isi nickname & klik Proses.`
    );
    await sendManualOrderToGoogleSheets(updatedWaiting, 'MANUAL_ORDER_PAID');
    return { ok: true, pendingAdminManual: true, transaction: updatedWaiting };
  }

  const locked = await acquireSupplierDispatchLock(refId);
  if (!locked) {
    return { skipped: true, reason: 'Order sudah diproses atau status bukan PAID (Idempotency guard).' };
  }

  const username = (cfg.username || '').trim();
  const apiKey = (cfg.apiKey || '').trim();
  const useTesting = Boolean(cfg.testingMode);
  const txApiKey = useTesting && cfg.devApiKey ? cfg.devApiKey.trim() : apiKey;

  // Proteksi Keuangan 1: Pastikan harga modal tidak melebihi harga jual
  const basePrice = Number(locked.base_price || 0);
  const sellPrice = Number(locked.amount || 0);
  if (basePrice > 0 && basePrice > sellPrice) {
    const updated = await updateTransactionRecord(refId, {
      flow_status: 'FAILED',
      order_status: 'FAILED',
      status: 'Gagal (Proteksi Margin)',
      message: `Harga modal (${basePrice}) >= harga jual (${sellPrice}). Ditahan otomatis.`,
    });
    return { ok: false, transaction: updated, reason: 'MARGIN_NEGATIVE' };
  }

  // Jika produk bertipe MANUAL (bukan dari Digiflazz), jangan hit API Digiflazz agar tidak error
  const dbProd = await findProductBySku(locked.buyer_sku_code);
  const isManualDispatch =
    (dbProd && dbProd.provider_type === 'MANUAL') ||
    Boolean(locked.raw?.orderFormMeta?.isManualOrder || locked.raw?.loginVault);
  if (isManualDispatch) {
    const followNick = String(opts?.followNickname || '').trim();
    const nextRaw = followNick
      ? { ...(locked.raw || {}), followNickname: followNick }
      : locked.raw;
    const updatedManual = await updateTransactionRecord(refId, {
      flow_status: 'PROCESSING',
      order_status: 'PROCESSING',
      status: 'Diproses Manual oleh Admin',
      message: followNick
        ? `Diproses manual — follow kembali nickname: ${followNick}`
        : 'Pesanan manual — silakan proses dan update SN jika sudah selesai.',
      ...(nextRaw ? { raw: nextRaw } : {}),
    });
    const buyerWa = String(locked.buyerContact || '').trim();
    let waNotif = { ok: false, skipped: true };
    if (buyerWa) {
      const waMsg = buildManualOrderBuyerWaMessage(
        { ...locked, raw: nextRaw || locked.raw },
        followNick
      );
      waNotif = await sendFonnteBuyerMessage(buyerWa, waMsg);
    }
    await sendTelegramAlert(
      `📦 <b>ORDER PRODUK MANUAL!</b>\nInvoice: <code>${refId}</code>\nProduk: ${locked.product_name}\nTujuan: <code>${locked.target_account}</code>\nWA Konsumen: <code>${buyerWa || '-'}</code>\nNotif WA Buyer: ${waNotif.ok ? '✅ Terkirim' : waNotif.skipped ? '⏭️ Dilewati (token/no WA kosong)' : '❌ Gagal'}\nHarga: Rp ${Number(locked.amount || 0).toLocaleString('id-ID')}`
    );
    await sendManualOrderToGoogleSheets(
      { ...updatedManual, raw: nextRaw || locked.raw },
      'MANUAL_ORDER_PROCESSING',
      followNick
    );
    return { ok: true, manualFulfillment: true, waNotif, transaction: updatedManual };
  }

  // Jika produk berasal dari supplier OchiStore (provider_type === 'OCHISTORE')
  if (dbProd && dbProd.provider_type === 'OCHISTORE') {
    if (!cfg.ochistoreApiKey) {
      const updated = await updateTransactionRecord(refId, {
        flow_status: 'FAILED',
        order_status: 'FAILED',
        status: 'Gagal',
        message: 'API Key OchiStore belum diatur oleh Admin.',
      });
      return { ok: false, transaction: updated, reason: 'OCHISTORE_NOT_CONFIGURED' };
    }
    const ochiOpts = getOchiOpts(cfg);
    try {
      const balRes = await ochiBalance(ochiOpts);
      const ochiSaldo = Number(balRes.json?.data?.balance ?? -1);
      if (balRes.ok && ochiSaldo >= 0 && basePrice > 0 && ochiSaldo < basePrice) {
        const updated = await updateTransactionRecord(refId, {
          flow_status: 'FAILED',
          order_status: 'FAILED',
          status: 'Gagal (Saldo Supplier Kurang)',
          message: `Saldo OchiStore (${ochiSaldo}) tidak cukup untuk modal (${basePrice}).`,
        });
        return { ok: false, transaction: updated, reason: 'INSUFFICIENT_SUPPLIER_BALANCE' };
      }

      const ochiMeta = cfg.ochistoreMeta?.[locked.buyer_sku_code] || {};
      const variantCode =
        ochiMeta.variantCode || String(locked.buyer_sku_code || '').replace(/^OCHI-/, '');
      const inputName = ochiMeta.inputName || 'username';
      const siteBase = String(process.env.PUBLIC_SITE_URL || 'https://tomsky.my.id')
        .trim()
        .replace(/\/$/, '');
      const callbackUrl = `${siteBase}/webhook/ochistore`;

      const upstream = await ochiCheckout({
        ...ochiOpts,
        code: variantCode,
        referenceNumber: locked.provider_ref_id,
        qty: 1,
        inputs: [{ name: inputName, value: String(locked.target_account || '').trim() }],
        callbackUrl,
        callbackType: 'API',
      });

      if (!upstream.ok || upstream.json?.error) {
        const errMsg = upstream.json?.message || `Checkout OchiStore gagal (HTTP ${upstream.status}).`;
        const updated = await updateTransactionRecord(refId, {
          flow_status: 'FAILED',
          order_status: 'FAILED',
          status: 'Gagal',
          message: errMsg,
          raw: { ...(locked.raw || {}), ochistoreError: upstream.json },
        });
        return { ok: false, transaction: updated, reason: errMsg };
      }

      const invNum = String(upstream.json?.data?.invoiceNumber || '').trim();
      const updated = await updateTransactionRecord(refId, {
        flow_status: 'PROCESSING',
        order_status: 'PROCESSING',
        status: 'Pending',
        message: upstream.json?.message || 'Diproses otomatis via supplier',
        raw: {
          ...(locked.raw || {}),
          ochistoreInvoice: invNum,
          ochistoreResponse: upstream.json,
        },
      });
      await sendTelegramAlert(
        `⚡ <b>ORDER OTOMATIS (ROBLOX / SUPPLIER)</b>\nInvoice: <code>${refId}</code>\nSupplier Inv: <code>${invNum || '-'}</code>\nProduk: ${locked.product_name}\nTujuan: <code>${locked.target_account}</code>`
      );
      return { ok: true, transaction: updated };
    } catch (err) {
      const updated = await updateTransactionRecord(refId, {
        flow_status: 'FAILED',
        order_status: 'FAILED',
        status: 'Gagal',
        message: `Gagal menghubungi supplier: ${err.message}`,
      });
      return { ok: false, transaction: updated, reason: err.message };
    }
  }

  // Proteksi Keuangan 2: Cek saldo supplier cukup sebelum hit transaksi
  const saldoRes = await cekSaldo({ username, apiKey });
  const supplierSaldo = Number(saldoRes.json?.data?.deposit ?? -1);
  if (saldoRes.ok && supplierSaldo >= 0 && basePrice > 0 && supplierSaldo < basePrice) {
    const updated = await updateTransactionRecord(refId, {
      flow_status: 'FAILED',
      order_status: 'FAILED',
      status: 'Gagal (Saldo Supplier Kurang)',
      message: `Saldo Digiflazz (${supplierSaldo}) tidak cukup untuk modal (${basePrice}).`,
    });
    return { ok: false, transaction: updated, reason: 'INSUFFICIENT_SUPPLIER_BALANCE' };
  }

  const upstream = await createTransaction({
    username,
    apiKey: txApiKey,
    buyer_sku_code: locked.buyer_sku_code,
    customer_no: locked.target_account,
    ref_id: locked.provider_ref_id,
    testing: useTesting,
  });

  const data = upstream.json?.data || {};
  const isImmediateFail =
    !upstream.ok || String(data.status || '').toLowerCase() === 'gagal';
  const finalStatus = data.status || (upstream.ok ? 'Pending' : 'Gagal');
  const orderStatus = mapDigiflazzStatusToOrderStatus(finalStatus);
  const nextFlowStatus =
    orderStatus === 'SUCCESS'
      ? 'SUCCESS'
      : isImmediateFail
        ? 'FAILED'
        : 'PROCESSING';

  const updatedTx = await updateTransactionRecord(refId, {
    flow_status: nextFlowStatus,
    order_status: orderStatus,
    status: finalStatus,
    rc: data.rc || null,
    message: data.message || upstream.json?.message || '',
    sn: data.sn || '',
    buyer_last_saldo: data.buyer_last_saldo ?? null,
    completed_at: nextFlowStatus === 'SUCCESS' ? new Date() : null,
    raw: upstream.json,
  });

  await createAuditLog({
    actorRole: actorName === 'system' ? 'SYSTEM' : 'ADMIN',
    actorName,
    action: 'SUPPLIER_DISPATCHED',
    targetType: 'ORDER',
    targetId: refId,
    oldValue: { flow_status: 'PAID' },
    newValue: { flow_status: nextFlowStatus, rc: data.rc || null, status: finalStatus },
  });

  if (nextFlowStatus === 'FAILED') {
    await sendTelegramAlert(
      `⚠️ <b>ORDER GAGAL (Digiflazz)</b>\nInvoice: <code>${refId}</code>\nProduk: ${locked.product_name}\nTujuan: <code>${locked.target_account}</code>\nPesan: ${data.message || finalStatus}`
    );
  }

  return { ok: !isImmediateFail, transaction: updatedTx, raw: upstream.json };
}

// --- Transaksi Top-Up Buyer (Wajib Login + Harga DB + Transfer Manual / Saldo) ---
app.post('/api/transaction', async (req, res) => {
  try {
    const buyer = await getBuyerFromReq(req);
    if (!buyer) {
      return res.status(401).json({
        ok: false,
        error: 'Wajib login Buyer terlebih dahulu sebelum membuat pesanan.',
      });
    }

    const cfg = await getConfig();
    const {
      gameId,
      buyer_sku_code,
      userId,
      zoneId,
      customerNoOverride,
      paymentMethod,
      buyerContact,
      verifiedNickname,
    } = req.body || {};

    if (!buyer_sku_code || !String(buyer_sku_code).trim()) {
      return res.status(400).json({
        ok: false,
        error: 'Produk (buyer_sku_code) wajib dipilih.',
      });
    }

    const username = (cfg.username || '').trim();
    const apiKey = (cfg.apiKey || '').trim();
    if (!username || !apiKey) {
      return res.status(400).json({
        ok: false,
        error:
          'Kredensial Digiflazz belum diatur oleh Admin. Silakan konfigurasi di Dashboard Admin.',
      });
    }

    const skuClean = String(buyer_sku_code).trim();
    const [cached, dbProduct, dbGamesLight] = await Promise.all([
      getPricelistCache('prepaid'),
      findProductBySku(skuClean),
      listGamesLight(),
    ]);
    const allGames = getAllGamesMerged(dbGamesLight);
    const game = allGames.find((g) => g.id === gameId);
    const prodDdCfg = cfg.productDropdowns?.[skuClean] || {};
    const isViaLogin =
      prodDdCfg.validationMode === 'via_login'
        ? true
        : prodDdCfg.validationMode === 'digiflazz' || prodDdCfg.validationMode === 'nondigiflazz'
          ? false
          : Boolean(game?.needsPassword || game?.inputMode === 'via_login');
    const loginEmail = String(userId || '').trim();
    const loginPassword = String(req.body?.loginPassword || '');

    if (isViaLogin && (!loginEmail || !loginPassword)) {
      return res.status(400).json({
        ok: false,
        error: 'Email dan Password akun game wajib diisi untuk order Via Login.',
      });
    }

    const extraInputRaw = String(req.body?.extraInput || '').trim();
    const dd1 = String(req.body?.dropdown1Value || '').trim();
    const dd2 = String(req.body?.dropdown2Value || '').trim();
    const extraParts = [dd1, dd2, extraInputRaw].filter(Boolean);
    const extraInput = extraParts.join(' | ');
    const effectiveExtraLabel = prodDdCfg.extraLabel || game?.extraLabel || '';
    const effectiveNeedsExtra =
      Boolean(prodDdCfg.extraLabel) || Boolean(game?.needsExtra && game?.extraLabel);
    if (effectiveNeedsExtra && !extraInput) {
      return res.status(400).json({
        ok: false,
        error: `${effectiveExtraLabel || 'Info Tambahan'} wajib diisi.`,
      });
    }

    const effectiveNeedsServer = isViaLogin
      ? false
      : typeof prodDdCfg.needsServer === 'boolean'
        ? prodDdCfg.needsServer
        : Boolean(game?.needsServer);
    const savedGameCfg = game ? cfg.gameCheckSkus?.[game.id] || {} : {};
    const fmt =
      prodDdCfg.customerNoFormat ||
      savedGameCfg.format ||
      (game ? game.customerNoFormat : effectiveNeedsServer ? 'concat' : 'id_only');
    const baseCustomerNo = isViaLogin
      ? maskEmailForDisplay(loginEmail)
      : customerNoOverride
        ? String(customerNoOverride).trim()
        : formatCustomerNo(fmt, userId, zoneId);
    const customerNo =
      extraInput && (isViaLogin || game?.isManualGame || dbProduct?.provider_type === 'MANUAL')
        ? `${baseCustomerNo} | ${extraInput}`
        : baseCustomerNo;

    const isManualOrder = Boolean(
      isViaLogin || game?.isManualGame || dbProduct?.provider_type === 'MANUAL'
    );
    const effectiveWa = String(buyerContact || buyer.whatsapp || '').trim();
    const waDigits = effectiveWa.replace(/\D+/g, '');
    if (isManualOrder && waDigits.length < 8) {
      return res.status(400).json({
        ok: false,
        error: 'Nomor WhatsApp wajib diisi untuk Orderan Manual agar notifikasi proses dapat dikirim otomatis.',
      });
    }

    const orderFormMeta = {
      isManualOrder,
      isViaLogin,
      gameName: game?.name || '',
      groupName: String(prodDdCfg.groupName || '').trim(),
      dropdown1Label: prodDdCfg.label1 || game?.dropdownLabel || 'Variasi',
      dropdown1Value: dd1,
      dropdown2Label: prodDdCfg.label2 || game?.dropdown2Label || 'Opsi',
      dropdown2Value: dd2,
      idLabel: prodDdCfg.idLabel || game?.idLabel || (isViaLogin ? 'Email / Akun Login' : 'User ID'),
      userId: isViaLogin ? maskEmailForDisplay(loginEmail) : String(userId || '').trim(),
      serverLabel: prodDdCfg.serverLabel || game?.serverLabel || '',
      zoneId: effectiveNeedsServer ? String(zoneId || '').trim() : '',
      extraLabel: effectiveExtraLabel,
      extraInputRaw,
      extraInput,
      nickname: String(verifiedNickname || '').trim(),
    };

    const encryptedRaw = isViaLogin
      ? {
          loginVault: encryptLoginVault({
            email: loginEmail,
            password: loginPassword,
            ...(extraInput ? { extra: extraInput } : {}),
          }),
          orderFormMeta,
        }
      : {
          ...(extraInput ? { extraInput } : {}),
          orderFormMeta,
        };

    if (!customerNo) {
      return res.status(400).json({
        ok: false,
        error: 'ID Tujuan / Nomor Pelanggan wajib diisi.',
      });
    }

    // Harga WAJIB diambil dari database / pricelist cache, abaikan harga dari frontend
    const cachedProduct = (cached?.data || []).find(
      (p) => p.buyer_sku_code === skuClean
    );

    if (dbProduct && dbProduct.is_active === false) {
      return res.status(400).json({
        ok: false,
        error: 'Produk sedang dinonaktifkan oleh Admin.',
      });
    }
    if (
      !dbProduct?.is_custom_price &&
      cachedProduct &&
      (cachedProduct.buyer_product_status === false || cachedProduct.seller_product_status === false)
    ) {
      return res.status(400).json({
        ok: false,
        error: 'Produk sedang gangguan / tidak tersedia di server.',
      });
    }

    const isAdminBuyer = isValidAdminRequest(req, cfg);
    const discountPct = isAdminBuyer ? 0 : getBuyerMembershipDiscount(buyer, cfg);
    const basePrice = dbProduct
      ? Number(dbProduct.base_price)
      : cachedProduct
        ? Number(cachedProduct.price) || 0
        : 0;
    let sellPrice = isAdminBuyer && basePrice > 0
      ? basePrice
      : dbProduct?.is_custom_price
        ? Number(dbProduct.sell_price)
        : basePrice > 0
          ? calculateSellingPrice(basePrice, cfg, discountPct)
          : 0;
    if (!isAdminBuyer && dbProduct?.is_custom_price && discountPct > 0) {
      const disc = Math.round(sellPrice * (1 - discountPct / 100));
      sellPrice = basePrice > 0 ? Math.max(basePrice + 1, disc) : Math.max(0, disc);
    }

    if (!isAdminBuyer) {
      const prodDisc = Math.max(0, Number(cfg.productDiscounts?.[skuClean] || 0));
      if (prodDisc > 0) {
        sellPrice = basePrice > 0 ? Math.max(basePrice + 1, sellPrice - prodDisc) : Math.max(100, sellPrice - prodDisc);
      }

      const fsState = getActiveFlashSaleMap(cfg);
      if (fsState.active && fsState.map.has(skuClean)) {
        const fsItem = fsState.map.get(skuClean);
        const fsPrice = basePrice > 0 ? Math.max(basePrice + 1, fsItem.flashPrice) : Math.max(100, fsItem.flashPrice);
        if (fsPrice < sellPrice) {
          sellPrice = fsPrice;
        }
      }

      const cleanPromo = String(req.body?.promoCode || '').trim().toUpperCase();
      if (cleanPromo) {
        const promoList = Array.isArray(cfg.promoCodes) ? [...cfg.promoCodes] : [];
        const pIdx = promoList.findIndex((p) => p.code === cleanPromo);
        if (pIdx === -1) {
          return res.status(400).json({ ok: false, error: 'Kode promo tidak ditemukan.' });
        }
        const check = computePromoDiscount(promoList[pIdx], sellPrice, skuClean);
        if (!check.ok || check.discountAmount <= 0) {
          return res.status(400).json({ ok: false, error: check.error || 'Kode promo tidak berlaku.' });
        }
        sellPrice =
          basePrice > 0
            ? Math.max(basePrice + 1, sellPrice - check.discountAmount)
            : Math.max(100, sellPrice - check.discountAmount);
        promoList[pIdx] = {
          ...promoList[pIdx],
          usedCount: Number(promoList[pIdx].usedCount || 0) + 1,
        };
        await saveConfig({ promoCodes: promoList });
      }
    }

    if (!Number.isFinite(sellPrice) || sellPrice <= 0) {
      return res.status(404).json({
        ok: false,
        error: 'Produk tidak ditemukan atau belum disinkronkan oleh Admin.',
      });
    }
    if (!isAdminBuyer && basePrice >= sellPrice) {
      return res.status(400).json({
        ok: false,
        error: 'Produk sedang dalam penyesuaian margin harga. Silakan pilih produk lain.',
      });
    }

    const cleanMethod = String(paymentMethod || 'BCA').trim().toUpperCase();
    const allowedOrderMethods = ['SALDO_BUYER', 'IPAYMU', ...PAYMENT_ACCOUNTS.map((a) => a.code)];
    if (!allowedOrderMethods.includes(cleanMethod)) {
      return res.status(400).json({
        ok: false,
        error: 'Metode pembayaran tidak valid.',
      });
    }
    const disabledPayments = Array.isArray(cfg.disabledPayments) ? cfg.disabledPayments : [];
    if (disabledPayments.includes(cleanMethod)) {
      return res.status(400).json({
        ok: false,
        error: `Metode pembayaran ${cleanMethod} sedang dinonaktifkan oleh Admin.`,
      });
    }
    const refId = `TRX-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const useTesting = Boolean(cfg.testingMode);

    // Opsi A: Bayar pakai Saldo Buyer (Instan)
    if (cleanMethod === 'SALDO_BUYER') {
      if (Number(buyer.balance || 0) < sellPrice) {
        return res.status(400).json({
          ok: false,
          error: `Saldo Buyer tidak cukup (Saldo: Rp ${Number(buyer.balance || 0).toLocaleString('id-ID')}, Harga: Rp ${sellPrice.toLocaleString('id-ID')}).`,
        });
      }
      const deducted = await deductBuyerBalanceIfEnough(buyer.id, sellPrice);
      if (!deducted) {
        return res.status(400).json({
          ok: false,
          error: 'Saldo Buyer tidak cukup untuk memproses transaksi ini.',
        });
      }

      await createTransactionRecord({
        invoice_number: refId,
        user_id: buyer.id,
        product_id: dbProduct ? dbProduct.id : null,
        target_account: customerNo,
        amount: sellPrice,
        total_transfer: sellPrice,
        unique_code: 0,
        payment_method: 'SALDO_BUYER',
        payment_status: 'PAID',
        order_status: 'WAITING',
        flow_status: 'PAID',
        paid_at: new Date(),
        provider_ref_id: refId,
        buyerUsername: buyer.username,
        gameId: gameId || null,
        gameName: game ? game.name : cachedProduct?.brand || 'Produk Digital',
        buyer_sku_code: skuClean,
        product_name: dbProduct?.name || cachedProduct?.product_name || skuClean,
        verifiedNickname: verifiedNickname || null,
        paidWithWallet: true,
        buyerContact: buyerContact || buyer.whatsapp || '',
        base_price: basePrice,
        status: 'Dibayar (Memproses)',
        testing: useTesting,
        ...(encryptedRaw ? { raw: encryptedRaw } : {}),
      });

      let dispatched;
      try {
        dispatched = await dispatchOrderToDigiflazzIdempotent(refId, cfg, buyer.username);
      } catch (dispatchErr) {
        const failedTx = await updateTransactionRecord(refId, {
          flow_status: 'FAILED',
          order_status: 'FAILED',
          status: 'Gagal',
          message: `Server error: ${dispatchErr.message}`,
        });
        await refundBuyerOrderIfEligible(refId, dispatchErr.message);
        return res.json({
          ok: false,
          manualPayment: false,
          transaction: sanitizeTxForBuyer(failedTx),
        });
      }

      if (!dispatched.ok) {
        await refundBuyerOrderIfEligible(
          refId,
          dispatched.transaction?.message || dispatched.reason || 'Transaksi gagal'
        );
      }

      return res.json({
        ok: Boolean(dispatched.ok),
        manualPayment: false,
        transaction: sanitizeTxForBuyer(dispatched.transaction),
      });
    }

    // Opsi A2: Bayar otomatis via iPaymu Payment Gateway
    if (cleanMethod === 'IPAYMU') {
      const va = String(process.env.IPAYMU_VA || '').trim();
      const ipaymuKey = String(process.env.IPAYMU_API_KEY || '').trim();
      const sandbox = process.env.IPAYMU_SANDBOX === 'true';
      if (!va || !ipaymuKey) {
        return res.status(400).json({
          ok: false,
          error: 'Kredensial iPaymu (IPAYMU_VA & IPAYMU_API_KEY) belum diatur oleh Admin.',
        });
      }

      const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
      const host = req.get('host') || 'tomskyz.netlify.app';
      const origin = `${proto}://${host}`;
      const isLocalOrigin = host.includes('localhost') || host.includes('127.0.0.1');
      const publicBase = isLocalOrigin
        ? (process.env.PUBLIC_SITE_URL || 'https://tomskyz.netlify.app')
        : origin;
      const prodName = dbProduct?.name || cachedProduct?.product_name || skuClean;

      const ipaymuRes = await createIpaymuPayment({
        va,
        apiKey: ipaymuKey,
        sandbox,
        refId,
        amount: sellPrice,
        productName: prodName,
        buyerName: buyer.name,
        buyerEmail: buyer.email || 'buyer@tomsky.shop',
        buyerPhone: buyerContact || buyer.whatsapp || '081284290477',
        notifyUrl: `${publicBase}/webhook/ipaymu`,
        returnUrl: `${publicBase}/#/invoice/${encodeURIComponent(refId)}`,
        cancelUrl: `${publicBase}/#/invoice/${encodeURIComponent(refId)}`,
      });

      const paymentUrl = ipaymuRes.json?.Data?.Url || ipaymuRes.json?.data?.url || '';
      const sessionId = ipaymuRes.json?.Data?.SessionID || '';
      if (!ipaymuRes.ok || !paymentUrl) {
        return res.status(400).json({
          ok: false,
          error: ipaymuRes.json?.Message || ipaymuRes.json?.message || 'Gagal membuat link pembayaran iPaymu.',
        });
      }

      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const txRecord = await createTransactionRecord({
        invoice_number: refId,
        user_id: buyer.id,
        product_id: dbProduct ? dbProduct.id : null,
        target_account: customerNo,
        amount: sellPrice,
        unique_code: 0,
        total_transfer: sellPrice,
        bank_channel: 'IPAYMU',
        payment_method: 'IPAYMU',
        payment_status: 'PENDING',
        order_status: 'WAITING',
        flow_status: 'PENDING_PAYMENT',
        expires_at: expiresAt,
        provider_ref_id: refId,
        buyerUsername: buyer.username,
        gameId: gameId || null,
        gameName: game ? game.name : cachedProduct?.brand || 'Produk Digital',
        buyer_sku_code: skuClean,
        product_name: prodName,
        verifiedNickname: verifiedNickname || null,
        paidWithWallet: false,
        buyerContact: buyerContact || buyer.whatsapp || '',
        base_price: basePrice,
        status: 'Menunggu Pembayaran',
        testing: useTesting,
        raw: {
          ...(encryptedRaw || {}),
          ipaymu: { url: paymentUrl, sessionId, sandbox },
        },
      });

      await sendTelegramAlert(
        `💳 <b>ORDER BARU (iPaymu)</b>\nInvoice: <code>${refId}</code>\nBuyer: @${buyer.username}\nProduk: ${prodName}\nTotal: <b>Rp ${sellPrice.toLocaleString('id-ID')}</b>`
      );

      return res.status(201).json({
        ok: true,
        ipaymuPayment: true,
        paymentUrl,
        transaction: sanitizeTxForBuyer(txRecord),
      });
    }

    // Opsi B: Transfer Manual (BRI, BCA, MANDIRI, BNI, OVO, DANA, GOPAY)
    const bankAccount =
      PAYMENT_ACCOUNTS.find((a) => a.code === cleanMethod) || PAYMENT_ACCOUNTS[0];

    await expireStaleBuyerOrders(buyer.id);
    const pendingCount = await countPendingManualOrders(buyer.id);
    if (pendingCount >= 3) {
      return res.status(429).json({
        ok: false,
        error: 'Maksimal 3 pesanan menunggu pembayaran/verifikasi. Selesaikan pesanan sebelumnya terlebih dahulu.',
      });
    }

    const uniqueCode = crypto.randomInt(101, 999);
    const totalTransfer = sellPrice + uniqueCode;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const isNewUser =
      Date.now() - new Date(buyer.createdAt).getTime() < 24 * 60 * 60 * 1000;

    let dynamicQrisData = null;
    if (bankAccount.code === 'QRIS') {
      const staticQris = String(process.env.QRIS_STATIC || '').trim();
      if (staticQris && isValidQris(staticQris)) {
        try {
          const payloadStr = buildDynamicQris(staticQris, totalTransfer);
          const qrImage = await QRCode.toDataURL(payloadStr, { width: 320, margin: 2 });
          dynamicQrisData = { payload: payloadStr, qrImage };
        } catch {
          // Fallback ke gambar QRIS statis jika payload invalid
        }
      }
    }

    const manualRaw =
      encryptedRaw || dynamicQrisData
        ? { ...(encryptedRaw || {}), ...(dynamicQrisData ? { dynamicQris: dynamicQrisData } : {}) }
        : undefined;

    const txRecord = await createTransactionRecord({
      invoice_number: refId,
      user_id: buyer.id,
      product_id: dbProduct ? dbProduct.id : null,
      target_account: customerNo,
      amount: sellPrice,
      unique_code: uniqueCode,
      total_transfer: totalTransfer,
      bank_channel: bankAccount.code,
      payment_method: bankAccount.code,
      payment_status: 'PENDING',
      order_status: 'WAITING',
      flow_status: 'PENDING_PAYMENT',
      needs_extra_review: totalTransfer >= 500000 || isNewUser,
      expires_at: expiresAt,
      provider_ref_id: refId,
      buyerUsername: buyer.username,
      gameId: gameId || null,
      gameName: game ? game.name : cachedProduct?.brand || 'Produk Digital',
      buyer_sku_code: skuClean,
      product_name: dbProduct?.name || cachedProduct?.product_name || skuClean,
      verifiedNickname: verifiedNickname || null,
      paidWithWallet: false,
      buyerContact: buyerContact || buyer.whatsapp || '',
      base_price: basePrice,
      status: 'Menunggu Pembayaran',
      testing: useTesting,
      ...(manualRaw ? { raw: manualRaw } : {}),
    });

    await sendTelegramAlert(
      `🛒 <b>ORDER BARU (${bankAccount.label})</b>\nInvoice: <code>${refId}</code>\nBuyer: @${buyer.username}\nProduk: ${dbProduct?.name || cachedProduct?.product_name || skuClean}\nTujuan: <code>${customerNo}</code>${isViaLogin ? ' (Via Login — cek akun terenkripsi di Admin)' : ''}\nTotal Transfer: <b>Rp ${totalTransfer.toLocaleString('id-ID')}</b>`
    );

    return res.status(201).json({
      ok: true,
      manualPayment: true,
      paymentAccount: bankAccount,
      transaction: sanitizeTxForBuyer(txRecord),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Gagal membuat pesanan: ${err.message}`,
    });
  }
});

// --- Upload Bukti Transfer Manual (Buyer Only, Magic-Bytes JPG/PNG, Max 2MB, Anti-Duplikat SHA-256) ---
const proofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

function detectImageMime(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  return null;
}

app.post('/api/orders/:refId/upload-proof', proofUpload.single('proof'), async (req, res) => {
  try {
    const buyer = await getBuyerFromReq(req);
    if (!buyer) {
      return res.status(401).json({ ok: false, error: 'Wajib login Buyer terlebih dahulu.' });
    }
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ ok: false, error: 'File bukti transfer wajib diupload.' });
    }

    const mime = detectImageMime(req.file.buffer);
    if (!mime) {
      return res.status(400).json({ ok: false, error: 'Format file harus gambar JPG atau PNG asli.' });
    }

    const proofSha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    const proofData = `data:${mime};base64,${req.file.buffer.toString('base64')}`;

    const result = await saveOrderProof({
      refId: req.params.refId,
      userId: buyer.id,
      proofMime: mime,
      proofData,
      proofSha256,
    });

    if (result.error === 'DUPLICATE_PROOF') {
      return res.status(409).json({
        ok: false,
        error: 'Bukti transfer ini sudah pernah dipakai pada order lain.',
      });
    }
    if (result.error === 'NOT_FOUND') {
      return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
    }
    if (result.error === 'EXPIRED') {
      return res.status(400).json({ ok: false, error: 'Batas waktu transfer (30 menit) sudah habis.' });
    }
    if (result.error) {
      return res.status(409).json({
        ok: false,
        error: `Order tidak dapat menerima bukti bayar (status: ${result.status || result.error}).`,
      });
    }

    await sendTelegramAlert(
      `🔔 <b>BUKTI BAYAR BARU!</b>\nInvoice: <code>${result.order.ref_id}</code>\nBuyer: @${buyer.username}\nProduk: ${result.order.product_name}\nTotal Transfer: <b>Rp ${Number(result.order.total_transfer || result.order.sell_price).toLocaleString('id-ID')}</b>\nBank: ${result.order.bank_channel || result.order.payment_method}\n\nSilakan cek mutasi dan Konfirmasi/Tolak di Dashboard Admin.`
    );

    return res.json({
      ok: true,
      message: 'Bukti transfer diterima. Menunggu verifikasi mutasi oleh Admin.',
      transaction: sanitizeTxForBuyer(result.order),
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Gagal upload bukti: ${err.message}` });
  }
});

app.get('/api/orders/:refId/invoice', async (req, res) => {
  try {
    const cfg = await getConfig();
    const isAdmin = isValidAdminRequest(req, cfg);
    const buyer = isAdmin ? null : await getBuyerFromReq(req);
    if (!isAdmin && !buyer) {
      return res.status(401).json({ ok: false, error: 'Silakan login terlebih dahulu untuk melihat invoice.' });
    }

    let tx = await findTransactionByRefId(req.params.refId);
    if (!tx || (!isAdmin && tx.user_id !== buyer.id)) {
      return res.status(404).json({ ok: false, error: 'Invoice tidak ditemukan.' });
    }

    if (
      String(tx.flow_status || '').toUpperCase() === 'PENDING_PAYMENT' &&
      String(tx.payment_status || '').toUpperCase() === 'PENDING' &&
      tx.expires_at &&
      new Date(tx.expires_at) < new Date()
    ) {
      await expireStaleBuyerOrders(tx.user_id || null).catch(() => {});
      tx = await findTransactionByRefId(req.params.refId);
    }

    if (String(tx.flow_status || '').toUpperCase() === 'PROCESSING') {
      const synced = await syncPendingPaidTransactions([tx], cfg);
      if (synced) {
        tx = await findTransactionByRefId(req.params.refId);
      }
    }

    const code = String(tx.bank_channel || tx.payment_method || 'QRIS').trim().toUpperCase();
    const paymentAccount = PAYMENT_ACCOUNTS.find((a) => a.code === code) || null;

    return res.json({
      ok: true,
      transaction: sanitizeTxForBuyer(tx),
      paymentAccount,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Gagal memuat invoice: ${err.message}` });
  }
});

// --- ShopeePay Partner Detector: Helper & Cek Pelunasan QRIS Otomatis ---
async function buildQrisPaymentPayload(paymentCode, baseAmount) {
  const code = String(paymentCode || '').trim().toUpperCase();
  const amount = Math.max(0, Math.round(Number(baseAmount || 0)));
  const detectorConfigured = Boolean(
    String(process.env.SHOPEEPAY_DETECTOR_URL || '').trim() &&
      String(process.env.SHOPEEPAY_DETECTOR_API_KEY || '').trim()
  );
  if (code !== 'QRIS') {
    return { uniqueCode: 0, totalTransfer: amount, dynamicQris: null, hasQrisAutoCheck: false };
  }
  const uniqueCode = crypto.randomInt(101, 999);
  const totalTransfer = amount + uniqueCode;
  let dynamicQris = null;
  const staticQris = String(process.env.QRIS_STATIC || '').trim();
  if (staticQris && isValidQris(staticQris)) {
    try {
      const payloadStr = buildDynamicQris(staticQris, totalTransfer);
      const qrImage = await QRCode.toDataURL(payloadStr, { width: 320, margin: 2 });
      dynamicQris = { payload: payloadStr, qrImage };
    } catch {
      // Fallback ke QRIS statis jika payload gagal dibuat
    }
  }
  return {
    uniqueCode,
    totalTransfer,
    dynamicQris,
    hasQrisAutoCheck: detectorConfigured,
  };
}

async function queryShopeePayDetector({ invoiceId, amount, createdAt }) {
  const detectorUrl = String(process.env.SHOPEEPAY_DETECTOR_URL || '').trim().replace(/\/$/, '');
  const detectorKey = String(process.env.SHOPEEPAY_DETECTOR_API_KEY || '').trim();
  if (!detectorUrl || !detectorKey) {
    return { configured: false, paid: false };
  }
  const createdSec = Math.floor(new Date(createdAt || Date.now()).getTime() / 1000);
  const since = Math.max(0, createdSec - 300);
  const checkUrl = `${detectorUrl}/check-payment?invoice_id=${encodeURIComponent(invoiceId)}&amount=${Math.round(Number(amount || 0))}&since=${since}`;
  const up = await fetch(checkUrl, {
    headers: { 'X-Api-Key': detectorKey },
  });
  const data = await up.json().catch(() => ({}));
  if (data?.error === 'AUTH_EXPIRED') {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentAlert = await prisma.auditLog
      .findFirst({
        where: { action: 'SHOPEEPAY_EXPIRED_ALERT', createdAt: { gte: oneHourAgo } },
        select: { id: true },
      })
      .catch(() => null);
    if (!recentAlert) {
      await createAuditLog({
        actorRole: 'SYSTEM',
        actorName: 'shopeepay-detector',
        action: 'SHOPEEPAY_EXPIRED_ALERT',
        targetType: 'INTEGRATION',
        targetId: 'shopeepay',
      }).catch(() => {});
      await sendTelegramAlert(
        '⚠️ <b>SHOPEEPAY TOKEN KADALUARSA!</b>\nSegera perbarui SHOPEEPAY_TOKEN di detector VPS.'
      );
    }
    return { configured: true, paid: false, authExpired: true };
  }
  return { configured: true, paid: Boolean(up.ok && data?.paid === true) };
}

app.get('/api/admin/shopeepay/status', requireAdminToken, async (req, res) => {
  const detectorUrl = String(process.env.SHOPEEPAY_DETECTOR_URL || '').trim().replace(/\/$/, '');
  const detectorKey = String(process.env.SHOPEEPAY_DETECTOR_API_KEY || '').trim();
  if (!detectorUrl || !detectorKey) {
    return res.json({ ok: true, configured: false });
  }
  const verify = String(req.query.verify || '') === '1';
  try {
    let up = await fetch(`${detectorUrl}/${verify ? 'verify-session' : 'health'}`, {
      headers: { 'X-Api-Key': detectorKey },
      signal: AbortSignal.timeout(verify ? 12000 : 8000),
    });
    let supportsRemoteUpdateFallback = false;
    if (verify && up.status === 404) {
      supportsRemoteUpdateFallback = true;
      up = await fetch(`${detectorUrl}/health`, {
        headers: { 'X-Api-Key': detectorKey },
        signal: AbortSignal.timeout(8000),
      });
    }
    const data = await up.json().catch(() => ({}));
    if (!up.ok) {
      return res.json({
        ok: true,
        configured: true,
        reachable: false,
        error: data?.message || data?.error || `HTTP ${up.status}`,
      });
    }
    return res.json({
      ok: true,
      configured: true,
      reachable: true,
      supportsRemoteUpdate: !supportsRemoteUpdateFallback && Boolean(data.supportsRemoteUpdate),
      health: data,
    });
  } catch (err) {
    return res.json({
      ok: true,
      configured: true,
      reachable: false,
      error: err.message,
    });
  }
});

app.post('/api/admin/shopeepay/token', requireAdminToken, async (req, res) => {
  const rawToken = String(req.body?.token || '')
    .trim()
    .replace(/^x-merchant-token\s*:\s*/i, '')
    .trim();
  if (!rawToken || rawToken.length < 10 || /[\r\n]/.test(rawToken)) {
    return res.status(400).json({
      ok: false,
      error: 'Token ShopeePay tidak valid atau terlalu pendek.',
    });
  }
  const detectorUrl = String(process.env.SHOPEEPAY_DETECTOR_URL || '').trim().replace(/\/$/, '');
  const detectorKey = String(process.env.SHOPEEPAY_DETECTOR_API_KEY || '').trim();
  if (!detectorUrl || !detectorKey) {
    return res.status(400).json({
      ok: false,
      error: 'SHOPEEPAY_DETECTOR_URL dan SHOPEEPAY_DETECTOR_API_KEY belum dikonfigurasi di environment website.',
    });
  }

  try {
    const up = await fetch(`${detectorUrl}/update-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': detectorKey,
      },
      body: JSON.stringify({ token: rawToken }),
      signal: AbortSignal.timeout(15000),
    });
    if (up.status === 404) {
      return res.status(501).json({
        ok: false,
        needsVpsUpdate: true,
        error: 'Service shopeepay-detector di VPS masih versi lama (belum mendukung update token jarak jauh). Perbarui file /opt/shopeepay-detector/server.js di VPS 1 kali saja.',
      });
    }
    const data = await up.json().catch(() => ({}));
    if (!up.ok || !data?.success) {
      return res.status(up.status >= 400 ? up.status : 400).json({
        ok: false,
        error: data?.message || data?.error || 'Gagal memperbarui token ShopeePay.',
      });
    }

    await createAuditLog({
      actorRole: 'ADMIN',
      actorName: req.adminUser || 'admin',
      action: 'SHOPEEPAY_TOKEN_UPDATED',
      targetType: 'INTEGRATION',
      targetId: 'shopeepay',
      newValue: {
        recentTransactions: data.recentTransactions ?? null,
        updatedAt: data.tokenUpdatedAt || new Date().toISOString(),
      },
    }).catch(() => {});

    await sendTelegramAlert(
      `🔑 <b>TOKEN SHOPEEPAY DIPERBARUI</b>\nDiperbarui oleh Admin: <code>${req.adminUser || 'admin'}</code>\nStatus sesi: <b>Aktif</b> (Transaksi 7 hari: ${data.recentTransactions ?? 0})`
    ).catch(() => {});

    return res.json({ ok: true, ...data });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: `Gagal menghubungi shopeepay-detector di VPS: ${err.message}`,
    });
  }
});

app.post('/api/orders/:refId/check-qris', async (req, res) => {
  try {
    const cfg = await getConfig();
    const isAdmin = isValidAdminRequest(req, cfg);
    const buyer = isAdmin ? null : await getBuyerFromReq(req);
    if (!isAdmin && !buyer) {
      return res.status(401).json({ ok: false, error: 'Wajib login.' });
    }

    const tx = await findTransactionByRefId(req.params.refId);
    if (!tx || (!isAdmin && tx.user_id !== buyer.id)) {
      return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
    }

    if (
      tx.flow_status === 'PENDING_PAYMENT' &&
      tx.expires_at &&
      new Date(tx.expires_at) < new Date()
    ) {
      await prisma.transaction.updateMany({
        where: {
          provider_ref_id: tx.provider_ref_id,
          flow_status: 'PENDING_PAYMENT',
          payment_status: 'PENDING',
        },
        data: {
          flow_status: 'EXPIRED',
          payment_status: 'EXPIRED',
          order_status: 'FAILED',
          status: 'Dibatalkan (Kedaluwarsa 30 Menit)',
          message: 'Pesanan dibatalkan otomatis karena melewati batas waktu pembayaran 30 menit (tanpa refund).',
        },
      });
      const expiredTx = await findTransactionByRefId(tx.provider_ref_id);
      return res.json({
        ok: true,
        paid: false,
        expired: true,
        transaction: sanitizeTxForBuyer(expiredTx),
      });
    }

    if (tx.flow_status !== 'PENDING_PAYMENT') {
      return res.json({
        ok: true,
        paid: tx.payment_status === 'PAID',
        transaction: sanitizeTxForBuyer(tx),
      });
    }

    const amount = Number(tx.total_transfer || tx.sell_price || 0);
    const detector = await queryShopeePayDetector({
      invoiceId: tx.provider_ref_id,
      amount,
      createdAt: tx.createdAt || tx.created_at,
    });
    if (!detector.configured) {
      return res.json({ ok: true, paid: false, reason: 'DETECTOR_NOT_CONFIGURED' });
    }
    if (detector.authExpired) {
      return res.json({ ok: true, paid: false, authExpired: true });
    }

    if (detector.paid) {
      const upd = await prisma.transaction.updateMany({
        where: { provider_ref_id: tx.provider_ref_id, flow_status: 'PENDING_PAYMENT' },
        data: {
          payment_status: 'PAID',
          flow_status: 'PAID',
          paid_at: new Date(),
          status: 'Dibayar via QRIS Otomatis',
        },
      });
      if (upd.count > 0) {
        const dispatched = await dispatchOrderToDigiflazzIdempotent(
          tx.provider_ref_id,
          cfg,
          'shopeepay-detector'
        );
        if (!dispatched.ok) {
          await refundBuyerOrderIfEligible(
            tx.provider_ref_id,
            dispatched.transaction?.message || dispatched.reason || 'Transaksi gagal'
          );
        }
      }
      const freshTx = await findTransactionByRefId(tx.provider_ref_id);
      return res.json({
        ok: true,
        paid: true,
        transaction: sanitizeTxForBuyer(freshTx),
      });
    }

    return res.json({ ok: true, paid: false });
  } catch (err) {
    return res.json({ ok: false, paid: false, error: err.message });
  }
});

app.post('/api/buyer/deposit/:id/check-qris', async (req, res) => {
  try {
    const cfg = await getConfig();
    const isAdmin = isValidAdminRequest(req, cfg);
    const buyer = isAdmin ? null : await getBuyerFromReq(req);
    if (!isAdmin && !buyer) {
      return res.status(401).json({ ok: false, error: 'Wajib login.' });
    }
    const dep = await prisma.deposit.findUnique({ where: { id: String(req.params.id || '') } });
    if (!dep || (!isAdmin && dep.buyerId !== buyer.id)) {
      return res.status(404).json({ ok: false, error: 'Data deposit tidak ditemukan.' });
    }
    if (dep.status !== 'Pending') {
      return res.json({ ok: true, paid: dep.status === 'Sukses', deposit: dep });
    }
    const meta = await getQrisPaymentMeta(dep.id);
    const expectedAmount = Number(meta?.totalTransfer || dep.amount || 0);
    const detector = await queryShopeePayDetector({
      invoiceId: dep.id,
      amount: expectedAmount,
      createdAt: dep.createdAt,
    });
    if (!detector.configured) {
      return res.json({ ok: true, paid: false, reason: 'DETECTOR_NOT_CONFIGURED' });
    }
    if (detector.authExpired) {
      return res.json({ ok: true, paid: false, authExpired: true });
    }
    if (detector.paid) {
      const result = await approveDeposit(dep.id);
      if (result.deposit && !result.error) {
        await createAuditLog({
          actorRole: 'SYSTEM',
          actorName: 'shopeepay-detector',
          action: 'DEPOSIT_APPROVED_QRIS_AUTO',
          targetType: 'DEPOSIT',
          targetId: dep.id,
          newValue: { buyerId: dep.buyerId, amount: dep.amount, totalTransfer: expectedAmount },
        }).catch(() => {});
        await sendTelegramAlert(
          `✅ <b>ISI SALDO QRIS LUNAS OTOMATIS</b>\nID: <code>${dep.id}</code>\nBuyer: @${dep.buyerUsername}\nSaldo Masuk: <b>Rp ${Number(dep.amount).toLocaleString('id-ID')}</b>`
        );
      }
      const freshDep = await prisma.deposit.findUnique({ where: { id: dep.id } });
      return res.json({
        ok: true,
        paid: true,
        deposit: freshDep,
        newBalance: result.buyer ? result.buyer.balance : undefined,
      });
    }
    return res.json({ ok: true, paid: false });
  } catch (err) {
    return res.json({ ok: false, paid: false, error: err.message });
  }
});

app.post('/api/buyer/membership/:id/check-qris', async (req, res) => {
  try {
    const cfg = await getConfig();
    const isAdmin = isValidAdminRequest(req, cfg);
    const buyer = isAdmin ? null : await getBuyerFromReq(req);
    if (!isAdmin && !buyer) {
      return res.status(401).json({ ok: false, error: 'Wajib login.' });
    }
    const reqRow = await prisma.membershipRequest.findUnique({
      where: { id: String(req.params.id || '') },
    });
    if (!reqRow || (!isAdmin && reqRow.buyerId !== buyer.id)) {
      return res.status(404).json({ ok: false, error: 'Permintaan membership tidak ditemukan.' });
    }
    if (reqRow.status !== 'Pending') {
      return res.json({ ok: true, paid: reqRow.status === 'Approved', request: reqRow });
    }
    const meta = await getQrisPaymentMeta(reqRow.id);
    const expectedAmount = Number(meta?.totalTransfer || reqRow.amount || 0);
    const detector = await queryShopeePayDetector({
      invoiceId: reqRow.id,
      amount: expectedAmount,
      createdAt: reqRow.createdAt,
    });
    if (!detector.configured) {
      return res.json({ ok: true, paid: false, reason: 'DETECTOR_NOT_CONFIGURED' });
    }
    if (detector.authExpired) {
      return res.json({ ok: true, paid: false, authExpired: true });
    }
    if (detector.paid) {
      const out = await approveMembershipRequest(reqRow.id, 'shopeepay-detector');
      if (out?.buyer) {
        await sendTelegramAlert(
          `✅ <b>UPGRADE MEMBERSHIP QRIS LUNAS OTOMATIS</b>\nID: <code>${reqRow.id}</code>\nBuyer: @${reqRow.buyerUsername}\nTier: <b>${reqRow.targetTier}</b>`
        );
      }
      const freshReq = await prisma.membershipRequest.findUnique({ where: { id: reqRow.id } });
      return res.json({
        ok: true,
        paid: true,
        request: freshReq,
        buyer: out?.buyer ? sanitizeBuyer(out.buyer) : undefined,
      });
    }
    return res.json({ ok: true, paid: false });
  } catch (err) {
    return res.json({ ok: false, paid: false, error: err.message });
  }
});

app.post('/api/buyer/gift-cards/:id/check-qris', async (req, res) => {
  try {
    const cfg = await getConfig();
    const isAdmin = isValidAdminRequest(req, cfg);
    const buyer = isAdmin ? null : await getBuyerFromReq(req);
    if (!isAdmin && !buyer) {
      return res.status(401).json({ ok: false, error: 'Wajib login.' });
    }
    const gc = await prisma.giftCard.findUnique({
      where: { id: String(req.params.id || '') },
    });
    if (!gc || (!isAdmin && gc.buyerId !== buyer.id)) {
      return res.status(404).json({ ok: false, error: 'Gift Card tidak ditemukan.' });
    }
    if (gc.status !== 'Pending') {
      return res.json({ ok: true, paid: gc.status === 'Approved', giftCard: gc });
    }
    const meta = await getQrisPaymentMeta(gc.id);
    const expectedAmount = Number(meta?.totalTransfer || gc.amount || 0);
    const detector = await queryShopeePayDetector({
      invoiceId: gc.id,
      amount: expectedAmount,
      createdAt: gc.createdAt,
    });
    if (!detector.configured) {
      return res.json({ ok: true, paid: false, reason: 'DETECTOR_NOT_CONFIGURED' });
    }
    if (detector.authExpired) {
      return res.json({ ok: true, paid: false, authExpired: true });
    }
    if (detector.paid) {
      const updatedGc = await approveGiftCard(gc.id, 'shopeepay-detector');
      if (updatedGc) {
        await sendTelegramAlert(
          `✅ <b>GIFT CARD QRIS LUNAS OTOMATIS</b>\nID: <code>${gc.id}</code>\nBuyer: @${gc.buyerUsername}\nNominal: <b>Rp ${Number(gc.amount).toLocaleString('id-ID')}</b>`
        );
      }
      const freshGc = await prisma.giftCard.findUnique({ where: { id: gc.id } });
      return res.json({ ok: true, paid: true, giftCard: freshGc });
    }
    return res.json({ ok: true, paid: false });
  } catch (err) {
    return res.json({ ok: false, paid: false, error: err.message });
  }
});

// --- Admin: Verifikasi Transfer Manual, Bukti Bayar, Audit Log & Laporan Harian ---
app.get('/api/admin/orders/:refId/proof', requireAdminToken, async (req, res) => {
  const row = await getOrderProofRaw(req.params.refId);
  if (!row || !row.proof_data) {
    return res.status(404).json({ ok: false, error: 'Bukti transfer belum tersedia.' });
  }
  return res.json({ ok: true, ref_id: row.provider_ref_id, proofData: row.proof_data });
});

app.post('/api/admin/orders/:refId/confirm', requireAdminToken, async (req, res) => {
  try {
    const bankMutationRef = String(req.body?.bankMutationRef || '').trim();
    if (!bankMutationRef) {
      return res.status(400).json({
        ok: false,
        error: 'Nomor referensi mutasi bank/e-wallet wajib diisi.',
      });
    }

    const confirmRes = await adminConfirmPaymentAtomic({
      refId: req.params.refId,
      bankMutationRef,
      adminUsername: req.admin.username,
      ipAddress: req.ip,
    });

    if (confirmRes.error === 'DUPLICATE_MUTATION') {
      return res.status(409).json({
        ok: false,
        error: 'Nomor mutasi ini sudah pernah dipakai untuk order lain!',
      });
    }
    if (confirmRes.error === 'NOT_FOUND') {
      return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
    }
    if (confirmRes.error === 'EXPIRED') {
      return res.status(400).json({
        ok: false,
        error: 'Pesanan sudah kedaluwarsa (>30 menit) dan otomatis dibatalkan.',
      });
    }
    if (confirmRes.error) {
      return res.status(409).json({
        ok: false,
        error: `Order tidak bisa dikonfirmasi (status saat ini: ${confirmRes.status || confirmRes.error}).`,
      });
    }

    const cfg = await getConfig();
    const followNickname = String(req.body?.followNickname || '').trim();
    const dispatched = await dispatchOrderToDigiflazzIdempotent(
      confirmRes.order.provider_ref_id,
      cfg,
      req.admin.username,
      { followNickname, adminConfirmed: true }
    );

    const waInfo = dispatched?.waNotif?.ok
      ? ' & Notifikasi WA terkirim ke konsumen!'
      : '';
    return res.json({
      ok: true,
      message: `Pembayaran terkonfirmasi & order diproses${waInfo}`,
      transaction: dispatched.transaction || confirmRes.order,
      dispatched,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Gagal konfirmasi: ${err.message}` });
  }
});

app.post('/api/admin/orders/:refId/reject', requireAdminToken, async (req, res) => {
  const reason = String(req.body?.reason || '').trim() || 'Mutasi tidak ditemukan / bukti tidak valid';
  const rej = await adminRejectPaymentAtomic({
    refId: req.params.refId,
    reason,
    adminUsername: req.admin.username,
    ipAddress: req.ip,
  });
  if (rej.error === 'NOT_FOUND') {
    return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
  }
  if (rej.error) {
    return res.status(409).json({
      ok: false,
      error: `Order tidak bisa ditolak (status: ${rej.status || rej.error}).`,
    });
  }
  return res.json({ ok: true, message: 'Pembayaran ditolak.', transaction: rej.order });
});

// --- Muse WhatsApp Bot Integration: ACC / TOLAK Order ---
function requireMuseApiKey(req, res, next) {
  const expected = String(process.env.MUSE_API_KEY || '').trim();
  if (!expected) {
    return res.status(503).json({ ok: false, error: 'MUSE_API_KEY belum dikonfigurasi di server.' });
  }
  const auth = String(req.get('authorization') || '').trim();
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (!token || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: API key Muse tidak valid.' });
  }
  return next();
}

app.post('/api/admin/orders/:ref_id/acc', requireMuseApiKey, async (req, res) => {
  try {
    const refId = String(req.params.ref_id || req.body?.ref_id || '').trim();
    const actor = String(req.body?.actor || 'admin_whatsapp').trim();
    const timestamp = String(req.body?.timestamp || new Date().toISOString()).trim();
    const followNickname = String(
      req.body?.followNickname ||
      req.body?.follow_nickname ||
      req.body?.akun ||
      req.body?.account ||
      req.body?.akun_penjual ||
      req.body?.seller_account ||
      ''
    ).trim();

    if (!refId) {
      return res.status(400).json({ ok: false, error: 'ref_id wajib diisi.' });
    }
    const existing = await findTransactionByRefId(refId);
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
    }

    const curFlow = String(existing.flow_status || '').toUpperCase();
    if (['PROCESSING', 'SUCCESS'].includes(curFlow) || existing.supplier_dispatched) {
      return res.json({
        ok: true,
        ref_id: existing.provider_ref_id,
        status: 'accepted',
        alreadyProcessed: true,
      });
    }
    if (!['PENDING_PAYMENT', 'PAYMENT_UPLOADED', 'PAID'].includes(curFlow)) {
      return res.status(409).json({
        ok: false,
        error: `Order sudah berstatus ${curFlow}, tidak bisa di-ACC.`,
      });
    }

    const confirmRes = await adminConfirmPaymentAtomic({
      refId: existing.provider_ref_id,
      bankMutationRef: `MUSE-WA-${existing.provider_ref_id}`,
      adminUsername: `${actor} (WhatsApp via Muse)`,
      ipAddress: req.ip,
    });
    if (confirmRes.error === 'EXPIRED') {
      return res.status(400).json({
        ok: false,
        error: 'Pesanan sudah kedaluwarsa (>30 menit) dan otomatis dibatalkan.',
      });
    }
    if (confirmRes.error) {
      return res.status(409).json({
        ok: false,
        error: `Order gagal dikonfirmasi (status: ${confirmRes.status || confirmRes.error}).`,
      });
    }

    const cfg = await getConfig();
    const dispatched = await dispatchOrderToDigiflazzIdempotent(
      confirmRes.order.provider_ref_id,
      cfg,
      actor,
      { followNickname, adminConfirmed: true }
    );

    await createAuditLog({
      actorRole: 'MUSE_BOT',
      actorName: actor,
      action: 'MUSE_WA_ACC',
      targetType: 'ORDER',
      targetId: confirmRes.order.provider_ref_id,
      oldValue: { flow_status: curFlow },
      newValue: { status: 'accepted', channel: 'WhatsApp via Muse', timestamp, followNickname },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      ref_id: confirmRes.order.provider_ref_id,
      status: 'accepted',
      follow_nickname: followNickname || null,
      wa_sent: Boolean(dispatched?.waNotif?.ok),
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Gagal ACC order: ${err.message}` });
  }
});

app.post('/api/admin/orders/:ref_id/tolak', requireMuseApiKey, async (req, res) => {
  try {
    const refId = String(req.params.ref_id || req.body?.ref_id || '').trim();
    const actor = String(req.body?.actor || 'admin_whatsapp').trim();
    const timestamp = String(req.body?.timestamp || new Date().toISOString()).trim();
    const reason = String(req.body?.reason || 'Ditolak Admin via WhatsApp (Muse)').trim();

    if (!refId) {
      return res.status(400).json({ ok: false, error: 'ref_id wajib diisi.' });
    }
    const existing = await findTransactionByRefId(refId);
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
    }

    const curFlow = String(existing.flow_status || '').toUpperCase();
    if (curFlow === 'REJECTED') {
      return res.json({
        ok: true,
        ref_id: existing.provider_ref_id,
        status: 'rejected',
        alreadyProcessed: true,
      });
    }
    if (!['PENDING_PAYMENT', 'PAYMENT_UPLOADED', 'PAID'].includes(curFlow)) {
      return res.status(409).json({
        ok: false,
        error: `Order sudah berstatus ${curFlow}, tidak bisa ditolak.`,
      });
    }

    const rej = await adminRejectPaymentAtomic({
      refId: existing.provider_ref_id,
      reason,
      adminUsername: `${actor} (WhatsApp via Muse)`,
      ipAddress: req.ip,
      allowPaid: true,
    });
    if (rej.error) {
      return res.status(409).json({
        ok: false,
        error: `Order gagal ditolak (status: ${rej.status || rej.error}).`,
      });
    }

    await createAuditLog({
      actorRole: 'MUSE_BOT',
      actorName: actor,
      action: 'MUSE_WA_TOLAK',
      targetType: 'ORDER',
      targetId: existing.provider_ref_id,
      oldValue: { flow_status: curFlow },
      newValue: { status: 'rejected', channel: 'WhatsApp via Muse', timestamp, reason },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      ref_id: existing.provider_ref_id,
      status: 'rejected',
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Gagal menolak order: ${err.message}` });
  }
});

app.get('/api/admin/audit-logs', requireAdminToken, async (_req, res) => {
  const logs = await listAuditLogs();
  return res.json({ ok: true, logs });
});

app.get('/api/admin/reports/daily', requireAdminToken, async (_req, res) => {
  const report = await getDailyReport();
  return res.json({ ok: true, report });
});

// --- Cek Status Transaksi (Hanya Admin atau Pemilik Order) ---
app.post('/api/transaction/status', async (req, res) => {
  try {
    const cfg = await getConfig();
    const isAdmin = isValidAdminRequest(req, cfg);
    const buyer = isAdmin ? null : await getBuyerFromReq(req);
    if (!isAdmin && !buyer) {
      return res.status(401).json({ ok: false, error: 'Wajib login untuk cek status transaksi.' });
    }

    const { ref_id } = req.body || {};
    if (!ref_id) {
      return res.status(400).json({ ok: false, error: 'ref_id wajib diisi.' });
    }

    const tx = await findTransactionByRefId(ref_id);
    if (!tx || (!isAdmin && tx.user_id !== buyer.id)) {
      return res.status(404).json({
        ok: false,
        error: `Transaksi dengan ref_id ${ref_id} tidak ditemukan.`,
      });
    }

    const paySt = String(tx.payment_status || '').toUpperCase();
    const flowSt = String(tx.flow_status || '').toUpperCase();
    if (
      paySt !== 'PAID' ||
      ['PENDING_PAYMENT', 'PENDING_VERIFY', 'EXPIRED', 'REJECTED'].includes(flowSt)
    ) {
      return res.status(400).json({
        ok: false,
        error: 'Transaksi belum dibayar atau belum terverifikasi. Tidak bisa cek status ke Digiflazz.',
      });
    }

    if (flowSt !== 'PROCESSING') {
      if (buyer && ['REFUNDED', 'FAILED'].includes(flowSt)) {
        const spamKey = `${buyer.id}:${tx.provider_ref_id}`;
        const prev = statusSpamTracker.get(spamKey) || { count: 0, ts: Date.now() };
        const within = Date.now() - prev.ts < 30000;
        const nextCount = within ? prev.count + 1 : 1;
        statusSpamTracker.set(spamKey, { count: nextCount, ts: Date.now() });
        if (nextCount >= 3) {
          await createAuditLog({
            actorRole: 'SYSTEM',
            actorName: buyer.username,
            action: 'SUSPICIOUS_ACTIVITY',
            targetType: 'BUYER',
            targetId: buyer.id,
            newValue: { reason: 'Spam Cek Status pada order gagal/refund', refId: tx.provider_ref_id },
            ipAddress: req.ip,
          }).catch(() => {});
          return res.json({
            ok: true,
            securityWarning: true,
            securityMessage: 'Percobaan spam Cek Status terdeteksi! ID, Server & akun Anda dipantau dan saldo akan diminuskan jika mencoba eksploitasi.',
            transaction: isAdmin ? tx : sanitizeTxForBuyer(tx),
          });
        }
      }
      return res.json({
        ok: true,
        transaction: isAdmin ? tx : sanitizeTxForBuyer(tx),
      });
    }

    const dbProd = await findProductBySku(tx.buyer_sku_code);
    const isManualOrder =
      dbProd?.provider_type === 'MANUAL' ||
      String(tx.status || '').toLowerCase().includes('manual') ||
      Boolean(tx.raw?.loginVault);
    if (isManualOrder) {
      return res.json({
        ok: true,
        transaction: isAdmin ? tx : sanitizeTxForBuyer(tx),
      });
    }
    const username = (cfg.username || '').trim();
    const apiKey = (cfg.apiKey || '').trim();
    if (!username || !apiKey) {
      return res.status(400).json({
        ok: false,
        error: 'Kredensial Digiflazz belum diatur.',
      });
    }

    const txApiKey = tx.testing && cfg.devApiKey ? cfg.devApiKey.trim() : apiKey;
    const lockKey = tx.provider_ref_id;
    if (!statusCheckInFlightMap.has(lockKey)) {
      const p = (async () => {
        const upstream = await createTransaction({
          username,
          apiKey: txApiKey,
          buyer_sku_code: tx.buyer_sku_code,
          customer_no: tx.customer_no,
          ref_id: tx.ref_id,
          testing: Boolean(tx.testing),
        });
        const data = upstream.json?.data || {};
        const nextStatus = data.status || tx.status;
        const mappedOrderStatus = mapDigiflazzStatusToOrderStatus(nextStatus);
        const nextFlowStatus =
          mappedOrderStatus === 'SUCCESS'
            ? 'SUCCESS'
            : mappedOrderStatus === 'FAILED'
              ? 'FAILED'
              : tx.flow_status;

        const guard = await prisma.transaction.updateMany({
          where: { provider_ref_id: tx.provider_ref_id, flow_status: 'PROCESSING' },
          data: {
            flow_status: nextFlowStatus,
            status: nextStatus,
            order_status: mappedOrderStatus,
            rc: data.rc || tx.rc,
            message: data.message || tx.message,
            sn: data.sn || tx.sn,
            buyer_last_saldo: data.buyer_last_saldo ?? tx.buyer_last_saldo,
            completed_at: nextFlowStatus === 'SUCCESS' ? new Date() : tx.completed_at,
            raw: upstream.json,
          },
        });
        if (guard.count > 0 && mappedOrderStatus === 'FAILED') {
          await refundBuyerOrderIfEligible(
            tx.provider_ref_id,
            data.message || nextStatus
          );
        }
        return findTransactionByRefId(tx.provider_ref_id);
      })().finally(() => {
        statusCheckInFlightMap.delete(lockKey);
      });
      statusCheckInFlightMap.set(lockKey, p);
    }
    const updatedTx = await statusCheckInFlightMap.get(lockKey);

    return res.json({
      ok: true,
      transaction: isAdmin ? updatedTx : sanitizeTxForBuyer(updatedTx),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Gagal cek status transaksi: ${err.message}`,
    });
  }
});

// --- Admin: Tambah / Hapus Kategori Game Non-Digiflazz & Kelola Kredensial Via Login ---
app.post('/api/admin/games', requireAdminToken, async (req, res) => {
  try {
    const {
      name,
      shortName,
      publisher,
      category,
      inputMode,
      helperText,
      idLabel,
      serverLabel,
      extraLabel,
      thumbnail,
      defaultCheckSku,
      customerNoFormat,
      dropdownLabel,
      dropdownOptions,
      dropdown2Label,
      dropdown2Options,
    } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ ok: false, error: 'Nama game wajib diisi.' });
    }
    const slug = String(name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const existingSlug = slug
      ? await prisma.game.findUnique({ where: { id: slug }, select: { id: true } })
      : null;
    const cleanGameId = !slug
      ? `game-${crypto.randomBytes(3).toString('hex')}`
      : existingSlug
        ? `${slug}-${crypto.randomBytes(2).toString('hex')}`
        : slug;
    const game = await createCustomGame({
      id: cleanGameId,
      name,
      shortName,
      publisher,
      category,
      inputMode,
      helperText,
      idLabel,
      serverLabel,
      extraLabel,
      thumbnail,
      defaultCheckSku,
      customerNoFormat,
      dropdownLabel,
      dropdownOptions,
      dropdown2Label,
      dropdown2Options,
    });
    invalidateStoreSnapshotCache();
    return res.status(201).json({ ok: true, game });
  } catch (err) {
    return res.status(400).json({ ok: false, error: `Gagal menambah game: ${err.message}` });
  }
});

app.patch('/api/admin/games/:id', requireAdminToken, async (req, res) => {
  try {
    const out = await updateCustomGame(req.params.id, req.body || {});
    if (out.error === 'NOT_FOUND') {
      return res.status(404).json({ ok: false, error: 'Kategori game tidak ditemukan.' });
    }
    invalidateStoreSnapshotCache();
    return res.json({ ok: true, game: out.game });
  } catch (err) {
    return res.status(400).json({ ok: false, error: `Gagal memperbarui game: ${err.message}` });
  }
});

app.delete('/api/admin/games/:id', requireAdminToken, async (req, res) => {
  const out = await deleteCustomGame(req.params.id);
  if (out.error === 'NOT_FOUND') {
    return res.status(404).json({ ok: false, error: 'Game tidak ditemukan.' });
  }
  if (out.error === 'BUILTIN_GAME') {
    return res.status(400).json({ ok: false, error: 'Game bawaan tidak dapat dihapus (nonaktifkan via toggle).' });
  }
  invalidateStoreSnapshotCache();
  return res.json({ ok: true });
});

app.get('/api/admin/orders/:refId/credentials', requireAdminToken, async (req, res) => {
  const tx = await findTransactionByRefId(req.params.refId);
  if (!tx) return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
  const vault = tx.raw?.loginVault;
  if (!vault) {
    return res.status(404).json({ ok: false, error: 'Data login tidak tersedia atau sudah dihapus.' });
  }
  try {
    const creds = decryptLoginVault(vault);
    await createAuditLog({
      actorRole: 'ADMIN',
      actorName: req.admin.username,
      action: 'VIEW_LOGIN_CREDENTIALS',
      targetType: 'ORDER',
      targetId: tx.provider_ref_id,
      ipAddress: req.ip,
    });
    return res.json({ ok: true, email: creds.email, password: creds.password });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Gagal mendekripsi data login: ${err.message}` });
  }
});

app.delete('/api/admin/orders/:refId/credentials', requireAdminToken, async (req, res) => {
  const tx = await findTransactionByRefId(req.params.refId);
  if (!tx) return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
  const nextRaw = tx.raw && typeof tx.raw === 'object' ? { ...tx.raw } : {};
  delete nextRaw.loginVault;
  await updateTransactionRecord(tx.provider_ref_id, { raw: nextRaw });
  await createAuditLog({
    actorRole: 'ADMIN',
    actorName: req.admin.username,
    action: 'WIPE_LOGIN_CREDENTIALS',
    targetType: 'ORDER',
    targetId: tx.provider_ref_id,
    ipAddress: req.ip,
  });
  return res.json({ ok: true, message: 'Data login berhasil dihapus permanen.' });
});

app.post('/api/admin/orders/:refId/complete', requireAdminToken, async (req, res) => {
  const tx = await findTransactionByRefId(req.params.refId);
  if (!tx) return res.status(404).json({ ok: false, error: 'Order tidak ditemukan.' });
  if (
    tx.payment_status !== 'PAID' ||
    ['PENDING_PAYMENT', 'PAYMENT_UPLOADED', 'EXPIRED', 'REJECTED'].includes(
      String(tx.flow_status || '').toUpperCase()
    )
  ) {
    return res.status(400).json({
      ok: false,
      error: 'Order belum dibayar / belum diverifikasi Admin. Gunakan tombol Konfirmasi atau Tolak, bukan Complete/Refund.',
    });
  }
  const action = String(req.body?.action || 'success').toLowerCase();
  const sn = String(req.body?.sn || '').trim();
  const message = String(req.body?.message || '').trim();

  if (action === 'fail') {
    await updateTransactionRecord(tx.provider_ref_id, {
      flow_status: 'FAILED',
      order_status: 'FAILED',
      status: 'Gagal',
      message: message || 'Dibatalkan oleh Admin',
    });
    await refundBuyerOrderIfEligible(tx.provider_ref_id, message || 'Dibatalkan oleh Admin');
    const updated = await findTransactionByRefId(tx.provider_ref_id);
    return res.json({ ok: true, message: 'Order digagalkan & saldo buyer di-refund.', transaction: updated });
  }

  const updated = await updateTransactionRecord(tx.provider_ref_id, {
    flow_status: 'SUCCESS',
    order_status: 'SUCCESS',
    status: 'Sukses',
    sn: sn || tx.sn || `MANUAL-${tx.provider_ref_id}`,
    message: message || 'Transaksi Manual Sukses',
    completed_at: new Date(),
  });
  await createAuditLog({
    actorRole: 'ADMIN',
    actorName: req.admin.username,
    action: 'MANUAL_ORDER_COMPLETED',
    targetType: 'ORDER',
    targetId: tx.provider_ref_id,
    newValue: { sn: updated.sn },
  });
  await sendManualOrderToGoogleSheets(updated, 'MANUAL_ORDER_SUCCESS');
  const buyerWa = String(updated.buyerContact || '').trim();
  let waNotif = { ok: false, skipped: true };
  if (buyerWa) {
    waNotif = await sendFonnteBuyerMessage(buyerWa, buildManualOrderCompletedWaMessage(updated));
  }
  return res.json({ ok: true, message: 'Order manual ditandai Sukses!', transaction: updated, waNotif });
});

// --- Daftar Semua Transaksi (Admin Only!) ---
app.get('/api/transactions', requireAdminToken, async (req, res) => {
  await expireStaleBuyerOrders().catch(() => {});
  const refId = req.query.ref_id ? String(req.query.ref_id).trim() : '';
  const [cfg, initialList, manualProds] = await Promise.all([
    getConfig(),
    listTransactions({ refId: refId || undefined }),
    prisma.product.findMany({ where: { provider_type: 'MANUAL' }, select: { sku_code: true } }),
  ]);
  const manualSkuSet = new Set((manualProds || []).map((p) => p.sku_code));
  let list = initialList;
  if (!refId) {
    const didSync = await syncPendingPaidTransactions(initialList, cfg);
    if (didSync) {
      list = await listTransactions({});
    }
  }
  const safeList = list.map((t) => ({
    ...t,
    hasLoginVault: Boolean(t.raw?.loginVault),
    isManualOrder: Boolean(
      manualSkuSet.has(t.buyer_sku_code) ||
        t.raw?.loginVault ||
        String(t.status || '').toLowerCase().includes('manual')
    ),
    raw: undefined,
  }));
  return res.json({ ok: true, data: safeList });
});

// --- Webhook Receiver (Digiflazz POST /webhook/digiflazz) ---
async function handleIncomingWebhook(req, res) {
  const cfg = await getConfig();
  const secret = (cfg.webhookSecret || '').trim();

  const eventHeader = req.get('X-Digiflazz-Event') || 'unknown';
  const signatureHeader = req.get('X-Hub-Signature') || '';
  const userAgent = req.get('User-Agent') || 'unknown';

  const rawBody = req.rawBody
    ? req.rawBody.toString('utf8')
    : JSON.stringify(req.body || {});

  let signatureStatus = 'no_secret';
  if (secret) {
    const hmac = crypto
      .createHmac('sha1', secret)
      .update(rawBody)
      .digest('hex');
    const expectedSignature = `sha1=${hmac}`;
    signatureStatus =
      signatureHeader && signatureHeader === expectedSignature
        ? 'valid'
        : 'invalid';
  }

  if (signatureStatus === 'invalid') {
    return res.status(401).json({
      status: 'rejected',
      error: 'Invalid X-Hub-Signature',
    });
  }

  let txType = 'Lainnya';
  if (userAgent.includes('Digiflazz-Pasca-Hookshot')) {
    txType = 'Pascabayar';
  } else if (userAgent.includes('Digiflazz-Hotel-Hookshot')) {
    txType = 'Hotel';
  } else if (userAgent.includes('Digiflazz-Hookshot')) {
    txType = 'Prabayar';
  } else if (req.body && req.body.hook_id && req.body.sed) {
    txType = 'Ping';
  }

  const record = await createWebhookLog({
    id: crypto.randomUUID(),
    event: eventHeader,
    txType,
    userAgent,
    signatureHeader: signatureHeader || null,
    signatureStatus,
    headers: {
      'x-digiflazz-event': eventHeader,
      'x-hub-signature': signatureHeader || null,
      'user-agent': userAgent,
      'content-type': req.get('Content-Type') || null,
    },
    payload: req.body || {},
  });

  // Sync matching transaction if ref_id is present (hanya untuk order PAID & sudah dispatch ke supplier)
  const d = req.body?.data;
  if (d && d.ref_id && (!secret || signatureStatus === 'valid')) {
    const existingTx = await findTransactionByRefId(d.ref_id);
    if (
      existingTx &&
      existingTx.payment_status === 'PAID' &&
      existingTx.supplier_dispatched === true &&
      existingTx.flow_status !== 'SUCCESS'
    ) {
      const nextStatus = d.status || existingTx.status;
      const mappedOrderStatus = mapDigiflazzStatusToOrderStatus(nextStatus);
      const nextFlowStatus =
        mappedOrderStatus === 'SUCCESS'
          ? 'SUCCESS'
          : mappedOrderStatus === 'FAILED'
            ? 'FAILED'
            : existingTx.flow_status;
      await updateTransactionRecord(existingTx.provider_ref_id, {
        flow_status: nextFlowStatus,
        status: nextStatus,
        order_status: mappedOrderStatus,
        rc: d.rc || existingTx.rc,
        message: d.message || existingTx.message,
        sn: d.sn || existingTx.sn,
        buyer_last_saldo: d.buyer_last_saldo ?? existingTx.buyer_last_saldo,
        completed_at: nextFlowStatus === 'SUCCESS' ? new Date() : existingTx.completed_at,
      });
      if (mappedOrderStatus === 'FAILED') {
        await refundBuyerOrderIfEligible(
          existingTx.provider_ref_id,
          d.message || nextStatus
        );
      }
    }
  }

  broadcastWebhook(record);

  return res.status(200).json({
    status: 'received',
    id: record.id,
    signatureStatus,
    event: eventHeader,
  });
}

app.post('/webhook/digiflazz', handleIncomingWebhook);
app.post('/api/webhook', handleIncomingWebhook);

app.post('/webhook/ochistore', async (req, res) => {
  try {
    const body = req.body || {};
    await createWebhookLog({
      event_type: 'ochistore',
      signature_valid: true,
      payload: body,
      received_at: new Date().toISOString(),
    }).catch(() => {});

    const refId = String(body.reference_number || body.referenceNumber || '').trim();
    const statusCode = String(body.status_code || body.statusCode || '').trim().toUpperCase();
    const statusDesc = String(body.status_desc || body.statusDesc || '').trim();
    const voucher = String(body.voucher || '').trim();
    const nickname = String(body.nickname || '').trim();

    if (!refId) {
      return res.status(400).json({ ok: false, error: 'reference_number wajib diisi.' });
    }
    const existing = await findTransactionByRefId(refId);
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan.' });
    }
    if (
      existing.payment_status !== 'PAID' ||
      existing.flow_status !== 'PROCESSING' ||
      (existing.raw?.ochistoreInvoice &&
        body.invoice_number &&
        String(existing.raw.ochistoreInvoice) !== String(body.invoice_number))
    ) {
      return res.status(409).json({ ok: false, error: 'Status atau invoice supplier tidak cocok.' });
    }

    const isSuccess = ['SUCCESS', 'SUKSES', 'COMPLETED', 'DONE'].includes(statusCode);
    const isFailed = ['FAILED', 'GAGAL', 'ERROR', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUND'].includes(statusCode);
    const mappedOrderStatus = isSuccess ? 'SUCCESS' : isFailed ? 'FAILED' : 'PROCESSING';
    const mappedStatusText = isSuccess ? 'Sukses' : isFailed ? 'Gagal' : 'Pending';

    const updated = await updateTransactionRecord(refId, {
      status: mappedStatusText,
      order_status: mappedOrderStatus,
      flow_status: mappedOrderStatus,
      sn: voucher || existing.sn,
      message: statusDesc || existing.message,
      verifiedNickname: nickname || existing.verifiedNickname,
      raw: { ...(existing.raw || {}), ochistoreWebhook: body },
    });

    if (isFailed) {
      await refundBuyerOrderIfEligible(refId, statusDesc || 'Transaksi gagal dari supplier');
    }

    broadcastWebhook({
      type: 'transaction_update',
      provider: 'ochistore',
      ref_id: refId,
      transaction: sanitizeTxForBuyer(updated),
    });

    return res.json({ ok: true, status: mappedOrderStatus });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// --- Webhook Callback iPaymu ---
async function handleIpaymuWebhook(req, res) {
  try {
    const body = req.body || {};
    const refId = String(body.reference_id || body.referenceId || '').trim();
    const trxId = String(body.trx_id || '').trim();
    const statusText = String(body.status || '').toLowerCase();
    const statusCode = String(body.status_code ?? '');

    if (!refId) {
      return res.status(400).json({ ok: false, error: 'reference_id required' });
    }

    const tx = await findTransactionByRefId(refId);
    if (!tx) {
      return res.status(404).json({ ok: false, error: 'Transaction not found' });
    }

    const va = String(process.env.IPAYMU_VA || '').trim();
    const apiKey = String(process.env.IPAYMU_API_KEY || '').trim();
    const sandbox = process.env.IPAYMU_SANDBOX === 'true';

    let verifiedPaid = false;
    if (va && apiKey && trxId) {
      const check = await checkIpaymuTransaction({ va, apiKey, sandbox, transactionId: trxId });
      const st = check.json?.Data?.Status;
      const checkRef = String(check.json?.Data?.ReferenceId || '').trim();
      const statusPaid =
        check.ok &&
        (st === 1 ||
          String(st) === '1' ||
          String(check.json?.Data?.StatusDesc || '').toLowerCase() === 'berhasil');
      if (statusPaid && (!checkRef || checkRef === refId)) {
        verifiedPaid = true;
      }
    }

    if (tx.expires_at && new Date(tx.expires_at) < new Date() && tx.flow_status === 'PENDING_PAYMENT') {
      await expireStaleBuyerOrders(tx.user_id || null).catch(() => {});
      return res.status(400).json({ ok: false, error: 'Transaksi sudah kedaluwarsa (>30 menit).' });
    }

    if (verifiedPaid && tx.flow_status === 'PENDING_PAYMENT') {
      await prisma.transaction.updateMany({
        where: { provider_ref_id: refId, flow_status: 'PENDING_PAYMENT' },
        data: {
          payment_status: 'PAID',
          flow_status: 'PAID',
          paid_at: new Date(),
          status: 'Dibayar via iPaymu',
        },
      });
      const cfg = await getConfig();
      const dispatched = await dispatchOrderToDigiflazzIdempotent(refId, cfg, 'ipaymu-webhook');
      if (!dispatched.ok) {
        await refundBuyerOrderIfEligible(
          refId,
          dispatched.transaction?.message || dispatched.reason || 'Transaksi gagal'
        );
      }
    }

    return res.status(200).json({ ok: true, status: 'received' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}

app.post('/webhook/ipaymu', handleIpaymuWebhook);
app.post('/api/webhook/ipaymu', handleIpaymuWebhook);

app.get('/api/webhooks', requireAdminToken, async (_req, res) => {
  const list = await listWebhooks();
  res.json({ ok: true, data: list });
});

app.delete('/api/webhooks', requireAdminToken, async (_req, res) => {
  await clearWebhooks();
  res.json({ ok: true, message: 'Log webhook dibersihkan.' });
});

app.get('/api/webhooks/stream', requireAdminToken, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  if (res.flushHeaders) res.flushHeaders();

  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
  sseClients.add(res);

  req.on('close', () => {
    sseClients.delete(res);
  });
});

app.post('/api/webhooks/simulate', requireAdminToken, async (req, res) => {
  const kind = req.body?.kind || 'prepaid';
  const cfg = await getConfig();
  const secret = (req.body?.secret ?? cfg.webhookSecret ?? '').trim();

  let samplePayload;
  let userAgent = 'Digiflazz-Hookshot';
  let eventName = 'create';

  if (kind === 'pasca') {
    userAgent = 'Digiflazz-Pasca-Hookshot';
    eventName = 'update';
    samplePayload = {
      data: {
        ref_id: String(Math.floor(1000000000 + Math.random() * 900000000)),
        customer_no: '530000000000',
        customer_name: 'SUBSCRIBER TEST',
        buyer_sku_code: 'plnpasca',
        admin: 2750,
        message: 'Transaksi Sukses',
        status: 'Sukses',
        rc: '00',
        sn: crypto.randomBytes(16).toString('hex').toUpperCase(),
        periode: '202612',
        buyer_last_saldo: 326719460,
        price: 300950,
        selling_price: 302750,
      },
    };
  } else if (kind === 'ping') {
    userAgent = 'Digiflazz-Hookshot';
    eventName = 'ping';
    samplePayload = {
      sed: crypto.randomBytes(5).toString('hex'),
      hook_id: 'sim11aaabbb',
      hook: {
        url: '/webhook/digiflazz',
        secret: secret || 'none',
        type: 'application/json',
        status: 1,
      },
    };
  } else {
    userAgent = 'Digiflazz-Hookshot';
    eventName = 'create';
    samplePayload = {
      data: {
        ref_id: String(Math.floor(10000000 + Math.random() * 89999999)),
        customer_no: '1234567892134',
        buyer_sku_code: 'ml86',
        message: 'Sukses',
        status: 'Sukses',
        rc: '00',
        buyer_last_saldo: 15420500,
        sn: 'PLAYER_PRO / ' + Date.now(),
        price: 21500,
      },
    };
  }

  const rawBody = JSON.stringify(samplePayload);
  req.rawBody = Buffer.from(rawBody, 'utf8');
  req.body = samplePayload;
  req.headers['x-digiflazz-event'] = eventName;
  req.headers['user-agent'] = userAgent;
  if (secret) {
    const sig = crypto
      .createHmac('sha1', secret)
      .update(rawBody)
      .digest('hex');
    req.headers['x-hub-signature'] = `sha1=${sig}`;
  } else {
    delete req.headers['x-hub-signature'];
  }

  return handleIncomingWebhook(req, res);
});

app.post('/api/webhooks/ping-digiflazz', requireAdminToken, async (req, res) => {
  const hookId = (req.body?.hookId || '').trim();
  if (!hookId) {
    return res.status(400).json({
      ok: false,
      error: 'Webhook ID wajib diisi (contoh: 11aaabbb).',
    });
  }
  const url = `https://api.digiflazz.com/v1/report/hooks/${encodeURIComponent(
    hookId
  )}/pings`;
  try {
    const upstreamRes = await fetch(url, { method: 'POST' });
    const text = await upstreamRes.text();
    let parsed = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep raw
    }
    return res.status(upstreamRes.ok ? 200 : upstreamRes.status).json({
      ok: upstreamRes.ok,
      status: upstreamRes.status,
      endpoint: url,
      response: parsed,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Gagal menghubungi endpoint Ping Digiflazz: ${err.message}`,
    });
  }
});

if (!IS_SERVERLESS) {
  setInterval(() => {
    expireStaleBuyerOrders().catch(() => {});
  }, 60 * 1000).unref();
}

module.exports = app;
