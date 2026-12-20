import React, { useState } from 'react';
import type { AccountSnapshot, DesktopConfig, TelegramStatus, UpdaterStatus } from '../shared/types';
import { isAndroid } from './android-host';
import { phoneActions, phoneSwitches } from './phone-settings';
import { telegramHint } from './TelegramModal';
import { Dialog, Switch } from './ui';

interface PreferencesModalProps {
  appVersion: string;
  config: DesktopConfig;
  telegram: TelegramStatus;
  accounts: AccountSnapshot[];
  updater: UpdaterStatus;
  onTogglePreventSleep: (next: boolean) => void;
  onToggleLaunchAtLogin: (next: boolean) => void;
  onToggleLightBackground: (next: boolean) => void;
  onExportBackup: (password: string) => Promise<{ ok: boolean; message: string }>;
  onImportBackup: (password: string) => Promise<{ ok: boolean; message: string }>;
  onImportExtensionConfig: (accountId: string, rawJson: string) => Promise<{ ok: boolean; message: string }>;
  onOpenDiscord: () => void;
  onOpenTelegram: () => void;
  onOpenMobileTransfer: () => void;
  onCheckUpdates: () => void;
  onClose: () => void;
}

const Feedback: React.FC<{ value: { ok: boolean; message: string } | null; hint: string }> = ({ value, hint }) => (
  <span role="status" className={value ? (value.ok ? 'ok' : 'err') : 'sub'}>{value?.message || hint}</span>
);

type Outcome = Promise<{ ok: boolean; message: string }>;

