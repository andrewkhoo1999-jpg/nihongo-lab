import { NextRequest, NextResponse } from 'next/server';
import {
  computePinToken,
  getConfiguredAccessPin,
  isPinProtectionEnabled,
  PIN_COOKIE_NAME,
  verifyPinRequest,
} from '@/lib/auth/pin';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  return NextResponse.json({
    ok: true,
    pinRequired: isPinProtectionEnabled(),
    authenticated: verifyPinRequest(req),
  });
}

export async function POST(req: NextRequest) {
  const configured = getConfiguredAccessPin();
  if (!configured) {
    return NextResponse.json({ ok: true, authenticated: true });
  }

  const body = (await req.json().catch(() => ({}))) as { pin?: string };
  const provided = String(body.pin || '').trim();
  if (provided !== configured) {
    return NextResponse.json(
      { ok: false, error: '個人密碼錯誤，請重新輸入。' },
      { status: 401 }
    );
  }

  const res = NextResponse.json({ ok: true, authenticated: true });
  res.cookies.set(PIN_COOKIE_NAME, computePinToken(configured), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 90,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, authenticated: false });
  res.cookies.delete(PIN_COOKIE_NAME);
  return res;
}
