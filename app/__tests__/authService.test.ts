import { verifyEmailCode } from '@/services/auth';

const mockVerifyOtp = jest.fn();
jest.mock('@/services/supabase', () => ({ requireSupabase: () => ({ auth: { verifyOtp: mockVerifyOtp } }) }));

const rejected = { data: { session: null }, error: { code: 'otp_expired', message: 'Token has expired or is invalid' } };
const ok = (id: string) => ({ data: { session: { user: { id } } }, error: null });

beforeEach(() => mockVerifyOtp.mockReset());

describe('verifyEmailCode', () => {
  it('signs in with a normal email code', async () => {
    mockVerifyOtp.mockResolvedValueOnce(ok('u1'));
    await expect(verifyEmailCode(' Ali@Example.com ', ' 12345678 ')).resolves.toEqual({ user: { id: 'u1' } });
    expect(mockVerifyOtp).toHaveBeenCalledTimes(1);
    expect(mockVerifyOtp).toHaveBeenCalledWith({ email: 'ali@example.com', token: '12345678', type: 'email' });
  });

  it('retries a new account\'s "Confirm signup" code as a sign-up', async () => {
    mockVerifyOtp.mockResolvedValueOnce(rejected).mockResolvedValueOnce(ok('new'));
    await expect(verifyEmailCode('new@example.com', '68314669')).resolves.toEqual({ user: { id: 'new' } });
    expect(mockVerifyOtp.mock.calls.map((c) => c[0].type)).toEqual(['email', 'signup']);
  });

  it('reports the original error when both ways are rejected', async () => {
    mockVerifyOtp.mockResolvedValue(rejected);
    await expect(verifyEmailCode('a@b.com', '11111111')).rejects.toMatchObject({ code: 'otp_expired' });
  });

  it('does not retry rate-limit errors', async () => {
    mockVerifyOtp.mockResolvedValueOnce({ data: { session: null }, error: { code: 'over_request_rate_limit', message: 'Too many requests', status: 429 } });
    await expect(verifyEmailCode('a@b.com', '11111111')).rejects.toMatchObject({ status: 429 });
    expect(mockVerifyOtp).toHaveBeenCalledTimes(1);
  });
});
