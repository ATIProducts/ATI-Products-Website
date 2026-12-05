// api/visitors.js — the site's own visitor log (admin "Visitors" page).
//
// POST (public, sent by /track.js on every page):
//   { t: "pv" | "hb" | "ev", sid, vid, vn, path, ref, utm_*, gclid, active, name }
//   Adds where the visit came from (channel, source), the device, and the
//   visitor's IP and approximate location (from Vercel's own lookup), then
//   saves it to the Marketing Hub database through the "ati-site-visitors"
//   Supabase function.
// GET ?days=30 (admins only) -> { sessions: [...] } for the Visitors page.
//
// Needs one setting in Vercel: ATI_VISITORS_KEY, the same value saved as the
// ATI_VISITORS_KEY secret in Supabase. Without it, visits simply aren't saved.

const { requireAuth } = require('../lib/requireAuth');

const ENDPOINT = process.env.ATI_VISITORS_URL || 'https://npyzrkhwmzotyknhhxxr.supabase.co/functions/v1/ati-site-visitors';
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
  const key = process.env.ATI_VISITORS_KEY;
  const ua = String(req.headers['user-agent'] || '');
  if (!key || BOT_RE.test(ua)) { res.status(204).end(); return; }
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
    await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-ati-key': key },
      body: JSON.stringify(hit),
    });
  } catch (e) {
    // A missed hit isn't worth an error for the visitor.
  }
  res.status(204).end();
}

const list = requireAuth(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const key = process.env.ATI_VISITORS_KEY;
  if (!key) {
    res.status(503).json({ error: 'The visitor log isn’t switched on yet. Add ATI_VISITORS_KEY in Vercel (see the setup steps on this page).', setup: true });
    return;
  }
  const days = Math.max(1, Math.min(400, parseInt((req.query && req.query.days) || '30', 10) || 30));
  const from = new Date(Date.now() - days * 864e5).toISOString();
  const r = await fetch(`${ENDPOINT}?from=${encodeURIComponent(from)}`, { headers: { 'x-ati-key': key } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    res.status(502).json({ error: data.error === 'Not allowed'
      ? 'The visitor log key in Vercel doesn’t match the one in Supabase. Make sure ATI_VISITORS_KEY is the same in both.'
      : (data.error || 'Couldn’t load visitors.') });
    return;
  }
  res.status(200).json({ sessions: data.sessions || [], days });
}, { role: 'admin' });

module.exports = async (req, res) => {
  if (req.method === 'POST') return collect(req, res);
  if (req.method === 'GET') return list(req, res);
  res.status(405).json({ error: 'Method not allowed' });
};
