const crypto = require('crypto');
const { fetch: undiciFetch } = require('undici');
const { getProxyDispatcher } = require('./digiflazz');

function getIpaymuBaseUrl(sandbox = false) {
  return sandbox
    ? 'https://sandbox.ipaymu.com/api/v2'
    : 'https://my.ipaymu.com/api/v2';
}

function buildIpaymuSignature(va, apiKey, bodyJsonString, method = 'POST') {
  const bodyHash = crypto
    .createHash('sha256')
    .update(bodyJsonString)
    .digest('hex')
    .toLowerCase();
  const stringToSign = `${method.toUpperCase()}:${va}:${bodyHash}:${apiKey}`;
  return crypto
    .createHmac('sha256', apiKey)
    .update(stringToSign)
    .digest('hex')
    .toLowerCase();
}

function formatIpaymuTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
}

async function postIpaymu({ path, va, apiKey, sandbox = false, payload }) {
  const base = getIpaymuBaseUrl(sandbox);
  const endpoint = `${base}${path}`;
  const bodyString = JSON.stringify(payload);
  const signature = buildIpaymuSignature(va, apiKey, bodyString, 'POST');
  const dispatcher = getProxyDispatcher();

  const res = await undiciFetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      va: String(va).trim(),
      signature,
      timestamp: formatIpaymuTimestamp(),
    },
    body: bodyString,
    ...(dispatcher ? { dispatcher } : {}),
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { rawText: text };
  }
  return { ok: res.ok, status: res.status, endpoint, json };
}

async function createIpaymuPayment({
  va,
  apiKey,
  sandbox = false,
  refId,
  amount,
  productName,
  buyerName,
  buyerEmail,
  buyerPhone,
  notifyUrl,
  returnUrl,
  cancelUrl,
}) {
  const cleanAmount = Math.max(1000, Math.round(Number(amount || 0)));
  const payload = {
    product: [String(productName || 'Top-Up Game')],
    qty: ['1'],
    price: [String(cleanAmount)],
    returnUrl: String(returnUrl),
    cancelUrl: String(cancelUrl),
    notifyUrl: String(notifyUrl),
    referenceId: String(refId),
    buyerName: String(buyerName || 'Buyer Tomsky').slice(0, 60),
    buyerEmail: String(buyerEmail || 'buyer@tomsky.shop'),
    buyerPhone: String(buyerPhone || '081284290477'),
  };
  return postIpaymu({ path: '/payment', va, apiKey, sandbox, payload });
}

async function checkIpaymuTransaction({ va, apiKey, sandbox = false, transactionId }) {
  return postIpaymu({
    path: '/transaction',
    va,
    apiKey,
    sandbox,
    payload: { transactionId: String(transactionId) },
  });
}

module.exports = {
  createIpaymuPayment,
  checkIpaymuTransaction,
};
