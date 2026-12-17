import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  where,
  limit,
} from 'firebase/firestore';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let appInstance = null;
let dbInstance = null;
let initPromise = null;
let connectionTested = false;

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: null,
      email: null,
      emailVerified: null,
      isAnonymous: null,
      tenantId: null,
      providerInfo: [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(db) {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function initFirestoreClient() {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const res = await fetch('./firebase-applet-config.json', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Unable to load Firebase config (${res.status})`);
    }
    const firebaseConfig = await res.json();
    appInstance = getApps().length ? getApp() : initializeApp(firebaseConfig);
    dbInstance = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId);
    if (typeof window !== 'undefined') {
      testConnection(dbInstance);
    }
    return dbInstance;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export async function fetchStoreCatalogFromFirestore() {
  const db = await initFirestoreClient();

  let packages = [];
  const packagesPath = 'packages';
  try {
    const q = query(collection(db, packagesPath), where('active', '==', true), limit(30));
    const snap = await getDocs(q);
    packages = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => Number(a.sort_order ?? 999) - Number(b.sort_order ?? 999));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, packagesPath);
  }

  let paymentNumbers = null;
  const configPath = 'store_config/payment';
  try {
    const cfgSnap = await getDoc(doc(db, 'store_config', 'payment'));
    if (cfgSnap.exists()) {
      const cfg = cfgSnap.data() || {};
      const bkash = String(cfg.bkash || '').trim();
      const nagad = String(cfg.nagad || '').trim();
      if (bkash || nagad) {
        paymentNumbers = { bkash, nagad };
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, configPath);
  }

  return {
    packages,
    payment_numbers: paymentNumbers,
  };
}
