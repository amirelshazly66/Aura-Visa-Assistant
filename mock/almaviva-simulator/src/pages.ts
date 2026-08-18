/**
 * Mock Almaviva simulator - FAKE data only.
 * Simulates every workflow state for local development and Playwright E2E.
 */

export const SIM_ACCOUNT_COOKIE = 'aura_sim_account';

export type SimAvailability = 'none' | 'slots' | 'no_slots';

export interface SimState {
  availability: SimAvailability;
  slotDates: string[];
}

export const initialSimState = (): SimState => ({
  availability: 'slots',
  slotDates: ['2026-09-01', '2026-09-02', '2026-09-03'],
});

export const SLOT_TIMES = ['09:15', '10:30', '11:45', '14:00'];

const BASE_HTML = (title: string, body: string): string => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8"/>
  <title>${title}</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, sans-serif; direction: rtl; margin: 0; background: #f4f6f8; color: #1c2b3a; }
    header { background: #0b4f6c; color: #fff; padding: 12px 24px; }
    main { padding: 24px; max-width: 720px; margin: 0 auto; }
    .card { background: #fff; border: 1px solid #d9e2ea; border-radius: 8px; padding: 16px; margin-bottom: 12px; }
    button { background: #0b4f6c; color: #fff; border: 0; border-radius: 6px; padding: 10px 18px; cursor: pointer; }
    input, select { padding: 8px; border: 1px solid #c3cfd9; border-radius: 6px; margin: 4px 0; width: 100%; box-sizing: border-box; }
    .slot { display: inline-block; background: #e8f4ec; border: 1px solid #7fc49a; border-radius: 6px; padding: 6px 12px; margin: 4px; }
    .day { border: 1px solid #c9d6e2; border-radius: 8px; padding: 8px; margin: 6px 0; }
    .badge { display: inline-block; background: #ffe9c7; border-radius: 4px; padding: 2px 8px; font-size: 12px; }
  </style>
</head>
<body>
  <header>AURA Simulator — Almaviva Egypt (بيانات تجريبية)</header>
  <main>${body}</main>
</body>
</html>`;

export function renderPage(route: string, state: SimState, signedIn: boolean): { title: string; body: string } {
  switch (route) {
    case 'home':
      return {
        title: 'الرئيسية',
        body: `
          <h1>مرحبًا بكم</h1>
          <div class="card">
            ${signedIn
              ? `<a href="/booking/parameters" data-aura="accountLink">حسابي</a>`
              : `<a href="/login" data-aura="loginLink">تسجيل الدخول</a> لتحديد موعد`}
          </div>`,
      };
    case 'login':
      return {
        title: 'تسجيل الدخول',
        body: `
          <form data-aura="login" method="post" action="/login">
            <label>اسم المستخدم</label>
            <input name="username" type="text" autocomplete="username"/>
            <label>كلمة المرور</label>
            <input name="password" type="password" autocomplete="current-password"/>
            <button type="submit">تسجيل الدخول</button>
          </form>`,
      };
    case 'otp':
      return {
        title: 'رمز التحقق',
        body: `
          <h2>أدخل رمز التحقق</h2>
          <div class="card">
            <label>رمز التحقق (OTP)</label>
            <input name="otp" type="text" aria-label="One Time Password" autocomplete="one-time-code"/>
            <button>تحقق</button>
          </div>`,
      };
    case 'parameters':
      return {
        title: 'بيانات الموعد',
        body: `
          <h2>خطوة ١ من ٦ — معايير الموعد</h2>
          <div class="card">
            <label>نوع التأشيرة</label>
            <select name="visaType">
              <option value="tourism-c">سياحة (C)</option>
              <option value="study">دراسة</option>
              <option value="family-reunion">شمل عائلي</option>
            </select>
            <label>المركز</label>
            <select name="center"><option value="cairo">القاهرة</option><option value="alex">الإسكندرية</option></select>
            <label>الموعد المفضل</label>
            <select name="schedule"><option value="morning">صباحًا</option><option value="evening">مساءً</option></select>
            <button data-aura="nextButton">التالي</button>
          </div>`,
      };
    case 'terms':
      return {
        title: 'الشروط والأحكام',
        body: `
          <h2>الشروط والأحكام</h2>
          <div class="card">
            <p>نص تجريبي للشروط والأحكام.</p>
            <label><input type="checkbox" name="acceptTerms"/> أوافق على الشروط</label>
            <button data-aura="acceptButton">أوافق</button>
          </div>`,
      };
    case 'applicant':
      return {
        title: 'بيانات مقدم الطلب',
        body: `
          <h2>خطوة ٢ — بيانات مقدم الطلب</h2>
          <div class="card">
            <label>الاسم الأول</label><input name="firstName" type="text"/>
            <label>اسم العائلة</label><input name="lastName" type="text"/>
            <button data-aura="nextButton">التالي</button>
          </div>`,
      };
    case 'passport':
      return {
        title: 'بيانات جواز السفر',
        body: `
          <h2>خطوة ٣ — جواز السفر والتواصل</h2>
          <div class="card">
            <label>رقم جواز السفر</label><input name="passportNumber" type="text"/>
            <label>تاريخ الانتهاء</label><input name="passportExpiry" type="date"/>
            <label>الهاتف</label><input name="phone" type="tel"/>
            <label>البريد الإلكتروني</label><input name="email" type="email"/>
            <button data-aura="nextButton">التالي</button>
          </div>`,
      };
    case 'documents':
      return {
        title: 'المستندات المطلوبة',
        body: `
          <h2>خطوة ٤ — المستندات المطلوبة</h2>
          <div class="card">
            <p>مطلوب رفع: صورة جواز السفر</p>
            <input type="file" name="document" data-aura="documentInput" accept=".pdf,.jpg"/>
            <button data-aura="uploadButton">رفع</button>
            <button data-aura="continueButton">متابعة</button>
          </div>`,
      };
    case 'availability':
      return renderAvailability(state);
    case 'captcha':
      return {
        title: 'التحقق الأمني',
        body: `
          <h2>التحقق الأمني</h2>
          <div class="card" data-aura="captcha">
            <p>أكمل التحقق الأمني يدويًا.</p>
            <div style="width:200px;height:80px;background:#e6eef5;text-align:center;line-height:80px;">[CAPTCHA]</div>
          </div>`,
      };
    case 'payment':
      return {
        title: 'الدفع',
        body: `
          <h2>الدفع (لا تتم أتمتة)</h2>
          <div class="card" data-aura="payment">
            <p>رسوم الخدمة: 50 يورو (تجريبي)</p>
            <button>الدفع الآن</button>
          </div>`,
      };
    case 'session-expired':
      return {
        title: 'انتهت الجلسة',
        body: `
          <h2>انتهت الجلسة</h2>
          <div class="card"><p>انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.</p>
          <a href="/login"><button>تسجيل الدخول مرة أخرى</button></a></div>`,
      };
    case 'rate-limited':
      return {
        title: 'محاولات كثيرة',
        body: `<h2>محاولات كثيرة</h2><div class="card"><p>لقد قمت بمحاولات كثيرة. يرجى المحاولة لاحقًا.</p></div>`,
      };
    case 'security-warning':
      return {
        title: 'تحقق أمني',
        body: `<h2>تحقق أمني</h2><div class="card"><p>نشاط غير معتاد تم رصده. يرجى التحقق يدويًا.</p></div>`,
      };
    case 'unknown':
      return {
        title: 'صفحة غير معروفة',
        body: `<h2>صفحة تجريبية</h2><div class="card"><p>محتوى عشوائي غير معروف.</p></div>`,
      };
    case 'network-error':
      return {
        title: 'خطأ في الشبكة',
        body: `<h2>خطأ في الشبكة</h2><div class="card"><p>تعذر الاتصال بالخادم.</p></div>`,
      };
    default:
      return { title: 'صفحة غير معروفة', body: `<h2>غير معروف</h2>` };
  }
}

function renderAvailability(state: SimState): { title: string; body: string } {
  const slotsHtml = state.slotDates
    .map(
      (date) => `<div class="day" data-aura="day" data-date="${date}">
          <strong>${date}</strong>
          ${SLOT_TIMES.map((t) => `<span class="slot" data-aura="slot" data-time="${t}">${t}</span>`).join('')}
        </div>`,
    )
    .join('');
  return {
    title: 'توفر المواعيد',
    body: `<h2>توفر المواعيد</h2><div data-aura="availability">
        <div class="card">جاري تحميل المواعيد...</div>
      </div>
      <button data-aura="checkAvailabilityButton" data-initial="${state.availability}">تحقق من التوفر</button>
      <script>
        (function () {
          var button = document.querySelector('[data-aura="checkAvailabilityButton"]');
          if (!button) return;
          button.addEventListener('click', function () {
            var box = document.querySelector('[data-aura="availability"]');
            box.innerHTML = '<div class="card">جاري تحميل المواعيد...</div>';
            fetch('/api/check', { method: 'POST' })
              .then(function (r) { return r.json(); })
              .then(function (data) {
                if (data.availability === 'slots') {
                  box.innerHTML = '<div class="card">مواعيد متاحة</div>' + (data.slotDates || [])
                    .map(function (date) {
                      return '<div class="day" data-aura="day" data-date="' + date + '"><strong>' + date + '</strong>' +
                        (data.slotTimes || []).map(function (t) {
                          return '<span class="slot" data-aura="slot" data-time="' + t + '">' + t + '</span>';
                        }).join('') + '</div>';
                    }).join('');
                } else if (data.availability === 'no_slots') {
                  box.innerHTML = '<div class="card"><p>لا توجد مواعيد متاحة حاليا</p></div>';
                } else {
                  box.innerHTML = '<div class="card">جاري تحميل المواعيد...</div>';
                }
              })
              .catch(function () {
                box.innerHTML = '<div class="card"><p>لا توجد مواعيد متاحة حاليا</p></div>';
              });
          });
        })();
      </script>`,
  };
}