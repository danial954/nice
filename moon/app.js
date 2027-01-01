// The app around the mirrors: one page, the screen is chosen by the address after #.
import S from './strings.js';
import { ABOUT, HOURS, PLACES } from './data.js';
import { icon } from './icons.js';
import { addPicture, get, pictures, removePicture, set, wipe } from './store.js';

const $ = (q, root = document) => root.querySelector(q), $$ = (q, root = document) => [...root.querySelectorAll(q)];
const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const latin = (s) => s.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const date = (ms) => new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long', year: 'numeric' }).format(ms);
const go = (to) => { location.hash = to; };
const MIRROR = { nose: 'nose_live/index.html' };
const mirror = (area) => MIRROR[area] || `lips/index.html#${area || 'lips'}`;

let urls = [];
const url = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
let toastEnd = 0;
function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastEnd); toastEnd = setTimeout(() => { t.hidden = true; }, 3500);
}
const theme = () => { const t = get('theme', 'dark'); document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t; };

const top = (title, action = '') => `<header class="top"><button class="circle" data-back aria-label="${S.back}">${icon('back')}</button><h1>${title}</h1>${action || '<span class="circle ghost"></span>'}</header>`;
const row = (href, ic, text, extra = '') => `<a class="row" href="${href}">${icon(ic)}<span>${text}</span>${extra}${icon('next', 'dim')}</a>`;
const button = (text, attr, ic = '', cls = 'primary') => `<button class="btn ${cls}" ${attr}>${ic ? icon(ic) : ''}<span>${text}</span></button>`;
const link = (text, href, ic = '', cls = 'primary') => `<a class="btn ${cls}" href="${href}">${ic ? icon(ic) : ''}<span>${text}</span></a>`;
const empty = (text) => `<p class="empty">${text}</p>`;

// ---------------------------------------------------------------- screens

