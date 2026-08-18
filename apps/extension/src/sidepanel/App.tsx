import { useEffect, useState } from 'react';
import type {
  BackgroundToPanel,
  PanelSnapshot,
  PanelToBackground,
} from '../common/messages';
import type { DiagnosticsReport, PreflightReport } from '@aura/shared-types';
import { simpleStatusFrom, SIMPLE_STATUS_AR, SIMPLE_STATUS_TONE } from '@aura/shared-types';

const SNAPSHOT_DEFAULT: PanelSnapshot = {
  bridgeConnected: false,
  pairingState: 'disconnected',
  installationId: '',
  accountId: '',
  bound: false,
  lastProtocolEvent: '',
  lastProtocolEventAt: '',
  lastErrorCode: '',
  host: '',
  urlPath: '',
  route: '',
  supportedSite: false,
  contentScriptActive: false,
  lastContentMessageAt: '',
  label: '',
  center: '',
  visaType: '',
  humanGate: 'none',
  workflowState: 'OUTSIDE_TARGET_SITE',
  lastState: '',
  lastOperation: '',
  lastResultStatus: 'none',
  lastError: '',
  lastStateChangeAt: '',
  lastAvailability: undefined,
  availabilityCheckedAt: '',
  diagnosticsEnabled: false,
  adapterVersion: '',
  configVersion: 0,
  detectionReason: '',
  matchedRoute: '',
  expectedMarkers: [],
  foundMarkers: [],
  swStartedAt: '',
};

const STATE_LABELS: Record<string, string> = {
  OUTSIDE_TARGET_SITE: 'خارج الموقع',
  SIGNED_OUT: 'غير مسجل الدخول',
  AUTHENTICATED: 'مسجل الدخول',
  BOOKING_PARAMETERS: 'معايير الموعد',
  NEEDS_TERMS_ACCEPTANCE: 'مطلوب قبول الشروط',
  APPLICANT_DETAILS: 'بيانات مقدم الطلب',
  NEEDS_APPLICANT_INPUT: 'مطلوب إدخال بيانات',
  PASSPORT_DETAILS: 'بيانات جواز السفر',
  NEEDS_DOCUMENT_UPLOAD: 'مطلوب رفع مستند',
  READY_FOR_AVAILABILITY: 'جاهز لفحص التوفر',
  CHECKING_AVAILABILITY: 'جارٍ فحص التوفر',
  NO_SLOTS: 'لا توجد مواعيد',
  SLOTS_AVAILABLE: 'مواعيد متاحة',
  CAPTCHA_HANDOFF: 'CAPTCHA — مطلوب تدخل بشري',
  PAYMENT_HANDOFF: 'الدفع اليدوي',
  SESSION_EXPIRED: 'انتهت الجلسة',
  RATE_LIMITED: 'محاولات كثيرة — متوقف',
  SECURITY_WARNING: 'تحقق أمني — متوقف',
  UNKNOWN_PAGE: 'تعذر التعرف على الصفحة الحالية',
  NETWORK_ERROR: 'خطأ في الشبكة',
  STOPPED: 'متوقف',
};

const GATE_LABELS: Record<string, string> = {
  none: 'لا يوجد',
  login: 'تسجيل الدخول',
  otp: 'رمز OTP',
  terms: 'الشروط',
  document_upload: 'رفع مستند',
  captcha: 'CAPTCHA',
  payment: 'الدفع',
};

const REASON_LABELS: Record<string, string> = {
  'no-route-match': 'لا توجد قاعدة مطابقة للمسار',
  'route-matched': 'تمت مطابقة المسار بنجاح',
  'markers-missing': 'المسار مطابق لكن عناصر الصفحة المتوقعة غير موجودة',
  'availability-unresolved': 'المسار مطابق لكن عناصر صفحة التوفر غير موجودة',
  'unmapped-route': 'المسار مطابق لكن لا توجد حالة مرافقة له',
  'outside-origin': 'الموقع غير مدعوم (خارج النطاق المسموح)',
  security_challenge: 'تحذير أمني حرج',
  rate_limit: 'محاولات كثيرة',
  'session-expired-text': 'تم رصد نص انتهاء الجلسة',
};

const send = (message: PanelToBackground): void => {
  void chrome.runtime.sendMessage(message);
};

const shortId = (id: string): string => (id.length > 8 ? id.slice(0, 8) : id);

const fmtTime = (iso: string): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString('ar-EG');
};

