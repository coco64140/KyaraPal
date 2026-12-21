import React from 'react';
import { Row } from '../AccountSettings';
import { isAndroid } from '../android-host';
import { ApprovalRules } from '../ApprovalsPanel';
import { phoneActions, phoneSwitches } from '../phone-settings';
import { BackupForm, ExtensionImport } from '../PreferencesModal';
import { telegramHint } from '../TelegramModal';
import { Seg, Switch } from '../ui';
import { HOME_STYLES, type HomeStyle } from '../ui-choice';
import { AccountSelect, PageHead, type NextApp } from './parts';

/** Settings of the whole app. The pilot's own are on each account's page. */
export const SettingsScreen: React.FC<{ app: NextApp }> = ({ app }) => {
  const { data, selected } = app;
  const { config, accounts, telegram, updater } = data;
  const isPhoneApp = isAndroid();
  const [battery, system, ...transfers] = phoneActions(config, selected.account.id);
  const button = (label: string, text: string, run: () => void, hint?: string) => (
    <Row label={label} hint={hint}><button type="button" className="btn" aria-label={`${label} : ${text}`} onClick={run}>{text}</button></Row>
  );
  const toggle = (label: string, on: boolean, onToggle: (next: boolean) => void, hint?: string) => (
    <Row label={label} hint={hint}><Switch on={on} label={label} onToggle={onToggle} /></Row>
  );

  return (
    <>
      <PageHead title="Réglages" intro="Ils valent pour toute l'application. Ceux du pilote, la simulation et les notifications sont sur la page de chaque compte." />
      <div className="nx-two">
        <section className="nx-panel nx-lines">
          <h2>Application</h2>
          <Row label="Interface" hint="Mêmes comptes et mêmes réglages dans les deux.">
            <Seg label="Interface" value="new" options={[['new', 'Nouvelle'], ['classic', 'Classique']]} onChange={app.setUi} />
          </Row>
          <Row label="Thème">
            <Seg label="Thème" value={config.theme === 'light' ? 'light' : 'dark'} options={[['dark', 'Sombre'], ['light', 'Clair']]} onChange={(theme) => app.updateConfig({ theme })} />
          </Row>
          {toggle('Son des tirages rares', app.isSoundOn, app.toggleSound)}
          {!isPhoneApp && (
            <>
              {toggle('Lancer au démarrage du PC', Boolean(config.launchAtLogin), (launchAtLogin) => app.updateConfig({ launchAtLogin }))}
              {toggle('Empêcher la mise en veille', Boolean(config.preventSleep), (preventSleep) => app.updateConfig({ preventSleep }), "Le pilote continue quand l'écran s'éteint.")}
              {toggle('Alléger les comptes cachés', config.lightBackgroundViews !== false, (lightBackgroundViews) => app.updateConfig({ lightBackgroundViews }), 'Ils tournent sans charger le site, avec bien moins de mémoire.')}
              {button('Fenêtre compacte', 'Ouvrir', app.openMini, 'Ou Ctrl M, à tout moment.')}
            </>
          )}
          {phoneSwitches(config).map(([label, hint, on, onToggle]) => <React.Fragment key={label}>{toggle(label, on, onToggle, hint)}</React.Fragment>)}
          {[battery, system].map((row) => row && <React.Fragment key={row[0]}>{button(row[0], row[1], row[3], row[2])}</React.Fragment>)}
          {button('Aide', 'Ouvrir', app.openGuide)}
          {button('Nouveautés', 'Lire', app.openNews, 'Ce que la dernière mise à jour a changé.')}
          {button(`Version ${data.appVersion}`, 'Vérifier', app.checkUpdates, updater.message || 'Les mises à jour sont vérifiées automatiquement.')}
        </section>

        <div className="nx-stack">
          <section className="nx-panel nx-lines nx-rules">
            <div className="nx-title">
              <h2>Demandes du pilote</h2>
              {accounts.length > 1 && <AccountSelect accounts={accounts} value={selected.account.id} label="Compte à régler" onChange={app.select} />}
            </div>
            <ApprovalRules snap={selected} onPatch={(patch) => app.patch(selected.account.id, patch)} />
          </section>
          <section className="nx-panel nx-lines">
            <h2>Me prévenir</h2>
            {button('Telegram', telegram.state === 'off' ? 'Relier' : 'Gérer', app.openTelegram, telegramHint(telegram))}
            {button('Discord', config.discord?.enabled ? 'Gérer' : 'Relier', app.openDiscord, config.discord?.enabled ? 'Actif : tes tirages rares sont publiés.' : 'Publie tes tirages rares dans un salon.')}
          </section>
          <section className="nx-panel nx-lines">
            <h2>Accueil</h2>
            <Row label="Version préférée" hint="Vitrine met en avant tes cartes, Calme ce qu'il reste à faire, Widgets tout d'un coup d'œil, Épuré l'essentiel. Les points en haut de l'accueil changent aussi de version.">
              <select className="select" aria-label="Version préférée de l'accueil" value={app.homeStyle} onChange={(e) => app.setHomeStyle(e.target.value as HomeStyle)}>
                {HOME_STYLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </Row>
          </section>
        </div>
      </div>

      <section className="nx-panel nx-lines">
        <h2>Sauvegarde et transfert</h2>
        {isPhoneApp ? transfers.map(([label, text, hint, run]) => <React.Fragment key={label}>{button(label, text, run, hint)}</React.Fragment>) : (
          <>
            <BackupForm onExportBackup={(password) => window.kyaraDesktop.exportBackup(password)} onImportBackup={(password) => window.kyaraDesktop.importBackup(password)} />
            {button('Transfert vers le téléphone', 'Afficher le QR code', app.openTransfer, 'Copie comptes, réglages, favoris et envies.')}
          </>
        )}
        <ExtensionImport
          accounts={accounts} selectedAccountId={selected.account.id}
          onImportExtensionConfig={(accountId, rawJson) => window.kyaraDesktop.importExtensionConfig(accountId, rawJson)}
        />
      </section>
    </>
  );
};