const screens = {
  welcome: () => `<section class="welcome"><img class="cover" src="img/hero.jpg" alt=""><div>
    <img class="logo big" src="img/logo.png" alt="Moon"><h1>${S.tagline}</h1><p>${S.welcome.lead}</p>${link(S.welcome.go, '#consent')}</div></section>`,

  consent: () => `<section class="consent">${top('')}
    <div class="emblem">${icon('camera')}</div><h1>${S.consent.title}</h1><p class="lead">${S.consent.text}</p>
    <div class="emblem small">${icon('shield')}</div>
    <div class="card">${icon('camera')}<div><b>${S.consent.cameraTitle}</b><small>${S.consent.camera}</small></div></div>
    <div class="card column"><label class="check"><input type="checkbox" id="age"><span>${S.consent.age}</span></label>
    <label class="check"><input type="checkbox" id="accept"><span>${S.consent.accept}</span></label></div>
    ${button(S.consent.go, 'id="go" disabled', 'next')}</section>`,

  async home() {
    const looks = (await pictures('look')).slice(0, 3);
    const areas = ['lips', 'nose', 'lid', 'brow', 'stick', 'chin', 'jaw', 'cheek'];
    return `<section class="home">
    <div class="hero"><img src="img/hero.jpg" alt="">
      <header><img class="logo" src="img/logo.png" alt="Moon"><span><button class="circle" data-toast="${S.noNews}" aria-label="${S.bell}">${icon('bell')}</button> <a class="circle" href="#me" aria-label="${S.menu}">${icon('menu')}</a></span></header>
      <h1>${S.home.before}<em>${S.home.see}</em></h1>
    </div>
    <a class="btn glow" href="${mirror('lips')}">${icon('camera')}<span>${S.home.mirror}</span></a><p class="under">${S.home.mirrorSub}</p>
    <div class="areas card">${areas.map((a) => `<a href="${mirror(a)}">${icon(a)}<span>${S.areas[a]}</span></a>`).join('')}</div>
    <a class="teaser" href="#nose3d"><img src="img/wire.jpg" alt=""><div><span class="badge">${S.soon}</span><b>${S.home.nose3d}</b><small>${S.home.nose3dSub}</small></div></a>
    <div class="section"><h2>${S.home.looks}</h2><a href="#looks">${S.home.all}</a></div>
    ${looks.length ? `<div class="thumbs">${looks.map((p) => `<a href="#looks"><img src="${url(p.blob)}" alt=""></a>`).join('')}</div>` : `<a class="card hint" href="${mirror('lips')}">${icon('plus')}<span>${S.home.noLooks}</span></a>`}
    <div class="tiles"><a class="tile places" href="#places">${icon('pin')}<b>${S.home.places}</b><small>${S.home.placesSub}</small></a>
      <a class="tile recovery" href="#recovery">${icon('calendar')}<b>${S.home.recovery}</b><small>${S.home.recoverySub}</small></a></div>
    ${row('#guide', 'doc', S.home.guide)}</section>`;
  },

  places: () => `<section>${top(S.places.title)}
    <label class="field">${icon('search')}<input id="q" type="search" placeholder="${S.places.search}"></label>
    <div class="segment" id="kinds">${Object.entries(S.places.kinds).map(([k, v]) => `<button data-kind="${k}">${v}</button>`).join('')}</div>
    <div class="chips" id="filters"></div><div id="list"></div><p class="fine">${S.places.fair}</p></section>`,

  place(id) {
    const p = PLACES.find((x) => x.id === id) || PLACES[0], saved = get('saved', []).includes(p.id);
    return `<section class="place"><div class="photo"><img src="img/${p.img}.jpg" alt="">${top('', `<button class="circle ${saved ? 'on' : ''}" data-save="${p.id}" aria-label="${S.places.save}">${icon('heart')}</button>`)}</div>
    <h1>${p.name} <span class="badge">${S.sample}</span></h1><p class="where">${icon('pin')} تهران، ${p.area}</p>
    <div class="card column"><h2>${S.places.services}</h2>${p.services.map((s) => `<div class="price"><span>${s}</span><small>${S.places.price}</small></div>`).join('')}</div>
    <div class="card column"><h2>${S.places.hours}</h2><p>${HOURS}</p></div><div class="card column"><h2>${S.places.about}</h2><p>${ABOUT}</p></div>
    ${button(S.places.route, `data-toast="${S.places.noRoute}"`, 'pin', 'outline')}${link(S.places.call, `#call/${p.id}`, 'phone')}</section>`;
  },

  async call(id) {
    const p = PLACES.find((x) => x.id === id) || PLACES[0], last = (await pictures('look'))[0];
    return `<section class="call">${top(S.call.title)}<img class="round" src="img/call.jpg" alt=""><p class="lead">${p.name}<br><small>${S.call.lead}</small></p>
    <form id="form" data-place="${p.id}" novalidate>
      <label class="field">${icon('user')}<input name="name" placeholder="${S.call.name}" autocomplete="name"></label>
      <label class="field">${icon('phone')}<input name="phone" type="tel" inputmode="tel" placeholder="${S.call.phone}" autocomplete="tel"></label>
      <label class="field">${icon('star')}<select name="service" aria-label="${S.call.service}">${p.services.map((s) => `<option>${s}</option>`).join('')}</select></label>
      <label class="field">${icon('doc')}<textarea name="note" rows="2" placeholder="${S.call.note}"></textarea></label>
      ${last ? `<label class="switch"><img src="${url(last.blob)}" alt=""><span>${S.call.attach}<small>${S.call.attachSub}</small></span><input type="checkbox" name="attach"><i></i></label>` : ''}
      <p class="error" id="error" role="alert"></p>${button(S.call.send, 'type="submit"', 'phone')}</form></section>`;
  },

  recovery() {
    const plan = get('plan', null);
    return plan ? planScreen(plan) : `<section>${top(S.recovery.title)}<h2>${S.recovery.what}</h2>
    <div class="pick" id="kinds">${Object.entries(S.recovery.kinds).map(([k, v], i) => `<button data-kind="${k}" class="${i ? '' : 'on'}">${icon({ chin: 'chin' }[k] || k)}<span>${v}</span>${icon('check', 'tick')}</button>`).join('')}</div>
    <h2>${S.recovery.date}</h2><label class="field">${icon('calendar')}<select id="when" aria-label="${S.recovery.date}">${Array.from({ length: 366 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i); return `<option value="${d.getTime()}">${date(d)}</option>`; }).join('')}</select></label>
    ${button(S.recovery.make, 'id="make"', 'calendar')}${link(S.recovery.read, '#guide', '', 'text')}</section>`;
  },

  guide: () => `<section class="guide">${top(S.guide.title)}<img class="wide" src="img/profile.jpg" alt="">
    <div class="facts">${S.guide.facts.map((f) => `<div class="card column"><b>${f}</b><small>${S.doctor}</small></div>`).join('')}</div>
    ${S.guide.rows.map((r) => `<details class="card"><summary><span>${r}</span>${icon('down')}</summary><p>${S.doctor}</p></details>`).join('')}
    ${link(S.guide.mirror, mirror('nose'), 'nose')}${link(S.guide.places, '#places', 'pin', 'outline')}</section>`,

  nose3d: () => `<section class="nose3d">${top('')}<h1>${S.nose3d.title}</h1><span class="badge big">${S.soon}</span>
    <img class="wide" src="img/nose3d.jpg" alt=""><p class="lead">${S.nose3d.lead}</p>
    <ol class="steps">${S.nose3d.steps.map((s, i) => `<li><b>${fa(i + 1)}</b>${s}</li>`).join('')}</ol><p class="fine">${S.nose3d.notReady}</p>
    ${button(S.nose3d.tell, 'data-tell', 'bell')}${link(S.nose3d.now, mirror('nose'), '', 'text')}</section>`,

  async looks() {
    const all = await pictures('look');
    const areas = [...new Set(all.map((p) => p.area))];
    return `<section class="looks">${top(S.looks.title, `<button class="circle" id="remove" aria-label="${S.looks.remove}" disabled>${icon('trash')}</button>`)}
    ${all.length ? `<div class="chips" id="filters"><button class="on" data-area="">${S.looks.all}</button>${areas.map((a) => `<button data-area="${a}">${S.areas[a] || a}</button>`).join('')}</div>
    <div class="grid">${all.map((p) => `<button data-id="${p.id}" data-area="${p.area}" aria-pressed="false"><img src="${url(p.blob)}" alt=""><small>${S.areas[p.area] || ''} · ${date(p.id)}</small>${icon('check', 'tick')}</button>`).join('')}</div>
    <p class="fine">${S.looks.pick}</p>${button(S.looks.compare, 'id="compare" disabled', 'image')}` : `${empty(S.looks.empty)}${link(S.looks.open, mirror('lips'), 'camera')}`}</section>`;
  },

  async compare(ids) {
    const chosen = (await pictures('look')).filter((p) => String(ids).split(',').includes(String(p.id)));
    return `<section class="compare">${top(S.looks.compare)}<div>${chosen.map((p) => `<figure><img src="${url(p.blob)}" alt=""><figcaption>${S.areas[p.area] || ''} · ${date(p.id)}</figcaption></figure>`).join('')}</div></section>`;
  },

  me: () => `<section class="me">${top(S.me.title)}<div class="emblem round">${icon('user')}</div>
    <div class="card column list">${row('#looks', 'image', S.me.looks)}${row('#saved', 'heart', S.me.saved)}${row('#requests', 'phone', S.me.requests)}</div>
    <div class="card column list"><div class="row">${icon('sun')}<span>${S.me.theme}</span><div class="segment small" id="theme">${['dark', 'light', 'system'].map((t) => `<button data-theme="${t}" class="${get('theme', 'dark') === t ? 'on' : ''}">${S.me[t]}</button>`).join('')}</div></div>
    ${row('#privacy', 'shield', S.me.privacy)}${row('#guide', 'doc', S.me.guide)}${row('#faq', 'help', S.me.faq)}${row('#about', 'info', S.me.about)}${row('#licences', 'doc', S.me.licences)}</div>
    ${button(S.me.wipe, 'id="wipe"', 'trash', 'danger')}<p class="badge center">${S.beta}</p></section>`,

  saved() {
    const mine = PLACES.filter((p) => get('saved', []).includes(p.id));
    return `<section>${top(S.me.saved)}${mine.length ? mine.map(card).join('') : empty(S.me.nothing)}</section>`;
  },
  requests() {
    const list = get('requests', []);
    return `<section>${top(S.me.requests)}<p class="fine">${S.call.done}</p>${list.length ? list.map((r) => `<div class="card column"><b>${PLACES.find((p) => p.id === r.place)?.name || ''}</b><span>${esc(r.service)}</span><small>${date(r.at)}</small></div>`).join('') : empty(S.me.nothing)}</section>`;
  },
};
for (const name of ['privacy', 'faq', 'about', 'licences']) screens[name] = () => `<section>${top(S.me[name])}${S.pages[name].map((t) => `<p class="card">${t}</p>`).join('')}</section>`;

