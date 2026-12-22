# e-reddit

A Reddit reader for e-ink screens.

Nothing scrolls. Listings, posts and comments are split into screen-sized pages, in black on white, without animation.

- **Turn pages:** tap the right or left side, swipe, use the bottom bar, or press the arrow, Page Up/Down or space keys
- **Skip:** jump to the next top-level comment thread
- **Settings:** text size, typeface, margins, images, comment order, and a black flash to clear ghosting

It is read-only. Favourites and settings stay in the browser.

## Userscript (recommended)

Reddit blocks other websites from reading its data, so the reader works best as a userscript that redraws Reddit's own pages.

1. In Firefox (Android or desktop), install the [Violentmonkey](https://addons.mozilla.org/firefox/addon/violentmonkey/) add-on.
2. Open https://frybear.github.io/e-reddit/e-reddit.user.js and confirm the installation.
3. Visit https://www.reddit.com/.

**Menu** holds subreddits, search, settings and a way back to the original page. The script makes no requests of its own.

## Standalone web reader

The page at https://frybear.github.io/e-reddit/ (`site/index.html`) is plain HTML, CSS and ES5 JavaScript with no build step. A push to `main` deploys it through
`.github/workflows/pages.yml`. The browser asks Reddit for its public `.json`
pages, directly or through the small proxy in [`proxy/`](proxy/README.md), which is needed where Reddit blocks the browser.

Bump `@version` in `site/e-reddit.user.js` with every change, or installed copies will not update.
