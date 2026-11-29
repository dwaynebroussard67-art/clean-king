import Link from 'next/link';
import PublicHeader from '../public/header';
import { Guide } from '../public/bubbles-widget';
import { publicPath } from '../../lib/brand.mjs';
export const metadata = { title: 'Ask Bubbles · Site help' };
export default async function SiteHelp({ searchParams }) {
  const es = (await searchParams)?.lang === 'es',
    lang = es ? 'es' : 'en';
  return (
    <div className="public-page" lang={lang}>
      <PublicHeader current="bubbles" lang={lang} />
      <main className="public-main">
        <div className="public-card bub-guide">
          <Link href={publicPath('/', lang)}>← {es ? 'Inicio' : 'Home'}</Link>
          <div className="mini-label">{es ? 'AYUDA DEL SITIO' : 'SITE HELP'}</div>
          <h1>{es ? 'Pregúntale a Bubbles.' : 'Ask Bubbles.'}</h1>
          <Guide key={lang} lang={lang} />
        </div>
      </main>
    </div>
  );
}
