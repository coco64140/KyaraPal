import React from 'react';
import { Check } from 'lucide-react';
import type { ReleaseNote } from './release-notes';
import { Brand, Dialog } from './ui';

/** What the last update brings, in plain words, behind three of the player's own best cards. */
export const ReleaseNotesModal: React.FC<{
  notes: ReleaseNote[];
  /** Pictures of the player's rarest cards. */
  pictures: string[];
  canTryNewUi: boolean;
  onTryNewUi: () => void;
  onClose: () => void;
}> = ({ notes, pictures, canTryNewUi, onTryNewUi, onClose }) => {
  const [latest] = notes;
  const isOffer = canTryNewUi && notes.some((n) => n.offersNewUi);
  return (
    <Dialog title={`Nouveautés de KyaraPal ${latest.version}`} size="wide" onClose={onClose}>
      <div className="news scroll">
        <header className="news__hero">
          {pictures.length >= 3 ? (
            <>
              <img className="news__back" src={pictures[0]} alt="" />
              <div className="news__fan" aria-hidden="true">{[pictures[1], pictures[2], pictures[0]].map((src) => <img key={src} src={src} alt="" />)}</div>
            </>
          ) : <div className="news__mark"><Brand size={120} /></div>}
          <div className="news__title">
            <span>Version {latest.version}</span>
            <h2>{latest.headline}</h2>
          </div>
        </header>
        {notes.map((note) => (
          <section key={note.version} className="news__note">
            {note !== latest && <h2>Version {note.version} : {note.headline}</h2>}
            <ul>
              {note.added.map(({ icon: Icon, title, what, change }) => (
                <li key={title}>
                  <span className="news__icon"><Icon size={22} aria-hidden="true" /></span>
                  <div>
                    <h3>{title}</h3>
                    <p>{what}</p>
                    <p className="news__change"><b>Ce que ça change :</b> {change}</p>
                  </div>
                </li>
              ))}
            </ul>
            {note.fixed && (
              <div className="news__fixed">
                <h3>Corrigé</h3>
                {note.fixed.map((text) => <p key={text}><Check size={16} aria-hidden="true" className="ok" />{text}</p>)}
              </div>
            )}
          </section>
        ))}
      </div>
      <div className="modal__foot news__foot">
        <button type="button" className={`btn ${isOffer ? '' : 'btn--primary'}`} onClick={onClose}>J'ai compris</button>
        {isOffer && <button type="button" className="btn btn--primary" onClick={onTryNewUi}>Essayer la nouvelle interface</button>}
      </div>
    </Dialog>
  );
};
