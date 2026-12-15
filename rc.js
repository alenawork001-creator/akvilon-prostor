/* «Расчёты по квартире» (карточки программ, выбор для PDF), «Фокус внимания» на главной
   и страница «Условия реализации». Всё считается формулами калькулятора Аквилон (calc.js). */

// какой ЖК сайта у объекта калькулятора
const AKV_PRJ = {'INDY TOWERS': 'Инди Тауэрз', 'INDY 2': 'Инди Тауэрз', 'NEXUS': 'Нексус', 'BESIDE 2.0': 'Бисайд 2.0',
  'SIGNAL for Life': 'Сигнал', 'SIGNAL for Business': 'Сигнал', 'The LOT': 'ЛОТ'};
const AKV_LABEL = {'INDY TOWERS': 'Инди Тауэрз, 1-я очередь', 'INDY 2': 'Инди Тауэрз, 2-я очередь', 'NEXUS': 'Нексус', 'BESIDE 2.0': 'Бисайд 2.0',
  'SIGNAL for Life': 'Сигнал for Life', 'SIGNAL for Business': 'Сигнал for Business', 'The LOT': 'ЛОТ'};
const dmy = d => (typeof d === 'string' ? D(d) : d).toLocaleDateString('ru-RU');
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const pctS = x => pct(x, 2).replace('.', ',');

