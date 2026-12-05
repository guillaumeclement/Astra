/** Messagerie : rapports de combat, d'espionnage, alertes et informations. */
import { useEffect, useState } from 'react';
import { AGENTS, BATIMENTS, DEFENSES, entrees, MISSILES, pillable, RECHERCHES, REGLES, total, VAISSEAUX, type IdBatiment, type IdRecherche } from '@moteur';
import type { Message } from '@protocole';
import { api } from '../api.ts';
import { Cout, LienCoord, NOM_RESSOURCE, Onglets, Panneau, Relique, TexteRessources, Vide } from '../composants.tsx';
import { compact, coord, facteur, heure, nombre, nomPlanete, NOMS_MISSIONS, nomUnite } from '../format.ts';
import { Icone, type NomIcone } from '../icones.tsx';
import { useJeu } from '../jeu.tsx';

type Filtre = 'tous' | 'combat' | 'espionnage' | 'autres';

export function Messages() {
  const { etat, recharger } = useJeu();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [ouvert, setOuvert] = useState<number | null>(null);

  useEffect(() => {
    api.messages().then(setMessages, () => undefined);
  }, [etat.joueur.messagesNonLus, etat.version]);

  const visibles = (messages ?? []).filter((m) =>
    filtre === 'tous' ? true
    : filtre === 'combat' ? m.type === 'combat' || m.type === 'frappe'
    : filtre === 'espionnage' ? m.type === 'espionnage' || m.type === 'espionnageSubi'
    : m.type === 'info' || m.type === 'depot',
  );

  const ouvrir = (m: Message): void => {
    setOuvert(ouvert === m.id ? null : m.id);
    if (!m.lu) {
      void api.marquerLus([m.id]).then(recharger);
      setMessages((ms) => ms?.map((x) => (x.id === m.id ? { ...x, lu: true } : x)) ?? null);
    }
  };

  return (
    <Panneau
      titre="Messages"
      sousTitre={`${etat.joueur.messagesNonLus} non lu${etat.joueur.messagesNonLus > 1 ? 's' : ''}`}
      actions={
        etat.joueur.messagesNonLus > 0 && (
          <button className="bouton" onClick={() => void api.marquerLus('tous').then(recharger)}>
            Tout marquer comme lu
          </button>
        )
      }
    >
      <Onglets
        valeur={filtre}
        surChoix={setFiltre}
        options={[
          { id: 'tous', libelle: 'Tous' },
          { id: 'combat', libelle: 'Combats' },
          { id: 'espionnage', libelle: 'Espionnage' },
          { id: 'autres', libelle: 'Autres' },
        ]}
      />
      {visibles.length === 0 ? (
        <Vide>Aucun message.</Vide>
      ) : (
        <ul className="messages">
          {visibles.map((m) => (
            <li key={m.id} className={`message ${m.lu ? '' : 'non-lu'} ${ouvert === m.id ? 'ouvert' : ''}`}>
              <button className="message-entete" onClick={() => ouvrir(m)} aria-expanded={ouvert === m.id}>
                <Icone nom={iconeMessage(m)} />
                <span className="message-titre">
                  {titreMessage(m)}
                  {m.type === 'espionnage' && m.rapport && (
                    <span className="message-recap">
                      <Cout cout={m.rapport.ressources} />
                    </span>
                  )}
                  {m.type === 'depot' && total(m.ressources) > 0 && (
                    <span className="message-recap">
                      <Cout cout={m.ressources} />
                    </span>
                  )}
                </span>
                <span className="message-date">{heure(etat.origineMs, m.t)}</span>
              </button>
              {ouvert === m.id && <DetailMessage m={m} />}
            </li>
          ))}
        </ul>
      )}
    </Panneau>
  );
}

function iconeMessage(m: Message): NomIcone {
  switch (m.type) {
    case 'combat':
      return 'cible';
    case 'frappe':
      return 'missile';
    case 'espionnage':
      return 'oeil';
    case 'espionnageSubi':
      return 'alerte';
    case 'info':
      return 'drapeau';
    case 'depot':
      return 'caisse';
  }
}

