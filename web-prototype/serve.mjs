// PROTOTYPE: static server for web-prototype/ (npm run web-prototype). Standard library only.
import {createReadStream, statSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname, join, normalize} from 'node:path';

const root = new URL('.', import.meta.url).pathname;
const types = {'.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.mp4': 'video/mp4'};
const port = Number(process.env.PORT ?? 4320);

createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
  let size;
  try { size = file.startsWith(root) && statSync(file).isFile() ? statSync(file).size : null; } catch { size = null; }
  if (size === null) { res.writeHead(404).end('Not found'); return; }
  const type = types[extname(file)] ?? 'application/octet-stream';
  // Video needs byte ranges for seeking in Safari and Chrome.
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : size - 1;
    res.writeHead(206, {'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1});
    createReadStream(file, {start, end}).pipe(res);
    return;
  }
  res.writeHead(200, {'content-type': type, 'content-length': size, 'accept-ranges': 'bytes'});
  createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`Prototype on http://127.0.0.1:${port}  (landing: /  workspace: /app.html)`));
