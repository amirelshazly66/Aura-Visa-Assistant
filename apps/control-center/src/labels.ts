/**
 * Arabic display labels for shared enums + small pure helpers.
 * Kept free of React/Tauri imports so the control-center frontend logic is unit-testable.
 */

export const VISA_TYPES = ['tourism-c', 'study', 'family-reunion', 'business', 'medical'] as const;
export const CENTERS = ['القاهرة', 'الإسكندرية', 'الغردقة', 'شرم الشيخ'] as const;

export const STATE_AR = (s: string): string =>
  ({
    OUTSIDE_TARGET_SITE: 'خارج الموقع المستهدف',
    SIGNED_OUT: 'غير مسجّل الدخول',
    AUTHENTICATED: 'مسجّل الدخول',
    BOOKING_PARAMETERS: 'بيانات الحجز',
    NEEDS_TERMS_ACCEPTANCE: 'بانتظار الموافقة على الشروط',
    APPLICANT_DETAILS: 'بيانات المتقدم',
    PASSPORT_DETAILS: 'بيانات جواز السفر',
    NEEDS_DOCUMENT_UPLOAD: 'مستندات مطلوبة',
    READY_FOR_AVAILABILITY: 'جاهز لفحص التوفر',
    CHECKING_AVAILABILITY: 'جارٍ فحص التوفر',
    NO_SLOTS: 'لا توجد مواعيد',
    SLOTS_AVAILABLE: 'مواعيد متاحة',
    CAPTCHA_HANDOFF: 'مطلوب تحقق CAPTCHA',
    PAYMENT_HANDOFF: 'مطلوب الدفع',
    SESSION_EXPIRED: 'انتهت الجلسة',
    RATE_LIMITED: 'تم تقييد المحاولات',
    SECURITY_WARNING: 'تحقق أمني',
    UNKNOWN_PAGE: 'تعذر التعرف على الصفحة الحالية',
    NETWORK_ERROR: 'خطأ في الشبكة',
    STOPPED: 'متوقف',
  })[s] ?? s;

export const GATE_AR = (g: string): string =>
  ({ login: 'تسجيل الدخول', otp: 'رمز OTP', terms: 'الشروط', document_upload: 'رفع المستندات', captcha: 'CAPTCHA', payment: 'الدفع' })[g] ?? g;

export const LOGIN_AR = (l: string): string =>
  ({ signed_in: 'مسجّل', signed_out: 'غير مسجّل', unknown: 'غير معروف' })[l] ?? l;

export const AVAIL_AR = (a: string): string =>
  ({ none: 'لم يُفحص بعد', checking: 'جارٍ الفحص', no_slots: 'لا توجد مواعيد', slots_available: 'مواعيد متاحة', error: 'خطأ' })[a] ?? a;

export const shortId = (id: string): string => (id.length > 8 ? id.slice(0, 8) : id);