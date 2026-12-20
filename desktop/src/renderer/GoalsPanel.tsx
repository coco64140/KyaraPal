import React, { useEffect, useMemo, useState } from 'react';
import type { Rarity } from '../../../src/types/kyara';
import { isSavingGoal, normalizeSettings, type Goal, type KyaraSettings } from '../../../src/types/settings';
import type { AccountSnapshot, CatalogCard, CatalogPayload } from '../shared/types';
import type { AccountAction } from './account-actions';
import { ActionButton } from './AccountDetail';
import type { InspectableCard } from './CardSheet';
import { NumberField, Rarities } from './AccountSettings';
import { findCards } from './card-report';
import { buildGoalReport, etaLabel, goalLabel, type GoalReport } from './goals-report';
import { CardTile, chakra, num, pct, plural, RARITY_NAMES } from './ui';

interface GoalsPanelProps {
  accounts: AccountSnapshot[];
  snap: AccountSnapshot;
  onSelect: (id: string) => void;
  onPatch: (patch: Partial<KyaraSettings>) => void;
  onRefresh: () => void;
  onRun: (action: AccountAction) => Promise<string>;
  onLoadCatalog: () => Promise<CatalogPayload>;
  onInspectCard: (card: InspectableCard) => void;
}

export const Progress: React.FC<{ value: number; label: string }> = ({ value, label }) => (
  <span className="prog prog--big" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
    <i className={value >= 100 ? 'is-done' : 'is-goal'} style={{ width: `${Math.min(100, value)}%` }} />
  </span>
);

const Choice: React.FC<{ title: string; detail: string; onChoose: () => void }> = ({ title, detail, onChoose }) => (
  <div className="opt">
    <div className="opt__text">{title}<p className="sub">{detail}</p></div>
    <button type="button" className="btn" aria-label={`Choisir : ${title}`} onClick={onChoose}>Choisir</button>
  </div>
);

const MAX_MATCHES = 5;

/** The price first, since each card found is a button that starts the goal. */
const CardChoice: React.FC<{ snap: AccountSnapshot; catalog: CatalogCard[]; onChoose: (goal: Goal) => void }> = ({ snap, catalog, onChoose }) => {
  const [query, setQuery] = useState('');
  const [budget, setBudget] = useState(1_000);
  const found = useMemo(() => {
    const owned = new Set((snap.ownedIds || []).map(Number));
    return query.trim().length < 2 ? [] : findCards(catalog, [], query).filter((c) => !owned.has(Number(c.id)));
  }, [catalog, query, snap.ownedIds]);
  return (
    <section className="goal__group">
      <h2>Obtenir une carte</h2>
      <p className="sub">Le pilote l'achète dès qu'elle est en vente à ton prix. Tes boosters gratuits sont ouverts là où elle peut sortir.</p>
      <div className="opt">
        <div className="opt__text">Prix maximum</div>
        <NumberField label="Prix maximum" value={budget} min={1} max={9_999_999} unit="◆" onSave={setBudget} />
      </div>
      <input className="input" type="search" aria-label="Nom de la carte" placeholder="Nom de la carte" value={query} onChange={(e) => setQuery(e.target.value)} />
      {found.slice(0, MAX_MATCHES).map((c) => (
        <Choice
          key={c.id} title={c.name} detail={`${RARITY_NAMES.find(([id]) => id === c.rarity)?.[1] ?? c.rarity}, ${c.series}`}
          onChoose={() => onChoose({ kind: 'card', characterId: Number(c.id), name: c.name, budget })}
        />
      ))}
      {found.length > MAX_MATCHES && <p className="sub">{num(found.length - MAX_MATCHES)} autres cartes : ajoute un mot pour préciser.</p>}
      {query.trim().length >= 2 && !found.length && <p className="sub" role="status">Aucune carte manquante ne porte ce nom.</p>}
    </section>
  );
};

