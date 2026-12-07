import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { getActivityCategoryTone } from "@/lib/activity-category-styles";
import { bodyParagraphs, type SitePage, type SitePageNode } from "@/lib/site/page-tree";
import type { PublicActivity, PublicClub, PublicSchool } from "@/lib/site/school-site";
import { siteCoverUrl } from "@/lib/site/site-cover";
import { brandPalette, identityImageUrl, schoolDisplayName, schoolInitials } from "@/lib/site/school-identity";

export type SiteLabels = {
  about: string;
  address: string;
  appName: string;
  clubs: string;
  contact: string;
  email: string;
  facebook: string;
  founded: string | null;
  home: string;
  noPages: string;
  official: string;
  phone: string;
  poweredBy: string;
  principal: string;
  signIn: string;
  upcoming: string;
  website: string;
};

export type ActivityWhen = { day: string; month: string; time: string };

// The school's colour as CSS variables on the whole site.
export function siteBrandStyle(school: PublicSchool) {
  const palette = brandPalette(school.brand_color);

  return { "--sb": palette.base, "--sb-dark": palette.dark, "--sb-ink": palette.ink } as CSSProperties;
}

// The crest: the school's own logo, or its initials on its colour.
export function SchoolCrest({ className = "", school }: { className?: string; school: PublicSchool }) {
  const logo = identityImageUrl(school.slug, "logo", school.logo_path);

  return (
    <span aria-hidden="true" className={`site-crest ${className}`} data-logo={logo ? "true" : undefined}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- served by our own route
        <img alt="" src={logo} />
      ) : (
        schoolInitials(schoolDisplayName(school))
      )}
    </span>
  );
}

export function OfficialBadge({ label }: { label: string }) {
  return (
    <span className="site-official">
      <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" viewBox="0 0 24 24">
        <path d="M12 2.5 14.6 5l3.5-.4.6 3.5 3 1.9-1.5 3.2 1.5 3.2-3 1.9-.6 3.5-3.5-.4L12 23.9 9.4 21.4l-3.5.4-.6-3.5-3-1.9 1.5-3.2-1.5-3.2 3-1.9.6-3.5 3.5.4z" />
        <path d="m8.5 12.5 2.4 2.4 4.8-5" />
      </svg>
      {label}
    </span>
  );
}

