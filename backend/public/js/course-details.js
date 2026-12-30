// =====================================================
// Course Details Page - Backend Integration (French)
// =====================================================

let currentCourse = null;
let currentCourseHasAccess = false;
let currentCourseProgress = { completedIds: [] };
const lessonCompletionSaves = new Map();
let currentEnrollment = null;
let currentLiveSessions = [];
let courseOverview = null;
let playerReturnTab = 'chapters';
let lessonRequest = 0;
// Must match the two-column breakpoint in course-details.css.
const COURSE_WIDE_LAYOUT = '(min-width: 1200px)';
const COURSE_CATEGORY_LABELS = {
    'bac-info': 'Bac Informatique',
    'bac-math': 'Bac Mathématiques',
    'web-dev': 'Développement Web',
    'general': 'Général'
};

// The open lesson lives in the URL (?id=<course>&lesson=<lesson>) so a refresh reopens it.
const LAST_COURSE_KEY = 'synta:last-course';

/*
 * Practice editor shown beside the lesson ("Code Pratique" tab). It is the Code Pratique page itself in
 * embed mode, so the editor, console, input() and variables behave exactly as on /app/code-pratique.
 * To offer another language later (e.g. C++ for university students), change this runtime only:
 * the page receives it as ?lang= and the tab label follows.
 */
const LESSON_CODE_RUNTIME = { lang: 'python', label: 'Code Pratique', fileExtensions: /\.py$/i };

function lessonCodeFrameUrl() {
    return '/app/code-pratique?' + new URLSearchParams({ embed: '1', lang: LESSON_CODE_RUNTIME.lang });
}

/** Creates the embedded practice editor the first time the Code Pratique tab opens (keeps lessons light). */
function ensureLessonCodeFrame(root = document) {
    const panel = root.querySelector('[data-lesson-code-panel]');
    if (!panel) return null;
    let frame = panel.querySelector('iframe.lesson-code-frame');
    if (!frame) {
        frame = document.createElement('iframe');
        frame.className = 'lesson-code-frame';
        frame.title = LESSON_CODE_RUNTIME.label;
        frame.src = lessonCodeFrameUrl();
        panel.appendChild(frame);
    }
    return frame;
}

/** Shows a queued practice file in the embedded editor; returns false when the lesson has no editor tab. */
function openInLessonCodePanel() {
    const courseMain = document.querySelector('.course-main');
    if (!courseMain?.querySelector('[data-lesson-code-panel]') || typeof courseMain.lessonTabSelect !== 'function') return false;
    courseMain.lessonTabSelect('code');
    const frame = ensureLessonCodeFrame(courseMain);
    // Already loaded: hand over the queued file now. Still loading: the editor reads it when it boots.
    try { frame?.contentWindow?.loadPracticeStarterFile?.(); } catch { /* same-origin; ignore if not ready */ }
    return true;
}

/** A PDF resource with a link the browser can show inline (signed preview URL). */
function isReadablePdf(resource) {
    return /\.pdf$/i.test(String(resource?.file_name || resource?.title || '')) && Boolean(resource?.preview_url);
}

/**
 * PDF reader tab: shows one PDF of the lesson/replay in the page (browser PDF viewer in a frame),
 * a switcher when there are several, and « Nouvel onglet » for students who prefer another page.
 */
function showLessonPdf(root, resource) {
    const panel = root.querySelector('[data-lesson-pdf-panel]');
    const pdfs = root.lessonPdfs || [];
    if (!panel || !pdfs.length) return false;
    const selected = pdfs.includes(resource) ? resource : pdfs[0];
    const name = selected.title || selected.file_name || 'Document PDF';
    panel.replaceChildren();
    const bar = document.createElement('div');
    bar.className = 'lesson-pdf-bar';
    if (pdfs.length > 1) {
        const picker = document.createElement('select');
        picker.className = 'lesson-pdf-picker';
        picker.setAttribute('aria-label', 'Choisir le PDF');
        pdfs.forEach((pdf, index) => {
            const option = new Option(pdf.title || pdf.file_name || `PDF ${index + 1}`, String(index), false, pdf === selected);
            picker.add(option);
        });
        picker.addEventListener('change', () => showLessonPdf(root, pdfs[Number(picker.value)]));
        bar.append(picker);
    } else {
        const label = document.createElement('span');
        label.className = 'lesson-pdf-name';
        label.dir = 'auto';
        label.textContent = name;
        bar.append(label);
    }
    const external = document.createElement('a');
    external.className = 'lesson-pdf-external';
    external.href = selected.preview_url;
    external.target = '_blank';
    external.rel = 'noopener noreferrer';
    external.title = 'Ouvrir dans un nouvel onglet';
    external.setAttribute('aria-label', 'Ouvrir ' + name + ' dans un nouvel onglet');
    external.innerHTML = '<i class="fas fa-up-right-from-square" aria-hidden="true"></i><span>Nouvel onglet</span>';
    bar.append(external);
    const frame = document.createElement('iframe');
    frame.className = 'lesson-pdf-frame';
    frame.title = name;
    frame.referrerPolicy = 'no-referrer';
    // Reading view: no thumbnail sidebar / toolbar, pages fitted to the panel width (Chrome, Edge, Firefox).
    // The fragment never reaches the server, so the signed link stays valid; « Nouvel onglet » keeps the full viewer.
    frame.src = selected.preview_url.split('#')[0] + '#toolbar=0&navpanes=0&view=FitH';
    panel.append(bar, frame);
    panel.dataset.loaded = 'true';
    return true;
}

/** « Ouvrir le PDF »: opens the file in the PDF tab of this page; returns false when there is no PDF tab. */
function openInLessonPdfPanel(resource) {
    const courseMain = document.querySelector('.course-main');
    if (!courseMain?.querySelector('[data-lesson-pdf-panel]') || typeof courseMain.lessonTabSelect !== 'function') return false;
    showLessonPdf(courseMain, resource);
    courseMain.lessonTabSelect('pdf');
    return true;
}

/** Course page URL for the current course, with the open lesson (?lesson=) or replay (?replay=&part=), or neither. */
function courseDetailsUrl(lessonId = null, replay = null) {
    const params = new URLSearchParams(window.location.search);
    if (currentCourse?.id) params.set('id', currentCourse.id);
    if (lessonId) params.set('lesson', lessonId);
    else params.delete('lesson');
    if (replay?.id) params.set('replay', replay.id);
    else params.delete('replay');
    if (replay?.id && replay.part > 0) params.set('part', String(replay.part));
    else params.delete('part');
    return window.location.pathname + '?' + params.toString();
}

/** Writes the open lesson (or nothing) into the current history entry, keeping Turbo's state. */
function syncLessonUrl(lessonId = null) {
    syncPlayerUrl(lessonId, null);
}

/** Writes the open replay into the current history entry, so a refresh reopens it. */
function syncReplayUrl(replayId, part = 0) {
    syncPlayerUrl(null, replayId ? { id: replayId, part } : null);
}

function syncPlayerUrl(lessonId, replay) {
    const url = courseDetailsUrl(lessonId, replay);
    const { lessonId: _lesson, replayId: _replay, replayPart: _part, ...state } = history.state || {};
    if (lessonId) state.lessonId = lessonId;
    if (replay?.id) Object.assign(state, { replayId: replay.id, replayPart: replay.part || 0 });
    const same = url === window.location.pathname + window.location.search
        && state.lessonId === history.state?.lessonId && state.replayId === history.state?.replayId
        && state.replayPart === history.state?.replayPart;
    if (!same) history.replaceState(state, '', url);
}

/** Replay of the current course that has a recording, or null. */
function findCourseReplay(replayId) {
    return (currentLiveSessions || []).find(session => String(session.id) === String(replayId) && session.replay_url) || null;
}

function openCourseReplay(session, partIndex = 0) {
    const parts = session.replay_parts || [];
    const part = Number.isInteger(partIndex) && partIndex > 0 && partIndex < parts.length ? partIndex : 0;
    openReplayPlayer(session.replay_url, session.title, session.resources || [], session.id, { partIndex: part });
}

function rememberLastCourse(courseId) {
    try { localStorage.setItem(LAST_COURSE_KEY, courseId); } catch { /* storage optional */ }
}

window.addEventListener('popstate', event => {
    if (courseOverview && !event.state?.coursePlayer) {
        switchCoursePlayerTo(playerReturnTab, false);
    } else if (!courseOverview && event.state?.coursePlayer && currentCourse) {
        // Forward into a lesson or replay entry: reopen it (lessons paused, so the resume prompt can show).
        const replay = event.state.replayId && findCourseReplay(event.state.replayId);
        if (replay) openCourseReplay(replay, Number(event.state.replayPart) || 0);
        else if (event.state.lessonId && findCourseLesson(event.state.lessonId)) playLesson(event.state.lessonId, { autoplay: false });
        else syncLessonUrl(null);
    }
});

/** Lesson (or mini-défi) of the current course, or null. */
function findCourseLesson(lessonId) {
    for (const module of currentCourse?.modules || []) {
        const lesson = (module.lessons || []).find(item => String(item.id) === String(lessonId));
        if (lesson) return lesson;
    }
    return null;
}

/** Opens the lesson named in ?lesson= when it exists and is open to this student; otherwise shows the chapters. */
async function openLessonFromUrl(lessonId) {
    const lesson = findCourseLesson(lessonId);
    const row = document.querySelector(`.lesson-item[data-lesson-id="${CSS.escape(String(lessonId))}"]`);
    const locked = !lesson || !row || row.classList.contains('locked');
    if (locked) {
        syncLessonUrl(null);
        return;
    }
    // Refresh or back/forward: this entry already is the lesson, so mark it and add no history entry.
    // New link (shared or typed): this entry becomes the chapter list and the lesson gets its own entry, so Back returns to the list.
    const navigationType = performance.getEntriesByType?.('navigation')?.[0]?.type;
    if (navigationType === 'reload' || navigationType === 'back_forward') {
        history.replaceState({ ...(history.state || {}), coursePlayer: true, lessonId: lesson.id }, '', window.location.href);
    } else if (!history.state?.coursePlayer) {
        syncLessonUrl(null);
    }
    await playLesson(lesson.id, { autoplay: false });
    if (!courseOverview) {
        // The lesson could not open (access, network): stay on the chapters with a clean entry.
        const { coursePlayer, lessonId: _lesson, ...state } = history.state || {};
        history.replaceState(state, '', courseDetailsUrl(null));
    }
}

async function initCourseDetailsPage() {
    const urlParams = new URLSearchParams(window.location.search);
    let courseId = urlParams.get('id');
    // Simple check to ensure we are actually on the course details page
    if (!document.querySelector('.course-details-page-marker') && !window.location.pathname.includes('course-details')) {
        return;
    }

    if (!courseId) {
        // Fallback: reopen the last course this student opened on this device.
        try { courseId = localStorage.getItem(LAST_COURSE_KEY); } catch { courseId = null; }
        if (courseId) {
            urlParams.set('id', courseId);
            ['lesson', 'replay', 'part'].forEach(name => urlParams.delete(name));
            history.replaceState(history.state, '', window.location.pathname + '?' + urlParams.toString());
        }
    }

    if (!courseId) {
        showError('ID du cours manquant');
        setTimeout(() => {
            window.location.href = '/app/courses';
        }, 2000);
        return;
    }

    setupCourseRail();
    window.matchMedia(COURSE_WIDE_LAYOUT).addEventListener('change', positionCourseHero);
    positionCourseHero();
    await loadCourseDetails(courseId);
    if (!currentCourse) return;
    rememberLastCourse(currentCourse.id);
    const lessonId = urlParams.get('lesson');
    if (lessonId && !urlParams.get('replay')) await openLessonFromUrl(lessonId);
    else if (lessonId) syncLessonUrl(null);
    const replayId = urlParams.get('replay');
    if (replayId) openReplayFromUrl(replayId, Number(urlParams.get('part')) || 0);
}

/** Opens the replay named in ?replay= (refresh, back/forward, calendar or shared link); otherwise shows the replay list. */
function openReplayFromUrl(replayId, partIndex = 0) {
    setCourseContentTab('live');
    const replay = findCourseReplay(replayId);
    if (!replay) {
        syncLessonUrl(null);
        return;
    }
    // Refresh or back/forward: this entry already is the replay. New link: this entry becomes the replay list
    // and the replay gets its own entry, so Back returns to the list (same rule as ?lesson=).
    const navigationType = performance.getEntriesByType?.('navigation')?.[0]?.type;
    if (navigationType === 'reload' || navigationType === 'back_forward') {
        history.replaceState({ ...(history.state || {}), coursePlayer: true }, '', window.location.href);
    } else if (!history.state?.coursePlayer) {
        syncLessonUrl(null);
    }
    openCourseReplay(replay, partIndex);
    if (!courseOverview) syncLessonUrl(null); // the replay could not open (invalid link)
}

/**
 * Cinema mode collapses the app menu to the icon rail temporarily; leaving it restores the student's own
 * sidebar preference (global SyntaRail, partials/sidebar.ejs). The toggle itself is the global sidebar button.
 */
function setCourseRail(on) {
    window.SyntaRail?.cinema(on);
}

function setupCourseRail() { /* the global sidebar toggle (SyntaRail) replaces the former page-specific button */ }
function positionCourseHero() {
    const layout = document.querySelector('.course-layout');
    const hero = layout?.querySelector('.course-hero');
    if (!hero) return;
    const column = window.matchMedia(COURSE_WIDE_LAYOUT).matches ? '.course-sidebar' : '.course-main';
    const destination = layout.querySelector(column);
    if (hero.parentElement !== destination) destination?.prepend(hero);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCourseDetailsPage);
} else {
    initCourseDetailsPage();
}

document.addEventListener('click', (event) => {
    if (courseOverview && event.target.closest('.course-details-container > .back-link, [data-lesson-back]')) {
        event.preventDefault();
        switchCoursePlayerTo(playerReturnTab);
        return;
    }
    const replayButton = event.target.closest('[data-replay-url]');
    if (replayButton) {
        openReplayPlayer(replayButton.dataset.replayUrl, replayButton.dataset.replayTitle, JSON.parse(replayButton.dataset.replayResources || '[]'), replayButton.dataset.sessionId);
        return;
    }
    const tab = event.target.closest('[data-course-tab]');
    if (!tab) return;
    setCourseContentTab(tab.dataset.courseTab);
});

document.addEventListener('keydown', event => {
    if (!event.target.matches('[data-course-tab]')) return;
    const tabs = [...document.querySelectorAll('[data-course-tab]:not([hidden])')];
    const index = tabs.indexOf(event.target);
    const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[next].click();
    tabs[next].focus();
});

