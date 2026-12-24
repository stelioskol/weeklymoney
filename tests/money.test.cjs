const { test } = require('node:test');
const assert = require('node:assert/strict');
const M = require('../money.js');
const today = new Date(2026, 11, 10, 12);
const fresh = () => M.migrate(null, today);

test('preserves old entries, quantities, categories and source data while migrating income', () => {
  const old = { cat: [{id:'coffee',n:'Καφές',p:2.5}], inc:600, goal:100, x:{'2026-11-30':[{id:'old',i:'coffee',n:'Καφές',e:'☕',p:2.5,q:3}]} };
  const original = JSON.stringify(old);
  const next = M.migrate(old, today);
  assert.equal(M.dayTotal(next, '2026-11-30'), 750);
  assert.deepEqual(next.x, old.x);
  assert.deepEqual(next.cat, old.cat);
  assert.equal(next.goal, 100);
  assert.equal(JSON.stringify(old), original);
  assert.deepEqual(next.incomeByMonth, {'2026-11':600,'2026-12':600});
  assert.deepEqual(M.migrate(next, today), next);
});

test('adds exact cents and persists through JSON reload without rounding drift', () => {
  let state = fresh();
  [200,50,500,...Array(100).fill(10)].forEach((amount, i) => { state = M.addExpense(state, '2026-12-10', amount, String(i), '2026-12-10T12:00:00Z'); });
  assert.equal(M.dayTotal(state, '2026-12-10'), 1750);
  assert.equal(M.dayTotal(M.migrate(JSON.parse(JSON.stringify(state)), today), '2026-12-10'), 1750);
});

test('monthly totals include only the selected month and income changes stay in that month', () => {
  let state = fresh();
  state = M.addExpense(state, '2026-11-30', 1000, 'a', '');
  state = M.addExpense(state, '2026-12-01', 750, 'b', '');
  state = M.addExpense(state, '2026-12-31', 250, 'c', '');
  state = M.setIncome(state, '2026-11', 40000);
  state = M.setIncome(state, '2026-12', 50000);
  assert.deepEqual(M.monthStats(state,'2026-12'), {spent:1000,regular:1000,reserve:0,hasIncome:true,income:50000,remaining:49000});
  assert.equal(M.monthStats(state,'2026-11').income,40000);
  assert.equal(M.monthStats(state,'2027-01').hasIncome,false);
});

test('no saving goal or forecast is deducted from the actual remainder', () => {
  let state = M.migrate({inc:500,goal:200,cat:[],x:{}},today);
  state = M.addExpense(state, '2026-12-10', 10000, 'a', '');
  assert.equal(M.monthStats(state,'2026-12').remaining,40000);
  state = M.setIncome(state,'2026-12',0);
  assert.equal(M.monthStats(state,'2026-12').remaining,-10000);
  assert.equal(M.monthStats(state,'2026-12').hasIncome,true);
  state = M.setIncome(state,'2026-12',null);
  assert.equal(M.monthStats(state,'2026-12').remaining,null);
});

test('removing a legacy grouped expense removes the whole selected row and nothing else', () => {
  const state = M.migrate({inc:0,x:{'2026-12-10':[{id:'a',p:2.5,q:3},{id:'b',p:5,q:1}]}},today);
  const next = M.removeExpense(state,'2026-12-10','a');
  assert.equal(M.dayTotal(next,'2026-12-10'),500);
  assert.equal(M.dayTotal(state,'2026-12-10'),1250);
  assert.equal(next.x['2026-12-10'][0].id,'b');
});

test('invalid saved data is rejected instead of silently discarded', () => {
  for (const raw of [[],{}, {x:[]}, {x:{'2026-02-31':[]}}, {x:{'2026-12-10':[{id:'a',p:-1,q:1}]}}, {x:{'2026-12-10':[{id:'a',p:2,q:NaN}]}}, {version:2,x:{},incomeByMonth:{'2026-13':50}}]) assert.throws(() => M.migrate(raw,today));
  for (const amount of [-1,0,Infinity,NaN,0.5]) assert.throws(() => M.addExpense(fresh(),'2026-12-10',amount,'a',''));
});

