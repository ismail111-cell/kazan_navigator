// ==================== МОДУЛЬ МАРШРУТИЗАЦИИ И ПОИСКА ====================
let isRoutingMode = false;
let isSettingManualStart = false;
let currentRoutingMode = 'pedestrian'; // pedestrian | bicycle | masstransit | auto
let routingPoints = []; // [{ lat, lng, label }]
let routingCollection = null;
let activeMultiRoute = null;
let lastBuiltRouteData = null;

let searchPlacemark = null;
let searchDebounceTimer = null;

// Безопасное экранирование HTML
function escapeHtmlStr(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ==================== ИНИЦИАЛИЗАЦИЯ МОДУЛЯ ====================
function initRoutingModule() {
    if (typeof map === 'undefined' || !map) return;

    routingCollection = new ymaps.GeoObjectCollection({}, {
        preset: 'islands#blueStretchyIcon'
    });
    map.geoObjects.add(routingCollection);

    // Привязка строки поиска по карте Казани
    const searchInput = document.getElementById('map-search-input');
    const clearBtn = document.getElementById('map-search-clear');

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            const q = searchInput.value.trim();
            if (clearBtn) clearBtn.classList.toggle('hidden', q.length === 0);

            clearTimeout(searchDebounceTimer);
            if (q.length < 2) {
                hideMapSearchResults();
                return;
            }
            searchDebounceTimer = setTimeout(() => performMapSearch(q), 350);
        });

        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                clearTimeout(searchDebounceTimer);
                const q = searchInput.value.trim();
                if (q.length >= 2) performMapSearch(q);
            } else if (e.key === 'Escape') {
                hideMapSearchResults();
            }
        });
    }

    // Закрытие выпадающего списка поиска при клике мимо
    document.addEventListener('click', (e) => {
        const bar = document.getElementById('map-search-bar');
        if (bar && !bar.contains(e.target)) {
            hideMapSearchResults();
        }
    });
}

// ==================== РУЧНАЯ УСТАНОВКА ТОЧКИ «Я» (ДЛЯ ПК И ТЕСТА) ====================
function toggleSetManualStartMode(forceState) {
    const nextState = typeof forceState === 'boolean' ? forceState : !isSettingManualStart;
    isSettingManualStart = nextState;

    const btn = document.getElementById('btn-set-start');
    if (btn) btn.classList.toggle('active', isSettingManualStart);

    if (isSettingManualStart) {
        showToast('Кликни по карте, чтобы указать свою точку «Я»');
    }
}

function handleManualStartMapClick(coords) {
    if (!isSettingManualStart) return false;
    const [lat, lng] = coords;

    if (typeof setUserLocation === 'function') {
        setUserLocation(lat, lng, true);
    } else if (typeof myPlacemark !== 'undefined' && myPlacemark) {
        myPlacemark.geometry.setCoordinates([lat, lng]);
    }

    toggleSetManualStartMode(false);
    showToast('📍 Точка «Я» обновлена');
    return true;
}

// ==================== ОТКРЫТИЕ / ЗАКРЫТИЕ ПАНЕЛИ МАРШРУТОВ ====================
function openRouting(keepPoints = false) {
    isRoutingMode = true;

    if (!keepPoints) {
        clearRoutingObjectsOnly();
        routingPoints = [];
        lastBuiltRouteData = null;
        updateRoutingInfoUI();
    }

    const panel = document.getElementById('routing-panel');
    const bottomControls = document.getElementById('bottom-controls');
    const toggleBtn = document.getElementById('btn-routing-toggle');

    if (panel) panel.style.display = 'flex';
    if (bottomControls) bottomControls.style.display = 'none';
    if (toggleBtn) toggleBtn.classList.add('active');

    // На мобильных сворачиваем развернутую шторку мечетей, чтобы не перекрывала панель маршрута
    const mosquesPanel = document.getElementById('mosques-panel');
    if (mosquesPanel && window.innerWidth < 900) {
        mosquesPanel.classList.remove('expanded');
    }

    if (!keepPoints) {
        showToast('Кликай по карте для точек маршрута или нажми «От меня»');
    }
}

