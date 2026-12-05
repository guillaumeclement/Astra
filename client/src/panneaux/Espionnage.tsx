/**
 * Espionnage : le centre d'espionnage et ses agents. Les hackers piratent les
 * crédits adverses lors des attaques ; les espions font du contre-espionnage
 * chez eux, et corrompent les planètes adverses en réseaux.
 */
import { useEffect, useState } from 'react';
import {
  AGENTS,
  BATIMENTS,
  dureeInfiltration,
  dureeUnite,
  ESPIONS,
  espionsPourPlafond,
  IDS_AGENTS,
  prerequisOk,
  REGLES,
  tauxParEspion,
  valeur,
  type Coord,
  type IdAgent,
  rythmeEco,
} from '@moteur';
import type { VueReseau } from '@protocole';
import { CompteARebours, Cout, LienCoord, Panneau, Vide } from '../composants.tsx';
import { compact, coord, duree, dureeUnitaire, nombre, nomPlanete } from '../format.ts';
import { ICONE_AGENT, Icone } from '../icones.tsx';
import { Vignette } from '../illustrations.tsx';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';
import { manquants } from './Batiments.tsx';
import { CommandeUnites, FileProduction } from './Chantier.tsx';

const DESCRIPTION_AGENT: Record<IdAgent, string> = {
  hacker: 'Reste sur sa planète, ne combat jamais. Tous vos hackers comptent ensemble.',
  contreEspion: 'Reste sur sa planète et y traque les espions adverses.',
  espion: 'Envoyé en réseau, corrompt une planète adverse. Chez lui, ne protège pas.',
};

const pct = (x: number): string => `${(x * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;

export function Espionnage() {
  const { etat, planete, choisirPlanete } = useJeu();
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const niveau = planete.batiments.centreEspionnage;
  const vitesse = rythmeEco(etat.config);

  return (
    <Panneau titre="Espionnage" sousTitre={`${planete.nom} · centre d'espionnage niveau ${niveau}`}>
      {planete.fuite > 0 && (
        <p className="note note-icone avertissement">
          <Icone nom="alerte" />
          <span>Fuite : −{pct(planete.fuite)} de la production de cette planète (réseaux adverses).</span>
        </p>
      )}
      <p className="note">
        <strong>Hackers</strong> : à chaque attaque, même perdue, on compare tous les hackers des deux joueurs, toutes planètes confondues. S'ils sont
        plus nombreux chez l'attaquant, {Math.round(REGLES.tauxPiratage * 100)} % du trésor de la cible lui sont virés ; sinon, rien.
        <br />
        <strong>Contre-espions</strong> : une rafle toutes les {duree(ESPIONS.periode / vitesse)} arrête une part des espions infiltrés, d'autant plus
        grande qu'ils sont nombreux face à eux.
        <br />
        <strong>Espions</strong> : envoyés sur une planète adverse, chacun détourne {pct(tauxParEspion(etat.joueur))} de sa production, crédits
        exceptés, avec un plafond de {pct(ESPIONS.plafondParPlanete)} par planète. Le butin arrive seul sur la planète de départ du réseau,
        à chaque rafle sur la cible et au rappel. Il coûte {pct(ESPIONS.potsDeVin)} de sa valeur en pots-de-vin, payés par le trésor : s'il
        manque des crédits, seule la part payée arrive et le reste demeure chez la cible.
        <br />
        Solde : {nombre(ESPIONS.solde * vitesse)} crédits/h par espion ou contre-espion, payée par le trésor.
      </p>
      {niveau === 0 && <Vide>Construisez d'abord un centre d'espionnage.</Vide>}
      <FileProduction lots={planete.fileEspionnage} t={t} />
      <div className="grille-cartes">
        {IDS_AGENTS.map((id) => {
          const def = AGENTS[id];
          const ok = prerequisOk(etat.joueur, planete, def.prerequis);
          const possedes = planete.agents[id] ?? 0;
          return (
            <article key={id} className={`carte carte-agent ${ok ? '' : 'bloquee'}`}>
              <div className="carte-entete">
                <Vignette id={id} icone={ICONE_AGENT[id]} />
                <div>
                  <h4>{def.nom}</h4>
                  <span className="niveau">
                    {nombre(possedes)} sur cette planète · {BATIMENTS[def.atelier].nom}
                  </span>
                </div>
              </div>
              <p className="carte-description">{DESCRIPTION_AGENT[id]}</p>
              <div className="carte-cout">
                <Cout cout={def.cout} stock={stock} />
                <span className="duree">{dureeUnitaire(dureeUnite(etat, def.cout, planete.batiments[def.atelier], planete.batiments.fabriqueMoleculaire))} / unité</span>
              </div>
              {ok ? (
                <CommandeUnites id={id} nom={def.nom} cout={def.cout} stock={stock} />
              ) : (
                <p className="prerequis">Nécessite : {manquants(def.prerequis, etat.joueur.recherches, planete.batiments).join(', ')}</p>
              )}
            </article>
          );
        })}
      </div>

      <Reseaux />

      <h3>Agents par planète</h3>
      <div className="tableau-defilant">
        <table className="tableau">
          <thead>
            <tr>
              <th>Planète</th>
              <th className="num">Hackers</th>
              <th className="num">Contre-espions</th>
              <th className="num">Espions</th>
              <th className="num">Fuite</th>
            </tr>
          </thead>
          <tbody>
            {etat.planetes.map((p) => (
              <tr key={p.id} className={p.id === planete.id ? 'ligne-moi' : ''} onClick={() => choisirPlanete(p.id)}>
                <td>
                  {p.nom} {coord(p.coord)}
                </td>
                <td className="num">{nombre(p.agents.hacker ?? 0)}</td>
                <td className="num">{nombre(p.agents.contreEspion ?? 0)}</td>
                <td className="num">{nombre(p.agents.espion ?? 0)}</td>
                <td className={`num sans-coupure ${p.fuite > 0 ? 'pertes' : ''}`}>{p.fuite > 0 ? `−${pct(p.fuite)}` : '—'}</td>
              </tr>
            ))}
          </tbody>
          {etat.planetes.length > 1 && (
            <tfoot>
              <tr>
                <td>Total</td>
                {(['hacker', 'contreEspion', 'espion'] as const).map((a) => (
                  <td key={a} className="num">
                    {nombre(etat.planetes.reduce((s, p) => s + (p.agents[a] ?? 0), 0))}
                  </td>
                ))}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Panneau>
  );
}

