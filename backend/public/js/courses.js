// =====================================================
// Courses Page — personalized catalogue
// The server decides which courses are visible and identifies class matches (catalog_section: school).
// The page prioritizes class matches and active enrollments, and filters the remaining catalogue.
// =====================================================

let catalogRequest = 0;
let catalogCourses = [];
let catalogEnrollments = new Map();
const sectionFilters = { school: '', training: '' };

function courseCardText(value) {
    return String(value ?? '').replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[character]));
}

function initCoursesPage() {
    const coursesList = document.getElementById('courses-list');
    if (!coursesList) return; // Prevent running on other pages

    setupFilters();
    loadCourses();
}

window.addEventListener('pageshow', event => {
    if (event.persisted) loadCourses({ keepCards: true });
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCoursesPage);
} else {
    initCoursesPage();
}

/**
 * Load the visible catalogue and the student's enrollments, then render.
 */
async function loadCourses({ keepCards = false } = {}) {
    const coursesList = document.getElementById('courses-list');
    if (!coursesList) return;
    const request = ++catalogRequest;
    const hasCards = keepCards && Boolean(coursesList.querySelector('.course-card-link'));

    try {
        if (!hasCards) coursesList.innerHTML = courseSkeletons();

        const [coursesResp, enrollments] = await Promise.all([
            fetch('/api/courses', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(12000) }),
            fetch('/api/courses/user/my-courses', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(6000) })
                .then(response => response.ok ? response.json() : [])
                .catch(() => []) // Not logged in or error — continue without enrollment data
        ]);
        if (!coursesResp.ok) throw new Error(`HTTP ${coursesResp.status}`);
        const courses = await coursesResp.json();
        if (request !== catalogRequest) return;
        if (!Array.isArray(courses)) throw new Error('Réponse du catalogue invalide');

        catalogCourses = courses;
        catalogEnrollments = new Map((Array.isArray(enrollments) ? enrollments : []).map(e => [e.course_id, e]));
        renderCatalogue();
    } catch (error) {
        if (request !== catalogRequest || hasCards) return;
        console.error('Erreur lors du chargement des cours:', error);
        coursesList.innerHTML = `
            <div class="error-message">
                <i class="fas fa-wifi" aria-hidden="true"></i>
                <strong>Impossible de charger les cours pour le moment.</strong>
                <span>Vérifie ta connexion puis réessaie.</span>
                <button type="button" onclick="loadCourses()">Réessayer</button>
            </div>
        `;
    }
}

function courseSkeletons() {
    const card = '<div class="course-card course-card-skeleton" aria-hidden="true"><div class="course-thumbnail"></div><div class="course-info"><span></span><span></span><span></span></div></div>';
    return `<div class="courses-grid" role="status" aria-label="Chargement des cours…">${card.repeat(4)}</div>`;
}

/** Filter options of a course: its subject (school) or its training categories (training). */
function courseFilterTerms(course, section) {
    if (section === 'school') return course.subject ? [course.subject] : [];
    if (section === 'training') return Array.isArray(course.training_categories) ? course.training_categories : [];
    return [];
}

function courseLabel(course) {
    if (course.audience_type === 'academic' && course.subject) return course.subject.label;
    if (course.audience_type === 'general' && course.training_categories?.length) {
        return course.training_categories.slice(0, 2).map(item => item.label).join(', ');
    }
    return course.audience_type ? '' : formatCategory(course.category);
}

function matchesSearch(course, query) {
    if (!query) return true;
    const haystack = [course.title, course.description, courseLabel(course), course.subject?.label,
        ...(course.training_categories || []).map(item => item.label)].join(' ').toLowerCase();
    return haystack.includes(query);
}

const subjectPriority = new Map([['algorithme', 0], ['algorithmique', 0], ['sti', 1], ['anglais', 2]]);

