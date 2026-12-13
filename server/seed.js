/*
 * Demo / test data (all made up). Dates are relative to today so the Today screen always has work on it.
 * Runs automatically on first start when the database is empty; `npm run seed -- --reset` rebuilds it.
 * SEED_LOCALE=fa (or `--fa`) writes the people, cities and notes in Persian for testing with staff.
 */
const bcrypt = require('bcryptjs');
const { User, Client, Policy, FollowUp, Call, ReminderRule } = require('./models');
const { today, Jalali } = require('./util');
const config = require('./config');
const reminders = require('./services/reminders');
const calls = require('./services/calls');

// Password given to the demo accounts when they are first created. Set DEMO_PASSWORD on a shared test server.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'demo1234';

/* Wording per locale. The same people in both, so the usability tasks work in either language. */
const LOCALES = {
  en: {
    users: {
      admin: ['Admin', 'System administrator'],
      'n.rahimi': ['Neda Rahimi', 'Branch manager'],
      's.mousavi': ['Sara Mousavi', 'Sales specialist'],
      'a.tehrani': ['Ali Tehrani', 'Sales specialist'],
    },
    people: {
      maryam: ['Maryam', 'Ahmadi'], kamran: ['Kamran', 'Nouri'], aliR: ['Ali', 'Rezaei'], zahra: ['Zahra', 'Karimi'],
      narges: ['Narges', 'Hosseini'], hossein: ['Hossein', 'Mohammadi'], reza: ['Reza', 'Jafari'], amir: ['Amir', 'Sadeghi'],
      leila: ['Leila', 'Sharifi'], parisa: ['Parisa', 'Ebrahimi'],
    },
    city: { tehran: 'Tehran', karaj: 'Karaj', shiraz: 'Shiraz', isfahan: 'Isfahan', tabriz: 'Tabriz' },
    desc: { peugeot: 'Peugeot 207', pride: 'Pride 131', tiba: 'Tiba 2', dena: 'Dena Plus', flat: 'Apartment, Saadat Abad' },
    notes: {
      due: ['Reminded about the installment; will pay on time.', 'Said she will pay through the app.', 'Will pay at the branch this week.'],
      renewal: ['Comparing prices; call again closer to expiry.', 'Wants a quote with the no-claims discount.'],
      milestone: ['Wished a happy birthday; very pleased.', 'Explained the yearly increase in premium and cover.'],
      increase: 'Explained the 15% yearly increase in premium and cover.',
      phoneOff: 'Called twice; the phone was off.',
    },
  },
  fa: {
    users: {
      admin: ['مدیر سامانه', 'مدیر سامانه'],
      'n.rahimi': ['ندا رحیمی', 'مدیر شعبه'],
      's.mousavi': ['سارا موسوی', 'کارشناس فروش'],
      'a.tehrani': ['علی تهرانی', 'کارشناس فروش'],
    },
    people: {
      maryam: ['مریم', 'احمدی'], kamran: ['کامران', 'نوری'], aliR: ['علی', 'رضایی'], zahra: ['زهرا', 'کریمی'],
      narges: ['نرگس', 'حسینی'], hossein: ['حسین', 'محمدی'], reza: ['رضا', 'جعفری'], amir: ['امیر', 'صادقی'],
      leila: ['لیلا', 'شریفی'], parisa: ['پریسا', 'ابراهیمی'],
    },
    city: { tehran: 'تهران', karaj: 'کرج', shiraz: 'شیراز', isfahan: 'اصفهان', tabriz: 'تبریز' },
    desc: { peugeot: 'پژو 207', pride: 'پراید 131', tiba: 'تیبا 2', dena: 'دنا پلاس', flat: 'آپارتمان، سعادت‌آباد' },
    notes: {
      due: ['درباره قسط یادآوری شد؛ به‌موقع پرداخت می‌کند.', 'گفت از طریق اپلیکیشن پرداخت می‌کند.', 'این هفته در شعبه پرداخت می‌کند.'],
      renewal: ['در حال مقایسه قیمت است؛ نزدیک انقضا دوباره تماس بگیرید.', 'استعلام قیمت با تخفیف عدم خسارت می‌خواهد.'],
      milestone: ['تولدش تبریک گفته شد؛ خیلی خوشحال شد.', 'افزایش سالانه حق بیمه و پوشش توضیح داده شد.'],
      increase: 'افزایش 15 درصدی سالانه حق بیمه و پوشش توضیح داده شد.',
      phoneOff: 'دو بار تماس گرفته شد؛ گوشی خاموش بود.',
    },
  },
};
const DEMO_ROLES = { admin: 'admin', 'n.rahimi': 'manager', 's.mousavi': 'staff', 'a.tehrani': 'staff' };

