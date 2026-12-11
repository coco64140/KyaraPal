import React, { useMemo, useState } from 'react';
import { MessageSquareHeart, Send, RotateCcw, Sparkles, X, Check } from 'lucide-react';
import type { DiscordConfig } from '../shared/types';

const DEFAULT_TEMPLATE =
  '✨ Coucou ! **{pseudo}** vient de drop une **{rarity}** : **{card}** ({series}) dans *{pack}* !';

const VARS = ['{pseudo}', '{card}', '{rarity}', '{rarityCode}', '{series}', '{price}', '{pack}', '{pity}', '{account}', '{newBadge}', '{mention}'];

const DEFAULT_CFG: DiscordConfig = {
  enabled: false,
  mode: 'webhook',
  webhookUrl: '',
  relayUrl: '',
  relayMemberKey: '',
  displayName: '',
  mentionUserId: '',
  botUsername: 'KyaraPal ✨',
  rarities: ['M', 'L'],
  onlyNewCards: false,
  largeImage: false,
  template: DEFAULT_TEMPLATE
};

const SAMPLE_CARD_IMAGE = 'https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png';

function renderPreviewText(draft: DiscordConfig): string {
  const pseudo = draft.displayName.trim() || 'Etienne';
  const tokens: Record<string, string> = {
    '{pseudo}': pseudo,
    '{account}': 'Compte 1',
    '{card}': 'Satoru Gojo',
    '{rarity}': 'Mythique',
    '{rarityCode}': 'M',
    '{series}': 'Jujutsu Kaisen',
    '{price}': '950 ◆',
    '{pack}': 'Pack Éveil',
    '{pity}': '241/250',
    '{newBadge}': '🆕 NOUVELLE !',
    '{mention}': draft.mentionUserId ? `@${pseudo}` : pseudo
  };
  let out = draft.template || DEFAULT_TEMPLATE;
  for (const [k, v] of Object.entries(tokens)) out = out.split(k).join(v);
  return out;
}

