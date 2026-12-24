'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { USER_SYNC_EVENT } from '@/lib/liveSync';

// Moving something to Trash hides the row, so the usual live update for it never
// arrives. supabase/live_updates.sql sends this signal instead, and every open
// live page re-reads its data.
export default function UserSyncListener({ userId }) {
  useEffect(() => {
    if (!userId) return undefined;
    let failures = 0;
    const channel = supabase
      .channel(`user-sync:${userId}`, { config: { private: true } })
      .on('broadcast', { event: 'refresh' }, () => window.dispatchEvent(new Event(USER_SYNC_EVENT)))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') failures = 0;
        // Refused every time means the SQL file has not been run yet.
        if (status === 'CHANNEL_ERROR' && (failures += 1) >= 5) void supabase.removeChannel(channel);
      });
    return () => { void supabase.removeChannel(channel); };
  }, [userId]);
  return null;
}
