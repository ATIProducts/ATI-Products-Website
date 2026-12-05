// admin/visitors.js
//
// The Visitors screen in /admin (admins only): every visit to the site from
// the site's own visitor log (/track.js -> /api/visitors), with where it came
// from, what the visitor did, and roughly where they are. Plain JS, charts
// drawn as SVG, styles from seo.css ("sd-" classes) plus a few "vz-" ones.
// admin.js calls window.ATIVisitors.render(mainElement).

(function () {
  'use strict';

  var CHANNEL_COLORS = {
    'Organic Search': ['#e6f4ec', '#00703a'], 'Direct': ['#eef0f3', '#3d4450'], 'AI Assistants': ['#e8eefc', '#1d4ed8'],
    'Organic Social': ['#f1eafd', '#6d28d9'], 'Paid Search': ['#fdeee4', '#c2410c'], 'Paid Social': ['#fdeee4', '#c2410c'],
    'Referral': ['#fdf6e3', '#a16207'], 'Email': ['#e7f6f8', '#0e7490'], 'Other': ['#eef0f3', '#3d4450'],
  };
  var EVENT_LABELS = { generate_lead: 'Quote form sent', calculator_quote: 'Used a calculator', phone_click: 'Tapped to call', file_download: 'Downloaded a PDF', form_start: 'Started a form' };
  var S = { days: 30, rows: null, err: null, setup: false, q: '', channel: '', device: '', leads: false, engaged: false, repeat: false, intl: false, sort: 'started', dir: -1, shown: 100, open: {} };
  var root = null;

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) {
      if (c == null || c === false) return;
      n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return n;
  }
  function svg(tag, attrs, kids) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function fmtNum(n) { return Number(n || 0).toLocaleString(); }
  function pct(a, b) { return b ? (Math.round((a / b) * 1000) / 10) + '%' : '0%'; }
  function dur(s) {
    s = Math.round(s || 0);
    if (s < 60) return s + ' s';
    var m = Math.floor(s / 60), r = s % 60;
    if (m < 60) return m + ' min' + (r ? ' ' + r + ' s' : '');
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  }
  function when(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  function dayKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // ---------- scoring and filters ----------

  function evCount(r, k) { return (r.events && r.events[k]) || 0; }
  function engaged(r) { return (r.active_seconds || 0) >= 10 || (r.pages || 0) >= 2 || Object.keys(r.events || {}).some(function (k) { return k !== 'form_start'; }); }
  function bounced(r) { return (r.pages || 0) <= 1 && (r.active_seconds || 0) < 10 && !Object.keys(r.events || {}).length; }
  function score(r) {
    var s = Math.min(30, (r.pages || 0) * 3) + Math.min(30, Math.floor((r.active_seconds || 0) / 10));
    if ((r.visit_number || 1) > 1) s += 10;
    if (evCount(r, 'calculator_quote')) s += 15;
    if (evCount(r, 'file_download')) s += 10;
    if (evCount(r, 'form_start')) s += 5;
    if (evCount(r, 'phone_click')) s += 25;
    if (r.lead) s += 50;
    return Math.min(100, s);
  }
  function location_(r) {
    var parts = [r.city, r.country === 'US' ? r.region : (r.region ? r.region + ', ' + r.country : r.country)].filter(Boolean);
    return parts.join(', ') || 'Unknown';
  }

  function filtered() {
    var q = S.q.trim().toLowerCase();
    return (S.rows || []).filter(function (r) {
      if (!S.intl && r.country && r.country !== 'US') return false;
      if (S.channel && r.channel !== S.channel) return false;
      if (S.device && r.device !== S.device) return false;
      if (S.leads && !r.lead) return false;
      if (S.engaged && !engaged(r)) return false;
      if (S.repeat && (r.visit_number || 1) < 2) return false;
      if (q) {
        var hay = [r.landing_page, r.exit_page, (r.page_list || []).join(' '), r.campaign, r.keyword, r.source, r.city, r.region, r.ip, r.channel, r.referrer].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  // ---------- drawing ----------

  function chip(channel) {
    var c = CHANNEL_COLORS[channel] || CHANNEL_COLORS.Other;
    return el('span', { class: 'vz-chip', style: 'background:' + c[0] + ';color:' + c[1] + ';' }, [channel || 'Direct']);
  }

  function toggle(label, key) {
    var id = 'vz-' + key;
    var input = el('input', { type: 'checkbox', id: id, role: 'switch', checked: S[key] ? true : null, onchange: function (e) { S[key] = e.target.checked; S.shown = 100; draw(); } });
    return el('label', { class: 'vz-toggle', for: id }, [input, el('span', { class: 'vz-track', 'aria-hidden': 'true' }), label]);
  }

  function select(label, key, options) {
    var s = el('select', { class: 'sd-select', 'aria-label': label, onchange: function (e) { S[key] = e.target.value; S.shown = 100; draw(); } },
      options.map(function (o) { return el('option', { value: o[0], selected: S[key] === o[0] ? true : null }, [o[1]]); }));
    return s;
  }

  function kpi(label, value, sub) {
    return el('div', { class: 'sd-kpi' }, [el('div', { class: 'sd-kpi-l' }, [label]), el('div', { class: 'sd-kpi-n' }, [value]), sub ? el('div', { class: 'sd-kpi-s' }, [sub]) : null]);
  }

  function dayChart(rows) {
    var days = [], map = {};
    var start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - (S.days - 1));
    for (var i = 0; i < S.days; i++) {
      var d = new Date(start); d.setDate(start.getDate() + i);
      var k = dayKey(d); map[k] = { d: d, s: 0, e: 0 }; days.push(map[k]);
    }
    rows.forEach(function (r) { var k = dayKey(new Date(r.started_at)); if (map[k]) { map[k].s++; if (engaged(r)) map[k].e++; } });
    var W = 720, H = 240, L = 36, B = 26, T = 10, max = Math.max(4, Math.max.apply(null, days.map(function (x) { return x.s; })));
    var step = Math.pow(10, Math.floor(Math.log10(max))); var top = Math.ceil(max / step) * step;
    var g = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'vz-chart', role: 'img', 'aria-label': 'Sessions and engaged sessions per day' });
    for (var t = 0; t <= 4; t++) {
      var v = Math.round(top * t / 4), y = H - B - (H - B - T) * t / 4;
      g.appendChild(svg('line', { x1: L, x2: W, y1: y, y2: y, stroke: '#e8ebef', 'stroke-dasharray': t ? '3 3' : '' }));
      g.appendChild(svg('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#5e6876' }, [String(v)]));
    }
    var slot = (W - L) / days.length, bw = Math.max(2, Math.min(14, slot / 2 - 2));
    var every = Math.ceil(days.length / 10);
    days.forEach(function (x, i) {
      var cx = L + slot * i + slot / 2;
      [[x.s, '#00703a', -bw / 2 - 1, 'sessions'], [x.e, '#1d4ed8', bw / 2 + 1, 'engaged']].forEach(function (b) {
        if (!b[0]) return;
        var h = (H - B - T) * b[0] / top;
        var rect = svg('rect', { x: cx + b[2] - bw / 2, y: H - B - h, width: bw, height: h, rx: Math.min(3, bw / 2), fill: b[1] });
        rect.appendChild(svg('title', {}, [x.d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ': ' + b[0] + ' ' + b[3]]));
        g.appendChild(rect);
      });
      if (i % every === 0 || i === days.length - 1) {
        g.appendChild(svg('text', { x: cx, y: H - 8, 'text-anchor': 'middle', 'font-size': 11, fill: '#5e6876' }, [x.d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })]));
      }
    });
    return el('div', {}, [g, el('div', { class: 'vz-legend' }, [
      el('span', {}, [el('i', { style: 'background:#00703a' }), 'Sessions']), el('span', {}, [el('i', { style: 'background:#1d4ed8' }), 'Engaged']),
    ])]);
  }

  function groupTable(rows, keyFn, labelHead, labelFn) {
    var g = {};
    rows.forEach(function (r) {
      var k = keyFn(r) || '(none)';
      var x = g[k] || (g[k] = { k: k, s: 0, v: {}, e: 0, l: 0 });
      x.s++; x.v[r.visitor_id] = 1; if (engaged(r)) x.e++; if (r.lead) x.l++;
    });
    var list = Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 12);
    if (!list.length) return el('div', { class: 'sd-empty' }, ['No visits yet.']);
    return el('div', { class: 'sd-table-wrap' }, [el('table', { class: 'sd-table' }, [
      el('thead', {}, [el('tr', {}, [el('th', {}, [labelHead]), el('th', { class: 'num' }, ['Sessions']), el('th', { class: 'num' }, ['Visitors']), el('th', { class: 'num' }, ['Engaged']), el('th', { class: 'num' }, ['Leads'])])]),
      el('tbody', {}, list.map(function (x) {
        return el('tr', {}, [el('td', {}, [labelFn(x.k)]), el('td', { class: 'num' }, [fmtNum(x.s)]), el('td', { class: 'num' }, [fmtNum(Object.keys(x.v).length)]), el('td', { class: 'num' }, [pct(x.e, x.s)]), el('td', { class: 'num' }, [fmtNum(x.l)])]);
      })),
    ])]);
  }

  var COLS = [
    ['started', 'Started', function (r) { return r.started_at; }],
    ['channel', 'Channel', function (r) { return r.channel || ''; }],
    ['source', 'Source', function (r) { return r.source || ''; }],
    ['campaign', 'Campaign / keyword', function (r) { return (r.campaign || '') + (r.keyword || ''); }],
    ['landing', 'Landing page', function (r) { return r.landing_page || ''; }],
    ['pages', 'Pages', function (r) { return r.pages || 0; }, 1],
    ['active', 'Active', function (r) { return r.active_seconds || 0; }, 1],
    ['visit', 'Visit', function (r) { return r.visit_number || 1; }],
    ['device', 'Device', function (r) { return r.device || ''; }],
    ['location', 'Location', function (r) { return location_(r); }],
    ['ip', 'IP', function (r) { return r.ip || ''; }],
    ['lead', 'Lead', function (r) { return r.lead ? 1 : 0; }],
    ['score', 'Score', score, 1],
  ];

  function sessionsTable(rows) {
    var col = COLS.filter(function (c) { return c[0] === S.sort; })[0] || COLS[0];
    var sorted = rows.slice().sort(function (a, b) {
      var x = col[2](a), y = col[2](b);
      return (x > y ? 1 : x < y ? -1 : 0) * S.dir;
    });
    var body = el('tbody', {});
    sorted.slice(0, S.shown).forEach(function (r) {
      var sc = score(r);
      var isOpen = !!S.open[r.session_id];
      var tr = el('tr', { class: 'sd-click' + (isOpen ? ' sd-open' : ''), tabindex: '0', 'aria-expanded': isOpen ? 'true' : 'false',
        onclick: function () { S.open[r.session_id] = !isOpen; draw(); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.open[r.session_id] = !isOpen; draw(); } } }, [
        el('td', { class: 'vz-nowrap' }, [when(r.started_at)]),
        el('td', {}, [chip(r.channel)]),
        el('td', {}, [r.source || '(direct)']),
        el('td', {}, [r.campaign || r.keyword ? [r.campaign, r.keyword].filter(Boolean).join(' / ') : '—']),
        el('td', { class: 'sd-path vz-path', title: r.landing_page || '' }, [r.landing_page || '/']),
        el('td', { class: 'num' }, [fmtNum(r.pages)]),
        el('td', { class: 'num' }, [dur(r.active_seconds)]),
        el('td', { class: 'vz-muted' }, [(r.visit_number || 1) > 1 ? 'Visit ' + r.visit_number : 'First']),
        el('td', {}, [r.device || '']),
        el('td', { class: 'vz-nowrap' }, [location_(r)]),
        el('td', { class: 'sd-path' }, [r.ip || '—']),
        el('td', {}, [r.lead ? el('span', { class: 'vz-chip', style: 'background:#e6f4ec;color:#00703a;' }, ['Lead']) : '—']),
        el('td', { class: 'num' }, [el('span', { class: 'vz-score' + (sc >= 50 ? ' hot' : sc >= 25 ? ' warm' : sc ? '' : ' zero') }, [String(sc)])]),
      ]);
      body.appendChild(tr);
      if (isOpen) {
        var evs = Object.keys(r.events || {}).map(function (k) { return (EVENT_LABELS[k] || k) + (r.events[k] > 1 ? ' (' + r.events[k] + ')' : ''); });
        body.appendChild(el('tr', { class: 'sd-open' }, [el('td', { colspan: String(COLS.length) }, [el('div', { class: 'vz-detail' }, [
          el('div', {}, [el('b', {}, ['Pages in order']), el('ol', {}, (r.page_list || []).map(function (p) { return el('li', { class: 'sd-path' }, [p]); }))]),
          el('div', {}, [
            el('p', {}, [el('b', {}, ['Did: ']), evs.length ? evs.join(', ') : 'Just browsed']),
            el('p', {}, [el('b', {}, ['Came from: ']), r.referrer || '(no referring site)']),
            el('p', {}, [el('b', {}, ['Left from: ']), r.exit_page || '—']),
            el('p', {}, [el('b', {}, ['Browser: ']), [r.browser, r.os].filter(Boolean).join(' on ') || '—']),
            el('p', {}, [el('b', {}, ['Last active: ']), when(r.last_seen)]),
          ]),
        ])])]));
      }
    });
    var head = el('tr', {}, COLS.map(function (c) {
      var active = S.sort === c[0];
      return el('th', { class: c[3] ? 'num' : '', 'aria-sort': active ? (S.dir > 0 ? 'ascending' : 'descending') : 'none' }, [
        el('button', { class: 'vz-sort', type: 'button', onclick: function () {
          if (S.sort === c[0]) S.dir = -S.dir; else { S.sort = c[0]; S.dir = c[0] === 'started' || c[3] || c[0] === 'lead' ? -1 : 1; }
          draw();
        } }, [c[1], el('span', { 'aria-hidden': 'true' }, [active ? (S.dir > 0 ? ' ↑' : ' ↓') : ' ↕'])]),
      ]);
    }));
    var wrap = el('div', {}, [el('div', { class: 'sd-table-wrap' }, [el('table', { class: 'sd-table vz-sessions' }, [el('thead', {}, [head]), body])])]);
    if (sorted.length > S.shown) {
      wrap.appendChild(el('div', { style: 'text-align:center;margin-top:12px;' }, [el('button', { class: 'btn btn-secondary', type: 'button', onclick: function () { S.shown += 200; draw(); } }, ['Show more (' + fmtNum(sorted.length - S.shown) + ' left)'])]));
    }
    return wrap;
  }

  function setupCard() {
    return el('div', { class: 'sd-card' }, [
      el('h2', { class: 'card-title' }, ['Switch on the visitor log']),
      el('p', { class: 'sd-note' }, ['The site already sends each visit here, but they are only saved once this one setting is in place. It takes about two minutes:']),
      el('ol', { class: 'vz-steps' }, [
        el('li', {}, ['Make up a long random password (for example from a password manager). You will paste the same one in two places.']),
        el('li', {}, ['In Supabase, open the Marketing Hub project, go to Edge Functions, then Secrets, and add a secret named ATI_VISITORS_KEY with that password.']),
        el('li', {}, ['In Vercel, open the ati-products project, go to Settings, then Environment Variables, and add ATI_VISITORS_KEY with the same password (all environments).']),
        el('li', {}, ['In Vercel, redeploy the latest deployment so the setting takes effect. Visits start showing here right away.']),
      ]),
    ]);
  }

  function draw() {
    if (!root) return;
    root.innerHTML = '';
    var wrapper = el('div', { class: 'sd vz' });
    root.appendChild(wrapper);
    wrapper.appendChild(el('div', { class: 'sd-head' }, [
      el('div', {}, [el('p', { class: 'sd-eyebrow' }, ['Visitors']), el('h1', { class: 'sd-title' }, ['Who’s visiting the site'])]),
      el('select', { class: 'sd-select', 'aria-label': 'Date range', onchange: function (e) { S.days = parseInt(e.target.value, 10); S.shown = 100; load(); } },
        [['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months']].map(function (o) {
          return el('option', { value: o[0], selected: String(S.days) === o[0] ? true : null }, [o[1]]);
        })),
    ]));

    if (S.err) {
      wrapper.appendChild(S.setup ? setupCard() : el('div', { class: 'sd-card' }, [el('p', { class: 'error-msg', style: 'margin:0;' }, [S.err])]));
      return;
    }
    if (!S.rows) { wrapper.appendChild(el('div', { class: 'sd-empty' }, ['Loading visitors…'])); return; }

    var channels = {}, devices = {};
    S.rows.forEach(function (r) { channels[r.channel || 'Direct'] = 1; devices[r.device || 'Desktop'] = 1; });
    var search = el('input', { class: 'sd-input sd-grow', type: 'search', placeholder: 'Page, campaign, keyword, city, IP…', 'aria-label': 'Search visits', value: S.q });
    search.addEventListener('input', function (e) {
      S.q = e.target.value; S.shown = 100;
      clearTimeout(search._t); search._t = setTimeout(function () { var pos = S.q.length; draw(); var s2 = root.querySelector('input[type=search]'); if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); } }, 250);
    });
    wrapper.appendChild(el('div', { class: 'sd-card vz-filters' }, [
      el('div', { class: 'sd-filters' }, [
        search,
        select('Channel', 'channel', [['', 'All channels']].concat(Object.keys(channels).sort().map(function (c) { return [c, c]; }))),
        select('Device', 'device', [['', 'All devices']].concat(Object.keys(devices).sort().map(function (c) { return [c, c]; }))),
      ]),
      el('div', { class: 'sd-filters', style: 'margin:0;' }, [toggle('Leads only', 'leads'), toggle('Engaged only', 'engaged'), toggle('Repeat visitors', 'repeat'), toggle('Include outside the US', 'intl')]),
    ]));

    var rows = filtered();
    var visitors = {}, firstTime = {};
    var views = 0, eng = 0, bounce = 0, act = 0, leads = 0;
    rows.forEach(function (r) {
      visitors[r.visitor_id] = 1;
      if ((r.visit_number || 1) === 1) firstTime[r.visitor_id] = 1;
      views += r.pages || 0; if (engaged(r)) eng++; if (bounced(r)) bounce++; act += r.active_seconds || 0; if (r.lead) leads++;
    });
    var nVis = Object.keys(visitors).length, nNew = Object.keys(firstTime).length;
    wrapper.appendChild(el('div', { class: 'sd-kpis vz-kpis' }, [
      kpi('Sessions', fmtNum(rows.length)),
      kpi('Visitors', fmtNum(nVis)),
      kpi('New', fmtNum(nNew), fmtNum(nVis - nNew) + ' returning'),
      kpi('Page views', fmtNum(views), rows.length ? (Math.round(views / rows.length * 10) / 10) + ' per session' : ''),
      kpi('Engaged', pct(eng, rows.length), fmtNum(eng) + ' sessions'),
      kpi('Bounce', pct(bounce, rows.length)),
      kpi('Avg. time', dur(rows.length ? act / rows.length : 0)),
      kpi('Leads', fmtNum(leads), pct(leads, rows.length) + ' of sessions'),
    ]));

    wrapper.appendChild(el('div', { class: 'sd-two' }, [
      el('div', { class: 'sd-card' }, [el('div', { class: 'sd-card-h' }, [el('h2', { class: 'card-title', style: 'margin:0;' }, ['Sessions per day'])]), dayChart(rows)]),
      el('div', { class: 'sd-card' }, [el('div', { class: 'sd-card-h' }, [el('h2', { class: 'card-title', style: 'margin:0;' }, ['Channels'])]), groupTable(rows, function (r) { return r.channel || 'Direct'; }, 'Channel', chip)]),
    ]));
    wrapper.appendChild(el('div', { class: 'sd-section-h' }, ['Top landing pages']));
    wrapper.appendChild(groupTable(rows, function (r) { return r.landing_page; }, 'Landing page', function (k) { return el('span', { class: 'sd-path' }, [k]); }));
    wrapper.appendChild(el('div', { class: 'sd-section-h' }, ['Sessions (' + fmtNum(rows.length) + ')', el('span', {}, ['Click a row to see every page they viewed. Score adds up pages, time, repeat visits, calculator use, downloads, calls and quote forms.'])]));
    wrapper.appendChild(rows.length ? sessionsTable(rows) : el('div', { class: 'sd-table-wrap' }, [el('div', { class: 'sd-empty' }, [S.rows.length ? 'No visits match these filters.' : 'No visits recorded in this period yet. New visits show up within a few seconds.'])]));
    wrapper.appendChild(el('p', { class: 'sd-note', style: 'margin-top:14px;' }, ['Visits from this browser are not counted (opening the admin marks it as the team’s). Locations are approximate, based on the visitor’s internet connection. Bots and crawlers are left out.']));
  }

  function load() {
    S.rows = null; S.err = null; S.setup = false; S.open = {};
    draw();
    fetch('/api/visitors?days=' + S.days, { credentials: 'same-origin' }).then(function (res) {
      if (res.status === 401) { window.location.href = '/admin/login.html'; return null; }
      return res.json().then(function (d) {
        if (!res.ok) { S.err = d.error || 'Couldn’t load visitors.'; S.setup = !!d.setup; return; }
        S.rows = d.sessions || [];
      });
    }).catch(function (e) { S.err = 'Couldn’t load visitors: ' + e.message; }).then(draw);
  }

  window.ATIVisitors = {
    render: function (container) { root = container; load(); },
  };
})();
