const crypto = require('crypto');
const { ProxyAgent, fetch: undiciFetch } = require('undici');

const DIGIFLAZZ_BASE = 'https://api.digiflazz.com/v1';

let cachedProxyUrl = null;
let cachedProxyAgent = null;

function getProxyDispatcher() {
  const proxyUrl = (
    process.env.DIGIFLAZZ_PROXY_URL ||
    process.env.QUOTAGUARDSTATIC_URL ||
    process.env.FIXIE_URL ||
    ''
  ).trim();
  if (!proxyUrl) return undefined;
  if (proxyUrl !== cachedProxyUrl) {
    cachedProxyUrl = proxyUrl;
    cachedProxyAgent = new ProxyAgent(proxyUrl);
  }
  return cachedProxyAgent;
}

function md5Sign(username, apiKey, suffix) {
  return crypto
    .createHash('md5')
    .update(String(username) + String(apiKey) + String(suffix))
    .digest('hex');
}

async function postDigiflazz(path, payload) {
  const endpoint = `${DIGIFLAZZ_BASE}${path}`;
  const dispatcher = getProxyDispatcher();
  const res = await undiciFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    ...(dispatcher ? { dispatcher } : {}),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { rawText: text };
  }
  return {
    ok: res.ok,
    status: res.status,
    endpoint,
    json,
  };
}

/**
 * Cek Saldo / Deposit Digiflazz
 * Endpoint: POST /v1/cek-saldo
 * Sign: md5(username + apiKey + "depo")
 */
async function cekSaldo({ username, apiKey }) {
  const sign = md5Sign(username, apiKey, 'depo');
  return postDigiflazz('/cek-saldo', {
    cmd: 'deposit',
    username,
    sign,
  });
}

/**
 * Price List Digiflazz
 * Endpoint: POST /v1/price-list
 * Sign: md5(username + apiKey + "pricelist")
 */
async function fetchPriceList({
  username,
  apiKey,
  cmd = 'prepaid',
  code,
  brand,
  category,
  type,
}) {
  const sign = md5Sign(username, apiKey, 'pricelist');
  const payload = { cmd, username, sign };
  if (code) payload.code = String(code).trim();
  if (brand) payload.brand = String(brand).trim();
  if (cmd === 'prepaid') {
    if (category) payload.category = String(category).trim();
    if (type) payload.type = String(type).trim();
  }
  return postDigiflazz('/price-list', payload);
}

/**
 * Transaksi / Topup / Cek Status / Cek Nickname SKU
 * Endpoint: POST /v1/transaction
 * Sign: md5(username + apiKey + ref_id)
 */
async function createTransaction({
  username,
  apiKey,
  buyer_sku_code,
  customer_no,
  ref_id,
  testing = false,
  commands,
}) {
  const sign = md5Sign(username, apiKey, ref_id);
  const payload = {
    username,
    buyer_sku_code,
    customer_no,
    ref_id,
    sign,
  };
  if (testing) {
    payload.testing = true;
  }
  if (commands) {
    payload.commands = commands;
  }
  return postDigiflazz('/transaction', payload);
}

/**
 * Deposit Saldo Digiflazz (Tarik Tiket Deposit)
 * Endpoint: POST /v1/deposit
 * Sign: md5(username + apiKey + "deposit")
 */
async function requestDeposit({ username, apiKey, amount, bank, owner_name }) {
  const sign = md5Sign(username, apiKey, 'deposit');
  return postDigiflazz('/deposit', {
    username: String(username).trim(),
    amount: Math.round(Number(amount)),
    Bank: String(bank).trim(),
    owner_name: String(owner_name).trim(),
    sign,
  });
}

module.exports = {
  DIGIFLAZZ_BASE,
  getProxyDispatcher,
  md5Sign,
  cekSaldo,
  fetchPriceList,
  createTransaction,
  requestDeposit,
};
