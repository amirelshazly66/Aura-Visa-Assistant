import { useEffect, useState } from 'react';
import {
  api,
  inTauri,
  type GlobalState,
  type InstallationInfo,
  type LogEntry,
  type Profile,
} from './api';
import type { PreflightReport } from '@aura/shared-types';
import { simpleStatusFrom, SIMPLE_STATUS_AR, SIMPLE_STATUS_TONE } from '@aura/shared-types';
import { AVAIL_AR, CENTERS, GATE_AR, LOGIN_AR, STATE_AR, VISA_TYPES, shortId } from './labels';

function usePoll<T>(fn: () => Promise<T>, ms: number, initial: T): T {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    let alive = true;
    const tick = async (): Promise<void> => {
      try {
        const v = await fn();
        if (alive) setValue(v);
      } catch {
        // backend not available (browser dev) - keep previous value
      }
    };
    void tick();
    const id = setInterval(() => void tick(), ms);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [fn, ms]);
  return value;
}

export function App() {
  const [tab, setTab] = useState<'overview' | 'profiles' | 'scheduler' | 'logs'>('overview');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [installations, setInstallations] = useState<InstallationInfo[]>([]);
  const [globalState, setGlobalState] = useState<GlobalState>({
    emergencyStop: false,
    connectedInstallations: [],
    checksLastMinute: 0,
    bridgePort: 8765,
  });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [pairingCode, setPairingCode] = useState('');
  const [preflight, setPreflight] = useState<PreflightReport | null>(null);
  const [preflightError, setPreflightError] = useState('');
  const [actionBusy, setActionBusy] = useState<'preflight' | 'prepare' | 'check' | 'focus' | 'stop' | null>(null);
  const [actionError, setActionError] = useState('');

  const refresh = async (): Promise<void> => {
    try {
      setProfiles(await api.getProfiles());
      setInstallations(await api.getInstallations());
      setGlobalState(await api.getGlobalState());
      setLogs((await api.getLogs()).slice(-200));
    } catch {
      // browser dev mode: stay on defaults
    }
  };

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 2000);
    return () => clearInterval(id);
  }, []);

  const unboundInstallations = installations.filter((i) => !i.boundProfileId);

  const runAction = async (kind: 'preflight' | 'prepare' | 'check' | 'focus' | 'stop'): Promise<void> => {
    const profile = profiles[0];
    if (!profile || actionBusy) return;
    setActionBusy(kind);
    setActionError('');
    try {
      if (kind === 'preflight') {
        const report = (await api.preflightProfile(profile.id)) as PreflightReport;
        setPreflight(report);
        setPreflightError('');
      } else if (kind === 'prepare') {
        await api.prepareProfile(profile.id);
      } else if (kind === 'check') {
        await api.checkOnceProfile(profile.id);
      } else if (kind === 'focus') {
        await api.focusAccount(profile.id);
      } else {
        await api.stopProfile(profile.id);
      }
    } catch (e) {
      setActionError(String(e));
      if (kind === 'preflight') setPreflightError(String(e));
    } finally {
      setActionBusy(null);
      void refresh();
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>AURA — مركز التحكم</h1>
        <div className="topbar-meta">
          {inTauri() ? (
            <span className="badge ok">متصل بالجسر :{globalState.bridgePort}</span>
          ) : (
            <span className="badge warn">وضع التطوير (بدون Tauri)</span>
          )}
          <span className={`badge ${globalState.emergencyStop ? 'danger' : 'ok'}`}>
            {globalState.emergencyStop ? 'إيقاف طوارئ مفعّل' : 'النظام آمن'}
          </span>
          <span className="badge">فحوصات/دقيقة: {globalState.checksLastMinute}</span>
        </div>
      </header>

      <nav className="tabs">
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>نظرة عامة</button>
        <button className={tab === 'profiles' ? 'active' : ''} onClick={() => setTab('profiles')}>الحسابات</button>
        <button className={tab === 'scheduler' ? 'active' : ''} onClick={() => setTab('scheduler')}>المجدول</button>
        <button className={tab === 'logs' ? 'active' : ''} onClick={() => setTab('logs')}>السجل</button>
      </nav>

      <main>
        {tab === 'overview' && (
          <section className="grid">
            {profiles.length === 1 ? (
              <OperatorPanel
                profile={profiles[0]}
                preflight={preflight}
                preflightError={preflightError}
                busy={actionBusy}
                actionError={actionError}
                onAction={runAction}
              />
            ) : (
              <div className="card">
                <h2>المشغّل</h2>
                {profiles.length === 0 ? (
                  <p className="muted">أضف حسابًا واحدًا من تبويب «الحسابات» لبدء التشغيل.</p>
                ) : (
                  <p className="muted">
                    توجد {profiles.length} حسابات. إجراءات المشغّل (فتح الحساب / فحص الجاهزية / تجهيز / فحص مرة واحدة / إيقاف) تعمل على الحساب الواحد في المرحلة الأولى — أزل الحسابات الإضافية أو تعامل معها من تبويب «الحسابات».
                  </p>
                )}
              </div>
            )}
            <div className="card">
              <h2>حالة عامة</h2>
              <p>الامتدادات المتصلة: {globalState.connectedInstallations.length}</p>
              <p>فحوصات آخر دقيقة: {globalState.checksLastMinute}</p>
              <button
                className={globalState.emergencyStop ? 'danger' : 'primary'}
                onClick={async () => {
                  await api.globalStop(!globalState.emergencyStop);
                  void refresh();
                }}
              >
                {globalState.emergencyStop ? 'رفع الإيقاف' : 'إيقاف الطوارئ'}
              </button>
            </div>
            <div className="card">
              <h2>الامتدادات المتصلة</h2>
              {installations.length === 0 && <p>لا توجد امتدادات متصلة.</p>}
              {installations.map((i) => (
                <div key={i.installationId} className="profile-line">
                  <span className="badge ok">متصل</span>
                  <code>{shortId(i.installationId)}</code>
                  <span className="muted">
                    {i.boundProfileId
                      ? `مربوط بحساب: ${profiles.find((p) => p.id === i.boundProfileId)?.label ?? i.boundProfileId}`
                      : 'غير مربوط'}
                  </span>
                </div>
              ))}
            </div>
            <div className="card">
              <h2>لوحة التوصيل (Pairing)</h2>
              <p>عند طلب رمز التوصيل من الامتداد، أدخله هنا.</p>
              <input value={pairingCode} onChange={(e) => setPairingCode(e.target.value)} placeholder="رمز التوصيل" />
              <button
                onClick={async () => {
                  if (pairingCode.trim()) {
                    await api.submitPairingCode(pairingCode.trim());
                    setPairingCode('');
                  }
                }}
              >
                إرسال الرمز
              </button>
            </div>
            {profiles.length > 0 && (
              <div className="card">
                <h2>الحسابات</h2>
                {profiles.map((p) => (
                  <ProfileStatusLine key={p.id} profile={p} />
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'profiles' && (
          <section>
            <div className="card">
              <h2>إضافة حساب</h2>
              <AddProfileForm
                onAdded={async (label, center, visaType) => {
                  await api.addProfile(label, center, visaType);
                  void refresh();
                }}
              />
            </div>
            <div className="card">
              <h2>الحسابات والربط</h2>
              <p className="muted">
                ربط الحساب بامتداد واحد (حساب A ← امتداد A). الربط صريح وواضح — يُقترح تلقائيًا فقط عندما يوجد حساب واحد غير مربوط وامتداد واحد غير مربوط.
              </p>
              {profiles.map((p) => (
                <ProfileRow
                  key={p.id}
                  profile={p}
                  unboundInstallations={unboundInstallations}
                  onChanged={refresh}
                />
              ))}
            </div>
          </section>
        )}

        {tab === 'scheduler' && (
          <section>
            <h2>المجدول (الملكية على سطح المكتب)</h2>
            <p className="muted">
              الفحص الآلي يُدار من هنا فقط. الامتداد لا يبدأ أي فحص من تلقاء نفسه.
            </p>
            {profiles.map((p) => (
              <div key={p.id} className="card">
                <div className="profile-row">
                  <strong>{p.label}</strong>
                  <span className="muted">كل {p.intervalSeconds} ثانية · حد {p.maxPerMinute}/دقيقة</span>
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={p.enabled}
                      onChange={async (e) => {
                        await api.setScheduler(p.id, e.target.checked, p.intervalSeconds, p.maxPerMinute);
                        void refresh();
                      }}
                    />
                    مفعّل
                  </label>
                </div>
                <div className="row">
                  <label>
                    الفاصل (ثوانٍ)
                    <input
                      type="number"
                      min={30}
                      value={p.intervalSeconds}
                      onChange={async (e) => {
                        await api.setScheduler(p.id, p.enabled, Number(e.target.value) || 60, p.maxPerMinute);
                        void refresh();
                      }}
                    />
                  </label>
                  <label>
                    الحد الأقصى/دقيقة
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={p.maxPerMinute}
                      onChange={async (e) => {
                        await api.setScheduler(p.id, p.enabled, p.intervalSeconds, Number(e.target.value) || 2);
                        void refresh();
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === 'logs' && (
          <section>
            <h2>سجل الأحداث</h2>
            <div className="log-view">
              {logs.map((l, i) => (
                <div key={i} className={`log-line ${l.level}`}>
                  <span className="muted">{new Date(l.ts).toLocaleTimeString('ar-EG')}</span>
                  <span>{l.message}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function OperatorPanel({
  profile: p,
  preflight,
  preflightError,
  busy,
  actionError,
  onAction,
}: {
  profile: Profile;
  preflight: PreflightReport | null;
  preflightError: string;
  busy: 'preflight' | 'prepare' | 'check' | 'focus' | 'stop' | null;
  actionError: string;
  onAction: (kind: 'preflight' | 'prepare' | 'check' | 'focus' | 'stop') => Promise<void>;
}) {
  const simpleStatus = simpleStatusFrom({
    connected: p.connected,
    workflowState: p.lastState,
    humanGate: p.lastHumanGate,
    loginState: p.lastLoginState,
  });
  const tone = SIMPLE_STATUS_TONE[simpleStatus];
  const bound = p.installationId.length > 0;
  const ready = p.lastState === 'READY_FOR_AVAILABILITY';

  return (
    <div className="card operator-card">
      <div className="operator-head">
        <div>
          <h2>{p.label || 'الحساب'}</h2>
          <p className="muted">{p.center} · {p.visaType}</p>
        </div>
        <span className={`badge ${tone} big-status`}>{SIMPLE_STATUS_AR[simpleStatus]}</span>
      </div>
      <div className="row">
        <span className="badge">{STATE_AR(p.lastState)}</span>
        <span className="badge">الموقع: {LOGIN_AR(p.lastLoginState)}</span>
        <span className="badge">التوفر: {AVAIL_AR(p.lastAvailabilityStatus)}</span>
        <span className={`badge ${p.connected ? 'ok' : 'warn'}`}>{p.connected ? 'الامتداد: متصل' : 'الامتداد: غير متصل'}</span>
        {p.lastHumanGate !== 'none' && p.lastHumanGate && (
          <span className="badge danger">مطلوب: {GATE_AR(p.lastHumanGate)}</span>
        )}
      </div>
      {p.lastState === 'UNKNOWN_PAGE' && p.lastDetectionReason && (
        <p className="muted">سبب عدم التعرف: {p.lastDetectionReason}</p>
      )}
      <div className="row actions" style={{ marginTop: 12 }}>
        <button className="secondary" disabled={!bound || !!busy} onClick={() => void onAction('focus')}>
          {busy === 'focus' ? '…' : 'فتح الحساب'}
        </button>
        <button className="secondary" disabled={!bound || !!busy} onClick={() => void onAction('preflight')}>
          {busy === 'preflight' ? '…' : 'فحص الجاهزية'}
        </button>
        <button className="secondary" disabled={!bound || !!busy} onClick={() => void onAction('prepare')}>
          {busy === 'prepare' ? '…' : 'تجهيز'}
        </button>
        <button className="primary" disabled={!bound || !ready || !!busy} onClick={() => void onAction('check')}>
          {busy === 'check' ? '…' : 'فحص مرة واحدة'}
        </button>
        <button className="danger" disabled={!!busy} onClick={() => void onAction('stop')}>
          {busy === 'stop' ? '…' : 'إيقاف'}
        </button>
      </div>
      {actionError && <p className="err-text">{actionError}</p>}
      {preflight && (
        <div className="preflight">
          <p className={`preflight-banner ${preflight.eligible ? 'ok' : 'warn'}`}>
            {preflight.eligible ? 'جاهز لفحص المواعيد' : 'غير جاهز — راجع النقاط أدناه'}
          </p>
          {preflight.items.map((item) => (
            <div key={item.id} className="row">
              <span className={`badge ${item.ok ? 'ok' : 'danger'}`}>{item.ok ? 'نعم' : 'لا'}</span>
              <span>{item.labelAr}</span>
              {item.detail && <span className="muted">({item.detail})</span>}
            </div>
          ))}
        </div>
      )}
      {preflightError && <p className="err-text">{preflightError}</p>}
    </div>
  );
}

function ProfileStatusLine({ profile: p }: { profile: Profile }) {
  const bound = p.installationId.length > 0;
  return (
    <div className="profile-line">
      <strong>{p.label}</strong>
      <span className={`badge ${p.connected ? 'ok' : 'warn'}`}>{p.connected ? 'الامتداد: متصل' : 'الامتداد: غير متصل'}</span>
      <span className={`badge ${bound ? 'ok' : 'warn'}`}>{bound ? 'مربوط' : 'غير مربوط'}</span>
      <span>{STATE_AR(p.lastState)}</span>
      {p.lastState === 'UNKNOWN_PAGE' && p.lastDetectionReason && (
        <span className="badge warn">السبب: {p.lastDetectionReason}</span>
      )}
      {p.lastHumanGate !== 'none' && p.lastHumanGate && (
        <span className="badge danger">مطلوب: {GATE_AR(p.lastHumanGate)}</span>
      )}
    </div>
  );
}

function ProfileRow({
  profile: p,
  unboundInstallations,
  onChanged,
}: {
  profile: Profile;
  unboundInstallations: InstallationInfo[];
  onChanged: () => Promise<void>;
}) {
  const [selectedInstallation, setSelectedInstallation] = useState(
    unboundInstallations.length === 1 ? unboundInstallations[0].installationId : '',
  );
  const bound = p.installationId.length > 0;
  return (
    <div className="card">
      <div className="profile-row">
        <strong>{p.label}</strong>
        <span className="muted">{p.center} · {p.visaType}</span>
        <span className={`badge ${p.connected ? 'ok' : 'warn'}`}>
          الامتداد: {p.connected ? 'متصل' : 'غير متصل'}
        </span>
        <span className={`badge ${bound ? 'ok' : 'warn'}`}>{bound ? 'مربوط' : 'غير مربوط'}</span>
        {bound && <code className="muted">{shortId(p.installationId)}</code>}
      </div>
      <div className="profile-row">
        <span className="badge">{STATE_AR(p.lastState)}</span>
        <span className="badge">الموقع: {LOGIN_AR(p.lastLoginState)}</span>
        <span className="badge">التوفر: {AVAIL_AR(p.lastAvailabilityStatus)}</span>
        {p.lastState === 'UNKNOWN_PAGE' && p.lastDetectionReason && (
          <span className="badge warn">سبب عدم التعرف: {p.lastDetectionReason}</span>
        )}
        {p.lastHumanGate !== 'none' && p.lastHumanGate && (
          <span className="badge danger">مطلوب: {GATE_AR(p.lastHumanGate)}</span>
        )}
      </div>
      {!bound ? (
        <div className="row">
          <select
            value={selectedInstallation}
            onChange={(e) => setSelectedInstallation(e.target.value)}
            disabled={unboundInstallations.length === 0}
          >
            <option value="">
              {unboundInstallations.length === 0 ? 'لا توجد امتدادات غير مربوطة' : 'اختر امتدادًا…'}
            </option>
            {unboundInstallations.map((i) => (
              <option key={i.installationId} value={i.installationId}>
                {shortId(i.installationId)}
              </option>
            ))}
          </select>
          <button
            className="primary"
            disabled={!selectedInstallation}
            onClick={async () => {
              await api.bindProfile(p.id, selectedInstallation);
              await onChanged();
            }}
          >
            ربط الامتداد
          </button>
        </div>
      ) : (
        <div className="row">
          <button
            className="danger-ghost"
            onClick={async () => {
              await api.unbindProfile(p.id);
              await onChanged();
            }}
          >
            فك الربط
          </button>
        </div>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <button
          className="danger-ghost"
          onClick={async () => {
            await api.removeProfile(p.id);
            await onChanged();
          }}
        >
          حذف
        </button>
      </div>
    </div>
  );
}

function AddProfileForm({ onAdded }: { onAdded: (label: string, center: string, visaType: string) => Promise<void> }) {
  const [label, setLabel] = useState('');
  const [center, setCenter] = useState<string>(CENTERS[0]);
  const [visaType, setVisaType] = useState<string>(VISA_TYPES[0]);
  return (
    <div className="row">
      <input placeholder="اسم الحساب" value={label} onChange={(e) => setLabel(e.target.value)} />
      <select value={center} onChange={(e) => setCenter(e.target.value)}>
        {CENTERS.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <select value={visaType} onChange={(e) => setVisaType(e.target.value)}>
        {VISA_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
      <button
        className="primary"
        disabled={!label.trim()}
        onClick={() => void onAdded(label.trim(), center, visaType)}
      >
        إضافة
      </button>
    </div>
  );
}