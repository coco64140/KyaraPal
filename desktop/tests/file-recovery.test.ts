import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AccountStore } from '../src/main/accounts';

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kyarapal-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it('takes the copy back when a file is damaged, and sets the damaged one aside', () => {
  const store = new AccountStore(dir);
  const account = store.createAccount('Principal');
  store.storageSet(account.id, 'local', { kmPinnedCards: [5] });
  store.backupFiles();
  const storage = path.join(dir, 'accounts', account.id, 'storage.json');
  fs.writeFileSync(path.join(dir, 'accounts.json'), '');
  fs.writeFileSync(storage, '{"kmPinned');

  const again = new AccountStore(dir);
  expect(again.getAccounts().map((a) => a.name)).toContain('Principal');
  expect(again.storageGet(account.id, 'local', 'kmPinnedCards')).toEqual({ kmPinnedCards: [5] });
  expect(again.recoveredFiles).toHaveLength(2);
  expect(fs.readFileSync(`${storage}.abime`, 'utf8')).toBe('{"kmPinned');
  expect(new AccountStore(dir).recoveredFiles).toEqual([]);
});
