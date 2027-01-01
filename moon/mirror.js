// What the app adds to the two lens pages. The lenses themselves stay as published.
import S from './strings.js';
import { icon } from './icons.js';
import { addPicture, get } from './store.js';

const $ = (id) => document.getElementById(id), M = S.mirror;
const nose = document.body.dataset.lens === 'nose';
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };

if (!get('consent')) { sessionStorage.setItem('moon.then', location.href); location.replace('../index.html#welcome'); }

let end = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(end); end = setTimeout(() => { t.hidden = true; }, 3000);
}
const file = (blob) => new File([blob], `moon-${Date.now()}.${blob.type.includes('video') ? 'webm' : 'jpg'}`, { type: blob.type });
const canShare = (blob) => !!navigator.canShare?.({ files: [file(blob)] });
async function keep(blob, area) {
  try { await addPicture({ kind: 'look', area, blob }); toast(M.saved); } catch (e) { console.error(e); toast(M.failed); }
}
const call = () => el(`<a class="moon-call" href="../index.html#places">${icon('phone')}<span>${M.call}</span>${icon('next')}</a>`);

if (!nose) {
  const wanted = location.hash.slice(1);
  document.querySelector(`[data-area="${wanted}"]`)?.click();
  document.querySelector('[aria-selected=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });

  const result = $('result'), mine = el(`<button class="primary">${M.save}</button>`), chips = el('<div class="moon-chips"></div>');
  result.querySelector('.actions').before(chips, mine);
  $('back').before(call());
  const area = () => document.querySelector('[aria-selected=true][data-area]').dataset.area;
  const applied = () => {
    const out = [];
    for (const tab of document.querySelectorAll('[data-area]')) {
      const id = tab.dataset.area, box = $(id);
      if (id === 'stick') {
        const s = box.querySelector('[data-stick][aria-checked=true]');
        if (s.dataset.stick !== 'bare') out.push(`${tab.textContent}: ${s.textContent.trim()}`);
        continue;
      }
      for (const r of box.querySelectorAll('input[type=range]')) {
        const label = r.closest('label');
        if (!label.hidden && +r.value >= 4) out.push(`${tab.textContent}، ${label.querySelector('span').textContent}: ${label.querySelector('output').textContent}`);
      }
    }
    return out;
  };
  new MutationObserver(() => {
    if (result.hidden) return;
    mine.hidden = !$('clip').hidden; // My looks holds photographs only
    chips.replaceChildren(...applied().map((t) => el(`<span>${t}</span>`)));
  }).observe(result, { attributes: true, attributeFilter: ['hidden'] });
  mine.addEventListener('click', async () => keep(await (await fetch($('still').src)).blob(), area()));
  $('start').click();
} else {
  let photo = null, address = '';
  const sheet = el(`<section id="moon-result" hidden><header><button class="circle" data-again aria-label="${M.again}">${icon('back')}</button><h1>${M.result}</h1><span></span></header>
    <img alt=""><p class="fine">${M.sim}</p><button class="primary" data-keep>${M.save}</button>
    <div class="two"><button data-share>${M.share}</button><button data-down>${M.gallery}</button></div></section>`);
  sheet.querySelector('.two').after(call());
  document.body.append(sheet);
  $('shot').addEventListener('click', async () => {
    const view = $('view'), c = document.createElement('canvas');
    c.width = view.width; c.height = view.height;
    const g = c.getContext('2d');
    await document.fonts.load('700 32px Vazirmatn', 'Moon شبیه‌سازی');
    g.drawImage(view, 0, 0);
    const size = Math.round(c.width / 22);
    g.font = `700 ${size}px Vazirmatn`; g.fillStyle = '#fff'; g.shadowColor = '#000c'; g.shadowBlur = size / 2; g.direction = 'rtl'; g.textAlign = 'right';
    g.fillText('Moon · شبیه‌سازی', c.width - size, c.height - size);
    c.toBlob((b) => {
      if (!b) { toast(M.failed); return; }
      photo = b; URL.revokeObjectURL(address); address = URL.createObjectURL(b);
      sheet.querySelector('img').src = address;
      sheet.querySelector('[data-share]').hidden = !canShare(b);
      sheet.hidden = false;
    }, 'image/jpeg', 0.93);
  });
  sheet.querySelector('[data-again]').onclick = () => { sheet.hidden = true; };
  sheet.querySelector('[data-keep]').onclick = () => keep(photo, 'nose');
  sheet.querySelector('[data-share]').onclick = () => navigator.share({ files: [file(photo)] }).catch(() => {});
  sheet.querySelector('[data-down]').onclick = () => { const f = file(photo), a = document.createElement('a'); a.href = address; a.download = f.name; a.click(); };
  // The first start takes long (the network is large): show the bare camera and say so until the first finished picture.
  const warm = el(`<p id="moon-warm" role="status" hidden>${M.warming}</p>`);
  document.body.append(warm);
  const wait = setInterval(() => {
    const started = !$('live').hidden, drawn = !!window.lensStats;
    warm.hidden = !started || drawn; $('camera').hidden = !started || drawn;
    if (drawn) clearInterval(wait);
  }, 300);
  $('shot').addEventListener('click', (e) => { if (!window.lensStats) { e.stopImmediatePropagation(); toast(M.warming); } }, true);
  $('start').click();
}
