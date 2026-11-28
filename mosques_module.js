// ==================== СОСТОЯНИЕ МОДУЛЯ МЕЧЕТЕЙ И КИБЛЫ ====================
const MOSQUE_STATE_KEY = 'kazan_mosques_state';
const CUSTOM_MOSQUES_KEY = 'kazan_custom_mosques';

let isMosquesMode = false;
let isDistrictsVisible = false;
let isQiblaMode = false;
let isPickingCustomMosque = false;

let mosqueStatusFilter = 'all'; // all | unvisited | visited | favorites | custom
let mosqueDistrictFilter = 'all'; // all | vakhitovsky | ... | suburbs
let mosqueSortMode = 'nearest'; // nearest | alpha

let currentOpenMosqueId = null;
let editingCustomMosqueId = null;
let pickedCustomCoords = null;

let mosqueClusterer = null;
let districtPolygonsCollection = null;
let qiblaCollection = null;
let lastQiblaBearing = 197.5;

let dismissedProximityIds = new Set();
let activeProximityMosqueId = null;

let mosqueState = loadMosqueState();
let customMosques = loadCustomMosques();

// ==================== ЗАГРУЗКА / СОХРАНЕНИЕ ДАННЫХ ====================
function loadMosqueState() {
    try {
        const raw = JSON.parse(localStorage.getItem(MOSQUE_STATE_KEY));
        if (raw && typeof raw === 'object') {
            return {
                visited: raw.visited || {},
                favorites: raw.favorites || {},
                notes: raw.notes || {}
            };
        }
    } catch (e) {}
    return { visited: {}, favorites: {}, notes: {} };
}

function saveMosqueState() {
    localStorage.setItem(MOSQUE_STATE_KEY, JSON.stringify(mosqueState));
}

function loadCustomMosques() {
    try {
        const raw = JSON.parse(localStorage.getItem(CUSTOM_MOSQUES_KEY));
        if (Array.isArray(raw)) return raw;
    } catch (e) {}
    return [];
}

function saveCustomMosques() {
    localStorage.setItem(CUSTOM_MOSQUES_KEY, JSON.stringify(customMosques));
}

function getAllMosques() {
    const base = typeof KAZAN_MOSQUES !== 'undefined' ? KAZAN_MOSQUES : [];
    return [...base, ...customMosques];
}

function getMosqueById(id) {
    return getAllMosques().find((m) => m.id === id) || null;
}

function isMosqueVisited(id) {
    return Boolean(mosqueState.visited && mosqueState.visited[id]);
}

function isMosqueFavorite(id) {
    return Boolean(mosqueState.favorites && mosqueState.favorites[id]);
}

function getMosqueNote(id) {
    return (mosqueState.notes && mosqueState.notes[id]) || '';
}

function getTodayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function calcDistKm(lat1, lng1, lat2, lng2) {
    if (typeof haversine === 'function') {
        return haversine(lat1, lng1, lat2, lng2);
    }
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lng2 - lng1) * Math.PI / 180;
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

function formatDistanceLabel(km) {
    if (km === null || Number.isNaN(km)) return '--';
    if (km < 1) return `${Math.round(km * 1000)} ${t('m')}`;
    return `${km.toFixed(1)} ${t('km')}`;
}

function getReferenceCoordsForMosques() {
    if (typeof getUserPositionCoords === 'function') {
        return getUserPositionCoords();
    }
    if (typeof myPlacemark !== 'undefined' && myPlacemark) {
        const c = myPlacemark.geometry.getCoordinates();
        if (c && c.length === 2) return c;
    }
    return KAZAN_CENTER;
}

// ==================== ИНИЦИАЛИЗАЦИЯ СЛОЁВ НА КАРТЕ ====================
function initMosquesModule() {
    if (typeof map === 'undefined' || !map) return;

    mosqueClusterer = new ymaps.Clusterer({
        preset: 'islands#invertedDarkGreenClusterIcons',
        clusterIconColor: '#00b894',
        groupByCoordinates: false,
        clusterDisableClickZoom: false,
        clusterOpenBalloonOnClick: false,
        gridSize: 64
    });

    districtPolygonsCollection = new ymaps.GeoObjectCollection();
    qiblaCollection = new ymaps.GeoObjectCollection();

    renderDistrictChips();
    updateMosquesProgressUI();
    renderMosquesStatsBox();
}

// ==================== ВКЛЮЧЕНИЕ / ВЫКЛЮЧЕНИЕ РЕЖИМА МЕЧЕТЕЙ ====================
function toggleMosquesMode(forceState) {
    const nextState = typeof forceState === 'boolean' ? forceState : !isMosquesMode;
    isMosquesMode = nextState;

    const panel = document.getElementById('mosques-panel');
    const toggleBtn = document.getElementById('btn-mosques-toggle');

    if (panel) panel.classList.toggle('hidden', !isMosquesMode);
    if (toggleBtn) toggleBtn.classList.toggle('active', isMosquesMode);
    document.body.classList.toggle('mosques-open', isMosquesMode);

    if (typeof map !== 'undefined' && map) {
        if (isMosquesMode) {
            if (!map.geoObjects.indexOf || map.geoObjects.indexOf(mosqueClusterer) === -1) {
                map.geoObjects.add(mosqueClusterer);
            }
            renderDistrictChips();
            renderMosquesOnMap();
            renderMosquesList();
            updateMosquesProgressUI();
        } else {
            map.geoObjects.remove(mosqueClusterer);
            if (isDistrictsVisible) {
                toggleDistrictPolygons(false);
            }
            if (panel) panel.classList.remove('expanded');
        }
    }
}

