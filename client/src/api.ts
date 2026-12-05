/** Accès au serveur de jeu. */
import type { Commande, Message, ReponseCommande, Signal, VueBourse, VueCarte, VueClassement, VueEtat, VueStatistiques, VueSysteme } from '@protocole';

async function lire<T>(chemin: string, init?: RequestInit): Promise<T> {
  const r = await fetch(chemin, init);
  if (!r.ok) throw new Error(`Le serveur a répondu ${r.status} pour ${chemin}`);
  return (await r.json()) as T;
}

function envoyer<T>(chemin: string, corps: unknown): Promise<T> {
  return lire<T>(chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
}

export const api = {
  etat: () => lire<VueEtat>('/api/etat'),
  carte: () => lire<VueCarte>('/api/carte'),
  systeme: (g: number, s: number) => lire<VueSysteme>(`/api/systeme?g=${g}&s=${s}`),
  classement: (type: VueClassement['type'], page?: number) => lire<VueClassement>(`/api/classement?type=${type}${page ? `&page=${page}` : ''}`),
  statistiques: () => lire<VueStatistiques>('/api/statistiques'),
  messages: () => lire<Message[]>('/api/messages'),
  bourse: () => lire<VueBourse>('/api/bourse'),
  marquerLus: (ids: number[] | 'tous') => envoyer('/api/messages/lus', ids === 'tous' ? { tous: true } : { ids }),
  commande: (c: Commande) => envoyer<ReponseCommande>('/api/commande', c),
  /** Avance rapide : la réponse arrive une fois le temps rattrapé (la progression passe par le flux). */
  avancer: (heures: number) => envoyer<ReponseCommande>('/api/avancer', { heures }),
  pause: (actif: boolean) => envoyer<ReponseCommande>('/api/pause', { actif }),

  /** Signaux en temps réel ; le navigateur se reconnecte tout seul en cas de coupure. */
  flux(surSignal: (s: Signal) => void, surEtat: (connecte: boolean) => void): () => void {
    const source = new EventSource('/api/flux');
    source.onmessage = (e) => surSignal(JSON.parse(e.data) as Signal);
    source.onopen = () => surEtat(true);
    source.onerror = () => surEtat(false);
    return () => source.close();
  },
};
