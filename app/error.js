'use client';
export default function ErrorPage({ reset, unstable_retry }) {
  return (
    <main className="public-main">
      <h1>Something went wrong / Hubo un problema</h1>
      <p>No result could be confirmed. / No se pudo confirmar el resultado.</p>
      <button className="btn dark" onClick={() => (unstable_retry || reset)?.()}>
        Try again / Intentar otra vez
      </button>{' '}
      · <a href="/">Home / Inicio</a>
    </main>
  );
}