/* ---------- расчёты по квартире ---------- */
const RCSEL = {};   // id квартиры → ключи карточек, которые идут в PDF (по умолчанию все)
function akvCardsData(f) {
  if (!f || f.bk) return [];
  const fin = !!f.finX, b = BY[f.id] || f, obj = AKV.objectOf(b); if (!obj) return [];
  const O = AKV.objects[obj], date = today0(), cards = [];
  const cash = b.pr * (1 - O.disc) + (fin && O.finish ? finishCost(b) : 0);
  cards.push({key: 'cash', tag: '100% оплата', title: O.disc ? `Скидка ${pct(O.disc)} за полную оплату` : 'Полная оплата', pv: 100, bar: ['100% сразу', ''],
    bigL: 'Цена при 100% оплате', big: cash, rows: O.disc ? [['Скидка', '−' + rub(b.pr * O.disc)]] : [['Скидка за 100% оплату', 'нет']]});
  const calc = (pv, n) => installmentCalc({obj, price: b.pr, pv, n, date, finish: fin, area: b.a});
  // новогодняя рассрочка: длинная, если доступна, иначе короткая
  const pr = calc(.2, 1).vars.filter(v => v.kind === 'P' && v.ok).sort((a, c) => c.n - a.n)[0];
  if (pr) {
    const g = [];
    if (pr.mid20) g.push([`до ${dmy(edate(date, AKV.promo.mid))} · промежуточный ${pct(AKV.promo.midShare)}`, rub(pr.mid20)]);
    g.push([`${dmy(edate(date, pr.n))} · остаток`, rub(pr.last)]);
    cards.push({key: 'promo', tag: 'Новогодняя рассрочка', title: `ПВ ${pct(AKV.promo.pv)} · ${pr.n} мес.`, pv: AKV.promo.pv * 100, bar: [`ПВ ${pct(AKV.promo.pv)}`, `рассрочка ${pct(1 - AKV.promo.pv)}`],
      bigL: 'Ежемесячный платёж', big: pr.monthly, rows: [['Первый взнос (с бронью)', rub(pr.pvSum)], ['Срок', `до ${dmy(edate(date, pr.n))}`], ['Итоговая цена квартиры', rub(pr.total)]], graph: g});
  }
  // рассрочка равными платежами на максимальный срок
  const n = calc(.2, 1).equalMax;
  if (n >= 1) {
    const e = calc(.2, n).vars.find(v => v.kind === 'E' && v.ok);
    if (e) cards.push({key: 'equal', tag: 'Рассрочка равными платежами', title: `ПВ 20% · ${n} мес.`, pv: 20, bar: ['ПВ 20%', 'рассрочка 80%'],
      bigL: 'Ежемесячный платёж', big: e.monthly, rows: [['Первый взнос (с бронью)', rub(b.pr * .2)], ['Срок', `до ${dmy(edate(date, n))}`], ['Удорожание', O.inst.map(r => pct(r)).join(' / ') + ' год.'], ['Итоговая цена квартиры', rub(e.total)]]});
  }
  // траншевая ипотека
  if (O.tr) {
    const t = trancheCalc2({obj, price: b.pr, pv: .201, date, finish: fin, area: b.a, years: 30, second: 0}), v = t.vars?.find(x => x.ok);
    if (v) cards.push({key: 'tr', tag: 'Траншевая ипотека', title: `ПВ 20,1% · ${pct(t.rate)} на 30 лет`, pv: 20.1, bar: ['20,1%', 'кредит 79,9%'],
      bigL: `Платёж до ${dmy(t.third)}`, big: v.pay1, rows: [['Первый взнос (с бронью)', rub(v.pv + v.book)], ['Первый транш', rub(v.t1)], [`Платёж после ${dmy(t.third)}`, rub(v.pay2)], ['Цена по траншевой', rub(v.total)]]});
  }
  // ипотека банков: минимальный платёж при кредите ~70%
  const base = b.pr * (1 - O.disc), loan = Math.floor(base * .7 / 100000) * 100000;
  const bk = bankCalc({obj, price: b.pr, loan}).rows.filter(r => r.pv != null).sort((a, c) => a.pay - c.pay)[0];
  if (bk) cards.push({key: 'bank', tag: 'Ипотека · ' + bk.bank, title: `${pctS(bk.rate)} на ${bk.years} лет`, pv: bk.pvPct * 100, bar: [`ПВ ${pct(bk.pvPct)}`, `кредит ${pct(1 - bk.pvPct)}`],
    bigL: 'Ежемесячный платёж', big: bk.pay, rows: [['Первый взнос', rub(bk.pv)], ['Сумма кредита', rub(loan)], ['Цена с надбавкой банка', rub(bk.total)]]});
  return cards;
}
const rcOn = (id, k) => !RCSEL[id] || RCSEL[id].has(k);
function rcCard(c, on) {
  const w = Math.max(14, Math.min(100, c.pv));
  return `<div class="rc-card ${on ? '' : 'off'}">
    <div class="rc-tag">${esc(c.tag)}</div><div class="rc-title">${esc(c.title)}</div>
    <div class="rc-bar"><i style="width:${w}%">${esc(c.bar[0])}</i>${w < 100 ? `<b>${esc(c.bar[1])}</b>` : ''}</div>
    <div class="rc-big"><small>${esc(c.bigL)}</small><b class="num">${rub(c.big)}</b></div>
    <div class="rc-rows num">${c.rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
    ${c.graph ? `<div class="rc-g"><div class="rc-gt">График платежей</div>${c.graph.map(([k, v]) => `<div><span>${esc(k)}</span><b class="num">${esc(v)}</b></div>`).join('')}</div>` : ''}
  </div>`;
}
function akvCards(f) {
  const cs = akvCardsData(f); if (!cs.length) return '';
  const all = cs.every(c => rcOn(f.id, c.key));
  return `<div class="card rc" id="akvc">
    <div class="rc-head"><h3>Расчёты по квартире</h3><span class="fine">${f.finX ? 'с чистовой отделкой · ' : ''}${esc(AKV.source)}</span></div>
    <div class="rc-pdf"><span class="fine">В PDF:</span><button data-rc="*" class="${all ? 'on' : ''}">Все расчёты</button>${cs.map(c => `<button data-rc="${c.key}" class="${rcOn(f.id, c.key) ? 'on' : ''}">${esc(c.tag.replace('Ипотека · ', ''))}</button>`).join('')}</div>
    <div class="rc-grid">${cs.map(c => rcCard(c, rcOn(f.id, c.key))).join('')}</div>
    <p class="fine" style="margin:0">Расчёты по калькулятору застройщика на сегодня. Подробно и с другими ПВ и сроками — в калькуляторах ниже и слева.</p>
  </div>`;
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-rc]'); if (!t) return;
  const f = BY[modalFlat]; if (!f) return;
  const keys = akvCardsData(withFinish(f)).map(c => c.key), k = t.dataset.rc;
  let s = RCSEL[f.id] || new Set(keys);
  if (k === '*') s = s.size === keys.length ? new Set() : new Set(keys);
  else s.has(k) ? s.delete(k) : s.add(k);
  RCSEL[f.id] = s;
  const el = document.getElementById('akvc'); if (el) el.outerHTML = akvCards(withFinish(f));
});

