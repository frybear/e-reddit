# e-reddit

A Reddit reader for e-ink screens: **https://frybear.github.io/e-reddit/**

Nothing scrolls. Listings, posts and comments are split into screen-sized pages, in black on white, without animation.

- **Turn pages:** tap the right or left side, swipe, use the bottom bar, or press the arrow, Page Up/Down or space keys
- **Skip:** jump to the next top-level comment thread
- **Settings:** text size, typeface, margins, images, comment order, and a black flash to clear ghosting

It is read-only and needs no login. Favourites and settings stay in the browser.

## How it works

`site/` is plain HTML, CSS and ES5 JavaScript with no build step. A push to `main` deploys it through
`.github/workflows/pages.yml`. The browser requests Reddit's public `.json` pages directly. If Reddit blocks
those requests, Settings accepts the address of a proxy, which must serve the same paths and send CORS headers.
