// Delivery phrasings the built-in rules must read (used when the text model is down).
// Run after a build, from apps/api: node test/heuristic-material.cjs
const { HeuristicEngine } = require(process.cwd() + '/dist/ai/heuristic.engine');
const cases = [
  ['200 bori cement Rakesh Traders se aaya', ['Rakesh Traders'], 'Rakesh Traders', 'Cement', 200],
  ['200 bori cement Rakesh Traders se aaya', [], 'Rakesh Traders', 'Cement', 200],
  ['200 bori cement Sharma Building Material se aaya', [], 'Sharma Building Material', 'Cement', 200],
  ['4 ton sariya Gupta Hardware se aaya', [], 'Gupta Hardware', 'Sariya', 4],
  ['Rakesh Traders se 200 bori cement aaya', ['Rakesh Traders'], 'Rakesh Traders', 'Cement', 200],
  ['Rakesh Traders se 200 bori cement aaya', [], 'Rakesh Traders', 'Cement', 200],
  ['aaya 200 bori cement rakesh traders se', [], 'Rakesh Traders', 'Cement', 200],
  ['aaya rakesh traders se 200 bori cement', [], 'Rakesh Traders', 'Cement', 200],
  ['10 trolley ret Mohan se aayi', [], 'Mohan', 'Ret', 10],
  ['50 pipe Ramesh se aaya', [], 'Ramesh', 'Pipe', 50],
  ['4 ton sariya leke aaya', [], null, 'Sariya', 4],
  ['10 trolley ret aayi', [], null, 'Ret', 10],
  ['200 bags ultratech cement from Rakesh Traders challan 4471', [], 'Rakesh Traders', 'Ultratech Cement', 200],
];
(async () => {
  let bad = 0;
  for (const [t, d, dealer, mat, qty] of cases) {
    const r = await new HeuristicEngine().interpret({ text: t }, { role: 'SUPERVISOR', sites: ['Jhatikara'], engineers: [], dealers: d, today: '' });
    const m = r.material;
    const i = m?.items?.[0];
    const ok = r.intent === 'MATERIAL_RECEIPT' && (m.dealerName ?? null) === dealer && i?.material === mat && i?.qty === qty;
    bad += !ok;
    console.log(ok ? '✔' : '✘', t.padEnd(56), d.length ? '(known)' : '       ', r.intent, m?.dealerName ?? null, JSON.stringify(m?.items));
  }
  console.log(bad ? bad + ' wrong' : 'all right');
  process.exitCode = bad ? 1 : 0;
})();
