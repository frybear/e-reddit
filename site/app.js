/* e-reddit: a paginated Reddit reader for e-ink screens.
   Deliberately ES5 with no dependencies, because e-reader browsers are old. */
(function () {
  'use strict';

  // Address of the proxy in proxy/, used unless Settings names another. Empty means ask Reddit directly.
  var PROXY = '';

  // ---------- settings ----------
  var DEFAULTS = {
    size: 19, margin: 18, sans: false, images: true, flash: 0, csort: 'confidence', server: '',
    subs: ['popular', 'books', 'askreddit', 'todayilearned', 'worldnews', 'askhistorians', 'eink']
  };
  var S = {};
  (function () {
    var saved = {}, k;
    try { saved = JSON.parse(localStorage.getItem('e-reddit')) || {}; } catch (e) {}
    for (k in DEFAULTS) S[k] = saved[k] === undefined ? DEFAULTS[k] : saved[k];
  })();
  function save() { try { localStorage.setItem('e-reddit', JSON.stringify(S)); } catch (e) {} }

  // ---------- small helpers ----------
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag), k, i;
    for (k in attrs || {}) {
      if (k === 'onclick') n.onclick = attrs[k];
      else if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    }
    kids = kids === undefined || kids === null ? [] : (Array.isArray(kids) ? kids : [kids]);
    for (i = 0; i < kids.length; i++) {
      if (kids[i] === null || kids[i] === undefined || kids[i] === '') continue;
      n.appendChild(kids[i].nodeType ? kids[i] : document.createTextNode(kids[i]));
    }
    return n;
  }
  function link(href, text, cls) {
    var a = { href: href, 'class': cls };
    if (href.charAt(0) !== '#') { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    return el('a', a, text);
  }
  function ago(t) {
    var s = Math.max(0, Date.now() / 1000 - t);
    if (s < 3600) return Math.max(1, Math.floor(s / 60)) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 86400 * 60) return Math.floor(s / 86400) + 'd';
    if (s < 86400 * 730) return Math.floor(s / 86400 / 30) + 'mo';
    return Math.floor(s / 86400 / 365) + 'y';
  }
  function num(n) { return n >= 10000 ? Math.round(n / 1000) + 'k' : String(n); }
  function count(n, word) { return num(n) + ' ' + word + (n === 1 ? '' : 's'); }
  function httpUrl(u) { return /^https?:\/\//i.test(u || '') ? u : null; }
  function enc(s) { return encodeURIComponent(s); }

  // Turn a Reddit URL or path into a route inside this app; null if it isn't one we can show.
  function toRoute(url) {
    var m = /^(?:https?:\/\/(?:[a-z-]+\.)?reddit\.com)?(\/[^#]*)$/i.exec(url), p, c;
    if (!m) {
      m = /^https?:\/\/redd\.it\/(\w+)/i.exec(url);
      return m ? '#/comments/' + m[1] : null;
    }
    p = m[1].split('?')[0].replace(/\/+$/, '');
    if ((c = /^(?:\/(?:r|u|user)\/[\w-]+)?\/comments\/(\w+)(?:\/[^\/]*(?:\/(\w+))?)?$/i.exec(p)))
      return '#/comments/' + c[1] + (c[2] ? '/' + c[2] : '');
    if ((c = /^\/r\/([\w+-]+)(?:\/(hot|new|top|rising))?$/i.exec(p)))
      return '#/r/' + c[1] + (c[2] ? '/' + c[2] : '');
    if ((c = /^\/(?:u|user)\/([\w-]+)$/i.exec(p))) return '#/u/' + c[1];
    return null;
  }

  // Rebuild Reddit's rendered markdown from a whitelist of tags.
  var OK = ' P BR HR UL OL LI BLOCKQUOTE PRE CODE EM STRONG DEL SUP SUB H1 H2 H3 H4 H5 H6 TABLE THEAD TBODY TR TD TH ';
  function clean(html) {
    var doc = document.implementation.createHTMLDocument('');
    var out = document.createDocumentFragment();
    doc.body.innerHTML = html || '';
    (function walk(from, to) {
      var n, t, href, next;
      for (n = from.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) { to.appendChild(document.createTextNode(n.nodeValue)); continue; }
        if (n.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(n.tagName)) continue;
        t = n.tagName;
        next = to;
        if (t === 'A') {
          href = n.getAttribute('href') || '';
          if (S.images && /^https:\/\/(preview|i)\.redd\.it\/.+\.(png|jpe?g|gif|webp)/i.test(href)) {
            to.appendChild(picture(href));
            continue;
          }
          href = toRoute(href) || httpUrl(href);
          if (href) next = to.appendChild(link(href));
        } else if (OK.indexOf(' ' + t + ' ') >= 0) {
          next = to.appendChild(document.createElement(t));
        }
        walk(n, next);
      }
    })(doc.body, out);
    return out;
  }

  // ---------- Reddit data ----------
  var jsonpId = 0;
  function xhr(url, cb) {
    var x = new XMLHttpRequest(), done = false;
    function end(err, data) { if (!done) { done = true; cb(err, data); } }
    x.open('GET', url, true);
    x.timeout = 20000;
    x.onload = function () {
      var d;
      if (x.status !== 200) return end({ status: x.status });
      try { d = JSON.parse(x.responseText); } catch (e) { return end({ status: 0 }); }
      end(null, d);
    };
    x.onerror = x.ontimeout = function () { end({ status: 0 }); };
    x.send();
  }
  function jsonp(url, cb) {
    var name = 'eReddit' + (++jsonpId), s = document.createElement('script'), timer;
    function end(err, data) {
      clearTimeout(timer);
      window[name] = function () {};      // a late reply must not throw
      if (s.parentNode) s.parentNode.removeChild(s);
      if (cb) cb(err, data);
      cb = null;
    }
    window[name] = function (d) {
      if (d && d.error) end({ status: d.error }); else end(null, d);
    };
    s.onerror = function () { end({ status: 0 }); };
    timer = setTimeout(function () { end({ status: 0 }); }, 20000);
    s.src = url + '&jsonp=' + name;
    document.body.appendChild(s);
  }
  function api(path, params, cb) {
    var q = 'raw_json=1', k, url;
    for (k in params) if (params[k]) q += '&' + k + '=' + enc(params[k]);
    var server = S.server || PROXY;
    url = (server || 'https://www.reddit.com') + path + '.json?' + q;
    xhr(url, function (err, d) {
      // status 0 is a network or CORS failure, where a script tag may still get through
      if (err && !err.status && !server) jsonp(url, cb); else cb(err, d);
    });
  }
  function explain(err) {
    var c = err.status;
    if (c === 404) return 'Reddit says this does not exist.';
    if (c === 403) return 'Reddit refused this. The subreddit may be private, or Reddit may be blocking requests from this network.';
    if (c === 429) return 'Reddit says there have been too many requests. Wait a minute, then try again.';
    if (c >= 500) return 'Reddit is having trouble right now.';
    if (S.server || PROXY) return 'Could not reach the proxy at ' + (S.server || PROXY) + '. Check that it is running and that the address in Settings is right.';
    return 'Could not reach Reddit. Check the Wi-Fi connection. If other sites work, Reddit may be blocking this ' +
      'browser; signing in at reddit.com in this browser, or turning off tracking protection, sometimes helps.';
  }

  // ---------- pagination ----------
  // The current view is one element laid out in screen-wide CSS columns; a page turn shifts it sideways.
  var cur = null;        // {key, node, page, title, more}
  var pages = 1, stride = 1, turns = 0;
  var sheet = document.head.appendChild(document.createElement('style'));

  function blocks() { return cur.node.querySelectorAll('p,li,img,h1,h2,pre,.post,.meta,.nav,.comment'); }
  function pageOf(n) {
    return Math.floor((n.getBoundingClientRect().left - cur.node.getBoundingClientRect().left + 1) / stride);
  }
  // Remember what is at the top of the page, so it stays put when text reflows.
  function anchor() {
    var b = blocks(), best = null, i, p;
    for (i = 0; i < b.length; i++) {
      p = pageOf(b[i]);
      if (p === cur.page) return { n: b[i], d: 0 };
      if (p < cur.page) best = { n: b[i], d: cur.page - p };
    }
    return best;
  }
  function layout(keep) {
    var st = $('stage'), v = $('view'), m = S.margin, w, h, f = cur.node.style;
    w = st.clientWidth - 2 * m;
    h = st.clientHeight - 20;
    document.body.className = S.sans ? 'sans' : '';
    sheet.textContent = '.flow{font-size:' + S.size + 'px}.flow img{max-height:' + Math.floor(h * 0.8) + 'px}';
    v.style.left = m + 'px'; v.style.top = '10px';
    v.style.width = w + 'px'; v.style.height = h + 'px';
    v.scrollLeft = 0; v.scrollTop = 0;
    f.width = w + 'px'; f.height = h + 'px';
    f.webkitColumnWidth = f.columnWidth = w + 'px';
    f.webkitColumnGap = f.columnGap = 2 * m + 'px';
    stride = w + 2 * m;
    measure();
    show(keep && keep.n ? pageOf(keep.n) + keep.d : cur.page);
  }
  function measure() {
    var end = cur.node.lastChild;
    if (!end || end.className !== 'end') {
      end = cur.node.querySelector('.end') || el('div', { 'class': 'end' });
      cur.node.appendChild(end);
    }
    pages = pageOf(end) + 1;
  }
  function show(p) {
    cur.page = Math.max(0, Math.min(p, pages - 1));
    cur.node.style.left = -cur.page * stride + 'px';
    $('count').textContent = (cur.page + 1) + ' / ' + pages + (cur.more ? '+' : '');
    $('prev').disabled = cur.page === 0;
    $('next').disabled = cur.page >= pages - 1 && !cur.more;
    $('skip').disabled = !cur.node.querySelector('.root');
  }
  function turn(d) {
    var to = cur.page + d;
    if (to < 0) return;
    if (to >= pages) { if (cur.more) cur.more(); return; }
    show(to);
    if (S.flash && ++turns % S.flash === 0) {
      $('flash').style.display = 'block';
      setTimeout(function () { $('flash').style.display = 'none'; }, 250);
    }
  }
  function reflow() { layout(anchor()); }
  // Image loads arrive in bursts; one reflow per burst means fewer e-ink refreshes.
  var reflowTimer;
  function reflowSoon() { clearTimeout(reflowTimer); reflowTimer = setTimeout(reflow, 300); }

  // ---------- views ----------
  var cache = [], token = 0;
  function mount(view) {
    var v = $('view');
    clearTimeout(reflowTimer);
    if (v.firstChild) v.removeChild(v.firstChild);
    cur = view;
    v.appendChild(view.node);
    $('top').textContent = view.title;
    document.title = view.title + ' - e-reddit';
    layout();
  }
  function view(key, title, kids) {
    return { key: key, title: title, page: 0, more: null, node: el('div', { 'class': 'flow' }, kids) };
  }
  function keep(v) {
    cache.push(v);
    if (cache.length > 8) cache.shift();
    mount(v);
  }
  function forget(key) { cache = cache.filter(function (v) { return v.key !== key; }); }
  function message(key, title, text) {
    mount(view(key, title, [el('p', null, text), button('Try again', function () { forget(key); route(); })]));
  }
  function button(text, fn, on) {
    return el('button', { type: 'button', 'class': 'btn' + (on ? ' on' : ''), onclick: fn }, text);
  }
  // Fetch, ignoring the answer if the reader has moved on meanwhile.
  function load(key, title, path, params, done) {
    var mine = token;
    mount(view(key, title, el('p', null, 'Loading…')));
    api(path, params, function (err, d) {
      if (mine !== token) return;
      if (err) return message(key, title, explain(err));
      try { done(d); } catch (e) { message(key, title, 'Reddit sent something this reader could not understand.'); }
    });
  }

  function picture(src, w, h) {
    var i = el('img', { alt: 'Image', width: w, height: h });
    i.style.width = i.style.height = 'auto';
    i.onload = reflowSoon;
    i.onerror = function () { if (i.parentNode) i.parentNode.replaceChild(el('p', null, '[image unavailable]'), i); reflowSoon(); };
    i.src = src;
    return i;
  }
  function pickSize(list, source) {
    var want = Math.min(1080, $('stage').clientWidth * (window.devicePixelRatio || 1)), i;
    for (i = 0; i < (list || []).length; i++) if ((list[i].width || list[i].x) >= want) return list[i];
    return source || list[list.length - 1];
  }

  function postRow(p) {
    return el('div', { 'class': 'post' }, [
      link('#/comments/' + p.id, p.title, 'title'),
      el('div', { 'class': 'meta' }, [
        p.over_18 ? el('span', { 'class': 'tag' }, 'NSFW') : null, p.over_18 ? ' ' : null,
        link('#/r/' + p.subreddit, 'r/' + p.subreddit),
        ' · ' + count(p.score, 'point') + ' · ' + count(p.num_comments, 'comment') + ' · ' + ago(p.created_utc) +
        (p.is_self ? '' : ' · ' + p.domain)
      ])
    ]);
  }
  function commentRow(c) {   // on user pages
    return el('div', { 'class': 'comment root' }, [
      el('div', { 'class': 'meta' }, link('#/comments/' + c.link_id.slice(3) + '/' + c.id, 'On: ' + c.link_title)),
      el('div', null, clean(c.body_html))
    ]);
  }

  function listing(key, title, path, params, head) {
    load(key, title, path, params, function (d) {
      var v = view(key, title, head), seen = {}, busy = false;
      function add(d) {
        d.data.children.forEach(function (c) {
          if (seen[c.data.name]) return;
          seen[c.data.name] = 1;
          v.node.appendChild(c.kind === 't1' ? commentRow(c.data) : postRow(c.data));
        });
        params.after = d.data.after;
        v.more = d.data.after ? more : null;
      }
      function more() {
        if (busy) return;
        busy = true;
        $('count').textContent = 'Loading…';
        api(path, params, function (err, d) {
          busy = false;
          if (err) { if (cur === v) $('count').textContent = 'Failed'; return; }
          add(d);
          if (cur !== v) return;
          measure();
          show(v.page + 1);
        });
      }
      add(d);
      if (!Object.keys(seen).length) v.node.appendChild(el('p', null, 'Nothing here.'));
      keep(v);
    });
  }

  function subreddit(key, sub, sort, t) {
    var base = '#/r/' + sub, fav = S.subs.indexOf(sub.toLowerCase()) >= 0, nav, times;
    sort = sort || 'hot';
    nav = el('div', { 'class': 'nav' }, ['hot', 'new', 'top', 'rising'].map(function (s) {
      return link(base + '/' + s, s, s === sort ? 'on' : '');
    }).concat(button(fav ? 'Remove from Home' : 'Add to Home', function () {
      var i = S.subs.indexOf(sub.toLowerCase());
      if (i >= 0) S.subs.splice(i, 1); else S.subs.push(sub.toLowerCase());
      save();
      this.textContent = i >= 0 ? 'Add to Home' : 'Remove from Home';
    })));
    if (sort === 'top') {
      t = t || 'day';
      times = el('div', { 'class': 'nav' }, ['day', 'week', 'month', 'year', 'all'].map(function (x) {
        return link(base + '/top/' + x, x, x === t ? 'on' : '');
      }));
    }
    listing(key, 'r/' + sub + ' · ' + sort, '/r/' + sub + '/' + sort, { limit: 25, t: sort === 'top' ? t : '' }, [nav, times]);
  }

  function media(p) {
    var out = [], src = p.crosspost_parent_list && p.crosspost_parent_list[0] || p, prev, m;
    if (S.images) {
      if (src.gallery_data && src.media_metadata) {
        src.gallery_data.items.forEach(function (g) {
          var x = src.media_metadata[g.media_id], s;
          if (!x || !x.s) return;
          s = pickSize(x.p, x.s);
          if (s.u || s.gif) out.push(picture(s.u || s.gif, s.x, s.y));
          if (g.caption) out.push(el('p', null, g.caption));
        });
      } else if ((prev = src.preview && src.preview.images && src.preview.images[0]) && !src.is_self) {
        m = pickSize(prev.resolutions, prev.source);
        out.push(picture(m.url, m.width, m.height));
      }
    }
    if (!p.is_self) {
      m = toRoute(p.url || '') || httpUrl(p.url);
      if (m) out.push(el('p', null, link(m, src.is_video ? 'Watch the video on Reddit' : 'Open: ' + p.domain)));
    }
    return out;
  }

  function post(key, id, cid) {
    load(key, 'Loading', '/comments/' + id, { comment: cid, sort: S.csort, limit: 200 }, function (d) {
      var p = d[0].data.children[0].data, kids;
      kids = [
        el('h1', null, p.title),
        el('div', { 'class': 'meta' }, [
          link('#/r/' + p.subreddit, 'r/' + p.subreddit), ' · ', link('#/u/' + p.author, 'u/' + p.author),
          ' · ' + count(p.score, 'point') + ' · ' + ago(p.created_utc) + (p.over_18 ? ' · NSFW' : '')
        ])
      ];
      if (cid) kids.push(el('p', null, link('#/comments/' + id, 'One thread shown. See all comments')));
      else {
        kids = kids.concat(media(p));
        if (p.selftext_html) kids.push(el('div', null, clean(p.selftext_html)));
      }
      kids.push(el('h2', null, count(p.num_comments, 'comment')));
      (function walk(list, depth) {
        (list || []).forEach(function (c) {
          var x = c.data, n, own;
          if (c.kind === 'more') {
            own = x.parent_id.slice(0, 3) === 't3_';
            n = el('div', { 'class': 'comment' + (depth ? ' reply' : ' root') }, own
              ? link('https://www.reddit.com' + p.permalink, count(x.count, 'more comment') + ' on Reddit')
              : link('#/comments/' + id + '/' + x.parent_id.slice(3), x.count ? count(x.count, 'more repl').replace(/repl(s?)$/, function (_, s) { return s ? 'replies' : 'reply'; }) : 'Continue this thread'));
          } else {
            n = el('div', { 'class': 'comment' + (depth ? ' reply' : ' root') }, [
              el('div', { 'class': 'meta' }, x.author + (x.is_submitter ? ' (OP)' : '') +
                (x.score_hidden ? '' : ' · ' + count(x.score, 'point')) + ' · ' + ago(x.created_utc)),
              el('div', null, clean(x.body_html))
            ]);
          }
          n.style.marginLeft = Math.min(depth, 6) * 0.7 + 'em';
          kids.push(n);
          if (x.replies && x.replies.data) walk(x.replies.data.children, depth + 1);
        });
      })(d[1].data.children, 0);
      keep(view(key, 'r/' + p.subreddit + ' · ' + p.title, kids));
    });
  }

  function home(key) {
    var input = el('input', { type: 'text', placeholder: 'Subreddit, Reddit link or search', autocapitalize: 'off', autocorrect: 'off', 'aria-label': 'Subreddit, link or search' });
    function go(e) {
      var q = input.value.trim(), r;
      if (e) e.preventDefault();
      if (!q) return;
      r = toRoute(q) || toRoute('/' + q.replace(/^\/+/, '')) || (/^\w{2,21}$/.test(q) ? '#/r/' + q : '#/search/' + enc(q));
      location.hash = r;
    }
    function search() { if (input.value.trim()) location.hash = '#/search/' + enc(input.value.trim()); }
    var form = el('form', null, [input, el('button', { type: 'submit', 'class': 'btn' }, 'Open'), button('Search posts', search)]);
    form.onsubmit = go;
    mount(view(key, 'e-reddit', [
      form,
      el('h2', null, 'Subreddits'),
      el('div', { 'class': 'nav' }, S.subs.map(function (s) { return link('#/r/' + s, 'r/' + s); })),
      el('h2', null, 'Reading'),
      el('p', null, 'Tap the right side to go forward, the left side to go back. Swipes, arrow keys and page buttons work too. ' +
        'In a post, Skip jumps to the next comment thread. Tap the page number to go to a page.'),
      el('div', { 'class': 'nav' }, link('#/settings', 'Settings'))
    ]));
  }

  function settings(key) {
    var page = cur && cur.key === key ? cur.page : 0, v;
    function group(title, prop, opts) {
      return [el('h2', null, title), el('div', null, opts.map(function (o) {
        return button(o[0], function () { S[prop] = o[1]; save(); cache = []; settings(key); }, S[prop] === o[1]);
      }))];
    }
    var server = el('input', { type: 'text', value: S.server, placeholder: PROXY || 'https://www.reddit.com', autocapitalize: 'off', 'aria-label': 'Reddit server address' });
    v = view(key, 'Settings', [].concat(
      group('Text size', 'size', [['S', 16], ['M', 19], ['L', 23], ['XL', 28], ['XXL', 34]]),
      group('Typeface', 'sans', [['Serif', false], ['Sans', true]]),
      group('Margins', 'margin', [['Narrow', 10], ['Normal', 18], ['Wide', 36]]),
      group('Images', 'images', [['Show', true], ['Hide', false]]),
      group('Comment order', 'csort', [['Best', 'confidence'], ['Top', 'top'], ['New', 'new'], ['Old', 'old']]),
      group('Black flash to clear ghosting', 'flash', [['Off', 0], ['Every page', 1], ['Every 5', 5], ['Every 10', 10]]),
      [el('h2', null, 'Reddit server (advanced)'),
        el('p', null, 'If Reddit blocks this browser, enter the address of your proxy. Leave empty for the default.'),
        server,
        button('Save server', function () {
          var u = server.value.trim().replace(/\/+$/, '');
          if (u && !httpUrl(u)) { this.textContent = 'Must start with https://'; return; }
          S.server = u; save(); cache = [];
          this.textContent = 'Saved';
        })]
    ));
    v.page = page;
    mount(v);
  }

  // ---------- routing ----------
  function route() {
    var key = location.hash || '#/', p = key.slice(2).split('/'), i, q;
    token++;
    for (i = 0; i < cache.length; i++) if (cache[i].key === key) return mount(cache[i]);
    if (p[0] === 'r' && p[1]) subreddit(key, p[1], p[2], p[3]);
    else if (p[0] === 'comments' && p[1]) post(key, p[1], p[2]);
    else if (p[0] === 'u' && p[1]) listing(key, 'u/' + p[1], '/user/' + p[1], { limit: 25 }, [el('h1', null, 'u/' + p[1])]);
    else if (p[0] === 'search' && p[1]) {
      try { q = decodeURIComponent(p[1]); } catch (e) { q = p[1]; }
      listing(key, 'Search: ' + q, '/search', { q: q, limit: 25 }, [el('h1', null, 'Search: ' + q)]);
    } else if (p[0] === 'settings') settings(key);
    else home(key);
  }

  // ---------- input ----------
  function typing() { return document.activeElement && document.activeElement.tagName === 'INPUT'; }
  $('prev').onclick = function () { turn(-1); };
  $('next').onclick = function () { turn(1); };
  $('home').onclick = function () { location.hash = '#/'; };
  $('back').onclick = function () { if (history.length > 1) history.back(); else location.hash = '#/'; };
  $('count').onclick = function () {
    var n = parseInt(window.prompt('Go to page (1 to ' + pages + ')', cur.page + 1), 10);
    if (n) show(n - 1);
  };
  $('skip').onclick = function () {
    var r = cur.node.querySelectorAll('.root'), i, p;
    for (i = 0; i < r.length; i++) if ((p = pageOf(r[i])) > cur.page) return show(p);
    turn(1);
  };

  var start = null, swiped = 0;
  $('stage').addEventListener('touchstart', function (e) {
    start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  });
  $('stage').addEventListener('touchend', function (e) {
    var t = e.changedTouches[0], dx, dy;
    if (!start) return;
    dx = t.clientX - start.x; dy = t.clientY - start.y;
    start = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 40) return;
    swiped = Date.now();
    turn((Math.abs(dx) > Math.abs(dy) ? dx : dy) < 0 ? 1 : -1);
  });
  $('stage').addEventListener('click', function (e) {
    var n = e.target;
    if (Date.now() - swiped < 400) { e.preventDefault(); return; }
    for (; n && n !== this; n = n.parentNode) if (/^(A|BUTTON|INPUT)$/.test(n.tagName)) return;
    if (typing()) { document.activeElement.blur(); return; }
    if (window.getSelection && String(window.getSelection())) return;
    turn(e.clientX < this.clientWidth * 0.35 ? -1 : 1);
  });
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode, onControl = /^(A|BUTTON)$/.test((document.activeElement || {}).tagName);
    if (typing() || e.ctrlKey || e.altKey || e.metaKey) return;
    if (k === 32 && onControl) return;
    if (k === 39 || k === 40 || k === 34 || (k === 32 && !e.shiftKey)) turn(1);
    else if (k === 37 || k === 38 || k === 33 || k === 32) turn(-1);
    else if (k === 36) show(0);
    else if (k === 35) show(pages - 1);
    else return;
    e.preventDefault();
  });
  // Tabbing to a link on another page makes the browser scroll; turn to that page instead.
  $('view').addEventListener('focus', function (e) {
    if (e.target === this) return;
    this.scrollLeft = 0;
    if (pageOf(e.target) !== cur.page) show(pageOf(e.target));
  }, true);
  $('view').addEventListener('scroll', function () { this.scrollLeft = 0; this.scrollTop = 0; });

  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    // an on-screen keyboard also resizes the window; leave the page alone while typing
    resizeTimer = setTimeout(function () { if (!typing()) reflow(); }, 200);
  });
  window.addEventListener('hashchange', route);
  route();
})();
