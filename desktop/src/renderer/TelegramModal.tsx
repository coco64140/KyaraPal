import React, { useState } from 'react';
import type { TelegramStatus } from '../shared/types';
import { Dialog } from './ui';
import createArt from '../../resources/telegram-create.png';
import keyArt from '../../resources/telegram-key.png';
import linkedArt from '../../resources/telegram-linked.png';

const TOUR: Array<[string, string]> = [[createArt, 'Tu crées ton bot'], [keyArt, 'Tu copies sa clé'], [linkedArt, 'KyaraPal t’écrit']];

export const telegramHint = (t: TelegramStatus): string =>
  t.error || (t.state === 'linked' ? `Les demandes du pilote arrivent dans Telegram, par @${t.botName}.`
    : t.state === 'pairing' ? 'Il reste à ouvrir ton bot sur le téléphone.'
    : 'Reçois les demandes du pilote dans Telegram et réponds en un geste.');

/** Links the player's own Telegram bot: the key first, then the bot opened once from the phone. */
export const TelegramModal: React.FC<{
  status: TelegramStatus;
  onConnect: (token: string) => Promise<{ ok: boolean; message: string }>;
  onDisconnect: () => void;
  onClose: () => void;
}> = ({ status, onConnect, onDisconnect, onClose }) => {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const connect = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const res = await onConnect(token);
      if (res.ok) setToken('');
      else setFailure(res.message);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Répondre du téléphone" onClose={onClose}>
      <div className="modal__body scroll">
        {status.error && <p role="alert" className="warn">{status.error}</p>}
        {status.state === 'off' && (
          <>
            <p>Tu crées ton propre bot Telegram, gratuit, en deux minutes. Seul ton compte pourra lui parler.</p>
            <ol className="tg-tour" aria-hidden="true">
              {TOUR.map(([src, label]) => <li key={label}><img src={src} alt="" width={96} height={96} /><span>{label}</span></li>)}
            </ol>
            <ol className="steps">
              <li>
                Installe Telegram sur ton téléphone ou ton PC, et connecte-toi.{' '}
                <button type="button" className="btn" onClick={() => void window.kyaraDesktop.openExternal('https://telegram.org/apps')}>Télécharger Telegram</button>
              </li>
              <li>
                Ouvre <b>@BotFather</b>, le bot officiel de Telegram qui crée les bots (il a une coche bleue), puis touche <b>Démarrer</b>.{' '}
                <button type="button" className="btn" onClick={() => void window.kyaraDesktop.openExternal('https://t.me/BotFather')}>Ouvrir @BotFather</button>
              </li>
              <li>Envoie-lui <b>/newbot</b>.</li>
              <li>Il demande un nom : écris ce que tu veux, par exemple <b>Mon KyaraPal</b>.</li>
              <li>Il demande un identifiant : il doit finir par <b>bot</b> et ne pas être déjà pris, par exemple <b>kyarapal_tonpseudo_bot</b>.</li>
              <li>Il répond avec une clé du type <b>123456789:AAH…</b>. Copie-la en entier, colle-la ci-dessous et touche <b>Continuer</b>.</li>
            </ol>
            <p className="sub">Ensuite, KyaraPal affiche un QR code : tu le vises avec le téléphone pour ouvrir ton bot, et c'est relié.</p>
            <form id="telegram-form" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
              <label className="field">
                <span>Clé du bot</span>
                <input
                  type="password" className="input" autoComplete="off" spellCheck={false} placeholder="123456:ABC-DEF"
                  value={token} onChange={(e) => setToken(e.target.value)}
                />
              </label>
            </form>
            {failure && <p role="alert" className="err">{failure}</p>}
            <p className="sub">La clé reste chiffrée sur cet appareil. Ne la donne à personne : elle permet de contrôler le bot.</p>
            <details className="more">
              <summary>Un souci ?</summary>
              <dl className="orders">
                <dt>Identifiant refusé</dt><dd>il est déjà pris ou ne finit pas par « bot » : essaie-en un autre.</dd>
                <dt>Clé perdue</dt><dd>envoie <b>/token</b> à @BotFather et choisis ton bot.</dd>
                <dt>Clé partagée par erreur</dt><dd>envoie <b>/revoke</b> à @BotFather, puis colle ici la nouvelle clé.</dd>
                <dt>Clé refusée ici</dt><dd>vérifie qu'elle est copiée en entier, sans espace, avec les deux-points.</dd>
              </dl>
            </details>
          </>
        )}
        {status.state === 'pairing' && (
          <>
            <p>Vise ce code avec l'appareil photo du téléphone, puis touche <b>Démarrer</b> dans Telegram.</p>
            <div className="qr">
              <div className="qr__box">
                {status.qrSvg && (
                  <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(status.qrSvg)}`} alt={`QR code qui ouvre @${status.botName} dans Telegram`} />
                )}
              </div>
            </div>
            <label className="field">
              <span>Ou ouvre ce lien sur l'appareil où tu as Telegram</span>
              <input className="input" readOnly value={status.link || ''} onFocus={(e) => e.target.select()} />
            </label>
            <p className="sub">Ce lien relie un compte Telegram à KyaraPal : ne le partage pas.</p>
          </>
        )}
        {status.state === 'linked' && (
          <>
            <p>Relié à <b>@{status.botName}</b>. Seul ton compte Telegram peut lui donner des ordres.</p>
            <p>Quatre boutons sous la discussion :</p>
            <dl className="orders">
              <dt>Accueil</dt><dd>où en sont tes comptes, lancer ou mettre en pause chaque pilote, les demandes en attente</dd>
              <dt>Ventes</dt><dd>annonces en cours et dernières ventes, retirer une carte de la vente</dd>
              <dt>Trading</dt><dd>trades en cours, bonnes affaires à acheter, analyse de ta collection, et les réglages</dd>
              <dt>Chercher</dt><dd>ou écris directement un nom, une rareté ou un prix, pour vendre ou protéger une carte</dd>
            </dl>
            <p>Quand un booster contient une Mythique, le bot t'envoie ce booster encore fermé : tu l'ouvres toi-même, carte après carte, avec les animations et les sons de Kyara.</p>
            <p>Il t'écrit aussi quand une carte que tu as choisie dans /trading est mise en vente, pour un pilote bloqué, un compte déconnecté ou une alerte de prix.</p>
            <p className="sub">KyaraPal doit tourner sur cet appareil pour que tes réponses soient prises en compte : PC allumé, ou pilote actif sur le téléphone.</p>
          </>
        )}
      </div>
      <div className="modal__foot">
        {status.state === 'off' ? (
          <button type="submit" form="telegram-form" className="btn btn--primary" disabled={busy || !token.trim()}>{busy ? 'Vérification…' : 'Continuer'}</button>
        ) : (
          <button type="button" className={status.state === 'linked' ? 'btn btn--danger' : 'btn'} onClick={onDisconnect}>
            {status.state === 'linked' ? 'Ne plus utiliser ce bot' : 'Changer de bot'}
          </button>
        )}
      </div>
    </Dialog>
  );
};
