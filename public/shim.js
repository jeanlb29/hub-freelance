// Remplace les services du prototype (claude.use('db'), claude.use('sample'))
// par l'API du serveur Hub Freelance. Le reste de la page ne change pas.
(function () {
  const listeners = new Map(); // chemin -> [callback]
  const api = async (path, opt) => {
    const r = await fetch('/api' + path, { credentials: 'same-origin', ...opt });
    if (r.status === 401) { showLogin(); throw new Error('login'); }
    if (!r.ok) { const e = (await r.json().catch(() => ({}))).error || r.status; warn('Le serveur a refusé la demande : ' + e); throw new Error(e); }
    return r.json();
  };
  const snapDoc = d => ({ id: d.id, exists: true, data: () => d.data });
  async function refresh(path) {
    const cbs = listeners.get(path) || [];
    if (!cbs.length) return;
    const parts = path.split('/');
    if (parts.length === 1) {
      const docs = await api('/db/' + path);
      const s = { docs: docs.map(snapDoc), metadata: { fromCache: false } };
      cbs.forEach(cb => cb(s));
    } else {
      const r = await fetch('/api/db/' + path, { credentials: 'same-origin' });
      const d = r.ok ? snapDoc(await r.json()) : { exists: false, data: () => ({}) };
      cbs.forEach(cb => cb(d));
    }
  }
  const refreshAll = () => [...listeners.keys()].forEach(p => refresh(p).catch(() => {}));
  const on = (path, cb) => { listeners.set(path, [...(listeners.get(path) || []), cb]); refresh(path).catch(() => {}); return () => {}; };
  const db = {
    collection: name => ({ onSnapshot: cb => on(name, cb) }),
    doc: path => ({
      set: async v => { await api('/db/' + path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(v) }); },
      delete: async () => { await api('/db/' + path, { method: 'DELETE' }); },
      onSnapshot: cb => on(path, cb),
    }),
  };
  setInterval(refreshAll, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAll(); });

  const sample = {
    json: async (prompt, { images = [] } = {}) => {
      const f = images[0];
      const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(f); });
      const r = await fetch('/api/read-invoice', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: b64, media_type: f.type || 'image/png', prompt }) });
      if (!r.ok) throw Object.assign(new Error('lecture'), { code: r.status === 429 ? 'rate_limited' : 'failed' });
      return r.json();
    },
  };
  window.claude = { use: async name => (name === 'db' ? db : name === 'sample' ? sample : null) };

  function warn(t) {
    let b = document.getElementById('srvwarn');
    if (!b) { b = document.createElement('div'); b.id = 'srvwarn'; b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:98;padding:10px 14px;border-radius:8px;background:#3a1d1d;color:#ffb4a8;font:14px Geist,system-ui'; document.body.appendChild(b); }
    b.textContent = t;
  }
  function showLogin() {
    if (document.getElementById('login')) return;
    const d = document.createElement('div');
    d.id = 'login';
    d.innerHTML = `<form style="position:fixed;inset:0;display:grid;place-content:center;gap:12px;background:#0d0e12;z-index:99;font:16px Geist,system-ui;color:#eceef3">
      <h1 style="margin:0;font-weight:600">Hub <b style="color:#4c8dff">Freelance</b></h1>
      <input type="password" id="pw" placeholder="Mot de passe" autocomplete="current-password" style="font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #262932;background:#1e2129;color:inherit;min-height:44px">
      <button style="font:inherit;min-height:44px;border-radius:8px;border:0;background:#4c8dff;color:#fff;font-weight:500">Entrer</button><span id="pwm" style="color:#ff8a7a;font-size:14px"></span></form>`;
    document.body.appendChild(d);
    d.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: d.querySelector('#pw').value }) });
      if (r.ok) location.reload(); else d.querySelector('#pwm').textContent = 'Mot de passe incorrect';
    };
  }
  fetch('/api/bank/status', { credentials: 'same-origin' }).then(async r => { if (r.status === 401) showLogin(); else if (!r.ok) warn('Le serveur a refusé la demande : ' + ((await r.json().catch(() => ({}))).error || r.status)); });
})();
