/* Account entry interactions. Passwords stay in the current form only. */
(() => {
    'use strict';

    const form = document.querySelector('#loginForm, #registerForm, #completeProfileForm');
    if (!form) return;
    // The server supplies a validated same-site student/campaign return path.
    window.syntaReturnPath = () => {
        const next = form.dataset.next || '';
        return /^\/(dashboard|app\/|session(?:\/|$))/.test(next) && !next.startsWith('//') ? next : '';
    };
    let campaignOnboardingSlug = null;
    const saved = form.querySelector('[data-saved-class]')?.dataset;
    if (saved) {
        if (saved.savedPhone) {
            document.getElementById('phone').value = saved.savedPhone;
            document.getElementById('phone').readOnly = true;
        }
        for (const [id,value] of [['userClass',saved.savedClass],['userBranch',saved.savedBranch]]) {
            if (!value) continue;
            const input = document.getElementById(id);
            input.value = value;
            input.dataset.campaignTarget = 'true';
            form.querySelector('.profile-choice').hidden = true;
        }
    }
    let campaignProfileReady = Promise.resolve();
    if(form.id==='completeProfileForm' && /^\/session(?:\/|$)/.test(form.dataset.next||'')){
        const slug=(form.dataset.next||'').split('?')[0].split('/')[2]||'';
        campaignProfileReady=Promise.all(['/campaign','/guest/status'].map(path=>fetch('/api/session'+path+'?slug='+encodeURIComponent(slug),{credentials:'include',cache:'no-store'}).then(response=>response.ok?response.json():null))).then(([data,guest])=>{
            if(!data?.funnel || !guest?.attempt?.submitted)return;
            campaignOnboardingSlug=data.campaign.slug;
            if(!saved?.savedBranch && data.campaign.target_branches?.length){
                [...document.getElementById('userBranch').options].forEach(option=>{option.hidden=Boolean(option.value&&!data.campaign.target_branches.includes(option.value));option.disabled=option.hidden;});
            }
            const fixed=[];
            for(const [id,value]of [['userClass',data.campaign.target_class],['userBranch',data.campaign.target_branch]]){
                const field=document.getElementById(id);
                if(field?.dataset.campaignTarget)continue;
                if(field&&value){field.value=value;field.dataset.campaignTarget='true';field.disabled=true;field.closest('.form-group').hidden=true;fixed.push(field.selectedOptions[0].textContent);}
            }
            if(fixed.length){
                form.querySelector('[name="learnerType"][value="school"]').checked=true;
                form.querySelector('.profile-choice').hidden=true;
                const info=document.createElement('p');info.className='message';info.dataset.campaignProfile='';info.textContent='Parcours de la séance : '+fixed.join(' · ');form.prepend(info);
                syncProfile();
            }
        }).catch(()=>{});
    }
    const register = form.id === 'registerForm';
    const profileOnly = form.id === 'completeProfileForm';
    let step = 1;
    let busy = false;
    const byId = id => document.getElementById(id);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const accountFields = ['fullName', 'email', 'password', 'confirmPassword'];
    const emailStorageKey = 'synta_auth_email';

    function message(text, error = true) {
        const mount = byId('authMessageMount');
        mount.replaceChildren();
        if (!text) return;
        const note = document.createElement('p');
        note.className = error ? 'message error' : 'message';
        note.textContent = text;
        mount.appendChild(note);
    }

    function fieldError(input, text) {
        input.setAttribute('aria-invalid', text ? 'true' : 'false');
        const error = byId(input.id + '-error');
        if (error) error.textContent = text;
    }

    function validate(input) {
        if (input.disabled) return true;
        const value = input.type === 'password' ? input.value : input.value.trim();
        let error = '';
        if (!value) error = input.tagName === 'SELECT' ? 'Choisis une option pour continuer.' : 'Ce champ est nécessaire.';
        else if (input.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) error = 'Vérifie ton adresse e-mail.';
        else if (input.id === 'phone' && !/^[24579][0-9]{7}$/.test(value)) error = 'Indique 8 chiffres, commençant par 2, 4, 5, 7 ou 9.';
        else if (input.id === 'password' && register && value.length < 8) error = 'Choisis un mot de passe d’au moins 8 caractères.';
        else if (input.id === 'password' && register && new TextEncoder().encode(value).length > 72) error = 'Ce mot de passe est trop long. Utilise au maximum 72 octets.';
        else if (input.id === 'confirmPassword' && value !== byId('password').value) error = 'Les deux mots de passe doivent être identiques.';
        fieldError(input, error);
        return !error;
    }

    let licencePicker;
    function validateFields(ids) {
        let firstInvalid = null;
        for (const id of ids) {
            const input = byId(id);
            if (input && !validate(input) && !firstInvalid) firstInvalid = input;
        }
        if (firstInvalid) {
            if (firstInvalid.id === 'facultyProgram' && licencePicker) licencePicker.focus();
            else firstInvalid.focus();
            firstInvalid.scrollIntoView({ block: 'nearest', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
        }
        return !firstInvalid;
    }

    function setStep(next, focus = true) {
        step = next;
        byId('accountStep').hidden = next !== 1;
        byId('profileStep').hidden = next !== 2;
        byId('registerGoogle').hidden = next !== 1;
        byId('accountStepLabel').toggleAttribute('aria-current', next === 1);
        byId('profileStepLabel').toggleAttribute('aria-current', next === 2);
        (next === 1 ? byId('accountStepLabel') : byId('profileStepLabel')).setAttribute('aria-current', 'step');
        message('');
        if (focus) (next === 1 ? byId('fullName') : form.querySelector('input[name="learnerType"]:checked')).focus();
    }

    function rememberEmail() {
        try {
            const email = byId('email')?.value.trim();
            if (email) sessionStorage.setItem(emailStorageKey, email);
        } catch { /* Navigation and forms also work when browser storage is blocked. */ }
    }

    if (byId('email')) {
        try {
            if (!byId('email').value) byId('email').value = sessionStorage.getItem(emailStorageKey) || '';
        } catch { /* Browser storage is optional. */ }
    }
    document.querySelectorAll('[data-auth-link]').forEach(link => link.addEventListener('click', rememberEmail));

    form.querySelectorAll('input:not([type="radio"]):not([type="search"]), select').forEach(input => {
        input.addEventListener('blur', () => { if (input.value) validate(input); });
        input.addEventListener('input', () => {
            if (input.getAttribute('aria-invalid') === 'true') fieldError(input, '');
        });
        input.addEventListener('change', () => fieldError(input, ''));
    });
    document.querySelectorAll('.password-toggle').forEach(button => {
        button.addEventListener('click', () => {
            const input = button.previousElementSibling;
            const show = input.type === 'password';
            input.type = show ? 'text' : 'password';
            button.textContent = show ? 'Masquer' : 'Afficher';
            button.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
            button.setAttribute('aria-pressed', String(show));
        });
    });

    function syncProfile() {
        const type = form.querySelector('[name="learnerType"]:checked')?.value;
        const independent = type !== 'school';
        byId('facultyFields').hidden = type !== 'faculty';
        byId('facultyProgram').disabled = byId('facultySearch').disabled = type !== 'faculty';
        byId('section-hint').hidden = type === 'faculty';
        byId('schoolFields').hidden = independent;
        byId('userClass').disabled = independent || byId('userClass').dataset.campaignTarget === 'true';
        byId('userBranch').disabled = independent || byId('userBranch').dataset.campaignTarget === 'true';
        byId('section-hint').textContent = independent
            ? 'Pour tes études ou tes projets, découvre les formations ouvertes à tous.'
            : 'Choisis ton niveau actuel pour retrouver les formations qui te correspondent.';
    }
    if (byId('schoolFields')) {
        form.querySelectorAll('[name="learnerType"]').forEach(input => input.addEventListener('change', syncProfile));
        byId('userClass').addEventListener('change', () => {
            if (byId('userClass').value === '1ere' && !byId('userBranch').value) byId('userBranch').value = 'other';
        });
        byId('phone').addEventListener('input', event => {
            let digits = event.target.value.replace(/\D/g, '');
            if (digits.length === 13 && digits.startsWith('00216')) digits = digits.slice(5);
            else if (digits.length === 11 && digits.startsWith('216')) digits = digits.slice(3);
            event.target.value = digits.slice(0, 8);
        });
        const select = byId('facultyProgram');
        const groups = [...select.querySelectorAll('optgroup')];
        const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        function showChoice() {
            byId('facultyHint').textContent = !groups.length ? 'Catalogue indisponible. Actualise la page.'
                : select.value ? select.selectedOptions[0].textContent
                : select.options.length === 1 ? 'Aucune licence trouvée. Essaie un autre mot.'
                : 'Si tu es en tronc commun, choisis ta licence sans spécialité.';
        }
        byId('facultySearch').addEventListener('input', event => {
            const terms = normalize(event.target.value.trim()).split(/\s+/);
            const previous = select.value;
            select.replaceChildren(select.options[0]);
            for (const group of groups) {
                const filtered = group.cloneNode(true);
                for (const option of [...filtered.children]) {
                    if (!terms.every(term => normalize(option.textContent).includes(term))) option.remove();
                }
                if (filtered.children.length) select.append(filtered);
            }
            select.value = previous;
            if (select.selectedIndex < 0) select.value = '';
            showChoice();
            licencePicker?.refresh();
        });
        licencePicker = window.createLicencePicker?.(select, byId('facultySearch'));
        select.addEventListener('change', showChoice);
        showChoice();
        syncProfile();
    }

    if (register) {
        byId('nextStep').addEventListener('click', () => {
            if (validateFields(accountFields)) setStep(2);
        });
        byId('previousStep').addEventListener('click', () => setStep(1));
    }

    function setBusy(value) {
        busy = value;
        form.setAttribute('aria-busy', String(value));
        form.querySelectorAll('button:not(.password-toggle)').forEach(button => { button.disabled = value; });
        const submit = form.querySelector('[type="submit"]');
        submit.textContent = value ? 'Un instant…' : submit.dataset.idle;
    }

    function showVerification(email, signup) {
        byId(signup ? 'registerFormPanel' : 'loginFormPanel').hidden = true;
        byId(signup ? 'registeredEmailDisplay' : 'unverifiedEmailDisplay').textContent = email;
        const panel = byId(signup ? 'registerSuccessState' : 'unverifiedState');
        panel.hidden = false;
        panel.focus();
        wireResend(email, signup);
        rememberEmail();
        if (byId('password')) byId('password').value = '';
        if (byId('confirmPassword')) byId('confirmPassword').value = '';
    }

    function wireResend(email, signup) {
        const button = byId(signup ? 'resendVerificationBtn' : 'resendVerificationBtnLogin');
        const status = byId(signup ? 'resendMessage' : 'resendMessageLogin');
        button.onclick = async () => {
            button.disabled = true;
            status.textContent = 'Envoi du lien…';
            let coolingDown = false;
            try {
                const response = await fetch('/api/auth/resend-verification', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
                });
                let seconds = 60;
                if (!response.ok) {
                    status.textContent = response.status === 429
                        ? 'Trop de demandes. Patiente quelques minutes avant de réessayer.'
                        : 'Le lien n’a pas pu être envoyé. Réessaie dans un instant.';
                    if (response.status !== 429) return;
                    const retryAfter = Number(response.headers.get('Retry-After'));
                    if (Number.isFinite(retryAfter) && retryAfter > 0) seconds = retryAfter;
                } else status.textContent = 'Demande envoyée. Regarde ta boîte mail et tes courriers indésirables.';
                coolingDown = true;
                const readyAt = Date.now() + seconds * 1000;
                const original = button.textContent;
                const timer = setInterval(() => {
                    const remaining = Math.max(0, Math.ceil((readyAt - Date.now()) / 1000));
                    button.textContent = remaining ? 'Réessayer dans ' + remaining + ' s' : original;
                    if (!remaining) { clearInterval(timer); button.disabled = false; }
                }, 1000);
                return;
            } catch {
                status.textContent = 'La connexion a été interrompue. Réessaie.';
            } finally {
                if (!coolingDown) button.disabled = false;
            }
        };
    }

    byId('unverifiedState')?.querySelector('[data-return-login]')?.addEventListener('click', () => {
        byId('unverifiedState').hidden = true;
        byId('loginFormPanel').hidden = false;
        byId('password').focus();
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy) return;
        await campaignProfileReady;
        if (busy) return;
        if (register && step === 1) {
            if (validateFields(accountFields)) setStep(2);
            return;
        }
        if (register && !validateFields(accountFields)) { setStep(1, false); return; }
        const fields = register || profileOnly ? ['userClass', 'userBranch', 'facultyProgram', 'phone'] : ['email', 'password'];
        if (!validateFields(fields)) return;
        message('');
        setBusy(true);
        let navigating = false;
        try {
            const email = byId('email')?.value.trim();
            const learnerType = form.querySelector('[name="learnerType"]:checked')?.value;
            const independent = learnerType !== 'school';
            const profile = register || profileOnly ? {
                learnerType,
                facultyProgram: learnerType === 'faculty' ? byId('facultyProgram').value : undefined,
                phone: byId('phone').value,
                userClass: independent ? 'other' : byId('userClass').value,
                userBranch: independent ? 'other' : byId('userBranch').value,
            } : null;
            let result;
            if (profileOnly) {
                const response = await fetch(campaignOnboardingSlug ? '/api/session/member/profile' : '/api/auth/complete-profile', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ phone: profile.phone, learnerType, facultyProgram: profile.facultyProgram, user_class: profile.userClass, user_branch: profile.userBranch, ...(campaignOnboardingSlug && {slug:campaignOnboardingSlug}) }),
                });
                const data = await response.json().catch(()=>({}));
                result = { success: response.ok, message: data.error };
                if (response.status === 401) {
                    message('Ta session a expiré. Reconnecte-toi pour terminer ton profil.');
                    return;
                }
            } else if (register) {
                result = await window.auth.signUp(email, byId('password').value, { name: byId('fullName').value.trim(), ...profile });
            } else result = await window.auth.signIn(email, byId('password').value);

            if (result.success) {
                // Sign-up signs the student in right away; the app banner asks to confirm the e-mail later.
                navigating = true;
                const destination = window.syntaReturnPath?.() || '/dashboard';
                window.location.assign(result.needsOnboarding
                    ? '/auth/complete-profile?next=' + encodeURIComponent(destination) : destination);
            } else if (result.unverified) showVerification(email, false);
            else message(result.message || 'Impossible de continuer pour le moment. Réessaie dans un instant.');
        } catch {
            message('La connexion a été interrompue. Vérifie ton réseau et réessaie.');
        } finally {
            if (!navigating) setBusy(false);
        }
    });

    window.addEventListener('pageshow', event => {
        if (event.persisted) setBusy(false);
    });
    const params = new URLSearchParams(window.location.search);
    if (params.has('google_error')) {
        message('La connexion Google n’a pas abouti. Réessaie ou utilise ton adresse e-mail.');
        params.delete('google_error');
        window.history.replaceState(null, '', window.location.pathname + (params.size ? '?' + params : '') + window.location.hash);
    }
})();
