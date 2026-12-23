// Calendar JavaScript
var currentWeekStart = null;
var selectedDate = null;
var userClass = null;
var userBranch = null;
var sessionDetailsRequest = 0;

document.addEventListener('DOMContentLoaded', function () {
    initializeCalendar();
});

function calendarEventFromSession(ev){
    const d=new Date(ev.scheduled_at),localDate=new Date(d.getTime()-d.getTimezoneOffset()*60000);
    return {...ev,date:localDate.toISOString().split('T')[0],time:d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}),description:ev.course?.title||ev.course_title||ev.description||'',about:ev.description||'',zoomLink:ev.join_url||''};
}
// Sessions the student can see but not join yet (GET /api/live/discover): premium « locked » and free ones to book.
// They are listed with the joinable ones but never open the join window, and the « next session » card ignores them.
var discoveredEvents=[];
function isDiscovered(event){return event.access==='locked'||Boolean(event.reserve_url);}
async function loadDiscoveredEvents(){
    try{const res=await fetch('/api/live/discover',{credentials:'include',cache:'no-store'});if(!res.ok)return [];
        const data=await res.json();return (Array.isArray(data.sessions)?data.sessions:[]).map(calendarEventFromSession);}catch{return [];}
}
function withDiscovered(accessible){const seen=new Set(accessible.map(e=>e.id));return [...accessible,...discoveredEvents.filter(e=>!seen.has(e.id))];}
function calendarRevision(events){return JSON.stringify(events.map(e=>[e.id,e.access,e.course?.id,e.title,e.description,e.scheduled_at,e.duration_minutes,e.status,calendarSessionState(e).key]));}
var calendarDataRevision='';

async function initializeCalendar() {
    try {
        // Authentication is verified server-side.
        // We get the user profile from the pre-hydrated global state.
        if (window.__SYNTA_PROFILE__) {
            userClass = window.__SYNTA_PROFILE__.user_class;
            userBranch = window.__SYNTA_PROFILE__.user_branch;
        }

        // Check if a date was passed via URL
        const urlParams = new URLSearchParams(window.location.search);
        const dateParam = urlParams.get('date');

        // Also check sessionStorage for date (when loaded via parent loadPage)
        const sessionDate = sessionStorage.getItem('calendarDate');

        if (dateParam) {
            selectedDate = new Date(dateParam);
            currentWeekStart = getWeekStart(selectedDate);
        } else if (sessionDate) {
            selectedDate = new Date(sessionDate);
            currentWeekStart = getWeekStart(selectedDate);
            // Clear the sessionStorage after using it
            sessionStorage.removeItem('calendarDate');
        } else {
            selectedDate = new Date();
            currentWeekStart = getWeekStart(new Date());
        }

        // Fetch events from the server
        const discovery = loadDiscoveredEvents();
        try {
            // Reuse the live-session reminder's request; fetch directly only if it has no fresh data.
            let apiEvents = null;
            try { apiEvents = await window.syntaLiveReminders?.upcoming(); } catch { apiEvents = null; }
            if (!apiEvents) {
                const res = await fetch('/api/live/upcoming', { credentials: 'include' });
                apiEvents = res.ok ? await res.json() : [];
            }
            window.upcomingEvents = (Array.isArray(apiEvents) ? apiEvents : []).map(calendarEventFromSession);
        } catch (e) {
            console.error('Failed to load events', e);
            window.upcomingEvents = [];
        }
        discoveredEvents = await discovery;
        window.upcomingEvents = withDiscovered(window.upcomingEvents);

        // Render the calendar
        renderCalendar();
        const focusId=urlParams.get('session');
        if(focusId){const event=window.upcomingEvents.find(item=>item.id===focusId);if(event)(isDiscovered(event)?openSessionDetails:showEventDetails)(event,new Date(event.scheduled_at));}
        const replayId = urlParams.get('replay');
        if (replayId) {
            const response = await fetch('/api/live/session/' + encodeURIComponent(replayId), { credentials: 'include' });
            const session = await response.json();
            if (!response.ok) throw new Error(session.error || 'Replay indisponible.');
            const date = new Date(session.scheduled_at);
            showEventDetails({ ...session, time: date.toLocaleTimeString('fr-FR', {hour:'2-digit',minute:'2-digit'}), zoomLink: session.join_url }, date);
        }

    } catch (error) {
        console.error('Error initializing calendar:', error);
        document.getElementById('event-count-text').textContent = error.message || 'Impossible de charger le calendrier.';
    }
}

