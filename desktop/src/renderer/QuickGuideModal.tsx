import React from 'react';
import { Dialog } from './ui';

/** Short guide using the same words as the interface. */
export const QuickGuideModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <Dialog title="Comment ça marche" size="wide" onClose={onClose}>
    <div className="modal__body guide scroll">
      <section>
        <h2>Le pilote joue à ta place</h2>
        <p>
          L'interrupteur à droite de chaque compte le lance ou le met en pause. Il travaille en arrière-plan, sans afficher le site.
        </p>
      </section>
      <section>
        <h2>Trois profils</h2>
        <p>
          Prudent ouvre les boosters, vend les doublons et joue à la salle de jeux, sans dépenser de chakra. Complet achète aussi pour
          revendre. Simulation note ce qu'il ferait, sans rien vendre ni acheter.
        </p>
      </section>
      <section>
        <h2>Jouer toi-même</h2>
        <p>
          Ouvrir Kyara affiche le site avec tes outils à côté. Passe en Jeu libre pour mettre le pilote en pause pendant que tu joues.
        </p>
      </section>
      <section>
        <h2>Aller plus loin</h2>
        <p>
          Tous les réglages, en bas de la fiche d'un compte, règle les raretés, la renaissance et la réserve de chakra. La collection
          additionne tous tes comptes et montre qui possède chaque carte.
        </p>
      </section>
      <section>
        <h2>Raccourcis</h2>
        <dl className="facts">
          <dt>Rechercher un compte, une carte ou une action</dt><dd>Ctrl K</dd>
          <dt>Comptes, Collection, Activité</dt><dd>Ctrl 1, 2, 3</dd>
          <dt>Fenêtre compacte</dt><dd>Ctrl M</dd>
        </dl>
      </section>
    </div>
  </Dialog>
);
