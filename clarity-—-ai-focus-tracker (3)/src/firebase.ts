import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

/**
 * User-supplied Firebase project configuration (camera-50236).
 * Only WebRTC signaling metadata (SDP offers/answers & ICE candidates) is stored
 * in Firestore — live video streams directly peer-to-peer over WebRTC.
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyDyzuJPQtokQYndKTj1RT9zZUnljLF59g4',
  authDomain: 'camera-50236.firebaseapp.com',
  projectId: 'camera-50236',
  storageBucket: 'camera-50236.firebasestorage.app',
  messagingSenderId: '501153296544',
  appId: '1:501153296544:web:908c96d05ca6b2845799c5',
  measurementId: 'G-17YZQKV6C7',
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

export async function adminSignInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const res = await signInWithPopup(auth, provider);
  return res.user;
}

export async function adminSignInWithEmail(email: string, password: string): Promise<User> {
  const res = await signInWithEmailAndPassword(auth, email.trim(), password);
  return res.user;
}

export async function adminSignOut(): Promise<void> {
  await firebaseSignOut(auth);
}

export const RECOMMENDED_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Only allow your admin account UID to list, view, answer, and manage live sessions.
    function isAdmin() {
      return request.auth != null
        && request.auth.uid == 'Q7FT55Y1VFXMAPixlqBcAQZvDA62';
    }

    match /cameraSessions/{sessionId} {
      // Any consenting participant can register a live camera session
      allow create: if request.resource.data.status == 'waiting'
        && request.resource.data.participantName is string
        && request.resource.data.participantName.size() <= 60;
      allow get: if true;
      allow list: if isAdmin();
      allow update: if isAdmin() || (
        request.resource.data.diff(resource.data).affectedKeys()
          .hasOnly(['status', 'endedAtMs', 'lastHeartbeatMs', 'viewerCount'])
      );
      allow delete: if isAdmin();

      // Per-viewer WebRTC signaling (supports multiple admins, refresh & reconnect)
      match /viewers/{viewerId} {
        allow create: if isAdmin()
          && request.resource.data.status == 'requested';
        allow read: if true;
        allow update: if isAdmin() || (
          request.resource.data.diff(resource.data).affectedKeys()
            .hasOnly(['offer', 'status', 'offeredAtMs', 'closedAtMs'])
        );
        allow delete: if isAdmin();

        match /offerCandidates/{candidateId} {
          allow create: if true;
          allow read: if isAdmin();
          allow delete: if isAdmin();
        }
        match /answerCandidates/{candidateId} {
          allow create: if isAdmin();
          allow read: if true;
          allow delete: if isAdmin();
        }
      }
    }
  }
}`;
