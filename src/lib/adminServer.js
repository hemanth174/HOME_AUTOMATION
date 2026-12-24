import { createClient } from '@supabase/supabase-js';
import { isAdminEmail } from './adminEmails';
import { hasAdminPermission, normalizeAdminPermissions } from './adminPermissions';

export function getAdminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export async function authenticateUser(request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const admin = getAdminSupabase();
  if (!admin) return { error: 'Account service is not configured', status: 503 };
  if (!token) return { error: 'Authentication required', status: 401 };
  const { data: { user }, error } = await admin.auth.getUser(token);
  if (error || !user) return { error: 'Authentication required', status: 401 };
  return { admin, user };
}

export async function getStaffRole(admin, user) {
  return (await getStaffAccess(admin, user)).role;
}

export async function getStaffAccess(admin, user) {
  // An unconfirmed address proves nothing, so it must never grant admin access.
  if (!user?.email || !user.email_confirmed_at) return { role: null, permissions: null };
  if (isAdminEmail(user.email)) return { role: 'main_admin', permissions: null };
  const { data, error } = await admin.from('admin_staff').select('role, active, permissions')
    .eq('email', user.email.trim().toLowerCase()).maybeSingle();
  if (error || !data?.active || data.role !== 'sub_admin') return { role: null, permissions: null };
  return { role: 'sub_admin', permissions: normalizeAdminPermissions(data.permissions) };
}

export async function requireAdmin(request, { allowSubAdmin = false, permission = null } = {}) {
  const auth = await authenticateUser(request);
  if (auth.error) return auth;
  const { role, permissions } = await getStaffAccess(auth.admin, auth.user);
  if (role !== 'main_admin' && !(role === 'sub_admin' && (permission ? hasAdminPermission(role, permissions, permission) : allowSubAdmin))) {
    return { error: 'Admin access required', status: 403 };
  }
  return { ...auth, role, permissions };
}

const EMAIL_CACHE_MS = 5 * 60 * 1000;
let emailCache = { at: 0, map: null };

// The hardware page refreshes often. Listing every account on each refresh is
// slow, so owner emails are reused for five minutes.
export async function getUserEmailMap(admin) {
  if (emailCache.map && Date.now() - emailCache.at < EMAIL_CACHE_MS) return emailCache.map;
  const map = new Map();
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users || [];
    for (const user of users) map.set(user.id, user.email || 'Unknown user');
    if (users.length < 1000) break;
  }
  emailCache = { at: Date.now(), map };
  return map;
}