/* ---------- фокус внимания (главная) ---------- */
function focusRows() {
  const d = today0(), rows = [];
  const banks = AKV.banks.map(b => b.rate), minR = Math.min(...banks);
  rows.push(['Все ЖК', `<b>Ипотека от ${pctS(minR)}</b> — ${[...new Set(AKV.banks.map(b => b.bank))].join(', ')}; ПВ от ${pct(AKV.minPv)}. Траншевая ипотека — платёж от 1 600 ₽ до 3-го транша`, 'hot']);
  const promo = Object.keys(AKV.objects).filter(o => monthsBetween(d, D(AKV.objects[o].until)) >= AKV.promo.short);
  if (promo.length) rows.push([promo.map(o => AKV_LABEL[o]).join(' · '), `<b>Новогодняя рассрочка</b> — ПВ ${pct(AKV.promo.pv)}, ${fmt(AKV.promo.monthly)}/мес на ${AKV.promo.long} мес. (промежуточный ${pct(AKV.promo.midShare)} на ${AKV.promo.mid}-й мес.) или на ${AKV.promo.short} мес.`, 'peach']);
  rows.push(['Бисайд 2.0 · Инди Тауэрз · Нексус · ЛОТ', `<b>Скидка при любой оплате</b>: минус стоимость 1–4 м² (по числу спален), затем −1% и −1%. В Бисайде чистовая отделка — +${fmt(AKV.finishPerM2)}/м²`, 'peach']);
  const byDisc = {};
  Object.entries(AKV.objects).forEach(([o, O]) => { if (O.disc) (byDisc[pct(O.disc)] ||= new Set()).add(AKV_PRJ[o]); });
  Object.entries(byDisc).sort((a, b) => parseFloat(b[0]) - parseFloat(a[0])).forEach(([p, s]) => rows.push([[...s].join(' · '), `<b>100% оплата — скидка ${p}</b>, она же действует и при рассрочке`]));
  const far = Object.entries(AKV.objects).filter(([, O]) => O.until > '2028').map(([o]) => AKV_LABEL[o]);
  if (far.length) rows.push([far.join(' · '), `<b>Рассрочка ПВ от 1% до 30.09.2029</b> — 0,25–1,5% от цены в месяц или равными платежами`]);
  const month = CONFIG.terms.filter(t => /месяц/i.test(t.title));
  month.forEach(t => rows.push([t.projects.join(' · '), `<b>Квартиры месяца</b> — ${esc(t.text)}`]));
  return rows;
}
function focusBlock() {
  return `<div class="focus">${focusRows().map(([k, v, c]) => `<div class="fr ${c || ''}"><span>${esc(k)}</span><div>${v}</div></div>`).join('')}</div>
    <div class="fine" style="margin-top:8px">Скидки и рассрочка — по калькулятору Аквилон. <a href="#terms">Все условия ›</a></div>`;
}