function closeRouting() {
    isRoutingMode = false;
    clearRoutingObjectsOnly();
    routingPoints = [];
    lastBuiltRouteData = null;

    const panel = document.getElementById('routing-panel');
    const bottomControls = document.getElementById('bottom-controls');
    const toggleBtn = document.getElementById('btn-routing-toggle');

    if (panel) panel.style.display = 'none';
    if (bottomControls) bottomControls.style.display = 'flex';
    if (toggleBtn) toggleBtn.classList.remove('active');

    updateRoutingInfoUI();
    showToast('Режим маршрутизации закрыт');
}

function clearRoutingObjectsOnly() {
    if (routingCollection) {
        routingCollection.removeAll();
    }
    if (activeMultiRoute && typeof map !== 'undefined' && map) {
        map.geoObjects.remove(activeMultiRoute);
        activeMultiRoute = null;
    }
    const detailsEl = document.getElementById('routing-details');
    if (detailsEl) {
        detailsEl.innerHTML = '';
        detailsEl.classList.add('hidden');
    }
}

function clearRouting() {
    clearRoutingObjectsOnly();
    routingPoints = [];
    lastBuiltRouteData = null;
    updateRoutingInfoUI();
    showToast('Маршрут очищен');
}

// ==================== ПЕРЕКЛЮЧЕНИЕ ТИПА МАРШРУТА ====================
function setRoutingMode(mode) {
    currentRoutingMode = mode;

    document.querySelectorAll('#routing-modes .mode-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    if (routingPoints.length >= 2) {
        buildRouteFromRouting();
    }
}

// ==================== ДОБАВЛЕНИЕ ТОЧЕК МАРШРУТА ====================
function handleRoutingMapClick(coords) {
    if (!isRoutingMode) return false;
    addRoutingPoint(coords[0], coords[1]);
    if (routingPoints.length >= 2) {
        buildRouteFromRouting();
    }
    return true;
}

function addRoutingPoint(lat, lng, label) {
    routingPoints.push({
        lat: Number(lat),
        lng: Number(lng),
        label: label || `Точка ${routingPoints.length + 1}`
    });
    renderRoutingWaypoints();
    updateRoutingInfoUI();
}

function renderRoutingWaypoints() {
    if (!routingCollection) return;
    routingCollection.removeAll();

    routingPoints.forEach((p, idx) => {
        const badge = idx === 0 ? 'А' : idx === routingPoints.length - 1 ? 'Б' : String(idx + 1);
        const pm = new ymaps.Placemark(
            [p.lat, p.lng],
            {
                iconContent: badge,
                balloonContent: escapeHtmlStr(p.label || `Точка ${idx + 1}`)
            },
            {
                preset: idx === 0
                    ? 'islands#greenStretchyIcon'
                    : idx === routingPoints.length - 1
                        ? 'islands#redStretchyIcon'
                        : 'islands#blueStretchyIcon'
            }
        );
        routingCollection.add(pm);
    });
}

function getSafeCurrentCoords() {
    if (typeof getUserPositionCoords === 'function') {
        return getUserPositionCoords();
    }
    if (typeof myPlacemark !== 'undefined' && myPlacemark) {
        const c = myPlacemark.geometry.getCoordinates();
        if (c && c.length === 2) return c;
    }
    return KAZAN_CENTER;
}

