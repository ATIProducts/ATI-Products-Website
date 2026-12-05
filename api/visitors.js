// api/visitors.js — the site's own visitor log (admin "Visitors" page).
//
// POST (public, sent by /track.js):
//   { t: "pv" | "hb" | "ev", sid, vid, vn, st, path, ref, utm_*, gclid, active, name }
//   Adds where the visit came from (channel, source), the device, and the
//   visitor's IP and approximate location (from Vercel's own lookup), then
//   saves it.
// GET ?days=30 (admins only) -> { sessions: [...] } for the Visitors page.
//
// Storage: nothing extra to set up. Visits are saved as one small JSON file
// per day on the repo's "seo-data" branch (the same branch the SEO dashboard
// and monthly reports use, which never deploys), through the GitHub access
// the admin already has:
//   visitors/2026-12-04.json   { sessions: { "<session id>": {...} } }
// While the GitHub repo is public, the last part of each IP address is
// hidden (73.14.22.x) so full addresses never appear on GitHub.

const { ghRequest } = require('../lib/github');
const { ensureBranch, BRANCH } = require('../lib/seoStore');

const DIR = 'visitors';
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let repoPrivate = null;
async function isPrivate() {
  if (repoPrivate === null) {
    try { repoPrivate = !!(await ghRequest('GET', '')).private; } catch (e) { return false; }
  }
  return repoPrivate;
}

function maskIp(ip) {
  if (!ip) return ip;
  if (ip.includes('.')) return ip.split('.').slice(0, 3).join('.') + '.x';
  return ip.split(':').slice(0, 3).join(':') + ':x';
}

async function readBlob(sha) {
  const b = await ghRequest('GET', `/git/blobs/${sha}`);
  return JSON.parse(Buffer.from(b.content, b.encoding || 'base64').toString('utf8'));
}

async function readDay(path) {
  try {
    const f = await ghRequest('GET', `/contents/${enc(path)}?ref=${encodeURIComponent(BRANCH)}`);
    const data = f.content && f.encoding === 'base64'
      ? JSON.parse(Buffer.from(f.content, 'base64').toString('utf8'))
      : await readBlob(f.sha); // files over 1 MB come without content
    return { data, sha: f.sha };
  } catch (e) {
    if (e.status === 404) return { data: null, sha: null };
    throw e;
  }
}

// Applies one hit to its visit record.
function applyHit(s, h, now) {
  if (!s) {
    s = { session_id: h.sid, visitor_id: h.vid, visit_number: h.vn || 1, started_at: now, last_seen: now,
      landing_page: h.path, exit_page: h.path, pages: 0, page_list: [], active_seconds: 0,
      channel: h.channel, source: h.source, campaign: h.campaign, keyword: h.keyword, referrer: h.referrer,
      device: h.device, browser: h.browser, os: h.os, city: h.city, region: h.region, country: h.country,
      ip: h.ip, lead: false, events: {} };
  }
  if (!Array.isArray(s.page_list)) s.page_list = [];
  if (!s.events || Array.isArray(s.events)) s.events = {};
  if (h.t === 'pv') {
    s.pages = (s.pages || 0) + 1;
    if (s.page_list.length < 60 && h.path) s.page_list.push(h.path);
    s.exit_page = h.path || s.exit_page;
    if (!s.landing_page) s.landing_page = h.path;
    if (!s.channel) ['channel', 'source', 'device', 'city', 'region', 'country', 'ip', 'browser', 'os'].forEach((k) => { s[k] = h[k]; });
  } else if (h.t === 'ev') {
    s.events[h.name] = (Number(s.events[h.name]) || 0) + 1;
    if (h.name === 'generate_lead') s.lead = true;
  }
  if (h.active > (s.active_seconds || 0)) s.active_seconds = h.active;
  s.last_seen = now;
  return s;
}