/** Builds a sanitized plain-text diagnostics dump (no values ever). */
function buildDiagText(snapshot: PanelSnapshot, report: DiagnosticsReport | null): string {
  const lines: string[] = [
    'AURA Diagnostics (sanitized)',
    `capturedAt: ${new Date().toISOString()}`,
    `installationId: ${snapshot.installationId}`,
    `accountId: ${snapshot.accountId}`,
    `adapterVersion: ${snapshot.adapterVersion || 'unknown'}`,
    `configVersion: ${snapshot.configVersion || 'unknown'}`,
    `swStartedAt: ${snapshot.swStartedAt || '—'}`,
    `bridgeConnected: ${snapshot.bridgeConnected}`,
    `pairingState: ${snapshot.pairingState}`,
    `contentScriptActive: ${snapshot.contentScriptActive}`,
    `lastContentMessageAt: ${snapshot.lastContentMessageAt || '—'}`,
    `lastProtocolEvent: ${snapshot.lastProtocolEvent || '—'} @ ${snapshot.lastProtocolEventAt || '—'}`,
    `lastErrorCode: ${snapshot.lastErrorCode || '—'}`,
    `host: ${snapshot.host || '—'}`,
    `urlPath: ${snapshot.urlPath || '—'}`,
    `route: ${snapshot.route || '—'}`,
    `supportedSite: ${snapshot.supportedSite}`,
    `workflowState: ${snapshot.workflowState}`,
    `lastState: ${snapshot.lastState || '—'}`,
    `lastOperation: ${snapshot.lastOperation || '—'}`,
    `lastResultStatus: ${snapshot.lastResultStatus}`,
    `detectionReason: ${snapshot.detectionReason || '—'}`,
    `matchedRoute: ${snapshot.matchedRoute || '—'}`,
    `expectedMarkers: [${snapshot.expectedMarkers.join(', ')}]`,
    `foundMarkers: [${snapshot.foundMarkers.join(', ')}]`,
  ];
  if (report) {
    lines.push(
      `diagPage: ${report.route} (${report.detectedState}, confidence=${report.confidence})`,
      `diagForms: ${report.forms.length}`,
      `diagButtons: ${report.buttons.length}`,
      `diagLabels: ${report.labels.length}`,
    );
  }
  return lines.join('\n');
}

