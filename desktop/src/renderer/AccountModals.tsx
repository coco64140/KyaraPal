import React from 'react';
import { useDialogA11y } from './useUiPolish';

interface AddAccountModalProps {
  defaultPlaceholder: string;
  value: string;
  onChange: (v: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

/** Accessible modal for adding a new isolated Kyara account and immediately opening its login view. */
export const AddAccountModal: React.FC<AddAccountModalProps> = ({
  defaultPlaceholder,
  value,
  onChange,
  onConfirm,
  onClose
}) => {
  const ref = useDialogA11y<HTMLFormElement>(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        ref={ref}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-acc-title"
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="add-acc-title">Nouveau compte Kyara</h3>
        <p style={{ margin: 0, color: 'var(--mut)', fontSize: 12, lineHeight: 1.5 }}>
          Chaque compte possède sa session privée et ses propres réglages. La page de connexion Kyara s'ouvrira juste après la création.
        </p>
        <input
          className="input"
          autoFocus
          placeholder={defaultPlaceholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn--primary">Créer et se connecter</button>
        </div>
      </form>
    </div>
  );
};

interface RenameAccountModalProps {
  name: string;
  onChange: (name: string) => void;
  onSave: () => void;
  onClose: () => void;
}

export const RenameAccountModal: React.FC<RenameAccountModalProps> = ({ name, onChange, onSave, onClose }) => {
  const ref = useDialogA11y<HTMLFormElement>(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        ref={ref}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-acc-title"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="rename-acc-title">Renommer le compte</h3>
        <input className="input" autoFocus value={name} onChange={(e) => onChange(e.target.value)} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn--primary">Enregistrer</button>
        </div>
      </form>
    </div>
  );
};

interface DeleteAccountModalProps {
  accountName: string;
  onConfirm: () => void;
  onClose: () => void;
}

export const DeleteAccountModal: React.FC<DeleteAccountModalProps> = ({ accountName, onConfirm, onClose }) => {
  const ref = useDialogA11y(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-acc-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="delete-acc-title">Supprimer « {accountName} » ?</h3>
        <p style={{ margin: 0, color: 'var(--fg2)', fontSize: 12.5, lineHeight: 1.5 }}>
          La session Kyara et les réglages locaux de ce compte sur cet ordinateur seront effacés. Ton compte sur kyara.games reste intact.
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Annuler</button>
          <button type="button" className="btn btn--danger" onClick={onConfirm}>Supprimer le compte</button>
        </div>
      </div>
    </div>
  );
};