// Reads the day's file, adds the hit and saves it. If another hit saved the
// same file at the same moment, it re-reads and tries again.
async function saveHit(hit, day, now) {
  await ensureBranch();
  const path = `${DIR}/${day}.json`;
  for (let attempt = 0; attempt < 6; attempt++) {
    const cur = await readDay(path);
    const data = cur.data && cur.data.sessions ? cur.data : { sessions: {} };
    data.sessions[hit.sid] = applyHit(data.sessions[hit.sid], hit, now);
    const body = {
      message: `Visitor log ${day}`,
      content: Buffer.from(JSON.stringify(data) + '\n', 'utf8').toString('base64'),
      branch: BRANCH,
    };
    if (cur.sha) body.sha = cur.sha;
    try {
      await ghRequest('PUT', `/contents/${enc(path)}`, body);
      return;
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      await sleep(150 + Math.random() * 400 * (attempt + 1));
    }
  }
}

const { requireAuth } = require('../lib/requireAuth');

const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|curl|wget|python|axios|node-fetch|go-http/i;

const SEARCH = [
  [/(^|\.)google\./, 'google.com'], [/(^|\.)bing\.com$/, 'bing.com'], [/(^|\.)duckduckgo\.com$/, 'duckduckgo.com'],
  [/(^|\.)yahoo\.com$/, 'search.yahoo.com'], [/(^|\.)ecosia\.org$/, 'ecosia.org'], [/(^|\.)search\.brave\.com$/, 'brave.com'],
  [/(^|\.)yandex\./, 'yandex.com'], [/(^|\.)baidu\.com$/, 'baidu.com'], [/(^|\.)startpage\.com$/, 'startpage.com'],
];
const AI = [/(^|\.)chatgpt\.com$/, /(^|\.)openai\.com$/, /(^|\.)perplexity\.ai$/, /(^|\.)gemini\.google\.com$/, /(^|\.)copilot\.microsoft\.com$/, /(^|\.)claude\.ai$/, /(^|\.)you\.com$/, /(^|\.)phind\.com$/];
const SOCIAL = [/(^|\.)facebook\.com$/, /(^|\.)fb\.com$/, /(^|\.)instagram\.com$/, /(^|\.)linkedin\.com$/, /^lnkd\.in$/, /(^|\.)twitter\.com$/, /^t\.co$/, /^x\.com$/, /(^|\.)youtube\.com$/, /(^|\.)tiktok\.com$/, /(^|\.)reddit\.com$/, /(^|\.)pinterest\.com$/, /(^|\.)nextdoor\.com$/];

function host(u) {
  try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
}

function classify(h) {
  const medium = String(h.utm_medium || '').toLowerCase();
  const usrc = String(h.utm_source || '').toLowerCase();
  const rh = host(h.ref || '');
  const search = SEARCH.find(([re]) => re.test(rh));
  let source = usrc || (search ? search[1] : rh) || '(direct)';
  if (h.gclid) source = usrc || 'google';
  if (h.msclkid) source = usrc || 'bing';
  let channel;
  if (h.gclid || h.msclkid || /^(cpc|ppc|paid|paidsearch|paid_search|sem)$/.test(medium)) channel = 'Paid Search';
  else if (h.fbclid && /paid|cpc|ad/.test(medium)) channel = 'Paid Social';
  else if (/paid_social|paidsocial|social_paid/.test(medium)) channel = 'Paid Social';
  else if (/^e?-?mail|newsletter/.test(medium)) channel = 'Email';
  else if (AI.some((re) => re.test(rh)) || /chatgpt|perplexity|gemini|copilot|claude/.test(usrc)) channel = 'AI Assistants';
  else if (search) channel = 'Organic Search';
  else if (SOCIAL.some((re) => re.test(rh)) || /^(social|social_network|social-media|organic_social)$/.test(medium) || /facebook|linkedin|instagram|twitter|youtube|tiktok/.test(usrc)) channel = 'Organic Social';
  else if (rh) channel = 'Referral';
  else if (usrc) channel = 'Other';
  else channel = 'Direct';
  return { channel, source };
}

function device(ua, width) {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return 'Tablet';
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return 'Mobile';
  if (width && width < 700) return 'Mobile';
  return 'Desktop';
}

function browser(ua) {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Other';
}

function os(ua) {
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Other';
}

function str(v, max) {
  return typeof v === 'string' && v ? v.slice(0, max) : undefined;
}