function titreMessage(m: Message): string {
  switch (m.type) {
    case 'combat': {
      const gagne = m.vainqueur === m.role;
      const issue = m.vainqueur === 'nul' ? 'Match nul' : gagne ? 'Victoire' : 'Défaite';
      const pirate = m.piratage && m.piratage.credits > 0 ? ` · ${nombre(m.piratage.credits)} crédits ${m.role === 'attaquant' ? 'piratés' : 'perdus'}` : '';
      const n = m.reliques?.length ?? 0;
      const relique = n > 0 ? ` · ${n > 1 ? `${n} reliques` : 'relique'} ${m.role === 'attaquant' ? (n > 1 ? 'prises' : 'prise') : n > 1 ? 'perdues' : 'perdue'}` : '';
      if (m.garnison) {
        const lieu = `${m.planete} ${coord(m.coord)}`;
        return m.role === 'attaquant'
          ? `${issue} : ${m.sortie ? 'sortie contre' : 'attaque de'} la garnison de ${m.defenseur} sur ${lieu}`
          : `${issue} : ${m.attaquant} a attaqué votre garnison sur ${lieu}`;
      }
      if (m.interception) {
        return m.role === 'attaquant'
          ? `${issue} : interception de ${m.defenseur} en ${coord(m.coord)}`
          : `${issue} : ${m.attaquant} a intercepté votre flotte en ${coord(m.coord)}`;
      }
      if (m.allies) {
        const autres = m.allies.length - 1;
        return m.role === 'attaquant'
          ? `${issue} : assaut groupé sur ${nomPlanete(m.planete, m.defenseur)} ${coord(m.coord)}${pirate}${relique}`
          : `${issue} : ${m.attaquant}${autres > 0 ? ` et ${autres} allié${autres > 1 ? 's' : ''}` : ''} ont attaqué ${m.planete} ${coord(m.coord)}${pirate}${relique}`;
      }
      return m.role === 'attaquant'
        ? `${issue} : attaque de ${nomPlanete(m.planete, m.defenseur)} ${coord(m.coord)}${pirate}${relique}`
        : `${issue} : ${m.attaquant} a attaqué ${m.planete} ${coord(m.coord)}${pirate}${relique}`;
    }
    case 'frappe': {
      const detruits = m.unites.reduce((s, u) => s + u.avant - u.apres, 0);
      const silo = Object.values(m.missilesDetruits ?? {}).reduce((s, n) => s + (n ?? 0), 0);
      const bilan = [detruits > 0 || silo === 0 ? `${nombre(detruits)} unités` : '', silo > 0 ? `${nombre(silo)} missiles` : ''].filter(Boolean).join(' et ');
      return m.role === 'attaquant'
        ? `Frappe de missiles sur ${nomPlanete(m.planete, m.defenseur)} ${coord(m.coord)} · ${bilan} détruits`
        : `${m.attaquant} a frappé ${m.planete} ${coord(m.coord)} · ${bilan} perdus`;
    }
    case 'espionnage':
      return `${m.rapport ? "Rapport d'espionnage :" : 'Espionnage raté sur'} ${nomPlanete(m.planete, m.cible)} ${coord(m.coord)}`;
    case 'espionnageSubi':
      return `${m.espion} a espionné ${m.planete} ${coord(m.coord)}`;
    case 'info':
      return m.titre;
    case 'depot': {
      const lieu = `${m.planete} ${coord(m.coord)}`;
      if (m.expediteur) return `Transport reçu de ${m.expediteur} : ${lieu}`;
      if (m.motif === 'transport') return `Transport livré : ${lieu}`;
      if (m.motif === 'stationnement') return `Flotte stationnée : ${lieu}`;
      return `Retour de flotte (${NOMS_MISSIONS[m.mission].toLowerCase()}) : ${lieu}`;
    }
  }
}

