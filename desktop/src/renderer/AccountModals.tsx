import React from 'react';
import { Dialog } from './ui';

interface AddAccountModalProps {
  defaultPlaceholder: string;
  value: string;
  onChange: (v: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

export const AddAccountModal: React.FC<AddAccountModalProps> = ({ defaultPlaceholder, value, onChange, onConfirm, onClose }) => (
  <Dialog title="Ajouter un compte" onClose={onClose}>
    <form className="modal__body" onSubmit={(e) => { e.preventDefault(); onConfirm(); }}>
      <p className="sub">Chaque compte a sa propre session et ses propres réglages. La page de connexion Kyara s'ouvre juste après.</p>
      <input
        className="input"
        autoFocus
        aria-label="Nom du compte"
        placeholder={defaultPlaceholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="modal__foot">
        <button type="button" className="btn" onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn--primary">Créer et se connecter</button>
      </div>
    </form>
  </Dialog>
);

interface RenameAccountModalProps {
  name: string;
  onChange: (name: string) => void;
  onSave: () => void;
  onClose: () => void;
}

export const RenameAccountModal: React.FC<RenameAccountModalProps> = ({ name, onChange, onSave, onClose }) => (
  <Dialog title="Renommer le compte" onClose={onClose}>
    <form className="modal__body" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <input className="input" autoFocus aria-label="Nom du compte" value={name} onChange={(e) => onChange(e.target.value)} />
      <div className="modal__foot">
        <button type="button" className="btn" onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn--primary">Enregistrer</button>
      </div>
    </form>
  </Dialog>
);

interface DeleteAccountModalProps {
  accountName: string;
  onConfirm: () => void;
  onClose: () => void;
}

export const DeleteAccountModal: React.FC<DeleteAccountModalProps> = ({ accountName, onConfirm, onClose }) => (
  <Dialog title={`Supprimer « ${accountName} » ?`} onClose={onClose}>
    <p>
      La session Kyara et les réglages de ce compte seront effacés de cet ordinateur. Ton compte sur kyara.games reste intact.
    </p>
    <div className="modal__foot">
      <button type="button" className="btn" onClick={onClose}>Annuler</button>
      <button type="button" className="btn btn--danger" onClick={onConfirm}>Supprimer le compte</button>
    </div>
  </Dialog>
);
