import React, { useState } from 'react';
import type { TelegramStatus } from '../shared/types';
import { Dialog } from './ui';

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
            <ol className="steps">
              <li>Dans Telegram, ouvre <b>@BotFather</b> et envoie <b>/newbot</b>.</li>
              <li>Choisis un nom, puis un identifiant qui finit par <b>bot</b>.</li>
              <li>Copie la clé que BotFather te donne et colle-la ici.</li>
            </ol>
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
            <dl className="orders">
              <dt>/etat</dt><dd>où en sont les comptes et ce qui s'est passé</dd>
              <dt>/demandes</dt><dd>renvoie les demandes en attente</dd>
              <dt>/ventes</dt><dd>annonces en cours et dernières ventes</dd>
              <dt>/trading</dt><dd>trades en cours, à allumer ou éteindre, et cartes sous-évaluées à acheter</dd>
              <dt>/retirer</dt><dd>retire une carte de la vente et la protège</dd>
              <dt>/carte</dt><dd>cherche une carte, pour la vendre ou la protéger</dd>
              <dt>/pause</dt><dd>met tous les pilotes en pause</dd>
              <dt>/lancer</dt><dd>lance tous les pilotes</dd>
            </dl>
            <p>Chaque commande a aussi son bouton sous la discussion.</p>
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
