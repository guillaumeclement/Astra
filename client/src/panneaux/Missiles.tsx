/**
 * Silo à missiles (affiché dans le panneau Défense) : stock, fabrication,
 * lancement d'une frappe, et état du bouclier anti-nucléaire de la planète.
 */
import { useState } from 'react';
import {
  bouclierNucleaireA,
  bouclierNucleaireMax,
  defMissile,
  dureeMissile,
  FRAPPES,
  IDS_MISSILES,
  MISSILES,
  placesOccupees,
  placesSilo,
  porteeMissiles,
  prerequisOk,
  type Coord,
  type IdMissile,
  rythmeEco,
} from '@moteur';
import { Cout, Vide } from '../composants.tsx';
import { duree, nombre } from '../format.ts';
import { Icone } from '../icones.tsx';
import { Vignette } from '../illustrations.tsx';
import { stockA, useHorloge, useJeu } from '../jeu.tsx';
import { manquants } from './Batiments.tsx';
import { CommandeUnites, FileProduction } from './Chantier.tsx';

export function SectionMissiles() {
  const { etat, planete } = useJeu();
  const t = useHorloge();
  const stock = stockA(etat, planete, t);
  const max = bouclierNucleaireMax(planete);
  const bouclier = bouclierNucleaireA(planete, t, rythmeEco(etat.config));
  const places = placesSilo(planete);
  const occupees = placesOccupees(planete);

  return (
    <section className="section-missiles">
      <h3>
        <Icone nom="bouclierNucleaire" taille={18} /> Bouclier anti-nucléaire
      </h3>
      {planete.batiments.generateurBouclier === 0 ? (
        <p className="note">Aucun générateur : rien n'arrête les missiles.</p>
      ) : (
        <p className="note">
          <strong>
            {nombre(bouclier)} / {nombre(max)}
          </strong>{' '}
          · {planete.batiments.generateurBouclier} générateur{planete.batiments.generateurBouclier > 1 ? 's' : ''} · recharge{' '}
          {Math.round(FRAPPES.rechargeParHeure * 100 * rythmeEco(etat.config))} %/h
          <br />
          Il arrête les missiles un par un, les plus légers d'abord : chacun lui coûte sa pénétration.
        </p>
      )}

      <h3>
        <Icone nom="missile" taille={18} /> Silo à missiles
      </h3>
      {planete.batiments.siloMissiles === 0 ? (
        <Vide>Construisez d'abord un silo à missiles (recherche Ogives nucléaires).</Vide>
      ) : (
        <>
          <p className="note">
            <strong>
              {occupees} / {places}
            </strong>{' '}
            emplacements · portée {porteeMissiles(etat.joueur)} systèmes
            <br />
            Une frappe touche les défenses et les unités en position : pas de riposte, pas de réparation.
          </p>
          <FileProduction lots={planete.fileSilo} t={t} />
          <div className="grille-cartes">
            {IDS_MISSILES.map((id) => {
              const d = MISSILES[id];
              const def = defMissile(id);
              const ok = prerequisOk(etat.joueur, planete, def.prerequis);
              return (
                <article key={id} className={`carte ${ok ? '' : 'bloquee'}`}>
                  <div className="carte-entete">
                    <Vignette id={id} icone="missile" />
                    <div>
                      <h4>{d.nom}</h4>
                      <span className="niveau">{nombre(planete.missiles[id] ?? 0)} en stock</span>
                    </div>
                  </div>
                  {d.destruction && (
                    <p className="carte-description">Détruit des missiles dans le silo visé, les plus lourds d'abord.</p>
                  )}
                  <dl className="stats">
                    <div>
                      <dt>{d.destruction ? 'Détruit' : 'Dégâts'}</dt>
                      <dd>{d.destruction ? `${d.destruction} empl.` : nombre(d.degats)}</dd>
                    </div>
                    <div>
                      <dt>Pénétration</dt>
                      <dd>{nombre(d.penetration)}</dd>
                    </div>
                    <div>
                      <dt>Emplacements</dt>
                      <dd>{d.places}</dd>
                    </div>
                  </dl>
                  <div className="carte-cout">
                    <Cout cout={d.cout} stock={stock} />
                    <span className="duree">{duree(dureeMissile(etat, d.cout, planete.batiments.siloMissiles, planete.batiments.fabriqueMoleculaire))} / unité</span>
                  </div>
                  {ok ? (
                    <CommandeUnites id={id} nom={d.nom} cout={d.cout} stock={stock} limite={Math.floor((places - occupees) / d.places)} />
                  ) : (
                    <p className="prerequis">Nécessite : {manquants(def.prerequis, etat.joueur.recherches, planete.batiments).join(', ')}</p>
                  )}
                </article>
              );
            })}
          </div>
          <FormulaireFrappe />
        </>
      )}
    </section>
  );
}

function FormulaireFrappe() {
  const { etat, planete, commande } = useJeu();
  const [cible, setCible] = useState<Coord>({ g: planete.coord.g, s: planete.coord.s, p: 1 });
  const [nombres, setNombres] = useState<Partial<Record<IdMissile, string>>>({});
  const salve: Partial<Record<IdMissile, number>> = {};
  for (const id of IDS_MISSILES) {
    const n = Math.min(planete.missiles[id] ?? 0, Math.max(0, Math.floor(Number(nombres[id]) || 0)));
    if (n > 0) salve[id] = n;
  }
  const portee = porteeMissiles(etat.joueur);
  const horsPortee = cible.g !== planete.coord.g || Math.abs(cible.s - planete.coord.s) > portee;
  const vide = Object.keys(salve).length === 0;

  return (
    <div className="formulaire-frappe">
      <h3>Lancer une frappe</h3>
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
      </div>
      <div className="destination">
        {IDS_MISSILES.filter((id) => (planete.missiles[id] ?? 0) > 0).map((id) => (
          <label key={id} className="champ">
            {MISSILES[id].nom} ({nombre(planete.missiles[id] ?? 0)})
            <input type="number" min={0} inputMode="numeric" placeholder="0" value={nombres[id] ?? ''} onChange={(e) => setNombres({ ...nombres, [id]: e.target.value })} />
          </label>
        ))}
      </div>
      {horsPortee && <p className="probleme">Cible hors de portée ({portee} systèmes dans la galaxie {planete.coord.g}).</p>}
      <button
        className="bouton bouton-principal"
        disabled={vide || horsPortee}
        onClick={async () => {
          const ok = await commande({ action: 'missiles', planete: planete.id, cible, missiles: salve }, `Missiles lancés vers [${cible.g}:${cible.s}:${cible.p}]`);
          if (ok) setNombres({});
        }}
      >
        <Icone nom="missile" taille={16} /> Lancer
      </button>
    </div>
  );
}
