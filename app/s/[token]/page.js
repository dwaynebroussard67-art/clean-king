import { redirect } from 'next/navigation';
// Proxy exchanges the printed path for a short-lived, signed hash cookie before auth redirects.
// GET never records completion. If the exchange is unavailable the worker must scan again.
export const dynamic = 'force-dynamic';
export default function AreaLink() {
  redirect('/crew/scan');
}
