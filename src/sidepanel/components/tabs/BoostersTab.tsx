import React, { useState } from 'react';
import type { BoosterRecommendations, BoosterPack, RenaissanceSummary } from '../../../types/kyara';
import type { KyaraSettings } from '../../../types/settings';
import { t } from '../../../lib/i18n';
import { sendCommand } from '../../hooks/useDashboard';

export interface BoostersTabProps {
  boosters?: BoosterRecommendations;
  settings?: KyaraSettings;
  renaissance?: RenaissanceSummary;
  onToast: (msg: string) => void;
  onRefresh: () => void;
}

export const BoostersTab: React.FC<BoostersTabProps> = ({ boosters, settings, renaissance, onToast, onRefresh }) => {
  const [openingId, setOpeningId] = useState<string | null>(null);

  const recNew = boosters?.recommendedNew;
  const recEv = boosters?.recommendedEv;
  const recGolden = boosters?.recommendedGolden;
  const recRen = boosters?.recommendedRenaissance;
  const isPityNear = boosters?.isPityNear;
  const isGoldenNext = Boolean(boosters?.isGoldenNext && recGolden);
  const pityTarget = boosters?.recommendedPity?.name || recNew?.name || 'Booster avec le plus de Mythiques';
  const focusRarities = renaissance?.focusRarities?.length
    ? renaissance.focusRarities
    : (settings?.renaissanceTargetRarities || ['C', 'U', 'R']);

  const handleOpenPack = async (pack: BoosterPack, count = 1) => {
    setOpeningId(pack.packId);
    onToast(`Ouverture de ${pack.name}…`);
    const res = await sendCommand({
      type: 'km:cmd:open-pack',
      packId: pack.packId,
      packName: pack.name,
      count
    });
    setOpeningId(null);
    if (res?.ok) {
      onToast(`${pack.name} ouvert`);
      onRefresh();
    } else {
      onToast(res?.error || "Erreur d'ouverture");
    }
  };

  return (
    <section className="tab-panel is-active">
      {/* Golden Pack Sniper Banner */}
      {isGoldenNext && recGolden && (
        <div className="golden-banner" role="status">
          <div className="golden-banner__content">
            <strong className="golden-banner__title">Pack doré prêt</strong>
            <p className="golden-banner__desc">
              {recGolden.name}, vaut environ {recGolden.expectedChakraValue} ◆
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleOpenPack(recGolden, 1)}
            disabled={openingId === recGolden.packId || !recGolden.canOpenNow}
            className="btn btn--primary btn--xs golden-banner__btn"
          >
            {openingId === recGolden.packId ? 'Ouverture…' : 'Ouvrir le pack doré'}
          </button>
        </div>
      )}

      {/* Pity Sniper Alert */}
      {isPityNear && (
        <div className="pity-banner">
          <div className="pity-banner__icon">
          </div>
          <div className="pity-banner__content">
            <strong className="pity-banner__title">Un mythique arrive bientôt</strong>
            <p className="pity-banner__desc">
              Ouvre de préférence <strong>{pityTarget}</strong> : c&apos;est là que tu as le plus de chances d&apos;en avoir un nouveau.
            </p>
          </div>
        </div>
      )}

      {/* Renaissance Focus Priority Pack Card */}
      {settings?.renaissanceFocusEnabled && recRen && (
        <div className="card card--renaissance-pack" style={{ marginBottom: '12px' }}>
          <div className="card__header">
            <div className="tile-head">
              <div>
                <p className="card__desc">Pour ta renaissance</p>
                <h3 className="card__title" style={{ marginTop: '4px' }}>
                  {recRen.name}
                </h3>
                <p className="card__desc">
                  Environ {recRen.expectedRenaissanceCards ?? 0} cartes utiles ({focusRarities.join(', ')}) par booster, {recRen.completionPct} % complété
                </p>
              </div>
            </div>
          </div>
          <div className="booster-progress-track">
            <div className="booster-progress-bar" style={{ width: `${Math.min(100, recRen.completionPct)}%` }} />
          </div>
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <button
              type="button"
              onClick={() => handleOpenPack(recRen, 1)}
              disabled={openingId === recRen.packId || !recRen.canOpenNow}
              className="btn btn--primary btn--sm"
            >
              {recRen.canOpenNow ? 'Ouvrir' : t('rechargeNotice')}
            </button>
          </div>
        </div>
      )}

      {/* Recommended New Pack Card */}
      {recNew && (
        <div className="card card--featured">
          <div className="card__header">
            <div>
              <p className="card__desc">Le meilleur pour de nouvelles cartes</p>
              <h3 className="card__title" style={{ marginTop: '4px' }}>
                {recNew.name}
              </h3>
              <p className="card__desc">
                {recNew.probAtLeastOneNewPct} % de chances d&apos;une nouvelle carte, il en manque {recNew.totalMissing}
              </p>
            </div>
          </div>

          {/* 3px Booster Completion Progress Bar */}
          <div className="booster-progress-track">
            <div className="booster-progress-bar" style={{ width: `${Math.min(100, recNew.completionPct)}%` }} />
          </div>

          <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
            <button
              type="button"
              onClick={() => handleOpenPack(recNew, 1)}
              disabled={openingId === recNew.packId || !recNew.canOpenNow}
              className="btn btn--primary btn--sm"
            >
              {recNew.canOpenNow ? t('openRec1Btn') : t('rechargeNotice')}
            </button>
            {recNew.canOpenNow && recNew.openableFreeCount > 1 && (
              <button
                type="button"
                onClick={() => handleOpenPack(recNew, Math.min(10, recNew.openableFreeCount))}
                disabled={openingId === recNew.packId}
                className="btn btn--ghost btn--sm"
              >
                {t('openRecMaxBtn', { n: Math.min(10, recNew.openableFreeCount) })}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Recommended EV Card */}
      {recEv && (
        <div className="card card--sub" style={{ marginTop: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <p className="card__desc">Le meilleur pour le chakra</p>
          </div>
          <h3 className="card__title" style={{ marginTop: '6px' }}>
            {recEv.name}
          </h3>
          <p className="card__desc">
            Vaut environ {recEv.expectedChakraValue} ◆ par booster
          </p>
          {/* 3px Booster Completion Progress Bar */}
          <div className="booster-progress-track">
            <div className="booster-progress-bar" style={{ width: `${Math.min(100, recEv.completionPct)}%` }} />
          </div>
        </div>
      )}

      {/* All Packs Table */}
      <div className="card card--sub" style={{ marginTop: '16px' }}>
        <div className="card__header">
          <h3 className="card__title">{t('allPacksTitle')}</h3>
          <span className="mono-badge">{(boosters?.all || []).length}</span>
        </div>
        <div>
          {(!boosters?.all || boosters.all.length === 0) ? (
            <div className="empty-state-box">
              <p className="empty-state-box__text">Aucun booster disponible pour le moment.</p>
            </div>
          ) : (
            <ul className="booster-list">
              {boosters.all.map((p) => (
                <li key={p.packId}>
                  <div className="booster-list__main">
                    <strong>{p.name}</strong>
                    <span>{p.completionPct} % complété, {p.totalMissing > 0 ? `il manque ${p.totalMissing} cartes sur ${p.totalPool}` : 'rien à y gagner'}</span>
                    <span>{p.probAtLeastOneNewPct} % de chances d&apos;une nouvelle carte, vaut environ {p.expectedChakraValue} ◆</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenPack(p, 1)}
                    disabled={!p.canOpenNow || openingId === p.packId}
                    className="btn btn--primary btn--xs"
                  >
                    {p.openableFreeCount > 0 ? `Ouvrir (${p.openableFreeCount})` : 'Ouvrir'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
};
