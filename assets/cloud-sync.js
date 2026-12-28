import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as fbSignOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

const MAX_PAYLOAD_BYTES = 180000; // safely below rules maxLength 200000 and Firestore 1 MiB limit
const SYNC_KEYS = ['profile', 'progress', 'flashcards', 'logs', 'chat', 'reports'];

let app = null;
let auth = null;
let db = null;
let currentUser = null;
let initialized = false;
let initError = null;
let pushTimer = null;
let pendingKeys = new Set();
let lastSyncedHashes = {};
let lastSyncedAt = '';
let syncBusy = false;

const el = (id) => document.getElementById(id);

function readJsonLocal(k, fb) {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : fb;
  } catch {
    return fb;
  }
}

function utf8Bytes(str) {
  try {
    return new TextEncoder().encode(str).length;
  } catch {
    return str.length * 2;
  }
}

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid || null,
      email: auth?.currentUser?.email || null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId || null,
      providerInfo: (auth?.currentUser?.providerData || []).map((p) => ({
        providerId: p.providerId,
        email: p.email,
      })),
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function setStatus(text, kind = '') {
  const node = el('syncStatusText');
  if (node) {
    node.textContent = text;
    node.className = 'sync-status' + (kind ? ' ' + kind : '');
  }
  const drawerSub = el('drawerSyncLabel');
  if (drawerSub) {
    if (currentUser) {
      drawerSub.textContent = currentUser.displayName || currentUser.email || 'Synced';
    } else {
      drawerSub.textContent = 'Sign in to sync';
    }
  }
}

function renderAuthUI() {
  const outBox = el('syncSignedOutBox');
  const inBox = el('syncSignedInBox');
  const drawerDot = el('drawerSyncDot');
  if (outBox) outBox.hidden = Boolean(currentUser);
  if (inBox) inBox.hidden = !currentUser;
  if (drawerDot) drawerDot.classList.toggle('online', Boolean(currentUser));

  if (currentUser) {
    const nameEl = el('syncUserName');
    const emailEl = el('syncUserEmail');
    const avatarEl = el('syncUserAvatar');
    if (nameEl) nameEl.textContent = currentUser.displayName || 'Student';
    if (emailEl) emailEl.textContent = currentUser.email || '';
    if (avatarEl) {
      if (currentUser.photoURL) {
        avatarEl.src = currentUser.photoURL;
        avatarEl.hidden = false;
      } else {
        avatarEl.hidden = true;
      }
    }
    const lastEl = el('syncLastTime');
    if (lastEl) lastEl.textContent = lastSyncedAt ? `Last synced: ${lastSyncedAt}` : 'Connected to cloud';
  }
  if (!initError && !syncBusy) {
    setStatus(currentUser ? 'Cloud sync active across devices.' : 'Using local browser storage.');
  }
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      setStatus('Cloud database offline — check connection.', 'err');
    }
    // Permission denied on /test/connection confirms Firestore is reachable and secured.
  }
}

function clampPayload(key, obj) {
  let raw = JSON.stringify(obj);
  if (utf8Bytes(raw) <= MAX_PAYLOAD_BYTES) return raw;

  // Progressively trim growing collections so writes never violate rules or 1 MiB limit.
  const copy = JSON.parse(raw);
  if (key === 'chat' && Array.isArray(copy.chatHistory)) {
    while (copy.chatHistory.length > 0 && utf8Bytes(JSON.stringify(copy)) > MAX_PAYLOAD_BYTES) {
      copy.chatHistory.shift();
    }
  } else if (key === 'logs' && Array.isArray(copy.timerLogs)) {
    while (copy.timerLogs.length > 0 && utf8Bytes(JSON.stringify(copy)) > MAX_PAYLOAD_BYTES) {
      copy.timerLogs.pop();
    }
  } else if (key === 'flashcards' && Array.isArray(copy.customCards)) {
    while (copy.customCards.length > 0 && utf8Bytes(JSON.stringify(copy)) > MAX_PAYLOAD_BYTES) {
      copy.customCards.pop();
    }
  } else if (key === 'progress' && copy.practice) {
    const pKeys = Object.keys(copy.practice);
    for (const pk of pKeys) {
      if (utf8Bytes(JSON.stringify(copy)) <= MAX_PAYLOAD_BYTES) break;
      delete copy.practice[pk];
    }
  } else if (key === 'reports' && Array.isArray(copy.aiReports)) {
    while (copy.aiReports.length > 0 && utf8Bytes(JSON.stringify(copy)) > MAX_PAYLOAD_BYTES) {
      copy.aiReports.shift();
    }
  }
  raw = JSON.stringify(copy);
  if (utf8Bytes(raw) > MAX_PAYLOAD_BYTES) {
    return JSON.stringify({});
  }
  return raw;
}

