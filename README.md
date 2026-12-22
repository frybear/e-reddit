# e-reddit

A userscript that shows Reddit as black-on-white pages you turn, for e-ink screens. Nothing scrolls or animates.

## Install

1. In Firefox (Android or desktop), install the [Violentmonkey](https://addons.mozilla.org/firefox/addon/violentmonkey/) add-on.
2. Open https://frybear.github.io/e-reddit/e-reddit.user.js and confirm the installation.
3. Go to https://www.reddit.com/.

## Use

- **Turn pages:** tap the right or left side, swipe, use the bottom bar, or press the arrow, Page Up/Down or space keys
- **Skip:** jump to the next top-level comment thread
- **Menu:** subreddits, search, text size, typeface, margins, images, a black flash to clear ghosting, and the original page

It is read-only. Favourites and settings stay in the browser.

## How it works

`site/e-reddit.user.js` reads the Reddit page the browser has already loaded and redraws it on top. It makes no data
requests of its own; to load more, it scrolls or clicks the original page underneath.

A push to `main` publishes `site/` through GitHub Pages. Bump `@version` and `VERSION` in the script with every change,
or installed copies will not update.
