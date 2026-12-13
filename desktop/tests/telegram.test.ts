import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Approval } from '../../src/lib/approvals';
import type { AccountSnapshot } from '../src/shared/types';
import { TelegramRemote } from '../src/main/telegram';

const TOKEN = '123456:unit-fake-token-not-a-real-one';
const OWNER = 42;
let dir: string;
let remote: TelegramRemote;
let approvals: Approval[];
let calls: Array<{ method: string; body: Record<string, any> }>; // oxlint-disable-line no-explicit-any
let updates: Array<Record<string, unknown> & { update_id: number }>;
let fail: (method: string) => { error_code: number; description: string } | null;
const decide = vi.fn<(row: Approval, decision: string) => Promise<string | null>>();
const pauseAll = vi.fn();
const resumeAll = vi.fn();

const ask = (patch: Partial<Approval> = {}): Approval =>
  ({ kind: 'sell', characterId: 5, name: 'Epsilon', rarity: 'E', qty: 1, amount: 480, at: Date.now(), status: 'pending', ...patch });
const make = () => new TelegramRemote({
  file: path.join(dir, 'telegram.json'),
  encrypt: (t) => Buffer.from(t).toString('base64'),
  decrypt: (t) => Buffer.from(t, 'base64').toString(),
  fetchImpl: async (url, init) => {
    const method = url.split('/').pop()!;
    const body = JSON.parse(String(init.body));
    const error = fail(method);
    if (error) return Response.json({ ok: false, ...error });
    if (method === 'getUpdates') {
      await new Promise((r) => setTimeout(r, 5));
      return Response.json({ ok: true, result: updates.filter((u) => u.update_id >= body.offset) });
    }
    calls.push({ method, body });
    return Response.json({ ok: true, result: method === 'getMe' ? { username: 'unit_bot' } : { message_id: calls.length } });
  },
  getAccounts: () => [{ account: { id: 'a', name: 'Principal', mode: 'silent' }, settings: { masterEnabled: true }, approvals } as unknown as AccountSnapshot],
  decide, pauseAll, resumeAll, onStatus: () => {}, sendGapMs: 0
});
const push = (update: Record<string, unknown>) => { updates.push({ update_id: updates.length + 1, ...update }); };
const say = (text: string, id = OWNER, ageSec = 0) => push({ message: { date: Date.now() / 1_000 - ageSec, text, chat: { id, type: 'private' } } });
const press = (data: string, id = OWNER) => push({ callback_query: { id: 'q', from: { id }, data } });
const texts = (method: string) => calls.filter((c) => c.method === method).map((c) => String(c.body.text));
const button = (label: string): string => calls.filter((c) => c.body.reply_markup?.inline_keyboard?.length).at(-1)!
  .body.reply_markup.inline_keyboard[0].find((b: { text: string }) => b.text === label).callback_data;
const pair = async () => {
  expect((await remote.connect(TOKEN)).ok).toBe(true);
  say(`/start ${remote.getStatus().link!.split('start=')[1]}`);
  await vi.waitFor(() => expect(remote.getStatus().state).toBe('linked'));
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-telegram-'));
  approvals = [];
  calls = [];
  updates = [];
  fail = () => null;
  vi.clearAllMocks();
  decide.mockResolvedValue(null);
  remote = make();
});
afterEach(() => {
  remote.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('only obeys the player who opened the pairing link', async () => {
  expect((await remote.connect('bonjour')).ok).toBe(false);
  await remote.connect(TOKEN);
  say('/start', 666);
  say('/start devine', 666);
  say('/pause', 666);
  await vi.waitFor(() => expect(updates).toHaveLength(3));
  await new Promise((r) => setTimeout(r, 30));
  expect(remote.getStatus().state).toBe('pairing');

  say(`/start ${remote.getStatus().link!.split('start=')[1]}`);
  await vi.waitFor(() => expect(remote.getStatus().state).toBe('linked'));
  approvals = [ask()];
  await remote.sync();
  press(button('Accepter'), 666);
  say('/pause', 666);
  say('/pause');
  await vi.waitFor(() => expect(pauseAll).toHaveBeenCalled());
  expect(pauseAll).toHaveBeenCalledTimes(1);
  expect(decide).not.toHaveBeenCalled();
  expect(fs.readFileSync(path.join(dir, 'telegram.json'), 'utf8')).not.toContain(TOKEN);
});

it('asks once per request, even after a restart, and takes the answer', async () => {
  await pair();
  approvals = [ask()];
  await vi.waitFor(() => expect(texts('sendMessage').filter((t) => t.includes('Epsilon'))).toHaveLength(1));
  remote.dispose();
  updates = [];
  remote = make();
  await remote.start();
  await remote.sync();
  expect(texts('sendMessage').filter((t) => t.includes('Epsilon'))).toHaveLength(1);

  press(button('Accepter'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Accepté.'));
  expect(decide).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ characterId: 5, amount: 480, accountId: 'a' }), 'accept');
});

it('never accepts an amount the player did not see', async () => {
  await pair();
  approvals = [ask({ kind: 'buy', amount: 150 })];
  await remote.sync();
  await vi.waitFor(() => expect(texts('sendMessage').some((t) => t.startsWith('Acheter'))).toBe(true));
  const seen = button('Accepter');
  approvals = [ask({ kind: 'buy', amount: 900 })];
  press(seen);
  await vi.waitFor(() => expect(texts('editMessageText').some((t) => t.includes('Pas fait'))).toBe(true));
  expect(decide).not.toHaveBeenCalled();
});

it('shows why an answer failed and lets the player try again', async () => {
  await pair();
  approvals = [ask({ kind: 'buy' })];
  await remote.sync();
  await vi.waitFor(() => expect(texts('sendMessage').some((t) => t.startsWith('Acheter'))).toBe(true));
  decide.mockResolvedValueOnce('Pas assez de chakra.');
  press(button('Accepter'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Pas fait : Pas assez de chakra.'));
  await remote.sync();
  expect(texts('editMessageText').at(-1)).toContain('Pas assez de chakra.');
  press(button('Accepter'));
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('carte achetée'));
});

it('closes the message of a request answered on the PC', async () => {
  await pair();
  approvals = [ask()];
  await vi.waitFor(() => expect(texts('sendMessage').some((t) => t.includes('Epsilon'))).toBe(true));
  approvals = [ask({ status: 'refused' })];
  await vi.waitFor(() => expect(texts('editMessageText').at(-1)).toContain('Refusé sur le PC.'));
  expect(calls.at(-1)!.body.reply_markup).toEqual({ inline_keyboard: [] });
});

it('ignores a start order that waited while the PC was off', async () => {
  await pair();
  say('/lancer', OWNER, 3_600);
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('injoignable'));
  expect(resumeAll).not.toHaveBeenCalled();
  say('/lancer');
  await vi.waitFor(() => expect(resumeAll).toHaveBeenCalledTimes(1));
  say('/etat');
  await vi.waitFor(() => expect(texts('sendMessage').at(-1)).toContain('Principal : pilote lancé'));
});

it('reports a revoked key and stops, without showing the key', async () => {
  fail = (method) => (method === 'getUpdates' ? { error_code: 401, description: 'Unauthorized' } : null);
  await remote.connect(TOKEN);
  await vi.waitFor(() => expect(remote.getStatus().error).toContain('refuse cette clé'));
  expect(JSON.stringify(remote.getStatus())).not.toContain(TOKEN);
});
