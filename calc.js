/* Калькулятор Аквилон: перенос формул из файла «Аквилон Калькулятор 11.12.2026.xlsx» (ранее — «декабрь 2026»)
   (листы «Рассрочка», «Траншевая ипотека», «Субсидированная ипотека», служебные «Расчёты» и «Справочник»).
   Расчёт повторяет Excel до копейки: те же округления, капитализация, проверки доступности.
   Условия меняются раз в месяц — правьте только блок AKV ниже. */

const AKV = {
  source: 'Калькулятор Аквилон от 11.12.2026',
  // Справочник: объекты калькулятора. disc — скидка при 100% оплате (действует и при рассрочке);
  // inst — годовая ставка удорожания рассрочки 1-й/2-й/3-й год; until — рассрочка не позднее;
  // finish — можно ли добавить отделку; tr — траншевая ипотека: ставки удорожания по годам, дата третьего транша, ставка банка.
  objects: {
    'INDY TOWERS':         {disc: .05, inst: [.14, .12, .10], until: '2027-09-30', finish: false, tr: {rates: [.12, .10, .08], third: '2027-07-31', bank: .192}},
    'INDY 2':              {disc: .05, inst: [.12, .10, .08], until: '2029-09-30', finish: false, tr: {rates: [.12, .10, .08], third: '2029-07-31', bank: .192}},
    'NEXUS':               {disc: .05, inst: [.14, .12, .10], until: '2029-09-30', finish: false, tr: {rates: [.12, .10, .08], third: '2029-07-31', bank: .197}},
    'SIGNAL for Life':     {disc: 0,   inst: [.10, .10, .10], until: '2027-09-30', finish: true,  tr: {rates: [.10, .10, .08], third: '2027-07-31', bank: .192}},
    'SIGNAL for Business': {disc: 0,   inst: [.14, .12, .10], until: '2027-09-30', finish: false, tr: {rates: [.12, .10, .08], third: '2027-07-31', bank: .192}},
    'BESIDE 2.0':          {disc: .05, inst: [.14, .12, .10], until: '2027-09-30', finish: true,  tr: {rates: [.12, .10, .08], third: '2027-04-30', bank: .192}},
    'The LOT':             {disc: .10, inst: [.14, .12, .10], until: '2029-09-30', finish: false, tr: {rates: [.12, .10, .08], third: '2029-07-31', bank: .192}}
    // 'Korp. Молодежная' (disc 0, 7/6/5%, до 30.09.2029, без траншей) — в фидах такого ЖК нет
  },
  // какой объект калькулятора у квартиры с сайта: ЖК + начало названия корпуса
  objectOf: f => {
    const n = PRJ[f.p]?.name || '';
    if (n === 'Инди Тауэрз') return f.h.startsWith('Очередь 2') ? 'INDY 2' : 'INDY TOWERS';
    if (n === 'Нексус') return 'NEXUS';
    if (n === 'Бисайд 2.0') return 'BESIDE 2.0';
    if (n === 'ЛОТ') return 'The LOT';
    if (n === 'Сигнал') return /for business/i.test(f.h) ? 'SIGNAL for Business' : 'SIGNAL for Life';
    return null;
  },
  finishPerM2: 45000,           // отделка, ₽ за м² (скидка на отделку не действует)
  bookingShare: .01,            // бронирование — 1% от итоговой суммы договора, входит в ПВ
  control: [[12, .25], [24, .50]],   // к 12-му мес. внесено не меньше 25% суммы договора, к 24-му — 50%
  monthlyPcts: [.0025, .005, .0075, .01, .0125, .015],
  midPcts: [0, .05, .10, .15, .20],
  // новогодняя акция: ПВ 27%, 27 000 ₽ в месяц; 27 мес. с промежуточным 27% на 20-м месяце или 20 мес. без промежуточного
  promo: {pv: .27, monthly: 27000, long: 27, mid: 20, midShare: .27, short: 20},
  tranche: {years: [7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], minFirst: 100000,
            pvList: Array.from({length: 80}, (_, i) => i ? (20 + i) / 100 : .201), firstShares: [0,.05,.10,.15,.20,.25,.30,.35,.40,.45,.50], second: [0,.05,.10,.15,.20,.25,.30,.35,.40,.45,.50]},
  // ипотека банков: ставка, срок, КВ — надбавка банка к цене (% от суммы кредита). Цена = цена со скидкой + кредит × КВ, бронь 50 000 ₽.
  banks: [
    {bank: 'Альфа-Банк', rate: .1289, rows: [[10, .098], [15, .1341], [20, .1597], [30, .1805]]},
    {bank: 'Совкомбанк', rate: .1249, rows: [[10, .10], [15, .10], [20, .145], [30, .19]]},
    {bank: 'МКБ', rate: .119, rows: [[15, .155]]},
    {bank: 'МКБ', rate: .1239, rows: [[15, .139]]}
  ],
  bankBooking: 50000, minPv: .201,
  // спецпрограмма ВТБ только для Нексуса: цена без скидки, бронь 1%
  vtb: {object: 'NEXUS', progs: [['ВТБ, зарплатный клиент', .1475], ['ВТБ, общие условия', .1515]], years: [7, 10, 15, 20, 25, 30]}
};

