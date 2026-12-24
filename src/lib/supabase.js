import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co').trim();
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-key').trim();

if (supabaseUrl === 'https://placeholder.supabase.co') {
  console.warn(
    'Supabase credentials not found. Please set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local'
  );
}

// Browsers slow down timers in background tabs, which drops the live connection.
// A worker keeps it alive.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  realtime: { worker: typeof window !== 'undefined' && typeof window.Worker === 'function' },
});

