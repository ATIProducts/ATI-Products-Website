// admin/admin.js
//
// Plain vanilla JS for the /admin dashboard — no build step, no framework,
// no outside scripts. The page-editing engine lives in editor-core.js
// (window.CMS); this file is the screens and buttons around it.

(function () {
  'use strict';

  var CMS = window.CMS;
  var mainEl = document.getElementById('main');
  var pagesListEl = document.getElementById('pages-list');
  var postsListEl = document.getElementById('posts-list');
  var sidebarEl = document.getElementById('sidebar');

  var IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var PASTE_KEYS = IS_MAC ? '⌘V' : 'Ctrl+V';

  var state = {
    pages: [],
    // Set by whichever screen is open; returns true if it has unpublished work.
    hasUnsaved: function () { return false; },
    // Set by screens that want to catch pasted photos anywhere on the screen.
    onGlobalPaste: null,
  };

  // ---------- auth ----------

  function checkAuthOrRedirect() {
    return fetch('/api/me')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data.authenticated) {
          window.location.href = '/admin/login.html';
          return false;
        }
        state.me = data.user;
        return true;
      })
      .catch(function () {
        window.location.href = '/admin/login.html';
        return false;
      });
  }

  document.getElementById('logout-btn').addEventListener('click', function () {
    if (!confirmLeave()) return;
    state.hasUnsaved = function () { return false; };
    fetch('/api/logout', { method: 'POST' }).then(function () {
      window.location.href = '/admin/login.html';
    });
  });

  window.addEventListener('beforeunload', function (e) {
    if (state.hasUnsaved()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  function confirmLeave() {
    if (!state.hasUnsaved()) return true;
    return window.confirm('You have changes that haven’t been published yet. Leave without publishing them?');
  }

  // ---------- helpers ----------

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (key) {
      if (key === 'class') node.className = attrs[key];
      else if (key === 'html') node.innerHTML = attrs[key];
      else if (key.indexOf('on') === 0 && typeof attrs[key] === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), attrs[key]);
      } else {
        node.setAttribute(key, attrs[key]);
      }
    });
    (children || []).forEach(function (child) {
      if (child == null) return;
      if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    });
    return node;
  }

  function setActiveNav(button) {
    Array.prototype.forEach.call(sidebarEl.querySelectorAll('.nav-item'), function (b) {
      b.classList.remove('active');
    });
    // Pages, posts and "new" screens live inside the Visual editor; Monthly
    // reports open from the Overview; People and Activity from Account.
    if (button && button.closest('#editor-items')) button = document.getElementById('editor-nav');
    if (button && button.closest('#more-items')) {
      button = document.getElementById(button.getAttribute('data-view') === 'reports' ? 'welcome-nav' : 'account-nav')
        || document.querySelector('[data-view="welcome"]');
    }
    if (button) button.classList.add('active');
    Array.prototype.forEach.call(sidebarEl.querySelectorAll('.abar__link'), function (b) {
      if (b.classList.contains('active')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    syncMenu();
  }

  // Phones and small tablets: the bar's tabs fold into a Menu button that
  // opens a full-width list with big tap targets (same as the KCG admins).
  var menuBtn = null, menuSheet = null;
  function syncMenu() {
    if (!menuSheet) return;
    var here = sidebarEl.querySelector('.abar__link.active');
    menuBtn.querySelector('.abar__here').textContent = here ? here.textContent : 'Menu';
    Array.prototype.forEach.call(menuSheet.querySelectorAll('[data-for]'), function (c) {
      var orig = document.getElementById(c.getAttribute('data-for'));
      c.hidden = !orig || orig.hidden;
      if (orig && orig.classList.contains('active')) c.setAttribute('aria-current', 'page'); else c.removeAttribute('aria-current');
    });
  }
  function buildMenu() {
    var bar = document.querySelector('header.abar');
    menuBtn = el('button', { type: 'button', class: 'abar__menu', 'aria-expanded': 'false', 'aria-controls': 'abar-sheet',
      html: '<span class="abar__here">Menu</span><span class="abar__burger" aria-hidden="true"><i></i><i></i><i></i></span><span class="abar__sr">Open the admin menu</span>' }, []);
    menuSheet = el('nav', { id: 'abar-sheet', class: 'abar__sheet', 'aria-label': 'Site admin' }, []);
    menuSheet.hidden = true;
    Array.prototype.forEach.call(sidebarEl.querySelectorAll(':scope > .abar__link'), function (b, i) {
      if (b.tagName === 'A') { var a = b.cloneNode(true); a.className = 'abar__sheet-link'; menuSheet.appendChild(a); return; }
      if (!b.id) b.id = 'abar-tab-' + i;
      menuSheet.appendChild(el('button', { type: 'button', class: 'abar__sheet-link', 'data-for': b.id, onClick: function () { b.click(); } }, [b.textContent]));
    });
    menuSheet.appendChild(el('button', { type: 'button', class: 'abar__sheet-out', onClick: function () { document.getElementById('logout-btn').click(); } }, ['Log out']));
    bar.appendChild(menuBtn);
    document.body.appendChild(menuSheet);
    function set(open) {
      menuBtn.setAttribute('aria-expanded', String(open));
      menuSheet.hidden = !open;
      document.documentElement.classList.toggle('abar-open', open);
    }
    menuBtn.addEventListener('click', function () { set(menuSheet.hidden); });
    menuSheet.addEventListener('click', function (e) { if (e.target === menuSheet || (e.target.closest && e.target.closest('a,button'))) set(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menuSheet.hidden) { set(false); menuBtn.focus(); } });
    if (window.matchMedia) window.matchMedia('(min-width: 901px)').addEventListener('change', function (m) { if (m.matches) set(false); });
    syncMenu();
  }

  // Account, People & logins and Activity log share one tab in the bar.
  function accountTabs(current) {
    if ((state.me || {}).role !== 'admin') return el('div', {}, []);
    return el('div', { class: 'ad-subtabs', role: 'tablist', 'aria-label': 'Account' }, [['account', 'My account'], ['people', 'People & logins'], ['activity', 'Activity log']].map(function (t) {
      return el('button', { type: 'button', role: 'tab', class: 'ad-subtab' + (t[0] === current ? ' is-on' : ''), 'aria-selected': t[0] === current ? 'true' : 'false',
        onClick: function () { if (t[0] !== current) document.querySelector('[data-view="' + t[0] + '"]').click(); } }, [t[1]]);
    }));
  }

  // The black heading band at the top of each screen (like the KCG admins).
  function band(eyebrow, title, sub, extra) {
    return el('section', { class: 'ad-band' }, [el('div', { class: 'ad-band-in' }, [
      el('div', {}, [
        eyebrow ? el('p', { class: 'ad-eyebrow' }, [eyebrow]) : null,
        el('h1', {}, [title]),
        sub ? el('p', { class: 'ad-band-sub' }, [sub]) : null,
      ]),
      extra || null,
    ])]);
  }

  // Remembers which screen is open in the address (#seo/pages, #page/about.html)
  // so a browser refresh comes back to the same place.
  function setRoute(route) {
    try { history.replaceState(null, '', route ? '#' + route : location.pathname + location.search); } catch (e) {}
  }

  function showMessage(container, text, kind) {
    container.innerHTML = '';
    var box = el('div', { class: kind === 'error' ? 'error-msg' : 'success-msg' }, [text]);
    container.appendChild(box);
    return box;
  }

  var toastTimer = null;
  function toast(text) {
    var t = document.getElementById('cms-toast');
    if (!t) {
      t = el('div', { id: 'cms-toast', class: 'toast' });
      document.body.appendChild(t);
    }
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  function apiJson(url, options) {
    return fetch(url, options).then(function (res) {
      if (res.status === 401) {
        state.hasUnsaved = function () { return false; };
        window.location.href = '/admin/login.html';
        throw new Error('Your login expired. Please log in again.');
      }
      return res.json().then(function (data) {
        if (!res.ok) {
          var err = new Error(data.error || 'Something went wrong.');
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  }

  function uploadPhoto(photo, nameHint) {
    return apiJson('/api/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: CMS.slugify(nameHint) + '.' + photo.ext,
        dataBase64: photo.dataUrl,
      }),
    }).then(function (data) { return data.path; });
  }

  // ---------- responsive photos ----------
  //
  // Phones shouldn't download a 1920px photo to show it 400px wide. Every
  // uploaded photo also gets smaller copies (480, 800 and 1200 pixels wide,
  // when the photo is bigger than that), and the page lists them all in a
  // "srcset" so each visitor's browser picks the right size. Keeps the
  // PageSpeed score up when photos are swapped later.

  var RESPONSIVE_WIDTHS = [480, 800, 1200];

  function loadImage(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('That photo couldn’t be read.')); };
      img.src = dataUrl;
    });
  }

  function resizedCopy(img, w, ext) {
    var h = Math.round(img.naturalHeight * w / img.naturalWidth);
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (ext !== 'webp') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(img, 0, 0, w, h);
    return { dataUrl: canvas.toDataURL(ext === 'webp' ? 'image/webp' : 'image/jpeg', 0.78), ext: ext, width: w, height: h };
  }

  // Resolves to { src, srcset, width, height }.
  function uploadResponsive(photo, nameHint) {
    return loadImage(photo.dataUrl).then(function (img) {
      var W = img.naturalWidth;
      var H = img.naturalHeight;
      return uploadPhoto(photo, nameHint).then(function (mainPath) {
        var parts = [];
        var chain = Promise.resolve();
        RESPONSIVE_WIDTHS.filter(function (w) { return W > w * 1.15; }).forEach(function (w) {
          chain = chain.then(function () {
            return uploadPhoto(resizedCopy(img, w, photo.ext), nameHint + '-' + w + 'w').then(function (p) {
              parts.push(p + ' ' + w + 'w');
            });
          });
        });
        return chain.then(function () {
          parts.push(mainPath + ' ' + W + 'w');
          return { src: mainPath, srcset: parts.length > 1 ? parts.join(', ') : '', width: W, height: H };
        });
      });
    });
  }

  // Any paste on the dashboard goes to whichever screen asked for it.
  document.addEventListener('paste', function (e) {
    if (typeof state.onGlobalPaste === 'function') state.onGlobalPaste(e);
  });

  // ---------- photo drop zone (paste / drag / browse) ----------
  //
  // Used for the blog post main photo and for replacing photos on pages.
  // onPhoto receives { dataUrl, ext, width, height } already resized.

  function createPhotoZone(opts) {
    var preview = el('img', { class: 'photo-zone-img', alt: '' });
    var label = el('div', { class: 'photo-zone-label' }, [
      el('strong', {}, ['Paste a photo here']),
      el('span', {}, [' — copy any photo, then press ' + PASTE_KEYS + '. You can also drag one in, or ']),
      el('u', {}, ['browse your computer']),
      el('span', {}, ['.']),
    ]);
    var status = el('div', { class: 'photo-zone-status' });
    var fileInput = el('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    var zone = el('div', { class: 'photo-zone', tabindex: '0', role: 'button', 'aria-label': 'Paste, drop, or choose a photo' }, [
      preview, label, status, fileInput,
    ]);

    if (opts.initialSrc) {
      preview.src = opts.initialSrc;
      zone.classList.add('has-photo');
    }

    function take(file) {
      if (!file) return;
      status.textContent = 'Getting the photo ready…';
      CMS.compressImage(file).then(function (photo) {
        preview.src = photo.dataUrl;
        zone.classList.add('has-photo');
        status.textContent = 'Photo ready. It will be uploaded when you publish.';
        opts.onPhoto(photo);
      }).catch(function (err) {
        status.textContent = err.message;
      });
    }

    zone.addEventListener('click', function () { fileInput.click(); });
    zone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });
    fileInput.addEventListener('change', function () { take(fileInput.files && fileInput.files[0]); });
    zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('dragging'); });
    zone.addEventListener('dragleave', function () { zone.classList.remove('dragging'); });
    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('dragging');
      var file = CMS.imageFromDataTransfer(e.dataTransfer);
      if (file) take(file);
      else status.textContent = 'That wasn’t a photo — try dragging an image file.';
    });

    return {
      el: zone,
      // Returns true if the paste contained a photo (and took it).
      handlePaste: function (e) {
        var file = CMS.imageFromDataTransfer(e.clipboardData);
        if (!file) return false;
        e.preventDefault();
        take(file);
        return true;
      },
    };
  }

  // ---------- text colors ----------

  var TEXT_COLORS = [
    ['ATI green', '#00703a'], ['Dark green', '#005f30'], ['Light green (for dark backgrounds)', '#9fe8bd'],
    ['Black', '#0d1117'], ['Dark gray', '#3d4450'], ['Gray', '#5e6876'],
    ['Orange', '#c2410c'], ['Red', '#b91c1c'], ['Blue', '#1d4ed8'], ['White (for dark backgrounds)', '#ffffff'],
  ];

  // A row of color swatches + "More colors" + "Normal".
  // onPick(color) gets '#rrggbb', or null for "back to normal".
  function createColorPalette(opts) {
    var keep = function (e) { e.preventDefault(); }; // don't steal the text selection
    var swatches = TEXT_COLORS.map(function (c) {
      return el('button', {
        type: 'button', class: 'swatch', title: c[0], 'aria-label': 'Color: ' + c[0],
        style: 'background:' + c[1], onMousedown: keep,
        onClick: function () { opts.onPick(c[1]); },
      });
    });
    var custom = el('input', { type: 'color', value: '#00703a', 'aria-label': 'Pick any color' });
    custom.addEventListener('change', function () { opts.onPick(custom.value); });
    var more = el('label', { class: 'swatch-more', title: 'Pick any color' }, [custom, el('span', {}, ['More colors'])]);
    var normal = el('button', { type: 'button', class: 'swatch-normal', onMousedown: keep, onClick: function () { opts.onPick(null); } }, ['Normal']);
    return el('div', { class: 'color-palette' + (opts.dark ? ' color-palette-dark' : '') }, [
      el('span', { class: 'color-palette-label' }, [opts.label || 'Text color:']),
    ].concat(swatches, [more, normal]));
  }

  // ---------- sidebar ----------

  function loadPagesList() {
    return apiJson('/api/pages').then(function (data) {
      state.pages = data.pages || [];
      renderSidebarLists();
    });
  }

  function renderSidebarLists() {
    pagesListEl.innerHTML = '';
    postsListEl.innerHTML = '';
    state.pages.forEach(function (page) {
      var btn = el('button', {
        class: 'nav-item',
        onClick: function () {
          if (!confirmLeave()) return;
          setActiveNav(btn);
          setRoute('page/' + encodeURIComponent(page.file));
          renderPageEditor(page);
        },
      }, [page.title]);
      if (page.group === 'Blog Posts') postsListEl.appendChild(btn);
      else pagesListEl.appendChild(btn);
    });
  }

  document.querySelector('[data-view="welcome"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('welcome');
    renderWelcome();
  });
  document.querySelector('[data-view="editor"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('editor');
    renderEditorHome();
  });
  document.querySelector('[data-view="new-post"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('new-post');
    renderNewPostForm();
  });
  document.querySelector('[data-view="new-page"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('new-page');
    renderNewPageForm();
  });
  document.querySelector('[data-view="account"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('account');
    renderAccount(false);
  });
  document.querySelector('[data-view="people"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('people');
    renderPeople();
  });
  document.querySelector('[data-view="seo"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    if (!/^#seo(\/|$)/.test(location.hash)) setRoute('seo');
    resetScreen();
    mainEl.classList.add('main-wide');
    window.ATISEO.render(mainEl);
  });
  document.querySelector('[data-view="visitors"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('visitors');
    resetScreen();
    mainEl.classList.add('main-wide');
    window.ATIVisitors.render(mainEl);
  });
  document.querySelector('[data-view="competitors"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('competitors');
    resetScreen();
    mainEl.classList.add('main-wide');
    window.ATICompetitors.render(mainEl);
  });
  document.querySelector('[data-view="listings"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('listings');
    resetScreen();
    mainEl.classList.add('main-wide');
    window.ATIListings.render(mainEl);
  });
  document.querySelector('[data-view="reports"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('reports');
    renderReports();
  });
  document.querySelector('[data-view="activity"]').addEventListener('click', function (e) {
    if (!confirmLeave()) return;
    setActiveNav(e.currentTarget);
    setRoute('activity');
    renderActivity();
  });

  function resetScreen() {
    state.hasUnsaved = function () { return false; };
    state.onGlobalPaste = null;
    mainEl.innerHTML = '';
    mainEl.classList.remove('main-wide');
    mainEl.classList.remove('main-overview');
  }

  // ---------- welcome (Overview) ----------

  var OV_ICONS = {
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    chart: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
    people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    bars: '<path d="M6 20V10"/><path d="M12 20V4"/><path d="M18 20v-7"/><path d="M3 20h18"/>',
    post: '<path d="M14 3v5h5"/><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M8 13h8M8 17h5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  };
  function ovIcon(name) {
    return el('span', { class: 'ov-ic', 'aria-hidden': 'true', html: '<svg viewBox="0 0 24 24">' + OV_ICONS[name] + '</svg>' }, []);
  }
  function ovAgo(iso) {
    if (!iso) return '';
    var sec = (Date.now() - new Date(iso).getTime()) / 1000;
    if (sec < 90) return 'just now';
    if (sec < 3600) return Math.round(sec / 60) + ' min ago';
    if (sec < 86400) { var h = Math.round(sec / 3600); return h + (h === 1 ? ' hour ago' : ' hours ago'); }
    var d = Math.round(sec / 86400);
    return d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : new Date(iso).toLocaleDateString();
  }
  var KIND_LABEL = { page: 'Page edit', post: 'New blog post', 'new-page': 'New page' };

  // Waiting for review: one row per draft, with what each person may do.
  function draftRows(drafts, onChange) {
    var me = state.me || {};
    var isAdmin = me.role === 'admin';
    if (!drafts.length) return [el('li', { class: 'muted' }, ['Nothing waiting. New edits from editors show up here for an admin to publish.'])];
    return drafts.map(function (d) {
      var msg = el('span', { class: 'muted small' }, []);
      var actions = el('div', { class: 'ov-row-actions' }, []);
      if (d.kind === 'page') actions.appendChild(el('button', { class: 'btn-sm', type: 'button', onClick: function () { openDraft(d); } }, ['Open']));
      if (isAdmin) {
        actions.appendChild(el('button', { class: 'btn-sm btn-pub', type: 'button', onClick: function (e) {
          var btn = e.currentTarget;
          if (!window.confirm('Publish “' + d.title + '” to the live website now?')) return;
          btn.disabled = true; msg.textContent = 'Publishing…';
          publishDraft(d).then(function (r) { if (r) { msg.textContent = 'Published. The site updates in about a minute.'; setTimeout(onChange, 1200); } else { btn.disabled = false; msg.textContent = ''; } })
            .catch(function (err) { btn.disabled = false; msg.textContent = err.message; });
        } }, ['Publish']));
      }
      if (isAdmin || (d.by && d.by.username === me.username)) {
        actions.appendChild(el('button', { class: 'btn-sm btn-quiet', type: 'button', onClick: function () {
          if (!window.confirm('Delete the draft “' + d.title + '”? The live site is not changed.')) return;
          deleteDraft(d.id).then(onChange).catch(function (err) { msg.textContent = err.message; });
        } }, ['Delete']));
      }
      return el('li', {}, [
        el('div', { class: 'ov-row' }, [
          el('div', {}, [
            el('span', { class: 'tag tag-review' }, [KIND_LABEL[d.kind] || 'Draft']),
            el('strong', {}, [d.title]),
            el('br', {}, []),
            el('span', { class: 'muted small' }, ['Sent ' + ovAgo(d.at) + (d.by ? ' by ' + d.by.name : '') + (d.note ? ' · “' + d.note + '”' : '')]),
          ]),
          actions,
        ]),
        msg,
      ]);
    });
  }

  function renderWelcome() {
    resetScreen();
    mainEl.classList.add('main-overview');
    var me = state.me || {};
    var isAdmin = me.role === 'admin';
    var first = String(me.name || me.username || '').trim().split(/\s+/)[0];
    var hr = new Date().getHours();
    function go(view) { var b = document.querySelector('[data-view="' + view + '"]'); if (b) b.click(); }

    function stat(label, view) {
      var value = el('b', { class: 'ov-loading' }, ['…']);
      var detail = el('span', { class: 'd' }, []);
      var card = el(view ? 'button' : 'div', view ? { class: 'ov-stat ov-stat-link', type: 'button', onClick: function () { go(view); } } : { class: 'ov-stat' }, [
        el('span', { class: 'lbl' }, [label]), value, detail,
      ]);
      card.set = function (v, d) { value.classList.remove('ov-loading'); value.textContent = v; detail.textContent = d || ''; };
      return card;
    }
    var dot = el('span', { class: 'dot' }, []);
    var chip = el('span', {}, ['Checking the live site…']);
    var live = stat('Live site', isAdmin ? 'activity' : null);
    var waiting = stat('Waiting for review');
    var check = stat('Site check', 'seo');
    var google = stat('Pages on Google', 'seo');

    mainEl.appendChild(el('section', { class: 'ov-hero' }, [
      el('img', { src: '/images/ati-products-homepage-hero-construction-site.webp', alt: '', width: '1200', height: '800' }, []),
      el('div', { class: 'ov-in' }, [
        el('div', { class: 'ov-top' }, [
          el('div', {}, [
            el('p', { class: 'ov-eyebrow' }, ['ATI Products · site admin']),
            el('h1', {}, ['Good ' + (hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening') + (first ? ', ' : ''), first ? el('em', {}, [first]) : null]),
            el('p', { class: 'lead' }, [isAdmin
              ? 'Everything for ati-products.com in one place: edit pages, review drafts and see how the site is doing.'
              : 'Everything for ati-products.com in one place: edit pages and write blog posts. An admin reviews and publishes your changes.']),
          ]),
          el('span', { class: 'ov-live', role: 'status' }, [dot, chip]),
        ]),
        el('div', { class: 'ov-stats', 'aria-label': 'Site status' }, isAdmin ? [live, waiting, check, google] : [live, waiting]),
      ]),
    ]));

    var tools = isAdmin ? [
      ['editor', 'Visual editor', 'Click words and photos right on the page to change them, then publish or save a draft.', 'edit'],
      ['seo', 'SEO · GEO · AEO', 'Page scores, Google searches, which pages are indexed, page speed and what to fix next.', 'chart'],
      ['visitors', 'Visitors', 'Every visit, day by day: where it came from, landing pages, cities, devices and quote requests.', 'people'],
      ['competitors', 'Competitors', 'Other access stair and scaffolding sites checked against ours: scores, speed and what they do that we don’t.', 'bars'],
      ['listings', 'Get listed', 'Directories and sites to list ATI on, so more sites link to us. Each listing is checked for our link every day.', 'post'],
    ] : [
      ['editor', 'Visual editor', 'Click words and photos right on the page to change them, then send them for review.', 'edit'],
      ['new-post', 'New blog post', 'Type a title and the article, paste in a photo and send it for review.', 'post'],
      ['listings', 'Get listed', 'Directories and sites to list ATI on, with what each one asks for and the steps.', 'chart'],
      ['account', 'My account', 'Change your name or password.', 'user'],
    ];
    var draftsList = el('ul', { class: 'list' }, [el('li', { class: 'muted' }, ['Loading…'])]);
    var recentList = el('ul', { class: 'list' }, [el('li', { class: 'muted' }, ['Loading…'])]);
    var reportsList = el('ul', { class: 'list' }, [el('li', { class: 'muted' }, ['Loading…'])]);

    var body = el('div', { class: 'ov' }, [
      el('h2', { class: 'ov-h2' }, ['Your ', el('em', {}, ['tools'])]),
      el('section', { class: 'ov-tools' }, tools.map(function (t) {
        return el('button', { class: 'ov-tool', type: 'button', onClick: function () { go(t[0]); } }, [
          ovIcon(t[3]), el('strong', {}, [t[1]]), el('span', { class: 't' }, [t[2]]), el('em', {}, ['Open']),
        ]);
      })),
      el('div', { class: 'ov-cols' + (isAdmin ? '' : ' ov-cols-one') }, [
        el('section', { class: 'ov-panel' }, [el('h2', {}, ['Waiting for review']), draftsList]),
        isAdmin ? el('section', { class: 'ov-panel' }, [el('h2', {}, ['Recent changes']), recentList,
          el('button', { class: 'btn', type: 'button', onClick: function () { go('activity'); } }, ['Full activity log'])]) : null,
      ]),
      el('section', { class: 'ov-panel ov-reports' }, [
        el('h2', {}, ['Monthly reports']),
        el('p', { class: 'muted small' }, ['The website performance report, one PDF per month. A new one is added early each month.']),
        reportsList,
        isAdmin ? el('button', { class: 'btn btn-ghost', type: 'button', onClick: function () { go('reports'); } }, ['Upload or replace a report']) : null,
      ]),
      el('section', { class: 'ov-howto' }, [
        el('h2', { class: 'ov-h2 ov-h2-sm' }, ['Quick ', el('em', {}, ['how-tos'])]),
        el('div', { class: 'ov-tips' }, [
          ['Change words on a page', 'Open a page in the Visual editor, click on any sentence, heading or bullet point and type, just like a Word document.'],
          ['Change a photo', 'Click on any photo on a page. Then copy the new photo from anywhere (a website, an email, a text) and press ' + PASTE_KEYS + '.'],
          ['Send for review', isAdmin ? 'Use “Save as draft” to park a change without publishing it. Drafts from editors wait above until you publish them.' : 'Click “Send for review” when you’re done. An admin publishes it, usually the same day.'],
          ['Write a blog post', 'In the Visual editor, click “+ New Blog Post,” type a title and the article and paste in a photo. It’s added to the Blog page for you.'],
        ].map(function (t) { return el('div', { class: 'ov-tip' }, [el('h3', {}, [t[0]]), el('p', {}, [t[1]])]); })),
      ]),
    ]);
    mainEl.appendChild(body);

    var screen = mainEl.firstChild;
    function still() { return mainEl.contains(screen); }

    function loadDrafts() {
      return apiJson('/api/pages?drafts=1').then(function (d) {
        if (!still()) return;
        var list = d.drafts || [];
        draftsList.innerHTML = '';
        draftRows(list, function () { if (still()) loadDrafts(); }).forEach(function (li) { draftsList.appendChild(li); });
        waiting.set(list.length ? list.length + (list.length === 1 ? ' draft' : ' drafts') : 'Nothing waiting',
          list.length ? (isAdmin ? 'Ready for you to review and publish.' : 'An admin will publish them.') : 'Every change is live.');
      }).catch(function (err) { if (still()) { draftsList.innerHTML = ''; draftsList.appendChild(el('li', { class: 'muted' }, ['Couldn’t load drafts: ' + err.message])); waiting.set('Unknown', ''); } });
    }
    loadDrafts();

    apiJson('/api/reports').then(function (d) {
      if (!still()) return;
      var list = d.reports || [];
      reportsList.innerHTML = '';
      if (!list.length) { reportsList.appendChild(el('li', { class: 'muted' }, ['No reports yet.'])); return; }
      list.slice(0, 6).forEach(function (r) {
        reportsList.appendChild(el('li', {}, [el('div', { class: 'rep' }, [
          el('strong', {}, [r.label]),
          el('a', { class: 'btn-sm', href: '/api/reports?file=' + encodeURIComponent(r.file), target: '_blank', rel: 'noopener' }, ['Open PDF']),
        ])]));
      });
    }).catch(function () { if (still()) { reportsList.innerHTML = ''; reportsList.appendChild(el('li', { class: 'muted' }, ['Couldn’t load the reports.'])); } });

    if (!isAdmin) {
      chip.textContent = 'Live site is online'; dot.className = 'dot ok'; live.set('Online', 'Changes go live after an admin publishes them.');
      return;
    }

    apiJson('/api/seo?view=live').then(function (d) {
      if (!still()) return;
      var m = {
        success: ['ok', 'Live site is up to date', 'Up to date', 'Latest change went live ' + ovAgo(d.liveAt || d.committedAt) + '.'],
        pending: ['wait', 'Updating the live site', 'Updating', 'The newest change is going live now (about a minute).'],
        failure: ['bad', 'Last update didn’t go live', 'Update failed', 'The newest change didn’t go live; the site still shows the version before it.'],
        error: ['bad', 'Last update didn’t go live', 'Update failed', 'The newest change didn’t go live; the site still shows the version before it.'],
      }[d.state] || ['ok', 'Live site is online', 'Online', d.committedAt ? 'Last change ' + ovAgo(d.committedAt) + '.' : ''];
      dot.className = 'dot ' + m[0]; chip.textContent = m[1]; live.set(m[2], m[3]);
    }).catch(function () { if (still()) { chip.textContent = 'Live site status unknown'; live.set('Unknown', ''); } });

    apiJson('/api/activity?page=1').then(function (d) {
      if (!still()) return;
      var list = (d.entries || []).slice(0, 6);
      recentList.innerHTML = '';
      if (!list.length) { recentList.appendChild(el('li', { class: 'muted' }, ['No changes yet.'])); return; }
      list.forEach(function (e) {
        recentList.appendChild(el('li', {}, [e.action + (e.detail ? ': ' + e.detail : ''), el('br', {}, []),
          el('span', { class: 'muted small' }, [ovAgo(e.when) + (e.who ? ' · ' + e.who : '')])]));
      });
    }).catch(function () { if (still()) { recentList.innerHTML = ''; recentList.appendChild(el('li', { class: 'muted' }, ['Couldn’t load recent changes.'])); } });

    apiJson('/api/seo?view=core').then(function (c) {
      if (!still()) return;
      var sm = c.summary || {};
      var open = (c.recs || []).filter(function (r) { return r.status === 'open'; });
      var urgent = open.filter(function (r) { return r.severity === 'critical' || r.severity === 'high'; });
      var vals = [sm.seo, sm.aeo, sm.geo].filter(function (x) { return x != null; });
      var avg = vals.length ? Math.round(vals.reduce(function (a, b) { return a + b; }, 0) / vals.length) : null;
      check.set(urgent.length ? urgent.length + ' to fix' : 'No problems',
        (sm.scored || 0) + ' pages checked' + (avg != null ? ', average score ' + avg : '') + ', ' + open.length + (open.length === 1 ? ' suggestion.' : ' suggestions.'));
      var at = c.runs && c.runs.index && c.runs.index.at;
      if (sm.indexChecked) google.set(sm.indexed + ' of ' + sm.indexChecked, 'Indexed as of ' + ovAgo(at) + '. Details in the SEO dashboard.');
      else google.set('Not checked', 'Run an index check in the SEO dashboard.');
    }).catch(function () { if (still()) { check.set('Unknown', 'Couldn’t run the check right now.'); google.set('Unknown', ''); } });
  }

  // ---------- drafts ----------

  function deleteDraft(id) {
    return apiJson('/api/pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'draft-delete', id: id }) });
  }
  // Publishes a draft. If the page changed on the live site after the draft
  // was made, asks before overwriting. Resolves null if the person said no.
  function publishDraft(d, force) {
    return apiJson('/api/pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'draft-publish', id: d.id, force: !!force }) })
      .catch(function (err) {
        if (err.data && err.data.code === 'changed' && !force) {
          if (!window.confirm(err.message + '\n\nPublish the draft anyway? It replaces the newer version of the page.')) return null;
          return publishDraft(d, true);
        }
        throw err;
      });
  }
  function saveDraft(payload) {
    return apiJson('/api/pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: 'draft-save' }, payload)) });
  }
  function openDraft(d) {
    var page = (state.pages || []).filter(function (p) { return p.file === d.file; })[0] || { file: d.file, title: d.title };
    if (!confirmLeave()) return;
    setActiveNav(document.getElementById('editor-nav'));
    setRoute('page/' + encodeURIComponent(page.file));
    renderPageEditor(page, d.id);
  }

  // ---------- Visual Editor home: every page and post ----------

  function renderEditorHome() {
    resetScreen();
    mainEl.appendChild(band('Visual editor', 'Every page and post', 'Pick a page or blog post to edit it right on the page, or start a new one.' + ((state.me || {}).role === 'admin' ? '' : ' Your changes go to an admin for review before they go live.')));
    function go(view) { document.querySelector('[data-view="' + view + '"]').click(); }
    mainEl.appendChild(el('div', { class: 've-actions' }, [
      el('button', { class: 'btn btn-primary', type: 'button', onClick: function () { go('new-page'); } }, ['+ New Page']),
      el('button', { class: 'btn btn-primary', type: 'button', onClick: function () { go('new-post'); } }, ['+ New Blog Post']),
    ]));
    var search = el('input', { type: 'search', class: 've-search', placeholder: 'Find a page or post…', 'aria-label': 'Find a page or post' });
    mainEl.appendChild(search);
    var host = el('div', {});
    mainEl.appendChild(host);

    function open(page) {
      if (!confirmLeave()) return;
      setActiveNav(document.getElementById('editor-nav'));
      setRoute('page/' + encodeURIComponent(page.file));
      renderPageEditor(page);
    }
    function section(title, list) {
      if (!list.length) return null;
      return el('div', { class: 'card ve-card' }, [
        el('h2', { class: 'card-title' }, [title + ' (' + list.length + ')']),
        el('div', { class: 've-list' }, list.map(function (p) {
          return el('button', { class: 've-item', type: 'button', onClick: function () { open(p); } }, [
            el('span', { class: 've-title' }, [p.title]),
            el('span', { class: 've-file' }, ['/' + p.file.replace(/\.html$/, '').replace(/^index$/, '')]),
            el('span', { class: 've-edit', 'aria-hidden': 'true' }, ['Edit ›']),
          ]);
        })),
      ]);
    }
    function draw() {
      var q = search.value.trim().toLowerCase();
      var match = (state.pages || []).filter(function (p) { return !q || (p.title + ' ' + p.file).toLowerCase().indexOf(q) >= 0; });
      host.innerHTML = '';
      var pages = match.filter(function (p) { return p.group !== 'Blog Posts'; });
      var posts = match.filter(function (p) { return p.group === 'Blog Posts'; });
      var a = section('Pages', pages), b = section('Blog posts', posts);
      if (a) host.appendChild(a);
      if (b) host.appendChild(b);
      if (!a && !b) host.appendChild(el('p', { class: 'sub' }, [state.pages && state.pages.length ? 'Nothing matches that.' : 'Loading pages…']));
    }
    search.addEventListener('input', draw);
    draw();
    if (!state.pages || !state.pages.length) loadPagesList().then(draw);
  }

  // ---------- page editor: click-and-type ----------

  function renderPageEditor(page, draftId) {
    resetScreen();
    mainEl.classList.add('main-wide');
    mainEl.appendChild(band(draftId ? 'Visual editor · draft' : 'Visual editor', page.title, null));
    var loading = el('div', { class: 'card' }, ['Opening the page…']);
    mainEl.appendChild(loading);

    Promise.all([
      apiJson('/api/pages?file=' + encodeURIComponent(page.file)),
      draftId ? apiJson('/api/pages?draft=' + encodeURIComponent(draftId)) : Promise.resolve(null),
      apiJson('/api/pages?drafts=1').catch(function () { return { drafts: [] }; }),
    ])
      .then(function (all) {
        var data = all[0], draft = all[1] && all[1].draft;
        loading.remove();
        var others = (all[2].drafts || []).filter(function (d) { return d.kind === 'page' && d.file === page.file && (!draft || d.id !== draft.id); });
        buildVisualEditor(page, draft ? draft.content : data.content, { sha: data.sha, draft: draft, others: others });
      })
      .catch(function (err) {
        showMessage(loading, err.message, 'error');
      });
  }

  function buildVisualEditor(page, source, ctx) {
    ctx = ctx || {};
    var isAdmin = (state.me || {}).role === 'admin';
    var master = CMS.parse(source);
    var nextId = CMS.tagEditable(master);
    var dirty = new Set();
    var photos = {}; // imgId -> { photo, alt }
    var structureChanged = false;
    var previewDoc = null;
    var focusedId = null;
    var linkTarget = null;

    var seoTitle0 = CMS.normalizeText((master.querySelector('title') || {}).textContent || '');
    var descMeta = master.querySelector('meta[name="description"]');
    var seoDesc0 = CMS.normalizeText(descMeta ? descMeta.getAttribute('content') : '');

    function changeCount() {
      var seoChanged = (seoTitleInput.value.trim() !== seoTitle0 ? 1 : 0) + (seoDescInput.value.trim() !== seoDesc0 ? 1 : 0);
      return dirty.size + Object.keys(photos).length + seoChanged + (structureChanged && !dirty.size ? 1 : 0);
    }
    state.hasUnsaved = function () { return changeCount() > 0; };

    // --- top bar ---
    var messageHost = el('div', {});
    var publishBtn = el('button', { class: 'btn btn-primary', disabled: 'disabled' }, [isAdmin ? 'Publish Changes' : 'Send for Review']);
    var draftBtn = isAdmin ? el('button', { class: 'btn btn-secondary', disabled: 'disabled' }, ['Save as Draft']) : null;
    var discardBtn = el('button', { class: 'btn btn-secondary', disabled: 'disabled' }, ['Undo All Changes']);

    // Drafts: the one open here, or others waiting for this page.
    var draftNote = null;
    if (ctx.draft) {
      var d0 = ctx.draft;
      var pubDraftBtn = isAdmin ? el('button', { class: 'btn-sm btn-pub', type: 'button' }, ['Publish this draft']) : null;
      draftNote = el('div', { class: 'draft-note' }, [
        el('span', {}, ['You’re looking at a draft' + (d0.by ? ' from ' + d0.by.name : '') + ', sent ' + ovAgo(d0.at) + '. ' +
          (isAdmin ? 'Publish it as it is, or change it and click Publish.' : 'Change it and send it again, or leave it for an admin.')]),
        pubDraftBtn,
      ]);
      if (pubDraftBtn) pubDraftBtn.addEventListener('click', function () {
        if (changeCount() && !window.confirm('Publish the draft without the changes you just made here?')) return;
        if (!changeCount() && !window.confirm('Put this draft on the live website now?')) return;
        pubDraftBtn.disabled = true;
        publishDraft(d0).then(function (r) {
          if (!r) { pubDraftBtn.disabled = false; return; }
          state.hasUnsaved = function () { return false; };
          showMessage(messageHost, 'Published! The live website will show the draft in about a minute.', 'success');
          draftNote.remove();
        }).catch(function (err) { pubDraftBtn.disabled = false; showMessage(messageHost, 'Couldn’t publish the draft: ' + err.message, 'error'); });
      });
    } else if (ctx.others && ctx.others.length) {
      var o = ctx.others[0];
      draftNote = el('div', { class: 'draft-note' }, [
        el('span', {}, ['There’s a draft of this page waiting for review' + (o.by ? ' from ' + o.by.name : '') + ', sent ' + ovAgo(o.at) + '. You’re editing the live version.']),
        el('button', { class: 'btn-sm', type: 'button', onClick: function () { openDraft(o); } }, ['Open the draft']),
      ]);
    }
    var advancedLink = el('button', { class: 'link-btn' }, ['Advanced: edit code']);

    var hint = el('span', { class: 'context-hint' }, ['Click any text to change it. Click any photo to replace it.']);
    var ctxActions = el('span', { class: 'context-actions' });
    var lastRange = null;
    var lastHostId = null;
    var colorRow = createColorPalette({ dark: true, label: 'Color of the words:', onPick: function (c) { applyPageColor(c); } });
    colorRow.hidden = true;
    var contextBar = el('div', { class: 'context-bar' }, [hint, ctxActions, colorRow]);

    var seoTitleInput = el('input', { type: 'text' });
    seoTitleInput.value = seoTitle0;
    var seoDescInput = el('textarea', { rows: '2' });
    seoDescInput.value = seoDesc0;
    seoTitleInput.addEventListener('input', updateButtons);
    seoDescInput.addEventListener('input', updateButtons);
    var seoPanel = el('details', { class: 'seo-panel' }, [
      el('summary', {}, ['Google search listing (title & description)']),
      el('div', { class: 'seo-body' }, [
        el('div', { class: 'field' }, [el('label', {}, ['Title shown in Google & browser tab']), seoTitleInput]),
        el('div', { class: 'field' }, [el('label', {}, ['Description shown under the title in Google']), seoDescInput,
          el('div', { class: 'hint' }, ['Aim for one or two sentences (about 150–160 characters).'])]),
      ]),
    ]);

    // Admins can score the page (including unpublished edits) right here.
    var tipsPanel = null;
    if (state.me && state.me.role === 'admin' && window.ATISEO) {
      var tipsBody = el('div', { class: 'seo-body' });
      tipsPanel = el('details', { class: 'tips-panel' }, [el('summary', {}, ['SEO, AEO and GEO score for this page']), tipsBody]);
      window.ATISEO.pageTips(tipsBody, page.file, function () {
        return CMS.applyEdits(master.cloneNode(true), previewDoc, new Set(dirty), {}, {
          title: seoTitleInput.value,
          description: seoDescInput.value,
        });
      });
    }

    var deleteLink = null;
    if (page.created && state.me && state.me.role === 'admin') {
      deleteLink = el('button', { class: 'link-btn link-danger' }, ['Delete this page']);
      deleteLink.addEventListener('click', function () {
        if (!window.confirm('Delete the page “' + page.title + '” from the website?\n\nIts link in the footer is removed too. This can’t be undone from the admin.')) return;
        deleteLink.disabled = true;
        apiJson('/api/pages?file=' + encodeURIComponent(page.file), { method: 'DELETE' })
          .then(function () {
            state.hasUnsaved = function () { return false; };
            return loadPagesList().then(function () {
              setActiveNav(document.querySelector('[data-view="welcome"]'));
              renderWelcome();
              toast('“' + page.title + '” was deleted. The website updates in about a minute.');
            });
          })
          .catch(function (err) {
            deleteLink.disabled = false;
            showMessage(messageHost, 'Couldn’t delete the page: ' + err.message, 'error');
          });
      });
    }

    var toolbar = el('div', { class: 'editor-toolbar' }, [
      el('div', { class: 'editor-sub' }, ['Menus and the footer appear on every page, so they aren’t editable here. ', isAdmin ? advancedLink : null, deleteLink ? ' · ' : null, deleteLink]),
      el('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;' }, [discardBtn, draftBtn, publishBtn]),
    ]);

    var iframe = el('iframe', { class: 'visual-frame', title: 'Page editor' });

    mainEl.appendChild(messageHost);
    if (draftNote) mainEl.appendChild(draftNote);
    mainEl.appendChild(toolbar);
    mainEl.appendChild(seoPanel);
    if (tipsPanel) mainEl.appendChild(tipsPanel);
    mainEl.appendChild(contextBar);
    mainEl.appendChild(iframe);

    function updateButtons() {
      var n = changeCount();
      publishBtn.disabled = n === 0;
      discardBtn.disabled = n === 0;
      if (draftBtn) draftBtn.disabled = n === 0;
      publishBtn.textContent = isAdmin
        ? (n === 0 ? 'Publish Changes' : 'Publish ' + n + ' Change' + (n === 1 ? '' : 's'))
        : (n === 0 ? 'Send for Review' : 'Send ' + n + ' Change' + (n === 1 ? '' : 's') + ' for Review');
    }

    // --- context bar (what the selected thing can do) ---
    function refreshContext() {
      ctxActions.innerHTML = '';
      colorRow.hidden = !(previewDoc && focusedId);
      if (!previewDoc || !focusedId) {
        hint.textContent = 'Click any text to change it. Click any photo to replace it.';
        return;
      }
      var host = previewDoc.querySelector('[data-cms-id="' + focusedId + '"]');
      if (!host) { focusedId = null; return refreshContext(); }
      var isLi = host.tagName === 'LI';
      hint.textContent = isLi ? 'Editing a bullet point. Press Enter to add another below it.' : 'Editing text. Just type — it saves when you click Publish.';

      if (isLi) {
        ctxActions.appendChild(el('button', { class: 'chip', onClick: function () { addBulletAfter(focusedId); } }, ['+ Add bullet below']));
        ctxActions.appendChild(el('button', { class: 'chip chip-danger', onClick: function () { deleteBullet(focusedId); } }, ['Delete this bullet']));
      }
      if (linkTarget) {
        ctxActions.appendChild(el('button', { class: 'chip', onClick: changeLink }, ['Change where this link goes']));
      }
    }

    // Colors the selected words (or the whole piece of text if nothing is
    // selected) in the block being edited.
    function applyPageColor(color) {
      var id = lastHostId || focusedId;
      var host = id && previewDoc && previewDoc.querySelector('[data-cms-id="' + id + '"]');
      if (!host) { toast('Click on some text first, then pick a color.'); return; }
      var range = lastRange;
      if (range && !range.collapsed && !host.contains(range.commonAncestorContainer)) {
        toast('Select words inside one paragraph or heading at a time.');
        return;
      }
      var whole = !range || range.collapsed;
      var out = CMS.applyColor(host, whole ? null : range, color);
      if (!out) { toast('Nothing to color there.'); return; }
      var sel = iframe.contentWindow.getSelection();
      sel.removeAllRanges();
      sel.addRange(out);
      lastRange = out.cloneRange();
      markDirty(id);
      toast(color
        ? (whole ? 'Colored the whole thing. To color only some words, select them first.' : 'Color changed. Click Publish to put it on the live site.')
        : 'Back to the normal color.');
    }

    // How wide a photo shows on the page, for the browser's size choice.
    function photoSizes(imgId) {
      var m = master.querySelector('[data-cms-img="' + imgId + '"]');
      if (m && m.getAttribute('sizes')) return m.getAttribute('sizes');
      var img = previewDoc && previewDoc.querySelector('[data-cms-img="' + imgId + '"]');
      if (!img) return '100vw';
      var w = Math.ceil(img.getBoundingClientRect().width);
      var vw = iframe.contentWindow.innerWidth || 1350;
      return w >= vw * 0.9 ? '100vw' : '(max-width: 900px) 100vw, ' + w + 'px';
    }

    function changeLink() {
      if (!linkTarget) return;
      var current = linkTarget.getAttribute('href') || '';
      var next = window.prompt(
        'Where should this link go?\n\nFor another page on this site, use its name like "offerings.html". For another website, paste the full address starting with https://',
        current
      );
      if (next == null) return;
      next = next.trim();
      if (!next || next === current) return;
      linkTarget.setAttribute('href', next);
      var host = linkTarget.closest('[data-cms-id]') || linkTarget;
      markDirty(host.getAttribute('data-cms-id'));
      toast('Link updated.');
    }

    function markDirty(id) {
      if (!id) return;
      dirty.add(id);
      var host = previewDoc.querySelector('[data-cms-id="' + id + '"]');
      if (host) host.classList.add('cms-edited');
      updateButtons();
    }

    // --- bullets ---
    function wireEditable(node) {
      var mode = 'plaintext-only';
      node.setAttribute('contenteditable', mode);
      if (node.contentEditable !== mode) node.setAttribute('contenteditable', 'true');
      node.setAttribute('spellcheck', 'true');
      Array.prototype.forEach.call(node.querySelectorAll('img, svg'), function (x) {
        x.setAttribute('contenteditable', 'false');
      });
    }

    function selectAllIn(node) {
      var win = iframe.contentWindow;
      var range = previewDoc.createRange();
      range.selectNodeContents(node.lastChild && node.lastChild.nodeType === 3 ? node.lastChild : node);
      var sel = win.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }

    function addBulletAfter(id) {
      var newId = String(nextId++);
      CMS.insertListItemAfter(master, id, newId, 'New bullet point');
      var item = CMS.insertListItemAfter(previewDoc, id, newId, 'New bullet point');
      if (!item) return;
      wireEditable(item);
      structureChanged = true;
      markDirty(newId);
      item.focus();
      selectAllIn(item);
      focusedId = newId;
      refreshContext();
    }

    function deleteBullet(id) {
      var host = previewDoc.querySelector('[data-cms-id="' + id + '"]');
      var label = host ? CMS.normalizeText(host.textContent).slice(0, 60) : '';
      if (!window.confirm('Delete this bullet point?\n\n“' + label + '”')) return;
      CMS.removeById(master, id);
      CMS.removeById(previewDoc, id);
      dirty.delete(id);
      structureChanged = true;
      focusedId = null;
      linkTarget = null;
      refreshContext();
      updateButtons();
    }

    // --- photos ---
    function openPhotoDialog(img) {
      var imgId = img.getAttribute('data-cms-img');
      var picked = null;
      var altInput = el('input', { type: 'text' });
      altInput.value = img.getAttribute('alt') || '';
      var zone = createPhotoZone({
        initialSrc: img.currentSrc || img.src,
        onPhoto: function (p) { picked = p; useBtn.disabled = false; },
      });
      var useBtn = el('button', { class: 'btn btn-primary', disabled: 'disabled' }, ['Use This Photo']);
      var cancelBtn = el('button', { class: 'btn btn-secondary' }, ['Cancel']);
      var modal = el('div', { class: 'modal-backdrop' }, [
        el('div', { class: 'modal', role: 'dialog', 'aria-label': 'Replace photo' }, [
          el('h2', {}, ['Replace this photo']),
          el('p', { class: 'sub' }, ['Copy the new photo from anywhere — a website, an email, a text message — then press ' + PASTE_KEYS + '.']),
          zone.el,
          el('div', { class: 'field', style: 'margin-top:16px;' }, [
            el('label', {}, ['Describe the photo in a few words (helps Google)']),
            altInput,
          ]),
          el('div', { class: 'modal-actions' }, [cancelBtn, useBtn]),
        ]),
      ]);

      var prevPaste = state.onGlobalPaste;
      state.onGlobalPaste = function (e) {
        if (!zone.handlePaste(e)) toast('That wasn’t a photo. Copy a photo, then paste.');
      };
      function close() {
        state.onGlobalPaste = prevPaste;
        document.removeEventListener('keydown', onKey);
        modal.remove();
      }
      function onKey(e) { if (e.key === 'Escape') close(); }
      document.addEventListener('keydown', onKey);
      cancelBtn.addEventListener('click', close);
      modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
      useBtn.addEventListener('click', function () {
        if (!picked) return;
        img.setAttribute('src', picked.dataUrl);
        img.removeAttribute('srcset');
        img.setAttribute('alt', altInput.value.trim() || img.getAttribute('alt') || '');
        photos[imgId] = { photo: picked, alt: altInput.value.trim() };
        img.classList.add('cms-edited');
        updateButtons();
        close();
        toast('Photo swapped. Click Publish to put it on the live site.');
      });
      document.body.appendChild(modal);
      zone.el.focus();
    }

    // --- load the page into the editor ---
    iframe.addEventListener('load', function () {
      previewDoc = iframe.contentDocument;
      if (!previewDoc || !previewDoc.body) return;

      Array.prototype.forEach.call(previewDoc.querySelectorAll('[data-cms-id]'), wireEditable);

      previewDoc.addEventListener('input', function (e) {
        var host = e.target && e.target.closest && e.target.closest('[data-cms-id]');
        if (host) markDirty(host.getAttribute('data-cms-id'));
      });

      previewDoc.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        var host = e.target && e.target.closest && e.target.closest('[data-cms-id]');
        if (!host) return;
        e.preventDefault();
        if (host.tagName === 'LI') addBulletAfter(host.getAttribute('data-cms-id'));
        else host.blur();
      });

      // Pasting into text: plain words only, so formatting from Word or
      // email can't sneak in and break the page's look.
      previewDoc.addEventListener('paste', function (e) {
        var host = e.target && e.target.closest && e.target.closest('[data-cms-id]');
        if (!host) return;
        e.preventDefault();
        var text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
        if (!text && CMS.imageFromDataTransfer(e.clipboardData)) {
          toast('To change a photo, click on the photo itself, then paste.');
          return;
        }
        text = text.replace(/\s*\n+\s*/g, ' ');
        previewDoc.execCommand('insertText', false, text);
      });

      previewDoc.addEventListener('drop', function (e) { e.preventDefault(); });
      previewDoc.addEventListener('dragover', function (e) { e.preventDefault(); });

      previewDoc.addEventListener('click', function (e) {
        var img = e.target.closest && e.target.closest('img[data-cms-img]');
        if (img) {
          e.preventDefault();
          openPhotoDialog(img);
          return;
        }
        if (e.target.closest && e.target.closest('a')) e.preventDefault();
      }, true);
      previewDoc.addEventListener('submit', function (e) { e.preventDefault(); }, true);

      function trackSelection() {
        var active = previewDoc.activeElement;
        var host = active && active.closest && active.closest('[data-cms-id]');
        focusedId = host ? host.getAttribute('data-cms-id') : null;
        linkTarget = null;
        if (host) {
          var selNow = previewDoc.getSelection();
          if (selNow && selNow.rangeCount && host.contains(selNow.getRangeAt(0).startContainer)) {
            lastRange = selNow.getRangeAt(0).cloneRange();
            lastHostId = focusedId;
          }
        }
        if (host) {
          if (host.tagName === 'A') linkTarget = host;
          else {
            var sel = previewDoc.getSelection();
            var node = sel && sel.anchorNode;
            var elNode = node && (node.nodeType === 1 ? node : node.parentElement);
            var a = elNode && elNode.closest && elNode.closest('a');
            if (a && host.contains(a)) linkTarget = a;
          }
        }
        refreshContext();
      }
      previewDoc.addEventListener('focusin', trackSelection);
      previewDoc.addEventListener('selectionchange', trackSelection);
    });

    iframe.srcdoc = CMS.buildPreviewHtml(master, window.location.origin + '/');

    // --- buttons ---
    discardBtn.addEventListener('click', function () {
      if (!window.confirm('Throw away all changes on this page since it was last published?')) return;
      state.hasUnsaved = function () { return false; };
      renderPageEditor(page);
    });

    advancedLink.addEventListener('click', function () {
      if (!confirmLeave()) return;
      resetScreen();
      mainEl.appendChild(band('Visual editor · code', page.title, null));
      buildCodeEditor(page, source);
    });

    publishBtn.addEventListener('click', function () { submit(isAdmin ? 'publish' : 'draft'); });
    if (draftBtn) draftBtn.addEventListener('click', function () { submit('draft'); });

    function submit(mode) {
      var note = '';
      if (mode === 'publish' && !window.confirm('Put these changes on the live website now?')) return;
      if (mode === 'draft') {
        note = window.prompt(isAdmin ? 'Save these changes as a draft (not published). Add a short note if you like:' : 'Send these changes to an admin for review. Add a short note for them if you like:', '');
        if (note === null) return;
      }
      messageHost.innerHTML = '';
      publishBtn.disabled = true;
      discardBtn.disabled = true;
      if (draftBtn) draftBtn.disabled = true;
      publishBtn.textContent = mode === 'publish' ? 'Publishing…' : 'Saving…';

      var pending = Object.keys(photos);
      var uploaded = {};
      var chain = Promise.resolve();
      pending.forEach(function (imgId, i) {
        chain = chain.then(function () {
          publishBtn.textContent = 'Uploading photo ' + (i + 1) + ' of ' + pending.length + '…';
          var hint2 = photos[imgId].alt || page.title + ' photo';
          return uploadResponsive(photos[imgId].photo, hint2).then(function (r) {
            uploaded[imgId] = {
              path: r.src,
              srcset: r.srcset,
              sizes: photoSizes(imgId),
              alt: photos[imgId].alt,
              width: r.width,
              height: r.height,
            };
          });
        });
      });

      chain
        .then(function () {
          publishBtn.textContent = mode === 'publish' ? 'Publishing…' : 'Saving…';
          var html = CMS.applyEdits(master, previewDoc, dirty, uploaded, {
            title: seoTitleInput.value,
            description: seoDescInput.value,
          });
          if (mode === 'draft') {
            return saveDraft({ kind: 'page', file: page.file, title: page.title, content: html, baseSha: ctx.sha, note: String(note || '').slice(0, 200) })
              .then(function () { return html; });
          }
          return apiJson('/api/pages', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ file: page.file, content: html, draftId: ctx.draft ? ctx.draft.id : undefined }),
          }).then(function () { return html; });
        })
        .then(function (html) {
          source = html;
          // Photos now point at their uploaded file; keep the on-screen
          // copy showing them.
          Object.keys(uploaded).forEach(function (id) {
            var img = previewDoc.querySelector('[data-cms-img="' + id + '"]');
            if (img) img.classList.remove('cms-edited');
          });
          Array.prototype.forEach.call(previewDoc.querySelectorAll('.cms-edited'), function (x) {
            x.classList.remove('cms-edited');
          });
          dirty.clear();
          photos = {};
          structureChanged = false;
          seoTitle0 = seoTitleInput.value.trim();
          seoDesc0 = seoDescInput.value.trim();
          updateButtons();
          if (draftNote && mode === 'publish') { draftNote.remove(); draftNote = null; }
          showMessage(messageHost, mode === 'publish'
            ? 'Published! The live website will show your changes in about a minute.'
            : isAdmin ? 'Saved as a draft. It’s listed on the Overview under Waiting for review until someone publishes it.'
              : 'Sent for review. An admin will publish it; you’ll see it on the Overview under Waiting for review until then.', 'success');
        })
        .catch(function (err) {
          showMessage(messageHost, 'Couldn’t ' + (mode === 'publish' ? 'publish' : 'save') + ': ' + err.message + ' Your changes are still here. Try again.', 'error');
          updateButtons();
        });
    }
  }

  // ---------- advanced: raw code editor ----------

  function buildCodeEditor(page, originalContent) {
    var messageHost = el('div', {});
    var publishBtn = el('button', { class: 'btn btn-primary' }, ['Publish Code']);
    var backBtn = el('button', { class: 'btn btn-secondary' }, ['← Back to normal editing']);
    var refreshPreviewBtn = el('button', { class: 'btn btn-secondary' }, ['Refresh Preview']);
    var textarea = el('textarea', { spellcheck: 'false' });
    textarea.value = originalContent;
    var iframe = el('iframe', { title: 'Live preview' });

    state.hasUnsaved = function () { return textarea.value !== originalContent; };

    mainEl.appendChild(el('p', { class: 'sub' }, ['For technical users. If you’re not sure what this is, go back to normal editing.']));
    mainEl.appendChild(messageHost);
    mainEl.appendChild(el('div', { class: 'editor-toolbar' }, [
      el('div', { style: 'display:flex;gap:10px;' }, [backBtn, refreshPreviewBtn]),
      publishBtn,
    ]));
    mainEl.appendChild(el('div', { class: 'editor-split' }, [
      el('div', { class: 'editor-pane' }, [el('div', { class: 'editor-pane-label' }, ['HTML Source']), textarea]),
      el('div', { class: 'editor-pane' }, [el('div', { class: 'editor-pane-label' }, ['Preview']), iframe]),
    ]));

    function updatePreview() {
      var baseHref = window.location.origin + '/';
      iframe.srcdoc = textarea.value.replace(/<head(\s[^>]*)?>/i, function (m) {
        return m + '<base href="' + baseHref + '">';
      });
    }
    updatePreview();
    refreshPreviewBtn.addEventListener('click', updatePreview);

    backBtn.addEventListener('click', function () {
      if (!confirmLeave()) return;
      renderPageEditor(page);
    });

    publishBtn.addEventListener('click', function () {
      if (!window.confirm('Publish this code to ' + page.file + ' now?')) return;
      publishBtn.disabled = true;
      publishBtn.textContent = 'Publishing…';
      apiJson('/api/pages', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: page.file, content: textarea.value }),
      })
        .then(function () {
          originalContent = textarea.value;
          showMessage(messageHost, 'Published. The live website will update in about a minute.', 'success');
        })
        .catch(function (err) { showMessage(messageHost, err.message, 'error'); })
        .finally(function () {
          publishBtn.disabled = false;
          publishBtn.textContent = 'Publish Code';
        });
    });
  }

  // ---------- new blog post ----------

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Makes sure the article is made of proper paragraphs (the browser can
  // leave loose lines or <div>s behind while typing).
  function tidyBody(container) {
    var doc = container.ownerDocument;
    var BLOCKS = /^(P|H2|H3|H4|UL|OL|BLOCKQUOTE|FIGURE|IMG)$/;
    var kids = Array.prototype.slice.call(container.childNodes);
    var para = null;
    kids.forEach(function (n) {
      if (n.nodeType === 1 && n.tagName === 'DIV') {
        var p = doc.createElement('p');
        while (n.firstChild) p.appendChild(n.firstChild);
        container.replaceChild(p, n);
        para = null;
        return;
      }
      if (n.nodeType === 1 && BLOCKS.test(n.tagName)) { para = null; return; }
      if (n.nodeType === 3 && !n.nodeValue.trim()) { if (!para) return; }
      if (n.nodeType === 1 && n.tagName === 'BR') { para = null; container.removeChild(n); return; }
      if (!para) {
        para = doc.createElement('p');
        container.insertBefore(para, n);
      }
      para.appendChild(n);
    });
    Array.prototype.forEach.call(container.querySelectorAll('p'), function (p) {
      if (!p.textContent.trim() && !p.querySelector('img')) p.remove();
    });
  }

  // ---------- article editor (blog posts and simple pages) ----------
  //
  // A Word-like box: headings, bold, bullets, links, colors, and photos
  // pasted or dragged straight in (they land where the cursor is, or
  // where they're dropped).

  function createArticleEditor(placeholder) {
    var toolbar = el('div', { class: 'rte-toolbar' });
    var body = el('div', { class: 'rte-body', contenteditable: 'true', 'data-placeholder': placeholder });
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* older browsers */ }

    var savedRange = null;
    document.addEventListener('selectionchange', function () {
      var sel = window.getSelection();
      if (sel && sel.rangeCount && body.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        savedRange = sel.getRangeAt(0).cloneRange();
      }
    });
    function restoreSelection() {
      body.focus();
      if (!savedRange) return;
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }

    [
      { label: 'B', cmd: 'bold', title: 'Bold' },
      { label: 'I', cmd: 'italic', title: 'Italic' },
      { label: 'Heading', cmd: 'formatBlock', arg: 'H2', title: 'Heading' },
      { label: 'Subheading', cmd: 'formatBlock', arg: 'H3', title: 'Subheading' },
      { label: 'Normal text', cmd: 'formatBlock', arg: 'P', title: 'Paragraph' },
      { label: '• Bullets', cmd: 'insertUnorderedList', title: 'Bullet list' },
      { label: '1. Numbers', cmd: 'insertOrderedList', title: 'Numbered list' },
      { label: 'Link', cmd: 'link', title: 'Insert link' },
      { label: 'Undo', cmd: 'undo', title: 'Undo' },
    ].forEach(function (c) {
      toolbar.appendChild(el('button', {
        type: 'button',
        title: c.title,
        onMousedown: function (e) { e.preventDefault(); }, // keep the text selection
        onClick: function () {
          body.focus();
          if (c.cmd === 'link') {
            var url = window.prompt('Paste the web address for this link (select some words first):', 'https://');
            if (url && url !== 'https://') document.execCommand('createLink', false, url);
            return;
          }
          document.execCommand(c.cmd, false, c.arg || null);
        },
      }, [c.label]));
    });

    // Text color: a small pop-up of swatches under the "Color" button.
    var palette = createColorPalette({
      label: 'Color of the selected words:',
      onPick: function (color) {
        var range = savedRange;
        if (!range || range.collapsed || !body.contains(range.commonAncestorContainer)) {
          toast('Select the words you want to color first.');
          return;
        }
        var out = CMS.applyColor(body, range, color);
        if (out) {
          body.focus();
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(out);
          savedRange = out.cloneRange();
        }
        palettePop.hidden = true;
      },
    });
    var palettePop = el('div', { class: 'rte-color-pop' }, [palette]);
    palettePop.hidden = true;
    var colorBtn = el('button', {
      type: 'button', title: 'Color of the words', class: 'rte-color-btn',
      onMousedown: function (e) { e.preventDefault(); },
      onClick: function () { palettePop.hidden = !palettePop.hidden; },
    }, [el('span', { class: 'rte-color-a' }, ['A']), ' Color ▾']);
    toolbar.insertBefore(colorBtn, toolbar.children[2]);
    var wrap = el('div', { class: 'rte-wrap' }, [toolbar, palettePop, body]);

    function insertPhoto(file, atRange) {
      toast('Adding photo…');
      CMS.compressImage(file).then(function (p) {
        body.focus();
        if (atRange) {
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(atRange);
        } else {
          restoreSelection();
        }
        var html = '<img src="' + p.dataUrl + '" alt="" data-ext="' + p.ext + '" style="max-width:100%;height:auto;border-radius:12px;margin:12px 0;display:block;">';
        document.execCommand('insertHTML', false, html);
      }).catch(function (err) { toast(err.message); });
    }

    body.addEventListener('paste', function (e) {
      var file = CMS.imageFromDataTransfer(e.clipboardData);
      var text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      e.preventDefault();
      if (file && !text) {
        var sel = window.getSelection();
        insertPhoto(file, sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null);
        return;
      }
      if (!text) return;
      var paras = text.replace(/\r/g, '').split(/\n\s*\n|\n/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (paras.length <= 1) document.execCommand('insertText', false, paras[0] || text);
      else document.execCommand('insertHTML', false, paras.map(function (x) { return '<p>' + escapeHtml(x) + '</p>'; }).join(''));
    });
    body.addEventListener('drop', function (e) {
      var file = CMS.imageFromDataTransfer(e.dataTransfer);
      if (!file) return;
      e.preventDefault();
      // Put the photo where it was dropped, not wherever the cursor was.
      var at = null;
      if (document.caretRangeFromPoint) at = document.caretRangeFromPoint(e.clientX, e.clientY);
      else if (document.caretPositionFromPoint) {
        var pos = document.caretPositionFromPoint(e.clientX, e.clientY);
        if (pos) { at = document.createRange(); at.setStart(pos.offsetNode, pos.offset); at.collapse(true); }
      }
      if (at && !body.contains(at.startContainer)) at = null;
      insertPhoto(file, at);
    });

    return { el: wrap, toolbar: toolbar, body: body };
  }

  // Uploads the main photo (if any) and every photo pasted into the
  // article, then returns the finished article HTML pointing at them.
  function uploadArticlePhotos(bodyEl, heroPhoto, slugHint, title, onProgress) {
    var bodyCopy = bodyEl.cloneNode(true);
    tidyBody(bodyCopy);
    var bodyImgs = Array.prototype.filter.call(bodyCopy.querySelectorAll('img'), function (img) {
      return /^data:/.test(img.getAttribute('src') || '');
    });
    var total = bodyImgs.length + (heroPhoto ? 1 : 0);
    var done = 0;
    var heroPath = '';
    var heroSrcset = '';
    function tick() { onProgress(total ? 'Uploading photo ' + Math.min(done + 1, total) + ' of ' + total + '…' : 'Publishing…'); }
    tick();
    var chain = Promise.resolve();
    if (heroPhoto) {
      chain = chain.then(function () {
        return uploadResponsive(heroPhoto, slugHint).then(function (r) { heroPath = r.src; heroSrcset = r.srcset; done++; tick(); });
      });
    }
    bodyImgs.forEach(function (img, i) {
      chain = chain.then(function () {
        var src = img.getAttribute('src');
        var ext = img.getAttribute('data-ext') || (src.indexOf('image/webp') > -1 ? 'webp' : 'jpg');
        return uploadResponsive({ dataUrl: src, ext: ext }, slugHint + '-' + (i + 1)).then(function (r) {
          img.setAttribute('src', r.src);
          if (r.srcset) {
            img.setAttribute('srcset', r.srcset);
            img.setAttribute('sizes', '(max-width: 800px) 100vw, 760px');
          }
          img.setAttribute('width', String(r.width));
          img.setAttribute('height', String(r.height));
          img.setAttribute('loading', 'lazy');
          img.setAttribute('decoding', 'async');
          img.removeAttribute('data-ext');
          if (!img.getAttribute('alt')) img.setAttribute('alt', title);
          done++;
          tick();
        });
      });
    });
    return chain.then(function () { return { bodyHtml: bodyCopy.innerHTML, heroPath: heroPath, heroSrcset: heroSrcset }; });
  }

  function renderNewPostForm() {
    resetScreen();
    mainEl.appendChild(band('Visual editor', 'New blog post', 'Fill this in and click Publish. The post gets its own page in the same style as the other articles, and is added to the Blog page automatically.'));

    var messageHost = el('div', {});
    mainEl.appendChild(messageHost);

    var heroPhoto = null;

    var titleInput = el('input', { type: 'text', placeholder: 'e.g. 5 Signs Your Site Needs a Debris Netting Upgrade' });
    var categoryInput = el('input', { type: 'text', placeholder: 'e.g. Job Site Safety', value: 'ATI Products' });
    var excerptInput = el('textarea', { rows: '2', placeholder: 'One or two sentences about the article. Shown on the Blog page and in Google.' });
    var heroAltInput = el('input', { type: 'text', placeholder: 'e.g. Debris netting installed on a high-rise job site' });
    var heroCaptionInput = el('input', { type: 'text', placeholder: 'Optional caption shown under the photo' });
    var slugInput = el('input', { type: 'text', placeholder: 'made from the title automatically' });
    var keywordsInput = el('input', { type: 'text', placeholder: 'optional, e.g. debris netting, construction safety' });

    var heroZone = createPhotoZone({ onPhoto: function (p) { heroPhoto = p; } });

    // Article body
    var article = createArticleEditor('Start writing the article here… You can paste text from Word or an email, and paste photos straight in too.');
    var rteToolbar = article.toolbar;
    var rteBody = article.body;

    // A photo pasted anywhere else on this screen becomes the main photo.
    state.onGlobalPaste = function (e) {
      if (rteBody.contains(e.target)) return;
      if (heroZone.handlePaste(e)) toast('Main photo added.');
    };

    state.hasUnsaved = function () {
      return !!(titleInput.value.trim() || rteBody.textContent.trim() || heroPhoto);
    };

    var moreOptions = el('details', { class: 'seo-panel' }, [
      el('summary', {}, ['More options (optional)']),
      el('div', { class: 'seo-body form-grid' }, [
        el('div', { class: 'field' }, [el('label', {}, ['Web address ending']), slugInput,
          el('div', { class: 'hint' }, ['The page will be at ' + window.location.host.replace(/^www\./, '') + '/this-ending'])]),
        el('div', { class: 'field' }, [el('label', {}, ['Search keywords']), keywordsInput]),
        el('div', { class: 'field field-full' }, [el('label', {}, ['Caption under the main photo']), heroCaptionInput]),
      ]),
    ]);

    mainEl.appendChild(el('div', { class: 'card' }, [
      el('div', { class: 'form-grid' }, [
        el('div', { class: 'field field-full' }, [el('label', {}, ['Title']), titleInput]),
        el('div', { class: 'field field-full' }, [el('label', {}, ['Short summary']), excerptInput]),
        el('div', { class: 'field' }, [el('label', {}, ['Topic label']), categoryInput,
          el('div', { class: 'hint' }, ['Small label shown above the title, like “Job Site Safety”.'])]),
        el('div', { class: 'field' }, [el('label', {}, ['Describe the main photo']), heroAltInput,
          el('div', { class: 'hint' }, ['A few words about what’s in the photo (helps Google).'])]),
        el('div', { class: 'field field-full' }, [el('label', {}, ['Main photo']), heroZone.el]),
      ]),
      el('div', { class: 'field field-full', style: 'margin-top:8px;' }, [
        el('label', {}, ['Article']),
        article.el,
      ]),
      moreOptions,
    ]));

    var postAdmin = (state.me || {}).role === 'admin';
    var publishBtn = el('button', { class: 'btn btn-primary' }, [postAdmin ? 'Publish Post' : 'Send for Review']);
    mainEl.appendChild(el('div', { style: 'display:flex;justify-content:flex-end;gap:10px;margin-top:16px;' }, [publishBtn]));

    publishBtn.addEventListener('click', function () {
      messageHost.innerHTML = '';
      var title = titleInput.value.trim();
      if (!title) { showMessage(messageHost, 'Please type a title.', 'error'); titleInput.focus(); return; }
      if (rteBody.textContent.trim().length < 20) {
        showMessage(messageHost, 'Please write a bit more in the article before publishing.', 'error');
        return;
      }
      if (!window.confirm(postAdmin ? 'Publish this blog post to the live website now?' : 'Send this blog post to an admin for review? It goes live once they publish it.')) return;

      publishBtn.disabled = true;
      var slugHint = slugInput.value.trim() || title;

      // Work on a copy of the article so the screen stays as-is if anything fails.
      var chain = uploadArticlePhotos(rteBody, heroPhoto, slugHint, title, function (t) { publishBtn.textContent = t; });

      chain
        .then(function (up) {
          publishBtn.textContent = postAdmin ? 'Publishing…' : 'Sending…';
          var postBody = {
              title: title,
              slug: slugInput.value.trim(),
              category: categoryInput.value.trim(),
              metaDescription: excerptInput.value.trim(),
              metaKeywords: keywordsInput.value.trim(),
              excerpt: excerptInput.value.trim(),
              heroImageSrc: up.heroPath,
              heroImageSrcset: up.heroSrcset,
              heroImageAlt: heroAltInput.value.trim(),
              heroCaption: heroCaptionInput.value.trim(),
              bodyHtml: up.bodyHtml,
          };
          if (!postAdmin) return saveDraft({ kind: 'post', title: title, body: postBody });
          return apiJson('/api/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(postBody) });
        })
        .then(function (data) {
          state.hasUnsaved = function () { return false; };
          if (!postAdmin) {
            showMessage(messageHost, 'Sent for review. An admin will publish it; until then it’s on the Overview under Waiting for review.', 'success');
            publishBtn.textContent = 'Sent';
            return;
          }
          showMessage(messageHost, 'Published! Your post will be live at ' + data.url + ' in about a minute.', 'success');
          publishBtn.textContent = 'Published';
          return loadPagesList();
        })
        .catch(function (err) {
          showMessage(messageHost, 'Couldn’t publish: ' + err.message, 'error');
          publishBtn.disabled = false;
          publishBtn.textContent = postAdmin ? 'Publish Post' : 'Send for Review';
        });
    });
  }

  // ---------- new page ----------

  function renderNewPageForm() {
    resetScreen();
    mainEl.appendChild(band('Visual editor', 'New page', 'Make a new page for the website. It gets its own web address and the same look as the rest of the site. You can change anything on it afterwards, like any other page.'));
    var messageHost = el('div', {});
    mainEl.appendChild(messageHost);

    // 1. how to start
    var mode = 'simple';
    function choice(value, title, text) {
      var radio = el('input', { type: 'radio', name: 'page-mode', value: value });
      if (value === mode) radio.checked = true;
      radio.addEventListener('change', function () { mode = value; showMode(); });
      return el('label', { class: 'choice-tile' }, [radio, el('span', {}, [el('b', {}, [title]), el('span', {}, [text])])]);
    }
    mainEl.appendChild(el('div', { class: 'card' }, [
      el('h3', { class: 'card-step' }, ['1. How do you want to start?']),
      el('div', { class: 'choice-grid' }, [
        choice('simple', 'A simple page', 'A title, your text and photos, in the website’s style. Best for most new pages.'),
        choice('copy', 'A copy of an existing page', 'The same layout as a page you already have, like another product page. Then change its words and photos.'),
      ]),
    ]));

    // 2. name & address
    var titleInput = el('input', { type: 'text', placeholder: 'e.g. WebRail Guardrail System' });
    var slugInput = el('input', { type: 'text', placeholder: 'made from the page name' });
    var slugTouched = false;
    var addressHint = el('div', { class: 'hint' });
    var host = window.location.host.replace(/^www\./, '');
    function currentSlug() {
      var raw = slugInput.value.trim() || titleInput.value.trim();
      return raw ? CMS.slugify(raw) : '';
    }
    function updateAddress() {
      var sl = currentSlug();
      addressHint.textContent = sl ? 'The page will be at ' + host + '/' + sl : 'Type a page name first.';
    }
    titleInput.addEventListener('input', function () {
      if (!slugTouched) slugInput.value = titleInput.value.trim() ? CMS.slugify(titleInput.value) : '';
      updateAddress();
    });
    slugInput.addEventListener('input', function () { slugTouched = true; updateAddress(); });
    updateAddress();
    var descInput = el('textarea', { rows: '2', placeholder: 'One or two sentences about this page, shown under its title in Google.' });
    var footerBox = el('input', { type: 'checkbox', id: 'np-footer' });
    footerBox.checked = true;
    mainEl.appendChild(el('div', { class: 'card' }, [
      el('h3', { class: 'card-step' }, ['2. Name and web address']),
      el('div', { class: 'form-grid' }, [
        el('div', { class: 'field field-full' }, [el('label', {}, ['Page name']), titleInput,
          el('div', { class: 'hint' }, ['Shown as the big heading on the page, in the browser tab, and in Google.'])]),
        el('div', { class: 'field field-full' }, [el('label', {}, ['Web address ending']), slugInput, addressHint]),
        el('div', { class: 'field field-full' }, [el('label', {}, ['Description for Google (optional)']), descInput,
          el('div', { class: 'hint' }, ['If you leave this empty, a basic one is written for you. You can change it later under “Google search listing.”'])]),
      ]),
      el('label', { class: 'check-row', style: 'margin-top:6px;' }, [footerBox, ' Add a link to this page in the footer of every page (the “Explore” list at the bottom)']),
    ]));

    // 3a. simple page content
    var heroPhoto = null;
    var subtitleInput = el('input', { type: 'text', placeholder: 'Optional, e.g. Portable fall arrest guardrail, ready in minutes' });
    var heroAltInput = el('input', { type: 'text', placeholder: 'e.g. WebRail guardrail installed on a roof edge' });
    var heroZone = createPhotoZone({ onPhoto: function (p) { heroPhoto = p; } });
    var article = createArticleEditor('Write the page here… Use Heading for section titles. You can paste text from Word or an email, and paste photos straight in too.');
    var simpleCard = el('div', { class: 'card' }, [
      el('h3', { class: 'card-step' }, ['3. What’s on the page']),
      el('div', { class: 'form-grid' }, [
        el('div', { class: 'field field-full' }, [el('label', {}, ['Short line under the page name (optional)']), subtitleInput]),
        el('div', { class: 'field field-full' }, [el('label', {}, ['Main photo (optional, shown at the top)']), heroZone.el]),
        el('div', { class: 'field field-full' }, [el('label', {}, ['Describe the main photo']), heroAltInput]),
      ]),
      el('div', { class: 'field field-full', style: 'margin-top:8px;' }, [el('label', {}, ['Page text']), article.el]),
    ]);

    // 3b. copy an existing page
    var sourceSelect = el('select', {});
    sourceSelect.appendChild(el('option', { value: '' }, ['Choose a page…']));
    (state.pages || []).forEach(function (p) {
      sourceSelect.appendChild(el('option', { value: p.file }, [(p.isPost ? 'Blog post: ' : '') + p.title]));
    });
    var copyCard = el('div', { class: 'card' }, [
      el('h3', { class: 'card-step' }, ['3. Which page do you want to copy?']),
      el('div', { class: 'field' }, [sourceSelect]),
      el('p', { class: 'hint', style: 'margin-top:10px;' }, ['The new page starts with that page’s words and photos, and your new name as its heading. After it’s created, open it and change the words and photos like on any other page. The original page isn’t changed.']),
    ]);

    mainEl.appendChild(simpleCard);
    mainEl.appendChild(copyCard);
    function showMode() {
      simpleCard.hidden = mode !== 'simple';
      copyCard.hidden = mode !== 'copy';
    }
    showMode();

    state.onGlobalPaste = function (e) {
      if (mode !== 'simple' || article.body.contains(e.target)) return;
      if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (heroZone.handlePaste(e)) toast('Main photo added.');
    };
    state.hasUnsaved = function () {
      return !!(titleInput.value.trim() || article.body.textContent.trim() || heroPhoto);
    };

    var pageAdmin = (state.me || {}).role === 'admin';
    var createBtn = el('button', { class: 'btn btn-primary' }, [pageAdmin ? 'Create Page' : 'Send for Review']);
    var resultHost = el('div', {});
    mainEl.appendChild(el('div', { style: 'display:flex;justify-content:flex-end;gap:10px;margin-top:16px;' }, [createBtn]));
    mainEl.appendChild(resultHost);

    createBtn.addEventListener('click', function () {
      messageHost.innerHTML = '';
      var title = titleInput.value.trim();
      if (!title) { showMessage(messageHost, 'Please type a page name.', 'error'); titleInput.focus(); window.scrollTo(0, 0); return; }
      if (mode === 'copy' && !sourceSelect.value) { showMessage(messageHost, 'Please choose which page to copy.', 'error'); window.scrollTo(0, 0); return; }
      if (mode === 'simple' && article.body.textContent.trim().length < 20) {
        showMessage(messageHost, 'Please write a bit more on the page before creating it.', 'error'); window.scrollTo(0, 0); return;
      }
      var slug = currentSlug();
      if (!window.confirm(pageAdmin
        ? 'Create the page “' + title + '” at ' + host + '/' + slug + ' and put it on the live website?'
        : 'Send the new page “' + title + '” to an admin for review? It goes live at ' + host + '/' + slug + ' once they publish it.')) return;
      createBtn.disabled = true;
      createBtn.textContent = 'Creating…';

      var ready = mode === 'simple'
        ? uploadArticlePhotos(article.body, heroPhoto, slug, title, function (t) { createBtn.textContent = t; })
        : Promise.resolve({ bodyHtml: '', heroPath: '' });

      ready
        .then(function (up) {
          createBtn.textContent = pageAdmin ? 'Creating…' : 'Sending…';
          var pageBody = {
              mode: mode,
              title: title,
              slug: slug,
              description: descInput.value.trim(),
              addToFooter: footerBox.checked,
              sourceFile: sourceSelect.value,
              subtitle: subtitleInput.value.trim(),
              heroImageSrc: up.heroPath,
              heroImageSrcset: up.heroSrcset,
              heroImageAlt: heroAltInput.value.trim(),
              bodyHtml: up.bodyHtml,
          };
          if (!pageAdmin) return saveDraft({ kind: 'new-page', title: title, body: pageBody });
          return apiJson('/api/pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pageBody) });
        })
        .then(function (data) {
          state.hasUnsaved = function () { return false; };
          if (!pageAdmin) {
            createBtn.textContent = 'Sent';
            resultHost.innerHTML = '';
            resultHost.appendChild(el('div', { class: 'success-msg' }, ['Sent for review. An admin will publish the page; until then it’s on the Overview under Waiting for review.']));
            resultHost.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
          }
          createBtn.textContent = 'Created';
          var openBtn = el('button', { class: 'btn btn-primary' }, ['Open the New Page to Edit It']);
          var extra = data.footer && data.footer.added ? ' A link to it was added to the footer of every page.' : '';
          resultHost.innerHTML = '';
          resultHost.appendChild(el('div', { class: 'success-msg' }, [
            'Created! The page will be live at ' + data.url + ' in about a minute.' + extra,
          ]));
          resultHost.appendChild(el('div', { style: 'margin-top:12px;' }, [openBtn]));
          openBtn.addEventListener('click', function () {
            var page = { file: data.file, title: data.title, group: 'Pages' };
            loadPagesList().then(function () {
              var btns = Array.prototype.slice.call(document.querySelectorAll('#pages-list .nav-item'));
              var mine = btns.filter(function (b) { return b.textContent === data.title; })[0];
              if (mine) setActiveNav(mine);
              renderPageEditor(page);
            });
          });
          loadPagesList();
          resultHost.scrollIntoView({ behavior: 'smooth', block: 'center' });
        })
        .catch(function (err) {
          createBtn.disabled = false;
          createBtn.textContent = pageAdmin ? 'Create Page' : 'Send for Review';
          showMessage(messageHost, 'Couldn’t create the page: ' + err.message, 'error');
          window.scrollTo(0, 0);
        });
    });
  }

  // ---------- your account: name + password ----------

  function renderNameCard(me) {
    var host = el('div', {});
    var nameIn = el('input', { type: 'text', value: me.name || '', maxlength: '80', placeholder: 'e.g. Jane Smith' });
    var btn = el('button', { class: 'btn btn-primary' }, ['Save Name']);
    btn.addEventListener('click', function () {
      host.innerHTML = '';
      var name = nameIn.value.replace(/\s+/g, ' ').trim();
      if (!name) { showMessage(host, 'Please type your name.', 'error'); nameIn.focus(); return; }
      btn.disabled = true;
      btn.textContent = 'Saving…';
      apiJson('/api/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'name', name: name }),
      })
        .then(function (data) {
          if (state.me) state.me.name = data.name;
          nameIn.value = data.name;
          document.getElementById('whoami').textContent = 'Signed in as ' + data.name;
          showMessage(host, 'Saved. You’ll show up as “' + data.name + '” from now on.', 'success');
        })
        .catch(function (err) { showMessage(host, err.message, 'error'); })
        .finally(function () { btn.disabled = false; btn.textContent = 'Save Name'; });
    });
    nameIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') btn.click(); });
    return el('div', { class: 'card', style: 'max-width:520px;margin-bottom:16px;' }, [
      el('h3', { style: 'margin-top:0;' }, ['Your name']),
      host,
      el('div', { class: 'field' }, [el('label', {}, ['Name shown in the admin and in the change history']), nameIn,
        el('div', { class: 'hint' }, ['This doesn’t change your username. You still log in with “' + me.username + '”.'])]),
      el('div', { style: 'margin-top:12px;display:flex;gap:10px;' }, [btn]),
    ]);
  }

  function renderAccount(firstTime) {
    resetScreen();
    var me = state.me || {};
    mainEl.appendChild(band('Account', firstTime ? 'Welcome, ' + (me.name || '') : 'My account', null));
    if (!firstTime) mainEl.appendChild(accountTabs('account'));

    if (me.builtIn) {
      mainEl.appendChild(el('p', { class: 'sub' }, ['You’re logged in with the main admin account (username “' + me.username + '”).']));
      mainEl.appendChild(renderNameCard(me));
      mainEl.appendChild(el('div', { class: 'card', style: 'max-width:520px;' }, [
        el('h3', { style: 'margin-top:0;' }, ['Password']),
        el('p', { style: 'margin:0 0 10px;' }, ['This account’s password is stored in Vercel, as the ADMIN_PASSWORD setting, so it can only be changed there (then redeploy). The username is the ADMIN_USERNAME setting.']),
        el('p', { style: 'margin:0;' }, ['Tip: add yourself on the ', el('b', {}, ['People & logins']), ' screen and use your own login day to day. Keep this main account as a spare key.']),
      ]));
      return;
    }

    if (!firstTime) mainEl.appendChild(renderNameCard(me));
    mainEl.appendChild(el('p', { class: 'sub' }, [firstTime
      ? 'Before you start, please choose your own password. You’ll use it from now on instead of the temporary one you were given.'
      : 'Choose a new password. You’ll stay logged in here, and you’ll be logged out on any other computer.']));

    var messageHost = el('div', {});
    var current = el('input', { type: 'password', autocomplete: 'current-password' });
    var next = el('input', { type: 'password', autocomplete: 'new-password' });
    var again = el('input', { type: 'password', autocomplete: 'new-password' });
    var show = el('input', { type: 'checkbox', id: 'show-pw' });
    show.addEventListener('change', function () {
      [current, next, again].forEach(function (i) { i.type = show.checked ? 'text' : 'password'; });
    });
    var saveBtn = el('button', { class: 'btn btn-primary' }, ['Save New Password']);

    mainEl.appendChild(messageHost);
    mainEl.appendChild(el('div', { class: 'card', style: 'max-width:520px;' }, [
      firstTime ? null : el('h3', { style: 'margin-top:0;' }, ['Change my password']),
      el('div', { class: 'field' }, [el('label', {}, [firstTime ? 'Temporary password (the one you were given)' : 'Current password']), current]),
      el('div', { class: 'field' }, [el('label', {}, ['New password']), next,
        el('div', { class: 'hint' }, ['At least 10 characters. A short phrase is easy to remember, like “scaffold-blue-harbor”.'])]),
      el('div', { class: 'field' }, [el('label', {}, ['Type the new password again']), again]),
      el('label', { class: 'check-row' }, [show, ' Show passwords']),
      el('div', { style: 'margin-top:16px;display:flex;gap:10px;' }, [saveBtn]),
    ]));
    current.focus();

    saveBtn.addEventListener('click', function () {
      messageHost.innerHTML = '';
      if (next.value.length < 10) { showMessage(messageHost, 'Please choose a password with at least 10 characters.', 'error'); return; }
      if (next.value !== again.value) { showMessage(messageHost, 'The two new passwords don’t match.', 'error'); return; }
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
      apiJson('/api/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current.value, newPassword: next.value }),
      })
        .then(function () {
          if (state.me) state.me.mustChangePassword = false;
          current.value = next.value = again.value = '';
          showMessage(messageHost, firstTime
            ? 'All set! Your new password is saved. Open the Visual Editor to get started.'
            : 'Your new password is saved.', 'success');
        })
        .catch(function (err) { showMessage(messageHost, err.message, 'error'); })
        .finally(function () { saveBtn.disabled = false; saveBtn.textContent = 'Save New Password'; });
    });
  }

  // ---------- people & logins (admins only) ----------

  function loginMessage(name, username, password) {
    var address = window.location.origin + '/admin/login.html';
    return 'Hi ' + name.split(' ')[0] + ',\n\nHere’s your login for editing the ATI website:\n\n' +
      'Address:  ' + address + '\nUsername: ' + username + '\nTemporary password: ' + password +
      '\n\nYou’ll be asked to choose your own password the first time you log in.';
  }

  function showCredentials(title, name, username, password) {
    var msg = loginMessage(name, username, password);
    var box = el('textarea', { class: 'cred-box', readonly: 'readonly', rows: '8' });
    box.value = msg;
    var copyBtn = el('button', { class: 'btn btn-primary' }, ['Copy Login Details']);
    var doneBtn = el('button', { class: 'btn btn-secondary' }, ['Done']);
    var modal = el('div', { class: 'modal-backdrop' }, [
      el('div', { class: 'modal', role: 'dialog', 'aria-label': title }, [
        el('h2', {}, [title]),
        el('p', { class: 'sub' }, ['Send these to ' + name + ' privately (a text message or a password manager is better than email). ',
          el('b', {}, ['This temporary password is only shown once.'])]),
        el('div', { class: 'cred-grid' }, [
          el('span', {}, ['Username']), el('code', {}, [username]),
          el('span', {}, ['Temporary password']), el('code', { class: 'cred-pw' }, [password]),
        ]),
        box,
        el('div', { class: 'modal-actions' }, [doneBtn, copyBtn]),
      ]),
    ]);
    copyBtn.addEventListener('click', function () {
      var done = function () { copyBtn.textContent = 'Copied'; setTimeout(function () { copyBtn.textContent = 'Copy Login Details'; }, 1600); };
      try {
        navigator.clipboard.writeText(msg).then(done, function () { box.select(); copyBtn.textContent = 'Press Ctrl+C'; });
      } catch (e) { box.select(); copyBtn.textContent = 'Press Ctrl+C'; }
    });
    doneBtn.addEventListener('click', function () {
      if (!window.confirm('Have you copied or written down the password? It won’t be shown again.')) return;
      modal.remove();
    });
    document.body.appendChild(modal);
  }

  function renderPeople() {
    resetScreen();
    mainEl.appendChild(band('Account', 'People & logins', 'Everyone here can log in to edit the website with their own username and password. Admins publish changes and can add and remove people; editors send their changes to an admin for review.'));
    mainEl.appendChild(accountTabs('people'));
    var messageHost = el('div', {});
    mainEl.appendChild(messageHost);
    var listCard = el('div', { class: 'card' }, ['Loading…']);
    mainEl.appendChild(listCard);

    // --- add someone ---
    var nameIn = el('input', { type: 'text', placeholder: 'e.g. Jane Smith' });
    var userIn = el('input', { type: 'text', placeholder: 'e.g. jsmith', autocapitalize: 'none', spellcheck: 'false' });
    var emailIn = el('input', { type: 'email', placeholder: 'optional' });
    var roleIn = el('select', {}, [
      el('option', { value: 'editor' }, ['Editor — can edit pages and write posts']),
      el('option', { value: 'admin' }, ['Admin — can also add and remove people']),
    ]);
    var userTouched = false;
    userIn.addEventListener('input', function () { userTouched = true; });
    nameIn.addEventListener('input', function () {
      if (userTouched) return;
      var parts = nameIn.value.trim().toLowerCase().replace(/[^a-z\s-]/g, '').split(/\s+/).filter(Boolean);
      userIn.value = parts.length > 1 ? parts[0][0] + parts[parts.length - 1] : (parts[0] || '');
    });
    var addBtn = el('button', { class: 'btn btn-primary' }, ['Add Person']);
    mainEl.appendChild(el('div', { class: 'card' }, [
      el('h2', { class: 'card-title' }, ['Add someone']),
      el('div', { class: 'form-grid' }, [
        el('div', { class: 'field' }, [el('label', {}, ['Full name']), nameIn]),
        el('div', { class: 'field' }, [el('label', {}, ['Username']), userIn,
          el('div', { class: 'hint' }, ['What they’ll type to log in. Lowercase, no spaces.'])]),
        el('div', { class: 'field' }, [el('label', {}, ['Email']), emailIn,
          el('div', { class: 'hint' }, ['Optional. Shown next to their changes in GitHub.'])]),
        el('div', { class: 'field' }, [el('label', {}, ['What can they do?']), roleIn]),
      ]),
      el('div', { style: 'display:flex;justify-content:flex-end;' }, [addBtn]),
    ]));

    addBtn.addEventListener('click', function () {
      messageHost.innerHTML = '';
      if (!nameIn.value.trim()) { showMessage(messageHost, 'Please enter their full name.', 'error'); nameIn.focus(); return; }
      if (!userIn.value.trim()) { showMessage(messageHost, 'Please enter a username.', 'error'); userIn.focus(); return; }
      addBtn.disabled = true;
      addBtn.textContent = 'Adding…';
      apiJson('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add', name: nameIn.value, username: userIn.value, email: emailIn.value, role: roleIn.value }),
      })
        .then(function (data) {
          showCredentials('Login created for ' + data.name, data.name, data.username, data.password);
          nameIn.value = userIn.value = emailIn.value = '';
          roleIn.value = 'editor';
          userTouched = false;
          loadList();
        })
        .catch(function (err) { showMessage(messageHost, err.message, 'error'); })
        .finally(function () { addBtn.disabled = false; addBtn.textContent = 'Add Person'; });
    });

    function act(payload, confirmText, onDone) {
      if (confirmText && !window.confirm(confirmText)) return;
      messageHost.innerHTML = '';
      apiJson('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
        .then(function (data) { if (onDone) onDone(data); loadList(); })
        .catch(function (err) { showMessage(messageHost, err.message, 'error'); loadList(); });
    }

    function loadList() {
      apiJson('/api/users')
        .then(function (data) {
          listCard.innerHTML = '';
          var table = el('table', { class: 'people' });
          table.appendChild(el('thead', {}, [el('tr', {}, [
            el('th', {}, ['Name']), el('th', {}, ['Username']), el('th', {}, ['Can']), el('th', {}, ['']),
          ])]));
          var tbody = el('tbody');
          data.people.forEach(function (p) {
            var isYou = p.username === data.you;
            var nameCell = el('td', {}, [
              el('b', {}, [p.name]),
              isYou ? el('span', { class: 'tag' }, ['you']) : null,
              p.mustChangePassword && !p.builtIn ? el('span', { class: 'tag tag-warn' }, ['hasn’t logged in yet']) : null,
              p.email ? el('div', { class: 'muted' }, [p.email]) : null,
            ]);
            var roleCell;
            if (p.builtIn) {
              roleCell = el('td', {}, [el('span', { class: 'muted' }, ['Admin (main account)'])]);
            } else {
              var sel = el('select', { 'aria-label': 'Role for ' + p.name }, [
                el('option', { value: 'editor' }, ['Editor']),
                el('option', { value: 'admin' }, ['Admin']),
              ]);
              sel.value = p.role;
              sel.addEventListener('change', function () {
                act({ action: 'role', username: p.username, role: sel.value },
                  sel.value === 'admin' ? 'Make ' + p.name + ' an admin? They’ll be able to add and remove people.' : 'Make ' + p.name + ' an editor? They won’t be able to manage people any more.',
                  function () { toast(p.name + ' is now ' + (sel.value === 'admin' ? 'an admin.' : 'an editor.')); });
              });
              roleCell = el('td', {}, [sel]);
            }
            var actions = el('td', { class: 'row-actions' });
            if (p.builtIn) {
              actions.appendChild(el('span', { class: 'muted' }, ['Password is set in Vercel']));
            } else {
              actions.appendChild(el('button', { class: 'btn btn-secondary btn-sm', onClick: function () {
                act({ action: 'reset', username: p.username },
                  'Give ' + p.name + ' a new temporary password? Their current password will stop working and they’ll be logged out.',
                  function (d) { showCredentials('New password for ' + d.name, d.name, d.username, d.password); });
              } }, ['Reset password']));
              if (!isYou) {
                actions.appendChild(el('button', { class: 'btn btn-danger btn-sm', onClick: function () {
                  act({ action: 'remove', username: p.username },
                    'Remove ' + p.name + '? They won’t be able to log in any more. Their past changes stay on the website.',
                    function () { toast(p.name + ' was removed.'); });
                } }, ['Remove']));
              }
            }
            tbody.appendChild(el('tr', {}, [nameCell, el('td', {}, [el('code', {}, [p.username])]), roleCell, actions]));
          });
          table.appendChild(tbody);
          listCard.appendChild(el('div', { class: 'table-scroll' }, [table]));
        })
        .catch(function (err) {
          showMessage(listCard, err.message, 'error');
          if (err.data && err.data.locked && err.data.canReset) {
            var freshBtn = el('button', { class: 'btn btn-danger' }, ['Start a Fresh List']);
            freshBtn.addEventListener('click', function () {
              if (!window.confirm('Start a fresh, empty list of people? Everyone except the main admin will need to be added again.')) return;
              act({ action: 'start-fresh' }, null, function () { toast('Fresh list started. You can add people again now.'); });
            });
            listCard.appendChild(el('p', { class: 'muted', style: 'margin:4px 0 12px;' }, ['If the old SESSION_SECRET can\u2019t be put back, start a fresh list and add everyone again. Their old passwords won\u2019t work any more.']));
            listCard.appendChild(freshBtn);
          }
        });
    }
    loadList();
  }

  // ---------- activity log (admins only) ----------

  function renderActivity() {
    resetScreen();
    mainEl.appendChild(band('Account', 'Activity log', 'Every change made through the admin, newest first: who did it, what they changed, and when. Changes someone made directly on GitHub show up here too.'));
    mainEl.appendChild(accountTabs('activity'));

    var messageHost = el('div', {});
    var personSel = el('select', { 'aria-label': 'Show changes by' }, [el('option', { value: '' }, ['Everyone'])]);
    var listHost = el('div', { class: 'activity-list' }, [el('p', { class: 'sub' }, ['Loading…'])]);
    var moreBtn = el('button', { class: 'btn btn-secondary', hidden: 'hidden' }, ['Show older changes']);
    mainEl.appendChild(messageHost);
    mainEl.appendChild(el('div', { class: 'activity-filter' }, [el('label', {}, ['Show changes by ']), personSel]));
    mainEl.appendChild(el('div', { class: 'card' }, [listHost]));
    mainEl.appendChild(el('div', { style: 'margin-top:14px;text-align:center;' }, [moreBtn]));

    var entries = [];
    var page = 0;
    var knownPeople = {};

    function dayLabel(d) {
      var today = new Date();
      var y = new Date(); y.setDate(today.getDate() - 1);
      if (d.toDateString() === today.toDateString()) return 'Today';
      if (d.toDateString() === y.toDateString()) return 'Yesterday';
      return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    }

    function draw() {
      listHost.innerHTML = '';
      var who = personSel.value;
      var shown = entries.filter(function (e) { return !who || e.username === who || (!e.username && who === '__github' && !e.viaAdmin); });
      if (!shown.length) {
        listHost.appendChild(el('p', { class: 'sub', style: 'margin:0;' }, [entries.length ? 'No changes by this person in what’s loaded so far.' : 'No changes yet.']));
        return;
      }
      var lastDay = '';
      shown.forEach(function (e) {
        var d = new Date(e.when);
        var day = dayLabel(d);
        if (day !== lastDay) {
          listHost.appendChild(el('h3', { class: 'activity-day' }, [day]));
          lastDay = day;
        }
        var what = e.action + (e.photos ? ' (with ' + e.photos + ' photo' + (e.photos > 1 ? 's' : '') + ')' : '');
        listHost.appendChild(el('div', { class: 'activity-row' + (e.viaAdmin ? '' : ' activity-outside') }, [
          el('div', { class: 'activity-time' }, [d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })]),
          el('div', { class: 'activity-main' }, [
            el('div', {}, [el('b', {}, [e.who]), ' — ' + what]),
            e.detail ? el('div', { class: 'activity-detail' }, [e.detail]) : null,
          ]),
          e.url ? el('a', { class: 'activity-link', href: e.url, target: '_blank', rel: 'noopener', title: 'See the exact change on GitHub' }, ['Details ↗']) : null,
        ]));
      });
    }

    function load() {
      moreBtn.disabled = true;
      moreBtn.textContent = 'Loading…';
      apiJson('/api/activity?page=' + (page + 1))
        .then(function (data) {
          page = data.page;
          entries = entries.concat(data.entries);
          var hasGithub = entries.some(function (e) { return !e.viaAdmin; });
          data.people.forEach(function (p) {
            if (knownPeople[p.username]) return;
            knownPeople[p.username] = true;
            personSel.appendChild(el('option', { value: p.username }, [p.name]));
          });
          if (hasGithub && !knownPeople.__github) {
            knownPeople.__github = true;
            personSel.appendChild(el('option', { value: '__github' }, ['Changes made directly on GitHub']));
          }
          draw();
          moreBtn.hidden = !data.hasMore;
        })
        .catch(function (err) {
          listHost.innerHTML = '';
          showMessage(messageHost, 'Couldn’t load the activity log: ' + err.message, 'error');
        })
        .finally(function () { moreBtn.disabled = false; moreBtn.textContent = 'Show older changes'; });
    }

    personSel.addEventListener('change', draw);
    moreBtn.addEventListener('click', load);
    load();
  }

  // ---------- monthly reports ----------

  function renderReports() {
    resetScreen();
    var isAdmin = (state.me || {}).role === 'admin';
    mainEl.appendChild(band('Overview', 'Monthly reports', 'The monthly website performance report for each month, newest first. Open one to view it, or download it to send. A new one is added automatically early each month.'));
    var messageHost = el('div', {});
    var listHost = el('div', { class: 'report-list' }, [el('p', { class: 'sub', style: 'margin:0;' }, ['Loading…'])]);
    mainEl.appendChild(messageHost);
    mainEl.appendChild(el('div', { class: 'card' }, [listHost]));

    function sizeLabel(n) {
      return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    }

    function load() {
      apiJson('/api/reports')
        .then(function (data) {
          listHost.innerHTML = '';
          if (!data.reports.length) {
            listHost.appendChild(el('p', { class: 'sub', style: 'margin:0;' }, ['No reports yet.']));
            return;
          }
          data.reports.forEach(function (r) {
            var url = '/api/reports?file=' + encodeURIComponent(r.file);
            listHost.appendChild(el('div', { class: 'report-row' }, [
              el('div', { class: 'report-icon', 'aria-hidden': 'true' }, ['PDF']),
              el('div', { class: 'report-main' }, [
                el('div', { class: 'report-title' }, [r.label]),
                el('div', { class: 'report-meta' }, ['Website performance report · ' + sizeLabel(r.size)]),
              ]),
              el('a', { class: 'btn btn-secondary', href: url, target: '_blank', rel: 'noopener' }, ['Open']),
              el('a', { class: 'btn btn-primary', href: url + '&download=1' }, ['Download']),
            ]));
          });
        })
        .catch(function (err) {
          listHost.innerHTML = '';
          showMessage(messageHost, 'Couldn’t load the reports: ' + err.message, 'error');
        });
    }

    if (isAdmin) {
      var now = new Date();
      var prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      var monthInput = el('input', { type: 'month', id: 'report-month', value: prev.getFullYear() + '-' + String(prev.getMonth() + 1).padStart(2, '0') });
      var fileInput = el('input', { type: 'file', id: 'report-file', accept: 'application/pdf,.pdf' });
      var upBtn = el('button', { class: 'btn btn-primary' }, ['Add report']);
      var upMsg = el('div', {});
      mainEl.appendChild(el('div', { class: 'card' }, [
        el('h2', { class: 'card-title' }, ['Add or replace a report']),
        el('p', { class: 'sub', style: 'margin-top:0;' }, ['Choose the month and the PDF. Adding a report for a month that already has one replaces it.']),
        el('div', { class: 'report-upload' }, [
          el('label', { for: 'report-month' }, ['Month']), monthInput,
          el('label', { for: 'report-file' }, ['PDF file']), fileInput,
        ]),
        el('div', { style: 'margin-top:14px;' }, [upBtn]),
        upMsg,
      ]));
      upBtn.addEventListener('click', function () {
        upMsg.innerHTML = '';
        var file = fileInput.files && fileInput.files[0];
        if (!monthInput.value) { showMessage(upMsg, 'Pick the month first.', 'error'); return; }
        if (!file) { showMessage(upMsg, 'Choose the PDF file first.', 'error'); return; }
        if (file.size > 4 * 1024 * 1024) { showMessage(upMsg, 'That PDF is over 4 MB. Please save a smaller copy and try again.', 'error'); return; }
        upBtn.disabled = true; upBtn.textContent = 'Adding…';
        var reader = new FileReader();
        reader.onload = function () {
          apiJson('/api/reports', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ month: monthInput.value, dataBase64: reader.result }),
          })
            .then(function (data) {
              showMessage(upMsg, (data.replaced ? 'Replaced the ' : 'Added the ') + data.report.label + ' report.', 'success');
              fileInput.value = '';
              load();
            })
            .catch(function (err) { showMessage(upMsg, 'Couldn’t add the report: ' + err.message, 'error'); })
            .finally(function () { upBtn.disabled = false; upBtn.textContent = 'Add report'; });
        };
        reader.onerror = function () {
          upBtn.disabled = false; upBtn.textContent = 'Add report';
          showMessage(upMsg, 'Couldn’t read that file.', 'error');
        };
        reader.readAsDataURL(file);
      });
    }
    load();
  }

  // ---------- boot ----------

  // Reopens the screen named in the address after a refresh.
  function openRoute(route, listReady) {
    var view = route.split('/')[0];
    var navBtn = view && document.querySelector('[data-view="' + view + '"]');
    if (navBtn && !navBtn.hidden) { navBtn.click(); return; }
    if (view === 'page') {
      var file = decodeURIComponent(route.slice(5));
      renderWelcome();
      Promise.resolve(listReady).then(function () {
        var page = (state.pages || []).filter(function (p) { return p.file === file; })[0];
        if (!page) { setRoute(''); return; }
        var btns = document.querySelectorAll('#pages-list .nav-item, #posts-list .nav-item');
        for (var i = 0; i < btns.length; i++) if (btns[i].textContent === page.title) { btns[i].click(); return; }
      });
      return;
    }
    setRoute('');
    renderWelcome();
  }

  checkAuthOrRedirect().then(function (ok) {
    if (!ok) return;
    var me = state.me || {};
    document.getElementById('whoami').textContent = 'Signed in as ' + (me.name || me.username || '');
    if (me.role === 'admin') {
      document.getElementById('people-nav').hidden = false;
      document.getElementById('activity-nav').hidden = false;
      document.getElementById('seo-nav').hidden = false;
      document.getElementById('visitors-nav').hidden = false;
      document.getElementById('competitors-nav').hidden = false;
    }
    buildMenu();
    // This browser belongs to the team, so the site's visitor log skips it.
    try { localStorage.setItem('ati_internal', '1'); } catch (e) {}
    var listReady = loadPagesList();
    if (me.mustChangePassword) {
      setActiveNav(document.querySelector('[data-view="account"]'));
      renderAccount(true);
    } else {
      openRoute(location.hash.replace(/^#/, ''), listReady);
    }
  });
})();
