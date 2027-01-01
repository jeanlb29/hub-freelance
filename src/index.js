// Hub Freelance : serveur Cloudflare Worker.
// - sert le front (dossier public/)
// - API documents (remplace la base du prototype)
// - connexion Shine via Enable Banking + synchronisation quotidienne des virements
// - lecture des captures de factures (optionnelle, via l'API Anthropic)

const COLLECTIONS = new Set(['factures', 'declarations', 'reglages', 'agenda', 'agenda_noms', 'evenements']);
const json = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', ...h } });
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = s => b64u(enc.encode(s));

// ---------- Session (cookie signé HMAC) ----------
async function hmac(secret, msg) {
  if (!secret) throw new Error('Secret SESSION_SECRET manquant dans Cloudflare (Settings → Variables and Secrets)');
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
async function makeCookie(env) {
  const exp = Date.now() + 90 * 864e5;
  const v = `${exp}.${await hmac(env.SESSION_SECRET, String(exp))}`;
  return `hub=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${90 * 86400}`;
}
async function authed(req, env) {
  const c = (req.headers.get('cookie') || '').match(/(?:^|;\s*)hub=([^;]+)/);
  if (!c) return false;
  const [exp, sig] = c[1].split('.');
  return +exp > Date.now() && sig === await hmac(env.SESSION_SECRET, exp);
}

// ---------- Enable Banking ----------
function pemToDer(pem) {
  const b = atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  return Uint8Array.from(b, c => c.charCodeAt(0)).buffer;
}
async function ebJwt(env) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64uStr(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: env.EB_APP_ID }));
  const body = b64uStr(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 }));
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(env.EB_PRIVATE_KEY), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(sig)}`;
}
async function eb(env, path, opt = {}) {
  const r = await fetch(env.EB_API + path, {
    ...opt,
    headers: { authorization: `Bearer ${await ebJwt(env)}`, 'content-type': 'application/json', ...(opt.headers || {}) },
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`Enable Banking ${r.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : {};
}
const bankGet = async (env, k) => (await env.DB.prepare('SELECT v FROM bank WHERE k=?').bind(k).first())?.v ?? null;
const bankSet = (env, k, v) => env.DB.prepare('INSERT INTO bank(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, String(v)).run();

async function syncTransactions(env) {
  const accounts = JSON.parse((await bankGet(env, 'accounts')) || '[]');
  if (!accounts.length) return { synced: 0, reason: 'pas de compte connecté' };
  const last = (await bankGet(env, 'last_sync')) || new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const from = new Date(new Date(last) - 5 * 864e5).toISOString().slice(0, 10); // recouvrement de 5 jours
  let n = 0;
  for (const uid of accounts) {
    let ck = null;
    do {
      const q = new URLSearchParams({ date_from: from });
      if (ck) q.set('continuation_key', ck);
      const d = await eb(env, `/accounts/${encodeURIComponent(uid)}/transactions?${q}`);
      for (const t of d.transactions || []) {
        const id = t.entry_reference || t.transaction_id || `${uid}:${t.booking_date}:${t.transaction_amount?.amount}:${(t.remittance_information || []).join(' ')}`;
        const party = t.credit_debit_indicator === 'CRDT' ? t.debtor?.name : t.creditor?.name;
        const r = await env.DB.prepare(
          `INSERT OR IGNORE INTO transactions(id,account_uid,booking_date,amount,direction,label,counterparty,raw) VALUES(?,?,?,?,?,?,?,?)`
        ).bind(id, uid, t.booking_date || t.value_date || null, +t.transaction_amount?.amount || 0, t.credit_debit_indicator || 'CRDT',
          (t.remittance_information || []).join(' ') || null, party || null, JSON.stringify(t)).run();
        n += r.meta?.changes || 0;
      }
      ck = d.continuation_key || null;
    } while (ck);
  }
  await bankSet(env, 'last_sync', new Date().toISOString().slice(0, 10));
  return { synced: n };
}

// ---------- Routes ----------
async function api(req, env, url) {
  const p = url.pathname;
  if (p === '/api/login' && req.method === 'POST') {
    const { password } = await req.json().catch(() => ({}));
    if (!env.APP_PASSWORD || password !== env.APP_PASSWORD) return json({ error: 'Mot de passe incorrect' }, 401);
    return json({ ok: true }, 200, { 'set-cookie': await makeCookie(env) });
  }
  // Retour de la banque (le navigateur revient ici après l'accord dans Shine)
  if (p === '/api/bank/callback') {
    if (!(await authed(req, env))) return Response.redirect(url.origin + '/', 302);
    const code = url.searchParams.get('code');
    if (!code || url.searchParams.get('state') !== (await bankGet(env, 'state'))) return new Response('Connexion bancaire refusée ou expirée.', { status: 400 });
    const s = await eb(env, '/sessions', { method: 'POST', body: JSON.stringify({ code }) });
    await bankSet(env, 'session_id', s.session_id);
    await bankSet(env, 'accounts', JSON.stringify((s.accounts || []).map(a => a.uid)));
    await bankSet(env, 'valid_until', s.access?.valid_until || '');
    await syncTransactions(env);
    return Response.redirect(url.origin + '/#bank', 302);
  }
  if (!(await authed(req, env))) return json({ error: 'Connexion requise' }, 401);

  // Documents
  let m = p.match(/^\/api\/db\/([\w-]+)(?:\/([\w.-]+))?$/);
  if (m) {
    const [, col, id] = m;
    if (!COLLECTIONS.has(col)) return json({ error: 'collection inconnue' }, 404);
    if (req.method === 'GET' && !id) {
      const r = await env.DB.prepare('SELECT id,data FROM docs WHERE collection=?').bind(col).all();
      return json(r.results.map(x => ({ id: x.id, data: JSON.parse(x.data) })));
    }
    if (req.method === 'GET') {
      const r = await env.DB.prepare('SELECT data FROM docs WHERE collection=? AND id=?').bind(col, id).first();
      return r ? json({ id, data: JSON.parse(r.data) }) : json({ error: 'absent' }, 404);
    }
    if (req.method === 'PUT') {
      const body = await req.text();
      JSON.parse(body);
      await env.DB.prepare(`INSERT INTO docs(collection,id,data) VALUES(?,?,?) ON CONFLICT(collection,id) DO UPDATE SET data=excluded.data, updated_at=datetime('now')`).bind(col, id, body).run();
      return json({ ok: true });
    }
    if (req.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM docs WHERE collection=? AND id=?').bind(col, id).run();
      return json({ ok: true });
    }
  }

  // Banque
  if (p === '/api/bank/status') {
    return json({ connected: !!(await bankGet(env, 'session_id')), valid_until: await bankGet(env, 'valid_until'), last_sync: await bankGet(env, 'last_sync') });
  }
  if (p === '/api/bank/connect' && req.method === 'POST') {
    const state = crypto.randomUUID();
    await bankSet(env, 'state', state);
    const valid = new Date(Date.now() + 179 * 864e5).toISOString();
    const r = await eb(env, '/auth', {
      method: 'POST',
      body: JSON.stringify({ access: { valid_until: valid }, aspsp: { name: env.EB_BANK_NAME, country: env.EB_BANK_COUNTRY }, state, redirect_url: url.origin + '/api/bank/callback', psu_type: 'business' }),
    });
    return json({ url: r.url });
  }
  if (p === '/api/bank/sync' && req.method === 'POST') return json(await syncTransactions(env));
  if (p === '/api/transactions' && req.method === 'GET') {
    const r = await env.DB.prepare('SELECT id,booking_date,amount,direction,label,counterparty,facture_id,ignored FROM transactions ORDER BY booking_date DESC LIMIT 500').all();
    return json(r.results);
  }
  m = p.match(/^\/api\/transactions\/([^/]+)$/);
  if (m && req.method === 'PATCH') {
    const { facture_id = null, ignored = 0 } = await req.json();
    await env.DB.prepare('UPDATE transactions SET facture_id=?, ignored=? WHERE id=?').bind(facture_id, ignored ? 1 : 0, decodeURIComponent(m[1])).run();
    return json({ ok: true });
  }

  // Lecture d'une capture de facture (optionnelle)
  if (p === '/api/read-invoice' && req.method === 'POST') {
    if (!env.ANTHROPIC_API_KEY) return json({ error: 'lecture automatique non configurée' }, 501);
    const { image, media_type = 'image/png', prompt } = await req.json();
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5', max_tokens: 800,
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type, data: image } }, { type: 'text', text: prompt }] }],
      }),
    });
    const d = await r.json();
    const txt = (d.content || []).map(c => c.text || '').join('');
    const mm = txt.match(/\{[\s\S]*\}/);
    return mm ? json(JSON.parse(mm[0])) : json({ error: 'lecture impossible' }, 422);
  }
  return json({ error: 'introuvable' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); } catch (e) { return json({ error: String(e.message || e) }, 500); }
    }
    return env.ASSETS.fetch(req);
  },
  async scheduled(_ev, env, ctx) {
    ctx.waitUntil(syncTransactions(env).catch(e => console.log('sync', e.message)));
  },
};
