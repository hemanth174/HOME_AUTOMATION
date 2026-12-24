import { NextResponse } from 'next/server';

// Closed on purpose. This route used to send any content to any address without
// a login. Use a purpose-built route instead, such as /api/account/email-code.
export function POST() {
  return NextResponse.json({ error: 'This endpoint has been removed.' }, { status: 410 });
}
