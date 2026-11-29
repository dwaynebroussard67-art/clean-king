import Link from 'next/link';
export default function NotFound() {
  return (
    <main className="public-main">
      <h1>Page not found / Página no encontrada</h1>
      <Link href="/">Return home / Volver al inicio</Link>
    </main>
  );
}
