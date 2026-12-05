# ATI Products &mdash; Site Admin Setup

> The step-by-step **Setup guide** page (with a built-in password and settings
> generator) and the **How-to guide** for day-to-day editing are the easiest
> versions of these instructions. This file is the technical reference.

This adds a password-protected `/admin` page to the site so you (or your boss) can
edit any page and publish new blog posts without coming back through Claude,
copying files, or touching code.

## How it works, in plain terms

Nothing about how the site is hosted changes. It's still the same GitHub repo
that Vercel already watches and redeploys from. The admin panel just adds a
new front door: someone logs in with a password, edits a page or writes a
blog post in the browser, and clicking **Publish** saves that change straight
into your GitHub repo &mdash; the exact same thing that happens when you push a
commit from a laptop. Vercel sees the new commit and rebuilds the live site
automatically, usually within about a minute. There's no database, nothing
extra to pay for, and nothing else to maintain.

This is often called a "git-based CMS" &mdash; the same idea behind tools like
Netlify CMS/Decap CMS, just built specifically for this site so the admin
panel matches your pages exactly.

## What you get

- **`/admin/login.html`** &mdash; a password gate. Nothing behind it is reachable
  without logging in first.
- **`/admin/index.html`** &mdash; the dashboard: a list of every page on the site,
  a list of blog posts, and a **+ New Blog Post** button.
- **Edit any page by clicking on it** &mdash; the page opens looking exactly like
  the live site. Click any heading, sentence, or bullet point and type, like
  a Word document. No code, ever.
- **Bullet lists** &mdash; press Enter in a bullet to add a new one below it, or
  use the "Delete this bullet" button.
- **Change a photo by pasting** &mdash; click any photo, copy the new one from
  anywhere (a website, an email, a text message), and press Ctrl+V (Cmd+V on
  a Mac). No need to save the photo to the computer first. Dragging a photo
  in or browsing for one also works. Photos are automatically resized so
  they load fast.
- **Change where a link goes**, and edit the page's Google title and
  description, from simple buttons and boxes.
- **Write a brand-new blog post** &mdash; a simple form: title, summary, a main
  photo (paste it in), and the article (type it, or paste it from Word or an
  email &mdash; the formatting is cleaned up automatically, and photos can be
  pasted right into the article too). Publishing builds a complete new page
  in the site's existing blog style, adds it to the Blog page, and adds it to
  the sitemap &mdash; all in one step.

## One-time setup (about 15 minutes)

You'll need access to: the GitHub repo for this site, and the Vercel project
it deploys to.

### Step 1 &mdash; Add these files to the repo

Copy everything in this delivered package into the **root** of your existing
GitHub repo, alongside the existing `.html` files:

```
/admin/          (the admin panel itself)
/api/            (the server-side code that talks to GitHub)
/lib/            (shared helper code used by /api)
package.json     (only needed for one setting; see note below)
```

