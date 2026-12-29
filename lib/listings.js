// lib/listings.js
//
// The admin's Get Listed screen: places to list ATI Products so more sites
// link to ati-products.com, who did what, and whether each listing's link is
// really there. No paid data: instead of Ahrefs, the server opens each
// listing page itself and looks for a link to ati-products.com, and notes
// whether it's followed or marked nofollow / ugc / sponsored. Domain Rating
// is typed in by hand when someone looks it up.
//
// Saved in seo/listings.json on the seo-data branch, ENCRYPTED (the repo is
// public and this holds account logins and notes), with a key derived from
// SESSION_SECRET, the same way the admin's user list is protected. Inside:
//   { sites: { "<id>": { status, listingUrl, login, signInUrl, passwordWhere,
//                        notes, laterUntil, rating, ratingDate, sentAt,
//                        liveAt, check, history } },
// rating: the site's own Ahrefs Domain Rating (0 to 100), typed in by hand.
//     custom: [ { id, name, domain, start, type, effort, cost, minutes, about } ],
//     kit: { businessName, ... },
//     dr: [ { date, value, by } ],
//     lastCheck: "<iso>" }
// Never a password: "passwordWhere" says where the password is kept.

const crypto = require('crypto');
const store = require('./seoStore');
const { SITES, FIELDS, KIT_DEFAULTS } = require('./listingSites');

const FILE = 'listings';
const STATUSES = ['todo', 'sent', 'live', 'later', 'skipped'];
const EDITABLE = ['status', 'listingUrl', 'login', 'signInUrl', 'passwordWhere', 'notes', 'laterUntil', 'rating'];
const LABEL = { status: 'Status', listingUrl: 'Link to our listing', login: 'Account login', signInUrl: 'Sign-in page', passwordWhere: 'Where the password is kept', notes: 'Notes', laterUntil: 'Parked until', rating: 'Domain Rating' };
const HISTORY_MAX = 40;
const OUR_HOST = 'ati-products.com';
const UA = 'ATI-SEO-Dashboard/1.0 (+https://www.ati-products.com)';

// ---------- encryption ----------

function fileKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error('SESSION_SECRET is not set in Vercel.');
  return Buffer.from(crypto.hkdfSync('sha256', secret, 'ati-admin-listings', 'listings-file-v1', 32));
}

function seal(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', fileKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { about: 'Encrypted Get Listed data from the website admin. Do not edit by hand.', v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function open(box) {
  if (!box || !box.data) return {};
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', fileKey(), Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'));
  } catch (e) {
    const err = new Error('The Get Listed data can\u2019t be unlocked. This happens if SESSION_SECRET in Vercel was changed; put the old one back.');
    err.status = 500; err.expose = true; throw err;
  }
}

function normalize(d) {
  d = d && typeof d === 'object' ? d : {};
  return { sites: d.sites || {}, custom: Array.isArray(d.custom) ? d.custom : [], kit: Object.assign({}, KIT_DEFAULTS, d.kit || {}), dr: Array.isArray(d.dr) ? d.dr : [], lastCheck: d.lastCheck || null };
}

async function readState() { return normalize(open((await store.read(FILE)).data)); }

async function updateState(fn, message) {
  let out;
  await store.update(FILE, (box) => { const s = normalize(open(box)); out = fn(s) || s; return seal(out); }, message);
  return out;
}

// ---------- helpers ----------

function bad(msg) { const e = new Error(msg); e.status = 400; e.expose = true; return e; }
function clean(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max || 500); }
function cleanUrl(v) {
  const s = clean(v, 600);
  if (!s) return '';
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch (e) { throw bad('That doesn\u2019t look like a web address.'); }
  if (!/^https?:$/.test(u.protocol)) throw bad('Use a web address that starts with https://');
  return u.toString();
}
// A Domain Rating typed in by hand: a whole number from 0 to 100, or empty.
function cleanRating(v) {
  const t = clean(v, 8);
  if (t === '') return '';
  const n = Number(t);
  if (!isFinite(n) || n < 0 || n > 100) throw bad('Domain Rating is a number from 0 to 100.');
  return String(Math.round(n));
}
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } }
function catalog(state) { return SITES.concat(state.custom.map((c) => Object.assign({ custom: true, asks: c.asks || ['businessName', 'website', 'email', 'phone', 'address', 'shortDesc'] }, c))); }
function entry(state, id) { if (!state.sites[id]) state.sites[id] = { status: 'todo', history: [] }; return state.sites[id]; }
function log(site, by, action, changes) {
  site.history = [{ at: new Date().toISOString(), by, action, changes: changes || null }].concat(site.history || []).slice(0, HISTORY_MAX);
}
// A password pasted by mistake into a field meant for "where it's kept".
function looksLikePassword(v) { return /(password|pwd|pass)\s*[:=]\s*\S+/i.test(v); }