function getWeekStart(date) {
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Adjust when day is Sunday
    const weekStart = new Date(d.setDate(diff));
    weekStart.setHours(0, 0, 0, 0);
    return weekStart;
}

function renderCalendar() {
    const calendarGrid = document.getElementById('calendar-grid');
    const weekRangeElement = document.getElementById('current-week-range');
    const eventCountElement = document.getElementById('event-count-text');

    // Clear the grid
    calendarGrid.innerHTML = '';

    // Remove any existing expanded card outside the grid
    const existingExpandedCard = document.getElementById('expanded-card');
    if (existingExpandedCard) {
        existingExpandedCard.remove();
    }

    // Calculate week end date
    const weekEnd = new Date(currentWeekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);

    // Update week range display
    const monthNames = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    weekRangeElement.textContent = formatWeekRange(currentWeekStart, weekEnd, monthNames);

    // Day names in French (full and abbreviated)
    const dayNames = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
    // Two letters: a single letter makes Mardi and Mercredi identical.
    const dayAbbreviations = ['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'];

    // Keep the highlighted day inside the week on screen. A date opened from a
    // link wins; otherwise today; otherwise Monday.
    if (!isDateInWeek(selectedDate, currentWeekStart)) {
        const todayInWeek = new Date();
        todayInWeek.setHours(0, 0, 0, 0);
        selectedDate = isDateInWeek(todayInWeek, currentWeekStart) ? todayInWeek : new Date(currentWeekStart);
    }

    // Today's date for comparison
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let totalEventsCount = 0;
    let selectedDayData = null; // Store selected day's data for expanded card
    let allDaysData = []; // Store all days data for click interactions

    // Generate 7 days starting from Monday
    for (let i = 0; i < 7; i++) {
        const currentDay = new Date(currentWeekStart);
        currentDay.setDate(currentDay.getDate() + i);

        // Get events for this day
        const dayEvents = getEventsForDate(currentDay);
        totalEventsCount += dayEvents.length;

        // Check if this is today
        const isToday = currentDay.getTime() === today.getTime();

        // Check if this is the selected date (compare the calendar day, not the clock time)
        const isSelected = sameDay(currentDay, selectedDate);

        // Store day data
        const dayData = {
            dayName: dayNames[i],
            dayAbbr: dayAbbreviations[i],
            date: currentDay.getDate(),
            month: monthNames[currentDay.getMonth()],
            events: dayEvents,
            dateObj: new Date(currentDay),
            index: i
        };
        allDaysData.push(dayData);

        if (isSelected) selectedDayData = dayData;

        // Create day column
        const dayColumn = document.createElement('div');
        dayColumn.className = 'day-column';
        dayColumn.dataset.dayIndex = i; // Store index for click handling

        if (isToday) {
            dayColumn.classList.add('today');
        }
        if (dayEvents.length > 0) {
            dayColumn.classList.add('has-events');
        }
        if (isSelected) {
            dayColumn.classList.add('selected');
        }

        // Add click handler for mobile interaction
        dayColumn.style.cursor = 'pointer';
        dayColumn.addEventListener('click', function (e) {
            // Prevent event bubbling
            if (e.target.closest('.calendar-event')) return;

            // Update selected day
            updateExpandedCard(i);
        });

        // Day header with full name and abbreviated version
        const dayHeader = document.createElement('div');
        dayHeader.className = 'day-header';
        dayHeader.innerHTML = `
            <div class="day-name" data-short="${dayAbbreviations[i]}">${dayNames[i]}</div>
            <div class="day-date">${currentDay.getDate()}</div>
            <div class="day-month">${monthNames[currentDay.getMonth()]}</div>
        `;
        dayHeader.tabIndex=0;dayHeader.setAttribute('role','button');dayHeader.setAttribute('aria-pressed',String(isSelected));
        dayHeader.setAttribute('aria-label',currentDay.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})+' · '+dayEvents.length+' séance(s)');
        if(isToday)dayHeader.setAttribute('aria-current','date');
        dayHeader.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();updateExpandedCard(i);}});
        dayColumn.appendChild(dayHeader);

        // Events container (hidden on mobile for compact view)
        const dayEventsContainer = document.createElement('div');
        dayEventsContainer.className = 'day-events';

        if (dayEvents.length > 0) {
            dayEvents.forEach(event => {
                const eventElement = createEventElement(event, currentDay);
                dayEventsContainer.appendChild(eventElement);
            });
        } else {
            dayEventsContainer.innerHTML = '<div class="empty-state-card"><i class="fas fa-calendar-day"></i><p>Aucune séance prévue ce jour</p></div>';
        }

        dayColumn.appendChild(dayEventsContainer);
        calendarGrid.appendChild(dayColumn);
    }

    // Create expanded card (mobile only) - appears below the week row
    if (selectedDayData) {
        const expandedCard = document.createElement('div');
        expandedCard.className = 'day-column expanded-card';
        expandedCard.id = 'expanded-card';

        // Add 'today' class if the selected day is today
        if (selectedDayData.dateObj.getTime() === today.getTime()) {
            expandedCard.classList.add('today');
        }

        const cardHeader = document.createElement('div');
        cardHeader.className = 'day-header';
        cardHeader.innerHTML = `
            <div class="day-name">${selectedDayData.dayName}</div>
            <div class="day-date">${selectedDayData.date}</div>
            <div class="day-month">${selectedDayData.month}</div>
        `;
        expandedCard.appendChild(cardHeader);

        const cardEventsContainer = document.createElement('div');
        cardEventsContainer.className = 'day-events';
        cardEventsContainer.id = 'expanded-card-events';

        if (selectedDayData.events.length > 0) {
            selectedDayData.events.forEach(event => {
                const eventElement = createEventElement(event, selectedDayData.dateObj);
                cardEventsContainer.appendChild(eventElement);
            });
        } else {
            cardEventsContainer.append(emptyDayState(selectedDayData.dateObj));
        }

        expandedCard.appendChild(cardEventsContainer);
        calendarGrid.parentNode.appendChild(expandedCard);
    }

    // Update event count
    if (totalEventsCount === 0) {
        eventCountElement.textContent = 'Aucune séance cette semaine';
    } else if (totalEventsCount === 1) {
        eventCountElement.textContent = '1 séance cette semaine';
    } else {
        eventCountElement.textContent = `${totalEventsCount} séances cette semaine`;
    }

    // Store allDaysData globally for updateExpandedCard function
    window.calendarDaysData = allDaysData;
    layoutWeekTimetable(allDaysData);
    renderAgenda(allDaysData);
    calendarDataRevision=calendarRevision(window.upcomingEvents||[]);
}

