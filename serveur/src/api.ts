/**
 * API HTTP du jeu (JSON) et flux de signaux en temps réel (Server-Sent Events).
 *
 *   GET  /api/etat                 état du joueur
 *   GET  /api/carte                toute la galaxie (planètes, joueurs publics, débris)
 *   GET  /api/systeme?g=1&s=42     détail d'un système
 *   GET  /api/classement?type=militaire&page=2  classement : points (par défaut), militaire ou economie ; sans page, celle du joueur
 *   GET  /api/statistiques         records de l'univers (stocks, armées, bilans des joueurs, débris…)
 *   GET  /api/messages             messages du joueur
 *   GET  /api/bourse               carnets d'ordres, prix de référence, ordres du joueur
 *   POST /api/messages/lus         { ids: number[] } ou { tous: true }
 *   POST /api/commande             voir `Commande` dans protocole.ts
 *   POST /api/avancer              { heures: number } : avance rapide (répond une fois le temps rattrapé)
 *   POST /api/pause                { actif: boolean } : arrête ou relance l'horloge du jeu
 *   GET  /api/flux                 signaux : l'interface recharge l'état quand la version change
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TypeClassement } from '../../moteur/src/index.ts';
import type { Partie } from './partie.ts';
import type { Commande, Signal } from './protocole.ts';
import { vueStatistiques } from './statistiques.ts';
import { pageDuJoueur, vueBourse, vueCarte, vueClassement, vueEtat, vueSysteme } from './vues.ts';

const TAILLE_MAX_CORPS = 64 * 1024;

export function creerApi(partie: Partie): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/api/flux') return flux(partie, req, res);
      partie.avancer();

      if (req.method === 'GET') {
        switch (url.pathname) {
          case '/api/etat':
            return json(res, vueEtat(partie));
          case '/api/carte':
            return json(res, vueCarte(partie));
          case '/api/systeme': {
            const vue = vueSysteme(partie, Number(url.searchParams.get('g')), Number(url.searchParams.get('s')));
            return vue ? json(res, vue) : json(res, { erreur: 'système inconnu' }, 400);
          }
          case '/api/classement': {
            const demande = url.searchParams.get('type');
            const type: TypeClassement = demande === 'militaire' || demande === 'economie' ? demande : 'points';
            const page = Number(url.searchParams.get('page')) || pageDuJoueur(partie, type);
            return json(res, vueClassement(partie, type, Math.max(1, Math.floor(page))));
          }
          case '/api/statistiques':
            return json(res, vueStatistiques(partie));
          case '/api/messages':
            return json(res, partie.monde.joueurs[partie.joueurId].messages);
          case '/api/bourse':
            return json(res, vueBourse(partie));
        }
      }

      if (req.method === 'POST') {
        const corps = await lireJson(req);
        switch (url.pathname) {
          case '/api/commande':
            return json(res, partie.commande(corps as Commande));
          case '/api/avancer':
            return json(res, await partie.avancerDe(Number((corps as { heures?: unknown } | null)?.heures)));
          case '/api/pause':
            return json(res, partie.mettreEnPause((corps as { actif?: unknown } | null)?.actif === true));
          case '/api/messages/lus': {
            const c = corps as { ids?: unknown; tous?: unknown };
            const ids = Array.isArray(c?.ids) ? c.ids.filter((x): x is number => Number.isSafeInteger(x)) : [];
            partie.marquerLus(c?.tous === true ? 'tous' : ids);
            return json(res, { ok: true });
          }
        }
      }
      json(res, { erreur: 'introuvable' }, 404);
    } catch (e) {
      if (e instanceof RequeteInvalide) return json(res, { erreur: e.message }, 400);
      console.error(e);
      json(res, { erreur: 'erreur interne' }, 500);
    }
  };
}

function flux(partie: Partie, req: IncomingMessage, res: ServerResponse): void {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const envoyer = (s: Signal): void => {
    res.write(`data: ${JSON.stringify(s)}\n\n`);
  };
  envoyer({ version: partie.version, t: partie.monde.t, ...(partie.avance !== null ? { avance: partie.avance } : {}) });
  const desabonner = partie.abonner(envoyer);
  const battement = setInterval(() => res.write(': battement\n\n'), 20_000);
  req.on('close', () => {
    desabonner();
    clearInterval(battement);
  });
}

function json(res: ServerResponse, donnees: unknown, statut = 200): void {
  const corps = JSON.stringify(donnees);
  res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(corps);
}

class RequeteInvalide extends Error {}

async function lireJson(req: IncomingMessage): Promise<unknown> {
  let taille = 0;
  const morceaux: Buffer[] = [];
  for await (const morceau of req) {
    taille += (morceau as Buffer).length;
    if (taille > TAILLE_MAX_CORPS) throw new RequeteInvalide('requête trop volumineuse');
    morceaux.push(morceau as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(morceaux).toString('utf8') || 'null');
  } catch {
    throw new RequeteInvalide('JSON invalide');
  }
}
