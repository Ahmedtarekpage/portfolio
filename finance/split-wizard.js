// split-wizard.js — قبل ما أي دخل يتسجّل: شاشة منبثقة خطوة بخطوة بتوري كل جنيه/درهم رايح فين وليه،
// بحركة (العداد بيعدّ، الإيموجي بينط) وصوت وإفيه عشوائي من 50. كل خطوة: «تمام» أو «✏️ عدّل»، ورد فعل فوري.
// اللي بتشيله من بند بيروح للدين (أو الاستثمار لو مفيش دين)، واللي بتزوّده بيتاخد منه.
// في الآخر مراجعة و«✅ أيوه، سجّل». بيرجّع Promise: { ov } (مبالغ اتعدّلت بالدرهم، أو {}) أو null لو اتقفل.
//
// deps: { L, fmt, esc, parseNum, sfx, sym, k (وحدة لكل درهم), amount (بعملته), r (صف الدخل من replay), debtName, tx }

const AR = [
  'الفلوس نزلت يا معلّم 💸 قبل ما الدليفري يشم ريحتها، تعالى نوزّعها',
  'المرتب ده زي الضيف: لو ما خدتش بالك منه هيمشي من غير ما يسلّم 😅',
  'كل درهم ليه بيت، وإحنا هنوصّله لحد الباب 🏠',
  'خلّيك معايا خطوة خطوة… مش هنخلّي ولا قرش يتوه 🧭',
  'الأساسيات الأول، زي ما الأكل قبل الحلو 🍞',
  'الإيجار مش بيستنى، والأكل مش بيفاصل 😂',
  'الثلاجة بتتكلم: «اكفيني الأول» 🥶',
  'ده نصيب البيت… البيت اللي بيتشتكي من الأسعار 🏚️',
  'الفلوس الحرّة جت! بس بالراحة… مش هنعزم الحي كله 🎉',
  'شوية فرفشة مش هتموّتنا، الحرمان هو اللي بيموّت 😌',
  'خمسة في المية فلوس حرّة… يعني فنجان قهوة مش رحلة المالديف ☕',
  'الفلوس الحرّة حقك، بس الكارت بيبصلك من بعيد 👀',
  'الأمان ده المظلة… محدش بيفتكرها غير لما تمطر ☔',
  'صندوق الطوارئ: الصاحب اللي بيظهر وقت الزنقة 🛟',
  'الأمان كده تمام، شكرًا للدهب اللي قاعد ساكت 🥇',
  'لو العربية عطلت… الأمان هيرد عليها مش الكارت 🚗',
  'ENBD بيسلّم عليك… وإحنا بنرد السلام بفلوس 💳',
  'الدين ده زي البعوضة: صغير بس مزعّق. يلا نخلّص عليه 🦟',
  'كل درهم للدين = ربا أقل = نوم أريح 😴',
  'الكارت عايز ياكل… بس المرة دي هناكله إحنا 🍽️',
  'ربا 3% في الشهر؟ لأ يا حبيبي مش عندنا 🙅',
  'خطوة كمان والكارت يبطّل يتصل بيك 📵',
  'الاستثمار: فلوسك بتشتغل وهي نايمة 💤📈',
  'خلّي الفلوس تجيب فلوس… زي الأرانب بس أنضف 🐇',
  'صناديق المؤشرات: مش لازم تبقى عبقري، لازم تبقى صبور 🐢',
  'الصدقة واقفة عشان الدين… ربنا يسهّل وترجع قريب 🤲',
  'الصدقة بتطلع الأول، والبركة بتيجي بعدها 🤲✨',
  'إنت شخص واحد في بلدين… والحسبة واحدة 🇦🇪🇪🇬',
  'الجنيه والدرهم صحاب في الحسبة دي، كل واحد في محفظته 🤝',
  'لو مش عاجبك الرقم عدّله… بس ما تزعّلش الكارت 😏',
  'تعديل؟ تمام، بس افتكر: اللي بتشيله من هنا بيروح للدين 🔁',
  'متأكد؟ الأرقام دي بتحبك أكتر ما إنت فاكر 🫶',
  'هوب! الرقم اتظبط 👌',
  'عاش! كده الدنيا مترتبة 🙌',
  'بسيطة… الرياضيات النهارده في صفك ➗',
  'محاسب قانوني مستتر إنت 🧮😎',
  'لو أبوك شافك دلوقتي هيقول: «ابني اتعدل» 👨‍👦',
  'ده التنظيم اللي ماما كانت بتحلم بيه 🥹',
  'خطوة كمان ونخلّص… زي الماراثون بس قاعد 🏃',
  'الفلوس بتتوزّع أسرع من إشاعة في جروب العيلة 📱',
  'ولا قرش هيتسرق… حتى من إيدك إنت 😂',
  'قرار حكيم… أحكم من إنك تطلب دليفري الساعة 2 بالليل 🍕',
  'فلوسي شغال، وإنت كمان شغال، محدش نايم هنا ⚙️',
  'لو الفلوس ليها صوت، كانت دلوقتي بتقول «شكرًا» 🙏',
  'الدخل ده جه في وقته… زي الأتوبيس اللي عمره ما بيجي في وقته 🚌',
  'شهر محترم بيبدأ بقرار محترم 🎩',
  'مش بنصرف، إحنا بنستثمر في راحة البال 🧘',
  'الحساب مظبوط بالمليم… حتى الكالكوليتر انبهر 🤯',
  'خلصنا! الفلوس نامت في سريرها كل واحدة في مكانها 🛏️',
  'جاهز؟ دوسة واحدة والتوزيع يبقى رسمي ✅',
];
const EN = [
  'Money landed, boss 💸 before the delivery apps smell it, let\'s split it',
  'Salary is like a guest: ignore it and it leaves without saying bye 😅',
  'Every dirham gets a home, and we\'ll walk it to the door 🏠',
  'Stick with me step by step… not a single coin gets lost 🧭',
  'Essentials first, like dinner before dessert 🍞',
  'Rent doesn\'t wait, and food doesn\'t haggle 😂',
  'The fridge says: "feed me first" 🥶',
  'This is the home\'s share… the home that complains about prices 🏚️',
  'Fun free money is here! Easy though… we\'re not treating the whole street 🎉',
  'A little fun won\'t kill us; going without it will 😌',
  'Five percent fun… a coffee, not the Maldives ☕',
  'Fun free money is your right, but the card is watching from afar 👀',
  'Safety is the umbrella… nobody remembers it until it rains ☔',
  'The emergency fund: the friend who shows up when it\'s tight 🛟',
  'Safety is fine, thanks to the gold sitting quietly 🥇',
  'If the car breaks down… Safety answers, not the card 🚗',
  'ENBD says hi… we reply with money 💳',
  'This debt is like a mosquito: small but loud. Let\'s finish it 🦟',
  'Every dirham to the debt = less interest = better sleep 😴',
  'The card wants to eat… this time we eat it 🍽️',
  '3% interest a month? Not on our watch 🙅',
  'One more step and the card stops calling you 📵',
  'Investing: your money works while you sleep 💤📈',
  'Let money make money… like rabbits, but cleaner 🐇',
  'Index funds: you don\'t need to be a genius, just patient 🐢',
  'Sadaqa is paused for the debt… may it come back soon 🤲',
  'Sadaqa comes off the top, and the blessing comes after 🤲✨',
  'One person, two countries… one calculation 🇦🇪🇪🇬',
  'Pounds and dirhams are friends here, each in its own wallet 🤝',
  'Don\'t like the number? Edit it… just don\'t upset the card 😏',
  'Editing? Fine, but remember: what you take from here goes to the debt 🔁',
  'Sure? These numbers love you more than you think 🫶',
  'Hop! Number adjusted 👌',
  'Nice! Everything\'s in order 🙌',
  'Easy… math is on your side today ➗',
  'A secret accountant, you are 🧮😎',
  'If your dad saw you now he\'d say "my boy grew up" 👨‍👦',
  'This is the organisation mum dreamed of 🥹',
  'One more step and we\'re done… a marathon, sitting down 🏃',
  'Money spreads faster than gossip in the family group 📱',
  'Not a coin gets stolen… not even by you 😂',
  'Wise call… wiser than ordering delivery at 2 a.m. 🍕',
  'Floosy is working, you\'re working, nobody sleeps here ⚙️',
  'If money could talk, it would be saying "thank you" 🙏',
  'This income came on time… unlike the bus 🚌',
  'A respectable month starts with a respectable decision 🎩',
  'We\'re not spending, we\'re investing in peace of mind 🧘',
  'Accurate to the fils… even the calculator is impressed 🤯',
  'Done! Every coin is tucked into its own bed 🛏️',
  'Ready? One tap and the split is official ✅',
];

