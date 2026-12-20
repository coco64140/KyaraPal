import React, { useState } from 'react';
import { normalizeSettings } from '../../../../src/types/settings';
import { ActionButton, pilotThemes, THEME_ICONS } from '../AccountDetail';
import { SECTIONS, SettingsSectionBody } from '../AccountSettings';
import { extractAccountMetrics } from '../dashboard-metrics';
import { buildGoalReport, etaLabel, goalLabel } from '../goals-report';
import { GoalsPanel, Progress } from '../GoalsPanel';
import { Amount, chakra, clock, Dialog, earned, Menu, num, pct, plural, Switch } from '../ui';
import { useLiveCountdown } from '../useGameFeel';
import { AccountAvatar, AccountSelect, accountState, type NextApp } from './parts';

const Goal: React.FC<{ app: NextApp }> = ({ app }) => {
  const { selected: snap } = app;
  const { id, name } = snap.account;
  const [isOpen, setIsOpen] = useState(false);
  const report = buildGoalReport(snap);
  const missing = report?.series?.missingCount ?? 0;
  return (
    <section className="nx-panel nx-goal">
      <div className="grow">
        <h2>{report ? `Objectif : ${goalLabel(report.goal).replace(/^./, (c) => c.toLowerCase())}` : 'Aucun objectif'}</h2>
        {report ? (
          <>
            {report.ready && <Progress value={report.pct} label={goalLabel(report.goal)} />}
            <p className="sub">
              {!report.ready ? 'Calcul en cours, dès que le compte est relu.'
                : report.done ? 'Atteint. Les autres achats restent en pause tant que tu n\'as pas choisi la suite.'
                : `${missing > 0 ? `${plural(missing, 'carte manquante', 'cartes manquantes')}, ` : ''}${report.goal.kind === 'chakra' ? `${chakra(report.have)} sur ${chakra(report.cost)}` : `${report.goal.kind === 'card' ? 'prix maximum' : 'environ'} ${chakra(report.cost)}`}. ${etaLabel(report.days)}.`}
            </p>
          </>
        ) : <p className="sub">Obtenir une carte, finir une série, préparer la renaissance ou réunir du chakra : le pilote garde ton chakra pour ça.</p>}
      </div>
      <button type="button" className={`btn ${report ? '' : 'btn--primary'}`} onClick={() => setIsOpen(true)}>{report ? 'Voir le détail' : 'Choisir un objectif'}</button>
      {isOpen && (
        <Dialog title={`Objectif de ${name}`} size="xl" onClose={() => setIsOpen(false)}>
          <div className="modal__body scroll">
            <GoalsPanel
              accounts={[snap]} snap={snap} onSelect={app.select} onPatch={(patch) => app.patch(id, patch)} onRefresh={() => app.refresh(id)}
              onRun={(action) => app.run(id, action)} onLoadCatalog={app.loadCatalog}
              onInspectCard={(card) => { setIsOpen(false); app.inspect(card); }}
            />
          </div>
        </Dialog>
      )}
    </section>
  );
};

