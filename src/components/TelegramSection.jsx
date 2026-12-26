'use client';

import { useEffect, useState } from 'react';
import { Copy, ExternalLink, LoaderCircle, Send, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { copyTextToClipboard } from '@/lib/clipboard';

async function callApi(method, query = '') {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Your session expired. Please sign in again.');
  const response = await fetch(`/api/telegram/link${query}`, {
    method, cache: 'no-store', headers: { Authorization: `Bearer ${session.access_token}` },
  }).catch(() => null);
  const payload = await response?.json().catch(() => ({}));
  if (!response?.ok) throw new Error(payload?.error || 'Could not reach VikaTech. Please try again.');
  return payload;
}

export default function TelegramSection() {
  const [chats, setChats] = useState(null);
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    callApi('GET')
      .then((payload) => { if (active) setChats(payload.chats); })
      .catch((caught) => { if (active) { setError(caught.message); setChats([]); } });
    return () => { active = false; };
  }, []);

  // While a code is waiting, watch for the chat to appear.
  useEffect(() => {
    if (!link) return undefined;
    const timer = window.setInterval(async () => {
      if (Date.now() >= new Date(link.expiresAt).getTime()) {
        setLink(null);
        setError('That code expired. Press Connect Telegram to get a new one.');
        return;
      }
      if (document.visibilityState !== 'visible') return;
      try {
        const next = (await callApi('GET')).chats;
        setChats(next);
        if (next.some((chat) => !link.known.includes(`${chat.id}${chat.created_at}`))) {
          setLink(null);
          setNotice('Telegram is connected. Send "devices" to the bot to try it.');
        }
      } catch { /* The next check tries again. */ }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [link]);

  const run = async (name, action) => {
    setBusy(name); setError(''); setNotice('');
    try { await action(); } catch (caught) { setError(caught.message); } finally { setBusy(''); }
  };
  const connect = () => run('connect', async () => {
    const created = await callApi('POST');
    setLink({ ...created, known: (chats || []).map((chat) => `${chat.id}${chat.created_at}`) });
  });
  const disconnect = (chat) => run(chat.id, async () => {
    await callApi('DELETE', `?id=${chat.id}`);
    setChats((current) => current.filter((item) => item.id !== chat.id));
    setNotice(`${chat.telegram_name || 'Telegram chat'} is disconnected.`);
  });

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-lg sm:p-8">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent-bg text-accent"><Send size={18} strokeWidth={2.5} /></div>
        <div>
          <h2 className="text-sm font-extrabold tracking-tight sm:text-base">Telegram</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-text-muted">Control your devices by chatting with the VikaTech bot. Anyone who can use a connected chat can control your home.</p>
        </div>
      </div>

      {error && <div role="alert" className="mt-5 rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs font-bold leading-relaxed text-red-500">{error}</div>}
      {notice && <div role="status" className="mt-5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs font-bold text-emerald-500">{notice}</div>}

      {link ? (
        <div className="mt-6 max-w-xl rounded-2xl border border-border bg-input p-4 sm:p-5">
          <p className="text-xs font-extrabold sm:text-sm">Open Telegram and press Start</p>
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-5 text-xs font-extrabold text-[var(--btn-text)] hover:bg-accent-hover"><ExternalLink size={15} /> Open Telegram</a>
          <p className="mt-5 text-xs leading-relaxed text-text-muted">Is Telegram on another device? Send this code to <strong className="text-text">@{link.bot}</strong>:</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded-xl border border-border bg-card px-4 py-2.5 text-base font-black tracking-widest">{link.code}</code>
            <button type="button" onClick={() => run('copy', async () => { await copyTextToClipboard(link.code); setNotice('Code copied.'); })} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-xs font-extrabold hover:border-accent hover:bg-accent-bg"><Copy size={14} /> Copy</button>
          </div>
          <p className="mt-4 flex items-center gap-2 text-[11px] font-semibold text-text-muted"><LoaderCircle size={13} className="animate-spin" /> Waiting for Telegram. The code works once, for 10 minutes. Do not share it.</p>
        </div>
      ) : (
        <button type="button" onClick={connect} disabled={Boolean(busy) || chats === null} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-5 text-xs font-extrabold text-[var(--btn-text)] hover:bg-accent-hover disabled:opacity-50">
          {busy === 'connect' ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />} {chats?.length ? 'Connect another chat' : 'Connect Telegram'}
        </button>
      )}

      {chats?.length > 0 && (
        <ul className="mt-6 max-w-xl divide-y divide-border overflow-hidden rounded-2xl border border-border bg-input">
          {chats.map((chat) => (
            <li key={chat.id} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold">{chat.telegram_name || 'Telegram chat'}</p>
                <p className="mt-0.5 text-[11px] font-semibold text-text-muted">Connected {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(chat.created_at))}</p>
              </div>
              <button type="button" onClick={() => disconnect(chat)} disabled={Boolean(busy)} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-red-500/25 px-3 text-[11px] font-extrabold text-red-500 hover:bg-red-500/10 disabled:opacity-60">
                {busy === chat.id ? <LoaderCircle size={13} className="animate-spin" /> : <Trash2 size={13} />} Disconnect
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