function toggleMosquesSheetExpand() {
    const panel = document.getElementById('mosques-panel');
    if (panel) panel.classList.toggle('expanded');
}

// ==================== ФИЛЬТРАЦИЯ И СОРТИРОВКА ====================
function getFilteredMosques() {
    const searchEl = document.getElementById('mosque-search-input');
    const query = searchEl ? searchEl.value.trim().toLowerCase() : '';
    const ref = getReferenceCoordsForMosques();

    let list = getAllMosques().map((m) => ({
        ...m,
        visited: isMosqueVisited(m.id),
        favorite: isMosqueFavorite(m.id),
        note: getMosqueNote(m.id),
        distanceKm: calcDistKm(ref[0], ref[1], m.lat, m.lng)
    }));

    if (mosqueStatusFilter === 'visited') {
        list = list.filter((m) => m.visited);
    } else if (mosqueStatusFilter === 'unvisited') {
        list = list.filter((m) => !m.visited);
    } else if (mosqueStatusFilter === 'favorites') {
        list = list.filter((m) => m.favorite);
    } else if (mosqueStatusFilter === 'custom') {
        list = list.filter((m) => Boolean(m.isCustom));
    }

    if (mosqueDistrictFilter !== 'all') {
        list = list.filter((m) => m.district === mosqueDistrictFilter);
    }

    if (query) {
        list = list.filter((m) =>
            m.name.toLowerCase().includes(query) ||
            (m.address && m.address.toLowerCase().includes(query)) ||
            (m.note && m.note.toLowerCase().includes(query))
        );
    }

    if (mosqueSortMode === 'alpha') {
        list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    } else {
        list.sort((a, b) => a.distanceKm - b.distanceKm);
    }

    return list;
}

function setMosqueStatusFilter(status) {
    mosqueStatusFilter = status;
    document.querySelectorAll('#mosque-status-tabs .chip').forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.status === status);
    });
    renderMosquesOnMap();
    renderMosquesList();
}

function setMosqueDistrictFilter(districtId, flyToDistrict = true) {
    mosqueDistrictFilter = districtId;

    document.querySelectorAll('#district-chips .chip').forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.district === districtId);
    });

    if (isDistrictsVisible) {
        renderDistrictPolygons();
    }

    if (flyToDistrict && typeof map !== 'undefined' && map) {
        if (districtId === 'all') {
            map.setCenter(KAZAN_CENTER, 11, { duration: 400 });
        } else {
            const meta = getDistrictMeta(districtId);
            if (meta) {
                map.setCenter(meta.center, meta.zoom || 12, { duration: 450 });
            }
        }
    }

    renderMosquesOnMap();
    renderMosquesList();
}

function toggleMosqueSort() {
    mosqueSortMode = mosqueSortMode === 'nearest' ? 'alpha' : 'nearest';
    const btn = document.getElementById('btn-mosque-sort');
    if (btn) {
        btn.textContent = mosqueSortMode === 'nearest' ? t('sort_nearest') : t('sort_alpha');
    }
    renderMosquesList();
}

// ==================== ЧИПЫ РАЙОНОВ И ПРОГРЕСС ====================
function renderDistrictChips() {
    const container = document.getElementById('district-chips');
    if (!container || typeof KAZAN_DISTRICTS === 'undefined') return;

    const stats = getMosqueStatsSummary();
    let html = `
        <button class="chip ${mosqueDistrictFilter === 'all' ? 'active' : ''}"
            data-district="all" onclick="setMosqueDistrictFilter('all')">
            ${t('district_all')} (${stats.visitedCount}/${stats.total})
        </button>
    `;

    KAZAN_DISTRICTS.forEach((d) => {
        const dStat = stats.byDistrict[d.id] || { total: 0, visited: 0 };
        html += `
            <button class="chip ${mosqueDistrictFilter === d.id ? 'active' : ''}"
                data-district="${d.id}" onclick="setMosqueDistrictFilter('${d.id}')">
                <span class="district-dot" style="background:${d.color};"></span>
                ${getDistrictLabel(d.id)} (${dStat.visited}/${dStat.total})
            </button>
        `;
    });

    container.innerHTML = html;
}

function getMosqueStatsSummary() {
    const all = getAllMosques();
    const byDistrict = {};

    if (typeof KAZAN_DISTRICTS !== 'undefined') {
        KAZAN_DISTRICTS.forEach((d) => {
            byDistrict[d.id] = { total: 0, visited: 0 };
        });
    }

    let visitedCount = 0;
    all.forEach((m) => {
        const v = isMosqueVisited(m.id);
        if (v) visitedCount++;
        if (!byDistrict[m.district]) byDistrict[m.district] = { total: 0, visited: 0 };
        byDistrict[m.district].total++;
        if (v) byDistrict[m.district].visited++;
    });

    // 7 городских районов Казани (без пригорода) для достижений
    const cityDistrictIds = [
        'vakhitovsky', 'privolzhsky', 'sovetsky',
        'novosavinovsky', 'moskovsky', 'kirovsky', 'aviastroitelny'
    ];
    let visitedCityDistricts = 0;
    let completedDistricts = 0;

    cityDistrictIds.forEach((id) => {
        const d = byDistrict[id];
        if (d && d.visited > 0) visitedCityDistricts++;
        if (d && d.total > 0 && d.visited >= d.total) completedDistricts++;
    });

    const total = all.length;
    const percent = total > 0 ? Math.round((visitedCount / total) * 100) : 0;

    return {
        total,
        visitedCount,
        percent,
        visitedCityDistricts,
        completedDistricts,
        byDistrict
    };
}