function setCourseContentTab(selected) {
    const visibleTabs = [...document.querySelectorAll('[data-course-tab]:not([hidden])')];
    // With no visible tab (empty course) the requested panel is still shown, alone.
    if (visibleTabs.length && !visibleTabs.some(tab => tab.dataset.courseTab === selected)) selected = visibleTabs[0].dataset.courseTab;
    document.querySelectorAll('[data-course-tab]').forEach(button => {
        const active = button.dataset.courseTab === selected;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', String(active));
        button.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll('.course-content-panel').forEach(panel => {
        const active = panel.id === `${selected}-panel`;
        panel.hidden = !active;
        panel.classList.toggle('is-active', active);
    });
}

function configureCourseTabs(modules, sessions, hasAccess) {
    const chapters = document.getElementById('chapters-tab');
    const replays = document.getElementById('live-tab');
    chapters.hidden = modules.length === 0;
    replays.hidden = sessions?.length === 0;
    document.querySelector('.course-content-tabs').hidden = chapters.hidden && replays.hidden;
    // A course with nothing yet (« Bientôt disponible ») keeps the chapters panel and its message, not an empty replay list.
    const nothingYet = chapters.hidden && replays.hidden;
    setCourseContentTab(chapters.hidden && !nothingYet ? 'live' : 'chapters');
    if (!hasAccess) return;
    const scope = document.querySelector('.course-content-tabs')?.dataset.viewer;
    if (!scope) return;
    if (modules.length) watchCourseRevision(chapters, `synta:chapter-revision:${scope}:${currentCourse.id}`,
        modules.map(module => [module.id, module.title, module.description, module.order_index,
            module.lessons?.map(lesson => [lesson.id, lesson.revision])]));
    if (sessions) watchCourseRevision(document.getElementById('live-tab'), `synta:live-revision:${scope}:${currentCourse.id}`,
        sessions.map(session => [session.id, session.revision, (session.resources || []).map(resource => resource.id).sort()])
            .sort(([a], [b]) => a.localeCompare(b)));
}

function watchCourseRevision(tab, key, entries) {
    const revision = JSON.stringify(entries);
    try {
        const previous = localStorage.getItem(key);
        if (previous === null) localStorage.setItem(key, revision);
        else if (previous !== revision) {
            const dot = tab.querySelector('.course-unread-dot');
            dot.hidden = false;
            tab.addEventListener('click', () => {
                dot.hidden = true;
                try { localStorage.setItem(key, revision); } catch { /* Storage can be disabled. */ }
            }, { once: true });
        }
    } catch { /* Storage can be disabled. */ }
}

function switchCoursePlayerTo(panelName, leaveHistory = true) {
    lessonRequest++;
    document.querySelector('video.course-replay-player')?.pause();
    const video = document.getElementById('current-lesson-video');
    if (video && Number.isFinite(video.currentTime) && video.dataset.lessonId) {
        video.pause();
        void persistLessonVideoPosition(video, true);
    }
    restoreCourseContent();
    setCourseContentTab(panelName);
    if (leaveHistory && history.state?.coursePlayer) history.back();
    else syncLessonUrl(null);
    document.getElementById(panelName === 'live' ? 'live-tab' : 'chapters-tab')?.focus({ preventScroll: true });
    document.querySelector('.course-content-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * Phase 2 (LEARNING_LESSON_EVIDENCE): remembers the media seconds actually played (continuous playback only; a seek
 * starts a new segment). The server checks them against wall-clock time. No focus, camera or keystroke tracking.
 */
function trackPlayedSegments(video) {
    video.playedSegments = [];
    video.lastPlayedAt = null;
    video.addEventListener('seeking', () => { video.lastPlayedAt = null; });
    video.addEventListener('timeupdate', () => {
        if (video.paused || video.seeking) { video.lastPlayedAt = null; return; }
        const now = video.currentTime;
        const last = video.lastPlayedAt;
        const current = video.playedSegments.at(-1);
        if (last !== null && current && now > last && now - last <= 2 && current[1] === last) current[1] = now;
        else video.playedSegments.push([now, now]);
        video.lastPlayedAt = now;
    });
}

async function persistLessonVideoPosition(video, force = false) {
    if (!video?.dataset.lessonId || video.readyState < 1 || !Number.isFinite(video.currentTime)) return;
    const position = Math.floor(video.currentTime);
    const lastSaved = Number(video.dataset.lastSavedPosition) || 0;
    if (!force && Math.abs(position - lastSaved) < 10) return;
    if (video.positionSavePromise) return video.positionSavePromise;

    // Phase 2 evidence: the segments actually played since the last save ride along (never when the flag is off).
    const segments = video.playedSegments ? video.playedSegments.filter(([start, end]) => end - start >= 0.5).slice(-20)
        .map(([start, end]) => [Math.round(start * 10) / 10, Math.round(end * 10) / 10]) : null;
    const evidence = segments ? { segments, duration: Number.isFinite(video.duration) ? Math.round(video.duration) : undefined } : null;
    if (segments) video.playedSegments = video.lastPlayedAt === null ? [] : [[video.lastPlayedAt, video.lastPlayedAt]];
    video.positionSavePromise = window.SyntaAPI.updateVideoPosition(video.dataset.lessonId, position, evidence)
        .then(result => {
            video.dataset.lastSavedPosition = String(position);
            if (result?.xp) window.SyntaXP?.reward(result.xp);
        })
        .catch(error => console.warn('Could not save lesson position:', error.message))
        .finally(() => { video.positionSavePromise = null; });
    return video.positionSavePromise;
}

/**
 * Load course details with modules and lessons
 */
async function loadCourseDetails(courseId) {
    try {
        // Course structure and access status do not depend on one another.
        const [course, hasAccess] = await Promise.all([
            window.SyntaAPI.fetchCourseDetails(courseId),
            checkUserAccess(courseId)
        ]);

        if (!course) {
            showError('Cours non trouvé');
            setTimeout(() => window.location.href = '/app/courses', 2000);
            return;
        }

        currentCourse = course;
        currentCourseHasAccess = Boolean(hasAccess);

        let liveSessions = [];
        currentLiveSessions = [];
        let liveSessionsLoaded = false;
        let resourceTypes = null;
        let courseProgress = null;
        if (!hasAccess) {
            try {
                const response = await fetch('/api/live/course/' + encodeURIComponent(courseId), { credentials: 'include', cache: 'no-store' });
                if (response.ok) currentLiveSessions = (await response.json()).filter(item => item.free_replay && item.replay_url);
            } catch { /* Keep catalogue previews available. */ }
            const available = new Set(currentLiveSessions.map(item => item.id));
            liveSessions = (course.replay_previews || []).filter(item => !available.has(item.id))
                .map(session => ({ ...session, locked: true })).concat(currentLiveSessions)
                .sort((a,b) => new Date(b.scheduled_at) - new Date(a.scheduled_at));
            liveSessionsLoaded = true;
        }
        if (hasAccess) {
            const [liveResult, resourceResult, progressResult] = await Promise.allSettled([
                fetch(`/api/live/course/${encodeURIComponent(courseId)}`, { credentials: 'include' })
                    .then(response => {
                        if (!response.ok) throw new Error(`Live sessions request failed (${response.status})`);
                        return response.json();
                    }),
                fetch(`/api/courses/${encodeURIComponent(courseId)}/resource-types`, { credentials: 'include' })
                    .then(response => response.ok ? response.json() : null),
                fetch(`/api/tracking/course-progress/${encodeURIComponent(courseId)}`, { credentials: 'include' })
                    .then(response => response.ok ? response.json() : null)
            ]);

            if (liveResult.status === 'fulfilled') {
                liveSessions = liveResult.value.filter(session => session.replay_url);
                currentLiveSessions = liveSessions;
                liveSessionsLoaded = true;
            } else console.error('Live sessions fetch error:', liveResult.reason);
            if (resourceResult.status === 'fulfilled') resourceTypes = resourceResult.value?.types ?? null;
            else console.error('Course documents fetch error:', resourceResult.reason);
            if (progressResult.status === 'fulfilled') courseProgress = progressResult.value;
            else console.error('Progress fetch error:', progressResult.reason);
        }

        // Modules & lessons are already nested in the course response
        const modulesWithLessons = course.modules || [];

        // Count total lessons
        const totalLessons = modulesWithLessons.reduce((sum, module) =>
            sum + (module.lessons || []).filter(lesson => lesson.type !== 'quiz').length, 0);

        currentCourseProgress = courseProgress || { completedIds: [] };
        // Render course information
        await renderCourseInfo(course, totalLessons, hasAccess, courseProgress, liveSessionsLoaded ? liveSessions.length : null);
        renderCourseLiveSessions(liveSessions, hasAccess, liveSessionsLoaded);
        renderCourseResourceTypes(resourceTypes, hasAccess);

        // Render modules and lessons
        renderModulesAndLessons(modulesWithLessons, hasAccess, courseProgress);
        configureCourseTabs(modulesWithLessons, liveSessionsLoaded ? liveSessions : null, hasAccess);

    } catch (error) {
        console.error('Erreur lors du chargement du cours:', error);
        showError('Une erreur s\'est produite lors du chargement des détails du cours');
    }
}

function renderCourseResourceTypes(types, hasAccess) {
    const container = document.getElementById('course-resources-list');
    if (!container) return;
    if (!hasAccess) {
        container.textContent = 'Les fichiers sont accessibles avec le cours.';
        return;
    }
    if (!Array.isArray(types) || !types.length) {
        container.textContent = types === null ? 'Formats temporairement indisponibles.' : 'Aucun fichier ajouté pour le moment.';
        return;
    }
    const formats = {
        pdf: ['PDF', 'Document PDF', 'file-pdf', 'pdf'],
        py: ['PY', 'Code Python', 'file-code', 'code'],
        doc: ['DOC', 'Document Word', 'file-word', 'document'],
        docx: ['DOCX', 'Document Word', 'file-word', 'document'],
        xls: ['XLS', 'Tableur', 'file-excel', 'sheet'],
        xlsx: ['XLSX', 'Tableur', 'file-excel', 'sheet'],
        ppt: ['PPT', 'Présentation', 'file-powerpoint', 'pdf'],
        pptx: ['PPTX', 'Présentation', 'file-powerpoint', 'pdf'],
        zip: ['ZIP', 'Archive', 'file-archive', 'archive'],
    };
    const list = document.createElement('ul');
    list.className = 'resource-format-list';
    for (const type of new Set(types)) {
        if (typeof type !== 'string' || !/^[a-z0-9]{1,12}$/.test(type)) continue;
        const [extension, name, symbol, color] = Object.hasOwn(formats, type) ? formats[type] :
            [type === 'file' ? 'FILE' : type.toUpperCase(), type === 'file' ? 'Autre fichier' : 'Fichier ' + type.toUpperCase(), 'file-alt', 'document'];
        const item = document.createElement('li');
        const icon = document.createElement('span');
        icon.className = 'resource-format-icon resource-format-' + color;
        icon.setAttribute('aria-hidden', 'true');
        const badge = document.createElement('span');
        badge.textContent = extension;
        const glyph = document.createElement('i');
        glyph.className = 'fas fa-' + symbol;
        icon.append(badge, glyph);
        item.append(icon, name);
        list.appendChild(item);
    }
    container.replaceChildren(list);
}

/**
 * Fetch modules and lessons via REST API
 * Note: loadCourseDetails already receives modules nested in the course object.
 * This function is kept for any direct callers but delegates to the API.
 */
async function fetchModulesAndLessons(courseId) {
    try {
        const course = await window.SyntaAPI.fetchCourseDetails(courseId);
        return course?.modules || [];
    } catch (error) {
        console.error('Erreur lors de la récupération des modules et leçons:', error);
        return [];
    }
}

/**
 * Check if user has access to course (via enrollment) — uses REST API
 */
async function checkUserAccess(courseId) {
    try {
        return await window.SyntaAPI.checkCourseAccess(courseId);
    } catch (error) {
        console.error('Error checking access:', error);
        return false;
    }
}

/**
 * Render course information
 */
async function renderCourseInfo(course, totalLessons, hasAccess, courseProgress, liveCount) {
    // Update thumbnail in sidebar AND hero
    const thumbnailSidebar = document.getElementById('course-thumbnail');
    const thumbnailHero = document.getElementById('course-thumbnail-hero');
    if (course.thumbnail_url) {
        let thumbnailUrl = resolveCourseImage(course.thumbnail_url);
        // Other historical object keys use the existing signed URL endpoint.
        if (!thumbnailUrl && !/^[a-z][a-z0-9+.-]*:/i.test(course.thumbnail_url.trim())) {
            try {
                const response = await fetch('/api/content/thumbnail/' + encodeURIComponent(course.thumbnail_url.trim()));
                if (response.ok) thumbnailUrl = resolveCourseImage((await response.json()).url);
            } catch (err) {
                console.warn('Failed to get thumbnail signed URL:', err);
            }
        }
        if (thumbnailUrl) {
            for (const container of [thumbnailSidebar, thumbnailHero]) {
                if (!container) continue;
                const image = document.createElement('img');
                image.src = thumbnailUrl;
                image.alt = course.title || '';
                image.style.cssText = 'width: 100%; height: 100%; object-fit: cover;';
                container.replaceChildren(image);
            }
        }
    }

    // Update title
    const titleEl = document.getElementById('course-title');
    if (titleEl) {
        titleEl.textContent = course.title;
    }

    // Update description
    const descSection = document.getElementById('course-description');
    if (descSection) {
        descSection.replaceChildren(CourseMarkdown.render(course.description || 'Aucune description disponible'));
    }
    
    // Update category badge
    const catBadge = document.getElementById('course-category-badge');
    if (catBadge) {
        catBadge.textContent = COURSE_CATEGORY_LABELS[course.category] || course.category || '';
        catBadge.hidden = !course.category;
    }

    // Update Progress Area
    const progressContainer = document.getElementById('progress-container');
    const progressText = document.getElementById('progress-percentage-text');
    const progressFill = document.getElementById('progress-bar-fill');
    const progressCompletedText = document.getElementById('progress-completed-text');
    
    if (hasAccess && courseProgress) {
        if (progressContainer) progressContainer.style.display = 'block';
        if (progressText) progressText.textContent = `${courseProgress.percentage}%`;
        if (progressFill) progressFill.style.width = `${courseProgress.percentage}%`;
        if (progressCompletedText) progressCompletedText.textContent = `${courseProgress.completed} / ${courseProgress.total} leçons`;
    } else {
        if (progressContainer) progressContainer.style.display = 'none'; // Hide if not enrolled or no progress
    }

    // Update lessons count
    const lessonsCount = document.getElementById('lessons-count');
    if (lessonsCount) lessonsCount.textContent = totalLessons;
    
    // Update quizzes and lives count
    const quizzesCount = document.getElementById('quizzes-count');
    if (quizzesCount) quizzesCount.textContent = Number(course.quizzes_count) || 0;
    
    const livesCount = document.getElementById('lives-count');
    if (livesCount) livesCount.textContent = liveCount === null ? '—' : liveCount;

    const offersLink = document.getElementById('buy-button');
    if (offersLink) offersLink.hidden = Boolean(hasAccess);
}

function renderCourseLiveSessions(sessions, hasAccess, loaded) {
    const tab = document.getElementById('live-tab');
    const count = document.getElementById('live-tab-count');
    const container = document.getElementById('course-live-list');
    if (!tab || !container) return;

    if (count) count.textContent = String(sessions.length);
    if (!hasAccess && !sessions.length) {
        container.innerHTML = '<p class="course-live-note">Inscrivez-vous à ce cours pour voir ses replays.</p>';
        return;
    }
    if (!loaded) {
        container.innerHTML = '<p class="course-live-note is-warning">Impossible de charger les replays pour le moment. Actualisez la page pour réessayer.</p>';
        return;
    }
    if (!sessions.length) {
        container.innerHTML = '<div class="course-live-empty"><i class="far fa-calendar-times" aria-hidden="true"></i><strong>Aucun replay disponible pour le moment</strong></div>';
        return;
    }

    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
    const monthGroups = new Map();
    sessions.forEach(session => {
        const start = new Date(session.scheduled_at);
        const monthKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;
        if (!monthGroups.has(monthKey)) monthGroups.set(monthKey, []);
        monthGroups.get(monthKey).push(session);
    });

    container.innerHTML = [...monthGroups.entries()].map(([monthKey, monthSessions], monthIndex) => {
        const [year, month] = monthKey.split('-').map(Number);
        const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
        const monthContent = monthSessions.map(session => {
        const start = new Date(session.scheduled_at);
        const dateLabel = start.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
        const playable = hasAccess || (session.free_replay && session.replay_url);
        const action = !playable
            ? '<a class="course-replay-button" href="/app/offers"><i class="fas fa-lock" aria-hidden="true"></i> Voir les offres pour accéder</a>'
            : `<button type="button" class="course-replay-button" data-session-id="${escapeHtml(session.id)}" data-replay-url="${escapeHtml(session.replay_url)}" data-replay-title="${escapeHtml(session.title)}" data-replay-resources="${escapeHtml(JSON.stringify(session.resources || []))}"><i class="fas fa-play-circle" aria-hidden="true"></i> Regarder le replay</button>`;
        return `<article class="course-live-session">
            <div class="course-live-session-main"><span class="course-live-status has-replay">${playable ? 'Replay disponible' : 'Accès réservé'}</span><strong>${escapeHtml(session.title)}</strong><div class="course-live-session-date"><i class="far fa-clock" aria-hidden="true"></i> ${escapeHtml(dateLabel)}</div>${session.description ? `<p>${escapeHtml(session.description)}</p>` : ''}</div>
            <div class="course-live-session-action">${action}</div>
        </article>`;
        }).join('');
        return `<details class="course-live-month" ${monthIndex === 0 ? 'open' : ''}>
            <summary><span class="course-live-month-label"><i class="far fa-calendar" aria-hidden="true"></i><span>${escapeHtml(monthLabel)}</span></span><span class="course-live-month-count">${monthSessions.length} séance${monthSessions.length > 1 ? 's' : ''}<i class="fas fa-chevron-down" aria-hidden="true"></i></span></summary>
            <div class="course-live-month-content">${monthContent}</div>
        </details>`;
    }).join('');
}

/**
 * Replays in date order, oldest first: « Replay 1 / n » is the first session and n / n the latest.
 * Précédent = the older session, Suivant = the newer one (none after the latest),
 * whatever order the replay list displays (it shows the newest first).
 */
function orderedReplaySessions() {
    const time = session => {
        const value = new Date(session.scheduled_at).getTime();
        return Number.isFinite(value) ? value : 0;
    };
    return (currentLiveSessions || []).filter(session => session.replay_url)
        .map((session, index) => ({ session, index }))
        .sort((a, b) => time(a.session) - time(b.session) || a.index - b.index)
        .map(item => item.session);
}

function renderReplaySidebar(sidebar, sessions, selectedSessionId = '') {
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
    const replays = (sessions || []).filter(session => session.replay_url);
    const monthGroups = new Map();
    replays.forEach(session => {
        const date = new Date(session.scheduled_at);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        if (!monthGroups.has(key)) monthGroups.set(key, []);
        monthGroups.get(key).push(session);
    });

    const monthsHtml = [...monthGroups.entries()].map(([key, monthSessions], index) => {
        const [year, month] = key.split('-').map(Number);
        const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
            .format(new Date(year, month - 1, 1));
        const isSelectedMonth = monthSessions.some(session => String(session.id) === String(selectedSessionId));
        const entries = monthSessions.map(session => {
            const selected = String(session.id) === String(selectedSessionId);
            const dateLabel = new Date(session.scheduled_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
            return `<button type="button" class="replay-sidebar-item${selected ? ' is-active' : ''}" data-session-id="${escapeHtml(session.id)}" data-replay-url="${escapeHtml(session.replay_url)}" data-replay-title="${escapeHtml(session.title)}" data-replay-resources="${escapeHtml(JSON.stringify(session.resources || []))}" ${selected ? 'aria-current="true"' : ''}>
                <span class="replay-sidebar-item-icon"><i class="fas fa-play" aria-hidden="true"></i></span>
                <span class="replay-sidebar-item-text"><strong>${escapeHtml(session.title)}</strong><small>${escapeHtml(dateLabel)}</small></span>
            </button>`;
        }).join('');
        return `<details class="course-live-month" ${isSelectedMonth || (!selectedSessionId && index === 0) ? 'open' : ''}>
            <summary><span class="course-live-month-label"><i class="far fa-calendar" aria-hidden="true"></i><span>${escapeHtml(monthLabel)}</span></span><span class="course-live-month-count">${monthSessions.length}<i class="fas fa-chevron-down" aria-hidden="true"></i></span></summary>
            <div class="replay-sidebar-month-content">${entries}</div>
        </details>`;
    }).join('');

    sidebar.innerHTML = `<section class="replay-sidebar-card" aria-label="Replays disponibles">
        <div class="replay-sidebar-heading"><i class="fas fa-video" aria-hidden="true"></i><div><strong>Replays</strong><span>Choisir une séance</span></div></div>
        ${monthsHtml || '<p class="replay-sidebar-empty">Aucun replay disponible pour le moment.</p>'}
    </section>`;
}

async function reloadReplay(sessionId, partIndex = 0, resumeAt = 0) {
    const request = ++lessonRequest;
    const response = await fetch(`/api/live/course/${encodeURIComponent(currentCourse.id)}`, { credentials: 'include' });
    if (!response.ok) throw new Error('Replay indisponible');
    const sessions = await response.json();
    const session = sessions.find(item => item.id === sessionId);
    if (request !== lessonRequest) return;
    if (!session?.replay_url) throw new Error('Replay indisponible');
    currentLiveSessions = currentLiveSessions.map(item => item.id === sessionId ? { ...item, ...session } : item);
    openReplayPlayer(session.replay_url, session.title, session.resources || [], sessionId, { partIndex, resumeAt });
}

function openReplayPlayer(replayUrl, title, resources = [], sessionId = '', { partIndex = 0, resumeAt = 0 } = {}) {
    lessonRequest++;
    document.querySelector('video.course-replay-player')?.pause();
    const replayParts = currentLiveSessions.find(item => item.id === sessionId)?.replay_parts || [];
    if (replayParts[partIndex]?.url) replayUrl = replayParts[partIndex].url;
    let parsed;
    try { parsed = new URL(replayUrl, window.location.href); } catch { return showError('Lien du replay invalide'); }
    if (!['http:', 'https:'].includes(parsed.protocol)) return showError('Lien du replay invalide');
    let player;
    try { player = window.createSessionReplayPlayer(parsed.href, title, sessionId); }
    catch (error) { return showError(error.message); }
    player.className = 'course-replay-player';
    if (player instanceof HTMLVideoElement) player.setAttribute('controlsList', 'nodownload');

    const courseMain = document.querySelector('.course-main');
    const courseSidebar = document.querySelector('.course-sidebar');
    if (!courseMain || !courseSidebar) return;
    enterCoursePlayer(courseMain, courseSidebar, 'live');
    syncReplayUrl(sessionId, partIndex);
    document.querySelector('.course-details-page')?.classList.add('is-lesson-player');

    // Same video page as the chapter lessons (renderPlayerView); only the data differs.
    const session = currentLiveSessions.find(item => item.id === sessionId);
    const date = new Date(session?.scheduled_at);
    const hasDate = Number.isFinite(date.getTime());
    const dateLabel = hasDate ? date.toLocaleDateString('fr-FR', { dateStyle: 'long', timeZone: 'Africa/Tunis' }) : '';
    const replays = orderedReplaySessions();
    const replayIndex = replays.findIndex(item => item.id === sessionId);
    const replayLink = item => item && { title: item.title, open: () => openReplayPlayer(item.replay_url, item.title, item.resources || [], item.id) };
    // Replays have no Aperçu tab (the date is in the header); the part buttons sit at the top of Ressources.
    const overviewNodes = [];
    if(session?.free_replay && session.replay_slug) {
        overviewNodes.push(window.replayShareButton(session.replay_slug,title));
    }
    if (replayParts.length > 1) {
        const partsNav = document.createElement('div');
        partsNav.className = 'course-player-actions course-replay-parts';
        replayParts.forEach((part, index) => {
            const partButton = document.createElement('button');
            partButton.type = 'button';
            partButton.className = 'course-player-switch';
            partButton.textContent = part.label || `Partie ${index + 1}`;
            if (index === partIndex) partButton.setAttribute('aria-current', 'true');
            partButton.addEventListener('click', () => {
                if (index !== partIndex) openReplayPlayer(replayUrl, title, resources, sessionId, { partIndex: index });
            });
            partsNav.appendChild(partButton);
        });
        overviewNodes.push(partsNav);
    }
    renderPlayerView(courseMain, {
        backHref: courseDetailsUrl(null), backLabel: 'Retour aux replays',
        contextLabel: 'Replay de la séance' + (dateLabel ? ' · ' + dateLabel : ''),
        title: title || 'Replay de la séance',
        counter: replayIndex >= 0 && replays.length > 1 ? `Replay ${replayIndex + 1} / ${replays.length}` : '',
        switchTo: currentCourse?.modules?.length ? { panel: 'chapters', icon: 'fa-book-open', label: 'Chapitres du cours' } : null,
        outlineLabel: 'Replays',
        frameHtml: '',
        navLabel: 'Navigation entre les replays',
        previous: replayLink(replays[replayIndex - 1]),
        next: replayIndex >= 0 ? replayLink(replays[replayIndex + 1]) : null,
        detailsLabel: 'Détails du replay',
        description: null,
        overviewNodes,
        resources,
        resourcesHeading: 'Fichiers utilisés pendant la séance',
        resourcesEmpty: 'Aucun fichier pour cette séance.',
        viewClass: 'course-replay-view',
    });
    courseMain.querySelector('.course-player-frame').appendChild(player);
    courseMain.querySelector('.lesson-player-view').dispatchEvent(new CustomEvent('lesson-layout-change'));
    if (player instanceof HTMLVideoElement) {
        if (resumeAt > 0) {
            player.addEventListener('loadedmetadata', () => {
                if (resumeAt < player.duration) player.currentTime = resumeAt;
            }, { once: true });
        }
        const retry = async () => {
            try {
                await reloadReplay(sessionId, partIndex, Number.isFinite(player.currentTime) ? player.currentTime : 0);
            } catch {
                showError('Impossible de recharger le replay. Réessayez dans un instant.');
            }
        };
        // Signed links last one hour; a long class can outlive them, so renew once and resume.
        const recover = () => {
            const isPrivateLink = parsed.searchParams.has('X-Amz-Signature');
            const last = Number(sessionStorage.getItem('replay-recover:' + sessionId) || 0);
            if (!isPrivateLink || Date.now() - last < 60000) return false;
            sessionStorage.setItem('replay-recover:' + sessionId, String(Date.now()));
            retry();
            return true;
        };
        prepareCourseVideo(player, parsed.href, retry, recover);
        window.enhanceLearningPlayer?.(player, { autoplay: true, storageKey: sessionId ? sessionId + ':' + partIndex : '' });
        enableLessonShortcuts(player);
    }

    renderReplaySidebar(courseSidebar, currentLiveSessions, sessionId);
    // The replay list scrolls on its own beside the video, like the chapter outline.
    courseSidebar.classList.add('is-outline');
    const replayList = courseSidebar.querySelector('.replay-sidebar-card');
    if (replayList) replayList.tabIndex = -1;
    if (window.matchMedia('(max-width: 768px)').matches) {
        document.getElementById('app-sidebar')?.classList.remove('active');
        document.getElementById('sidebar-overlay')?.classList.remove('active');
        document.querySelector('.mobile-menu-toggle')?.classList.remove('active');
    }
    courseMain.style.order = '-2';
    courseMain.scrollTop = 0;
    courseMain.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * Render modules and lessons
 */
function renderModulesAndLessons(modules, hasAccess, courseProgress) {
    const container = document.getElementById('modules-container');
    const completedIds = courseProgress ? courseProgress.completedIds : [];
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

    const upcoming = currentCourse?.upcoming_lives;
    if ((!modules || modules.length === 0) && upcoming?.count > 0) {
        const next = new Date(upcoming.next_at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
        const many = upcoming.count > 1;
        container.innerHTML = `<div class="modules-empty is-soon"><i class="fas fa-video" aria-hidden="true"></i><strong>${upcoming.count} séance${many ? 's' : ''} live à venir</strong><span>${many ? 'Prochaine séance' : 'Séance'} : ${escapeHtml(next)}</span></div>`;
        return;
    }
    if (!modules || modules.length === 0) {
        // Same wording as the catalogue's « Bientôt disponible » card (a direct link can still reach an empty course).
        container.innerHTML = '<div class="modules-empty is-soon"><i class="far fa-clock" aria-hidden="true"></i><strong>Bientôt disponible</strong><span>Les leçons de ce cours arrivent bientôt.</span></div>';
        return;
    }

    container.innerHTML = modules.map((module, moduleIndex) => {
        const videoLessons = (module.lessons || []).filter(lesson => lesson.type !== 'quiz');
        const quizCount = (module.lessons || []).length - videoLessons.length;
        const doneCount = videoLessons.filter(lesson => completedIds.includes(lesson.id)).length;
        const isComplete = videoLessons.length > 0 && doneCount === videoLessons.length;
        // One format for every chapter: "{done}/{total} leçons" (+ "Terminé" badge when complete).
        const lessonWord = `leçon${videoLessons.length > 1 ? 's' : ''}`;
        const meta = [
            hasAccess && videoLessons.length ? `<strong>${doneCount}/${videoLessons.length}</strong> ${lessonWord}` : `${videoLessons.length} ${lessonWord}`,
            quizCount ? `${quizCount} mini-défi${quizCount > 1 ? 's' : ''}` : '',
        ].filter(Boolean).join(' · ');
        const progressText = hasAccess && videoLessons.length
            ? `<span class="module-done-badge"${isComplete ? '' : ' hidden'}><i class="fas fa-check" aria-hidden="true"></i> Terminé</span>` : '';
        const lessons = [];
        const leadingQuizzes = [];
        for (const lesson of module.lessons || []) {
            if (lesson.type === 'quiz') {
                const previous = lessons.at(-1);
                (previous ? previous.quizzes : leadingQuizzes).push(lesson);
            } else {
                lessons.push({ lesson, quizzes: lessons.length ? [] : leadingQuizzes });
            }
        }
        const quizIcons = quizzes => quizzes.map(quiz => {
            const locked = !hasAccess && !quiz.is_preview;
            const label = `${locked ? 'Mini-défi verrouillé' : 'Ouvrir le mini-défi'} : ${quiz.title || 'Quiz'}`;
            return `<button type="button" class="lesson-icon quiz" data-quiz-id="${escapeHtml(quiz.id)}"
                aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" ${locked ? 'disabled' : ''}
                onclick="event.stopPropagation(); playLesson(this.dataset.quizId)">
                <i class="fas fa-${locked ? 'lock' : 'bolt'}" aria-hidden="true"></i><span class="quiz-label">Mini-défi</span>
            </button>`;
        }).join('');

        return `
            <div class="module-card${isComplete ? ' is-complete' : ''}">
                <button type="button" class="module-header" aria-expanded="false" aria-controls="lessons-${moduleIndex}" onclick="toggleModule(${moduleIndex})">
                    <span class="module-number" aria-hidden="true">${isComplete ? '<i class="fas fa-check"></i>' : String(moduleIndex + 1).padStart(2, '0')}</span>
                    <span class="module-heading">
                        <h3>${escapeHtml(module.title)}</h3>
                        <span class="module-meta">${meta}</span>${progressText}
                    </span>
                    <span class="module-toggle" id="toggle-${moduleIndex}" aria-hidden="true"><i class="fas fa-chevron-down"></i></span>
                </button>
                <div class="lessons-list" id="lessons-${moduleIndex}">
                    ${lessons.length > 0 ? lessons.map(({ lesson, quizzes }) => {
            const isLocked = !hasAccess && !lesson.is_preview;
            const isCompleted = completedIds.includes(lesson.id);
            const minutes = Math.max(1, Math.round((Number(lesson.duration) || 0) / 60));

            let iconClass = 'active';
            let iconHtml = '<i class="fas fa-play" aria-hidden="true"></i>';
            let state = 'À regarder';

            if (isLocked) {
                iconClass = 'locked';
                iconHtml = '<i class="fas fa-lock" aria-hidden="true"></i>';
                state = 'Verrouillée';
            } else if (isCompleted) {
                iconClass = 'completed';
                iconHtml = '<i class="fas fa-check" aria-hidden="true"></i>';
                state = 'Terminée';
            }

            return `
                            <div class="lesson-item ${isLocked ? 'locked' : ''}" data-lesson-id="${escapeHtml(lesson.id)}"
                                ${!isLocked ? `role="button" tabindex="0" onclick="playLesson('${escapeHtml(lesson.id)}')" onkeydown="if (event.target === this && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); playLesson(this.dataset.lessonId); }"` : 'aria-disabled="true"'}>
                                <div class="lesson-info">
                                    <div class="lesson-icon ${iconClass}" role="img" aria-label="${state}">
                                        ${iconHtml}
                                    </div>
                                    <div class="lesson-details">
                                        <div class="lesson-title">${escapeHtml(lesson.title)}</div>
                                        ${lesson.duration > 0 || (!hasAccess && lesson.is_preview) ? `<div class="lesson-duration">
                                            ${lesson.duration > 0 ? `<span><i class="far fa-clock" aria-hidden="true"></i> ${minutes} min</span>` : ''}
                                            ${!hasAccess && lesson.is_preview ? '<span class="lesson-preview-badge">Aperçu gratuit</span>' : ''}
                                        </div>` : ''}
                                    </div>
                                </div>
                                ${quizzes.length ? `<div class="lesson-quiz-actions">${quizIcons(quizzes)}</div>` : ''}
                            </div>
                        `;
        }).join('') : leadingQuizzes.length ? `<div class="lesson-quiz-actions">${quizIcons(leadingQuizzes)}</div>` :
            '<p class="modules-empty">Aucune leçon dans ce module</p>'}
                </div>
            </div>
        `;
    }).join('');
    
    // Open the chapter the student is working on (the first one not finished), or the first chapter.
    if (modules.length > 0) {
        const current = hasAccess ? modules.findIndex(module => (module.lessons || [])
            .some(lesson => lesson.type !== 'quiz' && !completedIds.includes(lesson.id))) : 0;
        setTimeout(() => toggleModule(Math.max(0, current)), 100);
    }
}

/**
 * Toggle module visibility
 */
function toggleModule(index) {
    const card = document.getElementById(`lessons-${index}`).closest('.module-card');
    const open = card.classList.toggle('open');
    card.querySelector('.module-header')?.setAttribute('aria-expanded', String(open));
}

/**
 * Format duration from seconds to MM:SS
 */
function formatDuration(seconds) {
    if (!seconds) return '00:00';

    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Play lesson (open video player)
 */
async function playLesson(lessonId, { autoplay = true } = {}) {
    const request = ++lessonRequest;
    try {
        // Fetch lesson details + signed video URL via REST API
        let contentData;
        try {
            contentData = await window.SyntaAPI.getContentUrl(lessonId);
        } catch (fetchErr) {
            if (request !== lessonRequest) return;
            // 403 = not enrolled
            if (fetchErr.message && fetchErr.message.includes('Access denied')) {
                showError('Vous devez être inscrit à ce cours pour accéder à cette leçon.');
                return;
            }
            throw fetchErr;
        }
        if (request !== lessonRequest) return;

        const videoUrl = contentData.videoError ? null : contentData.videoUrl;
        const lesson = contentData.lesson || { id: lessonId, title: 'Leçon', video_key: true };

        // Quiz checkpoints have no video URL; send them to the interactive quiz player.
        if (lesson.type === 'quiz' || contentData.type === 'quiz') {
            await openQuizLesson(lessonId, contentData);
            return;
        }

        let practiceFiles = [];
        try {
            const resourceResponse = await fetch(`/api/content/lesson/${encodeURIComponent(lessonId)}/resources`, { credentials: 'include' });
            if (resourceResponse.ok) {
                const resourceData = await resourceResponse.json();
                practiceFiles = resourceData.resources || [];
            } else {
                console.warn('Could not load lesson practice files:', resourceResponse.status);
            }
        } catch (resourceError) {
            console.warn('Could not load lesson practice files:', resourceError.message);
        }
        if (contentData.pdfUrl && !practiceFiles.some(resource => String(resource.id).startsWith('legacy-'))) {
            practiceFiles.unshift({
                id: 'legacy-fallback-' + lessonId,
                title: 'Document de la leçon',
                file_name: 'document.pdf',
                url: contentData.pdfUrl,
                preview_url: contentData.pdfUrl
            });
        }

        if (request !== lessonRequest) return;
        lesson.evidence = contentData.evidence === true;
        await showLessonInMainArea(lesson, videoUrl, contentData.pdfUrl, practiceFiles, Boolean(contentData.videoError), autoplay);

    } catch (error) {
        if (request !== lessonRequest) return;
        console.error('Erreur lors de la lecture de la leçon:', error);
        showError('Impossible de lire la vidéo: ' + (error.message || 'Erreur inconnue'));
    }
}

/**
 * Mark lesson progress via REST API
 */
async function markLessonProgress(lessonId) {
    const course = currentCourse;
    if (!course) return false;
    if (currentCourseProgress.completedIds.includes(lessonId)) return true;
    const key = course.id + ':' + lessonId;
    if (lessonCompletionSaves.has(key)) return lessonCompletionSaves.get(key);
    const saving = (async () => {
        try {
            const result = await window.SyntaAPI.markLessonComplete(lessonId, 100);
            if (result?.success === false) throw new Error('Lesson completion was not saved');
            if (currentCourse?.id === course.id) {
                currentCourseProgress.completedIds = [...new Set([...currentCourseProgress.completedIds, lessonId])];
                refreshSavedLessonProgress();
            }
            return true;
        } catch (error) {
            console.error('Error marking progress:', error);
            return false;
        } finally { lessonCompletionSaves.delete(key); }
    })();
    lessonCompletionSaves.set(key, saving);
    return saving;
}

function refreshSavedLessonProgress() {
    const completed = new Set(currentCourseProgress.completedIds);
    const lessons = (currentCourse?.modules || []).flatMap(module => module.lessons || []).filter(lesson => lesson.type !== 'quiz');
    const count = lessons.filter(lesson => completed.has(lesson.id)).length;
    const percentage = lessons.length ? Math.round(100 * count / lessons.length) : 0;
    const roots = [document, ...(courseOverview?.main || []), ...(courseOverview?.sidebar || [])];
    const select = selector => [...new Set(roots.flatMap(root => root.querySelectorAll ? [...(root.matches?.(selector) ? [root] : []), ...root.querySelectorAll(selector)] : []))];
    select('#progress-percentage-text').forEach(el => el.textContent = percentage + '%');
    select('#progress-bar-fill').forEach(el => el.style.width = percentage + '%');
    select('#progress-completed-text').forEach(el => el.textContent = count + ' / ' + lessons.length + ' leçons');
    // Outline CourseProgress block in the lesson player.
    select('[data-outline-percent]').forEach(el => el.textContent = percentage + '%');
    select('[data-outline-bar]').forEach(el => el.style.width = percentage + '%');
    select('.course-outline-track').forEach(el => el.setAttribute('aria-valuenow', String(percentage)));
    select('[data-outline-count]').forEach(el => el.textContent = `${count} / ${lessons.length} leçons · ${percentage}%`);
    select('.lesson-item[data-lesson-id]').forEach(row => {
        if (!completed.has(row.dataset.lessonId) || row.classList.contains('locked')) return;
        const icon = row.querySelector('.lesson-info .lesson-icon');
        if (icon) { icon.classList.remove('active'); icon.classList.add('completed'); icon.setAttribute('aria-label','Terminée'); icon.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i>'; }
    });
    select('.module-card').forEach(card => {
        const rows = [...card.querySelectorAll('.lesson-item[data-lesson-id]')];
        const done = rows.filter(row => completed.has(row.dataset.lessonId)).length;
        const counter = card.querySelector('.module-meta strong');
        if (counter) counter.textContent = done + '/' + rows.length;
        const doneBadge = card.querySelector('.module-done-badge');
        if (doneBadge) doneBadge.hidden = !(rows.length && done === rows.length);
        if (rows.length && done === rows.length) {
            card.classList.add('is-complete');
            const number = card.querySelector('.module-number');
            if (number) number.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i>';
        }
    });
}

/**
 * Update overall course progress via REST API
 */
async function updateCourseProgress(userId, courseId) {
    try {
        await fetch(`/api/tracking/progress`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ courseId })
        });
    } catch (error) {
        console.error('Error in updateCourseProgress:', error);
    }
}

/**
 * Show lesson video and attached resources in the course main area
 */
function prepareCourseVideo(video, source, retry, recover = () => false) {
    const status = document.createElement('div');
    status.className = 'course-video-status';
    const message = document.createElement('span');
    message.setAttribute('role', 'status');
    message.textContent = 'Chargement de la vidéo…';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'course-player-switch';
    button.textContent = 'Réessayer';
    button.hidden = true;
    button.addEventListener('click', async () => {
        button.disabled = true;
        try { await retry(); } finally { button.disabled = false; }
    });
    status.append(message, button);
    // Inside the 16:9 frame the status is an overlay, so loading never moves the player or the buttons below it.
    const frame = video.closest('.course-player-frame');
    if (frame) {
        status.classList.add('is-overlay');
        frame.append(status);
    } else {
        video.parentElement.before(status);
    }
    const showFailure = () => {
        status.hidden = false;
        status.classList.add('is-failed');
        message.textContent = 'La vidéo ne se charge pas. Vérifiez votre connexion puis réessayez.';
        button.hidden = false;
    };
    const timeout = setTimeout(() => {
        if (video.isConnected && video.readyState < 2) showFailure();
    }, 15000);
    video.addEventListener('loadeddata', () => {
        clearTimeout(timeout);
        status.hidden = true;
        status.classList.remove('is-failed');
    });
    video.addEventListener('error', () => {
        clearTimeout(timeout);
        if (recover()) return;
        // The overlay is opaque on failure; hiding the player would collapse the frame.
        if (!frame) video.parentElement.hidden = true;
        showFailure();
    });
    video.src = source;
}

async function showLessonInMainArea(lesson, videoUrl, pdfUrl, practiceFiles = [], videoUnavailable = false, autoplay = true) {
    const courseMain = document.querySelector('.course-main');
    const courseSidebar = document.querySelector('.course-sidebar');
    const modulesContainer = courseOverview?.main.find(node => node.nodeType === 1 && node.id === 'chapters-panel')
        ?.querySelector('#modules-container') || document.getElementById('modules-container');

    enterCoursePlayer(courseMain, courseSidebar, 'chapters');

    // Legacy PDFs and newly uploaded files are presented in one resource section.

    const chapterIndex = (currentCourse?.modules || []).findIndex(module => (module.lessons || []).some(item => item.id === lesson.id));
    const linkedQuiz = nextCourseItem(lesson.id);
    const hasQuiz = linkedQuiz?.type === 'quiz';
    const chapterLabel = chapterIndex >= 0 ? `Chapitre ${chapterIndex + 1} · ${currentCourse.modules[chapterIndex].title || ''}` : 'Leçon';

    // Front-end only: position of this lesson in its chapter and its neighbours in course order.
    const position = lessonPosition(lesson.id);
    if (lesson.id) syncLessonUrl(lesson.id);
    const backHref = courseDetailsUrl(null);
    document.querySelector('.course-details-page')?.classList.add('is-lesson-player');

    // Shared video page (same template as replays): header · video · prev/next · Aperçu / Ressources / Code Pratique.
    renderPlayerView(courseMain, {
        backHref, backLabel: 'Retour au cours',
        contextLabel: chapterLabel,
        title: lesson.title,
        counter: position.total ? `Leçon ${position.number} / ${position.total}` : '',
        switchTo: currentLiveSessions.length ? { panel: 'live', icon: 'fa-video', label: 'Replays' } : null,
        outlineLabel: 'Chapitres du cours',
        frameHtml: videoUrl ? `<video
                    id="current-lesson-video"
                    data-lesson-id="${escapeQuizHtml(lesson.id)}"
                    data-resume-position="${Number(lesson.last_position) || 0}"
                    data-last-saved-position="${Number(lesson.last_position) || 0}"
                    controlsList="nodownload"
                    class="course-lesson-player"
                >
                    Votre navigateur ne supporte pas la lecture de vidéos.
                </video>` : null,
        navLabel: 'Navigation entre les leçons',
        previous: position.previous && { title: position.previous.title, open: () => playLesson(position.previous.id) },
        next: position.next && { title: position.next.title, open: () => playLesson(position.next.id) },
        // A video proposes the quiz / next lesson in a popup at its end; other lessons keep this button.
        middleHtml: videoUrl ? '' : `<div class="lesson-actions${hasQuiz ? ' lesson-actions-quiz' : ''}">
                    <button type="button" class="btn-complete-next lesson-icon-btn${hasQuiz ? ' btn-lesson-quiz' : ''}" title="${hasQuiz ? 'Passer au quiz' : 'Leçon suivante'}" onclick="completeLessonAndNext('${escapeQuizHtml(lesson.id)}')">
                        <i class="fas fa-${hasQuiz ? 'bolt' : 'arrow-right'}" aria-hidden="true"></i><span class="lesson-sr-only">${hasQuiz ? 'Passer au quiz' : 'Leçon suivante'}</span>
                    </button>
                </div>`,
        detailsLabel: 'Détails de la leçon',
        description: lesson.description || 'Aucune description pour cette leçon.',
        resources: practiceFiles,
        resourcesHeading: 'Ressources de la leçon',
        resourcesEmpty: 'Aucune ressource pour cette leçon.',
    });
    const mediaStatus = courseMain.querySelector('[data-lesson-media-status]');
    if (mediaStatus) {
        mediaStatus.textContent = videoUnavailable ? 'La vidéo est temporairement indisponible.' :
            practiceFiles.length ? 'Les fichiers de cette leçon sont disponibles ci-dessous.' : 'Aucune vidéo disponible pour cette leçon.';
        if (videoUnavailable) {
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'course-player-switch';
            retry.textContent = 'Réessayer';
            retry.addEventListener('click', async () => {
                retry.disabled = true;
                try { await playLesson(lesson.id); } finally { retry.disabled = false; }
            });
            mediaStatus.appendChild(retry);
        }
    }

    // Replace sidebar with the course outline: CourseProgress + chapters (CourseOutline)
    if (modulesContainer && courseSidebar) {
        const modulesClone = modulesContainer.cloneNode(true);
        modulesClone.removeAttribute('id');
        modulesClone.style.cssText = '';
        const outline = document.createElement('div');
        outline.className = 'course-outline';
        outline.tabIndex = -1;
        const heading = document.createElement('h2');
        heading.className = 'player-chapters-heading';
        heading.innerHTML = '<i class="fas fa-list-ul" aria-hidden="true"></i> Chapitres du cours';
        outline.append(heading, createCourseProgressBlock(), modulesClone);
        courseSidebar.classList.add('is-outline');
        courseSidebar.replaceChildren(outline);

        // Compact mini-défi badges in the outline; the full name stays in the accessible label.
        modulesClone.querySelectorAll('button.lesson-icon.quiz').forEach(button => {
            button.title = button.disabled ? 'Mini-défi verrouillé' : 'Mini-défi';
        });

        // Highlight the current lesson and open its chapter
        const current = [...modulesClone.querySelectorAll('.lesson-item')].find(item => item.dataset.lessonId === String(lesson.id));
        if (current) {
            modulesClone.querySelectorAll('.module-card.open').forEach(card => {
                card.classList.remove('open');
                card.querySelector('.module-header')?.setAttribute('aria-expanded', 'false');
            });
            current.classList.add('is-current');
            current.setAttribute('aria-current', 'true');
            const nowLabel = document.createElement('span');
            nowLabel.className = 'lesson-now-badge';
            nowLabel.innerHTML = '<i class="fas fa-play" aria-hidden="true"></i> En cours';
            current.querySelector('.lesson-details')?.prepend(nowLabel);
            const card = current.closest('.module-card');
            card?.classList.add('open');
            card?.querySelector('.module-header')?.setAttribute('aria-expanded', 'true');
            // Keep the current lesson visible inside the outline's own scroll area.
            requestAnimationFrame(() => {
                if (courseSidebar.scrollHeight <= courseSidebar.clientHeight + 1) return;
                const offset = current.getBoundingClientRect().top - courseSidebar.getBoundingClientRect().top;
                courseSidebar.scrollTop += offset - courseSidebar.clientHeight / 3;
            });
        }
        refreshSavedLessonProgress();
    }

    // Disable right-click on video
    {
        let video = courseMain.querySelector('#current-lesson-video');
        if (video && videoUrl && videoUrl.startsWith('https://drive.google.com/')) {
            try {
                const embedded = window.createSessionReplayPlayer(videoUrl, lesson.title);
                embedded.className = 'course-replay-player'; video.replaceWith(embedded); video = null;
            } catch { /* Keep the native error/retry behavior for invalid sources. */ }
        }
        if (video) {
            video.addEventListener('contextmenu', (e) => e.preventDefault());
            video.addEventListener('loadedmetadata', () => {
                const resumeAt = Number(video.dataset.resumePosition) || 0;
                if (resumeAt > 0 && resumeAt < video.duration) video.currentTime = resumeAt;
            }, { once: true });
            if (lesson.evidence) trackPlayedSegments(video);
            video.addEventListener('timeupdate', () => persistLessonVideoPosition(video));
            video.addEventListener('pause', () => persistLessonVideoPosition(video, true));
            let lastCompletionAttempt = -Infinity;
            const saveWatchedLesson = (ended = false) => {
                if (!video.isConnected || video.dataset.completionSaved === 'true') return;
                const duration = video.duration;
                if (!ended && (!Number.isFinite(duration) || duration <= 0 || video.currentTime / duration < 0.9)) return;
                if (!ended && Date.now() - lastCompletionAttempt < 10000) return;
                lastCompletionAttempt = Date.now();
                void markLessonProgress(lesson.id).then(saved => { if (saved) video.dataset.completionSaved = 'true'; });
            };
            video.addEventListener('timeupdate', () => saveWatchedLesson());
            video.addEventListener('pause', () => saveWatchedLesson());
            let checkpointOpened = false;
            video.addEventListener('ended', async () => {
                if (!video.isConnected || checkpointOpened) return;
                checkpointOpened = true;
                saveWatchedLesson(true);
                if (document.fullscreenElement && (hasQuiz || position.next)) await document.exitFullscreen().catch(()=>{});
                if (!video.isConnected) return;
                // Propose the mini-défi (or else the next lesson) with the same cancellable countdown card.
                if (hasQuiz) showNextLessonOverlay(video, linkedQuiz, { eyebrow: 'Mini-défi', action: 'Ouverture' });
                else if (position.next) showNextLessonOverlay(video, position.next);
            });
            video.addEventListener('play', () => { checkpointOpened = false; hideNextLessonOverlay(); });
            rememberLessonPosition(video, lesson.id);
            prepareCourseVideo(video, videoUrl, () => playLesson(lesson.id));
            window.enhanceLearningPlayer?.(video, { autoplay });
            enableLessonShortcuts(video);
        }
    }

    // Ensure video player is ALWAYS on top on mobile layout
    if (courseMain) {
        courseMain.style.order = '-2';
    }

    // Smooth scroll directly to the video player
    setTimeout(() => {
        if (courseMain) {
            // Desktop: the lesson column scrolls on its own, so a new lesson starts at its top.
            courseMain.scrollTop = 0;
            courseMain.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }, 150);
}

/**
 * Shared video page for chapter lessons AND replays (one template: a change here applies to both).
 * Header (back · context · title · counter · tools) · video frame · prev/next · Aperçu / Ressources / Code Pratique.
 * frameHtml === null means "no video": a status line replaces the frame. Returns the view element.
 */
function renderPlayerView(courseMain, {
    backHref, backLabel, contextLabel, title, counter = '', switchTo = null, outlineLabel,
    frameHtml = null, navLabel, previous = null, next = null, middleHtml = '',
    detailsLabel, description, overviewNodes = [], resources = [], resourcesHeading, resourcesEmpty, viewClass = '',
}) {
    const esc = escapeQuizHtml;
    const hasFrame = frameHtml !== null;
    const pdfs = resources.filter(isReadablePdf);
    const hasOverview = description !== null; // description: null → no Aperçu tab (replays)
    const navButton = (side, item) => `<button type="button" class="lesson-nav-btn lesson-icon-btn is-${side}" data-lesson-nav="${side}"
                    title="${esc(item ? (side === 'prev' ? 'Précédent : ' : 'Suivant : ') + item.title : (side === 'prev' ? 'Précédent' : 'Suivant'))}"
                    ${item ? '' : 'disabled aria-disabled="true"'}>
                    ${side === 'prev' ? '<i class="fas fa-chevron-left" aria-hidden="true"></i><span class="lesson-sr-only">Précédent</span>'
                        : '<span class="lesson-sr-only">Suivant</span><i class="fas fa-chevron-right" aria-hidden="true"></i>'}
                </button>`;
    courseMain.innerHTML = `
        <div class="video-section-wrapper lesson-player-view${viewClass ? ' ' + viewClass : ''}" data-resource-count="${resources.length}">
            <header class="lesson-header">
                <div class="lesson-header-row">
                    <a href="${esc(backHref)}" class="lesson-back-link lesson-icon-btn" data-lesson-back title="${esc(backLabel)}" aria-label="${esc(backLabel)}">
                        <i class="fas fa-arrow-left" aria-hidden="true"></i>
                    </a>
                    <span class="lesson-header-sep" aria-hidden="true">·</span>
                    <span class="course-player-mode lesson-chapter-label"><span dir="auto">${esc(contextLabel)}</span></span>
                    <span class="lesson-header-tools">
                        ${switchTo ? `<button class="course-player-switch lesson-icon-btn" type="button" data-player-switch="${esc(switchTo.panel)}" title="${esc(switchTo.label)}" aria-label="${esc(switchTo.label)}"><i class="fas ${esc(switchTo.icon)}" aria-hidden="true"></i></button>` : ''}
                        <button class="course-player-switch lesson-outline-jump lesson-icon-btn" type="button" data-outline-jump title="${esc(outlineLabel)}" aria-label="${esc(outlineLabel)}"><i class="fas fa-list-ul" aria-hidden="true"></i></button>
                        ${hasFrame ? `<button class="course-player-switch lesson-theater-toggle lesson-icon-btn" type="button" data-theater-toggle aria-pressed="false" title="Mode cinéma" aria-label="Mode cinéma"><i class="fas fa-expand" aria-hidden="true"></i></button>` : ''}
                    </span>
                </div>
                <div class="lesson-title-row">
                    <h2 class="course-player-title" dir="auto">${esc(title)}</h2>
                    ${counter ? `<span class="lesson-counter">${esc(counter)}</span>` : ''}
                </div>
            </header>
            ${hasFrame ? `<div class="video-container course-player-frame">${frameHtml}</div>`
                : '<div class="course-video-status" data-lesson-media-status role="status"></div>'}

            <nav class="lesson-nav" aria-label="${esc(navLabel)}">
                ${navButton('prev', previous)}
                ${middleHtml}
                ${navButton('next', next)}
            </nav>

            <section class="lesson-details-content lesson-details-card" aria-label="${esc(detailsLabel)}">
                <div class="lesson-tabs" role="tablist" aria-label="${esc(detailsLabel)}">
                    ${hasOverview ? '<button type="button" class="lesson-tab is-active" role="tab" id="lesson-tab-overview" aria-selected="true" aria-controls="lesson-panel-overview" data-lesson-tab="overview">Aperçu</button>' : ''}
                    <button type="button" class="lesson-tab${hasOverview ? '' : ' is-active'}" role="tab" id="lesson-tab-resources" aria-selected="${!hasOverview}" ${hasOverview ? 'tabindex="-1"' : ''} aria-controls="lesson-panel-resources" data-lesson-tab="resources">Ressources (${resources.length})</button>
                    <button type="button" class="lesson-tab lesson-tab-code lesson-tab-tool" role="tab" id="lesson-tab-code" aria-selected="false" tabindex="-1" aria-controls="lesson-panel-code" data-lesson-tab="code" title="${esc(LESSON_CODE_RUNTIME.label)}"><i class="fas fa-code" aria-hidden="true"></i><span class="lesson-tab-label">${esc(LESSON_CODE_RUNTIME.label)}</span></button>
                    ${pdfs.length ? `<button type="button" class="lesson-tab lesson-tab-pdf lesson-tab-tool" role="tab" id="lesson-tab-pdf" aria-selected="false" tabindex="-1" aria-controls="lesson-panel-pdf" data-lesson-tab="pdf" title="Lecteur PDF"><i class="fas fa-file-pdf" aria-hidden="true"></i><span class="lesson-tab-label">PDF</span></button>` : ''}
                </div>
                ${hasOverview ? `<div class="lesson-tab-panel" role="tabpanel" id="lesson-panel-overview" aria-labelledby="lesson-tab-overview">
                    <p class="lesson-description" dir="auto">${esc(description)}</p>
                </div>` : ''}
                <div class="lesson-tab-panel" role="tabpanel" id="lesson-panel-resources" aria-labelledby="lesson-tab-resources"${hasOverview ? ' hidden' : ''}>
                    ${resources.length ? '' : `<p class="lesson-resources-empty">${esc(resourcesEmpty)}</p>`}
                </div>
                <div class="lesson-tab-panel lesson-code-panel" role="tabpanel" id="lesson-panel-code" aria-labelledby="lesson-tab-code" data-lesson-code-panel hidden></div>
                ${pdfs.length ? '<div class="lesson-tab-panel lesson-pdf-panel" role="tabpanel" id="lesson-panel-pdf" aria-labelledby="lesson-tab-pdf" data-lesson-pdf-panel hidden></div>' : ''}
            </section>
        </div>
    `;
    const view = courseMain.querySelector('.lesson-player-view');
    courseMain.lessonPdfs = pdfs;
    // Without an Aperçu tab (replays), its extra content (parts of the replay) goes at the top of Ressources.
    courseMain.querySelector(hasOverview ? '#lesson-panel-overview' : '#lesson-panel-resources').prepend(...overviewNodes);
    courseMain.lessonDefaultTab = hasOverview ? 'overview' : 'resources';
    if (resources.length) courseMain.querySelector('#lesson-panel-resources').appendChild(createResourceSection(resources, resourcesHeading));
    courseMain.querySelector('[data-lesson-nav="prev"]')?.addEventListener('click', () => previous?.open());
    courseMain.querySelector('[data-lesson-nav="next"]')?.addEventListener('click', () => next?.open());
    courseMain.querySelector('[data-player-switch]')?.addEventListener('click', event =>
        switchCoursePlayerTo(event.currentTarget.dataset.playerSwitch));
    courseMain.querySelector('[data-outline-jump]')?.addEventListener('click', () => {
        const outline = document.querySelector('.course-sidebar.is-outline > *');
        outline?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        outline?.focus({ preventScroll: true });
    });
    setupLessonDetailsTabs(courseMain);
    setupTheaterToggle(courseMain);
    fitLessonLayout(courseMain);
    return view;
}

// =====================================================
// Lesson player layout helpers (front-end only; computed from data already on the page)
// =====================================================

/** Video lessons in course order (quizzes excluded), with the student's access. */
function orderedVideoLessons() {
    return (currentCourse?.modules || []).flatMap((module, chapterIndex) =>
        (module.lessons || []).filter(item => item.type !== 'quiz').map(item => ({ ...item, chapterIndex })));
}

/** "Leçon n / total" inside the chapter, plus the previous/next accessible lessons across chapters. */
function lessonPosition(lessonId) {
    const lessons = orderedVideoLessons();
    const index = lessons.findIndex(item => item.id === lessonId);
    if (index === -1) return { number: 0, total: 0, previous: null, next: null };
    const chapter = lessons.filter(item => item.chapterIndex === lessons[index].chapterIndex);
    const open = item => currentCourseHasAccess || item.is_preview;
    return {
        number: chapter.findIndex(item => item.id === lessonId) + 1,
        total: chapter.length,
        previous: lessons.slice(0, index).reverse().find(open) || null,
        next: lessons.slice(index + 1).find(open) || null,
    };
}

/** Completed / total video lessons and percentage, from the progress already loaded. */
function courseProgressSummary() {
    const completed = new Set(currentCourseProgress.completedIds);
    const lessons = orderedVideoLessons();
    const count = lessons.filter(item => completed.has(item.id)).length;
    return { count, total: lessons.length, percent: lessons.length ? Math.round(100 * count / lessons.length) : 0 };
}

/** CourseProgress block shown at the top of the outline. */
function createCourseProgressBlock() {
    const block = document.createElement('div');
    block.className = 'course-outline-progress';
    block.innerHTML = `
        <div class="course-outline-progress-head"><span>Progression du cours</span><strong data-outline-percent></strong></div>
        <div class="course-outline-track" role="progressbar" aria-label="Progression du cours" aria-valuemin="0" aria-valuemax="100"><span data-outline-bar></span></div>
        <p class="course-outline-count" data-outline-count></p>`;
    return block;
}

/** LessonDetailsTabs: Aperçu / Ressources with arrow-key support. */
function setupLessonDetailsTabs(root) {
    const tabs = [...root.querySelectorAll('[data-lesson-tab]')];
    const view = root.querySelector('.lesson-player-view');
    const select = tab => {
        tabs.forEach(item => {
            const active = item === tab;
            item.classList.toggle('is-active', active);
            item.setAttribute('aria-selected', String(active));
            item.tabIndex = active ? 0 : -1;
            root.querySelector('#' + item.getAttribute('aria-controls')).hidden = !active;
        });
        // Tool tabs (Code Pratique, PDF) need room: the layout gives the details card more space while one is open.
        const coding = tab.dataset.lessonTab === 'code';
        const reading = tab.dataset.lessonTab === 'pdf';
        const tool = coding || reading;
        const wasTool = Boolean(view?.classList.contains('is-tool'));
        if (coding) ensureLessonCodeFrame(root);
        if (reading && !root.querySelector('[data-lesson-pdf-panel]')?.dataset.loaded) showLessonPdf(root);
        // Desktop: opening a tool tab switches to cinema mode (chapters hidden) so video and tool share the
        // width. It stays on (also for the next lessons) until the student clicks "Quitter le mode cinéma".
        const theater = root.lessonTheater;
        if (theater && tool && !wasTool && !theater.isOn() && matchMedia('(min-width: 1024px)').matches) {
            theater.choose(true);
        }
        view?.classList.toggle('is-coding', coding);
        view?.classList.toggle('is-tool', tool);
        view?.dispatchEvent(new CustomEvent('lesson-layout-change'));
    };
    root.lessonTabSelect = name => {
        const tab = tabs.find(item => item.dataset.lessonTab === name);
        if (tab) select(tab);
    };
    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => select(tab));
        tab.addEventListener('keydown', event => {
            const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            const target = tabs[(next + tabs.length) % tabs.length];
            select(target);
            target.focus();
        });
    });
}

const THEATER_KEY = 'synta:course-theater';
/** Theater / wide mode: hides the outline so the video uses the full width. Remembered per device. */
function setupTheaterToggle(root) {
    const button = root.querySelector('[data-theater-toggle]');
    const layout = document.querySelector('.course-layout');
    root.lessonTheater = null;
    if (!button || !layout) return;
    const apply = on => {
        layout.classList.toggle('is-theater', on);
        setCourseRail(on); // cinema mode = menu as icon rail; normal mode = menu open
        button.setAttribute('aria-pressed', String(on));
        // Icon-only button: the name shows on hover (title) and is read by screen readers (aria-label).
        const label = on ? 'Quitter le mode cinéma' : 'Mode cinéma';
        button.title = label;
        button.setAttribute('aria-label', label);
        button.querySelector('i').className = 'fas fa-' + (on ? 'compress' : 'expand');
        // Desktop: Code Pratique and PDF only exist in cinema mode (their tabs are hidden in normal mode by CSS),
        // so leaving cinema mode while one is open goes back to Aperçu.
        if (!on && root.querySelector('.lesson-player-view.is-tool') && matchMedia('(min-width: 1024px)').matches) {
            root.lessonTabSelect?.(root.lessonDefaultTab || 'overview');
        }
    };
    // Marks a page that can switch to cinema mode (lessons without video keep the Code Pratique tab).
    root.querySelector('.lesson-player-view')?.classList.add('can-cinema');
    let stored = false;
    try { stored = localStorage.getItem(THEATER_KEY) === '1'; } catch { /* storage optional */ }
    apply(stored);
    const choose = on => {
        apply(on);
        try { localStorage.setItem(THEATER_KEY, on ? '1' : '0'); } catch { /* storage optional */ }
    };
    // Used by the Code Pratique tab to turn cinema mode on; it is saved like a click, so only the button turns it off.
    root.lessonTheater = { isOn: () => layout.classList.contains('is-theater'), choose };
    button.addEventListener('click', () => choose(!layout.classList.contains('is-theater')));
}

/*
 * Desktop "fit to screen" layout for the lesson player (front-end only).
 * The video takes the height left after the header, navigation bar and a compact details card.
 * Normal mode: Précédent / Suivant sit beside the video and the card keeps room for two rows of resource files.
 * Cinema mode on wide screens, when it gives a larger video, moves the Aperçu/Ressources card beside the video.
 * Recomputed whenever the lesson column, header or nav bar changes size (window resize, cinema mode, menu rail).
 */
const LESSON_DETAILS_MIN = 140;          // tabs + about three lines of description
const LESSON_DETAILS_MIN_THEATER = 60;   // cinema mode: only the tab bar stays visible
const LESSON_SIDE_DETAILS_MIN = 340;     // minimum width of the details card beside the video (readable PDF / editor)
const LESSON_SIDE_ARROW_SPACE = 58;      // normal mode: one 44px arrow + gap on each side of the video
const LESSON_RESOURCE_TILE_MIN = 260;    // min width of a resource tile (keep in sync with course-details.css)
const LESSON_RESOURCE_ROW = 52;          // one row of resource tiles (44px + gap)
const LESSON_DETAILS_CHROME = 84;        // tab bar + card padding around the resource tiles

function fitLessonLayout(courseMain) {
    const view = courseMain.querySelector('.lesson-player-view');
    const header = view?.querySelector('.lesson-header');
    const nav = view?.querySelector('.lesson-nav');
    const layout = document.querySelector('.course-layout');
    if (!view || !header || !nav || !layout) return;
    const desktop = matchMedia('(min-width: 1024px)');

    const fit = () => {
        layout.style.setProperty('--lesson-header-h', header.offsetHeight + 'px');
        const frame = view.querySelector('.course-player-frame');
        if (!desktop.matches || !frame) {
            view.classList.remove('is-side-details', 'is-side-arrows');
            ['--frame-w', '--frame-top', '--frame-h'].forEach(name => view.style.removeProperty(name));
            return;
        }
        const mainStyle = getComputedStyle(courseMain);
        const gap = parseFloat(getComputedStyle(view).rowGap) || 12;
        const avail = courseMain.clientHeight - parseFloat(mainStyle.paddingTop) - parseFloat(mainStyle.paddingBottom);
        // Only a status shown outside the player frame takes room in the column.
        const status = view.querySelector(':scope > .course-video-status');
        const statusH = status && !status.hidden && status.offsetHeight ? status.offsetHeight + gap : 0;
        const theater = layout.classList.contains('is-theater');
        // Normal mode: Précédent / Suivant sit on both sides of the video instead of a row under it,
        // which gives that row's height to the Aperçu / Ressources card.
        const sideArrows = !theater;
        const fixed = header.offsetHeight + (sideArrows ? 0 : nav.offsetHeight) + statusH;
        const colW = view.clientWidth;
        const videoColW = sideArrows ? colW - 2 * LESSON_SIDE_ARROW_SPACE : colW;
        const gaps = sideArrows ? 2 * gap : 3 * gap;
        // Normal mode keeps room for up to three rows of resource files, so up to 5 files show without scrolling.
        const detailsMinFor = videoW => {
            if (theater) return LESSON_DETAILS_MIN_THEATER;
            const count = Number(view.dataset.resourceCount) || 0;
            const perRow = Math.max(1, Math.floor((videoW - 32 + 8) / (LESSON_RESOURCE_TILE_MIN + 8)));
            const rows = Math.min(3, Math.ceil(count / perRow)); // 5 files = 2 rows (3 per row) or 3 rows (2 per row)
            const partsRow = view.querySelector('.course-replay-parts') ? 50 : 0; // replay « Partie 1 / 2 » buttons
            return Math.max(LESSON_DETAILS_MIN, LESSON_DETAILS_CHROME + partsRow + rows * LESSON_RESOURCE_ROW);
        };
        const stackedFor = detailsMin => Math.min(videoColW, Math.max(220, avail - fixed - detailsMin - gaps) * 16 / 9);
        const stackedVideoW = stackedFor(detailsMinFor(stackedFor(detailsMinFor(videoColW))));
        // Code Pratique uses the same card as Aperçu and Ressources: switching tabs never resizes the video.
        const sideW = Math.floor(Math.min(colW - LESSON_SIDE_DETAILS_MIN - gap, (avail - fixed - 2 * gap) * 16 / 9));
        // Normal mode already shares the width with the chapters, so the details sit under the video there;
        // only cinema mode has room for them beside it.
        // Cinema mode prefers the card beside the video (Code Pratique / PDF then fit without scrolling)
        // as long as the video stays about as large; the choice never depends on the open tab.
        const side = theater && sideW >= 560 && sideW >= stackedVideoW * 0.95;
        const frameW = Math.floor(side ? sideW : stackedVideoW);

        // The frame stays a true 16:9 box; its size is set through its width only.
        view.classList.toggle('is-side-details', side);
        view.classList.toggle('is-side-arrows', sideArrows);
        view.style.setProperty('--frame-w', frameW + 'px');
        view.style.setProperty('--frame-top', header.offsetHeight + gap + 'px');
        view.style.setProperty('--frame-h', Math.round(frameW * 9 / 16) + 'px');
    };

    let queued = false;
    const schedule = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; if (view.isConnected) fit(); });
    };
    fit();
    view.addEventListener('lesson-layout-change', schedule);
    if ('ResizeObserver' in window) {
        const observer = new ResizeObserver(() => {
            if (!view.isConnected) { observer.disconnect(); return; }
            schedule();
        });
        [courseMain, header, nav].forEach(element => observer.observe(element));
    } else {
        window.addEventListener('resize', schedule);
    }
}

