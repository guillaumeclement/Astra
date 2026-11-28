// Charge du navigateur par vue de l'interface : temps processeur du processus GPU (partagé par tous les
// onglets de Chrome, donc par une vidéo Twitch ouverte à côté), du rendu de la page et du navigateur.
//
// Usage : node outils/charge-navigateur.ts [--url http://localhost:8090/] [--vues Aperçu,Galaxie,Flottes]
//                                          [--stabilisation 45] [--duree 15] [--largeur 1600] [--hauteur 900]
// Le serveur doit tourner sur l'URL visée, de préférence sur une copie de sauvegarde :
//   node serveur/src/main.ts --port 8090 --sauvegarde <copie.json>          (interface compilée : npm run build)
//   node serveur/src/main.ts --dev --port 8090 --sauvegarde <copie.json>    (mode développement, comme jouer.cmd)
//
// Une fenêtre de Chrome s'ouvre (vraie carte graphique, profil jetable) pendant la mesure. Un Chrome qui
// démarre garde son processus GPU très occupé une quarantaine de secondes : on mesure après `--stabilisation`.
// Les fenêtres masquées ne sont pas ralenties (sinon une fenêtre couverte tombe à 1 image par seconde).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:8090/' },
    vues: { type: 'string', default: 'Aperçu,Bâtiments,Flottes,Galaxie' },
    stabilisation: { type: 'string', default: '45' },
    duree: { type: 'string', default: '15' },
    largeur: { type: 'string', default: '1600' },
    hauteur: { type: 'string', default: '900' },
  },
});

const CHEMINS = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'];
const exe = CHEMINS.find((c) => existsSync(c));
if (!exe) throw new Error('Ni Chrome ni Edge trouvé');
const PORT = 9341;
const nav = spawn(exe, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${join(tmpdir(), 'jeu-charge-profil')}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-features=CalculateNativeWinOcclusion',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  `--window-size=${o.largeur},${o.hauteur}`,
  '--new-window',
  o.url!,
]);

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function lister(chemin: string): Promise<any> {
  for (let i = 0; i < 80; i++) {
    try {
      return await (await fetch(`http://127.0.0.1:${PORT}${chemin}`)).json();
    } catch {
      await pause(250);
    }
  }
  throw new Error('Le navigateur ne répond pas');
}

/** Une connexion au protocole de débogage. */
async function connecter(url: string) {
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const attentes = new Map<number, (v: any) => void>();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id && attentes.has(m.id)) {
      attentes.get(m.id)!(m.error ? { erreur: m.error } : m.result);
      attentes.delete(m.id);
    }
  });
  return (method: string, params: object = {}): Promise<any> =>
    new Promise((r) => {
      const n = ++id;
      attentes.set(n, r);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
}

const navigateur = await connecter((await lister('/json/version')).webSocketDebuggerUrl);
let page: string | undefined;
for (let i = 0; i < 80 && !page; i++) {
  const liste = (await lister('/json/list')) as { type: string; url: string; webSocketDebuggerUrl: string }[];
  page = liste.find((t) => t.type === 'page' && t.url.startsWith(o.url!))?.webSocketDebuggerUrl;
  if (!page) await pause(250);
}
if (!page) throw new Error("L'onglet du jeu n'est pas ouvert");
const onglet = await connecter(page);
await onglet('Page.bringToFront');

/** Temps processeur cumulé (secondes) par type de processus. */
async function tempsProcesseur(): Promise<Record<string, number>> {
  const r = await navigateur('SystemInfo.getProcessInfo');
  const out: Record<string, number> = {};
  for (const p of r.processInfo as { type: string; cpuTime: number }[]) out[p.type] = (out[p.type] ?? 0) + p.cpuTime;
  return out;
}

console.log(`Stabilisation : ${o.stabilisation} s…`);
await pause(Number(o.stabilisation) * 1000);
const duree = Number(o.duree);
console.log(`${'vue'.padEnd(12)} ${'GPU'.padStart(6)} ${'rendu'.padStart(6)} ${'navig.'.padStart(6)}   (% d'un cœur, sur ${duree} s)`);
for (const vue of o.vues!.split(',')) {
  const clic = await onglet('Runtime.evaluate', {
    expression: `(() => { const b = [...document.querySelectorAll('.nav-bouton, button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(vue)})); if (b) b.click(); return !!b; })()`,
    returnByValue: true,
  });
  if (!clic?.result?.value) {
    console.log(`${vue.padEnd(12)} bouton introuvable`);
    continue;
  }
  await pause(6000);
  const a = await tempsProcesseur();
  const t0 = performance.now();
  await pause(duree * 1000);
  const b = await tempsProcesseur();
  const dt = (performance.now() - t0) / 1000;
  const pct = (k: string) => (((b[k] ?? 0) - (a[k] ?? 0)) / dt) * 100;
  console.log(`${vue.padEnd(12)} ${pct('GPU').toFixed(1).padStart(6)} ${pct('renderer').toFixed(1).padStart(6)} ${pct('browser').toFixed(1).padStart(6)}`);
}
await navigateur('Browser.close').catch(() => undefined);
nav.kill();
process.exit(0);
