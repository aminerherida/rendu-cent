// rendre_local.mjs — rendu LOCAL (PC sans GPU) du moteur three.js : Chrome sans interface + WebGL logiciel (SwiftShader), piloté par CDP. Aucune installation.
// node rendre_local.mjs --monde ../moteur3d/mondes/chiffre.json [--balades /projet/monde/balades.json --projet <dossier projet>] [--l 720 --h 1280]
//        (--t 1,2.5,7  -> images à ces instants | --de 0 --a 240 -> images n° 0..239 à 30 i/s) --sortie <dossier> [--jpeg 90] [--soustitres 0]
//        [--eval fichier.js --json sortie.json]   (évalue une expression dans la page après chargement, ex. contrôle des collisions)
// Serveur http interne : / = dossier outils/, /projet/ = --projet.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import { fileURLToPath } from 'node:url';
const ICI = path.dirname(fileURLToPath(import.meta.url)), OUTILS = path.join(ICI, '..');
const A = process.argv.slice(2), opt = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const L = +opt('l', 720), H = +opt('h', 1280), sortie = path.resolve(opt('sortie', path.join(ICI, 'sorties'))), jpeg = opt('jpeg', null), projet = opt('projet', null) ? path.resolve(opt('projet')) : null;
const PAGE = opt('page', 'ville.html');
fs.mkdirSync(sortie, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]), f;
  if (u.startsWith('/projet/') && projet) f = path.join(projet, u.slice(8)); else f = path.join(OUTILS, u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(d); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const PORT = srv.address().port;
const url = `http://127.0.0.1:${PORT}/ville/${PAGE}?l=${L}&h=${H}` + (opt('balades') ? '&balades=' + encodeURIComponent(opt('balades')) : '') + (opt('soustitres') === '0' ? '&soustitres=0' : '') + (opt('param') ? '&' + opt('param') : '');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', dport = 9400 + Math.floor(Math.random() * 400);
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', `--remote-debugging-port=${dport}`, `--window-size=${L},${H}`, '--user-data-dir=' + path.join(process.env.TEMP || '/tmp', 'm3three' + dport), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list; for (let i = 0; i < 80; i++) { try { list = await (await fetch(`http://127.0.0.1:${dport}/json`)).json(); if (list.find((x) => x.type === 'page')) break; } catch (e) { } await sleep(250); }
const ws = new WebSocket(list.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = {};
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) pend[d.id](d); else if (d.method === 'Runtime.consoleAPICalled' && (d.params.type !== 'log' || process.env.LOGS)) console.log('PAGE', d.params.type, d.params.args.map((a) => a.value || a.description).join(' ').slice(0, 400)); else if (d.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(d.params).slice(0, 600)); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) console.log('EVAL ERR', JSON.stringify(r.result.exceptionDetails).slice(0, 600)); return r.result && r.result.result && r.result.result.value; };
await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: L, height: H, deviceScaleFactor: 1, mobile: false });
const t00 = Date.now(); await send('Page.navigate', { url });
for (let i = 0; i < 1200; i++) { if (await ev('window.pret===true')) break; await sleep(100); }
if (opt('balades')) console.log('balades chargées :', await ev('!!(window.moteur && window.moteur.BAL() && window.moteur.BAL().plans.length)'));
console.log('chargé en', Date.now() - t00, 'ms ; erreur =', await ev('window.erreur||null'), '; GL =', await ev("(()=>{const g=document.createElement('canvas').getContext('webgl2');const e=g&&g.getExtension('WEBGL_debug_renderer_info');return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'?'})()"));
if (opt('eval')) { const code = fs.readFileSync(opt('eval'), 'utf8'); const res = await ev(code); fs.writeFileSync(opt('json', path.join(sortie, 'eval.json')), JSON.stringify(res, null, 1)); console.log('eval ->', opt('json', path.join(sortie, 'eval.json'))); }
let ts = []; if (opt('t')) ts = opt('t').split(',').map((x) => ({ t: +x, nom: 't_' + (+x).toFixed(3) })); else if (opt('de') != null) { for (let n = +opt('de'); n < +opt('a'); n++) ts.push({ t: n / (+opt('fps',30)), nom: 'img_' + String(n).padStart(5, '0') }); }
const durees = [];
for (const { t, nom } of ts) {
  const a = Date.now(); const info = await ev(`window.rendreImage(${t})`); const b = Date.now();
  const s = await send('Page.captureScreenshot', jpeg ? { format: 'jpeg', quality: +jpeg } : { format: 'png' }); const c = Date.now();
  fs.writeFileSync(path.join(sortie, nom + (jpeg ? '.jpg' : '.png')), Buffer.from(s.result.data, 'base64')); durees.push((c - a) / 1000);
  console.log(nom, 'rendu', b - a, 'ms + capture', c - b, 'ms', JSON.stringify(info));
}
if (durees.length) { const m = durees.reduce((x, y) => x + y, 0) / durees.length; console.log(`MOYENNE ${m.toFixed(2)} s/image (rendu+capture), max ${Math.max(...durees).toFixed(2)} s, ${durees.length} images, ${L}x${H}`); }
ws.close(); ch.kill(); srv.close();