function buildLocalSlices() {
  const practice = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('class10-practice-')) {
        practice[k] = readJsonLocal(k, {});
      }
    }
  } catch {
    // ignore storage read errors
  }

  return {
    profile: {
      targetPct: Number(localStorage.getItem('class10-target-pct')) || 85,
      lang: localStorage.getItem('class10-lang') || 'en',
      theme: localStorage.getItem('theme') || document.documentElement.dataset.theme || 'light',
      examDate: localStorage.getItem('class10-exam-date') || '',
      dailyHours: Number(localStorage.getItem('class10-daily-hours')) || 3,
      studentName: String(localStorage.getItem('class10-student-name') || '').slice(0, 60),
      studyStreak: readJsonLocal('class10-streak', { count: 0, lastDate: '' }),
    },
    progress: {
      chapterStatus: readJsonLocal('class10-chapter-status', {}),
      mistakeNotes: readJsonLocal('class10-mistake-notes', {}),
      studyPlan: readJsonLocal('class10-study-plan', []),
      dailyMissions: readJsonLocal('class10-daily-missions', {}),
      practice,
    },
    flashcards: {
      customCards: readJsonLocal('class10-custom-cards', []),
      flashStatus: readJsonLocal('class10-flash-status', {}),
    },
    logs: {
      timerLogs: readJsonLocal('class10-timer-logs', []),
    },
    chat: {
      chatHistory: readJsonLocal('class10-chat-history', []).slice(-40),
    },
    reports: {
      aiReports: (typeof window.getSyncableReports === 'function' ? window.getSyncableReports() : readJsonLocal('class10-cloud-reports', [])),
    },
  };
}

function applySliceToLocal(docKey, parsed) {
  if (!parsed || typeof parsed !== 'object') return;
  try {
    if (docKey === 'profile') {
      if (parsed.targetPct) localStorage.setItem('class10-target-pct', String(Number(parsed.targetPct) || 85));
      if (parsed.lang) localStorage.setItem('class10-lang', String(parsed.lang));
      if (parsed.theme === 'dark' || parsed.theme === 'light') localStorage.setItem('theme', parsed.theme);
      if (typeof parsed.examDate === 'string') localStorage.setItem('class10-exam-date', parsed.examDate);
      if (parsed.dailyHours) localStorage.setItem('class10-daily-hours', String(Number(parsed.dailyHours) || 3));
      if (typeof parsed.studentName === 'string') localStorage.setItem('class10-student-name', parsed.studentName.slice(0, 60));
      if (parsed.studyStreak && typeof parsed.studyStreak === 'object') {
        const localStreak = readJsonLocal('class10-streak', { count: 0, lastDate: '' });
        const useCloud = (parsed.studyStreak.lastDate || '') >= (localStreak.lastDate || '');
        if (useCloud) localStorage.setItem('class10-streak', JSON.stringify(parsed.studyStreak));
      }
    } else if (docKey === 'progress') {
      if (parsed.chapterStatus && typeof parsed.chapterStatus === 'object') {
        const merged = { ...readJsonLocal('class10-chapter-status', {}), ...parsed.chapterStatus };
        localStorage.setItem('class10-chapter-status', JSON.stringify(merged));
      }
      if (parsed.mistakeNotes && typeof parsed.mistakeNotes === 'object') {
        const merged = { ...readJsonLocal('class10-mistake-notes', {}), ...parsed.mistakeNotes };
        localStorage.setItem('class10-mistake-notes', JSON.stringify(merged));
      }
      if (Array.isArray(parsed.studyPlan) && parsed.studyPlan.length) {
        localStorage.setItem('class10-study-plan', JSON.stringify(parsed.studyPlan));
      }
      if (parsed.dailyMissions && typeof parsed.dailyMissions === 'object') {
        const mergedMissions = { ...readJsonLocal('class10-daily-missions', {}), ...parsed.dailyMissions };
        localStorage.setItem('class10-daily-missions', JSON.stringify(mergedMissions));
      }
      if (parsed.practice && typeof parsed.practice === 'object') {
        for (const [k, v] of Object.entries(parsed.practice)) {
          if (k.startsWith('class10-practice-') && v && typeof v === 'object') {
            localStorage.setItem(k, JSON.stringify(v));
          }
        }
      }
    } else if (docKey === 'flashcards') {
      if (Array.isArray(parsed.customCards)) {
        localStorage.setItem('class10-custom-cards', JSON.stringify(parsed.customCards));
      }
      if (parsed.flashStatus && typeof parsed.flashStatus === 'object') {
        const merged = { ...readJsonLocal('class10-flash-status', {}), ...parsed.flashStatus };
        localStorage.setItem('class10-flash-status', JSON.stringify(merged));
      }
    } else if (docKey === 'logs') {
      if (Array.isArray(parsed.timerLogs)) {
        localStorage.setItem('class10-timer-logs', JSON.stringify(parsed.timerLogs));
      }
    } else if (docKey === 'chat') {
      if (Array.isArray(parsed.chatHistory)) {
        localStorage.setItem('class10-chat-history', JSON.stringify(parsed.chatHistory));
      }
    } else if (docKey === 'reports') {
      if (Array.isArray(parsed.aiReports)) {
        localStorage.setItem('class10-cloud-reports', JSON.stringify(parsed.aiReports));
      }
    }
  } catch {
    // ignore storage quota issues
  }
}

