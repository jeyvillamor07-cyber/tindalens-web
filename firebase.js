// The only file that talks to the Firebase SDK (loaded from Google's CDN).
import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, sendPasswordResetEmail, verifyPasswordResetCode, confirmPasswordReset,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, collection, getDoc, getDocs, setDoc, updateDoc, onSnapshot,
  query, where, orderBy, limit, runTransaction, writeBatch,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './config.js';
import { extras } from './extras.js';

export const configured = !String(firebaseConfig.apiKey).startsWith('PASTE');
export const app = configured ? initializeApp(firebaseConfig) : null;

// App Check (spam / abuse protection): proves requests come from this website.
// Runs in "monitor" mode until enforced in the Firebase console — do NOT enforce
// Firestore while the phone app (REST) is in use, or the phone will be blocked.
if (configured && extras.appCheckSiteKey) {
  try {
    const ac = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js');
    ac.initializeAppCheck(app, { provider: new ac.ReCaptchaV3Provider(extras.appCheckSiteKey), isTokenAutoRefreshEnabled: true });
  } catch (e) { console.warn('App Check not started', e); }
}
export const auth = configured ? getAuth(app) : null;
export const db = configured ? getFirestore(app) : null;

/** Creates a sign-in account without signing the owner out (a second app instance). */
export async function createAccountAside(email, password) {
  const second = initializeApp(firebaseConfig, 'add-user-' + Date.now());
  try {
    const cred = await createUserWithEmailAndPassword(getAuth(second), email, password);
    return cred.user.uid;
  } finally {
    await deleteApp(second);
  }
}

export {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, sendPasswordResetEmail, verifyPasswordResetCode, confirmPasswordReset,
  doc, collection, getDoc, getDocs, setDoc, updateDoc, onSnapshot, query, where, orderBy, limit, runTransaction, writeBatch,
};

/** Google Analytics — started only after the user accepts (see consent.js). */
let analyticsOn = false;
export async function startAnalytics() {
  if (analyticsOn || !configured || !extras.measurementId) return;
  analyticsOn = true;
  try {
    const an = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js');
    if (await an.isSupported()) an.getAnalytics(initializeApp({ ...firebaseConfig, measurementId: extras.measurementId }, 'analytics'));
  } catch (e) { console.warn('Analytics not started', e); }
}
