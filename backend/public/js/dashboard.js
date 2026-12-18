// Keep the confirmed event highlighted after the reminder removes the one-time URL parameter.
const dashboardBookingId = new URLSearchParams(location.search).get('reservedSession');
document.addEventListener('DOMContentLoaded', function () {
    initializeDashboard();
});

async function fetchDashboardData(url, callback, errorCallback) {
    try {
        const response = await fetch(url, {
            credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        callback(await response.json());
    } catch (error) {
        errorCallback?.(error.message);
    }
}

window.addEventListener('pageshow', event => {
    if (event.persisted) initializeDashboard();
});

function initializeDashboard() {
    try {
        // Load dashboard data immediately in parallel without blocking
        loadUserData();
        loadStats();
        loadEvents();
        loadReplays();
        loadCoursePath();
    } catch (error) {
        console.error('Error initializing dashboard:', error);
        showMessage('Une erreur est survenue lors du chargement des données', 'error');
    }
}

function loadUserData() {
    fetchDashboardData('/api/user/me', (data) => {
        const user = data.user;
        if (!user) return;

        const userName = user.user_metadata?.full_name || user.name || user.email?.split('@')[0] || 'Utilisateur';
        const userEmail = user.email || 'Non disponible';

        const userNameEl = document.getElementById('user-name');
        if (userNameEl) {
            const [first, ...rest] = userName.trim().split(/\s+/);
            userNameEl.textContent = first;
            if (rest.length) {
                const surname = document.createElement('span');
                surname.className = 'greeting-surname';
                surname.textContent = ' ' + rest.join(' ');
                userNameEl.append(surname);
            }
        }

        const userEmailEl = document.getElementById('user-email');
        if (userEmailEl) userEmailEl.textContent = userEmail;

        const avatar = document.getElementById('user-avatar');
        if (avatar && userName) avatar.textContent = userName.charAt(0).toUpperCase();

        const classNames = { '1ere':'1ère', '2eme':'2ème', '3eme':'3ème', bac:'Bac' };
        const branchNames = { informatique:'Informatique', sciences:'Sciences', mathematiques:'Mathématiques', technique:'Technique', lettres:'Lettres', economie:'Économie' };
        const academicLabel = [classNames[user.user_metadata?.user_class], branchNames[user.user_metadata?.user_branch]].filter(Boolean).join(' ');
        // Small label above the greeting: "Bac Sciences".
        const track = document.getElementById('greeting-track');
        if (track && academicLabel) {
            track.innerHTML = '<i class="fas fa-graduation-cap" aria-hidden="true"></i> ';
            track.append(academicLabel);
            track.hidden = false;
        }
    });
}

function loadStats() {
    fetchDashboardData('/api/user/stats', (stats) => {
        // Totals only: the % of the course being followed is already in the greeting.
        const set = (id, value) => {
            const element = document.getElementById(id);
            if (element) element.textContent = Number(value) || 0;
        };
        set('completed-courses', stats.totalCompletedLessons);
        set('active-courses', stats.activeCourses);
        set('finished-courses', stats.completedCourses);
    });
}

function escapeDashboardHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    ));
}

function courseActivityDate(course) {
    const raw = course?.last_accessed || course?.last_lesson_activity || null;
    const time = raw ? Date.parse(raw) : NaN;
    return Number.isFinite(time) ? time : 0;
}

function pickActiveCourse(courses) {
    if (!Array.isArray(courses) || courses.length === 0) return null;

    const started = courses.filter(course =>
        courseActivityDate(course) > 0 || (Number(course.progress) || 0) > 0 || (Number(course.completed_lessons) || 0) > 0
    );

    const pool = started.length ? started : courses;
    return [...pool].sort((a, b) => {
        const activityDiff = courseActivityDate(b) - courseActivityDate(a);
        if (activityDiff) return activityDiff;

        const progressA = Number(a.progress) || 0;
        const progressB = Number(b.progress) || 0;
        const aIncomplete = progressA < 100 ? 1 : 0;
        const bIncomplete = progressB < 100 ? 1 : 0;
        if (bIncomplete !== aIncomplete) return bIncomplete - aIncomplete;
        if (progressB !== progressA) return progressB - progressA;

        return Date.parse(b.enrolled_at || 0) - Date.parse(a.enrolled_at || 0);
    })[0];
}

/** Course icon (Font Awesome, same style as the rest of the dashboard) from its category or title. */
function courseIconFor(course) {
    const iconMap = {
        python: 'fa-brands fa-python', algorithmique: 'fas fa-diagram-project', informatique: 'fas fa-laptop-code',
        programmation: 'fas fa-code', math: 'fas fa-square-root-variable',
    };
    const haystack = `${course?.category || ''} ${course?.title || ''}`.toLowerCase();
    const icon = Object.keys(iconMap).find(key => haystack.includes(key));
    return `<i class="${icon ? iconMap[icon] : 'fas fa-book'}" aria-hidden="true"></i>`;
}