function compareCourseSubjects(a, b) {
    const subjectName = ({ course }) => String(course.subject?.label ?? '').trim().toLowerCase();
    const first = subjectName(a);
    const second = subjectName(b);
    const rank = name => subjectPriority.get(name) ?? (name ? 3 : 4);
    return rank(first) - rank(second) || first.localeCompare(second, 'fr', { sensitivity: 'base' });
}
/** Sections in display order, already search-filtered; empty sections are dropped. */
function catalogueSections() {
    const list = document.getElementById('courses-list');
    const academic = list?.dataset.academic === '1';
    const levelLabel = list?.dataset.academicLabel || '';
    const query = (document.getElementById('search-courses')?.value || '').trim().toLowerCase();
    const matchesClass = ({ course }) => course.catalog_section === 'school';
    const isEnrolled = ({ course }) => catalogEnrollments.get(course.id)?.is_enrolled === true;
    const indexed = catalogCourses.map((course, index) => ({ course, index }))
        .filter(item => matchesSearch(item.course, query))
        .sort((a, b) => Number(isEnrolled(b)) - Number(isEnrolled(a)));
    // « Mes cours scolaires » holds school courses only: owned non-training courses first, then the class's
    // available subjects. Trainings (owned first, the list is already sorted that way) stay in their own section.
    const isSchoolCourse = item => matchesClass(item) || (isEnrolled(item) && item.course.catalog_section !== 'training');
    const myCourses = academic ? [
        ...indexed.filter(item => isEnrolled(item) && isSchoolCourse(item)),
        ...indexed.filter(item => !isEnrolled(item) && matchesClass(item)).sort(compareCourseSubjects),
    ] : [];
    const discover = academic ? indexed.filter(item => !isSchoolCourse(item)) : indexed;
    const sections = [
        { key: 'school', title: 'Mes cours scolaires', level: levelLabel,
          icon: 'graduation-cap', items: myCourses,
          allLabel: 'Toutes les matières', filterLabel: 'Filtrer par matière' },
        { key: 'training', title: academic ? 'Autres formations' : 'Toutes les formations', icon: 'compass', items: discover,
          allLabel: 'Toutes les formations', filterLabel: 'Filtrer par catégorie de formation' },
    ].filter(section => section.items.length);
    // Ready courses first; « Bientôt disponible » teasers close each section (stable: other ordering kept).
    for (const section of sections) section.items.sort((a, b) => Number(isComingSoon(a.course)) - Number(isComingSoon(b.course)));
    return { sections, query };
}

function renderCatalogue() {
    const coursesList = document.getElementById('courses-list');
    if (!coursesList) return;
    const { sections, query } = catalogueSections();

    if (!sections.length) {
        coursesList.innerHTML = query
            ? '<div class="no-courses"><i class="fas fa-search" aria-hidden="true"></i><strong>Aucun cours ne correspond à ta recherche.</strong><button type="button" class="clear-filters-btn sa-btn sa-btn--secondary sa-btn--sm" onclick="clearCourseFilters()">Effacer la recherche</button></div>'
            : '<div class="no-courses"><i class="fas fa-book-open" aria-hidden="true"></i><strong>Aucun cours disponible pour le moment</strong></div>';
        return;
    }

    coursesList.innerHTML = sections.map(section => {
        // Dynamic filters: only the subjects / categories present in this section, shown when there is a choice.
        const terms = new Map();
        for (const { course } of section.items) for (const term of courseFilterTerms(course, section.key)) terms.set(term.id, term);
        const options = [...terms.values()].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.label).localeCompare(String(b.label), 'fr'));
        if (sectionFilters[section.key] && !terms.has(sectionFilters[section.key])) sectionFilters[section.key] = '';
        const active = sectionFilters[section.key] || '';
        const items = active ? section.items.filter(({ course }) => courseFilterTerms(course, section.key).some(term => term.id === active)) : section.items;
        const chip = (id, label) => `<button class="chip${active === id ? ' active' : ''}" type="button" data-section-filter="${section.key}" data-term="${courseCardText(id)}" aria-pressed="${active === id}">${courseCardText(label)}</button>`;
        const filters = options.length > 1
            ? `<div class="filter-chips courses-section-filters" role="group" aria-label="${section.filterLabel}">${chip('', section.allLabel)}${options.map(term => chip(term.id, term.label)).join('')}</div>`
            : '';
        const headingId = 'courses-section-' + section.key;
        return `
            <section class="courses-group" data-catalog-section="${section.key}" aria-labelledby="${headingId}">
                <div class="courses-group-head">
                    <h2 class="courses-group-title" id="${headingId}"><i class="fas fa-${section.icon}" aria-hidden="true"></i> ${courseCardText(section.title)}${section.level ? `<span class="visually-hidden"> — </span><em class="courses-group-level">${courseCardText(section.level)}</em>` : ''} <span class="courses-group-count">${items.length}</span></h2>
                    ${section.note ? `<p class="courses-group-note">${courseCardText(section.note)}</p>` : ''}
                    ${filters}
                </div>
                <div class="courses-grid">${items.map(({ course, index }) => courseCard(course, index)).join('')}</div>
            </section>`;
    }).join('');

    hydrateCards(coursesList);
}