/** Encrypted backup of everything but the logins, saved or restored with a password. */
export const BackupForm: React.FC<{ onExportBackup: (password: string) => Outcome; onImportBackup: (password: string) => Outcome }> = ({ onExportBackup, onImportBackup }) => {
  const [backupPassword, setBackupPassword] = useState('');
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const runBackup = async (action: (password: string) => Promise<{ ok: boolean; message: string }>) => {
    setBackupBusy(true);
    try {
      const res = await action(backupPassword);
      setBackupFeedback(res);
      if (res.ok) setBackupPassword('');
    } catch (err) {
      setBackupFeedback({ ok: false, message: err instanceof Error ? err.message.replace(/^.*Error: /, '') : 'Opération impossible.' });
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div className="pref pref--block">
      <div>
        Sauvegarde chiffrée
        <div className="sub">Comptes, réglages, envies et cartes protégées dans un fichier à mot de passe. Tes connexions n'y sont jamais.</div>
      </div>
      <div className="trade__main">
        <input
          type="password"
          className="input"
          autoComplete="new-password"
          placeholder="Mot de passe, 8 caractères minimum"
          aria-label="Mot de passe de la sauvegarde"
          value={backupPassword}
          onChange={(e) => setBackupPassword(e.target.value)}
        />
        <button type="button" className="btn" disabled={backupBusy || backupPassword.length < 8} onClick={() => void runBackup(onExportBackup)}>Exporter</button>
        <button type="button" className="btn" disabled={backupBusy || backupPassword.length < 8} onClick={() => void runBackup(onImportBackup)}>Restaurer</button>
      </div>
      <Feedback value={backupFeedback} hint="Sans le mot de passe, la sauvegarde est illisible." />
    </div>
  );
};

/** Settings copied from the Chrome extension. */
export const ExtensionImport: React.FC<{
  accounts: AccountSnapshot[];
  selectedAccountId: string | null;
  onImportExtensionConfig: (accountId: string, rawJson: string) => Outcome;
}> = ({ accounts, selectedAccountId, onImportExtensionConfig }) => {
  const [targetAccountId, setTargetAccountId] = useState<string>(
    selectedAccountId || accounts[0]?.account.id || ''
  );
  const [rawJson, setRawJson] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [importing, setImporting] = useState(false);

  const handleImport = async () => {
    if (!targetAccountId) return;
    setImporting(true);
    try {
      const res = await onImportExtensionConfig(targetAccountId, rawJson);
      setImportFeedback(res);
      if (res.ok) setRawJson('');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="pref pref--block">
      <div>
        {isAndroid() ? 'Importer un code' : "Importer depuis l'extension Chrome"}
        <div className="sub">
          {isAndroid()
            ? "Colle le code de transfert du PC, la configuration d'un autre téléphone ou celle de l'extension."
            : "Dans l'extension, clique sur « Exporter ma config » puis colle le texte ici."}
        </div>
      </div>
      {accounts.length >= 2 && (
        <select className="select" value={targetAccountId} onChange={(e) => setTargetAccountId(e.target.value)} aria-label="Compte qui reçoit l'import">
          {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
        </select>
      )}
      <textarea
        className="input"
        rows={2}
        aria-label={isAndroid() ? 'Code à importer' : "Configuration exportée par l'extension"}
        placeholder='{"format":"km-extension-migration-v1",...}'
        value={rawJson}
        onChange={(e) => setRawJson(e.target.value)}
      />
      <div className="trade__main">
        <span className="grow"><Feedback value={importFeedback} hint="Récupère réglages, cartes protégées et envies." /></span>
        <button type="button" className="btn" disabled={importing || !rawJson.trim()} onClick={() => void handleImport()}>
          {importing ? 'Import…' : 'Importer'}
        </button>
      </div>
    </div>
  );
};

/** App-wide preferences: startup, sharing, transfers, encrypted backup and updates. */
export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  appVersion,
  config,
  telegram,
  accounts,
  updater,
  onTogglePreventSleep,
  onToggleLaunchAtLogin,
  onToggleLightBackground,
  onExportBackup,
  onImportBackup,
  onImportExtensionConfig,
  onOpenDiscord,
  onOpenTelegram,
  onOpenMobileTransfer,
  onCheckUpdates,
  onClose
}) => {
  const isPhone = isAndroid();
  const switches: Array<[string, string, boolean, (next: boolean) => void]> = isPhone ? phoneSwitches(config) : [
    ["Empêcher la mise en veille", "Le pilote continue quand l'écran s'éteint.", Boolean(config.preventSleep), onTogglePreventSleep],
    ["Lancer au démarrage du PC", "KyaraPal s'ouvre en arrière-plan avec ta session.", Boolean(config.launchAtLogin), onToggleLaunchAtLogin],
    ['Alléger les comptes cachés', 'Les comptes non affichés tournent sans charger le site, avec bien moins de mémoire.', config.lightBackgroundViews !== false, onToggleLightBackground]
  ];

  return (
    <Dialog title="Préférences" size="wide" onClose={onClose}>
      <div className="modal__body prefs scroll">
        {switches.map(([label, hint, on, toggle]) => (
          <div key={label} className="pref">
            <div className="grow">{label}<div className="sub">{hint}</div></div>
            <Switch on={on} label={label} onToggle={toggle} />
          </div>
        ))}

        <div className="pref">
          <div className="grow">
            Répondre du téléphone
            <div className={telegram.error ? 'warn' : 'sub'}>{telegramHint(telegram)}</div>
          </div>
          <button type="button" className="btn" onClick={onOpenTelegram}>Configurer</button>
        </div>

        <div className="pref">
          <div className="grow">
            Partage sur Discord
            <div className="sub">
              {config.discord?.enabled ? 'Actif : tes tirages rares sont publiés.' : 'Publie automatiquement tes tirages rares.'}
            </div>
          </div>
          <button type="button" className="btn" onClick={onOpenDiscord}>Configurer</button>
        </div>

        {isPhone ? phoneActions(config, config.selectedAccountId || '').map(([label, text, hint, run]) => (
          <div key={label} className="pref">
            <div className="grow">{label}<div className="sub">{hint}</div></div>
            <button type="button" className="btn" aria-label={`${label} : ${text}`} onClick={run}>{text}</button>
          </div>
        )) : (
          <>
            <div className="pref">
              <div className="grow">
                Transfert vers le téléphone
                <div className="sub">Copie comptes, réglages, favoris et envies avec un QR code.</div>
              </div>
              <button type="button" className="btn" onClick={onOpenMobileTransfer}>Afficher le QR code</button>
            </div>

            <BackupForm onExportBackup={onExportBackup} onImportBackup={onImportBackup} />
          </>
        )}
        <ExtensionImport accounts={accounts} selectedAccountId={config.selectedAccountId} onImportExtensionConfig={onImportExtensionConfig} />

        <div className="pref">
          <div className="grow">
            Version {appVersion}
            <div className="sub">{updater.message || 'Les mises à jour sont vérifiées automatiquement.'}</div>
          </div>
          <button type="button" className="btn" onClick={onCheckUpdates}>Vérifier</button>
        </div>
      </div>
    </Dialog>
  );
};
