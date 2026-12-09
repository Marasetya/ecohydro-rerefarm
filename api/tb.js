let cachedJwt = null;
let jwtExpiry = 0;

async function getThingsBoardToken() {
  const now = Date.now();
  if (cachedJwt && now < jwtExpiry) {
    return cachedJwt;
  }

  const host = (process.env.TB_HOST || 'https://thingsboard.cloud').replace(/\/$/, '');
  const username = process.env.TB_USERNAME;
  const password = process.env.TB_PASSWORD;

  if (!username || !password) {
    throw new Error('TB_USERNAME / TB_PASSWORD belum diset di Environment Variables Vercel');
  }

  const response = await fetch(`${host}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  if (!response.ok) {
    throw new Error(`ThingsBoard Auth gagal (${response.status})`);
  }

  const data = await response.json();
  cachedJwt = data.token;
  // Cache token for 45 minutes
  jwtExpiry = now + 45 * 60 * 1000;
  return cachedJwt;
}

export default async function handler(req, res) {
  const host = (process.env.TB_HOST || 'https://thingsboard.cloud').replace(/\/$/, '');
  const deviceId = process.env.TB_DEVICE_ID;

  if (!deviceId) {
    return res.status(500).json({ error: 'TB_DEVICE_ID belum diset di Environment Variables Vercel' });
  }

  try {
    const token = await getThingsBoardToken();
    const headers = {
      'Content-Type': 'application/json',
      'X-Authorization': `Bearer ${token}`
    };

    // GET: Read Latest Telemetry or Historical Timeseries (Public / Guest & Admin allowed)
    if (req.method === 'GET') {
      const { mode = 'latest', range = '1h' } = req.query;
      const keys = 'ph,tds,water_temp,temp,hum,phFault,tdsFault';

      if (mode === 'history') {
        const now = Date.now();
        const durationMs = range === '24h' ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;
        const startTs = now - durationMs;
        const interval = range === '24h' ? 30 * 60 * 1000 : 5 * 60 * 1000;

        const url = `${host}/api/plugins/telemetry/DEVICE/${deviceId}/values/timeseries?keys=ph,tds&startTs=${startTs}&endTs=${now}&interval=${interval}&agg=AVG&limit=50`;
        const tbRes = await fetch(url, { headers });
        const data = await tbRes.json();
        return res.status(tbRes.status).json(data);
      }

      const url = `${host}/api/plugins/telemetry/DEVICE/${deviceId}/values/timeseries?keys=${keys}`;
      const tbRes = await fetch(url, { headers });
      const data = await tbRes.json();
      return res.status(tbRes.status).json(data);
    }

    // POST: Admin-Only Two-Way RPC & Shared Attributes
    if (req.method === 'POST') {
      const authHeader = req.headers['x-admin-token'];
      const expectedSecret = process.env.ADMIN_SESSION_TOKEN || 'ecohydro-rerefarm-secret-2026';

      if (!authHeader || authHeader !== expectedSecret) {
        return res.status(403).json({ error: 'Akses ditolak: Hanya Admin yang dapat mengirim perintah.' });
      }

      const { action, method, params, attributes } = req.body || {};

      // Action 1: Send One-Way RPC Command to ESP32
      if (action === 'rpc') {
        const rpcUrl = `${host}/api/rpc/oneway/${deviceId}`;
        const tbRes = await fetch(rpcUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            method: method,
            params: params || {}
          })
        });
        if (!tbRes.ok) {
          const errText = await tbRes.text();
          return res.status(tbRes.status).json({ error: errText });
        }
        return res.status(200).json({ ok: true, sent: method });
      }

      // Action 2: Save Shared Attributes (Target thresholds & Auto Mode)
      if (action === 'attributes') {
        const attrUrl = `${host}/api/plugins/telemetry/DEVICE/${deviceId}/SHARED_SCOPE`;
        const tbRes = await fetch(attrUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(attributes || {})
        });
        if (!tbRes.ok) {
          const errText = await tbRes.text();
          return res.status(tbRes.status).json({ error: errText });
        }
        return res.status(200).json({ ok: true, saved: attributes });
      }

      return res.status(400).json({ error: 'Action tidak valid' });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
