import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  where,
  limit,
} from 'firebase/firestore';

export const LINKED_API_DATABASE_ID = 'ai-studio-4f66cd44-8eaa-45f9-b5e0-b5609ea4d5eb';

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
let linkedDbInstance = null;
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
  if (dbInstance) {
    return { db: dbInstance, linkedDb: linkedDbInstance };
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const res = await fetch('./firebase-applet-config.json', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Unable to load Firebase config (${res.status})`);
    }
    const firebaseConfig = await res.json();
    appInstance = getApps().length ? getApp() : initializeApp(firebaseConfig);
    dbInstance = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId);
    linkedDbInstance =
      firebaseConfig.firestoreDatabaseId === LINKED_API_DATABASE_ID
        ? dbInstance
        : getFirestore(appInstance, LINKED_API_DATABASE_ID);

    if (typeof window !== 'undefined') {
      testConnection(dbInstance);
    }
    return { db: dbInstance, linkedDb: linkedDbInstance };
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

async function readStoreCatalogFromDb(targetDb, throwFormattedError = true) {
  let packages = [];
  const packagesPath = 'packages';
  try {
    const q = query(collection(targetDb, packagesPath), where('active', '==', true), limit(30));
    const snap = await getDocs(q);
    packages = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => Number(a.sort_order ?? 999) - Number(b.sort_order ?? 999));
  } catch (error) {
    if (throwFormattedError) {
      handleFirestoreError(error, OperationType.LIST, packagesPath);
    }
  }

  let paymentNumbers = null;
  const configPath = 'store_config/payment';
  try {
    const cfgSnap = await getDoc(doc(targetDb, 'store_config', 'payment'));
    if (cfgSnap.exists()) {
      const cfg = cfgSnap.data() || {};
      const bkash = String(cfg.bkash || '').trim();
      const nagad = String(cfg.nagad || '').trim();
      if (bkash || nagad) {
        paymentNumbers = { bkash, nagad };
      }
    }
  } catch (error) {
    if (throwFormattedError) {
      handleFirestoreError(error, OperationType.GET, configPath);
    }
  }

  return { packages, payment_numbers: paymentNumbers };
}

export async function fetchStoreCatalogFromFirestore() {
  const { db, linkedDb } = await initFirestoreClient();
  const primary = await readStoreCatalogFromDb(db, true);

  if (
    linkedDb &&
    linkedDb !== db &&
    (primary.packages.length === 0 || !primary.payment_numbers)
  ) {
    const secondary = await readStoreCatalogFromDb(linkedDb, false);
    return {
      packages: primary.packages.length > 0 ? primary.packages : secondary.packages,
      payment_numbers: primary.payment_numbers || secondary.payment_numbers,
    };
  }

  return primary;
}

export async function subscribeStoreCatalog(onUpdate) {
  const { db } = await initFirestoreClient();
  const q = query(collection(db, 'packages'), where('active', '==', true), limit(30));

  const unsubPackages = onSnapshot(
    q,
    (snap) => {
      const packages = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => Number(a.sort_order ?? 999) - Number(b.sort_order ?? 999));
      onUpdate({ packages });
    },
    (error) => {
      console.error('Firestore Store packages listener error:', error);
    }
  );

  const unsubConfig = onSnapshot(
    doc(db, 'store_config', 'payment'),
    (cfgSnap) => {
      if (cfgSnap.exists()) {
        const cfg = cfgSnap.data() || {};
        const bkash = String(cfg.bkash || '').trim();
        const nagad = String(cfg.nagad || '').trim();
        onUpdate({ payment_numbers: bkash || nagad ? { bkash, nagad } : null });
      }
    },
    (error) => {
      console.error('Firestore Store config listener error:', error);
    }
  );

  return () => {
    unsubPackages();
    unsubConfig();
  };
}
