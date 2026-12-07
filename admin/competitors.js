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

  var S = { data: null, err: null, busy: false, progress: '', draft: null, msg: '' };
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
    api('GET').then(function (d) { S.data = d; S.draft = d.list.map(function (c) { return { name: c.name, url: c.url }; }); draw(); })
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
      .then(function (d) { S.data.list = d.list; S.data.results = d.results || {}; S.draft = d.list.map(function (c) { return { name: c.name, url: c.url }; }); S.msg = 'Competitor list saved.'; })
      .catch(function (e) { S.msg = e.message; })
      .then(function () { S.busy = false; draw(); });
  }

  function compareTable() {
    var d = S.data;
    var head = ['Site', 'SEO', 'AEO', 'GEO', 'Mobile speed', 'FAQ questions', 'Structured data', 'llms.txt', 'AI crawlers allowed', 'Pages listed for Google', 'Words on home page', 'Checked'];
    var rows = sites().map(function (s) {
      var r = d.results[s.url];
      var nameCell = el('td', {}, [el('strong', {}, [s.name]), el('br', {}, []), el('a', { class: 'sd-path', href: s.url, target: '_blank', rel: 'noopener' }, [host(s.url) + ' ↗']), seenLine(s)]);
      if (!r) {
        return el('tr', { class: s.ours ? 'cp-ours' : '' }, [nameCell, el('td', { colspan: String(head.length - 1), class: 'sd-na' }, [
          'Not checked yet. ', el('button', { class: 'sd-link', type: 'button', onClick: function () { checkAll(s); }, disabled: S.busy || null }, ['Check now']),
        ])]);
      }
      if (r.error) {
        return el('tr', { class: s.ours ? 'cp-ours' : '' }, [nameCell, el('td', { colspan: String(head.length - 2), class: 'sd-bad' }, [r.error]), el('td', { class: 'num sd-na' }, [ago(r.at)])]);
      }
      var f = r.facts || {};
      var types = f.schema || [];
      return el('tr', { class: s.ours ? 'cp-ours' : '' }, [
        nameCell,
        el('td', { class: 'num' }, [score(r.scores.seo)]),
        el('td', { class: 'num' }, [score(r.scores.aeo)]),
        el('td', { class: 'num' }, [score(r.scores.geo)]),
        el('td', { class: 'num', title: r.speedError || '' }, [r.speed ? score(r.speed.perf) : el('span', { class: 'sd-na' }, [r.speedError ? 'not measured' : 'n/a'])]),
        el('td', { class: 'num' }, [String(f.faq || 0)]),
        el('td', { title: types.join(', ') }, [types.length ? types.slice(0, 3).join(', ') + (types.length > 3 ? ' +' + (types.length - 3) : '') : el('span', { class: 'sd-bad' }, ['None'])]),
        el('td', {}, [yes(f.llms)]),
        el('td', {}, [yes(f.aiBots)]),
        el('td', { class: 'num' }, [f.sitemapPages == null ? el('span', { class: 'sd-bad' }, ['No sitemap']) : String(f.sitemapPages)]),
        el('td', { class: 'num' }, [String(f.words || 0)]),
        el('td', { class: 'num sd-na' }, [ago(r.at)]),
      ]);
    });
    return el('div', { class: 'sd-table-wrap' }, [el('table', { class: 'sd-table cp-table' }, [
      el('thead', {}, [el('tr', {}, head.map(function (h, i) { return el('th', { class: i && i !== 6 && i !== 7 && i !== 8 ? 'num' : '' }, [h]); }))]),
      el('tbody', {}, rows),
    ])]);
  }

  // "Shows up for: ..." under a competitor the weekly search found.
  function seenLine(s) {
    var q = (s.seenFor || []).map(function (x) { return x.q; });
    if (!q.length) return s.source === 'manual' ? el('div', { class: 'cp-seen' }, ['Added by you']) : null;
    return el('div', { class: 'cp-seen', title: q.join(', ') }, ['Shows up for: ' + q.slice(0, 2).join(', ') + (q.length > 2 ? ' +' + (q.length - 2) + ' more' : '')]);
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
      name.addEventListener('input', function () { c.name = name.value; });
      url.addEventListener('input', function () { c.url = url.value; });
      var orig = (S.data.list || []).filter(function (x) { return x.url === c.url; })[0];
      return el('div', { class: 'sd-filters cp-row' }, [name, url,
        el('span', { class: 'cp-src' }, [orig && orig.source === 'auto' ? 'Found automatically' : orig ? 'Added by you' : 'New']),
        el('button', { class: 'sd-btn sd-btn-sm', type: 'button', onClick: function () { S.draft.splice(i, 1); draw(); } }, ['Remove'])]);
    });
    return el('div', { class: 'sd-card' }, [
      el('div', { class: 'sd-card-h' }, [el('p', { class: 'sd-label' }, ['Your competitor list']), el('span', { class: 'sd-note' }, ['Up to 8 websites. Remove one and the weekly search won’t add it back.'])]),
      rows.length ? el('div', {}, rows) : el('p', { class: 'sd-note', style: 'margin-bottom:12px' }, ['No competitors yet. The weekly search adds them automatically, or add the websites you lose jobs to here.']),
      el('div', { class: 'sd-filters', style: 'margin:12px 0 0' }, [
        S.draft.length < 8 ? el('button', { class: 'sd-btn', type: 'button', onClick: function () { S.draft.push({ name: '', url: '' }); draw(); } }, ['+ Add a competitor']) : null,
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

    var disc = d.discovery;
    wrap.appendChild(el('p', { class: 'sd-note cp-intro' }, [
      'This list fills itself: every week the web is searched for your main product searches' + (disc && disc.keywords ? ' (' + disc.keywords.slice(0, 4).join(', ') + (disc.keywords.length > 4 ? ' and ' + (disc.keywords.length - 4) + ' more' : '') + ')' : '') +
        ' and the companies that keep showing up are added' + (disc && disc.at ? '; last searched ' + ago(disc.at) : '') + '. ',
      'Each site’s home page gets the same checks as yours (SEO, AEO and GEO scores, Google’s mobile speed test, FAQ, structured data, llms.txt and the sitemap), a few sites every day. ',
      'Exact Google positions for competitors need a paid data service, so they aren’t shown; your own are in SEO · GEO · AEO.',
    ]));
    if (S.progress) wrap.appendChild(el('div', { class: 'sd-bulk', role: 'status' }, [S.progress]));
    if (S.msg) wrap.appendChild(el('div', { class: 'sd-bulk', role: 'status' }, [S.msg]));
    if (d.list.length) {
      wrap.appendChild(compareTable());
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