function formatClock(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600), minutes = Math.floor(total / 60) % 60, secs = total % 60;
    return (hours ? hours + ':' + String(minutes).padStart(2, '0') : String(minutes)) + ':' + String(secs).padStart(2, '0');
}

/**
 * Remembers the playback position of each lesson on this device and offers to resume.
 * The existing server-side resume still runs first; this adds "Reprendre à …" when the
 * device knows a later position, or "Recommencer" when the server resumed mid-lesson.
 */
function rememberLessonPosition(video, lessonId) {
    const owner = window.__SYNTA_PROFILE__?.id || 'anonymous';
    const key = 'synta:lesson-position:' + owner + ':' + lessonId;
    const read = () => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } };
    const write = value => { try { value > 0 ? localStorage.setItem(key, String(Math.floor(value))) : localStorage.removeItem(key); } catch { /* storage optional */ } };
    let lastWrite = 0;
    video.addEventListener('timeupdate', () => {
        if (Math.abs(video.currentTime - lastWrite) < 5) return;
        lastWrite = video.currentTime;
        write(video.currentTime);
    });
    video.addEventListener('pause', () => { if (!video.ended) write(video.currentTime); });
    video.addEventListener('ended', () => write(0));
    video.addEventListener('loadedmetadata', () => {
        const duration = video.duration, server = Number(video.dataset.resumePosition) || 0, local = read();
        if (!Number.isFinite(duration) || duration <= 0) return;
        if (local > server + 5 && local < duration - 3) {
            showResumeChip(video, `Reprendre à ${formatClock(local)}`, () => { video.currentTime = local; void video.play().catch(() => {}); });
        } else if (server > 5 && server < duration - 3) {
            showResumeChip(video, 'Recommencer au début', () => { video.currentTime = 0; }, `Reprise à ${formatClock(server)}`);
        }
    }, { once: true });
}

