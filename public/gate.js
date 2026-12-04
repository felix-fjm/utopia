/* UTOPIA access gate. Only SHA-256 hashes of the keys are stored here (never the keys).
 * Note: this is a client-side lock for a static site – it keeps casual visitors out, it is not real security. */
(function () {
  var KEYS = [
  { h: 'dc8384ef7c6227dbf5e59b8913e5ee58a1fff276429fd43115bc6774d0ac4efc', exp: null },
  { h: '4bff3acbd436ccdd7a29724c09d265e8ad334bb9b8e44d8a4339669ec2e09cbc', exp: '2026-12-11T16:00:00+01:00' },
  { h: 'c8753dff37788cfda7e295f91ad15de35cdd18c3f61c2abfa2690aec336af6cf', exp: '2026-12-11T16:00:00+01:00' },
  { h: '8c94d53222c897469d51274bc6a1f2b929fb1a416a16dece134c654549b11da1', exp: '2026-12-11T16:00:00+01:00' },
  { h: '91ba8cbe29176d93249e6c6d5f66bdffb16a80b89abdcf2f22b8710aa924f2cd', exp: '2026-12-11T16:00:00+01:00' },
  ];
  var STORE = 'utopia-key';
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname); // own machine / tests
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function check(key) {
    key = String(key || '').trim().toUpperCase();
    if (!key || !(window.crypto && crypto.subtle)) return Promise.resolve('bad');
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)).then(function (d) {
      var h = hex(d);
      for (var i = 0; i < KEYS.length; i++) if (KEYS[i].h === h) return KEYS[i].exp && Date.now() > Date.parse(KEYS[i].exp) ? 'expired' : 'ok';
      return 'bad';
    });
  }
  var resolveGate;
  window.__utopiaGate = new Promise(function (r) { resolveGate = r; });
  function open() { document.documentElement.classList.remove('gated'); var o = document.getElementById('ugate'); if (o) o.remove(); resolveGate(); }
  var css = document.createElement('style');
  css.textContent = 'html.gated body>*:not(#ugate){visibility:hidden!important}' +
    '#ugate{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:radial-gradient(120% 90% at 50% 0%,#1a1446 0%,#0b1030 55%,#05070c 100%);font:16px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;color:#e8ecff;padding:24px;box-sizing:border-box}' +
    '#ugate .b{width:100%;max-width:340px;text-align:center}#ugate img{width:96px;height:96px;border-radius:22px;box-shadow:0 10px 40px rgba(83,242,255,.25)}' +
    '#ugate h1{font-size:26px;letter-spacing:.18em;margin:18px 0 4px}#ugate p{opacity:.7;margin:0 0 20px;font-size:14px}' +
    '#ugate input{width:100%;box-sizing:border-box;padding:14px 16px;border-radius:14px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font:600 17px ui-monospace,Menlo,monospace;letter-spacing:.06em;text-align:center;text-transform:uppercase;outline:none}' +
    '#ugate input:focus{border-color:#53f2ff}#ugate button{margin-top:12px;width:100%;padding:14px;border:0;border-radius:14px;background:#53f2ff;color:#05070c;font-weight:700;font-size:16px}' +
    '#ugate .e{min-height:20px;margin-top:10px;color:#ff8a8a;font-size:14px}';
  document.head.appendChild(css);
  document.documentElement.classList.add('gated');
  function show(msg) {
    var icon = (document.querySelector('link[rel=apple-touch-icon]') || {}).href || '';
    var o = document.createElement('div');
    o.id = 'ugate';
    o.innerHTML = '<form class="b" autocomplete="off"><img alt="" src="' + icon + '"><h1>UTOPIA</h1><p>Zugang nur mit Access-Key</p>' +
      '<input name="k" placeholder="UTOPIA-XXXX-XXXX-XXXX" autocapitalize="characters" spellcheck="false"><button>Eintreten</button><div class="e"></div></form>';
    var mount = function () { document.body.appendChild(o); var f = o.querySelector('form'), e = o.querySelector('.e'); e.textContent = msg || '';
      f.onsubmit = function (ev) { ev.preventDefault(); var v = f.k.value; e.textContent = '…';
        check(v).then(function (r) { if (r === 'ok') { try { localStorage.setItem(STORE, v.trim().toUpperCase()); } catch (x) {} open(); }
          else e.textContent = r === 'expired' ? 'Dieser Key ist abgelaufen.' : 'Unbekannter Key.'; }); }; setTimeout(function () { f.k.focus(); }, 50); };
    if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
  }
  var url = new URL(location.href), fromUrl = url.searchParams.get('key'), saved = null;
  try { saved = localStorage.getItem(STORE); } catch (x) {}
  if (fromUrl) { url.searchParams.delete('key'); history.replaceState(null, '', url.toString()); }
  if (local && !fromUrl && !saved) { open(); return; }
  check(fromUrl || saved).then(function (r) {
    if (r === 'ok') { try { localStorage.setItem(STORE, String(fromUrl || saved).trim().toUpperCase()); } catch (x) {} open(); }
    else if (local && !fromUrl) open();
    else { try { if (r === 'expired') localStorage.removeItem(STORE); } catch (x) {} show(r === 'expired' ? 'Dein Key ist abgelaufen.' : ''); }
  });
})();