function layoutWeekTimetable(days) {
    const grid = document.getElementById('calendar-grid');
    grid.querySelector('.calendar-hours')?.remove();
    const minutes = event => {
        const [hour, minute] = event.time.split(':').map(Number);
        return hour * 60 + minute;
    };
    const events = days.flatMap(day => day.events);
    const firstHour = Math.max(0, Math.min(8, ...events.map(event => Math.floor(minutes(event) / 60))));
    const lastHour = Math.min(24, Math.max(22, ...events.map(event => Math.ceil((minutes(event) + (Number(event.duration_minutes) || 60)) / 60))));
    grid.style.setProperty('--calendar-hours', lastHour - firstHour);
    const rail = document.createElement('div');
    rail.className = 'calendar-hours';
    rail.setAttribute('aria-hidden', 'true');
    for (let hour = firstHour; hour < lastHour; hour++) {
        const label = document.createElement('span');
        label.textContent = String(hour).padStart(2, '0') + ':00';
        rail.append(label);
    }
    grid.prepend(rail);
    days.forEach((day, index) => {
        const elements = [...grid.querySelector(`[data-day-index="${index}"] .day-events`).children];
        const placed = day.events.map((event, position) => ({ element: elements[position],
            start: minutes(event), end: Math.min(1440, minutes(event) + Math.max(1, Number(event.duration_minutes) || 60)) }))
            .sort((a, b) => a.start - b.start || a.end - b.end);
        let group = [];
        let groupEnd = -1;
        const commit = () => {
            const lanes = [];
            for (const item of group) {
                let lane = lanes.findIndex(end => end <= item.start);
                if (lane < 0) lane = lanes.length;
                lanes[lane] = item.end;
                item.lane = lane;
            }
            for (const item of group) {
                item.element.style.setProperty('--event-top', (item.start - firstHour * 60) * CAL_MINUTE_PX + 'px');
                item.element.style.setProperty('--event-height', (item.end - item.start) * CAL_MINUTE_PX - 4 + 'px');
                // Overlaps cascade (later sessions offset and layered on top) instead of splitting a narrow
                // day column into unreadable slivers; the earlier session keeps its time and title visible above.
                const offset = lanes.length > 1 ? Math.min(34, 68 / (lanes.length - 1)) : 0;
                item.element.style.setProperty('--event-left', item.lane * offset + '%');
                item.element.style.setProperty('--event-width', 100 - (lanes.length - 1) * offset + '%');
                item.element.style.zIndex = String(1 + item.lane);
                item.element.dataset.overlap=String(lanes.length>1);
                // At 60px per hour: up to 1 h shows time + one title line, up to 1 h 30 two title lines.
                item.element.classList.toggle('is-short',item.end-item.start<=60);
                item.element.classList.toggle('is-compact',item.end-item.start<=90);
                item.element.classList.toggle('is-tiny',item.end-item.start<30);
            }
        };
        for (const item of placed) {
            if (item.start >= groupEnd) { commit(); group = []; }
            group.push(item);
            groupEnd = Math.max(groupEnd, item.end);
        }
        commit();
    });
    // « Now » line on today's column (refreshed every minute by tickCalendar).
    calendarTimetableStart = firstHour * 60;
    calendarTimetableEnd = lastHour * 60;
    const todayIndex = days.findIndex(day => sameDay(day.dateObj, new Date()));
    if (todayIndex >= 0) {
        const line = document.createElement('div');
        line.className = 'calendar-now';
        line.setAttribute('aria-hidden', 'true');
        grid.querySelector(`[data-day-index="${todayIndex}"] .day-events`).append(line);
        placeNowLine();
    }
    // Open on what matters (students mostly meet in the evening): every session still to come this week
    // when they fit on screen together, otherwise the next one; then the current time; then the evening.
    if (window.matchMedia('(min-width: 1200px)').matches) {
        const scroller = grid.parentElement;
        const visibleMinutes = (scroller.clientHeight - 76) / CAL_MINUTE_PX;
        const pending = events.filter(event => calendarSessionState(event).key !== 'ended');
        const next = nextSession();
        const nextInWeek = next && pending.includes(next) ? next : pending[0];
        const nowMinute = new Date().getHours() * 60 + new Date().getMinutes();
        let focusMinute;
        if (pending.length) {
            const first = Math.min(...pending.map(minutes));
            const last = Math.max(...pending.map(event => minutes(event) + (Number(event.duration_minutes) || 60)));
            focusMinute = last - first + 60 <= visibleMinutes ? first - 30 : minutes(nextInWeek) - 60;
        } else if (events.length) focusMinute = Math.min(...events.map(minutes)) - 60;
        else focusMinute = (todayIndex >= 0 ? nowMinute : 17 * 60) - 60;
        scroller.scrollTop = Math.max(0, (focusMinute - firstHour * 60) * CAL_MINUTE_PX);
    }
}