// ---------- the view ----------

async function view() {
  const state = await readState();
  const sites = catalog(state);
  // Catalog entries that come with a known listing page (our own sites).
  sites.forEach((s) => { if (s.listingUrl && !(state.sites[s.id] && state.sites[s.id].listingUrl)) entry(state, s.id).listingUrl = s.listingUrl; });
  return { catalog: sites, fields: FIELDS, state: state.sites, kit: state.kit, dr: state.dr, lastCheck: state.lastCheck, defaults: KIT_DEFAULTS };
}

// ---------- changes from the screen ----------

async function updateSite(body, user) {
  const id = clean(body.id, 60);
  const patch = body.patch || {};
  const by = (user && (user.name || user.username)) || 'Someone';
  return updateState((state) => {
    if (!catalog(state).some((s) => s.id === id)) throw bad('That site isn\u2019t on the list.');
    const site = entry(state, id);
    const changes = {};
    EDITABLE.forEach((k) => {
      if (!(k in patch)) return;
      let v = patch[k];
      if (k === 'status') { v = clean(v, 20); if (STATUSES.indexOf(v) < 0) throw bad('Unknown status.'); }
      else if (k === 'listingUrl' || k === 'signInUrl') v = cleanUrl(v);
      else if (k === 'rating') { v = cleanRating(v); }
      else if (k === 'laterUntil') { v = clean(v, 10); if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('Use a date like 2027-01-15.'); }
      else v = clean(v, k === 'notes' ? 2000 : 200);
      if (k === 'passwordWhere' && looksLikePassword(v)) throw bad('That looks like a password. Write where it\u2019s kept (for example "office password manager"), never the password itself.');
      if ((site[k] || '') !== v) { changes[k] = [site[k] || '', v]; site[k] = v; }
    });
    const now = new Date().toISOString();
    if (patch.seen === true) {
      // Someone opened the listing and saw our website link on it.
      if (!site.listingUrl) throw bad('Add the link to our listing first.');
      site.check = { at: now, result: 'seen', by, detail: by + ' opened the listing and saw our website link.' };
      if (site.status !== 'live') { changes.status = [site.status, 'live']; site.status = 'live'; }
      if (!site.liveAt) site.liveAt = now;
      log(site, by, 'saw our link on the listing', changes.status ? { status: changes.status } : null);
      return state;
    }
    if (!Object.keys(changes).length) return state;
    if (changes.status) {
      if (site.status === 'sent' && !site.sentAt) site.sentAt = now;
      if (site.status === 'live' && !site.liveAt) site.liveAt = now;
      if (site.status !== 'later') { if (site.laterUntil) changes.laterUntil = [site.laterUntil, '']; site.laterUntil = ''; }
    }
    if (changes.listingUrl) site.check = null;
    if (changes.rating) { site.ratingDate = now.slice(0, 10); site.ratingBy = by; }
    const only = Object.keys(changes);
    const action = only.length === 1 && only[0] === 'rating' ? (site.rating === '' ? 'cleared the Domain Rating' : 'set the Domain Rating to ' + site.rating) : changes.status ? { sent: 'sent it in', live: 'marked it live', later: 'parked it for later', skipped: 'skipped it', todo: 'moved it back to the to-do list' }[site.status] : 'updated the details';
    log(site, by, action, changes);
    return state;
  }, `Get Listed: ${id}`).then((s) => ({ site: s.sites[id] }));
}

async function saveKit(body, user) {
  const by = (user && (user.name || user.username)) || 'Someone';
  return updateState((state) => {
    const kit = body.kit || {};
    FIELDS.forEach(([k]) => {
      if (k === 'address' || !(k in kit)) return;
      let v = clean(kit[k], k === 'fullDesc' ? 3000 : k === 'shortDesc' ? 400 : 300);
      if ((k === 'website' || k === 'logo') && v) v = cleanUrl(v);
      state.kit[k] = v;
    });
    state.kit.updatedBy = by; state.kit.updatedAt = new Date().toISOString();
    return state;
  }, 'Get Listed: listing kit').then((s) => ({ kit: s.kit }));
}

