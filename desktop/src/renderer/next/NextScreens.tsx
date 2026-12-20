import React, { useEffect, useRef } from 'react';
import { AccountScreen } from './AccountScreen';
import { CollectionScreen } from './CollectionScreen';
import { HomeScreen } from './HomeStyles';
import { JournalScreen } from './JournalScreen';
import { MarketScreen } from './MarketScreen';
import type { NextApp, NextPage } from './parts';
import { SettingsScreen } from './SettingsScreen';

const SCREENS: Record<NextPage, React.FC<{ app: NextApp }>> = {
  home: HomeScreen, account: AccountScreen, collection: CollectionScreen, market: MarketScreen, journal: JournalScreen, settings: SettingsScreen
};

/** The current screen of the new interface. Changing screen or account starts again from the top. */
export const NextScreens: React.FC<{ app: NextApp; page: NextPage }> = ({ app, page }) => {
  const Screen = SCREENS[page];
  const ref = useRef<HTMLDivElement>(null);
  const place = page === 'account' ? `account-${app.selected.account.id}` : page;
  useEffect(() => { ref.current?.scrollTo(0, 0); }, [place]);
  return (
    <div ref={ref} className="nx-scroll scroll">
      <div className="nx-body"><Screen app={app} /></div>
    </div>
  );
};
