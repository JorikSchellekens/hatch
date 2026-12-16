/* Phone scenes for the Hatch site. Each [data-scene] wrapper gets a mockup of
   the real UI (design/DESIGN.md 5 and 7, strings from design/COPY.md) and a
   looping timeline that runs only while it is on screen. */
(function () {
  'use strict';
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SVGNS = 'http://www.w3.org/2000/svg';

  // ---------- small helpers ----------
  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  var MARK = '<svg class="mk" viewBox="0 0 28 18"><path d="M3 5c3.7-3 7.3 3 11 0s7.3-3 11 0" fill="none" stroke="#84d6c3" stroke-width="2.2" stroke-linecap="round"/><path d="M3 9.5c3.7-3 7.3 3 11 0s7.3-3 11 0" fill="none" stroke="#abcae4" stroke-width="2.2" stroke-linecap="round" opacity=".8"/><path d="M3 14c3.7-3 7.3 3 11 0s7.3-3 11 0" fill="none" stroke="#b1ccc4" stroke-width="2.2" stroke-linecap="round" opacity=".6"/></svg>';
  var BADGE = '<span class="badge"><svg viewBox="0 0 11 8"><path d="M1 2.2c1.5-1.2 3 1.2 4.5 0s3-1.2 4.5 0M1 5.8c1.5-1.2 3 1.2 4.5 0s3-1.2 4.5 0" fill="none" stroke="#a0f2de" stroke-width="1.3" stroke-linecap="round"/></svg></span>';
  var CHECK = '<svg class="check" viewBox="0 0 18 18"><path d="M3.5 9.5l3.5 3.5 7.5-8" fill="none" stroke="#84d6c3" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var G = { // Material Icons paths (Apache 2.0)
    call: 'M20 15.5c-1.25 0-2.45-.2-3.57-.57a1 1 0 0 0-1.02.24l-2.2 2.2a15.07 15.07 0 0 1-6.59-6.59l2.2-2.21a.96.96 0 0 0 .25-1A11.36 11.36 0 0 1 8.5 4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-3.5a1 1 0 0 0-1-1z',
    chat: 'M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z',
    camera: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM9 2 7.17 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3.17L15 2H9z',
    place: 'M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z',
    clock: 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z',
    photo: 'M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5l3.5-4.5z',
    music: 'M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z',
    notes: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
    globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-2.95a15.65 15.65 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.9 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14a8.2 8.2 0 0 1 0-4h3.38a16.5 16.5 0 0 0 0 4H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.99 7.99 0 0 1 5.08 16zm2.95-8H5.08a7.99 7.99 0 0 1 4.33-3.56A15.65 15.65 0 0 0 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66a14.7 14.7 0 0 1 0-4h4.68a14.7 14.7 0 0 1 0 4zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14a16.5 16.5 0 0 0 0-4h3.38a8.2 8.2 0 0 1 0 4h-3.38z',
    gym: 'M20.57 14.86 22 13.43 20.57 12 17 15.57 8.43 7 12 3.43 10.57 2 9.14 3.43 7.71 2 5.57 4.14 4.14 2.71 2.71 4.14l1.43 1.43L2 7.71l1.43 1.43L2 10.57 3.43 12 7 8.43 15.57 17 12 20.57 13.43 22l1.43-1.43L16.29 22l2.14-2.14 1.43 1.43 1.43-1.43-1.43-1.43L22 16.29z',
    leaf: 'M17 8C8 10 5.9 16.17 3.82 21.34l1.89.66.95-2.3c.48.17.98.3 1.34.3C19 20 22 3 22 3c-1 2-8 2.25-13 3.25S2 11.5 2 13.5s1.75 3.75 1.75 3.75C7 8 17 8 17 8z',
    focus: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm0-14a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm0 10a4 4 0 1 1 0-8 4 4 0 0 1 0 8z',
    drop: 'M12 2.7c-.3 0-.5.1-.7.4C9.6 5.4 5.5 10.6 5.5 14.5a6.5 6.5 0 0 0 13 0c0-3.9-4.1-9.1-5.8-11.4-.2-.3-.4-.4-.7-.4Z',
    wallet: 'M21 18v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1h-9a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h9zm-9-2h10V8H12v8zm4-2.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z',
    habit: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z',
    house: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
    pill: 'M4.22 11.29l7.07-7.07a5 5 0 0 1 7.07 7.07l-7.07 7.07a5 5 0 0 1-7.07-7.07zm1.41 1.42a3 3 0 0 0 4.24 4.24l3.54-3.54-4.24-4.24-3.54 3.54z'
  };
  // name, glyph (path key or real 2D brand-mark SVG), crisp flat brand tile, foreground ink, made in Hatch
  var APPS = {
    water: ['Water', 'drop', '#0EA5E9', '#FFFFFF', true],
    budget: ['Budget', '/assets/real/icons/budget.svg', '#111315', '#FFFFFF', true],
    habits: ['Habits', 'habit', '#FFFFFF', '#5B4BFF', true],
    chores: ['Chores', '/assets/real/icons/chores.svg', '#FFBE0B', '#111113', true],
    swapshop: ['Swapshop', '/assets/real/icons/swapshop.svg', '#FF5436', '#FFFFFF', true],
    tripsplit: ['Trip Split', '/assets/real/icons/trip-split.svg', '#FFFFFF', '#111315', true],
    shopping: ['Shopping', '/assets/real/icons/shopping-list.svg', '#FFFFFF', '#111315', true],
    automations: ['Rules', '/assets/real/icons/automations.svg', '#5B4BFF', '#FFFFFF', true],
    groupchat: ['Chat', '/assets/real/icons/group-chat.svg', '#0084FF', '#FFFFFF', true],
    pills: ['Pills', 'pill', '#FF3B6B', '#FFFFFF', true],
    photos: ['Photos', 'photo', '#FFFFFF', '#111315'],
    camera: ['Camera', 'camera', '#22252A', '#FFFFFF'],
    clock: ['Clock', 'clock', '#111315', '#FFFFFF'],
    maps: ['Maps', 'place', '#12B76A', '#FFFFFF'],
    notes: ['Notes', 'notes', '#FFCC00', '#111315'],
    gym: ['Gym', '/assets/real/icons/gym.svg', '#111315', '#FFFFFF', true],
    wean: ['Wean Off', 'leaf', '#12B76A', '#FFFFFF', true],
    focus: ['Deep Focus', 'focus', '#111315', '#FFFFFF', true],
    call: ['Phone', 'call', '#1ED760', '#111315'],
    chat: ['Messages', 'chat', '#0084FF', '#FFFFFF'],
    music: ['Music', 'music', '#FF3B5C', '#FFFFFF'],
    web: ['Browser', 'globe', '#FFFFFF', '#111315']
  };
  function icon(key) {
    var a = APPS[key];
    if (a[1] && a[1].charAt(0) === '/') {
      return '<span class="ic"><img src="' + a[1] + '" alt="' + a[0] + '"></span>';
    }
    var g = G[a[1]] ? '<svg viewBox="0 0 24 24"><path fill="' + a[3] + '" d="' + G[a[1]] + '"/></svg>' : a[1];
    return '<span class="ic" style="background:' + a[2] + ';color:' + a[3] + '">' + g + '</span>';
  }
  function cell(key, opts) {
    opts = opts || {};
    var c = h('div', 'cell' + (key ? '' : ' empty'));
    if (key) c.innerHTML = '<span class="ring"></span>' + icon(key) + (APPS[key][4] ? BADGE : '') + (opts.dock ? '' : '<span>' + APPS[key][0] + '</span>');
    return c;
  }
  function setCell(c, key) {
    c.className = 'cell';
    c.innerHTML = '<span class="ring"></span>' + icon(key) + (APPS[key][4] ? BADGE : '') + '<span>' + APPS[key][0] + '</span>';
  }

  // ---------- the phone ----------
  function Phone(wrap) {
    this.wrap = wrap;
    this.el = h('div', 'phone');
    this.screen = h('div', 'screen');
    this.el.appendChild(this.screen);
    wrap.appendChild(this.el);
    this.fit();
  }
  Phone.prototype.fit = function () { this.wrap.style.setProperty('--k', this.wrap.clientWidth / 380); };
  Phone.prototype.home = function (rows, dock) {
    var s = this.screen;
    s.innerHTML = '';
    s.classList.remove('rebuilding', 'keepdock');
    s.appendChild(h('div', 'wall'));
    s.appendChild(h('div', 'sbar', '<span>9:41</span><span><i></i></span>'));
    s.appendChild(h('div', 'cam'));
    s.appendChild(h('div', 'glance', '<span class="wk">WEDNESDAY</span><span class="dt">16 December</span><span class="pills"><span class="pill"><i></i>7:30 alarm</span><span class="pill">84%</span></span>'));
    var grid = h('div', 'grid');
    this.cells = [];
    var self = this;
    rows.forEach(function (k) { var c = cell(k); self.cells.push(c); grid.appendChild(c); });
    s.appendChild(grid);
    var d = h('div', 'dock');
    (dock || ['call', 'chat', 'music', 'web']).forEach(function (k) { d.appendChild(cell(k, { dock: true })); });
    s.appendChild(d);
  };
  Phone.prototype.at = function (el) { // centre of el in screen units
    var r = el.getBoundingClientRect(), sr = this.screen.getBoundingClientRect(), k = sr.width / 360;
    return { x: (r.left + r.width / 2 - sr.left) / k, y: (r.top + r.height / 2 - sr.top) / k };
  };
  Phone.prototype.tap = function (el) {
    var p = this.at(el), d = h('div', 'tapdot');
    d.style.left = p.x + 'px'; d.style.top = p.y + 'px';
    this.screen.appendChild(d);
    void d.offsetWidth; d.classList.add('go');
    setTimeout(function () { d.remove(); }, 600);
  };

  // ---------- the Hatch bar ----------
  var bars = [];
  function Bar(phone, opts) {
    opts = opts || {};
    this.el = h('div', 'hbar' + (opts.inapp ? ' inapp' : ''));
    this.canvas = h('canvas');
    this.sweep = h('div', 'sweep');
    this.face = h('div', 'face');
    this.el.appendChild(this.sweep);
    this.el.appendChild(this.canvas);
    this.el.appendChild(this.face);
    phone.screen.appendChild(this.el);
    this.A = 0; this.target = 0; this.level = 0; this.boost = 0;
    this.label = opts.label == null ? 'Ask Hatch' : opts.label;
    this.idle();
    bars.push(this);
  }
  Bar.prototype.show = function (html, cls) {
    var old = this.face, f = h('div', 'face off' + (cls ? ' ' + cls : ''), html);
    this.el.appendChild(f);
    this.face = f;
    void f.offsetWidth; f.classList.remove('off');
    old.classList.add('off');
    setTimeout(function () { old.remove(); }, 300);
  };
  Bar.prototype.idle = function (chip) {
    this.el.classList.remove('open', 'listen');
    this.target = 0;
    this.sweep.className = 'sweep';
    var inapp = this.el.classList.contains('inapp');
    this.show(chip ? MARK + '<span class="chip">Undo</span>' : MARK + (inapp || !this.label ? '' : '<span>' + this.label + '</span>'));
  };
  Bar.prototype.type = function (text, dur) {
    this.el.classList.add('open');
    this.show('<span class="t"></span><span class="caret"></span>', 'typed');
    var t = this.face.querySelector('.t'), n = 0, step = dur / text.length;
    var iv = setInterval(function () { n++; t.textContent = text.slice(0, n); if (n >= text.length) clearInterval(iv); }, step);
    timers.push(iv);
  };
  Bar.prototype.listen = function (text, dur) {
    this.el.classList.add('open', 'listen');
    this.target = 1; this.mode = 'listen';
    this.show('<span><small>Listening</small><span class="t"></span></span>', 'heard');
    var t = this.face.querySelector('.t'), words = text.split(' '), n = 0;
    var iv = setInterval(function () { n++; t.textContent = words.slice(0, n).join(' '); if (n >= words.length) clearInterval(iv); }, dur / words.length);
    timers.push(iv);
  };
  Bar.prototype.work = function (line) {
    this.el.classList.add('open'); this.el.classList.remove('listen');
    this.mode = 'work'; this.target = 1; this.boost = Math.min(this.boost + 1.5, 2);
    this.show('<span>' + line + '</span>');
  };
  Bar.prototype.done = function (line, back) {
    this.target = 0;
    this.sweep.className = 'sweep' + (back ? ' back' : '');
    var s = this.sweep;
    void s.offsetWidth; s.classList.add('go');
    this.show(CHECK + '<span>' + line + '</span>');
  };

  function drawBars(now) {
    var t = now / 1000;
    bars.forEach(function (b) {
      if (!b.live) return;
      b.A += (b.target - b.A) * 0.08;
      b.boost *= 0.97;
      var c = b.canvas, W = c.clientWidth, H = c.clientHeight;
      if (!W) return;
      var d = Math.min(window.devicePixelRatio || 1, 2);
      if (c.width !== Math.round(W * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); }
      var x = c.getContext('2d');
      x.setTransform(d, 0, 0, d, 0, 0);
      x.clearRect(0, 0, W, H);
      if (b.A < 0.02) return;
      var listen = b.mode === 'listen';
      var amp = listen ? 2 + 7 * (0.5 + 0.5 * Math.sin(t * 5.3) * Math.sin(t * 2.1)) : 4 * (1 + 0.15 * Math.sin(2 * Math.PI * t / 2.4)) * (1 + 0.3 * b.boost);
      var speed = 1 + b.boost;
      var cy = H - 10, x0 = 16, w = W - 32;
      [['#b1ccc4', 0.45, 0.9, 0.22, 0.5, 4.2, 2], ['#abcae4', 0.7, 2.2, 0.5, 0.7, 2.1, 2], ['#84d6c3', 1, 1.5, 0.35, 1, 0, 2.5]].forEach(function (l) {
        x.beginPath();
        for (var i = 0; i <= w; i += 4) {
          var env = Math.pow(Math.sin(Math.PI * i / w), 1.5);
          var y = cy + amp * b.A * l[4] * env * Math.sin(2 * Math.PI * (l[2] * i / w - l[3] * speed * t) + l[5]);
          if (i) x.lineTo(x0 + i, y); else x.moveTo(x0 + i, y);
        }
        x.strokeStyle = l[0]; x.globalAlpha = l[1] * 0.7 * b.A; x.lineWidth = l[6]; x.lineCap = 'round'; x.stroke();
      });
    });
  }

  // ---------- Budget (a made app: spends from the bank's notifications) ----------
  function budgetApp(screen, chart) {
    var a = h('div', 'app budget' + (chart ? ' chart' : ''));
    var bars = [38, 64, 22, 80, 46, 30, 12].map(function (v, i) { return '<i style="--v:' + v + '"><b>' + 'MTWTFSS'[i] + '</b></i>'; }).join('');
    a.innerHTML =
      '<div class="sbar" style="left:28px;right:26px"><span>9:41</span><span><i></i></span></div>' +
      '<h4>Budget</h4>' +
      '<p class="lbl">Left this month</p><div class="amount">&pound;412<small> of &pound;1,200</small></div>' +
      '<div class="meter"><i style="width:66%"></i></div>' +
      '<div class="week">' + bars + '</div>' +
      '<p class="lbl">From your bank&rsquo;s notifications</p>' +
      '<div class="spend"><span>Tesco</span><span>&pound;12.40</span></div>' +
      '<div class="spend"><span>Pret</span><span>&pound;6.10</span></div>' +
      '<div class="spend"><span>Uber</span><span>&pound;9.80</span></div>' +
      '<div class="wash"></div>';
    screen.appendChild(a);
    return a;
  }
  function wash(app) {
    var w = app.querySelector('.wash');
    if (!w) { w = h('div', 'wash'); app.appendChild(w); }
    w.className = 'wash';
    void w.offsetWidth;
    w.classList.add('go');
  }

  // ---------- rebuilt homes ----------
  function statsHome(screen) {
    var w = h('div', 'rebuilt stats');
    w.innerHTML =
      '<div class="day">Wednesday 16 December</div>' +
      '<div class="tiles">' +
      '<div class="tile"><small>Sleep</small><b>7h 12m</b><span>asleep 23:40</span></div>' +
      '<div class="tile"><small>Steps</small><b>8,412</b><span class="bar"><i style="width:84%"></i></span></div>' +
      '<div class="tile hi"><small>Left this month</small><b>&pound;412</b><span>of &pound;1,200</span></div>' +
      '<div class="tile"><small>Lisbon</small><b>12 days</b><span>Fri 19 Dec</span></div>' +
      '</div>' +
      '<div class="next"><small>Next</small>Dentist, 15:30</div>' +
      '<div class="habits"><span class="on">Read</span><span class="on">Run</span><span>No phone after 11</span></div>';
    screen.appendChild(w);
    return w;
  }
  function wordsHome(screen) {
    var w = h('div', 'rebuilt wordhome');
    w.innerHTML = '<div class="day">9:41 &middot; Wednesday</div>' +
      ['Phone', 'Messages', 'Camera', 'Maps', 'Music', 'Budget', 'Habits', 'Gym'].map(function (n) { return '<p>' + n + '</p>'; }).join('');
    screen.appendChild(w);
    return w;
  }
  function dayHome(screen) {
    var w = h('div', 'rebuilt dayhome');
    w.innerHTML =
      '<div class="day">Wednesday 16 December</div>' +
      '<div class="wx"><b>11&deg;</b><span>Clear sky<br>Sunset 16:02</span></div>' +
      '<div class="ag">' +
      '<div class="ev"><small>Up next &middot; 14:30</small><b>Design review</b><span>Studio B &middot; in 25 min</span></div>' +
      '<div class="ev muted"><small>18:00</small><b>Dinner in Soho</b><span>With Alex and Sam</span></div>' +
      '</div>' +
      '<div class="minirow">' +
      '<div class="cell">' + icon('swapshop') + '<span>Swapshop</span></div>' +
      '<div class="cell">' + icon('tripsplit') + '<span>Trip Split</span></div>' +
      '<div class="cell">' + icon('budget') + '<span>Budget</span></div>' +
      '<div class="cell">' + icon('maps') + '<span>Maps</span></div>' +
      '</div>';
    screen.appendChild(w);
    return w;
  }
  function shiftHome(screen) {
    var w = h('div', 'rebuilt shifthome');
    w.innerHTML =
      '<div class="modes"><span>9-5 Work</span><span class="on">17:02 &middot; After hours</span></div>' +
      '<h6>Evening mode</h6>' +
      '<div class="cards">' +
      '<div class="sc">' + icon('music') + '<div><b>Music</b><small>Liked songs</small></div></div>' +
      '<div class="sc">' + icon('maps') + '<div><b>Maps</b><small>14 min home</small></div></div>' +
      '<div class="sc">' + icon('gym') + '<div><b>Gym</b><small>Leg day &middot; set 4</small></div></div>' +
      '<div class="sc">' + icon('tripsplit') + '<div><b>Trip Split</b><small>Lisbon &middot; +&pound;51</small></div></div>' +
      '</div>';
    screen.appendChild(w);
    return w;
  }
  function termHome(screen) {
    var w = h('div', 'rebuilt termhome');
    w.innerHTML =
      '<div class="hdr">HATCH_OS v0.8 // TTY1<br>16 DEC 09:41 &nbsp; BAT 84% &nbsp; P2P OK</div>' +
      '<p class="cmd">&gt; ls ~/apps</p>' +
      '<div class="rows">' +
      '<div class="r"><span>[01] budget</span><span>&pound;412 left</span></div>' +
      '<div class="r"><span>[02] gym</span><span>set 4</span></div>' +
      '<div class="r"><span>[03] swapshop</span><span>6 new</span></div>' +
      '<div class="r"><span>[04] chores</span><span>bins due</span></div>' +
      '<div class="r"><span>[05] messages</span><span>2 unread</span></div>' +
      '</div>' +
      '<p class="cmd">&gt; <span class="cur"></span></p>';
    screen.appendChild(w);
    return w;
  }
  function unlockHome(screen) {
    var w = h('div', 'rebuilt unlockhome');
    var hrs = [[18,'6a'],[32,''],[54,'10a'],[42,''],[76,'2p'],[64,''],[48,'6p'],[85,''],[36,'10p'],[20,'']];
    w.innerHTML =
      '<div class="k">Unlocks today</div>' +
      '<div class="big">47</div>' +
      '<span class="delta">&darr; 18% vs yesterday</span>' +
      '<div class="bars">' + hrs.map(function (b) { return '<i style="height:' + b[0] + '%">' + (b[1] ? '<b>' + b[1] + '</b>' : '') + '</i>'; }).join('') + '</div>' +
      '<div class="minirow">' +
      '<div class="cell">' + icon('call') + '<span>Phone</span></div>' +
      '<div class="cell">' + icon('chat') + '<span>Messages</span></div>' +
      '<div class="cell">' + icon('maps') + '<span>Maps</span></div>' +
      '<div class="cell">' + icon('budget') + '<span>Budget</span></div>' +
      '</div>';
    screen.appendChild(w);
    return w;
  }
  var STUDIO_ORDER = ['words', 'day', 'shift', 'terminal', 'unlocks'];
  var STUDIO_VARIANTS = {
    words: { fn: wordsHome, label: '“Make my home text only. My eight apps, big words, nothing else.”' },
    day: { fn: dayHome, label: '“Make home my day: what’s next, the weather, then my apps”' },
    shift: { fn: shiftHome, label: '“Work apps from 9 to 5, music and maps after”' },
    terminal: { fn: termHome, label: '“Make every app look like an old terminal”' },
    unlocks: { fn: unlockHome, label: '“Count how often I unlock my phone, and show it on home”' }
  };
  // An Android app before and after one sentence: .was goes, .now comes.
  var ANDROID_APPS = {
    podcast: '<div class="aa pod"><div class="art"></div><b>The Night Train</b><small>Episode 41 &middot; 52 min</small><div class="seek"><i></i></div><div class="ctl"><span>&minus;10</span><span class="play"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></span><span>+30</span></div><div class="big now">Skip 90 seconds</div></div>',
    bus: '<div class="aa bus"><div class="map was"><i></i><i></i><i></i><u></u><u></u><u></u></div><div class="stop now"><small>Mill Lane, stop B</small><p><b>38</b><span>Victoria</span><em>2 min</em></p><p><b>19</b><span>Battersea</span><em>6 min</em></p><p><b>38</b><span>Victoria</span><em>11 min</em></p><p><b>341</b><span>Waterloo</span><em>14 min</em></p></div></div>',
    photos: '<div class="aa pho"><div class="pic"></div><div class="acts"><span>Share</span><span>Edit</span><span class="was">Delete</span></div></div>',
    recipe: '<div class="aa rec"><b>Lemon pasta</b><small>Serves 2 &middot; 20 min</small><ol><li>Boil the pasta in salted water.</li><li>Melt the butter with the lemon zest.</li><li>Keep a cup of the water.</li><li>Toss it all until glossy.</li></ol><div class="dim was"></div><div class="lit now">Screen stays on</div></div>'
  };
  function showAndroidApp(p, key) {
    clearTimeout(p.appTimer);
    var s = p.screen;
    s.innerHTML = '';
    var w = h('div', 'android-app', ANDROID_APPS[key]);
    s.appendChild(w);
    s.appendChild(h('div', 'sbar', '<span>9:41</span><span><i></i></span>'));
    s.appendChild(h('div', 'cam'));
    s.appendChild(h('div', 'bubble', MARK));
    if (still) { w.classList.add('done'); return; }
    w.classList.add('working');
    p.appTimer = setTimeout(function () { w.classList.remove('working'); w.classList.add('done'); }, 1500);
  }
  function rebuild(p, w, keepDock) { // the old home goes, the new one comes in, piece by piece
    p.screen.classList.add('rebuilding');
    if (keepDock) p.screen.classList.add('keepdock');
    w.classList.add('in');
  }

  // ---------- timelines ----------
  var timers = [];
  function flight(phone, from, toEl, ms) {
    var a = phone.at(toEl), d = h('div', 'drop');
    phone.screen.appendChild(d);
    var mx = (from.x + a.x) / 2 + 30, my = Math.min(from.y, a.y) - 90;
    var kf = [];
    for (var i = 0; i <= 12; i++) {
      var t = i / 12, u = 1 - t;
      var x = u * u * from.x + 2 * u * t * mx + t * t * a.x;
      var y = u * u * from.y + 2 * u * t * my + t * t * a.y;
      kf.push({ left: x + 'px', top: y + 'px', opacity: i === 12 ? 0 : 1, transform: 'scale(' + (0.6 + t) + ')' });
    }
    d.animate(kf, { duration: ms, easing: 'cubic-bezier(0.3, 0, 0, 1)', fill: 'forwards' });
    setTimeout(function () { d.remove(); }, ms + 50);
  }

  var HOME = ['swapshop', 'tripsplit', 'chores', 'automations', 'shopping', 'gym', 'photos', 'camera'];
  var SCENES = {
    android: { apps: true },
    make: { len: 12000, stillAt: 9000, build: function (p) {
      p.home(['swapshop', 'tripsplit', 'chores', 'automations', 'shopping', 'groupchat', 'photos', null]);
      var bar = new Bar(p);
      return [
        [700, function () { bar.listen('Log my workouts. Same again repeats it', 1600); }],
        [2900, function () { bar.work('Making Gym…'); }],
        [4300, function () { bar.work('Drawing the icon…'); }],
        [5600, function () { bar.work('Trying it out…'); }],
        [6900, function () { bar.done('Gym is ready'); flight(p, { x: 180, y: 700 }, p.cells[7], 620); }],
        [7500, function () { setCell(p.cells[7], 'gym'); p.cells[7].classList.add('born'); }],
        [9000, function () { bar.idle(); }]
      ];
    } },
    before: { len: 12000, stillAt: 200, pair: 'stats', build: function (p, q) {
      p.home(HOME); new Bar(p);
      q.home(HOME);
      var bar = new Bar(q), w = statsHome(q.screen);
      rebuild(q, w, true);
      bar.idle(true);
      return [
        [7200, function () { q.screen.classList.remove('rebuilding', 'keepdock'); w.classList.remove('in'); bar.listen('Put my life on my home screen', 1200); }],
        [8700, function () { bar.work('Rebuilding your home screen…'); }],
        [9900, function () { rebuild(q, w, true); wash(q.screen); }],
        [10400, function () { bar.done('Done'); }],
        [11400, function () { bar.idle(true); }]
      ];
    } },
    words: { len: 11500, stillAt: 7000, interactive: true, build: function (p) {
      p.home(HOME);
      var bar = new Bar(p);
      var activeLayer = null;
      var studioTimers = [];
      function clearStudio() { while (studioTimers.length) clearTimeout(studioTimers.pop()); }
      function showVariant(key, animate) {
        clearStudio();
        var v = STUDIO_VARIANTS[key] || STUDIO_VARIANTS.words;
        if (activeLayer && activeLayer.parentNode) activeLayer.remove();
        activeLayer = v.fn(p.screen);
        p.screen.classList.add('rebuilding');
        if (!animate || still) {
          activeLayer.classList.add('in');
          bar.idle(true);
          return;
        }
        bar.work('Rebuilding your home screen…');
        studioTimers.push(setTimeout(function () {
          activeLayer.classList.add('in');
          wash(p.screen);
        }, 260));
        studioTimers.push(setTimeout(function () { bar.done('Done'); }, 740));
        studioTimers.push(setTimeout(function () { bar.idle(true); }, 1800));
      }
      p.showStudioVariant = showVariant;
      showVariant('words', false);
      return [];
    } },
    change: { len: 11000, stillAt: 8000, build: function (p) {
      p.screen.innerHTML = '';
      var app = budgetApp(p.screen, false);
      var bar = new Bar(p, { inapp: true });
      return [
        [700, function () { bar.type('Add a chart of this week', 1300); }],
        [2300, function () { bar.work('Adding a chart…'); }],
        [3900, function () { bar.work('Trying it out…'); }],
        [4900, function () { app.classList.add('chart'); wash(app); }],
        [5500, function () { bar.done('Done'); }],
        [7400, function () { bar.idle(true); }]
      ];
    } },
    undo: { len: 10500, stillAt: 2000, build: function (p) {
      p.screen.innerHTML = '';
      var app = budgetApp(p.screen, true);
      var bar = new Bar(p, { inapp: true });
      var sheet = h('div', 'sheet',
        '<div class="grab"></div><h5>Changes</h5>' +
        card('big', 'Added a chart of this week', 'Now', false) +
        card('', 'Counts cash I log by hand too', '9:38', true) +
        card('', 'Made Budget', '9:35', true));
      p.screen.appendChild(sheet);
      var cards = sheet.querySelectorAll('.card'), gb = cards[1].querySelector('.gb');
      return [
        [600, function () { sheet.classList.add('up'); }],
        [2400, function () { p.tap(gb); gb.classList.add('press'); }],
        [2900, function () { cards[0].classList.add('gone'); }],
        [3500, function () { sheet.classList.remove('up'); bar.work('Going back…'); }],
        [4700, function () { app.classList.remove('chart'); wash(app); }],
        [5200, function () { bar.done('Done', true); }],
        [7000, function () { bar.idle(true); }]
      ];
    } },
    gym: { len: 12500, stillAt: 8000, build: function (p) {
      p.home(['gym', 'budget', 'habits', 'pills', 'photos', 'camera', 'maps', 'notes']);
      var bar = new Bar(p);
      return [
        [700, function () { bar.listen('Log a set of squats', 1400); }],
        [2600, function () { bar.work('Logging a set…'); }],
        [3700, function () { bar.done('Squats 60 kg × 8, set 3'); }],
        [5600, function () { bar.listen('Same again', 700); }],
        [6900, function () { bar.work('Logging a set…'); }],
        [8000, function () { bar.done('Squats 60 kg × 8, set 4'); }],
        [10300, function () { bar.idle(true); }]
      ];
    } },
    sendA: { len: 10500, stillAt: 7000, pair: 'sendB', build: function (p, q) {
      p.home(['chores', 'budget', 'habits', 'photos', 'camera', 'clock', 'maps', 'notes']);
      q.home(['photos', 'camera', 'clock', 'maps', 'notes', null, null, null]);
      new Bar(p); new Bar(q);
      var dimA = h('div', 'dim'), menu = h('div', 'menu', '<div>Change it</div><div class="s">Share</div><div>History</div><div>Delete</div>');
      var cell0 = p.cells[0], pos = { x: 0, y: 0 };
      p.screen.appendChild(dimA); p.screen.appendChild(menu);
      var send = h('div', 'send', '<h5>Share Chores</h5><p>Sam shared Chores with you: hatch.mempoolsurfer.com/a/chores#&hellip;</p><div class="who"><i>A</i>Alex</div><div class="state"></div>');
      p.screen.appendChild(send);
      var who = send.querySelector('.who'), state = send.querySelector('.state');
      var dimB = h('div', 'dim'), dlg = h('div', 'dialog', icon('chores') + '<h6>Sam shared Chores. Add it?</h6><p>It starts locked, and asks before it uses anything on your phone.</p><div class="btns"><span>Not now</span><span class="add">Add it</span></div>');
      q.screen.appendChild(dimB); q.screen.appendChild(dlg);
      var add = dlg.querySelector('.add');
      var toast = h('div', 'toast', 'Getting Chores…');
      q.screen.appendChild(toast);
      return [
        [500, function () { pos = p.at(cell0); menu.style.left = (pos.x - 30) + 'px'; menu.style.top = (pos.y + 42) + 'px'; p.tap(cell0); dimA.classList.add('in'); menu.classList.add('in'); }],
        [1700, function () { var s = menu.querySelector('.s'); p.tap(s); s.classList.add('press'); }],
        [2100, function () { menu.classList.remove('in'); send.classList.add('up'); }],
        [3000, function () { who.classList.add('in'); }],
        [3800, function () { p.tap(who); who.classList.add('press'); state.textContent = 'Sent to Alex'; }],
        [4800, function () { dimB.classList.add('in'); dlg.classList.add('in'); }],
        [6100, function () { q.tap(add); add.classList.add('press'); }],
        [6500, function () { dlg.classList.remove('in'); dimB.classList.remove('in'); toast.classList.add('in'); send.classList.remove('up'); dimA.classList.remove('in'); }],
        [7000, function () { setCell(q.cells[5], 'chores'); q.cells[5].classList.add('born'); toast.textContent = 'Chores is on your home screen.'; }],
        [9000, function () { toast.classList.remove('in'); }]
      ];
    } }
  };
  function card(pic, line, when, gb) {
    return '<div class="card"><div class="pic ' + pic + '"><i></i><i class="m"></i><i class="b"></i><i class="b"></i><i></i></div><div><p>' + line + '</p><small>' + when + '</small>' + (gb ? '<br><span class="gb">Go back to here</span>' : '') + '</div></div>';
  }

  // ---------- run scenes while on screen ----------
  var phones = [];
  function Runner(def, p, q) { this.def = def; this.p = p; this.q = q; this.t = []; this.on = false; }
  Runner.prototype.reset = function () {
    var self = this;
    bars = bars.filter(function (b) { return !self.p.screen.contains(b.el) && !(self.q && self.q.screen.contains(b.el)); });
    var steps = this.def.build(this.p, this.q);
    bars.forEach(function (b) { if (self.p.screen.contains(b.el) || (self.q && self.q.screen.contains(b.el))) b.live = true; });
    return steps;
  };
  Runner.prototype.start = function () {
    if (this.on) return;
    this.on = true;
    var self = this;
    (function loop() {
      if (!self.on) return;
      var steps = self.reset();
      steps.forEach(function (s) { self.t.push(setTimeout(s[1], s[0])); });
      self.t.push(setTimeout(loop, self.def.len));
    })();
  };
  Runner.prototype.stop = function () { this.on = false; this.t.forEach(clearTimeout); this.t = []; };
  Runner.prototype.still = function () {
    var self = this, steps = this.reset();
    this.p.screen.classList.add('still');
    if (this.q) this.q.screen.classList.add('still');
    steps.forEach(function (s) { if (s[0] <= self.def.stillAt) s[1](); });
  };

  var wraps = {};
  document.querySelectorAll('[data-scene]').forEach(function (w) { wraps[w.dataset.scene] = w; });
  var runners = [];
  Object.keys(SCENES).forEach(function (name) {
    var w = wraps[name];
    if (!w) return;
    var def = SCENES[name], p = new Phone(w), q = def.pair && wraps[def.pair] ? new Phone(wraps[def.pair]) : null;
    phones.push(p); if (q) phones.push(q);
    if (def.apps) {
      var appPicks = document.querySelectorAll('#appPicks button[data-app]');
      appPicks.forEach(function (btn) {
        btn.addEventListener('click', function () {
          appPicks.forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
          showAndroidApp(p, btn.dataset.app);
        });
      });
      showAndroidApp(p, 'podcast');
      if (!still) { // play the first change when it is first seen
        var seen = new IntersectionObserver(function (es) {
          if (es.some(function (e) { return e.isIntersecting; })) {
            seen.disconnect();
            showAndroidApp(p, document.querySelector('#appPicks [aria-pressed="true"]').dataset.app);
          }
        }, { threshold: 0.4 });
        seen.observe(w);
      }
      return;
    }
    if (def.interactive) {
      def.build(p);
      var picks = document.querySelectorAll('#studioPicks button[data-variant]');
      var saidEl = document.getElementById('studioSaid');
      var nextBtn = document.getElementById('studioNext');
      var countEl = document.getElementById('studioCount');
      var idx = 0;
      function select(key, animate) {
        var i = STUDIO_ORDER.indexOf(key);
        idx = i >= 0 ? i : 0;
        var v = STUDIO_VARIANTS[STUDIO_ORDER[idx]];
        picks.forEach(function (btn) { btn.setAttribute('aria-pressed', btn.dataset.variant === STUDIO_ORDER[idx] ? 'true' : 'false'); });
        if (saidEl && v) saidEl.textContent = v.label;
        if (countEl) countEl.textContent = (idx + 1) + ' of ' + STUDIO_ORDER.length;
        if (p.showStudioVariant) p.showStudioVariant(STUDIO_ORDER[idx], animate);
      }
      picks.forEach(function (btn) {
        btn.addEventListener('click', function () { select(btn.dataset.variant, true); });
      });
      if (nextBtn) nextBtn.addEventListener('click', function () { select(STUDIO_ORDER[(idx + 1) % STUDIO_ORDER.length], true); });
      w.style.cursor = 'pointer';
      w.addEventListener('click', function () { select(STUDIO_ORDER[(idx + 1) % STUDIO_ORDER.length], true); });
      return;
    }
    var r = new Runner(def, p, q);
    runners.push(r);
    if (still) { r.still(); return; }
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) r.start(); else r.stop(); });
    }, { threshold: 0.25 });
    io.observe(w);
  });
  window.addEventListener('resize', function () { phones.forEach(function (p) { p.fit(); }); });

  // ---------- the hero's big wave ----------
  var hero = document.getElementById('heroWave');
  function drawHero(t) {
    if (!hero) return;
    var W = hero.clientWidth, H = hero.clientHeight, d = Math.min(window.devicePixelRatio || 1, 2);
    if (hero.width !== Math.round(W * d)) { hero.width = Math.round(W * d); hero.height = Math.round(H * d); }
    var x = hero.getContext('2d');
    x.setTransform(d, 0, 0, d, 0, 0);
    x.clearRect(0, 0, W, H);
    var A = Math.min(H * 0.22, 90), cy = H * 0.62;
    [['#2b8a78', 0.24, 0.9, 0.05, 0.55, 4.2, 2.5], ['#6fb8ff', 0.22, 2.1, 0.08, 0.72, 2.1, 2.5], ['#8af5d9', 0.42, 1.45, 0.06, 1, 0, 3.2]].forEach(function (l) {
      x.beginPath();
      for (var i = 0; i <= W; i += 6) {
        var y = cy + A * l[4] * Math.sin(2 * Math.PI * (l[2] * i / W - l[3] * t) + l[5]);
        if (i) x.lineTo(i, y); else x.moveTo(i, y);
      }
      x.strokeStyle = l[0]; x.globalAlpha = l[1]; x.lineWidth = l[6]; x.lineCap = 'round'; x.stroke();
    });
  }
  var heroOn = true;
  if (hero) new IntersectionObserver(function (es) { heroOn = es[0].isIntersecting; }).observe(hero);
  if (still) { drawHero(0); return; }
  (function frame(now) {
    drawBars(now);
    if (heroOn) drawHero(now / 1000);
    requestAnimationFrame(frame);
  })(performance.now());
})();
