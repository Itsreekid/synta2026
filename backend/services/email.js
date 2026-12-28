// =====================================================
// EMAIL SERVICE — Resend integration
// backend/services/email.js
//
// Verification, password-reset, password-changed, placement, live-session reminder, session cancelled/postponed and payment emails.
// All email logic is isolated here so routes stay thin.
// =====================================================
import { Resend } from "resend";
import crypto from "crypto";

let resendClient;
const resend = {
  emails: {
    send(payload) {
      resendClient ??= new Resend(process.env.RESEND_API_KEY);
      return resendClient.emails.send(payload);
    },
  },
  batch: {
    send(payload, options) {
      resendClient ??= new Resend(process.env.RESEND_API_KEY);
      return resendClient.batch.send(payload, options);
    },
  },
};

const FROM_ADDRESS = "Synta Academy <contact@syntaacademy.tn>";
const BASE_URL     = process.env.APP_URL || "https://syntaacademy.tn";

// ── Token generation ───────────────────────────────────────────────────────
/**
 * Generate a cryptographically secure hex token and its 24-hour expiry.
 * @returns {{ token: string, expiresAt: Date }}
 */
export function generateVerificationToken() {
  const token    = crypto.randomBytes(32).toString("hex"); // 64-char hex
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // +24 h
  return { token, expiresAt };
}

// ── Email template ─────────────────────────────────────────────────────────
function escapeEmailHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));
}

/**
 * Shared Synta email layout (logo, icon tile, eyebrow, heading, orange button).
 * Every *Html argument must already be escaped; plain values are escaped here.
 */
