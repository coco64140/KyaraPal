import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  Flame,
  Gamepad2,
  Gem,
  Gift,
  LogIn,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Tag,
  TrendingUp
} from 'lucide-react';
import type { AccountSnapshot } from '../shared/types';
import { extractAccountMetrics, MYTHIC_PITY_CAP } from './dashboard-metrics';
import { detectAccountPreset, getPresetPatch, type SelectablePresetId } from './account-presets';
import { useAnimatedNumber, useLiveCountdown } from './useGameFeel';

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #ff5c39, #fbbf24)',
  'linear-gradient(135deg, #38bdf8, #818cf8)',
  'linear-gradient(135deg, #34d399, #2dd4bf)',
  'linear-gradient(135deg, #a78bfa, #f472b6)'
];

function pickAvatarGradient(label: string): string {
  let sum = 0;
  for (let i = 0; i < label.length; i += 1) sum += label.charCodeAt(i);
  return AVATAR_GRADIENTS[sum % AVATAR_GRADIENTS.length];
}

interface AccountCardProps {
  snap: AccountSnapshot;
  staggerIndex?: number;
  isSelected: boolean;
  isSettingsOpen: boolean;
  onSelect: (id: string) => void;
  onPatchSettings: (id: string, patch: Record<string, unknown>) => void;
  onSendCommand: (id: string, command: Record<string, unknown>) => void;
  onOpenSettings: (id: string) => void;
  onConnect: (id: string) => void;
}

const PRESETS: Array<{ id: SelectablePresetId; label: string; hint: string }> = [
  { id: 'prudent', label: 'Prudent', hint: 'Boosters, ventes et tickets, sans dépenser de Chakra' },
  { id: 'complet', label: 'Complet', hint: 'Inclut l’achat-revente automatique' },
  { id: 'observation', label: 'Simulation', hint: 'Teste dans le journal sans rien modifier' }
];

function isAdventSeason(now = Date.now()): boolean {
  return now < Date.UTC(2026, 11, 31, 23, 0, 0) && new Date(now).getUTCMonth() === 11;
}

function buildActiveSummary(settings: Record<string, unknown>): string {
  const parts: string[] = [];
  if (settings.autoBoosterEnabled ?? true) parts.push('boosters gratuits');
  if (settings.autoSellEnabled ?? true) parts.push('vente des doublons');
  if (settings.autoMarketEnabled) parts.push('achat-revente');
  if (settings.autoGamesEnabled ?? true) parts.push('tickets Arcade');
  if (isAdventSeason() && (settings.autoClaimAdventEnabled ?? true)) parts.push('Avent');
  return parts.length > 0 ? `Actif : ${parts.join(', ')}.` : 'Aucun module coché — déplie les détails ci-dessous.';
}

