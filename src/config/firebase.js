// ## Firebase 初始化、Auth 與 Firestore 匯出
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  // apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  // authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  // projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  // storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  // messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  // appId: import.meta.env.VITE_FIREBASE_APP_ID
  
  apiKey: "AIzaSyDUCtpNYzF4dAgsK5HVmTU3xdmFGZqFUc8",
  authDomain: "stock-trade-tracker-59c89.firebaseapp.com",
  projectId: "stock-trade-tracker-59c89",
  storageBucket: "stock-trade-tracker-59c89.firebasestorage.app",
  messagingSenderId: "644842497477",
  appId: "1:644842497477:web:251a9e2c97b8513b7d57ac",
  measurementId: "G-JJJTRR0GFF"
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.apiKey !== 'YOUR_API_KEY'
);

let app = null;
let auth = null;
let db = null;

if (isFirebaseConfigured) {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
  } catch (error) {
    console.error('Firebase 初始化失敗:', error);
  }
}

export const APP_ID = 'stock-trade-tracker-5users';
export { firebaseConfig, app, auth, db };