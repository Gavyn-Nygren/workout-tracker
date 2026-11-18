// Pure, so tests can load it (authStore.ts needs the phone's storage).

/**
 * The name a sign-in leaves on the session. A new account takes the name it gave, even none. A
 * returning one keeps the stored name when the sign-in brings none (Apple sends it only once).
 */
export function nameAfterSignIn(stored: string, profile: { name?: string; isNewAccount?: boolean }): string {
  if (profile.isNewAccount) return profile.name ?? '';
  return profile.name || stored;
}
