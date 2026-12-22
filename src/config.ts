export interface Config {
  webhookSecret: string;
  databaseUrl: string;
}

export const CONFIG = Symbol('CONFIG');

/** Refuses to start with settings that cannot work. The messages never repeat a value. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  const webhookSecret = required('WEBHOOK_SECRET');
  if (webhookSecret !== webhookSecret.trim())
    throw new Error('WEBHOOK_SECRET starts or ends with white space');

  const databaseUrl = required('DATABASE_URL');
  // Without the scheme, pg quietly connects to localhost and logs part of the URL.
  if (!/^postgres(ql)?:\/\//.test(databaseUrl))
    throw new Error('DATABASE_URL does not start with postgresql://');

  return { webhookSecret, databaseUrl };
}