function addMyLocationToRouting() {
    const coords = getSafeCurrentCoords();
    // Ставим текущую позицию в начало маршрута (если точка А уже не «Я»)
    if (routingPoints.length > 0 && routingPoints[0].label === 'Моё местоположение') {
        routingPoints[0] = { lat: coords[0], lng: coords[1], label: 'Моё местоположение' };
    } else {
        routingPoints.unshift({ lat: coords[0], lng: coords[1], label: 'Моё местоположение' });
    }
    renderRoutingWaypoints();
    updateRoutingInfoUI();

    if (routingPoints.length >= 2) {
        buildRouteFromRouting();
    } else {
        showToast('Старт установлен — укажи точку назначения на карте');
    }
}

// Удобная функция для построения маршрута от «Я» до мечети, POI или объекта из поиска
function routeFromMeTo(lat, lng, destLabel = 'Пункт назначения') {
    const start = getSafeCurrentCoords();
    openRouting(false);

    routingPoints = [
        { lat: start[0], lng: start[1], label: 'Моё местоположение' },
        { lat: Number(lat), lng: Number(lng), label: destLabel }
    ];

    renderRoutingWaypoints();
    updateRoutingInfoUI();
    buildRouteFromRouting();
}

function updateRoutingInfoUI(distKm = null, durMin = null) {
    const ptsEl = document.getElementById('routing-points-count');
    const distEl = document.getElementById('routing-distance');
    const timeEl = document.getElementById('routing-time');

    if (ptsEl) ptsEl.textContent = `Точек: ${routingPoints.length}`;
    if (distEl) distEl.textContent = distKm !== null ? `${distKm.toFixed(1)} ${t('km')}` : `Дистанция: --`;
    if (timeEl) timeEl.textContent = durMin !== null ? `~${Math.max(1, Math.round(durMin))} ${t('min')}` : `Время: --`;
}

// ==================== ПОСТРОЕНИЕ МАРШРУТА (ЯНДЕКС MULTIROUTE + OSRM) ====================
function buildRouteFromRouting() {
    if (routingPoints.length < 2) {
        showToast('Добавь минимум 2 точки на карте');
        return;
    }
    if (typeof map === 'undefined' || !map) return;

    clearRoutingObjectsOnly();
    showToast('Строим маршрут...');

    const referencePoints = routingPoints.map((p) => [p.lat, p.lng]);

    const strokeByMode = {
        pedestrian: '#00e6b8',
        bicycle: '#38bdf8',
        masstransit: '#a855f7',
        auto: '#f59e0b'
    };

    try {
        activeMultiRoute = new ymaps.multiRouter.MultiRoute(
            {
                referencePoints,
                params: {
                    routingMode: currentRoutingMode,
                    results: 3
                }
            },
            {
                boundsAutoApply: true,
                zoomMargin: [140, 70, 220, 40],
                routeActiveStrokeWidth: 5,
                routeActiveStrokeColor: strokeByMode[currentRoutingMode] || '#00e6b8',
                routeActivePedestrianSegmentStrokeStyle: 'shortdash',
                routeStrokeColor: '#64748b',
                routeStrokeWidth: 3,
                wayPointVisible: true,
                pinVisible: true
            }
        );

        activeMultiRoute.model.events.add('requestsuccess', () => {
            const routes = activeMultiRoute.getRoutes();
            if (!routes || routes.getLength() === 0) {
                handleYandexRouteFallback();
                return;
            }
            extractYandexActiveRouteInfo();
        });

        activeMultiRoute.events.add('activeroutechange', () => {
            extractYandexActiveRouteInfo();
        });

        activeMultiRoute.model.events.add('requestfail', () => {
            handleYandexRouteFallback();
        });

        map.geoObjects.add(activeMultiRoute);
    } catch (err) {
        console.warn('MultiRoute error:', err);
        handleYandexRouteFallback();
    }
}

