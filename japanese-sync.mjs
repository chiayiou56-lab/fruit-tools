import { changes, merge, normalize, progressFrom } from './japanese-progress.mjs';

const config = {
  apiKey: 'AIzaSyC--ACJtcLYPDukAiUFb5Ew1KLacynti7g',
  authDomain: 'fir-config-276df.firebaseapp.com',
  projectId: 'fir-config-276df',
  databaseURL: 'https://fir-config-276df-default-rtdb.asia-southeast1.firebasedatabase.app',
  appId: '1:668262487593:web:4469c185f7c625cde12e38'
};
const byId = id => document.getElementById(id);
const status = byId('syncStatus');
const login = byId('syncLogin');
const logout = byId('syncLogout');
const migrate = byId('syncMigrate');
const retry = byId('syncRetry');
const localKey = 'sweetjp';
const prefix = 'sweetjp.account.v1.';
let active;
let offset = 0;
let lastVersionTime = 0;

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function pending(session) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(session.queue)) {
        const record = read(key);
        if (record) session.outbox.set(key, record);
      }
    }
  } catch {
    // In-memory changes can still sync while the page remains open.
  }
  return [...session.outbox];
}

function refresh(session, switchAccount = false) {
  let entries = session.remote;
  for (const [, record] of pending(session)) entries = merge(entries, record);
  window.japaneseProgress.apply(progressFrom(entries), switchAccount);
  return entries;
}

function message(session, detail) {
  if (active === session) status.textContent = `${session.email} · ${detail}`;
}

function versionFor(entries) {
  for (const entry of Object.values(entries)) {
    lastVersionTime = Math.max(lastVersionTime, Number(entry.version.split(':')[0]));
  }
  lastVersionTime = Math.max(lastVersionTime + 1, Math.floor(Date.now() + offset));
  return `${String(lastVersionTime).padStart(16, '0')}:${crypto.randomUUID()}`;
}

function enqueue(session, record) {
  if (!Object.keys(record).length) return;
  const key = session.queue + crypto.randomUUID();
  session.outbox.set(key, record);
  if (!write(key, record)) {
    session.memoryOnly = true;
    message(session, '瀏覽器無法儲存待同步紀錄，請保持此頁開啟。');
  }
  refresh(session);
  void flush(session);
}

function databaseError(session, error) {
  if (active !== session) return;
  const denied = /permission.denied/i.test(error?.code || error?.message || '');
  message(session, denied
    ? '資料庫拒絕存取，請確認 Firebase 規則。待同步紀錄會保留。'
    : '同步暫停，待同步紀錄會保留。');
  if (session.memoryOnly) status.textContent += ' 部分紀錄只暫存在本頁。';
  retry.hidden = false;
}

let database;
let db;
const probePath = 'fruitToolsJapaneseV1/__rules_probe__';

async function verifyReadIsolation(session) {
  const publicCheck = await fetch(`${config.databaseURL}/${probePath}.json?shallow=true`, {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(10000)
  });
  if (publicCheck.ok) throw new Error('public-read');
  if (![401, 403].includes(publicCheck.status)) throw new Error('rules-check-unavailable');
  // This fixed probe UID cannot match the signed-in Google user's Firebase UID.
  if (session.uid === '__rules_probe__') throw new Error('invalid-probe-uid');
  try {
    await database.get(database.ref(db, probePath));
  } catch (error) {
    if (/permission.denied/i.test(error.code || error.message || '')) return;
    throw error;
  }
  throw new Error('cross-account-read');
}

async function connect(session) {
  if (session.checking || !session.connected) return;
  session.checking = true;
  try {
    await verifyReadIsolation(session);
    if (active === session && session.connected) listen(session);
  } catch (error) {
    if (active !== session) return;
    if (['public-read', 'cross-account-read'].includes(error.message)) {
      message(session, '資料庫允許讀取其他帳號的路徑，已暫停雲端同步。');
      retry.hidden = false;
    } else {
      databaseError(session, error);
    }
  } finally {
    session.checking = false;
  }
}

async function flush(session) {
  if (active !== session || !session.ready || !session.connected || session.flushing) return;
  const batch = pending(session);
  if (!batch.length) {
    message(session, '學習紀錄已同步');
    retry.hidden = true;
    return;
  }

  session.flushing = true;
  message(session, session.memoryOnly ? '正在同步，請保持此頁開啟' : '正在同步學習紀錄');
  let completed = false;
  try {
    const result = await database.runTransaction(session.ref, current => {
      if (active !== session) return;
      return batch.reduce((next, [, record]) => merge(next, record), merge({}, current));
    }, { applyLocally: false });
    if (active !== session || !result.committed) return;
    session.remote = merge(session.remote, result.snapshot.val());
    write(session.cache, session.remote);
    for (const [key] of batch) {
      session.outbox.delete(key);
      try { localStorage.removeItem(key); } catch {}
    }
    if (!session.outbox.size) session.memoryOnly = false;
    refresh(session);
    completed = true;
  } catch (error) {
    databaseError(session, error);
  } finally {
    session.flushing = false;
  }
  if (completed) void flush(session);
}