function DetailMessage({ m }: { m: Message }) {
  const { ouvrirEnvoi, ouvrirSimulateur } = useJeu();
  switch (m.type) {
    case 'combat':
      return (
        <div className="message-corps">
          <p>
            {m.rounds} round{m.rounds > 1 ? 's' : ''} · <LienCoord c={m.coord} />
          </p>
          {m.piratage && <RecitPiratage m={m} piratage={m.piratage} />}
          {m.reliques && (
            <p className={`ligne-munitions ${m.role === 'attaquant' ? 'gain' : 'perte'}`}>
              {m.reliques.map((r) => (
                <Relique key={r} r={r} />
              ))}{' '}
              {m.role === 'attaquant' ? 'Prise' : 'Perdue'}
              {m.reliques.length > 1 ? 's' : ''} : {m.reliques.map((r) => NOM_RESSOURCE[r]).join(', ')}
            </p>
          )}
          {m.munitions && (
            <p className="ligne-munitions">
              <Icone nom="uranium" taille={15} /> Munitions à l'uranium :{' '}
              {(['attaquant', 'defenseur'] as const)
                .filter((camp) => m.munitions![camp].uranium > 0)
                .map(
                  (camp) =>
                    `${camp === 'attaquant' ? m.attaquant : m.defenseur} brûle ${nombre(m.munitions![camp].uranium)} uranium (+${Math.round(m.munitions![camp].bonus * 100)} % d'attaque)`,
                )
                .join(' · ')}
            </p>
          )}
          {m.dome !== undefined && (
            <p className="ligne-munitions">
              <Icone nom="dome" taille={15} /> Dômes de bouclier : {nombre(m.dome)} dégâts arrêtés
            </p>
          )}
          {m.magie && <RecitMagie magie={m.magie} attaquant={m.attaquant} defenseur={m.defenseur} />}
          {m.allies && (
            <table className="tableau compact">
              <thead>
                <tr>
                  <th>Allié</th>
                  <th className="num">Engagé</th>
                  <th className="num">Pertes</th>
                  <th className="num">Butin</th>
                  <th>Reliques</th>
                </tr>
              </thead>
              <tbody>
                {m.allies.map((a) => (
                  <tr key={a.nom}>
                    <td>{a.nom}</td>
                    <td className="num">{compact(a.engage)}</td>
                    <td className="num" style={a.pertes > 0 ? { color: 'var(--rouge)' } : undefined}>
                      {a.pertes > 0 ? `−${compact(a.pertes)}` : '0'}
                    </td>
                    <td className="num">{compact(a.butin)}</td>
                    <td>{a.reliques?.map((r) => <Relique key={r} r={r} />)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="camps">
            <TableauCamp titre={`${m.allies ? 'Attaquants' : 'Attaquant'} : ${m.attaquant}${m.allies && m.allies.length > 1 ? ` et ${m.allies.length - 1} allié${m.allies.length > 2 ? 's' : ''}` : ''}`} unites={m.unitesAttaquant} />
            <TableauCamp titre={`Défenseur : ${m.defenseur}`} unites={m.unitesDefenseur} />
          </div>
          {m.reparees && (
            <p>
              <strong>Défense réparée : </strong>
              {entrees(m.reparees)
                .map(([id, n]) => `${nombre(n)} ${DEFENSES[id].nom}`)
                .join(', ')}
            </p>
          )}
          <p className="rapport-ressources">
            <strong>Butin :</strong>
            {total(m.butin) > 0 ? <Cout cout={m.butin} /> : 'aucun'}
          </p>
          {m.siphonne && m.role === 'attaquant' && (
            <p className="rapport-ressources">
              <strong>Siphonneurs :</strong>
              <Cout cout={m.siphonne} />
            </p>
          )}
          <p className="rapport-ressources">
            <strong>Débris :</strong>
            {total(m.debris) > 0 ? <Cout cout={m.debris} /> : 'aucun'}
          </p>
        </div>
      );
    case 'frappe': {
      const liste = (ms: typeof m.tires) =>
        entrees(ms)
          .map(([id, n]) => `${nombre(n)} ${MISSILES[id].nom.toLowerCase()}`)
          .join(', ') || 'aucun';
      return (
        <div className="message-corps">
          <p>
            Missiles tirés : {liste(m.tires)} · <LienCoord c={m.coord} />
          </p>
          <p>
            Bouclier anti-nucléaire : {nombre(m.bouclierAvant)} → {nombre(m.bouclierApres)} · arrêtés : {liste(m.arretes)}
          </p>
          {m.missilesDetruits && <p>Missiles détruits dans le silo de {m.defenseur} : {liste(m.missilesDetruits)}</p>}
          {m.unites.length > 0 && <TableauCamp titre={`Cible : ${m.defenseur}`} unites={m.unites} />}
        </div>
      );
    }
    case 'espionnage': {
      const r = m.rapport;
      if (!r) return <div className="message-corps">Sondes brouillées : envoyez-en davantage.</div>;
      // Une sonde de plus donne un point de détail de plus : ce qu'il en manque pour voir la rubrique.
      const manque = (seuil: number): string => `Détail insuffisant (+${seuil - r.detail} sonde${seuil - r.detail > 1 ? 's' : ''})`;
      const seuil = REGLES.detailRapport;
      return (
        <div className="message-corps">
          <p className="rapport-ressources">
            <strong>Ressources :</strong>
            {total(r.ressources) > 0 ? <Cout cout={r.ressources} /> : 'aucune'}
            <span className="texte-faible">butin ≈ {nombre(total(pillable(r.ressources)))}</span>
          </p>
          {r.reliques && r.reliques.length > 0 && (
            <p>
              <strong>Relique{r.reliques.length > 1 ? 's' : ''} : </strong>
              {r.reliques.map((x) => (
                <Relique key={x} r={x} />
              ))}{' '}
              {r.reliques.map((x) => NOM_RESSOURCE[x]).join(', ')}
            </p>
          )}
          <Liste titre="Flotte" absent={manque(seuil.flotte)} valeurs={r.vaisseaux && entrees(r.vaisseaux).map(([id, n]) => [VAISSEAUX[id].nom, n])} />
          {r.abri && entrees(r.abri).length > 0 && (
            <Liste titre="À l'abri (ne défend pas)" valeurs={entrees(r.abri).map(([id, n]) => [VAISSEAUX[id].nom, n])} />
          )}
          <Liste titre="Défense" absent={manque(seuil.defenses)} valeurs={r.defenses && entrees(r.defenses).map(([id, n]) => [DEFENSES[id].nom, n])} />
          <Liste titre="Agents" absent={manque(seuil.defenses)} valeurs={r.agents && entrees(r.agents).map(([id, n]) => [AGENTS[id].nom, n])} />
          <Liste titre="Missiles" absent={manque(seuil.defenses)} valeurs={r.missiles && entrees(r.missiles).map(([id, n]) => [MISSILES[id].nom, n])} />
          {r.bouclierNucleaire && (
            <p>
              <strong>Bouclier anti-nucléaire : </strong>
              {r.bouclierNucleaire.max > 0 ? `${nombre(r.bouclierNucleaire.valeur)} / ${nombre(r.bouclierNucleaire.max)}` : 'aucun'}
            </p>
          )}
          {r.dome !== undefined && (
            <p>
              <strong>Dômes de bouclier : </strong>
              {nombre(r.dome)} par round
            </p>
          )}
          <Liste
            titre="Bâtiments"
            niveaux
            absent={manque(seuil.batiments)}
            valeurs={
              r.batiments &&
              (Object.entries(r.batiments) as [IdBatiment, number][]).filter(([id, n]) => n > 0 && Object.hasOwn(BATIMENTS, id)).map(([id, n]) => [BATIMENTS[id].nom, n])
            }
          />
          {/* Les rapports d'avant la v25 portent encore les Sceaux, retirés du jeu. */}
          <Liste
            titre="Recherches"
            niveaux
            absent={manque(seuil.recherches)}
            valeurs={
              r.recherches &&
              (Object.entries(r.recherches) as [IdRecherche, number][]).filter(([id, n]) => n > 0 && Object.hasOwn(RECHERCHES, id)).map(([id, n]) => [RECHERCHES[id].nom, n])
            }
          />
          <div className="message-actions">
            <button className="bouton bouton-principal" onClick={() => ouvrirEnvoi({ cible: m.coord, mission: 'attaque' })}>
              <Icone nom="cible" taille={16} /> Attaquer
            </button>
            <button className="bouton" onClick={() => ouvrirSimulateur({ cible: m.coord, nom: nomPlanete(m.planete, m.cible), rapport: r })}>
              Simuler
            </button>
            <LienCoord c={m.coord} libelle="Voir le système" />
          </div>
        </div>
      );
    }
    case 'espionnageSubi':
      return (
        <div className="message-corps">
          Des sondes de {m.espion} venues de <LienCoord c={m.origine} /> ont observé {m.planete}. Une attaque pourrait suivre.
        </div>
      );
    case 'info':
      return <div className="message-corps">{m.texte}</div>;
    case 'depot':
      return (
        <div className="message-corps">
          Déposé sur <LienCoord c={m.coord} /> : <TexteRessources r={m.ressources} />
        </div>
      );
  }
}

type MessageCombat = Extract<Message, { type: 'combat' }>;

function RecitMagie({ magie, attaquant, defenseur }: { magie: NonNullable<MessageCombat['magie']>; attaquant: string; defenseur: string }) {
  const nom = (camp: 'attaquant' | 'defenseur'): string => (camp === 'attaquant' ? attaquant : defenseur);
  const lignes: string[] = [];
  for (const camp of ['attaquant', 'defenseur'] as const) {
    const adverse = camp === 'attaquant' ? 'defenseur' : 'attaquant';
    const k = magie.kamikazesExorcises?.[adverse] ?? 0;
    if (k > 0) lignes.push(`Les exorcistes de ${nom(camp)} bloquent ${k} mage${k > 1 ? 's' : ''} kamikaze${k > 1 ? 's' : ''}.`);
    const n = magie.exorcismes[camp];
    if (n > 0) lignes.push(`Les exorcistes de ${nom(camp)} annulent ${n} envoûtement${n > 1 ? 's' : ''}.`);
    const au = magie.aura?.[camp] ?? 0;
    if (au > 0) lignes.push(`Aura des maîtres de ${nom(camp)} : sorts +${Math.round(au * 100)} %.`);
    const inv = magie.invocation?.[camp] ?? 0;
    if (inv > 0) lignes.push(`Invocation de ${nom(camp)} : attaque des invocateurs ${facteur(inv)}.`);
    const eg = magie.egide?.[camp] ?? 0;
    if (eg > 0) lignes.push(`Égide de ${nom(camp)} : ${nombre(eg)} dégâts absorbables au premier round, ${nombre(magie.absorbeEgide?.[camp] ?? 0)} arrêtés en tout.`);
    const dm = magie.degatsMagiques?.[camp] ?? 0;
    if (dm > 0) lignes.push(`Les mages offensifs de ${nom(camp)} infligent ${nombre(dm)} dégâts magiques.`);
    const le = magie.leurres?.[camp] ?? 0;
    if (le > 0) lignes.push(`Leurres de ${nom(camp)} : ${nombre(le)}, ${nombre(magie.leurresTouches?.[camp] ?? 0)} touchés.`);
  }
  for (const c of magie.conversions) lignes.push(`${nombre(c.nb)} ${nomUnite(c.unite)} passe${c.nb > 1 ? 'nt' : ''} sous le contrôle de ${nom(c.vers)}.`);
  for (const k of magie.kamikazes) lignes.push(`Les mages kamikazes de ${nom(k.par)} anéantissent ${nombre(k.nb)} ${nomUnite(k.unite)}.`);
  for (const k of magie.martyrs ?? []) lignes.push(`En tombant, les techno-prêtres de ${nom(k.par)} emportent ${nombre(k.nb)} ${nomUnite(k.unite)}.`);
  return (
    <div className="recit-magie">
      <strong>
        <Icone nom="spirale" taille={15} /> Magie
      </strong>
      <ul>
        {lignes.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

function RecitPiratage({ m, piratage: p }: { m: MessageCombat; piratage: NonNullable<MessageCombat['piratage']> }) {
  // Ce sont les forces qui se comparent ; sans Cryptographie d'un côté ni de l'autre, ce sont les nombres.
  const forces = p.forceAttaquant !== undefined && p.forceDefenseur !== undefined ? { a: p.forceAttaquant, d: p.forceDefenseur } : null;
  const reussi = forces ? forces.a > forces.d : p.hackersAttaquant > p.hackersDefenseur;
  const hackers = (n: number): string => `${nombre(n)} hacker${n > 1 ? 's' : ''}`;
  const texte =
    // Assaut groupé : les hackers des alliés comptent ensemble, chacun touche selon les siens.
    m.role === 'attaquant' && m.allies
      ? reussi
        ? `Les ${hackers(p.hackersAttaquant)} de la coalition surclassent les ${nombre(p.hackersDefenseur)} de ${m.defenseur} : votre part, ${nombre(p.credits)} crédits.`
        : `Les ${hackers(p.hackersAttaquant)} de la coalition ne surclassent pas les ${nombre(p.hackersDefenseur)} de ${m.defenseur} : aucun crédit piraté.`
    : m.role === 'attaquant'
      ? reussi
        ? `Vos ${hackers(p.hackersAttaquant)} surclassent les ${nombre(p.hackersDefenseur)} de ${m.defenseur} : ${nombre(p.credits)} crédits virés sur votre trésor.`
        : `Vos ${hackers(p.hackersAttaquant)} ne surclassent pas les ${nombre(p.hackersDefenseur)} de ${m.defenseur} : aucun crédit piraté.`
      : reussi
        ? `Les ${hackers(p.hackersAttaquant)} de ${m.attaquant} surclassent vos ${nombre(p.hackersDefenseur)} : ${nombre(p.credits)} crédits piratés.`
        : `Vos ${hackers(p.hackersDefenseur)} repoussent les ${nombre(p.hackersAttaquant)} de ${m.attaquant} : aucun crédit perdu.`;
  return (
    <div className={`recit-piratage ${reussi === (m.role === 'attaquant') ? 'favorable' : 'defavorable'}`}>
      <strong>
        <Icone nom="terminal" taille={15} /> Piratage
      </strong>
      <p>
        {texte}
        {forces && (
          <span className="texte-faible">
            {' '}
            Cryptographie : force {nombre(Math.round(forces.a))} contre {nombre(Math.round(forces.d))}.
          </span>
        )}
      </p>
    </div>
  );
}

function TableauCamp({ titre, unites }: { titre: string; unites: MessageCombat['unitesAttaquant'] }) {
  return (
    <table className="tableau compact">
      <caption>{titre}</caption>
      <tbody>
        {unites.length === 0 ? (
          <tr>
            <td>Aucune unité</td>
          </tr>
        ) : (
          unites.map((u, i) => (
            <tr key={i}>
              <td>
                {nomUnite(u.unite)}
                {u.converti && <span className="badge badge-converti">envoûté</span>}
              </td>
              <td className="num">{nombre(u.avant)}</td>
              <td className={`num ${u.apres < u.avant ? 'pertes' : ''}`}>→ {nombre(u.apres)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

/** Une rubrique de rapport : « 3 Croiseur, … », ou avec `niveaux` « Armement 5, … ». */
function Liste({ titre, valeurs, absent, niveaux = false }: { titre: string; valeurs?: [string, number][]; absent?: string; niveaux?: boolean }) {
  return (
    <p>
      <strong>{titre} : </strong>
      {valeurs === undefined ? <span className="texte-faible">{absent}</span>
      : valeurs.length === 0 ? 'aucune'
      : valeurs.map(([n, q]) => (niveaux ? `${n} ${q}` : `${nombre(q)} ${n}`)).join(', ')}
    </p>
  );
}