function extractYandexActiveRouteInfo() {
    if (!activeMultiRoute) return;
    const activeRoute = activeMultiRoute.getActiveRoute();
    if (!activeRoute) return;

    const distObj = activeRoute.properties.get('distance');
    const durObj = activeRoute.properties.get('duration');
    const distKm = distObj && typeof distObj.value === 'number' ? distObj.value / 1000 : 0;
    const durMin = durObj && typeof durObj.value === 'number' ? durObj.value / 60 : 0;

    updateRoutingInfoUI(distKm, durMin);

    // Извлекаем координаты маршрута для сохранения в историю и экспорта GPX/KML
    const routeCoords = [];
    const transitSteps = [];

    try {
        const paths = activeRoute.getPaths();
        paths.each((path) => {
            const segments = path.getSegments();
            segments.each((seg) => {
                const segGeom = seg.geometry && seg.geometry.getCoordinates ? seg.geometry.getCoordinates() : [];
                if (Array.isArray(segGeom)) {
                    segGeom.forEach((pt) => {
                        if (Array.isArray(pt) && pt.length >= 2) {
                            routeCoords.push({ lat: pt[0], lng: pt[1], alt: 0 });
                        }
                    });
                }

                // Разбираем сегменты общественного транспорта (автобусы, метро, трамваи, остановки)
                if (currentRoutingMode === 'masstransit') {
                    const segType = seg.properties.get('type');
                    const segText = seg.properties.get('text') || '';
                    const transports = seg.properties.get('transports') || [];
                    const stops = seg.properties.get('stops') || [];

                    if (segType === 'transport' && transports.length > 0) {
                        const names = transports
                            .map((tr) => {
                                const typeIcon = tr.type === 'underground'
                                    ? '🚇'
                                    : tr.type === 'tramway'
                                        ? '🚊'
                                        : tr.type === 'trolleybus'
                                            ? '🚎'
                                            : '🚌';
                                return `${typeIcon} ${tr.name || ''}`;
                            })
                            .slice(0, 4)
                            .join(', ');

                        const firstStop = stops.length > 0 && stops[0].name ? stops[0].name : '';
                        const lastStop = stops.length > 1 && stops[stops.length - 1].name ? stops[stops.length - 1].name : '';
                        const stopInfo = firstStop && lastStop ? `${firstStop} → ${lastStop}` : segText;
                        transitSteps.push(`<span class="transit-chip">${escapeHtmlStr(names)}</span> ${escapeHtmlStr(stopInfo)}`);
                    } else if (segType === 'walk' && segText) {
                        transitSteps.push(`🚶 ${escapeHtmlStr(segText)}`);
                    } else if (segType === 'transfer' && segText) {
                        transitSteps.push(`🔄 ${escapeHtmlStr(segText)}`);
                    }
                }
            });
        });
    } catch (e) {
        console.warn('Segment parse warning:', e);
    }

    const detailsEl = document.getElementById('routing-details');
    if (detailsEl) {
        if (currentRoutingMode === 'masstransit' && transitSteps.length > 0) {
            detailsEl.innerHTML = transitSteps.map((s) => `<div>${s}</div>`).join('');
            detailsEl.classList.remove('hidden');
        } else {
            detailsEl.innerHTML = '';
            detailsEl.classList.add('hidden');
        }
    }

    lastBuiltRouteData = {
        distanceKm: distKm,
        durationMin: durMin,
        mode: currentRoutingMode,
        points: routeCoords.length >= 2 ? routeCoords : routingPoints.map((p) => ({ lat: p.lat, lng: p.lng, alt: 0 })),
        label: routingPoints[routingPoints.length - 1]?.label || 'Спланированный маршрут'
    };

    const modeNames = {
        pedestrian: 'Пешком',
        bicycle: 'Велосипед',
        masstransit: 'Транспорт',
        auto: 'Авто'
    };
    showToast(`${modeNames[currentRoutingMode]}: ${distKm.toFixed(1)} км (~${Math.max(1, Math.round(durMin))} мин)`);
}

