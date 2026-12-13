export interface AuthGateInput {
  authReady: boolean;
  user: {
    uid?: string | null;
    emailVerified?: boolean | null;
  } | null;
}

export type AuthGateStatus =
  | 'checking'
  | 'signed-out'
  | 'unverified'
  | 'authenticated';

export function getAuthGateStatus(input: AuthGateInput): AuthGateStatus {
  if (!input.authReady) return 'checking';
  if (!input.user) return 'signed-out';
  if (!input.user.emailVerified) return 'unverified';
  return 'authenticated';
}

export function canAccessWorkspace(input: AuthGateInput): boolean {
  return getAuthGateStatus(input) === 'authenticated';
}

export function buildSignedOutRedirectUrl(currentHref: string): string {
  try {
    const parsed = new URL(currentHref, 'http://localhost');
    return `${parsed.origin}/`;
  } catch {
    return '/';
  }
}
