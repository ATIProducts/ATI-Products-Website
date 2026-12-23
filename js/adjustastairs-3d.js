/* AdjustaStairs 3D view for the ATI Products website.
 *
 * Draws an AdjustaStairs unit from simple shapes (stringers, self-leveling
 * treads, posts, rails, feet, truss) at the exact angle and height the
 * configurator works out, so it can be turned and viewed from any side.
 * The geometry numbers (tread pitch, stringer length, pivot height) come
 * from the configurator's model table on the AdjustaStairs page (ASC).
 * Loaded only when someone opens the 3D view. Needs three.js r147 and
 * OrbitControls from /vendor/three/.
 */
(function () {
  'use strict';
  var T = window.THREE;
  if (!T) return;

  var IN = 25.4;
  var COL = {
    alum: 0xc9ced6, alumDark: 0x9aa3ae, rail: 0xc8102e, foot: 0x3d4450,
    deck: 0xa9b1bc, deckEdge: 0x8f98a4, ground: 0xeef1f4, grid: 0xd5dae1, accent: 0x00703a
  };

  function mat(c, opts) {
    return new T.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.55, metalness: 0.35 }, opts || {}));
  }

  // A box whose long side runs from point a to point b (in the x-y plane),
  // with the given thickness (in that plane) and depth (across, z).
  function beam(a, b, thick, depth, z, m) {
    var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy);
    var g = new T.BoxGeometry(len, thick, depth);
    var mesh = new T.Mesh(g, m);
    mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z);
    mesh.rotation.z = Math.atan2(dy, dx);
    return mesh;
  }
  // A round tube from 3D point a to b.
  function tube(a, b, r, m) {
    var va = new T.Vector3(a[0], a[1], a[2]), vb = new T.Vector3(b[0], b[1], b[2]);
    var len = va.distanceTo(vb);
    var g = new T.CylinderGeometry(r, r, len, 14);
    var mesh = new T.Mesh(g, m);
    mesh.position.copy(va).add(vb).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    return mesh;
  }
  function box(x0, x1, y0, y1, z0, z1, m) {
    var mesh = new T.Mesh(new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return mesh;
  }

  function Viewer(host) {
    this.host = host;
    var w = host.clientWidth || 600, h = host.clientHeight || 420;
    var r = this.renderer = new T.WebGLRenderer({ antialias: true, alpha: false });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.setSize(w, h);
    r.setClearColor(0xf4f6f8, 1);
    r.outputEncoding = T.sRGBEncoding;
    host.appendChild(r.domElement);
    r.domElement.setAttribute('aria-hidden', 'true');

    var s = this.scene = new T.Scene();
    s.add(new T.HemisphereLight(0xffffff, 0xb8c0cc, 0.85));
    var sun = new T.DirectionalLight(0xffffff, 0.75);
    sun.position.set(-4000, 9000, 6000);
    s.add(sun);
    var fill = new T.DirectionalLight(0xffffff, 0.25);
    fill.position.set(6000, 3000, -5000);
    s.add(fill);

    this.camera = new T.PerspectiveCamera(35, w / h, 10, 400000);
    this.controls = new T.OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    var self = this;
    this.controls.addEventListener('change', function () { self.render(); });

    this.mats = {
      alum: mat(COL.alum), alumDark: mat(COL.alumDark), rail: mat(COL.rail, { metalness: 0.2, roughness: 0.45 }),
      foot: mat(COL.foot, { metalness: 0.1 }), deck: mat(COL.deck, { metalness: 0, roughness: 0.9 }),
      deckEdge: mat(COL.deckEdge, { metalness: 0, roughness: 0.9 }),
      wall: mat(0xe3e7ec, { metalness: 0, roughness: 1, transparent: true, opacity: 0.55 }), dim: new T.LineDashedMaterial({ color: COL.accent, dashSize: 60, gapSize: 40 })
    };
    var ground = new T.Mesh(new T.PlaneGeometry(200000, 200000), mat(COL.ground, { metalness: 0, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -1;
    s.add(ground);
    this.grid = new T.GridHelper(40000, 40, COL.grid, COL.grid);
    this.grid.position.y = 0;
    s.add(this.grid);

    this.stair = new T.Group();
    s.add(this.stair);

    this.label = document.createElement('div');
    this.label.className = 'as3d-tag';
    host.appendChild(this.label);

    this.view = 'iso';
    this._raf = null;
    window.addEventListener('resize', function () { self.resize(); });
    (function loop() {
      self._raf = requestAnimationFrame(loop);
      if (self.controls.update()) self.render();
    })();
  }

  Viewer.prototype.resize = function () {
    var w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  };

  Viewer.prototype.render = function () {
    this.renderer.render(this.scene, this.camera);
    if (this.tagPoint) {
      var v = this.tagPoint.clone().project(this.camera);
      var w = this.host.clientWidth, h = this.host.clientHeight;
      this.label.style.transform = 'translate(' + Math.round((v.x + 1) / 2 * w) + 'px,' + Math.round((1 - v.y) / 2 * h) + 'px) translate(8px,-50%)';
      this.label.style.display = v.z < 1 ? 'block' : 'none';
    }
  };

  // g: geometry from ASC.pose(): { N, W, th, H, ox, y0, td[], tsD, front, footBack, two, split }
  Viewer.prototype.update = function (g) {
    var S = this.stair, M = this.mats;
    while (S.children.length) { var c = S.children.pop(); c.geometry && c.geometry.dispose(); }
    var u = [Math.cos(g.th), Math.sin(g.th)];
    var at = function (d, off) { // point d mm along the tread line, raised off mm vertically
      return [g.ox + d * u[0], g.y0 + d * u[1] + (off || 0)];
    };
    var W = g.W * IN, zs = W / 2 + 30; // stringer centers just outside the clear width
    var startD = -140, endD = g.tsD + 80;

    // Stringers: deep aluminum channels under the tread line on each side.
    [-1, 1].forEach(function (side) {
      S.add(beam(at(startD, -55), at(endD, -55), 150, 38, side * zs, M.alum));
      S.add(beam(at(startD, -125), at(endD, -125), 10, 52, side * zs, M.alumDark)); // bottom flange
    });

    // Treads: level whatever the angle, nosing on the tread line.
    var TD = 215, TH = 32;
    g.td.forEach(function (d, i) {
      var p = at(d), top = i === g.td.length - 1;
      var depth = top ? 300 : TD;
      S.add(box(p[0] - depth, p[0], p[1] - TH, p[1], -W / 2, W / 2, M.alum));
      // anti-slip ribs
      for (var k = 1; k < 4; k++) {
        var x = p[0] - depth * k / 4;
        S.add(box(x - 6, x + 6, p[1], p[1] + 4, -W / 2 + 15, W / 2 - 15, M.alumDark));
      }
      // tread hangers to the stringers
      [-1, 1].forEach(function (side) {
        S.add(box(p[0] - 40, p[0] - 10, p[1] - 70, p[1], side * (W / 2 + 4) - 4, side * (W / 2 + 4) + 4, M.alumDark));
      });
    });

    // Feet: flat pads under the bottom of each stringer.
    [-1, 1].forEach(function (side) {
      S.add(box(g.footBack, g.ox + 160, 0, 45, side * zs - 70, side * zs + 70, M.foot));
    });

    // Posts and rails (red handrails), both sides.
    var railHi = 915, railMid = 480; // 36 in and about 19 in above the tread line
    var postD = [];
    for (var i = 0; i < g.td.length; i += 4) postD.push(g.td[i]);
    if (postD[postD.length - 1] !== g.td[g.td.length - 1]) postD.push(g.td[g.td.length - 1]);
    postD[0] = Math.max(0, g.td[0] - 60);
    [-1, 1].forEach(function (side) {
      var z = side * (zs + 10);
      postD.forEach(function (d) {
        var b = at(d, -40), t = at(d, railHi + 40);
        S.add(tube([b[0], b[1], z], [t[0], t[1], z], 19, M.alum));
      });
      var a0 = at(postD[0], railHi), a1 = at(postD[postD.length - 1], railHi);
      S.add(tube([a0[0], a0[1], z], [a1[0], a1[1], z], 24, M.rail));
      var m0 = at(postD[0], railMid), m1 = at(postD[postD.length - 1], railMid);
      S.add(tube([m0[0], m0[1], z], [m1[0], m1[1], z], 19, M.rail));
    });

    // High-Access units: two sections joined, with a support truss underneath.
    if (g.two) {
      var depthT = 420;
      [-1, 1].forEach(function (side) {
        var z = side * zs;
        var c0 = at(startD + 200, -130 - depthT), c1 = at(endD - 200, -130 - depthT);
        S.add(beam(c0, c1, 50, 40, z, M.alumDark));
        var n = Math.max(4, Math.round((endD - startD - 400) / 900)), step = (endD - startD - 400) / n;
        for (var j = 0; j <= n; j++) {
          var dTop = startD + 200 + j * step, dBot = dTop + (j % 2 ? -step / 2 : step / 2);
          if (dBot < startD + 200 || dBot > endD - 200) dBot = dTop;
          var pt = at(dTop, -130), pb = at(dBot, -130 - depthT);
          S.add(beam(pt, pb, 30, 30, z, M.alumDark));
        }
        // joint plate where the two sections meet
        var jd = g.td[g.split - 1] + (g.td[1] - g.td[0]) / 2, jp = at(jd, -55);
        S.add(box(jp[0] - 70, jp[0] + 70, jp[1] - 90, jp[1] + 90, z - 26, z + 26, M.foot));
      });
    }

    // Landing (deck) in front of the top step, and the height line.
    // The landing and the structure under it (a roof edge, deck or slab).
    var deckD = 1300, deckZ = W / 2 + 500;
    S.add(box(g.front, g.front + deckD, g.H - 150, g.H, -deckZ, deckZ, M.deck));
    S.add(box(g.front + 2, g.front + deckD, 0, g.H - 150, -deckZ, deckZ, M.wall));
    var lineG = new T.BufferGeometry().setFromPoints([new T.Vector3(g.front + 60, 0, deckZ), new T.Vector3(g.front + 60, g.H, deckZ)]);
    var line = new T.Line(lineG, M.dim); line.computeLineDistances();
    S.add(line);
    this.tagPoint = new T.Vector3(g.front + 60, g.H / 2, deckZ);
    this.label.textContent = g.Htext;

    this.bounds = new T.Box3().setFromObject(S);
    this.setView(this.view, true);
  };

  Viewer.prototype.setView = function (v, keepIfUser) {
    this.view = v;
    var b = this.bounds; if (!b) return;
    var c = b.getCenter(new T.Vector3()), sz = b.getSize(new T.Vector3());
    var r = Math.max(sz.x, sz.y, sz.z) * 0.62 + 400;
    var dist = r / Math.tan(this.camera.fov * Math.PI / 360) / Math.min(1, this.camera.aspect) * 1.02;
    var dir = v === 'side' ? new T.Vector3(0, 0.08, 1) : v === 'front' ? new T.Vector3(-1, 0.18, 0) : new T.Vector3(-0.75, 0.5, 0.95);
    if (keepIfUser && this._userMoved) {
      dir = this.camera.position.clone().sub(this.controls.target).normalize();
    }
    this.controls.target.copy(c);
    this.camera.position.copy(c).add(dir.normalize().multiplyScalar(dist));
    this.camera.near = dist / 200; this.camera.far = dist * 40;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.render();
  };

  window.AS3D = {
    create: function (host) {
      var v = new Viewer(host);
      v.controls.addEventListener('start', function () { v._userMoved = true; });
      return v;
    }
  };
})();
