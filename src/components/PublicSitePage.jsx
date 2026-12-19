import Link from 'next/link';
import LandingPageFooter from './LandingPageFooter';
import './public-site-page.css';

export default function PublicSitePage({ label, title, intro, pageIntro, wide = false, compactIntro = false, children }) {
  return (
    <div className="public-site-page">
      <header className="public-site-header">
        <nav className="public-site-frame public-site-nav" aria-label="Main navigation">
          <Link className="public-site-brand" href="/" aria-label="VikaTech home">
            <img src="/vikatech_logo.png" alt="VikaTech" width="144" height="48" />
          </Link>
          <div className="public-site-nav-actions">
            <Link className="public-site-sign-in" href="/login">Sign in</Link>
            <Link className="public-site-button" href="/contact-sales">Contact sales</Link>
          </div>
        </nav>
      </header>

      <main className={'public-site-frame public-site-main' + (wide ? '' : ' public-site-reading') + (compactIntro ? ' pt-[clamp(2rem,5vw,4.5rem)]!' : '')}>
        {pageIntro ?? (
          <div className={compactIntro ? 'public-site-intro mb-7! md:mb-9! [&>h1]:text-[clamp(2.5rem,5.5vw,4.5rem)]!' : 'public-site-intro'}>
            <p className="public-site-label">{label}</p>
            <h1>{title}</h1>
            <p className="public-site-intro-copy">{intro}</p>
          </div>
        )}
        {children}
      </main>

      <div className="public-site-footer"><LandingPageFooter /></div>
    </div>
  );
}
