/* POST /api/lead — guarda el registro del juego en Perfit (lista «EFX Night Run»), sin doble confirmación.
   La clave va SOLO en la variable de entorno PERFIT_API_KEY de Vercel (nunca en el código ni en el navegador). */
const ACCOUNT = process.env.PERFIT_ACCOUNT || 'euforiax';
const LIST_ID = process.env.PERFIT_LIST_ID || '11';      // lista «EFX Night Run»
const FIELD_EDAD = Number(process.env.PERFIT_FIELD_EDAD || 16); // campo «Edad»

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function leerCuerpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const partes = [];
  for await (const p of req) partes.push(p);
  try { return JSON.parse(Buffer.concat(partes).toString('utf8') || '{}'); } catch (e) { return {}; }
}

module.exports = async function (req, res) {
  if (req.method === 'GET') return json(res, 200, { ok: true, listo: !!process.env.PERFIT_API_KEY });
  if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });

  const d = await leerCuerpo(req);
  const name = String(d.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const email = String(d.email || '').trim().toLowerCase().slice(0, 254);
  const age = parseInt(d.age, 10);
  if (name.split(' ').filter(Boolean).length < 2) return json(res, 400, { error: 'invalid_name' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(res, 400, { error: 'invalid_email' });
  if (!isFinite(age) || age < 1 || age > 120) return json(res, 400, { error: 'invalid_age' });
  if (age < 18) return json(res, 400, { error: 'underage' });
  if (d.consent !== true) return json(res, 400, { error: 'consent_required' });

  const key = process.env.PERFIT_API_KEY;
  if (!key) return json(res, 503, { error: 'not_configured' });

  const [firstName, ...resto] = name.split(' ');
  const cuerpo = { email, firstName, lastName: resto.join(' '), customFields: [{ id: FIELD_EDAD, value: String(age) }] };
  try {
    const r = await fetch(`https://api.myperfit.com/v2/${ACCOUNT}/lists/${LIST_ID}/contacts`, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(cuerpo)
    });
    if (!r.ok) {
      const txt = (await r.text()).slice(0, 300);
      console.error('Perfit', r.status, txt);
      return json(res, 502, { error: 'perfit_' + r.status });
    }
    return json(res, 200, { ok: true });
  } catch (e) {
    console.error('Perfit sin respuesta', e && e.message);
    return json(res, 502, { error: 'perfit_unreachable' });
  }
};
