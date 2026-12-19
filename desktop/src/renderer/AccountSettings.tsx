import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import type { BoosterPack, BoosterRecommendations, Rarity } from '../../../src/types/kyara';
import type { KyaraGameId, KyaraSettings } from '../../../src/types/settings';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../../src/types/settings';
import {
  BOOSTER_CHOICE_HINTS, BOOSTER_CHOICES, boosterChoice, boosterChoicePatch, choosablePacks, type BoosterChoice
} from '../../../src/lib/booster-choice';
import type { AccountSnapshot } from '../shared/types';
import type { AccountAction } from './account-actions';
import { SAFETY_DEFAULTS } from '../shared/safety';
import { ActionButton, isAdventSeason, THEME_ICONS } from './AccountDetail';
import { goalLabel } from './goals-report';
import { Dialog, RARITY_NAMES, Switch } from './ui';

export type SettingsSection = 'boosters' | 'sell' | 'recycle' | 'buy' | 'games' | 'general';

const SECTIONS: Array<[SettingsSection, string, string]> = [
  ['boosters', 'Boosters', 'Ouvre tes boosters gratuits dès qu\'ils sont prêts.'],
  ['sell', 'Vente', 'Met tes doublons en vente sur le marché et gère les annonces.'],
  ['recycle', 'Recyclage', 'Échange contre du chakra les doublons qui ne valent pas une annonce.'],
  ['buy', 'Achats', 'Dépense ton chakra pour toi. Rien n\'est acheté si tout est éteint.'],
  ['games', 'Jeux et récompenses', 'Gagne des tickets et récupère ce qui est gratuit.'],
  ['general', 'Général', 'Sécurité, notifications et rythme du pilote.']
];

export const TRADING_LABEL = 'Vendre puis racheter moins cher';
export const TRADING_HINT = 'Ta carte part en vente au meilleur prix, puis le pilote rachète un exemplaire moins cher. S\'il est déjà parti, ta carte reste en vente.';
export const RISKY_LABEL = 'Plusieurs trades risqués par jour';
export const RISKY_HINT = 'Sur des cartes de 50 ◆ ou plus, à fort bénéfice mais parfois peu vendues : le gain peut tarder ou être plus petit que prévu.';
export const STAKE_LABEL = 'Mise maximum par trade risqué';
export const RATE_LABEL = 'Bénéfice minimum par trade risqué';
export const DAILY_MAX_LABEL = 'Gain prévu maximum par jour';

const GAMES: Array<[KyaraGameId, string]> = [
  ['all', 'Tous, à tour de rôle'],
  ['main-du-jour', 'Main du Jour'],
  ['raid-du-jour', 'Raid du Jour'],
  ['expedition', "L'Expédition"],
  ['trois-arcs', 'Les Trois Arcs'],
  ['main-kyara', 'Main Kyara'],
  ['raid', 'Kyara Raid'],
  ['kyara-21', 'Kyara 21'],
  ['qui-est-ce', 'Qui est-ce ?'],
  ['serie-express', 'Série Express'],
  ['blind-test', 'Blind Test'],
  ['memoire', 'Mémoire'],
  ['plus-aime', 'Plus aimé']
];

const Row: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div className="opt">
    <div className="opt__text">
      {label}
      {hint && <p className="sub">{hint}</p>}
    </div>
    {children}
  </div>
);

/** Saves when the field is left or Enter is pressed, so a half-typed number never reaches the pilot. */
export const NumberField: React.FC<{
  label: string; value: number; min: number; max: number; unit?: string; disabled?: boolean; onSave: (n: number) => void;
}> = ({ label, value, min, max, unit, disabled, onSave }) => {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(draft));
    if (draft.trim() === '' || !Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    const next = Math.max(min, Math.min(max, n));
    setDraft(String(next));
    if (next !== value) onSave(next);
  };
  return (
    <span className="opt__num">
      <input
        type="number" className="input input--num" aria-label={label} min={min} max={max} disabled={disabled}
        value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {unit && <span className="sub">{unit}</span>}
    </span>
  );
};