function renderEmailLayout({ title, preheader, icon, imageHtml, eyebrow, headingHtml, greetingHtml, introHtml, detailsHtml = "", address, button, noteHtml, footerHtml }) {
  const logo = escapeEmailHtml(new URL("/source/logo.png", BASE_URL).href);
  const addressRow = address
    ? `\n          <p style="margin:14px 0 30px;color:#013047;font-size:14px;line-height:24px;font-weight:bold;word-break:break-word">${escapeEmailHtml(address)}</p>`
    : `\n          <p style="margin:0 0 30px"></p>`;
  const buttonRow = button ? `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%">
            <tr><td align="center" bgcolor="#F6851F" style="background-color:#F6851F;border-radius:10px;mso-padding-alt:17px 20px">
              <a href="${escapeEmailHtml(button.url)}" style="display:block;padding:17px 20px;border:1px solid #F6851F;border-radius:10px;color:#013047;font-size:14px;line-height:20px;font-weight:bold;text-decoration:none;text-align:center">${escapeEmailHtml(button.label)}&nbsp; &#8594;</a>
            </td></tr>
          </table>` : "";

  const iconRow = imageHtml || `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 25px">
            <tr><td align="center" width="64" height="64" bgcolor="#edf6fa" style="width:64px;height:64px;background-color:#edf6fa;border-radius:20px;color:#013047;font-size:28px;line-height:64px">${icon}</td></tr>
          </table>`;
  const eyebrowRow = eyebrow ? `
          <p style="margin:0 0 18px;color:#167c99;font-size:10px;line-height:18px;font-weight:bold;letter-spacing:1.8px;text-transform:uppercase">${escapeEmailHtml(eyebrow)}</p>` : "";

  // Tables and inline styles keep the registration page's visual language in email clients.
  return `<!DOCTYPE html>
<html lang="fr" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeEmailHtml(title)} · Synta Academy</title>
  <style>
    @media screen and (max-width: 480px) {
      .email-content { padding-left: 22px !important; padding-right: 22px !important; }
      .email-heading { font-size: 29px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;color:#013047;font-family:Tajawal,Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeEmailHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="width:100%;background-color:#f8fafc">
    <tr><td align="center" style="padding:32px 0 40px">
      <!--[if mso]><table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:520px;margin:0 auto">
        <tr><td align="center" style="padding:0 28px 36px">
          <img src="${logo}" alt="Synta Academy" width="90" height="83" style="display:block;width:90px;height:auto;border:0">
        </td></tr>
        <tr><td class="email-content" align="center" style="padding:0 40px">
          ${iconRow}${eyebrowRow}
          <h1 class="email-heading" style="margin:0 0 24px;color:#013047;font-size:34px;line-height:1.25;font-weight:bold;letter-spacing:-0.6px">${headingHtml}</h1>
          <p style="margin:0 0 12px;color:#013047;font-size:15px;line-height:24px">${greetingHtml}</p>
          <p style="margin:0;color:#64748b;font-size:14px;line-height:24px">${introHtml}</p>${detailsHtml || addressRow}${buttonRow}
          <p style="margin:22px 0 0;color:#64748b;font-size:12px;line-height:21px">${noteHtml}</p>
          <p style="margin:22px 0 0;font-size:12px;line-height:20px"><a href="mailto:contact@syntaacademy.tn" style="color:#013047;text-decoration:underline">Besoin d’aide ? Contacte l’équipe Synta</a></p>
          <p style="margin:30px 0 0;padding-top:22px;border-top:1px solid #e2e8f0;color:#64748b;font-size:11px;line-height:19px">${footerHtml}<br>Un peu de curiosité. Beaucoup de possibilités.</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
}

function firstNameOf(name) {
  return escapeEmailHtml(name?.trim().split(/\s+/)[0] || "toi");
}

function buildVerificationEmailHtml(name, email, verifyUrl) {
  return renderEmailLayout({
    title: "Confirme ton adresse e-mail",
    preheader: "Ton compte est créé. Confirme ton adresse e-mail et commence à apprendre avec Synta Academy.",
    icon: "&#9993;",
    eyebrow: "Ton compte est créé",
    headingHtml: "Un dernier clic,<br>et c’est parti.",
    greetingHtml: `Bienvenue, ${firstNameOf(name)}.`,
    introHtml: "Confirme ton adresse e-mail pour activer ton compte et commencer à apprendre.",
    address: email,
    button: { url: verifyUrl, label: "Confirmer mon adresse e-mail" },
    noteHtml: "Ce lien est valable 24 heures.<br>Une fois ton adresse confirmée, connecte-toi pour retrouver tes formations.",
    footerHtml: "Tu n’as pas créé de compte ? Tu peux ignorer cet e-mail.",
  });
}

export function buildPasswordResetEmailHtml(name, email, resetUrl) {
  return renderEmailLayout({
    title: "Réinitialise ton mot de passe",
    preheader: "Tu as demandé un nouveau mot de passe pour ton compte Synta Academy. Ce lien est valable 1 heure.",
    icon: "&#128273;",
    eyebrow: "Mot de passe oublié",
    headingHtml: "On te remet<br>sur les rails.",
    greetingHtml: `Bonjour, ${firstNameOf(name)}.`,
    introHtml: "Tu as demandé à réinitialiser le mot de passe de ton compte. Clique sur le bouton pour en choisir un nouveau.",
    address: email,
    button: { url: resetUrl, label: "Choisir un nouveau mot de passe" },
    noteHtml: "Ce lien est valable 1 heure et ne fonctionne qu’une seule fois.<br>Après le changement, tu seras déconnecté de tous tes appareils.",
    footerHtml: "Tu n’as rien demandé ? Ignore cet e-mail : ton mot de passe actuel reste inchangé.",
  });
}

export function buildPasswordChangedEmailHtml(name, email) {
  return renderEmailLayout({
    title: "Ton mot de passe a été modifié",
    preheader: "Le mot de passe de ton compte Synta Academy vient d’être modifié.",
    icon: "&#10003;",
    eyebrow: "Sécurité du compte",
    headingHtml: "Mot de passe<br>modifié.",
    greetingHtml: `Bonjour, ${firstNameOf(name)}.`,
    introHtml: "Le mot de passe de ton compte vient d’être changé. Par sécurité, tous tes appareils ont été déconnectés.",
    address: email,
    button: { url: new URL("/login", BASE_URL).href, label: "Me connecter" },
    noteHtml: "Si c’est bien toi, tu n’as rien d’autre à faire.",
    footerHtml: "Ce n’était pas toi ? Demande un nouveau lien depuis « Mot de passe oublié » et contacte l’équipe Synta.",
  });
}

const tunisFormat = options => {
  const format = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Tunis", ...options });
  return date => format.format(date);
};
const longDay = tunisFormat({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const shortDay = tunisFormat({ weekday: "long", day: "numeric", month: "long" });
const clock = tunisFormat({ hour: "2-digit", minute: "2-digit" });

const dayOf = date => longDay(new Date(date + "T12:00:00Z"));
const money = value => Number(value).toLocaleString("fr-FR", { minimumFractionDigits: Number(value) % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " DT";

// Blocks shared by the Bugi e-mails (reminder and payments).
const bugiHtml = () => `<img src="${escapeEmailHtml(new URL("/source/bugi-email.png", BASE_URL).href)}" alt="Bugi te fait coucou" width="150" height="150" style="display:block;width:150px;height:150px;margin:0 auto 14px;border:0">`;
const detailsTable = (rows, labelWidth, marginBottom = 28) => `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#edf6fa" style="width:100%;margin:26px 0 ${marginBottom}px;background-color:#edf6fa;border-radius:14px">
            <tr><td style="padding:14px 20px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.map(([label, value]) => `
                <tr><td valign="top" width="${labelWidth}" align="left" style="padding:7px 12px 7px 0;color:#526878;font-size:13px;line-height:21px">${label}</td>
                <td valign="top" align="left" dir="auto" style="padding:7px 0;color:#013047;font-size:14px;line-height:21px;font-weight:bold;word-break:break-word">${escapeEmailHtml(value)}</td></tr>`).join("")}
              </table>
            </td></tr>
          </table>`;
// The admin's own message, under the details.
const noteHtml = message => `
          <p dir="auto" style="margin:0 0 28px;color:#013047;font-size:14px;line-height:23px;text-align:left;word-break:break-word">${escapeEmailHtml(message).replace(/\r?\n/g, "<br>")}</p>`;

/**
 * « Ton offre est active » (kind "purchase") or « Paiement reçu » (kind "installment").
 * @param next { amount: string|null, date: "YYYY-MM-DD"|null } — next installment, if any
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildPaymentEmail({ kind, name, title = null, amount, remaining = 0, next = null, expiresAt = null }) {
  const bought = kind === "purchase";
  const offer = title && String(title).replace(/\s+/g, " ").trim();
  const owed = Number(remaining) > 0;
  const nextText = owed && next ? [next.amount && money(next.amount), next.date && `avant le ${dayOf(next.date)}`].filter(Boolean).join(" ") : null;
  const rows = [
    ["Offre", offer], ["Montant reçu", Number(amount) > 0 ? money(amount) : null],
    ["Reste à payer", owed ? money(remaining) : "Rien, tout est réglé"], ["Prochaine tranche", nextText],
    // Access ends at midnight: the last included day is the one before.
    ["Accès jusqu’au", expiresAt ? longDay(new Date(new Date(expiresAt).getTime() - 1)) + " inclus" : null],
  ].filter(([, value]) => value);
  const url = new URL(bought ? "/app/courses" : "/app/paiement", BASE_URL).href;
  const intro = bought ? "C’est Bugi ! Ton offre est active et tes cours t’attendent. On commence quand tu veux."
    : owed ? "C’est Bugi ! Ton paiement est bien arrivé. Merci, tu peux continuer tes cours tranquillement."
      : "C’est Bugi ! Ton paiement est bien arrivé et tout est réglé. Bravo, il ne reste plus qu’à apprendre.";
  const button = { url, label: bought ? "Voir mes cours" : "Voir mes paiements" };
  const html = renderEmailLayout({
    title: bought ? "Ton offre est active" : "Paiement reçu",
    preheader: bought ? `${offer} : ton accès est ouvert.` : `Nous avons bien reçu ${money(amount)}.`,
    imageHtml: bugiHtml(),
    headingHtml: bought ? "Ton offre<br>est active !" : "Paiement<br>bien reçu !",
    greetingHtml: `Coucou ${firstNameOf(name)},`,
    introHtml: intro,
    detailsHtml: detailsTable(rows, 112),
    button,
    noteHtml: "Garde cet e-mail : il confirme ton paiement.",
    footerHtml: "Une erreur dans ces informations ? Réponds à cet e-mail, on la corrige avec toi.",
  });
  const text = `Coucou ${name?.trim().split(/\s+/)[0] || "toi"},\n\n${intro}\n\n${rows.map(([label, value]) => `${label} : ${value}`).join("\n")}\n\n${button.label} : ${url}\n\nUne erreur ? Réponds à cet e-mail ou écris à contact@syntaacademy.tn`;
  return { subject: bought ? `Ton accès est ouvert : ${offer.slice(0, 120)}` : `Paiement reçu : ${money(amount)}`, html, text };
}

/**
 * End of a monthly offer: « soon » (3 days before), « ended » (5 extra days to renew) or « last_day ».
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildOfferRenewalEmail({ stage, name, title, price, endsAt, closesAt, path }) {
  const offer = String(title).replace(/\s+/g, " ").trim();
  const until = end => shortDay(new Date(new Date(end).getTime() - 1)); // access closes at midnight
  const copy = {
    soon: { subject: "Ton offre se termine bientôt", heading: "Ton offre se<br>termine bientôt",
      intro: "C’est Bugi ! Ton mois touche à sa fin. Renouvelle maintenant : ton nouveau mois commencera juste après, sans perdre un seul jour.",
      row: ["Dernier jour", until(endsAt)] },
    ended: { subject: "Ton offre est terminée", heading: "Ton offre<br>est terminée",
      intro: "C’est Bugi ! Ton mois est fini, mais tes cours, tes lives et tes replays restent ouverts quelques jours de plus, le temps de renouveler.",
      row: ["À renouveler", "jusqu’au " + until(closesAt) + " inclus"] },
    last_day: { subject: "Dernier jour pour renouveler", heading: "Dernier jour<br>pour renouveler",
      intro: "C’est Bugi ! Tes cours, tes lives et tes replays se ferment ce soir à minuit. Renouvelle aujourd’hui pour continuer sans coupure.",
      row: ["À renouveler", "aujourd’hui, avant minuit"] },
  }[stage];
  const rows = [["Offre", offer], ["Prix", money(price) + " pour un mois"], copy.row];
  const url = new URL(path, BASE_URL).href, saved = "Ta progression est sauvegardée dans tous les cas.";
  const html = renderEmailLayout({
    title: copy.subject,
    preheader: `${offer} : ${copy.row[0].toLowerCase()} ${copy.row[1]}.`,
    imageHtml: bugiHtml(),
    headingHtml: copy.heading,
    greetingHtml: `Coucou ${firstNameOf(name)},`,
    introHtml: copy.intro,
    detailsHtml: detailsTable(rows, 112),
    button: { url, label: "Renouveler mon offre" },
    noteHtml: saved,
    footerHtml: "Tu as déjà payé ? Envoie ton reçu depuis la page de l’offre, ou réponds à cet e-mail.",
  });
  const text = `Coucou ${name?.trim().split(/\s+/)[0] || "toi"},\n\n${copy.intro}\n\n${rows.map(([label, value]) => `${label} : ${value}`).join("\n")}\n\nRenouveler mon offre : ${url}\n\n${saved}\nUne question ? Réponds à cet e-mail ou écris à contact@syntaacademy.tn`;
  return { subject: `${copy.subject} : ${offer.slice(0, 120)}`, html, text };
}

/** One e-mail; Resend ignores a second request with the same key. */
export async function sendEmail({ to, subject, html, text }, idempotencyKey) {
  resendClient ??= new Resend(process.env.RESEND_API_KEY);
  const { error } = await resendClient.emails.send({ from: FROM_ADDRESS, to: [to], subject, html, text }, { idempotencyKey });
  if (error) throw Object.assign(new Error("Email delivery failed"), { code: error.name, status: error.statusCode });
}

/**
 * Live-session reminder with Bugi. Links to the student's calendar, never to Zoom.
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildSessionReminderEmail({ name, session, note = "" }) {
  const start = new Date(session.scheduled_at);
  const end = new Date(start.getTime() + Number(session.duration_minutes || 60) * 60000);
  const title = String(session.title).replace(/\s+/g, " ").trim();
  const hours = `${clock(start)} à ${clock(end)} (heure de Tunis)`;
  const url = new URL("/app/calendar", BASE_URL).href;
  const message = note.trim();
  const rows = [["Séance", title], ["Cours", session.course_title], ["Date", longDay(start)], ["Heure", hours]].filter(([, value]) => value);
  const detailsHtml = `${detailsTable(rows, 64, message ? 18 : 28)}${message ? noteHtml(message) : ""}`;
  const html = renderEmailLayout({
    title: "Rappel de ta séance",
    preheader: `${title}, ${shortDay(start)} à ${clock(start)}. Bugi t’attend !`,
    imageHtml: bugiHtml(),
    headingHtml: "On se retrouve<br>bientôt !",
    greetingHtml: `Coucou ${firstNameOf(name)},`,
    introHtml: "C’est Bugi ! Je passe te rappeler ta séance en direct. Prépare ton cahier et tes questions, je t’attends.",
    detailsHtml,
    button: { url, label: "Voir ma séance" },
    noteHtml: "Le bouton pour rejoindre s’ouvre 5 minutes avant le début.",
    footerHtml: "Tu reçois ce rappel parce que tu as accès à cette séance sur Synta Academy.",
  });
  const text = `Coucou ${name?.trim().split(/\s+/)[0] || "toi"},\n\nC’est Bugi ! Je passe te rappeler ta séance en direct.\n\n${rows.map(([label, value]) => `${label} : ${value}`).join("\n")}\n${message ? `\n${message}\n` : ""}\nVoir ma séance : ${url}\nLe bouton pour rejoindre s’ouvre 5 minutes avant le début.\n\nBesoin d’aide ? contact@syntaacademy.tn`;
  return { subject: `Rappel : ${title.slice(0, 120)}, ${shortDay(start)} à ${clock(start)}`, html, text };
}

/** « lundi 28 décembre à 19:00 », Tunis time. */
export const sessionMoment = session => `${shortDay(new Date(session.scheduled_at))} à ${clock(new Date(session.scheduled_at))}`;

/**
 * « Séance annulée » for one session, or one e-mail listing every cancelled date of a series.
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildSessionCancelledEmail({ name, sessions, note = "" }) {
  const many = sessions.length > 1;
  const clean = session => String(session.title).replace(/\s+/g, " ").trim();
  const title = clean(sessions[0]);
  const url = new URL("/app/calendar", BASE_URL).href;
  const message = note.trim();
  const start = new Date(sessions[0].scheduled_at);
  const end = new Date(start.getTime() + Number(sessions[0].duration_minutes || 60) * 60000);
  const rows = many
    ? [...sessions.slice(0, 12).map(session => ["Annulée", `${clean(session)}, ${sessionMoment(session)}`]),
      ...(sessions.length > 12 ? [["Et aussi", `${sessions.length - 12} autres dates`]] : [])]
    : [["Séance", title], ["Date", longDay(start)], ["Heure", `${clock(start)} à ${clock(end)} (heure de Tunis)`]];
  const intro = many
    ? "C’est Bugi ! Ces séances en direct n’auront pas lieu. Pas besoin de te connecter à ces dates."
    : "C’est Bugi ! Cette séance en direct n’aura pas lieu. Pas besoin de te connecter ce jour-là.";
  const html = renderEmailLayout({
    title: many ? "Séances annulées" : "Séance annulée",
    preheader: many ? `${sessions.length} séances n’auront pas lieu.` : `${title}, ${sessionMoment(sessions[0])}, n’aura pas lieu.`,
    imageHtml: bugiHtml(),
    headingHtml: many ? "Séances<br>annulées" : "Séance<br>annulée",
    greetingHtml: `Coucou ${firstNameOf(name)},`,
    introHtml: intro,
    detailsHtml: `${detailsTable(rows, 64, message ? 18 : 28)}${message ? noteHtml(message) : ""}`,
    button: { url, label: "Voir mon calendrier" },
    noteHtml: "Tes autres séances restent dans ton calendrier.",
    footerHtml: "Tu reçois cet e-mail parce que tu avais accès à cette séance sur Synta Academy.",
  });
  const text = `Coucou ${name?.trim().split(/\s+/)[0] || "toi"},\n\n${intro}\n\n${rows.map(([label, value]) => `${label} : ${value}`).join("\n")}\n${message ? `\n${message}\n` : ""}\nVoir mon calendrier : ${url}\n\nBesoin d’aide ? contact@syntaacademy.tn`;
  return { subject: many ? `${sessions.length} séances annulées, à partir du ${sessionMoment(sessions[0])}` : `Séance annulée : ${title.slice(0, 120)}, ${sessionMoment(sessions[0])}`, html, text };
}

/**
 * « Séance reportée » with the old and the new date.
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildSessionPostponedEmail({ name, session, from, to }) {
  const title = String(session.title).replace(/\s+/g, " ").trim();
  const start = new Date(to);
  const end = new Date(start.getTime() + Number(session.duration_minutes || 60) * 60000);
  const url = new URL("/app/calendar", BASE_URL).href;
  const rows = [["Séance", title], ["Nouvelle date", longDay(start)], ["Heure", `${clock(start)} à ${clock(end)} (heure de Tunis)`],
    ["Ancienne date", sessionMoment({ scheduled_at: from })]];
  const intro = "C’est Bugi ! Ta séance en direct change de date. Note bien la nouvelle, je t’attends.";
  const html = renderEmailLayout({
    title: "Séance reportée",
    preheader: `${title} : nouvelle date, ${sessionMoment({ scheduled_at: to })}.`,
    imageHtml: bugiHtml(),
    headingHtml: "Nouvelle date<br>pour ta séance",
    greetingHtml: `Coucou ${firstNameOf(name)},`,
    introHtml: intro,
    detailsHtml: detailsTable(rows, 96),
    button: { url, label: "Voir ma séance" },
    noteHtml: "Le bouton pour rejoindre s’ouvre 5 minutes avant le début.",
    footerHtml: "Tu reçois cet e-mail parce que tu as accès à cette séance sur Synta Academy.",
  });
  const text = `Coucou ${name?.trim().split(/\s+/)[0] || "toi"},\n\n${intro}\n\n${rows.map(([label, value]) => `${label} : ${value}`).join("\n")}\n\nVoir ma séance : ${url}\nLe bouton pour rejoindre s’ouvre 5 minutes avant le début.\n\nBesoin d’aide ? contact@syntaacademy.tn`;
  return { subject: `Séance reportée : ${title.slice(0, 120)}, ${sessionMoment({ scheduled_at: to })}`, html, text };
}

/**
 * Sends up to 100 separate e-mails in one Resend call (each student sees only their own address).
 * An invalid address is counted in `refused` and does not block the others.
 */
export async function sendEmailBatch(messages, idempotencyKey) {
  const { data, error } = await resend.batch.send(
    messages.map(({ to, subject, html, text }) => ({ from: FROM_ADDRESS, to: [to], subject, html, text })),
    { idempotencyKey, batchValidation: "permissive" });
  if (error) throw Object.assign(new Error("Batch email delivery failed"), { code: error.name, status: error.statusCode });
  return { refused: data?.errors?.length || 0 };
}

// ── Main export ────────────────────────────────────────────────────────────
/**
 * Send the verification email using Resend.
 *
 * @param {string} to      - Recipient email address
 * @param {string} name    - User's display name (for the greeting)
 * @param {string} token   - The hex verification token
 * @returns {Promise<void>}
 */
export async function sendVerificationEmail(to, name, token) {
  const verificationUrl = new URL("/auth/verify-email", BASE_URL);
  verificationUrl.searchParams.set("token", token);
  const verifyUrl = verificationUrl.href;

  const { error } = await resend.emails.send({
    from:    FROM_ADDRESS,
    to:      [to],
    subject: "Confirme ton adresse e-mail · Synta Academy",
    html:    buildVerificationEmailHtml(name, to, verifyUrl),
    text:    `Bienvenue, ${name || "toi"}.\n\nConfirme ton adresse e-mail pour activer ton compte :\n${verifyUrl}\n\nCe lien est valable 24 heures.\nBesoin d’aide ? contact@syntaacademy.tn\n\nSi tu n’as pas créé de compte, tu peux ignorer cet e-mail.`,
  });

  if (error) {
    // Log but don't crash — a missing email must not block account creation
    console.error("[email] Resend error for", to, ":", error);
    throw new Error(`Failed to send verification email: ${error.message || JSON.stringify(error)}`);
  }

  console.log("[email] Verification email sent to:", to);
}

/**
 * Send the password-reset link. The token travels in the URL fragment, so it never
 * reaches server logs, proxies or Referer headers.
 */
export async function sendPasswordResetEmail(to, name, token) {
  const url = new URL("/password-reset", BASE_URL);
  url.hash = new URLSearchParams({ token }).toString();
  const resetUrl = url.href;

  const { error } = await resend.emails.send({
    from:    FROM_ADDRESS,
    to:      [to],
    subject: "Réinitialise ton mot de passe · Synta Academy",
    html:    buildPasswordResetEmailHtml(name, to, resetUrl),
    text:    `Bonjour, ${name || "toi"}.\n\nTu as demandé à réinitialiser le mot de passe de ton compte Synta Academy. Choisis un nouveau mot de passe ici :\n${resetUrl}\n\nCe lien est valable 1 heure et ne fonctionne qu’une seule fois. Après le changement, tu seras déconnecté de tous tes appareils.\n\nTu n’as rien demandé ? Ignore cet e-mail : ton mot de passe actuel reste inchangé.\nBesoin d’aide ? contact@syntaacademy.tn`,
  });
  if (error) throw new Error("Password reset email delivery failed");
}

/** Security notice sent after any successful password change. */
export async function sendPasswordChangedEmail(to, name) {
  const { error } = await resend.emails.send({
    from:    FROM_ADDRESS,
    to:      [to],
    subject: "Ton mot de passe a été modifié · Synta Academy",
    html:    buildPasswordChangedEmailHtml(name, to),
    text:    `Bonjour, ${name || "toi"}.\n\nLe mot de passe de ton compte Synta Academy vient d’être changé. Par sécurité, tous tes appareils ont été déconnectés.\n\nCe n’était pas toi ? Demande un nouveau lien depuis « Mot de passe oublié » sur ${new URL("/password-reset", BASE_URL).href} et contacte contact@syntaacademy.tn.`,
  });
  if (error) throw new Error("Password changed email delivery failed");
}

export async function sendPlacementVerificationEmail(to, token, pagePath = "/session") {
  // Only same-site free-session pages may receive the confirmation token.
  const safePath = /^\/session(\/[a-z0-9]+(-[a-z0-9]+)*)?$/.test(pagePath) ? pagePath : "/session";
  const url = new URL(safePath, BASE_URL);
  url.hash = new URLSearchParams({ placement: token }).toString();
  const { error } = await resend.emails.send({
    from: FROM_ADDRESS,
    to: [to],
    subject: "Synta Academy · Confirmation de ton inscription au quiz",
    html: renderEmailLayout({
      title: "Confirme ton inscription au quiz",
      preheader: "Confirme ton adresse e-mail pour accéder au quiz de placement.",
      icon: "&#9993;",
      eyebrow: "Quiz de placement",
      headingHtml: "Ton quiz<br>t’attend.",
      greetingHtml: "Bonjour,",
      introHtml: "Confirme ton adresse e-mail pour accéder au quiz de placement.",
      address: to,
      button: { url: url.href, label: "Confirmer et ouvrir le quiz" },
      noteHtml: "Ce lien est valable 30 minutes.",
      footerHtml: "Tu n’as rien demandé ? Tu peux ignorer cet e-mail.",
    }),
    text: `Ouvre ce lien dans les 30 minutes pour confirmer ton adresse et accéder au quiz de placement : ${url}`,
  });
  if (error) throw new Error("Placement verification email delivery failed");
}
