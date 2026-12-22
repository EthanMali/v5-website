// Offsets are each place's January offset from UTC, in hours.
export const HOPS = [
  ["Kiritimati", 14], ["Auckland", 13], ["Sydney", 11], ["Tokyo", 9], ["Singapore", 8], ["Bangkok", 7],
  ["Delhi", 5.5], ["Dubai", 4], ["Nairobi", 3], ["Kyiv", 2], ["Paris", 1], ["London", 0], ["São Paulo", -3],
  ["New York", -5], ["Springfield, MO", -6, "My last stop"], ["Denver", -7], ["Gresham, OR", -8, "Me"],
];
const HOME = -8;
const HOUR = 3600_000;

const homeDate = (now) => new Date(now.getTime() + HOME * HOUR);
/** The year being counted down to; for the first week of January, the one that just began. */
export function newYear(now) {
  const d = homeDate(now);
  return d.getUTCMonth() === 0 && d.getUTCDate() <= 7 ? d.getUTCFullYear() : d.getUTCFullYear() + 1;
}
export function inSeason(now) {
  const d = homeDate(now);
  return (d.getUTCMonth() === 11 && d.getUTCDate() >= 15) || (d.getUTCMonth() === 0 && d.getUTCDate() <= 7);
}
export const midnight = (year, offset = HOME) => Date.UTC(year, 0, 1) - offset * HOUR;

export function split(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return { days: Math.floor(s / 86400), hours: Math.floor(s / 3600) % 24, minutes: Math.floor(s / 60) % 60, seconds: s % 60 };
}
export function short(ms) {
  const { days, hours, minutes, seconds } = split(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${days ? `${days}d ` : ""}${two(hours)}:${two(minutes)}:${two(seconds)}`;
}