/** Build a valid Iranian national ID from 9 digits. */
function nationalId(nine) {
  const d = nine.split('').map(Number);
  const s = d.reduce((acc, x, i) => acc + x * (10 - i), 0) % 11;
  return nine + (s < 2 ? s : 11 - s);
}

/** Run fn as if today were `iso` (seed history: past calls, completed follow-ups). */
async function onDay(iso, fn) {
  const prev = process.env.TODAY_OVERRIDE;
  process.env.TODAY_OVERRIDE = iso;
  try { return await fn(); } finally {
    if (prev === undefined) delete process.env.TODAY_OVERRIDE; else process.env.TODAY_OVERRIDE = prev;
  }
}

/**
 * The four demo accounts. Existing ones keep their password; names follow the locale and they are
 * re-activated with their original role (a test-data reset puts them back as they were).
 */
async function ensureDemoUsers(locale) {
  const L = LOCALES[locale];
  let hash = null;
  const out = {};
  for (const [username, role] of Object.entries(DEMO_ROLES)) {
    const [name, title] = L.users[username];
    // eslint-disable-next-line no-await-in-loop
    let u = await User.findOne({ username });
    if (u) {
      Object.assign(u, { name, title, role, active: true });
    } else {
      // eslint-disable-next-line no-await-in-loop
      hash = hash || await bcrypt.hash(DEMO_PASSWORD, 10);
      u = new User({ username, name, title, role, passwordHash: hash, lang: locale === 'fa' || username === 'a.tehrani' ? 'fa' : 'en' });
    }
    // eslint-disable-next-line no-await-in-loop
    await u.save();
    out[username] = u;
  }
  return { admin: out.admin, manager: out['n.rahimi'], sara: out['s.mousavi'], ali: out['a.tehrani'] };
}