export const Rarities: React.FC<{ label: string; allowed: string; value: string[]; onChange: (next: Rarity[]) => void }> = ({ label, allowed, value, onChange }) => (
  <div className="picks" role="group" aria-label={label}>
    {RARITY_NAMES.filter(([id]) => allowed.includes(id)).map(([id, name]) => (
      <label key={id} className="pick" data-rarity={id}>
        <input
          type="checkbox" checked={value.includes(id)}
          onChange={(e) => onChange(RARITY_NAMES.map(([r]) => r).filter((r) => (r === id ? e.target.checked : value.includes(r))))}
        />
        {name}
      </label>
    ))}
  </div>
);

const BoosterPicker: React.FC<{ s: KyaraSettings; packs: BoosterPack[]; onPatch: (patch: Partial<KyaraSettings>) => void }> = ({ s, packs, onPatch }) => {
  const choice = boosterChoice(s);
  const favourite = s.autoOpenCustomPackId || '';
  const excluded = s.autoOpenExcludedPackIds || [];
  const isGone = favourite !== '' && !packs.some((p) => p.packId === favourite);
  const notLoaded = packs.length === 0 ? 'La liste des boosters arrive dès que le compte est synchronisé.' : undefined;
  return (
    <>
      <Row label="Choisir le booster" hint={BOOSTER_CHOICE_HINTS[choice]}>
        <select
          className="select" aria-label="Choisir le booster" value={choice}
          onChange={(e) => {
            const next = e.target.value as BoosterChoice;
            onPatch({ ...boosterChoicePatch(next), ...(next === 'custom' && !favourite && packs[0] ? { autoOpenCustomPackId: packs[0].packId } : {}) });
          }}
        >
          {BOOSTER_CHOICES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
      </Row>
      {choice === 'custom' && (
        <Row label="Booster préféré" hint={notLoaded}>
          <select
            className="select" aria-label="Booster préféré" value={favourite} disabled={packs.length === 0}
            onChange={(e) => onPatch({ autoOpenCustomPackId: e.target.value })}
          >
            {!favourite && <option value="" disabled>Choisis un booster</option>}
            {isGone && <option value={favourite}>Booster indisponible</option>}
            {packs.map((p) => <option key={p.packId} value={p.packId}>{p.name}</option>)}
          </select>
        </Row>
      )}
      {choice === 'except' && (
        <Row label="Ne jamais ouvrir" hint={notLoaded ?? (packs.every((p) => excluded.includes(p.packId)) ? 'Tout est coché : le pilote n\'ouvrira que le booster du jour.' : undefined)}>
          <div className="picks picks--packs" role="group" aria-label="Boosters à ne jamais ouvrir">
            {packs.map((p) => (
              <label key={p.packId} className="pick">
                <input
                  type="checkbox" checked={excluded.includes(p.packId)}
                  onChange={(e) => onPatch({ autoOpenExcludedPackIds: e.target.checked ? [...excluded, p.packId] : excluded.filter((id) => id !== p.packId) })}
                />
                {p.name}
              </label>
            ))}
          </div>
        </Row>
      )}
    </>
  );
};

interface AccountSettingsProps {
  accounts: AccountSnapshot[];
  snap: AccountSnapshot;
  section: SettingsSection;
  modalOpen: boolean;
  onSection: (section: SettingsSection) => void;
  onSelect: (id: string) => void;
  onPatch: (patch: Partial<KyaraSettings>) => void;
  onRun: (action: AccountAction) => Promise<string>;
  onOpenGoals: () => void;
  onClose: () => void;
}

/** Every setting of one account, one theme at a time. Each change is saved at once. */
export const AccountSettings: React.FC<AccountSettingsProps> = ({
  accounts, snap, section, modalOpen, onSection, onSelect, onPatch, onRun, onOpenGoals, onClose
}) => {
  const s = normalizeSettings(snap.settings);
  const [confirmReset, setConfirmReset] = useState(false);
  const [, title, intro] = SECTIONS.find(([id]) => id === section)!;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || modalOpen || confirmReset) return;
      const el = document.activeElement;
      if (el instanceof HTMLInputElement && el.type === 'number') el.blur();
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, confirmReset, onClose]);

  const toggle = (key: keyof KyaraSettings, label: string, hint?: string) => (
    <Row label={label} hint={hint}>
      <Switch on={Boolean(s[key])} label={label} onToggle={(next) => onPatch({ [key]: next })} />
    </Row>
  );
  const number = (key: keyof KyaraSettings, label: string, min: number, max: number, unit?: string, hint?: string) => (
    <Row label={label} hint={hint}>
      <NumberField label={label} value={Number(s[key] ?? DEFAULT_SETTINGS[key])} min={min} max={max} unit={unit} onSave={(n) => onPatch({ [key]: n })} />
    </Row>
  );
  const select = <T extends string | number>(key: keyof KyaraSettings, label: string, options: Array<[T, string]>, hint?: string) => (
    <Row label={label} hint={hint}>
      <select
        className="select" aria-label={label} value={String(s[key])}
        onChange={(e) => onPatch({ [key]: options.find(([id]) => String(id) === e.target.value)![0] })}
      >
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </Row>
  );
  const more = (children: React.ReactNode) => (
    <details className="more">
      <summary><ChevronRight size={16} aria-hidden="true" /> Plus d'options</summary>
      {children}
    </details>
  );

  return (
    <div className="view view--config">
      <nav className="config__nav" aria-label="Thèmes des réglages">
        <button type="button" className="config__back" onClick={onClose}>
          <ArrowLeft size={16} aria-hidden="true" /> Retour aux comptes
        </button>
        {accounts.length > 1 ? (
          <select className="select" aria-label="Compte à régler" value={snap.account.id} onChange={(e) => onSelect(e.target.value)}>
            {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
          </select>
        ) : (
          <b className="config__who cut">{snap.account.name}</b>
        )}
        {SECTIONS.map(([id, label]) => {
          const Icon = THEME_ICONS[id];
          return (
            <button key={id} type="button" className="tab" aria-current={section === id ? 'page' : undefined} onClick={() => onSection(id)}>
              <Icon size={18} aria-hidden="true" /> {label}
            </button>
          );
        })}
      </nav>

      <div className="scroll" key={`${snap.account.id}-${section}`}>
        <div className="config">
          <h2 className="config__title">{title}</h2>
          <p className="config__intro">{intro}</p>

          {section === 'boosters' && (
            <>
              {toggle('autoBoosterEnabled', 'Ouvrir les boosters automatiquement')}
              <BoosterPicker s={s} packs={choosablePacks(snap.dashboard?.boosters as BoosterRecommendations | undefined)} onPatch={onPatch} />
              {toggle('autoOpenUseBonusPacks', 'Utiliser aussi les boosters bonus', 'Éteint, ils restent de côté pour les sorties spéciales.')}
              <ActionButton label="Ouvrir un booster maintenant" action="boosters" onRun={onRun} />
            </>
          )}

          {section === 'sell' && (
            <>
              {toggle('autoSellEnabled', 'Vendre les doublons automatiquement')}
              <Row label="Raretés à vendre">
                <Rarities
                  label="Raretés à vendre" allowed="CUREML" value={s.autoSellRarities || []}
                  onChange={(next) => onPatch({ autoSellRarities: next })}
                />
              </Row>
              {select('autoSellMode', 'Vitesse de vente', [
                ['adaptive', 'Automatique'], ['fast', 'Rapide'], ['normal', 'Normale'], ['patient', 'Patiente']
              ], {
                adaptive: 'Vend vite les cartes bon marché et attend un bon prix pour les chères.',
                fast: 'Aligne les prix au plus bas pour libérer les annonces.',
                normal: 'Utilise la méthode de prix choisie dans Plus d\'options.',
                patient: 'Attend le meilleur prix, quitte à vendre moins souvent.'
              }[s.autoSellMode])}
              {toggle('autoSellCrashProtection', 'Ne pas brader quand les prix chutent', 'Garde un prix minimum si une carte perd plus de 30 % de sa valeur.')}
              {toggle('speculateHoldSurging', 'Garder les cartes dont le prix monte')}
              <ActionButton label="Vendre maintenant" action="sell" onRun={onRun} />
              {more(
                <>
                  {number('autoSellMaxListings', 'Annonces en même temps', 1, 30, 'max.')}
                  {select('autoSellDurationHours', "Durée d'une annonce", [[12, '12 heures'], [24, '24 heures'], [48, '48 heures']], 'Allongée d\'elle-même pour les cartes qui se vendent rarement, pour payer moins de frais.')}
                  {select('autoSellStrategy', 'Méthode de prix', [
                    ['recent20_median', 'Prix médian des 20 dernières offres'],
                    ['recent20_avg', 'Prix moyen des 20 dernières offres'],
                    ['flash', 'Juste sous le prix le plus bas'],
                    ['quick', 'Un peu sous la concurrence'],
                    ['balanced', 'Prix médian sur 7 jours'],
                    ['max', 'Le plus haut possible']
                  ])}
                  {number('autoSellCheapBelow', 'Carte bon marché en dessous de', 2, 500, '◆', 'En vitesse automatique, elle est vendue au plus vite.')}
                  {number('autoSellPremiumAbove', 'Carte chère au-dessus de', 3, 5000, '◆', 'En vitesse automatique, elle attend un meilleur prix.')}
                  {toggle('autoSellVelocityFirst', 'Commencer par les cartes qui partent vite')}
                  {toggle('autoSellRecycleExpired', 'Recycler les cartes qui ne se vendent pas')}
                </>
              )}
            </>
          )}

          {section === 'recycle' && (
            <>
              {toggle('autoRecycleEnabled', 'Recycler automatiquement')}
              <Row label="Raretés à recycler" hint="Les légendaires et mythiques ne sont jamais recyclées.">
                <Rarities
                  label="Raretés à recycler" allowed="CURE" value={s.autoRecycleRarities}
                  onChange={(next) => onPatch({ autoRecycleRarities: next })}
                />
              </Row>
              {number('autoRecycleKeepCopies', 'Exemplaires à garder', 1, 10, 'par carte', 'Ni vendus, ni recyclés.')}
              {toggle('autoSellTurboLiquidity', 'Recycler ce qui rapporte trop peu à la vente', 'Évite de bloquer une annonce pour quelques chakras.')}
              <ActionButton label="Recycler maintenant" action="recycle" onRun={onRun} />
              {more(
                <>
                  {number('autoSellTurboMaxNetProfit', 'Trop peu, c\'est un gain en plus de', 1, 20, '◆ max.', 'Écart entre vendre et recycler, pour les communes et peu communes.')}
                  <p className="config__note">Recycler directement si la vente rapporte moins de (0 pour ne pas limiter) :</p>
                  {RARITY_NAMES.filter(([id]) => 'CURE'.includes(id)).map(([id, name]) => (
                    <Row key={id} label={name}>
                      <NumberField
                        label={`Seuil de recyclage, ${name}`} value={s.autoRecycleMaxNetByRarity?.[id] ?? 0} min={0} max={5000} unit="◆"
                        disabled={!s.autoRecycleRarities.includes(id)}
                        onSave={(n) => onPatch({ autoRecycleMaxNetByRarity: { ...s.autoRecycleMaxNetByRarity, [id]: n } })}
                      />
                    </Row>
                  ))}
                </>
              )}
            </>
          )}

          {section === 'buy' && (
            <>
              {number('autoMarketReserveChakra', 'Chakra à ne jamais dépenser', 0, 50000, '◆', 'Le pilote arrête d\'acheter quand ton solde atteint ce montant.')}
              {s.goal && (
                <div className="notice notice--info">
                  <span className="grow">Objectif en cours : {goalLabel(s.goal)}. Les autres achats automatiques reprendront à la fin.</span>
                  <button type="button" className="btn" onClick={onOpenGoals}>Voir l'objectif</button>
                </div>
              )}
              {(!s.goal || s.goal.kind === 'chakra') && (
                <>
                  {toggle('autoMarketEnabled', TRADING_LABEL, TRADING_HINT)}
                  {toggle('tradingEnabled', RISKY_LABEL, RISKY_HINT)}
                  {s.tradingEnabled && number('tradingMaxStake', STAKE_LABEL, 1, 50_000, '◆')}
                  {s.tradingEnabled && number('tradingMinRate', RATE_LABEL, 1, 500, '%')}
                  {s.tradingEnabled && number('tradingDailyMax', DAILY_MAX_LABEL, 1, 100_000, '◆')}
                </>
              )}
              {!s.goal && toggle('wishlistAutoBuyEnabled', 'Acheter les cartes de mes envies', 'Seulement celles où tu as autorisé l\'achat, dans leur budget.')}
              {!s.goal && toggle('autoBuyMissingEnabled', 'Acheter les cartes qui me manquent', 'Quand une carte absente de ton album est à bon prix.')}
              {!s.goal && toggle('renaissanceFocusEnabled', 'Préparer la renaissance', 'Achète et ouvre en priorité ce qu\'il faut pour ta prochaine renaissance.')}
              {!s.goal && s.renaissanceFocusEnabled && (
                <Row label="Raretés à compléter pour la renaissance" hint="Les objectifs par rareté se règlent dans l'écran Objectifs, une fois la renaissance choisie.">
                  <Rarities
                    label="Raretés à compléter pour la renaissance" allowed="CUREML" value={s.renaissanceTargetRarities || []}
                    onChange={(next) => next.length > 0 && onPatch({ renaissanceTargetRarities: next })}
                  />
                </Row>
              )}
              <ActionButton label="Chercher des offres maintenant" action="buy" onRun={onRun} />
              {more(
                <>
                  {number('autoMarketMinProfit', 'Gain minimum par échange', 1, 500, '◆')}
                  {number('autoMarketMinMarginPct', 'Marge minimum par échange', 5, 80, '%')}
                </>
              )}
            </>
          )}

          {section === 'games' && (
            <>
              {toggle('autoGamesEnabled', 'Jouer à la salle de jeux', 'Joue les parties du jour pour gagner des tickets.')}
              {select('autoGamesTargetGame', 'Jeu à jouer', GAMES)}
              {toggle('autoGamesDailyEnabled', 'Jouer la Main du Jour')}
              {toggle('autoClaimMissionsEnabled', 'Récupérer les récompenses de mission')}
              {isAdventSeason() && toggle('autoClaimAdventEnabled', "Ouvrir le calendrier de l'Avent")}
              <ActionButton label="Jouer maintenant" action="games" onRun={onRun} />
              {more(
                <>
                  {toggle('autoGamesSolverOverlay', 'Afficher les réponses quand je joue moi-même')}
                  {toggle('autoGamesDedicatedTab', 'Jouer dans une page à part', 'Laisse ta page Kyara libre pendant les parties.')}
                </>
              )}
            </>
          )}

          {section === 'general' && (
            <>
              {toggle('dryRun', 'Simulation', "Le pilote note ce qu'il ferait dans l'activité, sans rien vendre, acheter ni recycler.")}
              {toggle('notificationsEnabled', 'Notifications Windows', 'Ventes, bonnes affaires et tirages rares.')}
              {s.notificationsEnabled && select('notifyMinRarity', 'Me prévenir des tirages à partir de', RARITY_NAMES)}
              {toggle('antiAfkEnabled', 'Rester connecté', 'Répond à ta place quand Kyara demande si tu es toujours là.')}
              {toggle('multiAccountSafeMode', 'Ralentir les échanges avec Kyara', 'Utile avec plusieurs comptes sur la même connexion.')}
              {number('loopIntervalSec', 'Temps entre deux vérifications', 30, 3600, 'secondes')}
              {select('language', 'Langue des outils sur la page Kyara', [['fr', 'Français'], ['en', 'English'], ['es', 'Español']])}
              <div className="config__act">
                <button type="button" className="btn" onClick={() => setConfirmReset(true)}>Remettre les réglages de départ</button>
              </div>
            </>
          )}
        </div>
      </div>

      {confirmReset && (
        <Dialog title="Remettre les réglages de départ ?" onClose={() => setConfirmReset(false)}>
          <p>Tous les réglages de {snap.account.name} reviennent à leur valeur de départ. Le pilote et la simulation ne changent pas.</p>
          <div className="modal__foot">
            <button type="button" className="btn" onClick={() => setConfirmReset(false)}>Annuler</button>
            <button
              type="button" className="btn btn--primary"
              onClick={() => {
                // Resetting options must never start the pilot nor turn a simulation into real sales.
                onPatch({ ...DEFAULT_SETTINGS, ...SAFETY_DEFAULTS, masterEnabled: s.masterEnabled, dryRun: s.dryRun });
                setConfirmReset(false);
              }}
            >
              Remettre à zéro
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
};
