// Lesson tools shared by Gestion des cours (pages/courses.html) and Synta Studio (pages/studio.js):
// lesson files (learning_resources), lesson videos with their dashboard thumbnail, and the 3-question quiz builder.
// Styles: /admin/css/lesson-tools.css. Uses only existing admin endpoints. Text is set with textContent / escaped.
window.LessonTools = (() => {
    const FILE_ACCEPT = '.pdf,.doc,.docx,.odt,.rtf,.ppt,.pptx,.odp,.xls,.xlsx,.ods,.csv,.md,.txt,.py,.html,.htm,.css,.js,.mjs,.json,.c,.cpp,.h,.hpp,.java,.pas,.alg,.algo,.zip,.png,.jpg,.jpeg,.webp,.gif,.svg';
    const VIDEO_ACCEPT = '.mp4,.webm,video/mp4,video/webm';

    async function api(url, method = 'GET', body) {
        const response = await fetch(url, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : undefined, ...(body ? { body: JSON.stringify(body) } : {}) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.success === false) throw new Error(data.error || 'Action impossible');
        return data;
    }

    /** Opens the file picker; resolves with the chosen files (empty when cancelled). */
    function pickFiles({ multiple = false, accept = FILE_ACCEPT, label } = {}) {
        return new Promise(resolve => {
            const input = document.createElement('input');
            input.type = 'file';
            input.multiple = multiple;
            input.accept = accept;
            if (label) input.setAttribute('aria-label', label);
            input.addEventListener('change', () => resolve([...(input.files || [])]), { once: true });
            input.addEventListener('cancel', () => resolve([]), { once: true });
            input.click();
        });
    }

    /**
     * PUT to a signed R2 URL with progress (fetch cannot report upload progress).
     * onProgress(0..1); signal (AbortSignal) cancels. Rejects with { network: true } when the request is blocked (CORS / offline).
     */
    function putWithProgress(url, body, contentType, { onProgress = () => {}, signal } = {}) {
        return new Promise((resolve, reject) => {
            const request = new XMLHttpRequest();
            request.open('PUT', url);
            request.setRequestHeader('Content-Type', contentType);
            request.upload.addEventListener('progress', event => { if (event.lengthComputable) onProgress(event.loaded / event.total); });
            request.addEventListener('load', () => request.status >= 200 && request.status < 300
                ? (onProgress(1), resolve()) : reject(Object.assign(new Error('HTTP ' + request.status), { status: request.status })));
            request.addEventListener('error', () => reject(Object.assign(new Error('network'), { network: true })));
            request.addEventListener('abort', () => reject(Object.assign(new Error('Transfert annulé.'), { aborted: true })));
            if (signal) {
                if (signal.aborted) return request.abort();
                signal.addEventListener('abort', () => request.abort(), { once: true });
            }
            request.send(body);
        });
    }

    // ── Lesson / session files ──
    /**
     * owner: { lessonId } or { liveSessionId }. Max 25 MB, uploaded straight to R2 with a signed URL.
     * options: { onProgress(0..1), signal } as for putWithProgress.
     */
    async function uploadPracticeFile(owner, file, options = {}) {
        if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} dépasse la limite de 25 Mo.`);
        const contentType = file.type || 'application/octet-stream';
        const signedResponse = await fetch('/api/admin/resources/upload-url', {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...owner, fileName: file.name, contentType, size: file.size })
        });
        const signed = await signedResponse.json();
        if (!signedResponse.ok) throw new Error(signed.error || `Impossible de préparer ${file.name}`);
        try {
            await putWithProgress(signed.uploadUrl, file, contentType, options);
        } catch (error) {
            if (error.aborted) throw error;
            console.error('R2 practice-file upload failed:', error);
            if (error.network) throw new Error(`Transfert de ${file.name} vers R2 bloqué. Vérifiez le CORS du bucket : autorisez PUT depuis l’origine exacte de cette page admin et l’en-tête Content-Type.`);
            throw new Error(`Échec du transfert de ${file.name}. Vérifiez le CORS R2.`);
        }
        const saveResponse = await fetch('/api/admin/resources', {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...owner, title: file.name.replace(/\.[^.]+$/, ''), fileName: file.name, contentType, size: file.size, key: signed.key })
        });
        const saved = await saveResponse.json();
        if (!saveResponse.ok) throw new Error(saved.error || `Impossible d’attacher ${file.name}`);
    }

    /** Uploads files one by one; resolves with { uploaded, failures: Error[] }. */
    async function uploadPracticeFiles(owner, files) {
        let uploaded = 0;
        const failures = [];
        for (const file of files) {
            try { await uploadPracticeFile(owner, file); uploaded++; }
            catch (error) { failures.push(error); }
        }
        return { uploaded, failures };
    }

    // ── Lesson thumbnails (student dashboard cards) ──
    // A random, non-black frame of the lesson video, saved as a small JPEG in R2
    // (lesson-thumbnails/<lessonId>.jpg). Captured in this browser: no server-side video processing.

    /** Resolves when the video fires `eventName`; rejects on error or after 30 s. */
    function videoEvent(video, eventName) {
        return new Promise((resolve, reject) => {
            const done = callback => () => { clearTimeout(timer); video.removeEventListener(eventName, ok); video.removeEventListener('error', fail); callback(); };
            const ok = done(resolve);
            const fail = done(() => reject(new Error('lecture de la vidéo impossible')));
            const timer = setTimeout(done(() => reject(new Error('la vidéo met trop de temps à charger'))), 30000);
            video.addEventListener(eventName, ok);
            video.addEventListener('error', fail);
        });
    }

    async function captureVideoFrame(source, { crossOrigin = false } = {}) {
        const video = document.createElement('video');
        video.muted = true; video.playsInline = true; video.preload = 'auto';
        if (crossOrigin) video.crossOrigin = 'anonymous';
        const metadata = videoEvent(video, 'loadeddata');
        video.src = source;
        try {
            try { await metadata; }
            catch (error) {
                if (crossOrigin) throw new Error('vidéo bloquée : autorisez GET depuis cette page admin dans le CORS du bucket R2');
                throw error;
            }
            // Some WebM recordings report no duration until the end is reached: seek far ahead once to learn it.
            if (!Number.isFinite(video.duration)) {
                const known = videoEvent(video, 'durationchange').catch(() => {});
                video.currentTime = 1e101;
                await known;
                if (!Number.isFinite(video.duration)) await new Promise(resolve => setTimeout(resolve, 300));
            }
            const duration = Number.isFinite(video.duration) && video.duration > 1 ? video.duration : 0;
            const canvas = document.createElement('canvas');
            const width = Math.min(640, video.videoWidth || 640);
            canvas.width = width;
            canvas.height = Math.round(width * (video.videoHeight || 9) / (video.videoWidth || 16));
            const context = canvas.getContext('2d', { willReadFrequently: true });
            let best = -1;
            for (let attempt = 0; attempt < 4; attempt++) {
                if (duration) {
                    const seeked = videoEvent(video, 'seeked');
                    video.currentTime = duration * (0.15 + Math.random() * 0.6); // skip intro and ending
                    await seeked;
                }
                context.drawImage(video, 0, 0, canvas.width, canvas.height);
                let pixels;
                try { pixels = context.getImageData(0, 0, canvas.width, canvas.height).data; }
                catch { throw new Error('image bloquée par le CORS R2 : autorisez GET depuis cette page admin'); }
                let light = 0;
                for (let index = 0; index < pixels.length; index += 64) light += (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
                best = light / (pixels.length / 64);
                if (best > 35 || !duration) break; // not a black transition frame
            }
            return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('image impossible à créer')), 'image/jpeg', 0.82));
        } finally {
            video.removeAttribute('src');
            video.load();
        }
    }

    async function saveLessonThumbnail(lessonId, blob) {
        const data = await api('/api/admin/lessons/' + encodeURIComponent(lessonId) + '/thumbnail-upload-url', 'POST', { size: blob.size })
            .catch(error => { throw new Error(error.message || 'préparation impossible'); });
        let upload;
        try { upload = await fetch(data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': data.contentType }, body: blob }); }
        catch { throw new Error('transfert vers R2 bloqué (CORS du bucket)'); }
        if (!upload.ok) throw new Error('le transfert a échoué');
    }

    /** Frame from the video already stored for the lesson (needs the bucket CORS to allow GET from this page). */
    async function captureStoredLessonFrame(lessonId) {
        const data = await api('/api/admin/lessons/' + encodeURIComponent(lessonId) + '/video-url');
        const crossOrigin = new URL(data.url, location.href).origin !== location.origin;
        return captureVideoFrame(data.url, { crossOrigin });
    }

    /** New thumbnail from the stored lesson video. */
    async function regenerateThumbnail(lessonId) {
        await saveLessonThumbnail(lessonId, await captureStoredLessonFrame(lessonId));
    }

    /**
     * Uploads a lesson video to R2, saves it on the lesson, then its thumbnail from the local file.
     * onStage('upload' | 'thumbnail') lets the caller update its button; options: { onProgress(0..1), signal }.
     * Resolves with { thumbnailError } (null when fine).
     */
    async function uploadLessonVideo(lessonId, file, onStage = () => {}, options = {}) {
        const url = '/api/admin/lessons/' + encodeURIComponent(lessonId);
        onStage('upload');
        const data = await api(url + '/video-upload-url', 'POST', { fileName: file.name, size: file.size })
            .catch(error => { throw new Error(error.message || 'Téléversement indisponible.'); });
        try {
            await putWithProgress(data.uploadUrl, file, data.contentType, options);
        } catch (error) {
            if (error.aborted) throw error;
            throw new Error('Le téléversement a échoué. Réessayez.');
        }
        await api(url + '/video', 'PATCH', { key: data.key });
        onStage('thumbnail');
        const localVideo = URL.createObjectURL(file);
        try {
            await saveLessonThumbnail(lessonId, await captureVideoFrame(localVideo));
            return { thumbnailError: null };
        } catch (error) {
            return { thumbnailError: error };
        } finally { URL.revokeObjectURL(localVideo); }
    }

    const removeLessonVideo = lessonId => api('/api/admin/lessons/' + encodeURIComponent(lessonId) + '/video', 'PATCH', { key: null });

    // ── Quiz builder (« mini-défi »: a quiz lesson with exactly 3 questions) ──
    const TYPE_NAMES = { multiple_choice: 'QCM', true_false: 'Vrai ou faux', code_drag_drop: 'Mot à glisser dans le code', ordering: 'Remettre dans l’ordre', matching: 'Associer les éléments' };
    const DEFAULT_QUESTIONS = [
        { type: 'multiple_choice', text: 'Quelle réponse est correcte ?', options: ['Réponse A', 'Réponse B', 'Réponse C'], answer: 'Réponse A' },
        { type: 'true_false', text: 'Cette affirmation est-elle vraie ?', answer: true },
        { type: 'code_drag_drop', text: 'Complète le code : ___', options: ['mot1', 'mot2', 'mot3'], answer: 'mot1' }
    ];
    const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    let quizDialog = null;
    let quizState = null;

    function quizFieldsHtml(question) {
        const type = question.type;
        if (type === 'true_false') return `<label>Bonne réponse<select data-answer><option value="true" ${question.answer === true ? 'selected' : ''}>Vrai</option><option value="false" ${question.answer === false ? 'selected' : ''}>Faux</option></select></label><span class="lt-hint">L’élève choisira entre Vrai et Faux.</span>`;
        if (type === 'ordering') return `<label class="lt-wide">Éléments dans le bon ordre<textarea data-items rows="3" placeholder="Un élément par ligne">${escape((question.items || question.answer || []).join('\n'))}</textarea></label><span class="lt-hint">L’élève devra remettre ces éléments dans l’ordre.</span>`;
        if (type === 'matching') return `<label class="lt-wide">Paires à associer<textarea data-pairs rows="4" placeholder="Terme | Définition&#10;Variable | Zone mémoire">${escape((question.pairs || []).map(pair => `${pair.left} | ${pair.right}`).join('\n'))}</textarea></label><span class="lt-hint">Une paire par ligne, séparée par |</span>`;
        const isCode = type === 'code_drag_drop';
        return `<label>Choix de réponse (un par ligne)<textarea data-options rows="3">${escape((question.options || []).join('\n'))}</textarea></label><label>Bonne réponse<input data-answer value="${escape(question.answer || '')}" placeholder="Saisis l’un des choix"></label>${isCode ? '<span class="lt-hint lt-wide">Indique la zone à compléter avec ___ dans l’énoncé.</span>' : ''}`;
    }

    function questionCardHtml(question, index) {
        return `<section class="lt-question" data-question-index="${index}">
            <strong>Question ${index + 1}</strong>
            <label>Type de question<select data-question-type>
                ${Object.entries(TYPE_NAMES).map(([value, label]) => `<option value="${value}" ${question.type === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select></label>
            <label>Énoncé<textarea data-question-text rows="2" placeholder="Écris une question courte">${escape(question.text || '')}</textarea></label>
            <div class="lt-question-fields" data-question-fields>${quizFieldsHtml(question)}</div>
        </section>`;
    }

    function collectQuestion(card) {
        const type = card.querySelector('[data-question-type]').value;
        const text = card.querySelector('[data-question-text]').value.trim();
        if (type === 'true_false') return { type, text, answer: card.querySelector('[data-answer]').value === 'true' };
        if (type === 'ordering') {
            const items = card.querySelector('[data-items]').value.split('\n').map(value => value.trim()).filter(Boolean);
            return { type, text, items, answer: [...items] };
        }
        if (type === 'matching') {
            const pairs = card.querySelector('[data-pairs]').value.split('\n').map(line => {
                const [left, ...right] = line.split('|'); return { left: left.trim(), right: right.join('|').trim() };
            }).filter(pair => pair.left && pair.right);
            return { type, text, pairs };
        }
        const options = [...new Set(card.querySelector('[data-options]').value.split('\n').map(value => value.trim()).filter(Boolean))];
        return { type, text, options, answer: card.querySelector('[data-answer]').value.trim() };
    }

    function quizError(questions, title, timeLimitSeconds) {
        if (!Number.isInteger(timeLimitSeconds) || timeLimitSeconds < 15 || timeLimitSeconds > 3600) return 'Indique un temps compris entre 15 et 3 600 secondes.';
        if (!title) return 'Donne un titre à ce mini-défi.';
        if (questions.some(question => !question.text)) return 'Chaque question doit avoir un énoncé.';
        if (questions.some(question => question.type === 'multiple_choice' && (question.options.length < 2 || !question.options.includes(question.answer)))) return 'Pour chaque QCM, ajoute au moins 2 choix et indique la bonne réponse exacte.';
        if (questions.some(question => question.type === 'code_drag_drop' && (question.options.length < 2 || !question.options.includes(question.answer) || !question.text.includes('___')))) return 'Le quiz code doit avoir au moins 2 mots, la bonne réponse et le symbole ___ dans l’énoncé.';
        if (questions.some(question => question.type === 'ordering' && question.items.length < 2)) return 'Ajoute au moins 2 éléments à remettre dans l’ordre.';
        if (questions.some(question => question.type === 'matching' && question.pairs.length < 2)) return 'Ajoute au moins 2 paires à associer.';
        return '';
    }

    function buildQuizDialog() {
        const dialog = document.createElement('dialog');
        dialog.className = 'lt-quiz';
        dialog.setAttribute('aria-labelledby', 'lt-quiz-heading');
        dialog.innerHTML = `
            <form method="dialog" class="lt-quiz-form" novalidate>
                <div class="lt-quiz-head">
                    <div><h2 id="lt-quiz-heading">Créer un mini-défi</h2><p class="lt-hint" data-quiz-context>Prépare trois questions et leurs corrections.</p></div>
                    <button type="button" class="lt-icon" data-quiz-cancel aria-label="Fermer"><i class="fas fa-times" aria-hidden="true"></i></button>
                </div>
                <label class="lt-field">Titre du mini-défi<input data-quiz-title maxlength="200" placeholder="Ex. Mini-défi : les variables"></label>
                <label class="lt-field">Petite consigne (facultatif)<input data-quiz-description placeholder="3 questions pour vérifier ce que tu as retenu"></label>
                <div class="lt-settings">
                    <label>Temps total (secondes)<input type="number" data-quiz-time min="15" max="3600" step="1" required></label>
                    <label class="lt-check"><input type="checkbox" data-quiz-preview> Disponible en aperçu gratuit</label>
                </div>
                <div data-quiz-questions></div>
                <p class="lt-error" data-quiz-error role="alert"></p>
                <div class="lt-quiz-footer">
                    <button type="button" class="lt-button" data-quiz-cancel>Annuler</button>
                    <button type="submit" class="lt-button is-primary" data-quiz-save>Enregistrer le mini-défi</button>
                </div>
            </form>`;
        document.body.append(dialog);
        dialog.querySelectorAll('[data-quiz-cancel]').forEach(button => button.addEventListener('click', () => dialog.close()));
        dialog.addEventListener('change', event => {
            const select = event.target.closest('[data-question-type]');
            if (!select) return;
            const card = select.closest('.lt-question');
            card.querySelector('[data-question-fields]').innerHTML = quizFieldsHtml({ type: select.value, text: card.querySelector('[data-question-text]').value });
        });
        dialog.querySelector('form').addEventListener('submit', async event => {
            event.preventDefault();
            await saveQuiz();
        });
        return dialog;
    }

    /**
     * Opens the quiz builder.
     * options: { moduleId, lesson? (existing quiz lesson with content), context?: string shown under the heading,
     *            onSaved(result: { created: boolean, lesson: { id } }) }
     */
    function openQuizBuilder({ moduleId, lesson = null, context = '', onSaved = () => {} }) {
        quizDialog ||= buildQuizDialog();
        quizState = { moduleId, lesson, onSaved };
        const dialog = quizDialog;
        dialog.querySelector('#lt-quiz-heading').textContent = lesson ? 'Modifier le mini-défi' : 'Créer un mini-défi';
        dialog.querySelector('[data-quiz-context]').textContent = context || 'Prépare trois questions et leurs corrections.';
        dialog.querySelector('[data-quiz-title]').value = lesson?.title || '';
        dialog.querySelector('[data-quiz-description]').value = lesson?.description || '';
        dialog.querySelector('[data-quiz-time]').value = lesson?.content?.timeLimitSeconds ?? 90;
        dialog.querySelector('[data-quiz-preview]').checked = Boolean(lesson?.is_preview);
        dialog.querySelector('[data-quiz-error]').textContent = '';
        const existing = lesson?.content?.questions || [];
        dialog.querySelector('[data-quiz-questions]').innerHTML = [0, 1, 2].map(index => questionCardHtml(existing[index] || DEFAULT_QUESTIONS[index], index)).join('');
        dialog.showModal();
        dialog.querySelector('[data-quiz-title]').focus();
    }

    async function saveQuiz() {
        const dialog = quizDialog;
        const save = dialog.querySelector('[data-quiz-save]');
        if (save.disabled) return;
        const title = dialog.querySelector('[data-quiz-title]').value.trim();
        const description = dialog.querySelector('[data-quiz-description]').value.trim();
        const timeLimitSeconds = dialog.querySelector('[data-quiz-time]').valueAsNumber;
        const questions = [...dialog.querySelectorAll('.lt-question')].map(collectQuestion);
        const error = quizError(questions, title, timeLimitSeconds);
        const errorBox = dialog.querySelector('[data-quiz-error]');
        errorBox.textContent = error;
        if (error) return;
        const { moduleId, lesson, onSaved } = quizState;
        const body = { title, description, type: 'quiz', duration: 0,
            isPreview: dialog.querySelector('[data-quiz-preview]').checked,
            content: { version: 1, questions, timeLimitSeconds } };
        save.disabled = true;
        save.textContent = 'Enregistrement…';
        try {
            const data = lesson
                ? await api('/api/admin/lessons/' + encodeURIComponent(lesson.id), 'PATCH', body)
                : await api('/api/admin/modules/' + encodeURIComponent(moduleId) + '/lessons', 'POST', body);
            dialog.close();
            await onSaved({ created: !lesson, lesson: lesson || data.data });
        } catch (saveError) {
            errorBox.textContent = saveError.message || 'Impossible d’enregistrer ce mini-défi';
        } finally {
            save.disabled = false;
            save.textContent = 'Enregistrer le mini-défi';
        }
    }

    return {
        FILE_ACCEPT, VIDEO_ACCEPT, pickFiles,
        uploadPracticeFile, uploadPracticeFiles,
        captureVideoFrame, saveLessonThumbnail, captureStoredLessonFrame, regenerateThumbnail,
        uploadLessonVideo, removeLessonVideo,
        openQuizBuilder
    };
})();
