'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, Home, LayoutDashboard } from 'lucide-react';

export default function MeetingBackSelect({ onNavigate }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const chooseDestination = (destination) => {
    setOpen(false);
    onNavigate?.(destination);
  };

  return (
    <div ref={menuRef} className="relative z-30 shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-9 items-center gap-2 rounded-xl border border-emerald-700/20 bg-emerald-700/[.07] px-2.5 text-[10px] font-black text-emerald-800 shadow-sm transition hover:bg-emerald-700/[.12] focus:outline-none focus:ring-2 focus:ring-emerald-500/25 dark:border-emerald-300/20 dark:bg-emerald-300/[.08] dark:text-emerald-100"
      >
        <ArrowLeft size={13} aria-hidden="true" />
        <span>Back to</span>
        <ChevronDown size={13} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div role="menu" className="absolute right-0 top-full mt-2 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl shadow-slate-900/15 animate-fade-in dark:border-white/10 dark:bg-[#202630] dark:text-white">
        <button type="button" role="menuitem" onClick={() => chooseDestination('/admin')} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[11px] font-bold transition hover:bg-emerald-50 hover:text-emerald-900 focus:bg-emerald-50 focus:outline-none dark:hover:bg-emerald-400/10 dark:hover:text-emerald-100 dark:focus:bg-emerald-400/10">
          <LayoutDashboard size={15} className="text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
          Admin Panel
        </button>
        <button type="button" role="menuitem" onClick={() => chooseDestination('/')} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[11px] font-bold transition hover:bg-emerald-50 hover:text-emerald-900 focus:bg-emerald-50 focus:outline-none dark:hover:bg-emerald-400/10 dark:hover:text-emerald-100 dark:focus:bg-emerald-400/10">
          <Home size={15} className="text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
          VikaTech site
        </button>
      </div>}
    </div>
  );
}
