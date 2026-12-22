import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { inSeason, midnight, newYear, short } from "./newyear.js";
import { useNow } from "./useNow.js";

export function NewYearStrip() {
  const now = useNow();
  if (!inSeason(now)) return null;
  const year = newYear(now);
  const left = midnight(year) - now;
  return (
    <Link className="strip" to="/new-year">
      <span>{left > 0 ? <>{year} arrives in <b>{short(left)}</b></> : <>{year} is up. Happy New Year!</>}</span>
      <span>{left > 0 ? "Trace midnight around the world" : "See the route it took"} <ArrowRight size={16} aria-hidden /></span>
    </Link>
  );
}