// ==================== РЕЗЕРВНЫЙ РАСЧЁТ ЧЕРЕЗ OSRM ====================
async function handleYandexRouteFallback() {
    if (activeMultiRoute && typeof map !== 'undefined' && map) {
        map.geoObjects.remove(activeMultiRoute);
        activeMultiRoute = null;
    }

    renderRoutingWaypoints();

    if (currentRoutingMode === 'masstransit') {
        showToast('Общественный транспорт для этих точек не найден — попробуй пешком или на авто');
        return;
    }

    const coordsStr = routingPoints.map((p) => `${p.lng},${p.lat}`).join(';');
    const osrmUrls = {
        pedestrian: `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordsStr}?overview=full&alternatives=true&geometries=geojson`,
        bicycle: `https://routing.openstreetmap.de/routed-bike/route/v1/bicycle/${coordsStr}?overview=full&alternatives=true&geometries=geojson`,
        auto: `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordsStr}?overview=full&alternatives=true&geometries=geojson`
    };

    const url = osrmUrls[currentRoutingMode] || osrmUrls.auto;

    try {
        const res = await fetch(url);
        const data = await res.json();

        if (!data.routes || data.routes.length === 0) {
            showToast('Маршрут не найден');
            return;
        }

        const colors = ['#00e6b8', '#38bdf8', '#f59e0b'];
        data.routes.slice(0, 3).forEach((route, idx) => {
            const coords = route.geometry.coordinates.map((c) => [c[1], c[0]]);
            const poly = new ymaps.Polyline(coords, {}, {
                strokeColor: colors[idx % colors.length],
                strokeWidth: idx === 0 ? 5 : 3,
                strokeOpacity: idx === 0 ? 0.9 : 0.45
            });
            routingCollection.add(poly);
        });

        const main = data.routes[0];
        const distKm = main.distance / 1000;
        const durMin = main.duration / 60;

        updateRoutingInfoUI(distKm, durMin);

        const routePts = main.geometry.coordinates.map((c) => ({ lat: c[1], lng: c[0], alt: 0 }));
        lastBuiltRouteData = {
            distanceKm: distKm,
            durationMin: durMin,
            mode: currentRoutingMode,
            points: routePts,
            label: routingPoints[routingPoints.length - 1]?.label || 'Спланированный маршрут'
        };

        const bounds = routingCollection.getBounds();
        if (bounds) {
            map.setBounds(bounds, { checkZoomRange: true, zoomMargin: 60, duration: 350 });
        }

        showToast(`Маршрут (резерв OSRM): ${distKm.toFixed(1)} км (~${Math.max(1, Math.round(durMin))} мин)`);
    } catch (err) {
        console.warn('OSRM fallback error:', err);
        showToast('Не удалось построить маршрут — проверь интернет');
    }
}

// ==================== СОХРАНЕНИЕ СПЛАНИРОВАННОГО МАРШРУТА ====================
function saveRoutingRoute() {
    if (!lastBuiltRouteData && routingPoints.length < 2) {
        showToast('Сначала построй маршрут');
        return;
    }

    const modeLabels = {
        pedestrian: '🚶 Пешком',
        bicycle: '🚴 Велосипед',
        masstransit: '🚌 Транспорт',
        auto: '🚗 Авто'
    };

    const distKm = lastBuiltRouteData ? lastBuiltRouteData.distanceKm : 0;
    const durSec = lastBuiltRouteData ? Math.round(lastBuiltRouteData.durationMin * 60) : 0;
    const routePts = lastBuiltRouteData
        ? lastBuiltRouteData.points
        : routingPoints.map((p) => ({ lat: p.lat, lng: p.lng, alt: 0 }));

    const routeObj = {
        id: Date.now(),
        date: new Date().toLocaleString(),
        points: routePts,
        distance: distKm,
        time: durSec,
        avgSpeed: durSec > 0 ? distKm / (durSec / 3600) : 0,
        maxSpeed: 0,
        calories: typeof calcCalories === 'function' ? calcCalories(distKm, durSec) : 0,
        color: (typeof userSettings !== 'undefined' && userSettings.color) ? userSettings.color : '#00e6b8',
        weather: `${modeLabels[currentRoutingMode] || '🧭'} → ${lastBuiltRouteData?.label || 'Маршрут'}`,
        layer: (typeof userSettings !== 'undefined' && userSettings.layer) ? userSettings.layer : 'scheme'
    };

    if (typeof routeHistory !== 'undefined') {
        routeHistory.push(routeObj);
        localStorage.setItem('bike_routes', JSON.stringify(routeHistory));
        if (typeof recalculateOdometer === 'function') recalculateOdometer();
        if (typeof updateHistoryUI === 'function') updateHistoryUI();
        if (typeof updateProgressBar === 'function') updateProgressBar();
        showToast('✅ Маршрут сохранён в историю!');
    }
}