function listen(session) {
  session.stopValue?.();
  session.ready = false;
  session.stopValue = database.onValue(session.ref, snapshot => {
    if (active !== session) return;
    session.remote = merge(session.remote, snapshot.val());
    write(session.cache, session.remote);
    refresh(session);
    session.ready = true;
    void flush(session);
  }, error => databaseError(session, error));
}

function switchAccount(user) {
  active?.stopValue?.();
  active?.stopConnection?.();
  active = undefined;
  login.hidden = Boolean(user);
  logout.hidden = migrate.hidden = !user;
  retry.hidden = true;
  if (!user) {
    window.japaneseProgress.apply(normalize(read(localKey)), true);
    status.textContent = '使用此瀏覽器的本機紀錄。登入後可同步到其他裝置。';
    return;
  }

  const key = prefix + user.uid;
  const session = {
    uid: user.uid,
    email: user.email || 'Google 帳號',
    ref: database.ref(db, `fruitToolsJapaneseV1/${user.uid}`),
    cache: key + '.cache',
    queue: key + '.pending.',
    outbox: new Map(),
    remote: merge({}, read(key + '.cache'))
  };
  active = session;
  refresh(session, true);
  message(session, '正在連線');
  session.stopConnection = database.onValue(database.ref(db, '.info/connected'), snapshot => {
    if (active !== session) return;
    session.connected = snapshot.val() === true;
    if (session.connected) {
      void connect(session);
    } else {
      session.ready = false;
      session.stopValue?.();
      message(session, session.memoryOnly
        ? '離線，部分待同步紀錄只暫存在本頁。'
        : '離線，恢復連線後會同步。');
    }
  });
}

window.addEventListener('storage', event => {
  const session = active;
  if (!session || !event.key?.startsWith(session.queue)) return;
  // Each tab saves separate batches. Acknowledged batches are safe to retry.
  refresh(session);
  void flush(session);
});

window.japaneseProgress.save = (before, after) => {
  const session = active;
  if (!session) {
    if (!write(localKey, after)) status.textContent = '瀏覽器無法儲存本機紀錄，請先匯出備份。';
    return;
  }
  let known = session.remote;
  for (const [, record] of pending(session)) known = merge(known, record);
  enqueue(session, changes(before, after, versionFor(known)));
};

migrate.onclick = () => {
  const session = active;
  if (!session) return;
  const record = changes(normalize(null), normalize(read(localKey)), '0');
  if (!Object.keys(record).length) {
    message(session, '這台裝置沒有可合併的本機紀錄。');
    return;
  }
  if (confirm(`將此瀏覽器的本機學習紀錄合併到 ${session.email}？本機備份會保留。`)) {
    enqueue(session, record);
  }
};

retry.onclick = () => { if (active) void connect(active); };

try {
  const sdk = 'https://www.gstatic.com/firebasejs/11.10.0/';
  const [app, auth, databaseSdk] = await Promise.all([
    import(sdk + 'firebase-app.js'),
    import(sdk + 'firebase-auth.js'),
    import(sdk + 'firebase-database.js')
  ]);
  database = databaseSdk;
  const firebase = app.initializeApp(config, 'fruit-tools-japanese');
  const authentication = auth.getAuth(firebase);
  db = database.getDatabase(firebase);
  database.onValue(database.ref(db, '.info/serverTimeOffset'), snapshot => {
    offset = Number(snapshot.val()) || 0;
  });
  auth.onAuthStateChanged(authentication, switchAccount);
  login.onclick = async () => {
    login.disabled = true;
    try {
      const provider = new auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await auth.signInWithPopup(authentication, provider);
    } catch (error) {
      const details = {
        'auth/operation-not-allowed': '請在 Firebase 啟用 Google 登入。',
        'auth/unauthorized-domain': '請將此網站加入 Firebase 授權網域。',
        'auth/popup-blocked': '請允許彈出視窗，或在 Safari 或 Chrome 直接開啟此頁。',
        'auth/popup-closed-by-user': '登入視窗已關閉。'
      };
      status.textContent = details[error.code] || 'Google 登入未完成，可繼續在本機學習。';
    } finally {
      login.disabled = false;
    }
  };
  logout.onclick = async () => {
    if (active?.memoryOnly) {
      message(active, '請先完成同步或匯出備份，以保留本頁的紀錄。');
      return;
    }
    try { await auth.signOut(authentication); }
    catch { if (active) message(active, '登出未完成，請再試一次。'); }
  };
} catch {
  status.textContent = '雲端服務暫時無法載入，可繼續在本機學習。';
}