// Function to update the expanded card when a day is clicked
function updateExpandedCard(dayIndex) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const selectedDay = window.calendarDaysData[dayIndex];
    if (!selectedDay) return;

    selectedDate = new Date(selectedDay.dateObj);
    selectedDate.setHours(0, 0, 0, 0);

    // Update compact row - remove 'selected' class from all, add to selected
    const allDayColumns = document.querySelectorAll('.calendar-grid > .day-column:not(.expanded-card)');
    allDayColumns.forEach((col, index) => {
        col.classList.remove('selected');
        col.querySelector('.day-header')?.setAttribute('aria-pressed',String(index===dayIndex));
        if (index === dayIndex) {
            col.classList.add('selected');
        }
    });

    // Update expanded card
    const expandedCard = document.getElementById('expanded-card');
    if (!expandedCard) return;

    // Update today class on expanded card (only if it's actually today)
    if (selectedDay.dateObj.getTime() === today.getTime()) {
        expandedCard.classList.add('today');
    } else {
        expandedCard.classList.remove('today');
    }

    // Update header
    const cardHeader = expandedCard.querySelector('.day-header');
    cardHeader.innerHTML = `
        <div class="day-name">${selectedDay.dayName}</div>
        <div class="day-date">${selectedDay.date}</div>
        <div class="day-month">${selectedDay.month}</div>
    `;

    // Update events
    const cardEventsContainer = document.getElementById('expanded-card-events');
    cardEventsContainer.innerHTML = '';

    if (selectedDay.events.length > 0) {
        selectedDay.events.forEach(event => {
            const eventElement = createEventElement(event, selectedDay.dateObj);
            cardEventsContainer.appendChild(eventElement);
        });
    } else {
        cardEventsContainer.append(emptyDayState(selectedDay.dateObj));
    }
}

function getEventsForDate(date) {
    if (typeof upcomingEvents === 'undefined' || !Array.isArray(upcomingEvents)) {
        return [];
    }

    // Format date as YYYY-MM-DD in local timezone
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const dateString = `${year}-${month}-${day}`;

    return upcomingEvents.filter(event => event.date === dateString && eventVisible(event));
}