/**
 * A published course with nothing inside yet (no chapter, replay or planned live) is a teaser: it is shown for
 * marketing (« Bientôt disponible ») but cannot be opened. It opens by itself once the first chapter is added.
 */
// Empty course (BR-06a): no chapter and no published replay → « Les leçons arrivent bientôt ».
function hasNoContent(course) {
    return !(Number(course.chapters_count) > 0) && course.has_published_replays !== true;
}
// With a planned live, or a session the student has access to, the empty course still opens.
function isComingSoon(course) {
    return hasNoContent(course) && !(Number(course.lives_count) > 0) && !(Number(course.upcoming_lives_count) > 0);
}
const SOON_NOTE = '<p class="course-card-soon"><i class="far fa-clock" aria-hidden="true"></i> Les leçons arrivent bientôt</p>';

function emptyCourseNote(course) {
    const lives = Number(course.upcoming_lives_count) || 0;
    return lives ? `<p class="course-card-soon"><i class="fas fa-video" aria-hidden="true"></i> ${lives} séance${lives > 1 ? 's' : ''} live à venir</p>` : SOON_NOTE;
}

function comingSoonCard(course, index) {
    const label = courseLabel(course);
    return `
        <article class="course-card is-soon" aria-label="${courseCardText(course.title)} — bientôt disponible">
            <div class="course-thumbnail">
                ${courseCover(course, label)}
                <img data-thumbnail-index="${index}" alt="" decoding="async" ${index > 3 ? 'loading="lazy"' : ''}>
                <span class="course-status is-soon">Bientôt disponible</span>
            </div>
            <div class="course-info">
                ${label ? `<span class="course-card-category">${courseCardText(label)}</span>` : ''}
                <h3 class="course-card-title">${courseCardText(course.title)}</h3>
                <div class="course-card-description" dir="auto" data-description-index="${index}"></div>
                ${SOON_NOTE}
            </div>
        </article>
    `;
}

