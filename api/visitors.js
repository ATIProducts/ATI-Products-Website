// api/visitors.js — the site's own visitor log (admin "Visitors" page).
//
// POST (public, sent by /track.js on every page):
//   { t: "pv" | "hb" | "ev", sid, vid, vn, path, ref, utm_*, gclid, active, name }
//   Adds where the visit came from (channel, source), the device, and the
//   visitor's IP and approximate location (from Vercel's own lookup), then
//   saves it in the project's Redis database (Vercel Storage, Upstash).
// GET ?days=30 (admins only) -> { sessions: [...] } for the Visitors page.
//
// Storage: connect a free "Upstash for Redis" database to this project in
// Vercel (Storage tab). Vercel adds KV_REST_API_URL and KV_REST_API_TOKEN
// automatically. Without them, visits simply aren't saved.
//   vz:s:<session id>  one JSON record per visit (kept about 13 months)
//   vz:idx             sorted set of session ids by start time

const KEEP_MS = 400 * 864e5;

function redisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

async function redis(cfg, path, body) {
  const r = await fetch(cfg.url + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error(data.error || `Database error ${r.status}`);
  return data;
}

// Applies one hit to its visit record in a single step, so hits that arrive
// at the same moment can't overwrite each other.
const HIT_SCRIPT = `
local h = cjson.decode(ARGV[1])
local now = tonumber(ARGV[2])
local function v(x) if x == nil or x == cjson.null then return nil end return x end
local raw = redis.call('GET', KEYS[1])
local s
if raw then
  s = cjson.decode(raw)
else
  s = { session_id = h.sid, visitor_id = h.vid, visit_number = v(h.vn) or 1, started_at = now, last_seen = now,
    landing_page = v(h.path), exit_page = v(h.path), pages = 0, page_list = {}, active_seconds = 0,
    channel = v(h.channel), source = v(h.source), campaign = v(h.campaign), keyword = v(h.keyword), referrer = v(h.referrer),
    device = v(h.device), browser = v(h.browser), os = v(h.os), city = v(h.city), region = v(h.region), country = v(h.country),
    ip = v(h.ip), lead = false, events = {} }
  redis.call('ZADD', KEYS[2], now, h.sid)
end
if type(s.page_list) ~= 'table' then s.page_list = {} end
if type(s.events) ~= 'table' then s.events = {} end
if h.t == 'pv' then
  s.pages = (s.pages or 0) + 1
  if #s.page_list < 60 and v(h.path) then table.insert(s.page_list, h.path) end
  s.exit_page = v(h.path) or s.exit_page
  if not s.landing_page then s.landing_page = v(h.path) end
  if not s.channel then s.channel = v(h.channel); s.source = v(h.source); s.device = v(h.device); s.city = v(h.city); s.region = v(h.region); s.country = v(h.country); s.ip = v(h.ip); s.browser = v(h.browser); s.os = v(h.os) end
elseif h.t == 'hb' then
  local a = tonumber(h.active) or 0
  if a > 14400 then a = 14400 end
  if a > (s.active_seconds or 0) then s.active_seconds = a end
elseif h.t == 'ev' then
  s.events[h.name] = (tonumber(s.events[h.name]) or 0) + 1
  if h.name == 'generate_lead' then s.lead = true end
end
s.last_seen = now
redis.call('SET', KEYS[1], cjson.encode(s), 'PX', ARGV[3])
return 1
`;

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
  const cfg = redisConfig();
  const ua = String(req.headers['user-agent'] || '');
  if (!cfg || BOT_RE.test(ua)) { res.status(204).end(); return; }
  let h = req.body;
  if (typeof h === 'string') { try { h = JSON.parse(h); } catch { h = null; } }
  if (Buffer.isBuffer(h)) { try { h = JSON.parse(h.toString('utf8')); } catch { h = null; } }
  if (!h || typeof h !== 'object' || !/^(pv|hb|ev)$/.test(h.t) || !/^[a-z0-9]{8,40}$/.test(h.sid || '') || !/^[a-z0-9]{8,40}$/.test(h.vid || '')) {
    res.status(204).end();
    return;
  }
  const hit = { t: h.t, sid: h.sid, vid: h.vid, vn: Math.max(1, Math.min(9999, parseInt(h.vn, 10) || 1)) };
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
  } else if (h.t === 'hb') {
    hit.active = Math.max(0, Math.min(14400, parseInt(h.active, 10) || 0));
  } else {
    if (!/^[a-z_]{3,40}$/.test(h.name || '')) { res.status(204).end(); return; }
    hit.name = h.name;
  }
  try {
    const now = Date.now();
    await redis(cfg, '/', ['EVAL', HIT_SCRIPT, '2', 'vz:s:' + hit.sid, 'vz:idx', JSON.stringify(hit), String(now), String(KEEP_MS)]);
    if (Math.random() < 0.01) await redis(cfg, '/', ['ZREMRANGEBYSCORE', 'vz:idx', '-inf', String(now - KEEP_MS)]);
  } catch (e) {
    // A missed hit isn't worth an error for the visitor.
  }
  res.status(204).end();
}

const list = requireAuth(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const cfg = redisConfig();
  if (!cfg) {
    res.status(503).json({ error: 'The visitor log isn’t switched on yet. Connect a free Redis database in Vercel (see the steps on this page).', setup: true });
    return;
  }
  const days = Math.max(1, Math.min(400, parseInt((req.query && req.query.days) || '30', 10) || 30));
  try {
    const ids = (await redis(cfg, '/', ['ZREVRANGEBYSCORE', 'vz:idx', '+inf', String(Date.now() - days * 864e5), 'LIMIT', '0', '20000'])).result || [];
    const sessions = [];
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const vals = (await redis(cfg, '/', ['MGET'].concat(chunk.map((id) => 'vz:s:' + id)))).result || [];
      vals.forEach((raw) => {
        if (!raw) return;
        let s;
        try { s = JSON.parse(raw); } catch { return; }
        if (!Array.isArray(s.page_list)) s.page_list = [];
        if (!s.events || Array.isArray(s.events)) s.events = {};
        s.started_at = new Date(s.started_at).toISOString();
        s.last_seen = new Date(s.last_seen).toISOString();
        sessions.push(s);
      });
    }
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
