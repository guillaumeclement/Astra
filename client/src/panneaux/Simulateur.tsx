/**
 * Simulateur de combat : une flotte (avec ses technologies) contre la planète
 * d'un rapport d'espionnage. Le calcul est celui du moteur (simulerCombat), aux
 * règles d'une vraie attaque ; il se refait à chaque modification.
 */
import { useMemo, useState } from 'react';
import {
  capaciteCargo,
  IDS_DEFENSES,
  IDS_VAISSEAUX,
  PILLABLES,
  pillable,
  RECHERCHES,
  REGLES,
  res,
  RESSOURCES,
  simulerCombat,
  SORTS_ALEATOIRES,
  TECHS_COMBAT,
  total,
  unitesDisponibles,
  URANIUM,
  VAISSEAUX,
  valeur,
  type DerouleSimule,
  type EffectifCombat,
  type EtapeCombat,
  type IdDefense,
  type IdRessource,
  type IdVaisseau,
  type LigneSimulee,
  type Res,
  type TechCombat,
} from '@moteur';
import { Cout, ICONE_RESSOURCE, NOM_RESSOURCE, Panneau } from '../composants.tsx';
import { compact, coord, duree, facteur, nombre, nomUnite } from '../format.ts';
import { Icone } from '../icones.tsx';
import { useHorloge, useJeu } from '../jeu.tsx';

type Champs<K extends string> = Partial<Record<K, string>>;
type IdTech = keyof TechCombat;

const lire = (s: string | undefined): number => Math.max(0, Math.floor(Number(s) || 0));

function versNombres<K extends string>(c: Champs<K>): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const [k, v] of Object.entries(c) as [K, string][]) if (lire(v) > 0) out[k] = lire(v);
  return out;
}

function versChamps<K extends string>(o: Partial<Record<K, number>> | undefined): Champs<K> {
  const out: Champs<K> = {};
  for (const [k, v] of Object.entries(o ?? {}) as [K, number][]) if (v > 0) out[k] = String(Math.floor(v));
  return out;
}

const techDe = (r: Partial<Record<IdTech, number>> | undefined): Champs<IdTech> => {
  const out: Champs<IdTech> = {};
  for (const id of TECHS_COMBAT) out[id] = String(r?.[id] ?? 0);
  return out;
};

const techLue = (c: Champs<IdTech>): TechCombat => {
  const t = {} as TechCombat;
  for (const id of TECHS_COMBAT) t[id] = lire(c[id]);
  return t;
};

/** Ressources qu'on peut saisir pour le défenseur : ce qui se pille et les crédits (piratage), dans l'ordre du rapport. */
const RESSOURCES_CIBLE: IdRessource[] = RESSOURCES.filter((k) => k === 'credits' || (PILLABLES as readonly IdRessource[]).includes(k));

