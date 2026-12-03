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

export const configured = !String(firebaseConfig.apiKey).startsWith('PASTE');
export const app = configured ? initializeApp(firebaseConfig) : null;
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
