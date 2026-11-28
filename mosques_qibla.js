// ==================== МОДУЛЬ МЕЧЕТЕЙ, КИБЛЫ ДО МЕККИ И ПЛАВНОГО КОМПАСА ====================
window.KN = window.KN || {};

const KNMosques = (() => {
    const STATE_KEY = 'kazan_mosques_state';
    const CUSTOM_KEY = 'kazan_custom_mosques';
    const OVERRIDES_KEY = 'kazan_mosque_overrides';

    let mapRef = null;
    let mosqueClusterer = null;
    let districtCollection = null;
    let qiblaCollection = null;

    let isMosquesVisible = false;
    let isDistrictsVisible = false;
    let isQiblaVisible = false;

    let statusFilter = 'all';   // all | unvisited | visited | favorites | custom
    let districtFilter = 'all'; // all | vakhitovsky | ... | suburbs
    let sortMode = 'nearest';   // nearest | alpha

    let currentModalId = null;
    let editingCustomId = null;
    let pickedCoords = null;
    let pickIntent = null; // null | 'custom_mosque' | 'relocate_mosque'
    let relocatingMosqueId = null;

    let mosqueState = { visited: {}, favorites: {}, notes: {} };
    let customMosques = [];
    let coordOverrides = {}; // { [mosqueId]: { lat, lng, district } }

    let dismissedProximityIds = new Set();
    let activeProximityId = null;

    // Состояние плавного компаса и Киблы
    let lastQiblaBearing = 197.5;
    let lastQiblaDistanceKm = 3920;
    let compassInitialized = false;
    let preferredOrientationEvent = null;
    let smoothSin = null;
    let smoothCos = null;
    let smoothedHeading = 0;
    let compassRafPending = false;
    let wasQiblaAligned = false;
    let lastQiblaChimeTs = 0;

    // ==================== ЗАГРУЗКА / СОХРАНЕНИЕ ====================
    function loadAllSavedState() {
        const st = KN.Storage.get(STATE_KEY, null);
        if (st && typeof st === 'object') {
            mosqueState = {
                visited: st.visited || {},
                favorites: st.favorites || {},
                notes: st.notes || {}
            };
        } else {
            mosqueState = { visited: {}, favorites: {}, notes: {} };
        }

        const custom = KN.Storage.get(CUSTOM_KEY, []);
        customMosques = Array.isArray(custom) ? custom : [];

        const ov = KN.Storage.get(OVERRIDES_KEY, {});
        coordOverrides = ov && typeof ov === 'object' ? ov : {};
    }

    function persistState() {
        KN.Storage.set(STATE_KEY, mosqueState);
    }

    function persistCustom() {
        KN.Storage.set(CUSTOM_KEY, customMosques);
    }

    function persistOverrides() {
        KN.Storage.set(OVERRIDES_KEY, coordOverrides);
    }

    function getAll() {
        const base = KN.DataLayers ? KN.DataLayers.getBaseMosques() : [];
        const combined = [...base, ...customMosques];

        return combined.map((m) => {
            const ov = coordOverrides[m.id];
            if (!ov) return m;
            return {
                ...m,
                lat: ov.lat,
                lng: ov.lng,
                district: ov.district || m.district
            };
        });
    }

    function getById(id) {
        return getAll().find((m) => m.id === id) || null;
    }

    function isVisited(id) {
        return Boolean(mosqueState.visited && mosqueState.visited[id]);
    }

    function isFavorite(id) {
        return Boolean(mosqueState.favorites && mosqueState.favorites[id]);
    }

    function getNote(id) {
        return (mosqueState.notes && mosqueState.notes[id]) || '';
    }

    function getTodayISO() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function getRefCoords() {
        if (typeof KN.getUserCoords === 'function') return KN.getUserCoords();
        return KN.KAZAN_CENTER || [55.7961, 49.1064];
    }

    function distKm(lat1, lng1, lat2, lng2) {
        const R = 6371;
        const dLat = ((lat2 - lat1) * Math.PI) / 180;
        const dLon = ((lng2 - lng1) * Math.PI) / 180;
        const a =
            Math.sin(dLat / 2) ** 2 +
            Math.cos((lat1 * Math.PI) / 180) *
            Math.cos((lat2 * Math.PI) / 180) *
            Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(a));
    }

    function formatDist(km) {
        if (km === null || Number.isNaN(km)) return '--';
        if (km < 1) return `${Math.round(km * 1000)} ${KN.I18n.t('m')}`;
        return `${km.toFixed(1)} ${KN.I18n.t('km')}`;
    }

    // ==================== СТАТИСТИКА И ПРОГРЕСС ====================
    function getStatsSummary() {
        const all = getAll();
        const byDistrict = {};
        (KN.KAZAN_DISTRICTS || []).forEach((d) => {
            byDistrict[d.id] = { total: 0, visited: 0 };
        });

        let visitedCount = 0;
        all.forEach((m) => {
            const v = isVisited(m.id);
            if (v) visitedCount++;
            if (!byDistrict[m.district]) byDistrict[m.district] = { total: 0, visited: 0 };
            byDistrict[m.district].total++;
            if (v) byDistrict[m.district].visited++;
        });

        const cityDistricts = [
            'vakhitovsky', 'privolzhsky', 'sovetsky',
            'novosavinovsky', 'moskovsky', 'kirovsky', 'aviastroitelny'
        ];
        let visitedCityDistricts = 0;
        let completedDistricts = 0;

        cityDistricts.forEach((id) => {
            const ds = byDistrict[id];
            if (ds && ds.visited > 0) visitedCityDistricts++;
            if (ds && ds.total > 0 && ds.visited >= ds.total) completedDistricts++;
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

    function updateProgressUI() {
        const stats = getStatsSummary();
        const textEl = document.getElementById('mosques-progress-text');
        const barEl = document.getElementById('mosques-progress-bar');

        if (textEl) {
            const meta = KN.DataLayers ? KN.DataLayers.getLastSyncMeta() : null;
            const sourceTag = meta && !meta.isFallback ? 'OSM' : 'резерв';
            textEl.textContent = `${KN.I18n.t('visited_progress')}: ${stats.visitedCount} ${KN.I18n.t('of')} ${stats.total} (${stats.percent}%) · ${sourceTag}`;
        }
        if (barEl) {
            barEl.style.width = `${stats.percent}%`;
        }

        renderDistrictChips();
    }

    function renderDistrictChips() {
        const container = document.getElementById('district-chips');
        if (!container || !KN.KAZAN_DISTRICTS) return;

        const stats = getStatsSummary();
        let html = `
            <button class="chip ${districtFilter === 'all' ? 'active' : ''}"
                data-district="all" onclick="KN.Mosques.setDistrictFilter('all')">
                ${KN.I18n.t('district_all')} (${stats.visitedCount}/${stats.total})
            </button>
        `;

        KN.KAZAN_DISTRICTS.forEach((d) => {
            const ds = stats.byDistrict[d.id] || { total: 0, visited: 0 };
            html += `
                <button class="chip ${districtFilter === d.id ? 'active' : ''}"
                    data-district="${d.id}" onclick="KN.Mosques.setDistrictFilter('${d.id}')">
                    <span class="district-dot" style="background:${d.color};"></span>
                    ${KN.I18n.getDistrictLabel(d.id)} (${ds.visited}/${ds.total})
                </button>
            `;
        });

        container.innerHTML = html;
    }

    // ==================== ВКЛЮЧЕНИЕ / ВЫКЛЮЧЕНИЕ СЛОЯ МЕЧЕТЕЙ ====================
    function toggle(forceState, openPanel = true) {
        const next = typeof forceState === 'boolean' ? forceState : !isMosquesVisible;
        isMosquesVisible = next;

        if (KN.DataLayers) {
            KN.DataLayers.setMosquesLayerIndicator(isMosquesVisible);
        }

        if (mapRef && mosqueClusterer) {
            if (isMosquesVisible) {
                if (mapRef.geoObjects.indexOf(mosqueClusterer) === -1) {
                    mapRef.geoObjects.add(mosqueClusterer);
                }
                renderOnMap();
                renderList();
                updateProgressUI();
                if (openPanel && typeof KN.openSheet === 'function') {
                    KN.openSheet('mosques');
                }
            } else {
                mapRef.geoObjects.remove(mosqueClusterer);
                if (isDistrictsVisible) toggleDistricts(false);
                if (typeof KN.closeSheetIfOpen === 'function') {
                    KN.closeSheetIfOpen('mosques');
                }
            }
        }
    }

    function onBaseDataUpdated() {
        updateProgressUI();
        if (isMosquesVisible) {
            renderOnMap();
            renderList();
            if (isDistrictsVisible) renderDistrictPolygons();
        }
    }

    // ==================== ФИЛЬТРЫ И СОРТИРОВКА ====================
    function getFiltered() {
        const searchEl = document.getElementById('mosque-search-input');
        const q = searchEl ? searchEl.value.trim().toLowerCase() : '';
        const ref = getRefCoords();

        let list = getAll().map((m) => ({
            ...m,
            visited: isVisited(m.id),
            favorite: isFavorite(m.id),
            note: getNote(m.id),
            distanceKm: distKm(ref[0], ref[1], m.lat, m.lng)
        }));

        if (statusFilter === 'visited') list = list.filter((m) => m.visited);
        else if (statusFilter === 'unvisited') list = list.filter((m) => !m.visited);
        else if (statusFilter === 'favorites') list = list.filter((m) => m.favorite);
        else if (statusFilter === 'custom') list = list.filter((m) => Boolean(m.isCustom));

        if (districtFilter !== 'all') {
            list = list.filter((m) => m.district === districtFilter);
        }

        if (q) {
            list = list.filter((m) =>
                m.name.toLowerCase().includes(q) ||
                (m.address && m.address.toLowerCase().includes(q)) ||
                (m.note && m.note.toLowerCase().includes(q))
            );
        }

        if (sortMode === 'alpha') {
            list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
        } else {
            list.sort((a, b) => a.distanceKm - b.distanceKm);
        }

        return list;
    }

    function setStatusFilter(st) {
        statusFilter = st;
        document.querySelectorAll('#mosque-status-tabs .chip').forEach((c) => {
            c.classList.toggle('active', c.dataset.status === st);
        });
        KN.Audio.play('tap');
        renderOnMap();
        renderList();
    }

    function setDistrictFilter(dId, fly = true) {
        districtFilter = dId;
        document.querySelectorAll('#district-chips .chip').forEach((c) => {
            c.classList.toggle('active', c.dataset.district === dId);
        });
        KN.Audio.play('tap');

        if (isDistrictsVisible) renderDistrictPolygons();

        if (fly && mapRef) {
            if (dId === 'all') {
                mapRef.setCenter(KN.KAZAN_CENTER, 11, { duration: 400 });
            } else {
                const meta = KN.getDistrictMeta(dId);
                if (meta) mapRef.setCenter(meta.center, meta.zoom || 12, { duration: 420 });
            }
        }

        renderOnMap();
        renderList();
    }

    function toggleSort() {
        sortMode = sortMode === 'nearest' ? 'alpha' : 'nearest';
        const btn = document.getElementById('btn-mosque-sort');
        if (btn) {
            btn.textContent = sortMode === 'nearest' ? KN.I18n.t('sort_nearest') : KN.I18n.t('sort_alpha');
        }
        KN.Audio.play('tap');
        renderList();
    }

    // ==================== ОТРИСОВКА НА КАРТЕ И В СПИСКЕ ====================
    function getMarkerVisual(m) {
        const v = isVisited(m.id);
        const f = isFavorite(m.id);
        if (v && f) return { color: '#10b981', glyph: '★' };
        if (v) return { color: '#10b981', glyph: '✓' };
        if (f) return { color: '#f59e0b', glyph: '★' };
        if (m.isCustom) return { color: '#a855f7', glyph: '+' };
        return { color: '#06b6d4', glyph: '☪' };
    }

    function renderOnMap() {
        if (!mosqueClusterer || !isMosquesVisible) return;
        mosqueClusterer.removeAll();

        const items = getFiltered();
        const placemarks = items.map((m) => {
            const vis = getMarkerVisual(m);
            const pm = new ymaps.Placemark(
                [m.lat, m.lng],
                {
                    iconContent: vis.glyph,
                    hintContent: `${m.name} · ${KN.I18n.getDistrictLabel(m.district)}`
                },
                {
                    preset: 'islands#circleIcon',
                    iconColor: vis.color
                }
            );
            pm.events.add('click', () => openModal(m.id));
            return pm;
        });

        mosqueClusterer.add(placemarks);
    }

    function renderList() {
        const listEl = document.getElementById('mosques-list');
        const countEl = document.getElementById('mosques-shown-count');
        if (!listEl) return;

        const items = getFiltered();
        if (countEl) {
            countEl.textContent = `${KN.I18n.t('found')}: ${items.length}`;
        }

        if (!items.length) {
            listEl.innerHTML = `<div class="empty-state">По выбранным фильтрам ничего не найдено</div>`;
            return;
        }

        const frag = document.createDocumentFragment();
        items.forEach((m) => {
            const dMeta = KN.getDistrictMeta(m.district);
            const card = document.createElement('div');
            card.className = 'mosque-item';
            if (m.visited) card.classList.add('is-visited');
            else if (m.favorite) card.classList.add('is-favorite');
            else if (m.isCustom) card.classList.add('is-custom');

            const safeName = KN.escapeHtml(m.name);
            const safeAddr = KN.escapeHtml(m.address || '');
            const safeNote = m.note
                ? `<div class="mosque-note-preview">${KN.escapeHtml(m.note)}</div>`
                : '';

            card.innerHTML = `
                <div class="mosque-item-top">
                    <div class="mosque-item-name">${safeName}</div>
                    <div class="mosque-item-dist">${formatDist(m.distanceKm)}</div>
                </div>
                <div class="mosque-item-meta">
                    <span class="district-dot" style="background:${dMeta.color};"></span>
                    <span>${KN.I18n.getDistrictLabel(m.district)}${safeAddr ? ' · ' + safeAddr : ''}</span>
                </div>
                ${safeNote}
                <div class="mosque-item-actions">
                    <button class="mosque-mini-btn" data-act="route">
                        <span class="ico">${KN.Icons.svg('route', 13)}</span>
                        <span>Маршрут</span>
                    </button>
                    <button class="mosque-mini-btn ${m.visited ? 'active-visited' : ''}" data-act="visited">
                        <span class="ico">${KN.Icons.svg('check', 13)}</span>
                        <span>${m.visited ? 'Был' : 'Отметить'}</span>
                    </button>
                    <button class="mosque-mini-btn ${m.favorite ? 'active-fav' : ''}" data-act="fav" title="Избранное">
                        <span class="ico">${KN.Icons.svg(m.favorite ? 'starFilled' : 'star', 13)}</span>
                    </button>
                    <button class="mosque-mini-btn" data-act="card" title="Карточка и заметка">
                        <span class="ico">${KN.Icons.svg('note', 13)}</span>
                    </button>
                </div>
            `;

            card.addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-act]');
                if (!btn) {
                    focus(m.id, false);
                    return;
                }
                e.stopPropagation();
                const act = btn.dataset.act;
                if (act === 'route' && KN.Routing) {
                    KN.Routing.routeFromMeTo(m.lat, m.lng, m.name);
                } else if (act === 'visited') {
                    toggleVisitedById(m.id);
                } else if (act === 'fav') {
                    toggleFavoriteById(m.id);
                } else if (act === 'card') {
                    openModal(m.id);
                }
            });

            frag.appendChild(card);
        });

        listEl.innerHTML = '';
        listEl.appendChild(frag);
    }

    function focus(id, openCard = false) {
        const m = getById(id);
        if (!m || !mapRef) return;

        mapRef.setCenter([m.lat, m.lng], 16, { duration: 420 });

        const sheet = document.getElementById('sheet-mosques');
        if (sheet && window.innerWidth < 900) {
            sheet.classList.remove('expanded');
        }

        if (openCard) openModal(m.id);
    }

    function findNearestUnvisited() {
        const ref = getRefCoords();
        const unvisited = getAll()
            .filter((m) => !isVisited(m.id))
            .map((m) => ({ ...m, d: distKm(ref[0], ref[1], m.lat, m.lng) }))
            .sort((a, b) => a.d - b.d);

        if (!unvisited.length) {
            KN.Audio.play('achievement');
            KN.toast('Поздравляем! Все мечети в базе уже посещены');
            return;
        }

        const target = unvisited[0];
        KN.Audio.play('tap');
        focus(target.id, true);
        KN.toast(`Ближайшая новая: ${target.name} (${formatDist(target.d)})`);
    }

    // ==================== ПОДСВЕТКА ГРАНИЦ РАЙОНОВ КАЗАНИ ====================
    function toggleDistricts(forceState) {
        const next = typeof forceState === 'boolean' ? forceState : !isDistrictsVisible;
        isDistrictsVisible = next;

        const btn1 = document.getElementById('btn-districts-toggle');
        const btn2 = document.getElementById('layer-btn-districts');
        if (btn1) btn1.classList.toggle('active', isDistrictsVisible);
        if (btn2) btn2.classList.toggle('active', isDistrictsVisible);

        if (!mapRef || !districtCollection) return;

        if (isDistrictsVisible) {
            renderDistrictPolygons();
            if (mapRef.geoObjects.indexOf(districtCollection) === -1) {
                mapRef.geoObjects.add(districtCollection);
            }
            KN.Audio.play('tap');
            KN.toast('Границы районов Казани включены');
        } else {
            districtCollection.removeAll();
            mapRef.geoObjects.remove(districtCollection);
        }
    }

    function renderDistrictPolygons() {
        if (!districtCollection || !KN.KAZAN_DISTRICTS) return;
        districtCollection.removeAll();

        const stats = getStatsSummary();
        KN.KAZAN_DISTRICTS.forEach((d) => {
            if (d.id === 'suburbs' && districtFilter !== 'suburbs') return;

            const isSel = districtFilter === d.id;
            const isDim = districtFilter !== 'all' && !isSel;
            const ds = stats.byDistrict[d.id] || { total: 0, visited: 0 };

            const poly = new ymaps.Polygon(
                [d.polygon],
                { hintContent: `${KN.I18n.getDistrictLabel(d.id)}: ${ds.visited} из ${ds.total}` },
                {
                    fillColor: d.fillColor,
                    fillOpacity: isSel ? 0.48 : isDim ? 0.08 : 0.25,
                    strokeColor: d.color,
                    strokeOpacity: isSel ? 1 : isDim ? 0.3 : 0.85,
                    strokeWidth: isSel ? 4 : 2,
                    strokeStyle: d.id === 'suburbs' ? 'dash' : 'solid'
                }
            );

            poly.events.add('click', () => {
                if (pickIntent || (KN.Routing && (KN.Routing.isOpen() || KN.Routing.isDrawing()))) return;
                setDistrictFilter(districtFilter === d.id ? 'all' : d.id, true);
            });

            districtCollection.add(poly);
        });
    }

    // ==================== КАРТОЧКА МЕЧЕТИ, ЗАМЕТКИ И ПЕРЕНОС ПОЗИЦИИ ====================
    function openModal(id) {
        const m = getById(id);
        if (!m) return;

        currentModalId = id;
        const modal = document.getElementById('mosque-modal');
        if (!modal) return;

        const dMeta = KN.getDistrictMeta(m.district);
        const ref = getRefCoords();
        const d = distKm(ref[0], ref[1], m.lat, m.lng);
        const v = isVisited(m.id);
        const f = isFavorite(m.id);

        const badge = document.getElementById('mosque-modal-district');
        if (badge) {
            badge.textContent = KN.I18n.getDistrictLabel(m.district);
            badge.style.background = dMeta.fillColor;
            badge.style.borderColor = dMeta.color;
        }

        document.getElementById('mosque-modal-name').textContent = m.name;
        document.getElementById('mosque-modal-address').textContent = m.address || 'Адрес не указан';
        document.getElementById('mosque-modal-distance').textContent = `Расстояние: ${formatDist(d)}`;

        const vBtn = document.getElementById('btn-mosque-visited');
        const fBtn = document.getElementById('btn-mosque-favorite');
        if (vBtn) {
            vBtn.className = v ? 'btn-primary' : 'btn-secondary';
            vBtn.textContent = v ? 'Посещена' : 'Отметить визит';
        }
        if (fBtn) {
            fBtn.className = f ? 'btn-secondary active-fav' : 'btn-secondary';
            fBtn.style.borderColor = f ? 'rgba(245,158,11,0.55)' : '';
            fBtn.style.color = f ? 'var(--gold)' : '';
            fBtn.textContent = f ? 'В избранном' : 'В избранное';
        }

        const dateRow = document.getElementById('mosque-visit-date-row');
        const dateInput = document.getElementById('mosque-visit-date');
        if (dateRow && dateInput) {
            dateRow.classList.toggle('hidden', !v);
            dateInput.value = v && mosqueState.visited[m.id]?.date ? mosqueState.visited[m.id].date : getTodayISO();
        }

        const noteInput = document.getElementById('mosque-note-input');
        if (noteInput) noteInput.value = getNote(m.id);

        const editBtn = document.getElementById('btn-edit-custom-mosque');
        const delBtn = document.getElementById('btn-delete-custom-mosque');
        if (editBtn) editBtn.classList.toggle('hidden', !m.isCustom);
        if (delBtn) delBtn.classList.toggle('hidden', !m.isCustom);

        modal.classList.remove('hidden');
        KN.Audio.play('tap');
    }

    function closeModal() {
        const modal = document.getElementById('mosque-modal');
        if (modal) modal.classList.add('hidden');
        currentModalId = null;
    }

    function toggleVisitedById(id) {
        const prevStats = getStatsSummary();
        if (isVisited(id)) {
            delete mosqueState.visited[id];
            KN.Audio.play('tap');
            KN.toast('Отметка посещения снята');
        } else {
            mosqueState.visited[id] = { date: getTodayISO() };
            KN.Audio.play('success');
            KN.toast('Мечеть отмечена как посещённая');
        }
        persistState();
        updateProgressUI();
        renderOnMap();
        renderList();
        if (isDistrictsVisible) renderDistrictPolygons();

        // Проверяем разблокировку нового достижения за объезд
        const nextStats = getStatsSummary();
        if (nextStats.visitedCount > prevStats.visitedCount) {
            const milestones = [1, 5, 15];
            if (milestones.includes(nextStats.visitedCount) ||
                nextStats.completedDistricts > prevStats.completedDistricts ||
                nextStats.visitedCityDistricts > prevStats.visitedCityDistricts && nextStats.visitedCityDistricts === 7) {
                setTimeout(() => {
                    KN.Audio.play('achievement');
                    KN.toast('Новое достижение в разделе «Достижения»!');
                }, 400);
            }
        }
    }

    function toggleFavoriteById(id) {
        if (isFavorite(id)) {
            delete mosqueState.favorites[id];
            KN.toast('Убрано из избранного');
        } else {
            mosqueState.favorites[id] = true;
            KN.toast('Добавлено в избранное');
        }
        KN.Audio.play('tap');
        persistState();
        renderOnMap();
        renderList();
    }

    function toggleCurrentVisited() {
        if (!currentModalId) return;
        toggleVisitedById(currentModalId);
        openModal(currentModalId);
    }

    function toggleCurrentFavorite() {
        if (!currentModalId) return;
        toggleFavoriteById(currentModalId);
        openModal(currentModalId);
    }

    function saveCurrentDate() {
        if (!currentModalId || !isVisited(currentModalId)) return;
        const val = document.getElementById('mosque-visit-date')?.value;
        if (val) {
            mosqueState.visited[currentModalId] = { date: val };
            persistState();
            KN.toast('Дата визита сохранена');
        }
    }

    function saveCurrentNote() {
        if (!currentModalId) return;
        const val = (document.getElementById('mosque-note-input')?.value || '').trim();
        if (val) mosqueState.notes[currentModalId] = val;
        else delete mosqueState.notes[currentModalId];
        persistState();
        renderList();
        KN.Audio.play('success');
        KN.toast('Заметка сохранена');
    }

    function routeToCurrent() {
        if (!currentModalId) return;
        const m = getById(currentModalId);
        if (!m) return;
        closeModal();
        if (KN.Routing) KN.Routing.routeFromMeTo(m.lat, m.lng, m.name);
    }

    // Уточнить координаты ЛЮБОЙ мечети на карте (даже из OSM)
    function startRelocateCurrent() {
        if (!currentModalId) return;
        relocatingMosqueId = currentModalId;
        pickIntent = 'relocate_mosque';
        closeModal();
        if (typeof KN.showMapPickBanner === 'function') {
            KN.showMapPickBanner('Нажми на точное здание мечети на карте, чтобы перенести метку');
        }
    }

    // ==================== ДОБАВЛЕНИЕ / РЕДАКТИРОВАНИЕ СВОЕЙ МЕЧЕТИ ====================
    function openAddModal(editId = null) {
        editingCustomId = editId;
        const modal = document.getElementById('add-mosque-modal');
        if (!modal) return;

        const titleEl = document.getElementById('add-mosque-modal-title');
        const coordsEl = document.getElementById('custom-mosque-coords');
        const nameEl = document.getElementById('custom-mosque-name');
        const addrEl = document.getElementById('custom-mosque-address');
        const distEl = document.getElementById('custom-mosque-district');
        const noteEl = document.getElementById('custom-mosque-note');
        const visEl = document.getElementById('custom-mosque-visited');

        if (editId) {
            const m = customMosques.find((x) => x.id === editId);
            if (!m) return;
            titleEl.textContent = 'Редактировать мечеть';
            pickedCoords = [m.lat, m.lng];
            coordsEl.textContent = `${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}`;
            nameEl.value = m.name || '';
            addrEl.value = m.address || '';
            distEl.value = m.district || 'vakhitovsky';
            noteEl.value = getNote(m.id);
            visEl.checked = isVisited(m.id);
        } else {
            titleEl.textContent = 'Новая мечеть';
            const center = mapRef ? mapRef.getCenter() : KN.KAZAN_CENTER;
            pickedCoords = [center[0], center[1]];
            coordsEl.textContent = `${center[0].toFixed(5)}, ${center[1].toFixed(5)} (центр карты)`;
            nameEl.value = '';
            addrEl.value = '';
            distEl.value = districtFilter !== 'all' ? districtFilter : KN.detectDistrict(center[0], center[1]);
            noteEl.value = '';
            visEl.checked = false;
        }

        modal.classList.remove('hidden');
    }

    function closeAddModal() {
        const modal = document.getElementById('add-mosque-modal');
        if (modal) modal.classList.add('hidden');
        editingCustomId = null;
        if (pickIntent === 'custom_mosque') pickIntent = null;
    }

    function startPickCoords() {
        const modal = document.getElementById('add-mosque-modal');
        if (modal) modal.classList.add('hidden');
        pickIntent = 'custom_mosque';
        if (typeof KN.showMapPickBanner === 'function') {
            KN.showMapPickBanner('Нажми на карту в месте расположения мечети');
        }
    }

    function handleMapClick(coords) {
        if (!pickIntent) return false;
        const [lat, lng] = coords;

        if (pickIntent === 'relocate_mosque' && relocatingMosqueId) {
            const id = relocatingMosqueId;
            const newDistrict = KN.detectDistrict(lat, lng);
            coordOverrides[id] = {
                lat: Number(lat.toFixed(6)),
                lng: Number(lng.toFixed(6)),
                district: newDistrict
            };
            persistOverrides();

            // Если это пользовательская мечеть — обновим и сам объект
            const cIdx = customMosques.findIndex((x) => x.id === id);
            if (cIdx !== -1) {
                customMosques[cIdx].lat = Number(lat.toFixed(6));
                customMosques[cIdx].lng = Number(lng.toFixed(6));
                customMosques[cIdx].district = newDistrict;
                persistCustom();
            }

            pickIntent = null;
            relocatingMosqueId = null;
            if (typeof KN.hideMapPickBanner === 'function') KN.hideMapPickBanner();
            renderOnMap();
            renderList();
            updateProgressUI();
            KN.Audio.play('success');
            KN.toast('Позиция мечети уточнена и сохранена');
            return true;
        }

        if (pickIntent === 'custom_mosque') {
            pickIntent = null;
            pickedCoords = [lat, lng];
            if (typeof KN.hideMapPickBanner === 'function') KN.hideMapPickBanner();

            const coordsEl = document.getElementById('custom-mosque-coords');
            const distEl = document.getElementById('custom-mosque-district');
            const addrEl = document.getElementById('custom-mosque-address');

            if (coordsEl) coordsEl.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
            if (distEl) distEl.value = KN.detectDistrict(lat, lng);

            // Подставляем адрес с карты, если поле пустое
            if (addrEl && !addrEl.value.trim() && typeof ymaps !== 'undefined') {
                ymaps.geocode([lat, lng]).then((res) => {
                    const first = res.geoObjects.get(0);
                    if (first && !addrEl.value.trim()) {
                        const street = first.getThoroughfare();
                        const num = first.getPremiseNumber();
                        addrEl.value = street ? `${street}${num ? ', ' + num : ''}` : first.getAddressLine();
                    }
                }).catch(() => {});
            }

            const modal = document.getElementById('add-mosque-modal');
            if (modal) modal.classList.remove('hidden');
            KN.Audio.play('tap');
            return true;
        }

        return false;
    }

    function cancelPickMode() {
        const wasCustom = pickIntent === 'custom_mosque';
        pickIntent = null;
        relocatingMosqueId = null;
        if (wasCustom) {
            const modal = document.getElementById('add-mosque-modal');
            if (modal) modal.classList.remove('hidden');
        }
    }

    function saveCustom() {
        const name = (document.getElementById('custom-mosque-name')?.value || '').trim();
        const address = (document.getElementById('custom-mosque-address')?.value || '').trim();
        const district = document.getElementById('custom-mosque-district')?.value || 'vakhitovsky';
        const note = (document.getElementById('custom-mosque-note')?.value || '').trim();
        const visited = Boolean(document.getElementById('custom-mosque-visited')?.checked);

        if (!name) {
            KN.toast('Введи название мечети');
            return;
        }
        if (!pickedCoords || pickedCoords.length !== 2) {
            KN.toast('Укажи точку на карте');
            return;
        }

        let id = editingCustomId;
        if (id) {
            const idx = customMosques.findIndex((x) => x.id === id);
            if (idx !== -1) {
                customMosques[idx] = {
                    ...customMosques[idx],
                    name,
                    address,
                    district,
                    lat: Number(pickedCoords[0].toFixed(6)),
                    lng: Number(pickedCoords[1].toFixed(6))
                };
            }
        } else {
            id = 'custom_' + Date.now();
            customMosques.push({
                id,
                name,
                address,
                district,
                lat: Number(pickedCoords[0].toFixed(6)),
                lng: Number(pickedCoords[1].toFixed(6)),
                isCustom: true
            });
        }

        if (visited) mosqueState.visited[id] = mosqueState.visited[id] || { date: getTodayISO() };
        else delete mosqueState.visited[id];

        if (note) mosqueState.notes[id] = note;
        else delete mosqueState.notes[id];

        persistCustom();
        persistState();
        closeAddModal();

        if (!isMosquesVisible) toggle(true, true);
        else {
            updateProgressUI();
            renderOnMap();
            renderList();
        }

        focus(id, false);
        KN.Audio.play('success');
        KN.toast('Мечеть добавлена на карту');
    }

    function editCurrentCustom() {
        if (!currentModalId) return;
        const id = currentModalId;
        closeModal();
        openAddModal(id);
    }

    async function deleteCurrentCustom() {
        if (!currentModalId) return;
        const m = customMosques.find((x) => x.id === currentModalId);
        if (!m) return;

        const ok = await KN.Dialog.confirm(
            'Удалить мечеть',
            `Удалить добавленную мечеть «${m.name}» и её заметку?`,
            { confirmText: 'Удалить', danger: true }
        );
        if (!ok) return;

        customMosques = customMosques.filter((x) => x.id !== m.id);
        delete mosqueState.visited[m.id];
        delete mosqueState.favorites[m.id];
        delete mosqueState.notes[m.id];
        delete coordOverrides[m.id];

        persistCustom();
        persistState();
        persistOverrides();
        closeModal();
        updateProgressUI();
        renderOnMap();
        renderList();
        KN.Audio.play('tap');
        KN.toast('Мечеть удалена');
    }

    // ==================== ТИХОЕ ПРИБЛИЖЕНИЕ К НЕПОСЕЩЁННОЙ МЕЧЕТИ ====================
    function checkProximity(lat, lng) {
        const nearby = getAll()
            .filter((m) => !isVisited(m.id) && !dismissedProximityIds.has(m.id))
            .map((m) => ({ ...m, d: distKm(lat, lng, m.lat, m.lng) }))
            .filter((m) => m.d <= 0.12)
            .sort((a, b) => a.d - b.d)[0];

        if (!nearby || activeProximityId === nearby.id) return;

        activeProximityId = nearby.id;
        const banner = document.getElementById('proximity-banner');
        const msg = document.getElementById('proximity-message');
        const btn = document.getElementById('proximity-mark-btn');

        if (msg) msg.textContent = `Рядом: ${nearby.name} (${Math.round(nearby.d * 1000)} м)`;
        if (btn) {
            btn.onclick = () => {
                toggleVisitedById(nearby.id);
                dismissedProximityIds.add(nearby.id);
                dismissProximity();
            };
        }
        if (banner) banner.classList.remove('hidden');
    }

    function dismissProximity() {
        if (activeProximityId) {
            dismissedProximityIds.add(activeProximityId);
            activeProximityId = null;
        }
        const banner = document.getElementById('proximity-banner');
        if (banner) banner.classList.add('hidden');
    }

    // ==================== КИБЛА: ПОЛНАЯ ГЕОДЕЗИЧЕСКАЯ ДУГА ДО КААБЫ В МЕККЕ ====================
    function calculateQiblaBearing(lat, lng) {
        const p1 = (lat * Math.PI) / 180;
        const p2 = (KN.KAABA_COORDS[0] * Math.PI) / 180;
        const dL = ((KN.KAABA_COORDS[1] - lng) * Math.PI) / 180;
        const y = Math.sin(dL) * Math.cos(p2);
        const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
        return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    }

    // Сферическая интерполяция (SLERP) — строит точную дугу большого круга прямо до Мекки
    function buildGreatCirclePoints(lat1, lng1, lat2, lng2, segments = 64) {
        const toRad = Math.PI / 180;
        const toDeg = 180 / Math.PI;

        const p1 = lat1 * toRad, l1 = lng1 * toRad;
        const p2 = lat2 * toRad, l2 = lng2 * toRad;

        const x1 = Math.cos(p1) * Math.cos(l1), y1 = Math.cos(p1) * Math.sin(l1), z1 = Math.sin(p1);
        const x2 = Math.cos(p2) * Math.cos(l2), y2 = Math.cos(p2) * Math.sin(l2), z2 = Math.sin(p2);

        const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
        const omega = Math.acos(dot);

        const coords = [];
        for (let i = 0; i <= segments; i++) {
            const f = i / segments;
            if (omega < 1e-6) {
                coords.push([lat1 + (lat2 - lat1) * f, lng1 + (lng2 - lng1) * f]);
                continue;
            }
            const sinO = Math.sin(omega);
            const a = Math.sin((1 - f) * omega) / sinO;
            const b = Math.sin(f * omega) / sinO;
            const x = a * x1 + b * x2;
            const y = a * y1 + b * y2;
            const z = a * z1 + b * z2;

            const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * toDeg;
            const lng = Math.atan2(y, x) * toDeg;
            coords.push([lat, lng]);
        }
        return coords;
    }

    function cardinalRu(deg) {
        const dirs = ['С', 'ССВ', 'СВ', 'ВСВ', 'В', 'ВЮВ', 'ЮВ', 'ЮЮВ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
        return dirs[Math.round(deg / 22.5) % 16];
    }

    function toggleQibla(forceState) {
        const next = typeof forceState === 'boolean' ? forceState : !isQiblaVisible;
        isQiblaVisible = next;

        const hud = document.getElementById('qibla-hud');
        const layerBtn = document.getElementById('layer-btn-qibla');
        if (hud) hud.classList.toggle('hidden', !isQiblaVisible);
        if (layerBtn) layerBtn.classList.toggle('active', isQiblaVisible);

        if (!mapRef || !qiblaCollection) return;

        if (isQiblaVisible) {
            wasQiblaAligned = false;
            if (mapRef.geoObjects.indexOf(qiblaCollection) === -1) {
                mapRef.geoObjects.add(qiblaCollection);
            }
            drawQiblaArc(true);
            KN.Audio.play('tap');
        } else {
            qiblaCollection.removeAll();
            mapRef.geoObjects.remove(qiblaCollection);
        }
    }

    function drawQiblaArc(focusStart = false) {
        if (!isQiblaVisible || !qiblaCollection) return;

        const [lat, lng] = getRefCoords();
        const [kLat, kLng] = KN.KAABA_COORDS;

        lastQiblaBearing = calculateQiblaBearing(lat, lng);
        lastQiblaDistanceKm = distKm(lat, lng, kLat, kLng);

        const arcCoords = buildGreatCirclePoints(lat, lng, kLat, kLng, 64);

        qiblaCollection.removeAll();

        // Мягкое свечение под дугой
        const glow = new ymaps.Polyline(arcCoords, {}, {
            strokeColor: '#10b981',
            strokeWidth: 7,
            strokeOpacity: 0.28
        });

        // Основная золотая линия прямо до Каабы (не обрывается ни на каком масштабе)
        const mainArc = new ymaps.Polyline(arcCoords, {}, {
            strokeColor: '#f59e0b',
            strokeWidth: 3,
            strokeOpacity: 0.95
        });

        // Метка Каабы в самой Мекке (видно при отдалении карты)
        const kaabaMark = new ymaps.Placemark(
            [kLat, kLng],
            {
                iconContent: 'Кааба',
                hintContent: `Мекка · ${Math.round(lastQiblaDistanceKm)} км`
            },
            { preset: 'islands#darkGreenStretchyIcon' }
        );

        qiblaCollection.add(glow);
        qiblaCollection.add(mainArc);
        qiblaCollection.add(kaabaMark);

        const infoEl = document.getElementById('qibla-bearing-info');
        if (infoEl) {
            infoEl.textContent = `Азимут ${lastQiblaBearing.toFixed(1)}° (${cardinalRu(lastQiblaBearing)}) · до Каабы ${Math.round(lastQiblaDistanceKm)} км`;
        }

        if (focusStart && mapRef) {
            mapRef.setCenter([lat, lng], Math.max(mapRef.getZoom(), 14), { duration: 400 });
        }
    }

    // ==================== ПЛАВНЫЙ СГЛАЖЕННЫЙ КОМПАС (БЕЗ ТРЯСКИ) ====================
    function renderCompassNeedle(deg) {
        const wrap = document.getElementById('compass-needle-wrap');
        if (!wrap) return;
        if (!wrap.dataset.built) {
            wrap.dataset.built = '1';
            wrap.innerHTML = `
                <svg viewBox="0 0 28 28" aria-hidden="true">
                    <polygon points="14,2 18.5,14 14,11.5 9.5,14" fill="#ef4444"/>
                    <polygon points="14,26 18.5,14 14,16.5 9.5,14" fill="#38bdf8"/>
                    <circle cx="14" cy="14" r="2" fill="#ffffff"/>
                </svg>
            `;
        }
        wrap.style.transform = `rotate(${(-deg).toFixed(1)}deg)`;
    }

    function onOrientationSample(event) {
        // Исключаем конфликт двух событий на Android: фиксируем один приоритетный источник
        if (preferredOrientationEvent && event.type !== preferredOrientationEvent) return;

        let rawHeading = null;
        if (typeof event.webkitCompassHeading === 'number' && !Number.isNaN(event.webkitCompassHeading)) {
            rawHeading = event.webkitCompassHeading;
        } else if (typeof event.alpha === 'number' && !Number.isNaN(event.alpha)) {
            if (!preferredOrientationEvent) {
                preferredOrientationEvent = event.type;
            }
            const screenAngle = (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number')
                ? window.screen.orientation.angle
                : (typeof window.orientation === 'number' ? window.orientation : 0);
            rawHeading = (360 - event.alpha + screenAngle) % 360;
        }

        if (rawHeading === null || Number.isNaN(rawHeading)) return;

        // Круговой low-pass фильтр через sin/cos — устраняет дёрганье и скачок через 0°/360°
        const rad = (rawHeading * Math.PI) / 180;
        const alpha = 0.14; // плавность реакции
        if (smoothSin === null || smoothCos === null) {
            smoothSin = Math.sin(rad);
            smoothCos = Math.cos(rad);
        } else {
            smoothSin = smoothSin * (1 - alpha) + Math.sin(rad) * alpha;
            smoothCos = smoothCos * (1 - alpha) + Math.cos(rad) * alpha;
        }

        smoothedHeading = ((Math.atan2(smoothSin, smoothCos) * 180) / Math.PI + 360) % 360;

        if (!compassRafPending) {
            compassRafPending = true;
            requestAnimationFrame(() => {
                compassRafPending = false;
                renderCompassNeedle(smoothedHeading);
                if (isQiblaVisible) updateQiblaLiveCompass(smoothedHeading);
            });
        }
    }

    function updateQiblaLiveCompass(heading) {
        const liveBox = document.getElementById('qibla-live-compass');
        const arrow = document.getElementById('qibla-arrow');
        const ring = document.getElementById('qibla-arrow-ring');
        const statusEl = document.getElementById('qibla-status-text');

        if (liveBox) liveBox.classList.remove('hidden');

        const diff = ((lastQiblaBearing - heading + 540) % 360) - 180;
        const aligned = Math.abs(diff) <= 6;

        if (arrow) arrow.style.transform = `rotate(${diff.toFixed(1)}deg)`;
        if (ring) ring.classList.toggle('aligned', aligned);

        if (statusEl) {
            if (aligned) {
                statusEl.textContent = 'Точно на Киблу';
            } else if (diff > 0) {
                statusEl.textContent = `Поверни вправо на ${Math.round(diff)}°`;
            } else {
                statusEl.textContent = `Поверни влево на ${Math.round(Math.abs(diff))}°`;
            }
        }

        // Мягкий аккорд при входе в сектор совпадения (не чаще раза в 4 сек)
        if (aligned && !wasQiblaAligned && (Date.now() - lastQiblaChimeTs) > 4000) {
            lastQiblaChimeTs = Date.now();
            KN.Audio.play('qibla');
        }
        wasQiblaAligned = aligned;
    }

    function initCompass() {
        renderCompassNeedle(0);
        if (compassInitialized) return;
        compassInitialized = true;

        const attach = () => {
            if ('ondeviceorientationabsolute' in window) {
                preferredOrientationEvent = 'deviceorientationabsolute';
                window.addEventListener('deviceorientationabsolute', onOrientationSample, { passive: true });
            } else if ('DeviceOrientationEvent' in window) {
                preferredOrientationEvent = 'deviceorientation';
                window.addEventListener('deviceorientation', onOrientationSample, { passive: true });
            }
        };

        if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
            // iOS 13+: запрашиваем разрешение по нажатию на кнопку компаса или Киблы
            const reqOnce = () => {
                DeviceOrientationEvent.requestPermission()
                    .then((res) => {
                        if (res === 'granted') {
                            attach();
                            KN.toast('Компас активирован');
                        }
                    })
                    .catch(() => {});
            };
            document.getElementById('fab-compass')?.addEventListener('click', reqOnce, { once: true });
            document.getElementById('layer-btn-qibla')?.addEventListener('click', reqOnce, { once: true });
        } else {
            attach();
        }
    }

    // ==================== БЭКАП И ОБНОВЛЕНИЕ ====================
    function getBackupData() {
        return {
            mosqueState,
            customMosques,
            coordOverrides
        };
    }

    function restoreBackupData(data) {
        if (data && data.mosqueState) {
            mosqueState = {
                visited: data.mosqueState.visited || {},
                favorites: data.mosqueState.favorites || {},
                notes: data.mosqueState.notes || {}
            };
            persistState();
        }
        if (data && Array.isArray(data.customMosques)) {
            customMosques = data.customMosques;
            persistCustom();
        }
        if (data && data.coordOverrides && typeof data.coordOverrides === 'object') {
            coordOverrides = data.coordOverrides;
            persistOverrides();
        }
    }

    function refreshOnLocationOrLang() {
        const sortBtn = document.getElementById('btn-mosque-sort');
        if (sortBtn) {
            sortBtn.textContent = sortMode === 'nearest' ? KN.I18n.t('sort_nearest') : KN.I18n.t('sort_alpha');
        }
        updateProgressUI();
        if (isMosquesVisible) {
            renderList();
            renderOnMap();
            if (isDistrictsVisible) renderDistrictPolygons();
        }
        if (isQiblaVisible) {
            drawQiblaArc(false);
        }
    }

    function init(mapInstance) {
        mapRef = mapInstance;
        loadAllSavedState();

        mosqueClusterer = new ymaps.Clusterer({
            preset: 'islands#invertedDarkGreenClusterIcons',
            clusterIconColor: '#10b981',
            groupByCoordinates: false,
            clusterDisableClickZoom: false,
            clusterOpenBalloonOnClick: false,
            gridSize: 64
        });

        districtCollection = new ymaps.GeoObjectCollection();
        qiblaCollection = new ymaps.GeoObjectCollection();

        initCompass();
        updateProgressUI();
    }

    return {
        init,
        getAll,
        getById,
        toggle,
        isOpen: () => isMosquesVisible,
        onBaseDataUpdated,
        setStatusFilter,
        setDistrictFilter,
        toggleSort,
        renderList,
        renderOnMap,
        focus,
        findNearestUnvisited,
        toggleDistricts,
        openModal,
        closeModal,
        toggleCurrentVisited,
        toggleCurrentFavorite,
        saveCurrentDate,
        saveCurrentNote,
        routeToCurrent,
        startRelocateCurrent,
        openAddModal,
        closeAddModal,
        startPickCoords,
        saveCustom,
        editCurrentCustom,
        deleteCurrentCustom,
        handleMapClick,
        cancelPickMode,
        checkProximity,
        dismissProximity,
        toggleQibla,
        getStatsSummary,
        getBackupData,
        restoreBackupData,
        refreshOnLocationOrLang
    };
})();

KN.Mosques = KNMosques;
