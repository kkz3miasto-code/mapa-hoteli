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
  function watch(coll, cb, onErr) {
    const u = db.collection(coll).onSnapshot(s => {
      const m = {}; s.forEach(d => { m[d.id] = d.data(); }); cb(m);
    }, e => onErr && onErr(e));
    subs.push(u); return u;
  }
  const get = async (coll, id) => { const d = await db.collection(coll).doc(id).get(); return d.exists ? d.data() : null; };
  const set = (coll, id, data, merge = true) => db.collection(coll).doc(id).set(data, { merge });
  const del = (coll, id) => db.collection(coll).doc(id).delete();
  return { init, onAuth, signIn, signOut, watch, get, set, del, get user() { return user; } };
})();
