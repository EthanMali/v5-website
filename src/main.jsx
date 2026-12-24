import "@fontsource/overpass/latin-400.css";
import "@fontsource/overpass/latin-600.css";
import "@fontsource/overpass-mono/latin-400.css";
import "@fontsource/overpass-mono/latin-600.css";
import "./styles.css";
import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "./Shell.jsx";
import Gallery from "./Gallery.jsx";
import { Business, Experience, Home, Projects } from "./pages.jsx";

const NewYear = lazy(() => import("./NewYear.jsx"));
const Schedule = lazy(() => import("./Schedule.jsx"));
const ClientProject = lazy(() => import("./ClientProject.jsx"));
const Sign = lazy(() => import("./Sign.jsx"));
const Terminal = lazy(() => import("./Terminal.jsx"));
const Admin = lazy(() => import("./Admin.jsx"));

const TITLES = { "/experience": "Experience", "/projects": "Projects", "/business": "Business", "/gallery": "Gallery", "/new-year": "New Year", "/admin": "Admin" };

function PageChange() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const name = pathname.startsWith("/schedule") ? "Schedule" : pathname.startsWith("/project/") ? "Your project" : pathname.startsWith("/sign/") ? "Sign document" : TITLES[pathname];
    document.title = name ? `${name} | Ethan Malimon` : "Ethan Malimon | Portfolio";
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

function TerminalHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const onKey = (e) => {
      if (e.key !== "`" || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, textarea, select, dialog") || location.pathname.startsWith("/admin")) return;
      e.preventDefault();
      show();
    };
    addEventListener("open-terminal", show);
    addEventListener("keydown", onKey);
    return () => { removeEventListener("open-terminal", show); removeEventListener("keydown", onKey); };
  }, []);
  return open && <Suspense fallback={null}><Terminal onClose={() => setOpen(false)} /></Suspense>;
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <PageChange />
      <TerminalHost />
      <Suspense fallback={<p className="loading">Loading…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/experience" element={<Experience />} />
          <Route path="/projects" element={<Projects />} />
          {/* Hidden for now. To bring it back, use <HandsOn /> from pages.jsx here and add it to PAGES in Shell.jsx. */}
          <Route path="/hands-on" element={<Navigate to="/" replace />} />
          <Route path="/business" element={<Business />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="/new-year" element={<NewYear />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/schedule/:token" element={<Schedule />} />
          <Route path="/project/:token" element={<ClientProject />} />
          <Route path="/sign/:token" element={<Sign />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Shell><section className="notice"><h1>Page not found</h1><p>No route to this address.</p><Link className="btn" to="/">Go home</Link></section></Shell>} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);
