import React, { useMemo, useState } from 'react';
import type { DiscordConfig } from '../shared/types';
import { Dialog, Seg, Switch } from './ui';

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

  const set = (patch: Partial<DiscordConfig>) => setDraft((prev) => ({ ...prev, ...patch }));

  return (
    <Dialog title="Partage sur Discord" size="xl" onClose={onClose}>
      <div className="modal__body two scroll">
        <div className="stack stack--fill">
          <div className="trade__field">
            <span>Publier les cartes dès qu'elles sont tirées</span>
            <Switch on={draft.enabled} label="Publier sur Discord" onToggle={(enabled) => set({ enabled })} />
          </div>
          <Seg
            label="Destination"
            value={draft.mode}
            options={[['webhook', 'Mon salon'], ['relay', 'Salon communautaire']]}
            onChange={(mode) => set({ mode })}
          />
          {draft.mode === 'webhook' ? (
            <label className="field">
              <span>Adresse du webhook</span>
              <input className="input" placeholder="https://discord.com/api/webhooks/..." value={draft.webhookUrl} onChange={(e) => set({ webhookUrl: e.target.value })} />
            </label>
          ) : (
            <>
              <label className="field">
                <span>Adresse du relais</span>
                <input className="input" placeholder="https://votre-relais.workers.dev/drop" value={draft.relayUrl} onChange={(e) => set({ relayUrl: e.target.value })} />
              </label>
              <label className="field">
                <span>Clé de membre (facultatif)</span>
                <input className="input" placeholder="Vide si l'accès est ouvert" value={draft.relayMemberKey} onChange={(e) => set({ relayMemberKey: e.target.value })} />
              </label>
            </>
          )}
          <label className="field">
            <span>Pseudo affiché</span>
            <input className="input" placeholder="Ton pseudo Kyara par défaut" value={draft.displayName} onChange={(e) => set({ displayName: e.target.value })} />
          </label>
          <label className="field">
            <span>Identifiant Discord à mentionner (facultatif)</span>
            <input className="input" placeholder="123456789012345678" value={draft.mentionUserId} onChange={(e) => set({ mentionUserId: e.target.value.replace(/\D/g, '') })} />
          </label>
          <div className="field">
            <span>Raretés publiées</span>
            <div className="seg" role="group" aria-label="Raretés publiées">
              {[['M', 'Mythique'], ['L', 'Légendaire'], ['E', 'Épique'], ['R', 'Rare']].map(([id, label]) => (
                <button key={id} type="button" aria-pressed={draft.rarities.includes(id)} onClick={() => toggleRarity(id)}>{label}</button>
              ))}
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={draft.onlyNewCards} onChange={(e) => set({ onlyNewCards: e.target.checked })} />
            <span>Seulement les cartes que je n'avais pas</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={draft.largeImage} onChange={(e) => set({ largeImage: e.target.checked })} />
            <span>Grande image</span>
          </label>
        </div>

        <div className="stack stack--fill">
          <label className="field">
            <span>Message</span>
            <textarea className="input" rows={3} value={draft.template} onChange={(e) => set({ template: e.target.value })} />
          </label>
          <div className="vars">
            {VARS.map((v) => <button key={v} type="button" onClick={() => appendVar(v)} title={`Insérer ${v}`}>{v}</button>)}
          </div>
          <button type="button" className="link" onClick={() => set({ template: DEFAULT_TEMPLATE })}>Remettre le message par défaut</button>

          <div className="discord">
            <span className="discord__bot">{draft.botUsername || 'KyaraPal'}</span>
            <span>{previewText}</span>
            <div className={`discord__embed ${draft.largeImage ? 'is-large' : ''}`}>
              <div className="grow">
                <div><b>Satoru Gojo</b></div>
                <div>Mythique, 950 ◆</div>
                <div>Jujutsu Kaisen, Pack Éveil</div>
                <div>Pitié 241 sur 250</div>
              </div>
              <img src={SAMPLE_CARD_IMAGE} alt="" />
            </div>
          </div>
        </div>
      </div>

      {testResult && <p role="status" className={testResult.ok ? 'ok' : 'err'}>{testResult.message}</p>}

      <div className="modal__foot">
        <button type="button" className="btn is-left" disabled={testing} onClick={() => void handleTest()}>
          {testing ? 'Envoi…' : 'Envoyer un test'}
        </button>
        <button type="button" className="btn" onClick={onClose}>Annuler</button>
        <button type="button" className="btn btn--primary" onClick={() => { onSave(draft); onClose(); }}>Enregistrer</button>
      </div>
    </Dialog>
  );
};