function courseCard(course, index) {
    if (isComingSoon(course)) return comingSoonCard(course, index);
    const enrollment = catalogEnrollments.get(course.id);
    const isEnrolled = enrollment ? enrollment.is_enrolled : false;
    const progress = Math.round(Math.max(0, Math.min(100, Number(enrollment?.progress) || 0)));
    const lessonsCount = Number(course.lessons_count) || 0;
    const quizzesCount = Number(course.quizzes_count) || 0;
    const replaysCount = Number(course.replays_count) || 0;
    const livesCount = Number(course.lives_count) || 0;

    const isDone = isEnrolled && progress >= 100;
    // « le cours » is dropped visually on two-column phones (courses.css); the link text stays complete.
    const ctaText = isEnrolled ? (isDone ? 'Revoir<span class="course-cta-extra"> le cours</span>' : progress > 0 ? 'Continuer' : 'Commencer')
        : 'Découvrir<span class="course-cta-extra"> le cours</span>';
    const statusLabel = isEnrolled ? (isDone ? 'Terminé' : 'En cours') : 'Disponible';
    const statusClass = isEnrolled ? (isDone ? 'is-done' : 'is-active') : 'is-open';
    const plural = (count, word) => `${count} ${word}${count > 1 ? 's' : ''}`;
    const label = courseLabel(course);
    const stats = [
        // A course made of replays says « 3 replays », never « 0 leçon ».
        hasNoContent(course) || (!lessonsCount && replaysCount) ? '' : `<li><i class="fas fa-play" aria-hidden="true"></i> ${plural(lessonsCount, 'leçon')}</li>`,
        replaysCount ? `<li><i class="fas fa-play-circle" aria-hidden="true"></i> ${plural(replaysCount, 'replay')}</li>` : '',
        quizzesCount ? `<li><i class="fas fa-bolt" aria-hidden="true"></i> ${quizzesCount} quiz</li>` : '',
        livesCount && !(hasNoContent(course) && Number(course.upcoming_lives_count) > 0) ? `<li><i class="fas fa-video" aria-hidden="true"></i> ${livesCount} <span class="course-stat-word">séance${livesCount > 1 ? 's' : ''} </span>live</li>` : '',
    ].join('');

    return `
        <a class="course-card course-card-link${isEnrolled ? ' is-enrolled' : ''}${isDone ? ' is-done' : ''}" href="/app/course-details?id=${encodeURIComponent(course.id)}">
            <div class="course-thumbnail">
                ${courseCover(course, label)}
                <img data-thumbnail-index="${index}" alt="" decoding="async" ${index > 3 ? 'loading="lazy"' : ''}>
                <span class="course-status ${statusClass}">${statusLabel}</span>
            </div>
            <div class="course-info">
                ${label ? `<span class="course-card-category">${courseCardText(label)}</span>` : ''}
                <h3 class="course-card-title">${courseCardText(course.title)}</h3>
                <div class="course-card-description" dir="auto" data-description-index="${index}"></div>
                ${isEnrolled ? `
                <div class="course-card-progress" role="img" aria-label="Progression : ${progress} %">
                    <div class="course-card-progress-track"><span style="width: ${progress}%"></span></div>
                    <span class="course-card-progress-value">${progress} %</span>
                </div>` : ''}
                ${hasNoContent(course) ? emptyCourseNote(course) : ''}
                <ul class="course-card-stats">${stats}</ul>
                <span class="course-card-action${isEnrolled ? ' is-enrolled' : ''}">${ctaText}</span>
            </div>
        </a>
    `;
}

/**
 * Cover shown until (or instead of) the course picture: a deep brand tone chosen from the subject or
 * training category, a faint notebook grid and the subject name, so a course without artwork still says what it is.
 */
function courseCover(course, label) {
    const key = String(course.subject?.id || course.training_categories?.[0]?.id || label || course.title || '');
    let hash = 0;
    for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    const icon = course.audience_type === 'general' ? 'compass' : course.audience_type === 'academic' ? 'graduation-cap' : 'book-open';
    const name = label.split(',')[0].trim() || String(course.title || '').trim();
    return `<span class="course-thumbnail-fallback tone-${hash % 4}" aria-hidden="true">
                    <i class="fas fa-${icon}"></i><span>${courseCardText(name)}</span>
                </span>`;
}