/* ---------- страница «Условия реализации» ---------- */
let termsJk = '';
function tcard(tag, title, rows, graph, note) {
  return `<div class="tcard"><div class="rc-tag">${tag}</div><h4>${title}</h4>
    <div class="rc-rows">${rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
    ${graph ? `<div class="rc-g"><div class="rc-gt">График</div>${graph.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>` : ''}
    ${note ? `<p class="fine" style="margin:8px 0 0">${note}</p>` : ''}</div>`;
}
function tsec(n, title, sub, badge, cards) {
  return cards.length ? `<section class="card tsec"><div class="tsec-h"><i>${n}</i><div><h2>${title}</h2><div class="fine">${sub}</div></div>${badge ? `<span class="tbadge">${badge}</span>` : ''}</div>
    <div class="tgrid">${cards.join('')}</div></section>` : '';
}
function viewTerms() {
  document.title = 'Условия реализации · Аквилон для агентов';
  const d = today0();
  const objs = Object.entries(AKV.objects).filter(([o]) => !termsJk || AKV_PRJ[o] === termsJk);
  const jks = [...new Set(Object.values(AKV_PRJ))];
  const sum = jk => {
    const os = Object.entries(AKV.objects).filter(([o]) => AKV_PRJ[o] === jk);
    const disc = Math.max(...os.map(([, O]) => O.disc)), till = os.map(([, O]) => O.until).sort().pop();
    const promo = os.some(([, O]) => monthsBetween(d, D(O.until)) >= AKV.promo.short);
    return [disc ? `100% оплата −${pct(disc)}` : '', `рассрочка до ${dmy(till)}`, promo ? 'новогодняя рассрочка' : '', ['Бисайд 2.0', 'Инди Тауэрз', 'Нексус', 'ЛОТ'].includes(jk) ? 'скидка −1–4 м²' : ''].filter(Boolean).join(', ');
  };
  const tiles = ['t-blue', 't-peach', 't-lav', 't-mint', 't-sky'];
  let i = 0;
  const S = [];
  // 1. Скидки
  const disc = objs.filter(([, O]) => O.disc).map(([o, O]) => tcard('100% оплата', AKV_LABEL[o], [['Скидка', pct(O.disc)], ['При рассрочке', 'тоже действует'], ['ПВ и платежи считаются', 'от цены без скидки']]));
  if (!termsJk || ['Бисайд 2.0', 'Инди Тауэрз', 'Нексус', 'ЛОТ'].includes(termsJk)) disc.unshift(tcard('Бисайд 2.0, Инди Тауэрз, Нексус, ЛОТ · при любой оплате', 'Скидка −1–4 м², −1%, −1%', [['Студии, 1-комн., евро-2', '−1 м²'], ['Евро-3, классические 2-комн.', '−2 м²'], ['Евро-4, классические 3-комн.', '−3 м²'], ['Евро-5, классические 4-комн.', '−4 м²'], ['Затем', '−1% и ещё −1%']], null, 'Стоимость м² — по цене на сайте застройщика. Пример: 21 398 651 − 622 597 − 1% − 1% = 20 362 610 ₽.'));
  CONFIG.terms.filter(t => /месяц/i.test(t.title) && (!termsJk || t.projects.includes(termsJk))).forEach(t => disc.push(tcard('Квартиры месяца', t.projects.join(', '), [['Скидка', esc(t.text)]], null, esc(CONFIG.termsNote))));
  S.push(tsec(++i, 'Скидки', 'за полную оплату, по ЖК и квартиры месяца', 'до −10%', disc));
  // 2. Новогодняя
  const pobj = objs.filter(([, O]) => monthsBetween(d, D(O.until)) >= AKV.promo.short).map(([o]) => AKV_LABEL[o]);
  if (pobj.length) {
    const P = AKV.promo;
    S.push(tsec(++i, 'Новогодняя рассрочка', pobj.join(', '), `ПВ ${pct(P.pv)}`, [
      tcard('Новогодняя · длинная', `ПВ ${pct(P.pv)} · ${P.long} мес.`, [['Первоначальный взнос', pct(P.pv) + ' (с бронью)'], ['Ежемесячный платёж', fmt(P.monthly)], ['Срок', `${P.long} мес. · до ${dmy(edate(d, P.long))}`]],
        [[`${P.mid}-й мес. · промежуточный`, pct(P.midShare)], [`${P.long}-й мес.`, 'остаток']]),
      tcard('Новогодняя · короткая', `ПВ ${pct(P.pv)} · ${P.short} мес.`, [['Первоначальный взнос', pct(P.pv) + ' (с бронью)'], ['Ежемесячный платёж', fmt(P.monthly)], ['Срок', `${P.short} мес. · до ${dmy(edate(d, P.short))}`]],
        [[`${P.short}-й мес.`, 'остаток']], 'Удорожание — по ставкам объекта, как у обычной рассрочки.')]));
  }
  // 3. Рассрочка
  S.push(tsec(++i, 'Рассрочка Аквилон', 'ПВ от 1% · фиксированный % в месяц или равными платежами', 'ПВ от 1%', objs.map(([o, O]) => {
    const m = monthsBetween(d, D(O.until));
    return tcard('Рассрочка', AKV_LABEL[o], [['Первоначальный взнос', 'от 1% (фикс. % — от 5%)'], ['Срок', `до ${dmy(O.until)} · ${Math.min(36, m)} мес.`], ['Ежемесячно', '0,25–1,5% от цены или равными'], ['Удорожание, год.', O.inst.map(r => pct(r)).join(' / ')]],
      m > 12 ? [['12-й мес. · промежуточный', '5–20%'], ...(m > 24 ? [['24-й мес. · промежуточный', '5–20%']] : []), [dmy(O.until), 'остаток']] : [[dmy(O.until), 'остаток']]);
  }), 'Контроль: к 12-му мес. внесено не меньше 25% суммы договора, к 24-му — 50%. Бронь 1% входит в ПВ.'));
  // 4. Траншевая
  S.push(tsec(++i, 'Траншевая ипотека', 'ПВ от 20,1% · платёж до 3-го транша — только с первого транша', 'ПВ 20,1%', objs.filter(([, O]) => O.tr).map(([o, O]) =>
    tcard('Траншевая ипотека', AKV_LABEL[o], [['Первоначальный взнос', 'от 20,1%'], ['Первый транш', 'от 100 000 ₽'], ['Третий транш', 'до ' + dmy(O.tr.third)], ['Ставка банка', pctS(O.tr.bank)], ['Удорожание, год.', O.tr.rates.map(r => pct(r)).join(' / ')]],
      [['Через 12 мес.', 'второй транш 0–50%'], [dmy(O.tr.third), 'третий транш']]))));
  // 5. Ипотека банков
  const bankCards = Object.values(AKV.banks.reduce((a, b) => { (a[b.bank] ||= {bank: b.bank, list: []}).list.push(b); return a; }, {})).map(g =>
    tcard('Ипотека', g.bank, g.list.flatMap(b => b.rows.map(([y, kv]) => [`${pctS(b.rate)} · ${y} лет`, `+${pctS(kv)} к цене`]))));
  if (!termsJk || termsJk === 'Нексус') bankCards.push(tcard('Спецпрограмма · Нексус', 'ВТБ', AKV.vtb.progs.map(([n, r]) => [n.replace('ВТБ, ', ''), pctS(r)]), null, 'По цене без скидки, бронь 1%.'));
  S.push(tsec(++i, 'Ипотека банков', `Цена = цена со скидкой + надбавка банка (% от кредита) · бронь ${fmt(AKV.bankBooking)}`, `от ${pctS(Math.min(...AKV.banks.map(b => b.rate)))}`, bankCards));
  // 6. Отделка
  const fo = objs.filter(([, O]) => O.finish).map(([o]) => tcard('Чистовая отделка', AKV_LABEL[o], [['Стоимость', fmt(AKV.finishPerM2) + ' за м²'], ['Скидка на отделку', 'не действует']], null, 'Базово — предчистовая. Чистовую выбирают кнопкой в карточке квартиры.'));
  S.push(tsec(++i, 'Отделка', 'добавляется к цене со скидкой', '', fo));
  return `
  <section class="terms-hero">
    <div class="card"><div class="eyebrow">Группа Аквилон · формы оплаты</div><h1>Условия реализации</h1><p class="fine" style="font-size:15px">Все программы по ЖК Аквилона — из калькулятора застройщика (${esc(AKV.source.replace('Калькулятор Аквилон ', ''))}).</p></div>
    <div class="ttiles">${jks.map(jk => `<a class="tile ${tiles[jks.indexOf(jk) % tiles.length]}" href="#terms" data-tjk="${esc(jk)}"><b>${esc(jk)}</b><span>${esc(sum(jk))}</span></a>`).join('')}</div>
  </section>
  <div class="tjks"><button data-tjk="" class="${termsJk ? '' : 'on'}">Все ЖК</button>${jks.map(jk => `<button data-tjk="${esc(jk)}" class="${termsJk === jk ? 'on' : ''}">${esc(jk)}</button>`).join('')}</div>
  ${S.join('')}
  <p class="foot">${esc(CONFIG.termsNote)}</p>`;
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-tjk]'); if (!t) return;
  e.preventDefault(); termsJk = t.dataset.tjk;
  if (route() !== 'terms') { location.hash = 'terms'; return; }
  $('#app').innerHTML = viewTerms();
});
