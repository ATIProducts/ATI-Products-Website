// lib/drafts.js
//
// Drafts waiting for review. An editor's change (a page edit, a new blog
// post or a new page) isn't published straight away: it's saved here and
// an admin publishes or deletes it from the Overview or the Visual editor.
// Admins can also save their own changes as drafts.
//
// Each draft is one JSON file on the repo's "seo-data" branch (the branch
// that never deploys), through the GitHub access the admin already has:
//   drafts/<id>.json  { id, kind, title, file?, content?, body?, baseSha?, note, by, at }
//     kind "page"      a page edit: the whole edited page in `content`,
//                      `baseSha` = the page's version when editing started
//     kind "post"      a new blog post: what /api/posts needs, in `body`
//     kind "new-page"  a new page: what POST /api/pages needs, in `body`

const { ghRequest } = require('./github');
const { ensureBranch, BRANCH } = require('./seoStore');

const DIR = 'drafts';
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

function slug(s) {
  return String(s || '').toLowerCase().replace(/\.html$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'draft';
}

// One draft per person per page (sending again replaces it); new posts and
// pages are keyed by their title.
function draftId(kind, fileOrTitle, username) {
  return `${kind}-${slug(fileOrTitle)}-${slug(username)}`;
}

function validId(id) {
  return typeof id === 'string' && /^[a-z0-9-]{3,140}$/.test(id);
}

async function readBlob(sha) {
  const b = await ghRequest('GET', `/git/blobs/${sha}`);
  return JSON.parse(Buffer.from(b.content, b.encoding || 'base64').toString('utf8'));
}

async function list() {
  await ensureBranch();
  let entries;
  try {
    entries = await ghRequest('GET', `/contents/${DIR}?ref=${encodeURIComponent(BRANCH)}`);
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
  const files = (Array.isArray(entries) ? entries : []).filter((f) => /\.json$/.test(f.name));
  const out = [];
  for (let i = 0; i < files.length; i += 8) {
    const batch = await Promise.all(files.slice(i, i + 8).map((f) => readBlob(f.sha).catch(() => null)));
    batch.forEach((d) => {
      if (!d || !d.id) return;
      // The list leaves out the page itself (it can be large).
      const { content, body, ...meta } = d;
      if (body && body.slug) meta.slug = body.slug;
      out.push(meta);
    });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

async function read(id) {
  if (!validId(id)) return null;
  await ensureBranch();
  try {
    const f = await ghRequest('GET', `/contents/${enc(`${DIR}/${id}.json`)}?ref=${encodeURIComponent(BRANCH)}`);
    const data = f.content && f.encoding === 'base64' ? JSON.parse(Buffer.from(f.content, 'base64').toString('utf8')) : await readBlob(f.sha);
    return { draft: data, sha: f.sha };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

async function save(draft) {
  await ensureBranch();
  const path = `${DIR}/${draft.id}.json`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await read(draft.id);
    const body = {
      message: `Draft: ${draft.title}`,
      content: Buffer.from(JSON.stringify(draft) + '\n', 'utf8').toString('base64'),
      branch: BRANCH,
    };
    if (cur) body.sha = cur.sha;
    try {
      await ghRequest('PUT', `/contents/${enc(path)}`, body);
      return draft;
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
    }
  }
  throw Object.assign(new Error('Someone saved this draft at the same moment. Please try again.'), { status: 409, expose: true });
}

async function remove(id) {
  const cur = await read(id);
  if (!cur) return false;
  await ghRequest('DELETE', `/contents/${enc(`${DIR}/${id}.json`)}`, { message: `Remove draft: ${cur.draft.title}`, sha: cur.sha, branch: BRANCH });
  return true;
}

module.exports = { list, read, save, remove, draftId, validId };