// Targeting filter (class / branch), shared by the week and the agenda.
function eventVisible(event) {
    const matchesClass = !event.target_classes ||
        event.target_classes.length === 0 ||
        event.target_classes.includes('all') ||
        (userClass && event.target_classes.includes(userClass));

    const matchesBranch = !event.target_branches ||
        event.target_branches.length === 0 ||
        event.target_branches.includes('all') ||
        (userBranch && event.target_branches.includes(userBranch));

    return matchesClass && matchesBranch;
}

// Label shown on a session: a session to discover says what it is (Premium / Gratuit) until it is over.
// Assign each course a consistent accent across the week, selected day and agenda.
var courseHues = new Map();
function markCourse(element, event) {
    if (event.reserve_url) return;
    if (!isDiscovered(event)) element.classList.add('is-included');
    const key = event.course?.id || event.course?.title;
    if (!key) return;
    if (!courseHues.has(key)) {
        let hue = [...String(key)].reduce((n,c) => (n*31+c.codePointAt(0))%360, 0);
        const used = [...courseHues.values()];
        for (let i=0; i<12 && used.some(other => Math.abs(other-hue)<28 || Math.abs(other-hue)>332); i++)
            hue = (hue+137)%360;
        courseHues.set(key,hue);
    }
    element.style.setProperty('--course-hue', String(courseHues.get(key)));
}
function accessState(event){
    const state=calendarSessionState(event);
    if(state.key!=='ended'&&event.access==='locked')return {key:state.key,label:'Premium'};
    if(state.key!=='ended'&&event.reserve_url)return {key:state.key,label:'Gratuite'};
    if (state.key==='upcoming' && !isDiscovered(event)) return {key:state.key,label:'Ma séance'};
    return state;
}
function lockIcon(){const icon=document.createElement('i');icon.className='fas fa-lock';icon.setAttribute('aria-hidden','true');return icon;}

function calendarSessionState(event,now=Date.now()){
    const start=Date.parse(event.scheduled_at||event.date+'T'+event.time+':00');
    const end=event.ends_at?Date.parse(event.ends_at):start+(Number(event.duration_minutes)||60)*60000;
    if(['completed','cancelled'].includes(event.status)||now>=end)return {key:'ended',label:'Terminée'};
    if(now>=start)return {key:'live',label:'En direct'};
    if(event.status==='rescheduled')return {key:'rescheduled',label:'Reportée'};
    return {key:'upcoming',label:'À venir'};
}

// FIX #7: Build event elements with safe DOM APIs (no innerHTML with user data)
function createEventElement(event, date) {
    const eventElement = document.createElement('div');
    const state=accessState(event);
    eventElement.className = 'calendar-event state-'+state.key+(event.access==='locked'?' is-locked':'')+(event.reserve_url?' is-free-offer':'');
    markCourse(eventElement,event);
    eventElement.dataset.sessionId=event.id||'';

    const timeEl = document.createElement('div');
    timeEl.className = 'event-time';
    timeEl.textContent = event.time;

    const titleEl = document.createElement('div');
    titleEl.className = 'event-title';
    titleEl.textContent = event.title; // textContent prevents XSS

    const descEl = document.createElement('div');
    descEl.className = 'event-description';
    if (typeof event.description === 'object' && event.description?.line1) {
        const line1 = document.createElement('div');
        line1.textContent = event.description.line1;
        const line2 = document.createElement('div');
        line2.textContent = event.description.line2 || '';
        descEl.appendChild(line1);
        descEl.appendChild(line2);
    } else {
        descEl.textContent = event.description || '';
    }

    const metaEl = document.createElement('div');
    metaEl.className = 'event-meta';
    metaEl.appendChild(timeEl);
    const status=document.createElement('span');status.className='event-status';status.textContent=state.label;
    if(event.access==='locked')status.prepend(lockIcon());
    metaEl.append(status);

    eventElement.appendChild(metaEl);
    eventElement.appendChild(titleEl);
    eventElement.appendChild(descEl);
    if(Number(event.duration_minutes)>0){const duration=document.createElement('span');duration.className='event-duration';duration.textContent=event.duration_minutes+' min';eventElement.append(duration);}
    eventElement.tabIndex = 0;
    eventElement.setAttribute('role', 'button');
    eventElement.setAttribute('aria-label', [event.title,event.time,state.label,typeof event.description==='string'?event.description:''].filter(Boolean).join(' · ')+'. Voir les détails');
    eventElement.title = [event.time,event.title,typeof event.description==='string'?event.description:'',state.label,event.duration_minutes?event.duration_minutes+' min':''].filter(Boolean).join(' · ');

    // FIX #7: Use addEventListener instead of onclick attribute (prevents attribute injection)
    const openDetails = () => openSessionDetails(event, date);
    eventElement.addEventListener('click', openDetails);
    eventElement.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openDetails();
        }
    });

    return eventElement;
}

