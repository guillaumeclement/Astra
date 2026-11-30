/**
 * Point d'entrée du serveur de jeu.
 *
 *   npm run dev                         interface en mode développement (rechargement à chaud)
 *   npm start                           interface compilée (après `npm run build`)
 *   npm run dev -- --nouvelle --bots 2000 --vitesse-eco 1 --vitesse-flottes 1 --etalement 0 --graine 7
 *                                       nouvelle partie (l'ancienne est archivée) ;
 *                                       --etalement : les bots arrivent pendant N jours (0, par défaut : tous dès le début)
 *                                       --galaxies : par défaut, une pour 250 bots (8 pour 2000)
 *   --vitesse-eco, --vitesse-flottes : vitesse de l'économie et des flottes (×1 par défaut) ; données sans
 *                                       --nouvelle, elles changent celles de la partie en cours
 *   Le nombre de bots en jeu reste constant : chaque abandon est remplacé par un nouveau venu.
 *   --sauvegarde autre.json             utiliser un autre fichier de partie (plusieurs univers)
 *
 * Par défaut, le serveur n'écoute que cette machine (127.0.0.1). L'ouvrir au
 * réseau demandera une authentification : à faire avant de l'héberger.
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { creerApi } from './api.ts';
import { Partie } from './partie.ts';

const { values: o } = parseArgs({
  options: {
    dev: { type: 'boolean', default: false },
    port: { type: 'string', default: '8080' },
    nouvelle: { type: 'boolean', default: false },
    bots: { type: 'string', default: '2000' },
    'vitesse-eco': { type: 'string' },
    'vitesse-flottes': { type: 'string' },
    etalement: { type: 'string', default: '0' },
    galaxies: { type: 'string' },
    graine: { type: 'string' },
    ouvrir: { type: 'boolean', default: false },
    sauvegarde: { type: 'string' },
  },
});

const racine = fileURLToPath(new URL('../..', import.meta.url));
const dossierClient = join(racine, 'client');
const dossierDist = join(dossierClient, 'dist');
const vitesseEco = o['vitesse-eco'] !== undefined ? Number(o['vitesse-eco']) : undefined;
const vitesseFlotte = o['vitesse-flottes'] !== undefined ? Number(o['vitesse-flottes']) : undefined;
for (const v of [vitesseEco, vitesseFlotte]) {
  if (v !== undefined && !(v > 0)) {
    console.error('--vitesse-eco et --vitesse-flottes attendent un nombre positif.');
    process.exit(1);
  }
}

const partie = await Partie.ouvrir({
  fichier: o.sauvegarde ? resolve(o.sauvegarde) : join(racine, 'serveur', 'donnees', 'partie.json'),
  nouvelle: o.nouvelle,
  config: {
    nbBots: Number(o.bots),
    galaxies: o.galaxies !== undefined ? Number(o.galaxies) : Math.max(1, Math.ceil(Number(o.bots) / 250)),
    vitesseEco: vitesseEco ?? 1,
    vitesseFlotte: vitesseFlotte ?? 1,
    etalementArriveesJours: Number(o.etalement),
    graine: o.graine !== undefined ? Number(o.graine) : Math.floor(Math.random() * 2 ** 31),
  },
  vitesses: { ...(vitesseEco !== undefined ? { vitesseEco } : {}), ...(vitesseFlotte !== undefined ? { vitesseFlotte } : {}) },
});
partie.demarrer();
const api = creerApi(partie);

const serveur = createServer();
let pageClient: (req: IncomingMessage, res: ServerResponse) => void;

if (o.dev) {
  const { createServer: creerVite } = await import('vite');
  const vite = await creerVite({
    root: dossierClient,
    configFile: join(dossierClient, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: { server: serveur } },
    appType: 'spa',
  });
  pageClient = (req, res) => vite.middlewares(req, res);
} else {
  if (!existsSync(join(dossierDist, 'index.html'))) {
    console.error("L'interface n'est pas compilée : lance `npm run build`, ou utilise `npm run dev`.");
    process.exit(1);
  }
  pageClient = servirStatique;
}

serveur.on('request', (req, res) => {
  if (req.url?.startsWith('/api/')) void api(req, res);
  else pageClient(req, res);
});

const port = Number(o.port);
serveur.listen(port, '127.0.0.1', () => {
  const adresse = `http://localhost:${port}`;
  console.log(`\nJeu disponible sur ${adresse}\n(Ctrl+C pour arrêter et sauvegarder)\n`);
  if (o.ouvrir) ouvrirNavigateur(adresse);
});

/**
 * Ouvre le jeu. Sous Windows, si Chrome (ou à défaut Edge) est installé : dans une fenêtre d'application à
 * part (sans onglets), avec son propre profil. C'est alors un navigateur distinct, qui a son propre
 * processus GPU : le jeu ne dispute plus ses images à une vidéo (Twitch…) ouverte dans le Chrome habituel,
 * qui n'a qu'un processus GPU pour tous ses onglets et toutes ses fenêtres. Sinon, le navigateur par défaut.
 */
function ouvrirNavigateur(adresse: string): void {
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? '';
    const chemins = [
      join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
      join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
      join(local, 'Google\\Chrome\\Application\\chrome.exe'),
      join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
    ];
    const exe = chemins.find((c) => existsSync(c));
    if (exe && local) {
      // Profil gardé d'une session à l'autre (taille de la fenêtre, préférences de l'interface).
      const profil = join(local, 'Astra', 'navigateur');
      spawn(exe, [`--user-data-dir=${profil}`, `--app=${adresse}`, '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore' }).unref();
      return;
    }
  }
  const [commande, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', adresse]]
    : process.platform === 'darwin' ? ['open', [adresse]]
    : ['xdg-open', [adresse]];
  spawn(commande, args, { detached: true, stdio: 'ignore' }).unref();
}

// Sauvegarde à l'arrêt (Ctrl+C).
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    partie.sauver();
    console.log('Partie sauvegardée. À bientôt !');
    process.exit(0);
  });
}

// ── Fichiers de l'interface compilée ───────────────────────────────────────

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function servirStatique(req: IncomingMessage, res: ServerResponse): void {
  const chemin = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  let fichier = resolve(dossierDist, '.' + normalize(chemin));
  // Jamais en dehors du dossier de l'interface.
  if (fichier !== dossierDist && !fichier.startsWith(dossierDist + sep)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(fichier) || statSync(fichier).isDirectory()) fichier = join(dossierDist, 'index.html');
  const immuable = fichier.includes(`${sep}assets${sep}`);
  res.writeHead(200, {
    'Content-Type': TYPES[extname(fichier)] ?? 'application/octet-stream',
    'Cache-Control': immuable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(fichier).pipe(res);
}
