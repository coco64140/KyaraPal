import React, { useState } from 'react';
import type { AccountSnapshot, AutoTradeStatus } from '../shared/types';
import { chakra, num } from './ui';

/** Sends chakra between two accounts: a Kyara trade of the amount against 1 ◆. */
export const SendChakra: React.FC<{ accounts: AccountSnapshot[]; status?: AutoTradeStatus }> = ({ accounts, status }) => {
  const [fromId, setFromId] = useState(accounts[0].account.id);
  const [toId, setToId] = useState(accounts[1].account.id);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; isError?: boolean } | null>(null);

  const from = accounts.find((a) => a.account.id === fromId) ?? accounts[0];
  const others = accounts.filter((a) => a !== from);
  const to = others.find((a) => a.account.id === toId) ?? others[0];
  const held = Number(from.dashboard?.me?.chakra ?? 0);
  const quota = Math.max(0, (status?.quotaLimit48h ?? 0) - (status?.quotaUsed48h ?? 0));
  const max = Math.floor(Math.min(held, quota));
  const amount = Number(text);
  const isValid = Number.isInteger(amount) && amount >= 2 && amount <= max;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || busy) return;
    setBusy(true);
    setResult(null);
    const res = await window.kyaraDesktop.sendChakra(from.account.id, to.account.id, amount).catch((err: Error) => ({ ok: false, error: err.message }));
    setBusy(false);
    if (res.ok) setText('');
    setResult(res.ok ? { text: `${chakra(amount)} envoyés à ${to.account.name}, contre 1 ◆.` } : { text: `Rien n'a été envoyé : ${res.error}`, isError: true });
  };

  return (
    <form className="trade__more trade__opts scroll" onSubmit={(e) => void send(e)}>
      <label className="trade__field">
        <span>De</span>
        <select className="select" value={from.account.id} disabled={busy} onChange={(e) => { if (e.target.value === to.account.id) setToId(from.account.id); setFromId(e.target.value); }}>
          {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
        </select>
      </label>
      <label className="trade__field">
        <span>Vers</span>
        <select className="select" value={to.account.id} disabled={busy} onChange={(e) => setToId(e.target.value)}>
          {others.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
        </select>
      </label>
      <label className="trade__field">
        <span>Montant, en ◆</span>
        <input className="input input--num" type="number" min={2} max={max} step={1} placeholder={num(max)} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="trade__field">
        <button type="button" className="btn" disabled={busy || max < 2} onClick={() => setText(String(max))}>Maximum</button>
        <button type="submit" className="btn btn--primary" disabled={busy || !isValid}>{busy ? 'Envoi…' : isValid ? `Envoyer ${chakra(amount)}` : 'Envoyer'}</button>
      </div>
      <p className="sub">
        {from.account.name} a {chakra(held)}. Plafond Kyara des dons : encore {chakra(quota)} sur 48 h. {to.account.name} donne 1 ◆ en échange, aucune carte ne bouge.
      </p>
      <p role="status" className={result?.isError ? 'err' : 'ok'}>{result?.text}</p>
    </form>
  );
};