/* ---------- математика Excel ---------- */
const r2 = x => Math.round((x + Number.EPSILON * Math.sign(x)) * 100) / 100;
const r0 = x => Math.round(x);
const r8 = x => Math.round(x * 1e8) / 1e8;
const xPMT = (rate, n, pv) => rate ? pv * rate / (1 - Math.pow(1 + rate, -n)) : pv / n;
const xBAL = (rate, n, pmt, pv) => { const k = Math.pow(1 + rate, n); return pv * k - pmt * (k - 1) / rate; };   // −FV(rate, n, −pmt, pv)
const D = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const edate = (d, n) => { const y = d.getFullYear(), m = d.getMonth() + n, last = new Date(y, m + 1, 0).getDate(); return new Date(y, m, Math.min(d.getDate(), last)); };
const monthsBetween = (a, b) => Math.max(0, (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0));
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* ---------- лист «Рассрочка» ---------- */
function installmentCalc({obj, price, pv, n, date, finish, area}) {
  const O = AKV.objects[obj];
  const disc = O.disc, C15 = price * (1 - disc), C16 = finish && O.finish ? AKV.finishPerM2 * area : 0;
  const C17 = C15 + C16, C18 = price * pv, C19 = C17 - C18, until = D(O.until);
  const pvR = Math.round(pv * 1e6) / 1e6;
  const I2 = monthsBetween(date, until), J2 = Math.min(36, I2);
  const H2 = pvR < .05 ? 36 : Math.floor(Math.round(pv * 100 * 1e6) / 1e6);
  const E2 = Math.min(H2, I2, 36), F2 = pvR <= .05 ? 1 : 5;
  const okFixed = Number.isInteger(n) && n >= F2 && n <= E2, okEqual = Number.isInteger(n) && n >= 1 && n <= J2;
  const rate = m => O.inst[Math.min(Math.floor((m - 1) / 12), 2)] / 12;
  const control = (rows, total, first = C18) => {          // первый контрольный месяц с недобором (99 — нет)
    for (const [W, X] of AKV.control) {
      const paid = first + rows.filter(r => r.m <= W).reduce((s, r) => s + r.pay + r.mid, 0);
      if (paid / total < X - 1e-7) return [W, X];
    }
    return null;
  };
  const base = {obj, disc, C15, finishCost: C16, cash: C17, pvSum: C18, rest: C19, until: O.until,
    fixedRange: [F2, E2], equalMax: J2, pvR, rates: O.inst};
  const finishVar = (v, rows) => {
    const total = C17 + rows.reduce((s, r) => s + r.int, 0);
    const book = Math.min(AKV.bookingShare * total, v.pvSum ?? C18);
    return {...v, rows, total, markup: total - (price + C16), markupPct: total / (price + C16) - 1, book, pvNoBook: (v.pvSum ?? C18) - book};
  };
  const vars = [];
  // 30 фиксированных вариантов: ежемесячно mp от стоимости, промежуточные ip от стоимости на 12-й и 24-й мес.
  for (const mp of AKV.monthlyPcts) for (const ip of AKV.midPcts) {
    const rows = []; let G = C19;
    if (C19 > 0 && n >= 1) for (let m = 1; m <= n; m++) {
      const H = r2(G * rate(m));
      const J = (m === 12 || m === 24) && m < n ? Math.min(price * ip, G + H) : 0;
      const I = m === n ? G + H - J : Math.min(price * mp, G + H - J);
      const K = r2(Math.max(0, G + H - I - J));
      rows.push({m, start: G, int: H, pay: I, mid: J, end: K}); G = K;
    }
    const v = finishVar({kind: 'F', mp, ip, monthly: price * mp, name: `${(mp * 100).toLocaleString('ru-RU')}% в мес. · ${ip ? 'промежуточные ' + ip * 100 + '%' : 'без промежуточных'}`}, rows);
    v.mid12 = rows[11]?.mid || 0; v.mid24 = rows[23]?.mid || 0; v.last = rows[n - 1]?.pay || 0;
    const ctl = rows.length ? control(rows, v.total) : null;
    v.status = C19 <= 0 ? 'ПВ не меньше цены со скидкой — рассрочка не нужна'
      : !okFixed ? 'Срок недоступен для фикс. % при этом ПВ/объекте'
      : pvR < .05 ? 'Недоступен при ПВ менее 5%'
      : ip > 0 && n <= 12 ? 'Промежуточный не применяется: срок ≤ 12 мес.'
      : v.last <= .5 ? 'Невозможен: долг гасится раньше срока'
      : ctl ? `Недоступен: за ${ctl[0]} мес. внесено менее ${ctl[1] * 100}% суммы договора`
      : ip > 0 && n <= 24 ? 'Доступен (промежуточный только на 12-й мес.)' : 'Доступен';
    v.ok = C19 > 0 && okFixed && !(pvR < .05) && (ip === 0 || n > 12) && v.last > .5 && !ctl;
    vars.push(v);
  }
  // вариант 31: равными платежами (аннуитет с капитализацией)
  {
    let k = 1, w = 0;
    for (let m = 1; m <= Math.min(n, 36); m++) { k *= 1 + rate(m); w += 1 / k; }
    const E44 = w ? r2(C19 / w) : 0;
    const rows = []; let G = C19;
    if (C19 > 0 && n >= 1) for (let m = 1; m <= n; m++) {
      const H = r2(G * rate(m)), I = m === n ? G + H : Math.min(E44, G + H), K = r2(Math.max(0, G + H - I));
      rows.push({m, start: G, int: H, pay: I, mid: 0, end: K}); G = K;
    }
    const v = finishVar({kind: 'E', monthly: E44, name: 'Равными платежами'}, rows);
    v.mid12 = v.mid24 = 0; v.last = rows[n - 1]?.pay || 0;
    const ctl = rows.length ? control(rows, v.total) : null;
    v.status = C19 <= 0 ? 'ПВ не меньше цены со скидкой — рассрочка не нужна' : !okEqual ? 'Срок недопустим для объекта'
      : ctl ? `Недоступен: за ${ctl[0]} мес. внесено менее ${ctl[1] * 100}% суммы договора` : 'Доступен';
    v.ok = C19 > 0 && okEqual && v.last > .5 && !ctl;
    vars.push(v);
  }
  // новогодняя акция: ПВ 27%, 27 000 ₽/мес; 27 мес. с промежуточным на 20-м или 20 мес.
  for (const len of [AKV.promo.long, AKV.promo.short]) {
    const P = AKV.promo, pvSum = r2(price * P.pv), midSum = len === P.long ? r2(price * P.midShare) : 0;
    const rows = []; let G = r2(C17 - pvSum);
    const start = G;
    for (let m = 1; m <= len; m++) {
      const H = r2(G * rate(m));
      const J = len === P.long && m === P.mid ? Math.min(midSum, Math.max(0, G + H)) : 0;
      const I = Math.max(0, r2(m === len ? G + H - J : Math.min(P.monthly, G + H - J)));
      const K = Math.max(0, r2(G + H - I - J));
      rows.push({m, start: G, int: H, pay: I, mid: J, end: K}); G = K;
    }
    const v = {kind: 'P', name: `Новогодняя рассрочка (${len} мес., ПВ ${P.pv * 100}%)`, monthly: P.monthly, pvSum, rows};
    v.total = r2(C17 + rows.reduce((s, r) => s + r.int, 0));
    v.markup = v.total - (price + C16); v.markupPct = v.total / (price + C16) - 1;
    v.book = Math.min(AKV.bookingShare * v.total, pvSum); v.pvNoBook = pvSum - v.book;
    v.mid20 = rows[P.mid - 1]?.mid || 0; v.mid12 = v.mid24 = 0; v.last = rows[len - 1].pay;
    const ctl = len === P.short ? control(rows, v.total, pvSum) : null;    // для 27 мес. в файле проверка взносов отключена
    v.status = edate(date, len) > until ? `Недоступен: срок по объекту меньше ${len} мес.`
      : start <= 0 ? 'ПВ не меньше цены со скидкой'
      : v.last <= .5 || (len === P.long && v.mid20 !== midSum) ? 'Невозможен: долг гасится раньше срока'
      : ctl ? `Недоступен: за ${ctl[0]} мес. внесено менее ${ctl[1] * 100}% суммы договора` : 'Доступен';
    v.ok = v.status === 'Доступен'; v.n = len;
    vars.push(v);
  }
  const ok = vars.filter(v => v.ok);
  base.best = ok.length ? ok.reduce((a, b) => b.total < a.total ? b : a) : null;
  return {...base, vars};
}

