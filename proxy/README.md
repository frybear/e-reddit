# e-reddit proxy

Reddit stops other websites from reading its data in the browser. This passes the reader's requests along.
It is read-only and serves only the pages the reader uses.

## Option A: Cloudflare (free, works anywhere)

1. Sign up at https://dash.cloudflare.com, then create a Worker from the "Hello World" template and deploy it.
2. Choose **Edit code**, replace everything with the contents of [`worker.js`](worker.js), and deploy.
3. Test it by opening `https://YOUR-WORKER.workers.dev/r/books/hot.json`. You should see a wall of text about books.
4. In the reader, open Settings, enter `https://YOUR-WORKER.workers.dev` as the Reddit server, and save.
   To make it the default on every device, set `PROXY` at the top of `site/app.js` instead.

If step 3 shows `"error":403` or `429`, Reddit is refusing Cloudflare. Use option B, or add API credentials (below).

## Option B: a computer at home (same Wi-Fi)

Needs [Node.js](https://nodejs.org) 18 or newer and a copy of this repository:

    node proxy/server.mjs

Open the `http://…:8787` address it prints on the e-reader. That copy of the reader is already set up, so there is
nothing to enter in Settings. The computer must stay on. Don't expose the port to the internet.

## Reddit API credentials (optional)

With a client ID and secret from https://www.reddit.com/prefs/apps, the proxy uses Reddit's official API, which is the
most reliable route. Reddit may ask you to apply for access first. Set `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` as
Worker secrets (Settings > Variables and Secrets) or as environment variables for Node. Never commit them.
