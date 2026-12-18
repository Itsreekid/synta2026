window.replayShareButton = function(slug, title) {
    const button=document.createElement('button');
    button.type='button';
    button.className='course-player-switch';
    button.innerHTML='<i class="fas fa-share-alt" aria-hidden="true"></i> Partager';
    button.onclick=async()=>{
        const url=new URL('/replay/'+encodeURIComponent(slug),location.origin).href;
        try {
            if(navigator.share) return await navigator.share({title,url});
            await navigator.clipboard.writeText(url);
            button.textContent='Lien copié !';
            setTimeout(()=>{button.textContent='Partager';},2000);
        } catch(error) {
            if(error.name!=='AbortError') window.prompt('Copie ce lien :',url);
        }
    };
    return button;
};

// Tells the server once per page that the student started this replay (admin « Activité de l'étudiant »).
// Global functions only: this classic script can be evaluated again on Turbo visits.
window.reportReplayView = function (sessionId) {
    const reportedReplays = window.__syntaReportedReplays ||= new Set();
    if (!sessionId || reportedReplays.has(sessionId)) return;
    reportedReplays.add(sessionId);
    fetch(`/api/live/${encodeURIComponent(sessionId)}/replay-view`, { method: 'POST', credentials: 'same-origin', keepalive: true })
        .catch(() => reportedReplays.delete(sessionId));
};

// Reuse the same link validation in both admin forms and student playback.
window.youtubeReplayId = function (url) {
    const host = url.hostname;
    if (!['youtube.com','www.youtube.com','m.youtube.com','youtu.be','www.youtu.be','youtube-nocookie.com','www.youtube-nocookie.com'].includes(host)) return null;
    const id = host.endsWith('youtu.be') ? url.pathname.match(/^\/([\w-]+)\/?$/)?.[1]
        : url.pathname === '/watch' ? url.searchParams.get('v')
        : url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]+)\/?$/)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id)) throw new Error('Collez le lien d’une vidéo YouTube, pas celui d’une chaîne ou d’une playlist.');
    return id;
};

// Shared embedded media creation for course and standalone session replays.
// sessionId (optional): reported on first playback (<video>) or on open (embedded Drive/YouTube/Vimeo player).
window.createSessionReplayPlayer = function (source, title, sessionId) {
    const url = new URL(source, window.location.href);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Lien du replay invalide.');
    let embed;
    const youtubeId = window.youtubeReplayId(url);
    if (url.protocol === 'https:' && url.hostname === 'drive.google.com') {
        const id = url.pathname.match(/^\/file\/d\/([\w-]+)(?:\/|$)/)?.[1] || url.searchParams.get('id');
        if (!id || !/^[\w-]+$/.test(id)) throw new Error('Lien Google Drive invalide.');
        embed = new URL(`https://drive.google.com/file/d/${id}/preview`);
        if (url.searchParams.has('resourcekey')) embed.searchParams.set('resourcekey', url.searchParams.get('resourcekey'));
    } else if (youtubeId) {
        embed = new URL(`https://www.youtube-nocookie.com/embed/${youtubeId}`);
        embed.searchParams.set('autoplay', '1');
    } else if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(url.hostname)) {
        const id = url.pathname.split('/').filter(Boolean).pop();
        if (!/^\d+$/.test(id)) throw new Error('Lien Vimeo invalide.');
        embed = new URL(`https://player.vimeo.com/video/${id}`);
        embed.searchParams.set('autoplay', '1');
    }
    const player = document.createElement(embed ? 'iframe' : 'video');
    player.title = title || 'Replay de la séance';
    if (embed) {
        if (youtubeId) player.referrerPolicy = 'strict-origin-when-cross-origin';
        player.src = embed.href;
        player.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
        player.allowFullscreen = true;
    } else {
        player.src = url.href;
        player.controls = true;
        player.autoplay = true;
        player.playsInline = true;
    }
    if (sessionId) {
        if (embed) window.reportReplayView(sessionId);
        else player.addEventListener('playing', () => window.reportReplayView(sessionId), { once: true });
    }
    return player;
};
