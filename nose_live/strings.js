export default {
  title: 'لنز بینی (آزمایشی)',
  intro: 'بینی مردانه، زنده روی صورت خودتان. فرم آن را خودتان انتخاب و تنظیم کنید. اندازه‌ها تقریبی است و جای نظر پزشک را نمی‌گیرد.',
  how: 'گوشی را روبه‌روی صورت بگیرید و سر را آرام بچرخانید، بالا و پایین ببرید. نیمرخ کامل هنوز پشتیبانی نمی‌شود.',
  privacy: 'تصویر دوربین از گوشی بیرون نمی‌رود.',
  start: 'شروع',
  loading: 'در حال آماده‌سازی…',
  presets: { natural: 'طبیعی', straight: 'صاف و مردانه', scoop: 'گودی ملایم', upturned: 'سربالا', fancy: 'فانتزی' },
  sliders: { tip_turn: 'چرخش نوک', size: 'اندازهٔ کل', length: 'قد بینی', projection: 'برجستگی نوک', bridge: 'قوز و گودی', bridge_width: 'پهنای پل', tip_width: 'پهنای نوک', alar_width: 'پهنای پره‌ها', shading: 'شدت سایه' },
  // the words for less and more than the ready-made nose
  ways: { tip_turn: ['پایین‌تر', 'سربالاتر'], size: ['کوچک‌تر', 'بزرگ‌تر'], length: ['کوتاه‌تر', 'بلندتر'], projection: ['کمتر', 'بیشتر'], bridge: ['گودتر', 'قوزدارتر'], bridge_width: ['باریک‌تر', 'پهن‌تر'], tip_width: ['باریک‌تر', 'پهن‌تر'], alar_width: ['باریک‌تر', 'پهن‌تر'], shading: ['کمتر', 'بیشتر'] },
  units: { degree: (n) => `${n} درجه`, percent: (n) => `${n}٪`, mm: (n) => `${n} میلی‌متر` },
  rest: 'بدون تغییر',
  before: 'نگه دارید: قبل',
  tune: ['تنظیم فرم', 'فرم‌های آماده'], // the button that opens the sliders, and the same one to go back
  nets: { D: 'روش جدید' },
  stats: (fps, lag) => `${fps} تصویر در ثانیه، تأخیر ${lag} میلی‌ثانیه`,
  noFace: 'صورت دیده نمی‌شود',
  // what the lens still has to see of the cheeks (Shown in ../nose/memory.js); the words of the lip lens
  lacking: { front: 'روبه‌رو به گوشی نگاه کنید', turn: 'سرتان را کمی به چپ و راست بچرخانید' },
  camera: 'اجازهٔ دوربین داده نشد. در تنظیمات مرورگر اجازه بدهید و دوباره امتحان کنید.',
  unable: 'این مرورگر لنز را اجرا نمی‌کند. با کروم به‌روز امتحان کنید.',
  failed: 'لنز متوقف شد:',
};
