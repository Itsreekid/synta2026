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
        { type: 'code_drag_drop', text: 'Complète le code pour afficher les nombres de 0 à 4.', code: 'for i in ___(5):\n    print(i)', options: ['range', 'len', 'input'], answer: 'range' }
    ];
    const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    let quizDialog = null;
    let quizState = null;

    function quizFieldsHtml(question) {
        const type = question.type;
        if (type === 'true_false') return `<label>Bonne réponse<select data-answer><option value="true" ${question.answer === true ? 'selected' : ''}>Vrai</option><option value="false" ${question.answer === false ? 'selected' : ''}>Faux</option></select></label><span class="lt-hint">L’élève choisira entre Vrai et Faux.</span>`;
        if (type === 'ordering') return `<label class="lt-wide">Éléments dans le bon ordre<textarea data-items rows="3" placeholder="Un élément par ligne">${escape((question.items || question.answer || []).join('\n'))}</textarea></label><span class="lt-hint">L’élève devra remettre ces éléments dans l’ordre.</span>`;
        if (type === 'matching') {
            // One row per pair (element → its right answer), plus optional wrong answers mixed into the student's list.
            const pairs = question.pairs?.length ? question.pairs : [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }];
            return `<div class="lt-wide lt-choices" data-pairs>
                    <span class="lt-label">Paires à associer</span>
                    <div class="lt-pair-head" aria-hidden="true"><span>Élément</span><span></span><span>Bonne réponse</span></div>
                    <ol class="lt-pair-list">${pairs.map(pairRowHtml).join('')}</ol>
                    <button type="button" class="lt-button lt-add-choice" data-add-pair><i class="fas fa-plus" aria-hidden="true"></i> Ajouter une paire</button>
                </div>
                <div class="lt-wide lt-choices" data-extras>
                    <span class="lt-label">Réponses en trop (facultatif)</span>
                    <span class="lt-hint">Mauvaises réponses ajoutées à la liste de l’élève, pour qu’il ne trouve pas la dernière par élimination.</span>
                    <ol class="lt-extra-list">${(question.distractors || []).map(extraRowHtml).join('')}</ol>
                    <button type="button" class="lt-button lt-add-choice" data-add-extra><i class="fas fa-plus" aria-hidden="true"></i> Ajouter une mauvaise réponse</button>
                </div>`;
        }
        // QCM and « mot à glisser »: one field per choice; the right answer is picked from them (no retyping).
        const isCode = type === 'code_drag_drop';
        const options = question.options?.length ? question.options : ['', '', ''];
        return `<div class="lt-wide lt-choices" data-choices>
                <span class="lt-label">${isCode ? 'Mots proposés' : 'Choix de réponse'}</span>
                <ol class="lt-choice-list">${options.map(choiceRowHtml).join('')}</ol>
                <button type="button" class="lt-button lt-add-choice" data-add-choice><i class="fas fa-plus" aria-hidden="true"></i> Ajouter un choix</button>
            </div>
            <label class="lt-wide">Bonne réponse<select data-answer data-answer-index="${options.indexOf(question.answer)}"></select></label>`;
    }

    const MAX_PAIRS = 6;
    const MAX_EXTRAS = 4;
    const pairRowHtml = pair => `<li class="lt-pair">
            <input data-pair-left value="${escape(pair.left || '')}" maxlength="300" placeholder="Ex. 25" aria-label="Élément" dir="auto">
            <span class="lt-pair-arrow" aria-hidden="true"><i class="fas fa-arrow-right"></i></span>
            <input data-pair-right value="${escape(pair.right || '')}" maxlength="300" placeholder="Ex. Entier" aria-label="Bonne réponse" dir="auto">
            <button type="button" class="lt-icon" data-remove-pair aria-label="Supprimer cette paire"><i class="fas fa-xmark" aria-hidden="true"></i></button>
        </li>`;
    const extraRowHtml = value => `<li class="lt-extra">
            <input data-extra value="${escape(value || '')}" maxlength="300" placeholder="Ex. Réel" aria-label="Mauvaise réponse" dir="auto">
            <button type="button" class="lt-icon" data-remove-extra aria-label="Supprimer cette mauvaise réponse"><i class="fas fa-xmark" aria-hidden="true"></i></button>
        </li>`;

    /** Keeps the matching rows in bounds: 2 to 6 pairs, 0 to 4 wrong answers. */
    function refreshPairs(card) {
        const pairs = card.querySelectorAll('.lt-pair');
        if (!pairs.length) return;
        pairs.forEach(row => { row.querySelector('[data-remove-pair]').disabled = pairs.length <= 2; });
        card.querySelector('[data-add-pair]').hidden = pairs.length >= MAX_PAIRS;
        card.querySelector('[data-add-extra]').hidden = card.querySelectorAll('.lt-extra').length >= MAX_EXTRAS;
    }

    function addRow(card, listSelector, html, max) {
        const list = card.querySelector(listSelector);
        if (list.children.length >= max) return;
        list.insertAdjacentHTML('beforeend', html);
        refreshPairs(card);
        list.lastElementChild.querySelector('input').focus();
    }

    const MAX_CHOICES = 6;
    const letter = index => String.fromCharCode(65 + index);
    const choiceRowHtml = value => `<li class="lt-choice">
            <input data-choice value="${escape(value)}" maxlength="300" placeholder="Écris un choix" dir="auto">
            <button type="button" class="lt-icon" data-remove-choice aria-label="Supprimer ce choix"><i class="fas fa-xmark" aria-hidden="true"></i></button>
        </li>`;

    /** Rebuilds the « Bonne réponse » list from the choices typed so far; the pick follows its row (data-answer-index). */
    function refreshChoices(card) {
        const list = card.querySelector('.lt-choice-list');
        const select = card.querySelector('select[data-answer]');
        if (!list || !select) return;
        const rows = [...list.querySelectorAll('.lt-choice')];
        const picked = Number(select.dataset.answerIndex);
        rows.forEach((row, index) => {
            row.dataset.letter = letter(index);
            row.querySelector('[data-choice]').setAttribute('aria-label', 'Choix ' + letter(index));
            row.querySelector('[data-remove-choice]').disabled = rows.length <= 2;
            row.querySelector('[data-remove-choice]').setAttribute('aria-label', 'Supprimer le choix ' + letter(index));
        });
        const filled = rows.map((row, index) => ({ index, value: row.querySelector('[data-choice]').value.trim() })).filter(item => item.value);
        select.replaceChildren(new Option(filled.length ? 'Choisis la bonne réponse…' : 'Écris d’abord les choix', ''),
            ...filled.map(item => new Option(letter(item.index) + '. ' + item.value, String(item.index))));
        select.value = filled.some(item => item.index === picked) ? String(picked) : '';
        list.parentElement.querySelector('[data-add-choice]').hidden = rows.length >= MAX_CHOICES;
    }

    // « Mot à glisser dans le code »: the code box holds the code to complete, with one gap ___.
    // « Faire un trou » turns the selected command into the gap, adds it to the choices and picks it as the answer.
    function syncCodeField(card) {
        const isGap = card.querySelector('[data-question-type]').value === 'code_drag_drop';
        const code = card.querySelector('[data-question-code]');
        const text = card.querySelector('[data-question-text]');
        card.querySelector('[data-code-label]').textContent = isGap ? 'Code à compléter' : 'Code affiché (facultatif)';
        card.querySelector('[data-code-hint]').textContent = isGap
            ? 'Écris le code complet, sélectionne la commande que l’élève doit glisser, puis « Faire un trou ».'
            : 'Montré à l’élève dans un bloc de code, exactement comme tu l’écris (retraits compris).';
        card.querySelector('[data-gap-tools]').hidden = !isGap;
        if (!isGap) return;
        const gaps = (code.value.match(/___/g) || []).length + (code.value.includes('___') ? 0 : (text.value.match(/___/g) || []).length);
        const status = card.querySelector('[data-gap-status]');
        status.textContent = gaps === 1 ? '✓ Trou placé' : gaps > 1 ? 'Un seul trou ___ par question.' : 'Pas encore de trou ___.';
        status.dataset.state = gaps === 1 ? 'ok' : 'todo';
    }

    function makeGap(card) {
        const code = card.querySelector('[data-question-code]');
        const status = card.querySelector('[data-gap-status]');
        const { selectionStart: start, selectionEnd: end, value } = code;
        const word = value.slice(start, end).trim();
        if (value.includes('___')) {
            status.textContent = 'Il y a déjà un trou : efface ___ pour en placer un autre.';
            status.dataset.state = 'todo';
            return;
        }
        if (!word) {
            status.textContent = 'Sélectionne d’abord la commande à cacher dans le code.';
            status.dataset.state = 'todo';
            code.focus();
            return;
        }
        // Keep the spaces around the selection: only the command becomes the gap.
        const lead = value.slice(start, end).match(/^\s*/)[0];
        const trail = value.slice(start, end).match(/\s*$/)[0];
        code.value = value.slice(0, start) + lead + '___' + trail + value.slice(end);
        const inputs = [...card.querySelectorAll('[data-choice]')];
        let row = inputs.find(input => input.value.trim() === word) || inputs.find(input => !input.value.trim());
        if (!row) {
            addChoice(card);
            row = [...card.querySelectorAll('[data-choice]')].at(-1);
        }
        row.value = word;
        const index = [...card.querySelectorAll('[data-choice]')].indexOf(row);
        card.querySelector('select[data-answer]').dataset.answerIndex = String(index);
        refreshChoices(card);
        syncCodeField(card);
        const next = [...card.querySelectorAll('[data-choice]')].find(input => !input.value.trim());
        (next || code).focus();
    }

    function addChoice(card, afterRow = null) {
        const list = card.querySelector('.lt-choice-list');
        if (list.children.length >= MAX_CHOICES) return;
        const holder = document.createElement('template');
        holder.innerHTML = choiceRowHtml('');
        const row = holder.content.firstElementChild;
        const select = card.querySelector('select[data-answer]');
        const picked = Number(select.dataset.answerIndex);
        const position = afterRow ? [...list.children].indexOf(afterRow) + 1 : list.children.length;
        if (picked >= position) select.dataset.answerIndex = String(picked + 1);
        list.insertBefore(row, list.children[position] || null);
        refreshChoices(card);
        row.querySelector('input').focus();
    }

    function removeChoice(card, row) {
        const list = card.querySelector('.lt-choice-list');
        if (list.children.length <= 2) return;
        const select = card.querySelector('select[data-answer]');
        const index = [...list.children].indexOf(row);
        const picked = Number(select.dataset.answerIndex);
        select.dataset.answerIndex = String(picked === index ? -1 : picked > index ? picked - 1 : picked);
        row.remove();
        refreshChoices(card);
    }

    function questionCardHtml(question, index) {
        return `<section class="lt-question" data-question-index="${index}">
            <strong>Question ${index + 1}</strong>
            <label>Type de question<select data-question-type>
                ${Object.entries(TYPE_NAMES).map(([value, label]) => `<option value="${value}" ${question.type === value ? 'selected' : ''}>${label}</option>`).join('')}
            </select></label>
            <label>Énoncé<textarea data-question-text rows="2" placeholder="Écris une question courte">${escape(question.text || '')}</textarea></label>
            <div class="lt-code-field">
                <label><span data-code-label>Code affiché (facultatif)</span><textarea class="lt-code" data-question-code rows="4" spellcheck="false" dir="ltr" placeholder="X ← 17 DIV 5&#10;print(17 // 5)">${escape(question.code || '')}</textarea></label>
                <div class="lt-gap-tools" data-gap-tools>
                    <button type="button" class="lt-button lt-gap-button" data-make-gap><i class="fas fa-scissors" aria-hidden="true"></i> Faire un trou</button>
                    <span class="lt-hint" data-gap-status role="status"></span>
                </div>
                <span class="lt-hint" data-code-hint>Montré à l’élève dans un bloc de code, exactement comme tu l’écris (retraits compris).</span>
            </div>
            <div class="lt-question-fields" data-question-fields>${quizFieldsHtml(question)}</div>
        </section>`;
    }

    function collectQuestion(card) {
        const code = card.querySelector('[data-question-code]').value.replace(/\s+$/, '');
        const question = readQuestion(card);
        return code ? { ...question, code } : question;
    }

    function readQuestion(card) {
        const type = card.querySelector('[data-question-type]').value;
        const text = card.querySelector('[data-question-text]').value.trim();
        if (type === 'true_false') return { type, text, answer: card.querySelector('[data-answer]').value === 'true' };
        if (type === 'ordering') {
            const items = card.querySelector('[data-items]').value.split('\n').map(value => value.trim()).filter(Boolean);
            return { type, text, items, answer: [...items] };
        }
        if (type === 'matching') {
            const rows = [...card.querySelectorAll('.lt-pair')].map(row => ({
                left: row.querySelector('[data-pair-left]').value.trim(), right: row.querySelector('[data-pair-right]').value.trim(),
            }));
            const distractors = [...card.querySelectorAll('[data-extra]')].map(input => input.value.trim()).filter(Boolean);
            const question = { type, text, pairs: rows.filter(pair => pair.left || pair.right) };
            return distractors.length ? { ...question, distractors } : question;
        }
        const values = [...card.querySelectorAll('[data-choice]')].map(input => input.value.trim());
        const picked = Number(card.querySelector('select[data-answer]').value === '' ? -1 : card.querySelector('select[data-answer]').value);
        return { type, text, options: values.filter(Boolean), answer: values[picked] || '' };
    }

    const hasDuplicates = options => new Set(options).size !== options.length;

    function quizError(questions, title, timeLimitSeconds) {
        if (!Number.isInteger(timeLimitSeconds) || timeLimitSeconds < 15 || timeLimitSeconds > 3600) return 'Indique un temps compris entre 15 et 3 600 secondes.';
        if (!title) return 'Donne un titre à ce mini-défi.';
        if (questions.some(question => !question.text)) return 'Chaque question doit avoir un énoncé.';
        const choiceProblem = questions.findIndex(question => ['multiple_choice', 'code_drag_drop'].includes(question.type)
            && (question.options.length < 2 || hasDuplicates(question.options) || !question.answer));
        if (choiceProblem >= 0) {
            const question = questions[choiceProblem];
            const where = 'Question ' + (choiceProblem + 1) + ' : ';
            if (question.options.length < 2) return where + 'écris au moins 2 choix.';
            if (hasDuplicates(question.options)) return where + 'deux choix sont identiques.';
            return where + 'choisis la bonne réponse dans la liste.';
        }
        if (questions.some(question => question.type === 'code_drag_drop' && (question.options.length < 2 || !question.options.includes(question.answer) || !(question.text.includes('___') || question.code?.includes('___'))))) return 'Le quiz code doit avoir au moins 2 mots, la bonne réponse et le symbole ___ dans le code ou dans l’énoncé.';
        if (questions.some(question => question.type === 'ordering' && question.items.length < 2)) return 'Ajoute au moins 2 éléments à remettre dans l’ordre.';
        for (const [index, question] of questions.entries()) {
            if (question.type !== 'matching') continue;
            const where = 'Question ' + (index + 1) + ' : ';
            const rights = question.pairs.map(pair => pair.right);
            if (question.pairs.some(pair => !pair.left || !pair.right)) return where + 'complète les deux côtés de chaque paire.';
            if (question.pairs.length < 2) return where + 'ajoute au moins 2 paires à associer.';
            if (hasDuplicates(question.pairs.map(pair => pair.left))) return where + 'deux éléments à gauche sont identiques.';
            if (hasDuplicates(question.distractors || []) || (question.distractors || []).some(value => rights.includes(value))) {
                return where + 'une réponse en trop est en double ou déjà une bonne réponse.';
            }
        }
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
            const card = event.target.closest('.lt-question');
            if (!card) return;
            if (event.target.matches('select[data-answer]') && card.querySelector('[data-choices]')) {
                event.target.dataset.answerIndex = event.target.value === '' ? '-1' : event.target.value;
                return;
            }
            const select = event.target.closest('[data-question-type]');
            if (!select) return;
            card.querySelector('[data-question-fields]').innerHTML = quizFieldsHtml({ type: select.value });
            refreshChoices(card);
            refreshPairs(card);
            syncCodeField(card);
        });
        dialog.addEventListener('input', event => {
            if (event.target.matches('[data-choice]')) refreshChoices(event.target.closest('.lt-question'));
            if (event.target.matches('[data-question-code], [data-question-text]')) syncCodeField(event.target.closest('.lt-question'));
        });
        // Keep the code selection when the « Faire un trou » button is pressed.
        dialog.addEventListener('mousedown', event => { if (event.target.closest('[data-make-gap]')) event.preventDefault(); });
        dialog.addEventListener('click', event => {
            const card = event.target.closest('.lt-question');
            if (!card) return;
            if (event.target.closest('[data-make-gap]')) makeGap(card);
            if (event.target.closest('[data-add-choice]')) addChoice(card);
            if (event.target.closest('[data-add-pair]')) addRow(card, '.lt-pair-list', pairRowHtml({}), MAX_PAIRS);
            if (event.target.closest('[data-add-extra]')) addRow(card, '.lt-extra-list', extraRowHtml(''), MAX_EXTRAS);
            const removeRow = event.target.closest('[data-remove-pair]:not(:disabled), [data-remove-extra]');
            if (removeRow) { removeRow.closest('li').remove(); refreshPairs(card); }
            const remove = event.target.closest('[data-remove-choice]');
            if (remove) removeChoice(card, remove.closest('.lt-choice'));
        });
        // Enter in a choice goes to the next one (adds a choice after the last) instead of submitting the form.
        dialog.addEventListener('keydown', event => {
            // Matching rows: Enter goes left → right → next pair (adds one after the last).
            if (event.key === 'Enter' && event.target.matches('[data-pair-left], [data-pair-right], [data-extra]')) {
                event.preventDefault();
                const card = event.target.closest('.lt-question');
                const row = event.target.closest('li');
                if (event.target.matches('[data-pair-left]')) return row.querySelector('[data-pair-right]').focus();
                const next = row.nextElementSibling?.querySelector('input');
                if (next) return next.focus();
                return event.target.matches('[data-extra]')
                    ? addRow(card, '.lt-extra-list', extraRowHtml(''), MAX_EXTRAS)
                    : addRow(card, '.lt-pair-list', pairRowHtml({}), MAX_PAIRS);
            }
            if (event.key !== 'Enter' || !event.target.matches('[data-choice]')) return;
            event.preventDefault();
            const row = event.target.closest('.lt-choice');
            const next = row.nextElementSibling?.querySelector('[data-choice]');
            if (next) next.focus();
            else addChoice(event.target.closest('.lt-question'), row);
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
        dialog.querySelectorAll('.lt-question').forEach(card => { refreshChoices(card); refreshPairs(card); syncCodeField(card); });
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