async function seed(locale = config.seedLocale) {
  const L = LOCALES[locale] || LOCALES.en;
  const T = today();
  const d = (n) => Jalali.addDays(T, n);
  const {
    admin, manager, sara, ali,
  } = await ensureDemoUsers(locale in LOCALES ? locale : 'en');
  const P = (k) => ({ firstName: L.people[k][0], lastName: L.people[k][1] });

  const mkClient = (c, staff = sara) => Client.create({ ...c, assignedTo: staff._id, createdBy: manager._id });

  /** Life & Ati policy whose monthly installment falls on `anchorDue`, `monthsBefore` installments after the start. */
  async function life(client, { anchorDue, monthsBefore = 18, years = 20, amount, increase = 15, number, unpaid = [], start, end }) {
    const startDate = start || Jalali.addMonths(anchorDue, -monthsBefore);
    const p = new Policy({
      client: client._id, assignedTo: client.assignedTo, policyType: 'life_ati', product: 'life_ati',
      policyNumber: number, startDate, endDate: end || Jalali.addYears(startDate, years),
      installmentAmount: amount, installmentFrequency: 'monthly', yearlyIncrease: increase, createdBy: manager._id,
    });
    p.installments = reminders.buildInstallments(p);
    for (const due of unpaid) {
      const inst = p.installments.find((i) => i.dueDate === due);
      if (inst) { inst.paid = false; inst.paidAt = undefined; }
    }
    return p.save();
  }

  async function yearly(client, { product, number, expiry, premium, ncd = 0, description = '', payment = 'cash' }) {
    return Policy.create({
      client: client._id, assignedTo: client.assignedTo, policyType: 'yearly', product, policyNumber: number,
      startDate: Jalali.addYears(expiry, -1), endDate: expiry, premium, noClaimsDiscount: ncd,
      description, paymentMethod: payment, createdBy: manager._id,
    });
  }

  // 1. Maryam Ahmadi – missed this month's installment; car third-party mid-term.
  const maryam = await mkClient({ ...P('maryam'), mobile: '09123456789', nationalId: nationalId('001234567'), birthDate: Jalali.toISO(1368, 5, 12), city: L.city.tehran, createdAt: new Date(Date.UTC(2023, 4, 2)) });
  const maryamLife = await life(maryam, { anchorDue: d(-5), monthsBefore: 28, amount: 3500000, number: '1403/278541', unpaid: [d(-5)] });
  await yearly(maryam, { product: 'car_third_party', number: '1404/912033', expiry: d(95), premium: 48000000, ncd: 30, description: L.desc.peugeot });

  // 2. Kamran Nouri – installment 12 days overdue; first reminder call went unanswered.
  const kamran = await mkClient({ ...P('kamran'), mobile: '09352214806', nationalId: nationalId('007654321'), birthDate: Jalali.toISO(1362, 11, 3), city: L.city.karaj });
  const kamranLife = await life(kamran, { anchorDue: d(-12), monthsBefore: 9, amount: 2800000, number: '1404/104552', unpaid: [d(-12)] });

  // 3. Ali Rezaei – third-party expires in 30 days.
  const aliR = await mkClient({ ...P('aliR'), mobile: '09198765432', nationalId: nationalId('008456123'), birthDate: Jalali.toISO(1370, 2, 21), city: L.city.tehran });
  await yearly(aliR, { product: 'car_third_party', number: '1404/558210', expiry: d(30), premium: 52000000, ncd: 20, description: L.desc.pride });

  // 4. Zahra Karimi – next installment in 7 days.
  const zahra = await mkClient({ ...P('zahra'), mobile: '09125550123', nationalId: nationalId('004512378'), birthDate: Jalali.toISO(1375, 9, 9), city: L.city.tehran });
  await life(zahra, { anchorDue: d(7), monthsBefore: 14, amount: 1800000, increase: 10, number: '1403/330187' });

  // 5. Narges Hosseini – car body expires in 7 days.
  const narges = await mkClient({ ...P('narges'), mobile: '09024489910', nationalId: nationalId('003398765'), birthDate: Jalali.toISO(1366, 4, 30), city: L.city.shiraz });
  await yearly(narges, { product: 'car_body', number: '1404/221904', expiry: d(7), premium: 96000000, description: L.desc.tiba, payment: 'installments' });

  // 6. Hossein Mohammadi – savings period ends in 6 months (retirement paperwork).
  const hossein = await mkClient({ ...P('hossein'), mobile: '09137002245', nationalId: nationalId('005123987'), birthDate: Jalali.toISO(1345, 1, 18), city: L.city.isfahan });
  const hEnd = d(180);
  await life(hossein, { anchorDue: d(20), start: Jalali.addYears(hEnd, -15), end: hEnd, amount: 2500000, increase: 5, number: '1390/045120' });

  // 7. Reza Jafari – Life & Ati anniversary next week (yearly review) and a car body policy.
  const reza = await mkClient({ ...P('reza'), mobile: '09128813360', nationalId: nationalId('006987412'), birthDate: Jalali.toISO(1360, 7, 1), city: L.city.tehran });
  await life(reza, { anchorDue: d(7), monthsBefore: 36, amount: 4200000, number: '1402/611480' });
  await yearly(reza, { product: 'car_body', number: '1404/730055', expiry: d(160), premium: 120000000, description: L.desc.dena });

  // 8. Amir Sadeghi – new client, third-party just started.
  const amir = await mkClient({ ...P('amir'), mobile: '09126664422', nationalId: nationalId('007891234'), birthDate: Jalali.toISO(1372, 7, 14), city: L.city.tehran });
  await yearly(amir, { product: 'car_third_party', number: '1405/447210', expiry: Jalali.addYears(d(-2), 1), premium: 48000000 });

  // 9–10. Ali Tehrani's clients (another staff member; Sara does not see them).
  const leila = await mkClient({ ...P('leila'), mobile: '09394120773', nationalId: nationalId('002233445'), birthDate: Jalali.toISO(1364, 3, 2), city: L.city.tabriz }, ali);
  await life(leila, { anchorDue: d(10), monthsBefore: 6, amount: 3000000, number: '1405/020931' });
  const bT = Jalali.fromISO(T);
  const parisa = await mkClient({ ...P('parisa'), mobile: '09121230987', nationalId: nationalId('001987654'), birthDate: Jalali.toISO(1369, bT.jm, Math.min(bT.jd, 29)), city: L.city.tehran }, ali);
  await yearly(parisa, { product: 'fire', number: '1404/880412', expiry: d(-3), premium: 15000000, description: L.desc.flat });

  // Replay the last few weeks day by day: reminders are generated and staff "make" the calls that
  // were due, so the profiles have call history and today's list is what is genuinely left.
  const staffById = new Map([sara, ali].map((u) => [String(u._id), u]));
  const NOTES = L.notes;
  let n = 0;
  for (let day = -40; day <= -4; day += 1) {
    const D = d(day);
    // eslint-disable-next-line no-await-in-loop
    await onDay(D, async () => {
      await reminders.syncAll();
      if (day === -35) {
        await calls.logCall({ user: sara, client: maryam, body: { policyId: maryamLife._id, outcome: 'answered_will_pay', note: L.notes.increase, nextDate: null } });
      }
      if (day === -9) {
        // Kamran: the missed-installment call went unanswered; the weekly repeat lands on the Today list.
        const missed = await FollowUp.findOne({ policy: kamranLife._id, ruleKey: 'installment_missed', status: 'open' });
        if (missed) await calls.logCall({ user: sara, client: kamran, body: { followUpId: missed._id, outcome: 'no_answer', note: L.notes.phoneOff, nextDate: null } });
      }
      const dueToday = await FollowUp.find({ status: 'open', dueDate: D, category: { $ne: 'overdue' } });
      for (const f of dueToday) {
        const client = await Client.findById(f.client);
        const user = staffById.get(String(f.assignedTo)) || sara;
        const notes = NOTES[f.category] || NOTES.due;
        n += 1;
        await calls.logCall({
          user, client,
          body: { followUpId: f._id, outcome: f.category === 'renewal' ? 'call_back_later' : 'answered_will_pay', note: notes[n % notes.length], nextDate: null },
        });
      }
    });
  }

  await reminders.syncAll();
  return { users: [admin, manager, sara, ali].map((u) => u.username) };
}

