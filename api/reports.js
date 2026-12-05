// api/reports.js — the monthly website performance reports (PDFs).
//
// GET                       -> { reports: [{ file, month, label, size }] }, newest first
// GET  ?file=2026-11.pdf    -> the PDF itself (add &download=1 to save it instead of opening it)
// POST { month: "2026-11", dataBase64 }   (admins only) -> saves or replaces that month's PDF
//
// The PDFs live in the "reports/" folder of the SEO dashboard's data branch
// (see lib/seoStore.js), not on the site's own branch, so saving one never
// rebuilds the website and the files are never served as public pages.
// Opening or downloading one goes through this route, which checks the login.

const { requireAuth, currentUser } = require('../lib/requireAuth');
const { ghRequest } = require('../lib/github');
const { ensureBranch, BRANCH } = require('../lib/seoStore');

const FOLDER = 'reports';
const MAX_BYTES = 4 * 1024 * 1024; // Vercel's request limit is 4.5MB, and base64 adds a third
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FILE_RE = /^(\d{4})-(0[1-9]|1[0-2])\.pdf$/;

function label(year, month) {
  return MONTHS[Number(month) - 1] + ' ' + year;
}

function downloadName(year, month) {
  return 'ATI-Products-Website-Report-' + MONTHS[Number(month) - 1] + '-' + year + '.pdf';
}

async function list() {
  await ensureBranch();
  let items;
  try {
    items = await ghRequest('GET', `/contents/${FOLDER}?ref=${encodeURIComponent(BRANCH)}`);
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
  return (Array.isArray(items) ? items : [])
    .map((it) => {
      const m = FILE_RE.exec(it.name);
      if (!m) return null;
      return { file: it.name, month: `${m[1]}-${m[2]}`, label: label(m[1], m[2]), size: it.size };
    })
    .filter(Boolean)
    .sort((a, b) => (a.month < b.month ? 1 : -1));
}

async function send(req, res, file) {
  const m = FILE_RE.exec(file || '');
  if (!m) {
    res.status(400).json({ error: 'That report name isn’t valid.' });
    return;
  }
  await ensureBranch();
  let meta;
  try {
    meta = await ghRequest('GET', `/contents/${FOLDER}/${file}?ref=${encodeURIComponent(BRANCH)}`);
  } catch (e) {
    if (e.status === 404) {
      res.status(404).json({ error: 'That report isn’t there any more.' });
      return;
    }
    throw e;
  }
  // The contents API leaves out files over 1MB, so read the raw file instead.
  const blob = await ghRequest('GET', `/git/blobs/${meta.sha}`);
  const buf = Buffer.from(blob.content, blob.encoding || 'base64');
  const disposition = req.query && req.query.download ? 'attachment' : 'inline';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Content-Disposition', `${disposition}; filename="${downloadName(m[1], m[2])}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.status(200).send(buf);
}

async function save(req, res) {
  const person = req.user || {};
  if (person.role !== 'admin') {
    res.status(403).json({ error: 'Only admins can add reports.' });
    return;
  }
  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = JSON.parse(body || '{}'); } catch { body = {}; }
  }
  const month = String((body && body.month) || '');
  const mm = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!mm) {
    res.status(400).json({ error: 'Pick which month the report is for.' });
    return;
  }
  const b64 = String((body && body.dataBase64) || '').replace(/^data:[^,]*,/, '');
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.slice(0, 5).toString('latin1') !== '%PDF-') {
    res.status(400).json({ error: 'That file isn’t a PDF.' });
    return;
  }
  if (buf.length > MAX_BYTES) {
    res.status(413).json({ error: 'That PDF is over 4 MB. Please save a smaller copy and try again.' });
    return;
  }
  await ensureBranch();
  const file = `${month}.pdf`;
  let sha;
  try {
    sha = (await ghRequest('GET', `/contents/${FOLDER}/${file}?ref=${encodeURIComponent(BRANCH)}`)).sha;
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  const actor = (currentUser && currentUser()) || person;
  const what = label(mm[1], mm[2]);
  const putBody = {
    message: `${sha ? 'Replace' : 'Add'} monthly report: ${what}${actor && actor.name ? ` (by ${actor.name})` : ''}`,
    content: buf.toString('base64'),
    branch: BRANCH,
  };
  if (sha) putBody.sha = sha;
  await ghRequest('PUT', `/contents/${FOLDER}/${file}`, putBody);
  res.status(200).json({ ok: true, replaced: !!sha, report: { file, month, label: what, size: buf.length } });
}

module.exports = requireAuth(async (req, res) => {
  try {
    if (req.method === 'GET') {
      if (req.query && req.query.file) return await send(req, res, String(req.query.file));
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).json({ reports: await list() });
      return;
    }
    if (req.method === 'POST') return await save(req, res);
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    res.status(e.status && e.status < 500 ? e.status : 502).json({ error: e.message || 'Something went wrong.' });
  }
});
