import {
  createLocalPasskeyService,
  LocalPasskeyError,
  type LocalPasskeyService,
} from "../../packages/server/local-passkey-service.ts";

export { LocalPasskeyError as DevPasskeyError };
export type DevPasskeyService = LocalPasskeyService;

/** Development wrapper bound to the synthetic test identity and database. */
export function createDevPasskeyService(
  options: Readonly<{ databasePath: string; origin: string; rpID: string }>,
): DevPasskeyService {
  return createLocalPasskeyService({
    ...options,
    subject: "synthetic-owner",
    rpName: "Yacht Club local development",
    allowOpenInitialRegistration: true,
    tablePrefix: "dev_passkey",
  });
}

export const createDevPasskeys = createDevPasskeyService;
