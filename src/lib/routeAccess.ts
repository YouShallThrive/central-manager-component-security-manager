/** Keep protected queries unmounted until server-side access is confirmed. */
export function routeAccess(
  loading: boolean,
  authenticated: boolean,
  user: unknown,
) {
  if (loading || (authenticated && user === undefined)) return "loading";
  if (!authenticated) return "login";
  return user ? "authorized" : "reauthenticate";
}