async function ensureParentAccount(user) {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = String(user.displayName || user.email?.split('@')[0] || 'Student').slice(0, 120);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        displayName,
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.displayName !== displayName) {
      await updateDoc(ref, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function pullNow({ silent = false } = {}) {
  if (!currentUser || !db) return;
  syncBusy = true;
  if (!silent) setStatus('Pulling latest progress from cloud…');
  const colPath = `users/${currentUser.uid}/sync`;
  try {
    await ensureParentAccount(currentUser);
    const snap = await getDocs(query(collection(db, colPath), limit(10)));
    if (snap.empty) {
      // Brand new cloud account: seed Firestore with current browser state
      await pushNow(SYNC_KEYS, { force: true, skipBusy: true });
      return;
    }

    const foundKeys = new Set();
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (!SYNC_KEYS.includes(docSnap.id) || typeof d?.payload !== 'string') return;
      foundKeys.add(docSnap.id);
      lastSyncedHashes[docSnap.id] = d.payload;
      try {
        applySliceToLocal(docSnap.id, JSON.parse(d.payload));
      } catch {
        // ignore malformed payload
      }
    });

    if (typeof window.applySyncedState === 'function') {
      window.applySyncedState();
    }

    // Upload any slice not yet present in cloud
    const missing = SYNC_KEYS.filter((k) => !foundKeys.has(k));
    if (missing.length) {
      await pushNow(missing, { force: true, skipBusy: true });
    }

    lastSyncedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setStatus('Synced with cloud.', 'ok');
    renderAuthUI();
  } catch (error) {
    setStatus(formatFriendlySyncError(error), 'err');
    handleFirestoreError(error, OperationType.LIST, colPath);
  } finally {
    syncBusy = false;
  }
}

async function pushNow(keys = SYNC_KEYS, { force = false, skipBusy = false } = {}) {
  if (!currentUser || !db) return;
  if (!skipBusy) {
    syncBusy = true;
    setStatus('Saving progress to cloud…');
  }
  const slices = buildLocalSlices();
  let written = 0;

  try {
    await ensureParentAccount(currentUser);
    for (const key of keys) {
      if (!SYNC_KEYS.includes(key)) continue;
      const payload = clampPayload(key, slices[key]);
      if (!force && lastSyncedHashes[key] === payload) continue;

      const docPath = `users/${currentUser.uid}/sync/${key}`;
      const ref = doc(db, 'users', currentUser.uid, 'sync', key);
      try {
        if (lastSyncedHashes[key] !== undefined) {
          await updateDoc(ref, {
            schemaVersion: 1,
            payload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: currentUser.uid,
            docKey: key,
            schemaVersion: 1,
            payload,
            updatedAt: serverTimestamp(),
          });
        }
        lastSyncedHashes[key] = payload;
        written++;
      } catch (err) {
        // If updateDoc failed because remote doc doesn't exist yet, fall back to setDoc once.
        if (String(err?.code || '').includes('not-found')) {
          await setDoc(ref, {
            ownerId: currentUser.uid,
            docKey: key,
            schemaVersion: 1,
            payload,
            updatedAt: serverTimestamp(),
          });
          lastSyncedHashes[key] = payload;
          written++;
        } else {
          handleFirestoreError(err, OperationType.WRITE, docPath);
        }
      }
    }
    lastSyncedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setStatus(written > 0 ? 'All changes saved to cloud.' : 'Already up to date.', 'ok');
    renderAuthUI();
  } catch (error) {
    setStatus(formatFriendlySyncError(error), 'err');
    throw error;
  } finally {
    if (!skipBusy) syncBusy = false;
  }
}

