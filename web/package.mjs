// node web/package.mjs [cmake-output-directory]. No npm dependencies.
import { readFileSync as read, writeFileSync as write, existsSync as exists, mkdirSync,
         readdirSync, statSync, renameSync, mkdtempSync, rmSync, lstatSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const bin = resolve(process.argv[2] || join(root,'build-wasm'));
const web = name => read(join(root,'web',name));
const asset = name => read(join(root,'assets',name));
const files = new Map();
for (const category of ['css','js','lib','fonts','img']) {
  for (const name of readdirSync(join(root,'assets',category)).sort()){
    if (name.startsWith('.') || !statSync(join(root,'assets',category,name)).isFile()) continue;
    const key = category + '/' + name;
    files.set(key,asset(key));
  }
}
files.set('bridge.js',web('bridge.js'));
files.set('css/browser.css',web('browser.css'));
files.set('orbit-worker.js',web('worker.js'));
files.set('storage.js',web('storage.js'));
for (const filename of ['orbit-engine.js','orbit-engine.wasm']) files.set(filename,read(join(bin,filename)));
for (const filename of readdirSync(join(root,'web')).sort()){
  if (filename.endsWith('-LICENSE')) files.set('lib/'+filename,web(filename));
}

// Reuse the two PNG sizes from the native icon without an image toolchain.
const icns=asset('Orbit.icns');
for(let cursor=8;cursor+8<=icns.length;){
  const key = icns.toString('ascii',cursor,cursor+4);
  const bytes = icns.readUInt32BE(cursor+4);
  if (bytes<8 || cursor+bytes>icns.length) throw Error('Corrupt Orbit.icns');
  if (key==='ic08' || key==='ic09') {
    const size = key==='ic08'?256:512;
    files.set('img/orbit-'+size+'.png',icns.subarray(cursor+8,cursor+bytes));
  }
  cursor+=bytes;
}
if (!files.has('img/orbit-256.png') || !files.has('img/orbit-512.png')) throw Error('PNG app icons are missing');
files.set('manifest.webmanifest', JSON.stringify({
  id:'./',start_url:'./',scope:'./',lang:'ru',display:'standalone',
  name:'Orbit — диспетчер роботакси',short_name:'Orbit',theme_color:'#0f1319',background_color:'#0d1016',
  icons:[256,512].map(size=>({src:'img/orbit-'+size+'.png',sizes:size+'x'+size,type:'image/png'}))
},null,2));

let html = asset('index.html').toString('utf8')
  .replaceAll(" 'self' file:", " 'self'")
  .replace("connect-src 'self';", "connect-src 'self'; worker-src 'self';")
  .replace('  <title>',`  <meta name="description" content="Управляйте парком автономного такси в браузере. Назначайте машины, решайте споры и успейте выполнить план до 22:00.">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0f1319">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fdfefe">
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="apple-touch-icon" href="img/orbit-256.png">
  <title>`)
  .replace('  <script defer src="lib/', '  <link rel="stylesheet" href="css/browser.css">\n  <script defer src="lib/')
  .replace('<body>', '<body>\n  <noscript>Для запуска Orbit включите JavaScript и WebAssembly.</noscript>');

const hash=createHash('sha256').update(html).update(web('sw.js'));
for (const [file,bytes] of files) hash.update(file).update(bytes);
const version=hash.digest('hex').slice(0,16);
html=html.replace(/((?:src|href)="[^"]+\.(?:js|css))"/g,'$1?v='+version+'"');
for (const [,resource] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
  if (!files.has(resource.split('?')[0])) throw Error('Missing local asset: '+resource);
}
files.set('index.html',html);
// Verify every precached response against this exact build, including the
// generated HTML. A CDN can briefly serve a mixture of two deployments.
const cacheList=[...files].filter(([file])=>!file.endsWith('-LICENSE'))
  .map(([file,bytes])=>[file,'sha256-'+createHash('sha256').update(bytes).digest('base64')]);
files.set('sw.js','const ORBIT_VERSION = '+JSON.stringify(version)+';\nconst ORBIT_FILES = '+
  JSON.stringify(cacheList)+';\n'+web('sw.js'));
files.set('.nojekyll','');

const output=join(root,'dist');
if(exists(output) && (lstatSync(output).isSymbolicLink() ||
   (readdirSync(output).length && !exists(join(output,'.nojekyll')))))
  throw Error('dist contains unrelated files. Move them before packaging.');
const temp=mkdtempSync(join(root,'build-web-stage-'));
try {
  for (const [name,data] of files){
    const path=join(temp,name);
    mkdirSync(dirname(path),{recursive:true});
    write(path,data);
  }
  if(exists(output)) rmSync(output,{recursive:true});
  renameSync(temp,output);
} finally { if(exists(temp)) rmSync(temp,{recursive:true}); }
console.log('Orbit web',version,files.size,'files in',output);
