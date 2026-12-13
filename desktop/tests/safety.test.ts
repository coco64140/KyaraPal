import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { AccountStore } from '../src/main/accounts';
import { parseExtensionMigrationJson } from '../src/main/migration';
import { encodeMobileTransferPayload } from '../src/main/mobile-transfer';
import { SAFETY_DEFAULTS, SAFETY_KEYS } from '../src/shared/safety';
import zlib from 'node:zlib';

const dirs: string[] = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true }); });

const open = (dir?: string) => {
  const base = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'km-safety-'));
  if (!dir) dirs.push(base);
  const store = new AccountStore(base);
  const settings = (id: string) => store.storageGet(id, 'local', 'settings').settings!;
  return { base, store, settings };
};

it('protects new accounts, and older ones once, without touching rules already chosen', () => {
  const first = open();
  const a = first.store.getAccounts()[0].id;
  const b = first.store.createAccount('B').id;
  const c = first.store.createAccount('C').id;
  expect(first.settings(b)).toEqual({ masterEnabled: false, ...SAFETY_DEFAULTS });

  // Accounts as an older version left them.
  for (const id of [a, b]) first.store.storageRemove(id, 'local', 'kmSafetyDefaults');
  first.store.storageSet(a, 'local', { settings: { masterEnabled: true, askBeforeSellRarities: [], dailyBuyBudget: 0 } });
  first.store.storageSet(b, 'local', { settings: { masterEnabled: true, dailyBuyBudget: 40 } });
  // The player turned every protection off after they were set.
  first.store.storageSet(c, 'local', { settings: { masterEnabled: true, askBeforeSellRarities: [] } });
  first.store.flushPendingWrites();

  const second = open(first.base);
  expect(second.settings(a)).toEqual({ masterEnabled: true, ...SAFETY_DEFAULTS });
  expect(second.settings(b)).toEqual({ masterEnabled: true, dailyBuyBudget: 40 });
  expect(second.settings(c)).toEqual({ masterEnabled: true, askBeforeSellRarities: [] });
});

it('keeps the requests off the phone, which cannot answer them, and the protections through an extension import', () => {
  const { store } = open();
  const { code } = encodeMobileTransferPayload(store);
  const sent = JSON.parse(zlib.inflateRawSync(Buffer.from(code.slice(code.indexOf(':') + 1), 'base64url')).toString('utf8'));
  expect(sent.a[0].s).toEqual({ dailyBuyBudget: SAFETY_DEFAULTS.dailyBuyBudget });

  const parsed = parseExtensionMigrationJson(JSON.stringify({ autoSellEnabled: true, askBeforeSellRarities: [], dailyBuyBudget: 0 }));
  expect(parsed.ok && SAFETY_KEYS.some((key) => key in parsed.settings)).toBe(false);
});
