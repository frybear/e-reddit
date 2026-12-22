// ==UserScript==
// @name         e-reddit
// @namespace    https://frybear.github.io/e-reddit/
// @version      0.1.1
// @description  Shows Reddit as black-on-white pages you turn, for e-ink screens
// @match        https://reddit.com/*
// @match        https://www.reddit.com/*
// @match        https://old.reddit.com/*
// @match        https://new.reddit.com/*
// @match        https://sh.reddit.com/*
// @noframes
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @updateURL    https://frybear.github.io/e-reddit/e-reddit.user.js
// @downloadURL  https://frybear.github.io/e-reddit/e-reddit.user.js
// ==/UserScript==

/* Reads the Reddit page the browser has already loaded and redraws it as pages, on top of the original.
   It makes no requests of its own: "load more" scrolls or clicks the original page underneath. */
(function () {
  'use strict';

  const VERSION = '0.1.1';

  // ---------- which pages to redraw ----------
  const SORT = '(?:best|hot|new|top|rising|controversial)';
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const postId = (/\/comments\/(\w+)/.exec(path) || [])[1];
  const isListing = new RegExp('^(?:/|/' + SORT + '|(?:/r/[\\w+-]+)?/search|/r/[\\w+-]+(?:/' + SORT + ')?|/(?:u|user)/[\\w-]+(?:/\\w+)?)$', 'i').test(path);
  if (!postId && !isListing) return;            // login, settings, messages and so on stay as they are
  const sub = (/^\/r\/([\w+-]+)/.exec(path) || [])[1];

  // ---------- settings ----------
  const S = {
    on: true, size: 19, margin: 18, sans: false, images: true, flash: 0, host: '',
    subs: ['popular', 'books', 'askreddit', 'todayilearned', 'worldnews', 'askhistorians', 'eink'],
  };
  try {
    const raw = typeof GM_getValue === 'function' ? GM_getValue('settings', '{}') : localStorage.getItem('e-reddit');
    Object.assign(S, JSON.parse(raw || '{}'));
  } catch (e) { /* keep the defaults */ }
  function save() {
    const raw = JSON.stringify(S);
    if (typeof GM_setValue === 'function') GM_setValue('settings', raw);
    else try { localStorage.setItem('e-reddit', raw); } catch (e) { /* not saved */ }
  }

  // ---------- helpers ----------
  function el(tag, attrs, kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'onclick') n.addEventListener('click', attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    }
    for (const c of [].concat(kids === undefined ? [] : kids)) if (c !== null && c !== undefined && c !== '') n.append(c);
    return n;
  }
  function resolve(href) {
    try {
      const u = new URL(href, location.href);
      return /^https?:$/.test(u.protocol) ? u : null;
    } catch (e) { return null; }
  }
  function link(href, text, cls) {
    const u = resolve(href);
    if (!u) return el('span', null, text);
    const reddit = /(^|\.)reddit\.com$/.test(u.hostname);
    if (reddit && /^((www|old|new|sh)\.)?reddit\.com$/.test(u.hostname)) u.hostname = S.host || location.hostname;
    return el('a', { href: u.href, class: cls, target: reddit ? null : '_blank', rel: reddit ? null : 'noopener noreferrer' }, text);
  }
  function button(text, fn, on) {
    return el('button', { type: 'button', class: 'btn' + (on ? ' on' : ''), onclick: fn }, text);
  }
  function ago(when) {
    const t = typeof when === 'number' ? when : Date.parse(when), s = (Date.now() - t) / 1000;
    if (!(t > 0)) return '';
    if (s < 3600) return Math.max(1, Math.floor(s / 60)) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 86400 * 60) return Math.floor(s / 86400) + 'd';
    if (s < 86400 * 730) return Math.floor(s / 86400 / 30) + 'mo';
    return Math.floor(s / 86400 / 365) + 'y';
  }
  function count(n, word) {
    if (n === null || n === undefined || n === '' || isNaN(n)) return '';
    return (n >= 10000 ? Math.round(n / 1000) + 'k' : n) + ' ' + word + (Number(n) === 1 ? '' : 's');
  }
  const dots = (list) => list.filter(Boolean).join(' · ');
  const text = (n) => (n ? n.textContent.trim().replace(/\s+/g, ' ') : '');

  const PICTURE = /^https:\/\/(preview|i|external-preview)\.(redd\.it|redditmedia\.com)\//i;
  function picture(src) {
    const i = el('img', { alt: 'Image' });
    i.onload = reflowSoon;
    i.onerror = () => { i.replaceWith(el('p', null, '[image unavailable]')); reflowSoon(); };
    i.src = src;
    return i;
  }

  // Copy a post or comment body, keeping only a whitelist of tags and none of the attributes.
  const KEEP = new Set('P BR HR UL OL LI BLOCKQUOTE PRE CODE EM STRONG I B DEL S SUP SUB H1 H2 H3 H4 H5 H6 TABLE THEAD TBODY TR TD TH'.split(' '));
  const DROP = /^(SCRIPT|STYLE|SVG|BUTTON|TEMPLATE|FORM|INPUT|TEXTAREA|VIDEO|IFRAME|FACEPLATE-SCREEN-READER-CONTENT)$/i;
  function copy(from, to) {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) { to.append(n.nodeValue); continue; }
      if (n.nodeType !== 1 || DROP.test(n.tagName)) continue;
      let next = to;
      if (n.tagName === 'IMG') {
        const src = n.currentSrc || n.src;
        if (S.images && PICTURE.test(src)) to.append(picture(src));
        continue;
      }
      if (n.tagName === 'A') {
        const href = n.getAttribute('href') || '';
        if (S.images && !n.querySelector('img') && PICTURE.test(href)) { to.append(picture(href)); continue; }
        if (href && !n.querySelector('img')) { next = link(href); to.append(next); }
      } else if (n.matches('.md-spoiler-text, shreddit-spoiler')) {
        next = el('span', { class: 'spoiler', role: 'button' });
        next.addEventListener('click', (e) => { e.currentTarget.classList.add('seen'); });
        to.append(next);
      } else if (KEEP.has(n.tagName)) {
        next = document.createElement(n.tagName);
        to.append(next);
      }
      copy(n, next);
    }
    return to;
  }

  // ---------- reading Reddit's page ----------
  // Two layouts: the current one uses <shreddit-*> elements, old.reddit.com uses .thing blocks.
  const old = () => !!document.querySelector('#siteTable, .thing');

  function readPost(n) {
    const a = (k) => n.getAttribute(k);
    if (n.tagName === 'SHREDDIT-POST') {
      return {
        n, id: a('id') || a('permalink'), title: a('post-title') || text(n.querySelector('[slot="title"]')), href: a('permalink'),
        sub: a('subreddit-prefixed-name'), author: a('author'), score: a('score'), comments: a('comment-count'),
        time: a('created-timestamp'), url: a('content-href'), domain: a('domain'), type: a('post-type'),
        nsfw: n.hasAttribute('nsfw') || n.hasAttribute('is-nsfw'),
      };
    }
    return {
      n, id: a('data-fullname'), title: text(n.querySelector('a.title')), href: a('data-permalink'),
      sub: a('data-subreddit-prefixed'), author: a('data-author'), score: a('data-score'), comments: a('data-comments-count'),
      time: Number(a('data-timestamp')), url: a('data-url'), domain: a('data-domain'), type: '',
      nsfw: a('data-nsfw') === 'true',
    };
  }

  function postItem(p) {
    return {
      key: p.id,
      make: () => el('div', { class: 'post' }, [
        link(p.href, p.title, 'title'),
        el('div', { class: 'meta' }, [
          p.nsfw ? el('span', { class: 'tag' }, 'NSFW') : '', p.nsfw ? ' ' : '',
          p.sub ? link('/' + p.sub.replace(/^\//, ''), p.sub) : '',
          ((t) => (t && p.sub ? ' · ' : '') + t)(dots([count(p.score, 'point'), ago(p.time), /^self\./.test(p.domain || '') ? '' : p.domain])),
          count(p.comments, 'comment') ? ' · ' : '', count(p.comments, 'comment') ? link(p.href, count(p.comments, 'comment')) : '',
        ]),
      ]),
    };
  }

  function listingItems() {
    const items = [];
    if (old()) {
      for (const n of document.querySelectorAll('#siteTable .thing.link:not(.promoted), #siteTable .thing.comment')) {
        if (n.classList.contains('link')) items.push(postItem(readPost(n)));
        else items.push(commentItem(n, text(n.querySelector('.parent a.title')), 0));
      }
      for (const n of document.querySelectorAll('.search-result-link')) {
        const a = n.querySelector('a.search-title');
        if (a) items.push(postItem({ id: a.href, title: text(a), href: a.href, sub: text(n.querySelector('.search-subreddit-link')), comments: parseInt(text(n.querySelector('.search-comments')).replace(/,/g, ''), 10), time: (n.querySelector('time') || { dateTime: '' }).dateTime }));
      }
      return items;
    }
    for (const n of document.querySelectorAll('shreddit-post')) {
      const p = readPost(n);
      if (p.title && p.href) items.push(postItem(p));
    }
    if (items.length) return items;
    // Search results and any layout not known here: fall back to links that lead to posts.
    const seen = new Set();
    for (const a of document.querySelectorAll('a[href*="/comments/"]')) {
      const m = /\/(r|user)\/([\w-]+)\/comments\/(\w+)/.exec(a.getAttribute('href'));
      const title = text(a) || a.getAttribute('aria-label');
      if (!m || seen.has(m[3]) || !title || title.length < 8 || /^[\d.,k]+ comments?$/i.test(title)) continue;
      seen.add(m[3]);
      items.push(postItem({ id: m[3], title, href: a.getAttribute('href'), sub: (m[1] === 'r' ? 'r/' : 'u/') + m[2] }));
    }
    return items;
  }

  function commentItem(n, context, depth) {
    const isNew = n.tagName === 'SHREDDIT-COMMENT';
    return {
      key: n.getAttribute(isNew ? 'thingid' : 'data-fullname') || n.id,
      make: () => {
        let author, score, time, body, op;
        if (isNew) {
          author = n.getAttribute('author'); score = n.getAttribute('score');
          const t = [...n.querySelectorAll('time, faceplate-timeago')].find((x) => x.closest('shreddit-comment') === n);
          time = n.getAttribute('created') || (t && (t.getAttribute('datetime') || t.getAttribute('ts')));
          body = [...n.querySelectorAll('[slot="comment"], .md')].find((x) => x.closest('shreddit-comment') === n);
          op = n.hasAttribute('is-op') || author && author === (readMain() || {}).author;
        } else {
          const entry = n.querySelector(':scope > .entry') || n;
          author = n.getAttribute('data-author') || text(entry.querySelector('.author'));
          score = parseInt((entry.querySelector('.score.unvoted') || { title: '' }).title, 10);
          time = (entry.querySelector('time') || { dateTime: '' }).dateTime;
          body = entry.querySelector('.usertext-body .md');
          op = !!entry.querySelector('.author.submitter');
        }
        const box = el('div', { class: 'comment ' + (depth ? 'reply' : 'root') }, [
          el('div', { class: 'meta' }, dots([context && 'On: ' + context, (author || '[deleted]') + (op ? ' (OP)' : ''), count(score, 'point'), ago(time)])),
          body ? copy(body, el('div')) : el('p', null, '[removed]'),
        ]);
        box.style.marginLeft = Math.min(depth, 6) * 0.7 + 'em';
        return box;
      },
    };
  }

  const ids = new WeakMap();
  let nextId = 0;
  function moreItem(n, depth) {   // a "more replies" control in the original page
    if (!ids.has(n)) ids.set(n, 'more' + (++nextId));
    return {
      key: ids.get(n), source: n,
      make: () => {
        const label = text(n) || 'More replies', goes = n.tagName === 'A' && /\/comments\//.test(n.getAttribute('href') || '');
        const box = el('div', { class: 'more' }, goes ? link(n.getAttribute('href'), label)
          : button(label, (e) => { e.currentTarget.textContent = 'Loading…'; n.click(); }));
        box.style.marginLeft = Math.min(depth, 6) * 0.7 + 'em';
        return box;
      },
    };
  }

  function commentItems() {
    const items = [];
    if (old()) {
      for (const n of document.querySelectorAll('.commentarea .thing.comment, .commentarea .morecomments a, .commentarea .deepthread a')) {
        let depth = -1;
        for (let p = n; p; p = p.parentElement) if (p.matches('.thing')) depth++;
        depth = Math.max(0, depth);
        items.push(n.tagName === 'A' ? moreItem(n, depth) : commentItem(n, '', depth));
      }
      return items;
    }
    for (const n of document.querySelectorAll('shreddit-comment, shreddit-comment-tree button, shreddit-comment-tree a[href*="/comments/"]')) {
      if (n.tagName === 'SHREDDIT-COMMENT') items.push(commentItem(n, '', Number(n.getAttribute('depth')) || 0));
      else if (/more repl|continue this thread/i.test(text(n))) {
        const c = n.closest('shreddit-comment');
        items.push(moreItem(n, c ? (Number(c.getAttribute('depth')) || 0) + 1 : 0));
      }
    }
    return items;
  }

  function readMain() {
    const all = [...document.querySelectorAll('shreddit-post, #siteTable .thing.link')];
    const n = all.find((x) => (x.getAttribute('id') || '').endsWith(postId) || x.getAttribute('data-fullname') === 't3_' + postId) || all[0];
    return n ? readPost(n) : null;
  }
  function pictures(p) {
    const found = new Map();
    const add = (src) => { const u = src && resolve(src); if (u && PICTURE.test(u.href) && !found.has(u.pathname)) found.set(u.pathname, u.href); };
    if (/^https:\/\/i\.redd\.it\//.test(p.url || '')) { add(p.url); return [...found.values()]; }
    for (const i of p.n.querySelectorAll('[slot="post-media-container"] img, gallery-carousel img, .media-gallery img, .media-preview img')) {
      if (!/background/.test(i.className)) add(i.currentSrc || i.getAttribute('src') || i.getAttribute('data-lazy-src'));
    }
    return [...found.values()];
  }
  function postHead() {
    const p = readMain();
    if (!p) return null;
    const body = p.n.querySelector('[slot="text-body"] .md, [property="schema:articleBody"], [slot="text-body"], .expando .usertext-body .md');
    const pics = S.images ? pictures(p) : [];
    const u = resolve(p.url || ''), external = u && !u.pathname.includes('/comments/' + postId) && !/^i\.redd\.it$/.test(u.hostname) && !u.pathname.startsWith('/gallery/');
    return {
      sig: [p.title, body ? body.textContent.length : 0, pics.join()].join('|'),
      make: () => el('div', { class: 'head' }, [
        el('h1', null, p.title),
        el('div', { class: 'meta' }, [p.sub ? link('/' + p.sub, p.sub) : '', ' · ',
          p.author ? link('/user/' + p.author, 'u/' + p.author) : '', ' · ' + dots([count(p.score, 'point'), ago(p.time), p.nsfw && 'NSFW'])]),
        ...pics.map(picture),
        external ? el('p', null, link(p.url, p.type === 'video' || u.hostname === 'v.redd.it' ? 'Watch the video' : 'Open: ' + (p.domain || u.hostname))) : '',
        body ? copy(body, el('div')) : '',
        el('h2', null, count(p.comments, 'comment') || 'Comments'),
      ]),
    };
  }
  function listingHead() {
    const base = sub ? '/r/' + sub : '';
    if (/search|\/(u|user)\//.test(path)) return { sig: 'x', make: () => el('h1', null, /search/.test(path) ? 'Search: ' + (new URLSearchParams(location.search).get('q') || '') : path.slice(1)) };
    return {
      sig: 'x',
      make: () => el('div', { class: 'nav' }, ['hot', 'new', 'top', 'rising'].map((s) => link(base + '/' + s + '/', s, path.endsWith('/' + s) ? 'on' : ''))
        .concat(sub ? button(S.subs.includes(sub.toLowerCase()) ? 'Remove from Menu' : 'Add to Menu', (e) => {
          const name = sub.toLowerCase(), i = S.subs.indexOf(name);
          if (i >= 0) S.subs.splice(i, 1); else S.subs.push(name);
          save();
          e.currentTarget.textContent = i >= 0 ? 'Add to Menu' : 'Remove from Menu';
        }) : [])),
    };
  }

  // ---------- the reader's own screen ----------
  const CSS = `
:host { all: initial; }
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
#app { position: fixed; inset: 0; z-index: 2147483647; background: #fff; color: #000; font-family: Georgia, "Noto Serif", serif; line-height: 1.45; user-select: text; }
#app.sans { font-family: Helvetica, Arial, "Noto Sans", sans-serif; }
#app.off { display: none; }
#open { display: none; position: fixed; right: 12px; bottom: 12px; z-index: 2147483647; }
#app.off + #open { display: block; }
#top, #bar { position: absolute; left: 0; right: 0; font-family: Helvetica, Arial, sans-serif; }
#top { top: 0; height: 28px; line-height: 27px; padding: 0 16px; font-size: 13px; border-bottom: 1px solid #000; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#stage { position: absolute; top: 28px; bottom: 52px; left: 0; right: 0; overflow: hidden; touch-action: none; }
#view { position: absolute; overflow: hidden; }
#bar { bottom: 0; height: 52px; border-top: 2px solid #000; display: flex; }
#bar button { flex: 1 1 0; min-width: 0; margin: 0; padding: 0; border: 0; border-right: 1px solid #000; border-radius: 0; background: #fff; color: #000; font: bold 15px Helvetica, Arial, sans-serif; }
#bar button:last-child { border-right: 0; }
#bar button:disabled { color: #fff; }
#flash { display: none; position: absolute; inset: 0; background: #000; }
.flow { position: relative; column-fill: auto; overflow-wrap: anywhere; orphans: 2; widows: 2; }
a { color: #000; }
h1 { font-size: 1.35em; line-height: 1.25; margin: 0 0 .3em; }
h2, h3, h4, h5, h6 { font-size: 1.1em; margin: 1em 0 .4em; break-after: avoid; }
p, ul, ol, blockquote, pre, table { margin: 0 0 .6em; }
ul, ol { padding-left: 1.4em; }
blockquote { padding-left: .7em; border-left: 3px solid #000; font-style: italic; }
pre, code { font-family: monospace; font-size: .88em; white-space: pre-wrap; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: .85em; }
td, th { border: 1px solid #000; padding: 2px 4px; }
img { display: block; max-width: 100%; max-height: var(--img); margin: .5em auto; break-inside: avoid; }
.spoiler { background: #000; color: #000; } .spoiler.seen { background: #fff; outline: 1px dashed #000; }
.meta { font: .78em/1.4 Helvetica, Arial, sans-serif; margin: 0 0 .5em; }
.tag { border: 1px solid #000; padding: 0 .3em; }
.post { border-bottom: 1px solid #000; padding: .4em 0 .5em; break-inside: avoid; }
.post .title { font-weight: bold; text-decoration: none; display: block; padding: .3em 0; }
.post .meta { margin: .2em 0 0; }
.comment { margin: 0 0 .7em; }
.reply { border-left: 2px solid #000; padding-left: .6em; }
.root { border-top: 1px solid #000; padding-top: .5em; }
.comment > .meta { break-after: avoid; margin-bottom: .2em; font-weight: bold; }
.nav a, .btn { display: inline-block; font: bold .85em/1.2 Helvetica, Arial, sans-serif; padding: .6em .7em; margin: 0 .3em .5em 0; border: 2px solid #000; border-radius: 0; background: #fff; color: #000; text-decoration: none; }
#open.btn { font-size: 16px; }
.nav a.on, .btn.on { background: #000; color: #fff; }
input { display: block; width: 100%; font: 1em Helvetica, Arial, sans-serif; padding: .5em; margin: 0 0 .5em; border: 2px solid #000; border-radius: 0; background: #fff; color: #000; }
`;
  const host = el('div', { id: 'e-reddit' });
  const root = host.attachShadow({ mode: 'open' });
  const ui = {};
  function part(tag, id, kids, fn) { return (ui[id] = el(tag, { id, type: tag === 'button' ? 'button' : null, onclick: fn || (() => {}) }, kids)); }
  root.append(
    el('style', null, CSS),
    part('div', 'app', [
      part('div', 'top'),
      part('div', 'stage', part('div', 'view')),
      part('div', 'bar', [
        part('button', 'back', 'Back', () => { if (cur === menu) mount(main); else history.back(); }),
        part('button', 'prev', '◀', () => turn(-1)),
        part('button', 'count', '', () => { const n = parseInt(prompt('Go to page (1 to ' + pages + ')', cur.page + 1), 10); if (n) show(n - 1); }),
        part('button', 'next', '▶', () => turn(1)),
        part('button', 'skip', 'Skip', skip),
        part('button', 'menu', 'Menu', openMenu),
      ]),
      part('div', 'flash'),
    ]),
    part('button', 'open', 'e-ink view', () => power(true)),
  );
  ui.open.className = 'btn';
  function power(on) {
    S.on = on; save();
    ui.app.classList.toggle('off', !on);
    if (on) { viewport(); scan(); layout(); }
  }

  // ---------- pagination: the view is laid out in screen-wide columns and shifted sideways ----------
  const newView = (title) => ({ title, page: 0, node: el('div', { class: 'flow' }), end: el('div') });
  const main = newView(sub ? 'r/' + sub : path === '/' ? 'Reddit' : path.slice(1));
  main.node.append(el('p', { class: 'wait' }, 'Loading…'), main.end);
  let cur = main, menu = null, pages = 1, stride = 1, turns = 0, moved = false;
  const posKey = 'e-reddit:' + location.pathname + location.search;
  let wanted = 0;
  try { wanted = Number(sessionStorage.getItem(posKey)) || 0; } catch (e) { /* start at page 1 */ }

  function pageOf(n) {
    return Math.floor((n.getBoundingClientRect().left - cur.node.getBoundingClientRect().left + 1) / stride);
  }
  function anchor() {   // what is at the top of the page now, so it stays put when things reflow
    let best = null;
    for (const n of cur.node.querySelectorAll('p,li,img,h1,h2,pre,.post,.meta,.nav,.comment')) {
      const p = pageOf(n);
      if (p === cur.page) return { n, d: 0 };
      if (p < cur.page) best = { n, d: cur.page - p };
    }
    return best;
  }
  function layout(keep) {
    if (!S.on || !host.isConnected || !ui.stage.clientWidth) return;
    const w = ui.stage.clientWidth - 2 * S.margin, h = ui.stage.clientHeight - 20;
    ui.app.classList.toggle('sans', S.sans);
    Object.assign(ui.view.style, { left: S.margin + 'px', top: '10px', width: w + 'px', height: h + 'px' });
    ui.view.scrollLeft = 0;
    Object.assign(cur.node.style, { fontSize: S.size + 'px', width: w + 'px', height: h + 'px', columnWidth: w + 'px', columnGap: 2 * S.margin + 'px' });
    cur.node.style.setProperty('--img', Math.floor(h * 0.8) + 'px');
    stride = w + 2 * S.margin;
    pages = pageOf(cur.end) + 1;
    show(keep && keep.n.isConnected ? pageOf(keep.n) + keep.d : cur.page, true);
  }
  function show(p, quiet) {
    cur.page = Math.max(0, Math.min(p, pages - 1));
    cur.node.style.left = -cur.page * stride + 'px';
    const more = cur === main && canLoad();
    ui.count.textContent = (cur.page + 1) + ' / ' + pages + (more ? '+' : '');
    ui.prev.disabled = cur.page === 0;
    ui.next.disabled = cur.page >= pages - 1 && !more;
    ui.skip.disabled = !cur.node.querySelector('.root');
    if (!quiet && cur === main) {
      moved = true;
      try { sessionStorage.setItem(posKey, cur.page); } catch (e) { /* not remembered */ }
    }
  }
  function turn(d) {
    const to = cur.page + d;
    if (to < 0) return;
    if (to >= pages) { if (cur === main && canLoad()) loadMore(); return; }
    show(to);
    if (S.flash && ++turns % S.flash === 0) {
      ui.flash.style.display = 'block';
      setTimeout(() => { ui.flash.style.display = 'none'; }, 250);
    }
  }
  function skip() {
    for (const n of cur.node.querySelectorAll('.root')) { const p = pageOf(n); if (p > cur.page) return show(p); }
    turn(1);
  }
  let reflowTimer;
  function reflowSoon() { clearTimeout(reflowTimer); reflowTimer = setTimeout(() => layout(anchor()), 300); }
  function mount(v) {
    cur = v;
    ui.top.textContent = v.title;
    ui.view.replaceChildren(v.node);
    layout();
  }

  // ---------- keeping up with the original page ----------
  const made = new Map();
  let head = null, exhausted = false, loading = null;
  // Reddit can swap in another page without reloading. This script is set up per page, so reload when that happens.
  function movedOn() {
    const now = location.pathname.replace(/\/+$/, '') || '/', id = (/\/comments\/(\w+)/.exec(now) || [])[1];
    return postId || id ? id !== postId : now !== path;
  }
  function scan() {
    if (!S.on || document.readyState === 'loading') return;
    if (movedOn()) { location.reload(); return; }
    const h = postId ? postHead() : listingHead(), items = postId ? commentItems() : listingItems();
    if (!items.length && (postId ? !h : true)) return;
    const keep = cur === main && main.node.isConnected ? anchor() : null;
    let changed = false, prev;
    if (h && (!head || head.sig !== h.sig)) {
      const n = h.make();
      if (head) head.n.replaceWith(n); else { main.node.querySelectorAll('.wait').forEach((x) => x.remove()); main.node.prepend(n); }
      head = { sig: h.sig, n };
      if (postId) main.title = text(n.querySelector('h1'));
      changed = true;
    }
    prev = postId && head ? head.n : null;
    for (const [key, it] of made) if (it.source && !it.source.isConnected) { it.n.remove(); made.delete(key); changed = true; }
    let added = 0;
    for (const it of items) {
      const have = made.get(it.key);
      if (have) { prev = have.n; continue; }
      const n = it.make();
      if (prev) prev.after(n); else main.end.before(n);
      made.set(it.key, { n, source: it.source });
      prev = n; changed = true; added++;
    }
    if (!changed) return;
    if (cur !== main) return;
    ui.top.textContent = main.title;
    const advance = loading && added && main.page >= pages - 1;
    if (loading && added) stopLoading();
    // before the first page turn there is no place to keep, unless we came back to a page seen earlier
    layout(moved && keep);
    if (!moved && wanted && wanted < pages) show(wanted);
    else if (advance) turn(1);
  }

  const nextLink = () => document.querySelector('.nav-buttons .next-button a, .nextprev a[rel~="next"]');
  function moreComments() {   // the control that loads further top-level comments
    if (old()) return null;    // old Reddit's own "load more" link is already shown in place
    return [...document.querySelectorAll('shreddit-comment-tree button, faceplate-partial[src*="more-comments"] button')]
      .reverse().find((b) => /more comments/i.test(text(b)));
  }
  function canLoad() {
    if (!made.size && !head) return false;
    if (old()) return !postId && !!nextLink();
    return !exhausted && (!postId || !!moreComments() || !made.size);
  }
  function loadMore() {
    if (loading) return;
    if (old()) { const a = nextLink(); if (a) { ui.count.textContent = 'Loading…'; location.href = a.href; } return; }
    ui.count.textContent = 'Loading…';
    loading = setTimeout(() => { loading = null; exhausted = true; if (cur === main) show(cur.page, true); }, 10000);
    const b = postId && moreComments();
    if (b) b.click(); else window.scrollTo(0, document.documentElement.scrollHeight);
  }
  function stopLoading() { clearTimeout(loading); loading = null; }

  // ---------- menu ----------
  function details() {
    const n = (q) => document.querySelectorAll(q).length;
    return ['v' + VERSION, location.hostname, postId ? 'post' : 'listing', 'shreddit-post ' + n('shreddit-post'), 'shreddit-comment ' + n('shreddit-comment'),
      'tree ' + n('shreddit-comment-tree'), 'thing ' + n('.thing'), 'post links ' + n('a[href*="/comments/"]'), 'shown ' + made.size, 'title "' + document.title.slice(0, 40) + '"'].join(', ');
  }
  function openMenu() {
    const page = cur === menu && menu ? menu.page : 0;
    if (cur === menu) { mount(main); return; }
    drawMenu(page);
  }
  function drawMenu(page) {
    const input = el('input', { type: 'text', placeholder: 'Subreddit, Reddit link or search', autocapitalize: 'off', autocorrect: 'off', 'aria-label': 'Subreddit, link or search' });
    const go = (href) => { location.href = link(href).href; };
    const search = () => { const q = input.value.trim(); if (q) go('/search/?q=' + encodeURIComponent(q)); };
    const form = el('form', null, [input, el('button', { type: 'submit', class: 'btn' }, 'Open'), button('Search', search)]);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim(), u = /^https?:\/\//i.test(q) && resolve(q);
      if (u && /(^|\.)(reddit\.com|redd\.it)$/.test(u.hostname)) go(u.href);
      else if (/^\/?(r|u|user)\/[\w-]+/i.test(q)) go('/' + q.replace(/^\//, ''));
      else if (/^\w{2,21}$/.test(q)) go('/r/' + q + '/');
      else search();
    });
    const group = (title, prop, opts) => [el('h2', null, title), el('div', null, opts.map(([label, value]) => button(label, () => {
      S[prop] = value; save();
      if (prop === 'images') { made.forEach((m) => m.n.remove()); made.clear(); if (head) { head.n.remove(); head = null; } scan(); }
      drawMenu(menu.page);
    }, S[prop] === value)))];
    menu = newView('Menu');
    menu.page = page;
    menu.node.append(form,
      el('div', { class: 'nav' }, [link('/', 'Front page')].concat(S.subs.map((s) => link('/r/' + s + '/', 'r/' + s)))),
      button('Show the original page', () => { mount(main); power(false); }),
      ...group('Text size', 'size', [['S', 16], ['M', 19], ['L', 23], ['XL', 28], ['XXL', 34]]),
      ...group('Typeface', 'sans', [['Serif', false], ['Sans', true]]),
      ...group('Margins', 'margin', [['Narrow', 10], ['Normal', 18], ['Wide', 36]]),
      ...group('Images', 'images', [['Show', true], ['Hide', false]]),
      ...group('Black flash to clear ghosting', 'flash', [['Off', 0], ['Every page', 1], ['Every 5', 5], ['Every 10', 10]]),
      ...group('Open links in', 'host', [['Same Reddit', ''], ['Current Reddit', 'www.reddit.com'], ['Old Reddit (lighter)', 'old.reddit.com']]),
      el('h2', null, 'Details for reporting problems'), el('p', null, details()), menu.end);
    mount(menu);
  }

  // ---------- input ----------
  const typing = () => root.activeElement && root.activeElement.tagName === 'INPUT';
  let start = null, swiped = 0;
  ui.stage.addEventListener('touchstart', (e) => { start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  ui.stage.addEventListener('touchend', (e) => {
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x, dy = e.changedTouches[0].clientY - start.y;
    start = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 40) return;
    swiped = Date.now();
    turn((Math.abs(dx) > Math.abs(dy) ? dx : dy) < 0 ? 1 : -1);
  });
  ui.stage.addEventListener('click', (e) => {
    if (Date.now() - swiped < 400) { e.preventDefault(); return; }
    if (e.target.closest('a, button, input, .spoiler')) return;
    if (typing()) { root.activeElement.blur(); return; }
    if (String(getSelection())) return;
    turn(e.clientX < ui.stage.clientWidth * 0.35 ? -1 : 1);
  });
  // Reddit's own click handling would catch taps on the reader's links and change the page underneath it.
  // This runs first, keeps the tap from Reddit, and opens the link with a full page load.
  window.addEventListener('click', (e) => {
    const trail = e.composedPath(), a = trail.includes(host) && trail.find((n) => n.tagName === 'A');
    if (!a) return;
    e.stopImmediatePropagation();
    if (Date.now() - swiped < 400) { e.preventDefault(); return; }
    if (a.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    location.assign(a.href);
  }, true);
  window.addEventListener('popstate', () => setTimeout(scan, 0));
  window.addEventListener('keydown', (e) => {
    if (!S.on || e.ctrlKey || e.altKey || e.metaKey) return;
    if (typing()) { e.stopImmediatePropagation(); return; }
    const onControl = root.activeElement && /^(A|BUTTON)$/.test(root.activeElement.tagName), k = e.key;
    if (k === ' ' && onControl) return;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) turn(1);
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === ' ') turn(-1);
    else if (k === 'Home') show(0);
    else if (k === 'End') show(pages - 1);
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  ui.view.addEventListener('focusin', (e) => { ui.view.scrollLeft = 0; const p = pageOf(e.target); if (p !== cur.page) show(p); });
  ui.view.addEventListener('scroll', () => { ui.view.scrollLeft = 0; ui.view.scrollTop = 0; });
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (!typing()) layout(anchor()); }, 200); });

  // ---------- start ----------
  function viewport() {   // old Reddit has none, so phones would draw everything tiny
    if (document.head && !document.querySelector('meta[name="viewport"]')) document.head.append(el('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }));
  }
  function attach() {
    document.documentElement.append(host);
    ui.app.classList.toggle('off', !S.on);
    mount(main);
  }
  let scanTimer = null;
  function ready() {
    if (!host.isConnected) attach();
    if (S.on) viewport();
    scan();
    // Reddit fills its page in stages. Throttled, not debounced, so constant activity can't starve it.
    new MutationObserver(() => { if (!scanTimer) scanTimer = setTimeout(() => { scanTimer = null; scan(); }, 400); })
      .observe(document.body, { childList: true, subtree: true });
    // Comments may load only once scrolled into view.
    if (postId) setTimeout(() => { if (S.on && head && !made.size && !old()) loadMore(); }, 2500);
    setTimeout(() => {
      if (made.size || head) return;
      main.node.replaceChildren(el('p', null, 'Nothing readable was found on this page. Reddit may be asking you to log in or confirm something, or its layout may have changed.'),
        button('Show the original page', () => power(false)), el('p', { class: 'meta' }, details()), main.end);
      main.node.querySelectorAll('p,button').forEach((x) => x.classList.add('wait'));   // cleared if content turns up later
      if (cur === main) layout();
    }, 12000);
  }
  if (document.documentElement) attach();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