const ChooseGoal: React.FC<{ snap: AccountSnapshot; catalog: CatalogCard[]; onChoose: (goal: Goal) => void }> = ({ snap, catalog, onChoose }) => {
  const [amount, setAmount] = useState(10_000);
  const d = snap.dashboard;
  const owned = useMemo(() => new Set(snap.ownedIds), [snap.ownedIds]);
  const unfinished = useMemo(() => {
    const groups = new Map<string, { total: number; missing: number }>();
    for (const card of catalog) {
      const name = String(card.series || '').trim();
      if (!name) continue;
      const g = groups.get(name) || { total: 0, missing: 0 };
      groups.set(name, { total: g.total + 1, missing: g.missing + (owned.has(Number(card.id)) ? 0 : 1) });
    }
    return [...groups].filter(([, g]) => g.total >= 3 && g.missing > 0).sort(([a], [b]) => a.localeCompare(b, 'fr'));
  }, [catalog, owned]);
  const reserve = normalizeSettings(snap.settings).autoMarketReserveChakra;

  return (
    <>
      <h1>Choisis un objectif</h1>
      <p className="config__intro">
        Le pilote garde ton chakra pour lui et met en pause les autres achats automatiques. Il ne descend jamais sous ta réserve de {chakra(reserve)}.
      </p>

      <CardChoice snap={snap} catalog={catalog} onChoose={onChoose} />

      <section className="goal__group">
        <h2>Finir une série</h2>
        <p className="sub">Le pilote achète les cartes manquantes, à 10 % au plus au-dessus de leur prix habituel.</p>
        {(d?.seriesProgress || []).slice(0, 5).map((s) => (
          <Choice
            key={s.series}
            title={String(s.series)}
            detail={`${plural(Number(s.missingCount), 'carte manquante', 'cartes manquantes')} sur ${num(Number(s.total))}, environ ${chakra(Number(s.estimatedCostToComplete))}`}
            onChoose={() => onChoose({ kind: 'series', series: String(s.series) })}
          />
        ))}
        {unfinished.length > 0 && (
          <div className="opt">
            <div className="opt__text">Une autre série</div>
            <select
              className="select" aria-label="Une autre série" value=""
              onChange={(e) => onChoose({ kind: 'series', series: e.target.value })}
            >
              <option value="" disabled>Choisir dans la liste</option>
              {unfinished.map(([name, g]) => <option key={name} value={name}>{name} ({plural(g.missing, 'manquante')})</option>)}
            </select>
          </div>
        )}
      </section>

      <section className="goal__group">
        <h2>Renaissance</h2>
        <Choice
          title="Préparer la renaissance"
          detail={d?.renaissance?.byRarity
            ? `${pct(Number(d.renaissance.overallPct ?? 0))} atteint, environ ${chakra(Number(d.renaissance.estimatedRemainingCost ?? 0))}`
            : 'Le pilote achète et ouvre ce qui manque à ta prochaine renaissance.'}
          onChoose={() => onChoose({ kind: 'renaissance' })}
        />
      </section>

      <section className="goal__group">
        <h2>Réunir du chakra</h2>
        <div className="opt">
          <div className="opt__text">Somme à atteindre<p className="sub">Plus aucun achat, sauf les reventes si tu les as activées : elles rapportent.</p></div>
          <NumberField label="Somme à atteindre" value={amount} min={1} max={9_999_999} unit="◆" onSave={setAmount} />
          <button type="button" className="btn" aria-label="Choisir : réunir du chakra" onClick={() => onChoose({ kind: 'chakra', amount })}>Choisir</button>
        </div>
      </section>
    </>
  );
};

const SeriesGoal: React.FC<{
  report: GoalReport;
  images: Map<number, string | undefined>;
  onInspectCard: (card: InspectableCard) => void;
}> = ({ report: { series }, images, onInspectCard }) => {
  if (!series) return null;
  return (
    <>
      <p className="goal__count">{num(series.owned)} cartes sur {num(series.total)}</p>
      {series.missingCount > 0 && (
        <>
          <h2 className="goal__sub">Il te manque {plural(series.missingCount, 'carte')}</h2>
          <div className="cards">
            {series.missingCards.map((c) => (
              <CardTile
                key={c.characterId} name={c.name} rarity={c.rarity} image={images.get(c.characterId)} sub={`environ ${chakra(Math.round(c.estimatedPrice))}`} missing
                onClick={() => onInspectCard({ characterId: c.characterId, name: c.name, rarity: c.rarity, image: images.get(c.characterId), series: series.series })}
              />
            ))}
          </div>
          {series.missingCount > series.missingCards.length && <p className="sub goal__sub">Et {num(series.missingCount - series.missingCards.length)} autres, plus chères.</p>}
        </>
      )}
    </>
  );
};

