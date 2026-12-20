import React, { useEffect, useState } from 'react';
import type { MobileTransferQrPayload } from '../shared/types';
import { Dialog, plural } from './ui';

interface MobileTransferModalProps {
  onBuildQr: (opts: { includeDiscord: boolean }) => Promise<MobileTransferQrPayload>;
  onClose: () => void;
}

/** Displays offline QR code(s) transferring Desktop accounts, settings, pinned cards & wishlists to Kyara Mobile. */
export const MobileTransferModal: React.FC<MobileTransferModalProps> = ({ onBuildQr, onClose }) => {
  const [includeDiscord, setIncludeDiscord] = useState(true);
  const [payload, setPayload] = useState<MobileTransferQrPayload | null>(null);
  const [chunkIdx, setChunkIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setChunkIdx(0);
    void onBuildQr({ includeDiscord }).then((res) => {
      if (!alive) return;
      setPayload(res);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [includeDiscord, onBuildQr]);

  const totalChunks = payload?.qrSvgs?.length ?? 0;
  const safeIdx = Math.min(chunkIdx, Math.max(0, totalChunks - 1));
  const currentSvg = payload?.qrSvgs?.[safeIdx] || '';

  const handleCopyCode = async () => {
    if (!payload?.code) return;
    try {
      await navigator.clipboard.writeText(payload.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <Dialog title="Transfert vers le téléphone" onClose={onClose}>
      <div className="modal__body scroll">
        <p>Sur le téléphone, ouvre les réglages de KyaraPal, touche Scanner un QR code et vise cet écran.</p>

        <div className="qr">
          <div className="qr__box">
            {loading ? 'Préparation…' : !payload?.ok || !currentSvg ? (
              payload?.error || 'Impossible de générer le QR code.'
            ) : (
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(currentSvg)}`}
                alt={`QR code de transfert ${safeIdx + 1} sur ${totalChunks}`}
              />
            )}
          </div>
          {totalChunks > 1 && (
            <div className="trade__main">
              <button type="button" className="btn" disabled={safeIdx <= 0} onClick={() => setChunkIdx((i) => Math.max(0, i - 1))}>Précédent</button>
              <span>{safeIdx + 1} sur {totalChunks}</span>
              <button type="button" className="btn" disabled={safeIdx >= totalChunks - 1} onClick={() => setChunkIdx((i) => Math.min(totalChunks - 1, i + 1))}>Suivant</button>
            </div>
          )}
          {payload?.ok && (
            <p className="sub">
              {plural(payload.summary.accounts, 'compte')}, {plural(payload.summary.pinned, 'favori')}, {plural(payload.summary.wishlist, 'envie')}
            </p>
          )}
        </div>

        <label className="check">
          <input type="checkbox" checked={includeDiscord} onChange={(e) => setIncludeDiscord(e.target.checked)} />
          <span>Inclure la configuration Discord</span>
        </label>
        <p className="sub">Tes connexions ne sont pas dans le QR code : reconnecte-toi une fois par compte sur le téléphone.</p>
      </div>
      <div className="modal__foot">
        <button type="button" className="btn" disabled={!payload?.code} onClick={() => void handleCopyCode()}>
          {copied ? 'Code copié' : 'Copier le code'}
        </button>
      </div>
    </Dialog>
  );
};