async function seedIfEmpty() {
  if (await User.estimatedDocumentCount() > 0) return false;
  const r = await seed();
  console.log(`Demo data loaded (${config.seedLocale}). Sign in as ${r.users.join(', ')}${process.env.DEMO_PASSWORD ? ' with the DEMO_PASSWORD from .env' : ` with password "${DEMO_PASSWORD}"`}.`);
  return true;
}

/**
 * Put the client data back to the starting point between usability test sessions: clients, policies,
 * follow-ups, calls and reminder rules are rebuilt; staff accounts (other than the demo four),
 * feedback, usability sessions and the audit log are kept.
 */
async function reset(locale = config.seedLocale) {
  await Promise.all([Client, Policy, FollowUp, Call].map((M) => M.deleteMany({})));
  await ReminderRule.deleteMany({});
  await reminders.ensureDefaultRules();
  return seed(locale);
}

module.exports = {
  seed, seedIfEmpty, reset, DEMO_PASSWORD, nationalId, LOCALES,
};

if (require.main === module) {
  const db = require('./db');
  (async () => {
    await db.connect();
    await reminders.ensureDefaultRules();
    if (process.argv.includes('--reset')) {
      const r = await reset(process.argv.includes('--fa') ? 'fa' : process.argv.includes('--en') ? 'en' : config.seedLocale);
      console.log(`Database reset with demo data. Users: ${r.users.join(', ')}${process.env.DEMO_PASSWORD ? '' : ` / ${DEMO_PASSWORD}`}`);
    } else if (!await seedIfEmpty()) {
      console.log('Database already has data. Use `npm run seed -- --reset` to replace it with demo data.');
    }
    await db.disconnect();
  })().catch((e) => { console.error(e); process.exit(1); });
}
