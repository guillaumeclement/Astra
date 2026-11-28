import '@fontsource-variable/exo-2';
import './style.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { Garde } from './garde.tsx';
import { FournisseurJeu } from './jeu.tsx';

createRoot(document.getElementById('racine')!).render(
  <Garde>
    <FournisseurJeu>
      <App />
    </FournisseurJeu>
  </Garde>,
);
