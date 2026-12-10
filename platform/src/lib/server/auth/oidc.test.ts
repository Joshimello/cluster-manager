import { describe, expect, it } from 'vitest';

import { identityFromClaims, parseFlowState, readOidcSettings } from './oidc';

describe('IGVI sign-in', () => {
  it('requires all three settings', () => {
    expect(readOidcSettings({ OIDC_ISSUER: 'https://auth.example/', OIDC_CLIENT_ID: 'id' })).toBe(
      null
    );
    expect(
      readOidcSettings({
        OIDC_ISSUER: 'https://auth.example/application/o/cm/',
        OIDC_CLIENT_ID: ' id ',
        OIDC_CLIENT_SECRET: 'secret'
      })
    ).toMatchObject({ clientId: 'id', clientSecret: 'secret' });
  });

  it('maps claims to an identity with sensible fallbacks', () => {
    expect(
      identityFromClaims({ sub: 'abc', preferred_username: '112062500', name: '  Jane   Doe ' })
    ).toEqual({ subject: 'abc', username: '112062500', displayName: 'Jane Doe' });
    expect(identityFromClaims({ sub: 'abc' })).toEqual({
      subject: 'abc',
      username: 'abc',
      displayName: 'abc'
    });
    expect(identityFromClaims({ sub: 'abc', name: 'x'.repeat(200) }).displayName).toHaveLength(120);
    expect(() => identityFromClaims({ preferred_username: 'nobody' })).toThrow('subject');
  });

  it('accepts only well-formed flow cookies', () => {
    const flow = { state: 's', nonce: 'n', codeVerifier: 'v' };
    expect(parseFlowState(JSON.stringify(flow))).toEqual(flow);
    expect(parseFlowState(undefined)).toBeNull();
    expect(parseFlowState('not json')).toBeNull();
    expect(parseFlowState(JSON.stringify({ state: 's', nonce: 1, codeVerifier: 'v' }))).toBeNull();
  });
});
