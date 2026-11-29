'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { intakeCopy as copy } from './intake-copy.mjs';
import ApplicationSummary from './application-summary';
import { isValidPhone } from '../../lib/validation.mjs';
import { normalizeReferralCode } from '../../lib/referrals.mjs';
import { getRequestId, clearRequestId } from '../../lib/idempotency.mjs';
const sessionStore = () => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};
export default function IntakeForm({
  kind,
  siteKey,
  lang = 'en',
  referralsEnabled = false,
  liveHiring = false,
  previewOnly = false,
  hiringContact,
}) {
  const t = copy[lang],
    [token, setToken] = useState(''),
    [state, setState] = useState('idle'),
    [scriptReady, setScriptReady] = useState(false),
    container = useRef(null),
    widget = useRef(null),
    requestId = useRef(null),
    [referralCode, setReferralCode] = useState(''),
    [reviewData, setReviewData] = useState(null),
    reviewHeading = useRef(null),
    formRef = useRef(null),
    sendLock = useRef(false);
  const privateQuestions = liveHiring || previewOnly;
  useEffect(() => {
    if (reviewData) reviewHeading.current?.focus();
  }, [reviewData]);
  useEffect(() => {
    if (siteKey && !previewOnly) requestId.current = getRequestId(sessionStore(), kind, () => crypto.randomUUID());
    if (kind === 'application' && location.hash.startsWith('#ref=')) {
      if (siteKey && !previewOnly) setReferralCode(location.hash.slice(5,70));
      history.replaceState(null, '', location.pathname + location.search);
    }
  }, [kind, siteKey, privateQuestions, previewOnly, referralsEnabled]);
  const renderWidget = useCallback(() => {
    if (!siteKey || !scriptReady || !container.current || !window.turnstile || widget.current !== null)
      return;
    widget.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      action: kind,
      callback: setToken,
      'expired-callback': () => setToken(''),
      'error-callback': () => setToken(''),
    });
  }, [siteKey, scriptReady, kind]);
  useEffect(() => {
    renderWidget();
    return () => {
      if (widget.current !== null && window.turnstile) {
        window.turnstile.remove(widget.current);
        widget.current = null;
      }
    };
  }, [renderWidget]);
  async function submit(e) {
    e.preventDefault();
    if (state === 'sending' || state === 'conflict' || sendLock.current) return;
    const f = new FormData(e.currentTarget);
    if (kind === 'application' && f.getAll('shifts').length === 0) {
      setState('shiftsRequired');
      return;
    }
    if (kind === 'application' && f.getAll('languages').length === 0) {
      setState('languagesRequired');
      return;
    }
    const phone = String(f.get('phone') || '').trim();
    if (!isValidPhone(phone)) {
      setState('phoneInvalid');
      return;
    }
    if (kind === 'application' && referralCode.trim() && !referralsEnabled) {
      setState('referralUnavailable');
      return;
    }
    if (kind === 'application' && referralCode.trim() && !normalizeReferralCode(referralCode)) {
      setState('referralInvalid');
      return;
    }
    const data =
      kind === 'application'
        ? {
            firstName: f.get('firstName'),
            phone: f.get('phone'),
            area: f.get('area'),
            shifts: f.getAll('shifts'),
            transportation: f.get('transportation'),
            languages: f.getAll('languages'),
            referrer: f.get('referrer') || '',
            referralCode: referralCode.trim(),
            experienceLevel: f.get('experienceLevel') || null,
            commercialExperience: f.get('commercialExperience') || null,
            residentialExperience: f.get('residentialExperience') || null,
            equipmentExperience: f.get('equipmentExperience') || null,
            trainingWillingness: f.get('trainingWillingness') || null,
            smsConsent: f.get('smsConsent') === 'on',
          }
        : {
            buildingType: f.get('buildingType'),
            size: f.get('size'),
            frequency: f.get('frequency'),
            name: f.get('name'),
            phone: f.get('phone'),
            email: f.get('email'),
          };
    if (kind === 'application' && !reviewData) {
      setReviewData(data);
      setState('idle');
      return;
    }
    // A preview ends at review. Never verify, send, persist answers, or issue a receipt.
    if (previewOnly || !siteKey) return;
    if (!token) {
      setState('verification');
      return;
    }
    if (!requestId.current) {
      setState('error');
      return;
    }
    sendLock.current = true;
    setState('sending');
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    const resetVerification = () => {
      setToken('');
      try {
        if (widget.current !== null) window.turnstile?.reset(widget.current);
      } catch {
        /* retry requires a fresh verification */
      }
    };
    try {
      const res = await fetch(liveHiring ? '/api/hiring/apply' : '/api/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          kind,
          formLanguage: lang,
          requestId: requestId.current,
          token,
          data: kind === 'application' ? reviewData : data,
        }),
      });
      if (res.status === 422) {
        setReviewData(null);
        setState('referralInvalid');
        resetVerification();
        return;
      }
      if (res.status === 409) {
        setState('conflict');
        resetVerification();
        return;
      }
      if (res.status === 429) {
        setState('limited');
        resetVerification();
        return;
      }
      if (!res.ok || (liveHiring && (await res.json()).ok !== true)) throw new Error();
      clearRequestId(sessionStore(), kind, requestId.current);
      setReviewData(null);
      setToken('');
      setState('success');
    } catch {
      setState('error');
      resetVerification();
    } finally {
      clearTimeout(timer);
      sendLock.current = false;
    }
  }
  return (
    <>
      <div className="public-card">
        <a href={lang === "es" ? "/privacy?lang=es" : "/privacy"}>{lang === "es" ? "Privacidad y condiciones" : "Privacy and terms"}</a>
        <div className="mini-label">
          {kind === 'application' ? t.applicationKicker : t.quoteKicker}
        </div>
        <h1>{kind === 'application' ? t.application : t.quote}</h1>
        <p className="public-intro">
          {kind === 'application'
            ? previewOnly ? t.previewApplication : siteKey ? t.applicationSub : t.offlineApplication
            : siteKey ? t.quoteSub : t.offlineQuote}
          {kind === 'application' && <> {t.noCode}</>}
        </p>
        {!siteKey && !previewOnly ? (
          kind === 'quote' && <div className="inline-notice">{t.disabled}</div>
        ) : state === 'success' ? (
          <div className="intake-success" role="status">
            ✓ {kind === 'application' ? t.successApp : t.successQuote}
            {liveHiring && (
              <p>
                {lang === 'es'
                  ? 'La empresa revisará tu solicitud. Esto no crea una cuenta de empleado.'
                  : 'LCJ will review your application. This does not create an employee account.'}
              </p>
            )}
          </div>
        ) : (
          <form className="public-form" ref={formRef} onSubmit={submit}
            method={previewOnly ? 'dialog' : 'post'}
            action={previewOnly ? undefined : liveHiring ? '/api/hiring/apply' : '/api/intake'}>
            {liveHiring && <HiringNotice lang={lang} contact={hiringContact} />}
            <p className="form-note">
              {t.required}
            </p>
            {kind === 'application' ? (
              <>
                <div className="application-fields" hidden={!!reviewData}>
                  {!referralsEnabled && referralCode && (
                    <div className="inline-notice">
                      {t.referralUnavailable}{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setReferralCode('');
                          setState('idle');
                        }}
                      >
                        {t.removeReferral}
                      </button>
                    </div>
                  )}
                  {referralsEnabled && (
                    <>
                      <label>
                        {t.referralCode}
                        <input
                          name="referralCode"
                          value={referralCode}
                          onChange={(e) => setReferralCode(e.target.value)}
                          maxLength={64}
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </label>
                      <p className="form-note">{t.referralHelp}{' '}
                        <a href={lang === 'es' ? '/crew/referrals?lang=es' : '/crew/referrals'}>{t.employeeInvitations}</a>
                      </p>
                    </>
                  )}
                  <label>
                    {t.firstName}
                    <input name="firstName" required maxLength={80} autoComplete={previewOnly ? 'off' : 'given-name'} />
                  </label>
                  <label>
                    {t.phone}
                    <input name="phone" type="tel" required maxLength={25} autoComplete={previewOnly ? 'off' : 'tel'} />
                  </label>
                  <label>
                    {t.area}
                    <input name="area" required maxLength={100} />
                  </label>
                  <fieldset>
                    <legend>{t.shifts}</legend>
                    <div className="checkbox-group">
                      {['days', 'nights', 'weekends'].map((x) => (
                        <label key={x}>
                          <input type="checkbox" name="shifts" value={x} />
                          {t[x]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <label>
                    {t.transport}
                    <select name="transportation" required defaultValue="">
                      <option value="" disabled>
                        {t.choose}
                      </option>
                      <option value="yes">{t.yes}</option>
                      <option value="no">{t.no}</option>
                    </select>
                  </label>
                  <fieldset>
                    <legend>{t.languages}</legend>
                    <div className="checkbox-group">
                      <label>
                        <input type="checkbox" name="languages" value="en" />
                        {t.english}
                      </label>
                      <label>
                        <input type="checkbox" name="languages" value="es" />
                        {t.spanish}
                      </label>
                    </div>
                  </fieldset>
                  {!privateQuestions && (
                    <label>
                      {t.referrer}
                      <input name="referrer" maxLength={100} />
                    </label>
                  )}
                  <div className="experience-fields">
                    <h2>{t.experienceHeading}</h2>
                    <label>
                      {t.experienceLevel}
                      <select name="experienceLevel" defaultValue="">
                        <option value="">{t.notProvided}</option>
                        {['none', 'under_one', 'one_to_three', 'over_three'].map((x) => (
                          <option value={x} key={x}>
                            {t[x]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {[
                      'commercialExperience',
                      'residentialExperience',
                      'equipmentExperience',
                      'trainingWillingness',
                    ].map((key) => (
                      <label key={key}>
                        {t[key]}
                        <select name={key} defaultValue="">
                          <option value="">{t.notProvided}</option>
                          {(key === 'trainingWillingness' ? ['yes', 'no', 'unsure'] : ['yes', 'no']).map(
                            (x) => (
                              <option value={x} key={x}>
                                {t[x]}
                              </option>
                            )
                          )}
                        </select>
                      </label>
                    ))}
                  </div>
                  {!privateQuestions && (
                    <>
                      <label className="consent">
                        <input type="checkbox" name="smsConsent" />
                        {t.consent}
                      </label>

                    </>
                  )}
                </div>
                {reviewData && (
                  <section className="application-review" aria-labelledby="review-heading">
                    <h2 id="review-heading" tabIndex={-1} ref={reviewHeading}>
                      {t.reviewHeading}
                    </h2>
                    {liveHiring && reviewData.referralCode && <p>{t.invitationIncluded}</p>}
                    <ApplicationSummary data={reviewData} lang={lang} demoFields={!privateQuestions} />
                    <button
                      type="button"
                      className="btn light"
                      onClick={() => {
                        setReviewData(null);
                        setState('idle');
                        requestAnimationFrame(() =>
                          formRef.current?.querySelector('[name=firstName]')?.focus()
                        );
                      }}
                    >
                      {t.editApplication}
                    </button>
                  </section>
                )}
              </>
            ) : (
              <>
                <label>
                  {t.building}
                  <select name="buildingType" required defaultValue="">
                    <option value="" disabled>
                      {t.choose}
                    </option>
                    {['school', 'clinic', 'hospital', 'office', 'other'].map((x) => (
                      <option value={x} key={x}>
                        {t[x]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t.size}
                  <input name="size" required maxLength={80} placeholder={t.sizeHint} />
                </label>
                <label>
                  {t.frequency}
                  <select name="frequency" required defaultValue="">
                    <option value="" disabled>
                      {t.choose}
                    </option>
                    {['daily', 'weekly', 'custom', 'unsure'].map((x) => (
                      <option value={x} key={x}>
                        {t[x]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t.name}
                  <input name="name" required maxLength={100} autoComplete="name" />
                </label>
                <label>
                  {t.phone}
                  <input name="phone" type="tel" required maxLength={25} autoComplete="tel" />
                </label>
                <label>
                  {t.email}
                  <input name="email" type="email" required maxLength={254} autoComplete="email" />
                </label>
              </>
            )}
            <p className="form-note">{t.privacy}</p>
            <div ref={container} />
            {[
              'shiftsRequired',
              'languagesRequired',
              'phoneInvalid',
              'verification',
              'referralInvalid',
              'referralUnavailable',
            ].includes(state) && (
              <p className="form-error" role="alert">
                {t[state]}
              </p>
            )}
            {state === 'limited' && (
              <p className="form-error" role="alert">
                {lang === 'es'
                  ? 'Se alcanzó el límite de solicitudes. Vuelve a intentarlo más tarde.'
                  : 'The application limit has been reached. Please try again later.'}
              </p>
            )}
            {state === 'error' && (
              <p className="form-error" role="alert">
                {t.error}
              </p>
            )}
            {state === 'conflict' && (
              <>
                <p className="form-error" role="alert">
                  {t.conflict}
                </p>
                <button
                  type="button"
                  className="btn light"
                  onClick={() => {
                    clearRequestId(sessionStore(), kind, requestId.current);
                    window.location.reload();
                  }}
                >
                  {t.startNew}
                </button>
              </>
            )}
            {!(previewOnly && reviewData) && <button className="btn dark public-submit" disabled={state === 'sending' || state === 'conflict'}>
              {state === 'sending'
                ? t.sending
                : kind === 'application'
                  ? reviewData
                    ? t.sendApplication
                    : t.reviewApplication
                  : t.sendQuote}
            </button>}
          </form>
        )}
      </div>
      {siteKey && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onReady={() => setScriptReady(true)}
        />
      )}
    </>
  );
}

function HiringNotice({ lang, contact }) {
  const es = lang === 'es';
  return (
    <aside className="hiring-notice" aria-label={es ? 'Privacidad de tu solicitud' : 'Application privacy'}>
      <strong>{es ? 'Antes de enviar tu solicitud' : 'Before you apply'}</strong>
      <p>
        {es
          ? 'LCJ guardará tus respuestas en su bandeja privada de contratación. El propietario puede llamarte para hablar de tu solicitud. No incluyas tu dirección exacta, identificación, datos bancarios ni información médica.'
          : 'LCJ will save your answers in its private hiring inbox. The owner may call you about your application. Do not include your street address, ID numbers, banking details or medical information.'}
      </p>
      <details>
        <summary>{es ? 'Privacidad y contacto' : 'Privacy and contact'}</summary>
        <p>
          {es
            ? 'El sitio usa Supabase para guardar las solicitudes y Cloudflare Turnstile para verificar los envíos. No enviamos mensajes de texto automáticos. Para consultar, corregir o solicitar la eliminación de tus datos, escribe a '
            : 'The site uses Supabase to store applications and Cloudflare Turnstile to verify submissions. We do not send automated texts. To ask about, correct or request deletion of your information, email '}
          <a href={`mailto:${contact}`}>{contact}</a>.
        </p>
      </details>
    </aside>
  );
}
