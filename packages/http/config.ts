import { isAbsolute } from 'node:path';

export interface RuntimeConfig {
  databasePath: string;
  applicationOrigin: string;
  accessIssuer: string;
  accessAudience: string;
  accessJwksUrl: string;
  householdId: string;
  bootstrapOwnerSubject?: string;
}

export class ConfigurationError extends Error {
  override name = 'ConfigurationError';
}

/** Configuration is operator supplied, never derived from an incoming Host header. */
export function readRuntimeConfig(env: Record<string, string | undefined>): RuntimeConfig {
  const required = (key: string) => {
    const value = env[key]?.trim();
    if (!value) throw new ConfigurationError(`Missing ${key}.`);
    return value;
  };
  const databasePath = required('YACHT_DATABASE_PATH');
  if (!isAbsolute(databasePath)) throw new ConfigurationError('YACHT_DATABASE_PATH must be absolute.');
  const origin = new URL(required('YACHT_APPLICATION_ORIGIN'));
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/') {
    throw new ConfigurationError('YACHT_APPLICATION_ORIGIN must be an HTTPS origin.');
  }
  const issuer = new URL(required('YACHT_ACCESS_ISSUER'));
  if (issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.search || issuer.hash || issuer.pathname !== '/') {
    throw new ConfigurationError('YACHT_ACCESS_ISSUER must be an HTTPS origin.');
  }
  return {
    databasePath,
    applicationOrigin: origin.origin,
    accessIssuer: issuer.origin,
    accessAudience: required('YACHT_ACCESS_AUDIENCE'),
    accessJwksUrl: `${issuer.origin}/cdn-cgi/access/certs`,
    householdId: required('YACHT_HOUSEHOLD_ID'),
    bootstrapOwnerSubject: env.YACHT_BOOTSTRAP_OWNER_SUBJECT?.trim() || undefined,
  };
}
