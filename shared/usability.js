/*
 * Week 10 usability test: the task scenarios given to staff, and the System Usability Scale (SUS).
 * Used by the server (scoring, CSV export) and the browser (facilitator screen, questionnaire).
 * Names and policy numbers match the demo data (server/seed.js), in English and in Persian.
 *
 * SUS: John Brooke, "SUS – a quick and dirty usability scale", 1986. Free to use with this credit.
 * The Persian wording is our own translation; check it against a validated Persian SUS before
 * publishing results.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Usability = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const TASKS = [
    {
      key: 'find_first_call', role: 'staff', targetSeconds: 60,
      title: { en: 'Who to call first', fa: 'اولین تماس امروز' },
      scenario: {
        en: 'You have just started work. Sign in and find the client you should call first today.',
        fa: 'تازه کارتان را شروع کرده‌اید. وارد شوید و مشتری‌ای را که امروز باید اول با او تماس بگیرید پیدا کنید.',
      },
      success: {
        en: 'Names the first client on the Today list without help: the oldest overdue call (Kamran Nouri with freshly reset test data).',
        fa: 'بدون کمک، اولین مشتری فهرست امروز را نام می‌برد: قدیمی‌ترین تماس معوق (با داده آزمایشی تازه بازنشانی‌شده، کامران نوری).',
      },
    },
    {
      key: 'log_call_will_pay', role: 'staff', targetSeconds: 90,
      title: { en: 'Log a call: will pay', fa: 'ثبت تماس: پرداخت می‌کند' },
      scenario: {
        en: 'You called Maryam Ahmadi about her missed installment. She answered and will pay this week. Record the call so you check again in 3 days.',
        fa: 'با مریم احمدی درباره قسط پرداخت‌نشده‌اش تماس گرفتید. پاسخ داد و این هفته پرداخت می‌کند. تماس را ثبت کنید تا ۳ روز دیگر دوباره پیگیری کنید.',
      },
      success: {
        en: 'Outcome "Answered, will pay", next follow-up in 3 days, saved.',
        fa: 'نتیجه «پاسخ داد، پرداخت می‌کند»، پیگیری بعدی ۳ روز دیگر، ذخیره شد.',
      },
    },
    {
      key: 'no_answer', role: 'staff', targetSeconds: 60,
      title: { en: 'Log a call: no answer', fa: 'ثبت تماس: پاسخ نداد' },
      scenario: {
        en: 'Kamran Nouri did not pick up. Record it so you are reminded to call him tomorrow.',
        fa: 'کامران نوری جواب نداد. آن را ثبت کنید تا فردا برای تماس دوباره یادآوری شود.',
      },
      success: { en: 'Outcome "No answer", next follow-up tomorrow, saved.', fa: 'نتیجه «پاسخ نداد»، پیگیری بعدی فردا، ذخیره شد.' },
    },
    {
      key: 'new_client_life', role: 'staff', targetSeconds: 240,
      title: { en: 'New client with Life & Ati', fa: 'مشتری جدید با بیمه عمر و آتیه' },
      scenario: {
        en: 'Shirin Kazemi (mobile 09121112233) bought a Life & Ati policy today, number 1405/990001, 2,000,000 rials a month. Add her, then tell us when her first reminder call will be.',
        fa: 'شیرین کاظمی (موبایل ۰۹۱۲۱۱۱۲۲۳۳) امروز بیمه عمر و آتیه با شماره ۱۴۰۵/۹۹۰۰۰۱ و قسط ماهانه ۲٬۰۰۰٬۰۰۰ ریال خرید. او را ثبت کنید و بگویید اولین تماس یادآوری کی است.',
      },
      success: {
        en: 'Client and policy saved; reads the first reminder date from the preview or the profile.',
        fa: 'مشتری و بیمه‌نامه ذخیره شد؛ تاریخ اولین یادآوری را از پیش‌نمایش یا پرونده می‌خواند.',
      },
    },
    {
      key: 'search_policy', role: 'staff', targetSeconds: 60,
      title: { en: 'Find by policy number', fa: 'جستجو با شماره بیمه‌نامه' },
      scenario: {
        en: 'A client phones and gives policy number 1404/558210. Find them and say when the policy expires.',
        fa: 'مشتری‌ای تماس می‌گیرد و شماره بیمه‌نامه ۱۴۰۴/۵۵۸۲۱۰ را می‌دهد. او را پیدا کنید و بگویید بیمه‌نامه کی منقضی می‌شود.',
      },
      success: { en: 'Opens Ali Rezaei and reads the expiry date.', fa: 'پرونده علی رضایی را باز می‌کند و تاریخ انقضا را می‌خواند.' },
    },
    {
      key: 'callback_time', role: 'staff', targetSeconds: 90,
      title: { en: 'Call back at a set time', fa: 'تماس مجدد در ساعت مشخص' },
      scenario: {
        en: 'Ali Rezaei asks you to call him back tomorrow at 10:30 about his renewal. Record it.',
        fa: 'علی رضایی می‌خواهد فردا ساعت ۱۰:۳۰ درباره تمدید با او تماس بگیرید. آن را ثبت کنید.',
      },
      success: { en: 'Outcome "Call back later", tomorrow, time 10:30.', fa: 'نتیجه «بعداً تماس بگیرید»، فردا، ساعت ۱۰:۳۰.' },
    },
    {
      key: 'renewal_paid', role: 'staff', targetSeconds: 90,
      title: { en: 'Renewal already paid', fa: 'تمدید پرداخت شده' },
      scenario: {
        en: 'Narges Hosseini tells you she has already renewed her car body policy. Record it.',
        fa: 'نرگس حسینی می‌گوید بیمه بدنه خودرویش را تمدید کرده است. آن را ثبت کنید.',
      },
      success: { en: 'Outcome "Already renewed"; the policy shows next year\'s expiry.', fa: 'نتیجه «تمدید کرده است»؛ بیمه‌نامه تاریخ انقضای سال بعد را نشان می‌دهد.' },
    },
    {
      key: 'persian_dates', role: 'staff', targetSeconds: 60,
      title: { en: 'Persian screen and dates', fa: 'صفحه فارسی و تاریخ‌ها' },
      scenario: {
        en: 'Switch the portal to Persian. On which date is Zahra Karimi\'s next installment due?',
        fa: 'زبان سامانه را فارسی کنید. قسط بعدی زهرا کریمی در چه تاریخی است؟',
      },
      success: { en: 'Switches language and reads the Jalali date correctly.', fa: 'زبان را تغییر می‌دهد و تاریخ شمسی را درست می‌خواند.' },
    },
    {
      key: 'alerts_on', role: 'staff', targetSeconds: 60,
      title: { en: 'Turn on alerts', fa: 'روشن کردن هشدارها' },
      scenario: {
        en: 'You do not want to miss a call-back while working in other programs. Turn on desktop pop-ups and sound.',
        fa: 'نمی‌خواهید هنگام کار با برنامه‌های دیگر تماسی را از دست بدهید. هشدار دسکتاپ و صدا را روشن کنید.',
      },
      success: { en: 'Opens the alert bell, allows desktop notifications, sound on.', fa: 'زنگ هشدار را باز می‌کند، اعلان دسکتاپ را مجاز می‌کند و صدا روشن است.' },
    },
    {
      key: 'report_problem', role: 'all', targetSeconds: 90,
      title: { en: 'Report a problem', fa: 'گزارش مشکل' },
      scenario: {
        en: 'Tell us about one thing you found confusing today, using the portal.',
        fa: 'یک مورد را که امروز گیج‌کننده بود از داخل سامانه گزارش دهید.',
      },
      success: { en: 'Sends a report with "Report a problem".', fa: 'با «گزارش مشکل» یک گزارش ارسال می‌کند.' },
    },
    {
      key: 'mgr_overview', role: 'manager', targetSeconds: 60,
      title: { en: 'Who is behind', fa: 'چه کسی عقب است' },
      scenario: {
        en: 'Which staff member has the oldest overdue follow-up, and how many days late is it?',
        fa: 'قدیمی‌ترین پیگیری معوق با کدام کارمند است و چند روز تأخیر دارد؟',
      },
      success: {
        en: 'Reads both from the team overview (Ali Tehrani, 3 days, with freshly reset test data).',
        fa: 'هر دو را از نمای کلی تیم می‌خواند (با داده آزمایشی تازه بازنشانی‌شده: علی تهرانی، ۳ روز).',
      },
    },
    {
      key: 'mgr_reassign', role: 'manager', targetSeconds: 90,
      title: { en: 'Move an overdue follow-up', fa: 'انتقال پیگیری معوق' },
      scenario: {
        en: 'Give the oldest overdue follow-up to a colleague who has time today.',
        fa: 'قدیمی‌ترین پیگیری معوق را به همکاری بدهید که امروز وقت دارد.',
      },
      success: { en: 'Reassigns it from the overview; it disappears from the first person\'s list.', fa: 'از نمای کلی منتقل می‌کند؛ از فهرست نفر اول حذف می‌شود.' },
    },
    {
      key: 'mgr_rule', role: 'manager', targetSeconds: 120,
      title: { en: 'Change a reminder rule', fa: 'تغییر قانون یادآوری' },
      scenario: {
        en: 'Head office wants the installment reminder 5 days before the due date instead of 7. Change it.',
        fa: 'دفتر مرکزی می‌خواهد یادآوری قسط ۵ روز قبل از سررسید باشد، نه ۷ روز. آن را تغییر دهید.',
      },
      success: { en: 'Rule saved as 5 days before.', fa: 'قانون با ۵ روز قبل ذخیره شد.' },
    },
  ];

  const SUS = {
    en: [
      'I think that I would like to use this system frequently.',
      'I found the system unnecessarily complex.',
      'I thought the system was easy to use.',
      'I think that I would need the support of a technical person to be able to use this system.',
      'I found the various functions in this system were well integrated.',
      'I thought there was too much inconsistency in this system.',
      'I would imagine that most people would learn to use this system very quickly.',
      'I found the system very cumbersome to use.',
      'I felt very confident using the system.',
      'I needed to learn a lot of things before I could get going with this system.',
    ],
    fa: [
      'فکر می‌کنم دوست دارم به‌طور مرتب از این سامانه استفاده کنم.',
      'این سامانه را بی‌دلیل پیچیده یافتم.',
      'فکر می‌کنم استفاده از این سامانه آسان بود.',
      'فکر می‌کنم برای استفاده از این سامانه به کمک یک فرد فنی نیاز دارم.',
      'بخش‌های مختلف این سامانه به‌خوبی با هم هماهنگ بودند.',
      'فکر می‌کنم ناهماهنگی زیادی در این سامانه وجود داشت.',
      'تصور می‌کنم بیشتر افراد کار با این سامانه را خیلی سریع یاد می‌گیرند.',
      'کار با این سامانه را بسیار دست‌وپاگیر یافتم.',
      'هنگام کار با این سامانه احساس اطمینان زیادی داشتم.',
      'پیش از شروع کار با این سامانه لازم بود چیزهای زیادی یاد بگیرم.',
    ],
  };
  const SCALE = {
    en: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'],
    fa: ['کاملاً مخالفم', 'مخالفم', 'نظری ندارم', 'موافقم', 'کاملاً موافقم'],
  };

  /** SUS score 0–100 from ten answers 1–5; null if incomplete. Odd items: answer−1; even items: 5−answer; ×2.5. */
  function susScore(answers) {
    if (!Array.isArray(answers) || answers.length !== 10) return null;
    if (!answers.every((a) => Number.isInteger(a) && a >= 1 && a <= 5)) return null;
    const sum = answers.reduce((acc, a, i) => acc + (i % 2 === 0 ? a - 1 : 5 - a), 0);
    return sum * 2.5;
  }

  /** Letter grade on the Sauro–Lewis curved scale (68 is the average of published studies). */
  function susGrade(score) {
    if (score === null || score === undefined) return '';
    const g = [[84.1, 'A+'], [80.8, 'A'], [78.9, 'A-'], [77.2, 'B+'], [74.1, 'B'], [72.6, 'B-'], [71.1, 'C+'], [65, 'C'], [62.7, 'C-'], [51.7, 'D']];
    const hit = g.find(([min]) => score >= min);
    return hit ? hit[1] : 'F';
  }

  /** Plain-language band: excellent ≥ 80.3, good ≥ 68, ok ≥ 51, poor below. */
  function susBand(score) {
    if (score === null || score === undefined) return '';
    if (score >= 80.3) return 'excellent';
    if (score >= 68) return 'good';
    if (score >= 51) return 'ok';
    return 'poor';
  }

  const taskByKey = (key) => TASKS.find((t) => t.key === key);
  /** Tasks for a participant: staff get the staff tasks, managers the manager tasks; both get the shared ones. */
  /** Tasks for a participant: their own role's tasks first, then the ones for everyone (Report a problem). */
  const tasksFor = (role) => [...TASKS.filter((t) => t.role === role), ...TASKS.filter((t) => t.role === 'all')];

  return { TASKS, SUS, SCALE, susScore, susGrade, susBand, taskByKey, tasksFor };
}));