/* ---------- лист «Траншевая ипотека» ---------- */
function trancheCalc2({obj, price, pv, date, finish, area, years, second}) {
  const O = AKV.objects[obj], T = O.tr, C21 = AKV.bookingShare;
  const C16 = O.disc, C17 = r2(price * (1 - C16)), C18 = finish && O.finish ? r2(AKV.finishPerM2 * area) : 0, C19 = r2(C17 + C18);
  const [E17, E18, E19] = T.rates, C13 = T.bank, C20 = D(T.third);
  const U5 = 12 * (C20.getFullYear() - date.getFullYear()) + C20.getMonth() - date.getMonth();
  const U6 = U5 < 1 ? 0 : U5 - (edate(date, U5) > C20 ? 1 : 0);
  const U15 = AKV.tranche.years.includes(years);
  const U7 = U15 && U6 >= 1 && U6 < 12 * years;
  const U8 = AKV.tranche.pvList.some(x => Math.abs(x - pv) < 1e-9);
  const U11 = U7 ? Math.pow(1 + E17 / 12, Math.min(U6, 12)) * Math.pow(1 + E18 / 12, Math.max(0, Math.min(U6 - 12, 12))) * Math.pow(1 + E19 / 12, Math.max(0, U6 - 24)) - 1 : 0;
  const U16 = U7 ? Math.pow(1 + E18 / 12, Math.min(12, Math.max(0, U6 - 12))) * Math.pow(1 + E19 / 12, Math.max(0, U6 - 24)) - 1 : 0;
  const U18 = U7 && edate(date, 12) <= C20;
  const U17 = AKV.tranche.second.some(x => Math.abs(x - second) < 1e-9) && (second === 0 || U18);
  const C22 = 12 * years - U6, rm = C13 / 12;
  const vars = AKV.tranche.firstShares.map((u, i) => {
    const K = r8(C21 + (1 - C21) * pv + u);
    const L = U7 && U8 && U17 && K < 1 ? r0((C19 * (1 + U11) - (u === 0 ? AKV.tranche.minFirst * U11 : 0)) / (1 + U11 * K + second * U16)) : 0;
    const M = r0(L * C21) + r0((L - r0(L * C21)) * pv);
    const N = u === 0 ? AKV.tranche.minFirst : r0(L * u);
    const R = U17 ? r0(L * second) : 0;
    const O_ = r2(L - M - N - R);
    const ok = U7 && U8 && U17 && L > 0 && N >= AKV.tranche.minFirst && K < 1 && C19 - M - N > 0 && O_ > 0 && (U6 < 12 || 2 * (M + N + R) >= L);
    if (!ok) return {i: i + 1, u, ok: false};
    const G = r2(xPMT(rm, 12 * years, N));
    const S = r0(Math.max(0, xBAL(rm, R > 0 ? 12 : U6, G, N)));
    const H = second === 0 ? r2(xPMT(rm, C22, S + O_)) : U6 <= 12 ? null : r2(xPMT(rm, 12 * years - 12, S + R));
    const V = R === 0 ? S : U6 === 12 ? S + R : r0(Math.max(0, xBAL(rm, U6 - 12, H, S + R)));
    const I = second === 0 ? null : r2(xPMT(rm, C22, V + O_));
    const B = r0(L * C21);
    return {i: i + 1, u, ok: true, book: B, pv: r0((L - B) * pv), t1: N, t2: second === 0 ? O_ : R, t3: second === 0 ? null : O_, pay1: G, pay2: H, pay3: I, total: L};
  });
  const msg = !(U7 && U8 && U15) ? 'Проверьте дату договора, ПВ и срок кредита.'
    : !U17 ? (U18 ? 'Выберите второй транш от 0% до 50% с шагом 5%.' : 'До даты по объекту меньше года — второй транш недоступен, выберите 0%.')
    : !vars.some(v => v.ok) ? 'Нет доступных вариантов: проверьте суммы траншей.' : '';
  return {C17, C19, finishCost: C18, rate: C13, months: U6, third: T.third, after: C22, canSecond: U18, vars, msg, disc: C16};
}

