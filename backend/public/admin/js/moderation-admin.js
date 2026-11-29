// =====================================================
// ADMIN « Modération Camarades » — reports queue, student panel, sanctions and audit history.
// Every call goes through requireAdmin (CURRENT database role) and the moderation flag; every write is
// audited server-side in the same transaction. Only public social fields (display name, @username, status)
// and the report itself are shown: no e-mail, phone, full name or payment data is ever requested.
// =====================================================
(function () {
    "use strict";
    const $ = id => document.getElementById(id);
    const REASONS = { harassment: "Harcèlement", inappropriate_name: "Nom inapproprié", inappropriate_avatar: "Avatar inapproprié",
        impersonation: "Usurpation", spam: "Demandes abusives", other: "Autre" };
    const STATUS = { open: "Ouvert", reviewing: "En cours", actioned: "Sanctionné", dismissed: "Classé" };
    const PROFILE_STATUS = { active: ["Actif", "is-ok"], restricted: ["Restreint", "is-warn"], hidden: ["Masqué", "is-danger"] };
    const ACTIONS = {
        "social.report.status": "Statut de signalement", "social.profile.restrict": "Restriction", "social.profile.hide": "Profil masqué",
        "social.profile.reset_name": "Nom/avatar réinitialisés", "social.profile.restore": "Profil rétabli",
    };
    const state = { status: "open", reason: "", reports: [], nextAfter: null, selected: null, student: null, auditBefore: null, auditTarget: null, ticket: 0 };

    function el(tag, attrs = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(attrs)) {
            if (value === null || value === undefined || value === false) continue;
            if (key === "class") node.className = value;
            else if (key === "text") node.textContent = value;
            else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else node.setAttribute(key, value === true ? "" : value);
        }
        for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child);
        return node;
    }
    const icon = name => el("i", { class: "fas " + name, "aria-hidden": "true" });
    const date = value => value ? new Date(value).toLocaleString("fr-FR", { timeZone: "Africa/Tunis", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

    async function api(path, options = {}) {
        const response = await fetch(path, { credentials: "same-origin", ...options,
            headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) } });
        let body = null;
        try { body = await response.json(); } catch { /* empty */ }
        if (!response.ok) {
            const error = new Error(response.status === 404 && !body?.code ? "La modération Camarades est désactivée sur ce serveur."
                : response.status === 403 ? "Accès refusé : vos droits d’administrateur ont changé." : body?.error || "Erreur inattendue.");
            error.status = response.status;
            error.code = body?.code;
            throw error;
        }
        return body;
    }
    function notice(text, kind) {
        const box = $("page-notice");
        box.replaceChildren(text ? el("div", { class: "notice " + (kind === "error" ? "is-error" : "is-success") }, icon(kind === "error" ? "fa-triangle-exclamation" : "fa-circle-check"), el("span", { text })) : "");
    }

    // ── Reports ──────────────────────────────────────────────────────────
    function skeleton() {
        $("reports").replaceChildren(...[0, 1, 2].map(() => el("div", { class: "skeleton", "aria-hidden": "true" })));
        $("reports").setAttribute("aria-busy", "true");
    }
    function studentLabel(report) {
        if (report.target_username) return [report.target_display_name, "@" + report.target_username];
        const snap = report.target_snapshot || {};
        return [(snap.displayName || "Élève") + " (profil supprimé)", snap.username ? "@" + snap.username + " au moment du signalement" : ""];
    }
    function reportCard(report) {
        const [name, handle] = studentLabel(report);
        const status = PROFILE_STATUS[report.target_social_status];
        const actions = el("div", { class: "row-actions" });
        if (report.status === "open") actions.append(el("button", { type: "button", class: "btn btn-ghost btn-sm", "data-act": "review", text: "Prendre en charge" }));
        if (["open", "reviewing"].includes(report.status) && report.target_user_id && report.target_username) {
            actions.append(el("button", { type: "button", class: "btn btn-danger btn-sm", "data-act": "action" }, icon("fa-gavel"), "Agir…"));
        }
        if (["open", "reviewing"].includes(report.status)) actions.append(el("button", { type: "button", class: "btn btn-ghost btn-sm", "data-act": "dismiss", text: "Classer sans suite" }));
        if (report.target_user_id && report.target_username) actions.append(el("button", { type: "button", class: "btn btn-ghost btn-sm", "data-act": "select", text: "Voir l’élève" }));
        const card = el("li", { class: "report" + (state.selected === report.id ? " is-selected" : ""), "data-id": report.id },
            el("div", { class: "report-head" },
                el("div", { class: "who" }, el("strong", { text: name }), el("span", { text: handle })),
                el("div", { class: "chips" },
                    el("span", { class: "chip is-warn", text: REASONS[report.reason] || report.reason }),
                    status ? el("span", { class: "chip " + status[1], text: status[0] }) : null,
                    el("span", { class: "chip", text: report.target_report_count + " signalement(s)" }),
                    el("span", { class: "chip", text: STATUS[report.status] }))),
            report.details ? el("p", { class: "details", text: report.details }) : el("p", { class: "meta", text: "Aucun détail fourni." }),
            el("p", { class: "meta", text: `Signalé le ${date(report.created_at)} par ${report.reporter_username ? "@" + report.reporter_username : "un élève (profil supprimé)"}`
                + (report.context_type ? ` · contexte : ${report.context_type}` : "") }),
            report.resolution_note ? el("p", { class: "meta", text: "Note interne : " + report.resolution_note }) : null,
            actions);
        return card;
    }
    function renderReports() {
        const box = $("reports");
        box.removeAttribute("aria-busy");
        if (!state.reports.length) {
            box.replaceChildren(el("div", { class: "state-panel" }, icon("fa-inbox"),
                el("h3", { text: state.status === "open" ? "Aucun signalement ouvert" : "Aucun signalement dans cette liste" }),
                el("p", { text: state.reason ? "Essayez un autre motif." : "Les nouveaux signalements apparaîtront ici." })));
        } else {
            box.replaceChildren(el("ul", { class: "report-list" }, state.reports.map(reportCard)));
        }
        $("reports-more").hidden = !state.nextAfter;
    }
    async function loadReports(append = false) {
        const ticket = ++state.ticket;
        if (!append) { state.reports = []; state.nextAfter = null; skeleton(); }
        const query = new URLSearchParams({ status: state.status, limit: "20" });
        if (state.reason) query.set("reason", state.reason);
        if (append && state.nextAfter) query.set("after", state.nextAfter);
        try {
            const data = await api("/api/admin/social/reports?" + query);
            if (ticket !== state.ticket) return;
            const known = new Set(state.reports.map(r => r.id));
            state.reports.push(...data.reports.filter(r => !known.has(r.id)));
            state.nextAfter = data.nextAfter;
            renderReports();
        } catch (error) {
            if (ticket !== state.ticket) return;
            $("reports").removeAttribute("aria-busy");
            $("reports").replaceChildren(el("div", { class: "state-panel" }, icon("fa-triangle-exclamation"), el("h3", { text: "Chargement impossible" }),
                el("p", { text: error.message }), el("button", { type: "button", class: "btn btn-ghost", text: "Réessayer", onclick: () => loadReports() })));
        }
    }

    // ── Student panel ────────────────────────────────────────────────────
    async function loadStudent(studentId) {
        const body = $("student-body");
        body.replaceChildren(el("div", { class: "skeleton", "aria-hidden": "true" }));
        try {
            const { profile } = await api("/api/admin/social/students/" + encodeURIComponent(studentId));
            state.student = profile;
            const status = PROFILE_STATUS[profile.social_status] || [profile.social_status, ""];
            body.replaceChildren(
                el("dl", { class: "facts" },
                    el("dt", { text: "Nom affiché" }), el("dd", { text: profile.display_name }),
                    el("dt", { text: "Pseudo" }), el("dd", { text: "@" + profile.username }),
                    el("dt", { text: "Statut" }), el("dd", {}, el("span", { class: "chip " + status[1], text: status[0] })),
                    profile.social_restricted_until ? el("dt", { text: "Jusqu’au" }) : null,
                    profile.social_restricted_until ? el("dd", { text: date(profile.social_restricted_until) }) : null,
                    el("dt", { text: "Camarades" }), el("dd", { text: String(profile.connections) }),
                    el("dt", { text: "Signalements reçus" }), el("dd", { text: String(profile.reports_received) }),
                    el("dt", { text: "Bloqué par" }), el("dd", { text: profile.blocked_by + " élève(s)" }),
                    el("dt", { text: "Profil créé" }), el("dd", { text: date(profile.created_at) })),
                el("div", { class: "row-actions" },
                    profile.social_status !== "active" ? el("button", { type: "button", class: "btn btn-primary", text: "Lever la restriction", onclick: () => openAction({ studentId, preset: "restore" }) }) : null,
                    el("button", { type: "button", class: "btn btn-ghost", onclick: () => openAction({ studentId }) }, icon("fa-gavel"), "Agir sur ce profil…")));
        } catch (error) {
            state.student = null;
            body.replaceChildren(el("p", { class: "meta", text: error.status === 404 ? "Ce profil Camarades n’existe plus (l’élève a quitté Camarades ou son compte a été supprimé)." : error.message }));
        }
        loadAudit(studentId);
    }

    // ── Audit history ────────────────────────────────────────────────────
    async function loadAudit(targetUserId = state.auditTarget, append = false) {
        state.auditTarget = targetUserId || null;
        $("audit-scope").textContent = state.auditTarget ? "· élève sélectionné" : "· toutes les actions";
        if (!append) { state.auditBefore = null; $("audit").replaceChildren(el("li", { class: "meta", text: "Chargement…" })); }
        const query = new URLSearchParams({ limit: "20" });
        if (state.auditTarget) query.set("targetUserId", state.auditTarget);
        if (append && state.auditBefore) query.set("before", String(state.auditBefore));
        try {
            const data = await api("/api/admin/audit-log?" + query);
            const items = data.entries.filter(entry => entry.action.startsWith("social.report") || entry.action.startsWith("social.profile")).map(entry =>
                el("li", {}, el("strong", { text: ACTIONS[entry.action] || entry.action }), " · ", date(entry.created_at), " · ", entry.admin_name || "admin",
                    entry.metadata && Object.keys(entry.metadata).length ? el("div", {}, el("code", { text: JSON.stringify(entry.metadata) })) : null));
            if (!append) $("audit").replaceChildren();
            if (!items.length && !append) $("audit").append(el("li", { class: "meta", text: "Aucune action de modération enregistrée." }));
            $("audit").append(...items);
            state.auditBefore = data.nextBefore;
            $("audit-more").hidden = !data.nextBefore;
        } catch (error) {
            $("audit").replaceChildren(el("li", { class: "meta", text: error.message }));
        }
    }

    // ── Actions (confirmed in a dialog) ──────────────────────────────────
    let pending = null;
    function openAction({ report = null, studentId = null, preset = null }) {
        pending = { report, studentId: studentId || report?.target_user_id };
        const dialog = $("action-dialog");
        const choice = $("action-choice");
        [...choice.options].forEach(option => {
            option.hidden = (option.value === "dismiss" && !report) || (option.value === "restore" && !!report && preset !== "restore");
        });
        choice.value = preset || (report ? "restrict" : "restrict");
        $("action-choice-field").hidden = preset === "dismiss";
        $("action-note").value = "";
        $("action-confirm").checked = false;
        $("action-error").hidden = true;
        const [name, handle] = report ? studentLabel(report) : [state.student?.display_name || "Élève", state.student ? "@" + state.student.username : ""];
        $("action-target").textContent = `Élève concerné : ${name} ${handle}`;
        syncAction();
        dialog.showModal();
    }
    function syncAction() {
        const value = $("action-choice").value;
        $("action-until-field").hidden = value !== "restrict";
        $("action-title").textContent = value === "dismiss" ? "Classer le signalement" : "Action de modération";
        $("action-submit").textContent = value === "dismiss" ? "Classer sans suite" : value === "restore" ? "Rétablir le profil" : "Appliquer la sanction";
        $("action-submit").className = "btn " + (value === "dismiss" || value === "restore" ? "btn-primary" : "btn-danger");
        $("action-confirm-text").textContent = {
            restrict: "Je confirme : l’élève ne pourra plus envoyer ni accepter de demandes pendant la durée choisie.",
            hide: "Je confirme : le profil devient invisible pour tous les élèves et ses notifications sociales sont retirées.",
            reset_name: "Je confirme : le nom affiché, le pseudo et l’avatar seront remplacés par des valeurs neutres.",
            restore: "Je confirme le rétablissement du profil.", dismiss: "Je confirme que ce signalement ne nécessite pas de sanction.",
        }[value];
    }
    $("action-choice").addEventListener("change", syncAction);
    document.querySelectorAll("#action-dialog [data-close]").forEach(button => button.addEventListener("click", () => $("action-dialog").close()));
    $("action-form").addEventListener("submit", async event => {
        event.preventDefault();
        const error = $("action-error");
        if (!$("action-confirm").checked) { error.textContent = "Cochez la case de confirmation."; error.hidden = false; $("action-confirm").focus(); return; }
        const submit = $("action-submit");
        if (submit.disabled) return;
        submit.disabled = true;
        const action = $("action-choice").value;
        const note = $("action-note").value.trim() || null;
        const { report, studentId } = pending;
        try {
            if (action === "dismiss") {
                await api("/api/admin/social/reports/" + report.id, { method: "PATCH", body: JSON.stringify({ status: "dismissed", resolutionNote: note }) });
            } else {
                const days = Number($("action-until").value);
                const until = action === "restrict" && days ? new Date(Date.now() + days * 86400000).toISOString() : null;
                await api("/api/admin/social/students/" + encodeURIComponent(studentId) + "/moderation", { method: "POST",
                    body: JSON.stringify({ action, until, reportId: report ? report.id : null }) });
                if (report) await api("/api/admin/social/reports/" + report.id, { method: "PATCH", body: JSON.stringify({ status: "actioned", resolutionNote: note }) });
            }
            $("action-dialog").close();
            notice(action === "dismiss" ? "Signalement classé." : action === "restore" ? "Profil rétabli." : "Sanction appliquée et enregistrée dans l’audit.");
            await loadReports();
            if (studentId) await loadStudent(studentId); else await loadAudit();
        } catch (failure) {
            error.textContent = failure.message;
            error.hidden = false;
        } finally {
            submit.disabled = false;
        }
    });

    // ── Wiring ───────────────────────────────────────────────────────────
    $("reports").addEventListener("click", async event => {
        const button = event.target.closest("[data-act]");
        if (!button) return;
        const report = state.reports.find(r => r.id === button.closest("[data-id]").dataset.id);
        if (!report) return;
        const act = button.dataset.act;
        if (act === "select" || act === "action") {
            state.selected = report.id;
            document.querySelectorAll(".report").forEach(node => node.classList.toggle("is-selected", node.dataset.id === report.id));
            await loadStudent(report.target_user_id);
        }
        if (act === "action") openAction({ report });
        if (act === "dismiss") openAction({ report, preset: "dismiss" });
        if (act === "review") {
            button.disabled = true;
            try {
                await api("/api/admin/social/reports/" + report.id, { method: "PATCH", body: JSON.stringify({ status: "reviewing" }) });
                notice("Signalement pris en charge.");
                await loadReports();
            } catch (error) { notice(error.message, "error"); button.disabled = false; }
        }
    });
    document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {
        state.status = tab.dataset.status;
        document.querySelectorAll(".tab").forEach(other => other.setAttribute("aria-selected", String(other === tab)));
        loadReports();
    }));
    $("filter-reason").addEventListener("change", event => { state.reason = event.target.value; loadReports(); });
    $("refresh").addEventListener("click", () => { notice(""); loadReports(); loadAudit(); });
    $("reports-more").addEventListener("click", () => loadReports(true));
    $("audit-more").addEventListener("click", () => loadAudit(state.auditTarget, true));

    loadReports();
    loadAudit(null);
    window.moderationAdmin = { reload: () => loadReports(), state };
})();
