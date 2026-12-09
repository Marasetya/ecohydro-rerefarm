export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { username, password } = req.body || {};
  const validUser = process.env.ADMIN_USERNAME || 'AdminGH';
  const validPass = process.env.ADMIN_PASSWORD || '123321';
  const adminSecret = process.env.ADMIN_SESSION_TOKEN || 'ecohydro-rerefarm-secret-2026';

  if (username === validUser && password === validPass) {
    return res.status(200).json({
      ok: true,
      role: 'admin',
      token: adminSecret
    });
  }

  return res.status(401).json({
    ok: false,
    error: 'Username atau password salah.'
  });
}
