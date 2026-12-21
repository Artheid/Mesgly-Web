import { initializeApp, getApps } from 'firebase/app';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  collection,
  query,
  where,
  getDocs,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

let dbInstance = null;
let initPromise = null;

export async function initFirestoreClient() {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
      const db = firebaseConfig.firestoreDatabaseId
        ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
        : getFirestore(app);
      dbInstance = db;

      // Connectivity probe aligned with firestore.rules (/test/connection)
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch {
        // Offline or unreachable Firestore probe should not block app boot
      }

      return db;
    } catch {
      return null;
    }
  })();

  return initPromise;
}

export async function fetchStoreCatalogFromFirestore() {
  const db = await initFirestoreClient();
  if (!db) {
    return { packages: [], payment: {} };
  }

  let packages = [];
  let payment = {};

  try {
    const q = query(collection(db, 'packages'), where('active', '==', true));
    const snap = await getDocs(q);
    packages = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => Number(a.sort_order ?? 999) - Number(b.sort_order ?? 999));
  } catch {
    packages = [];
  }

  try {
    const paySnap = await getDoc(doc(db, 'store_config', 'payment'));
    if (paySnap.exists()) {
      const data = paySnap.data() || {};
      payment = {
        bkash: data.bkash || '',
        nagad: data.nagad || '',
      };
    }
  } catch {
    payment = {};
  }

  return { packages, payment };
}
