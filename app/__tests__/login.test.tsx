import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import Login from '@/app/login';
import { authErrorKey, isValidEmail, isValidOtp } from '@/services/auth';
import { renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));
jest.mock('@/services/auth', () => {
  const actual = jest.requireActual('@/services/auth');
  return { ...actual, sendEmailCode: jest.fn(async () => {}), verifyEmailCode: jest.fn(async () => ({})) };
});
const auth = jest.requireMock('@/services/auth');
const { router } = jest.requireMock('expo-router');

beforeEach(() => jest.clearAllMocks());

describe('code validation (regression: Supabase sent an 8-digit code)', () => {
  it.each(['123456', '12345678', '1234567890', ' 87654321 '])('accepts %p', (c) => expect(isValidOtp(c)).toBe(true));
  it.each(['12345', '12345678901', 'abcdefgh', '1234 5678', ''])('rejects %p', (c) => expect(isValidOtp(c)).toBe(false));
  it('validates emails', () => {
    expect(isValidEmail('ali@example.com')).toBe(true);
    expect(isValidEmail('ali@example')).toBe(false);
    expect(isValidEmail('not an email')).toBe(false);
  });
});

describe('Login screen', () => {
  it('signs in with an 8-digit code', async () => {
    await renderWithApp(<Login />);
    await fireEvent.changeText(screen.getByTestId('email-input'), 'ali@example.com');
    await fireEvent.press(screen.getByTestId('send-code'));
    await waitFor(() => expect(auth.sendEmailCode).toHaveBeenCalledWith('ali@example.com'));
    expect(await screen.findByText('We sent a sign-in code to ali@example.com.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('code-input'), '1234-5678');
    expect(screen.getByTestId('code-input').props.value).toBe('12345678');
    await fireEvent.press(screen.getByTestId('verify-code'));
    await waitFor(() => expect(auth.verifyEmailCode).toHaveBeenCalledWith('ali@example.com', '12345678'));
    expect(router.back).toHaveBeenCalled();
  });

  it('rejects bad input before calling the server', async () => {
    await renderWithApp(<Login />);
    await fireEvent.changeText(screen.getByTestId('email-input'), 'nope');
    await fireEvent.press(screen.getByTestId('send-code'));
    expect(screen.getByTestId('login-error')).toHaveTextContent('Enter a valid email');
    expect(auth.sendEmailCode).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('email-input'), 'ali@example.com');
    await fireEvent.press(screen.getByTestId('send-code'));
    await fireEvent.changeText(await screen.findByTestId('code-input'), '123');
    await fireEvent.press(screen.getByTestId('verify-code'));
    expect(screen.getByTestId('login-error')).toHaveTextContent('Enter the code from the email');
    expect(auth.verifyEmailCode).not.toHaveBeenCalled();
  });

  it('caps the code at 10 digits and shows a friendly error for a wrong code', async () => {
    auth.verifyEmailCode.mockRejectedValueOnce(new Error('Token has expired or is invalid'));
    await renderWithApp(<Login />);
    await fireEvent.changeText(screen.getByTestId('email-input'), 'ali@example.com');
    await fireEvent.press(screen.getByTestId('send-code'));
    await fireEvent.changeText(await screen.findByTestId('code-input'), '123456789012345');
    expect(screen.getByTestId('code-input').props.value).toBe('1234567890');
    await fireEvent.press(screen.getByTestId('verify-code'));
    await waitFor(() => expect(screen.getByTestId('login-error')).toHaveTextContent(/wrong, expired, or replaced/));
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe('sign-in error reasons (regression: a rejected code showed "Enter the code")', () => {
  it.each([
    [{ code: 'otp_expired', message: 'Token has expired or is invalid' }, 'error_code_rejected'],
    [{ message: 'Token has expired or is invalid' }, 'error_code_rejected'],
    [{ code: 'over_email_send_rate_limit', message: 'Email rate limit exceeded' }, 'error_too_many'],
    [{ status: 429, message: 'Too Many Requests' }, 'error_too_many'],
    [{ message: 'For security purposes, you can only request this after 42 seconds.' }, 'error_too_many'],
    [new TypeError('Network request failed'), 'tryAgainLater'],
    [undefined, 'tryAgainLater'],
  ])('%p → %s', (err, key) => expect(authErrorKey(err)).toBe(key));
});

describe('sending a new code', () => {
  it('waits 60 s before allowing another email, then sends a fresh code and clears the box', async () => {
    jest.useFakeTimers();
    try {
      await renderWithApp(<Login />);
      await fireEvent.changeText(screen.getByTestId('email-input'), 'ali@example.com');
      await fireEvent.press(screen.getByTestId('send-code'));
      await waitFor(() => expect(screen.getByTestId('resend-code')).toBeTruthy());
      expect(screen.getByText('Send a new code (60 s)')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('resend-code'));
      expect(auth.sendEmailCode).toHaveBeenCalledTimes(1);
      await fireEvent.changeText(screen.getByTestId('code-input'), '11112222');
      await act(async () => {
        jest.advanceTimersByTime(61000);
      });
      expect(screen.getByText('Send a new code')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('resend-code'));
      await waitFor(() => expect(auth.sendEmailCode).toHaveBeenCalledTimes(2));
      expect(screen.getByTestId('code-input').props.value).toBe('');
    } finally {
      jest.useRealTimers();
    }
  });

  it('explains rate limits when sending', async () => {
    auth.sendEmailCode.mockRejectedValueOnce({ code: 'over_email_send_rate_limit', message: 'Email rate limit exceeded' });
    await renderWithApp(<Login />);
    await fireEvent.changeText(screen.getByTestId('email-input'), 'ali@example.com');
    await fireEvent.press(screen.getByTestId('send-code'));
    expect(await screen.findByText('Too many attempts. Wait a minute, then try again.')).toBeTruthy();
  });

  it('can go back and change the email', async () => {
    await renderWithApp(<Login />);
    await fireEvent.changeText(screen.getByTestId('email-input'), 'typo@example.com');
    await fireEvent.press(screen.getByTestId('send-code'));
    await fireEvent.press(await screen.findByTestId('change-email'));
    expect(screen.getByTestId('email-input')).toBeTruthy();
  });
});