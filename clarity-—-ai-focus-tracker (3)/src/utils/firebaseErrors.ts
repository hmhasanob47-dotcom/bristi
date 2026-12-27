export interface ActionableFirebaseError {
  title: string;
  message: string;
  actionLabel?: string;
  actionUrl?: string;
  showCopyHost?: boolean;
  expandSetupGuide?: boolean;
}

export const FIREBASE_PROJECT_ID = 'camera-50236';

export const FIREBASE_CONSOLE_URLS = {
  authProviders: `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`,
  authSettings: `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`,
  firestoreRules: `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/rules`,
} as const;

export function extractFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  const text = err instanceof Error ? err.message : String(err ?? '');
  const match = text.match(/auth\/[a-z0-9-]+|permission-denied|unavailable|failed-precondition/i);
  return match ? match[0].toLowerCase() : '';
}

export function formatAdminAuthError(
  err: unknown,
  hostname: string = '',
): ActionableFirebaseError {
  const code = extractFirebaseErrorCode(err);

  if (code === 'auth/configuration-not-found') {
    return {
      title: 'Firebase Authentication is not enabled yet',
      message: `Open Firebase Console for project ${FIREBASE_PROJECT_ID}, click Get Started under Authentication, and enable Google and/or Email/Password sign-in.`,
      actionLabel: 'Enable Authentication',
      actionUrl: FIREBASE_CONSOLE_URLS.authProviders,
      expandSetupGuide: true,
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      title: 'Sign-in provider is disabled',
      message: `Enable Google and/or Email/Password inside Authentication → Sign-in method for project ${FIREBASE_PROJECT_ID}.`,
      actionLabel: 'Open Sign-in Providers',
      actionUrl: FIREBASE_CONSOLE_URLS.authProviders,
      expandSetupGuide: true,
    };
  }

  if (code === 'auth/unauthorized-domain') {
    const domain = hostname || 'your app domain';
    return {
      title: 'Domain is not authorized for sign-in',
      message: `Add "${domain}" under Authentication → Settings → Authorized domains in project ${FIREBASE_PROJECT_ID}.`,
      actionLabel: 'Open Authorized Domains',
      actionUrl: FIREBASE_CONSOLE_URLS.authSettings,
      showCopyHost: Boolean(hostname),
      expandSetupGuide: true,
    };
  }

  if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user') {
    return {
      title: 'Sign-in popup was blocked or closed',
      message: 'Allow browser popups for this site and try again, or sign in with Email/Password below.',
    };
  }

  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return {
      title: 'Invalid email or password',
      message: `Verify this user exists under Authentication → Users in project ${FIREBASE_PROJECT_ID}.`,
    };
  }

  return {
    title: 'Admin sign-in failed',
    message: err instanceof Error ? err.message : 'Unable to sign in with Firebase Authentication.',
    expandSetupGuide: true,
  };
}

export function formatFirestoreError(err: unknown): ActionableFirebaseError {
  const code = extractFirebaseErrorCode(err);
  if (code === 'permission-denied') {
    return {
      title: 'Firestore security rules are blocking access',
      message: `Copy the rules from the setup guide below and publish them under Firestore → Rules in project ${FIREBASE_PROJECT_ID}.`,
      actionLabel: 'Open Firestore Rules',
      actionUrl: FIREBASE_CONSOLE_URLS.firestoreRules,
      expandSetupGuide: true,
    };
  }
  return {
    title: 'Firestore connection error',
    message: err instanceof Error ? err.message : 'Unable to reach Cloud Firestore.',
    actionLabel: 'Open Firestore Rules',
    actionUrl: FIREBASE_CONSOLE_URLS.firestoreRules,
    expandSetupGuide: true,
  };
}
