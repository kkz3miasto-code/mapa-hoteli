// Thin wrapper over Firebase (compat SDK): Google sign-in + Firestore with live updates.
const Cloud = (() => {
  'use strict';
  let auth, db, user = null;
  const subs = [];

  function init(config) {
    firebase.initializeApp(config);
    auth = firebase.auth();
    db = firebase.firestore();
    try { db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch { /* not supported */ }
  }
  function onAuth(cb) {
    auth.getRedirectResult().catch(() => {});
    auth.onAuthStateChanged(u => {
      user = u ? { uid: u.uid, email: (u.email || '').toLowerCase(), name: u.displayName || '', photo: u.photoURL || '' } : null;
      cb(user);
    });
  }
  async function signIn() {
    const p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    try { await auth.signInWithPopup(p); }
    catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) return auth.signInWithRedirect(p);
      throw e;
    }
  }
  function signOut() { subs.splice(0).forEach(u => u()); return auth.signOut(); }
  // A Firestore listener stops for good after an error (expired sign-in, network drop), so it is
  // started again with growing pauses; otherwise the family's new hotels stop arriving until a reload.
  function watch(coll, cb, onErr) {
    let unsub = null, stopped = false, wait = 2000;
    const start = () => {
      if (stopped || !user) return;
      unsub = db.collection(coll).onSnapshot(s => {
        wait = 2000; const m = {}; s.forEach(d => { m[d.id] = d.data(); }); cb(m);
      }, e => { onErr && onErr(e); unsub = null; setTimeout(start, wait); wait = Math.min(wait * 2, 60000); });
    };
    start();
    const stop = () => { stopped = true; unsub && unsub(); };
    subs.push(stop); return stop;
  }
  const get = async (coll, id) => { const d = await db.collection(coll).doc(id).get(); return d.exists ? d.data() : null; };
  const set = (coll, id, data, merge = true) => db.collection(coll).doc(id).set(data, { merge });
  const del = (coll, id) => db.collection(coll).doc(id).delete();
  return { init, onAuth, signIn, signOut, watch, get, set, del, get user() { return user; } };
})();