async function saveDr(body, user) {
  const value = Number(body.value);
  if (!isFinite(value) || value < 0 || value > 100) throw bad('Domain Rating is a number from 0 to 100.');
  const date = clean(body.date, 10) || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('Use a date like 2026-12-28.');
  const by = (user && (user.name || user.username)) || 'Someone';
  return updateState((state) => {
    state.dr = state.dr.filter((x) => x.date !== date).concat([{ date, value: Math.round(value * 10) / 10, by }]).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-120);
    return state;
  }, 'Get Listed: Domain Rating').then((s) => ({ dr: s.dr }));
}

async function addSite(body, user) {
  const s = body.site || {};
  const name = clean(s.name, 80);
  if (!name) throw bad('Give the site a name.');
  const start = cleanUrl(s.start || s.url);
  if (!start) throw bad('Add the page where the listing starts.');
  const by = (user && (user.name || user.username)) || 'Someone';
  const types = ['Business directory', 'Industrial directory', 'Construction network', 'Map listing', 'Business registry', 'Social profile', 'Press', 'Association', 'Supplier', 'Our own site'];
  const site = {
    id: 'c-' + crypto.randomBytes(4).toString('hex'), name, domain: hostOf(start), start,
    type: types.indexOf(s.type) > -1 ? s.type : 'Business directory',
    effort: ['easy', 'medium', 'hard'].indexOf(s.effort) > -1 ? s.effort : 'medium',
    cost: ['free', 'free-extras', 'paid', 'check'].indexOf(s.cost) > -1 ? s.cost : 'check',
    minutes: Math.max(1, Math.min(240, parseInt(s.minutes, 10) || 15)),
    about: clean(s.about, 400), costNote: clean(s.costNote, 300), addedBy: by,
  };
  return updateState((state) => {
    if (catalog(state).some((x) => x.domain && x.domain === site.domain && x.name.toLowerCase() === name.toLowerCase())) throw bad('That site is already on the list.');
    state.custom.push(site);
    const e = entry(state, site.id);
    const r = cleanRating(s.rating);
    if (r !== '') { e.rating = r; e.ratingDate = new Date().toISOString().slice(0, 10); e.ratingBy = by; }
    log(e, by, 'added it to the list', null);
    return state;
  }, `Get Listed: add ${site.domain}`).then(() => ({ site }));
}

// ---------- the link check ----------

async function fetchPage(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' } });
    const type = res.headers.get('content-type') || '';
    const text = /html|xml|text/i.test(type) ? (await res.text()).slice(0, 3000000) : '';
    return { status: res.status, url: res.url || url, text, robots: res.headers.get('x-robots-tag') || '' };
  } catch (e) {
    return { status: 0, error: e.name === 'AbortError' ? 'took too long to answer' : e.message };
  } finally {
    clearTimeout(t);
  }
}

function attr(tag, name) {
  const m = tag.match(new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i'));
  return m ? (m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]) : null;
}

// Finds links to ati-products.com in a page's HTML and whether each counts.
function linksIn(html, pageUrl) {
  const out = [];
  const re = /<a\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = attr(m[0], 'href');
    if (!href) continue;
    let u;
    try { u = new URL(href.replace(/&amp;/g, '&'), pageUrl); } catch (e) { continue; }
    const h = u.hostname.replace(/^www\./, '').toLowerCase();
    if (h !== OUR_HOST && !h.endsWith('.' + OUR_HOST)) continue;
    const rel = (attr(m[0], 'rel') || '').toLowerCase().split(/\s+/).filter(Boolean);
    out.push({ href: u.toString(), rel: rel.filter((r) => ['nofollow', 'ugc', 'sponsored'].indexOf(r) > -1) });
  }
  return out;
}