const card = (p) => `<a class="placecard" href="#place/${p.id}"><div class="photo"><img src="img/${p.img}.jpg" alt=""><span class="badge">${S.sample}</span>${p.licensed ? `<span class="badge ok">${icon('check')} ${S.places.licensed}</span>` : ''}</div>
  <b>${p.name}</b><small>${icon('pin')} تهران، ${p.area}</small><small>${p.services.join('، ')}</small><small class="tag">${S.places.price}</small></a>`;

const day = (plan) => Math.floor((Date.now() - new Date(plan.at).setHours(0, 0, 0, 0)) / 864e5) + 1;
async function planScreen(plan) {
  const d = day(plan), stage = d <= 7 ? 0 : d <= 30 ? 1 : d <= 180 ? 2 : 3, today = new Date().toDateString(), done = get('done', {}), ticks = done.day === today ? done.ticks : [];
  const diary = await pictures('diary'), stages = [S.recovery.week, S.recovery.month1, S.recovery.month6, S.recovery.year];
  return `<section class="plan">${top(S.recovery.plan)}
  <div class="card ring"><div style="--p:${Math.min(100, d / 365 * 100)}"><small>${S.recovery.day}</small><b>${fa(d)}</b></div><p>${S.recovery.kinds[plan.kind]}<br><small>${stages[stage]}</small></p></div>
  <div class="card column"><h2>${S.recovery.today}</h2>${S.recovery.tasks.map((t, i) => `<label class="check"><input type="checkbox" data-task="${i}" ${ticks.includes(i) ? 'checked' : ''}><span>${t}</span></label>`).join('')}
    <textarea id="note" rows="2" placeholder="${S.recovery.note}">${esc(get('note.' + d, ''))}</textarea></div>
  <div class="card column"><h2>${S.recovery.stages}</h2>${stages.map((s, i) => `<details class="stage ${i === stage ? 'now' : ''}"><summary><i></i><span>${s}</span>${icon('down')}</summary><p>${S.doctor}</p></details>`).join('')}</div>
  <div class="card column"><h2>${S.recovery.diary}</h2><small>${icon('shield')} ${S.recovery.diarySub}</small><div class="thumbs">${diary.map((p) => `<figure><img src="${url(p.blob)}" alt=""><figcaption>${date(p.id)}</figcaption></figure>`).join('')}
    <label class="add">${icon('plus')}<span>${S.recovery.add}</span><input type="file" accept="image/*" id="diary" hidden></label></div></div>
  <p class="card">${icon('phone')} ${S.recovery.worry}</p>${button(S.recovery.end, 'id="end"', '', 'text')}</section>`;
}

