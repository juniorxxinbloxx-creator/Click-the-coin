export type AuthGateMode = 'login' | 'signup';

export const AUTH_DEVICE_HINT_KEY = 'click_the_coin_auth_hint_v1';

export interface AuthRouteResolution {
  mode: AuthGateMode;
  redirectPath: '/login' | '/signup';
  redirectNotice: string | null;
  requestedAdmin: boolean;
}

const PROTECTED_PATH_PREFIXES = [
  '/home',
  '/coins',
  '/shop',
  '/goals',
  '/achievements',
  '/ranks',
  '/leaderboard',
  '/profile',
];

export function resolveAuthRouteState(
  pathname: string,
  hasReturningHint: boolean
): AuthRouteResolution {
  const normalized = pathname.trim().toLowerCase().replace(/\/+$/, '') || '/';

  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return {
      mode: 'login',
      redirectPath: '/login',
      redirectNotice: 'Please log in with your verified owner account to access Admin.',
      requestedAdmin: true,
    };
  }

  if (normalized === '/login' || normalized === '/signin' || normalized === '/sign-in') {
    return {
      mode: 'login',
      redirectPath: '/login',
      redirectNotice: null,
      requestedAdmin: false,
    };
  }

  if (
    normalized === '/signup' ||
    normalized === '/create-account' ||
    normalized === '/register'
  ) {
    return {
      mode: 'signup',
      redirectPath: '/signup',
      redirectNotice: null,
      requestedAdmin: false,
    };
  }

  const isProtectedAppRoute = PROTECTED_PATH_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );

  if (hasReturningHint) {
    return {
      mode: 'login',
      redirectPath: '/login',
      redirectNotice: isProtectedAppRoute
        ? 'Please log in to continue playing Click the Coin.'
        : null,
      requestedAdmin: false,
    };
  }

  return {
    mode: 'signup',
    redirectPath: '/signup',
    redirectNotice: isProtectedAppRoute
      ? 'Create a registered player account or log in to play Click the Coin.'
      : null,
    requestedAdmin: false,
  };
}

export function readReturningDeviceHint(): boolean {
  try {
    return window.localStorage.getItem(AUTH_DEVICE_HINT_KEY) === 'returning';
  } catch {
    return false;
  }
}

export function markReturningDeviceHint(): void {
  try {
    window.localStorage.setItem(AUTH_DEVICE_HINT_KEY, 'returning');
  } catch {
    // Ignore storage errors cleanly
  }
}