/** Flat hairline-separated command sheet per account with clean typographic hierarchy. */
export const AccountCard: React.FC<AccountCardProps> = ({
  snap,
  staggerIndex = 0,
  isSelected,
  isSettingsOpen,
  onSelect,
  onPatchSettings,
  onSendCommand,
  onOpenSettings,
  onConnect
}) => {
  const { account, settings } = snap;
  const m = extractAccountMetrics(snap);
  const needsInitialLogin = snap.needsLogin && !m.synced;
  const storageKey = `km_card_expanded_${account.id}`;

  const [expanded, setExpanded] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    if (!spinning) return;
    const t = window.setTimeout(() => setSpinning(false), 580);
    return () => window.clearTimeout(t);
  }, [spinning]);

  const toggleExpanded = () => {
    setExpanded((prev) => {
      const next = !prev;
      try { localStorage.setItem(storageKey, next ? '1' : '0'); } catch {}
      return next;
    });
  };

  const activePreset = detectAccountPreset(settings);
  const isMasterOn = Boolean(settings.masterEnabled);
  const isDryRun = Boolean(settings.dryRun);
  const chakraAnim = useAnimatedNumber(m.chakra);
  const liveCountdown = useLiveCountdown(m.nextFreeAt);
  const nextPackDisplay = liveCountdown || m.nextFreeLabel;
  const syncLabel = m.updatedAt
    ? `Dernière synchro : ${new Date(m.updatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : 'Actualiser maintenant';

  const boosterValue = m.synced ? `${m.freePacks} / ${m.freePacksMax}${m.bonusPacks > 0 ? ` +${m.bonusPacks}` : ''}` : '—';
  const boosterSub = !m.synced
    ? 'En attente'
    : m.isGoldenReady
      ? 'Pack Doré prêt'
      : nextPackDisplay
        ? `Prochain : ${nextPackDisplay}`
        : `${m.boostersOpened} ouverts`;

  const ribbonClass = snap.needsLogin
    ? 'is-login'
    : !isMasterOn
      ? 'is-paused'
      : isDryRun
        ? 'is-sim'
        : 'is-live';
  const avatarInitial = (m.pseudo || account.name || 'K').trim().charAt(0).toUpperCase();

  return (
    <section
      className={`acc-card km-stagger-item ${isSelected && !needsInitialLogin ? 'is-selected' : ''} ${needsInitialLogin ? 'acc-card--needs-login' : ''}`}
      style={{ '--stagger-i': staggerIndex } as React.CSSProperties}
      aria-label={`Compte ${account.name}`}
    >
      <div className={`acc-card__ribbon ${ribbonClass}`} aria-hidden="true" />
      <div className="card-head">
        <button
          type="button"
          className="acc-card__title-btn"
          aria-pressed={isSelected}
          onClick={() => (needsInitialLogin ? onConnect(account.id) : onSelect(account.id))}
        >
          <span
            className={`acc-avatar ${(m.isPityNear || m.isGoldenReady) && !needsInitialLogin ? 'acc-avatar--prestige' : ''}`}
            style={m.avatar ? undefined : { background: pickAvatarGradient(account.name) }}
          >
            {m.avatar ? <img src={m.avatar} alt="" /> : avatarInitial}
          </span>
          <span className="acc-title-stack">
            <span className="acc-title-top">
              <span className={`status-dot ${snap.needsLogin ? 'login' : isMasterOn ? 'on' : ''}`} />
              <span className="acc-card__name">{account.name}</span>
              {m.renaissanceCount > 0 && (
                <span className="acc-rebirth-pill" title={`Renaissance niveau ${m.renaissanceCount}`}>
                  ✦ R{m.renaissanceCount}
                </span>
              )}
            </span>
            {(m.pseudo || m.synced) && (
              <span className="acc-card__meta-line">
                {m.pseudo && <span>@{m.pseudo}</span>}
                {m.pseudo && m.synced && <span>·</span>}
                {m.synced && <span className="acc-card__album-tag">Album {m.completionPct}%</span>}
              </span>
            )}
          </span>
        </button>

        <div style={{ display: 'flex', gap: 5 }}>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            title={syncLabel}
            aria-label={`Actualiser ${account.name}`}
            onClick={() => {
              setSpinning(true);
              onSendCommand(account.id, { type: 'km:cmd:refresh' });
            }}
          >
            <RefreshCw size={12} aria-hidden="true" className={spinning ? 'km-spin-once' : undefined} />
          </button>
          <button
            type="button"
            className={`btn btn--sm ${isSettingsOpen ? 'btn--primary' : ''}`}
            aria-pressed={isSettingsOpen}
            title="Ouvrir les réglages complets"
            onClick={() => {
              onSelect(account.id);
              onOpenSettings(account.id);
            }}
          >
            <SlidersHorizontal size={11} aria-hidden="true" /> Réglages
          </button>
          <button
            type="button"
            className="btn btn--sm"
            title="Ouvrir le site Kyara dans l'application"
            onClick={() => onConnect(account.id)}
          >
            <ExternalLink size={11} aria-hidden="true" /> {snap.needsLogin ? 'Se connecter' : 'Ouvrir Kyara'}
          </button>
        </div>
      </div>

      {needsInitialLogin ? (
        <div className="acc-login-cta">
          <div className="acc-login-cta__text">
            <b>Session Kyara non connectée</b> — Ouvre la fenêtre Kyara de <b>{account.name}</b> pour te connecter.
          </div>
          <button type="button" className="btn btn--primary" onClick={() => onConnect(account.id)}>
            <LogIn size={13} aria-hidden="true" /> Se connecter à Kyara
          </button>
        </div>
      ) : (
        <>
          {snap.needsLogin && (
            <div className="sim-notice-bar">
              <span><ShieldAlert size={12} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 5 }} />Session Kyara expirée</span>
              <button type="button" className="btn btn--sm btn--primary" onClick={() => onConnect(account.id)}>
                Reconnecter
              </button>
            </div>
          )}

          {/* Open Typographic 3-Column Metrics Strip */}
          <div className="metrics-strip">
            <div className="stat-col">
              <span className="stat-col__lbl">
                <span className="stat-col__lbl-left">
                  <Gem size={11} color="var(--gold)" aria-hidden="true" /> Chakra
                </span>
              </span>
              <span className="km-delta-wrap">
                <b className={`stat-col__val ${chakraAnim.isFlashing ? 'km-delta-flash' : ''}`} style={{ color: 'var(--gold)' }}>
                  {m.synced ? `${chakraAnim.display.toLocaleString('fr-FR')} ◆` : '—'}
                </b>
                {chakraAnim.delta && m.synced && (
                  <span key={`${m.chakra}-${chakraAnim.delta}`} className="km-delta-pop">
                    +{chakraAnim.delta.toLocaleString('fr-FR')} ◆
                  </span>
                )}
              </span>
              <small className="stat-col__sub">{m.chakraHeld > 0 ? `+${m.chakraHeld} ◆ en vente` : 'Disponible'}</small>
            </div>

            <div className="stat-col">
              <span className="stat-col__lbl">
                <span className="stat-col__lbl-left">
                  <Gift size={11} color="var(--cyan)" aria-hidden="true" /> Boosters gratuits
                </span>
              </span>
              <b className={`stat-col__val ${m.synced && m.freePacks > 0 ? 'stat-col__val--ready' : ''}`}>{boosterValue}</b>
              <small className={`stat-col__sub ${m.isGoldenReady ? 'is-golden-ready' : ''}`}>{boosterSub}</small>
            </div>

            <div className="stat-col">
              <div className="stat-col__lbl">
                <span className="stat-col__lbl-left" title="Boosters ouverts depuis ta dernière Mythique">
                  <Flame size={11} color={m.isPityNear ? 'var(--gold)' : 'var(--purple)'} aria-hidden="true" /> Pitié Mythique
                </span>
                <span className="mono-num" style={{ color: m.isPityNear ? 'var(--gold)' : 'var(--fg2)', fontWeight: 600 }}>
                  {m.synced ? `${m.pity}/${MYTHIC_PITY_CAP}` : '—'}
                </span>
              </div>
              <div
                className="pity-bar"
                role="progressbar"
                aria-label={`Pitié Mythique de ${account.name}`}
                aria-valuenow={m.synced ? m.pity : 0}
                aria-valuemin={0}
                aria-valuemax={MYTHIC_PITY_CAP}
              >
                <div
                  className={`pity-bar__fill is-${m.pityHeat}`}
                  style={{ '--pity-scale': m.synced ? m.pityPct / 100 : 0 } as React.CSSProperties}
                />
              </div>
              <small className="stat-col__sub">
                {m.synced ? (m.isPityNear ? 'Seuil imminent' : `Encore ${m.pityRemaining} packs`) : 'En attente'}
              </small>
            </div>
          </div>

          {/* Master Pilot Row */}
          <div className={`pilot-row ${isMasterOn && !isDryRun ? 'is-active' : ''}`}>
            <div className="pilot-row__info">
              <div className="pilot-row__title">
                <span>{!isMasterOn ? 'Pilote auto en pause' : isDryRun ? 'Mode Simulation actif' : 'Pilote auto actif'}</span>
              </div>
              <span className="pilot-row__sub">
                {!isMasterOn
                  ? 'Active-le pour laisser KyaraPal jouer automatiquement.'
                  : isDryRun
                    ? 'Teste dans le journal sans rien vendre ni dépenser.'
                    : buildActiveSummary(settings)}
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isMasterOn}
              className={`master-switch ${isMasterOn ? 'is-on' : ''}`}
              onClick={() => onPatchSettings(account.id, { masterEnabled: !isMasterOn })}
            >
              <span className="master-switch__track" aria-hidden="true">
                <span className="master-switch__thumb" />
              </span>
              <span>{isMasterOn ? 'Actif' : 'Pause'}</span>
            </button>
          </div>

          {isMasterOn && isDryRun && (
            <div className="sim-notice-bar">
              <span>Mode Simulation actif — aucune carte vendue ni achetée tant que ce mode est sélectionné.</span>
              <button type="button" className="btn btn--sm btn--primary" onClick={() => onPatchSettings(account.id, { dryRun: false })}>
                Passer en réel
              </button>
            </div>
          )}

          {/* Segmented Behavior Control */}
          <div className="presets-row-bar">
            <span className="presets-label">
              Profil : {activePreset === 'custom' ? <b style={{ color: 'var(--fg)' }}>Personnalisé</b> : PRESETS.find((p) => p.id === activePreset)?.hint}
            </span>
            <div className="segmented-control" role="group" aria-label="Profil du bot">
              {PRESETS.map((p) => {
                const isOn = activePreset === p.id;
                const activeCls = isOn
                  ? p.id === 'observation'
                    ? 'is-active-obs'
                    : p.id === 'complet'
                      ? 'is-active-complet'
                      : 'is-active-prudent'
                  : '';
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={isOn}
                    title={p.hint}
                    className={`seg-btn ${activeCls}`}
                    onClick={() => onPatchSettings(account.id, getPresetPatch(p.id))}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible Details & Modules */}
          <button
            type="button"
            className="card-accordion__trigger"
            aria-expanded={expanded}
            onClick={toggleExpanded}
          >
            <span>Détails des modules, marché et collection</span>
            <ChevronDown size={14} className={`acc-chevron ${expanded ? 'is-open' : ''}`} aria-hidden="true" />
          </button>

          {expanded && (
            <div className="card-accordion__body km-panel-enter">
              <div className="module-list">
                {[
                  { key: 'autoBoosterEnabled', label: 'Boosters gratuits', sub: 'Ouvre tes packs gratuits', risk: false, val: Boolean(settings.autoBoosterEnabled ?? true), Icon: Gift, color: 'var(--cyan)' },
                  { key: 'autoSellEnabled', label: 'Vente des doublons', sub: 'Met tes doublons en vente', risk: false, val: Boolean(settings.autoSellEnabled ?? true), Icon: Tag, color: 'var(--gold)' },
                  { key: 'autoMarketEnabled', label: 'Achat-Revente', sub: 'Achète les bonnes affaires', risk: true, val: Boolean(settings.autoMarketEnabled), Icon: TrendingUp, color: 'var(--acc2)' },
                  { key: 'autoGamesEnabled', label: 'Salle de Jeux', sub: 'Récupère les tickets Arcade', risk: false, val: Boolean(settings.autoGamesEnabled ?? true), Icon: Gamepad2, color: 'var(--purple)' },
                  ...(isAdventSeason()
                    ? [{ key: 'autoClaimAdventEnabled', label: 'Calendrier de l’Avent', sub: 'Ouvre la case du jour automatiquement', risk: false, val: Boolean(settings.autoClaimAdventEnabled ?? true), Icon: Gift, color: 'var(--ok)' }]
                    : [])
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={item.val}
                    className={`module-row ${item.val ? 'is-on' : ''}`}
                    onClick={() => onPatchSettings(account.id, { [item.key]: !item.val })}
                  >
                    <div className="module-row__info">
                      <b>
                        <item.Icon size={12} color={item.val ? item.color : 'var(--dim)'} aria-hidden="true" />
                        {item.label}
                        {item.risk && <span className="module-risk-tag">· Utilise le Chakra</span>}
                      </b>
                      <span>{item.sub}</span>
                    </div>
                    <span className="module-pill">{item.val ? 'ON' : 'OFF'}</span>
                  </button>
                ))}
              </div>

              <div className="secondary-stats-row">
                <span>Marché : <b>{m.synced ? `${m.listingsUsed}/${m.listingsMax}` : '—'}</b> ({m.sellableCount} vendables)</span>
                <span>Album : <b>{m.synced ? `${m.completionPct}%` : '—'}</b> ({m.uniqueOwned}/{m.catalogSize})</span>
                <span>Arcade : <b>{m.ticketsBalance}</b> tickets</span>
                <span>Gains : <b style={{ color: 'var(--ok)' }}>+{m.chakraGenerated.toLocaleString('fr-FR')} ◆</b> ({m.cardsSold} ventes)</span>
              </div>

              <div className="accordion-footer-row">
                <button
                  type="button"
                  aria-pressed={isDryRun}
                  className={`pill ${isDryRun ? 'pill--warn' : ''}`}
                  onClick={() => onPatchSettings(account.id, { dryRun: !isDryRun })}
                >
                  Simulation (Dry-Run) : {isDryRun ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => onSendCommand(account.id, { type: 'km:cmd:run-games-farm', manual: true })}
                >
                  {snap.gamesTabOpen ? 'Salle en cours…' : 'Lancer la Salle maintenant'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