// ---------------------------------------------------------------- what the controls of each screen do

const wire = {
  consent() {
    const boxes = [$('#age'), $('#accept')];
    for (const b of boxes) b.onchange = () => { $('#go').disabled = !boxes.every((x) => x.checked); };
    $('#go').onclick = () => { set('consent', 1); const then = sessionStorage.getItem('moon.then'); sessionStorage.removeItem('moon.then'); if (then) location.replace(then); else location.replace('#home'); };
  },
  places() {
    let kind = get('kind', 'clinic'), service = '';
    const draw = () => {
      const q = $('#q').value.trim();
      for (const b of $$('#kinds button')) b.classList.toggle('on', b.dataset.kind === kind);
      const services = [...new Set(PLACES.filter((p) => p.kind === kind).flatMap((p) => p.services))];
      $('#filters').innerHTML = ['', ...services].map((s) => `<button class="${s === service ? 'on' : ''}" data-service="${s}">${s || S.places.all}</button>`).join('');
      const found = PLACES.filter((p) => p.kind === kind && (!service || p.services.includes(service)) && `${p.name} ${p.area} ${p.services.join(' ')}`.includes(q));
      $('#list').innerHTML = found.length ? found.map(card).join('') : empty(S.places.empty);
    };
    $('#q').oninput = draw;
    $('#kinds').onclick = (e) => { const b = e.target.closest('button'); if (b) { kind = b.dataset.kind; set('kind', kind); service = ''; draw(); } };
    $('#filters').onclick = (e) => { const b = e.target.closest('button'); if (b) { service = b.dataset.service; draw(); } };
    draw();
  },
  call() {
    $('#form').onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target), name = String(f.get('name')).trim(), phone = latin(String(f.get('phone'))).replace(/[\s-]/g, '').replace(/^(\+98|0098)/, '0');
      if (!name) return void ($('#error').textContent = S.call.badName);
      if (!/^09\d{9}$/.test(phone)) return void ($('#error').textContent = S.call.badPhone);
      // The beta sends nothing anywhere: the request is only listed on the phone.
      set('requests', [{ place: e.target.dataset.place, service: f.get('service'), at: Date.now() }, ...get('requests', [])]);
      location.replace('#requests');
    };
  },
  recovery() {
    const kinds = $('#kinds');
    if (kinds) {
      kinds.onclick = (e) => { const b = e.target.closest('button'); if (b) for (const o of $$('button', kinds)) o.classList.toggle('on', o === b); };
      $('#make').onclick = () => { set('plan', { kind: $('button.on', kinds).dataset.kind, at: +$('#when').value }); render(); };
      return;
    }
    for (const box of $$('[data-task]')) box.onchange = () => set('done', { day: new Date().toDateString(), ticks: $$('[data-task]').filter((b) => b.checked).map((b) => +b.dataset.task) });
    $('#note').oninput = (e) => set('note.' + day(get('plan')), e.target.value);
    $('#diary').onchange = async (e) => { const f = e.target.files[0]; if (f) { await addPicture({ kind: 'diary', blob: f }); render(); } };
    $('#end').onclick = () => { if (confirm(S.recovery.endAsk)) { set('plan', null); set('done', {}); render(); } };
  },
  looks() {
    const chosen = () => $$('.grid [aria-pressed=true]');
    const update = () => { const n = chosen().length; $('#remove').disabled = !n; if ($('#compare')) $('#compare').disabled = n < 2 || n > 3; };
    for (const b of $$('.grid button')) b.onclick = () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); update(); };
    if ($('#filters')) $('#filters').onclick = (e) => {
      const f = e.target.closest('button');
      if (!f) return;
      for (const b of $$('#filters button')) b.classList.toggle('on', b === f);
      for (const b of $$('.grid button')) { b.hidden = !!f.dataset.area && b.dataset.area !== f.dataset.area; if (b.hidden) b.setAttribute('aria-pressed', 'false'); }
      update();
    };
    if ($('#compare')) $('#compare').onclick = () => go(`compare/${chosen().map((b) => b.dataset.id)}`);
    $('#remove').onclick = async () => { if (confirm(S.looks.removeAsk)) { for (const b of chosen()) await removePicture(+b.dataset.id); render(); } };
  },
  me() {
    $('#theme').onclick = (e) => { const b = e.target.closest('button'); if (b) { set('theme', b.dataset.theme); theme(); for (const o of $$('#theme button')) o.classList.toggle('on', o === b); } };
    $('#wipe').onclick = async () => { if (confirm(S.me.wipeAsk)) { await wipe(); theme(); location.replace('#welcome'); } };
  },
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-back],[data-toast],[data-save],[data-tell]');
  if (!t) return;
  if (t.hasAttribute('data-back')) { if (history.length > 1) history.back(); else go('home'); }
  else if (t.dataset.toast) toast(t.dataset.toast);
  else if (t.dataset.save) {
    const saved = get('saved', []), on = !saved.includes(t.dataset.save);
    set('saved', on ? [...saved, t.dataset.save] : saved.filter((x) => x !== t.dataset.save));
    t.classList.toggle('on', on); if (on) toast(S.places.saved);
  } else { set('tell3d', 1); toast(S.nose3d.told); }
});