function previousWeek() {
    shiftWeek(-7);
}

function nextWeek() {
    shiftWeek(7);
}

function shiftWeek(days) {
    currentWeekStart.setDate(currentWeekStart.getDate() + days);
    if (selectedDate) selectedDate.setDate(selectedDate.getDate() + days);
    renderCalendar();
}

function goToToday() {
    selectedDate = new Date();
    currentWeekStart = getWeekStart(new Date());
    renderCalendar();
}

function goBack() {
    // Check if we're in an iframe
    if (window.parent && window.parent.loadPage && window.parent !== window) {
        // Navigate back to dashboard within the iframe
        window.parent.loadPage('dashboard');
    } else {
        // Direct navigation fallback
        window.location.href = '../dashboard/dashboard.html';
    }
}

function sameDay(a, b) {
    return a instanceof Date && b instanceof Date && !isNaN(a) && !isNaN(b)
        && a.getFullYear() === b.getFullYear()
        && a.getMonth() === b.getMonth()
        && a.getDate() === b.getDate();
}

function isDateInWeek(date, weekStart) {
    if (!sameDay(date, date) || !(weekStart instanceof Date)) return false;
    const start = new Date(weekStart);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const day = new Date(date);
    day.setHours(12, 0, 0, 0);
    return day >= start && day < end;
}

function formatWeekRange(start, end, monthNames) {
    const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
    if (sameMonth) {
        return `${start.getDate()} – ${end.getDate()} ${monthNames[start.getMonth()]} ${start.getFullYear()}`;
    }
    const startYear = start.getFullYear() === end.getFullYear() ? '' : ` ${start.getFullYear()}`;
    return `${start.getDate()} ${monthNames[start.getMonth()]}${startYear} – ${end.getDate()} ${monthNames[end.getMonth()]} ${end.getFullYear()}`;
}

// Opens the existing session popup with the session's full, authorized details.
async function openSessionDetails(event, date) {
    const request = ++sessionDetailsRequest;
    // A session to discover has no authorized details to load: show its public card (offer or booking link).
    if (isDiscovered(event)) {
        showEventDetails({ ...event, description: event.about || '' }, date);
        return;
    }
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(event.id || '')) {
        showEventDetails(event, date);
        return;
    }
    try {
        const response = await fetch('/api/live/session/' + encodeURIComponent(event.id), { credentials: 'include' });
        const details = await response.json();
        if (!response.ok) throw new Error(details.error || 'Séance indisponible.');
        if (request === sessionDetailsRequest) showEventDetails({ ...event, ...details, zoomLink: details.join_url }, date);
    } catch (error) {
        if (request === sessionDetailsRequest) document.getElementById('event-count-text').textContent = error.message || 'Séance indisponible.';
    }
}

/* ── Agenda (2026-12-04): next session card, this week's list, empty-week guidance, « now » line ──
   All text goes through textContent; nothing from the API is parsed as HTML. */
var CAL_MINUTE_PX = 1; // timetable scale: 60px per hour (calendar.css)
var calendarTimetableStart = 0;
var calendarTimetableEnd = 0;
var calendarClock = null;

