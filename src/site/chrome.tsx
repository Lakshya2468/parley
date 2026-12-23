// The site's shell: sticky header with mega menu, mobile drawer, footer sitemap.
import { Fragment, type ReactNode } from "react";
import { MENU, FOOTER } from "./nav";
import { primaryAction, type SiteState } from "./types";

const Svg = ({ size = 20, children }: { size?: number; children: ReactNode }) => (
  <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
export const ICON = {
  chevron: <Svg size={16}><path d="m6 9 6 6 6-6" /></Svg>,
  menu: <Svg><path d="M4 7h16M4 12h16M4 17h16" /></Svg>,
  close: <Svg><path d="M18 6 6 18M6 6l12 12" /></Svg>,
  arrow: <Svg size={18}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>,
  sun: <Svg><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></Svg>,
  moon: <Svg><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></Svg>,
};

// The same file as the favicon and the dashboard mark.
export const Mark = ({ size = 28 }: { size?: number }) => <img className="mark" src="/favicon.svg" width={size} height={size} alt="" />;

export function SiteHeader({ path, section, state }: { path: string; section?: string; state: SiteState }) {
  const act = primaryAction(state);
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      {path === "/" && <a className="announce" href="/product/promises">New: Promises. <span>Beyond remembers what you told your customers</span></a>}
      <header className="site-header" data-header>
        <div className="container header-row">
          <a className="wordmark" href="/" aria-label="Beyond home"><Mark /><span>Beyond</span></a>
          <nav className="primary-nav" aria-label="Main">
            <ul className="nav-list">
              {MENU.map((item) => item.href ? (
                <li className="nav-item" key={item.id}><a className="nav-link" href={item.href} aria-current={path === item.href ? "page" : undefined}>{item.label}</a></li>
              ) : (
                <li className="nav-item has-mega" key={item.id}>
                  <button className="nav-link" type="button" aria-expanded="false" aria-controls={`mega-${item.id}`} aria-current={section === item.id ? "true" : undefined}>{item.label}{ICON.chevron}</button>
                  <div className="mega" id={`mega-${item.id}`} data-mega>
                    <div className="container mega-inner">
                      {(item.groups ?? []).map((g, gi) => (
                        <div className="mega-group" key={g.title}>
                          <p className="mega-title" id={`m-${item.id}-${gi}`}>{g.title}</p>
                          <ul aria-labelledby={`m-${item.id}-${gi}`}>
                            {g.links.map((l) => <li key={l.href + l.label}><a href={l.href}><span className="mega-label">{l.label}</span><span className="mega-note">{l.note}</span></a></li>)}
                          </ul>
                        </div>
                      ))}
                      {item.feature && <a className="mega-feature stock" href={item.feature.href}><span className="mega-label">{item.feature.label}</span><span className="mega-note">{item.feature.note}</span></a>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </nav>
          <div className="header-actions">
            <button className="icon-btn" type="button" data-mode-toggle aria-label="Switch to dark theme"><span className="when-light">{ICON.moon}</span><span className="when-dark">{ICON.sun}</span></button>
            {state.user
              ? <a className="nav-quiet nav-account" href="/app" aria-label={`Signed in as ${state.user.name}. Open dashboard`}><span className="avatar" aria-hidden="true">{(state.user.name || "?").trim().charAt(0).toUpperCase()}</span></a>
              : <a className="nav-quiet" href="/login">Sign in</a>}
            <a className="btn btn--card btn--nav" href={act.href}>{act.label}</a>
            <a className="icon-btn menu-btn" href="#sitemap" data-drawer-open aria-label="Open menu" aria-haspopup="dialog">{ICON.menu}</a>
          </div>
        </div>
      </header>
      <dialog className="drawer" data-drawer aria-label="Menu">
        <div className="drawer-head"><a className="wordmark" href="/" aria-label="Beyond home"><Mark /><span>Beyond</span></a><button className="icon-btn" type="button" data-drawer-close aria-label="Close menu">{ICON.close}</button></div>
        <nav className="drawer-nav" aria-label="Mobile">
          {MENU.map((item) => item.href ? (
            <a className="drawer-link" href={item.href} key={item.id}>{item.label}</a>
          ) : (
            <details className="drawer-group" key={item.id}>
              <summary>{item.label}{ICON.chevron}</summary>
              {(item.groups ?? []).map((g) => (
                <Fragment key={g.title}>
                  <p className="mega-title">{g.title}</p>
                  <ul>{g.links.map((l) => <li key={l.href + l.label}><a href={l.href}>{l.label}</a></li>)}</ul>
                </Fragment>
              ))}
              {item.feature && <ul><li><a href={item.feature.href}>{item.feature.label}</a></li></ul>}
            </details>
          ))}
        </nav>
        <div className="drawer-foot">
          {!state.user && <a className="btn btn--card" href="/login">Sign in</a>}
          <a className="btn btn--ink" href={act.href}>{act.label}</a>
        </div>
      </dialog>
    </>
  );
}

export function SiteFooter({ state }: { state: SiteState }) {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer" id="sitemap">
      <div className="container">
        <div className="footer-mast">
          <a className="footer-word" href="/" aria-label="Beyond home">Beyond</a>
          <p className="footer-line">AI support that answers, acts, and keeps its word.</p>
        </div>
        <nav className="footer-map" aria-label="Sitemap">
          {FOOTER.map((col, i) => (
            <div key={col.title}>
              <p className="footer-title" id={`f-${i}`}>{col.title}</p>
              <ul aria-labelledby={`f-${i}`}>{col.links.map(([h, l]) => <li key={h}><a href={h}>{l}</a></li>)}</ul>
            </div>
          ))}
        </nav>
        <div className="footer-base">
          <p>© {year} Beyond</p>
          <p>{state.user ? <>Signed in as {state.user.email || state.user.name}. <a href="/app">Open dashboard</a></> : <a href="/login">Sign in</a>}</p>
          <button className="link-btn" type="button" data-mode-toggle aria-label="Switch to dark theme"><span className="when-light">Dark theme</span><span className="when-dark">Light theme</span></button>
        </div>
      </div>
    </footer>
  );
}
