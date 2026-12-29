// Passe au crible les comptes annuels publiés à la SEC (gratuit, officiel) et écrit marche.json.
// Lancé par .github/workflows/marche.yml. Aucune dépendance. Critères inspirés de la méthode Buffett, calculés ici, sans IA.
import fs from "node:fs";
// La SEC exige un vrai contact pour les lectures automatiques : e-mail rangé dans le secret GitHub SEC_CONTACT, jamais dans le code.
if (!/^\S+@\S+\.\S+$/.test(process.env.SEC_CONTACT || "")) throw new Error("secret SEC_CONTACT manquant (e-mail de contact)");
const UA = { "user-agent": "Finly " + process.env.SEC_CONTACT, "accept-encoding": "gzip, deflate" };
const now = new Date(), LAST = now.getUTCFullYear() - (now.getUTCMonth() >= 4 ? 1 : 2), YEARS = [4, 3, 2, 1, 0].map(k => LAST - k);
const wait = ms => new Promise(r => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; i < 4; i++) {
    await wait(130); // la SEC accepte 10 demandes par seconde au maximum
    try {
      const r = await fetch(url, { headers: UA });
      if (r.ok) return await r.json();
      if (r.status === 404) return null;
      console.log("SEC", r.status, url);
      if (r.status === 403) throw Object.assign(new Error("refus de la SEC : " + (await r.text()).replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 900)), { stop: true });
    } catch (e) { if (e.stop) throw e; console.log("réseau", e.message, url); }
    await wait(2000 * (i + 1));
  }
  throw new Error("SEC injoignable : " + url);
}
const FX = { USD: 1, EUR: 1.1, GBP: 1.27, CHF: 1.15, DKK: 0.147 }; // ordre de grandeur, sert seulement au filtre de taille
const T = {
  "us-gaap": { ni: ["NetIncomeLoss", "ProfitLoss"], rev: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax"], eq: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"], debt: ["LongTermDebt", "LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations"], ocf: ["NetCashProvidedByUsedInOperatingActivities"], cx: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"] },
  "ifrs-full": { ni: ["ProfitLossAttributableToOwnersOfParent", "ProfitLoss"], rev: ["Revenue"], eq: ["EquityAttributableToOwnersOfParent", "Equity"], debt: ["LongtermBorrowings", "NoncurrentPortionOfNoncurrentBorrowings", "Borrowings"], ocf: ["CashFlowsFromUsedInOperatingActivities"], cx: ["PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities"] }
};
const MAX = { rev: 1, debt: 1 }; // plusieurs libellés possibles : on garde le plus élevé (prudent pour la dette)
const all = new Map(); // cik|devise -> données
for (const [tax, tags] of Object.entries(T)) for (const cur of tax === "us-gaap" ? ["USD"] : Object.keys(FX)) for (const [k, names] of Object.entries(tags)) for (const y of (k === "debt" ? [LAST] : YEARS)) for (const n of names) {
  const inst = k === "eq" || k === "debt", d = await get(`https://data.sec.gov/api/xbrl/frames/${tax}/${n}/${cur}/CY${y}${inst ? "Q4I" : ""}.json`);
  for (const x of (d && d.data) || []) {
    const id = x.cik + "|" + cur; let c = all.get(id); if (!c) all.set(id, c = { cik: x.cik, cur, name: x.entityName, ni: {}, rev: {}, eq: {}, debt: {}, ocf: {}, cx: {} });
    if (c[k][y] == null || (MAX[k] && x.val > c[k][y])) c[k][y] = x.val;
  }
}
const lues = new Set([...all.values()].filter(c => c.ni[LAST] != null).map(c => c.cik)).size;
console.log("entreprises lues :", lues);
if (lues < 2000) throw new Error("trop peu de données, fichier non remplacé");
const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
let L = [...all.values()].filter(c => YEARS.every(y => c.ni[y] != null) && YEARS.filter(y => c.rev[y] > 0).length >= 4 && c.eq[LAST] != null && avg(YEARS.map(y => c.ni[y])) * FX[c.cur] >= 3e8);
{ const best = new Map(); for (const c of L) if (!best.has(c.cik)) best.set(c.cik, c); L = [...best.values()]; }
console.log("assez grandes, 5 ans de comptes :", L.length);

