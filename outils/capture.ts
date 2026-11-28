// Captures d'écran de l'interface via le protocole de débogage d'Edge (sans interface).
// Usage : node capture.ts <fichier-etapes.json>   (les captures sont écrites à côté du fichier d'étapes)
// Le serveur doit tourner sur le port visé par les étapes (8090 dans les exemples de captures/) :
//   node serveur/src/main.ts --port 8090 --sauvegarde <copie-de-sauvegarde.json>
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

interface Etape {
  aller?: string;
  ecran?: { largeur: number; hauteur: number; mobile: boolean };
  js?: string;
  attente: number;
  capture?: string;
}

const fichier = process.argv[2];
const etapes = JSON.parse(readFileSync(fichier, 'utf8')) as Etape[];
const dossier = dirname(fichier);
const PORT = 9339;
const nav = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  // Profil de navigateur jetable, hors du projet.
  `--user-data-dir=${join(tmpdir(), 'jeu-capture-profil')}`,
  '--no-first-run',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--window-size=1440,900',
  'about:blank',
]);

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function cible(): Promise<string> {
  for (let i = 0; i < 60; i++) {
    try {
      const liste = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
      const page = liste.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await pause(250);
  }
  throw new Error('Edge ne répond pas');
}

const ws = new WebSocket(await cible());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const attentes = new Map<number, (v: any) => void>();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(String(e.data));
  if (m.id && attentes.has(m.id)) {
    attentes.get(m.id)!(m.error ? { erreur: m.error } : m.result);
    attentes.delete(m.id);
  }
  if (m.method === 'Runtime.exceptionThrown') console.log('EXCEPTION', JSON.stringify(m.params.exceptionDetails).slice(0, 400));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('CONSOLE', JSON.stringify(m.params.args).slice(0, 400));
});
const cdp = (method: string, params: object = {}): Promise<any> =>
  new Promise((r) => {
    const n = ++id;
    attentes.set(n, r);
    ws.send(JSON.stringify({ id: n, method, params }));
  });

await cdp('Runtime.enable');
await cdp('Page.enable');
for (const e of etapes) {
  if (e.ecran) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: e.ecran.largeur, height: e.ecran.hauteur, deviceScaleFactor: e.ecran.mobile ? 2 : 1, mobile: e.ecran.mobile });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: e.ecran.mobile });
  }
  if (e.aller) await cdp('Page.navigate', { url: e.aller });
  await pause(e.attente);
  if (e.js) {
    const r = await cdp('Runtime.evaluate', { expression: e.js, returnByValue: true });
    if (r?.exceptionDetails || r?.erreur) console.log('JS', JSON.stringify(r).slice(0, 300));
    await pause(1500);
  }
  if (e.capture) {
    const img = await cdp('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(dossier, e.capture), Buffer.from(img.data, 'base64'));
    console.log('capture', e.capture);
  }
}
await cdp('Browser.close').catch(() => undefined);
nav.kill();
process.exit(0);