/** One account on one page: what it holds, what it aims at, and all the pilot may do with it. */
export const AccountScreen: React.FC<{ app: NextApp }> = ({ app }) => {
  const { selected: snap, section } = app;
  const { id, name } = snap.account;
  const s = normalizeSettings(snap.settings);
  const m = extractAccountMetrics(snap);
  const state = accountState(snap);
  const countdown = useLiveCountdown(m.nextFreeAt) || m.nextFreeLabel;
  const themes = pilotThemes(snap, countdown);
  const current = themes.find((t) => t.id === section)!;
  const neverConnected = snap.needsLogin && !m.synced;

  return (
    <>
      {app.data.accounts.length > 1 && (
        <div className="nx-tools is-phone"><AccountSelect accounts={app.data.accounts} value={id} label="Compte affiché" onChange={app.select} /></div>
      )}

      <section className="nx-panel">
        <div className="nx-who">
          <AccountAvatar snap={snap} isBig />
          <div className="grow">
            <h1 className="cut">{name}</h1>
            <span className={`sub ${state.tone}`}>{state.text}</span>
            {m.renaissanceCount > 0 && <span className="sub">, renaissance {m.renaissanceCount}</span>}
          </div>
          <button type="button" className={`btn ${snap.needsLogin ? 'btn--primary' : ''}`} onClick={() => app.connect(id)}>{snap.needsLogin ? 'Se connecter' : 'Ouvrir Kyara'}</button>
          {!snap.needsLogin && (
            <span className="nx-who__pilot">
              <span aria-hidden="true">Pilote</span>
              <Switch on={Boolean(s.masterEnabled)} label={`Pilote de ${name}`} onToggle={(next) => app.patch(id, { masterEnabled: next })} />
            </span>
          )}
          <Menu
            label={`Options de ${name}`}
            items={[
              { label: 'Actualiser', hint: m.updatedAt ? clock(m.updatedAt) : undefined, run: () => app.refresh(id) },
              { label: 'Renommer', run: () => app.rename({ id, name }) },
              { label: 'Supprimer', danger: true, run: () => app.remove({ id, name }) }
            ]}
          />
        </div>
        {!neverConnected && (
          <dl className="nx-stats">
            <div><dt>chakra</dt><dd><Amount value={m.chakra} /></dd></div>
            <div><dt>{m.bonusPacks > 0 ? `boosters, ${num(m.bonusPacks)} en bonus` : 'boosters'}</dt><dd className={m.freePacks >= m.freePacksMax ? 'warn' : undefined}>{m.freePacks} sur {m.freePacksMax}</dd></div>
            <div><dt>avant une mythique sûre</dt><dd className={m.isPityNear ? 'warn' : undefined}>{plural(m.pityRemaining, 'booster')}</dd></div>
          </dl>
        )}
      </section>

      {neverConnected ? (
        <section className="nx-panel nx-calm"><b>Ce compte n'est pas encore connecté</b>Connecte-le à Kyara pour voir son chakra et lancer le pilote.</section>
      ) : (
        <>
          {s.dryRun && (
            <div className="notice">
              <span className="grow">Simulation : rien n'est vendu ni acheté.</span>
              <button type="button" className="btn" onClick={() => app.patch(id, { dryRun: false })}>Passer en réel</button>
            </div>
          )}
          <Goal key={id} app={app} />

          <section>
            <div className="nx-title">
              <h2>Ce que le pilote peut faire</h2>
              {!snap.needsLogin && <ActionButton key={id} label="Lancer une fois" action="cycle" onRun={(action) => app.run(id, action)} />}
            </div>
            <div className="nx-panel nx-jobs">
              <div className="nx-jobs__list">
                {themes.map((t) => {
                  const Icon = THEME_ICONS[t.id];
                  return (
                    <div key={t.id} className={`nx-job ${t.id === section ? 'is-current' : ''}`}>
                      <button type="button" className="nx-cover" aria-label={`Régler : ${t.label}`} aria-current={t.id === section ? 'true' : undefined} onClick={() => app.setSection(t.id)} />
                      <Icon size={20} aria-hidden="true" className={t.isRunning ? 'ok' : 'mut'} />
                      <span className="grow">
                        <b className="cut">{t.id === 'games' ? 'Jeux' : t.label}</b>
                        <span className={`sub cut ${t.warn && t.on ? 'warn' : ''}`}>{t.key && !t.on ? 'Éteint' : t.now}</span>
                      </span>
                      {t.key && <Switch on={Boolean(t.on)} label={`${t.label} automatique`} onToggle={(next) => app.patch(id, { [t.key!]: next })} />}
                    </div>
                  );
                })}
              </div>
              <div className="nx-jobs__detail" key={`${id}-${section}`}>
                <h2>{current.label}</h2>
                <p className="config__intro">{SECTIONS.find(([sid]) => sid === section)![2]}</p>
                <SettingsSectionBody
                  snap={snap} section={section} onPatch={(patch) => app.patch(id, patch)} onRun={(action) => app.run(id, action)}
                  onOpenGoals={() => document.querySelector<HTMLElement>('.nx-goal .btn')?.click()}
                />
              </div>
            </div>
          </section>

          {m.synced && (
            <section>
              <div className="nx-title"><h2>En détail</h2></div>
              <dl className="nx-panel nx-facts">
                <div><dt>Album</dt><dd>{pct(m.completionPct)}</dd><dd className="sub">{num(m.uniqueOwned)} cartes sur {num(m.catalogSize)}</dd></div>
                <div><dt>Chakra gagné</dt><dd>{earned(m.chakraGenerated, snap.spent?.total ?? 0)}</dd></div>
                <div><dt>Tickets de jeu</dt><dd>{num(m.ticketsBalance)}</dd><dd className="sub">{num(m.ticketsToday)} sur {num(m.ticketsDayCap)} aujourd'hui</dd></div>
                <div><dt>Missions à récupérer</dt><dd className={m.claimableMissions > 0 ? 'ok' : undefined}>{num(m.claimableMissions)}</dd></div>
              </dl>
            </section>
          )}
        </>
      )}
    </>
  );
};
