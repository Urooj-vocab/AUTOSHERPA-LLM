// utils/slotStore.js
/**
 * Simple slot/session tracker.
 * Default: in-memory store with TTL.
 * Later we can plug Redis or DB.
 */
class SlotStore {
  constructor() {
    this.sessions = new Map(); // key = phone number
    this.ttlMinutes = 15;
  }

  _now() {
    return Date.now();
  }

  _expired(session) {
    if (!session.lastSeen) return true;
    const age = (this._now() - session.lastSeen) / (1000 * 60);
    return age > this.ttlMinutes;
  }

  _ensure(phone) {
    let sess = this.sessions.get(phone);
    if (!sess || this._expired(sess)) {
      sess = { slots: {}, flow: null, step: null, stack: [], lastSeen: this._now() };
      this.sessions.set(phone, sess);
    }
    return sess;
  }

  get(phone) {
    return this._ensure(phone);
  }

  set(phone, patch = {}) {
    const sess = this._ensure(phone);
    sess.lastSeen = this._now();
    Object.assign(sess, patch);
    this.sessions.set(phone, sess);
    return sess;
  }

  updateSlots(phone, newSlots = {}) {
    const sess = this._ensure(phone);
    sess.lastSeen = this._now();
    const existing = sess.slots || {};
    for (const [k, v] of Object.entries(newSlots || {})) {
      // avoid overwriting existing values with undefined or null
      if (v !== undefined && v !== null) {
        existing[k] = v;
      }
    }
    sess.slots = existing;
    this.sessions.set(phone, sess);
    return sess.slots;
  }

  clear(phone) {
    this.sessions.delete(phone);
  }
}

const slotStore = new SlotStore();
module.exports = slotStore;
