// Read-only proxy between e-reddit and Reddit. Runs as a Cloudflare Worker, or under Node through server.mjs.
// Optional secrets REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET make it use Reddit's official API.

const SITE = 'https://frybear.github.io';
const AGENT = 'web:e-reddit:1.0 (personal e-ink reader)';

// Only the pages and parameters the reader uses, so this can't serve as a general-purpose proxy.
const PATHS = /^\/(r\/[\w+-]+\/(hot|new|top|rising)|comments\/\w+|user\/[\w-]+|search)\.json$/;
const PARAMS = ['raw_json', 'limit', 'after', 't', 'q', 'sort', 'comment'];

let token = null; // { value, expires }

async function getToken(env) {
  if (token && token.expires > Date.now()) return token.value;
  const r = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(env.REDDIT_CLIENT_ID + ':' + env.REDDIT_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': AGENT,
    },
    body: 'grant_type=client_credentials',
  });
  const d = r.ok ? await r.json() : {};
  if (!d.access_token) throw new Error('Reddit rejected the client ID or secret (' + r.status + ')');
  token = { value: d.access_token, expires: Date.now() + (d.expires_in - 60) * 1000 };
  return token.value;
}

function reply(status, body, extra) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': SITE,
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}
const fail = (status, message) => reply(status, JSON.stringify({ error: status, message }));

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    if (request.method !== 'GET') return fail(405, 'Only GET is supported');
    if (url.pathname === '/') return reply(200, JSON.stringify({ ok: true, message: 'e-reddit proxy is running' }));
    if (!PATHS.test(url.pathname)) return fail(404, 'Not a page this proxy serves');

    const query = new URLSearchParams();
    for (const k of PARAMS) if (url.searchParams.has(k)) query.set(k, url.searchParams.get(k));

    try {
      const headers = { 'User-Agent': AGENT, Accept: 'application/json' };
      let target = 'https://www.reddit.com' + url.pathname;
      if (env.REDDIT_CLIENT_ID && env.REDDIT_CLIENT_SECRET) {
        headers.Authorization = 'Bearer ' + (await getToken(env));
        target = 'https://oauth.reddit.com' + url.pathname.replace(/\.json$/, '');
      }
      const r = await fetch(target + '?' + query, { headers });
      if (r.status === 401) token = null;
      if (!r.ok) return fail(r.status, 'Reddit answered ' + r.status);
      if (!/json/.test(r.headers.get('content-type') || '')) return fail(403, 'Reddit sent a web page instead of data');
      return reply(200, r.body, { 'Cache-Control': 'public, max-age=60' });
    } catch (e) {
      return fail(502, e.message);
    }
  },
};