// ==================== ПОИСК ПО КАРТЕ КАЗАНИ (ЗДАНИЯ, ОСТАНОВКИ, МЕЧЕТИ, POI) ====================
async function performMapSearch(query) {
    const dropdown = document.getElementById('map-search-results');
    if (!dropdown) return;

    const qLower = query.toLowerCase();
    const results = [];

    // 1. Поиск по базе мечетей (включая добавленные пользователем)
    const allMosques = typeof getAllMosques === 'function'
        ? getAllMosques()
        : (typeof KAZAN_MOSQUES !== 'undefined' ? KAZAN_MOSQUES : []);

    allMosques.forEach((m) => {
        if (
            m.name.toLowerCase().includes(qLower) ||
            (m.address && m.address.toLowerCase().includes(qLower))
        ) {
            results.push({
                type: 'mosque',
                icon: '🕌',
                title: m.name,
                subtitle: `${m.address || ''} · ${getDistrictLabel(m.district)}`,
                lat: m.lat,
                lng: m.lng,
                mosqueId: m.id
            });
        }
    });

    // 2. Поиск по сохранённым POI
    try {
        const pois = JSON.parse(localStorage.getItem('bike_pois')) || [];
        pois.forEach((p) => {
            if (p.name && p.name.toLowerCase().includes(qLower)) {
                results.push({
                    type: 'poi',
                    icon: '📍',
                    title: p.name,
                    subtitle: 'Моя точка (POI)',
                    lat: p.lat,
                    lng: p.lng
                });
            }
        });
    } catch (e) {}

    // 3. Поиск улиц, зданий, остановок и объектов Казани через геокодер Яндекса
    if (typeof ymaps !== 'undefined') {
        try {
            const hasKazan = /казан|kazan|салмач|куюк|дербыш|осинов|юдин|мирн|высок/i.test(query);
            const geoQuery = hasKazan ? query : `Казань, ${query}`;
            const geoRes = await ymaps.geocode(geoQuery, {
                boundedBy: [[55.62, 48.82], [55.97, 49.38]],
                strictBounds: false,
                results: 6
            });

            geoRes.geoObjects.each((obj) => {
                const coords = obj.geometry.getCoordinates();
                const name = obj.properties.get('name') || query;
                const desc = obj.properties.get('description') || obj.getAddressLine() || '';
                const kind = obj.properties.get('metaDataProperty.GeocoderMetaData.kind') || '';

                const icon = kind === 'metro'
                    ? '🚇'
                    : kind === 'house'
                        ? '🏢'
                        : kind === 'street'
                            ? '🛣️'
                            : '📌';

                results.push({
                    type: 'geo',
                    icon,
                    title: name,
                    subtitle: desc,
                    lat: coords[0],
                    lng: coords[1]
                });
            });
        } catch (err) {
            console.warn('Geocode search error:', err);
        }
    }

    renderMapSearchResults(results.slice(0, 10));
}

