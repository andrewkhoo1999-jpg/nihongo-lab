import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

export const PIN_COOKIE_NAME = 'nihongo_lab_pin_session';

export function getConfiguredAccessPin(): string {
  return (process.env.APP_ACCESS_PIN || '').trim();
}

export function isPinProtectionEnabled(): boolean {
  return getConfiguredAccessPin().length > 0;
}

export function computePinToken(pin: string): string {
  return crypto
    .createHmac('sha256', `nihongo-lab-pin-salt:${pin}`)
    .update('authorized-learner')
    .digest('hex');
}

export function verifyPinRequest(req: NextRequest): boolean {
  const configured = getConfiguredAccessPin();
  if (!configured) return true;
  const cookieVal = req.cookies.get(PIN_COOKIE_NAME)?.value || '';
  if (!cookieVal) return false;
  const expected = computePinToken(configured);
  if (cookieVal.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(cookieVal), Buffer.from(expected));
}
