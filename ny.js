/* Новогоднее оформление: гирлянда, зимняя сцена на главной, снег на фоне.
   Само выключается после NY_OFF — сайт возвращается к обычному виду. */
const NY_OFF = new Date('2027-01-15T00:00:00+03:00');
const NY_ON = Date.now() < NY_OFF || /[?&]ny=1/.test(location.search);
const nyStill = matchMedia('(prefers-reduced-motion: reduce)').matches;

function nyGreeting() {
  const left = Math.ceil((new Date('2027-01-01T00:00:00+03:00') - Date.now()) / 864e5);
  return left > 0 ? `До Нового года ${left} ${plural(left, 'день', 'дня', 'дней')}` : 'С Новым 2027 годом!';
}

// сцена внизу главной карточки: башни с горящими окнами, ёлки, сугробы
const NY_SCENE = (() => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tower = (x, w, h) => {
    let s = `<rect x="${x}" y="${150 - h}" width="${w}" height="${h}" rx="3" fill="#0d4178"/>`;
    for (let y = 150 - h + 8; y < 122; y += 11) for (let i = x + 6; i < x + w - 7; i += 10)
      if (rnd() > .45) s += `<rect x="${i}" y="${y}" width="5" height="6" rx="1" fill="${rnd() > .3 ? '#ffd48a' : '#8fc3f5'}" opacity="${(.45 + rnd() * .5).toFixed(2)}"/>`;
    return s;
  };
  const fir = (x, h, c) => {
    const y = 148, w = h * .56, t = [[0, .46, .5], [.24, .72, .76], [.5, 1, 1]];
    return `<rect x="${x - 2}" y="${y - 3}" width="4" height="8" fill="#5a3a22"/>` + t.map(([a, b, k]) =>
      `<path d="M${x} ${y - h + h * a}L${x + w / 2 * k} ${y - h + h * b}H${x - w / 2 * k}Z" fill="${c}"/>` +
      `<path d="M${x} ${y - h + h * a}l${w * .13 * k} ${h * .13}q${-w * .13 * k} ${h * .05} ${-w * .26 * k} 0z" fill="#fff" opacity=".92"/>`).join('');
  };
  const balls = (x, h) => [[-.08, .4, '#f89332'], [.1, .58, '#ff5470'], [-.15, .74, '#ffd48a'], [.03, .82, '#5cb3ff'], [.18, .9, '#f89332'], [-.03, .24, '#ff5470']]
    .map(([a, b, c], i) => `<circle class="nyb b${i % 4}" cx="${x + h * a}" cy="${148 - h + h * b}" r="2.7" fill="${c}"/>`).join('');
  const star = (x, y, r) => `<path d="M${Array.from({length: 10}, (_, i) => { const a = Math.PI * i / 5 - Math.PI / 2, q = i % 2 ? r * .45 : r; return (x + Math.cos(a) * q).toFixed(1) + ' ' + (y + Math.sin(a) * q).toFixed(1); }).join('L')}Z" fill="#ffd48a"/>`;
  return `<svg class="nyscene" viewBox="0 0 640 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    ${tower(150, 44, 92)}${tower(200, 36, 124)}${tower(242, 50, 76)}${tower(356, 40, 110)}${tower(402, 52, 84)}${tower(462, 34, 132)}
    <path d="M0 140Q110 112 230 134T450 130T640 136V170H0Z" fill="#b9d8f5"/>
    ${fir(178, 50, '#1d6b58')}${fir(222, 66, '#175a4b')}${fir(430, 58, '#1d6b58')}${fir(486, 74, '#175a4b')}${fir(80, 78, '#175a4b')}${fir(560, 62, '#1d6b58')}
    ${fir(320, 112, '#12705a')}${balls(320, 112)}${star(320, 35, 8)}
    <path d="M0 154Q150 134 320 148T640 146V170H0Z" fill="#fff"/></svg>`;
})();
const nyHero = () => NY_ON ? NY_SCENE : '';

