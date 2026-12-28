// Local static preview only. The deployed site is dist/ and has no server code.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const args=process.argv.slice(2);const get=(k,f)=>args.includes(k)?args[args.indexOf(k)+1]:f;
const root=fs.realpathSync(path.join(path.dirname(fileURLToPath(import.meta.url)),'dist'));const port=Number(get('--port','4173'));const host=get('--host','127.0.0.1');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.webp':'image/webp','.png':'image/png','.ttf':'font/ttf','.pdf':'application/pdf','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.txt':'text/plain'};
http.createServer((req,res)=>{try{if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
const rel=decodeURIComponent(new URL(req.url,'http://localhost').pathname);let dest=fs.realpathSync(path.resolve(root,'.'+(rel==='/'?'/index.html':rel)));if(!dest.startsWith(root+path.sep)||!fs.statSync(dest).isFile()){throw 0;}
res.setHeader('Content-Type',mime[path.extname(dest)]||'application/octet-stream');res.setHeader('X-Content-Type-Options','nosniff');if(req.method==='HEAD'){res.end();return;}fs.createReadStream(dest).pipe(res);}catch(e){res.writeHead(404);res.end('Not found');}
}).listen(port,host,()=>console.log('Serving guide on '+host+':'+port));
