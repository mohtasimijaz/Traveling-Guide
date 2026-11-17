// Guards against shipping an app (or an over-the-air update) that can't reach the database: the
// update tool doesn't read app/.env, so the connection must not depend on it.
const KEYS = ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'] as const;

function loadConfig(env: Partial<Record<(typeof KEYS)[number], string>>) {
  const saved = KEYS.map((k) => process.env[k]);
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  let mod: typeof import('@/lib/config') | undefined;
  jest.isolateModules(() => {
    // A fresh copy of the module, so it reads the environment set above.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('@/lib/config');
  });
  KEYS.forEach((k, i) => (saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i])));
  return mod!;
}

describe('database connection settings', () => {
  it('are built in, so a package made without app/.env still reaches the database', () => {
    const { config, hasBackend } = loadConfig({});
    expect(config.supabaseUrl).toBe('https://optgenkvfyfdimvafmir.supabase.co');
    expect(config.supabaseAnonKey.split('.')).toHaveLength(3);
    expect(hasBackend()).toBe(true);
  });

  it('use the public "anon" key, never a secret one', () => {
    const { config } = loadConfig({});
    const payload = JSON.parse(atob(config.supabaseAnonKey.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    expect(payload.role).toBe('anon');
    expect(payload.ref).toBe('optgenkvfyfdimvafmir');
  });

  it('can still be pointed at another project through app/.env', () => {
    const { config } = loadConfig({ EXPO_PUBLIC_SUPABASE_URL: 'https://other.supabase.co ', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'x'.repeat(40) });
    expect(config.supabaseUrl).toBe('https://other.supabase.co');
    expect(config.supabaseAnonKey).toBe('x'.repeat(40));
  });

  it('ignore blank overrides', () => {
    const { config } = loadConfig({ EXPO_PUBLIC_SUPABASE_URL: '  ', EXPO_PUBLIC_SUPABASE_ANON_KEY: '' });
    expect(config.supabaseUrl).toBe('https://optgenkvfyfdimvafmir.supabase.co');
  });
});
