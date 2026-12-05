const { cmd } = require('./_redis');
const crypto = require('crypto');

function passOk(p) {
  const a = Buffer.from(String(p || '')), b = Buffer.from(process.env.ADMIN_PASSWORD || '');
  return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}
const parse = arr => {
  const o = [];
  for (let i = 1; i < (arr || []).length; i += 2) { try { o.push(JSON.parse(arr[i])); } catch (e) {} }
  return o.sort((x, y) => String(y.fecha).localeCompare(String(x.fecha)));
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ error: 'Falta configurar ADMIN_PASSWORD en Vercel.' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
    const key = 'al:' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
    if (!passOk(b.password)) {
      const n = await cmd(['INCR', key]);
      if (n === 1) await cmd(['EXPIRE', key, 3600]);
      return res.status(n > 10 ? 429 : 401).json({ error: n > 10 ? 'Demasiados intentos. Espera una hora.' : 'Contraseña incorrecta.' });
    }
    const id = String(b.id || '').replace(/[^a-z0-9]/gi, '');
    if (b.accion === 'aprobar' && id) {
      const v = await cmd(['HGET', 'op:pend', id]);
      if (v) { await cmd(['HSET', 'op:ok', id, v]); await cmd(['HDEL', 'op:pend', id]); }
    } else if (b.accion === 'borrar' && id) {
      await cmd(['HDEL', 'op:pend', id]); await cmd(['HDEL', 'op:ok', id]);
    }
    const [p, o] = await Promise.all([cmd(['HGETALL', 'op:pend']), cmd(['HGETALL', 'op:ok'])]);
    return res.status(200).json({ pendientes: parse(p), publicadas: parse(o) });
  } catch (e) {
    return res.status(500).json({ error: 'Error del servidor.' });
  }
};