/** Réseaux de corruption du joueur et formulaire d'envoi. */
function Reseaux() {
  const { etat, planete, commande, cibleCorruption } = useJeu();
  const t = useHorloge();
  const [cible, setCible] = useState<Coord>(cibleCorruption ?? { g: planete.coord.g, s: planete.coord.s, p: 1 });
  const [quantite, setQuantite] = useState('');
  useEffect(() => {
    if (cibleCorruption) setCible(cibleCorruption);
  }, [cibleCorruption]);
  const dispo = planete.agents.espion ?? 0;
  const plafond = espionsPourPlafond(etat.joueur);
  const nb = Math.max(0, Math.floor(Number(quantite) || 0));
  const taux = Math.min(ESPIONS.plafondParPlanete, nb * tauxParEspion(etat.joueur));

  return (
    <section>
      <h3>
        <Icone nom="masque" taille={18} /> Réseaux de corruption · {etat.reseaux.length}
      </h3>
      {etat.reseaux.length > 0 && (
        <div className="tableau-defilant">
          <table className="tableau">
            <thead>
              <tr>
                <th>Cible</th>
                <th className="num">Espions</th>
                <th>État</th>
                <th>Butin</th>
                <th className="num cache-mobile">Pots-de-vin</th>
                <th className="num cache-mobile">Perdus</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {etat.reseaux.map((r) => (
                <LigneReseau key={r.id} r={r} t={t} surRappel={() => void commande({ action: 'rappelReseau', reseau: r.id }, 'Réseau rappelé')} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="formulaire-frappe">
        <h3>Envoyer un réseau depuis {planete.nom}</h3>
        <div className="destination">
          {(['g', 's', 'p'] as const).map((k) => (
            <label key={k} className="champ">
              {k === 'g' ? 'Galaxie' : k === 's' ? 'Système' : 'Position'}
              <input
                type="number"
                inputMode="numeric"
                min={1}
                value={cible[k]}
                onChange={(e) => setCible({ ...cible, [k]: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
              />
            </label>
          ))}
          <label className="champ">
            Espions ({nombre(dispo)})
            <input type="number" min={0} inputMode="numeric" placeholder={String(Math.min(dispo, plafond))} value={quantite} onChange={(e) => setQuantite(e.target.value)} />
          </label>
        </div>
        <p className="note">
          Détournement {pct(taux)} · trajet {duree(dureeInfiltration(etat, planete.coord, cible))} · plafond atteint à {nombre(plafond)} espions
        </p>
        <button
          className="bouton bouton-principal"
          disabled={nb === 0 || nb > dispo}
          onClick={async () => {
            const ok = await commande({ action: 'corrompre', planete: planete.id, cible, nb }, `${nombre(nb)} espions en route vers [${cible.g}:${cible.s}:${cible.p}]`);
            if (ok) setQuantite('');
          }}
        >
          <Icone nom="masque" taille={16} /> Envoyer
        </button>
      </div>
    </section>
  );
}

function LigneReseau({ r, t, surRappel }: { r: VueReseau; t: number; surRappel: () => void }) {
  const etat =
    r.retour !== null ? <>retour <CompteARebours fin={r.retour} t={t} /></>
    : t < r.arrivee ? <>en route <CompteARebours fin={r.arrivee} t={t} /></>
    : <strong>−{pct(r.taux)}</strong>;
  return (
    <tr>
      <td>
        {nomPlanete(r.cible.nom, r.cible.proprietaire)} <LienCoord c={r.cible.coord} />
      </td>
      <td className="num">{nombre(r.espions)}</td>
      <td className="sans-coupure">{etat}</td>
      <td title={`valeur ${nombre(valeur(r.butin))}`}>{valeur(r.butin) > 0 ? <Cout cout={r.butin} /> : '—'}</td>
      <td className="num cache-mobile">{compact(r.potsDeVin)}</td>
      <td className={`num cache-mobile ${r.pertes > 0 ? 'pertes' : ''}`}>{nombre(r.pertes)}</td>
      <td>
        {r.retour === null && (
          <button className="bouton" onClick={surRappel}>
            Rappeler
          </button>
        )}
      </td>
    </tr>
  );
}