export const DiscordModal: React.FC<{
  initial?: DiscordConfig;
  onSave: (cfg: DiscordConfig) => void;
  onTest: (cfg: DiscordConfig) => Promise<{ ok: boolean; message: string }>;
  onClose: () => void;
}> = ({ initial, onSave, onTest, onClose }) => {
  const [draft, setDraft] = useState<DiscordConfig>({ ...DEFAULT_CFG, ...(initial || {}) });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const previewText = useMemo(() => renderPreviewText(draft), [draft]);

  const toggleRarity = (r: string) => {
    setDraft((prev) => {
      const has = prev.rarities.includes(r);
      return { ...prev, rarities: has ? prev.rarities.filter((x) => x !== r) : [...prev.rarities, r] };
    });
  };

  const appendVar = (v: string) => {
    setDraft((prev) => ({
      ...prev,
      template: prev.template.endsWith(' ') || !prev.template ? `${prev.template}${v}` : `${prev.template} ${v}`
    }));
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await onTest(draft);
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, message: (err instanceof Error ? err.message : String(err)) || 'Erreur lors du test.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card discord-modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel__head">
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <MessageSquareHeart size={18} color="#818cf8" /> Partage Automatique Discord (#drop)
          </h3>
          <button className="btn btn--sm" onClick={onClose} title="Fermer">
            <X size={13} />
          </button>
        </div>

        <label className="discord-switch-row">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
          />
          <span><b>Activer l’envoi automatique sur Discord</b> dès qu’une carte correspondante tombe</span>
        </label>

        <div className="discord-grid">
          <div className="discord-col">
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`btn btn--sm ${draft.mode === 'webhook' ? 'btn--primary' : ''}`}
                onClick={() => setDraft({ ...draft, mode: 'webhook' })}
              >
                Webhook Discord direct
              </button>
              <button
                type="button"
                className={`btn btn--sm ${draft.mode === 'relay' ? 'btn--primary' : ''}`}
                onClick={() => setDraft({ ...draft, mode: 'relay' })}
              >
                Salon communautaire #drop (Relais)
              </button>
            </div>

            {draft.mode === 'webhook' ? (
              <div className="field-block">
                <label className="field-lbl">URL du Webhook Discord</label>
                <input
                  className="input"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={draft.webhookUrl}
                  onChange={(e) => setDraft({ ...draft, webhookUrl: e.target.value })}
                />
              </div>
            ) : (
              <>
                <div className="field-block">
                  <label className="field-lbl">URL du Relais communautaire #drop</label>
                  <input
                    className="input"
                    placeholder="https://votre-relais.workers.dev/drop"
                    value={draft.relayUrl}
                    onChange={(e) => setDraft({ ...draft, relayUrl: e.target.value })}
                  />
                </div>
                <div className="field-block">
                  <label className="field-lbl">Code communauté / clé membre (optionnel)</label>
                  <input
                    className="input"
                    placeholder="Laisser vide si accès ouvert"
                    value={draft.relayMemberKey}
                    onChange={(e) => setDraft({ ...draft, relayMemberKey: e.target.value })}
                  />
                </div>
              </>
            )}

            <div className="discord-row-2">
              <div className="field-block">
                <label className="field-lbl">Ton pseudo affiché</label>
                <input
                  className="input"
                  placeholder="Ex. Etienne (défaut : pseudo Kyara)"
                  value={draft.displayName}
                  onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
                />
              </div>
              <div className="field-block">
                <label className="field-lbl">ID Discord pour @mention (optionnel)</label>
                <input
                  className="input"
                  placeholder="Ex. 123456789012345678"
                  value={draft.mentionUserId}
                  onChange={(e) => setDraft({ ...draft, mentionUserId: e.target.value.replace(/\D/g, '') })}
                />
              </div>
            </div>

            <div className="field-block">
              <label className="field-lbl">Raretés publiées automatiquement</label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[
                  { id: 'M', label: '🔥 Mythique' },
                  { id: 'L', label: '⭐ Légendaire' },
                  { id: 'E', label: '💎 Épique' },
                  { id: 'R', label: '💠 Rare' }
                ].map((r) => {
                  const on = draft.rarities.includes(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      className={`btn btn--sm ${on ? 'btn--primary' : ''}`}
                      onClick={() => toggleRarity(r.id)}
                    >
                      {on && <Check size={11} />} {r.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11.5 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={draft.onlyNewCards}
                  onChange={(e) => setDraft({ ...draft, onlyNewCards: e.target.checked })}
                />
                <span>Nouvelles cartes uniquement</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={draft.largeImage}
                  onChange={(e) => setDraft({ ...draft, largeImage: e.target.checked })}
                />
                <span>Grande image (sinon petite vignette à droite)</span>
              </label>
            </div>
          </div>

          <div className="discord-col">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="field-lbl">Template du message personnalisable</label>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => setDraft({ ...draft, template: DEFAULT_TEMPLATE })}
                title="Remettre le modèle par défaut"
              >
                <RotateCcw size={11} /> Par défaut
              </button>
            </div>
            <textarea
              className="input discord-textarea"
              rows={3}
              value={draft.template}
              onChange={(e) => setDraft({ ...draft, template: e.target.value })}
            />
            <div className="var-chips">
              {VARS.map((v) => (
                <button key={v} type="button" className="var-chip" onClick={() => appendVar(v)} title={`Insérer ${v}`}>
                  {v}
                </button>
              ))}
            </div>

            <label className="field-lbl" style={{ marginTop: 4 }}>Aperçu Discord en direct</label>
            <div className="discord-preview">
              <div className="discord-msg-head">
                <span className="discord-avatar"><Sparkles size={12} /></span>
                <b>{draft.botUsername || 'KyaraPal ✨'}</b>
                <span className="discord-bot-tag">APP</span>
                <span className="discord-ts">Aujourd’hui à 02:15</span>
              </div>
              <div className="discord-msg-body">{previewText}</div>
              <div className="discord-embed">
                <div className="discord-embed__top">
                  <div className="discord-embed__main">
                    <div className="discord-embed__author">{draft.displayName.trim() || 'Etienne'} · Kyara.games</div>
                    <div className="discord-embed__title">🔥 DROP MYTHIQUE — Satoru Gojou</div>
                    <div className="discord-embed__desc">✨ Nouvelle carte débloquée dans la collection !</div>
                    <div className="discord-fields">
                      <div><span>Rareté</span><b>[M] Mythique</b></div>
                      <div><span>Valeur estimée</span><b>950 ◆</b></div>
                      <div><span>Pitié Mythique</span><b>241 / 250</b></div>
                      <div><span>Série</span><b>Jujutsu Kaisen</b></div>
                      <div><span>Booster</span><b>Pack Éveil</b></div>
                      <div><span>Compte</span><b>Compte 1</b></div>
                    </div>
                  </div>
                  {!draft.largeImage && (
                    <img className="discord-embed__thumb" src={SAMPLE_CARD_IMAGE} alt="Satoru Gojou" />
                  )}
                </div>
                {draft.largeImage && (
                  <img className="discord-embed__img-lg" src={SAMPLE_CARD_IMAGE} alt="Satoru Gojou" />
                )}
                <div className="discord-embed__foot">KyaraPal • Partage auto #drop</div>
              </div>
            </div>
          </div>
        </div>

        {testResult && (
          <div className={`discord-feedback ${testResult.ok ? 'is-ok' : 'is-err'}`}>
            {testResult.message}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" disabled={testing} onClick={() => void handleTest()}>
            <Send size={13} /> {testing ? 'Envoi…' : 'Envoyer un test'}
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>Annuler</button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
            >
              Enregistrer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
