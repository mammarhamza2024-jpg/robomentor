import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSignedOutRedirectUrl,
  canAccessWorkspace,
  getAuthGateStatus,
} from './authGate';

test('denies workspace access while auth state is still loading', () => {
  assert.equal(getAuthGateStatus({ authReady: false, user: null }), 'checking');
  assert.equal(canAccessWorkspace({ authReady: false, user: null }), false);
  assert.equal(
    canAccessWorkspace({
      authReady: false,
      user: { uid: 'u1', emailVerified: true },
    }),
    false
  );
});

test('denies workspace access when signed out or unverified', () => {
  assert.equal(getAuthGateStatus({ authReady: true, user: null }), 'signed-out');
  assert.equal(canAccessWorkspace({ authReady: true, user: null }), false);

  assert.equal(
    getAuthGateStatus({
      authReady: true,
      user: { uid: 'u1', emailVerified: false },
    }),
    'unverified'
  );
  assert.equal(
    canAccessWorkspace({
      authReady: true,
      user: { uid: 'u1', emailVerified: false },
    }),
    false
  );
});

test('grants workspace access only when auth is ready and email is verified', () => {
  assert.equal(
    getAuthGateStatus({
      authReady: true,
      user: { uid: 'u1', emailVerified: true },
    }),
    'authenticated'
  );
  assert.equal(
    canAccessWorkspace({
      authReady: true,
      user: { uid: 'u1', emailVerified: true },
    }),
    true
  );
});

test('buildSignedOutRedirectUrl resets deep paths and hashes to root home screen', () => {
  assert.equal(
    buildSignedOutRedirectUrl('https://example.com/workspace#catalog-project-42'),
    'https://example.com/'
  );
  assert.equal(
    buildSignedOutRedirectUrl('http://localhost:3000/?view=lab#section'),
    'http://localhost:3000/'
  );
});