// The public school site. These components only draw what they are given, so
// they hold no queries: the route files load published content and pass it in.
// Layout: a utility bar and a main menu, the page, then a footer with the
// school's contact details and every section, like an official school site.
export function SiteFrame({
  children,
  labels,
  school,
  tree,
}: {
  children: ReactNode;
  labels: SiteLabels;
  school: PublicSchool;
  tree: SitePageNode[];
}) {
  const base = `/s/${school.slug}`;
  const name = schoolDisplayName(school);
  type ContactItem = { external?: boolean; href?: string; label: string; value: string };
  const contact = ([
    school.address ? { label: labels.address, value: school.address } : null,
    school.phone ? { href: `tel:${school.phone.replace(/[^\d+]/g, "")}`, label: labels.phone, value: school.phone } : null,
    school.email ? { href: `mailto:${school.email}`, label: labels.email, value: school.email } : null,
    school.website_url ? { external: true, href: school.website_url, label: labels.website, value: hostOf(school.website_url) } : null,
    school.facebook_url ? { external: true, href: school.facebook_url, label: labels.facebook, value: "Facebook" } : null,
    school.principal_name ? { label: labels.principal, value: school.principal_name } : null,
  ] as Array<ContactItem | null>).filter((item): item is ContactItem => Boolean(item));

  return (
    <div className="site-shell" style={siteBrandStyle(school)}>
      <div className="site-utility">
        <div className="site-utility-inner">
          <span className="site-utility-info">
            {school.partnered_at ? <OfficialBadge label={labels.official} /> : null}
            {school.phone ? <span className="site-utility-hide">{school.phone}</span> : null}
            {school.email ? <span className="site-utility-hide">{school.email}</span> : null}
          </span>
          <Link href={`/login?school=${school.slug}`} prefetch={false}>
            {labels.signIn} →
          </Link>
        </div>
      </div>
      <header className="site-header">
        <div className="site-header-inner">
          <Link className="site-brand" href={base} prefetch={false}>
            <SchoolCrest school={school} />
            <span className="min-w-0">
              <span className="site-brand-name">{name}</span>
              {school.motto ? <span className="site-brand-motto">{school.motto}</span> : null}
            </span>
          </Link>
          <nav aria-label={name} className="site-nav">
            <Link className="site-nav-link" href={base} prefetch={false}>
              {labels.home}
            </Link>
            {tree.map((page) =>
              page.children.length ? (
                <details className="site-nav-group" key={page.id}>
                  <summary className="site-nav-link">
                    {page.title}
                    <Chevron />
                  </summary>
                  <div className="site-nav-menu">
                    <Link href={`${base}/${page.slug}`} prefetch={false}>
                      {page.title}
                    </Link>
                    {page.children.map((child) => (
                      <Link href={`${base}/${child.slug}`} key={child.id} prefetch={false}>
                        {child.title}
                      </Link>
                    ))}
                  </div>
                </details>
              ) : (
                <Link className="site-nav-link" href={`${base}/${page.slug}`} key={page.id} prefetch={false}>
                  {page.title}
                </Link>
              ),
            )}
          </nav>
        </div>
      </header>

      <main className="site-main">{children}</main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <div className="site-footer-top">
            <div className="site-footer-brand">
              <SchoolCrest className="site-crest-lg" school={school} />
              <div className="min-w-0">
                <p className="site-footer-name">{name}</p>
                {school.motto ? <p className="site-footer-motto">{school.motto}</p> : null}
                {labels.founded ? <p className="site-footer-motto">{labels.founded}</p> : null}
                {school.partnered_at ? <OfficialBadge label={labels.official} /> : null}
              </div>
            </div>
            {contact.length ? (
              <dl className="site-footer-contact" aria-label={labels.contact}>
                {contact.map((item) => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>
                      {item.href ? (
                        <a href={item.href} rel={item.external ? "noopener noreferrer" : undefined} target={item.external ? "_blank" : undefined}>
                          {item.value}
                        </a>
                      ) : (
                        item.value
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
          {tree.length ? (
            <div className="site-footer-cols">
              {tree.map((page) => (
                <div key={page.id}>
                  <Link className="site-footer-head" href={`${base}/${page.slug}`} prefetch={false}>
                    {page.title}
                  </Link>
                  {page.children.map((child) => (
                    <Link href={`${base}/${child.slug}`} key={child.id} prefetch={false}>
                      {child.title}
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <div className="site-footer-base">
          © {new Date().getFullYear()} {name} · {labels.poweredBy}
        </div>
      </footer>
    </div>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function SiteHome({
  activities,
  clubs,
  labels,
  school,
  tree,
  when,
}: {
  activities: PublicActivity[];
  clubs: PublicClub[];
  labels: SiteLabels;
  school: PublicSchool;
  tree: SitePageNode[];
  when: (activity: PublicActivity) => ActivityWhen;
}) {
  const schoolSlug = school.slug;
  const base = `/s/${schoolSlug}`;
  const hero = identityImageUrl(school.slug, "hero", school.hero_path);
  const next = activities[0];
  const nextWhen = next ? when(next) : null;

  return (
    <>
      <section className="site-hero" data-photo={hero ? "true" : undefined}>
        {hero ? (
          // eslint-disable-next-line @next/next/no-img-element -- served by our own route
          <img alt="" className="site-hero-photo" fetchPriority="high" src={hero} />
        ) : null}
        <div className="site-hero-text">
          {school.partnered_at ? <OfficialBadge label={labels.official} /> : null}
          <h1>{schoolDisplayName(school)}</h1>
          {school.motto ? <p className="site-hero-motto">{school.motto}</p> : null}
          {labels.founded || school.province ? (
            <p className="site-hero-meta">{[labels.founded, school.province].filter(Boolean).join(" · ")}</p>
          ) : null}
        </div>
        {next && nextWhen ? (
          <div className="site-hero-next">
            <span className="site-hero-next-label">{labels.upcoming}</span>
            <div className="site-hero-next-row">
              <DateTile when={nextWhen} />
              <div className="min-w-0">
                <p className="site-hero-next-title">{next.title}</p>
                <p className="site-hero-next-meta">
                  {nextWhen.time}
                  {next.location ? ` · ${next.location}` : ""}
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {tree.length ? (
        <section className="site-cards">
          {tree.map((page, index) => {
            const cover = siteCoverUrl(schoolSlug, page.slug, page.cover_path);

            return (
              <Link className="site-card" href={`${base}/${page.slug}`} key={page.id} prefetch={false}>
                <span className="site-card-media" data-n={index % 5}>
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element -- served by our own cover route
                    <img alt="" loading={index < 3 ? "eager" : "lazy"} src={cover} />
                  ) : (
                    <span aria-hidden="true" className="site-card-glyph">
                      <SectionIcon index={index} />
                    </span>
                  )}
                </span>
                <span className="site-card-body">
                  <span className="site-tile-title">{page.title}</span>
                  {page.children.length ? (
                    <span className="site-tile-sub line-clamp-2">
                      {page.children.map((child) => child.title).join(" · ")}
                    </span>
                  ) : null}
                </span>
              </Link>
            );
          })}
        </section>
      ) : (
        <p className="site-empty">{labels.noPages}</p>
      )}

      {activities.length || clubs.length ? (
        <div className="site-columns">
          {activities.length ? (
            <section>
              <h2 className="site-h2">{labels.upcoming}</h2>
              <ul className="site-list">
                {activities.map((activity) => {
                  const activityWhen = when(activity);

                  return (
                    <li className="site-event" key={activity.id}>
                      <DateTile when={activityWhen} />
                      <div className="min-w-0">
                        <p className="site-list-title">{activity.title}</p>
                        <p className="site-list-meta">
                          {activityWhen.time}
                          {activity.location ? ` · ${activity.location}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          {clubs.length ? (
            <section>
              <h2 className="site-h2">{labels.clubs}</h2>
              <ul className="site-chips">
                {clubs.map((club) => (
                  <li className="site-chip" data-category-tone={getActivityCategoryTone(club.category)} key={club.id}>
                    {club.name}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function SitePageView({
  childPages,
  page,
  parent,
  schoolSlug,
  siblings,
}: {
  childPages: SitePage[];
  page: SitePage;
  parent: SitePage | null;
  schoolSlug: string;
  siblings: SitePage[];
}) {
  const base = `/s/${schoolSlug}`;
  const paragraphs = bodyParagraphs(page.body);
  const sectionRoot = parent ?? page;
  const sectionPages = parent ? siblings : childPages;
  const cover = siteCoverUrl(schoolSlug, page.slug, page.cover_path);

  return (
    <>
      <section
        className="site-pagehead"
        data-cover={cover ? "true" : undefined}
        style={cover ? { backgroundImage: `linear-gradient(135deg, color-mix(in srgb, var(--sb-dark) 90%, transparent), color-mix(in srgb, var(--sb) 55%, transparent)), url("${cover}")` } : undefined}
      >
        {parent ? (
          <Link className="site-crumb" href={`${base}/${parent.slug}`} prefetch={false}>
            ← {parent.title}
          </Link>
        ) : null}
        <h1>{page.title}</h1>
      </section>
      <div className="site-page-grid">
        <article className="site-article">
          {paragraphs.map((paragraph, index) => (
            <p className="whitespace-pre-line" key={index}>
              {paragraph}
            </p>
          ))}
          {!parent && childPages.length ? (
            <div className="site-tiles">
              {childPages.map((child) => (
                <Link className="site-tile" href={`${base}/${child.slug}`} key={child.id} prefetch={false}>
                  <span className="site-tile-title">{child.title}</span>
                  <span aria-hidden="true" className="site-tile-arrow">
                    →
                  </span>
                </Link>
              ))}
            </div>
          ) : null}
        </article>
        {sectionPages.length ? (
          <aside className="site-sidenav">
            <Link
              aria-current={sectionRoot.id === page.id ? "page" : undefined}
              className="site-sidenav-head"
              href={`${base}/${sectionRoot.slug}`}
              prefetch={false}
            >
              {sectionRoot.title}
            </Link>
            {sectionPages.map((sectionPage) => (
              <Link
                aria-current={sectionPage.id === page.id ? "page" : undefined}
                href={`${base}/${sectionPage.slug}`}
                key={sectionPage.id}
                prefetch={false}
              >
                {sectionPage.title}
              </Link>
            ))}
          </aside>
        ) : null}
      </div>
    </>
  );
}

function DateTile({ when }: { when: ActivityWhen }) {
  return (
    <span aria-hidden="true" className="cl-dtile">
      <span>{when.month}</span>
      <b>{when.day}</b>
    </span>
  );
}

function Chevron() {
  return (
    <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

const SECTION_ICONS = [
  ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 21c.8-4 4-6 8-6s7.2 2 8 6"],
  ["M3 21h18", "M5 21V8l7-5 7 5v13", "M9 21v-6h6v6"],
  ["M5 4h11a2 2 0 0 1 2 2v13a1 1 0 0 0 2 0V8", "M5 4a1 1 0 0 0-1 1v13a2 2 0 0 0 2 2h13", "M8 8h6M8 12h6M8 16h4"],
  ["M8 21h8M12 17v4", "M7 4h10v5a5 5 0 0 1-10 0z", "M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"],
  ["M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M3 9h18M8 2v4M16 2v4"],
];

function SectionIcon({ index }: { index: number }) {
  return (
    <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      {SECTION_ICONS[index % SECTION_ICONS.length].map((d) => (
        <path d={d} key={d} />
      ))}
    </svg>
  );
}