test('month navigation clamps month-end dates, including leap years', () => {
  assert.equal(M.dateKey(M.shiftMonth(new Date(2026,0,31,12),1)),'2026-02-28');
  assert.equal(M.dateKey(M.shiftMonth(new Date(2024,0,31,12),1)),'2024-02-29');
  assert.equal(M.dateKey(M.shiftMonth(new Date(2026,11,10,12),1)),'2027-01-10');
});

test('monthly categories include old quantities and exclude other months without rewriting records', () => {
  const state = fresh();
  const day = '2026-12-10';
  state.x[day] = [{id:'old', p:1.25, q:2, n:'Τεστ', i:4}];
  state.x['2026-11-30'] = [{id:'prev', p:100, q:1}];
  const saved = JSON.stringify(state);
  const added = M.addExpense(state, day, 150, 'a', 'time', 'coffee');
  const loaded = M.migrate(JSON.parse(JSON.stringify(added)), today);
  const totals = s => M.breakdown(s, '2026-12').map(r => [r.id, r.amount]);
  assert.deepEqual(totals(loaded), [['none',250],['coffee',150]]);
  const edited = M.categorize(loaded, day, 'old', 'coffee');
  assert.deepEqual(totals(edited), [['coffee',400]]);
  assert.deepEqual(M.categorize(edited, day, 'old', 'none'), loaded);
  assert.equal(JSON.stringify(state), saved);
  assert.deepEqual(totals(fresh()), []);
});

test('successive taps update only the last expense and keep cents exact', () => {
  const day = '2026-12-24';
  const start = M.addExpense(fresh(), day, 500, 'd', 'time', 'delivery');
  const combined = M.increaseExpense(start, day, 'd', 200);
  assert.deepEqual(combined.x[day], [{...start.x[day][0], p:7}]);
  assert.equal(start.x[day][0].p, 5);
  assert.equal(M.breakdown(combined, '2026-12')[0].amount, 700);
  assert.equal(M.dayTotal(M.increaseExpense(combined, day, 'd', 50), day), 750);
  assert.throws(() => M.increaseExpense(start, day, 'other', 100));
});

test('backup preserves all months, legacy quantities, categories and income', () => {
  const data = M.addExpense(fresh(), '2026-12-10', 700, 'a', today.toISOString(), 'delivery');
  data.x['2025-11-02'] = [{id:'b', n:'Καφές', q:2, p:1.55}];
  data.incomeByMonth['2026-12'] = 300;
  const restored = M.readBackup(JSON.stringify(data), today);
  assert.deepEqual(restored, data);
  assert.deepEqual(M.backupSummary(restored), {count:2,total:1010});
});
test('rejects invalid or empty backup files', () => {
  for (const value of ['{','null','{}',JSON.stringify(fresh()),JSON.stringify({...fresh(),x:{'2026-02-31':[]}}),
    JSON.stringify({...fresh(),x:{'2026-12-01':[{id:'bad',p:-1,q:1}]}})])
    assert.throws(() => M.readBackup(value, today));
});

test('reserve affects only the funding split and survives backup without migrating old records', () => {
  const day = '2026-12-10', state = M.setIncome(fresh(), '2026-12', 50000);
  state.x[day] = [{id:'old',n:'Καφές',q:2,p:5},{id:'new',p:90,q:1,category:'shopping'}];
  const before = JSON.stringify(state);
  const updated = M.setSource(state,day,'new','reserve');
  assert.equal(JSON.stringify(state),before);
  assert.deepEqual(M.monthStats(updated,'2026-12'),{income:50000,hasIncome:true,spent:10000,regular:1000,reserve:9000,remaining:49000});
  assert.equal(M.dayTotal(updated,day,'regular'),1000);
  assert.deepEqual(M.breakdown(updated,'2026-12','reserve').map(r=>[r.id,r.amount]),[['shopping',9000]]);
  assert.equal(M.breakdown(updated,'2026-12','regular')[0].amount,1000);
  assert.deepEqual(M.readBackup(JSON.stringify(updated),today),updated);
  assert.deepEqual(M.setSource(updated,day,'new','regular'),state);
});
test('reserve periods handle January and exclude later months from year to date',()=>{
  const state=fresh();
  for(const [key,p] of [['2025-12-31',5],['2026-01-01',6],['2026-02-01',7]])
    state.x[key]=[{id:key,p,q:1,fromReserve:true}];
  assert.deepEqual(M.reserveStats(state,new Date(2026,0,10)),{month:600,previous:500,year:600,lifetime:1800});
});
