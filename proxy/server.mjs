// Runs the reader and its proxy together on a home computer: node proxy/server.mjs
import http from 'node:http';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import worker from './worker.js';

const PORT = process.env.PORT || 8787;
const FILES = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
};

http.createServer(async (req, res) => {
  try {
    const path = req.url.split('?')[0];
    if (Object.hasOwn(FILES, path)) {
      const [name, type] = FILES[path];
      let body = await readFile(new URL('../site/' + name, import.meta.url), 'utf8');
      // the copy served from here uses this computer as its proxy
      if (name === 'app.js') body = body.replace(/var PROXY = '[^']*';/, "var PROXY = location.protocol + '//' + location.host;");
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
      return res.end(body);
    }
    const r = await worker.fetch(new Request('http://localhost' + req.url, { method: req.method }), process.env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(PORT, () => {
  console.log('e-reddit is running. On your e-reader, open:');
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log('  http://' + a.address + ':' + PORT);
});
