import React from 'react';
import { isAndroid } from './android-host';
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
        <h2>Choisir ce qu'il fait</h2>
        <p>
          La fiche du compte montre chaque thème : boosters, vente, recyclage, achats, jeux. L'interrupteur l'allume ou l'éteint, un clic
          sur le nom ouvre ses réglages. Les achats dépensent du chakra et sont éteints au départ.
        </p>
      </section>
      <section>
        <h2>Jouer toi-même</h2>
        <p>
          Ouvrir Kyara affiche le site en grand. Le bouton Outils ouvre tes doublons, le marché, tes envies et les boosters à côté.
          L'interrupteur du pilote le met en pause pendant que tu joues.
        </p>
      </section>
      <section>
        <h2>Essayer sans risque</h2>
        <p>
          Dans Général, Simulation note ce que le pilote ferait, sans rien vendre ni acheter.
        </p>
      </section>
      {!isAndroid() && (
        <section>
          <h2>Raccourcis</h2>
          <dl className="facts">
            <dt>Rechercher un compte, une carte ou une action</dt><dd>Ctrl K</dd>
            <dt>Changer d'écran, dans l'ordre du menu</dt><dd>Ctrl 1, Ctrl 2…</dd>
            <dt>Fenêtre compacte</dt><dd>Ctrl M</dd>
          </dl>
        </section>
      )}
    </div>
  </Dialog>
);