/** Greeting card: where the student stands in the course to resume, with its progress and Continuer. */
function renderGreetingResume(course) {
    const message = document.getElementById('greeting-message');
    const resume = document.getElementById('greeting-resume');
    if (!message || !resume) return;
    const progress = Math.round(Math.max(0, Math.min(100, Number(course.progress) || 0)));
    const started = courseActivityDate(course) > 0 || progress > 0 || (Number(course.completed_lessons) || 0) > 0;
    const title = course.title || 'ta formation';
    const highlight = text => Object.assign(document.createElement('strong'), { textContent: text, dir: 'auto' });
    message.textContent = '';
    if (!started) {
        message.append('Ta formation ', highlight(title), ' t’attend. Lance ta première leçon !');
    } else if (progress >= 100) {
        message.append('Bravo, tu as terminé ', highlight(title), ' ! Tu peux revoir les leçons quand tu veux.');
    } else {
        message.append('Tu as terminé ', highlight(progress + ' %'), ' du cours ', highlight(title), '. Continue là où tu t’es arrêté.');
    }
    const cta = !started ? 'Commencer' : progress >= 100 ? 'Revoir' : 'Continuer';
    // Real counts from /api/courses/user/my-courses; an empty 0 % bar would read as broken, so a
    // course not started yet shows its size instead.
    const total = Number(course.total_lessons) || 0;
    const done = Math.min(total, Number(course.completed_lessons) || 0);
    const meter = !started
        ? (total ? `<p class="greeting-meter-note">${total} leçon${total > 1 ? 's' : ''} à découvrir</p>` : '')
        : `<div class="greeting-meter">
            <div class="greeting-meter-top"><strong>${progress} %</strong>${total ? `<span>${done} / ${total} leçons</span>` : ''}</div>
            <div class="greeting-progress" role="progressbar" aria-label="Progression de la formation" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
                <span style="width:${progress}%"></span>
            </div>
        </div>`;
    resume.innerHTML = `${meter}
        <a class="btn-primary dashboard-course-link greeting-cta" href="/app/course-details?id=${encodeURIComponent(course.course_id)}">
            <i class="fas fa-play" aria-hidden="true"></i> ${cta}
        </a>`;
    resume.hidden = false;
}

/** Greeting card for a student without a course yet. */
function renderGreetingStart() {
    const message = document.getElementById('greeting-message');
    const resume = document.getElementById('greeting-resume');
    if (!resume) return;
    const { lessonHref, lessonTitle } = resume.dataset;
    const cta = document.createElement('a');
    cta.className = 'btn-primary dashboard-course-link greeting-cta';
    cta.href = lessonHref || '/app/courses';
    cta.textContent = lessonHref ? 'Commencer ma première leçon' : 'Voir les cours de ma classe';
    if (message) {
        message.textContent = lessonTitle ? 'Commence par la leçon ' : 'Découvre les cours et les aperçus disponibles pour ta classe.';
        if (lessonTitle) message.append(Object.assign(document.createElement('bdi'), { textContent: lessonTitle }));
    }
    resume.replaceChildren(cta);
    resume.hidden = false;
}

function renderLockedContinueState(continueSection) {
    const dashboardContainer = document.querySelector('.dashboard-container');
    if (dashboardContainer) dashboardContainer.classList.add('locked-mode');

    // Keep the free-session directory reachable even when no event is published.
    const card = document.getElementById('continue-section');
    const heading = document.getElementById('continue-heading');
    if (heading) heading.textContent = 'Pour commencer';
    if (card) card.hidden = false;
    continueSection.innerHTML = `
        <div class="dashboard-first-steps">
            <div class="dashboard-first-actions">
                <a href="/app/courses"><i aria-hidden="true" class="fas fa-book-open"></i>Explorer les cours et les aperçus</a>
                <a href="/session"><i aria-hidden="true" class="fas fa-video"></i>Séance gratuite</a>
                <a href="/app/offers"><i aria-hidden="true" class="fas fa-ticket"></i>Découvrir les offres</a>
            </div>
            <p data-dashboard-recommendation hidden></p>
        </div>
    `;
    const recommendation = continueSection.querySelector('[data-dashboard-recommendation]');
    fetchDashboardData('/api/offers', payload => {
        const offers = Array.isArray(payload?.offers) ? payload.offers : [];
        const featured = offers.find(offer => offer.is_best_seller && !offer.is_purchased &&
            (!offer.access_mode || offer.timed_sales_enabled) && offer.title);
        if (featured && recommendation?.isConnected) {
            recommendation.textContent = 'Offre mise en avant pour ton parcours · ' + featured.title;
            recommendation.hidden = false;
        }
    });
}

/** Another course of the student: one row (icon · title · progress · action), like the replays; the
    banner keeps the page's only big orange button. */
function renderContinueCourseCard(course) {
    const progress = Math.round(Math.max(0, Math.min(100, Number(course.progress) || 0)));
    const started = courseActivityDate(course) > 0 || progress > 0 || (Number(course.completed_lessons) || 0) > 0;
    const cta = started ? (progress >= 100 ? 'Revoir' : 'Continuer') : 'Commencer';
    const category = String(course.category || 'Formation');

    return `<a class="up-item course-row dashboard-course-link" href="/app/course-details?id=${encodeURIComponent(course.course_id)}">
        <span class="course-logo" aria-hidden="true">${courseIconFor(course)}</span>
        <span class="up-info">
            <strong dir="auto">${escapeDashboardHtml(course.title || 'Formation')}</strong>
            <small>${escapeDashboardHtml(category)}${started ? '' : ' · pas encore commencée'}</small>
        </span>
        <span class="course-row-progress" role="img" aria-label="Progression ${progress} %">
            <span class="course-row-bar"><span style="width:${progress}%"></span></span>${progress} %
        </span>
        <span class="course-row-cta">${cta}</span>
    </a>`;
}


// =====================================================
// Continuer l'apprentissage: the next lessons of the course being followed
// =====================================================

const LEARN_CARD_COUNT = 3;
const DASH_TZ = 'Africa/Tunis';

