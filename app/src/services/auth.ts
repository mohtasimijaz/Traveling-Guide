import { requireSupabase } from './supabase';

export const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
/** Supabase codes are 6–10 digits depending on the project's OTP length setting (new projects send 8). */
export const OTP_MAX_LENGTH = 10;
export const isValidOtp = (code: string) => /^\d{6,10}$/.test(code.trim());

/** Supabase makes users wait this long between code emails to the same address. */
export const RESEND_WAIT_SECONDS = 60;

export type AuthErrorKey = 'error_code_rejected' | 'error_too_many' | 'tryAgainLater';

/**
 * Turns a Supabase auth error into a message key. A wrong code and an expired or replaced code
 * look the same from the server ("otp_expired"), so one message covers both.
 */
export function authErrorKey(e: unknown): AuthErrorKey {
  const err = (e ?? {}) as { code?: string; message?: string; status?: number };
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  if (code.startsWith('over_') || err.status === 429 || /rate limit|too many|security purposes|after \d+ seconds/.test(msg)) return 'error_too_many';
  if (code === 'otp_expired' || code === 'otp_disabled' || /expired|invalid|token/.test(msg)) return 'error_code_rejected';
  return 'tryAgainLater';
}

/** Passwordless sign-in: Supabase emails a one-time code (no SMS costs). */
export async function sendEmailCode(email: string) {
  const sb = requireSupabase();
  const { error } = await sb.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true } });
  if (error) throw error;
}

/**
 * Checks the emailed code. A brand-new account receives a "Confirm signup" code, which some
 * Supabase versions only accept as type "signup", so a rejected code is retried that way once.
 */
export async function verifyEmailCode(email: string, code: string) {
  const sb = requireSupabase();
  const params = { email: email.trim().toLowerCase(), token: code.trim() };
  const first = await sb.auth.verifyOtp({ ...params, type: 'email' });
  if (!first.error) return first.data.session;
  if (authErrorKey(first.error) !== 'error_code_rejected') throw first.error;
  const second = await sb.auth.verifyOtp({ ...params, type: 'signup' });
  if (second.error) throw first.error;
  return second.data.session;
}

export async function signOut() {
  await requireSupabase().auth.signOut();
}
