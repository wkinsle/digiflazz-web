const http = require('http');

const PORT = Number(process.env.PORT || 3099);
const RELAY_KEY = String(process.env.RELAY_KEY || '').trim();
const TARGET_BASE = 'https://api.ochistore.id';

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'ochistore-relay' }));
    return;
  }

  if (req.method !== 'POST' || !String(req.url || '').startsWith('/api/v3/')) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: true, message: 'Endpoint relay hanya menerima POST /api/v3/*' }));
    return;
  }

  if (RELAY_KEY) {
    const reqKey = String(req.headers['x-relay-key'] || '').trim();
    if (reqKey !== RELAY_KEY) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: true, message: 'Unauthorized relay key' }));
      return;
    }
  }

  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    try {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const auth = String(req.headers['authorization'] || '').trim();
      const upstream = await fetch(`${TARGET_BASE}${req.url}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(auth ? { Authorization: auth } : {}),
        },
        ...(rawBody ? { body: rawBody } : {}),
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, {
        'Content-Type': upstream.headers.get('content-type') || 'application/json',
      });
      res.end(text);
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: true, message: `Relay error: ${err.message}` }));
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`OchiStore VPS Relay berjalan di http://0.0.0.0:${PORT}`);
});