/* ---------- лист «Субсидированная ипотека» ---------- */
function bankCalc({obj, price, loan}) {
  const O = AKV.objects[obj], disc = price * O.disc, base = price - disc, out = [];
  for (const b of AKV.banks) for (const [y, kv] of b.rows) {
    const J = r0(base + loan * kv), I = J - AKV.bankBooking, pv = I - loan;
    out.push({bank: b.bank, years: y, rate: b.rate, kv, total: J, ddu: I, book: AKV.bankBooking, pv: (I - loan) / I < AKV.minPv ? null : pv, pvPct: pv / I, pay: xPMT(b.rate / 12, y * 12, loan)});
  }
  if (obj === AKV.vtb.object) for (const [name, rate] of AKV.vtb.progs) for (const y of AKV.vtb.years) {
    const J = price, H = J * .01, I = J - H, pv = I - loan;
    out.push({bank: name, years: y, rate, kv: 0, total: J, ddu: I, book: H, pv: (I - loan) / I < AKV.minPv ? null : pv, pvPct: pv / I, pay: xPMT(rate / 12, y * 12, loan), vtb: true});
  }
  return {disc, base, rows: out};
}

if (typeof module !== 'undefined') module.exports = {AKV, installmentCalc, trancheCalc2, bankCalc, edate, monthsBetween};

/* ================= Чистовая отделка (BESIDE 2.0, SIGNAL for Life) ================= */
// Базово квартиры в предчистовой; кнопкой в окне квартиры можно выбрать чистовую: +45 000 ₽ × площадь.
// Выбор действует на цену в окне, калькулятор, PDF и сторис этой квартиры.
const FIN = new Set();
const canFinish = f => !f.bk && !!AKV.objects[AKV.objectOf(f)]?.finish;
const finishCost = f => r2(AKV.finishPerM2 * f.a);
function withFinish(f) {
  if (!f || !FIN.has(f.id) || !canFinish(f)) return f;
  const x = finishCost(f);
  return {...f, pr: f.pr + x, fp: f.fp + x, dec: 'Чистовая отделка', finX: x};
}
const finishChip = f => canFinish(f) ? `<button class="chip finbtn ${f.finX ? 'on' : ''}" data-finish="${f.id}">${f.finX ? '✓ С чистовой отделкой · +' + fmt(f.finX) : 'Выбрать с чистовой отделкой +' + fmt(finishCost(f))}</button>` : '';
document.addEventListener('click', e => {
  const b = e.target.closest('[data-finish]'); if (!b) return;
  const id = b.dataset.finish; FIN.has(id) ? FIN.delete(id) : FIN.add(id);
  const box = document.querySelector('.fm-info'), y = box?.scrollTop, wy = scrollY, fy = document.querySelector('.fm-box')?.scrollTop;
  openModal(id);
  const nb = document.querySelector('.fm-info'); if (nb) nb.scrollTop = y;
  const fb = document.querySelector('.fm-box'); if (fb) fb.scrollTop = fy; scrollTo(0, wy);
});

