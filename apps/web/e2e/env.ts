/**
 * Settings of the end-to-end tests. They use their own database, so they never touch dev data.
 * The global setup fills it with `pnpm seed --reset`, which also creates the admin account below
 * (if the account is already there, its password is kept: drop the database to change it).
 */
export const E2E = {
  mongodbUri: process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27018/tunnelma_e2e',
  email: 'admin@example.org',
  password: 'e2e-only-password',
  joinCode: 'TRYME2',
  studyTitle: 'Demo: introductory Python',
  /** A stand-in course platform that may frame participant pages (EMBED_ORIGINS, embed.spec.ts). */
  embedOrigin: 'http://localhost:3999',
};