function lessonCourseUrl(courseId, lessonId = null) {
    const params = new URLSearchParams({ id: courseId });
    if (lessonId) params.set('lesson', lessonId);
    return '/app/course-details?' + params.toString();
}

/** Lesson durations are stored in seconds (same as the course page). */
function formatLessonDuration(seconds) {
    const total = Number(seconds) || 0;
    if (total <= 0) return '';
    const value = Math.max(1, Math.round(total / 60));
    if (value < 60) return value + ' min';
    const hours = Math.floor(value / 60), rest = value % 60;
    return rest ? `${hours} h ${String(rest).padStart(2, '0')}` : `${hours} h`;
}

/** Lessons (no mini-défis) in course order with their chapter, position and chapter totals. */
function courseLessonList(modules) {
    return modules.flatMap((module, chapterIndex) => {
        const lessons = (module.lessons || []).filter(lesson => lesson.type !== 'quiz');
        return lessons.map((lesson, index) => ({
            ...lesson, chapterIndex, chapterTitle: module.title || `Chapitre ${chapterIndex + 1}`,
            numberInChapter: index + 1, chapterTotal: lessons.length,
        }));
    });
}

/** Empty or error state: an icon, what is happening, and what to do (never just a grey box). */
function dashEmpty(icon, html) {
    return `<div class="dash-empty"><span class="dash-empty-icon" aria-hidden="true"><i class="${icon}"></i></span><p>${html}</p></div>`;
}

function renderLearnMessage(html, icon = 'fas fa-book-open') {
    const grid = document.getElementById('learn-grid');
    if (grid) grid.innerHTML = dashEmpty(icon, html).replace('class="dash-empty"', 'class="dash-empty learn-empty"');
}

/** Chapter strip: one segment per chapter, filled with its progress, and the current chapter named. */
function renderChapterStrip(modules, chapterProgress, currentChapter) {
    const strip = document.getElementById('chapter-strip');
    if (!strip) return;
    const counted = chapterProgress.filter(value => value !== null).length;
    if (!counted) { strip.hidden = true; return; }
    const allDone = chapterProgress.every(value => value === null || value === 1);
    const label = allDone ? 'Tous les chapitres terminés'
        : `Chapitre ${currentChapter + 1} / ${modules.length} · ${modules[currentChapter]?.title || ''}`;
    strip.innerHTML = `
        <span class="chapter-strip-label" dir="auto"></span>
        <div class="chapter-strip-bars" role="list" aria-label="Progression par chapitre">
            ${modules.map((module, index) => {
                const value = chapterProgress[index];
                const percent = Math.round((value || 0) * 100);
                const state = value === 1 ? ' is-done' : index === currentChapter ? ' is-current' : '';
                return `<span class="chapter-seg${state}" role="listitem" title="${escapeDashboardHtml(module.title || 'Chapitre ' + (index + 1))} · ${percent} %" style="--fill:${percent}%"></span>`;
            }).join('')}
        </div>`;
    strip.querySelector('.chapter-strip-label').textContent = label;
    strip.hidden = false;
}

function renderLearn(course, modules, completedIds) {
    const grid = document.getElementById('learn-grid');
    if (!grid) return;
    const viewAll = document.getElementById('learn-view-all');
    if (viewAll) viewAll.href = lessonCourseUrl(course.course_id);

    const lessons = courseLessonList(modules);
    if (!lessons.length) {
        document.getElementById('chapter-strip').hidden = true;
        renderLearnMessage('Les leçons de cette formation apparaîtront ici dès qu’elles seront publiées.');
        return;
    }
    const done = new Set(completedIds || []);
    const chapterProgress = modules.map((_, index) => {
        const inChapter = lessons.filter(lesson => lesson.chapterIndex === index);
        return inChapter.length ? inChapter.filter(lesson => done.has(lesson.id)).length / inChapter.length : null;
    });
    const upNext = lessons.filter(lesson => !done.has(lesson.id)).slice(0, LEARN_CARD_COUNT);
    const currentChapter = upNext.length ? upNext[0].chapterIndex : modules.length - 1;
    renderChapterStrip(modules, chapterProgress, currentChapter);

    // The greeting's Continuer opens the exact next lesson.
    const cta = document.querySelector('.greeting-cta');
    if (cta && upNext[0]) cta.href = lessonCourseUrl(course.course_id, upNext[0].id);

    if (!upNext.length) {
        renderLearnMessage(`Bravo, toutes les leçons sont terminées. <a href="${lessonCourseUrl(course.course_id)}">Revoir le cours</a>`, 'fas fa-trophy');
        return;
    }
    grid.innerHTML = upNext.map((lesson, index) => {
        const chapterPercent = Math.round((chapterProgress[lesson.chapterIndex] || 0) * 100);
        const duration = formatLessonDuration(lesson.duration);
        const isPdf = lesson.type === 'pdf';
        return `
        <a class="learn-item" href="${lessonCourseUrl(course.course_id, lesson.id)}">
            <div class="learn-thumb tone-${lesson.chapterIndex % 4}" data-thumb-lesson="${escapeDashboardHtml(lesson.id)}" data-chapter="${String(lesson.chapterIndex + 1).padStart(2, '0')}">
                <span class="learn-badge${index === 0 ? ' is-next' : ''}">${index === 0 ? 'Prochaine leçon' : 'Ensuite'}</span>
                <span class="learn-thumb-icon" aria-hidden="true"><i class="fas ${isPdf ? 'fa-file-lines' : 'fa-play'}"></i></span>
                ${duration ? `<span class="learn-duration"><i class="far fa-clock" aria-hidden="true"></i> ${duration}</span>` : ''}
            </div>
            <div class="learn-body">
                <span class="learn-chapter" dir="auto">Chapitre ${lesson.chapterIndex + 1} · ${escapeDashboardHtml(lesson.chapterTitle)}</span>
                <h4 dir="auto">${escapeDashboardHtml(lesson.title)}</h4>
                <div class="learn-progress" aria-hidden="true"><span style="width:${chapterPercent}%"></span></div>
                <div class="learn-meta"><span>Leçon ${lesson.numberInChapter} / ${lesson.chapterTotal}</span><span>Chapitre ${chapterPercent} %</span></div>
            </div>
        </a>`;
    }).join('');
    applyLessonThumbnails(grid, course, upNext.map(lesson => lesson.id));
}

