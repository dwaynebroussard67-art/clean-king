'use client';
import { useEffect, useRef, useState } from 'react';
const reasons = {
  rejected_outside_window: 'Outside this area’s scheduled window. / Fuera del horario de esta área.',
  rejected_not_assigned: 'No current assignment here. / No tienes una asignación aquí ahora.',
  rejected_duplicate: 'Already recorded in the last 30 minutes. / Ya se registró en los últimos 30 minutos.',
  rejected_inactive:
    'Code unavailable. Scan the current label. / Código no disponible. Escanea la etiqueta actual.',
};
export default function ScannerClient({ pending = false }) {
  const [ready, setReady] = useState(pending),
    [camera, setCamera] = useState(false),
    [busy, setBusy] = useState(false),
    [geo, setGeo] = useState(false),
    [message, setMessage] = useState('');
  const video = useRef(null),
    stream = useRef(null),
    token = useRef(null),
    lock = useRef(false),
    generation = useRef(0);
  function stop() {
    generation.current++;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera(false);
  }
  useEffect(
    () => () => {
      generation.current++;
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  async function start() {
    stop();
    const gen = generation.current;
    setMessage('');
    try {
      if (!window.BarcodeDetector) throw Error();
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      if (gen !== generation.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = s;
      setCamera(true);
      video.current.srcObject = s;
      await video.current.play();
      const tick = async () => {
        if (generation.current !== gen) return;
        try {
          const [c] = await detector.detect(video.current);
          if (c) {
            const u = new URL(c.rawValue);
            const m = u.pathname.match(/^\/s\/([\w-]{43})$/);
            if (generation.current !== gen) return;
            if (u.origin === location.origin && m && !u.search && !u.hash) {
              token.current = m[1];
              setReady(true);
              stop();
              return;
            }
          }
        } catch {
          /* no valid frame */
        }
        if (generation.current === gen) requestAnimationFrame(tick);
      };
      tick();
    } catch {
      stop();
      setMessage(
        'Use your phone’s Camera app to open the printed QR. / Usa la cámara del teléfono para abrir el QR impreso.',
      );
    }
  }
  async function record() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const location =
        geo && navigator.geolocation
          ? await new Promise((resolve) =>
              navigator.geolocation.getCurrentPosition(
                ({ coords: c }) =>
                  resolve({
                    lat: +c.latitude.toFixed(3),
                    lng: +c.longitude.toFixed(3),
                    accuracy: Math.ceil(c.accuracy),
                  }),
                () => resolve(null),
                { enableHighAccuracy: false, maximumAge: 0, timeout: 7000 },
              ),
            )
          : null;
      const res = await fetch('/api/crew/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(token.current ? { token: token.current } : {}), location }),
        cache: 'no-store',
      });
      if (res.status === 401) {
        window.location.replace('/crew/login');
        return;
      }
      if (res.status === 429) {
        setMessage('Wait one minute, then retry. / Espera un minuto y vuelve a intentar.');
        return;
      }
      const r = await res.json();
      if (!res.ok) throw Error();
      setReady(false);
      token.current = null;
      setGeo(false);
      setMessage(
        r.result === 'accepted'
          ? `Recorded ✓ / Registrado ✓ — ${r.area}${r.cartConfirmed ? ' · Cart confirmed / Carrito confirmado' : ''}`
          : r.cartFirst
            ? 'Confirm the cart or supplies first. / Confirma primero el carrito o los suministros.'
            : reasons[r.result],
      );
    } catch {
      setMessage(
        'Unable to confirm. Scan the label again. / No se pudo confirmar. Escanea la etiqueta otra vez.',
      );
      setReady(false);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <div className="mini-label">LCJ · Crew / Equipo</div>
      <h1>Record completion / Registrar tarea</h1>
      <p>
        Scans are recorded with time and place while you are on shift. Sharing approximate location is
        optional, only at this scan. Rejected attempts are recorded too. We do not track your route. / Los
        escaneos registran hora y lugar durante tu turno. Compartir ubicación aproximada es opcional y solo
        para este escaneo. También se registran los intentos rechazados. No rastreamos tu recorrido.
      </p>
      <p role="status" className="scan-result">
        {message ||
          (ready
            ? 'Label ready / Etiqueta lista'
            : 'Scan the label where you finished. / Escanea la etiqueta donde terminaste.')}
      </p>
      <video
        ref={video}
        hidden={!camera}
        muted
        playsInline
        style={{ width: '100%' }}
        aria-label="Camera / Cámara"
      />
      {ready ? (
        <div className="public-form">
          <label>
            <input type="checkbox" checked={geo} onChange={(e) => setGeo(e.target.checked)} /> Share
            approximate location for this scan / Compartir ubicación aproximada para este escaneo
          </label>
          <button className="btn dark" disabled={busy} onClick={record}>
            Record completed area / Registrar área terminada
          </button>
        </div>
      ) : (
        <button className="btn dark" onClick={camera ? stop : start}>
          {camera ? 'Stop camera / Detener cámara' : 'Scan area QR / Escanear QR'}
        </button>
      )}
      <p>
        Or open the QR with your phone’s Camera app. / También puedes abrir el QR con la cámara de tu
        teléfono.
      </p>
    </>
  );
}