export function Simulateur() {
  const { etat, planete, simulation, ouvrirEnvoi } = useJeu();
  const t = useHorloge();
  const r = simulation?.rapport;
  const surPlace = unitesDisponibles(planete);

  const [techA, setTechA] = useState(() => techDe(etat.joueur.recherches));
  const [flotteA, setFlotteA] = useState<Champs<IdVaisseau>>({});
  const [munitions, setMunitions] = useState(false);
  // Tous les hackers du joueur comptent, d'où qu'ils soient.
  const [hackersA, setHackersA] = useState(() => String(etat.planetes.reduce((n, p) => n + (p.agents.hacker ?? 0), 0)));

  const [techD, setTechD] = useState(() => techDe(r?.recherches));
  const [flotteD, setFlotteD] = useState(() => versChamps(r?.vaisseaux));
  const [defensesD, setDefensesD] = useState(() => versChamps(r?.defenses));
  const [dome, setDome] = useState(() => String(r?.dome ?? 0));
  const [ressD, setRessD] = useState(() => versChamps(r?.ressources));
  const [hackersD, setHackersD] = useState(() => String(r?.agents?.hacker ?? 0));
  const [nbSim, setNbSim] = useState('20');
  // Unités à l'abri vues par le rapport : elles ne défendent pas, mais le défenseur peut les remettre en position.
  const abri = Object.entries(r?.abri ?? {}).filter(([, n]) => n >= 1) as [IdVaisseau, number][];
  const [avecAbri, setAvecAbri] = useState(false);
  /** Ajoute les unités à l'abri à la flotte du défenseur, ou les en retire. */
  const compterAbri = (avec: boolean): void => {
    setAvecAbri(avec);
    const f = { ...flotteD };
    for (const [id, n] of abri) {
      const v = Math.max(0, lire(f[id]) + (avec ? 1 : -1) * Math.floor(n));
      if (v > 0) f[id] = String(v);
      else delete f[id];
    }
    setFlotteD(f);
  };

  const flotte = versNombres(flotteA);
  const tA = techLue(techA);
  const ressources = res();
  for (const k of RESSOURCES_CIBLE) ressources[k] = lire(ressD[k]);

  const resultat = useMemo(
    () =>
      simulerCombat({
        attaquant: { tech: tA, vaisseaux: flotte, hackers: lire(hackersA), munitions },
        defenseur: {
          tech: techLue(techD),
          vaisseaux: versNombres(flotteD),
          defenses: versNombres(defensesD),
          dome: lire(dome),
          ressources,
          hackers: lire(hackersD),
        },
        simulations: Math.min(500, Math.max(1, lire(nbSim))),
      }),
    // Les entrées sont des chaînes : leur sérialisation suffit à détecter un changement.
    [JSON.stringify([techA, flotteA, munitions, hackersA, techD, flotteD, defensesD, dome, ressD, hackersD, nbSim])],
  );

  const vide = Object.keys(flotte).length === 0;
  // Seuls les sorts tirés au hasard demandent plusieurs simulations (la déflagration, l'égide et l'invocation n'en tirent pas).
  const magie = [...Object.keys(flotte), ...Object.keys(versNombres(flotteD))].some((id) => {
    const sort = VAISSEAUX[id as IdVaisseau].sort;
    return sort !== undefined && SORTS_ALEATOIRES.has(sort);
  });
  // Ce que les envoûteurs peuvent retourner chez le défenseur (règle du moteur : ni sort, ni immunité ; les défenses jamais).
  let envoutables = 0;
  for (const [id, n] of Object.entries(versNombres(flotteD)) as [IdVaisseau, number][]) {
    if (!VAISSEAUX[id].sort && !VAISSEAUX[id].immuniseMagie) envoutables += n;
  }
  const aPiller = total(pillable(ressources));
  // Ce que les siphonneurs envoient ne demande pas de soute.
  const manqueSoute = Math.max(0, aPiller - resultat.soute - resultat.siphon);
  const cargosEnPlus = Math.ceil(manqueSoute / capaciteCargo({ cargo: 1 }, tA.soutes));
  const recycleurs = Math.ceil(total(resultat.debris) / capaciteCargo({ recycleur: 1 }, tA.soutes));
  const gains = valeur(resultat.butin) + resultat.pirates;
  const bilan = gains - resultat.pertes.attaquant;

  return (
    <Panneau
      titre="Simulateur de combat"
      sousTitre={
        simulation?.cible
          ? `${simulation.nom ?? ''} ${coord(simulation.cible)}${r ? ` · rapport d'il y a ${duree(t - r.t)}` : ''}`
          : 'Combat libre'
      }
    >
      <div className="simulateur">
        <section className="sim-camp">
          <h3>
            Attaquant <span className="texte-faible">{planete.nom}</span>
          </h3>
          <Techs valeurs={techA} surChange={setTechA} />
          <div className="sim-options">
            <label className="champ-court">
              <Icone nom="terminal" taille={14} /> Hackers
              <input type="number" min={0} inputMode="numeric" value={hackersA} onChange={(e) => setHackersA(e.target.value)} />
            </label>
            {tA.armement >= URANIUM.armementMunitions && (
              <label className="option-munitions">
                <input type="checkbox" checked={munitions} onChange={(e) => setMunitions(e.target.checked)} />
                <span>
                  <Icone nom="uranium" taille={14} /> Munitions +{Math.round(URANIUM.bonusMunitions * 100)} %
                </span>
              </label>
            )}
          </div>
          <div className="sim-titre-liste">
            <h4>Flotte</h4>
            <button type="button" className="bouton" onClick={() => setFlotteA(versChamps(surPlace))}>
              Tout
            </button>
            <button type="button" className="bouton" onClick={() => setFlotteA({})}>
              Vider
            </button>
          </div>
          <TableUnites ids={IDS_VAISSEAUX} champs={flotteA} surChange={setFlotteA} dispo={surPlace} />
        </section>

        <section className="sim-camp">
          <h3>
            Défenseur <span className="texte-faible">{simulation?.nom ?? ''}</span>
          </h3>
          <Techs valeurs={techD} surChange={setTechD} />
          {r && !r.recherches && <p className="texte-faible sim-note">Technologies non vues (détail {REGLES.detailRapport.recherches} requis) : à estimer.</p>}
          <div className="sim-options">
            <label className="champ-court">
              <Icone nom="dome" taille={14} /> Dômes / round
              <input type="number" min={0} inputMode="numeric" value={dome} onChange={(e) => setDome(e.target.value)} />
            </label>
            <label className="champ-court">
              <Icone nom="terminal" taille={14} /> Hackers
              <input type="number" min={0} inputMode="numeric" value={hackersD} onChange={(e) => setHackersD(e.target.value)} />
            </label>
          </div>
          <h4>Ressources</h4>
          <div className="sim-ressources">
            {RESSOURCES_CIBLE.map((k) => (
              <label key={k} className="champ-court" title={NOM_RESSOURCE[k]}>
                <span className={`sim-icone res-${k}`}>
                  <Icone nom={ICONE_RESSOURCE[k]} taille={14} />
                </span>
                <input className={`res-${k}`} type="number" min={0} inputMode="numeric" value={ressD[k] ?? ''} placeholder="0" onChange={(e) => setRessD({ ...ressD, [k]: e.target.value })} />
              </label>
            ))}
          </div>
          <h4 className="sim-envoutables" title="Unités de la flotte qu'un envoûteur peut retourner : ni défenses, ni lanceurs de sorts, ni unités immunisées">
            Envoûtables <strong>{nombre(envoutables)}</strong>
          </h4>
          <div className="sim-titre-liste">
            <h4>Flotte</h4>
            {abri.length > 0 && (
              <label className="option-abri" title="Compter les unités à l'abri du rapport dans la flotte du défenseur">
                <input type="checkbox" checked={avecAbri} onChange={(e) => compterAbri(e.target.checked)} />
                <Icone nom="hangar" taille={14} /> À l'abri +{nombre(abri.reduce((s, [, n]) => s + Math.floor(n), 0))}
              </label>
            )}
          </div>
          <TableUnites ids={IDS_VAISSEAUX} champs={flotteD} surChange={setFlotteD} />
          <h4>Défenses</h4>
          <TableUnites ids={IDS_DEFENSES} champs={defensesD} surChange={setDefensesD} />
        </section>

        <section className="sim-camp sim-resultat">
          <h3>Résultat</h3>
          {vide ? (
            <p className="texte-faible">Choisissez une flotte.</p>
          ) : (
            <>
              <div className="sim-issues">
                <span className="sim-issue victoire">
                  Victoire <strong>{pourcent(resultat.issues.attaquant)}</strong>
                </span>
                <span className="sim-issue defaite">
                  Défaite <strong>{pourcent(resultat.issues.defenseur)}</strong>
                </span>
                <span className="sim-issue">
                  Nul <strong>{pourcent(resultat.issues.nul)}</strong>
                </span>
              </div>
              <p className="texte-faible">
                {resultat.rounds.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} round{resultat.rounds > 1 ? 's' : ''}
                {resultat.munitions.defenseur > 0 && ` · munitions du défenseur +${Math.round(resultat.munitions.defenseur * 100)} %`}
              </p>
              {magie && (
                <label className="champ-court sim-nb">
                  Simulations
                  <input type="number" min={1} max={500} inputMode="numeric" value={nbSim} onChange={(e) => setNbSim(e.target.value)} />
                </label>
              )}

              <dl className="sim-bilan">
                <div>
                  <dt>Butin</dt>
                  <dd>{valeur(resultat.butin) > 0 ? <Cout cout={arrondi(resultat.butin)} /> : '—'}</dd>
                </div>
                <div>
                  <dt>Soute</dt>
                  <dd className={manqueSoute > 0 ? 'pertes' : ''}>
                    {compact(resultat.soute + resultat.siphon)} / {compact(aPiller)}
                    {manqueSoute > 0 && ` · +${nombre(cargosEnPlus)} cargos`}
                  </dd>
                </div>
                {resultat.pirates > 0 && (
                  <div>
                    <dt>Piratage</dt>
                    <dd>
                      <Cout cout={res(0, 0, 0, { credits: resultat.pirates })} />
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Pertes</dt>
                  <dd className={resultat.pertes.attaquant > 0 ? 'pertes' : ''}>{resultat.pertes.attaquant > 0 ? `−${compact(resultat.pertes.attaquant)}` : '0'}</dd>
                </div>
                <div>
                  <dt>Pertes adverses</dt>
                  <dd>{compact(resultat.pertes.defenseur)}</dd>
                </div>
                <div>
                  <dt>Débris</dt>
                  <dd>
                    {total(resultat.debris) > 0 ? (
                      <>
                        <Cout cout={arrondi(resultat.debris)} /> · {nombre(recycleurs)} recycleur{recycleurs > 1 ? 's' : ''}
                      </>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div className="sim-total">
                  <dt>Bilan</dt>
                  <dd className={bilan < 0 ? 'pertes' : 'gain'}>
                    {bilan < 0 ? '−' : '+'}
                    {compact(Math.abs(bilan))}
                  </dd>
                </div>
              </dl>

              <TableBilan titre="Attaquant" lignes={resultat.attaquant} />
              <TableBilan titre="Défenseur" lignes={resultat.defenseur} />

              {simulation?.cible && (
                <button
                  type="button"
                  className="bouton bouton-principal bouton-large"
                  onClick={() => ouvrirEnvoi({ cible: simulation.cible, mission: 'attaque', vaisseaux: flotte })}
                >
                  <Icone nom="cible" taille={16} /> Envoyer cette flotte
                </button>
              )}

              <Deroule deroules={resultat.deroules} />
            </>
          )}
        </section>
      </div>
    </Panneau>
  );
}

function pourcent(x: number): string {
  return `${Math.round(x * 100)} %`;
}

function arrondi(r: Res): Res {
  const out = { ...r };
  for (const k of Object.keys(out) as IdRessource[]) out[k] = Math.round(out[k]);
  return out;
}

function Techs({ valeurs, surChange }: { valeurs: Champs<IdTech>; surChange: (v: Champs<IdTech>) => void }) {
  return (
    <div className="sim-techs">
      {TECHS_COMBAT.map((id) => (
        <label key={id} className="champ-court" title={RECHERCHES[id].nom}>
          <span>{RECHERCHES[id].nom}</span>
          <input type="number" min={0} inputMode="numeric" value={valeurs[id] ?? ''} onChange={(e) => surChange({ ...valeurs, [id]: e.target.value })} />
        </label>
      ))}
    </div>
  );
}

function TableUnites<K extends IdVaisseau | IdDefense>({
  ids,
  champs,
  surChange,
  dispo,
}: {
  ids: readonly K[];
  champs: Champs<K>;
  surChange: (c: Champs<K>) => void;
  dispo?: Partial<Record<K, number>>;
}) {
  return (
    <table className="tableau compact sim-unites">
      <tbody>
        {ids.map((id) => (
          <tr key={id} className={lire(champs[id]) > 0 ? 'engage' : ''}>
            <td>{nomUnite(id)}</td>
            {dispo && (
              <td className="num">
                {(dispo[id] ?? 0) > 0 && (
                  <button type="button" className="lien-coord" title="Tout engager" onClick={() => surChange({ ...champs, [id]: String(dispo[id]) })}>
                    {nombre(dispo[id] ?? 0)}
                  </button>
                )}
              </td>
            )}
            <td className="num">
              <input type="number" min={0} inputMode="numeric" value={champs[id] ?? ''} placeholder="0" onChange={(e) => surChange({ ...champs, [id]: e.target.value })} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TableBilan({ titre, lignes }: { titre: string; lignes: LigneSimulee[] }) {
  // Les unités volées restent visibles, même toutes détruites ensuite.
  const visibles = lignes.filter((l) => l.volees || l.avant > 0 || l.apres > 0);
  if (visibles.length === 0) return null;
  return (
    <table className="tableau compact sim-pertes">
      <caption>{titre}</caption>
      <tbody>
        {visibles.map((l) => {
          const apres = Math.round(l.apres);
          return (
            <tr key={`${l.unite}-${l.estDefense}`}>
              <td>
                {nomUnite(l.unite)}
                {l.volees && <span className="badge badge-converti">envoûté</span>}
              </td>
              <td className="num">{l.volees ? '—' : nombre(l.avant)}</td>
              <td className={`num ${apres < l.avant ? 'pertes' : ''}`}>→ {nombre(apres)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const ISSUE: Record<DerouleSimule['vainqueur'], string> = { attaquant: 'victoire', defenseur: 'défaite', nul: 'nul' };

/** Déroulé d'un combat simulé, étape par étape ; avec de la magie, on parcourt les tirages. */
function Deroule({ deroules }: { deroules: DerouleSimule[] }) {
  const [choix, setChoix] = useState(0);
  if (deroules.length === 0) return null;
  const i = Math.min(choix, deroules.length - 1);
  const d = deroules[i];
  const notes = notesMagie(d);
  return (
    <section className="sim-deroule">
      <div className="sim-titre-liste">
        <h4>Déroulé</h4>
        {deroules.length > 1 && (
          <span className="sim-tirage">
            <button type="button" className="bouton-icone" aria-label="Tirage précédent" disabled={i === 0} onClick={() => setChoix(i - 1)}>
              <Icone nom="gauche" taille={14} />
            </button>
            <span>
              Tirage {i + 1} / {deroules.length} · {ISSUE[d.vainqueur]}
            </span>
            <button type="button" className="bouton-icone" aria-label="Tirage suivant" disabled={i === deroules.length - 1} onClick={() => setChoix(i + 1)}>
              <Icone nom="droite" taille={14} />
            </button>
          </span>
        )}
      </div>
      {notes.length > 0 && (
        <ul className="sim-notes">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <ol className="sim-etapes">
        {/* Chaque étape comparée à la précédente ; la flotte finale, à la flotte initiale : le bilan du combat. */}
        {d.etapes.map((e, k) => (
          <Etape key={k} e={e} avant={k === 0 ? null : e.etape === 'final' ? d.etapes[0] : d.etapes[k - 1]} />
        ))}
      </ol>
    </section>
  );
}

function titreEtape(e: EtapeCombat): string {
  switch (e.etape) {
    case 'initial':
      return 'Flotte initiale';
    case 'envoutements':
      return 'Envoûtements';
    case 'kamikazes':
      return 'Mages kamikazes';
    case 'leurres':
      return 'Leurres';
    case 'round':
      return `Round ${e.round}`;
    case 'martyrs':
      return `Techno-prêtres (round ${e.round})`;
    case 'final':
      return 'Flotte finale';
  }
}

function Etape({ e, avant }: { e: EtapeCombat; avant: EtapeCombat | null }) {
  return (
    <li className={`sim-etape etape-${e.etape}`}>
      <div className="sim-etape-titre">
        <strong>{titreEtape(e)}</strong>
        {e.dome !== undefined && (
          <span className="texte-faible">
            <Icone nom="dome" taille={13} /> {compact(e.dome)} arrêtés
          </span>
        )}
        {e.leurres !== undefined && (
          <span className="texte-faible">
            <Icone nom="masque" taille={13} /> leurres {nombre(e.leurres.attaquant)} / {nombre(e.leurres.defenseur)}
          </span>
        )}
      </div>
      <div className="sim-etape-camps">
        <Effectifs liste={e.attaquant} avant={avant?.attaquant ?? null} />
        <Effectifs liste={e.defenseur} avant={avant?.defenseur ?? null} />
      </div>
    </li>
  );
}

/**
 * Effectifs d'un camp ; à côté, la variation depuis l'étape `avant`. Le moteur garde l'ordre des
 * groupes d'un bout à l'autre du combat et ajoute à la fin ceux gagnés par envoûtement : comparer
 * rang par rang suffit, un groupe absent de `avant` compte comme parti de 0.
 */
function Effectifs({ liste, avant }: { liste: EffectifCombat[]; avant: EffectifCombat[] | null }) {
  const lignes = liste
    .map((g, i) => ({ g, delta: avant ? g.nb - (avant[i]?.nb ?? 0) : 0 }))
    .filter(({ g, delta }) => g.nb > 0 || delta !== 0);
  if (lignes.length === 0) return <div className="texte-faible">—</div>;
  return (
    <ul>
      {lignes.map(({ g, delta }, k) => (
        <li key={k}>
          <span>{nomUnite(g.unite)}</span>
          <span className="num">
            {nombre(g.nb)}
            {delta !== 0 && <span className={delta < 0 ? 'pertes' : 'gain'}> {delta < 0 ? `−${nombre(-delta)}` : `+${nombre(delta)}`}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Ce que la magie a fait ou empêché, qui ne se voit pas dans les effectifs. */
function notesMagie(d: DerouleSimule): string[] {
  const m = d.magie;
  // « de l'attaquant », « du défenseur ».
  const nom = (camp: 'attaquant' | 'defenseur'): string => (camp === 'attaquant' ? "de l'attaquant" : 'du défenseur');
  const out: string[] = [];
  for (const camp of ['attaquant', 'defenseur'] as const) {
    const adverse = camp === 'attaquant' ? 'defenseur' : 'attaquant';
    const k = m.kamikazesExorcises?.[adverse] ?? 0;
    if (k > 0) out.push(`Exorcistes ${nom(camp)} : ${nombre(k)} kamikaze${k > 1 ? 's' : ''} bloqué${k > 1 ? 's' : ''}`);
    const x = m.exorcismes[camp];
    if (x > 0) out.push(`Exorcistes ${nom(camp)} : ${nombre(x)} envoûtement${x > 1 ? 's' : ''} annulé${x > 1 ? 's' : ''}`);
    const au = m.aura?.[camp] ?? 0;
    if (au > 0) out.push(`Aura des maîtres ${nom(camp)} : sorts +${Math.round(au * 100)} %`);
    const inv = m.invocation?.[camp] ?? 0;
    if (inv > 0) out.push(`Invocation ${nom(camp)} : attaque ${facteur(inv)}`);
    const eg = m.egide?.[camp] ?? 0;
    if (eg > 0) out.push(`Égide ${nom(camp)} : ${nombre(eg)} dégâts absorbables au premier round, ${nombre(m.absorbeEgide?.[camp] ?? 0)} arrêtés en tout`);
    const dm = m.degatsMagiques?.[camp] ?? 0;
    if (dm > 0) out.push(`Mages offensifs ${nom(camp)} : ${nombre(dm)} dégâts magiques`);
    const le = m.leurres?.[camp] ?? 0;
    if (le > 0) out.push(`Leurres ${nom(camp)} : ${nombre(le)}, ${nombre(m.leurresTouches?.[camp] ?? 0)} touchés`);
  }
  return out;
}
