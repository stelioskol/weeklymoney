/* Money is calculated in integer cents. The existing expenses-v1 format is retained. */
(function (root) {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const monthKey = d => dateKey(d).slice(0, 7);
  const cents = n => Math.round(Number(n) * 100);
  const validMoney = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && Number.isSafeInteger(cents(n));
  function migrate(raw, today) {
    if (raw === null) return { version: 2, cat: [], inc: 0, goal: 0, x: {}, incomeByMonth: {} };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !raw.x || typeof raw.x !== 'object' || Array.isArray(raw.x)) throw new Error('Invalid stored data');
    const state = JSON.parse(JSON.stringify(raw));
    for (const [key, entries] of Object.entries(state.x)) {
      const d = new Date(`${key}T12:00:00`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number.isNaN(d.getTime()) || dateKey(d) !== key || !Array.isArray(entries)) throw new Error('Invalid stored day');
      for (const e of entries) {
        if (!e || typeof e.id !== 'string' || !validMoney(e.p) || !Number.isSafeInteger(e.q) || e.q < 1 || !Number.isSafeInteger(cents(e.p) * e.q)) throw new Error('Invalid stored expense');
      }
    }
    if (state.version === 2) {
      if (!state.incomeByMonth || typeof state.incomeByMonth !== 'object' || Array.isArray(state.incomeByMonth)) throw new Error('Invalid monthly income');
      for (const [key, value] of Object.entries(state.incomeByMonth)) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key) || !validMoney(value)) throw new Error('Invalid monthly income');
      }
    } else {
      state.incomeByMonth = {};
      if (validMoney(state.inc) && state.inc > 0) {
        const months = new Set([monthKey(today), ...Object.keys(state.x).map(k => k.slice(0, 7))]);
        months.forEach(k => { state.incomeByMonth[k] = state.inc; });
      }
    }
    state.version = 2;
    return state;
  }
  const dayTotal = (state, key) => (state.x[key] || []).reduce((sum, e) => sum + cents(e.p) * e.q, 0);
  function monthStats(state, key) {
    const spent = Object.keys(state.x).filter(k => k.slice(0, 7) === key).reduce((sum, k) => sum + dayTotal(state, k), 0);
    const hasIncome = Object.prototype.hasOwnProperty.call(state.incomeByMonth, key);
    const income = hasIncome ? cents(state.incomeByMonth[key]) : null;
    return { spent, hasIncome, income, remaining: hasIncome ? income - spent : null };
  }
  function addExpense(state, key, amount, id, time) {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 99999999) throw new Error('Invalid amount');
    const next = JSON.parse(JSON.stringify(state));
    (next.x[key] ||= []).push({ id, n: 'Έξοδο', e: '', p: amount / 100, q: 1, addedAt: time });
    return next;
  }
  function removeExpense(state, key, id) {
    const next = JSON.parse(JSON.stringify(state));
    next.x[key] = (next.x[key] || []).filter(e => e.id !== id);
    return next;
  }
  function setIncome(state, key, amount) {
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || amount > 99999999)) throw new Error('Invalid income');
    const next = JSON.parse(JSON.stringify(state));
    if (amount === null) delete next.incomeByMonth[key];
    else next.incomeByMonth[key] = amount / 100;
    return next;
  }
  function shiftMonth(date, offset) {
    const target = new Date(date.getFullYear(), date.getMonth() + offset, 1, 12);
    target.setDate(Math.min(date.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
    return target;
  }
  const api = { dateKey, monthKey, cents, migrate, dayTotal, monthStats, addExpense, removeExpense, setIncome, shiftMonth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MoneyModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
