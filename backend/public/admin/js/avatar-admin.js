// =====================================================
// ADMIN — Gestion des avatars (vanilla JS, no build step)
// Talks only to /api/admin/social/avatars* (requireAdmin + SOCIAL_AVATAR_ADMIN_ENABLED server-side).
// Every text value is rendered with textContent. Bulk uploads run with bounded concurrency and are
// idempotent per stable identifier, so retrying a failed file never duplicates a successful one.
// =====================================================
(() => {
    "use strict";
    const API = "/api/admin/social/avatars";
    const PAGE_SIZE = 24;
    const CONCURRENCY = 3;
    const MAX_BYTES = 512 * 1024;
    const FORMATS = { "image/png": "PNG", "image/webp": "WebP", "image/jpeg": "JPEG" };
    const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
    const CATEGORY = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
    const RARITY = { common: "Commune", rare: "Rare", epic: "Épique", legendary: "Légendaire" };
    // Categories (shared with the student picker: /js/avatar-categories.js): suggested Normal, Espace, Garçons, Filles,
    // Légendes, plus any category the owner creates (« Nouvelle catégorie… »). Stored as stable identifiers.
    const CATS = window.SyntaAvatarCategories;
    const categoryId = CATS.id;
    const NEW_CATEGORY = "__new__";

    const $ = id => document.getElementById(id);
    const state = { page: 1, total: 0, avatars: [], categories: [], loading: false, items: [], uploading: false };

    function el(tag, attrs = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(attrs)) {
            if (value === null || value === undefined || value === false) continue;
            if (key === "class") node.className = value;
            else if (key === "text") node.textContent = value;
            else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else node.setAttribute(key, value === true ? "" : value);
        }
        for (const child of children.flat()) if (child) node.append(child);
        return node;
    }
    const icon = name => el("i", { class: "fas " + name, "aria-hidden": "true" });

    async function api(path, options = {}) {
        const response = await fetch(path, {
            credentials: "same-origin", ...options,
            headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
        });
        let body = null;
        try { body = await response.json(); } catch { /* empty body */ }
        if (!response.ok) {
            // A bare 404 (no error code) means the feature is switched off server-side.
            const error = new Error(response.status === 404 && !body?.code ? messageForStatus(404) : body?.error || messageForStatus(response.status));
            error.status = response.status; error.code = body?.code; error.body = body;
            throw error;
        }
        return body;
    }
    function messageForStatus(status) {
        if (status === 401) return "Session expirée : reconnecte-toi.";
        if (status === 403) return "Accès réservé aux administrateurs.";
        if (status === 404) return "La gestion des avatars est désactivée.";
        if (status === 413) return "Fichier trop volumineux.";
        if (status === 429) return "Trop d’envois : réessaie dans quelques minutes.";
        return "Erreur réseau ou serveur. Réessaie.";
    }

    function notice(kind, text) {
        const box = $("page-notice");
        box.replaceChildren();
        if (!text) return;
        box.append(el("div", { class: "notice " + (kind ? "is-" + kind : "") },
            icon(kind === "error" ? "fa-triangle-exclamation" : "fa-circle-check"), el("span", { text })));
        if (kind === "success") setTimeout(() => { if (box.textContent.includes(text)) box.replaceChildren(); }, 5000);
    }

    // ── Catalog ─────────────────────────────────────────────────────────────
    function filters() {
        return { q: $("filter-q").value.trim(), category: $("filter-category").value, status: $("filter-status").value };
    }

    async function load() {
        const catalog = $("catalog");
        state.loading = true;
        catalog.setAttribute("aria-busy", "true");
        catalog.replaceChildren(el("div", { class: "avatar-grid" },
            Array.from({ length: 8 }, () => el("div", { class: "skeleton", "aria-hidden": "true" }))));
        $("result-count").textContent = "Chargement…";
        const { q, category, status } = filters();
        const query = new URLSearchParams({ page: String(state.page), limit: String(PAGE_SIZE), status });
        if (q) query.set("q", q);
        if (category) query.set("category", category);
        try {
            const data = await api(API + "?" + query);
            if (!data.avatars.length && state.page > 1 && data.total > 0) { state.page = Math.ceil(data.total / PAGE_SIZE); return load(); }
            Object.assign(state, { avatars: data.avatars, total: data.total, categories: data.categories });
            renderCategories();
            renderCatalog();
        } catch (error) {
            catalog.replaceChildren(el("div", { class: "state-panel", role: "alert" },
                icon("fa-plug-circle-exclamation"), el("h2", { text: "Impossible de charger le catalogue" }),
                el("p", { text: error.code === "SOCIAL_NOT_READY" ? "Les migrations du catalogue ne sont pas encore appliquées sur cette base." : error.message }),
                el("button", { type: "button", class: "btn btn-ghost", onclick: load }, icon("fa-rotate-right"), "Réessayer")));
            $("result-count").textContent = "";
            $("pager").hidden = true;
        } finally {
            state.loading = false;
            catalog.setAttribute("aria-busy", "false");
        }
    }

    function renderCategories() {
        const select = $("filter-category");
        const current = select.value;
        select.replaceChildren(el("option", { value: "", text: "Toutes" }),
            ...state.categories.map(c => el("option", { value: c.category, text: `${CATS.label(c.category)} (${c.count})` })));
        select.value = state.categories.some(c => c.category === current) ? current : "";
        for (const field of ["default", "edit"]) fillCategorySelect(field, $(field + "-category").value);
    }

    // Category selector: suggested categories, then those already used, then « Nouvelle catégorie… ».
    function fillCategorySelect(field, current) {
        const select = $(field + "-category");
        const ids = [...CATS.PRESETS.map(p => p.id), ...state.categories.map(c => c.category)];
        if (current && current !== NEW_CATEGORY) ids.push(current);
        const unique = [...new Set(ids)];
        select.replaceChildren(...unique.map(id => el("option", { value: id, text: CATS.label(id) + (CATS.isLocked(id) ? " 🔒" : "") })),
            el("option", { value: NEW_CATEGORY, text: "➕ Nouvelle catégorie…" }));
        select.value = current && unique.includes(current) ? current : current === NEW_CATEGORY ? NEW_CATEGORY : "normal";
        syncCategory(field, false);
    }
    function readCategory(field) {
        const value = $(field + "-category").value;
        return value === NEW_CATEGORY ? categoryId($(field + "-category-new").value) : value;
    }
    // Shows the new-category field and applies the locked-category defaults (Légendes → À débloquer + Légendaire).
    function syncCategory(field, applyDefaults) {
        const value = $(field + "-category").value;
        const input = $(field + "-category-new");
        input.hidden = value !== NEW_CATEGORY;
        input.required = value === NEW_CATEGORY;
        const hint = $(field + "-category").closest(".category-field").querySelector("[data-category-hint]");
        const locked = CATS.isLocked(value);
        hint.classList.toggle("is-locked", locked);
        hint.textContent = locked ? "Avatars légendaires : « À débloquer » et rareté Légendaire — visibles ici, pas encore proposés aux élèves."
            : value === NEW_CATEGORY ? "Ex. « Animaux », « Super-héros » ; enregistrée sans accents (animaux, super-heros)."
            : "Normal, Espace, Garçons, Filles, Légendes… ou une nouvelle catégorie.";
        if (applyDefaults && locked) {
            $(field + "-availability").value = "unlockable";
            if ($(field + "-rarity")) $(field + "-rarity").value = "legendary";
        }
    }
    for (const field of ["default", "edit"]) {
        $(field + "-category").addEventListener("change", () => {
            syncCategory(field, true);
            if ($(field + "-category").value === NEW_CATEGORY) $(field + "-category-new").focus();
        });
    }
    fillCategorySelect("default", "normal");
    fillCategorySelect("edit", "normal");

    function renderCatalog() {
        const catalog = $("catalog");
        const { q, category, status } = filters();
        const filtered = Boolean(q || category || status !== "all");
        $("result-count").textContent = state.total === 0 ? "" :
            `${state.total} avatar${state.total > 1 ? "s" : ""}${filtered ? " correspondant aux filtres" : ""}`;
        if (!state.avatars.length) {
            catalog.replaceChildren(filtered
                ? el("div", { class: "state-panel" }, icon("fa-magnifying-glass"), el("h2", { text: "Aucun avatar ne correspond" }),
                    el("p", { text: "Modifie la recherche ou réinitialise les filtres." }))
                : el("div", { class: "state-panel" }, icon("fa-user-astronaut"), el("h2", { text: "Aucun avatar pour l’instant" }),
                    el("p", { text: "Le catalogue est vide : les élèves voient leurs initiales. Ajoute tes propres créations pour leur proposer des avatars." }),
                    el("button", { type: "button", class: "btn btn-primary", onclick: openUpload }, icon("fa-cloud-arrow-up"), "Ajouter des avatars")));
            $("pager").hidden = true;
            return;
        }
        catalog.replaceChildren(el("ul", { class: "avatar-grid", role: "list", style: "list-style:none;margin:0;padding:0" },
            state.avatars.map(card)));
        const pages = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
        $("pager").hidden = pages <= 1;
        $("page-label").textContent = `Page ${state.page} / ${pages}`;
        $("page-prev").disabled = state.page <= 1;
        $("page-next").disabled = state.page >= pages;
    }

    function card(avatar) {
        const status = !avatar.has_image ? el("span", { class: "chip is-missing" }, icon("fa-image"), "Sans image")
            : avatar.is_active ? el("span", { class: "chip is-active" }, icon("fa-circle-check"), "Actif")
                : el("span", { class: "chip is-inactive" }, icon("fa-circle-pause"), "Inactif");
        const used = avatar.usage_count > 0;
        const thumb = el("div", { class: "avatar-thumb" });
        if (avatar.image_url) thumb.append(el("img", { src: avatar.image_url, alt: "", loading: "lazy", width: "120", height: "120" }));
        else thumb.append(icon("fa-user"));
        const toggle = el("button", {
            type: "button", class: "btn btn-ghost btn-sm", disabled: !avatar.has_image && !avatar.is_active,
            title: !avatar.has_image ? "Ajoute une image avant d’activer" : null,
            onclick: () => avatar.is_active ? confirmDeactivate(avatar) : setActive(avatar, true),
        }, icon(avatar.is_active ? "fa-toggle-on" : "fa-toggle-off"), avatar.is_active ? "Désactiver" : "Activer");
        return el("li", { class: "avatar-card" + (avatar.is_active ? "" : " is-inactive"), "data-avatar-id": avatar.id },
            thumb,
            el("h2", { class: "avatar-name", text: avatar.name }),
            el("code", { class: "avatar-slug", text: avatar.slug, title: "Identifiant stable" }),
            el("div", { class: "chips" }, status,
                el("span", { class: "chip" }, icon("fa-tag"), CATS.label(avatar.category)),
                avatar.availability === "unlockable" ? el("span", { class: "chip is-future" }, icon("fa-lock"), "À débloquer") : el("span", { class: "chip" }, "Gratuit"),
                avatar.rarity ? el("span", { class: "chip is-future", text: RARITY[avatar.rarity] || avatar.rarity }) : null),
            el("p", { class: "usage" + (used ? " is-used" : "") }, icon(used ? "fa-users" : "fa-user-slash"), " ",
                used ? `Attribué à ${avatar.usage_count} élève${avatar.usage_count > 1 ? "s" : ""}` : "Attribué à aucun élève"),
            el("div", { class: "card-actions" },
                el("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => openEdit(avatar) }, icon("fa-pen"), "Modifier"),
                toggle,
                el("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => replaceImage(avatar) }, icon("fa-image"), avatar.has_image ? "Remplacer l’image" : "Ajouter l’image"),
                el("button", {
                    type: "button", class: "btn btn-danger btn-sm", disabled: used,
                    title: used ? "Utilisé par des élèves : désactive-le plutôt" : null, onclick: () => confirmDelete(avatar),
                }, icon("fa-trash"), "Supprimer")));
    }

    async function setActive(avatar, isActive) {
        try {
            await api(`${API}/${avatar.id}`, { method: "PATCH", body: JSON.stringify({ isActive }) });
            notice("success", isActive ? `« ${avatar.name} » est maintenant proposé aux élèves.` : `« ${avatar.name} » n’est plus proposé aux nouveaux choix.`);
            await load();
        } catch (error) { notice("error", error.message); }
    }

    // ── Dialog helpers ──────────────────────────────────────────────────────
    let lastFocus = null;
    function openDialog(dialog) {
        lastFocus = document.activeElement;
        dialog.showModal();
    }
    for (const dialog of document.querySelectorAll("dialog")) {
        dialog.addEventListener("click", event => {
            if (event.target.closest("[data-close]")) dialog.close();
        });
        dialog.addEventListener("close", () => { lastFocus?.focus?.(); });
    }

    function confirmAction({ title, text, action, danger = false }) {
        $("confirm-title").textContent = title;
        $("confirm-text").textContent = text;
        const ok = $("confirm-ok");
        ok.textContent = action;
        ok.className = danger ? "btn btn-danger" : "btn btn-primary";
        return new Promise(resolve => {
            const dialog = $("confirm-dialog");
            const done = value => { ok.onclick = null; dialog.removeEventListener("close", cancel); resolve(value); };
            const cancel = () => done(false);
            ok.onclick = () => { dialog.removeEventListener("close", cancel); dialog.close(); done(true); };
            dialog.addEventListener("close", cancel);
            openDialog(dialog);
            ok.focus();
        });
    }

    async function confirmDeactivate(avatar) {
        const users = avatar.usage_count;
        const ok = await confirmAction({
            title: "Désactiver cet avatar ?",
            text: users > 0
                ? `« ${avatar.name} » est attribué à ${users} élève${users > 1 ? "s" : ""}. Ils le gardent sur leur profil, mais plus personne ne pourra le choisir.`
                : `« ${avatar.name} » ne sera plus proposé aux élèves. Tu pourras le réactiver à tout moment.`,
            action: "Désactiver",
        });
        if (ok) setActive(avatar, false);
    }

    async function confirmDelete(avatar) {
        const ok = await confirmAction({
            title: "Supprimer définitivement ?",
            text: `« ${avatar.name} » (${avatar.slug}) et son image seront supprimés. Cette action est irréversible.`,
            action: "Supprimer", danger: true,
        });
        if (!ok) return;
        try {
            await fetch(`${API}/${avatar.id}`, { method: "DELETE", credentials: "same-origin" }).then(async response => {
                if (!response.ok) { const body = await response.json().catch(() => ({})); throw Object.assign(new Error(body.error || messageForStatus(response.status)), { code: body.code }); }
            });
            notice("success", `« ${avatar.name} » a été supprimé.`);
            await load();
        } catch (error) { notice("error", error.message); }
    }

    // ── Edit ────────────────────────────────────────────────────────────────
    let editing = null;
    function openEdit(avatar) {
        editing = avatar;
        $("edit-name").value = avatar.name;
        $("edit-slug").value = avatar.slug;
        fillCategorySelect("edit", avatar.category);
        $("edit-category-new").value = "";
        $("edit-order").value = String(avatar.display_order);
        $("edit-availability").value = avatar.availability;
        $("edit-rarity").value = avatar.rarity || "";
        $("edit-error").hidden = true;
        openDialog($("edit-dialog"));
        $("edit-name").focus();
    }
    $("edit-form").addEventListener("submit", async event => {
        event.preventDefault();
        const category = readCategory("edit");
        const error = $("edit-error");
        if (!CATEGORY.test(category)) { error.textContent = "Catégorie invalide : a-z, chiffres et tirets (30 max)."; error.hidden = false; return; }
        const body = {
            name: $("edit-name").value.trim(), category, displayOrder: Number.parseInt($("edit-order").value || "0", 10),
            availability: $("edit-availability").value, rarity: $("edit-rarity").value || null,
        };
        const save = $("edit-save");
        save.disabled = true;
        try {
            await api(`${API}/${editing.id}`, { method: "PATCH", body: JSON.stringify(body) });
            $("edit-dialog").close();
            notice("success", "Modifications enregistrées.");
            await load();
        } catch (err) {
            error.textContent = err.message; error.hidden = false;
        } finally { save.disabled = false; }
    });

    // ── Image reading and client-side pre-checks (the server re-validates everything) ──
    function readFile(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
            reader.readAsDataURL(file);
        });
    }
    function imageSize(url) {
        return new Promise(resolve => {
            const image = new Image();
            image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
            image.onerror = () => resolve(null);
            image.src = url;
        });
    }
    function precheck(file, size) {
        if (!FORMATS[file.type]) return "Format non accepté (PNG, WebP ou JPEG).";
        if (file.size > MAX_BYTES) return `Fichier trop lourd (${Math.ceil(file.size / 1024)} Ko, 512 Ko maximum).`;
        if (!size) return "Image illisible.";
        if (size.width !== size.height) return `Image non carrée (${size.width} × ${size.height}).`;
        if (size.width < 128 || size.width > 1024) return `Dimensions hors limites (${size.width} px, 128 à 1024).`;
        return null;
    }
    function slugFromName(name) {
        const base = name.replace(/\.[^.]+$/, "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
            .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
        return base || "avatar";
    }
    function nameFromFile(name) {
        const base = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
        return base ? base.charAt(0).toUpperCase() + base.slice(1) : "Avatar";
    }

    async function replaceImage(avatar) {
        const input = $("replace-input");
        input.value = "";
        input.onchange = async () => {
            const file = input.files[0];
            if (!file) return;
            const data = await readFile(file).catch(() => null);
            const problem = data ? precheck(file, await imageSize(data)) : "Lecture du fichier impossible.";
            if (problem) { notice("error", problem); return; }
            try {
                const result = await api(`${API}/${avatar.id}/image`, { method: "PUT", body: JSON.stringify({ data }) });
                notice("success", result.status === "unchanged" ? "Cette image est déjà celle de l’avatar." : `Image de « ${avatar.name} » mise à jour.`);
                await load();
            } catch (error) { notice("error", error.message); }
        };
        input.click();
    }

    // ── Bulk upload ─────────────────────────────────────────────────────────
    function openUpload() {
        if (!state.uploading) { state.items = []; renderUploads(); }
        openDialog($("upload-dialog"));
    }

    async function addFiles(fileList) {
        const used = new Set(state.items.map(item => item.slug));
        for (const file of fileList) {
            let slug = slugFromName(file.name);
            for (let n = 2; used.has(slug); n++) slug = `${slugFromName(file.name).slice(0, 36)}-${n}`;
            used.add(slug);
            const item = { file, slug, name: nameFromFile(file.name), status: "reading", message: "", progress: 0, data: null, preview: null };
            state.items.push(item);
            renderUploads();
            item.data = await readFile(file).catch(() => null);
            item.preview = item.data && FORMATS[file.type] ? item.data : null;
            item.size = item.data ? await imageSize(item.data) : null;
            const problem = item.data ? precheck(file, item.size) : "Lecture du fichier impossible.";
            Object.assign(item, problem ? { status: "invalid", message: problem } : { status: "ready", message: "" });
            renderUploads();
        }
    }

    const STATUS_TEXT = {
        reading: "Lecture…", ready: "Prêt", invalid: "Refusé", uploading: "Envoi…", created: "Ajouté",
        unchanged: "Déjà présent (inchangé)", image_attached: "Image ajoutée", replaced: "Image remplacée", failed: "Échec", exists: "Identifiant déjà utilisé",
    };
    const isDone = item => ["created", "unchanged", "image_attached", "replaced"].includes(item.status);

    function renderUploads() {
        const list = $("upload-list");
        list.replaceChildren(...state.items.map((item, index) => {
            const editable = ["ready", "failed", "exists"].includes(item.status) && !state.uploading;
            const statusClass = isDone(item) ? "is-ok" : ["invalid", "failed", "exists"].includes(item.status) ? "is-error" : "";
            const row = el("li", { class: "upload-item" + (isDone(item) ? " is-done" : statusClass ? " is-failed" : "") },
                item.preview ? el("img", { class: "upload-preview", src: item.preview, alt: "" }) : el("div", { class: "upload-preview", "aria-hidden": "true" }),
                el("div", { class: "upload-fields" },
                    el("label", { class: "field" }, "Nom",
                        el("input", { type: "text", value: item.name, maxlength: "60", disabled: !editable && !["reading"].includes(item.status) ? true : null,
                            oninput: event => { item.name = event.target.value; }, "aria-label": `Nom de ${item.file.name}` })),
                    el("label", { class: "field" }, "Identifiant stable",
                        el("input", { type: "text", value: item.slug, maxlength: "40", spellcheck: "false", disabled: !editable ? true : null,
                            oninput: event => { item.slug = event.target.value.trim().toLowerCase(); }, "aria-label": `Identifiant de ${item.file.name}` })),
                    el("div", { class: "upload-meta" },
                        el("span", { text: item.file.name }),
                        item.size ? el("span", { text: `${item.size.width} × ${item.size.height} px · ${Math.ceil(item.file.size / 1024)} Ko` }) : null,
                        el("span", { class: "upload-status " + statusClass, text: STATUS_TEXT[item.status] || item.status }),
                        item.message ? el("span", { class: statusClass === "is-error" ? "warning" : "", text: item.message }) : null,
                        item.status === "failed" ? el("button", { type: "button", class: "btn btn-ghost btn-sm", disabled: state.uploading ? true : null, onclick: () => runUploads([item]) }, icon("fa-rotate-right"), "Réessayer") : null,
                        item.status === "exists" ? el("button", { type: "button", class: "btn btn-ghost btn-sm", disabled: state.uploading ? true : null, onclick: () => { item.replace = true; runUploads([item]); } }, icon("fa-arrows-rotate"), "Remplacer l’image existante") : null,
                        !state.uploading && !isDone(item) ? el("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => { state.items.splice(index, 1); renderUploads(); }, "aria-label": `Retirer ${item.file.name}` }, icon("fa-xmark"), "Retirer") : null),
                    item.status === "uploading" ? el("progress", { max: "100", value: String(item.progress), "aria-label": `Progression de ${item.file.name}` }) : null));
            return row;
        }));
        const pending = state.items.filter(item => item.status === "ready" || item.status === "failed").length;
        const done = state.items.filter(isDone).length;
        const failed = state.items.filter(item => ["failed", "invalid", "exists"].includes(item.status)).length;
        $("start-upload").disabled = state.uploading || pending === 0;
        $("start-upload").lastChild.textContent = pending > 1 ? ` Envoyer ${pending} avatars` : " Envoyer";
        $("upload-summary").textContent = state.items.length
            ? `${done} réussi${done > 1 ? "s" : ""} · ${failed} en erreur · ${state.items.length} fichier${state.items.length > 1 ? "s" : ""}` : "Aucun fichier sélectionné.";
    }

    function uploadOne(item) {
        return new Promise(resolve => {
            const category = readCategory("default") || "normal";
            if (!SLUG.test(item.slug)) { Object.assign(item, { status: "failed", message: "Identifiant invalide (a-z, 0-9, tirets, 40 max)." }); return resolve(); }
            if (!CATEGORY.test(category)) { Object.assign(item, { status: "failed", message: "Catégorie invalide (a-z, 0-9, tirets)." }); return resolve(); }
            const name = item.name.trim() || nameFromFile(item.file.name);
            const xhr = new XMLHttpRequest();
            xhr.open("PUT", `${API}/by-slug/${encodeURIComponent(item.slug)}`);
            xhr.withCredentials = true;
            xhr.setRequestHeader("Content-Type", "application/json");
            xhr.upload.onprogress = event => { if (event.lengthComputable) { item.progress = Math.round(event.loaded / event.total * 100); renderUploads(); } };
            xhr.onload = () => {
                let body = null;
                try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
                if (xhr.status >= 200 && xhr.status < 300) Object.assign(item, { status: body.status, message: "", progress: 100 });
                else if (body?.code === "AVATAR_EXISTS") Object.assign(item, { status: "exists", message: "Un avatar avec cet identifiant a déjà une autre image." });
                else Object.assign(item, { status: "failed", message: body?.error || messageForStatus(xhr.status) });
                resolve();
            };
            xhr.onerror = () => { Object.assign(item, { status: "failed", message: "Connexion interrompue." }); resolve(); };
            Object.assign(item, { status: "uploading", progress: 0, message: "" });
            renderUploads();
            xhr.send(JSON.stringify({
                name, category, availability: $("default-availability").value, isActive: $("default-active").checked,
                ...(CATS.isLocked(category) ? { rarity: "legendary" } : {}),
                replace: Boolean(item.replace), data: item.data,
            }));
        });
    }

    async function runUploads(items) {
        if (state.uploading) return;
        state.uploading = true;
        const queue = [...items];
        renderUploads();
        // Bounded concurrency: at most CONCURRENCY requests in flight.
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
            while (queue.length) await uploadOne(queue.shift());
        }));
        state.uploading = false;
        items.forEach(item => { item.replace = false; });
        renderUploads();
        const ok = items.filter(isDone).length;
        if (ok) await load();
        notice(ok === items.length ? "success" : "error",
            ok === items.length ? `${ok} avatar${ok > 1 ? "s" : ""} traité${ok > 1 ? "s" : ""}.` : `${ok} sur ${items.length} envoyé${ok > 1 ? "s" : ""}. Vérifie les fichiers en erreur.`);
    }

    // ── Wiring ──────────────────────────────────────────────────────────────
    $("open-upload").addEventListener("click", openUpload);
    $("file-input").addEventListener("change", event => { addFiles([...event.target.files]); event.target.value = ""; });
    const dropzone = $("dropzone");
    dropzone.addEventListener("dragover", event => { event.preventDefault(); dropzone.classList.add("is-over"); });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-over"));
    dropzone.addEventListener("drop", event => { event.preventDefault(); dropzone.classList.remove("is-over"); addFiles([...event.dataTransfer.files]); });
    $("start-upload").addEventListener("click", () => runUploads(state.items.filter(item => item.status === "ready" || item.status === "failed")));
    $("upload-dialog").addEventListener("cancel", event => { if (state.uploading) event.preventDefault(); });
    let searchTimer = 0;
    $("filter-q").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.page = 1; load(); }, 300); });
    $("filter-category").addEventListener("change", () => { state.page = 1; load(); });
    $("filter-status").addEventListener("change", () => { state.page = 1; load(); });
    $("filters").addEventListener("submit", event => event.preventDefault());
    $("filters").addEventListener("reset", () => setTimeout(() => { state.page = 1; load(); }, 0));
    $("page-prev").addEventListener("click", () => { state.page = Math.max(1, state.page - 1); load(); });
    $("page-next").addEventListener("click", () => { state.page += 1; load(); });

    window.avatarAdmin = { load, state }; // test/debug hook (no privileged capability)
    load();
})();