async function collect(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ua = String(req.headers['user-agent'] || '');
  if (BOT_RE.test(ua)) { res.status(204).end(); return; }
  let h = req.body;
  if (typeof h === 'string') { try { h = JSON.parse(h); } catch { h = null; } }
  if (Buffer.isBuffer(h)) { try { h = JSON.parse(h.toString('utf8')); } catch { h = null; } }
  if (!h || typeof h !== 'object' || !/^(pv|hb|ev)$/.test(h.t) || !/^[a-z0-9]{8,40}$/.test(h.sid || '') || !/^[a-z0-9]{8,40}$/.test(h.vid || '')) {
    res.status(204).end();
    return;
  }
  const hit = { t: h.t, sid: h.sid, vid: h.vid, vn: Math.max(1, Math.min(9999, parseInt(h.vn, 10) || 1)) };
  hit.active = Math.max(0, Math.min(14400, parseInt(h.active, 10) || 0));
  if (h.t === 'pv') {
    const path = String(h.path || '/').split('?')[0].slice(0, 300);
    hit.path = path;
    const c = classify(h);
    hit.channel = c.channel;
    hit.source = c.source.slice(0, 200);
    hit.campaign = str(h.utm_campaign, 200);
    hit.keyword = str(h.utm_term, 200);
    hit.referrer = str(h.ref, 500);
    hit.device = device(ua, parseInt(h.w, 10));
    hit.browser = browser(ua);
    hit.os = os(ua);
    hit.ua = ua.slice(0, 400);
    const dec = (v) => { try { return decodeURIComponent(String(v || '')); } catch { return String(v || ''); } };
    hit.city = dec(req.headers['x-vercel-ip-city']) || undefined;
    hit.region = str(req.headers['x-vercel-ip-country-region'], 50);
    hit.country = str(req.headers['x-vercel-ip-country'], 10);
    hit.ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '').split(',')[0].trim().slice(0, 64) || undefined;
  } else if (h.t === 'ev') {
    if (!/^[a-z_]{3,40}$/.test(h.name || '')) { res.status(204).end(); return; }
    hit.name = h.name;
  }
  try {
    const now = Date.now();
    // Each visit is filed under the day it started, so it stays in one file.
    const st = parseInt(h.st, 10);
    const day = dayKey(st && Math.abs(now - st) < 2 * 864e5 ? st : now);
    if (hit.ip && !(await isPrivate())) hit.ip = maskIp(hit.ip);
    await saveHit(hit, day, now);
  } catch (e) {
    // A missed hit isn't worth an error for the visitor.
  }
  res.status(204).end();
}

const list = requireAuth(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const days = Math.max(1, Math.min(400, parseInt((req.query && req.query.days) || '30', 10) || 30));
  const since = Date.now() - days * 864e5;
  try {
    await ensureBranch();
    let entries = [];
    try {
      entries = await ghRequest('GET', `/contents/${DIR}?ref=${encodeURIComponent(BRANCH)}`);
    } catch (e) {
      if (e.status !== 404) throw e; // 404 = no visits saved yet
    }
    const from = dayKey(since - 864e5);
    const files = (Array.isArray(entries) ? entries : []).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f.name) && f.name.slice(0, 10) >= from);
    const sessions = [];
    for (let i = 0; i < files.length; i += 8) {
      const batch = await Promise.all(files.slice(i, i + 8).map((f) => readBlob(f.sha).catch(() => null)));
      batch.forEach((data) => {
        if (!data || !data.sessions) return;
        Object.values(data.sessions).forEach((s) => {
          if (!s || !(s.started_at >= since)) return;
          const out = Object.assign({}, s);
          if (!Array.isArray(out.page_list)) out.page_list = [];
          if (!out.events || Array.isArray(out.events)) out.events = {};
          out.started_at = new Date(s.started_at).toISOString();
          out.last_seen = new Date(s.last_seen || s.started_at).toISOString();
          sessions.push(out);
        });
      });
    }
    sessions.sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
    res.status(200).json({ sessions, days });
  } catch (e) {
    res.status(502).json({ error: 'Couldn’t load visitors: ' + e.message });
  }
}, { role: 'admin' });

module.exports = async (req, res) => {
  if (req.method === 'POST') return collect(req, res);
  if (req.method === 'GET') return list(req, res);
  res.status(405).json({ error: 'Method not allowed' });
};
