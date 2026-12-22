import { Link, NavLink, useLocation } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { inSeason } from "./newyear.js";

export const EMAIL = "ethan.mali.1120@gmail.com";
export const YEAR = new Date().getFullYear();
const PAGES = [["/", "Work"], ["/experience", "Experience"], ["/projects", "Projects"], ["/business", "Business"], ["/gallery", "Gallery"]];

/** The terminal lives in main.jsx, above the pages, so it stays put when the page changes. */
export const openTerminal = () => dispatchEvent(new Event("open-terminal"));

/** Every page is one sheet of the same drawing: header is the uplink, footer is the title block. */
export function Shell({ children, className = "" }) {
  const { pathname } = useLocation();
  const pages = inSeason(new Date()) ? [...PAGES, ["/new-year", "New Year"]] : PAGES;
  const sheet = pages.findIndex(([to]) => to === pathname) + 1;
  return (
    <div className={`page ${className}`}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <Link className="brand" to="/"><span>EM</span><strong>Ethan Malimon</strong></Link>
        <nav aria-label="Portfolio navigation">
          {pages.map(([to, label]) => <NavLink key={to} to={to} end>{label}</NavLink>)}
        </nav>
        <a className="talk" href={`mailto:${EMAIL}`}>Let's talk <ArrowUpRight size={16} aria-hidden /></a>
      </header>
      <main id="main">{children}</main>
      <footer className="block">
        <p className="joke">Yes, I made this website. The typos are handcrafted too.</p>
        <p>© {YEAR} Ethan Malimon</p>
        <p>Gresham, Oregon</p>
        <button onClick={openTerminal}>Terminal <kbd>`</kbd></button>
        {sheet > 0 && <p>Sheet {sheet} of {pages.length}</p>}
      </footer>
    </div>
  );
}