/** Shows an image on a card only once it has really loaded (a broken image never leaves a grey box). */
function setCardImage(thumb, url) {
    return new Promise(resolve => {
        if (!url || !thumb.isConnected) return resolve(false);
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => {
            if (thumb.isConnected) {
                thumb.style.setProperty('--thumb', `url("${url.replace(/["\\\n]/g, encodeURIComponent)}")`);
                thumb.classList.add('has-image');
            }
            resolve(true);
        };
        image.onerror = () => resolve(false);
        image.src = url;
    });
}

/** Lesson cards: the frame saved from each lesson video, else the course image, else the illustrated placeholder. */
function applyLessonThumbnails(grid, course, lessonIds) {
    const courseImage = typeof resolveCourseImage === 'function' ? resolveCourseImage(course.thumbnail_url) : null;
    const fallBack = thumbs => thumbs.forEach(thumb => setCardImage(thumb, courseImage));
    const thumbs = () => [...grid.querySelectorAll('[data-thumb-lesson]')];
    fetchDashboardData('/api/content/lesson-thumbnails?' + new URLSearchParams({ ids: lessonIds.join(',') }), data => {
        const urls = data?.thumbnails || {};
        thumbs().forEach(async thumb => {
            if (!await setCardImage(thumb, urls[thumb.dataset.thumbLesson])) setCardImage(thumb, courseImage);
        });
    }, () => fallBack(thumbs()));
}

let dashboardPathRequest = 0;
function loadCoursePath() {
    const request = ++dashboardPathRequest;
    fetchDashboardData('/api/courses/user/my-courses', (payload) => {
        if (request !== dashboardPathRequest) return;
        const courses = (Array.isArray(payload) ? payload : [])
            .filter(course => course && course.is_published !== false && course.course_id);
        const continueSection = document.getElementById('continue-content-container');
        const dashboardContainer = document.querySelector('.dashboard-container');
        const activeCourse = pickActiveCourse(courses);

        if (!activeCourse?.course_id) {
            renderGreetingStart();
            if (continueSection) renderLockedContinueState(continueSection);
            document.getElementById('learn-section')?.setAttribute('hidden', '');
            return;
        }
        if (dashboardContainer) dashboardContainer.classList.remove('locked-mode');
        document.getElementById('learn-section')?.removeAttribute('hidden');
        renderGreetingResume(activeCourse);

        // The greeting shows the course being followed; this card lists only the student's other courses.
        const otherCourses = courses.filter(course => String(course.course_id) !== String(activeCourse.course_id));
        const continueCard = document.getElementById('continue-section');
        const continueHeading = document.getElementById('continue-heading');
        if (continueHeading) continueHeading.textContent = 'Autres formations';
        if (continueCard) continueCard.hidden = otherCourses.length === 0;
        if (continueSection) {
            continueSection.innerHTML = otherCourses.length
                ? `<div class="dash-list">${otherCourses.map(course => renderContinueCourseCard(course)).join('')}</div>` : '';
        }

        const courseId = encodeURIComponent(activeCourse.course_id);
        fetchDashboardData(`/api/courses/${courseId}`, (courseDetails) => {
            if (request !== dashboardPathRequest) return;
            const modules = courseDetails?.modules || [];
            fetchDashboardData(`/api/tracking/course-progress/${courseId}`, progress => {
                if (request === dashboardPathRequest) renderLearn(activeCourse, modules, Array.isArray(progress.completedIds) ? progress.completedIds : []);
            }, () => {
                if (request === dashboardPathRequest) renderLearn(activeCourse, modules, []);
            });
        }, () => {
            if (request !== dashboardPathRequest) return;
            renderLearnMessage('Erreur de chargement. <button type="button" class="dash-retry" onclick="loadCoursePath()">Réessayer</button>');
        });
    }, (err) => {
        if (request !== dashboardPathRequest) return;
        renderLearnMessage('Erreur de chargement. <button type="button" class="dash-retry" onclick="loadCoursePath()">Réessayer</button>');
        console.warn('Dashboard courses:', err);
    });
}

// =====================================================
// Calendrier + À venir + Replays (same session data, shown three ways)
// =====================================================

const dashboardSessions = { upcoming: null, replays: null, month: null };

