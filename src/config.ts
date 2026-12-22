export interface Config {
  webhookSecret: string;
  databaseUrl: string;
}

export const CONFIG = Symbol('CONFIG');

/** Refuses to start without its settings: an empty secret would accept forged events. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  return {
    webhookSecret: required('WEBHOOK_SECRET'),
    databaseUrl: required('DATABASE_URL'),
  };
}
