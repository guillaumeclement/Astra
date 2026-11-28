/**
 * Bourse galactique : carnet d'ordres par ressource, passage d'ordres, dernières
 * transactions et ordres en cours. Tout se paie en crédits.
 */
import { useCallback, useEffect, useState } from 'react';
import { ECHANGEABLES, type IdEchangeable } from '@moteur';
import type { VueBourse } from '@protocole';
import { api } from '../api.ts';
import { ICONE_RESSOURCE, NOM_RESSOURCE, Panneau, Vide } from '../composants.tsx';
import { aHeure, heure, nombre } from '../format.ts';
import { Icone } from '../icones.tsx';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';

const prixTexte = (p: number): string => p.toLocaleString('fr-FR', { maximumFractionDigits: 2 });

export function Bourse() {
  const { etat, planete, commande } = useJeu();
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const [vue, setVue] = useState<VueBourse | null>(null);
  const [ressource, setRessource] = useState<IdEchangeable>('mana');
  const [sens, setSens] = useState<'achat' | 'vente'>('achat');
  const [quantite, setQuantite] = useState('100');
  const [prix, setPrix] = useState('');

  const charger = useCallback(() => {
    api.bourse().then(setVue, () => undefined);
  }, []);
  useEffect(() => {
    charger();
    const i = setInterval(charger, 15_000);
    return () => clearInterval(i);
  }, [charger, etat.version]);

  const carnet = vue?.carnets[ressource];
  const reference = vue?.reference[ressource] ?? 0;
  const meilleureVente = carnet?.ventes[0]?.prix;
  const meilleurAchat = carnet?.achats[0]?.prix;
  const prixSuggere = sens === 'achat' ? (meilleureVente ?? reference) : (meilleurAchat ?? reference);
  const prixUnitaire = Number(prix) > 0 ? Number(prix) : Math.round(prixSuggere * 100) / 100;
  const q = Math.max(0, Math.floor(Number(quantite) || 0));
  const montant = q * prixUnitaire;
  const commission = vue?.commission ?? 0.05;
  const nom = NOM_RESSOURCE[ressource].toLowerCase();

  const probleme =
    planete.batiments.comptoir === 0 ? 'Il faut un comptoir commercial sur cette planète.'
    : q === 0 ? 'Indiquez une quantité.'
    : sens === 'achat' && stock.credits < montant ? 'Crédits insuffisants.'
    : sens === 'vente' && stock[ressource] < q ? `Pas assez de ${nom} sur cette planète.`
    : null;

  const choisirOffre = (sensOffre: 'vente' | 'achat', index: number): void => {
    // Cliquer une offre de vente prépare un achat à ce prix, et inversement. La quantité
    // couvre ce niveau et les meilleurs avant lui (l'ordre les prend tous), dans la limite
    // des crédits pour un achat, du stock pour une vente.
    const niveaux = (sensOffre === 'vente' ? carnet?.ventes : carnet?.achats) ?? [];
    const niveau = niveaux[index];
    if (!niveau) return;
    const offert = niveaux.slice(0, index + 1).reduce((s, n) => s + n.quantite, 0);
    const max = sensOffre === 'vente' ? quantiteAchetable(stock.credits, niveau.prix) : Math.floor(stock[ressource]);
    setSens(sensOffre === 'vente' ? 'achat' : 'vente');
    setPrix(String(niveau.prix));
    setQuantite(String(Math.max(0, Math.min(offert, max))));
  };

  return (
    <Panneau
      titre="Bourse galactique"
      sousTitre={`${planete.nom} · ${nombre(stock.credits)} crédits · commission de ${Math.round(commission * 100)} % sur les ventes`}
    >
      <div className="bourse-ressources" role="tablist">
        {ECHANGEABLES.map((r) => (
          <button
            key={r}
            role="tab"
            aria-selected={r === ressource}
            className={`bourse-ressource res-${r} ${r === ressource ? 'actif' : ''}`}
            onClick={() => {
              setRessource(r);
              setPrix('');
            }}
          >
            <Icone nom={ICONE_RESSOURCE[r]} taille={18} />
            <span>{NOM_RESSOURCE[r]}</span>
            <strong>{vue ? prixTexte(vue.reference[r]) : '…'}</strong>
          </button>
        ))}
      </div>

      <div className="bourse-grille">
        <section>
          <h3>Carnet d'ordres : {nom}</h3>
          <div className="carnet">
            <TableCarnet titre="À vendre" niveaux={carnet?.ventes ?? []} surChoix={(i) => choisirOffre('vente', i)} classe="vente" />
            <TableCarnet titre="Demandé" niveaux={carnet?.achats ?? []} surChoix={(i) => choisirOffre('achat', i)} classe="achat" />
          </div>
          <p className="texte-faible">
            Référence : {prixTexte(reference)} crédits · cliquez une offre pour y répondre.
          </p>
        </section>

        <section className="ordre-form">
          <h3>Passer un ordre</h3>
          <div className="onglets">
            <button className={sens === 'achat' ? 'actif' : ''} onClick={() => setSens('achat')}>
              Acheter
            </button>
            <button className={sens === 'vente' ? 'actif' : ''} onClick={() => setSens('vente')}>
              Vendre
            </button>
          </div>
          <label className="champ">
            Quantité de {nom} (disponible : {nombre(stock[ressource])})
            <input type="number" min={1} inputMode="numeric" value={quantite} onChange={(e) => setQuantite(e.target.value)} />
          </label>
          <label className="champ">
            {sens === 'achat' ? 'Prix maximal' : 'Prix minimal'} par unité (crédits)
            <input type="number" min={0.01} step={0.01} inputMode="decimal" value={prix} placeholder={prixTexte(prixSuggere)} onChange={(e) => setPrix(e.target.value)} />
          </label>
          <p className="ordre-total">
            {sens === 'achat' ? (
              <>{nombre(montant)} crédits réservés ; si une offre est moins chère, la différence vous revient.</>
            ) : (
              <>Au moins {nombre(montant * (1 - commission))} crédits, commission déduite. La marchandise est réservée.</>
            )}
          </p>
          {probleme && <p className="probleme">{probleme}</p>}
          <button
            className="bouton bouton-principal bouton-large"
            disabled={probleme !== null}
            onClick={() => {
              void commande(
                { action: 'ordre', planete: planete.id, sens, ressource, quantite: q, prix: prixUnitaire },
                `Ordre ${sens === 'achat' ? "d'achat" : 'de vente'} placé : ${nombre(q)} ${nom} à ${prixTexte(prixUnitaire)}`,
              ).then((ok) => ok && charger());
            }}
          >
            {sens === 'achat' ? 'Acheter' : 'Vendre'}
          </button>
        </section>
      </div>

      <h3>Dernières transactions : {nom}</h3>
      {vue && vue.historique[ressource].length > 0 ? (
        <ul className="transactions">
          {vue.historique[ressource].map((tr, i) => (
            <li key={i}>
              <span>{heure(etat.origineMs, tr.t)}</span>
              <span>{nombre(tr.quantite)}</span>
              <strong>{prixTexte(tr.prix)} cr.</strong>
            </li>
          ))}
        </ul>
      ) : (
        <Vide>Aucune transaction récente.</Vide>
      )}

      <h3>Mes ordres</h3>
      {vue && vue.mesOrdres.length > 0 ? (
        <ul className="liste-flottes">
          {vue.mesOrdres.map((o) => (
            <li key={o.id} className={`flotte ordre-${o.sens}`}>
              <span className="flotte-mission">{o.sens === 'vente' ? 'Vente' : 'Achat'}</span>
              <span>
                {nombre(o.quantite)} {NOM_RESSOURCE[o.ressource].toLowerCase()} à {prixTexte(o.prix)} cr. ·{' '}
                {etat.planetes.find((p) => p.id === o.planete)?.nom ?? '?'}
              </span>
              <span className="texte-faible">expire {aHeure(etat.origineMs, o.expire)}</span>
              <button className="bouton" onClick={() => void commande({ action: 'annulerOrdre', ordre: o.id }, 'Ordre annulé').then(charger)}>
                Annuler
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Vide>Aucun ordre en cours.</Vide>
      )}
    </Panneau>
  );
}

/** Plus grande quantité dont le montant (quantité × prix) tient dans les crédits, comme le vérifie le serveur. */
function quantiteAchetable(credits: number, prix: number): number {
  let q = Math.floor(credits / prix);
  while (q > 0 && q * prix > credits) q--;
  return Math.max(0, q);
}

function TableCarnet({ titre, niveaux, surChoix, classe }: { titre: string; niveaux: { prix: number; quantite: number }[]; surChoix: (index: number) => void; classe: string }) {
  return (
    <table className={`tableau compact carnet-${classe}`}>
      <caption>{titre}</caption>
      <thead>
        <tr>
          <th className="num">Prix</th>
          <th className="num">Quantité</th>
        </tr>
      </thead>
      <tbody>
        {niveaux.length === 0 ? (
          <tr>
            <td colSpan={2} className="texte-faible">
              Aucune offre
            </td>
          </tr>
        ) : (
          niveaux.map((n, i) => (
            <tr key={n.prix} onClick={() => surChoix(i)}>
              <td className="num">{prixTexte(n.prix)}</td>
              <td className="num">{nombre(n.quantite)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