function hydrateCards(root) {
    for (const description of root.querySelectorAll('[data-description-index]')) {
        description.textContent = CourseMarkdown.preview(catalogCourses[Number(description.dataset.descriptionIndex)].description);
    }
    for (const image of root.querySelectorAll('[data-thumbnail-index]')) {
        const course = catalogCourses[Number(image.dataset.thumbnailIndex)];
        const source = resolveCourseImage(course.thumbnail_url);
        if (!source) { image.remove(); continue; }
        image.addEventListener('load', () => {
            const frame = image.closest('.course-thumbnail');
            if (!frame) return;
            // 16:9 frame: artwork close to 16:9 fills it; any other shape is shown whole
            // (contain) over a soft, blurred copy of itself instead of being cropped.
            const ratio = image.naturalWidth / Math.max(1, image.naturalHeight);
            if (Math.abs(ratio - 16 / 9) > 0.12) {
                frame.style.setProperty('--thumb', 'url("' + image.currentSrc.replace(/["\\\n\r]/g, encodeURIComponent) + '")');
                frame.classList.add('is-contained');
            }
            frame.classList.add('has-image');
        }, { once: true });
        image.addEventListener('error', () => image.remove(), { once: true });
        image.src = source;
    }
}

/**
 * Search (all sections) and per-section subject / category chips. Both work on the loaded catalogue.
 */
function setupFilters() {
    const searchInput = document.getElementById('search-courses');
    if (searchInput) {
        let searchTimeout;
        searchInput.addEventListener('input', () => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(renderCatalogue, 200);
        });
    }
    document.getElementById('courses-list')?.addEventListener('click', event => {
        const chip = event.target.closest('[data-section-filter]');
        if (!chip) return;
        sectionFilters[chip.dataset.sectionFilter] = chip.dataset.term || '';
        renderCatalogue();
        document.querySelector(`[data-section-filter="${chip.dataset.sectionFilter}"][data-term="${CSS.escape(chip.dataset.term || '')}"]`)?.focus();
    });
}

window.clearCourseFilters = function() {
    const searchInput = document.getElementById('search-courses');
    if (searchInput) searchInput.value = '';
    sectionFilters.school = '';
    sectionFilters.training = '';
    renderCatalogue();
};

/**
 * Enroll in a course
 */
async function enrollCourse(courseId, isFree) {
    // Check if logged in
    const userResp = await fetch('/api/user/me', { credentials: 'include' });
    if (!userResp.ok) {
        // A 401 already opened the session-expired dialog; do not navigate away from the student's page.
        if (userResp.status !== 401) showMessage('Impossible de vérifier ton compte. Réessaie dans un instant.', 'error');
        return;
    }
    const { user } = await userResp.json();
    if (!user) {
        showMessage('Vous devez vous connecter d\'abord', 'error');
        setTimeout(() => { window.SyntaSession ? window.SyntaSession.redirectToLogin() : (window.location.href = '/login'); }, 1500);
        return;
    }

    try {
        if (isFree) {
            const resp = await fetch('/api/purchase/course', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ courseId })
            });
            const result = await resp.json();
            if (resp.ok) {
                showMessage('Inscription réussie au cours !', 'success');
                loadCourses();
            } else {
                showMessage(result.error || 'Erreur lors de l\'inscription', 'error');
            }
        } else {
            // Fetch balance and course details before showing confirmation
            const balResp = await fetch('/api/user/me', { credentials: 'include' });
            const { user: userData } = await balResp.json();
            const balance = parseFloat(userData?.balance || 0);

            const courseResp = await fetch(`/api/courses/${courseId}`, { credentials: 'include' });
            if (!courseResp.ok) { showMessage('Erreur lors de la récupération du cours', 'error'); return; }
            const course = await courseResp.json();
            const price = parseFloat(course.price || 0);

            if (balance < price) {
                showMessage('Solde insuffisant. Redirection vers la page de paiement...', 'error');
                setTimeout(() => { window.location.href = '/app/paiement'; }, 1500);
                return;
            }

            showPurchaseConfirmation(courseId, course.title, price, balance);
        }

    } catch (error) {
        console.error('Erreur d\'inscription:', error);
        showMessage('Une erreur s\'est produite lors de l\'inscription : ' + error.message, 'error');
    }
}

/**
 * Show purchase confirmation popup
 */