function updateMosquesProgressUI() {
    const stats = getMosqueStatsSummary();
    const textEl = document.getElementById('mosques-progress-text');
    const barEl = document.getElementById('mosques-progress-bar');

    if (textEl) {
        textEl.textContent = `${t('visited_progress')}: ${stats.visitedCount} ${t('of')} ${stats.total} (${stats.percent}%)`;
    }
    if (barEl) {
        barEl.style.width = `${stats.percent}%`;
    }

    renderDistrictChips();
    renderMosquesStatsBox();
}

function renderMosquesStatsBox() {
    const box = document.getElementById('mosques-stats-summary');
    if (!box) return;

    const stats = getMosqueStatsSummary();
    let rowsHtml = '';
    if (typeof KAZAN_DISTRICTS !== 'undefined') {
        KAZAN_DISTRICTS.forEach((d) => {
            const ds = stats.byDistrict[d.id] || { total: 0, visited: 0 };
            if (ds.total === 0) return;
            const check = ds.visited >= ds.total ? ' ✅' : '';
            rowsHtml += `
                <div class="district-stat-row">
                    <span><span class="district-dot" style="background:${d.color}; margin-right:5px;"></span>${getDistrictLabel(d.id)}</span>
                    <strong>${ds.visited} / ${ds.total}${check}</strong>
                </div>
            `;
        });
    }

    box.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <strong>🕌 ${t('mosques_title')}</strong>
            <span><strong>${stats.visitedCount}/${stats.total}</strong> (${stats.percent}%)</span>
        </div>
        <div class="mosques-progress-track" style="margin-bottom:8px;">
            <div class="mosques-progress-fill" style="width:${stats.percent}%;"></div>
        </div>
        ${rowsHtml}
    `;
}

// ==================== ОТРИСОВКА МЕЧЕТЕЙ НА КАРТЕ ====================
function getMosqueMarkerStyle(m) {
    const visited = isMosqueVisited(m.id);
    const fav = isMosqueFavorite(m.id);

    if (visited && fav) return { color: '#10b981', glyph: '★' };
    if (visited) return { color: '#10b981', glyph: '✓' };
    if (fav) return { color: '#f59e0b', glyph: '★' };
    if (m.isCustom) return { color: '#a855f7', glyph: '+' };
    return { color: '#06b6d4', glyph: '☪' };
}

function renderMosquesOnMap() {
    if (!mosqueClusterer || !isMosquesMode) return;
    mosqueClusterer.removeAll();

    const filtered = getFilteredMosques();
    const placemarks = filtered.map((m) => {
        const style = getMosqueMarkerStyle(m);
        const pm = new ymaps.Placemark(
            [m.lat, m.lng],
            {
                iconContent: style.glyph,
                hintContent: `${m.name} (${getDistrictLabel(m.district)})`
            },
            {
                preset: 'islands#circleIcon',
                iconColor: style.color
            }
        );

        pm.events.add('click', () => {
            openMosqueModal(m.id);
        });

        return pm;
    });

    mosqueClusterer.add(placemarks);
}

// ==================== ОТРИСОВКА СПИСКА МЕЧЕТЕЙ ====================
function renderMosquesList() {
    const listEl = document.getElementById('mosques-list');
    const countEl = document.getElementById('mosques-shown-count');
    if (!listEl) return;

    const items = getFilteredMosques();
    if (countEl) {
        countEl.textContent = `${t('found')}: ${items.length}`;
    }

    if (items.length === 0) {
        listEl.innerHTML = `<div style="text-align:center; padding:24px 12px; color:var(--text-muted);">Ничего не найдено по выбранным фильтрам</div>`;
        return;
    }

    listEl.innerHTML = '';
    items.forEach((m) => {
        const districtMeta = getDistrictMeta(m.district);
        const card = document.createElement('div');
        card.className = 'mosque-item';
        if (m.visited) card.classList.add('is-visited');
        else if (m.favorite) card.classList.add('is-favorite');
        else if (m.isCustom) card.classList.add('is-custom');

        const statusIcons = [
            m.visited ? '✅' : '',
            m.favorite ? '⭐' : '',
            m.isCustom ? '🟣' : ''
        ].filter(Boolean).join(' ');

        const safeName = escapeHtmlStr(m.name);
        const safeAddr = escapeHtmlStr(m.address || '');
        const safeNote = m.note ? `<div class="mosque-note-preview">📝 ${escapeHtmlStr(m.note)}</div>` : '';

        card.innerHTML = `
            <div class="mosque-item-top">
                <div class="mosque-item-name">${statusIcons ? statusIcons + ' ' : ''}${safeName}</div>
                <div class="mosque-item-dist">${formatDistanceLabel(m.distanceKm)}</div>
            </div>
            <div class="mosque-item-meta">
                <span class="district-dot" style="background:${districtMeta.color}; margin-right:4px;"></span>
                ${getDistrictLabel(m.district)}${safeAddr ? ' · ' + safeAddr : ''}
            </div>
            ${safeNote}
            <div class="mosque-item-actions">
                <button class="mosque-mini-btn" data-act="route">🧭 Маршрут</button>
                <button class="mosque-mini-btn ${m.visited ? 'active' : ''}" data-act="visited">${m.visited ? '✅ Был' : '○ Был'}</button>
                <button class="mosque-mini-btn ${m.favorite ? 'active-fav' : ''}" data-act="fav">${m.favorite ? '⭐' : '☆'}</button>
                <button class="mosque-mini-btn" data-act="card">📝</button>
            </div>
        `;

        card.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-act]');
            if (!btn) {
                focusOnMosque(m.id, false);
                return;
            }
            e.stopPropagation();
            const act = btn.dataset.act;
            if (act === 'route') {
                if (typeof routeFromMeTo === 'function') {
                    routeFromMeTo(m.lat, m.lng, m.name);
                }
            } else if (act === 'visited') {
                toggleMosqueVisitedById(m.id);
            } else if (act === 'fav') {
                toggleMosqueFavoriteById(m.id);
            } else if (act === 'card') {
                openMosqueModal(m.id);
            }
        });

        listEl.appendChild(card);
    });
}

function focusOnMosque(mosqueId, openCard = false) {
    const m = getMosqueById(mosqueId);
    if (!m || typeof map === 'undefined' || !map) return;

    map.setCenter([m.lat, m.lng], 16, { duration: 450 });

    // На телефоне сворачиваем шторку, чтобы было видно точку на карте
    const panel = document.getElementById('mosques-panel');
    if (panel && window.innerWidth < 900) {
        panel.classList.remove('expanded');
    }

    if (openCard) {
        openMosqueModal(m.id);
    }
}

// ==================== БЛИЖАЙШАЯ НЕПОСЕЩЁННАЯ МЕЧЕТЬ ====================
function findNearestUnvisitedMosque() {
    const ref = getReferenceCoordsForMosques();
    const unvisited = getAllMosques()
        .filter((m) => !isMosqueVisited(m.id))
        .map((m) => ({ ...m, distanceKm: calcDistKm(ref[0], ref[1], m.lat, m.lng) }))
        .sort((a, b) => a.distanceKm - b.distanceKm);

    if (unvisited.length === 0) {
        showToast('🎉 Ты уже посетил все мечети в базе!');
        return;
    }

    const nearest = unvisited[0];
    focusOnMosque(nearest.id, true);
    showToast(`🎯 Ближайшая новая: ${nearest.name} (${formatDistanceLabel(nearest.distanceKm)})`);
}

// ==================== ПОДСВЕТКА ГРАНИЦ РАЙОНОВ КАЗАНИ ====================
function toggleDistrictPolygons(forceState) {
    const nextState = typeof forceState === 'boolean' ? forceState : !isDistrictsVisible;
    isDistrictsVisible = nextState;

    const btn = document.getElementById('btn-districts-toggle');
    if (btn) btn.classList.toggle('active', isDistrictsVisible);

    if (typeof map === 'undefined' || !map || !districtPolygonsCollection) return;

    if (isDistrictsVisible) {
        renderDistrictPolygons();
        if (!map.geoObjects.indexOf || map.geoObjects.indexOf(districtPolygonsCollection) === -1) {
            map.geoObjects.add(districtPolygonsCollection);
        }
        showToast('🗺️ Подсветка районов Казани включена');
    } else {
        districtPolygonsCollection.removeAll();
        map.geoObjects.remove(districtPolygonsCollection);
    }
}

function renderDistrictPolygons() {
    if (!districtPolygonsCollection || typeof KAZAN_DISTRICTS === 'undefined') return;
    districtPolygonsCollection.removeAll();

    const stats = getMosqueStatsSummary();

    KAZAN_DISTRICTS.forEach((d) => {
        // Большой прямоугольник пригорода рисуем только если выбран именно «Пригород»
        if (d.id === 'suburbs' && mosqueDistrictFilter !== 'suburbs') return;

        const isSelected = mosqueDistrictFilter === d.id;
        const isDimmed = mosqueDistrictFilter !== 'all' && !isSelected;
        const ds = stats.byDistrict[d.id] || { total: 0, visited: 0 };

        const poly = new ymaps.Polygon(
            [d.polygon],
            {
                hintContent: `${getDistrictLabel(d.id)}: посещено ${ds.visited} из ${ds.total}`
            },
            {
                fillColor: d.fillColor,
                fillOpacity: isSelected ? 0.5 : isDimmed ? 0.08 : 0.28,
                strokeColor: d.color,
                strokeOpacity: isSelected ? 1 : isDimmed ? 0.3 : 0.85,
                strokeWidth: isSelected ? 4 : 2,
                strokeStyle: d.id === 'suburbs' ? 'dash' : 'solid'
            }
        );

        poly.events.add('click', () => {
            if (isRoutingMode || isSettingManualStart || isPickingCustomMosque) return;
            setMosqueDistrictFilter(mosqueDistrictFilter === d.id ? 'all' : d.id, true);
        });

        districtPolygonsCollection.add(poly);
    });
}

// ==================== КАРТОЧКА МЕЧЕТИ (ЗАМЕТКИ, ПОСЕЩЕНИЕ, ИЗБРАННОЕ) ====================
function openMosqueModal(mosqueId) {
    const m = getMosqueById(mosqueId);
    if (!m) return;

    currentOpenMosqueId = mosqueId;
    const modal = document.getElementById('mosque-modal');
    if (!modal) return;

    const districtMeta = getDistrictMeta(m.district);
    const ref = getReferenceCoordsForMosques();
    const distKm = calcDistKm(ref[0], ref[1], m.lat, m.lng);
    const visited = isMosqueVisited(m.id);
    const fav = isMosqueFavorite(m.id);

    const badge = document.getElementById('mosque-modal-district');
    if (badge) {
        badge.textContent = getDistrictLabel(m.district);
        badge.style.background = districtMeta.fillColor;
        badge.style.border = `1px solid ${districtMeta.color}`;
    }

    document.getElementById('mosque-modal-name').textContent = m.name;
    document.getElementById('mosque-modal-address').textContent = m.address || 'Адрес не указан';
    document.getElementById('mosque-modal-distance').textContent = `Расстояние от тебя: ${formatDistanceLabel(distKm)}`;

    const visitedBtn = document.getElementById('btn-mosque-visited');
    const favBtn = document.getElementById('btn-mosque-favorite');
    if (visitedBtn) {
        visitedBtn.classList.toggle('active-visited', visited);
        visitedBtn.textContent = visited ? '✅ Посещена' : '○ Отметить визит';
    }
    if (favBtn) {
        favBtn.classList.toggle('active-fav', fav);
        favBtn.textContent = fav ? '⭐ В избранном' : '☆ В избранное';
    }

    const dateRow = document.getElementById('mosque-visit-date-row');
    const dateInput = document.getElementById('mosque-visit-date');
    if (dateRow && dateInput) {
        dateRow.classList.toggle('hidden', !visited);
        dateInput.value = visited && mosqueState.visited[m.id]?.date ? mosqueState.visited[m.id].date : getTodayISO();
    }

    const noteInput = document.getElementById('mosque-note-input');
    if (noteInput) noteInput.value = getMosqueNote(m.id);

    const editBtn = document.getElementById('btn-edit-custom-mosque');
    const delBtn = document.getElementById('btn-delete-custom-mosque');
    if (editBtn) editBtn.classList.toggle('hidden', !m.isCustom);
    if (delBtn) delBtn.classList.toggle('hidden', !m.isCustom);

    modal.classList.remove('hidden');
}

function closeMosqueModal() {
    const modal = document.getElementById('mosque-modal');
    if (modal) modal.classList.add('hidden');
    currentOpenMosqueId = null;
}

function toggleMosqueVisitedById(id) {
    if (isMosqueVisited(id)) {
        delete mosqueState.visited[id];
        showToast('Отметка посещения снята');
    } else {
        mosqueState.visited[id] = { date: getTodayISO() };
        showToast('✅ Мечеть отмечена как посещённая!');
    }
    saveMosqueState();
    updateMosquesProgressUI();
    renderMosquesOnMap();
    renderMosquesList();
}

function toggleMosqueFavoriteById(id) {
    if (isMosqueFavorite(id)) {
        delete mosqueState.favorites[id];
        showToast('Убрано из избранного');
    } else {
        mosqueState.favorites[id] = true;
        showToast('⭐ Добавлено в избранное');
    }
    saveMosqueState();
    renderMosquesOnMap();
    renderMosquesList();
}

function toggleCurrentMosqueVisited() {
    if (!currentOpenMosqueId) return;
    toggleMosqueVisitedById(currentOpenMosqueId);
    openMosqueModal(currentOpenMosqueId);
}

function toggleCurrentMosqueFavorite() {
    if (!currentOpenMosqueId) return;
    toggleMosqueFavoriteById(currentOpenMosqueId);
    openMosqueModal(currentOpenMosqueId);
}

function saveCurrentMosqueVisitDate() {
    if (!currentOpenMosqueId || !isMosqueVisited(currentOpenMosqueId)) return;
    const dateInput = document.getElementById('mosque-visit-date');
    if (dateInput && dateInput.value) {
        mosqueState.visited[currentOpenMosqueId] = { date: dateInput.value };
        saveMosqueState();
        showToast('Дата визита обновлена');
    }
}

function saveCurrentMosqueNote() {
    if (!currentOpenMosqueId) return;
    const noteInput = document.getElementById('mosque-note-input');
    const text = noteInput ? noteInput.value.trim() : '';

    if (text) {
        mosqueState.notes[currentOpenMosqueId] = text;
    } else {
        delete mosqueState.notes[currentOpenMosqueId];
    }

    saveMosqueState();
    renderMosquesList();
    showToast('💾 Заметка сохранена');
}

function routeToCurrentMosque() {
    if (!currentOpenMosqueId) return;
    const m = getMosqueById(currentOpenMosqueId);
    if (!m) return;
    closeMosqueModal();
    if (typeof routeFromMeTo === 'function') {
        routeFromMeTo(m.lat, m.lng, m.name);
    }
}

// ==================== ДОБАВЛЕНИЕ / РЕДАКТИРОВАНИЕ СВОЕЙ МЕЧЕТИ ====================
function openAddMosqueModal(editId = null) {
    editingCustomMosqueId = editId;
    const modal = document.getElementById('add-mosque-modal');
    if (!modal) return;

    const titleEl = document.getElementById('add-mosque-modal-title');
    const nameInput = document.getElementById('custom-mosque-name');
    const addrInput = document.getElementById('custom-mosque-address');
    const distSelect = document.getElementById('custom-mosque-district');
    const noteInput = document.getElementById('custom-mosque-note');
    const visitedCb = document.getElementById('custom-mosque-visited');
    const coordsEl = document.getElementById('custom-mosque-coords');

    if (editId) {
        const m = customMosques.find((x) => x.id === editId);
        if (!m) return;
        titleEl.textContent = '✏️ Редактировать мечеть';
        pickedCustomCoords = [m.lat, m.lng];
        coordsEl.textContent = `${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}`;
        nameInput.value = m.name || '';
        addrInput.value = m.address || '';
        distSelect.value = m.district || 'vakhitovsky';
        noteInput.value = getMosqueNote(m.id);
        visitedCb.checked = isMosqueVisited(m.id);
    } else {
        titleEl.textContent = '➕ Новая мечеть';
        const center = typeof map !== 'undefined' && map ? map.getCenter() : KAZAN_CENTER;
        pickedCustomCoords = [center[0], center[1]];
        coordsEl.textContent = `${center[0].toFixed(5)}, ${center[1].toFixed(5)} (центр карты)`;
        nameInput.value = '';
        addrInput.value = '';
        distSelect.value = mosqueDistrictFilter !== 'all' ? mosqueDistrictFilter : 'vakhitovsky';
        noteInput.value = '';
        visitedCb.checked = false;
    }

    modal.classList.remove('hidden');
}

function closeAddMosqueModal() {
    const modal = document.getElementById('add-mosque-modal');
    if (modal) modal.classList.add('hidden');
    isPickingCustomMosque = false;
    editingCustomMosqueId = null;
}

function startPickCustomMosqueOnMap() {
    const modal = document.getElementById('add-mosque-modal');
    if (modal) modal.classList.add('hidden');

    isPickingCustomMosque = true;
    showToast('Кликни по карте в нужном месте, чтобы поставить точку мечети');
}

function handleCustomMosquePickMapClick(coords) {
    if (!isPickingCustomMosque) return false;

    isPickingCustomMosque = false;
    pickedCustomCoords = [coords[0], coords[1]];

    const coordsEl = document.getElementById('custom-mosque-coords');
    if (coordsEl) {
        coordsEl.textContent = `${coords[0].toFixed(5)}, ${coords[1].toFixed(5)}`;
    }

    // Автоматически подсказываем адрес по кликнутой точке, если поле адреса пустое
    const addrInput = document.getElementById('custom-mosque-address');
    if (addrInput && !addrInput.value.trim() && typeof ymaps !== 'undefined') {
        ymaps.geocode(coords).then((res) => {
            const first = res.geoObjects.get(0);
            if (first) {
                const line = first.getThoroughfare()
                    ? `${first.getThoroughfare()}${first.getPremiseNumber() ? ', ' + first.getPremiseNumber() : ''}`
                    : first.getAddressLine();
                if (line && !addrInput.value.trim()) {
                    addrInput.value = line;
                }
            }
        }).catch(() => {});
    }

    const modal = document.getElementById('add-mosque-modal');
    if (modal) modal.classList.remove('hidden');
    showToast('📍 Точка на карте выбрана');
    return true;
}

function saveCustomMosque() {
    const name = document.getElementById('custom-mosque-name').value.trim();
    const address = document.getElementById('custom-mosque-address').value.trim();
    const district = document.getElementById('custom-mosque-district').value;
    const note = document.getElementById('custom-mosque-note').value.trim();
    const visited = document.getElementById('custom-mosque-visited').checked;

    if (!name) {
        showToast('Введи название мечети');
        return;
    }
    if (!pickedCustomCoords || pickedCustomCoords.length !== 2) {
        showToast('Укажи координаты на карте');
        return;
    }

    let id = editingCustomMosqueId;
    if (id) {
        const idx = customMosques.findIndex((m) => m.id === id);
        if (idx !== -1) {
            customMosques[idx] = {
                ...customMosques[idx],
                name,
                address,
                district,
                lat: pickedCustomCoords[0],
                lng: pickedCustomCoords[1]
            };
        }
    } else {
        id = 'custom_' + Date.now();
        customMosques.push({
            id,
            name,
            address,
            district,
            lat: pickedCustomCoords[0],
            lng: pickedCustomCoords[1],
            isCustom: true
        });
    }

    if (visited) {
        mosqueState.visited[id] = mosqueState.visited[id] || { date: getTodayISO() };
    } else {
        delete mosqueState.visited[id];
    }

    if (note) {
        mosqueState.notes[id] = note;
    } else {
        delete mosqueState.notes[id];
    }

    saveCustomMosques();
    saveMosqueState();
    closeAddMosqueModal();

    if (!isMosquesMode) {
        toggleMosquesMode(true);
    } else {
        updateMosquesProgressUI();
        renderMosquesOnMap();
        renderMosquesList();
    }

    focusOnMosque(id, false);
    showToast('✅ Мечеть сохранена на карте!');
}

function editCurrentCustomMosque() {
    if (!currentOpenMosqueId) return;
    const id = currentOpenMosqueId;
    closeMosqueModal();
    openAddMosqueModal(id);
}

function deleteCurrentCustomMosque() {
    if (!currentOpenMosqueId) return;
    const m = customMosques.find((x) => x.id === currentOpenMosqueId);
    if (!m) return;

    if (!confirm(`Удалить добавленную мечеть «${m.name}»?`)) return;

    customMosques = customMosques.filter((x) => x.id !== m.id);
    delete mosqueState.visited[m.id];
    delete mosqueState.favorites[m.id];
    delete mosqueState.notes[m.id];

    saveCustomMosques();
    saveMosqueState();
    closeMosqueModal();
    updateMosquesProgressUI();
    renderMosquesOnMap();
    renderMosquesList();
    showToast('🗑️ Мечеть удалена');
}

// ==================== ТИХОЕ УВЕДОМЛЕНИЕ ПРИ ПРИБЛИЖЕНИИ К МЕЧЕТИ ====================
function checkNearbyUnvisitedMosque(lat, lng) {
    const nearby = getAllMosques()
        .filter((m) => !isMosqueVisited(m.id) && !dismissedProximityIds.has(m.id))
        .map((m) => ({ ...m, distKm: calcDistKm(lat, lng, m.lat, m.lng) }))
        .filter((m) => m.distKm <= 0.12) // в радиусе 120 метров
        .sort((a, b) => a.distKm - b.distKm)[0];

    if (!nearby || activeProximityMosqueId === nearby.id) return;

    activeProximityMosqueId = nearby.id;
    const banner = document.getElementById('proximity-banner');
    const msg = document.getElementById('proximity-message');
    const markBtn = document.getElementById('proximity-mark-btn');

    if (msg) {
        msg.textContent = `Ты рядом: ${nearby.name} (${Math.round(nearby.distKm * 1000)} м)`;
    }
    if (markBtn) {
        markBtn.onclick = () => {
            toggleMosqueVisitedById(nearby.id);
            dismissedProximityIds.add(nearby.id);
            dismissProximityBanner();
        };
    }
    if (banner) {
        banner.classList.remove('hidden');
    }
}

function dismissProximityBanner() {
    if (activeProximityMosqueId) {
        dismissedProximityIds.add(activeProximityMosqueId);
        activeProximityMosqueId = null;
    }
    const banner = document.getElementById('proximity-banner');
    if (banner) banner.classList.add('hidden');
}

// ==================== НАПРАВЛЕНИЕ КИБЛЫ (КАРТА + КОМПАС) ====================
function calculateQiblaBearing(lat, lng) {
    const phi1 = (lat * Math.PI) / 180;
    const phi2 = (KAABA_COORDS[0] * Math.PI) / 180;
    const dLambda = ((KAABA_COORDS[1] - lng) * Math.PI) / 180;

    const y = Math.sin(dLambda) * Math.cos(phi2);
    const x =
        Math.cos(phi1) * Math.sin(phi2) -
        Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

    const theta = (Math.atan2(y, x) * 180) / Math.PI;
    return (theta + 360) % 360;
}

function destinationPointByBearing(lat, lng, bearingDeg, distanceKm) {
    const R = 6371;
    const d = distanceKm / R;
    const brng = (bearingDeg * Math.PI) / 180;
    const lat1 = (lat * Math.PI) / 180;
    const lng1 = (lng * Math.PI) / 180;

    const lat2 = Math.asin(
        Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng)
    );
    const lng2 =
        lng1 +
        Math.atan2(
            Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
            Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
        );

    return [(lat2 * 180) / Math.PI, (lng2 * 180) / Math.PI];
}

function getCardinalRu(deg) {
    const dirs = ['С', 'ССВ', 'СВ', 'ВСВ', 'В', 'ВЮВ', 'ЮВ', 'ЮЮВ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
    return dirs[Math.round(deg / 22.5) % 16];
}

function toggleQiblaMode(forceState) {
    const nextState = typeof forceState === 'boolean' ? forceState : !isQiblaMode;
    isQiblaMode = nextState;

    const hud = document.getElementById('qibla-hud');
    const btn = document.getElementById('btn-qibla-toggle');

    if (hud) hud.classList.toggle('hidden', !isQiblaMode);
    if (btn) btn.classList.toggle('active', isQiblaMode);

    if (typeof map === 'undefined' || !map || !qiblaCollection) return;

    if (isQiblaMode) {
        if (!map.geoObjects.indexOf || map.geoObjects.indexOf(qiblaCollection) === -1) {
            map.geoObjects.add(qiblaCollection);
        }
        updateQiblaLine(true);
    } else {
        qiblaCollection.removeAll();
        map.geoObjects.remove(qiblaCollection);
    }
}

function updateQiblaLine(centerMap = false) {
    if (!isQiblaMode || !qiblaCollection) return;

    const [lat, lng] = getReferenceCoordsForMosques();
    const bearing = calculateQiblaBearing(lat, lng);
    lastQiblaBearing = bearing;

    const endPoint = destinationPointByBearing(lat, lng, bearing, 4.5);
    const labelPoint = destinationPointByBearing(lat, lng, bearing, 0.55);

    qiblaCollection.removeAll();

    // Подложка луча для контраста на светлой и тёмной карте
    const glowLine = new ymaps.Polyline([[lat, lng], endPoint], {}, {
        strokeColor: '#00f5a0',
        strokeWidth: 7,
        strokeOpacity: 0.3
    });

    const mainLine = new ymaps.Polyline([[lat, lng], endPoint], {}, {
        strokeColor: '#fbbf24',
        strokeWidth: 3,
        strokeStyle: 'shortdash',
        strokeOpacity: 0.95
    });

    const kaabaMark = new ymaps.Placemark(
        labelPoint,
        {
            iconContent: `🕋 Кибла ${Math.round(bearing)}°`
        },
        {
            preset: 'islands#darkGreenStretchyIcon'
        }
    );

    qiblaCollection.add(glowLine);
    qiblaCollection.add(mainLine);
    qiblaCollection.add(kaabaMark);

    const bearingInfo = document.getElementById('qibla-bearing-info');
    if (bearingInfo) {
        bearingInfo.textContent = `Азимут: ${bearing.toFixed(1)}° (${getCardinalRu(bearing)}) · линия показана на карте`;
    }

    if (centerMap && typeof map !== 'undefined' && map) {
        map.setCenter([lat, lng], Math.max(map.getZoom(), 15), { duration: 400 });
    }
}

// Обновление живого компаса Киблы при наличии датчика ориентации на смартфоне
function updateQiblaCompassHeading(deviceHeading) {
    if (!isQiblaMode || typeof deviceHeading !== 'number') return;

    const liveBox = document.getElementById('qibla-live-compass');
    const arrow = document.getElementById('qibla-arrow');
    const ring = document.getElementById('qibla-arrow-ring');
    const statusText = document.getElementById('qibla-status-text');

    if (liveBox) liveBox.classList.remove('hidden');

    const diff = ((lastQiblaBearing - deviceHeading + 540) % 360) - 180;
    const isAligned = Math.abs(diff) <= 8;

    if (arrow) arrow.style.transform = `rotate(${diff}deg)`;
    if (ring) ring.classList.toggle('aligned', isAligned);
    if (statusText) {
        if (isAligned) {
            statusText.textContent = '✅ Точно на Киблу!';
        } else if (diff > 0) {
            statusText.textContent = `Поверни вправо на ${Math.round(diff)}°`;
        } else {
            statusText.textContent = `Поверни влево на ${Math.round(Math.abs(diff))}°`;
        }
    }
}

// ==================== БЭКАП И ОБНОВЛЕНИЕ ПРИ СМЕНЕ ЯЗЫКА / ПОЗИЦИИ ====================
function getMosqueBackupData() {
    return {
        mosqueState,
        customMosques
    };
}

function restoreMosqueBackupData(data) {
    if (data && data.mosqueState) {
        mosqueState = {
            visited: data.mosqueState.visited || {},
            favorites: data.mosqueState.favorites || {},
            notes: data.mosqueState.notes || {}
        };
        saveMosqueState();
    }
    if (data && Array.isArray(data.customMosques)) {
        customMosques = data.customMosques;
        saveCustomMosques();
    }
}

function refreshMosquesOnLocationOrLang() {
    const sortBtn = document.getElementById('btn-mosque-sort');
    if (sortBtn) {
        sortBtn.textContent = mosqueSortMode === 'nearest' ? t('sort_nearest') : t('sort_alpha');
    }
    updateMosquesProgressUI();
    if (isMosquesMode) {
        renderMosquesList();
        renderMosquesOnMap();
        if (isDistrictsVisible) renderDistrictPolygons();
    }
    if (isQiblaMode) {
        updateQiblaLine(false);
    }
}

// Глобальная регистрация
window.initMosquesModule = initMosquesModule;
window.toggleMosquesMode = toggleMosquesMode;
window.toggleMosquesSheetExpand = toggleMosquesSheetExpand;
window.setMosqueStatusFilter = setMosqueStatusFilter;
window.setMosqueDistrictFilter = setMosqueDistrictFilter;
window.toggleMosqueSort = toggleMosqueSort;
window.renderMosquesList = renderMosquesList;
window.focusOnMosque = focusOnMosque;
window.findNearestUnvisitedMosque = findNearestUnvisitedMosque;
window.toggleDistrictPolygons = toggleDistrictPolygons;
window.openMosqueModal = openMosqueModal;
window.closeMosqueModal = closeMosqueModal;
window.toggleCurrentMosqueVisited = toggleCurrentMosqueVisited;
window.toggleCurrentMosqueFavorite = toggleCurrentMosqueFavorite;
window.saveCurrentMosqueVisitDate = saveCurrentMosqueVisitDate;
window.saveCurrentMosqueNote = saveCurrentMosqueNote;
window.routeToCurrentMosque = routeToCurrentMosque;
window.openAddMosqueModal = openAddMosqueModal;
window.closeAddMosqueModal = closeAddMosqueModal;
window.startPickCustomMosqueOnMap = startPickCustomMosqueOnMap;
window.handleCustomMosquePickMapClick = handleCustomMosquePickMapClick;
window.saveCustomMosque = saveCustomMosque;
window.editCurrentCustomMosque = editCurrentCustomMosque;
window.deleteCurrentCustomMosque = deleteCurrentCustomMosque;
window.checkNearbyUnvisitedMosque = checkNearbyUnvisitedMosque;
window.dismissProximityBanner = dismissProximityBanner;
window.toggleQiblaMode = toggleQiblaMode;
window.updateQiblaLine = updateQiblaLine;
window.updateQiblaCompassHeading = updateQiblaCompassHeading;
window.getMosqueStatsSummary = getMosqueStatsSummary;
window.getMosqueBackupData = getMosqueBackupData;
window.restoreMosqueBackupData = restoreMosqueBackupData;
window.refreshMosquesOnLocationOrLang = refreshMosquesOnLocationOrLang;
window.getAllMosques = getAllMosques;
