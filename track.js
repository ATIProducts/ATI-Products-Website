// track.js: ATI Products' own visitor log, shown in the admin under "Visitors".
// Records each visit (pages viewed, time actively on the page, where the
// visitor came from) without cookies. Visits from a browser that has opened
// the site admin are skipped, so the team's own visits don't count.
(function () {
  var w = window, d = document, n = navigator;
  if (!/(^|\.)ati-products\.com$/.test(location.hostname)) return;
  if (n.webdriver || /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor/i.test(n.userAgent)) return;
  var ls = {}, ss = {};
  try { ls = w.localStorage; ss = w.sessionStorage; if (ls.getItem('ati_internal') === '1') return; } catch (e) { ls = {}; ss = {}; }
  function get(s, k) { try { return s.getItem ? s.getItem(k) : null; } catch (e) { return null; } }
  function set(s, k, v) { try { if (s.setItem) s.setItem(k, v); } catch (e) {} }
  function id() { return (Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)).slice(0, 26); }

  var now = Date.now();
  var vid = get(ls, 'ati_vid');
  if (!vid) { vid = id(); set(ls, 'ati_vid', vid); }
  var last = +get(ls, 'ati_seen') || 0;
  var sid = get(ss, 'ati_sid');
  var fresh = !sid || now - last > 30 * 60 * 1000; // a new visit after 30 quiet minutes
  if (fresh) {
    sid = id();
    set(ss, 'ati_sid', sid);
    set(ss, 'ati_active', '0');
    set(ss, 'ati_st', String(now));
    set(ls, 'ati_vn', String((+get(ls, 'ati_vn') || 0) + 1));
  }
  set(ls, 'ati_seen', String(now));
  var vn = +get(ls, 'ati_vn') || 1;

  function send(data) {
    data.sid = sid; data.vid = vid; data.vn = vn; data.st = +get(ss, 'ati_st') || now;
    var body = JSON.stringify(data);
    try {
      if (n.sendBeacon && n.sendBeacon('/api/visitors', new Blob([body], { type: 'text/plain' }))) return;
    } catch (e) {}
    try { fetch('/api/visitors', { method: 'POST', body: body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }); } catch (e) {}
  }

  var active = +get(ss, 'ati_active') || 0;
  var pv = { t: 'pv', path: location.pathname, title: d.title.slice(0, 120), w: w.innerWidth, active: active };
  if (fresh) {
    var q = new URLSearchParams(location.search);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'gclid', 'msclkid', 'fbclid'].forEach(function (k) { if (q.get(k)) pv[k] = q.get(k).slice(0, 150); });
    var ref = d.referrer;
    if (ref && ref.indexOf(location.origin) !== 0) pv.ref = ref.slice(0, 400);
  }
  send(pv);

  // Active time: counts while the tab is visible and someone has moved,
  // scrolled, clicked or typed in the last 30 seconds. It's saved with the next page view, or when the visitor leaves the
  // site or switches away from the tab (not every few seconds).
  var lastInput = Date.now(), sent = active, internal = false;
  ['pointermove', 'pointerdown', 'scroll', 'keydown', 'touchstart'].forEach(function (e) {
    w.addEventListener(e, function () { lastInput = Date.now(); }, { passive: true });
  });
  setInterval(function () {
    if (d.visibilityState === 'visible' && Date.now() - lastInput < 30000) {
      active += 5;
      set(ss, 'ati_active', String(active));
      set(ls, 'ati_seen', String(Date.now()));
    }
  }, 5000);
  function beat() { if (active > sent) { sent = active; send({ t: 'hb', active: active }); } }
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    internal = !!(a && a.origin === location.origin && a.pathname !== location.pathname && !a.target && !/\.(pdf|jpe?g|png|webp|zip)$/i.test(a.pathname) && !e.ctrlKey && !e.metaKey && !e.shiftKey);
    if (internal) setTimeout(function () { internal = false; }, 4000);
  }, true);
  w.addEventListener('pagehide', function () { if (!internal) beat(); });
  d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'hidden' && !internal) beat(); });

  // Actions that matter: quote forms, calculators, phone calls, downloads.
  var keep = { generate_lead: 1, calculator_quote: 1, phone_click: 1, file_download: 1, form_start: 1 };
  w.atiFPEvent = function (name) { if (keep[name]) send({ t: 'ev', name: name }); };
  (w.__atiq || []).forEach(function (e) { w.atiFPEvent(e[0]); });
  w.__atiq = [];
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a');
    if (a && /\/downloads\/[^?#]+\.pdf/i.test(a.getAttribute('href') || '')) w.atiFPEvent('file_download');
  }, true);
  var started = false;
  d.addEventListener('focusin', function (e) {
    if (!started && e.target.closest && e.target.closest('form')) { started = true; w.atiFPEvent('form_start'); }
  });
})();
