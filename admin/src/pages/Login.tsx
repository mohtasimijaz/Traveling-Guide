import { useState } from 'react';
import { sb } from '../lib';

/**
 * Email sign-in. Supabase's default email (no custom SMTP) contains a sign-in link; with custom
 * SMTP and the code template it contains a 6–10 digit code. Both work: the link returns here and
 * supabase-js picks up the session from the URL, or the admin types the code.
 */
/** Explains why Supabase did not send the sign-in email, keeping its own reason visible. */
export function sendErrorText(message: string): string {
  const wait = /after (\d+) seconds?/i.exec(message);
  if (wait) return `An email was sent to this address a moment ago. Wait ${wait[1]} seconds, then try again.`;
  if (/rate limit|too many/i.test(message)) return 'Too many emails sent. Wait a few minutes and try again.';
  if (/signups? not allowed|user not found/i.test(message)) return 'This email is not a user yet. Add it in Supabase (Authentication → Users).';
  if (/sending|smtp|email/i.test(message)) return `Supabase could not send the email (${message}). Check the email (SMTP) settings in Supabase.`;
  if (/fetch|network/i.test(message)) return 'Could not reach Supabase. Check your internet connection and try again.';
  return `Could not send: ${message}`;
}

export function Login() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError('Enter a valid email');
    setBusy(true);
    setError('');
    const { error } = await sb().auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) setError(sendErrorText(error.message));
    else setSent(true);
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6,10}$/.test(code.trim())) return setError('Enter the code from the email');
    setBusy(true);
    setError('');
    const { error } = await sb().auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setError('That code is wrong or expired');
  };

  return (
    <div className="center">
      <form className="card login" onSubmit={sent ? verify : send}>
        <div className="brand" style={{ marginBottom: 0 }}>
          <span className="logo">T</span>Travelling Guide Admin
        </div>
        <p className="muted">
          {sent
            ? `Check ${email} and click the sign-in link (keep this tab open), or type the code if the email has one.`
            : 'Sign in with the email of an admin account.'}
        </p>
        {sent ? (
          <label>
            Code (if your email has one)
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" autoComplete="one-time-code" />
          </label>
        ) : (
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
          </label>
        )}
        {error ? <div className="error" role="alert">{error}</div> : null}
        <button className="btn" disabled={busy}>
          {busy ? 'Please wait…' : sent ? 'Sign in with code' : 'Email me a sign-in link'}
        </button>
        {sent ? (
          <button type="button" className="btn outline" onClick={() => { setSent(false); setCode(''); setError(''); }}>
            Use a different email
          </button>
        ) : null}
      </form>
    </div>
  );
}
