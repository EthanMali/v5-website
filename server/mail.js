// Booking and client emails, sent through Resend. Without RESEND_API_KEY nothing is sent and booking still works.
import { DateTime, IANAZone } from "luxon";

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const oneLine = (s) => String(s).replace(/\s+/g, " ").trim();

const links = (html) => html.replace(/https?:\/\/[^\s<&]*[^\s<&.,;:!?)]/g, (url) => `<a href="${url}">${url}</a>`);

export function createMailer({ apiKey, from, fetch = globalThis.fetch, wait = 1000 }) {
  if (!apiKey) return null;
  return async function send({ key, to, replyTo, bcc, sender, subject, heading, rows, link, calendar, message, files = [] }) {
    const sentBy = sender ? from.replace(/<[^@]+@/, `<${sender}@`) : from;
    // A letter to a client: only the words that were typed, plus any files.
    if (message) return deliver(key, {
      from: sentBy, to: [to], ...(bcc && { bcc: [bcc] }), reply_to: replyTo, subject: oneLine(subject), text: message,
      html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1b1b1b">${links(escape(message)).replace(/\r?\n/g, "<br>")}</div>`,
      ...(files.length && { attachments: files.map((f) => ({ filename: f.filename, content: f.content.toString("base64"), content_type: f.type })) }),
    }, 60_000);
    const shown = rows.filter(([, value]) => value);
    return deliver(key, {
      from: sentBy, to: [to], reply_to: replyTo, subject: oneLine(subject),
      text: [heading, "", ...shown.map(([label, value]) => `${label}: ${value}`), ...(link ? ["", `${link.label}: ${link.url}`] : [])].join("\n"),
      html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#17324d;max-width:34rem">
<h1 style="font-size:22px;margin:0 0 16px">${escape(heading)}</h1>
<table cellpadding="0" cellspacing="0" style="font-size:16px">${shown.map(([label, value]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:#48627a;vertical-align:top">${escape(label)}</td><td style="padding:4px 0">${escape(value).replace(/\n/g, "<br>")}</td></tr>`).join("")}</table>
${link ? `<p style="margin:24px 0"><a href="${escape(link.url)}" style="background:#17324d;color:#ffffff;padding:12px 20px;text-decoration:none">${escape(link.label)}</a></p>` : ""}</div>`,
      ...(calendar && { attachments: [{ filename: "meeting.ics", content: Buffer.from(calendar).toString("base64"), content_type: "text/calendar" }] }),
    });
  };
  async function deliver(key, content, limit = 10_000) {
    const body = JSON.stringify(content);
    for (let tries = 1; ; tries++) {
      let problem, retry = true;
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST", body, signal: AbortSignal.timeout(limit),
          // The key stops a retry from sending the same email twice.
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": key },
        });
        if (res.ok) return true;
        problem = `${res.status} ${(await res.text()).slice(0, 300)}`;
        retry = res.status === 429 || res.status >= 500;
      } catch (e) { problem = e.message; }
      if (!retry || tries === 3) { console.error(`Email ${key} was not sent: ${problem}`); return false; }
      await new Promise((r) => setTimeout(r, wait * tries));
    }
  }
}

export function whenText(booking, zone, fallback) {
  const tz = IANAZone.isValidZone(zone) ? zone : fallback;
  const at = (d) => DateTime.fromJSDate(new Date(d), { zone: tz }).setLocale("en-US");
  const start = at(booking.start_at);
  return `${start.toFormat("cccc, LLLL d, yyyy")}, ${start.toFormat("h:mm a")} to ${at(booking.end_at).toFormat("h:mm a")} (${start.offsetNameShort})`;
}