// ---------------------------------------------------------------- the bar and the address

const NAV = [['home', 'home'], ['places', 'pin'], ['mirror', 'mirror'], ['recovery', 'calendar'], ['looks', 'heart']];
$('#nav').innerHTML = NAV.map(([k, i]) => `<a data-tab="${k}" class="${k === 'mirror' ? 'mirror' : ''}" href="${k === 'mirror' ? mirror('lips') : '#' + k}">${icon(i)}<span>${S.nav[k]}</span></a>`).join('');
const TAB = { place: 'places', compare: 'looks', saved: 'places' }, BARE = ['welcome', 'consent', 'call'];

let turn = 0;
async function render() {
  let [name, arg] = location.hash.slice(1).split('/');
  if (!get('consent') && name !== 'welcome' && name !== 'consent') name = 'welcome';
  if (!screens[name]) name = get('consent') ? 'home' : 'welcome';
  const mine = ++turn, old = urls;
  urls = [];
  const html = await screens[name](arg);
  if (mine !== turn) return;
  $('#screen').innerHTML = html;
  old.forEach(URL.revokeObjectURL);
  $('#nav').hidden = BARE.includes(name);
  document.body.classList.toggle('bare', BARE.includes(name));
  for (const a of $$('#nav a')) a.classList.toggle('on', a.dataset.tab === (TAB[name] || name));
  wire[name]?.(arg);
  scrollTo(0, 0);
}
theme();
addEventListener('hashchange', render);
render();