function schedulePush(key) {
  if (!currentUser || !db) return;
  if (key && SYNC_KEYS.includes(key)) pendingKeys.add(key);
  else SYNC_KEYS.forEach((k) => pendingKeys.add(k));

  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    const keys = [...pendingKeys];
    pendingKeys.clear();
    pushNow(keys.length ? keys : SYNC_KEYS).catch(() => {});
  }, 1500);
}

function formatFriendlySyncError(error) {
  const msg = String(error?.message || error || '');
  if (msg.includes('Quota exceeded')) {
    return 'Daily cloud sync quota reached. Resets midnight Pacific; your data stays saved in this browser.';
  }
  if (msg.includes('popup-closed-by-user')) {
    return 'Sign-in popup closed before finishing.';
  }
  if (msg.includes('popup-blocked')) {
    return 'Browser blocked the sign-in popup. Please allow popups and retry.';
  }
  return 'Cloud sync error — your data is still saved in this browser.';
}

async function signIn() {
  if (!auth) {
    setStatus('Cloud sync is still initializing…');
    return;
  }
  try {
    setStatus('Opening Google sign-in…');
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  } catch (error) {
    setStatus(formatFriendlySyncError(error), 'err');
  }
}

async function signOut() {
  if (!auth) return;
  clearTimeout(pushTimer);
  pendingKeys.clear();
  lastSyncedHashes = {};
  lastSyncedAt = '';
  try {
    await fbSignOut(auth);
    setStatus('Signed out. Local copy kept in this browser.');
  } catch (error) {
    setStatus(formatFriendlySyncError(error), 'err');
  }
}

function bindUI() {
  const signInBtn = el('syncSignInBtn');
  const signOutBtn = el('syncSignOutBtn');
  const syncNowBtn = el('syncNowBtn');
  const drawerSyncBtn = el('drawerSyncBtn');

  if (signInBtn) signInBtn.onclick = () => signIn();
  if (signOutBtn) signOutBtn.onclick = () => signOut();
  if (syncNowBtn) syncNowBtn.onclick = () => pushNow(SYNC_KEYS, { force: true }).catch(() => {});
  if (drawerSyncBtn) {
    drawerSyncBtn.onclick = () => {
      if (typeof window.openBackupHub === 'function') window.openBackupHub();
    };
  }
}

async function initFirebase() {
  bindUI();
  try {
    const res = await fetch('/firebase-applet-config.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('Firebase config unavailable');
    const cfg = await res.json();
    if (!cfg?.projectId || !cfg?.firestoreDatabaseId) {
      throw new Error('Incomplete Firebase configuration');
    }
    app = initializeApp(cfg);
    auth = getAuth(app);
    db = getFirestore(app, cfg.firestoreDatabaseId);
    initialized = true;

    await testConnection();

    onAuthStateChanged(auth, async (user) => {
      currentUser = user;
      lastSyncedHashes = {};
      renderAuthUI();
      if (user) {
        await pullNow({ silent: true }).catch(() => {});
      }
    });
  } catch (err) {
    initError = err;
    setStatus('Cloud sync unavailable (offline mode active).', 'err');
  }
}

window.cloudSync = {
  isReady: () => initialized,
  getUser: () => currentUser,
  signIn,
  signOut,
  pushNow: () => pushNow(SYNC_KEYS, { force: true }),
  pullNow: () => pullNow({ silent: false }),
  schedulePush,
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initFirebase);
} else {
  initFirebase();
}