if (NY_ON) {
  document.documentElement.classList.add('ny');
  if (nyStill) document.documentElement.classList.add('ny-still');
  document.head.insertAdjacentHTML('beforeend', `<style>
.ny{background:linear-gradient(180deg,#d5e6f7 0,#e7eff8 420px,#eef2f7 900px) #eef2f7}
.ny body{background:none;position:relative}
.ny .shell{padding-top:52px}
.nygar{position:absolute;inset:0 0 auto 0;height:50px;overflow:hidden;display:flex;pointer-events:none}
.nygar svg{flex:none;width:160px;height:50px}
.nysnow{position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none}
.nyb{animation:nyb 2.8s ease-in-out infinite}
.nyb.b1{animation-delay:-.7s}.nyb.b2{animation-delay:-1.4s}.nyb.b3{animation-delay:-2.1s}
@keyframes nyb{50%{opacity:.35}}
.ny .hero-main{position:relative;overflow:hidden;padding-bottom:138px;color:#fff;background:linear-gradient(180deg,#062447 0,#0f4d8f 62%,#2f86d3 100%)}
.ny .hero-main>*{position:relative;z-index:1}
.ny .hero-main .eyebrow{color:#a9d3fb}
.ny .hero-main .nyrow{display:flex;flex-wrap:wrap;gap:8px}
.ny .hero-main .nyrow>*{border-radius:999px;padding:7px 14px;font-size:14px;font-weight:700;text-decoration:none}
.nyrow span{background:rgba(255,255,255,.16);color:#fff}
.nyrow a{background:#f89332;color:#012e45}.nyrow a:hover{background:#ffa64f}
.ny .hero-main .hero-note{background:rgba(3,28,58,.55);color:#dcebfa}
.ny .hero-main .hero-note b{color:#fff}
.ny .hero-main .nyscene{position:absolute;z-index:0;left:0;right:0;bottom:0;width:100%;height:150px;display:block}
.ny .hero-main::before,.ny .hero-main::after{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;
  background-image:radial-gradient(circle at 20px 30px,#fff 1.6px,transparent 2.2px),radial-gradient(circle at 95px 90px,#fff 1.2px,transparent 1.8px),radial-gradient(circle at 60px 140px,#fff 2px,transparent 2.6px);
  background-size:140px 170px;opacity:.38;animation:nyfall 14s linear infinite}
.ny .hero-main::after{background-size:210px 230px;opacity:.28;animation-name:nyfall2;animation-duration:23s}
@keyframes nyfall{to{background-position:0 170px}}
@keyframes nyfall2{to{background-position:0 230px}}
.nysw{border:0;background:var(--card);border-radius:18px;padding:9px 14px;font-size:12.5px;color:var(--muted);text-align:left}
.nysw:hover{color:var(--ink)}
.ny-still .nyb,.ny-still .hero-main::before,.ny-still .hero-main::after,.ny-nosnow .hero-main::before,.ny-nosnow .hero-main::after{animation:none}
.ny-nosnow .nysnow{display:none}
@media (max-width:560px){.ny .shell{padding-top:46px}.ny .hero-main{padding-bottom:120px}.ny .hero-main .nyscene{height:128px}}
</style>`);

  // гирлянда над страницей
  const col = ['#f89332', '#1879d4', '#d6153c', '#2fae72'];
  const seg = `<svg viewBox="0 0 160 50"><path d="M0 4Q80 42 160 4" fill="none" stroke="#2a5648" stroke-width="2"/>` + [.125, .375, .625, .875].map((t, i) => {
    const x = 160 * t, y = 4 * (1 - t) ** 2 + 84 * t * (1 - t) + 4 * t * t;
    return `<rect x="${x - 2.5}" y="${y - 1}" width="5" height="5" rx="1" fill="#2a5648"/><g class="nyb b${i}"><circle cx="${x}" cy="${y + 10}" r="10" fill="${col[i]}" opacity=".2"/><ellipse cx="${x}" cy="${y + 10}" rx="4.6" ry="6.6" fill="${col[i]}"/></g>`;
  }).join('') + '</svg>';
  const gar = document.createElement('div'); gar.className = 'nygar'; gar.setAttribute('aria-hidden', 'true');
  const fill = () => { const n = Math.ceil(innerWidth / 160) + 1; if (gar.childElementCount < n) gar.innerHTML = seg.repeat(n); };
  fill(); addEventListener('resize', fill); document.body.prepend(gar);

  // снег на фоне, за карточками: не перекрывает текст и не мешает нажимать
  if (!nyStill) {
    const cv = document.createElement('canvas'); cv.className = 'nysnow'; cv.setAttribute('aria-hidden', 'true'); document.body.prepend(cv);
    const c = cv.getContext('2d'); let W, H, fl = [], raf = 0, last = 0;
    const size = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; fl = Array.from({length: Math.min(90, Math.round(W / 14))}, () => ({x: Math.random() * W, y: Math.random() * H, r: 1.5 + Math.random() * 2.8, v: 18 + Math.random() * 32, p: Math.random() * 6})); };
    const tick = t => {
      raf = requestAnimationFrame(tick);
      if (t - last < 33) return;                       // 30 кадров/с достаточно
      const d = Math.min(.1, (t - last) / 1000); last = t;
      c.clearRect(0, 0, W, H); c.fillStyle = 'rgba(120,170,220,.55)'; c.beginPath();
      for (const f of fl) { f.y += f.v * d; if (f.y > H + 5) { f.y = -5; f.x = Math.random() * W; } const x = f.x + Math.sin(t / 1400 + f.p) * 14; c.moveTo(x + f.r, f.y); c.arc(x, f.y, f.r, 0, 6.3); }
      c.fill();
    };
    let on = true; try { on = localStorage.getItem('ny-snow') !== '0'; } catch (e) { /* хранилище недоступно */ }
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'nysw';
    const run = () => { cancelAnimationFrame(raf); raf = 0; if (on && !document.hidden) raf = requestAnimationFrame(tick); };
    const set = () => { document.documentElement.classList.toggle('ny-nosnow', !on); btn.textContent = on ? '❄ Выключить снег' : '❄ Включить снег'; run(); };
    btn.onclick = () => { on = !on; try { localStorage.setItem('ny-snow', on ? '1' : '0'); } catch (e) { /* не страшно */ } set(); };
    size(); let sw = innerWidth; addEventListener('resize', () => { if (innerWidth !== sw || innerHeight > H) { sw = innerWidth; size(); } });
    document.addEventListener('visibilitychange', run);
    document.querySelector('.side').append(btn); set();
  }
}