export function App(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<PanelSnapshot>(SNAPSHOT_DEFAULT);
  const [labelDraft, setLabelDraft] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [diag, setDiag] = useState<DiagnosticsReport | null>(null);
  const [diagError, setDiagError] = useState('');
  const [preflight, setPreflight] = useState<PreflightReport | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const listener = (message: unknown): void => {
      const msg = message as BackgroundToPanel;
      if (msg?.type === 'panel_state') setSnapshot(msg.snapshot);
      if (msg?.type === 'panel_diag') {
        setDiag(msg.report);
        setDiagError(msg.report ? '' : 'لا توجد صفحة متاحة لجمع التشخيص');
      }
      if (msg?.type === 'panel_preflight') setPreflight(msg.report);
    };
    chrome.runtime.onMessage.addListener(listener);
    send({ type: 'panel_get_state' });
    const interval = setInterval(() => send({ type: 'panel_get_state' }), 2000);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
      clearInterval(interval);
    };
  }, []);

  const badgeClass = (state: string): string => {
    if (['SLOTS_AVAILABLE', 'AUTHENTICATED', 'READY_FOR_AVAILABILITY'].includes(state)) return 'ok';
    if (['RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'CAPTCHA_HANDOFF'].includes(state)) return 'crit';
    return 'warn';
  };

  const exportDiagnostics = (): void => {
    setDiagError('');
    send({ type: 'panel_get_diag' });
  };

  const copyDiagnostics = async (): Promise<void> => {
    const text = buildDiagText(snapshot, diag);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const downloadDiagnostics = (): void => {
    const blob = new Blob([JSON.stringify({ snapshot, report: diag }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aura-diagnostics-${snapshot.installationId.slice(0, 8)}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const canCheck = snapshot.workflowState === 'READY_FOR_AVAILABILITY';
  const simpleStatus = simpleStatusFrom({
    connected: snapshot.bridgeConnected,
    workflowState: snapshot.workflowState,
    humanGate: snapshot.humanGate,
  });
  const simpleTone = SIMPLE_STATUS_TONE[simpleStatus];

  return (
    <div className="app" dir="rtl">
      <div className="header">
        <h1>AURA Visa Assistant</h1>
        <span
          className={`dot ${snapshot.bridgeConnected ? 'on' : 'off'}`}
          title={snapshot.bridgeConnected ? 'متصل بمركز التحكم' : 'غير متصل بمركز التحكم'}
        />
      </div>

      <div className="card status-banner">
        <span className={`badge ${simpleTone}`}>{SIMPLE_STATUS_AR[simpleStatus]}</span>
      </div>

      {snapshot.pairingState === 'pairing_code_required' && (
        <div className="pairing">
          <strong>إقران جديد</strong>
          <p>أدخل رمز الإقران الظاهر في تطبيق AURA Control Center</p>
          <input
            className="input"
            value={pairingCode}
            onChange={(e) => setPairingCode(e.target.value)}
            placeholder="رمز الإقران"
          />
          <button
            className="btn-primary"
            style={{ marginTop: 6, width: '100%' }}
            disabled={pairingCode.length < 4}
            onClick={() => send({ type: 'panel_submit_pairing_code', code: pairingCode })}
          >
            إقران
          </button>
        </div>
      )}

      <div className="card">
        <h2>الاتصال</h2>
        <div className="row">
          <span className="k">جسر سطح المكتب</span>
          <span className={`badge ${snapshot.bridgeConnected ? 'ok' : 'crit'}`}>
            {snapshot.bridgeConnected ? 'متصل' : 'غير متصل'}
          </span>
        </div>
        <div className="row">
          <span className="k">حالة الإقران</span>
          <span className={`badge ${snapshot.pairingState === 'paired' ? 'ok' : 'warn'}`}>
            {snapshot.pairingState === 'paired' ? 'مقرون' : snapshot.pairingState === 'pairing_code_required' ? 'بانتظار الرمز' : 'غير مقرون'}
          </span>
        </div>
        <div className="row">
          <span className="k">معرّف التثبيت</span>
          <span className="v mono">{shortId(snapshot.installationId) || '—'}</span>
          <span className={`badge ${snapshot.bound ? 'ok' : 'warn'}`}>{snapshot.bound ? 'مسجل' : 'غير مسجل'}</span>
        </div>
        <div className="row">
          <span className="k">آخر حدث بروتوكول</span>
          <span className="v">{snapshot.lastProtocolEvent || '—'} <span className="muted">{fmtTime(snapshot.lastProtocolEventAt)}</span></span>
        </div>
      </div>

      <div className="card">
        <h2>صفحة المتصفح</h2>
        <div className="row">
          <span className="k">الموقع</span>
          <span className="v">{snapshot.host || '—'}</span>
        </div>
        <div className="row">
          <span className="k">المسار</span>
          <span className="v mono">{snapshot.urlPath || '—'}</span>
        </div>
        <div className="row">
          <span className="k">الموقع مدعوم</span>
          <span className={`badge ${snapshot.supportedSite ? 'ok' : 'warn'}`}>
            {snapshot.supportedSite ? 'نعم' : 'لا'}
          </span>
        </div>
        <div className="row">
          <span className="k">سكربت المحتوى</span>
          <span className={`badge ${snapshot.contentScriptActive ? 'ok' : 'warn'}`}>
            {snapshot.contentScriptActive ? 'نشط' : 'غير نشط'} {snapshot.lastContentMessageAt && <span className="muted">({fmtTime(snapshot.lastContentMessageAt)})</span>}
          </span>
        </div>
        <div className="row">
          <span className="k">الحالة المكتشفة</span>
          <span className="v"><span className={`badge ${badgeClass(snapshot.workflowState)}`}>{STATE_LABELS[snapshot.workflowState] ?? snapshot.workflowState}</span></span>
        </div>
        {snapshot.workflowState === 'UNKNOWN_PAGE' && (
          <div className="unknown-why">
            <p className="user-msg">تعذر التعرف على الصفحة الحالية</p>
            <details className="dev-details">
              <summary>تفاصيل للمطور</summary>
              <p>المسار: <code>{snapshot.urlPath || '—'}</code></p>
              <p>السبب: <code>{snapshot.detectionReason || '—'}</code> ({REASON_LABELS[snapshot.detectionReason] ?? ''})</p>
              {snapshot.matchedRoute && <p>القاعدة المطابقة: <code>{snapshot.matchedRoute}</code></p>}
              <p>العناصر المتوقعة: <code>[{snapshot.expectedMarkers.join(', ')}]</code></p>
              <p>العناصر الموجودة: <code>[{snapshot.foundMarkers.join(', ')}]</code></p>
            </details>
          </div>
        )}
      </div>

      <div className="card">
        <h2>الحساب</h2>
        <div className="row"><span className="k">التسمية</span><span className="v">{snapshot.label || '—'}</span></div>
        <div className="row"><span className="k">المركز</span><span className="v">{snapshot.center || '—'}</span></div>
        <div className="row"><span className="k">نوع التأشيرة</span><span className="v">{snapshot.visaType || '—'}</span></div>
        <div className="row">
          <span className="k">إجراء بشري مطلوب</span>
          {snapshot.humanGate !== 'none' ? (
            <span className="badge crit">{GATE_LABELS[snapshot.humanGate] ?? snapshot.humanGate}</span>
          ) : (
            <span className="badge ok">لا يوجد</span>
          )}
        </div>
        <div className="row"><span className="k">حالة المجدول</span><span className="v">يُدار من مركز التحكم (سطح المكتب)</span></div>
      </div>

      <div className="card">
        <h2>سير العمل</h2>
        <div className="row">
          <span className="k">الحالة الحالية</span>
          <span className="v"><span className={`badge ${badgeClass(snapshot.workflowState)}`}>{STATE_LABELS[snapshot.workflowState] ?? snapshot.workflowState}</span></span>
        </div>
        <div className="row"><span className="k">آخر حالة</span><span className="v">{snapshot.lastState || '—'}</span></div>
        <div className="row"><span className="k">آخر عملية</span><span className="v">{snapshot.lastOperation || '—'}</span></div>
        <div className="row"><span className="k">آخر نتيجة</span><span className="v">{snapshot.lastResultStatus || '—'}</span></div>
        <div className="row"><span className="k">آخر خطأ</span><span className="v">{snapshot.lastError || '—'}</span></div>
        <div className="row"><span className="k">وقت آخر تغيير</span><span className="v">{fmtTime(snapshot.lastStateChangeAt)}</span></div>
      </div>

      <div className="card">
        <h2>التوفر</h2>
        <div className="row">
          <span className="k">النتيجة</span>
          <span className={`badge ${snapshot.lastResultStatus === 'slots_available' ? 'ok' : snapshot.lastResultStatus === 'no_slots' ? 'warn' : 'neutral'}`}>
            {snapshot.lastResultStatus === 'slots_available'
              ? 'مواعيد متاحة'
              : snapshot.lastResultStatus === 'no_slots'
                ? 'لا توجد مواعيد'
                : snapshot.lastResultStatus === 'none'
                  ? 'لم يُفحص بعد'
                  : snapshot.lastResultStatus}
          </span>
          <span className="muted">{fmtTime(snapshot.availabilityCheckedAt)}</span>
        </div>
        {snapshot.lastAvailability?.status === 'slots_available' && (
          <div className="slot-list">
            <strong>المواعيد المرئية:</strong>
            {snapshot.lastAvailability.reports.map((r) => (
              <div key={r.date} className="slot-item">
                {r.date}: {r.slots.map((s) => s.time).join('، ')}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="actions">
          <button className="btn-secondary" onClick={() => send({ type: 'panel_command', command: 'refresh_state' })}>تحديث الحالة</button>
          <button className="btn-secondary" onClick={() => send({ type: 'panel_command', command: 'prepare' })}>تجهيز</button>
          <button className="btn-primary" disabled={!canCheck} onClick={() => send({ type: 'panel_command', command: 'check_once' })}>فحص مرة واحدة</button>
          <button className="btn-danger" onClick={() => send({ type: 'panel_command', command: 'stop' })}>إيقاف</button>
          <button className="btn-secondary" onClick={() => send({ type: 'panel_command', command: 'focus_page' })}>التركيز على الصفحة</button>
          <button className="btn-secondary" onClick={() => { setPreflight(null); send({ type: 'panel_command', command: 'preflight' }); }}>فحص الجاهزية</button>
        </div>
      </div>

      {preflight && (
        <div className="card">
          <h2>فحص الجاهزية</h2>
          <p className={`preflight-banner ${preflight.eligible ? 'ok' : 'warn'}`}>
            {preflight.eligible ? 'جاهز لفحص المواعيد' : 'غير جاهز — راجع النقاط أدناه'}
          </p>
          {preflight.items.map((item) => (
            <div key={item.id} className="row">
              <span className={`badge ${item.ok ? 'ok' : 'crit'}`}>{item.ok ? 'نعم' : 'لا'}</span>
              <span className="v">{item.labelAr}</span>
              {item.detail && <span className="muted">({item.detail})</span>}
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h2>التشخيص (مطوّر)</h2>
        <details className="dev-details">
          <summary>عرض معلومات التشخيص الآمنة</summary>
          <div className="row"><span className="k">إصدار المحول</span><span className="v mono">{snapshot.adapterVersion || '—'}</span></div>
          <div className="row"><span className="k">إصدار إعداد المحددات</span><span className="v mono">{snapshot.configVersion || '—'}</span></div>
          <div className="row"><span className="k">نتيجة الكاشف</span><span className="v mono">{snapshot.detectionReason || '—'}</span></div>
          <div className="row"><span className="k">القاعدة المطابقة</span><span className="v mono">{snapshot.matchedRoute || '—'}</span></div>
          <div className="row"><span className="k">العناصر المتوقعة</span><span className="v mono">[{snapshot.expectedMarkers.join(', ')}]</span></div>
          <div className="row"><span className="k">العناصر الموجودة</span><span className="v mono">[{snapshot.foundMarkers.join(', ')}]</span></div>
          <div className="row"><span className="k">نبض سكربت المحتوى</span><span className="v">{snapshot.contentScriptActive ? 'حي' : 'ميت'} ({fmtTime(snapshot.lastContentMessageAt)})</span></div>
          <div className="row"><span className="k">اتصال العامل الخلفي</span><span className="v">نشط منذ {fmtTime(snapshot.swStartedAt)}</span></div>
          <div className="row"><span className="k">اتصال الجسر</span><span className="v">{snapshot.bridgeConnected ? 'متصل' : 'غير متصل'}</span></div>
          <div className="row"><span className="k">ربط التثبيت</span><span className="v mono">{snapshot.installationId}</span></div>
          <div className="row"><span className="k">آخر حدث بروتوكول</span><span className="v mono">{snapshot.lastProtocolEvent} @ {snapshot.lastProtocolEventAt || '—'}</span></div>
          <div className="row"><span className="k">آخر رمز خطأ</span><span className="v mono">{snapshot.lastErrorCode || '—'}</span></div>
          {diag && (
            <>
              <div className="row"><span className="k">تقارير النماذج/الأزرار</span><span className="v">نماذج: {diag.forms.length} · أزرار: {diag.buttons.length} · تسميات: {diag.labels.length}</span></div>
              {diag.explanation && (
                <div className="row"><span className="k">تفسير الكاشف</span><span className="v mono">{diag.explanation.reason}</span></div>
              )}
            </>
          )}
          {diagError && <p className="err-text">{diagError}</p>}
        </details>
        <div className="actions" style={{ marginTop: 8 }}>
          <button className="btn-ghost" onClick={() => void copyDiagnostics()}>{copied ? 'تم النسخ' : 'نسخ التشخيص'}</button>
          <button className="btn-ghost" onClick={downloadDiagnostics} disabled={!diag}>تصدير التشخيص JSON</button>
          <button className="btn-ghost" onClick={exportDiagnostics}>جمع التشخيص من الصفحة</button>
        </div>
        <p className="muted small">التشخيص المصدر آمن: لا يحتوي على كلمات مرور أو رموز OTP أو بيانات جواز أو أرقام هواتف أو بريد إلكتروني أو قيم نماذج أو مسارات ملفات أو بيانات دفع.</p>
      </div>

      <div className="card">
        <label>تسمية الحساب</label>
        <input className="input" value={labelDraft} onChange={(e) => setLabelDraft(e.target.value)} placeholder="مثال: محمد أحمد" />
        <button
          className="btn-secondary"
          style={{ width: '100%', marginTop: 6 }}
          disabled={labelDraft.trim().length === 0}
          onClick={() => send({ type: 'panel_set_label', label: labelDraft.trim() })}
        >
          حفظ التسمية
        </button>
      </div>

      <div className="footer">
        المعرّف: {shortId(snapshot.installationId) || '—'} · وضع التشخيص {snapshot.diagnosticsEnabled ? 'مفعّل' : 'معطّل'}
      </div>
    </div>
  );
}