function renderMapSearchResults(items) {
    const dropdown = document.getElementById('map-search-results');
    if (!dropdown) return;

    if (!items.length) {
        dropdown.innerHTML = `<div class="search-result-item"><div class="search-result-sub">Ничего не найдено в Казани</div></div>`;
        dropdown.classList.remove('hidden');
        return;
    }

    dropdown.innerHTML = '';
    items.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'search-result-item';

        const main = document.createElement('div');
        main.className = 'search-result-main';
        main.innerHTML = `
            <div class="search-result-title">${item.icon} ${escapeHtmlStr(item.title)}</div>
            <div class="search-result-sub">${escapeHtmlStr(item.subtitle)}</div>
        `;
        main.onclick = () => selectMapSearchResult(item);

        const routeBtn = document.createElement('button');
        routeBtn.className = 'search-result-route-btn';
        routeBtn.textContent = '🧭';
        routeBtn.title = 'Построить маршрут сюда';
        routeBtn.onclick = (e) => {
            e.stopPropagation();
            hideMapSearchResults();
            routeFromMeTo(item.lat, item.lng, item.title);
        };

        row.appendChild(main);
        row.appendChild(routeBtn);
        dropdown.appendChild(row);
    });

    dropdown.classList.remove('hidden');
}

function selectMapSearchResult(item) {
    hideMapSearchResults();

    if (item.type === 'mosque' && item.mosqueId && typeof focusOnMosque === 'function') {
        if (typeof isMosquesMode !== 'undefined' && !isMosquesMode && typeof toggleMosquesMode === 'function') {
            toggleMosquesMode(true);
        }
        focusOnMosque(item.mosqueId, true);
        return;
    }

    if (typeof map === 'undefined' || !map) return;

    if (searchPlacemark) {
        map.geoObjects.remove(searchPlacemark);
    }

    searchPlacemark = new ymaps.Placemark(
        [item.lat, item.lng],
        {
            balloonContentHeader: `${item.icon} ${escapeHtmlStr(item.title)}`,
            balloonContentBody: `
                <div style="font-size:13px; margin-bottom:8px;">${escapeHtmlStr(item.subtitle)}</div>
                <button onclick="routeFromMeTo(${item.lat}, ${item.lng}, '${escapeHtmlStr(item.title).replace(/'/g, "\\'")}')"
                    style="padding:7px 12px; border:none; border-radius:10px; background:#00e6b8; color:#0f172a; font-weight:700; cursor:pointer;">
                    🧭 Маршрут сюда
                </button>
            `
        },
        {
            preset: 'islands#orangeIcon'
        }
    );

    map.geoObjects.add(searchPlacemark);
    map.setCenter([item.lat, item.lng], 16, { duration: 450 });
    searchPlacemark.balloon.open();
}

function hideMapSearchResults() {
    const dropdown = document.getElementById('map-search-results');
    if (dropdown) dropdown.classList.add('hidden');
}

function clearMapSearch() {
    const input = document.getElementById('map-search-input');
    const clearBtn = document.getElementById('map-search-clear');
    if (input) input.value = '';
    if (clearBtn) clearBtn.classList.add('hidden');
    hideMapSearchResults();

    if (searchPlacemark && typeof map !== 'undefined' && map) {
        map.geoObjects.remove(searchPlacemark);
        searchPlacemark = null;
    }
}

// Глобальная регистрация
window.initRoutingModule = initRoutingModule;
window.openRouting = openRouting;
window.closeRouting = closeRouting;
window.clearRouting = clearRouting;
window.setRoutingMode = setRoutingMode;
window.addMyLocationToRouting = addMyLocationToRouting;
window.buildRouteFromRouting = buildRouteFromRouting;
window.saveRoutingRoute = saveRoutingRoute;
window.routeFromMeTo = routeFromMeTo;
window.clearMapSearch = clearMapSearch;
window.toggleSetManualStartMode = toggleSetManualStartMode;
window.handleRoutingMapClick = handleRoutingMapClick;
window.handleManualStartMapClick = handleManualStartMapClick;
