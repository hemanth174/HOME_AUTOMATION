import { handleGoogleHomeAuthorize } from '@/lib/googleHomeOAuthBridge.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = handleGoogleHomeAuthorize;
