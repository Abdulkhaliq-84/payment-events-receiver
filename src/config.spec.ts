import { loadConfig } from './config.js';

const env = {
  WEBHOOK_SECRET: 'whsec_wathba_task',
  DATABASE_URL: 'postgresql://app:pw@localhost/payments',
};

describe('loadConfig', () => {
  it.each([
    env.DATABASE_URL,
    'postgresql://app:pw@/payments?host=/cloudsql/project:region:instance',
  ])('accepts %s', (url) => {
    expect(loadConfig({ ...env, DATABASE_URL: url })).toEqual({
      webhookSecret: 'whsec_wathba_task',
      databaseUrl: url,
    });
  });

  it.each([
    ['no secret', { WEBHOOK_SECRET: '' }],
    ['a blank secret', { WEBHOOK_SECRET: ' ' }],
    ['a secret with a line break', { WEBHOOK_SECRET: 'whsec\n' }],
    ['no database', { DATABASE_URL: undefined }],
    ['a database without its scheme', { DATABASE_URL: 'app:s3cret@host/db' }],
  ])('refuses %s, without repeating the value', (_, change) => {
    const load = () => loadConfig({ ...env, ...change });
    expect(load).toThrow(/WEBHOOK_SECRET|DATABASE_URL/);
    expect(load).not.toThrow(/s3cret|whsec/);
  });
});
