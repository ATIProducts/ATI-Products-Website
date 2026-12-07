// admin/competitors.js
//
// The Competitors screen in /admin (admins only). No paid data: each
// competitor's home page gets the same checks as ours (SEO, AEO and GEO
// scores, structured data, FAQ, llms.txt, sitemap) plus Google's free
// PageSpeed test, then they're compared side by side. The checks run on the
// server (api/seo.js, "competitors"), one site at a time.
// admin.js calls window.ATICompetitors.render(mainElement).

(function () {
  'use strict';

  var S = { data: null, err: null, busy: false, progress: '', draft: null, msg: '', sort: { key: 'threat', dir: 'desc' } };
  var root = null;

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) {
      if (c == null || c === false) return;
      n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return n;
  }
  function api(method, body) {
    return fetch(method === 'GET' ? '/api/seo?view=competitors' : '/api/seo', {
      method: method, credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      if (r.status === 401) { location.href = '/admin/login.html'; throw new Error('Please log in again.'); }
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; });
    });
  }
  function ago(iso) {
    if (!iso) return '';
    var s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    var d = Math.round(s / 86400);
    return d === 1 ? 'yesterday' : d + ' days ago';
  }
  function host(u) { return String(u || '').replace(/^https?:\/\/(www\.)?/, ''); }
  function cls(v) { return v == null ? 'sd-na' : v >= 90 ? 'sd-good' : v >= 70 ? 'sd-ok' : 'sd-bad'; }
  function score(v) { return el('span', { class: cls(v) + ' cp-score' }, [v == null ? 'n/a' : String(v)]); }
  function yes(v) { return v == null ? el('span', { class: 'sd-na' }, ['n/a']) : el('span', { class: v ? 'sd-good' : 'sd-bad' }, [v ? 'Yes' : 'No']); }

  function sites() {
    var d = S.data;
    return [{ name: 'ATI Products (you)', url: d.site, ours: true }].concat(d.list.map(function (c) { return { name: c.name, url: c.url, source: c.source, seenFor: c.seenFor }; }));
  }

  function load() {
    S.err = null;
    api('GET').then(function (d) { S.data = d; S.draft = d.list.map(function (c) { return { name: c.name, url: c.url, type: c.type || '' }; }); draw(); })
      .catch(function (e) { S.err = e.message; draw(); });
  }

  function checkAll(only) {
    var list = only ? [only] : sites();
    S.busy = true; S.msg = '';
    var i = 0, failed = [];
    function next() {
      if (i >= list.length) {
        S.busy = false;
        S.progress = '';
        S.msg = failed.length ? 'Couldn’t check ' + failed.join(', ') + '.' : 'Checked ' + list.length + (list.length === 1 ? ' site.' : ' sites.');
        draw();
        return;
      }
      var s = list[i++];
      S.progress = 'Checking ' + s.name + ' (' + i + ' of ' + list.length + '). Each site takes up to a minute because of Google’s speed test.';
      draw();
      api('POST', { action: 'competitors-check', url: s.url }).then(function (r) {
        S.data.results[s.url] = r;
        if (r.error) failed.push(s.name + ' (' + r.error + ')');
      }).catch(function (e) { failed.push(s.name + ' (' + e.message + ')'); }).then(next);
    }
    next();
  }

  function saveList() {
    S.busy = true; S.msg = ''; draw();
    api('POST', { action: 'competitors-save', list: S.draft.filter(function (c) { return c.url.trim(); }) })
      .then(function (d) { S.data.list = d.list; S.data.results = d.results || {}; S.draft = d.list.map(function (c) { return { name: c.name, url: c.url, type: c.type || '' }; }); S.msg = 'Competitor list saved.'; })
      .catch(function (e) { S.msg = e.message; })
      .then(function () { S.busy = false; draw(); });
  }

  // ---------- the comparison table (same layout as the Scaffold Exchange admin) ----------

  var TYPES = ['Manufacturer', 'Supplier site', 'Rental company', 'Dealer', 'Marketplace', 'Directory', 'Competitor'];

  // Search numbers come from the weekly web search (seenFor on each
  // competitor, ourPos = where ati-products.com showed up in the same search).
  function searchStats(c, ourPos) {
    var seen = c.seenFor || [];
    var best = null, top3 = 0, beat = 0, pts = 0;
    seen.forEach(function (x) {
      var pos = Number(x.pos) || 99;
      if (best == null || pos < best) best = pos;
      if (pos <= 3) top3++;
      var ours = ourPos && ourPos[x.q];
      if (!ours || ours > pos) beat++;
      pts += pos <= 10 ? (11 - pos) / 10 : 0.1;
    });
    return { shows: seen.length, best: best, top3: top3, beat: beat, pts: pts };
  }
  function siteAvg(r) {
    if (!r || r.error || !r.scores) return null;
    var v = [r.scores.seo, r.scores.aeo, r.scores.geo].filter(function (x) { return x != null; });
    return v.length ? Math.round(v.reduce(function (a, b) { return a + b; }, 0) / v.length) : null;
  }
  // Threat 0 to 100: how often and how high they show up for your searches
  // (60%), searches they show up in above you or where you don't (25%), and
  // how strong their site checks are (15%). Relative to the strongest one.
  function rows() {
    var d = S.data;
    var ourPos = (d.discovery && d.discovery.ourPos) || {};
    var list = d.list.map(function (c) {
      var st = searchStats(c, ourPos);
      return { c: c, st: st, r: d.results[c.url], avg: siteAvg(d.results[c.url]) };
    });
    var maxPts = Math.max.apply(null, [0.0001].concat(list.map(function (x) { return x.st.pts; })));
    var maxBeat = Math.max.apply(null, [1].concat(list.map(function (x) { return x.st.beat; })));
    list.forEach(function (x) {
      x.threat = Math.round(100 * (0.6 * x.st.pts / maxPts + 0.25 * x.st.beat / maxBeat + 0.15 * (x.avg || 0) / 100));
    });
    var k = S.sort.key, dir = S.sort.dir;
    var val = {
      name: function (x) { return x.c.name.toLowerCase(); },
      type: function (x) { return (x.c.type || 'Competitor').toLowerCase(); },
      threat: function (x) { return x.threat; },
      shows: function (x) { return x.st.pts; },
      best: function (x) { return x.st.best == null ? 999 : -x.st.best; },
      top3: function (x) { return x.st.top3; },
      beat: function (x) { return x.st.beat; },
      score: function (x) { return x.avg == null ? -1 : x.avg; },
      speed: function (x) { return x.r && x.r.speed ? x.r.speed.perf : -1; },
      pages: function (x) { return x.r && x.r.facts && x.r.facts.sitemapPages != null ? x.r.facts.sitemapPages : -1; },
    }[k];
    list.sort(function (a, b) { var A = val(a), B = val(b); return (A < B ? -1 : A > B ? 1 : 0) * (dir === 'asc' ? 1 : -1); });
    return list;
  }

  function logo(url, name) {
    var hostName = host(url);
    var box = el('span', { class: 'cp-logo', 'aria-hidden': 'true' }, [String(name || hostName).trim().charAt(0).toUpperCase()]);
    var img = el('img', { src: 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(hostName) + '&sz=64', alt: '', width: '28', height: '28', loading: 'lazy' });
    img.addEventListener('load', function () { if (img.naturalWidth > 16) { box.textContent = ''; box.appendChild(img); } });
    return box;
  }
  function nameCell(name, url, extra) {
    return el('div', { class: 'cp-co' }, [logo(url, name), el('div', {}, [
      el('div', { class: 'cp-name' }, [name]),
      el('a', { class: 'cp-host', href: url, target: '_blank', rel: 'noopener' }, [host(url) + ' ↗']),
      extra || null,
    ])]);
  }
  function threatPill(v) {
    return el('span', { class: 'cp-threat ' + (v >= 75 ? 'hi' : v >= 45 ? 'mid' : 'lo') }, [String(v)]);
  }
  function bar(v, max, label) {
    var pct = max ? Math.max(4, Math.round(100 * v / max)) : 0;
    return el('div', { class: 'cp-barcell' }, [
      el('span', { class: 'cp-bar' }, [el('i', { style: 'width:' + (v ? pct : 0) + '%' }, [])]),
      el('span', { class: 'cp-barnum' }, [label]),
    ]);
  }
  function numOrDash(v, fmt) { return v == null ? el('span', { class: 'sd-na' }, ['n/a']) : fmt ? fmt(v) : String(v); }
  function chip(v) { return el('span', { class: 'cp-chip ' + (v >= 90 ? 'good' : v >= 70 ? 'fair' : 'weak') }, [String(v)]); }

  function compareTable() {
    var d = S.data;
    var K = (d.discovery && d.discovery.keywords && d.discovery.keywords.length) || 0;
    var list = rows();
    var cols = [
      ['name', 'Competitor', ''], ['type', 'Type', ''], ['threat', 'Threat', 'num'], ['shows', 'Shows up for', ''],
      ['best', 'Best spot', 'num'], ['top3', 'In top 3', 'num'], ['beat', 'Beat us on', 'num'],
      ['score', 'Site score', 'num'], ['speed', 'Mobile speed', 'num'], ['pages', 'Pages for Google', 'num'],
    ];
    var groups = el('tr', { class: 'cp-groups' }, [
      el('th', { colspan: '3' }, []),
      el('th', { colspan: '4', class: 'cp-g' }, [el('span', {}, ['In your searches'])]),
      el('th', { colspan: '3', class: 'cp-g' }, [el('span', {}, ['Their website'])]),
    ]);
    var head = el('tr', {}, cols.map(function (c) {
      var on = S.sort.key === c[0];
      return el('th', { class: c[2], 'aria-sort': on ? (S.sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
        el('button', { type: 'button', class: 'cp-sort' + (on ? ' on' : ''), onClick: function () {
          if (on) S.sort.dir = S.sort.dir === 'asc' ? 'desc' : 'asc';
          else S.sort = { key: c[0], dir: c[0] === 'name' || c[0] === 'type' ? 'asc' : 'desc' };
          draw();
        } }, [c[1], el('span', { class: 'cp-arrow', 'aria-hidden': 'true' }, [on ? (S.sort.dir === 'asc' ? '↑' : '↓') : '⇅'])]),
      ]);
    }));

    // Your own row first, for reference.
    var ourPos = (d.discovery && d.discovery.ourPos) || {};
    var ourSeen = Object.keys(ourPos).filter(function (q) { return ourPos[q]; }).map(function (q) { return { q: q, pos: ourPos[q] }; });
    var ours = searchStats({ seenFor: ourSeen }, null);
    var ourR = d.results[d.site];
    var maxShows = Math.max.apply(null, [ours.pts].concat(list.map(function (x) { return x.st.pts; })));
    function siteCells(r, avg) {
      var f = (r && r.facts) || {};
      if (r && r.blocked) {
        var why = 'This site turns away automated checks, so these come from Google’s own speed test: its mobile speed and Google’s SEO score for the page.';
        return [
          el('td', { class: 'num', title: why }, [r.scores && r.scores.seo != null ? el('span', {}, [chip(r.scores.seo), el('sup', { class: 'cp-star' }, ['*'])]) : el('span', { class: 'cp-muted' }, ['Site blocks checks'])]),
          el('td', { class: 'num', title: why }, [r.speed ? chip(r.speed.perf) : el('span', { class: 'cp-muted' }, [''])]),
          el('td', { class: 'num', title: why }, [el('span', { class: 'cp-muted' }, ['Blocked'])]),
        ];
      }
      var checked = r && !r.error;
      return [
        el('td', { class: 'num' }, [checked ? numOrDash(avg, chip) : el('span', { class: 'cp-muted', title: r && r.error ? r.error : 'Checked automatically within a few days, or click Check all now.' }, [r && r.error ? (/\(403\)/.test(r.error) ? 'Site blocks checks' : 'Couldn’t load') : 'Not checked yet'])]),
        el('td', { class: 'num' }, [checked && r.speed ? chip(r.speed.perf) : el('span', { class: 'cp-muted' }, [checked ? 'n/a' : ''])]),
        el('td', { class: 'num' }, [checked ? numOrDash(f.sitemapPages, function (v) { return v.toLocaleString(); }) : el('span', { class: 'cp-muted' }, [''])]),
      ];
    }
    var body = [el('tr', { class: 'cp-ours' }, [
      el('td', {}, [nameCell('ATI Products (you)', d.site)]),
      el('td', {}, ['Your site']),
      el('td', { class: 'num' }, [el('span', { class: 'cp-threat you' }, ['You'])]),
      el('td', {}, [K ? bar(ours.pts, maxShows, ours.shows + ' of ' + K) : el('span', { class: 'sd-na' }, ['n/a'])]),
      el('td', { class: 'num' }, [ours.best ? '#' + ours.best : el('span', { class: 'cp-muted' }, ['None'])]),
      el('td', { class: 'num' }, [String(ours.top3)]),
      el('td', { class: 'num' }, [el('span', { class: 'cp-muted' }, [''])]),
    ].concat(siteCells(ourR, siteAvg(ourR))))];
    list.forEach(function (x) {
      var q = (x.c.seenFor || []).map(function (s) { return s.q; });
      body.push(el('tr', {}, [
        el('td', {}, [nameCell(x.c.name, x.c.url, x.c.source === 'manual' ? el('span', { class: 'cp-tag' }, ['Added by you']) : null)]),
        el('td', {}, [x.c.type || 'Competitor']),
        el('td', { class: 'num' }, [threatPill(x.threat)]),
        el('td', { title: q.length ? 'Shows up for: ' + q.join(', ') : 'Not in this week’s searches' }, [K ? bar(x.st.pts, maxShows, x.st.shows + ' of ' + K) : el('span', { class: 'sd-na' }, ['n/a'])]),
        el('td', { class: 'num' }, [x.st.best ? '#' + x.st.best : el('span', { class: 'sd-na' }, ['n/a'])]),
        el('td', { class: 'num' }, [String(x.st.top3)]),
        el('td', { class: 'num' }, [String(x.st.beat)]),
      ].concat(siteCells(x.r, x.avg))));
    });

    var disc = d.discovery;
    return el('section', { class: 'cp-card' }, [
      el('div', { class: 'cp-card-h' }, [
        el('div', {}, [
          el('h2', {}, ['Who you’re up against']),
          el('p', {}, ['The companies that show up most when people search for what you sell, ranked by how much of a threat they are. Click a column name to sort.']),
        ]),
        el('div', { class: 'cp-legend', 'aria-label': 'Score colors' }, [
          el('span', {}, [el('i', { class: 'good' }, []), '90+ strong']),
          el('span', {}, [el('i', { class: 'fair' }, []), '70 to 89 fair']),
          el('span', {}, [el('i', { class: 'weak' }, []), 'Under 70 weak']),
        ]),
      ]),
      el('div', { class: 'cp-scroll' }, [el('table', { class: 'cp-tbl' }, [el('thead', {}, [groups, head]), el('tbody', {}, body)])]),
      el('details', { class: 'cp-how' }, [
        el('summary', {}, ['How these numbers work']),
        el('ul', {}, [
          el('li', {}, [el('strong', {}, ['In your searches: ']), 'from a weekly web search of ' + (K || 'your') + ' searches for what you sell' + (disc && disc.at ? ' (last run ' + ago(disc.at) + ')' : '') + '. “Shows up for” is how many of those searches a company appears in; “Best spot” its highest place; “Beat us on” the searches where it shows up above you or you don’t show up at all.']),
          el('li', {}, [el('strong', {}, ['Threat (0 to 100): ']), 'mostly how often and how high a company shows up, plus a little for its site checks. The strongest one sets the scale.']),
          el('li', {}, [el('strong', {}, ['Their website: ']), '“Site score” is the average of the same SEO, AEO and GEO checks your pages get; “Mobile speed” is Google’s free speed test; “Pages for Google” is how many pages their sitemap lists. A few sites are checked every day.']),
          el('li', {}, [el('strong', {}, ['* ']), 'Some big sites turn away automated checks. For those, the site score is Google’s own SEO score from its speed test, and their sitemap can’t be read.']),
          el('li', {}, ['Exact Google traffic and rankings for other companies need a paid data service, so they aren’t shown.']),
        ]),
      ]),
    ]);
  }

  // Detail table: the facts behind the site scores.
  function detailTable() {
    var d = S.data;
    var all = [{ name: 'ATI Products (you)', url: d.site, ours: true }].concat(d.list);
    var trs = all.filter(function (s) { var r = d.results[s.url]; return r && !r.error && !r.blocked; }).map(function (s) {
      var r = d.results[s.url], f = r.facts || {}, types = f.schema || [];
      return el('tr', { class: s.ours ? 'cp-ours' : '' }, [
        el('td', {}, [s.name]),
        el('td', { class: 'num' }, [el('span', { class: cls(r.scores.seo) }, [String(r.scores.seo)])]),
        el('td', { class: 'num' }, [el('span', { class: cls(r.scores.aeo) }, [String(r.scores.aeo)])]),
        el('td', { class: 'num' }, [el('span', { class: cls(r.scores.geo) }, [String(r.scores.geo)])]),
        el('td', { class: 'num' }, [String(f.faq || 0)]),
        el('td', { title: types.join(', ') }, [types.length ? types.slice(0, 3).join(', ') + (types.length > 3 ? ' +' + (types.length - 3) : '') : el('span', { class: 'sd-bad' }, ['None'])]),
        el('td', {}, [yes(f.llms)]),
        el('td', {}, [yes(f.aiBots)]),
        el('td', { class: 'num' }, [String(f.words || 0)]),
        el('td', { class: 'num sd-na' }, [ago(r.at)]),
      ]);
    });
    if (!trs.length) return null;
    return el('details', { class: 'cp-details' }, [
      el('summary', {}, ['Site check details (SEO, AEO, GEO, FAQ, structured data, llms.txt)']),
      el('div', { class: 'cp-scroll' }, [el('table', { class: 'cp-tbl cp-tbl-sm' }, [
        el('thead', {}, [el('tr', {}, ['Site', 'SEO', 'AEO', 'GEO', 'FAQ questions', 'Structured data', 'llms.txt', 'AI crawlers allowed', 'Words on home page', 'Checked'].map(function (h, i) { return el('th', { class: [1, 2, 3, 4, 8, 9].indexOf(i) > -1 ? 'num' : '' }, [h]); }))]),
        el('tbody', {}, trs),
      ])]),
    ]);
  }

  // Checks our home page fails that a competitor passes, and the reverse.
  function gaps() {
    var d = S.data;
    var ours = d.results[d.site];
    var theirs = d.list.map(function (c) { return { name: c.name, r: d.results[c.url] }; }).filter(function (x) { return x.r && !x.r.error; });
    if (!ours || ours.error || !theirs.length) return null;
    var behind = [], ahead = [];
    ours.checks.forEach(function (c) {
      var pass = theirs.filter(function (t) { var x = (t.r.checks || []).filter(function (k) { return k.id === c.id; })[0]; return x && x.pass === true; });
      var fail = theirs.filter(function (t) { var x = (t.r.checks || []).filter(function (k) { return k.id === c.id; })[0]; return x && x.pass === false; });
      if (c.pass === false && pass.length) behind.push({ c: c, who: pass.map(function (t) { return t.name; }) });
      if (c.pass === true && fail.length) ahead.push({ c: c, who: fail.map(function (t) { return t.name; }) });
    });
    behind.sort(function (a, b) { return b.c.weight - a.c.weight; });
    ahead.sort(function (a, b) { return b.who.length - a.who.length || b.c.weight - a.c.weight; });
    return el('div', { class: 'sd-two cp-gaps' }, [
      el('div', { class: 'sd-card' }, [
        el('p', { class: 'sd-label' }, ['Where they’re ahead']),
        behind.length ? el('ul', { class: 'sd-alerts' }, behind.map(function (b) {
          return el('li', {}, [el('span', { class: 'sd-dot high' }, []), el('div', {}, [
            el('strong', {}, [b.c.label + ' (' + b.c.pillar + ')']), el('br', {}, []),
            el('span', { class: 'sd-note' }, [b.who.join(', ') + (b.who.length === 1 ? ' does this; ' : ' do this; ') + 'your home page doesn’t. ' + (b.c.fix || '')]),
          ])]);
        })) : el('p', { class: 'sd-note', style: 'margin-top:8px' }, ['Nothing. Your home page passes every check a competitor passes.']),
      ]),
      el('div', { class: 'sd-card' }, [
        el('p', { class: 'sd-label' }, ['Where you’re ahead']),
        ahead.length ? el('ul', { class: 'sd-alerts' }, ahead.slice(0, 12).map(function (a) {
          return el('li', {}, [el('span', { class: 'sd-dot', style: 'background:var(--sd-green)' }, []), el('div', {}, [
            el('strong', {}, [a.c.label]), el('br', {}, []),
            el('span', { class: 'sd-note' }, [a.who.length === theirs.length ? 'None of them do this.' : 'Missing on ' + a.who.join(', ') + '.']),
          ])]);
        })) : el('p', { class: 'sd-note', style: 'margin-top:8px' }, ['No clear lead yet.']),
      ]),
    ]);
  }

  function listCard() {
    var rows = S.draft.map(function (c, i) {
      var name = el('input', { class: 'sd-input', type: 'text', value: c.name, placeholder: 'Name', 'aria-label': 'Competitor name' });
      var url = el('input', { class: 'sd-input sd-grow', type: 'text', value: c.url, placeholder: 'competitor.com', 'aria-label': 'Competitor website' });
      var type = el('select', { class: 'sd-select', 'aria-label': 'Type of business' }, [el('option', { value: '' }, ['Type…'])].concat(TYPES.map(function (t) { return el('option', { value: t, selected: c.type === t ? true : null }, [t]); })));
      type.addEventListener('change', function () { c.type = type.value; });
      name.addEventListener('input', function () { c.name = name.value; });
      url.addEventListener('input', function () { c.url = url.value; });
      var orig = (S.data.list || []).filter(function (x) { return x.url === c.url; })[0];
      return el('div', { class: 'sd-filters cp-row' }, [name, url, type,
        el('span', { class: 'cp-src' }, [orig && orig.source === 'auto' ? 'Found automatically' : orig ? 'Added by you' : 'New']),
        el('button', { class: 'sd-btn sd-btn-sm', type: 'button', onClick: function () { S.draft.splice(i, 1); draw(); } }, ['Remove'])]);
    });
    return el('div', { class: 'sd-card' }, [
      el('div', { class: 'sd-card-h' }, [el('p', { class: 'sd-label' }, ['Your competitor list']), el('span', { class: 'sd-note' }, ['Up to 8 websites. Remove one and the weekly search won’t add it back.'])]),
      rows.length ? el('div', {}, rows) : el('p', { class: 'sd-note', style: 'margin-bottom:12px' }, ['No competitors yet. The weekly search adds them automatically, or add the websites you lose jobs to here.']),
      el('div', { class: 'sd-filters', style: 'margin:12px 0 0' }, [
        S.draft.length < 8 ? el('button', { class: 'sd-btn', type: 'button', onClick: function () { S.draft.push({ name: '', url: '', type: '' }); draw(); } }, ['+ Add a competitor']) : null,
        el('button', { class: 'sd-btn sd-btn-primary', type: 'button', onClick: saveList, disabled: S.busy || null }, ['Save list']),
      ]),
    ]);
  }

  function draw() {
    if (!root || !/^#competitors/.test(location.hash)) return;
    root.innerHTML = '';
    var d = S.data;
    var latest = d ? Object.keys(d.results).map(function (k) { return d.results[k].at; }).sort().pop() : null;
    var wrap = el('div', { class: 'sd cp' }, [
      el('div', { class: 'sd-head' }, [
        el('div', {}, [el('p', { class: 'sd-eyebrow' }, ['Competitors']), el('h1', { class: 'sd-title' }, ['How we compare'])]),
        el('div', { class: 'sd-updated' }, [
          latest ? 'Checked ' + ago(latest) : '',
          d ? el('button', { class: 'sd-btn sd-btn-sm', type: 'button', onClick: function () { checkAll(); }, disabled: S.busy || !d.list.length || null }, [S.busy ? 'Checking…' : '↻ Check all now']) : null,
        ]),
      ]),
    ]);
    root.appendChild(wrap);
    if (S.err) { wrap.appendChild(el('div', { class: 'sd-card' }, [el('p', { class: 'error-msg', style: 'margin:0' }, [S.err])])); return; }
    if (!d) { wrap.appendChild(el('div', { class: 'sd-empty' }, ['Loading…'])); return; }

    if (S.progress) wrap.appendChild(el('div', { class: 'sd-bulk', role: 'status' }, [S.progress]));
    if (S.msg) wrap.appendChild(el('div', { class: 'sd-bulk', role: 'status' }, [S.msg]));
    if (d.list.length) {
      wrap.appendChild(compareTable());
      var dt = detailTable();
      if (dt) wrap.appendChild(dt);
      var g = gaps();
      if (g) wrap.appendChild(g);
      else wrap.appendChild(el('p', { class: 'sd-note', style: 'margin:14px 0' }, ['Click “Check all now” to compare. It takes about a minute per site.']));
    }
    wrap.appendChild(listCard());
  }

  window.ATICompetitors = {
    render: function (container) {
      root = container;
      if (S.data) draw(); else draw();
      load();
    },
  };
})();
