(() => {
  'use strict';
  const M = MoneyModel;
  const STORAGE = 'expenses-v1';
  const BACKUP = 'expenses-v1-before-amounts';
  const $ = id => document.getElementById(id);
  const money = c => (c / 100).toLocaleString('el-GR', { style: 'currency', currency: 'EUR' });
  const compact = c => (c / 100).toLocaleString('el-GR', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon = (path, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  const icons = {
    close: icon('<path d="m6 6 12 12M6 18 18 6"/>'),
    undo: icon('<path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12"/>', 16),
    remove: icon('<path d="M8 3h8l1 3H7l1-3ZM4 6h16M6 6l1 15h10l1-15M10 10v7M14 10v7"/>'),
    receipt: icon('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 8h6M9 12h6"/>', 28),
    download: icon('<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>'),
    wallet: icon('<rect x="3" y="6" width="18" height="15" rx="3"/><path d="M3 9V5a2 2 0 0 1 2-2h12v3M21 12h-6v4h6"/>')
  };
  const presets = [50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 1000, 2000];
  let todayKey = M.dateKey(new Date());
  let current = new Date(`${todayKey}T12:00:00`);
  let view = 'day', state, rawStored = null, loadFailed = false;
  let undoStack = [], toastTimer, keypad = null, modalOpener = null;

  function notice(message) {
    $('notice').textContent = message;
    $('notice').hidden = !message;
  }
  function load() {
    try {
      rawStored = localStorage.getItem(STORAGE);
      state = M.migrate(rawStored === null ? null : JSON.parse(rawStored), new Date());
      loadFailed = false;
    } catch (error) {
      loadFailed = true;
      notice('Δεν ήταν δυνατή η ανάγνωση των αποθηκευμένων στοιχείων. Δεν έγιναν αλλαγές. Μπορείς να κρατήσεις αντίγραφο από τις ρυθμίσεις.');
    }
  }
  // Persist first: a failed write must never appear to be a saved expense.
  function commit(next) {
    if (loadFailed) return false;
    try {
      if (localStorage.getItem(STORAGE) !== rawStored) {
        load(); undoStack = []; render();
        notice('Τα στοιχεία ενημερώθηκαν από άλλη καρτέλα. Πάτησε ξανά για να περάσεις την αλλαγή σου.');
        return false;
      }
      if (rawStored && JSON.parse(rawStored).version !== 2 && !localStorage.getItem(BACKUP)) localStorage.setItem(BACKUP, rawStored);
      const serialized = JSON.stringify(next);
      localStorage.setItem(STORAGE, serialized);
      rawStored = serialized;
      state = next;
      notice('');
      return true;
    } catch (error) {
      notice('Η αλλαγή δεν αποθηκεύτηκε. Ο browser δεν επέτρεψε την αποθήκευση ή δεν έχει διαθέσιμο χώρο. Κράτησε αντίγραφο από τις ρυθμίσεις και δοκίμασε ξανά.');
      return false;
    }
  }
  function announce(message) { $('status').textContent = message; }
  function toast(message, canUndo = true) {
    clearTimeout(toastTimer);
    $('toast-text').textContent = message;
    $('undo-toast').hidden = !canUndo;
    $('toast').hidden = false;
    announce(message);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500);
  }
  function titleMonth(d = current) { return d.toLocaleDateString('el-GR', { month: 'long', year: 'numeric' }); }
  function heroAmount(amount) { return `${(amount / 100).toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span class="currency">€</span>`; }
  function periodStatus() {
    const key = M.monthKey(current), nowMonth = M.monthKey(new Date());
    return key < nowMonth ? 'past' : key === nowMonth ? 'current' : 'future';
  }
  function monthSummary() {
    const s = M.monthStats(state, M.monthKey(current));
    const period = periodStatus();
    const remainderLabel = period === 'past' ? (s.remaining < 0 ? 'Υπέρβαση μήνα' : 'Περίσσεψαν') : (s.remaining < 0 ? 'Πάνω από τα διαθέσιμα' : 'Απομένουν');
    const balanceNote = 'Το υπόλοιπο υπολογίζεται μόνο από τα έξοδα του μηνιάτικου.';
    return `<section class="panel month-summary" aria-label="Σύνοψη μήνα">
      <div class="section-heading"><h2>Ο μήνας σου</h2>${s.hasIncome ? '<button class="textbtn" data-action="income">Αλλαγή ποσού</button>' : ''}</div>
      <p class="month-heading">${titleMonth()}</p>
      <div class="summary-row"><span>Έξοδα μηνιάτικου</span><strong>${money(s.regular)}</strong></div>
      <div class="summary-row"><span>Έξοδα καβάτζας</span><strong>${money(s.reserve)}</strong></div>
      <div class="summary-row"><span>Συνολικά έξοδα</span><strong data-testid="month-spent">${money(s.spent)}</strong></div>
      ${s.hasIncome ? `<div class="summary-row"><span>Χρήματα μήνα</span><strong>${money(s.income)}</strong></div>
      <div class="summary-row balance"><span>${remainderLabel}</span><strong data-testid="month-balance">${money(Math.abs(s.remaining))}</strong></div>
      ${s.income > 0 ? `<div class="progress" role="img" aria-label="Έχεις ξοδέψει ${Math.round(s.regular / s.income * 100)}% των χρημάτων του μήνα"><span style="width:${Math.min(100, s.regular / s.income * 100)}%"></span></div>` : ''}
      <p class="balance-caption">${balanceNote}</p>` : `<div class="income-prompt"><p>Πρόσθεσε τα χρήματα που έχεις για αυτόν τον μήνα, αν θέλεις να βλέπεις και τι απομένει.</p><button class="textbtn" data-action="income">Ορισμός χρημάτων μήνα</button></div>`}
    </section>`;
  }
  const CATEGORY_KEY = 'weeklymoney-selected-category';
  let selected = 'none', editing = null;
  try {
    selected = M.categoryOf({ category: localStorage.getItem(CATEGORY_KEY) }).id;
  } catch {
    // The expense loader handles unavailable storage.
  }
  const dot = category => `<i class="cat-dot" style="background:${category.color}" aria-hidden="true"></i>`;
  let filter = 'all';
  const sources = { all: 'Όλα', regular: 'Μηνιάτικο', reserve: 'Καβάτζα' };
  function sourceButtons(action, active) {
    return `<div class="sources">${Object.entries(sources)
      .filter(([id]) => action === 'filter' || id !== 'all')
      .map(([id,label]) => `<button data-${action === 'filter' ? 'action' : 'modal'}="${action}" data-source="${id}" aria-pressed="${active === id}">${label}</button>`).join('')}</div>`;
  }
  function chooseCategory(id) {
    const key = M.dateKey(current);
    editing = id === undefined ? null : { key, id };
    const active = editing ? M.categoryOf(state.x[key].find(e => e.id === id)).id : selected;
    openModal(`${sheetHead(editing ? 'Επεξεργασία εξόδου' : 'Κατηγορία εξόδου')}
      ${editing ? `<p>Πληρωμή από</p>${sourceButtons('source', M.sourceOf(state.x[key].find(e => e.id === id)))}<p>Κατηγορία</p>` : '<p>Η επιλογή μένει ενεργή μέχρι να την αλλάξεις.</p>'}
      <div class="choices">${M.categories.map(c => `<button data-modal="category" data-category="${c.id}" aria-pressed="${c.id === active}">${dot(c)}${c.label}</button>`).join('')}</div>`);
  }
  function analysisView() {
    const stats = M.reserveStats(state, current);
    const periods = [['Επιλεγμένος μήνας',stats.month],['Προηγούμενος μήνας',stats.previous],
      ['Από Ιανουάριο έως ' + titleMonth(),stats.year],['Από την πρώτη καταγραφή',stats.lifetime]];
    return analysisChart() + `<section class="panel analysis"><h2>Έξοδα καβάτζας</h2>
      ${periods.map(([label, amount]) => `<div class="summary-row"><span>${label}</span><strong>${money(amount)}</strong></div>`).join('')}</section>`;
  }
  function analysisChart() {
    const rows = M.breakdown(state, M.monthKey(current), filter);
    const total = rows.reduce((sum, row) => sum + row.amount, 0);
    const heading = '<h2>Έξοδα ανά κατηγορία</h2>' + sourceButtons('filter', filter);
    if (!total) return `<section class="panel analysis">${heading}<p>Δεν υπάρχουν έξοδα για αυτή την επιλογή τον συγκεκριμένο μήνα.</p></section>`;
    let running = 0;
    const stops = rows.map(row => {
      const start = running;
      running += row.amount;
      return `${row.color} ${100 * start / total}% ${100 * running / total}%`;
    });
    const percent = amount => amount * 1000 < total ? '&lt;0,1%' :
      (amount / total).toLocaleString('el-GR', { style: 'percent', maximumFractionDigits: 1 });
    return `<section class="panel analysis">${heading}
      <div class="distribution">
        <div class="pie" style="background:conic-gradient(${stops.join(',')})"><div>Σύνολο μήνα<strong>${money(total)}</strong></div></div>
        <ul>${rows.map(row => `<li>${dot(row)}<span>${row.label}</span><b>${percent(row.amount)}</b><strong>${money(row.amount)}</strong></li>`).join('')}</ul>
      </div>
      ${rows.some(r => r.id === 'none') ? '<p>Για να ορίσεις κατηγορία, πάτησε την καταχώριση στην καρτέλα «Μέρα».</p>' : ''}
    </section>`;
  }
  function history() {
    const entries = state.x[M.dateKey(current)] || [];
    return `<section class="panel history" aria-label="Καταχωρίσεις ημέρας"><div class="history-header"><h2>Οι προσθήκες σου</h2><span>${entries.length ? entries.length + ' συνολικά' : ''}</span></div>
      ${entries.length ? `<ul class="entries">${entries.slice().reverse().map(e => {
        const total = M.cents(e.p) * e.q;
        const category = M.categoryOf(e);
        const label = e.addedAt ? category.label : (e.n || 'Παλιότερη καταχώριση');
        const stamp = e.addedAt && !Number.isNaN(Date.parse(e.addedAt)) ? new Date(e.addedAt).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }) : (e.q > 1 ? `${e.q} × ${money(M.cents(e.p))}` : 'Παλιότερη καταχώριση');
        return `<li class="entry"><span class="entry-mark" aria-hidden="true">+</span><button class="entry-info" data-action="category" data-id="${escape(e.id)}" aria-label="Επεξεργασία · ${sources[M.sourceOf(e)]} · ${escape(label)} · ${money(total)}"><b>${escape(label)} ›</b><small>${e.addedAt ? "" : category.label + " · "}${escape(stamp)}${e.fromReserve === true ? ' · Καβάτζα' : ''}</small></button><strong>${money(total)}</strong><button class="delete" data-action="remove" data-id="${escape(e.id)}" aria-label="Αφαίρεση εγγραφής ${escape(label)} ${escape(money(total))}">${icons.remove}</button></li>`;
      }).join('')}</ul>` : `<div class="empty">${icons.receipt}Δεν έχεις προσθέσει έξοδα.<br>Πάτησε ένα ποσό για να ξεκινήσεις.</div>`}
    </section>`;
  }
  function dayView() {
    const key = M.dateKey(current), entries = state.x[key] || [], total = M.dayTotal(state, key);
    const latest = undoStack.at(-1);
    return `<div class="grid"><div class="left"><section class="hero" aria-label="Ημερήσιο σύνολο">
      <div class="hero-top"><h2 class="eyebrow">${key === todayKey ? 'Σήμερα ξόδεψες' : 'Έξοδα ημέρας'}</h2><span class="hero-tag">${current.toLocaleDateString('el-GR', { weekday: 'long' })}</span></div>
      <div class="total" data-testid="day-total">${heroAmount(total)}</div><div class="hero-bottom"><span>${entries.length ? `${entries.length} ${entries.length === 1 ? 'προσθήκη' : 'προσθήκες'}` : 'Κάθε πάτημα προσθέτει το ποσό.'}</span><button data-action="undo" ${latest && latest.key === key ? '' : 'disabled'}>${icons.undo}Αναίρεση</button></div>
      </section><section class="panel" aria-label="Προσθήκη εξόδου"><div class="panel-title"><h2>Πρόσθεσε ποσό</h2>${activeTap ? '<button class="textbtn" data-action="split">Νέα καταγραφή</button>' : '<span>Με ένα πάτημα</span>'}</div><button class="category-picker" data-action="category">Κατηγορία <b>${M.categoryOf({category:selected}).label} ›</b></button><div class="amounts">${presets.map(c => `<button class="amount" data-action="amount" data-cents="${c}" aria-label="Προσθήκη ${compact(c)}">${compact(c)}</button>`).join('')}</div><button class="other" data-action="other">Άλλο ποσό</button></section>
      </div><div class="right">${monthSummary()}${history()}</div></div>`;
  }
  function monthView() {
    const mk = M.monthKey(current), s = M.monthStats(state, mk);
    const first = new Date(current.getFullYear(), current.getMonth(), 1, 12);
    const days = new Date(current.getFullYear(), current.getMonth() + 1, 0).getDate();
    const limit = s.hasIncome ? Math.round(s.income / days) : null;
    const legend = limit === null
      ? '<button class="textbtn" data-action="income">Όρισε χρήματα μήνα για να δεις τα χρώματα</button>'
      : `<div class="cal-key"><span>Ημερήσιο όριο <b>${money(limit)}</b></span>
          <div><span class="within">Εντός ορίου</span><span class="above">Πάνω από το όριο</span></div>
</div>`;
    const offset = (first.getDay() + 6) % 7;
    const count = Math.ceil((offset + days) / 7) * 7;
    let cells = ['Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ', 'Κυρ'].map(d => `<span class="weekday">${d}</span>`).join('');
    for (let i = 0; i < count; i++) {
      const date = new Date(current.getFullYear(), current.getMonth(), 1 - offset + i, 12);
      const key = M.dateKey(date), spent = M.dayTotal(state, key);
      const label = date.toLocaleDateString('el-GR', { day: 'numeric', month: 'long', year: 'numeric' });
      const regular = M.dayTotal(state, key, 'regular');
      const tone = regular && limit !== null && M.monthKey(date) === mk
        ? (regular > limit ? 'above' : 'within') : '';
      cells += `<button class="cell ${tone}${M.monthKey(date) !== mk ? ' outside' : ''}${regular ? ' has-expense' : ''}${key === todayKey ? ' is-today' : ''}" data-action="open" data-date="${key}" aria-label="${label}, έξοδα ${money(spent)}${tone ? (tone === 'above' ? ', πάνω από το όριο' : ', εντός ορίου') : ''}" ${key === todayKey ? 'aria-current="date"' : ''}><span class="day-number">${date.getDate()}</span><span class="day-spent">${spent ? compact(spent) : '—'}</span></button>`;
    }
    const activeDays = Object.keys(state.x).filter(k => k.startsWith(mk) && (state.x[k] || []).length).length;
    return `<div class="grid month-grid"><div class="left"><section class="hero month-hero" aria-label="Μηνιαίο σύνολο"><div class="hero-top"><h2 class="eyebrow">Έξοδα μήνα</h2><span class="hero-tag">${current.getFullYear()}</span></div><div class="total">${heroAmount(s.spent)}</div><div class="hero-bottom"><span>${activeDays} ${activeDays === 1 ? 'ημέρα' : 'ημέρες'} με καταχωρίσεις</span><span>${days} ημέρες</span></div></section>${monthSummary()}</div><div class="right"><section class="panel calendar-panel" aria-label="Ημερολόγιο μήνα"><div class="panel-title"><h2>Το ημερολόγιό σου</h2></div><div class="calendar">${cells}</div>${legend}<p class="calendar-tip">Τα ποσά περιλαμβάνουν όλα τα έξοδα. Το χρώμα υπολογίζεται μόνο από το μηνιάτικο.</p></section></div></div>`;
  }
  function render() {
    const focused = document.activeElement?.closest('[data-action]');
    const restore = focused ? { action: focused.dataset.action, source: focused.dataset.source, id: focused.dataset.id, cents: focused.dataset.cents } : null;
    $('analysis-tab').setAttribute('aria-pressed', String(view === 'analysis'));
    $('day-tab').setAttribute('aria-pressed', String(view === 'day'));
    $('month-tab').setAttribute('aria-pressed', String(view === 'month'));
    $('date-label').textContent = view === 'day' ? current.toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric' }) : titleMonth();
    $('previous').setAttribute('aria-label', view === 'day' ? 'Προηγούμενη μέρα' : 'Προηγούμενος μήνας');
    $('next').setAttribute('aria-label', view === 'day' ? 'Επόμενη μέρα' : 'Επόμενος μήνας');
    if (loadFailed) { $('main').innerHTML = ''; return; }
    $('main').innerHTML = view === 'day' ? dayView() : view === 'analysis' ? analysisView() : monthView();
    if (restore) {
      const target = Array.from($('main').querySelectorAll('[data-action]')).find(el => el.dataset.action === restore.action && el.dataset.source === restore.source && el.dataset.id === restore.id && el.dataset.cents === restore.cents);
      if (target && !target.disabled) target.focus({ preventScroll: true });
    }
  }
  function freshDay() {
    const newKey = M.dateKey(new Date());
    if (newKey !== todayKey) {
      endTaps();
      if (M.dateKey(current) === todayKey) current = new Date(`${newKey}T12:00:00`);
      todayKey = newKey;
      render();
    }
  }
  // Only an entry created in this active sequence may be extended.
  const TAP_WINDOW = 30000;
  let activeTap = null, tapTimer;
  function endTaps() {
    clearTimeout(tapTimer);
    activeTap = null;
  }
  function continueTaps(key, id) {
    endTaps();
    activeTap = { key, id, until: Date.now() + TAP_WINDOW };
    tapTimer = setTimeout(() => { endTaps(); render(); }, TAP_WINDOW);
  }
  function add(amount, quick = false) {
    freshDay();
    const key = M.dateKey(current);
    const last = state.x[key]?.at(-1);
    const merge = quick && activeTap?.key === key && activeTap.until > Date.now()
      && last && last.id === activeTap.id && M.categoryOf(last).id === selected;
    const id = merge ? last.id : crypto.randomUUID();
    const next = merge ? M.increaseExpense(state, key, id, amount)
      : M.addExpense(state, key, amount, id, new Date().toISOString(), selected);
    if (!commit(next)) return false;
    if (quick) continueTaps(key, id);
    else endTaps();
    undoStack.push(merge ? { kind: 'increase', key, id, previous: last.p } : { kind: 'add', key, id });
    undoStack = undoStack.slice(-50);
    render(); toast(`+${money(amount)} · σύνολο ${money(M.dayTotal(state, key))}`);
    return true;
  }
  function remove(id) {
    const key = M.dateKey(current), entries = state.x[key] || [], index = entries.findIndex(e => e.id === id);
    if (index < 0) return;
    const entry = entries[index];
    if (!commit(M.removeExpense(state, key, id))) return;
    endTaps();
    undoStack.push({ kind: 'remove', key, entry, index }); undoStack = undoStack.slice(-50);
    render(); toast(`Αφαιρέθηκαν ${money(M.cents(entry.p) * entry.q)}`);
  }
  function undo() {
    const action = undoStack.at(-1);
    if (!action) return;
    let next;
    if (action.kind === 'add') next = M.removeExpense(state, action.key, action.id);
    else if (action.kind === 'increase') {
      next = JSON.parse(JSON.stringify(state));
      const entry = next.x[action.key]?.find(e => e.id === action.id);
      if (!entry) return;
      entry.p = action.previous;
    } else {
      next = JSON.parse(JSON.stringify(state));
      (next.x[action.key] ||= []).splice(action.index, 0, action.entry);
    }
    if (!commit(next)) return;
    if (action.kind !== 'increase') endTaps();
    undoStack.pop(); render(); toast('Η τελευταία αλλαγή αναιρέθηκε.', false);
  }
  function sheetHead(title) { return `<div class="sheet-head"><h2 id="modal-title">${title}</h2><button class="iconbtn" data-modal="close" aria-label="Κλείσιμο">${icons.close}</button></div>`; }
  function openModal(html) {
    if (!$('modal').open) modalOpener = document.activeElement;
    $('sheet').innerHTML = html;
    if (!$('modal').open) $('modal').showModal();
    $('sheet').querySelector('button')?.focus();
  }
  function openKeypad(kind) {
    const s = M.monthStats(state, M.monthKey(current));
    keypad = { kind, value: kind === 'income' && s.hasIncome ? (s.income / 100).toFixed(2).replace('.', ',') : '', replace: kind === 'income' && s.hasIncome };
    openModal(`${sheetHead(kind === 'income' ? 'Χρήματα μήνα' : 'Άλλο ποσό')}<p>${kind === 'income' ? `${titleMonth()} · Όλα τα χρήματα που έχεις διαθέσιμα για τον μήνα.` : 'Διάλεξε το ποσό με τα κουμπιά.'}</p><output id="key-display" class="key-display" aria-live="polite"></output><div class="keypad">${['1','2','3','4','5','6','7','8','9',',','0','back'].map(k => `<button data-key="${k}" ${k === 'back' ? 'aria-label="Σβήσιμο ψηφίου"' : k === ',' ? 'aria-label="Υποδιαστολή"' : ''}>${k === 'back' ? '⌫' : k}</button>`).join('')}</div><button class="primary" id="key-save" data-modal="save">${kind === 'income' ? 'Αποθήκευση' : 'Προσθήκη ποσού'}</button><button class="secondary" data-modal="clear">Καθαρισμός ποσού</button>${kind === 'income' && s.hasIncome ? '<button class="secondary" data-modal="unset">Χωρίς χρήματα μήνα</button>' : ''}`);
    updateKeys();
  }
  function keypadCents() {
    if (!keypad.value) return null;
    const [whole, fraction = ''] = keypad.value.split(',');
    return Number(whole || '0') * 100 + Number(fraction.padEnd(2, '0'));
  }
  function updateKeys() {
    $('key-display').textContent = (keypad.value || '0') + ' €';
    const value = keypadCents();
    $('key-save').disabled = value === null || (keypad.kind === 'expense' && value === 0);
  }
  function pressKey(k) {
    if (!keypad) return;
    if (k === 'back') { keypad.value = keypad.value.slice(0, -1); keypad.replace = false; }
    else {
      if (keypad.replace) { keypad.value = ''; keypad.replace = false; }
      if (k === ',') { if (!keypad.value.includes(',')) keypad.value = (keypad.value || '0') + ','; }
      else if (/^\d$/.test(k)) {
        const [whole, fraction] = keypad.value.split(',');
        if (fraction !== undefined ? fraction.length < 2 : whole.length < 6) keypad.value = keypad.value === '0' ? k : keypad.value + k;
      }
    }
    updateKeys();
  }
  function describeBackup(data) {
    const { count, total } = M.backupSummary(data);
    return `Καταγραφές: ${count} · Σύνολο όλων των μηνών: ${money(total)}`;
  }
  function openSettings() {
    keypad = null;
    const restore = !loadFailed && rawStored === null;
    openModal(`${sheetHead('Ρυθμίσεις')}<p>Midnight Blue · Έκδοση 14</p>
      ${loadFailed ? '' : `<p>${describeBackup(state)}</p>
      <button class="setting-action" data-modal="income">${icons.wallet}<span>Χρήματα για ${titleMonth()}</span></button>`}
      <button class="setting-action" data-modal="export">${icons.download}<span>Λήψη αντιγράφου ασφαλείας</span></button>
      ${restore ? `<button class="setting-action" data-modal="import">Επαναφορά αντιγράφου ασφαλείας</button>
        <input hidden type="file" id="backup-file" accept=".json,application/json">` :
        '<p>Η επαναφορά είναι διαθέσιμη μόνο σε νέα εγκατάσταση χωρίς αποθηκευμένα δεδομένα.</p>'}
      <p>Οι καταχωρίσεις μένουν σε αυτόν τον browser. Δεν συγχρονίζονται αυτόματα με άλλες συσκευές.</p>`);
    if (restore) $('backup-file').onchange = previewBackup;
  }
  async function previewBackup(event) {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    let data;
    try {
      data = M.readBackup(await file.text(), new Date());
    } catch {
      if (input.isConnected && $('modal').open)
        openModal(`${sheetHead('Αδυναμία επαναφοράς')}<p>Το αρχείο είναι κενό ή μη έγκυρο. Διάλεξε το αρχείο JSON που κατέβασες από τα Έξοδα. Δεν έγινε καμία αλλαγή.</p>`);
      return;
    }
    if (!input.isConnected || !$('modal').open || loadFailed || rawStored !== null) return;
    openModal(`${sheetHead('Έλεγχος αντιγράφου')}<p>${escape(file.name)}</p><p>${describeBackup(data)}</p>
      <p>Σύγκρινε τα στοιχεία με την παλιά εφαρμογή πριν συνεχίσεις.</p>
      <button class="primary" id="restore-confirm">Επαναφορά</button>
      <button class="secondary" data-modal="close">Ακύρωση</button>`);
    $('restore-confirm').onclick = () => {
      if (loadFailed || rawStored !== null || !commit(data)) {
        $('modal').close();
        return;
      }
      endTaps();
      undoStack = [];
      render();
      openModal(`${sheetHead('Η επαναφορά ολοκληρώθηκε')}<p>${describeBackup(state)}</p>
        <p>Έλεγξε και τους προηγούμενους μήνες στο ημερολόγιο.</p>`);
    };
  }
  function exportData() {
    let data;
    try { data = loadFailed ? rawStored : JSON.stringify(state, null, 2); } catch { data = rawStored; }
    if (data === null) { toast('Δεν υπάρχουν αποθηκευμένα στοιχεία για εξαγωγή.', false); return; }
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `eksoda-${M.dateKey(new Date())}.json`;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function navigate(offset) {
    endTaps();
    freshDay();
    if (view === 'day') current.setDate(current.getDate() + offset);
    else current = M.shiftMonth(current, offset);
    $('toast').hidden = true; render();
  }
  $('main').addEventListener('click', event => {
    const button = event.target.closest('[data-action]'); if (!button || loadFailed) return;
    const action = button.dataset.action;
    if (action === 'category') chooseCategory(button.dataset.id);
    if (action === 'filter') { filter = button.dataset.source; render(); }
    if (action === 'amount') add(Number(button.dataset.cents), true);
    if (action === 'split') { endTaps(); render(); toast('Το επόμενο ποσό θα μπει σε νέα καταγραφή.', false); }
    if (action === 'undo') undo();
    if (action === 'remove') remove(button.dataset.id);
    if (action === 'income') openKeypad('income');
    if (action === 'other') openKeypad('expense');
    if (action === 'open') { current = new Date(`${button.dataset.date}T12:00:00`); view = 'day'; render(); window.scrollTo({ top: 0 }); }
  });
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => { freshDay(); endTaps(); view = button.dataset.view; render(); }));
  $('previous').onclick = () => navigate(-1);
  $('next').onclick = () => navigate(1);
  $('today').onclick = () => { endTaps(); todayKey = M.dateKey(new Date()); current = new Date(`${todayKey}T12:00:00`); render(); };
  $('settings').onclick = openSettings;
  $('undo-toast').onclick = undo;
  $('sheet').addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.dataset.key) { pressKey(button.dataset.key); return; }
    const action = button.dataset.modal;
    if (action === 'source' && editing) {
      endTaps();
      const source = button.dataset.source;
      if (!commit(M.setSource(state, editing.key, editing.id, source))) { $('modal').close(); return; }
      $('modal').close();
      render();
      toast('Πληρωμή από · ' + sources[source], false);
      return;
    }
    if (action === 'category') {
      endTaps();
      const category = button.dataset.category;
      if (editing) {
        if (!commit(M.categorize(state, editing.key, editing.id, category))) return;
      } else {
        selected = category;
        try {
          localStorage.setItem(CATEGORY_KEY, selected);
        } catch {
          notice('Η επιλογή κατηγορίας θα ισχύει μόνο μέχρι να κλείσεις την εφαρμογή.');
        }
      }
      $('modal').close();
      render();
      announce('Κατηγορία · ' + M.categoryOf({ category }).label);
    }
    if (action === 'close') $('modal').close();
    if (action === 'income') openKeypad('income');
    if (action === 'import') $('backup-file').click();
    if (action === 'export') exportData();
    if (action === 'clear') { keypad.value = ''; keypad.replace = false; updateKeys(); }
    if (action === 'unset' && commit(M.setIncome(state, M.monthKey(current), null))) { $('modal').close(); render(); }
    if (action === 'save' && keypad && !$('key-save').disabled) {
      const amount = keypadCents();
      if (keypad.kind === 'income') {
        if (commit(M.setIncome(state, M.monthKey(current), amount))) { $('modal').close(); render(); toast('Τα χρήματα του μήνα αποθηκεύτηκαν.', false); }
      } else if (add(amount)) $('modal').close();
    }
  });
  $('modal').addEventListener('click', event => { if (event.target === $('modal')) { const r = $('modal').getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) $('modal').close(); } });
  $('modal').addEventListener('close', () => {
    keypad = null;
    if (modalOpener?.dataset.action === 'category') {
      const opener = Array.from(document.querySelectorAll('[data-action=category]')).find(el => el.dataset.id === modalOpener.dataset.id);
      opener?.focus({ preventScroll: true });
    } else if (modalOpener?.isConnected) modalOpener.focus({ preventScroll: true });
    else $('settings').focus({ preventScroll: true });
  });
  $('modal').addEventListener('keydown', event => {
    if (!keypad) return;
    if (/^\d$/.test(event.key) || [',', '.', 'Backspace'].includes(event.key)) {
      event.preventDefault(); pressKey(event.key === 'Backspace' ? 'back' : event.key === '.' ? ',' : event.key);
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) endTaps(); else { freshDay(); render(); } });
  setInterval(freshDay, 30000);
  window.addEventListener('storage', event => {
    if (event.key === CATEGORY_KEY || event.key === null) {
      endTaps();
      selected = M.categoryOf({ category: event.newValue }).id;
      if (event.key === CATEGORY_KEY) { render(); return; }
    }
    if (event.key === STORAGE || event.key === null) {
      endTaps();
      load(); undoStack = []; $('toast').hidden = true; $('modal').close(); render();
      if (!loadFailed) notice('Οι καταχωρίσεις ενημερώθηκαν από άλλη καρτέλα.');
    }
  });
  $('preview-banner').hidden = !document.querySelector('meta[name="app-preview"]');
  load(); render();
  window.finishStartup?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
    // Saving remains available even if offline caching is unsupported.
  });
})();
