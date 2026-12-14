/** Identity always comes from signature verification, never from a supplied email. */
export function accessTokenFromRequest(request: Request): string {
  const assertion = request.headers.get('cf-access-jwt-assertion');
  if (assertion) return assertion.trim();
  const cookies = (request.headers.get('cookie') ?? '').split(';');
  const matches = cookies.map(value => value.trim()).filter(value => value.startsWith('CF_Authorization='));
  // Ambiguous cookies fail closed instead of depending on proxy/parser order.
  if (matches.length !== 1) return '';
  return matches[0].slice('CF_Authorization='.length);
}