function calendarNode(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function sessionStart(event) {
    return new Date(event.scheduled_at || event.date + 'T' + event.time + ':00');
}

function cleanSessionTitle(title) {
    return String(title || 'Séance').replace(/^\s*(?:🔴\s*)?LIVE\s*[|:–-]\s*/i, '').replace(/^\s*🔴\s*/, '');
}

function nextSession() {
    const now = Date.now();
    return (window.upcomingEvents || []).filter(eventVisible).filter(event => !isDiscovered(event))
        .filter(event => calendarSessionState(event, now).key !== 'ended')
        .sort((a, b) => sessionStart(a) - sessionStart(b))[0] || null;
}

function relativeDay(date) {
    const day = new Date(date); day.setHours(0, 0, 0, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const diff = Math.round((day - today) / 86400000);
    if (diff === 0) return 'Aujourd’hui';
    if (diff === 1) return 'Demain';
    const label = date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    return label.charAt(0).toUpperCase() + label.slice(1);
}

function startsIn(event) {
    if (calendarSessionState(event).key === 'live') return 'En direct maintenant';
    const minutes = Math.max(1, Math.round((sessionStart(event) - Date.now()) / 60000));
    if (minutes < 60) return 'Commence dans ' + minutes + ' min';
    if (minutes < 1440) {
        const hours = Math.floor(minutes / 60), rest = minutes % 60;
        return 'Commence dans ' + hours + ' h' + (rest ? ' ' + String(rest).padStart(2, '0') : '');
    }
    const days = Math.round(minutes / 1440);
    return 'Dans ' + days + ' jour' + (days > 1 ? 's' : '');
}

function goToSession(event) {
    const date = sessionStart(event);
    selectedDate = new Date(date); selectedDate.setHours(0, 0, 0, 0);
    currentWeekStart = getWeekStart(date);
    renderCalendar();
}

// Phones: an empty day points to the next session instead of ending the conversation.
function emptyDayState(date) {
    const box = calendarNode('div', 'empty-state-card');
    box.innerHTML = '<i class="fas fa-calendar-day" aria-hidden="true"></i>';
    box.append(calendarNode('p', null, 'Aucune séance prévue ce jour'));
    const next = nextSession();
    if (next && !sameDay(sessionStart(next), date)) {
        const jump = calendarNode('button', 'calendar-next-jump', 'Prochaine séance : ' + relativeDay(sessionStart(next)).toLowerCase() + ' · ' + next.time);
        jump.type = 'button';
        jump.addEventListener('click', () => goToSession(next));
        box.append(jump);
    }
    return box;
}

function renderAgenda(days) {
    const next = nextSession();
    const card = document.getElementById('calendar-next');
    if (card) {
        card.replaceChildren();
        const live = Boolean(next) && calendarSessionState(next).key === 'live';
        card.classList.toggle('is-empty', !next);
        card.classList.toggle('is-live', live);
        card.append(calendarNode('p', 'calendar-next-label', live ? 'En direct' : 'Prochaine séance'));
        if (next) {
            const date = sessionStart(next);
            const course = typeof next.description === 'string' ? next.description : '';
            const meta = [course, Number(next.duration_minutes) > 0 ? next.duration_minutes + ' min' : ''].filter(Boolean).join(' · ');
            card.append(calendarNode('p', 'calendar-next-when', relativeDay(date) + ' · ' + next.time),
                calendarNode('h3', 'calendar-next-title', cleanSessionTitle(next.title)));
            if (meta) card.append(calendarNode('p', 'calendar-next-meta', meta));
            const countdown = calendarNode('p', 'calendar-next-countdown', startsIn(next));
            countdown.id = 'calendar-next-countdown';
            const actions = calendarNode('div', 'calendar-next-actions');
            const open = calendarNode('button', 'calendar-next-open', live ? 'Rejoindre la séance' : 'Voir la séance');
            open.type = 'button';
            open.addEventListener('click', () => openSessionDetails(next, date));
            actions.append(open);
            if (!isDateInWeek(date, currentWeekStart)) {
                const jump = calendarNode('button', 'calendar-next-week', isDateInWeek(date, getWeekStart(new Date())) ? 'Revenir à cette semaine' : 'Voir la semaine');
                jump.type = 'button';
                jump.addEventListener('click', () => goToSession(next));
                actions.append(jump);
            }
            card.append(countdown, actions);
        } else if (discoveredEvents.length) {
            // Nothing joinable yet, but sessions for their class exist: say where they are instead of « nothing ».
            card.append(calendarNode('h3', 'calendar-next-title', 'Aucune séance incluse pour l’instant'),
                calendarNode('p', 'calendar-next-meta', 'Les séances de ta classe sont dans le calendrier : « Gratuite » se réserve, « Premium » s’ouvre avec une offre.'));
        } else {
            card.append(calendarNode('h3', 'calendar-next-title', 'Aucune séance programmée'),
                calendarNode('p', 'calendar-next-meta', 'Les nouvelles séances de tes cours apparaîtront ici et dans tes notifications.'));
        }
    }

    const list = document.getElementById('calendar-agenda-list');
    if (list) {
        list.replaceChildren();
        let total = 0;
        const today = new Date();
        for (const day of days) {
            if (!day.events.length) continue;
            total += day.events.length;
            const item = calendarNode('li', 'calendar-agenda-day' + (sameDay(day.dateObj, today) ? ' is-today' : ''));
            const head = calendarNode('p', 'calendar-agenda-date');
            head.append(calendarNode('span', null, day.dayAbbr), calendarNode('strong', null, String(day.date)));
            const rows = calendarNode('ul', 'calendar-agenda-rows');
            for (const event of [...day.events].sort((a, b) => sessionStart(a) - sessionStart(b))) {
                const state = accessState(event);
                const row = calendarNode('button', 'calendar-agenda-row state-' + state.key + (event.access === 'locked' ? ' is-locked' : '') + (event.reserve_url ? ' is-free-offer' : ''));
                markCourse(row,event);
                row.type = 'button';
                row.dataset.sessionId = event.id || '';
                row.append(calendarNode('span', 'calendar-agenda-time', event.time), calendarNode('span', 'calendar-agenda-title', cleanSessionTitle(event.title)));
                {
                    const label = calendarNode('span', 'calendar-agenda-state', [state.label,event.course?.title].filter(Boolean).join(' · '));
                    if (event.access === 'locked') label.prepend(lockIcon());
                    row.append(label);
                }
                row.addEventListener('click', () => openSessionDetails(event, day.dateObj));
                const li = calendarNode('li');
                li.append(row);
                rows.append(li);
            }
            item.append(head, rows);
            list.append(item);
        }
        if (!total) list.append(calendarNode('li', 'calendar-agenda-empty', 'Aucune séance cette semaine.'));
        const count = document.getElementById('calendar-agenda-count');
        if (count) count.textContent = total ? String(total) : '';
    }

    const overlay = document.getElementById('calendar-empty-week');
    if (overlay) {
        const empty = !days.some(day => day.events.length);
        overlay.hidden = !empty;
        overlay.replaceChildren();
        if (empty) {
            const box = calendarNode('div', 'calendar-empty-card');
            box.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2"/></svg>';
            box.append(calendarNode('p', 'calendar-empty-title', 'Aucune séance cette semaine'));
            if (next && !isDateInWeek(sessionStart(next), currentWeekStart)) {
                box.append(calendarNode('p', 'calendar-empty-text', 'Ta prochaine séance : ' + relativeDay(sessionStart(next)).toLowerCase() + ' à ' + next.time + '.'));
                const jump = calendarNode('button', 'calendar-empty-jump', isDateInWeek(sessionStart(next), getWeekStart(new Date())) ? 'Revenir à cette semaine' : 'Voir la semaine de cette séance');
                jump.type = 'button';
                jump.addEventListener('click', () => goToSession(next));
                box.append(jump);
            } else if (!next) {
                box.append(calendarNode('p', 'calendar-empty-text', 'Aucune séance n’est programmée pour le moment. Les nouvelles séances apparaîtront ici.'));
            }
            overlay.append(box);
        }
    }

    clearInterval(calendarClock);
    calendarClock = setInterval(tickCalendar, 30000);
}

function placeNowLine() {
    const line = document.querySelector('.calendar-now');
    if (!line) return;
    const now = new Date(), minute = now.getHours() * 60 + now.getMinutes();
    line.hidden = minute < calendarTimetableStart || minute > calendarTimetableEnd;
    line.style.setProperty('--now-top', (minute - calendarTimetableStart) * CAL_MINUTE_PX + 'px');
}

function tickCalendar() {
    if (!document.getElementById('calendar-grid')) { clearInterval(calendarClock); return; }
    placeNowLine();
    const next = nextSession(), countdown = document.getElementById('calendar-next-countdown');
    if (countdown && next) countdown.textContent = startsIn(next);
}

// Reuse the existing authorized reminder refresh instead of adding calendar polling.
document.addEventListener('synta:live-sessions',event=>{
 if(!window.calendarDaysData||!Array.isArray(event.detail))return;
 const next=withDiscovered(event.detail.map(calendarEventFromSession));if(calendarRevision(next)===calendarDataRevision)return;
 const scroll=document.querySelector('.week-calendar'),top=scroll?.scrollTop||0;
 const active=document.activeElement,day=active?.closest('[data-day-index]')?.dataset.dayIndex,id=active?.dataset.sessionId;
 window.upcomingEvents=next;renderCalendar();
 if(scroll&&matchMedia('(min-width:1200px)').matches)scroll.scrollTo({top,behavior:'instant'});
 if(id)document.querySelector('.calendar-grid [data-session-id="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});
 else if(day)document.querySelector('[data-day-index="'+CSS.escape(day)+'"] .day-header')?.focus({preventScroll:true});
});