/** YYYY-MM-DD of a date in Tunisia time (the school's calendar). */
function tunisDayKey(date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: DASH_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function renderMiniCalendar() {
    const grid = document.getElementById('mini-cal');
    const label = document.getElementById('mini-cal-month');
    if (!grid) return;
    const todayKey = tunisDayKey(new Date());
    if (!dashboardSessions.month) {
        const [year, month] = todayKey.split('-').map(Number);
        dashboardSessions.month = { year, month: month - 1 };
    }
    const { year, month } = dashboardSessions.month;
    const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(year, month, 1));
    if (label) label.textContent = monthName.charAt(0).toUpperCase() + monthName.slice(1);

    // Sessions by day: live (upcoming) and replays (past, recorded).
    const days = new Map();
    const add = (session, kind) => {
        const time = Date.parse(session?.scheduled_at);
        if (!Number.isFinite(time)) return;
        const key = tunisDayKey(new Date(time));
        if (!days.has(key)) days.set(key, { live: false, replay: false, titles: [] });
        const entry = days.get(key);
        entry[kind] = true;
        entry.titles.push((kind === 'live' ? (session.access === 'locked' ? 'Premium : ' : session.reserve_url ? 'Gratuite : ' : 'Séance : ') : 'Replay : ') + (session.title || 'Séance'));
    };
    (dashboardSessions.upcoming || []).forEach(session => add(session, 'live'));
    (dashboardSessions.replays || []).forEach(session => add(session, 'replay'));

    const first = new Date(Date.UTC(year, month, 1));
    const offset = (first.getUTCDay() + 6) % 7; // Monday first
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const cells = Math.ceil((offset + daysInMonth) / 7) * 7;
    const head = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(day => `<span class="mini-cal-head" role="columnheader">${day}</span>`).join('');
    let body = '';
    for (let index = 0; index < cells; index++) {
        const date = new Date(Date.UTC(year, month, index - offset + 1));
        const key = date.toISOString().slice(0, 10);
        const inMonth = date.getUTCMonth() === month;
        const entry = days.get(key);
        const classes = ['mini-cal-day', inMonth ? '' : 'is-outside', key === todayKey ? 'is-today' : '', entry ? 'has-event' : ''].filter(Boolean).join(' ');
        const dots = entry ? `<span class="mini-cal-dots">${entry.live ? '<i class="dot dot-live"></i>' : ''}${entry.replay ? '<i class="dot dot-replay"></i>' : ''}</span>` : '';
        const dayLabel = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date);
        body += entry
            ? `<a class="${classes}" role="gridcell" href="/app/calendar?date=${key}" title="${escapeDashboardHtml(entry.titles.join(' · '))}" aria-label="${escapeDashboardHtml(dayLabel + ' : ' + entry.titles.join(', '))}">${date.getUTCDate()}${dots}</a>`
            : `<span class="${classes}" role="gridcell"${key === todayKey ? ' aria-current="date"' : ''}>${date.getUTCDate()}</span>`;
    }
    grid.innerHTML = head + body;
}

document.addEventListener('click', event => {
    const arrow = event.target.closest('[data-cal-step]');
    if (!arrow || !dashboardSessions.month) return;
    const step = Number(arrow.dataset.calStep) || 0;
    const date = new Date(dashboardSessions.month.year, dashboardSessions.month.month + step, 1);
    dashboardSessions.month = { year: date.getFullYear(), month: date.getMonth() };
    renderMiniCalendar();
});

function renderUpcomingList(events) {
    const eventsList = document.getElementById('events-list');
    if (!eventsList) return;
    if (!events.length) {
        eventsList.innerHTML = dashEmpty('far fa-calendar', '<strong>Aucune séance prévue pour ta classe.</strong> Les nouvelles séances live s’afficheront ici dès qu’elles sont programmées. En attendant, <a href="/app/courses">continue tes cours</a>.');
        return;
    }
    const now = Date.now();
    const todayKey = tunisDayKey(new Date());
    const tomorrowKey = tunisDayKey(new Date(now + 86400000));
    // Joinable sessions keep their place first; sessions to discover fill the remaining rows.
    const joinable = events.filter(event => !isDiscoveredSession(event));
    const shown = [...joinable.slice(0, 4), ...events.filter(isDiscoveredSession)].slice(0, 4)
        .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
    eventsList.innerHTML = shown.map(event => {
        const start = new Date(event.scheduled_at);
        const end = Date.parse(event.ends_at) || start.getTime() + (Number(event.duration_minutes) || 60) * 60000;
        const discovered = isDiscoveredSession(event);
        const live = !discovered && (event.status === 'live' || (start.getTime() <= now && now < end));
        const key = tunisDayKey(start);
        const day = key === todayKey ? 'Aujourd’hui' : key === tomorrowKey ? 'Demain'
            : start.toLocaleDateString('fr-FR', { timeZone: DASH_TZ, weekday: 'short', day: 'numeric', month: 'short' });
        const time = start.toLocaleTimeString('fr-FR', { timeZone: DASH_TZ, hour: '2-digit', minute: '2-digit' });
        // A session to discover opens its card in the calendar (offer or booking link there, never a join link).
        const href = '/app/calendar?' + new URLSearchParams(discovered ? { date: key, session: event.id } : { date: key });
        const badge = event.access === 'locked'
            ? '<span class="up-badge up-badge--locked"><i class="fas fa-lock" aria-hidden="true"></i> Premium</span>'
            : event.reserve_url ? '<span class="up-badge up-badge--free">Gratuite</span>'
            : event.access === 'free' && !live ? '<span class="up-badge up-badge--free">Gratuite · réservée</span>'
            : live ? '<span class="up-live">En direct</span>' : '<span class="up-go" aria-hidden="true"><i class="fas fa-chevron-right"></i></span>';
        return `
            <a class="up-item dashboard-event-link${live ? ' is-live' : ''}${event.access === 'locked' ? ' is-locked' : ''}" href="${href}">
                <span class="up-time"><small>${escapeDashboardHtml(day)}</small><strong>${time}</strong></span>
                <span class="up-info">
                    <strong dir="auto">${escapeDashboardHtml(event.title || 'Séance')}</strong>
                    <small dir="auto">${escapeDashboardHtml(event.course?.title || event.course_title || 'Séance live')}</small>
                </span>
                ${badge}
            </a>`;
    }).join('');
}