function showResumeChip(video, label, action, note = '') {
    const frame = video.closest('.course-player-frame');
    if (!frame) return;
    frame.querySelector('.lesson-resume-chip')?.remove();
    const chip = document.createElement('div');
    chip.className = 'lesson-resume-chip';
    chip.setAttribute('role', 'status');
    if (note) {
        const text = document.createElement('span');
        text.textContent = note;
        chip.append(text);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<i class="fas fa-history" aria-hidden="true"></i> ';
    button.append(label);
    button.addEventListener('click', () => { action(); chip.remove(); });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'lesson-resume-close';
    close.setAttribute('aria-label', 'Masquer');
    close.innerHTML = '<i class="fas fa-times" aria-hidden="true"></i>';
    close.addEventListener('click', () => chip.remove());
    chip.append(button, close);
    frame.append(chip);
    setTimeout(() => chip.remove(), 10000);
}

/** NextLessonOverlay: non-blocking card with a 5 s countdown, Continuer and Annuler (next lesson or mini-défi). */
let nextLessonTimer = null;
function hideNextLessonOverlay() {
    clearInterval(nextLessonTimer);
    nextLessonTimer = null;
    document.querySelector('.next-lesson-overlay')?.remove();
}

function showNextLessonOverlay(video, next, { eyebrow = 'Leçon suivante', action = 'Lecture' } = {}) {
    hideNextLessonOverlay();
    const frame = video.closest('.course-player-frame');
    if (!frame) return;
    const card = document.createElement('div');
    card.className = 'next-lesson-overlay';
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', eyebrow);
    card.innerHTML = `
        <p class="next-lesson-eyebrow"></p>
        <p class="next-lesson-title" dir="auto"></p>
        <p class="next-lesson-countdown" aria-live="polite"></p>
        <div class="next-lesson-actions">
            <button type="button" class="next-lesson-continue"><i class="fas fa-play" aria-hidden="true"></i> Continuer</button>
            <button type="button" class="next-lesson-cancel">Annuler</button>
        </div>`;
    card.querySelector('.next-lesson-eyebrow').textContent = eyebrow;
    card.querySelector('.next-lesson-title').textContent = next.title;
    const countdown = card.querySelector('.next-lesson-countdown');
    let seconds = 5;
    const render = () => { countdown.textContent = `${action} dans ${seconds} s`; };
    const go = () => { hideNextLessonOverlay(); void playLesson(next.id); };
    card.querySelector('.next-lesson-continue').addEventListener('click', go);
    card.querySelector('.next-lesson-cancel').addEventListener('click', hideNextLessonOverlay);
    render();
    frame.append(card);
    card.querySelector('.next-lesson-continue').focus({ preventScroll: true });
    nextLessonTimer = setInterval(() => {
        if (!card.isConnected) return hideNextLessonOverlay();
        seconds -= 1;
        if (seconds <= 0) go(); else render();
    }, 1000);
}

/**
 * Page-level shortcuts while a lesson video is open and focus is not in a field, button
 * or the player (the player handles its own keys): K / Espace, ← → 5 s, F, M.
 */
let lessonShortcutVideo = null;
function enableLessonShortcuts(video) {
    lessonShortcutVideo = video;
    if (window.__syntaLessonShortcuts) return;
    window.__syntaLessonShortcuts = true;
    document.addEventListener('keydown', event => {
        const media = lessonShortcutVideo;
        if (!media?.isConnected || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
        const target = event.target;
        if (target.closest?.('input, textarea, select, button, a, [contenteditable="true"], [role="tab"], .learning-player, .quiz-modal, dialog')) return;
        const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        const player = media.closest('.learning-player');
        if (key === 'k' || key === ' ') media.paused ? void media.play().catch(() => {}) : media.pause();
        else if (key === 'ArrowLeft') media.currentTime = Math.max(0, media.currentTime - 5);
        else if (key === 'ArrowRight') media.currentTime = Math.min(media.duration || Infinity, media.currentTime + 5);
        else if (key === 'm') media.muted = !media.muted;
        else if (key === 'f') {
            const surface = player?.querySelector('.synta-video-skin') || media;
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
            else void surface.requestFullscreen?.().catch(() => {});
        } else return;
        event.preventDefault();
    });
}

/**
 * Restore course content
 */
function enterCoursePlayer(courseMain, courseSidebar, returnTab) {
    // Lessons and replays add the focused layout again once their view is rendered.
    document.querySelector('.course-details-page')?.classList.remove('is-lesson-player');
    document.querySelector('.course-layout')?.classList.remove('is-theater');
    setCourseRail(false);
    courseSidebar?.classList.remove('is-outline');
    hideNextLessonOverlay();
    if (!courseOverview) {
        courseOverview = { main: [...courseMain.childNodes], sidebar: [...courseSidebar.childNodes] };
    }
    playerReturnTab = returnTab;
    if (!history.state?.coursePlayer) {
        history.pushState({ ...history.state, coursePlayer: true }, '', window.location.href);
    }
    const backLink = document.querySelector('.course-details-container > .back-link');
    if (backLink) {
        backLink.setAttribute('href', courseDetailsUrl(null));
        backLink.querySelector('span').textContent = 'Retour au cours';
    }
}

function restoreCourseContent() {
    if (!courseOverview) return;
    hideNextLessonOverlay();
    lessonShortcutVideo = null;
    document.querySelector('.course-details-page')?.classList.remove('is-lesson-player');
    document.querySelector('.course-layout')?.classList.remove('is-theater');
    setCourseRail(false);
    document.querySelector('.course-layout')?.style.removeProperty('--lesson-header-h');
    document.querySelector('.course-sidebar')?.classList.remove('is-outline');
    const courseMain = document.querySelector('.course-main');
    const courseSidebar = document.querySelector('.course-sidebar');
    courseMain.replaceChildren(...courseOverview.main);
    courseMain.style.order = '';
    courseSidebar.replaceChildren(...courseOverview.sidebar);
    courseOverview = null;
    positionCourseHero();
    const backLink = document.querySelector('.course-details-container > .back-link');
    if (backLink) {
        backLink.setAttribute('href', '/app/courses');
        backLink.querySelector('span').textContent = 'Retour aux cours';
    }
}

/**
 * Open video modal (legacy function - now redirects to inline player)
 */
function openVideoModal(title, videoUrl) {
    // This function is kept for compatibility but redirects to inline player
    showLessonInMainArea({ title, description: '' }, videoUrl, null);
}

/**
 * Enroll in course
 */
async function enrollInCourse(courseId, isFree, hasAccess) {
    if (hasAccess) {
        // Already enrolled, just scroll to modules
        document.getElementById('modules-container').scrollIntoView({ behavior: 'smooth' });
        return;
    }

    const authenticated = await window.SyntaAPI.isAuthenticated();
    if (!authenticated) {
        showError('Vous devez vous connecter d\'abord');
        setTimeout(() => {
            window.location.href = '../auth/login.html';
        }, 1500);
        return;
    }

    try {
        const user = await window.SyntaAPI.getCurrentUser();
        if (!user) {
            showError('Utilisateur non trouvé');
            return;
        }

        if (isFree) {
            // Free enrollment via REST API
            await window.SyntaAPI.enrollFreeCourse(courseId);
            showSuccess('Inscription réussie au cours !');
            setTimeout(() => { location.reload(); }, 1500);
        } else {
            // Get user balance via REST API
            let balance = 0;
            try {
                const res = await fetch('/api/user/balance', { credentials: 'same-origin' });
                if (res.ok) { const d = await res.json(); balance = d.balance || 0; }
            } catch (_) {}

            const price = currentCourse?.price || 0;

            // Check if balance is sufficient
            if (balance < price) {
                showError('Solde insuffisant. Redirection vers la page de paiement...');
                setTimeout(() => { window.location.href = '/app/paiement'; }, 1500);
                return;
            }

            // Show confirmation popup
            showPurchaseConfirmationDetails(courseId, currentCourse.title, price, balance);
        }
    } catch (error) {
        console.error('Erreur d\'inscription:', error);
        showError('Une erreur s\'est produite lors de l\'inscription: ' + (error.message || ''));
    }
}

/**
 * Show purchase confirmation popup
 */
function showPurchaseConfirmationDetails(courseId, courseTitle, price, currentBalance) {
    const popup = document.createElement('div');
    popup.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.6);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10000;
        animation: fadeIn 0.3s ease;
        padding: 1rem;
        overflow-y: auto;
    `;

    popup.innerHTML = `
        <div style="
            background: white;
            border-radius: 16px;
            padding: 2rem;
            max-width: 450px;
            width: 100%;
            margin: auto;
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
            animation: slideUp 0.3s ease;
        ">
            <h2 style="
                color: #1e293b;
                font-size: 1.5rem;
                margin-bottom: 1rem;
                font-weight: 700;
            ">Confirmer l'achat</h2>
            
            <p style="
                color: #64748b;
                margin-bottom: 1.5rem;
                line-height: 1.6;
            ">Voulez-vous acheter ce cours?</p>
            
            <div style="
                background: #f8fafc;
                border-radius: 12px;
                padding: 1rem;
                margin-bottom: 1.5rem;
            ">
                <div style="margin-bottom: 0.5rem; word-wrap: break-word;"><strong>Cours:</strong> ${courseTitle}</div>
                <div style="margin-bottom: 0.5rem;"><strong>Prix:</strong> <img src="../../source/dt.png" alt="DT" style="width: 14px; height: 14px; display: inline; margin-right: 4px;"> ${price}</div>
                <div style="margin-bottom: 0.5rem;"><strong>Solde actuel:</strong> <img src="../../source/dt.png" alt="DT" style="width: 14px; height: 14px; display: inline; margin-right: 4px;"> ${currentBalance.toFixed(2)}</div>
                <div><strong>Nouveau solde:</strong> <img src="../../source/dt.png" alt="DT" style="width: 14px; height: 14px; display: inline; margin-right: 4px;"> ${(currentBalance - price).toFixed(2)}</div>
            </div>
            
            <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
                <button id="confirmBuyBtn" style="
                    flex: 1;
                    min-width: 120px;
                    background: linear-gradient(135deg, #10b981 0%, #059669 100%);
                    color: white;
                    border: none;
                    border-radius: 10px;
                    padding: 0.875rem;
                    font-family: 'Inter', sans-serif;
                    font-weight: 600;
                    font-size: 1rem;
                    cursor: pointer;
                    transition: transform 0.2s;
                ">Confirmer</button>
                
                <button id="cancelBuyBtn" style="
                    flex: 1;
                    min-width: 120px;
                    background: #e5e7eb;
                    color: #1e293b;
                    border: none;
                    border-radius: 10px;
                    padding: 0.875rem;
                    font-family: 'Inter', sans-serif;
                    font-weight: 600;
                    font-size: 1rem;
                    cursor: pointer;
                    transition: transform 0.2s;
                ">Annuler</button>
            </div>
        </div>
    `;

    document.body.appendChild(popup);

    // Add event listeners
    document.getElementById('confirmBuyBtn').onclick = async () => {
        popup.remove();
        await completePurchaseDetails(courseId, price);
    };

    document.getElementById('cancelBuyBtn').onclick = () => {
        popup.remove();
    };

    // Close on background click
    popup.onclick = (e) => {
        if (e.target === popup) {
            popup.remove();
        }
    };
}

/**
 * Complete the purchase after confirmation
 */
async function completePurchaseDetails(courseId, price) {
    try {
        // Call backend API to purchase course
        const response = await fetch(`${window.SyntaAPI.BACKEND_URL}/api/purchase/course`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                courseId: courseId
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || 'Erreur lors de l\'achat du cours');
        }

        console.log('Purchase successful:', result);
        showSuccess('Cours acheté avec succès!');
        setTimeout(() => {
            location.reload();
        }, 1500);

    } catch (error) {
        console.error('Error completing purchase:', error);
        showError(error.message || 'Erreur lors de l\'achat du cours');
    }
}

/**
 * Show error message
 */
function showErrorLegacy(message) {
    const messageDiv = document.createElement('div');
    messageDiv.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 1rem 2rem;
        border-radius: 10px;
        color: white;
        font-family: 'Inter', sans-serif;
        font-weight: 600;
        z-index: 10001;
        animation: slideIn 0.3s ease;
        background: #dc3545;
        max-width: 400px;
        line-height: 1.6;
    `;

    messageDiv.innerHTML = message;
    document.body.appendChild(messageDiv);

    setTimeout(() => {
        messageDiv.remove();
    }, 8000); // Longer timeout for error messages with instructions
}

/**
 * Show success message
 */
function showSuccess(message) {
    showMessage(message, 'success');
}

/**
 * Show message
 */
function showMessage(message, type = 'info') {
    const messageDiv = document.createElement('div');
    messageDiv.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 1rem 2rem;
        border-radius: 10px;
        color: white;
        font-family: 'Inter', sans-serif;
        font-weight: 600;
        z-index: 10001;
        animation: slideIn 0.3s ease;
    `;

    if (type === 'error') {
        messageDiv.style.background = '#dc3545';
    } else if (type === 'success') {
        messageDiv.style.background = '#10b981';
    } else {
        messageDiv.style.background = '#667eea';
    }

    messageDiv.textContent = message;
    document.body.appendChild(messageDiv);

    setTimeout(() => {
        messageDiv.remove();
    }, 3000);
}

// Add animation styles
if (!document.getElementById('message-animations')) {
    const style = document.createElement('style');
    style.id = 'message-animations';
    style.textContent = `
        @keyframes slideIn {
            from {
                transform: translateX(100%);
                opacity: 0;
            }
            to {
                transform: translateX(0);
                opacity: 1;
            }
        }
        
        @keyframes fadeIn {
            from {
                opacity: 0;
            }
            to {
                opacity: 1;
            }
        }
        
        @keyframes slideUp {
            from {
                transform: translateY(20px);
                opacity: 0;
            }
            to {
                transform: translateY(0);
                opacity: 1;
            }
        }
    `;
    document.head.appendChild(style);
}

/**
 * Render course modules and lessons
 */
function renderCourseContent(course, hasAccess, progress) {
    const contentContainer = document.getElementById('course-content');
    if (!contentContainer) return;

    const completedLessons = progress?.completed_lessons || [];
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

    contentContainer.innerHTML = course.modules.map(module => `
        <div class="module-card">
            <div class="module-header">
                <h3>${escapeHtml(module.title)}</h3>
                ${module.description ? `<p>${escapeHtml(module.description)}</p>` : ''}
            </div>
            
            <div class="lessons-list">
                ${module.lessons.map(lesson => {
        const isCompleted = completedLessons.includes(lesson.id);
        const canAccess = hasAccess || lesson.is_preview;

        return `
                        <div class="lesson-item ${canAccess ? 'accessible' : 'locked'} ${isCompleted ? 'completed' : ''}">
                            <div class="lesson-info">
                                <span class="lesson-icon">
                                    ${lesson.type === 'video' ? '🎥' : lesson.type === 'pdf' ? '📄' : '📝'}
                                </span>
                                <div class="lesson-details">
                                    <h4>${escapeHtml(lesson.title)}</h4>
                                    ${lesson.description ? `<p>${escapeHtml(lesson.description)}</p>` : ''}
                                    ${lesson.duration ? `<span class="duration">${formatDuration(lesson.duration)}</span>` : ''}
                                </div>
                            </div>
                            
                            <div class="lesson-actions">
                                ${isCompleted ? '<span class="completed-badge"><i class="fas fa-check"></i> مكتمل</span>' : ''}
                                ${lesson.is_preview ? '<span class="preview-badge"><i class="fas fa-eye"></i> معاينة مجانية</span>' : ''}
                                ${canAccess ? `
                                    <button class="lesson-btn" onclick="openLesson('${lesson.id}', '${lesson.type}')">
                                        ${lesson.type === 'video' ? 'مشاهدة' : 'فتح'}
                                    </button>
                                ` : `
                                    <button class="lesson-btn locked" disabled>
                                        <i class="fas fa-lock"></i> مقفل
                                    </button>
                                `}
                            </div>
                        </div>
                    `;
    }).join('')}
            </div>
        </div>
    `).join('');
}

/**
 * Enroll in course
 */
async function legacyEnrollInCourse(courseId, isFree) {
    const authenticated = await window.SyntaAPI.isAuthenticated();
    if (!authenticated) {
        window.SyntaAPI.showError('يجب تسجيل الدخول أولاً');
        setTimeout(() => {
            window.location.href = '../auth/login.html';
        }, 1500);
        return;
    }

    try {
        if (isFree) {
            await window.SyntaAPI.enrollFreeCourse(courseId);
            window.SyntaAPI.showSuccess('تم التسجيل بنجاح! جاري تحديث الصفحة...');
            setTimeout(() => location.reload(), 1500);
        } else {
            // Redirect to payment
            window.location.href = `../paiement/paiement.html?course=${courseId}`;
        }
    } catch (error) {
        console.error('Enrollment error:', error);
        window.SyntaAPI.showError('حدث خطأ: ' + error.message);
    }
}

/**
 * Open lesson content
 */
async function openLesson(lessonId, lessonType) {
    try {
        if (lessonType === 'video') {
            const { videoUrl } = await window.SyntaAPI.getLessonVideo(lessonId);
            let resources = [];
            try {
                const response = await fetch(`/api/content/lesson/${encodeURIComponent(lessonId)}/resources`, { credentials:'include' });
                if (response.ok) resources = (await response.json()).resources || [];
            } catch (error) { console.warn('Could not load lesson files:', error.message); }
            openVideoPlayer(lessonId, videoUrl, resources);
        } else if (lessonType === 'pdf') {
            const { pdfUrl } = await window.SyntaAPI.getLessonPDF(lessonId);
            window.open(pdfUrl, '_blank');
            // Mark as viewed
            await window.SyntaAPI.markLessonComplete(lessonId, 50);
        } else if (lessonType === 'quiz') {
            await openQuizLesson(lessonId);
        }
    } catch (error) {
        console.error('Error opening lesson:', error);
        window.SyntaAPI.showError('حدث خطأ أثناء فتح الدرس');
    }
}

/**
 * Open video player modal
 */
function openVideoPlayer(lessonId, videoUrl, resources = []) {
    const modal = document.createElement('div');
    modal.className = 'video-modal';
    modal.innerHTML = `
        <div class="video-modal-content">
            <button class="close-modal" onclick="this.closest('.video-modal').remove()">✕</button>
            <video id="lesson-video" controls autoplay controlsList="nodownload" oncontextmenu="return false;">
                <source src="${videoUrl}" type="video/mp4">
                متصفحك لا يدعم تشغيل الفيديو
            </video>
        </div>
    `;

    document.body.appendChild(modal);

    if (resources.length) modal.querySelector('.video-modal-content').appendChild(createResourceSection(resources, 'Fichiers pour cette leçon'));

    const video = document.getElementById('lesson-video');

    // Track progress
    let progressInterval;
    video.addEventListener('play', () => {
        progressInterval = setInterval(async () => {
            await window.SyntaAPI.updateVideoPosition(lessonId, video.currentTime);
        }, 10000); // Update every 10 seconds
    });

    video.addEventListener('pause', () => {
        clearInterval(progressInterval);
    });

    video.addEventListener('ended', async () => {
        clearInterval(progressInterval);
        await window.SyntaAPI.markLessonComplete(lessonId, 100);
        window.SyntaAPI.showSuccess('تم إكمال الدرس! 🎉');
        setTimeout(() => location.reload(), 1500);
    });
}

function createResourceSection(resources, headingText) {
    const section = document.createElement('section');
    section.className = 'replay-resource-section';
    const heading = document.createElement('h3');
    heading.textContent = headingText;
    section.appendChild(heading);
    const list = document.createElement('div');
    list.className = 'replay-resource-list';
    resources.forEach(resource => {
        const item = document.createElement('div');
        item.className = 'lesson-resource-item';
        const link = document.createElement('a');
        link.href = resource.url;
        link.className = 'replay-resource-link';
        link.style.flex = '1';
        const icon = document.createElement('i');
        icon.className = 'fas fa-file-alt';
        icon.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.textContent = resource.title || resource.file_name || 'Fichier';
        if (resource.file_size) label.textContent += ' · ' + formatResourceSize(resource.file_size);
        link.title = label.textContent; // full name on hover when a narrow tile shortens it
        link.append(icon, label);
        link.addEventListener('click', event => {
            event.preventDefault();
            downloadPracticeResource(resource, link);
        });
        item.appendChild(link);
        const actions = document.createElement('div');
        actions.className = 'lesson-resource-actions';
        const downloadButton = document.createElement('button');
        downloadButton.type = 'button';
        downloadButton.className = 'lesson-resource-action';
        downloadButton.title = 'Télécharger';
        downloadButton.setAttribute('aria-label', 'Télécharger ' + (resource.file_name || resource.title || 'le fichier'));
        const downloadIcon = document.createElement('i');
        downloadIcon.className = 'fas fa-download';
        downloadIcon.setAttribute('aria-hidden', 'true');
        downloadButton.appendChild(downloadIcon);
        downloadButton.addEventListener('click', () => downloadPracticeResource(resource, downloadButton));
        actions.appendChild(downloadButton);
        const fileName = String(resource.file_name || resource.title || '');
        if (/\.pdf$/i.test(fileName) && resource.preview_url) {
            const preview = document.createElement('a');
            preview.href = resource.preview_url;
            preview.target = '_blank';
            preview.rel = 'noopener noreferrer';
            preview.className = 'lesson-resource-action';
            preview.title = 'Ouvrir le PDF';
            preview.setAttribute('aria-label', 'Ouvrir ' + fileName);
            // Plain click: read it in the PDF tab of this page. Ctrl/middle click still opens a new tab.
            preview.addEventListener('click', event => {
                if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                if (openInLessonPdfPanel(resource)) event.preventDefault();
            });
            const previewIcon = document.createElement('i');
            previewIcon.className = 'fas fa-eye';
            previewIcon.setAttribute('aria-hidden', 'true');
            preview.appendChild(previewIcon);
            actions.appendChild(preview);
        }
        if (LESSON_CODE_RUNTIME.fileExtensions.test(fileName)) {
            const openButton = document.createElement('button');
            openButton.type = 'button';
            openButton.className = 'lesson-resource-action lesson-resource-code';
            openButton.title = 'Ouvrir dans Code Pratique';
            openButton.setAttribute('aria-label', 'Ouvrir ' + fileName + ' dans Code Pratique');
            const codeIcon = document.createElement('i');
            codeIcon.className = 'fas fa-code';
            codeIcon.setAttribute('aria-hidden', 'true');
            openButton.appendChild(codeIcon);
            openButton.addEventListener('click', () => openPracticeResource(resource, openButton));
            actions.appendChild(openButton);
        }
        item.appendChild(actions);
        list.appendChild(item);
    });
    section.appendChild(list);
    return section;
}

async function openPracticeResource(resource, button) {
    const icon = button.querySelector('i');
    button.disabled = true;
    if (icon) icon.className = 'fas fa-spinner fa-spin';
    try {
        const response = await fetch(resource.code_url || resource.url, { credentials: 'same-origin' });
        if (!response.ok) {
            let message = 'Impossible de charger ce fichier dans Code Pratique.';
            try { message = (await response.json()).error || message; } catch {}
            throw new Error(message);
        }
        const code = await response.text();
        sessionStorage.setItem('synta:practice-starter', JSON.stringify({
            fileName: resource.file_name || resource.title || 'exercice.py',
            code
        }));
        // In a lesson the file opens beside the video; elsewhere (replays) it opens the Code Pratique page.
        if (openInLessonCodePanel()) {
            button.disabled = false;
            if (icon) icon.className = 'fas fa-code';
            return;
        }
        window.location.assign('/app/code-pratique?source=lesson-file');
    } catch (error) {
        console.error('Unable to open practice file in Code Pratique:', error);
        window.SyntaAPI?.showError?.(error.message + ' Vous pouvez toujours le télécharger.');
        button.disabled = false;
        if (icon) icon.className = 'fas fa-code';
    }
}

async function downloadPracticeResource(resource, link) {
    const icon = link.querySelector('i');
    try {
        link.setAttribute('aria-busy', 'true');
        if (icon) icon.className = 'fas fa-spinner fa-spin';
        const response = await fetch(resource.url);
        if (!response.ok) throw new Error('Téléchargement du fichier impossible.');
        const blobUrl = URL.createObjectURL(await response.blob());
        const anchor = document.createElement('a');
        anchor.href = blobUrl;
        anchor.download = resource.file_name || resource.title || 'fichier';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (error) {
        console.error('Unable to download practice file:', error);
        window.SyntaAPI?.showError?.('Téléchargement impossible. Réessayez ou ouvrez le fichier dans Code Pratique.');
    } finally {
        link.removeAttribute('aria-busy');
        if (icon) icon.className = 'fas fa-download';
    }
}

function formatResourceSize(size) {
    const bytes = Number(size) || 0;
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

/**
 * Format duration in seconds to readable format
 */
function formatDurationReadable(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);

    if (hours > 0) {
        return `${hours}س ${minutes}د`;
    }
    return `${minutes}د`;
}

/**
 * Open quiz lesson
 */
async function openQuizLesson(lessonId, loadedContent = null) {
    try {
        const contentData = loadedContent || await window.SyntaAPI.getContentUrl(lessonId);
        const lesson = contentData.lesson || {};
        // Phase 2 (LEARNING_QUIZ_SERVER_GRADING): the payload has no answers; the server grades each answer and the result.
        const serverGraded = lesson.content?.graded === 'server';
        let questions = lesson.content?.questions;
        if (!Array.isArray(questions) || questions.length !== 3) {
            showError('Ce quiz est indisponible pour le moment.');
            return;
        }
        if (document.querySelector('.quiz-modal')) return;
        const configuredTime = lesson.content.timeLimitSeconds;
        const timeLimit = Number.isInteger(configuredTime) && configuredTime >= 15 && configuredTime <= 3600 ? configuredTime : 90;
        let attempt = null;
        if (serverGraded) {
            attempt = await quizRequest('/api/learning/lesson-quiz/attempts', { lessonId });
            if (!attempt.ok) {
                showError(attempt.status === 403 ? 'Cette leçon fait partie d’une offre que tu n’as pas encore.' : 'Impossible d’ouvrir le quiz. Vérifie ta connexion puis réessaie.');
                return;
            }
            attempt = attempt.data;
            questions = attempt.questions;
            if (document.querySelector('.quiz-modal')) return;
        }
        const trigger = document.activeElement;
        const backgroundVideo = document.querySelector('#current-lesson-video, video.course-replay-player');
        backgroundVideo?.pause();
        const deadline = performance.now() + (attempt ? attempt.remainingMs : timeLimit * 1000);
        let timer;
        let advanceTimer;
        let finished = false;
        let currentQuestionIndex = 0;
        let score = 0;
        let answeredQuestions = 0;
        let selectedAnswer = null;
        let renderedQuestionIndex = -1;
        if (attempt) {
            // Resuming an open attempt (reload, second tab): answered questions stay answered.
            const answered = Object.entries(attempt.answered || {});
            answeredQuestions = answered.length;
            score = answered.filter(([, answer]) => answer.isCorrect).length;
            while (attempt.answered?.[String(currentQuestionIndex)] && currentQuestionIndex < questions.length - 1) currentQuestionIndex++;
        }

        const modal = document.createElement('div');
        modal.className = 'video-modal quiz-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', lesson.title || 'Mini-défi');
        modal.innerHTML = `
            <div class="video-modal-content quiz-modal-content">
                <div class="quiz-time-track" aria-hidden="true"><div class="quiz-time-fill"></div></div>
                <div class="quiz-topbar">
                    <div class="quiz-topbar-title">
                        <span class="quiz-eyebrow"><i class="fas fa-bolt" aria-hidden="true"></i> Mini-défi</span>
                        <strong dir="auto">${escapeQuizHtml(lesson.title || 'Quiz')}</strong>
                    </div>
                    <span class="quiz-time-left" title="Temps restant"><i class="far fa-clock" aria-hidden="true"></i> <span class="quiz-time-value">${formatQuizTime(timeLimit * 1000)}</span></span>
                    <button type="button" class="quiz-close-button" aria-label="Quitter le quiz"><i class="fas fa-times" aria-hidden="true"></i></button>
                </div>
                <div id="quiz-content"></div>
            </div>
        `;
        const closeQuizModal = () => {
            finished = true;
            clearInterval(timer);
            clearTimeout(advanceTimer);
            modal.remove();
            modal.removeEventListener('keydown', keepQuizFocus);
            document.querySelector('.content-wrapper')?.removeAttribute('inert');
            trigger?.focus();
        };
        const keepQuizFocus = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeQuizModal();
                return;
            }
            if (event.key !== 'Tab') return;
            const controls = [...modal.querySelectorAll('button:not(:disabled), select:not(:disabled), a[href]')];
            const edge = event.shiftKey ? controls[0] : controls.at(-1);
            if (controls.length && (document.activeElement === edge || !controls.includes(document.activeElement))) {
                event.preventDefault();
                (event.shiftKey ? controls.at(-1) : controls[0]).focus();
            }
        };
        if (window.matchMedia('(max-width: 768px)').matches) {
            document.getElementById('app-sidebar')?.classList.remove('active');
            document.getElementById('sidebar-overlay')?.classList.remove('active');
            document.querySelector('.mobile-menu-toggle')?.classList.remove('active');
        }
        modal.addEventListener('keydown', keepQuizFocus);
        modal.querySelector('.quiz-close-button').addEventListener('click', closeQuizModal);
        document.body.appendChild(modal);
        document.querySelector('.content-wrapper')?.setAttribute('inert', '');
        renderQuestion();
        modal.querySelector('.quiz-prompt').focus();
        const timeBar = modal.querySelector('.quiz-time-fill');
        const timeValue = modal.querySelector('.quiz-time-value');
        const quizCard = modal.querySelector('.quiz-modal-content');
        timer = setInterval(() => {
            const remaining = Math.max(0, deadline - performance.now());
            const elapsed = 1 - remaining / (timeLimit * 1000);
            timeBar.style.transform = `scaleX(${0.04 + 0.96 * elapsed})`;
            timeValue.textContent = formatQuizTime(remaining);
            quizCard.classList.toggle('is-urgent', remaining <= 15000);
            if (!remaining) showResults(true);
        }, 100);

        function renderQuestion() {
            const question = questions[currentQuestionIndex];
            if (renderedQuestionIndex !== currentQuestionIndex) {
                selectedAnswer = question.type === 'ordering' ? shuffleQuizItems(question.items || []) : question.type === 'matching' ? {} : null;
                renderedQuestionIndex = currentQuestionIndex;
            }
            const quizContent = modal.querySelector('#quiz-content');
            const typeLabels = { multiple_choice:'Choisis la bonne réponse', true_false:'Vrai ou faux ?', code_drag_drop:'Complète le code', ordering:'Remets dans le bon ordre', matching:'Relie chaque élément' };
            let interaction = '';
            if (question.type === 'multiple_choice') {
                interaction = (question.options || []).map(option => `<button class="quiz-choice" dir="auto" data-choice="${escapeQuizHtml(option)}">${escapeQuizHtml(option)}</button>`).join('');
            } else if (question.type === 'true_false') {
                interaction = `<button class="quiz-choice" data-choice="true">Vrai</button><button class="quiz-choice" data-choice="false">Faux</button>`;
            } else if (question.type === 'code_drag_drop') {
                // The gap ___ is in the code block when one is given, otherwise in the question text (older mini-défis).
                const gapSource = question.code && question.code.includes('___') ? question.code : question.text;
                const dropZone = '<span class="quiz-drop-zone" data-drop-zone>dépose ici</span>';
                const promptHtml = gapSource === question.code ? highlightQuizCode(gapSource, dropZone) : escapeQuizHtml(gapSource).replace('___', dropZone);
                interaction = `<div class="quiz-code-prompt" dir="ltr">${promptHtml}</div><div class="quiz-token-tray">${(question.options || []).map((word,index) => `<button class="quiz-token" dir="auto" draggable="true" data-token-index="${index}">${escapeQuizHtml(word)}</button>`).join('')}</div>`;
            } else if (question.type === 'ordering') {
                interaction = `<div class="quiz-order-list">${(selectedAnswer || []).map((item,index) => `<div class="quiz-order-item" draggable="true" data-order-index="${index}"><span><i class="fas fa-grip-lines" aria-hidden="true"></i> <bdi>${escapeQuizHtml(item)}</bdi></span><span><button type="button" data-move="up" aria-label="Monter">↑</button><button type="button" data-move="down" aria-label="Descendre">↓</button></span></div>`).join('')}</div>`;
            } else if (question.type === 'matching') {
                const options = shuffleQuizItems(question.rights || [...new Set([...(question.pairs || []).map(pair => pair.right), ...(question.distractors || [])])]);
                interaction = (question.pairs || []).map((pair,index) => `<label class="quiz-match-row"><strong dir="auto">${escapeQuizHtml(pair.left)}</strong><select dir="auto" data-match-index="${index}"><option value="">Choisir…</option>${options.map(option => `<option dir="auto" value="${escapeQuizHtml(option)}">${escapeQuizHtml(option)}</option>`).join('')}</select></label>`).join('');
            }
            const steps = questions.map((_, index) => `<span class="${index < currentQuestionIndex ? 'is-done' : index === currentQuestionIndex ? 'is-current' : ''}"></span>`).join('');
            quizContent.innerHTML = `
                <div class="quiz-body">
                    <div class="quiz-steps-row">
                        <div class="quiz-progress" role="progressbar" aria-label="Progression du quiz" aria-valuemin="0" aria-valuemax="${questions.length}" aria-valuenow="${currentQuestionIndex + 1}">${steps}</div>
                        <span class="quiz-step-label">Question ${currentQuestionIndex + 1}/${questions.length}</span>
                    </div>
                    <p class="quiz-type-label">${typeLabels[question.type] || 'Question'}</p>
                    <h2 class="quiz-prompt" dir="auto" tabindex="-1">${question.type === 'code_drag_drop' && !(question.code && question.code.includes('___')) ? 'Quel élément complète le code ?' : escapeQuizHtml(question.text)}</h2>
                    ${question.code && !(question.type === 'code_drag_drop' && question.code.includes('___')) ? `<pre class="quiz-code-block" dir="ltr"><code>${highlightQuizCode(question.code)}</code></pre>` : ''}
                    <div class="quiz-interaction">${interaction}</div>
                    <div class="quiz-feedback" id="quiz-feedback" aria-live="polite"></div>
                </div>
                <div class="quiz-footer"><button type="button" class="quiz-check-button" id="quiz-check-button">Vérifier</button></div>`;
            bindQuizInteraction(question, quizContent);
            quizContent.querySelector('#quiz-check-button').onclick = () => submitAnswer(question, quizContent);
        }

        function bindQuizInteraction(question, container) {
            container.querySelectorAll('[data-choice]').forEach(button => button.addEventListener('click', () => {
                container.querySelectorAll('[data-choice]').forEach(item => item.classList.remove('is-selected'));
                button.classList.add('is-selected');
                selectedAnswer = question.type === 'true_false' ? button.dataset.choice === 'true' : button.dataset.choice;
            }));
            const dropZone = container.querySelector('[data-drop-zone]');
            if (dropZone) {
                const placeToken = token => { selectedAnswer = token; dropZone.textContent = token; dropZone.classList.add('has-token'); };
                container.querySelectorAll('[data-token-index]').forEach(button => {
                    button.addEventListener('click', () => placeToken(button.textContent));
                    button.addEventListener('dragstart', event => event.dataTransfer.setData('text/plain', button.textContent));
                });
                dropZone.addEventListener('dragover', event => event.preventDefault());
                dropZone.addEventListener('drop', event => {
                    event.preventDefault();
                    const token = event.dataTransfer.getData('text/plain');
                    if (question.options.includes(token)) placeToken(token);
                });
            }
            container.querySelectorAll('[data-move]').forEach(button => button.addEventListener('click', () => {
                const index = Number(button.closest('[data-order-index]').dataset.orderIndex);
                const offset = button.dataset.move === 'up' ? -1 : 1;
                const target = index + offset;
                if (target < 0 || target >= selectedAnswer.length) return;
                [selectedAnswer[index], selectedAnswer[target]] = [selectedAnswer[target], selectedAnswer[index]];
                renderQuestion();
            }));
            container.querySelectorAll('.quiz-order-item').forEach(row => {
                row.addEventListener('dragstart', event => event.dataTransfer.setData('text/plain', row.dataset.orderIndex));
                row.addEventListener('dragover', event => event.preventDefault());
                row.addEventListener('drop', event => {
                    event.preventDefault();
                    const from = Number(event.dataTransfer.getData('text/plain'));
                    const to = Number(row.dataset.orderIndex);
                    if (!/^\d+$/.test(event.dataTransfer.getData('text/plain')) || from >= selectedAnswer.length) return;
                    selectedAnswer.splice(to, 0, selectedAnswer.splice(from, 1)[0]);
                    renderQuestion();
                });
            });
            container.querySelectorAll('[data-match-index]').forEach(select => select.addEventListener('change', () => {
                selectedAnswer[select.dataset.matchIndex] = select.value;
            }));
        }

        async function submitAnswer(question, container) {
            if (finished || performance.now() >= deadline) return showResults(true);
            if (selectedAnswer === null || (question.type === 'matching' && (Object.keys(selectedAnswer).length !== question.pairs.length || Object.values(selectedAnswer).some(value => !value)))) {
                const feedback = container.querySelector('#quiz-feedback');
                feedback.textContent = 'Choisis une réponse avant de continuer.';
                feedback.className = 'quiz-feedback is-warning';
                return;
            }
            let isCorrect = false;
            let expected = question;
            if (attempt) {
                const check = container.querySelector('#quiz-check-button');
                const feedbackNode = container.querySelector('#quiz-feedback');
                check.disabled = true;
                check.textContent = 'Vérification…';
                const result = await quizRequest(`/api/learning/lesson-quiz/attempts/${attempt.attemptId}/answers`, { index: currentQuestionIndex, response: selectedAnswer });
                check.disabled = false;
                if (result.status === 409) return showResults(true);
                if (!result.ok) {
                    check.textContent = 'Vérifier';
                    feedbackNode.textContent = 'Connexion perdue. Ta réponse n’est pas envoyée : réessaie.';
                    feedbackNode.className = 'quiz-feedback is-warning';
                    return;
                }
                if (finished || !modal.isConnected) return;
                isCorrect = result.data.isCorrect;
                expected = { ...question, ...result.data.correction };
            } else {
                if (question.type === 'multiple_choice' || question.type === 'code_drag_drop') isCorrect = selectedAnswer === question.answer;
                else if (question.type === 'true_false') isCorrect = selectedAnswer === question.answer;
                else if (question.type === 'ordering') isCorrect = selectedAnswer.every((item,index) => item === question.answer[index]);
                else if (question.type === 'matching') isCorrect = question.pairs.every((pair,index) => selectedAnswer[index] === pair.right);
                void fetch('/api/tracking/response', { method:'POST', credentials:'include', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ lessonId, questionId:`q${currentQuestionIndex + 1}`, category:question.type, selectedOption:JSON.stringify(selectedAnswer), isCorrect, pointsEarned:isCorrect ? 1 : 0 }) })
                    .catch(error => console.warn('Quiz response tracking failed:', error));
            }
            if (isCorrect) score++;
            answeredQuestions++;
            const feedback = container.querySelector('#quiz-feedback');
            const correction = expected.type === 'matching' ? expected.pairs.map(pair => `${pair.left} → ${pair.right}`).join(' · ')
                : expected.type === 'ordering' ? expected.answer.join(' → ')
                : expected.type === 'true_false' ? (expected.answer ? 'Vrai' : 'Faux') : expected.answer;
            feedback.textContent = isCorrect ? 'Bonne réponse !' : 'Réponse attendue : ';
            if (!isCorrect) {
                const answer = document.createElement('bdi');
                answer.textContent = correction;
                feedback.appendChild(answer);
            }
            feedback.className = `quiz-feedback ${isCorrect ? 'is-correct' : 'is-incorrect'}`;
            container.querySelectorAll('[data-choice]').forEach(choice => {
                if (choice.dataset.choice === String(expected.answer)) choice.classList.add('is-right');
                else if (choice.classList.contains('is-selected')) choice.classList.add('is-wrong');
            });
            const checkButton = container.querySelector('#quiz-check-button');
            checkButton.textContent = currentQuestionIndex === questions.length - 1 ? 'Voir mon résultat' : 'Continuer';
            checkButton.onclick = () => {
                if (finished || performance.now() >= deadline) return showResults(true);
                clearTimeout(advanceTimer);
                if (checkButton.disabled) return;
                checkButton.disabled = true;
                currentQuestionIndex++;
                if (currentQuestionIndex < questions.length) {
                    renderQuestion();
                    container.querySelector('.quiz-prompt').focus();
                }
                else showResults();
            };
            if (isCorrect) advanceTimer = setTimeout(() => { if (modal.isConnected && !finished) checkButton.click(); }, 1200);
            checkButton.classList.add('is-next');
            container.querySelectorAll('button,select').forEach(control => { if (control !== checkButton) control.disabled = true; });
        }

        async function showResults(timedOut = false) {
            if (finished) return;
            finished = true;
            clearInterval(timer);
            clearTimeout(advanceTimer);
            modal.querySelector('.quiz-time-track').hidden = !timedOut;
            modal.querySelector('.quiz-time-left').hidden = true;
            if (timedOut) timeBar.style.transform = 'scaleX(1)';
            let passed = score >= 2;
            let earned = null;
            if (attempt) {
                // The server closes the attempt and decides the pass (integer rule, 2 of 3 by default) and any XP.
                const result = await quizRequest(`/api/learning/lesson-quiz/attempts/${attempt.attemptId}/finish`, {});
                if (result.ok) {
                    score = result.data.correct;
                    answeredQuestions = result.data.answered ?? answeredQuestions;
                    passed = result.data.passed;
                    earned = result.data;
                }
            }
            const percent = Math.round((score / questions.length) * 100);
            modal.querySelector('#quiz-content').innerHTML = `
                <div class="quiz-results">
                    <div class="quiz-score-ring${passed ? '' : ' is-low'}" style="--score:${percent}" aria-hidden="true"><span>${score}/${questions.length}</span></div>
                    <span class="quiz-type-label">Quiz terminé</span>
                    <h2 tabindex="-1">${timedOut ? 'Temps écoulé' : passed ? 'Bien joué !' : 'Continue tes efforts'}</h2>
                    <p>Tu as obtenu <strong>${score} / ${questions.length}</strong></p>
                    <p id="quiz-next-message" role="status"></p>
                </div>
                <div class="quiz-footer"><button type="button" class="quiz-check-button" id="quiz-finish" disabled>Chargement…</button></div>`;
            modal.querySelector('.quiz-results h2').focus();
            window.SyntaSound?.play('quiz-complete'); // learning pilot only (learning-sounds.js); XP sounds may outrank it
            if (earned && window.SyntaXP) {
                const xpLine = window.SyntaXP.inline(earned.xp, { already: earned.passed && !earned.firstPass });
                if (xpLine) modal.querySelector('#quiz-next-message').before(xpLine);
                window.SyntaXP.reward(earned.xp);
            }
            if (answeredQuestions === questions.length) {
                void Promise.resolve().then(() => window.SyntaAPI.markLessonComplete(lessonId, 100))
                    .catch(error => console.warn('Quiz completion failed:', error));
            }
            const finish = modal.querySelector('#quiz-finish');
            const next = nextCourseItem(lessonId, true);
            const hasAccess = next && (next.is_preview || await checkUserAccess(currentCourse.id));
            if (next && !hasAccess) {
                modal.querySelector('#quiz-next-message').textContent = 'Découvre les offres pour débloquer la prochaine leçon.';
                const offers = document.createElement('a');
                offers.className = 'quiz-check-button quiz-offer-link';
                offers.href = '/app/offers';
                offers.textContent = 'Voir les offres';
                finish.before(offers);
            }
            finish.textContent = next && hasAccess ? 'Leçon suivante' : 'Continuer le cours';
            finish.disabled = false;
            finish.addEventListener('click', () => {
                closeQuizModal();
                if (next && hasAccess) void playLesson(next.id, { autoplay: false });
            });
        }

    } catch (error) {
        console.error('Error opening quiz:', error);
        showError('Impossible d’ouvrir le quiz.');
    }
}

/** JSON POST for the server-graded mini-défi: { ok, status, data } and never throws (network errors → ok:false). */
async function quizRequest(path, body) {
    try {
        const response = await fetch(path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const data = await response.json().catch(() => null);
        return { ok: response.ok && data?.success !== false, status: response.status, data };
    } catch {
        return { ok: false, status: 0, data: null };
    }
}

function escapeQuizHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

// ── Mini-défi code colouring (display only: grading and the ___ gap are unchanged) ──
// Python or the Tunisian school algorithm notation, detected from the code itself (← or French keywords = algo).
// Synta Code Palette (course-details.css), same meaning in Python and algo:
//   keyword (if/Si, for/Pour, while/Tant que, def, return…), function (print/Écrire, input/Lire, len/Long, range…),
//   string (text between quotes), comment. Variables, numbers, operators and punctuation keep the default text colour.
const quizWordSet = words => new Set(words.split(' '));
const QUIZ_WORDS = {
    python: {
        keyword: quizWordSet('for while in break continue if elif else match case def return import from as and or not '
            + 'True False None try except'),
        function: quizWordSet('print input len range int float str bool list type abs round pow min max sum sorted ord chr sqrt '
            + 'floor ceil randint random upper lower find count index replace split join strip append insert pop remove '
            + 'isdigit isalpha isupper islower'),
    },
    // Keys are lower-case with single spaces (« Fin Pour », « Tant que » and « Jusqu'à » are one token).
    algo: {
        keyword: quizWordSet('pour de à faire finpour fin_pour répéter repeter jusqu\'à jusqu’à jusqua fintantque fin_tantque '
            + 'si alors sinon finsi fin_si selon finselon algorithme début debut fin procédure procedure fonction '
            + 'retourner et ou non vrai faux'),
        function: quizWordSet('écrire ecrire lire abs carré carre racinecarré racinecarre racine_carré racine_carre aléa alea arrondi '
            + 'ent tronc long pos souschaine sous_chaine effacer majus convch estnum valeur chr ord'),
    },
};
// Two-word structures of the algorithm notation.
const QUIZ_ALGO_PHRASES = new Set(['tant que', 'fin tant que', 'fin tantque', 'fin pour', 'fin si', 'fin selon']);
const QUIZ_ALGO_HINT = /←|(?:^|[^\wÀ-ÿ])(?:Pour|Si|Sinon|Tant\s+que|Répéter|Repeter|Fin\s*Pour|FinSi|Lire|[EÉ]crire|Algorithme|DIV|MOD)(?![\wÀ-ÿ])/u;
// Groups: gap, comment, string, number, word (« Jusqu'à » is one word), operator, any other character.
// Comments: # in Python, // in algo (in Python // is the integer division operator).
const quizCodeToken = algo => new RegExp('(___)|(' + (algo ? '\\/\\/[^\\n]*' : '#[^\\n]*') + ')'
    + '|("(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)*\')|(\\d+(?:\\.\\d+)?)'
    + '|([Ff]in[ \\t]+[Tt]ant[ \\t]*que|[Ff]in[ \\t]+(?:[Pp]our|[Ss]i|[Ss]elon)(?![\\wÀ-ÿ])|[Tt]ant[ \\t]+que|[Jj]usqu[\'’][àa]|[A-Za-zÀ-ÿ_][\\wÀ-ÿ]*)|(←|<-|==|!=|<=|>=|\\/\\/|\\*\\*|[-+*/%=<>])|([\\s\\S])', 'gu');

/**
 * HTML for a mini-défi code block with coloured tokens. Every token is escaped.
 * gapHtml (optional) replaces the first ___ (the drop zone of « Mot à glisser dans le code »).
 */
function highlightQuizCode(source, gapHtml = null) {
    const code = String(source ?? '');
    const algo = QUIZ_ALGO_HINT.test(code);
    const words = algo ? QUIZ_WORDS.algo : QUIZ_WORDS.python;
    const kindOf = word => {
        const key = algo ? word.toLocaleLowerCase('fr').replace(/\s+/g, ' ') : word;
        if (algo && QUIZ_ALGO_PHRASES.has(key)) return 'keyword';
        return ['keyword', 'function'].find(kind => words[kind].has(key)) || null;
    };
    const paint = (kind, text) => kind ? `<span class="qc-${kind}">${text}</span>` : text;
    let gapUsed = false;
    let html = '';
    for (const match of code.matchAll(quizCodeToken(algo))) {
        const [token, gap, comment, string, , word] = match;
        const text = escapeQuizHtml(token);
        if (gap) {
            html += gapHtml && !gapUsed ? gapHtml : text;
            gapUsed = true;
        } else if (comment) html += paint('comment', text);
        else if (string) html += paint('string', text);
        else if (word) html += paint(kindOf(word), text);
        else html += text;
    }
    return html;
}

function formatQuizTime(milliseconds) {
    const seconds = Math.ceil(milliseconds / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function shuffleQuizItems(items) {
    return [...items].sort(() => Math.random() - 0.5);
}

/**

async function getToken() {
    // Auth is cookie-based — no client-side token needed
    return null;
}

/**
 * Show error message
 */
function showError(message) {
    const messageDiv = document.createElement('div');
    messageDiv.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 1rem 2rem;
        border-radius: 10px;
        color: white;
        background: #dc3545;
        z-index: 10001;
    `;
    messageDiv.textContent = message;
    document.body.appendChild(messageDiv);
    setTimeout(() => messageDiv.remove(), 3000);
}

// ==========================================
// PHASE 1: Course Progression Logic
// ==========================================

/**
 * Mark a lesson as complete, and auto-navigate to the next available lesson
 */
function nextCourseItem(lessonId, skipQuizzes = false) {
    const items = (currentCourse?.modules || []).flatMap(module => module.lessons || []);
    const index = items.findIndex(item => item.id === lessonId);
    if (index === -1) return null;
    return items.slice(index + 1).find(item => !skipQuizzes || item.type !== 'quiz') || null;
}

async function completeLessonAndNext(lessonId) {
    const request = ++lessonRequest;
    try {
        // Use the same confirmed-save/UI update path as automatic 90% completion.
        if (!await markLessonProgress(lessonId)) console.warn('Lesson progress was not saved');

        // Find next lesson and check access
        if (!currentCourse || !currentCourse.modules) return;
        
        const hasAccess = await checkUserAccess(currentCourse.id);
        
        if (request !== lessonRequest) return;
        const next = nextCourseItem(lessonId);
        if (next && (hasAccess || next.is_preview)) {
            void playLesson(next.id, { autoplay: false });
        } else {
            // Reached the end of the course or next lesson is locked
            switchCoursePlayerTo('chapters');
        }
        
    } catch (err) {
        console.error("Failed to complete lesson", err);
    }
}