function showPurchaseConfirmation(courseId, courseTitle, price, currentBalance) {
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
            <h2 style="color: #1e293b; font-size: 1.5rem; margin-bottom: 1rem; font-weight: 700;">Confirmer l'achat</h2>
            
            <p style="color: #64748b; margin-bottom: 1.5rem; line-height: 1.6;">Voulez-vous acheter ce cours?</p>
            
            <div style="background: #f8fafc; border-radius: 12px; padding: 1rem; margin-bottom: 1.5rem;">
                <div style="margin-bottom: 0.5rem; word-wrap: break-word;"><strong>Cours:</strong> ${courseTitle}</div>
                <div style="margin-bottom: 0.5rem;"><strong>Prix:</strong> <img src="/source/dt.png" alt="DT" style="width: 14px; height: 14px; display: inline; margin-right: 4px;"> ${price}</div>
                <div style="margin-bottom: 0.5rem;"><strong>Solde actuel:</strong> <img src="/source/dt.png" alt="DT" style="width: 14px; height: 14px; display: inline; margin-right: 4px;"> ${currentBalance.toFixed(2)}</div>
                <div><strong>Nouveau solde:</strong> <img src="/source/dt.png" alt="DT" style="width: 14px; height: 14px; display: inline; margin-right: 4px;"> ${(currentBalance - price).toFixed(2)}</div>
            </div>
            
            <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
                <button id="confirmBuyBtn" style="
                    flex: 1; min-width: 120px;
                    background: linear-gradient(135deg, #10b981 0%, #059669 100%);
                    color: white; border: none; border-radius: 10px;
                    padding: 0.875rem; font-weight: 600; font-size: 1rem;
                    cursor: pointer; transition: transform 0.2s;
                ">Confirmer</button>
                
                <button id="cancelBuyBtn" style="
                    flex: 1; min-width: 120px;
                    background: #e5e7eb; color: #1e293b; border: none; border-radius: 10px;
                    padding: 0.875rem; font-weight: 600; font-size: 1rem;
                    cursor: pointer; transition: transform 0.2s;
                ">Annuler</button>
            </div>
        </div>
    `;

    document.body.appendChild(popup);

    document.getElementById('confirmBuyBtn').onclick = async () => {
        popup.remove();
        await completePurchase(courseId, price);
    };

    document.getElementById('cancelBuyBtn').onclick = () => { popup.remove(); };

    popup.onclick = (e) => { if (e.target === popup) popup.remove(); };
}

/**
 * Complete the purchase after confirmation
 */
async function completePurchase(courseId, price) {
    try {
        const response = await fetch('/api/purchase/course', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ courseId })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || 'Erreur lors de l\'achat du cours');
        }

        showMessage('Cours acheté avec succès!', 'success');
        setTimeout(() => { location.reload(); }, 1500);

    } catch (error) {
        console.error('Error completing purchase:', error);
        showMessage(error.message || 'Erreur lors de l\'achat du cours', 'error');
    }
}

/**
 * View course details
 */
function viewCourse(courseId) {
    window.location.href = `/app/course-details?id=${courseId}`;
}

/**
 * Format category for display
 */
function formatCategory(category) {
    const categories = {
        'bac-info': 'Bac Informatique',
        'bac-math': 'Bac Mathématiques',
        'web-dev': 'Développement Web',
        'general': 'Général'
    };
    return categories[category] || category || '';
}

/**
 * Format level for display
 */
function formatLevel(level) {
    const levels = {
        'beginner': 'Débutant',
        'intermediate': 'Intermédiaire',
        'advanced': 'Avancé'
    };
    return levels[level] || level || '';
}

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
        messageDiv.style.background = '#28a745';
    } else {
        messageDiv.style.background = '#667eea';
    }
    messageDiv.textContent = message;
    document.body.appendChild(messageDiv);
    setTimeout(() => { messageDiv.remove(); }, 3000);
}

const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    @keyframes fadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
    }
    @keyframes slideUp {
        from { transform: translateY(20px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
    }
    @keyframes fillBar {
        from { width: 0%; }
        to { width: var(--target-width); }
    }
`;
document.head.appendChild(style);
