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
  const sourceOf = e => e.fromReserve === true ? 'reserve' : 'regular';
  const matches = (entry, source) => source === 'all' || sourceOf(entry) === source;
  const dayTotal = (state, key, source = 'all') => (state.x[key] || []).reduce(
    (sum, e) => sum + (matches(e, source) ? cents(e.p) * e.q : 0), 0);
  function setSource(state, key, id, source) {
    const next = JSON.parse(JSON.stringify(state));
    const entry = next.x[key]?.find(e => e.id === id);
    if (!entry || !['regular','reserve'].includes(source)) throw new Error('Invalid source edit');
    if (source === 'reserve') entry.fromReserve = true;
    else delete entry.fromReserve;
    return next;
  }
  function reserveStats(state, date) {
    const month = monthKey(date), previous = monthKey(shiftMonth(date, -1));
    const totals = { month: 0, previous: 0, year: 0, lifetime: 0 };
    for (const key of Object.keys(state.x)) {
      const amount = dayTotal(state, key, 'reserve');
      if (key.startsWith(month)) totals.month += amount;
      if (key.startsWith(previous)) totals.previous += amount;
      if (key.slice(0,4) === month.slice(0,4) && key.slice(0,7) <= month) totals.year += amount;
      totals.lifetime += amount;
    }
    return totals;
  }
  function monthStats(state, key) {
    const spent = Object.keys(state.x).filter(k => k.slice(0, 7) === key).reduce((sum, k) => sum + dayTotal(state, k), 0);
    const reserve = Object.keys(state.x).filter(k => k.startsWith(key)).reduce((sum, k) => sum + dayTotal(state, k, 'reserve'), 0);
    const regular = spent - reserve;
    const hasIncome = Object.prototype.hasOwnProperty.call(state.incomeByMonth, key);
    const income = hasIncome ? cents(state.incomeByMonth[key]) : null;
    return { spent, regular, reserve, hasIncome, income, remaining: hasIncome ? income - regular : null };
  }
  const categories = [
    ['coffee', 'Καφές', '#89bfff'], ['delivery', 'Ντελίβερι', '#f0ae66'],
    ['food', 'Φαγητό έξω', '#f6d49b'], ['market', 'Σούπερ μάρκετ', '#5198db'],
    ['shopping', 'Ψώνια', '#b6b7ed'], ['subscriptions', 'Συνδρομές', '#75d3e6'],
    ['transport', 'Μετακινήσεις', '#586fb9'], ['bills', 'Λογαριασμοί', '#c28c61'],
    ['fun', 'Διασκέδαση', '#e8c15d'], ['health', 'Υγεία', '#3899ac'],
    ['other', 'Άλλο', '#c2d8e6'], ['none', 'Χωρίς κατηγορία', '#77899e']
  ].map(([id, label, color]) => ({ id, label, color }));
  const categoryOf = entry => categories.find(c => c.id === entry.category) || categories.at(-1);
  function breakdown(state, month, source = 'all') {
    const sums = new Map();
    for (const [date, entries] of Object.entries(state.x)) {
      if (date.slice(0, 7) !== month) continue;
      for (const entry of entries) {
        if (!matches(entry, source)) continue;
        const category = categoryOf(entry);
        sums.set(category, (sums.get(category) || 0) + cents(entry.p) * entry.q);
      }
    }
    return Array.from(sums, ([category, amount]) => ({ ...category, amount }))
      .filter(row => row.amount > 0).sort((a, b) => b.amount - a.amount);
  }
  function categorize(state, key, id, category) {
    const next = JSON.parse(JSON.stringify(state));
    const entry = next.x[key]?.find(e => e.id === id);
    if (!entry || !categories.some(c => c.id === category)) throw new Error('Invalid category edit');
    if (category === 'none') delete entry.category;
    else entry.category = category;
    return next;
  }
  function addExpense(state, key, amount, id, time, category = 'none') {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 99999999) throw new Error('Invalid amount');
    const next = JSON.parse(JSON.stringify(state));
    (next.x[key] ||= []).push({ id, n: 'Έξοδο', e: '', p: amount / 100, q: 1, addedAt: time, ...(category === "none" ? {} : { category }) });
    return next;
  }
  function increaseExpense(state, key, id, amount) {
    const next = JSON.parse(JSON.stringify(state));
    const entry = next.x[key]?.at(-1);
    if (!entry || entry.id !== id || entry.q !== 1 || !Number.isSafeInteger(amount) || amount <= 0)
      throw new Error('Invalid expense increment');
    const total = cents(entry.p) + amount;
    if (!Number.isSafeInteger(total)) throw new Error('Invalid total');
    entry.p = total / 100;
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
  function backupSummary(data) {
    let count = 0, total = 0;
    for (const entries of Object.values(data.x)) {
      count += entries.length;
      for (const entry of entries) total += cents(entry.p) * entry.q;
    }
    return { count, total };
  }
  function readBackup(text, today) {
    const raw = JSON.parse(text);
    if (raw?.version !== 2) throw new Error('Unsupported backup');
    const data = migrate(raw, today);
    for (const entries of Object.values(data.x)) {
      const ids = new Set();
      for (const entry of entries) {
        if ((entry.fromReserve !== undefined && typeof entry.fromReserve !== 'boolean') || ids.has(entry.id) || !entry.id || (entry.n != null && typeof entry.n !== 'string')
          || (entry.addedAt != null && typeof entry.addedAt !== 'string')
          || (entry.category != null && typeof entry.category !== 'string')) throw new Error('Invalid entry');
        ids.add(entry.id);
      }
    }
    const { count, total } = backupSummary(data);
    if (!Number.isSafeInteger(total) || (!count && !Object.keys(data.incomeByMonth).length))
      throw new Error('Invalid or empty backup');
    return data;
  }
  const api = { sourceOf, setSource, reserveStats, backupSummary, readBackup, categories, categoryOf, categorize, breakdown, dateKey, monthKey, cents, migrate, dayTotal, monthStats, addExpense, increaseExpense, removeExpense, setIncome, shiftMonth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MoneyModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
