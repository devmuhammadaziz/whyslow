export const SCHEMA_VERSION = 1;

export function withSchema<T extends object>(payload: T): T & { schemaVersion: number } {
  return { schemaVersion: SCHEMA_VERSION, ...payload };
}