function analyse(page, url) {
  const at = new Date().toISOString();
  if (!page.status) return { at, result: 'blocked', detail: `The site didn\u2019t answer (${page.error || 'no response'}). Check it by hand.` };
  if (page.status === 404 || page.status === 410) return { at, result: 'gone', status: page.status, detail: 'The listing page isn\u2019t there any more (not found).' };
  if (page.status >= 400) return { at, result: 'blocked', status: page.status, detail: `The site turned the check away (error ${page.status}). Many directories block automatic checks; open it and look by hand.` };
  const html = page.text || '';
  const meta = (html.match(/<meta[^>]+name\s*=\s*["']?robots["']?[^>]*>/gi) || []).map((t) => (attr(t, 'content') || '').toLowerCase()).join(',') + ',' + String(page.robots).toLowerCase();
  const pageNofollow = /nofollow|none/.test(meta);
  const noindex = /noindex|none/.test(meta);
  const links = linksIn(html, page.url || url);
  if (!links.length && /ati-products\.com/i.test(html)) {
    return { at, result: 'listed', status: page.status, noindex,
      detail: 'Our website is on the page, but the site builds its links with code, so the check can\u2019t tell whether the link is followed.' };
  }
  if (!links.length) {
    return { at, result: 'missing', status: page.status, noindex,
      detail: 'No link to ati-products.com in the page\u2019s HTML. It may not be live yet, or the site may add it with JavaScript; open the page to look.' };
  }
  const followed = links.filter((l) => !l.rel.length);
  const result = followed.length && !pageNofollow ? 'followed' : 'nofollow';
  const rels = Array.from(new Set([].concat.apply([], links.map((l) => l.rel)).concat(pageNofollow ? ['page set to nofollow'] : [])));
  return { at, result, status: page.status, noindex, links: links.length, href: (followed[0] || links[0]).href, rel: rels,
    detail: result === 'followed' ? `Links to us${links.length > 1 ? ` (${links.length} links)` : ''} and the link is followed.`
      : pageNofollow ? 'Links to us, but the whole page is set to nofollow.' : `Links to us, but the link is marked ${rels.join(', ')}.` };
}

async function checkUrl(url) { return analyse(await fetchPage(url), url); }

// Checks listings that have a "Link to our listing", oldest check first.
async function checkSites(ids, by) {
  const state = await readState();
  const sites = catalog(state);
  const known = {};
  sites.forEach((s) => { known[s.id] = s; if (s.listingUrl && !(state.sites[s.id] && state.sites[s.id].listingUrl)) entry(state, s.id).listingUrl = s.listingUrl; });
  const todo = ids.filter((id) => known[id] && !known[id].handCheck && state.sites[id] && state.sites[id].listingUrl && state.sites[id].status !== 'skipped');
  const results = {};
  await Promise.all(todo.map(async (id) => { results[id] = await checkUrl(state.sites[id].listingUrl); }));
  if (!todo.length) return { checked: [], results };
  await updateState((cur) => {
    todo.forEach((id) => {
      const fromCatalog = known[id].listingUrl;
      const site = entry(cur, id);
      if (!site.listingUrl && fromCatalog) site.listingUrl = fromCatalog;
      const r = results[id];
      const was = site.check && site.check.result;
      site.check = r;
      const found = r.result === 'followed' || r.result === 'nofollow';
      if (found && site.status !== 'live') {
        log(site, by, 'found our link (' + (r.result === 'followed' ? 'followed' : 'nofollow') + ')', { status: [site.status, 'live'] });
        site.status = 'live';
        site.liveAt = site.liveAt || r.at;
      } else if (was && was !== r.result) {
        log(site, by, 'checked the link: ' + ({ followed: 'followed', nofollow: 'nofollow', listed: 'our website is on the page', missing: 'link not found', gone: 'page gone', blocked: 'couldn\u2019t check' }[r.result]), null);
      }
    });
    cur.lastCheck = new Date().toISOString();
    return cur;
  }, `Get Listed: check ${todo.length} listing${todo.length === 1 ? '' : 's'}`);
  return { checked: todo, results };
}

// The daily run: the listings checked longest ago (up to `n`).
async function checkDue(n) {
  const state = await readState();
  const ids = catalog(state)
    .map((s) => ({ id: s.id, st: state.sites[s.id] || {}, url: (state.sites[s.id] && state.sites[s.id].listingUrl) || s.listingUrl }))
    .filter((x) => x.url && x.st.status !== 'skipped')
    .sort((a, b) => ((a.st.check && a.st.check.at) || '') < ((b.st.check && b.st.check.at) || '') ? -1 : 1)
    .slice(0, n)
    .map((x) => x.id);
  return checkSites(ids, 'Daily check');
}

module.exports = { view, updateSite, saveKit, saveDr, addSite, checkSites, checkDue, linksIn, analyse, seal, open, STATUSES };