const RenaissanceGoal: React.FC<{
  report: GoalReport;
  settings: KyaraSettings;
  onPatch: (patch: Partial<KyaraSettings>) => void;
  onRun: (action: AccountAction) => Promise<string>;
}> = ({ report: { renaissance: ren }, settings, onPatch, onRun }) => {
  if (!ren) return null;
  return (
    <>
      <table className="deals goal__table">
        <thead><tr><th scope="col">Rareté</th><th scope="col">Possédées</th><th scope="col">Objectif</th><th scope="col">Manquantes</th><th scope="col">Coût estimé</th></tr></thead>
        <tbody>
          {RARITY_NAMES.map(([id, name]: [Rarity, string]) => {
            const r = ren.byRarity[id];
            return (
              <tr key={id}>
                <th scope="row"><span className="rarity" data-rarity={id}>{name}</span></th>
                <td>{num(r.owned)}</td>
                <td>
                  <NumberField
                    label={`Objectif, ${name}`} value={settings.renaissanceTargets?.[id] ?? r.target} min={1} max={99_999}
                    onSave={(n) => onPatch({ renaissanceTargets: { ...settings.renaissanceTargets, [id]: n } })}
                  />
                </td>
                <td>{r.remainingForTarget > 0 ? num(r.remainingForTarget) : <span className="ok">Complet</span>}</td>
                <td>{chakra(r.estimatedCostChakra)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="opt goal__sub">
        <div className="opt__text">Raretés que le pilote achète<p className="sub">Le coût et la date ne comptent que celles-ci.</p></div>
        <Rarities
          label="Raretés que le pilote achète" allowed="CUREML" value={settings.renaissanceTargetRarities || []}
          onChange={(next) => next.length > 0 && onPatch({ renaissanceTargetRarities: next })}
        />
      </div>
      <div className="opt">
        <div className="opt__text">Boosters ouverts</div>
        <span>{num(ren.boostersOpened ?? 0)} sur {num(ren.boostersTarget ?? 0)}</span>
      </div>
      {(ren.blockingListingsCount ?? 0) > 0 && (
        <div className="opt">
          <div className="opt__text">
            {plural(ren.blockingListingsCount!, 'annonce')} à retirer avant la renaissance
            <p className="sub">Attends d'être prêt : tant que la vente automatique est allumée, le pilote en remettra.</p>
          </div>
          <ActionButton label="Tout retirer" action="unblock" onRun={onRun} />
        </div>
      )}
    </>
  );
};

/** One goal per account: what is missing, what it costs, and when the chakra should be there. */
export const GoalsPanel: React.FC<GoalsPanelProps> = ({ accounts, snap, onSelect, onPatch, onRefresh, onRun, onLoadCatalog, onInspectCard }) => {
  const [catalog, setCatalog] = useState<CatalogCard[]>([]);
  const syncedAt = snap.dashboard?.authenticated ? snap.account.id : '';
  useEffect(() => {
    let stale = false;
    void onLoadCatalog().then((payload) => { if (!stale) setCatalog(payload?.items || []); });
    return () => { stale = true; };
    // The loader is a new function at each render; the catalog only depends on the account being synced.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [syncedAt]);
  const images = useMemo(() => new Map(catalog.map((c) => [Number(c.id), c.image])), [catalog]);
  const settings = normalizeSettings(snap.settings);
  const report = buildGoalReport(snap);
  // The figures come from the account's next reading, so ask for it at once.
  const save = (patch: Partial<KyaraSettings>) => {
    onPatch(patch);
    onRefresh();
  };

  const waiting = snap.needsLogin ? 'Connecte ce compte pour que le pilote puisse avancer.'
    : !settings.masterEnabled ? 'Le pilote est en pause : il n\'achète rien pour cet objectif.'
    : settings.dryRun ? 'Simulation active : rien n\'est acheté pour de vrai.'
    : null;

  return (
    <div className={`view ${report ? 'view--side' : ''}`}>
      <div className="pane scroll">
        <div className="goal">
          {accounts.length >= 2 && (
            <select className="select goal__who" aria-label="Compte" value={snap.account.id} onChange={(e) => onSelect(e.target.value)}>
              {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
            </select>
          )}
          {!report ? (
            <ChooseGoal key={snap.account.id} snap={snap} catalog={catalog} onChoose={(goal) => save({ goal })} />
          ) : (
            <>
              <div className="goal__head">
                <h1 className="grow">{goalLabel(report.goal)}</h1>
                <button type="button" className="btn" onClick={() => save({ goal: null })}>{report.done ? 'Choisir la suite' : "Arrêter l'objectif"}</button>
              </div>
              {!report.ready ? <p className="sub" role="status">Calcul en cours, dès que le compte est relu…</p> : (
                <>
                  <Progress value={report.pct} label={goalLabel(report.goal)} />
                  {isSavingGoal(report.goal) && <p className="goal__count">{chakra(report.have)} sur {chakra(report.cost)}</p>}
                  <SeriesGoal report={report} images={images} onInspectCard={onInspectCard} />
                  <RenaissanceGoal report={report} settings={settings} onPatch={save} onRun={onRun} />
                </>
              )}
            </>
          )}
        </div>
      </div>

      {report && (
        <aside className="detail scroll" aria-label="Avancement">
          {waiting && !report.done && <div className="notice"><span>{waiting}</span></div>}
          {report.ready && (
            <>
              <section>
                <h2>{report.done ? 'Objectif' : 'Chakra réuni'}</h2>
                <p className={`goal__eta ${report.done || report.days === 0 ? 'ok' : ''}`}>{report.done ? 'Atteint' : etaLabel(report.days)}</p>
                <p className="sub">
                  {report.done ? 'Les autres achats automatiques restent en pause tant que tu n\'as pas choisi la suite.'
                    : report.days === null ? 'Aucun gain ces dernières 24 heures, impossible d\'estimer.'
                    : report.days === 0 ? 'Il reste à trouver la carte ou les cartes en vente au bon prix.'
                    : 'Au rythme des dernières 24 heures.'}
                </p>
              </section>
              {!report.done && (
                <dl className="facts">
                  <dt>{report.goal.kind === 'chakra' ? 'Somme à atteindre' : report.goal.kind === 'card' ? 'Prix maximum' : 'Coût si tu achètes tout'}</dt><dd>{chakra(report.cost)}</dd>
                  <dt>{report.goal.kind === 'chakra' ? 'Tu as' : 'Disponible, hors réserve'}</dt><dd>{chakra(report.have)}</dd>
                  <dt>Il manque</dt><dd>{chakra(report.short)}</dd>
                  <dt>Gain sur 24 heures</dt><dd className={report.perDay > 0 ? 'ok' : undefined}>{chakra(report.perDay)}</dd>
                </dl>
              )}
              <section>
                <h2>Ce que fait le pilote</h2>
                <p>
                  {report.goal.kind === 'series' ? 'Il achète les cartes manquantes à 10 % au plus au-dessus de leur prix habituel. Celles à plus de 5 000 ◆ ou sans prix connu te sont laissées.'
                    : report.goal.kind === 'renaissance' ? 'Il achète et ouvre en priorité ce qui manque aux raretés cochées.'
                    : report.goal.kind === 'card' ? `Il achète ${report.goal.name} dès qu'elle est en vente à ${chakra(report.goal.budget)} ou moins, et ouvre les boosters gratuits qui peuvent la donner.`
                    : settings.autoMarketEnabled || settings.tradingEnabled ? 'Il ne dépense plus rien, sauf pour le trading.'
                    : 'Il ne dépense plus rien.'}
                  {report.goal.kind !== 'chakra' && ' Les autres achats automatiques sont en pause.'}
                </p>
              </section>
            </>
          )}
        </aside>
      )}
    </div>
  );
};
