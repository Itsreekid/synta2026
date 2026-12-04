// =====================================================
// CSP VIOLATION REPORTS — POST /api/csp-report
// =====================================================
// Browsers send these on their own, for every visitor (logged in or not) and often without
// cookies, so there is no user to authenticate: the route is public like /health, rate-limited per
// IP, accepts only small JSON bodies, and never returns data. Each distinct violation is logged
// once per process, with query strings and fragments removed (URLs may carry one-time tokens).
import express from "express";
import { authRateLimit } from "../middleware/authRateLimit.js";
import { CSP_REPORT_PATH } from "../middleware/contentSecurityPolicy.js";

const MAX_DISTINCT_REPORTS = 500;

export function cleanReportUrl(value) {
  const text = String(value ?? "").slice(0, 500);
  if (!text) return "";
  // Keywords such as "inline", "eval", "data" or "blob" are kept as they are.
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text.split(/[?#]/)[0].slice(0, 80);
  try {
    const url = new URL(text);
    return `${url.origin}${url.pathname}`.slice(0, 200);
  } catch {
    return "";
  }
}

/** Accepts both formats: report-uri ({"csp-report": {...}}) and the Reporting API ([{type, body}]). */
export function normalizeCspReports(body) {
  const raw = Array.isArray(body)
    ? body.filter(item => item?.type === "csp-violation").map(item => item.body)
    : [body?.["csp-report"]];
  return raw.filter(report => report && typeof report === "object").slice(0, 20).map(report => ({
    directive: String(report["effective-directive"] || report.effectiveDirective || report["violated-directive"] || "").split(" ")[0].slice(0, 40),
    blocked: cleanReportUrl(report["blocked-uri"] ?? report.blockedURL),
    page: cleanReportUrl(report["document-uri"] ?? report.documentURL),
    source: cleanReportUrl(report["source-file"] ?? report.sourceFile),
    line: Number.parseInt(report["line-number"] ?? report.lineNumber, 10) || null,
  }));
}

export function createCspReportRouter({ log = entry => console.warn(JSON.stringify(entry)) } = {}) {
  const router = express.Router();
  const seen = new Set();
  let capWarned = false;

  router.post(CSP_REPORT_PATH,
    authRateLimit(120, 10 * 60 * 1000, req => `csp-report:${req.ip}`),
    express.json({ type: ["application/csp-report", "application/reports+json", "application/json"], limit: "16kb" }),
    (req, res) => {
      for (const report of normalizeCspReports(req.body)) {
        const key = [report.directive, report.blocked, report.page, report.source, report.line].join("|");
        if (seen.has(key)) continue;
        if (seen.size >= MAX_DISTINCT_REPORTS) {
          if (!capWarned) log({ service: "csp", event: "report-cap-reached", distinct: seen.size });
          capWarned = true;
          break;
        }
        seen.add(key);
        log({ service: "csp", event: "violation", ...report });
      }
      res.status(204).end();
    });

  return router;
}

export default createCspReportRouter();
