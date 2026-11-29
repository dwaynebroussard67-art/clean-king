'use client';

import { useEffect, useRef, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { answer } from '../../lib/public-assistant/engine.mjs';
import { publicPath } from '../../lib/brand.mjs';
import './bubbles.css';

const labels = {
  en: {
    open: 'Ask Bubbles',
    title: 'Bubbles · Site help',
    close: 'Close chat',
    checking: 'Checking AI availability…',
    intro: 'Have a question about cleaning services, a quote, or joining the crew?',
    live: 'AI site guide',
    offline: 'Offline guide · not AI',
    note: 'Send shares your question and up to four recent messages with our AI provider. Do not enter contact details, invitation codes or other private information.',
    local: 'Answers come from a short guide in this tab. Your questions are not sent anywhere.',
    goLocal: 'Use offline guide instead',
    question: 'Your question for Bubbles',
    send: 'Send',
    wait: 'Waiting for Bubbles…',
    you: 'You',
    limited: 'The AI chat limit has been reached.',
    failed: 'No AI reply was received. Try again, or use the offline guide.',
    privacy: 'Leave private details and keys out of chat.',
    apply: 'Careers',
    quote: 'Plan a quote',
    invites: 'Employee invitations',
    owner: 'Owner dashboard',
    log: 'Conversation',
    ai: 'AI reply',
    referral:
      'You can apply without a code. If an approved employee refers you, they create a one-use invitation under Employee invitations and share it with you privately.',
  },
  es: {
    open: 'Pregúntale a Bubbles',
    title: 'Bubbles · Ayuda del sitio',
    close: 'Cerrar chat',
    checking: 'Comprobando la disponibilidad de IA…',
    intro: '¿Tienes preguntas sobre limpieza, cotizaciones o cómo unirte al equipo?',
    live: 'Guía con IA',
    offline: 'Guía sin conexión · sin IA',
    note: 'Al enviar, tu pregunta y hasta cuatro mensajes recientes se comparten con el proveedor de IA. No incluyas datos de contacto, códigos de invitación ni información privada.',
    local: 'Las respuestas vienen de una guía en esta pestaña. Tus preguntas no se envían.',
    goLocal: 'Usar la guía sin conexión',
    question: 'Tu pregunta para Bubbles',
    send: 'Enviar',
    wait: 'Esperando a Bubbles…',
    you: 'Tú',
    limited: 'Se alcanzó el límite del chat con IA.',
    failed: 'No se recibió respuesta de la IA. Inténtalo de nuevo o usa la guía sin conexión.',
    privacy: 'No incluyas claves ni datos privados en el chat.',
    apply: 'Empleo',
    quote: 'Planear una cotización',
    invites: 'Invitaciones de empleados',
    owner: 'Panel del propietario',
    log: 'Conversación',
    ai: 'Respuesta de IA',
    referral:
      'Puedes solicitar empleo sin un código. Si un empleado autorizado te recomienda, crea una invitación de un solo uso en Invitaciones de empleados y la comparte contigo en privado.',
  },
};

export function Guide({ lang }) {
  const t = labels[lang];
  const [mode, setMode] = useState('checking'),
    [turns, setTurns] = useState([]),
    [draft, setDraft] = useState(''),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const active = useRef(null),
    input = useRef(null);
  useEffect(() => {
    let mounted = true;
    fetch('/api/bubbles/status', {
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => {
        if (mounted) setMode(v?.live === true ? 'ai' : 'offline');
      })
      .catch(() => {
        if (mounted) setMode('offline');
      });
    return () => {
      mounted = false;
      active.current?.abort();
      active.current = null;
    };
  }, []);
  async function send(e) {
    e.preventDefault();
    const message = draft.trim();
    if (!message || active.current || mode === 'checking') return;
    let turn;
    if (mode === 'offline') {
      const result = answer(message, { lang });
      turn = {
        question: message,
        reply:
          result.kind !== 'refusal' &&
          /\b(referral|reference key|invitation|recomendaci[oó]n|invitaci[oó]n)\b/i.test(message)
            ? t.referral
            : result.text,
        label: t.offline,
      };
    } else {
      const ctrl = new AbortController();
      active.current = ctrl;
      setBusy(true);
      setProblem('');
      const timer = setTimeout(() => ctrl.abort(), 25000);
      try {
        const history = turns
          .filter((x) => x.ai)
          .slice(-2)
          .flatMap((x) => [
            { role: 'user', text: x.question.slice(0, 500) },
            { role: 'assistant', text: x.reply.slice(0, 500) },
          ]);
        const r = await fetch('/api/bubbles', {
          method: 'POST',
          mode: 'same-origin',
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language: lang, message, history }),
        });
        const data = await r.json();
        if (active.current !== ctrl) return;
        if (!r.ok || data?.meta?.tier !== 'ai' || typeof data?.answer !== 'string' || !data.answer.trim()) {
          setProblem(r.status === 429 ? t.limited : data?.error === 'private_input' ? t.privacy : t.failed);
          return;
        }
        turn = { question: message, reply: data.answer, label: `${t.ai} · ${data.meta.model}`, ai: true };
      } catch {
        if (active.current === ctrl) setProblem(t.failed);
        return;
      } finally {
        clearTimeout(timer);
        if (active.current === ctrl) {
          active.current = null;
          setBusy(false);
        }
      }
    }
    setTurns((old) => [...old.slice(-9), turn]);
    setDraft('');
    input.current?.focus();
  }
  return (
    <>
      <p>{t.intro}</p>
      <strong className="bub-mode">
        {mode === 'checking' ? t.checking : mode === 'ai' ? t.live : t.offline}
      </strong>
      <p className="bub-notice">{mode === 'ai' ? t.note : mode === 'offline' ? t.local : ''}</p>
      <nav className="bub-links" aria-label={lang === 'es' ? 'Ayuda rápida' : 'Quick help'}>
        {[
          ['/apply', t.apply],
          ['/quote', t.quote],
          ['/crew/referrals', t.invites],
        ].map(([href, text]) => (
          <a key={href} href={publicPath(href, lang)}>
            {text}
          </a>
        ))}
      </nav>
      <div className="bub-log" role="log" aria-label={t.log} aria-live="polite">
        {turns.map((x, i) => (
          <section key={i}>
            <b>{t.you}</b>
            <p>{x.question}</p>
            <b>{x.label}</b>
            <p>{x.reply}</p>
          </section>
        ))}
      </div>
      {problem && (
        <p role="alert" className="form-error">
          {problem}
        </p>
      )}
      <form method="dialog" className="public-form" onSubmit={send}>
        <label>
          {t.question}
          <input
            ref={input}
            value={draft}
            autoComplete="off"
            maxLength={mode === 'ai' ? 500 : 200}
            disabled={mode === 'checking'}
            readOnly={busy}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <button className="btn dark" disabled={!draft.trim() || busy || mode === 'checking'}>
          {busy ? t.wait : t.send}
        </button>
      </form>
      {mode === 'ai' && (
        <button
          className="bub-text"
          type="button"
          disabled={busy}
          onClick={() => {
            setMode('offline');
            setProblem('');
            setDraft('');
            setTurns([]);
          }}
        >
          {t.goLocal}
        </button>
      )}
      <a className="bub-owner" href="/owner/assistant">
        {t.owner}
      </a>
    </>
  );
}
export default function BubblesWidget({ lang = 'en' }) {
  const dialog = useRef(null),
    trigger = useRef(null),
    [open, setOpen] = useState(false),
    t = labels[lang];
  return (
    <div className="bub-guide" lang={lang}>
      <button
        ref={trigger}
        type="button"
        className="bub-launch"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current.showModal();
          setOpen(true);
        }}
      >
        <MessageCircle size={19} aria-hidden="true" />
        {t.open}
      </button>
      <dialog
        ref={dialog}
        aria-label={t.title}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
      >
        <div className="bub-heading">
          <h2>{t.title}</h2>
          <button type="button" aria-label={t.close} onClick={() => dialog.current.close()}>
            <X aria-hidden="true" />
          </button>
        </div>
        {open && <Guide key={lang} lang={lang} />}
      </dialog>
    </div>
  );
}
