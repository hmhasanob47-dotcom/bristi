import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFirebaseErrorCode,
  formatAdminAuthError,
  formatFirestoreError,
} from './firebaseErrors';

test('extracts Firebase error codes from code field and message strings', () => {
  assert.equal(
    extractFirebaseErrorCode({ code: 'auth/configuration-not-found' }),
    'auth/configuration-not-found',
  );
  assert.equal(
    extractFirebaseErrorCode(new Error('Firebase: Error (auth/unauthorized-domain).')),
    'auth/unauthorized-domain',
  );
  assert.equal(
    extractFirebaseErrorCode(new Error('Missing or insufficient permissions (permission-denied)')),
    'permission-denied',
  );
});

test('formats actionable admin auth and firestore errors cleanly', () => {
  const cfg = formatAdminAuthError({ code: 'auth/configuration-not-found' });
  assert.equal(cfg.title, 'Firebase Authentication is not enabled yet');
  assert.equal(cfg.expandSetupGuide, true);
  assert.ok(cfg.actionUrl?.includes('camera-50236'));

  const dom = formatAdminAuthError(
    { code: 'auth/unauthorized-domain' },
    'example.run.app',
  );
  assert.equal(dom.showCopyHost, true);
  assert.ok(dom.message.includes('example.run.app'));

  const fs = formatFirestoreError({ code: 'permission-denied' });
  assert.equal(fs.title, 'Firestore security rules are blocking access');
  assert.ok(fs.actionUrl?.includes('firestore/rules'));
});