// Sessions the student can see but not join yet (GET /api/live/discover): premium « locked » or free to book.
function isDiscoveredSession(event) {
    return event?.access === 'locked' || Boolean(event?.reserve_url);
}
async function fetchDiscoveredSessions() {
    try {
        const response = await fetch('/api/live/discover', { credentials: 'include', cache: 'no-store' });
        if (!response.ok) return [];
        const data = await response.json();
        return Array.isArray(data.sessions) ? data.sessions : [];
    } catch { return []; }
}

// ── Free-session event card (below the greeting) ──
// Same data as « À venir »: booked sessions from /api/live/upcoming, bookable ones from /api/live/discover
// (both already filtered by the server's audience rules). Booking goes through the popup's
// window.syntaFreeSessions.book; joining through /api/live/:id/join. No session → no card, layout unchanged.
let freeEventTimer = null;
function freeEventState(event, now) {
    if (event?.access !== 'free' || ['completed', 'cancelled'].includes(event.status)) return null;
    const start = Date.parse(event.scheduled_at);
    const end = Date.parse(event.ends_at) || start + (Number(event.duration_minutes) || 60) * 60000;
    if (!Number.isFinite(start) || now >= end) return null;
    if (event.reserve_url) return typeof event.reserve_slug === 'string' && now < start ? 'available' : null;
    if (!event.has_join_link) return null;
    return now >= (Date.parse(event.join_opens_at) || start) ? 'joinable' : 'reserved';
}
function freeEventWhen(event) {
    const start = new Date(event.scheduled_at);
    const day = start.toLocaleDateString('fr-FR', { timeZone: DASH_TZ, weekday: 'long', day: 'numeric', month: 'long' });
    const time = start.toLocaleTimeString('fr-FR', { timeZone: DASH_TZ, hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
    return day.charAt(0).toUpperCase() + day.slice(1) + ' à ' + time;
}
function renderFreeEventCard(events) {
    const card = document.getElementById('free-event-section');
    if (!card) return;
    clearTimeout(freeEventTimer);
    const now = Date.now();
    // Live first, then the booking that brought the student here, then other reservations.
    const pick = (events || []).map(event => ({ event, state: freeEventState(event, now) })).filter(item => item.state)
        .sort((a, b) => (b.state === 'joinable') - (a.state === 'joinable') ||
            (String(b.event.id) === dashboardBookingId) - (String(a.event.id) === dashboardBookingId) ||
            (b.state === 'reserved') - (a.state === 'reserved') ||
            Date.parse(a.event.scheduled_at) - Date.parse(b.event.scheduled_at))[0];
    card.closest('.dashboard-container')?.classList.toggle('has-free-event', Boolean(pick));
    if (!pick) { card.hidden = true; card.replaceChildren(); return; }
    const { event, state } = pick;
    const status = { available: 'Réservation ouverte', reserved: 'Ta place est réservée !', joinable: 'La séance est ouverte' }[state];
    const action = state === 'joinable'
        ? `<a class="free-event-cta" href="/api/live/${encodeURIComponent(event.id)}/join" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 8l6-3v14l-6-3M3 6h12v12H3V6Z"/></svg>Rejoindre la séance</a>`
        : `<button type="button" class="free-event-cta">${state === 'available' ? 'Réserver ma place gratuite' : 'Voir les détails'}</button>`;
    card.className = 'dash-card free-event-card is-' + state;
    card.innerHTML = `
        <span class="free-event-ticket" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2.5a2.5 2.5 0 0 0 0 5V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2.5a2.5 2.5 0 0 0 0-5V7Z"/><path d="M15 5v2m0 4v2m0 4v2"/></svg></span>
        <div class="free-event-info">
            <p class="free-event-kicker">Événement spécial · 100 % gratuit</p>
            <h2 class="free-event-title" id="free-event-title" dir="auto">${escapeDashboardHtml(String(event.title || 'Séance gratuite').replace(/^\s*Séance gratuite\s*·\s*(?=\S)/i, ''))}</h2>
            <p class="free-event-meta"><span class="free-event-when"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2"/></svg>${escapeDashboardHtml(freeEventWhen(event))}</span>
            <span class="free-event-status" role="status">${status}</span></p>
        </div>
        <div class="free-event-action">${action}</div>`;
    card.hidden = false;
    // After a booking from this card, keyboard focus follows the new button instead of falling back to the page.
    if (card.dataset.refocus) { delete card.dataset.refocus; card.querySelector('.free-event-cta')?.focus(); }
    const cta = card.querySelector('button.free-event-cta');
    if (cta && state === 'reserved') cta.onclick = () => window.showEventDetails?.(event, new Date(event.scheduled_at));
    if (cta && state === 'available') cta.onclick = async () => {
        const note = card.querySelector('.free-event-status');
        if (!window.syntaFreeSessions?.book) { window.showEventDetails?.(event, new Date(event.scheduled_at)); return; }
        cta.disabled = true; cta.textContent = 'Réservation…'; card.dataset.refocus = '1';
        try {
            await window.syntaFreeSessions.book(event.reserve_slug); // fires synta:free-session-reserved → reload below
        } catch (error) {
            delete card.dataset.refocus; note.textContent = error.message; note.classList.add('is-error');
            cta.disabled = false; cta.textContent = 'Réserver ma place gratuite'; cta.focus();
        }
    };
    // Re-render at the next boundary (join window opens, start, end) so the card changes state without a reload.
    const end = Date.parse(event.ends_at) || Date.parse(event.scheduled_at) + (Number(event.duration_minutes) || 60) * 60000;
    const next = [Date.parse(event.join_opens_at), Date.parse(event.scheduled_at), end].filter(t => t > now).sort((a, b) => a - b)[0];
    if (next) freeEventTimer = setTimeout(() => renderFreeEventCard(events), Math.min(next - now + 500, 2147483000));
}
// A reservation made here, in the popup or in another component: reload sessions so the card, « À venir » and the calendar agree.
document.addEventListener('synta:free-session-reserved', async () => {
    try { await window.syntaLiveReminders?.refresh(); } catch { /* loadEvents falls back to its own request */ }
    if (document.getElementById('free-event-section')) loadEvents();
});

function showFreeReplay(replay,trigger) {
    const dialog=document.getElementById('free-viewer');
    const body=dialog.querySelector('.free-viewer-body');
    dialog.querySelector('h2').textContent=replay.title;
    dialog.querySelector('button').onclick=()=>dialog.close();
    const controller=new AbortController();
    dialog.onclose=()=>{
        controller.abort();
        body.querySelector('video')?.pause();
        body.replaceChildren();
        trigger.focus();
    };
    body.innerHTML='<p>Chargement du replay…</p>';
    dialog.showModal();
    fetch('/api/live/session/'+encodeURIComponent(replay.id),{credentials:'include',cache:'no-store',signal:controller.signal})
        .then(async response=>{
            if(!response.ok) throw new Error();
            const data=await response.json();
            if(controller.signal.aborted)return;
            if(!data.replay_url)throw new Error();
            const stage=document.createElement('div');
            body.replaceChildren(stage);
            const opened=()=>{replay.opened=true;trigger.querySelector('em')?.remove();};
            const play=(url,index)=>{
                stage.querySelector('video')?.pause();
                const player=window.createSessionReplayPlayer(url,data.title,data.id);
                stage.replaceChildren(player);
                if(player instanceof HTMLVideoElement){
                    player.addEventListener('playing',opened,{once:true});
                    window.enhanceLearningPlayer?.(player,{autoplay:true,storageKey:data.id+':'+index});
                } else opened();
            };
            play(data.replay_url,0);
            if(replay.replay_slug)body.append(window.replayShareButton(replay.replay_slug,data.title));
            (data.replay_parts||[]).forEach((part,index)=>{
                const button=document.createElement('button');
                button.type='button';button.textContent=part.label;
                button.onclick=()=>play(part.url,index);
                body.append(button);
            });
            for(const resource of data.resources||[]){
                if(!resource.url)continue;
                const link=document.createElement('a');
                link.href=resource.url;
                if(!['https:','http:'].includes(link.protocol))continue;
                link.target='_blank';link.rel='noopener noreferrer';
                link.textContent='↓ '+(resource.file_name||resource.title);
                body.append(link);
            }
        }).catch(()=>{if(!controller.signal.aborted)body.innerHTML='<p>Ce replay est indisponible. Actualise la page et réessaie.</p>';});
}

function renderFreeReplays(items) {
    const section=document.getElementById('free-replays');
    if(!section)return;
    section.hidden=!items.length;
    const toggle=section.querySelector('button'),list=section.querySelector('#free-replay-list');
    toggle.hidden=items.length<=2;
    function render(expanded){
        toggle.setAttribute('aria-expanded',String(expanded));
        toggle.textContent=expanded?'Voir moins':'Voir tout ('+items.length+')';
        list.replaceChildren();
        for(const replay of expanded?items:items.slice(0,2)){
            const button=document.createElement(replay.free_course_id?'a':'button');
            button.className='free-watch';
            if(replay.free_course_id){
                button.href='/app/course-details?'+new URLSearchParams({id:replay.free_course_id,replay:replay.id});
            } else {
                button.type='button';
                button.onclick=()=>showFreeReplay(replay,button);
            }
            const date=new Date(replay.scheduled_at).toLocaleDateString('fr-FR',{timeZone:DASH_TZ,day:'numeric',month:'short',year:'numeric'});
            button.innerHTML=`<i class="fas fa-play" aria-hidden="true"></i><span>${replay.opened?'':'<em>Nouveau</em>'}<strong dir="auto"></strong><small><i class="far fa-calendar" aria-hidden="true"></i> ${date} &nbsp; <i class="far fa-clock" aria-hidden="true"></i> ${Number(replay.duration_minutes)} min</small></span><b>Regarder <i class="fas fa-chevron-right" aria-hidden="true"></i></b>`;
            button.querySelector('strong').textContent=replay.title;
            list.append(button);
        }
    }
    toggle.onclick=()=>render(toggle.getAttribute('aria-expanded')!=='true');
    render(false);
}

function loadReplays() {
    const list = document.getElementById('replay-list');
    if (!list) return;
    const watch=new URLSearchParams(location.search).get('watch');
    fetchDashboardData('/api/live/replays'+(watch?'?watch='+encodeURIComponent(watch):''), replays => {
        dashboardSessions.replays = Array.isArray(replays) ? replays : [];
        renderMiniCalendar();
        const free=dashboardSessions.replays.filter(r=>r.free_replay);
        const regular=dashboardSessions.replays.filter(r=>!r.free_replay);
        renderFreeReplays(free);
        if(watch && new URLSearchParams(location.search).get('watch')===watch){
            const index=free.findIndex(item=>item.requested_replay);
            const section=document.getElementById('free-replays');
            const url=new URL(location.href);
            url.searchParams.delete('watch');
            history.replaceState(history.state,'',url);
            if(index<0){
                section.hidden=false;
                const notice=document.createElement('p');
                notice.setAttribute('role','alert');
                notice.textContent='Ce replay est indisponible ou réservé à une autre classe.';
                section.prepend(notice);
                section.scrollIntoView({block:'center'});
            }else{
                if(index>=2)section.querySelector('button').click();
                const card=section.querySelectorAll('.free-watch')[index];
                if(card.href)return location.replace(card.href);
                card.click();
            }
        }
        document.getElementById('replay-section').hidden=free.length>0&&!regular.length;
        if (!regular.length) {
            list.innerHTML = dashEmpty('fas fa-video', '<strong>Pas encore de replay.</strong> Les enregistrements publiés par ton enseignant apparaîtront ici.');
            return;
        }
        list.innerHTML = regular.slice(0, 3).map(replay => {
            const href = replay.course_id ? '/app/course-details?' + new URLSearchParams({ id: replay.course_id, replay: replay.id })
                : '/app/calendar?' + new URLSearchParams({ replay: replay.id });
            const date = new Date(replay.scheduled_at).toLocaleDateString('fr-FR', { timeZone: DASH_TZ, day: 'numeric', month: 'short' });
            return `
            <a class="up-item replay-item dashboard-course-link" href="${href}" aria-label="Regarder le replay : ${escapeDashboardHtml(replay.title || 'Replay')}">
                <span class="replay-play" aria-hidden="true"><i class="fas fa-play"></i></span>
                <span class="up-info">
                    <strong dir="auto">${escapeDashboardHtml(replay.title || 'Replay')}</strong>
                    <small dir="auto">${escapeDashboardHtml(replay.course?.title || 'Formation')}</small>
                </span>
                <time class="replay-date" datetime="${escapeDashboardHtml(replay.scheduled_at || '')}">${escapeDashboardHtml(date)}</time>
            </a>`;
        }).join('');
    }, () => {
        dashboardSessions.replays = [];
        renderFreeReplays([]);
        document.getElementById('replay-section').hidden=false;
        renderMiniCalendar();
        list.innerHTML = dashEmpty('fas fa-wifi', 'Impossible de charger les replays. Vérifie ta connexion puis recharge la page.');
    });
}

// The live-session reminder already loads /api/live/upcoming on every page: reuse its data
// and fall back to a direct request only when it is unavailable.
async function fetchUpcomingSessions(callback, errorCallback) {
    if (window.syntaLiveReminders?.upcoming) {
        try {
            return callback(await window.syntaLiveReminders.upcoming());
        } catch { /* fall through to a direct request */ }
    }
    return fetchDashboardData('/api/live/upcoming', callback, errorCallback);
}

function loadEvents() {
    renderMiniCalendar();
    const discovery = fetchDiscoveredSessions();
    fetchUpcomingSessions(async (events) => {
        const joinable = Array.isArray(events) ? events : [];
        const seen = new Set(joinable.map(event => event.id));
        const discovered = (await discovery).filter(event => !seen.has(event.id));
        const sorted = [...joinable, ...discovered]
            .filter(event => Number.isFinite(Date.parse(event.scheduled_at)))
            .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
        dashboardSessions.upcoming = sorted;
        renderMiniCalendar();
        renderUpcomingList(sorted);
        renderFreeEventCard(sorted);
    }, () => {
        const eventsList = document.getElementById('events-list');
        if (eventsList) eventsList.innerHTML = dashEmpty('fas fa-wifi', 'Connexion impossible. <button type="button" class="dash-retry" onclick="loadEvents()">Réessayer</button>');
    });
}

function navigateTo(page) {
    window.location.href = `/app/${page}`;
}

function navigateToCalendar(eventDate) {
    window.location.href = `/app/calendar?date=${eventDate}`;
}

function showContact() {
    window.location.href = '/#contact';
}

// Utility function for showing messages
function showMessage(message, type = 'info') {
    // Create a simple message display
    const messageDiv = document.createElement('div');
    messageDiv.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 1rem 2rem;
        border-radius: 10px;
        color: white;
        font-family: 'Tajawal', sans-serif;
        font-weight: 500;
        z-index: 1000;
        animation: slideIn 0.3s ease;
    `;

    if (type === 'error') {
        messageDiv.style.background = '#dc3545';
    } else if (type === 'success') {
        messageDiv.style.background = '#28a745';
    } else {
        messageDiv.style.background = '#ff7b1a';
    }

    messageDiv.textContent = message;
    document.body.appendChild(messageDiv);

    setTimeout(() => {
        messageDiv.remove();
    }, 3000);
}

// Add CSS animation
const style = document.createElement('style');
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
    
    @keyframes pulseLive {
        0%, 100% {
            opacity: 1;
            transform: scale(1);
        }
        50% {
            opacity: 0.6;
            transform: scale(1.1);
        }
    }
    
    .live-indicator {
        display: inline-block;
        width: 8px;
        height: 8px;
        background: #ff0000;
        border-radius: 50%;
        animation: pulseLive 1.5s ease-in-out infinite;
        box-shadow: 0 0 8px rgba(255, 0, 0, 0.6);
        flex-shrink: 0;
    }
    
    .live-indicator::before {
        content: '';
        position: absolute;
        top: -3px;
        left: -3px;
        right: -3px;
        bottom: -3px;
        border: 2px solid rgba(255, 0, 0, 0.3);
        border-radius: 50%;
        animation: pulseLive 1.5s ease-in-out infinite;
    }
`;
document.head.appendChild(style); 
