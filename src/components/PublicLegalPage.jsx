import Link from 'next/link';
import PublicSitePage from './PublicSitePage';

export default function PublicLegalPage({ title, intro, sections, relatedHref, relatedLabel }) {
  return (
    <PublicSitePage label="Legal" title={title} intro={intro}>
      <article className="public-article">
        {sections.map(({ title: heading, description }) => (
          <section key={heading}>
            <h2>{heading}</h2>
            <p>{description}</p>
          </section>
        ))}
      </article>
      <p className="public-site-next"><Link href={relatedHref}>{relatedLabel}</Link></p>
    </PublicSitePage>
  );
}
