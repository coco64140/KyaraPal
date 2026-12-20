import React from 'react';
import { ArrowLeftRight, History, House, LibraryBig, Search, Settings, Users, type LucideIcon } from 'lucide-react';
import { UpdateTopbarPill } from '../UpdateOverlay';
import { Brand } from '../ui';
import { AccountAvatar, accountState, type NextApp, type NextPage } from './parts';

export const PAGES: Array<[NextPage, string, LucideIcon]> = [
  ['home', 'Accueil', House], ['collection', 'Collection', LibraryBig], ['market', 'Marché', ArrowLeftRight], ['journal', 'Journal', History]
];

/** Always in view: the screens, then every account. On a phone, a bar under the thumb. */
export const Sidebar: React.FC<{ app: NextApp; page: NextPage; todoCount: number }> = ({ app, page, todoCount }) => {
  const { data, selected } = app;
  const item = (id: NextPage, label: string, Icon: LucideIcon, className = '') => (
    <button key={id} type="button" className={`nx-nav ${className}`} aria-current={page === id ? 'page' : undefined} onClick={() => app.goTo(id)}>
      <Icon size={20} aria-hidden="true" />
      {label}
      {id === 'home' && todoCount > 0 && <span className="nx-count" aria-label={`${todoCount} à faire`}>{todoCount}</span>}
    </button>
  );
  const [home, ...others] = PAGES;
  return (
    <>
      <header className="nx-top">
        <span className="nx-logo"><Brand size={24} /> KyaraPal</span>
        {data.updater.status !== 'idle' && <UpdateTopbarPill updater={data.updater} onClick={app.openUpdates} />}
        <button type="button" className="icon" aria-label="Rechercher" onClick={app.openSearch}><Search size={20} aria-hidden="true" /></button>
        <button type="button" className="icon" aria-label="Réglages" aria-current={page === 'settings' ? 'page' : undefined} onClick={() => app.goTo('settings')}><Settings size={20} aria-hidden="true" /></button>
      </header>
      <nav className="nx-side scroll" aria-label="KyaraPal">
        <span className="nx-logo"><Brand size={28} /> KyaraPal</span>
        {item(...home)}
        {item('account', 'Comptes', Users, 'is-phone')}
        {others.map((p) => item(...p))}
        <h2>Mes comptes</h2>
        {data.accounts.map((snap) => (
          <button
            key={snap.account.id} type="button" className="nx-nav is-desk" title={accountState(snap).text}
            aria-current={page === 'account' && selected.account.id === snap.account.id ? 'page' : undefined}
            onClick={() => app.openAccount(snap.account.id)}
          >
            <AccountAvatar snap={snap} />
            <span className="cut">{snap.account.name}</span>
          </button>
        ))}
        <span className="nx-side__gap" />
        {data.updater.status !== 'idle' && <span className="nx-side__update"><UpdateTopbarPill updater={data.updater} onClick={app.openUpdates} /></span>}
        <button type="button" className="nx-nav is-desk" onClick={app.openSearch}>
          <Search size={20} aria-hidden="true" /> Rechercher <span className="nx-nav__hint">{/mac/i.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'}</span>
        </button>
        {item('settings', 'Réglages', Settings, 'is-desk')}
      </nav>
    </>
  );
};
