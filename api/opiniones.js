const { cmd } = require('./_redis');
const crypto = require('crypto');

// Si el texto trae palabras ofensivas, queda en "pendientes" para que tú decidas; el resto se publica solo.
const OFENSIVAS = /(puto|puta|pendej|mierda|chinga|verga|cabron|culero|culera|idiota|estupid|imbecil|maricon|marica|joto|zorra|perra|hijo ?de|mamon|pinche|asco)/;
const normaliza = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const arr = (await cmd(['HGETALL', 'op:ok'])) || [];
      const list = [];
      for (let i = 1; i < arr.length; i += 2) { try { list.push(JSON.parse(arr[i])); } catch (e) {} }
      list.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
      return res.status(200).json({ ok: list.slice(0, 60) });
    }
    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      if (b.web) return res.status(200).json({ ok: true }); // trampa para robots
      const nombre = clean(b.nombre, 40), pedido = clean(b.pedido, 80), texto = clean(b.texto, 600);
      const estrellas = parseInt(b.estrellas, 10);
      if (nombre.length < 2 || texto.length < 15 || !(estrellas >= 1 && estrellas <= 5))
        return res.status(400).json({ error: 'Escribe tu nombre, elige las estrellas y cuéntanos tu experiencia (mínimo 15 caracteres).' });
      if (/https?:\/\/|www\./i.test(nombre + ' ' + pedido + ' ' + texto))
        return res.status(400).json({ error: 'Por favor no incluyas enlaces en tu opinión.' });
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
      const key = 'rl:' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
      const n = await cmd(['INCR', key]);
      if (n === 1) await cmd(['EXPIRE', key, 3600]);
      if (n > 3) return res.status(429).json({ error: 'Has enviado varias opiniones seguidas. Inténtalo de nuevo más tarde.' });
      const id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
      const op = { id, nombre, pedido, texto, estrellas, fecha: new Date().toISOString() };
      const dudosa = OFENSIVAS.test(normaliza(nombre + ' ' + pedido + ' ' + texto)) || /(.)\1{7,}/.test(texto);
      await cmd(['HSET', dudosa ? 'op:pend' : 'op:ok', id, JSON.stringify(op)]);
      return res.status(200).json({ ok: true, publicada: !dudosa });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Método no permitido' });
  } catch (e) {
    const nc = e.message === 'DB_NOT_CONFIGURED';
    return res.status(nc ? 503 : 500).json({ error: nc ? 'El sistema de opiniones aún no está configurado.' : 'Error del servidor. Inténtalo más tarde.' });
  }
};