const OVR = { jeux: "EA TTWO RBLX NFLX DIS SONY NTES WBD SPOT LYV", paiement: "V MA PYPL FISV FI GPN AXP FIS XYZ WEX CPAY", sport: "NKE DECK ONON LULU AS", tech: "GOOGL GOOG META AMAT LRCX KLAC ASML ADP UBER ABNB BKNG", luxe: "RACE TPR RL EL", beaute: "EL ELF COTY PG CL", auto: "TSLA", distrib: "AMZN CPRT", food: "MCD SBUX YUM CMG" };
function sector(sic, tk) {
  for (const k of ["beaute", "jeux", "paiement", "sport", "tech", "luxe", "auto", "distrib", "food"]) if (OVR[k].split(" ").includes(tk)) return k;
  const s = +sic, i = (a, b) => s >= a && s <= b;
  if (s === 2844) return "beaute";
  if (i(2833, 2836) || i(3841, 3851) || i(8000, 8099) || s === 6324 || s === 5122 || s === 5047 || s === 8731) return "sante";
  if (i(3021, 3021) || s === 3949) return "sport";
  if (i(3570, 3579) || i(3670, 3679) || i(7370, 7374) || s === 3661 || s === 3663 || s === 3559) return "tech";
  if (i(2300, 2399) || i(3100, 3199) || i(3910, 3919) || s === 3873) return "luxe";
  if (i(100, 299) || i(2000, 2099) || i(5140, 5149) || i(5810, 5812)) return "food";
  if (i(1200, 1399) || i(2900, 2999) || i(4900, 4939) || i(5171, 5172) || i(4610, 4619)) return "energie";
  if (i(6000, 6499) && s !== 6189 && s !== 6221) return "banque";
  if (i(3711, 3716) || s === 3751 || i(5500, 5531)) return "auto";
  if (i(7810, 7999) || s === 3944) return "jeux";
  if (i(4810, 4899)) return "telecom";
  if (i(5000, 5999)) return "distrib";
  if (i(1500, 1799) || i(3400, 3569) || i(3580, 3699) || i(3720, 3829) || i(4000, 4799)) return "indus";
  return "autre";
}
const r1 = x => Math.round(x * 10) / 10, out = [];
for (const c of L) {
  const s = await get(`https://data.sec.gov/submissions/CIK${String(c.cik).padStart(10, "0")}.json`);
  const tk = s && s.tickers && s.tickers[0]; if (!tk || !(s.exchanges || []).some(e => /nyse|nasdaq/i.test(e || ""))) continue;
  if ([6189, 6221, 6770, 6792, 6798].includes(+s.sic)) continue; // fonds, trusts, foncières : cette grille ne s'y applique pas
  const sec = sector(s.sic, tk), fin = sec === "banque";
  const ni = YEARS.map(y => c.ni[y]), my = YEARS.filter(y => c.rev[y] > 0), ey = YEARS.filter(y => c.eq[y] > 0);
  const roe = c.eq[LAST] > 0 && ey.length >= 4 ? avg(ey.map(y => c.ni[y] / c.eq[y])) * 100 : null, mar = avg(my.map(y => c.ni[y] / c.rev[y])) * 100;
  const mean = avg(ni), debt = fin || c.debt[LAST] == null || mean <= 0 ? null : c.debt[LAST] / mean;
  const fy = YEARS.filter(y => c.ocf[y] != null && c.cx[y] != null), fcf = fin || fy.length < 4 || mean <= 0 ? null : avg(fy.map(y => c.ocf[y] - c.cx[y])) / mean * 100;
  const pos = ni.every(x => x > 0), steady = pos ? Math.min(...ni) / Math.max(...ni) : 0;
  // 1 rempli, 0 non rempli, null pas mesurable
  const k = [pos ? 1 : 0, roe == null ? null : +(roe >= 15), +(mar >= 10), debt == null ? null : +(debt <= 4), fcf == null ? null : +(fcf >= 80), +(ni[4] > ni[0] && pos)];
  const q = k.reduce((a, x) => a + (x == null ? 0.4 : x), 0) * 10 + Math.min(roe || 0, 40) / 4 + Math.min(Math.max(mar, 0), 40) / 4 + steady * 10;
  out.push({ t: tk, n: s.name, s: sec, d: String(s.sicDescription || ""), c: c.cur, p: String((s.addresses && s.addresses.business && s.addresses.business.stateOrCountryDescription) || ""), ni: ni.map(x => Math.round(x / 1e6)), roe: roe == null ? null : r1(roe), m: r1(mar), dt: debt == null ? null : r1(debt), f: fcf == null ? null : Math.round(fcf), k, q: r1(q) });
}
out.sort((a, b) => b.q - a.q);
const pass = out.filter(x => x.k.every(v => v !== 0) && x.k.filter(v => v === 1).length >= (x.s === "banque" ? 4 : 5)).length;
if (out.length < 200) throw new Error("trop peu d'entreprises retenues, fichier non remplacé");
fs.writeFileSync("marche.json", JSON.stringify({ maj: now.toISOString().slice(0, 10), ans: YEARS, lues, grandes: out.length, ok: pass, l: out }));
console.log("retenues :", out.length, "· tous critères :", pass, "·", fs.statSync("marche.json").size, "octets");
const cnt = {}; out.forEach(x => { const z = cnt[x.s] = cnt[x.s] || []; if (z.length < 6) z.push(x.t + ":" + x.q); }); console.log(cnt);