/* ================= Выбранная рассрочка (идёт в PDF) ================= */
// SEL[id] = {key, ...снимок цифр варианта}; обновляется при каждой перерисовке калькулятора
const SEL = {};
const varKey = v => v.kind === 'F' ? `F${v.mp}_${v.ip}` : v.kind === 'E' ? 'E' : 'P' + v.rows.length;
const akvSelected = f => SEL[f?.id] || null;

/* ================= Окно квартиры: блок «Калькулятор Аквилон» ================= */
const AK = {id: null};
const pct = (x, d = 1) => (x * 100).toLocaleString('ru-RU', {maximumFractionDigits: d}) + '%';
const rub = n => n == null ? '—' : fmt(n);
const todayIso = () => isoDay(new Date());
function akState(f) {
  if (AK.id === f.id) return AK;
  const obj = AKV.objectOf(f);
  Object.assign(AK, {id: f.id, obj, tab: 'tr', pv: 20, n: null, date: todayIso(), finish: false, trPv: .201, years: 30, second: 0, loan: null, open: null});
  return AK;
}
const akDate = S => { const d = S.date ? D(S.date) : new Date(); d.setHours(0, 0, 0, 0); return d; };

// part 'inst' — рассрочка (под планировкой), иначе — 100% оплата и ипотека (справа)
function akvBlock(f, part) {
  if (f.bk) return '';
  const fin = !!f.finX; f = BY[f.id] || f;
  const S = akState(f); if (!S.obj) return '';
  S.finish = fin;
  const O = AKV.objects[S.obj];
  if (part === 'inst') return `<div class="card akv akv-inst" id="akvi">
    <div class="akv-head"><h3>Рассрочка Аквилон</h3><span class="fine">${esc(S.obj)} · ${esc(AKV.source)}</span></div>
    <div class="akv-body">${akInst(f, S)}</div>
  </div>`;
  if (S.tab === 'inst') S.tab = 'tr';
  const tabs = [['tr', 'Траншевая ипотека'], ['bank', 'Ипотека банков']];
  return `<div class="card akv" id="akv">
    <div class="akv-head"><h3>Калькулятор Аквилон</h3><span class="fine">${esc(S.obj)} · ${esc(AKV.source)}</span></div>
    <div class="akv-cash num"><span>100% оплата${O.disc ? ` · скидка ${pct(O.disc)}` : ''}${S.finish ? ' · с чистовой отделкой' : ''}</span><b>${rub(f.pr * (1 - O.disc) + (S.finish ? finishCost(f) : 0))}</b></div>
    <div class="akv-tabs">${tabs.map(([k, l]) => `<button data-akv-tab="${k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="akv-body">${S.tab === 'tr' ? akTr(f, S) : akBank(f, S)}</div>
  </div>`;
}

function akFinish(f, S, O) {
  return O.finish ? `<div class="fine akv-note">${S.finish ? `Расчёт с чистовой отделкой: +${rub(finishCost(f))} (${fmt(AKV.finishPerM2)} × ${area(f.a)}), скидка на отделку не действует.` : 'Расчёт в предчистовой отделке. Чистовую можно выбрать кнопкой выше.'}</div>` : '';
}
function akSched(v) {
  return `<details class="akv-sch"><summary>График платежей</summary><div class="akv-tbl"><table class="num"><tr><th>Мес.</th><th>Платёж</th><th>Промежут.</th><th>Остаток</th></tr>${v.rows.map(r => `<tr><td>${r.m}</td><td>${rub(r.pay)}</td><td>${r.mid ? rub(r.mid) : ''}</td><td>${rub(r.end)}</td></tr>`).join('')}</table></div></details>`;
}
function akInst(f, S) {
  const O = AKV.objects[S.obj], date = akDate(S);
  const probe = installmentCalc({obj: S.obj, price: f.pr, pv: S.pv / 100, n: 1, date, finish: S.finish, area: f.a});
  const maxN = Math.max(probe.fixedRange[1], probe.equalMax);
  // по умолчанию — самый длинный срок, при котором доступны фиксированные варианты (их больше всего)
  if (!S.n || S.n > maxN) S.n = probe.fixedRange[1] >= probe.fixedRange[0] && probe.pvR >= .05 ? probe.fixedRange[1] : maxN || 1;
  const x = installmentCalc({obj: S.obj, price: f.pr, pv: S.pv / 100, n: S.n, date, finish: S.finish, area: f.a});
  const pin = v => varKey(v) === 'P' + AKV.promo.long ? 0 : 1;   // новогодняя на 27 мес. (ПВ 27%) — всегда первой
  const ok = x.vars.filter(v => v.ok).sort((a, b) => pin(a) - pin(b) || a.total - b.total), no = x.vars.filter(v => !v.ok);
  const fmtD = d => d.toLocaleDateString('ru-RU');
  // снимок выбранного варианта для PDF (пересчитывается при смене ПВ/срока/даты/отделки)
  const sel = SEL[f.id], sv = sel && ok.find(v => varKey(v) === sel.key);
  if (sel && !sv) delete SEL[f.id];
  if (sv) {
    const len = sv.kind === 'P' ? sv.rows.length : S.n, mids = [];
    if (sv.mid12) mids.push(['Промежуточный, 12-й мес.', sv.mid12]);
    if (sv.mid24) mids.push(['Промежуточный, 24-й мес.', sv.mid24]);
    if (sv.mid20) mids.push(['Промежуточный, 20-й мес.', sv.mid20]);
    SEL[f.id] = {key: sel.key, name: sv.name, len, till: fmtD(edate(date, len)), pv: sv.pvSum ?? x.pvSum,
      pvPct: sv.kind === 'P' ? AKV.promo.pv * 100 : S.pv, monthly: sv.monthly, last: sv.last, total: sv.total, mids, obj: S.obj, finish: S.finish};
  }
  const card = v => {
    const len = v.kind === 'P' ? v.rows.length : S.n, picked = SEL[f.id]?.key === varKey(v);
    const mids = v.kind === 'P' ? (v.mid20 ? `<div><small>Промежуточный, 20-й мес.</small><b>${rub(v.mid20)}</b></div>` : '')
      : (v.mid12 ? `<div><small>Промежуточный, 12-й мес.</small><b>${rub(v.mid12)}</b></div>` : '') + (v.mid24 ? `<div><small>Промежуточный, 24-й мес.</small><b>${rub(v.mid24)}</b></div>` : '');
    return `<div class="akv-var ${v === x.best ? 'best' : ''} ${picked ? 'picked' : ''}" data-akv-pick="${varKey(v)}" role="button" tabindex="0">
      <div class="akv-vt"><b>${esc(v.name)}</b>${v === x.best ? '<span class="akv-best">выгоднее всего</span>' : ''}<span class="akv-pickb">${picked ? '✓ Выбрано · в PDF' : 'Выбрать'}</span></div>
      <div class="akv-grid num">
        <div class="akv-term"><small>Срок рассрочки</small><b>${len} мес. · до ${fmtD(edate(date, len))}</b></div>
        <div><small>ПВ${v.kind === 'P' ? ' 27%' : ''} (с бронью)</small><b>${rub(v.pvSum ?? x.pvSum)}</b></div>
        <div><small>${v.kind === 'E' ? 'Платёж в месяц' : 'Ежемесячно'}</small><b>${rub(v.monthly)}</b></div>
        ${mids}
        <div><small>Последний платёж${v.n ? ` (${v.n}-й мес.)` : ''}</small><b>${rub(v.last)}</b></div>
        <div class="akv-total"><small>Итоговая цена квартиры в рассрочку</small><b>${rub(v.total)}</b></div>
      </div>${akSched(v)}</div>`;
  };
  return `<div class="akv-in">
      <label>ПВ, %<input type="number" data-akv="pv" min="1" max="95" step="0.5" value="${S.pv}"></label>
      <label>Срок, мес.<input type="number" data-akv="n" min="1" max="${maxN}" step="1" value="${S.n}"></label>
      <label>Дата договора<input type="date" data-akv="date" value="${esc(S.date)}"></label>
    </div>
    <div class="akv-terms"><span class="fine">Срок рассрочки (макс. ${maxN} мес. — до ${fmtD(D(O.until))}):</span>${[...new Set([3, 6, 8, 10, 12, 18, 24, 30, 36].filter(m => m <= maxN).concat(maxN, S.n, probe.fixedRange[1] >= probe.fixedRange[0] ? probe.fixedRange[1] : []))].sort((a, b) => a - b).map(m =>
      `<button class="${m === S.n ? 'on' : ''} ${probe.pvR >= .05 && m >= probe.fixedRange[0] && m <= probe.fixedRange[1] ? '' : 'eq'}" data-akv-n="${m}" title="${probe.pvR >= .05 && m >= probe.fixedRange[0] && m <= probe.fixedRange[1] ? 'все варианты' : 'только равными платежами / акция'}">${m} мес.</button>`).join('')}</div>
    ${akFinish(f, S, O)}
    <div class="fine akv-note">Фикс. % + промежуточные: ${x.pvR < .05 ? 'недоступны при ПВ менее 5%' : x.fixedRange[1] >= x.fixedRange[0] ? `${x.fixedRange[0]}–${x.fixedRange[1]} мес.` : 'недоступны'} · равными платежами: 1–${x.equalMax} мес. · рассрочка по объекту до ${D(O.until).toLocaleDateString('ru-RU')}. ПВ ${pct(S.pv / 100)} = ${rub(x.pvSum)}, к рассрочке ${rub(x.rest)}.</div>
    ${ok.length ? ok.map(card).join('') : '<div class="warn">При этих условиях нет доступных вариантов — измените ПВ или срок.</div>'}
    ${no.length ? `<details class="akv-no"><summary>Недоступные варианты (${no.length})</summary>${no.map(v => `<div class="pline"><span>${esc(v.name)}</span><b>${esc(v.status)}</b></div>`).join('')}</details>` : ''}`;
}

function akTr(f, S) {
  const O = AKV.objects[S.obj];
  const t = trancheCalc2({obj: S.obj, price: f.pr, pv: S.trPv, date: akDate(S), finish: S.finish, area: f.a, years: S.years, second: S.second});
  if (!t.canSecond && S.second) { S.second = 0; return akTr(f, S); }
  const opt = (list, cur, lab) => list.map(x => `<option value="${x}" ${Math.abs(x - cur) < 1e-9 ? 'selected' : ''}>${lab(x)}</option>`).join('');
  const rows = t.vars.filter(v => v.ok);
  return `<div class="akv-in">
      <label>ПВ<select data-akv="trPv">${opt(AKV.tranche.pvList, S.trPv, x => pct(x))}</select></label>
      <label>Срок, лет<select data-akv="years">${opt(AKV.tranche.years, S.years, x => x)}</select></label>
      <label>Второй транш через год<select data-akv="second" ${t.canSecond ? '' : 'disabled'}>${opt(AKV.tranche.second, S.second, x => pct(x))}</select></label>
      <label>Дата договора<input type="date" data-akv="date" value="${esc(S.date)}"></label>
    </div>
    ${akFinish(f, S, O)}
    <div class="fine akv-note">Ставка банка ${pct(t.rate)} на весь срок (ориентировочно). Третий транш — ${D(t.third).toLocaleDateString('ru-RU')}, через ${t.months} мес.; после него ${t.after} мес. Удорожание ${O.tr.rates.map(pct).join(' / ')} по годам. Цена со скидкой ${pct(t.disc)}: ${rub(t.C19)}.</div>
    ${t.msg ? `<div class="warn">${esc(t.msg)}</div>` : ''}
    ${rows.length ? `<div class="akv-tbl"><table class="num"><tr><th>1-й транш</th><th>Итоговая цена</th><th>Бронь</th><th>ПВ</th><th>Транш 1</th><th>Транш 2</th><th>Транш 3</th><th>Платёж 1</th><th>Платёж 2</th><th>Платёж 3</th></tr>
      ${rows.map(v => `<tr><td>${v.u ? pct(v.u) : '100 000 ₽'}</td><td><b>${rub(v.total)}</b></td><td>${rub(v.book)}</td><td>${rub(v.pv)}</td><td>${rub(v.t1)}</td><td>${rub(v.t2)}</td><td>${rub(v.t3)}</td><td>${rub(v.pay1)}</td><td>${rub(v.pay2)}</td><td>${rub(v.pay3)}</td></tr>`).join('')}</table></div>
      <p class="fine akv-note">Платёж 1 — пока выдан только первый транш; платёж 2 — после второго транша${S.second ? '' : ' (при втором транше 0% — после выдачи остатка)'}; платёж 3 — после третьего транша.</p>` : ''}`;
}

function akBank(f, S) {
  const O = AKV.objects[S.obj], base = f.pr * (1 - O.disc);
  if (!S.loan) S.loan = Math.floor(base * .7 / 100000) * 100000;
  const b = bankCalc({obj: S.obj, price: f.pr, loan: S.loan});
  return `<div class="akv-in"><label>Сумма кредита, ₽<input type="number" data-akv="loan" min="100000" step="100000" value="${S.loan}"></label></div>
    <div class="fine akv-note">Цена = цена со скидкой ${pct(O.disc)} (${rub(base)}) + надбавка банка (КВ) от суммы кредита. Бронь ${rub(AKV.bankBooking)}, ПВ не меньше ${pct(AKV.minPv)}.${S.obj === AKV.vtb.object ? ' ВТБ для Нексуса — по цене без скидки, бронь 1%.' : ''}</div>
    <div class="akv-tbl"><table class="num"><tr><th>Банк</th><th>Срок</th><th>Ставка</th><th>Итого цена</th><th>ПВ</th><th>Платёж в месяц</th></tr>
    ${b.rows.map(r => `<tr><td>${esc(r.bank)}</td><td>${r.years} лет</td><td>${pct(r.rate, 2)}</td><td><b>${rub(r.total)}</b></td><td>${r.pv == null ? '<span class="akv-bad">ПВ менее 20,1%</span>' : `${rub(r.pv)} <small>(${pct(r.pvPct)})</small>`}</td><td>${rub(r.pay)}</td></tr>`).join('')}</table></div>`;
}

function akRedraw() {
  const f = BY[AK.id]; if (!f) return;
  const a = document.getElementById('akv'), i = document.getElementById('akvi');
  if (a) a.outerHTML = akvBlock(withFinish(f));
  if (i) i.outerHTML = akvBlock(withFinish(f), 'inst');
}
document.addEventListener('click', e => {
  const pk = e.target.closest('[data-akv-pick]');
  if (pk && !e.target.closest('details, summary, a, button:not(.akv-pickb)')) {
    const k = pk.dataset.akvPick; if (SEL[AK.id]?.key === k) delete SEL[AK.id]; else SEL[AK.id] = {key: k};
    akRedraw(); return;
  }
  const nb = e.target.closest('[data-akv-n]'); if (nb) { AK.n = +nb.dataset.akvN; akRedraw(); return; }
  const t = e.target.closest('[data-akv-tab]'); if (!t) return;
  AK.tab = t.dataset.akvTab; akRedraw();
});
document.addEventListener('change', e => {
  const k = e.target.dataset?.akv; if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (k === 'pv') { AK.n = null; AK.pv = Math.min(95, Math.max(1, +v || 1)); }
  else if (k === 'n') AK.n = Math.max(1, Math.round(+v || 1));
  else if (k === 'date') AK.date = v || todayIso();
  else if (k === 'finish') AK.finish = v;
  else if (k === 'loan') AK.loan = Math.max(100000, Math.round(+v || 0));
  else AK[k] = +v;
  akRedraw();
});

document.head.insertAdjacentHTML('beforeend', `<style>
.fm-info{min-width:0}.akv{display:flex;flex-direction:column;gap:12px;min-width:0;max-width:100%}.akv-body{min-width:0;display:flex;flex-direction:column;gap:12px}
.akv-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}.akv-head h3{margin:0}
.akv-cash{display:flex;justify-content:space-between;align-items:center;background:var(--bg,#f3f6fa);border-radius:14px;padding:10px 14px}.akv-cash b{font-size:18px}
.akv-tabs{display:flex;gap:6px;flex-wrap:wrap}.akv-tabs button{border:1px solid var(--line,#dde5ee);background:#fff;border-radius:999px;padding:7px 14px;font:inherit;font-weight:700;cursor:pointer;color:inherit}
.akv-tabs button.on{background:var(--blue,#0d55b3);border-color:var(--blue,#0d55b3);color:#fff}
.akv-in{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px}
.akv-in label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted,#5b6b7c)}
.akv-in input,.akv-in select{font:inherit;font-size:15px;padding:8px 10px;border:1px solid var(--line,#dde5ee);border-radius:10px;background:#fff;color:var(--ink,#0b2a4a)}
.akv-chk{display:flex;gap:8px;align-items:center;font-size:14px}
.akv-note{margin:0;line-height:1.45}
.akv-terms{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.akv-terms .fine{width:100%}
.akv-terms button{border:1px solid var(--line,#dde5ee);background:#fff;border-radius:10px;padding:6px 10px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.akv-terms button.eq{color:var(--muted)}.akv-terms button.on{background:var(--blue);border-color:var(--blue);color:#fff}
.akv-term{grid-column:1/-1}.akv-term b{color:var(--blue)}
.akv-var[data-akv-pick]{cursor:pointer;transition:border-color .15s,box-shadow .15s}
.akv-var[data-akv-pick]:hover{border-color:var(--blue)}
.akv-var.picked{border-color:var(--blue);box-shadow:0 0 0 2px rgba(25,118,210,.25);background:#f3f8fe}
.akv-pickb{margin-left:auto;border:1.5px solid var(--blue);color:var(--blue);border-radius:10px;padding:3px 10px;font-size:12px;font-weight:800;white-space:nowrap}
.akv-var.picked .akv-pickb{background:var(--blue);color:#fff}
.akv-vt{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.akv-var{border:1px solid var(--line,#dde5ee);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px}
.akv-var.best{border-color:#2da44a;box-shadow:0 0 0 2px rgba(45,164,74,.15)}
.akv-vt{display:flex;justify-content:space-between;gap:8px;align-items:center}.akv-best{background:#e3f6e8;color:#17703a;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:800}
.akv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px 12px}.akv-grid small{display:block;font-size:11px;color:var(--muted,#5b6b7c)}.akv-grid b{font-size:14px}
.akv-grid .tot b{font-size:16px;color:var(--blue,#0d55b3)}
.akv-sch summary,.akv-no summary{cursor:pointer;font-size:13px;font-weight:700;color:var(--blue,#0d55b3)}
.akv-tbl{overflow-x:auto}.akv-tbl table{border-collapse:collapse;width:100%;font-size:12px;white-space:nowrap}
.akv-tbl th,.akv-tbl td{padding:6px 8px;border-bottom:1px solid var(--line,#e6ecf2);text-align:right}.akv-tbl th:first-child,.akv-tbl td:first-child{text-align:left}
.akv-tbl th{font-size:11px;color:var(--muted,#5b6b7c);font-weight:700}
.akv-bad{color:#c62828;font-weight:700}
</style>`);

document.head.insertAdjacentHTML('beforeend', '<style>.akv-total{grid-column:1/-1;background:var(--accent-soft);border-radius:12px;padding:8px 12px;display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap}.akv-total small{color:#c2620a!important;font-weight:700}.akv-total b{font-size:18px}</style>');