export function splitWizard(deps) {
  const { L, fmt, esc, parseNum, sfx, sym, k, r, debtName } = deps;
  const jokes = L(AR, EN), used = new Set();
  const joke = () => { let i; do { i = Math.floor(Math.random() * jokes.length); } while (used.has(i) && used.size < jokes.length); used.add(i); return jokes[i]; };
  const v = x => x * k; // درهم ← عملة الدخل
  const debtOn = r.debtOn;
  // the extra days of the next cycle this income holds (10 by default with debt; the owner picks per income, 2026-12-16)
  const XD = r.xd != null ? r.xd : debtOn ? 10 : 0, resOn = XD > 0 && r.Enext > 0.005;
  // القيم اللي تتعدّل (بالدرهم) والباقي بيروح للنمو (الدين أو الاستثمار)
  const val = { essentials: r.d.essentials, reward: r.d.reward, stability: r.d.stability, goal: r.d.goal || 0 };
  const sink = () => Math.max(0, r.net - val.essentials - val.reward - val.stability - val.goal);
  const split = () => { const s = sink(), dp = Math.min(s, r.debtPay + r.debtAfter); return { debt: debtOn || r.debtPay > 0.005 ? dp : 0, invest: s - (debtOn || r.debtPay > 0.005 ? dp : 0) }; };
  const m = x => `<b dir="ltr">${fmt(v(x), 2)} ${sym}</b>`;

  // تفاصيل الحسبة: كل صف [اسم، قيمة، مهم؟، معادلة (ltr)، تفاصيل لما تدوس عليه] بعملة الدخل
  const n = x => `${fmt(v(x), 2)} ${sym}`, pc = x => `${fmt(x, 2)}%`, d0 = x => fmt(v(x), 2);
  const vid = r.video || { growth: 0, stability: 0, reward: 0 };
  const items = deps.items || [], held = deps.held || [], debtsL = deps.debts || [];
  const tbl = (rows, foot) => `<table class="sw-t">${rows.map(([a, b, c]) => `<tr><td>${a}</td><td dir="ltr">${b}</td>${c != null ? `<td class="mu">${c}</td>` : ''}</tr>`).join('')}${foot ? `<tr class="ft"><td>${foot[0]}</td><td dir="ltr">${foot[1]}</td></tr>` : ''}</table>`;
  const itemRows = key => tbl(items.map(x => [`${x.icon || '•'} ${esc(x.name)}`, x[key] > 0.005 ? n(x[key]) : '0', x[key + 'Pre'] ? L('مدفوع مقدّم', 'prepaid') : x.loc ? L('حسب مكانكم', 'by location') : '']), [L('المجموع', 'Total'), n(items.reduce((a, x) => a + x[key], 0))]);
  // أول دورة: كل بند بالأيام اللي فاضلة أو كامل (حسب اختيارك في كارت الأساسيات)
  const firstRows = () => tbl(items.map(x => [`${x.icon || '•'} ${esc(x.name)}`, x.now > 0.005 ? n(x.nowEff) : '0', x.nowPre ? L('مدفوع مقدّم', 'prepaid') : x.full1 ? L('💯 كامل', '💯 in full') : `📆 ${d0(x.now)} × ${r.cycLeft}/${r.cycDays}`]), [L('المجموع', 'Total'), n(items.reduce((a, x) => a + (x.nowEff || 0), 0))]);
  // 🇦🇪 / 🇪🇬 every item in its own currency, grouped by country, with why it is that amount (owner, 2026-12-02)
  const cyc = deps.cyc || { days: r.cycDays, monthDays: r.monthDays || r.cycDays };
  const PL = { AED: L('🇦🇪 الإمارات', '🇦🇪 UAE'), EGP: L('🇪🇬 مصر', '🇪🇬 Egypt') };
  // key 'now': each item's month ÷ the month's days × this cycle's days; 'next': next month's ÷ its days × 10 (owner, 2026-12-02:
  // "every month has its own need … write the days, so rent won't be 1,000, it'll be more")
  const byCountry = key => {
    const g = {}; for (const x of items) (g[x.cur || 'AED'] = g[x.cur || 'AED'] || []).push(x);
    const md = key === 'now' ? cyc.monthDays : cyc.nMonthDays, dd = key === 'now' ? (r.f < 1 ? r.cycLeft : cyc.days) : XD;
    const nat = x => (key === 'now' ? x.nowNat : x.nextNat) || 0, mAed = x => x[key] || 0;
    // what the days cost: this cycle uses the engine's own figure (first cycle, 💯 in full…); the 10 days are month ÷ days × 10
    const dAed = x => key === 'now' ? (x.nowEff || 0) : mAed(x) * Math.min(XD, md) / (md || 1), dNat = x => mAed(x) > 0.005 ? nat(x) * dAed(x) / mAed(x) : 0;
    const why = x => key === 'now' ? x.why : x.whyNext;
    const cols = `<tr class="hd"><td>${L('البند', 'Item')}</td><td>${L('في الشهر', 'A month')}</td><td>${L(`${dd} يوم`, `${dd} days`)}</td></tr>`;
    let tm = 0, td = 0;
    const body = Object.keys(g).map(c => {
      const list = g[c], sy = list[0].sym || c, subM = list.reduce((a, x) => a + nat(x), 0), subD = list.reduce((a, x) => a + dNat(x), 0);
      tm += list.reduce((a, x) => a + mAed(x), 0); td += list.reduce((a, x) => a + dAed(x), 0);
      return `<tr class="grp"><td>${PL[c] || (list[0].flag || '') + ' ' + c}</td><td dir="ltr">${fmt(subM, 0)} ${sy}</td><td dir="ltr">${fmt(subD, 0)} ${sy}${c !== 'AED' ? `<br><small>≈ ${n(list.reduce((a, x) => a + dAed(x), 0))}</small>` : ''}</td></tr>` +
        list.map(x => `<tr class="${mAed(x) > 0.005 ? '' : 'zero'}"><td>${x.icon || '•'} ${esc(x.name)}<br><small class="mu">${esc(why(x) || '')}</small></td><td dir="ltr">${fmt(nat(x), 0)} ${sy}</td>` +
          `<td dir="ltr">${mAed(x) > 0.005 ? `<b>${fmt(dNat(x), 0)} ${sy}</b><br><small class="mu">${fmt(nat(x), 0)} ÷ ${md} × ${key === 'now' && x.days != null && r.f >= 1 ? x.days : dd}</small>${c !== 'AED' ? `<br><small>≈ ${n(dAed(x))}</small>` : ''}` : '0'}</td></tr>`).join('');
    }).join('');
    return `<table class="sw-t sw-items">${cols}${body}<tr class="ft"><td>${L('المجموع بالدرهم', 'Total in AED')}</td><td dir="ltr">${n(tm)}</td><td dir="ltr">${n(td)}</td></tr></table>`;
  };
  const perDay = r.Efull / (cyc.monthDays || 1);
  const essCalc = () => [
    [L('📅 الدورة دي', '📅 This cycle'), `${cyc.from || ''} → ${cyc.to || ''}`, 0, L(`${cyc.days} يوم`, `${cyc.days} days`),
      `<p>${cyc.early ? L(`المرتب جه قبل يوم القبض، فالشهر الجديد بدأ من يومه (${cyc.from}) وبيخلص ${cyc.to}، يوم قبل القبض الجاي. يعني ${cyc.days} يوم بدل ${cyc.monthDays}.`, `The salary came before payday, so the new month started that day (${cyc.from}) and ends ${cyc.to}, the day before the next payday: ${cyc.days} days instead of ${cyc.monthDays}.`)
        : L(`من يوم القبض لحد اليوم اللي قبل القبض الجاي: ${cyc.days} يوم.`, `From payday to the day before the next payday: ${cyc.days} days.`)}</p>`],
    [L('أساسيات الشهر ده (كل البنود)', "This month's essentials (every item)"), n(r.Efull), 0, '',
      `<p>${L(`كل بند بعملته وبلده، وليه بالمبلغ ده، وكام لأيام الدورة (${cyc.from} → ${cyc.to}). البند المدفوع مقدّم بيتحسب صفر لحد ما مدته تخلص:`, `Every item in its own currency and country, why, and what the cycle's days (${cyc.from} → ${cyc.to}) cost. A prepaid item counts as zero until it runs out:`)}</p>${byCountry('now')}`],
    [L('نصيب اليوم', 'A day'), n(perDay), 0, `${d0(r.Efull)} ÷ ${cyc.monthDays} = ${d0(perDay)}`, `<p>${L(`أساسيات الشهر ÷ أيام الشهر (${cyc.monthDays}).`, `A month of essentials ÷ the days in the month (${cyc.monthDays}).`)}</p>`],
    [L('أساسيات الدورة دي', "This cycle's essentials"), n(r.E), 1, r.f < 1 ? `${d0(perDay)} × ${r.cycLeft} ${L('يوم', 'days')} = ${d0(r.E)}` : `${d0(perDay)} × ${cyc.days} ${L('يوم', 'days')} = ${d0(r.E)}`,
      r.f < 1 ? `<p>${L(`أول دورة ليك (${r.cycLeft} يوم من ${r.cycDays}): كل بند بالأيام اللي فاضلة، إلا اللي معلّم «💯 كامل»:`, `Your first cycle (${r.cycLeft} of ${r.cycDays} days): each item by the days left, except the ones marked “💯 in full”:`)}</p>${firstRows()}`
        : `<p>${L(`نصيب اليوم × أيام الدورة (${cyc.days}).`, `A day × the days in this cycle (${cyc.days}).`)}</p>`],
    ...(resOn ? [
      [L('الشهر الجاي كله (احتياجاته هو)', "Next month in full (its own needs)"), n(r.nextFull), 0, '', `<p>${L(`كل شهر ليه احتياجاته: البنود في الشهر الجاي (اللي كان مدفوع مقدّم ممكن يرجع)، وكام منها للـ${XD} يوم (${cyc.nFrom} → ${cyc.n10}):`, `Every month has its own needs: the items next month (a prepaid one may come back), and what its ${XD} days (${cyc.nFrom} → ${cyc.n10}) cost:`)}</p>${byCountry('next')}`],
      [L(`🛟 احتياطي ${XD} يوم (${cyc.nFrom || ''} → ${cyc.n10 || ''})`, `🛟 ${XD}-day reserve (${cyc.nFrom || ''} → ${cyc.n10 || ''})`), n(r.Enext), 0, XD > r.nextDays ? L(`${XD} يوم = أكتر من دورة، كل دورة ببنودها = ${d0(r.Enext)}`, `${XD} days = more than one cycle, each with its own items = ${d0(r.Enext)}`) : `${d0(r.nextFull)} ÷ ${r.nextDays} × ${XD} = ${d0(r.Enext)}`,
        `<p>${L(`بنحجز أول ${XD} يوم من الدورة الجاية (اخترتها للدخل ده)، عشان لو الدخل اتأخر ما تستلفش.`, `We hold the first ${XD} days of the next cycle (your choice for this income), so a late income never makes you borrow.`)}</p>`],
    ] : []),
    [L('الهدف', 'Target'), n(r.target), 1, resOn ? `${d0(r.E)} + ${d0(r.Enext)} = ${d0(r.target)}` : '', `<p>${resOn ? L(`الدورة دي + أول ${XD} يوم من الجاية.`, `This cycle + the first ${XD} days of the next.`) : L('من غير دين: الدورة دي بس، وأي زيادة بتروح للأمان.', 'Without debt: this cycle only, and any extra goes to Safety.')}</p>`],
    [L('معاك فيها قبل الدخل ده', 'Already in it before this income'), n(r.held), 0, '', held.length ? `<p>${L('جات منين:', 'Where it came from:')}</p>${tbl(held.map(x => [x.label, n(x.aed), x.date || '']), [L('المجموع', 'Total'), n(r.held)])}` : `<p>${L('مفيش فلوس اتحطت للأساسيات الدورة دي لسه.', 'Nothing was put into Essentials this cycle yet.')}</p>`],
    [L('الناقص', 'Missing'), n(Math.max(0, r.target - r.held)), 1, `${d0(r.target)} − ${d0(r.held)} = ${d0(Math.max(0, r.target - r.held))}`, ''],
    [L('الأساسيات بتاخد', 'Essentials take'), n(val.essentials), 1, `min(${d0(Math.max(0, r.target - r.held))}, ${d0(r.net)}) = ${d0(val.essentials)}`, `<p>${L('بتاخد الناقص بس. ولو الدخل أقل من الناقص، بتاخده كله والباقي يتكمّل من الدخل الجاي.', 'It takes only what is missing. If the income is smaller than that, it takes all of it and the next income tops up the rest.')}</p>`],
  ];
  /* 📋 the bottom line (owner, 2026-12-02): after this income, how full each part is, what's still missing, and until when it lasts.
     The money fills this cycle first, then the 10-day reserve. */
  const essSummary = () => {
    const have = Math.max(0, r.held + val.essentials), E = r.E || 0, En = resOn ? r.Enext || 0 : 0;
    const fNow = Math.min(have, E), fRes = Math.min(Math.max(0, have - E), En), miss = Math.max(0, E + En - have), extra = Math.max(0, have - E - En);
    const pct = (a, b) => b > 0.005 ? Math.round(a / b * 100) : 100, day = ms => { const d = new Date(ms); return `${d.getDate()}/${d.getMonth() + 1}`; };
    const dNow = r.f < 1 ? (r.cycLeft || cyc.days) : cyc.days, perNow = E / (dNow || 1), perRes = En / (XD || 10);
    let until;
    if (fNow + 0.005 < E) until = cyc.startMs ? day(cyc.startMs + Math.floor(fNow / (perNow || 1)) * 864e5 - 864e5) : '';
    else if (En > 0.005 && fRes + 0.005 < En) until = cyc.nStartMs ? day(cyc.nStartMs + Math.floor(fRes / (perRes || 1)) * 864e5 - 864e5) : '';
    const bar = (a, b) => `<span class="sw-bar"><i style="width:${Math.min(100, pct(a, b))}%"></i></span>`;
    return `<div class="sw-sum">
      <b class="sw-sum-h">📋 ${L('الخلاصة بعد الدخل ده', 'After this income')}</b>
      <div class="sw-sum-r"><span>📆 ${L(`الدورة دي ${cyc.from} → ${cyc.to} (${dNow} يوم)`, `This cycle ${cyc.from} → ${cyc.to} (${dNow} days)`)}</span><b dir="ltr">${n(fNow)} / ${n(E)}</b>${bar(fNow, E)}<small>${pct(fNow, E)}% ${fNow + 0.005 >= E ? '✅' : ''}</small></div>
      ${resOn ? `<div class="sw-sum-r"><span>🛟 ${L(`احتياطي ${cyc.nFrom} → ${cyc.n10} (${XD} يوم)`, `Reserve ${cyc.nFrom} → ${cyc.n10} (${XD} days)`)}</span><b dir="ltr">${n(fRes)} / ${n(En)}</b>${bar(fRes, En)}<small>${pct(fRes, En)}% ${fRes + 0.005 >= En ? '✅' : ''}</small></div>` : ''}
      <div class="sw-sum-r tot"><span>${L('المحتاج كله', 'All needed')}</span><b dir="ltr">${n(Math.min(have, E + En))} / ${n(E + En)}</b>${bar(Math.min(have, E + En), E + En)}<small>${pct(Math.min(have, E + En), E + En)}%</small></div>
      <p class="sw-sum-f ${miss > 0.5 ? 'bad' : 'ok'}">${miss > 0.5
        ? L(`⚠️ لسه ناقص <b dir="ltr">${n(miss)}</b>. الفلوس مكفّية لحد <b>${until || cyc.to}</b>، وأول دخل جاي بيكمّل الناقص الأول.`, `⚠️ Still <b dir="ltr">${n(miss)}</b> short. The money lasts until <b>${until || cyc.to}</b>; the next income tops it up first.`)
        : L(`✅ الدورة دي والاحتياطي متغطيين لحد ${resOn ? cyc.n10 : cyc.to}${extra > 0.5 ? `، وفيه ${n(extra)} زيادة` : ''}.`, `✅ This cycle and the reserve are covered until ${resOn ? cyc.n10 : cyc.to}${extra > 0.5 ? `, with ${n(extra)} extra` : ''}.`)}</p>
    </div>`;
  };
  const restAfterEss = () => Math.max(0, r.net - val.essentials);
  const steps = [];
  steps.push({ key: 'intro', icon: '💰', title: L('جالك فلوس!', 'Money came in!'), amt: () => r.aed,
    calc: () => [[L('المبلغ', 'Amount'), n(r.aed), 1, '', `<p>${esc(deps.tx.note || '')} · ${deps.tx.date}</p>`],
      ...(k !== 1 ? [[L('سعر الصرف', 'Exchange rate'), `1 ${sym} = ${fmt(deps.xr || r.r, 4)} Đ`, 0, '', `<p>${L('سعر السوق النهارده. كل الحسابات بتتعمل بالدرهم، والفلوس نفسها بتفضل بعملتها.', "Today's market rate. All the maths is done in AED, while the money itself stays in its own currency.")}</p>`]] : []),
      [L('الصدقة', 'Sadaqa'), `− ${n(r.sadaqa)}`, 0, '', ''], [L('اللي هيتوزّع', 'To split'), n(r.net), 1, `${d0(r.aed)} − ${d0(r.sadaqa)} = ${d0(r.net)}`, ''],
      [L('الدين دلوقتي', 'Debt now'), `${n(r.debtBefore)}`, 0, '', debtsL.length ? tbl(debtsL.map(x => [esc(x.name), `${n(x.left)}`])) : '']],
    why: () => L(`هنوزّع ${m(r.aed)} خطوة بخطوة، وكل خطوة توافق عليها أو تعدّلها.`, `We'll split ${m(r.aed)} step by step, and you accept or edit each one.`) });
  steps.push({ key: 'sadaqa', icon: '🤲', title: L('الصدقة', 'Sadaqa'), amt: () => r.sadaqa,
    calc: () => r.sadPaused ? [[L('الدين', 'Debt'), `${n(r.debtBefore)}`], [L('الحد اللي الصدقة بتقف بعده', 'Limit above which it pauses'), '100 Đ'], [L('الصدقة', 'Sadaqa'), L('صفر (واقفة)', 'zero (paused)'), 1, '', `<p>${L('سداد الدين أولى من صدقة التطوّع (اختيارك). بترجع لوحدها أول ما الدين يقل عن 100 درهم.', 'Paying a debt comes before voluntary charity (your choice). It comes back by itself once the debt drops below 100 AED.')}</p>`]]
      : [[L('النسبة', 'Rate'), pc(deps.tx.sad || 0)], [L('الصدقة', 'Sadaqa'), n(r.sadaqa), 1, `${d0(r.aed)} × ${fmt(deps.tx.sad || 0, 2)}% = ${d0(r.sadaqa)}`, '']],
    why: () => r.sadPaused ? L('واقفة لأن عليك دين أكبر من 100 درهم.', 'Paused because you owe more than 100 AED.')
      : r.sadaqa > 0.005 ? L(`بتطلع الأول من أي دخل.`, `Comes off the top of any income.`) : L('مفيش نسبة صدقة متحددة.', 'No sadaqa percentage is set.') });
  steps.push({ key: 'essentials', edit: true, icon: '🍞', title: L('الأساسيات', 'Essentials'), amt: () => val.essentials, calc: essCalc, after: essSummary,
    why: () => resOn ? L(`الأساسيات بتغطي الدورة دي + أول ${XD} يوم من الجاية، وبتاخد الناقص بس.`, `Essentials cover this cycle + the first ${XD} days of the next, taking only what is missing.`)
      : L('الأساسيات بتغطي الدورة دي، وبتاخد الناقص بس.', 'Essentials cover this cycle, taking only what is missing.') });
  if (r.moved > 0.5) steps.push({ key: 'moved', icon: '🛟', title: L('زيادة الأساسيات ← الأمان', 'Extra essentials → Safety'), amt: () => r.moved,
    calc: () => [[L('معاك في الأساسيات', 'In Essentials'), n(r.held + val.essentials)], [L('أساسيات الدورة دي', "This cycle's essentials"), n(r.target)], [L('الزيادة ← الأمان', 'Extra → Safety'), n(r.moved), 1, `${d0(r.held + val.essentials)} − ${d0(r.target)} = ${d0(r.moved)}`, '']],
    why: () => L('مفيش دين، والأساسيات فيها أكتر من الدورة دي، فالزيادة بتروح للأمان لوحدها.', 'No debt, and Essentials hold more than this cycle needs, so the extra goes to Safety by itself.') });
  steps.push({ key: 'reward', edit: true, icon: '🎉', title: L('الفلوس الحرّة', 'Fun free money'), amt: () => val.reward,
    calc: () => debtOn ? [[L('اللي فاضل بعد الأساسيات', 'Left after Essentials'), n(restAfterEss()), 0, `${d0(r.net)} − ${d0(val.essentials)} = ${d0(restAfterEss())}`, ''], [L('2.5% من الدخل', '2.5% of income'), n(r.net * 0.025), 0, `${d0(r.net)} × 2.5% = ${d0(r.net * 0.025)}`, `<p>${L('وعليك دين الفلوس الحرّة بتنزل من نصيب الفيديو لـ2.5% بس، عشان ما تقفش خالص.', "While in debt, Fun free money drops from the video's share to only 2.5%, so it never stops completely.")}</p>`], [L('الفلوس الحرّة', 'Fun free money'), n(Math.min(restAfterEss(), r.net * 0.025)), 1, `min(${d0(restAfterEss())}, ${d0(r.net * 0.025)})`, ''], ...(Math.abs(val.reward - r.d.reward) > 0.005 ? [[L('✏️ إنت عدّلتها لـ', '✏️ You set it to'), n(val.reward), 1]] : [])]
      : [[L('اللي فاضل بعد الأساسيات', 'Left after Essentials'), n(r.rest ?? restAfterEss())], [L('الفلوس الحرّة', 'Fun free money'), n(val.reward), 1, Math.abs(vid.reward - r.d.reward) > 0.5 ? `${d0(r.rest ?? restAfterEss())} × ${fmt(r.d.reward / Math.max(1e-9, r.rest ?? restAfterEss()) * 100, 1)}%` : vid.mode === 'B' ? `${d0(r.rest ?? restAfterEss())} × 20%` : `${d0(r.net)} × 10%`, `<p>${Math.abs(vid.reward - r.d.reward) > 0.5 ? L('الأمان لسه ما كملش، فالفلوس الحرّة بتاخد نصيب صغير والباقي بيروح للأمان الأول.', 'Safety is not full yet, so Fun free money takes a small share and the rest goes to Safety first.') : vid.mode === 'B' ? L('أساسياتك أكبر من نص الدخل، فالباقي بيتقسم بنسب الفيديو 25 : 15 : 10، يعني الفلوس الحرّة 20% منه.', "Your essentials are more than half of income, so the rest splits by the video's 25 : 15 : 10, which gives Fun free money 20% of it.") : L('أساسياتك نص الدخل أو أقل، فالفلوس الحرّة 10% من الدخل زي الفيديو.', 'Your essentials are half of income or less, so Fun free money is 10% of income, as in the video.')}</p>`]],
    why: () => debtOn ? L('عليك دين، فالفلوس الحرّة 2.5% بس من الدخل، من اللي فاضل بعد الأساسيات.', "You have debt, so Fun free money gets only 2.5% of income, from what's left after Essentials.")
      : L('نصيب الفلوس الحرّة بنسب الفيديو.', "Fun free money's share by the video's ratios.") });
  steps.push({ key: 'stability', edit: true, icon: '🛟', title: L('الأمان', 'Safety'), amt: () => val.stability,
    calc: () => debtOn ? [[L('نصيبه بنسب الفيديو', "Its share by the video's ratios"), n(vid.stability)], [L('بيروح للدين', 'Goes to the debt'), n(vid.stability), 0, '', `<p>${L('الأساسيات ماسكة الدورة دي + الاحتياطي، فمفيش داعي نحوّش أمان والكارت بياكل 3% في الشهر.', 'Essentials already hold this cycle + the reserve, so there is no point saving into Safety while the card eats 3% a month.')}</p>`], [L('الأمان', 'Safety'), n(val.stability), 1]]
      : [[L('نصيبه بنسب الفيديو', "Its share by the video's ratios"), n(vid.stability), 0, vid.mode === 'B' ? `${d0(r.rest ?? restAfterEss())} × 30%` : `${d0(r.net)} × 15%`, ''], [L('معاك في الأمان', 'In Safety now'), n(r.stabBefore)], [L('هدف الأمان', 'Safety target'), r.capped ? L('وصل ✅', 'Reached ✅') : L('لسه', 'Not yet'), 0, '', `<p>${L('حسب إنت عايش فين: الإمارات 5 شهور × 8,000 درهم، مصر 12 شهر × 25,000 جنيه. لما يوصل، نصيب الأمان بيروح للاستثمار.', 'By where you live: UAE 5 months × 8,000 AED, Egypt 12 months × 25,000 EGP. Once reached, Safety’s share goes to investing.')}</p>`], [L('الأمان', 'Safety'), n(val.stability), 1]],
    why: () => debtOn ? L('عليك دين، فنصيب الأمان كله بيروح للدين.', "You have debt, so all of Safety's share goes to the debt.")
      : r.capped ? L('الأمان وصل 5 شهور، فنصيبه رايح للاستثمار.', 'Safety reached 5 months, so its share goes to investing.') : L('نصيب الأمان بنسب الفيديو.', "Safety's share by the video's ratios.") });
  // which debt this income pays (owner, 2026-11-28): the list is sorted by due date, the soonest picked first
  // tap debts to pay them in that order; a must-pay-in-full debt (Tabby) is only paid when the whole instalment fits (owner, 2026-11-28)
  const picks = deps.debtsPick || [];
  const isFull = x => (deps.isFull ? deps.isFull(x.id) : x.full);
  // owner, 2026-12-01: tap a debt with instalments (Tabby) → a popup lists them all; pick 1, 2 or all (in order).
  // cnt[id] = how many of its unpaid instalments this income pays (none set = the next one)
  // amt[id] = an exact amount typed for that debt, in its own currency (owner, 2026-12-16: "I have to be able to write the exact number")
  const cnt = {}, amt = {}; let ipop = null, shown = 0;
  const unpaid = x => (x.insts || []).filter(q => q.due > 0.005);
  const needOf = x => amt[x.id] != null ? Math.min(x.leftAED, amt[x.id] * (x.drate || 1)) : cnt[x.id] != null && x.insts ? Math.min(x.leftAED, unpaid(x).slice(0, cnt[x.id]).reduce((a, q) => a + q.due, 0) * (x.drate || 1)) : Math.min(x.needAED, x.leftAED);
  const alloc = () => {
    let avail = split().debt; const res = {};
    for (const id of sel) { const x = picks.find(q => q.id === id); if (!x) continue; const need = needOf(x);
      const y = Math.min(avail, need); res[id] = y; avail -= y; }
    return { res, rest: Math.max(0, avail) };
  };
  // ⭐ the suggestion (owner, 2026-11-28): overdue first, then debts with riba, then the soonest due date, then the smallest balance;
  // an instalment that must be paid in full is only suggested when the whole of it fits
  const today = new Date().toISOString().slice(0, 10), in31 = new Date(Date.now() + 31 * 864e5).toISOString().slice(0, 10);
  const rank = x => x.due && x.due < today ? 0 : x.riba ? 1 : x.due && x.due <= in31 ? 2 : x.due ? 3 : 4;
  const why = { 0: L('متأخر', 'Overdue'), 1: L('عليه ربا', 'Has riba'), 2: L('ميعاده قرّب (خلال شهر)', 'Due within a month'), 3: L('ميعاده الأقرب بعدهم والأصغر', 'Next date, and smaller'), 4: L('أصغر دين من غير ميعاد', 'Smallest with no date') };
  const rec = []; const recWhy = {}, noWhy = {};
  { let a = split().debt;
    for (const x of picks.slice().sort((p, q) => rank(p) - rank(q) || String(p.due || '9').localeCompare(String(q.due || '9')) || p.leftAED - q.leftAED)) {
      const need = needOf(x);
      if (a <= 0.005) { noWhy[x.id] = L('الفلوس خلصت قبله', 'The money ran out before it'); continue; }
      if (isFull(x) && a + 0.005 < need) { noWhy[x.id] = L(`القسط كله (${fmt(v(need), 2)}) مش هيكفّي، فالأحسن يتدفع كامل مرة تانية`, `The whole instalment (${fmt(v(need), 2)}) won't fit, better paid in full next time`); continue; }
      rec.push(x.id); recWhy[x.id] = why[rank(x)]; a -= Math.min(a, need);
    } }
  let sel = rec.length ? rec.slice() : picks[0] ? [picks[0].id] : [];
  const pickName = () => sel.map(id => (picks.find(x => x.id === id) || {}).name).filter(Boolean).join(' + ') || debtName;
  const pickHTML = () => {
    const { res, rest } = alloc(), m = x => `${fmt(v(x), 2)} ${sym}`;
    const same = rec.length === sel.length && rec.every((id, j) => sel[j] === id);
    return `<div class="sw-picks"><b>${L('دوس على الديون اللي عايز تدفعها (بالترتيب). مترتبين بالميعاد، الأقرب الأول', 'Tap the debts to pay (in order). Sorted by due date, soonest first')}</b>
      <p class="sw-recnote">⭐ ${L('المقترح: المتأخر الأول، بعده اللي عليه ربا، بعده الأقرب ميعادًا، بعده الأصغر. والقسط اللي لازم يتدفع كامل بيتقترح لو يكفّي كله.', 'Suggested: overdue first, then riba, then the soonest date, then the smallest. A must-pay-in-full instalment is suggested only when all of it fits.')}</p><div class="sw-selbtns"><button type="button" class="sw-recbtn${same ? ' on' : ''}" data-dprec>⭐ ${L('المقترح', 'Suggested')}</button><button type="button" class="sw-recbtn${sel.length ? '' : ' on'}" data-dnone>✖ ${L('إلغاء الكل', 'Unselect all')}</button></div>
      <div class="sw-pcards">${picks.map((x, n) => {
        const on = sel.includes(x.id), got = res[x.id] || 0, need = needOf(x), full = isFull(x);
        const blocked = false, failed = false, short = on && full && got + 0.005 < need;
        const state = on ? `<span class="sw-got">${got + 0.005 >= need ? L(`✅ هيتدفع ${m(got)} كامل`, `✅ Pays ${m(got)} in full`) : L(`🧩 هيتدفع ${m(got)} من ${m(need)}`, `🧩 Pays ${m(got)} of ${m(need)}`)}</span>` +
              (short ? `<span class="sw-why">⚠️ ${L(`القسط لازم يكمل ${m(need)} قبل ${x.dueTxt || 'ميعاده'}، فاضل ${m(need - got)}`, `The instalment must reach ${m(need)} by ${x.dueTxt || 'its date'}, ${m(need - got)} to go`)}</span>` : '')
          : `<span class="sw-need">${full ? L(`💯 القسط ${m(need)}`, `💯 Instalment ${m(need)}`) : L(`🧩 عليه ${m(need)}`, `🧩 Due ${m(need)}`)}</span>`;
        return `<button type="button" class="sw-pick dc ${x.cls || ''}${on ? ' on' : ''}${blocked || failed ? ' off' : ''}" data-dpick="${x.id}" ${blocked ? 'aria-disabled="true"' : ''} title="${L('دبل كليك تعدّل الدين', 'Double-click to edit the debt')}">${rec.includes(x.id) ? `<i class="sw-soon sw-rec">⭐ ${L('مقترح', 'Suggested')} · ${recWhy[x.id]}</i>` : n === 0 ? `<i class="sw-soon">${L('الأقرب', 'Soonest')}</i>` : ''}${!rec.includes(x.id) && noWhy[x.id] ? `<span class="sw-norec">💭 ${L('مش مقترح', 'Not suggested')}: ${noWhy[x.id]}</span>` : ''}${on ? `<i class="sw-ord">${sel.indexOf(x.id) + 1}</i>` : ''}<span class="sw-pt">${x.ico || ''}<span>${esc(x.name)}</span></span>${x.inst ? `<span class="sw-inst">🧾 ${x.inst}${x.part ? ` · ${x.part}` : ''}</span>` : ''}<span class="sw-leftl">${on && got > 0.005 ? L(`الباقي بعد الدفع · كان ${x.left}`, `Left after paying · was ${x.left}`) : L('الباقي على الدين', 'Left on the debt')}</span><b dir="ltr">${on && got > 0.005 ? `${fmt(Math.max(0, x.leftAED - got) / (x.drate || 1), 2)} ${x.dsym || ''}` : x.left}</b>${x.insts && unpaid(x).length > 1 ? `<span class="sw-tapi">👆 ${on && cnt[x.id] ? L(`${cnt[x.id]} قسط · دوس تغيّر`, `${cnt[x.id]} instalment(s) · tap to change`) : L('دوس تختار الأقساط', 'Tap to pick instalments')}</span>` : ''}<small>${x.when}</small>${state}${on && got > 0.005 ? (() => { const r = x.drate || 1, ds = x.dsym || '', after = Math.max(0, x.leftAED - got) / r, iLeft = Math.max(0, need - got) / r; const many = (cnt[x.id] || 1) > 1; void after; return x.n ? `<span class="sw-after">${iLeft > 0.005 ? `⚠️ ${many ? L('الأقساط اللي اخترتها فاضل منها', 'The picked instalments still need') : L(`قسط ${x.k} فاضل منه`, `Instalment ${x.k} still needs`)} <b dir="ltr">${fmt(iLeft, 2)} ${ds}</b>` : `✅ ${many ? L(`${cnt[x.id]} أقساط هيخلصوا`, `${cnt[x.id]} instalments will be done`) : L(`قسط ${x.k} هيخلص`, `Instalment ${x.k} will be done`)}`}</span>` : ''; })() : ''}</button>`;
      }).join('')}</div>
      ${ipop ? ipopHTML() : ''}
      ${rest > 0.5 ? `<p class="sw-rest">💡 ${L(`فاضل ${m(rest)}: دوس على دين تاني يروحله، أو هيروح للي عليه الدور بالترتيب`, `${m(rest)} left: tap another debt to send it there, or it goes to the next one in order`)}</p>` : ''}</div>`;
  };
  const ipopHTML = () => {
    const x = picks.find(q => q.id === ipop); if (!x) return '';
    const up = unpaid(x), c = cnt[x.id] ?? (sel.includes(x.id) ? 1 : 0), ds = x.dsym || '', r = x.drate || 1;
    const ex = amt[x.id], sum = ex != null ? ex : up.slice(0, c).reduce((a, q) => a + q.due, 0), have = (alloc().res[x.id] || 0) / r;
    return `<div class="sw-ipop" role="dialog" aria-label="${L('الأقساط', 'Instalments')}"><div class="sw-ipop-c">
      <div class="sw-ipop-h"><b>${x.ico || ''} ${esc(x.name)}</b><button type="button" class="wiz-x" data-iclose aria-label="${L('اقفل', 'Close')}">✕</button></div>
      <p class="sw-recnote">${L('اختار تدفع كام قسط من الدخل ده. الأقساط بتتدفع بالترتيب، فلو اخترت التالت التاني بيتختار معاه.', 'Choose how many instalments this income pays. They are paid in order, so picking the 3rd also picks the 2nd.')}</p>
      <div class="sw-ilist">${(x.insts || []).map(q => { const j = up.indexOf(q), done = q.due <= 0.005, onI = ex == null && j >= 0 && j < c;
        return `<button type="button" class="sw-irow${done ? ' done' : ''}${onI ? ' on' : ''}" ${done ? 'disabled' : `data-dinst="${j}"`}><span>${done ? '✅' : onI ? '☑️' : '⬜'} ${L(`قسط ${q.k} من ${x.n}`, `Instalment ${q.k} of ${x.n}`)}<small>${q.dateTxt}</small></span><b dir="ltr">${done ? L('اتدفع', 'paid') : `${fmt(q.due, 2)} ${ds}`}</b></button>`; }).join('')}</div>
      <div class="sw-selbtns"><button type="button" class="sw-recbtn" data-iall>${L('كلهم', 'All of them')}</button><button type="button" class="sw-recbtn" data-inone>${L('ولا قسط', 'None')}</button></div>
      <div class="sw-iamt" style="display:flex;gap:8px;align-items:center;margin:10px 0"><label style="flex:1"><small>✏️ ${L('أو اكتب مبلغ بالظبط', 'Or type an exact amount')} (${ds})</small><input type="number" inputmode="decimal" min="0" step="any" data-iamtin value="${ex != null ? ex : ''}" placeholder="${fmt(sum, 2)}" dir="ltr" style="width:100%"></label><button type="button" class="sw-recbtn${ex != null ? ' on' : ''}" data-iamt>👍 ${L('استخدمه', 'Use it')}</button></div>
      <p class="sw-isum">${L('اخترت', 'Picked')} <b dir="ltr">${fmt(sum, 2)} ${ds}</b>${c && have + 0.005 < sum ? ` · ⚠️ ${L(`الفلوس تكفّي ${fmt(have, 2)} بس`, `the money covers only ${fmt(have, 2)}`)}` : ''} · ${L('الباقي على الدين بعدها', 'debt left after')} <b dir="ltr">${fmt(Math.max(0, x.leftAED / r - Math.min(sum, have)), 2)} ${ds}</b></p>
      <button type="button" class="btn primary" data-iclose style="width:100%">👍 ${L('تمام', 'Done')}</button></div></div>`;
  };
  // the final sheet: one row per debt this income pays, in the order picked, with its own currency (owner, 2026-12-16:
  // "I chose 1,200 EGP for Myrna then the rest to Dad, but the sheet showed all of it for Dad")
  const debtRows = () => {
    const tot = split().debt; if (tot < 0.005) return [['debt', '💳', esc(debtName), 0]];
    const { res, rest } = alloc(), out = [];
    for (const id of sel) { const x = picks.find(q => q.id === id), y = res[id] || 0; if (!x || y < 0.005) continue;
      const nat = (x.drate || 1) !== 1 ? ` <small dir="ltr">(${fmt(y / x.drate, 2)} ${x.dsym || ''})</small>` : '';
      out.push(['debtPick', '💳', `${sel.indexOf(id) + 1}. ${esc(x.name)}${nat}`, y]); }
    if (rest > 0.005 || !out.length) out.push(['debt', '💳', out.length ? L('الباقي للديون بالترتيب', 'The rest, to the debts in order') : esc(debtName), out.length ? rest : tot]);
    return out;
  };
  // the final sheet: what this income puts into each cycle (owner, 2026-12-16: "I have to see essentials this cycle, next cycle 1,
  // cycle 2… and if it is not a whole cycle, the days"). The money fills this cycle first (after what was already in), then the next ones in order.
  const essRows = () => {
    const parts = resOn ? (r.nextParts || []) : [], dm = iso => { const [, m, d] = iso.split('-').map(Number); return `${d}/${m}`; };
    if (!parts.length || val.essentials < 0.005) return [];
    const segs = [{ nm: L('الدورة دي', 'This cycle'), amt: r.E || 0 }, ...parts.map((x, j) => ({ nm: `${x.full ? L(`الدورة الجاية ${j + 1}`, `Next cycle ${j + 1}`) : L(`${x.days} يوم من الدورة الجاية ${j + 1}`, `${x.days} days of next cycle ${j + 1}`)} <small dir="ltr">(${dm(x.start)} → ${dm(x.end)})</small>`, amt: x.amt }))];
    let a = r.held || 0, b = a + val.essentials, at = 0; const out = [];
    for (const g of segs) { const y = Math.max(0, Math.min(b, at + g.amt) - Math.max(a, at)); at += g.amt; out.push(['essSub', '↳', g.nm, y]); }
    if (b > at + 0.5) out.push(['essSub', '↳', L('زيادة', 'Extra'), b - Math.max(a, at)]);
    return out;
  };
  const setCnt = (id, c) => { delete amt[id]; cnt[id] = c; if (c > 0 && !sel.includes(id)) sel = [...sel, id]; if (c === 0) { sel = sel.filter(q => q !== id); delete cnt[id]; } };
  steps.push({ key: 'debt', icon: '💳', get title() { return esc(pickName()); }, amt: () => split().debt, skip: () => split().debt < 0.005 && !debtOn,
    calc: () => [[L('الباقي للدين', 'Left for the debt'), n(sink()), 0, `${d0(r.net)} − ${d0(val.essentials)} − ${d0(val.reward)} − ${d0(val.stability)}${val.goal > 0.005 ? ` − ${d0(val.goal)}` : ''} = ${d0(sink())}`, ''], [L('الدين قبل الدخل ده', 'Debt before this income'), `${n(r.debtBefore)}`, 0, '', debtsL.length ? `<p>${L('بيتسدّ بالترتيب، الأول في القايمة الأول:', 'Paid in order, first in the list first:')}</p>${tbl(debtsL.map((x, j) => [`${j + 1}. ${esc(x.name)}`, `${n(x.left)}`]))}` : ''], [L('للدين', 'To the debt'), n(split().debt), 1], [L('الدين بعده', 'Debt after'), `${n(Math.max(0, r.debtBefore - split().debt))}`, 1, `${d0(r.debtBefore)} − ${d0(split().debt)}`, '']],
    why: () => L('كل اللي فاضل بيسدّ الدين.', 'Everything left pays off the debt.') });
  steps.push({ key: 'invest', icon: '📈', title: L('الاستثمار', 'Investing'), amt: () => split().invest, skip: () => split().invest < 0.005 && debtOn,
    calc: () => [[L('الباقي', 'Left'), n(sink())], [L('− الدين', '− Debt'), n(split().debt)], [L('للاستثمار', 'To investing'), n(split().invest), 1]],
    why: () => debtOn ? L('الدين خلص بالدخل ده، فالزيادة بتروح للاستثمار 🎉', 'This income finishes the debt, so the extra goes to investing 🎉') : L('نصيب النمو بيروح للاستثمار.', "Growth's share goes to investing.") });
  steps.push({ key: 'review', icon: '🧾', title: L('الشيت النهائي', 'Final sheet'), amt: () => r.aed });

  return new Promise(resolve => {
    let i = deps.review ? 99 : 0, editing = false, flash = ''; // review: open on the final sheet, going back still shows every step
    // ⚡ سريع (الأرقام بس) أو 🔍 بالتفصيل (المعادلات + دوس على أي سطر يفتح التفاصيل). بيتفتكر.
    let det = false; try { det = localStorage.getItem('floosy.swmode') === 'det'; } catch {}
    const calcHTML = rows => `<ul class="sw-calc ${det ? 'det' : ''}">${rows.map(([a, b, st, f, more], j) => {
      const has = det && more;
      return `<li class="${st ? 'st' : ''} ${has ? 'has' : ''}"><${has ? `button type="button" data-more="${j}"` : 'div'} class="sw-line"><span class="sw-l">${a}${det && f ? `<small class="sw-f" dir="ltr">${f}</small>` : ''}</span><b dir="ltr">${b}</b>${has ? '<i class="sw-chev">‹</i>' : ''}</${has ? 'button' : 'div'}>${has ? `<div class="sw-more"><div>${more}</div></div>` : ''}</li>`;
    }).join('')}</ul>`;
    // الشيت النهائي: كل بند، مبلغه، نسبته من الدخل، وليه
    const sheet = () => {
      const why = { sadaqa: r.sadPaused ? L('واقفة (عليك دين)', 'Paused (debt)') : L('من الأول', 'Off the top'), essentials: resOn ? L(`الدورة دي + ${XD} يوم`, `This cycle + ${XD} days`) : L('الدورة دي', 'This cycle'), moved: L('زيادة الأساسيات', 'Extra essentials'),
        reward: debtOn ? '2.5%' : L('نسب الفيديو', "Video's ratios"), stability: debtOn ? L('صفر وقت الدين', 'Zero while in debt') : L('نسب الفيديو', "Video's ratios"), debt: L('كل الباقي', 'Everything left'), invest: L('اللي بعد الدين', 'After the debt') };
      const list = [['sadaqa', '🤲', L('الصدقة', 'Sadaqa'), r.sadaqa], ['essentials', '🍞', L('الأساسيات', 'Essentials'), val.essentials], ...essRows(), ...(r.moved > 0.5 ? [['moved', '🛟', L('زيادة ← الأمان', 'Extra → Safety'), r.moved]] : []), ['reward', '🎉', L('الفلوس الحرّة', 'Fun free money'), val.reward], ['stability', '🛟', L('الأمان', 'Safety'), val.stability], ...(val.goal > 0.005 ? [['goal', '🏠', L('الهدف 🏠🚗', 'Goal 🏠🚗'), val.goal]] : []), ...debtRows(), ['invest', '📈', L('الاستثمار', 'Investing'), split().invest]];
      const ed = ov();
      why.debtPick = L('إنت اخترته', 'You picked it'); why.essSub = ''; why.goal = L('نصيب البيت والعربية', 'The house + car share');
      return `<div class="sw-sheet"><div class="sw-sh-top"><b>🧾 ${esc(deps.tx.note || L('دخل', 'Income'))}</b><small>${deps.tx.date}</small><b dir="ltr" class="big">${n(r.aed)}</b></div>
        <table class="sw-t sheet"><tr class="hd"><td>${L('البند', 'Bucket')}</td><td>${L('المبلغ', 'Amount')}</td><td>%</td>${det ? `<td>${L('ليه', 'Why')}</td>` : ''}</tr>
        ${list.map(([kk, ic, nm, x]) => `<tr class="${x > 0.005 ? '' : 'zero'}${kk === 'essSub' ? ' sub' : ''}"><td>${ic} ${nm}${ed[kk] != null ? ' ✏️' : ''}</td><td dir="ltr">${d0(x)}</td><td dir="ltr">${fmt(r.aed ? x / r.aed * 100 : 0, 1)}%</td>${det ? `<td class="mu">${why[kk]}</td>` : ''}</tr>`).join('')}
        <tr class="ft"><td>${L('المجموع', 'Total')}</td><td dir="ltr">${d0(list.reduce((a, x) => a + (x[0] === 'essSub' ? 0 : x[3]), 0))}</td><td dir="ltr">100%</td>${det ? '<td></td>' : ''}</tr></table>
        ${det ? `<p class="mu">${L(`الدين بعد الدخل ده: ${n(Math.max(0, r.debtBefore - split().debt))}`, `Debt after this income: ${n(Math.max(0, r.debtBefore - split().debt))}`)}</p>` : ''}</div>`;
    };
    const live = () => steps.filter(s => !s.skip?.());
    const o = document.createElement('div');
    o.className = 'wiz sw'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
    document.body.appendChild(o); sfx?.open?.();
    const close = res => { o.classList.add('out'); setTimeout(() => o.remove(), 220); document.removeEventListener('keydown', onKey); resolve(res); };
    const onKey = e => { if (e.key === 'Escape') close(null); else if (e.key === 'Enter' && e.target.matches?.('[data-iamtin]')) { e.preventDefault(); o.querySelector('[data-iamt]')?.click(); } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); saveEdit(); } };
    document.addEventListener('keydown', onKey);
    const countUp = (el, to, from = 0) => {
      const t0 = performance.now(), dur = 650, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const tick = t => { const p = reduce ? 1 : Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(from + (to - from) * e, 2); if (p < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    };
    const rows = () => [['🤲', L('الصدقة', 'Sadaqa'), r.sadaqa], ['🍞', L('الأساسيات', 'Essentials'), val.essentials + 0], ...(r.moved > 0.5 ? [['🛟', L('زيادة ← الأمان', 'Extra → Safety'), r.moved]] : []), ['🎉', L('الفلوس الحرّة', 'Fun free money'), val.reward], ['🛟', L('الأمان', 'Safety'), val.stability], ['🏠', L('الهدف 🏠🚗', 'Goal 🏠🚗'), val.goal], ['💳', esc(debtName), split().debt], ['📈', L('الاستثمار', 'Investing'), split().invest]].filter(x => x[2] > 0.005);
    const draw = (dir = 1) => {
      const L_ = live(); i = Math.min(i, L_.length - 1);
      const s = L_[i], last = i === L_.length - 1, a = s.amt();
      o.innerHTML = `<div class="wiz-card glass">
        <div class="wiz-top"><b>💰 ${L('توزيع الدخل', 'Splitting your income')}</b><span class="sw-mode" role="group"><button type="button" data-mode="q" class="${det ? '' : 'on'}">⚡ ${L('سريع', 'Quick')}</button><button type="button" data-mode="det" class="${det ? 'on' : ''}">🔍 ${L('بالتفصيل', 'Detailed')}</button></span><button type="button" class="wiz-x" data-close aria-label="${L('اقفل', 'Close')}">✕</button></div>
        <div class="wiz-prog"><i style="width:${((i + 1) / L_.length * 100).toFixed(1)}%"></i></div>
        <small class="wiz-n">${L(`خطوة ${i + 1} من ${L_.length}`, `Step ${i + 1} of ${L_.length}`)}</small>
        <div class="wiz-step ${dir > 0 ? 'fwd' : 'back'}">
          ${s.key === 'review' ? `<h3>🧾 ${L('الشيت النهائي', 'Final sheet')}</h3>${sheet()}
            <p class="wiz-help">${Object.keys(ov()).length ? L('✏️ فيه أرقام إنت عدّلتها، وهتتسجّل زي ما هي.', '✏️ Some amounts were edited by you and will be saved as they are.') : L('كله ماشي بالقواعد.', 'Everything follows the rules.')}</p>`
          : `<div class="sw-hero"><span class="sw-ic">${s.icon}</span><h3>${s.title}</h3>
            ${s.key === 'debt' && picks.length ? `<div class="sw-amt"><b dir="ltr"><span data-cnt>0</span> ${sym}</b></div><small class="sw-amtl">${sel.length ? L(`فاضل من ${fmt(v(a), 2)} بعد اللي اخترته`, `left of ${fmt(v(a), 2)} after what you picked`) : L('للدين · اختار هتدفع إيه', 'for debts · pick what to pay')}</small>` : `<div class="sw-amt"><b dir="ltr"><span data-cnt>0</span> ${sym}</b></div>`}</div>
            <p class="wiz-help">${s.why()}</p>
            ${s.key === 'debt' && picks.length ? pickHTML() : ''}
            ${s.calc ? calcHTML(s.calc()) : ''}${s.after ? s.after() : ''}${det && s.calc?.().some(x => x[4]) ? `<small class="sw-tip">👆 ${L('دوس على أي سطر فيه ‹ عشان تشوف التفاصيل', 'Tap any row with ‹ to see the details')}</small>` : ''}
            ${editing && s.edit ? `<label class="te-f"><small>${L('المبلغ الجديد', 'New amount')} (${sym})</small><input data-sw type="text" inputmode="decimal" dir="ltr" value="${(+v(a).toFixed(2))}"></label>` : ''}`}
          <p class="sw-joke">🎭 ${joke()}</p>
        </div>
        <div class="wiz-fb" aria-live="polite" ${flash ? '' : 'hidden'}>${flash}</div>
        <div class="wiz-nav">${i ? `<button type="button" class="btn ghost" data-back>${L('→ رجوع', '← Back')}</button>` : '<span></span>'}
          <span class="sw-btns">${s.edit && !editing ? `<button type="button" class="btn ghost" data-edit>✏️ ${L('عدّل', 'Edit')}</button>` : ''}
          ${editing ? `<button type="button" class="btn ghost" data-cancel-ed>${L('إلغاء', 'Cancel')}</button><button type="button" class="btn primary" data-ok>💾 ${L('ظبّط', 'Apply')}</button>` : `<button type="button" class="btn primary" data-next>${last ? L('✅ أيوه، سجّل', '✅ Yes, save it') : L('👍 تمام', '👍 OK')}</button>`}</span></div></div>`;
      flash = '';
      const cntEl = o.querySelector('[data-cnt]'); if (cntEl) { const to = s.key === 'debt' && picks.length && sel.length ? v(alloc().rest) : v(a); countUp(cntEl, to, dir === 0 && s.key === 'debt' ? shown : 0); shown = to; }
      if (s.key !== 'intro' && s.key !== 'review' && a > 0.005) sfx?.coin?.();
      o.querySelector('input')?.focus();
      o.querySelector('.sw-pick.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    };
    const ov = () => Object.fromEntries(Object.entries(val).filter(([kk, x]) => Math.abs(x - r.d[kk]) > 0.005));
    const saveEdit = () => {
      const s = live()[i], inp = o.querySelector('[data-sw]'); if (!inp) return;
      const n = parseNum(inp.value), old = val[s.key];
      const room = r.net - (val.essentials + val.reward + val.stability + val.goal - old);
      if (!(n >= 0)) { flash = L('⚠️ اكتب رقم صح.', '⚠️ Enter a valid number.'); sfx?.err?.(); return draw(0); }
      if (n / k > room + 0.005) { flash = L(`⚠️ أقصى حاجة ${fmt(v(room), 2)} ${sym}، لأن ده كل اللي فاضل من الدخل.`, `⚠️ The most is ${fmt(v(room), 2)} ${sym}, because that's all that's left of the income.`); sfx?.err?.(); return draw(0); }
      val[s.key] = n / k; editing = false;
      const diff = val[s.key] - old, to = split().debt > 0.005 || debtOn ? esc(debtName) : L('الاستثمار', 'investing');
      flash = Math.abs(diff) < 0.005 ? L('👌 ما اتغيّرش حاجة.', '👌 Nothing changed.')
        : diff > 0 ? L(`✏️ زوّدت ${fmt(v(diff), 2)} ${sym}، اتاخدوا من ${to}.`, `✏️ You added ${fmt(v(diff), 2)} ${sym}, taken from ${to}.`)
          : L(`✏️ شلت ${fmt(v(-diff), 2)} ${sym}، راحوا لـ${to}.`, `✏️ You removed ${fmt(v(-diff), 2)} ${sym}, sent to ${to}.`);
      sfx?.edit?.(); draw(0);
    };
    o.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) { if (e.target === o) close(null); return; }
      const d = b.dataset;
      if ('close' in d) return close(null);
      if ('dprec' in d) { sel = rec.slice(); for (const q in cnt) delete cnt[q]; for (const q in amt) delete amt[q]; sfx?.select?.(); return draw(0); }
      if ('dnone' in d) { sel = []; for (const q in cnt) delete cnt[q]; for (const q in amt) delete amt[q]; sfx?.select?.(); return draw(0); }
      if ('iclose' in d) { ipop = null; sfx?.select?.(); return draw(0); }
      if (d.dinst != null && ipop) { const j = +d.dinst, c = cnt[ipop] ?? (sel.includes(ipop) ? 1 : 0); setCnt(ipop, j < c ? j : j + 1); sfx?.select?.(); return draw(0); }
      if ('iall' in d && ipop) { setCnt(ipop, unpaid(picks.find(q => q.id === ipop)).length); sfx?.select?.(); return draw(0); }
      if ('iamt' in d && ipop) { const inp = o.querySelector('[data-iamtin]'), val = parseNum ? parseNum(inp?.value) : +inp?.value;
        if (!(val > 0)) { sfx?.err?.(); inp?.focus(); return; }
        delete cnt[ipop]; amt[ipop] = +val; if (!sel.includes(ipop)) sel = [...sel, ipop]; sfx?.select?.(); return draw(0); }
      if ('inone' in d && ipop) { setCnt(ipop, 0); sfx?.select?.(); return draw(0); }
      if (d.dpick) { if (b.getAttribute('aria-disabled') === 'true') { sfx?.err?.(); return; } const px = picks.find(q => q.id === d.dpick); if (px?.insts && unpaid(px).length > 1) { ipop = px.id; sfx?.open?.(); return draw(0); } sel = sel.includes(d.dpick) ? sel.filter(x => x !== d.dpick) : [...sel, d.dpick]; sfx?.select?.(); return draw(0); }
      if (d.mode) { det = d.mode === 'det'; try { localStorage.setItem('floosy.swmode', det ? 'det' : 'q'); } catch {} sfx?.select?.(); return draw(0); }
      if (d.more != null) { const li = b.closest('li'); li.classList.toggle('open'); (li.classList.contains('open') ? sfx?.step : sfx?.back)?.(); return; }
      if ('back' in d) { editing = false; i--; return draw(-1); }
      if ('edit' in d) { editing = true; return draw(0); }
      if ('ok' in d) return saveEdit();
      if ('cancelEd' in d) { editing = false; return draw(0); }
      if ('next' in d) {
        if (i === live().length - 1) { const { res } = alloc(); return close({ ov: ov(), debtPlan: sel.filter(id => res[id] > 0.005).map(id => ({ id, amt: +res[id].toFixed(2) })) }); }
        flash = pick2(L(['👍 تمام!', '✅ ماشي', '🙌 حلو', '👌 كده تمام'], ['👍 OK!', '✅ Done', '🙌 Nice', '👌 Good']));
        sfx?.step?.(); i++; return draw(1);
      }
    });
    o.addEventListener('dblclick', e => { const c = e.target.closest('[data-dpick]'); if (!c || !deps.editDebt) return; e.preventDefault(); Promise.resolve(deps.editDebt(c.dataset.dpick)).then(() => draw(0)); });
    const pick2 = a => a[Math.floor(Math.random() * a.length)];
    draw(1);
  });
}