**If you already have a `package.json`** in the repo, don't overwrite it &mdash;
just make sure `"engines": { "node": ">=18.0.0" }` is present somewhere in
it (this admin uses the browser's built-in `fetch`, which needs Node 18+).

You do **not** need a `vercel.json` for this to work. Vercel automatically
treats any `.js` file under `/api` as a serverless function for any project,
static sites included.

### Step 2 &mdash; Create a GitHub access token

The admin needs permission to commit to your repo on your behalf.

1. In GitHub, go to **Settings → Developer settings → Personal access tokens
   → Fine-grained tokens → Generate new token**.
2. Give it a name like `ati-site-admin`.
3. Under **Repository access**, choose **Only select repositories** and pick
   this site's repo.
4. Under **Permissions → Repository permissions**, set **Contents** to
   **Read and write**. Leave everything else as No access.
5. Generate the token and copy it somewhere safe &mdash; GitHub only shows it
   once. This is the value for `GITHUB_TOKEN` below.

(A classic personal access token with the `repo` scope also works, if your
GitHub organization requires that instead.)

### Step 3 &mdash; Choose a password and a session secret

Pick a long, random admin password &mdash; this is what your boss will type in
to log in, so make it something a password manager can generate and store,
not something guessable. You also need a separate random "session secret,"
which is never typed in by anyone; it's just used internally to sign login
sessions securely. Any long random string works &mdash; for example, generate
one at <https://1password.com/password-generator> (32+ characters) or, if
you're comfortable with a terminal, run:

```
openssl rand -base64 32
```

Do this twice: once for `ADMIN_PASSWORD`, once for `SESSION_SECRET`. Keep
them different from each other.

### Step 4 &mdash; Add environment variables in Vercel

In your Vercel project: **Settings → Environment Variables**, add each of
these (Production environment at minimum):

| Variable | Value |
|---|---|
| `GITHUB_TOKEN` | the token from Step 2 |
| `GITHUB_OWNER` | your GitHub username or organization name |
| `GITHUB_REPO` | the repo name (e.g. `ati-products-site`) |
| `GITHUB_BRANCH` | the branch Vercel deploys from (usually `main`) |
| `ADMIN_USERNAME` | whatever you want the login username to be (e.g. `admin`) |
| `ADMIN_PASSWORD` | the password from Step 3 |
| `SESSION_SECRET` | the second random string from Step 3 |

Save, then trigger a redeploy (Vercel usually does this automatically the
next time you push, or you can click **Redeploy** in the Vercel dashboard).

### Step 5 &mdash; Commit and push

Commit the new `/admin`, `/api`, `/lib` folders (and `package.json` if it's
new) and push to the branch Vercel deploys from. Vercel will build and go
live automatically, same as any other change.

### Step 6 &mdash; Log in

Visit `https://www.ati-products.com/admin/login.html`, log in with the
username and password from Step 4, and you're in.

Give your boss the login URL and the password (ideally through a password
manager's secure sharing, not a plain text message or email).

## Using it day to day

**Changing words on a page:** open **Visual Editor** on the left and click the page. The page
opens looking just like the website. Click on the words you want to change
and type. Anything you've changed gets a light yellow highlight so you can
see it. When you're done, click the green **Publish** button at the top (it
shows how many changes you've made). The live site updates within about a
minute. Changed your mind? **Undo All Changes** puts the page back.

**Bullet points:** click a bullet and press **Enter** to add a new bullet
below it. To remove one, click it and use **Delete this bullet** in the
black bar above the page.

**Links:** click on the linked words, then **Change where this link goes**.

**Changing a photo:** click the photo on the page. A box pops up. Copy the
new photo from wherever it is (right-click a photo on a website and choose
"Copy image," or copy one from an email or text), then press **Ctrl+V**
(**Cmd+V** on a Mac). Type a few words describing the photo (this helps
Google), click **Use This Photo**, then **Publish**.

**Google listing:** open **Google search listing** above the page to change
the title and description that show up in Google search results.

**Writing a new blog post:** click **+ New Blog Post**. Fill in the title and
a short summary, paste in a main photo, and type or paste the article. Use
the buttons above the article box for headings, bold, bullet lists, and
links. Click **Publish Post** and it's live in about a minute.

**Color of words:** click on the text, select the words, and pick a color in
the black bar above the page (**More colors** for any color, **Normal** to
go back). With nothing selected, the whole paragraph or heading changes.
Blog posts and new pages have a **Color** button above the article box.

**Adding a page:** click **+ New Page**. Choose **A simple page** (title,
optional line under it, optional main photo, and the text) or **A copy of an
existing page** (same layout as the page you pick, with the new name,
address and Google details swapped in, and fresh search-engine data).
Leave **Add a link to this page in the footer** ticked to add it to the
"Explore" list on every page. The new page, the admin's page list, the
sitemap and all the footer links are saved as **one** GitHub commit, so the
site redeploys once. The page then appears under **Pages** in the Visual Editor,
where it's edited like any other page. Addresses that are already taken, used
by a forwarding rule in `vercel.json`, or reserved (`admin`, `api`, ...) are
refused. Admins can remove a page made this way with **Delete this page**
(also one commit, footer links removed too); original pages can't be
deleted from the admin.

**Logging out:** click **Log Out** top right. Sessions also expire on their
own after 7 days.

### What can't be edited this way

- **The top menu and the footer** appear on every page, so they aren't
  editable from the page editor (changing them on one page would make that
  page different from all the others). New pages can add themselves to the
  footer's "Explore" list; other menu/footer changes go to whoever manages
  the site.
- **Page layout** &mdash; adding a whole new section or moving things around &mdash;
  isn't possible by clicking; that's a design change.
- There's a small **"Advanced: edit code"** link on each page for anyone
  technical. Your boss never needs it.

### How it works behind the scenes

Your pages were each hand-built rather than generated from a template, so
the editor works directly on each page's real code: it finds every piece
of visible text and every photo, lets you edit them in place, and when you
publish, it writes back only what you changed &mdash; leaving everything else
(styling, search-engine data, scripts) exactly as it was. Before delivery,
every one of the 19 pages was verified to come back unchanged after being
opened and saved with no edits. If a sentence you change also appears
word-for-word in the page's hidden search-engine data (for example, an FAQ
question), that copy is updated too.

## Speed and accessibility (PageSpeed Insights)

Every page was tuned to score 100 for Performance and Accessibility in
Google PageSpeed Insights (mobile and desktop):

- **Font:** Inter is served from `/fonts/inter-latin-var.woff2` (no Google
  Fonts request, which used to block the first paint), with a size-matched
  fallback so text doesn't jump when the font arrives.
- **Photos:** each photo has smaller copies (`name-640w.webp` etc.) listed in
  a `srcset`, so phones download a small version. Photos uploaded through
  the admin get their copies made automatically. The header background
  photos have their own compressed `-hdr-` copies and are preloaded.
- **Footer headings** are `h2` (styled the same) so headings go in order,
  and small text colors were adjusted for contrast.
- **vercel.json** sets long browser caching for `/fonts`, `/images` and
  `/downloads`.

Scores can vary by a point or two between PageSpeed runs; that's normal.

## SEO dashboard (SEO, AEO and GEO)

Admins see **SEO dashboard** at the top of the /admin menu. It checks every page of the live site each time it opens and scores it three ways: **SEO** (classic Google search), **AEO** (answer engines and featured answers) and **GEO** (being cited by AI tools like ChatGPT). It also lists every fix in one place under **Recommendations**.

**How to Improve** (the second tab) explains each score in plain English, ranks everything that's costing points by how much it would raise the site average, says why each one matters and how to fix it, and has a button to open each affected page in the editor. Clicking the SEO, AEO or GEO number on the Overview tab jumps there.

In the page editor, admins also get **SEO, AEO and GEO score for this page**. Click **Check this page** to score the page as it would look if you published right now, including unpublished changes, next to its published score.

Two things are kept up to date automatically when you publish a page from the editor: the hidden FAQ data Google reads is rebuilt from the page's visible FAQ, and the page's "last updated" date is set to today (in the sitemap and in the page's data).

The page scores, site audit and internal links work right away with no setup. These parts need a one-time connection to Google:

| Tab or number | Needs |
|---|---|
| Clicks, impressions, Keywords, Rankings, index status | Steps 1 and 2 (Search Console) |
| Speed scores | Step 3 is optional but recommended (without it Google allows only a few a day) |
| Users, sessions, Analytics tab, quote requests and phone taps | Step 4 (Google Analytics) |
| Daily automatic check | Step 5 |

### Step 1: Create a Google service account (about 10 minutes)

A service account is a robot Google login that the dashboard uses to read your data. It can only read.

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and sign in with the Google account that owns Search Console for ati-products.com.
2. At the top, click the project picker, then **New project**. Name it `ATI Website SEO` and click **Create**. Make sure it's selected.
3. Open **APIs and Services**, then **Library**. Search for and **Enable** each of these: **Google Search Console API**, **Google Analytics Data API** and **PageSpeed Insights API**.
4. Open **IAM and Admin**, then **Service Accounts**, then **Create service account**. Name it `ati-seo-dashboard`, click **Create and continue**, skip the optional roles, and click **Done**.
5. Click the new service account, open the **Keys** tab, then **Add key**, **Create new key**, **JSON**, **Create**. A small .json file downloads. Keep it private, it works like a password.
6. Copy the service account's email address (it ends in `.iam.gserviceaccount.com`). You'll need it in steps 2 and 4.
7. In Vercel, open the project, then **Settings**, **Environment Variables**, and add `GOOGLE_SERVICE_ACCOUNT_JSON`. For the value, open the downloaded .json file in Notepad or TextEdit and paste **all** of it.

If Google says key creation is turned off for your organization, a Google Workspace admin has to allow it (the policy is called "Disable service account key creation").

### Step 2: Give it access to Search Console

1. In [Search Console](https://search.google.com/search-console), pick the **ati-products.com** property.
2. Open **Settings**, then **Users and permissions**, then **Add user**.
3. Paste the service account email, choose **Full**, and click **Add**.

The dashboard reads the domain property `sc-domain:ati-products.com`. If your property is the "URL prefix" kind instead, add `GSC_SITE_URL` in Vercel with the value `https://www.ati-products.com/`.

### Step 3: PageSpeed key (optional, recommended)

1. In the same Google Cloud project, open **APIs and Services**, then **Credentials**, then **Create credentials**, **API key**.
2. Click the new key, under **API restrictions** choose **Restrict key** and tick **PageSpeed Insights API**, then **Save**.
3. In Vercel, add `PAGESPEED_API_KEY` with the key as the value.

### Step 4: Google Analytics (visitor counts)

1. Go to [analytics.google.com](https://analytics.google.com). Click **Admin** (the gear), then **Create**, **Property**. Name it `ATI Products website`, set your time zone, and follow the steps.
2. When asked for a data stream, choose **Web**, enter `https://www.ati-products.com`, and click **Create stream**. Copy the **Measurement ID** (it starts with `G-`).
3. In **Admin**, open **Property details** and copy the **Property ID** (a number).
4. In **Admin**, open **Property access management**, click **+**, **Add users**, paste the service account email, choose **Viewer**, and click **Add**.
5. In /admin, open **SEO dashboard**. Under **Connections** at the bottom of the Overview tab, paste the measurement ID and the property ID and click **Save**.

Saving the measurement ID updates one small file on the site (`ga.js`), and the site starts counting visitors about a minute later. It also counts **quote requests** (contact form sent), **phone taps** and **calculator quotes**. Google's tracking script waits until the visitor scrolls or taps (or 8 seconds pass) before it loads, so it doesn't lower the PageSpeed score. To turn tracking off, clear the measurement ID and save.

### Step 5: Daily automatic check

1. In Vercel, add `CRON_SECRET` with any long random text as the value (for example, 40 letters and numbers typed at random).
2. That's it. Every morning Vercel runs the check: it asks Google which pages are indexed and measures the speed of the 3 pages measured longest ago. You'll see the last run on the Overview tab.

### After adding variables

In Vercel, open **Deployments**, click the three dots on the newest one, and choose **Redeploy** so the new variables take effect. Then open the dashboard and click **Refresh**.

### Where the dashboard keeps its data

The first time the dashboard opens, it creates a GitHub branch called **seo-data**. It holds speed results, index checks, tracked keywords, settings and which recommendations were marked done. That branch is never published and has Vercel deployments turned off, so saving dashboard data never rebuilds the website. Please don't delete or merge it. (Deleting it just resets the dashboard's history.)

The dashboard reads the **live** site, so fixes show up on it after they're published.

## Security notes

- The password gate is enforced on the server, not just hidden in the
  browser: every save, publish, and upload action independently checks for
  a valid, signed session before doing anything. Simply knowing the `/admin`
  URL doesn't expose any content or let anyone make changes.
- Session cookies are `HttpOnly` (invisible to page JavaScript) and expire
  automatically after 7 days.
- **Everyone has their own login.** An admin adds people on the
  **People & logins** screen (as an *Editor*, who can edit, or an *Admin*,
  who can also add and remove people). New people get a temporary password
  and choose their own on first login. Every change saved to GitHub records
  who made it, in the commit message and as the commit author.
- **The main admin account** (`ADMIN_USERNAME` / `ADMIN_PASSWORD` in Vercel)
  always works and can't be removed from inside the admin. Treat it as the
  spare key. Changing `ADMIN_PASSWORD` in Vercel (then redeploying) logs that
  account out everywhere.
- **Names.** Anyone can change the name they're shown under on the
  **My account** screen (including the main admin, whose name is saved in
  the encrypted user list; it defaults to "Main admin", or to the optional
  `ADMIN_NAME` Vercel setting). Usernames don't change.
- **Activity log** (admins only). Lists every change made through the
  admin, newest first, with who made it and when, filterable by person.
  There's no separate log to maintain: it reads the GitHub commit history
  through the same `GITHUB_TOKEN`, so it also shows changes made directly
  on GitHub (marked as such). Each entry links to the exact change on
  GitHub.
- **Removing someone or resetting their password** ends their sessions
  immediately, on every computer.
- **The list of people** is stored in the repo as `admin/users.enc.json`,
  encrypted with a key derived from `SESSION_SECRET`, with each password
  additionally scrambled one-way (scrypt). Anyone can download the file, but
  it's unreadable without the secret.
- **Don't change `SESSION_SECRET`.** Doing so locks the list of people
  (only the main admin can log in until either the old secret is put back,
  or the main admin uses **Start a Fresh List** on the People screen and
  re-adds everyone). To log someone out, reset their password or remove them.

## Troubleshooting

- **"The admin isn't set up yet. Missing Vercel setting(s): ..."** &mdash; the
  settings it names aren't set in Vercel, or the project hasn't been
  redeployed since you added them.
- **Login succeeds but every page/post fails to load** &mdash; almost always a
  `GITHUB_TOKEN`, `GITHUB_OWNER`, or `GITHUB_REPO` problem. Double-check the
  token has Contents: Read and write access to the exact repo named in
  `GITHUB_REPO`.
- **"The post template is missing from the repo"** &mdash; the
  `admin/templates/blog-post-template.html` file wasn't included when you
  copied files into the repo in Step 1. Re-copy the `/admin` folder.
  Editing or deleting this template later will change what new blog posts
  look like going forward.
- **"admin/content-manifest.json is missing from the repo"** &mdash; same fix
  as above; re-copy the `/admin` folder. This file is the list of pages
  and posts the admin knows about. Every time a new blog post is
  published, the admin adds an entry to this file automatically so the
  post shows up in the Visual Editor for editing later &mdash; you shouldn't need
  to edit it by hand, but it's a plain JSON file if you ever do.
- **A publish seems to succeed but nothing changes on the live site** &mdash;
  check the Vercel dashboard's Deployments tab; the commit should have
  triggered a new deployment. If it didn't, confirm `GITHUB_BRANCH` matches
  the branch your Vercel project is actually set to deploy from.

## Visitors page (admins)

**Visitors** in the admin lists every visit to the site: when it started, where
it came from (Google, ChatGPT, LinkedIn, an ad, typed in), the landing page,
how many pages and how long they were active, device, approximate location and
IP, whether they sent a quote form, and a 0 to 100 interest score. It comes
from the site's own visitor log, not Google Analytics:

- `/track.js` (loaded by `ga.js` on every page) sends each page view, active
  time and key actions to `/api/visitors`. No cookies. Bots are skipped, and so
  is any browser that has opened the admin (the team's own visits).
- `/api/visitors` adds the channel, device and Vercel's location lookup, and
  saves the visit as one small file per day (`visitors/YYYY-MM-DD.json`) on
  the repo's `seo-data` branch, the same branch the SEO dashboard and monthly
  reports use, which never deploys. It uses the GitHub access the admin
  already has, so there is nothing to set up and no extra service.
- While the GitHub repo is public, the last part of each IP address is hidden
  (for example 73.14.22.x) so full addresses never appear on GitHub. Make the
  repo private to record full addresses from then on.

Because it stores IP addresses and approximate locations, mention visitor
analytics in the site's privacy policy.

## The admin's look and layout

The admin looks and works like the Kinetic Care Group admins, so the same
habits work on every site: a black glass bar across the top with a tab for
each screen (Overview, Visual editor, SEO · GEO · AEO, Visitors,
Competitors, Account), a black heading band on each screen, warm cream
pages, Instrument Serif headings and Inter Tight text, with ATI green where
KCG uses caramel. On phones the tabs fold into a Menu button.

- `admin/index.html` is the frame (the top bar); `admin/theme.css` holds the
  whole look and is loaded after `admin.css` and `seo.css`. The fonts are in
  `admin/fonts/`, served from the site (nothing loads from Google Fonts).
- The Overview shows the live site status, drafts waiting for review, the
  site check and Google's index count, then the tools, Waiting for review,
  Recent changes and the monthly reports.
- Account holds My account, and for admins People & logins and the
  Activity log.

## Drafts and review

Only admins publish. Editors' changes wait as drafts until an admin
publishes them:

- In the Visual editor an editor's button says **Send for Review**; new blog
  posts and new pages from editors are sent for review the same way.
  Admins get **Publish** plus **Save as Draft**.
- Drafts are listed on the Overview under **Waiting for review**. Admins can
  open a page draft in the Visual editor, publish it, or delete it; editors
  can delete their own.
- If the page changed on the live site after a draft was made, publishing
  asks first, so a draft never silently undoes a newer change.
- Drafts are small files on the `seo-data` branch (`drafts/<id>.json`), the
  branch that never deploys, using the GitHub access the admin already has.
  The server enforces the rule: `/api/pages` (PUT and new pages) and
  `/api/posts` refuse editors.

## Competitors (admins)

**Competitors** compares the home pages of up to 8 competitor websites with
ours, with no paid data service: each gets the same checks as our pages
(SEO, AEO and GEO scores, FAQ, structured data, llms.txt, AI crawlers, how
many pages its sitemap lists) plus Google's free mobile PageSpeed test. It
then lists where they're ahead (checks they pass and our home page doesn't,
with how to fix it) and where we're ahead.

- Add the websites under **Your competitor list** and click **Check all
  now**. Each site takes up to a minute (the speed test).
- Checks that only make sense on our own site (links between our pages,
  mentions of "ATI") are left out for every site so the scores compare
  fairly.
- Where competitors rank on Google isn't shown: that needs a paid service.
- Saved in `seo/competitors.json` on the `seo-data` branch.
