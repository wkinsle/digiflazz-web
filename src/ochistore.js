const DEFAULT_OCHISTORE_BASE_URL = 'https://api.ochistore.id';

async function ochistoreRequest({
  path,
  body = undefined,
  apiKey = '',
  baseUrl = DEFAULT_OCHISTORE_BASE_URL,
  proxyUrl = '',
  proxyKey = '',
}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('API Key OchiStore belum dikonfigurasi.');
  }

  const targetBase = String(proxyUrl || '').trim() || String(baseUrl || DEFAULT_OCHISTORE_BASE_URL).trim();
  const url = `${targetBase.replace(/\/$/, '')}${path}`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${cleanKey}`,
  };
  if (proxyUrl && proxyKey) {
    headers['X-Relay-Key'] = String(proxyKey).trim();
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const rawText = await res.text();
  let json = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = { rawText };
  }

  return {
    ok: res.ok && json?.error !== true,
    status: res.status,
    json,
    rawText,
  };
}

function ochiBalance(opts = {}) {
  return ochistoreRequest({ ...opts, path: '/api/v3/balance' });
}

function ochiProducts(opts = {}) {
  return ochistoreRequest({ ...opts, path: '/api/v3/product' });
}

function ochiVariants({ code, ...opts }) {
  return ochistoreRequest({
    ...opts,
    path: '/api/v3/variant',
    body: { code: String(code || '').trim() },
  });
}

function ochiVariantDetail({ code, ...opts }) {
  return ochistoreRequest({
    ...opts,
    path: `/api/v3/variant/${encodeURIComponent(String(code || '').trim())}`,
  });
}

function ochiCheckout({
  code,
  referenceNumber,
  qty = 1,
  inputs = [],
  callbackUrl = '',
  callbackType = 'API',
  ...opts
}) {
  return ochistoreRequest({
    ...opts,
    path: '/api/v3/checkout',
    body: {
      code: String(code || '').trim(),
      referenceNumber: String(referenceNumber || '').trim(),
      qty: Math.max(1, Math.round(Number(qty || 1))),
      inputs: Array.isArray(inputs) ? inputs : [],
      ...(callbackUrl ? { callbackUrl: String(callbackUrl).trim(), callbackType } : {}),
    },
  });
}

function ochiOrderStatus({ invoiceNumber, ...opts }) {
  return ochistoreRequest({
    ...opts,
    path: `/api/v3/order/${encodeURIComponent(String(invoiceNumber || '').trim())}`,
  });
}

module.exports = {
  ochistoreRequest,
  ochiBalance,
  ochiProducts,
  ochiVariants,
  ochiVariantDetail,
  ochiCheckout,
  ochiOrderStatus,
};
