// admin/listings.js
//
// The Get Listed screen in /admin (everyone logged in): sites to list ATI
// Products on, so more sites link to ati-products.com. Each site says what
// its form asks for, how to do it and whether our link is live. No paid
// data: the server opens each listing and looks for our link itself, and
// Domain Rating is typed in by hand. Saved by api/seo.js (lib/listings.js).
// admin.js calls window.ATIListings.render(mainElement).

(function () {
  'use strict';

  var S = { saved: {}, data: null, err: null, tab: 'todo', q: '', free: false, rate: 'any', sort: { key: 'priority', dir: 'asc' },
    open: {}, draft: {}, busy: {}, msg: '', kitOpen: false, kitDraft: null, addOpen: false, addDraft: {}, more: null, showAllWaiting: false };
  var root = null;

  var COST = { free: 'Free', 'free-extras': 'Free, extras offered', check: 'Check the form', paid: 'Costs money' };
  var COST_ORDER = { free: 0, 'free-extras': 1, check: 2, paid: 3 };
  var EFFORT = { easy: 'Easy', medium: 'Medium', hard: 'Call or approval' };
  var EFFORT_ORDER = { easy: 0, medium: 1, hard: 2 };
  var LINK = { followed: 'Followed', nofollow: 'Nofollow', seen: 'Seen by hand', listed: 'On the page', hand: 'Check by hand', missing: 'Link not found', gone: 'Page gone', blocked: 'Couldn\u2019t check' };
  var LINK_ORDER = { followed: 0, nofollow: 1, seen: 2, listed: 2, hand: 3, missing: 4, blocked: 5, gone: 6 };
  // Our rule (the team's, from the Dec 29 call): a link moves the Domain Rating
  // only when it's followed and the site is rated 50 or more.
  var STRONG = 50;
  var TABS = [['todo', 'To do'], ['sent', 'Sent in'], ['live', 'Live'], ['later', 'Later'], ['skipped', 'Skipped'], ['all', 'All']];
  var TYPES = ['Business directory', 'Industrial directory', 'Construction network', 'Map listing', 'Business registry', 'Social profile', 'Press', 'Association', 'Supplier', 'Our own site'];

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'value') n.value = v;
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
    return fetch(method === 'GET' ? '/api/seo?view=listings' : '/api/seo', {
      method: method, credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      if (r.status === 401) { location.href = '/admin/login.html'; throw new Error('Please log in again.'); }
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; });
    });
  }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function day(iso) { if (!iso) return ''; var d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso); return MON[d.getMonth()] + ' ' + d.getDate(); }
  function when(iso) {
    if (!iso) return '';
    var d = new Date(iso), h = d.getHours(), m = d.getMinutes();
    return day(iso) + ', ' + ((h % 12) || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' AM' : ' PM');
  }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function plusDays(n) { var d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  // ---------- data helpers ----------

  function sites() { return S.data.catalog.map(function (s, i) { s.n = i + 1; return s; }); }
  function st(id) { return S.data.state[id] || { status: 'todo' }; }
  // A site parked "for later" comes back to the to-do list on its date.
  function status(id) {
    var x = st(id);
    if (x.status === 'later' && x.laterUntil && x.laterUntil <= today()) return 'todo';
    return x.status || 'todo';
  }
  function kitValue(k) {
    var kit = S.data.kit || {};
    if (k === 'address') return kit.street ? kit.street + ', ' + kit.city + ', ' + kit.state + ' ' + kit.zip : '';
    return kit[k] || '';
  }
  function fieldLabel(k) { var f = S.data.fields.filter(function (x) { return x[0] === k; })[0]; return f ? f[1] : k; }
  // Sites that block the checker get an honest "check by hand" until someone looks.
  function checkOf(id) {
    var c = st(id).check || null, s = siteById(id);
    if (s && s.handCheck && st(id).listingUrl && (!c || c.result !== 'seen')) return { result: 'hand', detail: 'This site doesn\u2019t let automatic checks read its pages. Open the listing, look for our website link, then press \u201cI see our link\u201d.' };
    return c;
  }
  function linkLabel(id) {
    if (vis(siteById(id))) return status(id) === 'live' ? 'Done' : status(id) === 'sent' ? 'Waiting' : 'Not a link';
    var c = checkOf(id);
    if (c && LINK[c.result]) return LINK[c.result];
    return st(id).listingUrl ? 'Not checked yet' : 'No link yet';
  }
  function linkClass(id) {
    if (vis(siteById(id))) return status(id) === 'live' ? 'gl-good' : 'gl-na';
    var c = checkOf(id);
    if (!c) return 'gl-na';
    return c.result === 'followed' || c.result === 'seen' || c.result === 'listed' ? 'gl-good' : c.result === 'nofollow' ? 'gl-warn' : c.result === 'hand' ? 'gl-na' : 'gl-bad';
  }
  // Map listings and the D-U-N-S Number help people find and trust ATI, but
  // they aren't links that raise the Domain Rating: they stay out of the
  // rating counts, today's site and the Rating column.
  var VIS_TAG = 'Helps on Google and Maps, not the rating';
  function vis(s) { return s && s.purpose === 'visibility'; }
  function siteById(id) { return S.data.catalog.filter(function (x) { return x.id === id; })[0]; }
  function rating(id) { var r = st(id).rating; return r === '' || r == null ? null : Number(r); }
  function strong(id) { var r = rating(id); return r != null && r >= STRONG; }
  function counts() {
    var c = { todo: 0, sent: 0, live: 0, later: 0, skipped: 0, all: 0, followed: 0, nofollow: 0, liveOther: 0, count: 0, followedWeak: 0, unrated: 0, strongTodo: 0,
      r: { todo: 0, sent: 0, live: 0, later: 0, skipped: 0, all: 0 }, vis: [] };
    sites().forEach(function (s) {
      var k = status(s.id); c[k]++; c.all++;
      if (vis(s)) { c.vis.push(s); return; }
      c.r[k]++; c.r.all++;
      if (k !== 'skipped' && rating(s.id) == null) c.unrated++;
      if ((k === 'todo' || k === 'later') && strong(s.id)) c.strongTodo++;
      if (k === 'live') {
        var r = (checkOf(s.id) || {}).result;
        if (r === 'followed') { c.followed++; if (strong(s.id)) c.count++; else c.followedWeak++; }
        else if (r === 'nofollow') c.nofollow++; else c.liveOther++;
      }
    });
    return c;
  }
  // One site a day: the strongest 50+ site still to do (easiest first on a tie).
  function todaysPick() {
    var list = sites().filter(function (s) { return status(s.id) === 'todo' && !vis(s) && strong(s.id); })
      .sort(function (a, b) { return (rating(b.id) - rating(a.id)) || (EFFORT_ORDER[a.effort] - EFFORT_ORDER[b.effort]) || (a.n - b.n); });
    var t = new Date().toDateString(), doneToday = null;
    sites().forEach(function (s) {
      (st(s.id).history || []).forEach(function (h) {
        if (!doneToday && h.by !== 'Daily check' && h.changes && h.changes.status && h.changes.status[1] === 'sent' && new Date(h.at).toDateString() === t && strong(s.id)) doneToday = s;
      });
    });
    return { next: list[0] || null, done: doneToday };
  }

  // ---------- saving ----------

  function flash(m) { S.msg = m; draw(); setTimeout(function () { if (S.msg === m) { S.msg = ''; draw(); } }, 4000); }
  function save(id, patch, done) {
    S.busy[id] = true; draw();
    return api('POST', { action: 'listings-update', id: id, patch: patch }).then(function (j) {
      S.data.state[id] = j.site; delete S.busy[id];
      if (done) done();
      draw();
    }).catch(function (e) { delete S.busy[id]; flash(e.message); });
  }
  function setStatus(id, next, extra) {
    var patch = Object.assign({ status: next }, extra || {});
    var d = S.draft[id];
    if (d) Object.keys(d).forEach(function (k) { if (!(k in patch)) patch[k] = d[k]; });
    save(id, patch, function () {
      delete S.draft[id];
      var site = siteById(id);
      if (next === 'live' && st(id).listingUrl && site && !site.handCheck && !vis(site)) checkNow([id]);
    });
  }
  function checkNow(ids) {
    S.busy.check = true; draw();
    api('POST', { action: 'listings-check', ids: ids || [] }).then(function () { return api('GET'); }).then(function (d) {
      S.data = d; S.busy.check = false;
      var one = ids && ids.length === 1 ? siteById(ids[0]) : null, oc = one ? checkOf(one.id) : null;
      flash(one ? 'Link check: ' + (oc ? oc.detail : 'done.') : 'Checked the listings that have a link.');
    }).catch(function (e) { S.busy.check = false; flash(e.message); });
  }
  function copy(text, label) {
    function ok() { flash('Copied ' + label + '.'); }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, fallback); else fallback();
    function fallback() {
      var t = el('textarea', {}, []); t.value = text; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); ok(); } catch (e) { flash('Couldn\u2019t copy. Select the text in the listing kit instead.'); }
      t.remove();
    }
  }
  function openRow(id) {
    var s = status(id);
    S.tab = s; S.open[id] = true; S.q = ''; draw();
    var row = document.getElementById('gl-row-' + id);
    if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ---------- top: the priority card ----------

  function drCard() {
    var dr = (S.data.dr || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var last = dr[dr.length - 1], prev = dr[dr.length - 2];
    var input = el('input', { class: 'sd-input gl-dr-in', type: 'number', min: '0', max: '100', step: '1', 'aria-label': 'Domain Rating today', placeholder: 'e.g. 14' }, []);
    function saveDr() {
      if (input.value === '') { input.focus(); return; }
      api('POST', { action: 'listings-dr', value: input.value }).then(function (j) { S.data.dr = j.dr; flash('Domain Rating saved.'); }).catch(function (e) { flash(e.message); });
    }
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') saveDr(); });
    var trend = null;
    if (last && prev) {
      var up = last.value > prev.value, same = last.value === prev.value;
      trend = el('p', { class: 'gl-trend ' + (same ? '' : up ? 'up' : 'down') }, [(same ? 'Same as ' : up ? '\u2197 Up from ' : '\u2198 Was ') + prev.value + ' on ' + day(prev.date)]);
    }
    return el('div', { class: 'gl-box' }, [
      el('p', { class: 'gl-box-h' }, ['Domain Rating (Ahrefs)']),
      last ? el('p', { class: 'gl-big' }, [String(last.value), el('span', {}, ['next level DR ' + (Math.floor(last.value / 10) * 10 + 10)])])
        : el('p', { class: 'gl-big gl-empty' }, ['Not entered yet']),
      last ? el('p', { class: 'gl-sub' }, ['Entered ' + day(last.date) + (last.by ? ' by ' + last.by : '')]) : null,
      trend,
      el('div', { class: 'gl-dr-row' }, [input, el('button', { class: 'sd-btn sd-btn-sm', type: 'button', onClick: saveDr }, ['Save today\u2019s']), checkBtn('ati-products.com', 'Check ours \u2197')]),
      el('p', { class: 'gl-sub' }, ['"Check ours" opens Ahrefs\u2019 free checker on ati-products.com. Pass its human check, then type the number here. Nothing new to sign up for.']),
    ]);
  }

  function linksCard(c) {
    var total = Math.max(1, c.r.all - c.r.skipped);
    function seg(n, cls) { return n ? el('i', { class: cls, style: 'width:' + (100 * n / total) + '%' }, []) : null; }
    return el('div', { class: 'gl-box' }, [
      el('p', { class: 'gl-box-h' }, ['Links that count']),
      el('p', { class: 'gl-big' }, [String(c.count), el('span', {}, ['of ' + c.r.live + ' live'])]),
      el('div', { class: 'gl-bar', 'aria-hidden': 'true' }, [seg(c.count, 'f'), seg(c.followedWeak + c.nofollow + c.liveOther, 'n'), seg(c.r.sent, 's'), seg(c.r.todo, 't')]),
      el('ul', { class: 'gl-legend' }, [
        el('li', {}, [el('i', { class: 'f' }, []), el('b', {}, [String(c.count)]), ' followed, from sites rated ' + STRONG + '+: these move the rating']),
        el('li', {}, [el('i', { class: 'n' }, []), el('b', {}, [String(c.followedWeak + c.nofollow + c.liveOther)]), ' other live: under ' + STRONG + ', not rated yet, nofollow or not confirmed']),
        el('li', {}, [el('i', { class: 's' }, []), el('b', {}, [String(c.r.sent)]), ' sent in, waiting for the site']),
        el('li', {}, [el('i', { class: 't' }, []), el('b', {}, [String(c.r.todo)]), ' still to do']),
      ]),
      el('p', { class: 'gl-sub' }, ['A link counts when it\u2019s followed and comes from a site rated ' + STRONG + ' or more. Links from weaker sites are fine to keep, but they don\u2019t move the rating, so do the ' + STRONG + '+ sites first.']),
    ]);
  }

  function doneCard() {
    var t = today(), week = Date.now() - 7 * 864e5, nToday = 0, nWeek = 0;
    sites().forEach(function (s) {
      (st(s.id).history || []).forEach(function (h) {
        if (h.by === 'Daily check' || !h.changes || !h.changes.status) return;
        var to = h.changes.status[1];
        if (to !== 'sent' && to !== 'live') return;
        if (h.at.slice(0, 10) === t || new Date(h.at).toDateString() === new Date().toDateString()) nToday++;
        if (new Date(h.at).getTime() >= week) nWeek++;
      });
    });
    return el('div', { class: 'gl-box' }, [
      el('p', { class: 'gl-box-h' }, ['Done today']),
      el('p', { class: 'gl-big' }, [String(nToday), el('span', {}, [nWeek + ' in the last 7 days'])]),
      el('p', { class: 'gl-sub' }, ['Sites sent in or marked live by the team.']),
    ]);
  }

  function todayLine(c) {
    var p = todaysPick();
    function link(s) { return el('button', { class: 'gl-link gl-strong', type: 'button', onClick: function () { openRow(s.id); } }, [s.name]); }
    if (p.done) return el('p', { class: 'gl-today' }, ['\u2713 Today\u2019s site is done: ', link(p.done), p.next ? [' \u00b7 Next up: ', link(p.next), ' (rated ' + rating(p.next.id) + ')'] : null].flat());
    if (p.next) return el('p', { class: 'gl-today' }, ['Today\u2019s site: ', link(p.next), ' (rated ' + rating(p.next.id) + ', ' + EFFORT[p.next.effort].toLowerCase() + ', about ' + p.next.minutes + ' min). One a day, only sites rated ' + STRONG + '+.']);
    return el('p', { class: 'gl-today' }, [c.unrated ? 'No site rated ' + STRONG + '+ is waiting. ' + c.unrated + ' site' + (c.unrated === 1 ? ' has' : 's have') + ' no rating yet: add them in the Rating column so the page can pick today\u2019s site.' : 'Every site rated ' + STRONG + '+ is done. Add more strong sites with "+ Add a site".']);
  }

  function priority(c) {
    var live = sites().filter(function (s) { return status(s.id) === 'live' && !vis(s); })
      .sort(function (a, b) { return (st(b.id).liveAt || '') < (st(a.id).liveAt || '') ? -1 : 1; });
    var sent = sites().filter(function (s) { return status(s.id) === 'sent' && !vis(s); })
      .sort(function (a, b) { return (st(b.id).sentAt || '') < (st(a.id).sentAt || '') ? -1 : 1; });
    var shown = S.showAllWaiting ? sent : sent.slice(0, 24);
    var total = Math.max(1, c.r.all);
    function seg(n, cls) { return n ? el('i', { class: cls, style: 'width:' + (100 * n / total) + '%' }, []) : null; }
    return el('section', { class: 'gl-prio' }, [
      el('div', { class: 'gl-prio-h' }, [
        el('div', {}, [el('p', { class: 'gl-eyebrow' }, ['Priority #1']), el('h2', {}, ['Raising our Domain Rating']),
          el('p', { class: 'gl-lead' }, ['More strong sites linking to ati-products.com raises our Domain Rating, and with it how high our pages rank on Google.']),
          todayLine(c)]),
        el('div', { class: 'gl-prio-act' }, [
          el('button', { class: 'sd-btn', type: 'button', disabled: S.busy.check || null, onClick: function () { checkNow(); } }, [S.busy.check ? 'Checking\u2026' : '\u21bb Check links now']),
          el('p', { class: 'gl-sub' }, ['Checked every day' + (S.data.lastCheck ? ' \u00b7 last ' + when(S.data.lastCheck) : '')]),
        ]),
      ]),
      el('div', { class: 'gl-boxes' }, [drCard(), linksCard(c), doneCard()]),
      el('div', { class: 'gl-bar gl-bar-lg', 'aria-hidden': 'true' }, [seg(c.followed, 'f'), seg(c.nofollow + c.liveOther, 'n'), seg(c.r.sent, 's'), seg(c.r.todo + c.r.later, 't')]),
      el('p', { class: 'gl-legend-row' }, [
        el('b', {}, [c.r.all + ' sites for the rating']),
        el('span', {}, [el('i', { class: 'f' }, []), c.followed + ' followed']),
        el('span', {}, [el('i', { class: 'n' }, []), (c.nofollow + c.liveOther) + ' other live']),
        el('span', {}, [el('i', { class: 's' }, []), c.r.sent + ' sent in']),
        el('span', {}, [el('i', { class: 't' }, []), (c.r.todo + c.r.later) + ' to do']),
        el('span', {}, [c.r.skipped + ' skipped']),
      ]),
      c.vis.length ? el('p', { class: 'gl-vis-row' }, [el('b', {}, ['Being found on Google and Maps (not part of the rating): '])].concat(c.vis.map(function (s, i) {
        var k = status(s.id), done = k === 'live';
        return el('span', {}, [i ? ' \u00b7 ' : '', done ? '\u2713 ' : '', el('button', { class: 'gl-link', type: 'button', onClick: function () { openRow(s.id); } }, [s.name]),
          done ? '' : ' (' + ({ todo: 'to do', sent: 'waiting', later: 'later', skipped: 'skipped' }[k]) + ')']);
      }))) : null,
      el('div', { class: 'gl-found' }, [
        el('div', {}, [
          el('h3', { class: 'gl-h3' }, ['Live (' + live.length + ')']),
          live.length ? el('ul', { class: 'gl-live' }, live.map(function (s) {
            var x = st(s.id), c2 = checkOf(s.id);
            var note = !c2 ? (x.listingUrl ? 'not checked yet' : 'no listing link yet')
              : c2.result === 'seen' ? 'link seen by ' + (c2.by || 'hand') + ' ' + day(c2.at)
              : c2.result === 'hand' ? 'check it by hand'
              : c2.result === 'listed' ? 'our website is on the page'
              : c2.result === 'followed' || c2.result === 'nofollow' ? c2.result
              : LINK[c2.result].toLowerCase() + ' on the last check';
            return el('li', {}, [el('span', { class: 'gl-tick ' + linkClass(s.id), 'aria-hidden': 'true' }, ['\u2713']),
              el('button', { class: 'gl-link', type: 'button', onClick: function () { openRow(s.id); } }, [s.name]),
              el('span', { class: 'gl-sub' }, [(x.liveAt ? 'since ' + day(x.liveAt) + ' \u00b7 ' : '') + note])]);
          })) : el('p', { class: 'gl-sub' }, ['None yet. When the daily check finds our link on a listing, it moves here on its own.']),
        ]),
        el('div', {}, [
          el('h3', { class: 'gl-h3' }, ['Done, waiting for the site (' + sent.length + ')']),
          sent.length ? el('p', { class: 'gl-waiting' }, shown.map(function (s, i) {
            return el('span', {}, [i ? ' \u00b7 ' : '', el('button', { class: 'gl-link', type: 'button', onClick: function () { openRow(s.id); } }, [s.name])]);
          }).concat(sent.length > shown.length ? [el('button', { class: 'gl-more', type: 'button', onClick: function () { S.showAllWaiting = true; draw(); } }, [' and ' + (sent.length - shown.length) + ' more'])] : []))
            : el('p', { class: 'gl-sub' }, ['Nothing sent in yet.']),
          sent.length ? el('p', { class: 'gl-sub' }, ['Newest first. Paste each listing\u2019s page into "Link to our listing" so the daily check can confirm it.']) : null,
        ]),
      ]),
    ]);
  }

  // ---------- the listing kit ----------

  function missingKit() {
    var need = {};
    sites().forEach(function (s) {
      var k = status(s.id);
      if (k === 'live' || k === 'skipped') return;
      var seen = {};
      (s.asks || []).forEach(function (f) {
        if (f === 'address') f = 'street';
        if (seen[f] || kitValue(f)) return;
        seen[f] = true; need[f] = (need[f] || 0) + 1;
      });
    });
    return Object.keys(need).sort(function (a, b) { return need[b] - need[a]; }).map(function (f) { return [f, need[f]]; });
  }
  function kitWarn() {
    var m = missingKit();
    if (!m.length) return null;
    return el('div', { class: 'gl-warn-bar', role: 'status' }, [
      el('span', { 'aria-hidden': 'true' }, ['\u26a0']),
      el('span', {}, ['Not set yet: ' + m.map(function (x) { var l = fieldLabel(x[0]); return l.charAt(0).toLowerCase() + l.slice(1) + ' (' + x[1] + (x[1] === 1 ? ' site asks' : ' sites ask') + ' for it)'; }).join(', ') + '. Add each once and every site uses it. ']),
      el('button', { class: 'gl-link gl-strong', type: 'button', onClick: function () { S.kitOpen = true; draw(); var k = document.getElementById('gl-kit'); if (k) k.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, ['Fill them in']),
    ]);
  }
  function kitCard() {
    var kit = S.data.kit || {};
    var head = el('div', { class: 'sd-card-h' }, [
      el('div', {}, [el('h2', { class: 'gl-h2' }, ['Listing kit']), el('p', { class: 'sd-note' }, ['The details every listing uses. Keep them the same everywhere: name, address and phone that match on every site help Google trust them.'])]),
      el('button', { class: 'sd-btn sd-btn-sm', type: 'button', 'aria-expanded': String(S.kitOpen), onClick: function () { S.kitOpen = !S.kitOpen; draw(); } }, [S.kitOpen ? 'Close' : 'Open the kit']),
    ]);
    var card = el('section', { class: 'sd-card', id: 'gl-kit' }, [head]);
    if (!S.kitOpen) return card;
    if (!S.kitDraft) S.kitDraft = Object.assign({}, kit);
    var grid = el('div', { class: 'gl-kit-grid' }, []);
    S.data.fields.forEach(function (f) {
      var k = f[0];
      if (k === 'address') return;
      var long = k === 'fullDesc' || k === 'shortDesc' || k === 'categories';
      var input = el(long ? 'textarea' : 'input', { class: 'sd-input', id: 'gl-kit-' + k, rows: long ? (k === 'fullDesc' ? 5 : 3) : null, value: S.kitDraft[k] || '' }, []);
      input.addEventListener('input', function () { S.kitDraft[k] = input.value; });
      var extra = k === 'shortDesc' ? ' (under 160 characters works almost everywhere)' : k === 'street' ? ' (needed for map listings; can be hidden on Google if customers don\u2019t visit)' : '';
      grid.appendChild(el('label', { class: 'gl-field' + (long ? ' gl-wide' : ''), for: 'gl-kit-' + k }, [el('span', {}, [f[1] + extra]), input]));
    });
    card.appendChild(grid);
    card.appendChild(el('div', { class: 'gl-kit-foot' }, [
      el('button', { class: 'sd-btn sd-btn-primary', type: 'button', disabled: S.busy.kit || null, onClick: function () {
        S.busy.kit = true; draw();
        api('POST', { action: 'listings-kit', kit: S.kitDraft }).then(function (j) { S.data.kit = j.kit; S.kitDraft = null; S.busy.kit = false; flash('Listing kit saved.'); })
          .catch(function (e) { S.busy.kit = false; flash(e.message); });
      } }, [S.busy.kit ? 'Saving\u2026' : 'Save the kit']),
      kit.updatedAt ? el('span', { class: 'gl-sub' }, ['Last saved ' + when(kit.updatedAt) + (kit.updatedBy ? ' by ' + kit.updatedBy : '')]) : null,
    ]));
    return card;
  }

  // ---------- the sites table ----------

  function filtered() {
    var q = S.q.trim().toLowerCase();
    var list = sites().filter(function (s) {
      var k = status(s.id);
      if (S.tab !== 'all' && k !== S.tab) return false;
      if (S.free && !(s.cost === 'free' || s.cost === 'free-extras')) return false;
      var r = rating(s.id);
      if (S.rate === 'strong' && !(r != null && r >= STRONG)) return false;
      if (S.rate === 'weak' && !(r != null && r < STRONG)) return false;
      if (S.rate === 'none' && r != null) return false;
      if (q && (s.name + ' ' + (s.domain || '') + ' ' + s.type).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = S.sort.key, dir = S.sort.dir === 'asc' ? 1 : -1;
    function v(s) {
      if (key === 'name') return s.name.toLowerCase();
      if (key === 'type') return s.type;
      if (key === 'effort') return EFFORT_ORDER[s.effort];
      if (key === 'cost') return COST_ORDER[s.cost];
      if (key === 'minutes') return s.minutes || 0;
      if (key === 'rating') { var r = rating(s.id); return r == null ? -1 : r; }
      // Priority: 50+ sites, strongest first; then sites not rated yet, in
      // list order; then sites under 50.
      if (key === 'priority' && vis(s)) return 2500 + s.n;
      if (key === 'rating' && vis(s)) return -2;
      if (key === 'priority') { var p = rating(s.id); return p == null ? 2000 + s.n : p >= STRONG ? 1000 - p : 3000 - p; }
      if (key === 'link') { var c = checkOf(s.id); return c ? LINK_ORDER[c.result] : st(s.id).listingUrl ? 5 : 6; }
      return s.n;
    }
    return list.sort(function (a, b) { var x = v(a), y = v(b); return x < y ? -dir : x > y ? dir : a.n - b.n; });
  }

  function th(key, label, cls) {
    var on = S.sort.key === key;
    return el('th', { scope: 'col', class: cls || null, 'aria-sort': on ? (S.sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
      el('button', { type: 'button', class: 'gl-sort' + (on ? ' on' : ''), onClick: function () {
        if (S.sort.key === key) S.sort.dir = S.sort.dir === 'asc' ? 'desc' : 'asc'; else S.sort = { key: key, dir: 'asc' };
        draw();
      } }, [label, el('span', { 'aria-hidden': 'true' }, [on ? (S.sort.dir === 'asc' ? ' \u2191' : ' \u2193') : ' \u21c5'])]),
    ]);
  }

  function detail(s) {
    var x = st(s.id), k = status(s.id), busy = !!S.busy[s.id];
    var d = S.draft[s.id] || (S.draft[s.id] = {});
    function val(f) { return f in d ? d[f] : x[f] || ''; }
    function input(f, label, ph, hint, area) {
      var i = el(area ? 'textarea' : 'input', { class: 'sd-input', id: 'gl-' + f + '-' + s.id, placeholder: ph || '', rows: area ? 3 : null, value: val(f) }, []);
      i.addEventListener('input', function () { d[f] = i.value; });
      return el('label', { class: 'gl-field' + (area ? ' gl-wide' : ''), for: 'gl-' + f + '-' + s.id }, [el('span', {}, [label]), i, hint ? el('small', {}, [hint]) : null]);
    }
    var c = checkOf(s.id);
    var asks = (s.asks || []).map(function (f) {
      var v = kitValue(f);
      return v ? el('button', { class: 'gl-ask', type: 'button', title: v, onClick: function () { copy(v, fieldLabel(f).toLowerCase()); } }, [fieldLabel(f), el('span', { 'aria-hidden': 'true' }, [' \u29c9'])])
        : el('button', { class: 'gl-ask gl-ask-missing', type: 'button', onClick: function () { S.kitOpen = true; draw(); var e = document.getElementById('gl-kit-' + (f === 'address' ? 'street' : f)); if (e) { e.scrollIntoView({ block: 'center' }); e.focus(); } } }, [fieldLabel(f) + ': not set']);
    });
    var moreOpen = S.more === s.id;
    var more = el('div', { class: 'gl-menu-wrap' }, [
      el('button', { class: 'sd-btn sd-btn-ghost', type: 'button', 'aria-expanded': String(moreOpen), onClick: function () { S.more = moreOpen ? null : s.id; draw(); } }, ['More \u25be']),
      moreOpen ? el('div', { class: 'gl-menu', role: 'menu' }, [
        k !== 'live' ? el('button', { type: 'button', role: 'menuitem', onClick: function () { S.more = null; setStatus(s.id, 'live'); } }, ['Mark it live']) : null,
        x.listingUrl || d.listingUrl ? el('button', { type: 'button', role: 'menuitem', onClick: function () { S.more = null; checkNow([s.id]); } }, ['Check the link now']) : null,
        k !== 'skipped' ? el('button', { type: 'button', role: 'menuitem', onClick: function () { S.more = null; setStatus(s.id, 'skipped'); } }, ['Skip it (not counted)']) : null,
        k !== 'todo' ? el('button', { type: 'button', role: 'menuitem', onClick: function () { S.more = null; setStatus(s.id, 'todo'); } }, ['Back to the to-do list']) : null,
      ]) : null,
    ]);
    var later = el('input', { class: 'sd-input gl-date', type: 'date', value: plusDays(14), 'aria-label': 'Park until' }, []);
    return el('tr', { class: 'gl-detail' }, [el('td', { colspan: '9' }, [el('div', { class: 'gl-detail-in' }, [
      el('div', { class: 'gl-chips' }, [
        vis(s) ? el('span', { class: 'vis' }, [VIS_TAG]) : null,
        el('span', {}, [s.type]), el('span', { class: s.cost === 'paid' ? 'paid' : null }, [COST[s.cost]]),
        el('span', { class: rating(s.id) == null ? null : strong(s.id) ? 'strong' : 'weak' }, [rating(s.id) == null ? 'Not rated yet' : 'Rated ' + rating(s.id) + (strong(s.id) ? '' : ': under ' + STRONG + ', won\u2019t move our rating')]),
        el('span', {}, ['About ' + s.minutes + ' min']), el('span', {}, [EFFORT[s.effort]]),
        el('span', { class: linkClass(s.id) }, ['Link: ' + linkLabel(s.id).toLowerCase()]),
      ]),
      s.costNote ? el('p', { class: 'gl-cost' }, ['Cost: ' + s.costNote, s.source ? [' ', el('a', { href: s.source, target: '_blank', rel: 'noopener' }, ['Source'])] : null].flat()) : null,
      s.about ? el('p', { class: 'gl-about' }, [s.about]) : null,
      s.addedBy ? el('p', { class: 'gl-sub' }, ['Added by ' + s.addedBy]) : null,
      el('div', { class: 'gl-cols' }, [
        el('div', {}, [
          el('h4', { class: 'gl-h4' }, ['What it asks for (press to copy our answer)']),
          asks.length ? el('div', { class: 'gl-asks' }, asks) : el('p', { class: 'gl-sub' }, ['Not known yet.']),
        ]),
        s.steps && s.steps.length ? el('div', {}, [el('h4', { class: 'gl-h4' }, ['How']), el('ol', { class: 'gl-steps' }, s.steps.map(function (t) { return el('li', {}, [t]); }))]) : null,
      ]),
      el('div', { class: 'gl-actions' }, [
        s.start ? el('a', { class: 'sd-btn gl-start', href: s.start, target: '_blank', rel: 'noopener noreferrer' }, ['Start here \u2197']) : null,
        vis(s) && k !== 'live' ? el('button', { class: 'sd-btn', type: 'button', disabled: busy || null, onClick: function () { setStatus(s.id, 'live'); } }, ['\u2713 Done, it\u2019s set up']) : null,
        vis(s) && k !== 'sent' && k !== 'live' ? el('button', { class: 'sd-btn sd-btn-ghost', type: 'button', disabled: busy || null, onClick: function () { setStatus(s.id, 'sent'); } }, ['Waiting on verification']) : null,
        !vis(s) && k !== 'sent' && k !== 'live' ? el('button', { class: 'sd-btn', type: 'button', disabled: busy || null, onClick: function () { setStatus(s.id, 'sent'); } }, ['\u2713 Done, sent in']) : null,
        k !== 'later' ? el('span', { class: 'gl-later' }, [el('button', { class: 'sd-btn sd-btn-ghost', type: 'button', disabled: busy || null, onClick: function () { setStatus(s.id, 'later', { laterUntil: later.value }); } }, ['Later, until']), later])
          : el('span', { class: 'gl-sub' }, ['Parked until ' + day(x.laterUntil)]),
        more,
      ]),
      c ? el('div', { class: 'gl-check-wrap' }, [
        el('p', { class: 'gl-check ' + linkClass(s.id) }, [(c.at ? (c.result === 'seen' ? 'Checked by hand ' : 'Last check ') + when(c.at) + ': ' : '') + c.detail + (c.noindex ? ' The page is set to noindex, so Google may not count it.' : '')]),
        x.listingUrl && ['hand', 'missing', 'blocked', 'listed'].indexOf(c.result) > -1 ? el('span', { class: 'gl-check-acts' }, [
          el('a', { class: 'sd-btn sd-btn-ghost', href: x.listingUrl, target: '_blank', rel: 'noopener noreferrer' }, ['Open the listing \u2197']),
          el('button', { class: 'sd-btn', type: 'button', disabled: busy || null, onClick: function () { save(s.id, { seen: true }, function () { flash('Saved: our link is on that listing.'); }); } }, ['\u2713 I see our link']),
        ]) : null,
      ]) : null,
      el('div', { class: 'gl-form' }, [
        input('listingUrl', 'Link to our listing', 'https://\u2026 (the page we are live on)', 'The daily check opens this page and looks for our link.'),
        input('login', 'Account login', 'the username or email used'),
        input('signInUrl', 'Sign-in page', 'https://\u2026'),
        input('passwordWhere', 'Password kept in', 'e.g. office password manager', 'Where to find it, never the password itself.'),
        input('rating', 'Domain Rating (0 to 100)', 'e.g. 93', 'The site\u2019s own rating, from Ahrefs\u2019 free checker. ' + STRONG + ' or more is what counts.' + (x.ratingDate ? ' Entered ' + day(x.ratingDate) + (x.ratingBy ? ' by ' + x.ratingBy : '') + '.' : '')),
        input('notes', 'Notes', '', '', true),
      ]),
      el('div', { class: 'gl-actions' }, [
        el('button', { class: 'sd-btn sd-btn-primary', type: 'button', disabled: busy || null, onClick: function () {
          var patch = {};
          ['listingUrl', 'login', 'signInUrl', 'passwordWhere', 'rating', 'notes'].forEach(function (f) { if (f in d) patch[f] = d[f]; });
          if (!Object.keys(patch).length) { flash('Nothing changed.'); return; }
          // A pasted listing link means the listing exists: count it as live and check it right away.
          var newLink = patch.listingUrl && patch.listingUrl.trim() && patch.listingUrl !== x.listingUrl;
          if (newLink && k !== 'live' && k !== 'skipped') patch.status = 'live';
          save(s.id, patch, function () {
            delete S.draft[s.id];
            S.saved[s.id] = Date.now();
            setTimeout(function () { delete S.saved[s.id]; draw(); }, 6000);
            if (newLink) { flash(patch.status ? 'Saved and marked live (it\u2019s on the Live tab now). Checking the link\u2026' : 'Saved. Checking the link\u2026'); checkNow([s.id]); }
            else flash('Saved.');
          });
        } }, [busy ? 'Saving\u2026' : 'Save listing and account']),
        S.saved[s.id] && !busy ? el('span', { class: 'gl-saved', role: 'status' }, ['\u2713 Saved']) : null,
      ]),
      (x.history || []).length ? el('div', { class: 'gl-hist' }, [
        el('h4', { class: 'gl-h4' }, ['History']),
        el('ul', {}, x.history.map(function (h) {
          var ch = h.changes ? Object.keys(h.changes).map(function (f) {
            var lab = { status: 'Status', listingUrl: 'Link to our listing', login: 'Account login', signInUrl: 'Sign-in page', passwordWhere: 'Where the password is kept', notes: 'Notes', laterUntil: 'Parked until', rating: 'Domain Rating' }[f] || f;
            return el('li', {}, [lab + ': ' + (h.changes[f][0] || 'empty') + ' \u2192 ' + (h.changes[f][1] || 'empty')]);
          }) : [];
          return el('li', {}, [el('p', {}, [el('b', {}, [h.by]), ' ' + h.action, el('span', { class: 'gl-sub' }, [' \u00b7 ' + when(h.at)])]), ch.length ? el('ul', { class: 'gl-changes' }, ch) : null]);
        })),
      ]) : null,
    ])])]);
  }

  // Like the SEO page's Request indexing button: opens Ahrefs' free checker on
  // the site (the ?domain= address fills it in) and copies the domain too, in
  // case the box comes up empty. The checker has a human check, so the number
  // still gets typed back in here.
  var AHREFS = 'https://ahrefs.com/website-authority-checker?domain=';
  function checkBtn(domain, label) {
    if (!domain) return null;
    var a = el('a', { class: 'gl-check-btn', href: AHREFS + encodeURIComponent(domain), target: '_blank', rel: 'noopener',
      title: 'Opens Ahrefs\u2019 free checker on ' + domain + ' and copies the domain. Pass the human check, then type the number here.',
      onClick: function () {
        try { if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(domain); } catch (e) {}
        a.textContent = 'Opened \u2713';
        setTimeout(function () { a.textContent = label || 'Check \u2197'; }, 6000);
      } }, [label || 'Check \u2197']);
    return a;
  }
  // The rating is typed straight into the table: type it and press Enter or Tab.
  function rateCell(s) {
    if (vis(s)) return el('td', { class: 'num gl-rate-col' }, [el('span', { class: 'gl-vis-pill', title: VIS_TAG + '. It puts ATI on maps and search results; it isn\u2019t a link that Ahrefs counts.' }, ['Visibility'])]);
    var r = rating(s.id);
    var i = el('input', { class: 'gl-rate-in' + (r == null ? '' : r >= STRONG ? ' is-strong' : ' is-weak'), id: 'gl-rate-' + s.id, type: 'number', min: '0', max: '100', inputmode: 'numeric',
      placeholder: 'Add', value: r == null ? '' : String(r), 'aria-label': 'Domain Rating for ' + s.name,
      title: r == null ? 'Not rated yet. Look it up on Ahrefs\u2019 free checker.' : r >= STRONG ? 'Rated ' + STRONG + '+: a followed link here counts.' : 'Under ' + STRONG + ': won\u2019t move our rating.' }, []);
    var committed = false;
    function commit() {
      if (committed) return false;
      var v = i.value.trim();
      if (v === (r == null ? '' : String(r))) return false;
      committed = true;
      save(s.id, { rating: v });
      return true;
    }
    i.addEventListener('change', commit);
    // Enter or Tab saves and moves down to the next site's rating box.
    i.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && !(e.key === 'Tab' && !e.shiftKey)) return;
      var all = [].slice.call(document.querySelectorAll('.gl-rate-in')), nx = all[all.indexOf(i) + 1];
      if (!nx) { if (e.key === 'Enter') i.blur(); return; }
      e.preventDefault();
      S.focusNext = nx.id;
      if (!commit()) { S.focusNext = null; nx.focus(); }
    });
    return el('td', { class: 'num gl-rate-col' }, [el('div', { class: 'gl-rate-wrap' }, [i, checkBtn(s.domain)])]);
  }

  function table(c) {
    var list = filtered();
    var search = el('input', { class: 'sd-input sd-grow', type: 'search', placeholder: 'Search sites', 'aria-label': 'Search sites', value: S.q }, []);
    search.addEventListener('input', function () {
      S.q = search.value; var pos = search.selectionStart; draw();
      var n = document.querySelector('.gl-table-card input[type=search]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} }
    });
    var body = el('tbody', {}, []);
    list.forEach(function (s) {
      var open = !!S.open[s.id];
      var x = st(s.id);
      body.appendChild(el('tr', { class: 'gl-row' + (open ? ' is-open' : ''), id: 'gl-row-' + s.id }, [
        el('td', { class: 'gl-n' }, [el('button', { class: 'gl-toggle', type: 'button', 'aria-expanded': String(open), 'aria-label': (open ? 'Close ' : 'Open ') + s.name, onClick: function () { S.open[s.id] = !open; draw(); } }, [open ? '\u25be' : '\u25b8']), ' ' + s.n]),
        el('td', {}, [el('button', { class: 'gl-name', type: 'button', onClick: function () { S.open[s.id] = !open; draw(); } }, [s.name]), s.domain ? el('span', { class: 'gl-domain' }, [s.domain]) : null,
          el('span', { class: 'gl-domain gl-xs-only' + (s.cost === 'paid' ? ' gl-paid' : '') }, [COST[s.cost] + ' \u00b7 ' + EFFORT[s.effort]]),
          vis(s) ? el('span', { class: 'gl-status gl-vis-tag' }, [VIS_TAG]) : null,
          S.tab === 'all' ? el('span', { class: 'gl-status' }, [{ todo: 'To do', sent: 'Sent in', live: 'Live', later: 'Later', skipped: 'Skipped' }[status(s.id)]]) : null,
          x.status === 'later' && status(s.id) === 'todo' ? el('span', { class: 'gl-status' }, ['Back from later']) : null,
          rating(s.id) != null && rating(s.id) < STRONG && status(s.id) === 'todo' ? el('span', { class: 'gl-status' }, ['Under ' + STRONG + ': low value']) : null]),
        rateCell(s),
        el('td', { class: 'gl-hide-sm' }, [s.type]),
        el('td', { class: 'gl-hide-sm' }, [EFFORT[s.effort]]),
        el('td', { class: 'gl-hide-xs' + (s.cost === 'paid' ? ' gl-paid' : '') }, [COST[s.cost]]),
        el('td', { class: 'num gl-hide-sm gl-nowrap' }, [s.minutes + ' min']),
        el('td', { class: 'gl-linkcell ' + linkClass(s.id) }, [linkLabel(s.id)]),
        el('td', { class: 'gl-hide-sm gl-note' }, [x.notes ? x.notes.slice(0, 60) + (x.notes.length > 60 ? '\u2026' : '') : '']),
      ]));
      if (open) body.appendChild(detail(s));
    });
    if (!list.length) body.appendChild(el('tr', {}, [el('td', { colspan: '9', class: 'gl-empty-row' }, [S.q || S.free ? 'No sites match.' : S.tab === 'todo' ? 'Nothing left to do. Add another site below.' : 'None here yet.'])]));

    return el('section', { class: 'sd-card gl-table-card' }, [
      el('div', { class: 'sd-card-h' }, [
        el('div', {}, [el('h2', { class: 'gl-h2' }, ['Sites ', el('span', { class: 'gl-count' }, ['(' + list.length + ')'])]),
          el('p', { class: 'sd-note' }, ['Press a row for what the site asks for, the steps and the buttons. Rating is the site\u2019s own Domain Rating (0 to 100): sites rated ' + STRONG + '+ are listed first, then sites not rated yet, then the rest. Time is about how long the listing takes. Live sites are checked for our link every day.'])]),
        el('button', { class: 'sd-btn sd-btn-sm', type: 'button', onClick: function () { S.addOpen = !S.addOpen; draw(); } }, [S.addOpen ? 'Close' : '+ Add a site']),
      ]),
      S.addOpen ? addForm() : null,
      el('div', { class: 'sd-filters' }, [
        el('div', { class: 'gl-tabs', role: 'tablist', 'aria-label': 'Which sites' }, TABS.map(function (t) {
          return el('button', { type: 'button', role: 'tab', class: 'gl-tab' + (S.tab === t[0] ? ' on' : ''), 'aria-selected': String(S.tab === t[0]), onClick: function () { S.tab = t[0]; draw(); } }, [t[1] + ' (' + c[t[0]] + ')']);
        })),
        search,
        el('select', { class: 'sd-select gl-rate-filter', 'aria-label': 'Domain Rating', onChange: function (e) { S.rate = e.target.value; draw(); } },
          [['any', 'Any rating'], ['strong', 'Rated ' + STRONG + '+'], ['none', 'Not rated yet'], ['weak', 'Under ' + STRONG]].map(function (o) { return el('option', { value: o[0], selected: S.rate === o[0] || null }, [o[1]]); })),
        el('label', { class: 'gl-check-lbl' }, [el('input', { type: 'checkbox', checked: S.free || null, onChange: function (e) { S.free = e.target.checked; draw(); } }, []), ' Free only']),
      ]),
      el('div', { class: 'gl-scroll' }, [el('table', { class: 'gl-tbl' }, [
        el('thead', {}, [el('tr', {}, [th('n', '#', 'gl-n'), th('name', 'Site'), th('rating', 'Rating', 'num gl-rate-col'), th('type', 'Type', 'gl-hide-sm'), th('effort', 'Effort', 'gl-hide-sm'), th('cost', 'Cost', 'gl-hide-xs'), th('minutes', 'Time', 'num gl-hide-sm'), th('link', 'Link'), el('th', { scope: 'col', class: 'gl-hide-sm gl-th-plain' }, ['Notes'])])]),
        body,
      ])]),
    ]);
  }

  function addForm() {
    var d = S.addDraft;
    function f(key, label, type, opts) {
      var i;
      if (opts) { i = el('select', { class: 'sd-select', id: 'gl-add-' + key }, opts.map(function (o) { return el('option', { value: o[0], selected: (d[key] || opts[0][0]) === o[0] || null }, [o[1]]); })); }
      else i = el(type === 'area' ? 'textarea' : 'input', { class: 'sd-input', id: 'gl-add-' + key, type: type === 'area' ? null : type || 'text', rows: type === 'area' ? 2 : null, value: d[key] || '' }, []);
      i.addEventListener(opts ? 'change' : 'input', function () { d[key] = i.value; });
      return el('label', { class: 'gl-field' + (type === 'area' ? ' gl-wide' : ''), for: 'gl-add-' + key }, [el('span', {}, [label]), i]);
    }
    return el('div', { class: 'gl-add' }, [
      el('div', { class: 'gl-kit-grid' }, [
        f('name', 'Site name'), f('start', 'Page where the listing starts', 'url'),
        f('type', 'Type', null, TYPES.map(function (t) { return [t, t]; })),
        f('cost', 'Cost', null, [['check', 'Not sure yet'], ['free', 'Free'], ['free-extras', 'Free, extras offered'], ['paid', 'Costs money']]),
        f('effort', 'Effort', null, [['medium', 'Medium'], ['easy', 'Easy'], ['hard', 'Call or approval']]),
        f('minutes', 'About how many minutes', 'number'),
        f('rating', 'Its Domain Rating, if you know it', 'number'),
        f('about', 'What it is and why it helps', 'area'),
      ]),
      el('div', { class: 'gl-kit-foot' }, [el('button', { class: 'sd-btn sd-btn-primary', type: 'button', disabled: S.busy.add || null, onClick: function () {
        S.busy.add = true; draw();
        api('POST', { action: 'listings-add', site: d }).then(function () { return api('GET'); }).then(function (data) {
          S.data = data; S.busy.add = false; S.addOpen = false; S.addDraft = {}; S.tab = 'todo'; flash('Added to the list.');
        }).catch(function (e) { S.busy.add = false; flash(e.message); });
      } }, [S.busy.add ? 'Adding\u2026' : 'Add to the list'])]),
    ]);
  }

  // ---------- the screen ----------

  function draw() {
    if (!root || !/^#listings/.test(location.hash)) return;
    var y = window.scrollY;
    var fid = document.activeElement && document.activeElement.id;
    root.innerHTML = '';
    var wrap = el('div', { class: 'sd gl' }, [
      el('div', { class: 'sd-head' }, [el('div', {}, [
        el('p', { class: 'sd-eyebrow' }, ['Marketing']), el('h1', { class: 'sd-title' }, ['Get listed']),
        el('p', { class: 'gl-intro' }, ['Sites to list ATI Products on, to raise our Domain Rating: the easy ones first. Each one says what its form asks for, where to send it and whether our link is live. Everyone\u2019s work lands here together, and each listing\u2019s link is checked every day.']),
      ])]),
    ]);
    root.appendChild(wrap);
    if (S.msg) wrap.appendChild(el('div', { class: 'sd-bulk gl-toast', role: 'status' }, [S.msg]));
    if (S.err) { wrap.appendChild(el('div', { class: 'sd-card' }, [el('p', { class: 'error-msg', style: 'margin:0' }, [S.err])])); return; }
    if (!S.data) { wrap.appendChild(el('div', { class: 'sd-empty' }, ['Loading\u2026'])); return; }
    var c = counts();
    wrap.appendChild(priority(c));
    if (c.unrated) wrap.appendChild(el('div', { class: 'gl-warn-bar gl-info-bar', role: 'status' }, [
      el('span', { 'aria-hidden': 'true' }, ['\u2139']),
      el('span', {}, [c.unrated + ' site' + (c.unrated === 1 ? ' doesn\u2019t' : 's don\u2019t') + ' have a Domain Rating yet. Look each one up on ',
        el('a', { href: 'https://ahrefs.com/website-authority-checker', target: '_blank', rel: 'noopener' }, ['Ahrefs\u2019 free checker']),
        ' and type it in the Rating column (each row\u2019s Check button opens it on that site), so ' + STRONG + '+ sites go first. ']),
      el('button', { class: 'gl-link gl-strong', type: 'button', onClick: function () { S.tab = 'all'; S.rate = 'none'; draw(); var t = document.querySelector('.gl-table-card'); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, ['Show them']),
    ]));
    var w = kitWarn(); if (w) wrap.appendChild(w);
    wrap.appendChild(table(c));
    wrap.appendChild(kitCard());
    window.scrollTo(0, y);
    var want = S.focusNext || (fid && fid.indexOf('gl-rate-') === 0 ? fid : null);
    if (want) { var f = document.getElementById(want); if (f) f.focus(); if (!Object.keys(S.busy).length) S.focusNext = null; }
  }

  function load() {
    api('GET').then(function (d) { S.data = d; S.err = null; draw(); }).catch(function (e) { S.err = e.message; draw(); });
  }

  document.addEventListener('click', function (e) {
    if (S.more && !(e.target.closest && e.target.closest('.gl-menu-wrap'))) { S.more = null; draw(); }
  });

  window.ATIListings = {
    render: function (container) { root = container; draw(); load(); },
  };
})();
