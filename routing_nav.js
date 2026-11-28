// ==================== МАРШРУТЫ 4 ВИДОВ, НАВИГАТОР «ПОЕХАЛИ», РИСОВАНИЕ И ПОИСК ====================
window.KN = window.KN || {};

const KNRouting = (() => {
    let mapRef = null;
    let waypointsCollection = null;
    let fallbackRouteCollection = null;
    let drawCollection = null;
    let activeMultiRoute = null;
    let searchPlacemark = null;

    let isRoutingOpen = false;
    let isDrawMode = false;
    let snapToRoads = true;
    let currentMode = 'pedestrian'; // pedestrian | bicycle | masstransit | auto

    let waypoints = []; // [{ lat, lng, label }]
    let activeRoute = null; // { mode, distanceKm, durationMin, points: [{lat,lng,alt}], steps: [...], label, transitHtml }

    // Состояние живой навигации («Поехали»)
    let isNavigating = false;
    let navFollowCamera = true;
    let navWatchId = null;
    let navWakeLock = null;
    let navStepIndex = 0;
    let announcedSteps = new Set();
    let offRouteSince = 0;
    let isRerouting = false;
    let lastCameraMoveTs = 0;
    let isProgrammaticMove = false;

    // Поиск
    let searchTimer = null;

    // ==================== ГЕОМЕТРИЯ И МАТЕМАТИКА ====================
    function haversineKm(lat1, lng1, lat2, lng2) {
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

    function bearingDeg(lat1, lng1, lat2, lng2) {
        const p1 = (lat1 * Math.PI) / 180;
        const p2 = (lat2 * Math.PI) / 180;
        const dL = ((lng2 - lng1) * Math.PI) / 180;
        const y = Math.sin(dL) * Math.cos(p2);
        const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
        return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    }

    function formatDistShort(meters) {
        if (meters < 1000) {
            const rounded = meters < 100 ? Math.max(10, Math.round(meters / 10) * 10) : Math.round(meters / 50) * 50;
            return `${rounded} ${KN.I18n.t('m')}`;
        }
        return `${(meters / 1000).toFixed(1)} ${KN.I18n.t('km')}`;
    }

    function getUserRefCoords() {
        if (typeof KN.getUserCoords === 'function') return KN.getUserCoords();
        return KN.KAZAN_CENTER || [55.7961, 49.1064];
    }

    // Генерация геометрических поворотов по линии (если движок не отдал детальные шаги)
    function deriveGeometricSteps(pts) {
        if (!pts || pts.length < 2) return [];
        const steps = [];
        let lastTurnIdx = 0;

        for (let i = 1; i < pts.length - 1; i++) {
            const dPrev = haversineKm(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng) * 1000;
            const dNext = haversineKm(pts[i].lat, pts[i].lng, pts[i + 1].lat, pts[i + 1].lng) * 1000;
            if (dPrev < 12 || dNext < 12) continue;

            const b1 = bearingDeg(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
            const b2 = bearingDeg(pts[i].lat, pts[i].lng, pts[i + 1].lat, pts[i + 1].lng);
            const delta = ((b2 - b1 + 540) % 360) - 180;

            if (Math.abs(delta) >= 36) {
                // Не спамим поворотами ближе 35 м друг к другу
                const sinceLast = haversineKm(pts[lastTurnIdx].lat, pts[lastTurnIdx].lng, pts[i].lat, pts[i].lng) * 1000;
                if (sinceLast < 35 && steps.length > 0) continue;

                let icon = 'straight';
                let text = 'Двигайтесь прямо';
                if (Math.abs(delta) > 145) {
                    icon = 'uTurn';
                    text = 'Выполните разворот';
                } else if (delta > 36) {
                    icon = 'turnRight';
                    text = delta > 110 ? 'Резкий поворот направо' : 'Поверните направо';
                } else if (delta < -36) {
                    icon = 'turnLeft';
                    text = delta < -110 ? 'Резкий поворот налево' : 'Поверните налево';
                }

                steps.push({
                    lat: pts[i].lat,
                    lng: pts[i].lng,
                    pointIndex: i,
                    icon,
                    text
                });
                lastTurnIdx = i;
            }
        }

        const end = pts[pts.length - 1];
        steps.push({
            lat: end.lat,
            lng: end.lng,
            pointIndex: pts.length - 1,
            icon: 'flag',
            text: 'Вы прибыли к цели',
            isFinal: true
        });

        return steps;
    }

    function iconFromText(text, segType) {
        if (segType === 'transport') return 'bus';
        const s = String(text || '').toLowerCase();
        if (/разворот|u-turn/.test(s)) return 'uTurn';
        if (/налево|левее|left/.test(s)) return 'turnLeft';
        if (/направо|правее|right/.test(s)) return 'turnRight';
        if (/прибыл|финиш|цель|arrive/.test(s)) return 'flag';
        return 'straight';
    }

    // ==================== ОТКРЫТИЕ / ЗАКРЫТИЕ ШТОРКИ МАРШРУТА ====================
    function open(keepPoints = false) {
        isRoutingOpen = true;
        if (!keepPoints) {
            clearMapObjects();
            waypoints = [];
            activeRoute = null;
            updateRoutingUI();
        }
        if (typeof KN.openSheet === 'function') {
            KN.openSheet('routing');
        }
    }

    function close() {
        isRoutingOpen = false;
        if (isDrawMode) toggleDrawMode(false);
        if (!isNavigating) {
            clearMapObjects();
            waypoints = [];
            activeRoute = null;
            updateRoutingUI();
        }
        if (typeof KN.closeAllSheets === 'function') {
            KN.closeAllSheets();
        }
    }

    function clearMapObjects() {
        if (waypointsCollection) waypointsCollection.removeAll();
        if (fallbackRouteCollection) fallbackRouteCollection.removeAll();
        if (drawCollection) drawCollection.removeAll();
        if (activeMultiRoute && mapRef) {
            mapRef.geoObjects.remove(activeMultiRoute);
            activeMultiRoute = null;
        }
        if (KN.WeatherElev && KN.WeatherElev.isElevationEnabled()) {
            KN.WeatherElev.clearMapElevation();
        }
    }

    function clear() {
        if (isNavigating) stopNavigation(true);
        clearMapObjects();
        waypoints = [];
        activeRoute = null;
        updateRoutingUI();
        const detailsEl = document.getElementById('routing-details');
        if (detailsEl) {
            detailsEl.innerHTML = '';
            detailsEl.classList.add('hidden');
        }
        KN.Audio.play('tap');
        KN.toast('Маршрут очищен');
    }

    // ==================== РЕЖИМ ТРАНСПОРТА И ПРИЛИПАНИЕ К ДОРОГАМ ====================
    function setMode(mode) {
        currentMode = mode;
        document.querySelectorAll('#routing-modes .seg-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.mode === mode);
        });
        KN.Audio.play('tap');
        if (waypoints.length >= 2) {
            build();
        }
    }

    function toggleSnapToRoads() {
        snapToRoads = !snapToRoads;
        const btn = document.getElementById('btn-snap-mode');
        if (btn) {
            btn.classList.toggle('active', snapToRoads);
            btn.textContent = snapToRoads ? 'По дорогам' : 'По прямой';
        }
        KN.Audio.play('tap');
        if (waypoints.length >= 2) {
            if (snapToRoads) build();
            else buildStraightLineRoute();
        }
    }

    // ==================== ТОЧКИ МАРШРУТА ====================
    function renderWaypoints() {
        if (!waypointsCollection) return;
        waypointsCollection.removeAll();

        waypoints.forEach((p, idx) => {
            const label = idx === 0 ? 'А' : idx === waypoints.length - 1 ? 'Б' : String(idx + 1);
            const preset = idx === 0
                ? 'islands#darkGreenStretchyIcon'
                : idx === waypoints.length - 1
                    ? 'islands#redStretchyIcon'
                    : 'islands#blueStretchyIcon';

            const pm = new ymaps.Placemark(
                [p.lat, p.lng],
                { iconContent: label, balloonContent: KN.escapeHtml(p.label || `Точка ${idx + 1}`) },
                { preset }
            );
            waypointsCollection.add(pm);
        });
    }

    function addPoint(lat, lng, label) {
        waypoints.push({
            lat: Number(lat),
            lng: Number(lng),
            label: label || `Точка ${waypoints.length + 1}`
        });
        renderWaypoints();
        updateRoutingUI();
    }

    function addMyLocation() {
        const coords = getUserRefCoords();
        if (waypoints.length > 0 && waypoints[0].isStartMe) {
            waypoints[0] = { lat: coords[0], lng: coords[1], label: 'Моё местоположение', isStartMe: true };
        } else {
            waypoints.unshift({ lat: coords[0], lng: coords[1], label: 'Моё местоположение', isStartMe: true });
        }
        renderWaypoints();
        updateRoutingUI();
        KN.Audio.play('tap');

        if (waypoints.length >= 2) {
            snapToRoads ? build() : buildStraightLineRoute();
        } else {
            KN.toast('Старт задан — укажи точку назначения на карте');
        }
    }

    function routeFromMeTo(lat, lng, destLabel = 'Пункт назначения') {
        if (isNavigating) stopNavigation(true);
        const start = getUserRefCoords();
        open(false);

        waypoints = [
            { lat: start[0], lng: start[1], label: 'Моё местоположение', isStartMe: true },
            { lat: Number(lat), lng: Number(lng), label: destLabel }
        ];
        renderWaypoints();
        updateRoutingUI();
        build();
    }

    function updateRoutingUI() {
        const ptsEl = document.getElementById('routing-points-count');
        const distEl = document.getElementById('routing-distance');
        const timeEl = document.getElementById('routing-time');
        const subEl = document.getElementById('routing-subtitle');
        const goBtn = document.getElementById('btn-start-nav');

        if (ptsEl) ptsEl.textContent = `Точек: ${waypoints.length}`;

        if (activeRoute) {
            if (distEl) distEl.textContent = `${activeRoute.distanceKm.toFixed(1)} ${KN.I18n.t('km')}`;
            if (timeEl) timeEl.textContent = `~${Math.max(1, Math.round(activeRoute.durationMin))} ${KN.I18n.t('min')}`;
            if (subEl) subEl.textContent = activeRoute.label || 'Маршрут готов — нажми «Поехали»';
            if (goBtn) goBtn.disabled = false;
        } else {
            if (distEl) distEl.textContent = '-- км';
            if (timeEl) timeEl.textContent = '-- мин';
            if (subEl) {
                subEl.textContent = waypoints.length === 0
                    ? 'Кликни по карте или выбери «От меня»'
                    : 'Добавь точку назначения на карте';
            }
            if (goBtn) goBtn.disabled = true;
        }
    }

    // ==================== ПОСТРОЕНИЕ МАРШРУТА (ЯНДЕКС MULTIROUTE + OSRM) ====================
    function build() {
        if (waypoints.length < 2) {
            KN.toast('Укажи минимум 2 точки на карте');
            return;
        }
        if (!mapRef) return;

        if (!snapToRoads) {
            buildStraightLineRoute();
            return;
        }

        clearMapObjects();
        const subEl = document.getElementById('routing-subtitle');
        if (subEl) subEl.textContent = 'Рассчитываем оптимальный путь...';

        const referencePoints = waypoints.map((p) => [p.lat, p.lng]);
        const strokeByMode = {
            pedestrian: '#10b981',
            bicycle: '#06b6d4',
            masstransit: '#a855f7',
            auto: '#f59e0b'
        };

        try {
            activeMultiRoute = new ymaps.multiRouter.MultiRoute(
                {
                    referencePoints,
                    params: {
                        routingMode: currentMode,
                        results: 3
                    }
                },
                {
                    boundsAutoApply: !isNavigating,
                    zoomMargin: [110, 64, 240, 32],
                    routeActiveStrokeWidth: 5,
                    routeActiveStrokeColor: strokeByMode[currentMode] || '#10b981',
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
                    buildWithOSRMFallback();
                    return;
                }
                parseYandexActiveRoute();
            });

            activeMultiRoute.events.add('activeroutechange', () => {
                parseYandexActiveRoute();
            });

            activeMultiRoute.model.events.add('requestfail', () => {
                buildWithOSRMFallback();
            });

            mapRef.geoObjects.add(activeMultiRoute);
        } catch (err) {
            console.warn('MultiRoute init error:', err);
            buildWithOSRMFallback();
        }
    }

    function parseYandexActiveRoute() {
        if (!activeMultiRoute) return;
        const route = activeMultiRoute.getActiveRoute();
        if (!route) return;

        const distObj = route.properties.get('distance');
        const durObj = route.properties.get('duration');
        const distKm = distObj && typeof distObj.value === 'number' ? distObj.value / 1000 : 0;
        const durMin = durObj && typeof durObj.value === 'number' ? durObj.value / 60 : 0;

        const allCoords = [];
        const rawSteps = [];
        const transitLines = [];

        try {
            const paths = route.getPaths();
            paths.each((path) => {
                const segments = path.getSegments();
                segments.each((seg) => {
                    const segCoords = seg.geometry && seg.geometry.getCoordinates ? seg.geometry.getCoordinates() : [];
                    const startPtIdx = allCoords.length;

                    if (Array.isArray(segCoords)) {
                        segCoords.forEach((pt) => {
                            if (Array.isArray(pt) && pt.length >= 2) {
                                allCoords.push({ lat: pt[0], lng: pt[1], alt: 0 });
                            }
                        });
                    }

                    const segType = seg.properties.get('type') || '';
                    const segText = seg.properties.get('text') || '';
                    const transports = seg.properties.get('transports') || [];
                    const stops = seg.properties.get('stops') || [];

                    if (segCoords.length > 0 && segText) {
                        let stepLabel = segText;
                        if (segType === 'transport' && transports.length > 0) {
                            const names = transports.map((tr) => tr.name).filter(Boolean).slice(0, 4).join(', ');
                            const firstStop = stops[0]?.name || '';
                            const lastStop = stops.length > 1 ? stops[stops.length - 1]?.name : '';
                            stepLabel = names ? `Транспорт ${names}${lastStop ? ` до ост. ${lastStop}` : ''}` : segText;

                            const stopStr = firstStop && lastStop ? `${firstStop} → ${lastStop}` : segText;
                            transitLines.push(`<span class="transit-chip">${KN.escapeHtml(names || 'Транспорт')}</span> ${KN.escapeHtml(stopStr)}`);
                        } else if (segType === 'walk' && currentMode === 'masstransit') {
                            transitLines.push(`Пешком: ${KN.escapeHtml(segText)}`);
                        } else if (segType === 'transfer' && currentMode === 'masstransit') {
                            transitLines.push(`Пересадка: ${KN.escapeHtml(segText)}`);
                        }

                        rawSteps.push({
                            lat: segCoords[0][0],
                            lng: segCoords[0][1],
                            pointIndex: startPtIdx,
                            icon: iconFromText(stepLabel, segType),
                            text: stepLabel
                        });
                    }
                });
            });
        } catch (err) {
            console.warn('Segment parse warning:', err);
        }

        const finalPoints = allCoords.length >= 2
            ? allCoords
            : waypoints.map((p) => ({ lat: p.lat, lng: p.lng, alt: 0 }));

        // Если сегменты Яндекса слишком скудные — дополняем геометрическими поворотами
        let steps = rawSteps;
        if (steps.length < 2 && finalPoints.length >= 3) {
            steps = deriveGeometricSteps(finalPoints);
        } else if (steps.length > 0) {
            const endPt = finalPoints[finalPoints.length - 1];
            steps.push({
                lat: endPt.lat,
                lng: endPt.lng,
                pointIndex: finalPoints.length - 1,
                icon: 'flag',
                text: 'Вы прибыли к цели',
                isFinal: true
            });
        }

        const destName = waypoints[waypoints.length - 1]?.label || 'Маршрут';
        activeRoute = {
            mode: currentMode,
            distanceKm: distKm,
            durationMin: durMin,
            points: finalPoints,
            steps,
            label: destName,
            transitHtml: transitLines.join('<br>')
        };

        renderTransitDetails(transitLines);
        updateRoutingUI();

        if (isNavigating) {
            navStepIndex = 0;
            announcedSteps.clear();
            isRerouting = false;
            updateNavigationBanner(getUserRefCoords()[0], getUserRefCoords()[1]);
        } else {
            KN.Audio.play('tap');
        }

        // Если включена карта высот — сразу обновляем рельеф под новый маршрут
        if (KN.WeatherElev && KN.WeatherElev.isElevationEnabled()) {
            KN.WeatherElev.showRouteElevation(finalPoints);
        }
    }

    function renderTransitDetails(lines) {
        const detailsEl = document.getElementById('routing-details');
        if (!detailsEl) return;
        if (currentMode === 'masstransit' && lines.length > 0) {
            detailsEl.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
            detailsEl.classList.remove('hidden');
        } else {
            detailsEl.innerHTML = '';
            detailsEl.classList.add('hidden');
        }
    }

    // ==================== РЕЗЕРВНЫЙ РАСЧЁТ ЧЕРЕЗ OSRM (С ПОШАГОВЫМИ МАНЁВРАМИ) ====================
    async function buildWithOSRMFallback() {
        if (activeMultiRoute && mapRef) {
            mapRef.geoObjects.remove(activeMultiRoute);
            activeMultiRoute = null;
        }
        renderWaypoints();

        if (currentMode === 'masstransit') {
            KN.toast('Общественный транспорт для этих точек не найден — попробуй пешком или авто');
            activeRoute = null;
            updateRoutingUI();
            return;
        }

        const coordsStr = waypoints.map((p) => `${p.lng},${p.lat}`).join(';');
        const endpoints = {
            pedestrian: `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordsStr}?overview=full&steps=true&geometries=geojson`,
            bicycle: `https://routing.openstreetmap.de/routed-bike/route/v1/bicycle/${coordsStr}?overview=full&steps=true&geometries=geojson`,
            auto: `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordsStr}?overview=full&steps=true&geometries=geojson`
        };

        try {
            const resp = await fetch(endpoints[currentMode] || endpoints.auto);
            const data = await resp.json();
            if (!data.routes || !data.routes.length) {
                KN.toast('Маршрут не найден');
                return;
            }

            const main = data.routes[0];
            const polyCoords = main.geometry.coordinates.map((c) => [c[1], c[0]]);
            const strokeColor = currentMode === 'bicycle' ? '#06b6d4' : currentMode === 'auto' ? '#f59e0b' : '#10b981';

            const poly = new ymaps.Polyline(polyCoords, {}, {
                strokeColor,
                strokeWidth: 5,
                strokeOpacity: 0.92
            });
            fallbackRouteCollection.add(poly);

            const pts = polyCoords.map((c) => ({ lat: c[0], lng: c[1], alt: 0 }));
            const steps = parseOsrmSteps(main.legs || [], pts);

            activeRoute = {
                mode: currentMode,
                distanceKm: main.distance / 1000,
                durationMin: main.duration / 60,
                points: pts,
                steps: steps.length ? steps : deriveGeometricSteps(pts),
                label: waypoints[waypoints.length - 1]?.label || 'Маршрут',
                transitHtml: ''
            };

            updateRoutingUI();

            if (!isNavigating) {
                const bounds = fallbackRouteCollection.getBounds();
                if (bounds) {
                    mapRef.setBounds(bounds, { checkZoomRange: true, zoomMargin: 70, duration: 350 });
                }
            } else {
                navStepIndex = 0;
                announcedSteps.clear();
                isRerouting = false;
            }

            if (KN.WeatherElev && KN.WeatherElev.isElevationEnabled()) {
                KN.WeatherElev.showRouteElevation(pts);
            }
        } catch (err) {
            console.warn('OSRM fallback error:', err);
            KN.toast('Ошибка построения маршрута — проверь интернет');
        }
    }

    function parseOsrmSteps(legs, fullPts) {
        const out = [];
        legs.forEach((leg) => {
            (leg.steps || []).forEach((s) => {
                const loc = s.maneuver?.location;
                if (!loc || loc.length < 2) return;
                const mod = s.maneuver.modifier || '';
                const type = s.maneuver.type || '';
                const street = s.name ? ` на ${s.name}` : '';

                let icon = 'straight';
                let text = `Двигайтесь прямо${street}`;
                if (type === 'arrive') {
                    icon = 'flag';
                    text = 'Вы прибыли к цели';
                } else if (mod.includes('uturn')) {
                    icon = 'uTurn';
                    text = `Выполните разворот${street}`;
                } else if (mod.includes('left')) {
                    icon = 'turnLeft';
                    text = `Поверните налево${street}`;
                } else if (mod.includes('right')) {
                    icon = 'turnRight';
                    text = `Поверните направо${street}`;
                }

                out.push({
                    lat: loc[1],
                    lng: loc[0],
                    icon,
                    text,
                    isFinal: type === 'arrive'
                });
            });
        });

        if (out.length === 0 && fullPts.length >= 2) {
            return deriveGeometricSteps(fullPts);
        }
        return out;
    }

    // ==================== ПОСТРОЕНИЕ ПРЯМОЙ ЛИНИИ (СВОБОДНОЕ РИСОВАНИЕ) ====================
    function buildStraightLineRoute() {
        clearMapObjects();
        renderWaypoints();
        if (waypoints.length < 2) {
            activeRoute = null;
            updateRoutingUI();
            return;
        }

        let distKm = 0;
        for (let i = 1; i < waypoints.length; i++) {
            distKm += haversineKm(waypoints[i - 1].lat, waypoints[i - 1].lng, waypoints[i].lat, waypoints[i].lng);
        }

        const coords = waypoints.map((p) => [p.lat, p.lng]);
        const poly = new ymaps.Polyline(coords, {}, {
            strokeColor: '#10b981',
            strokeWidth: 4,
            strokeStyle: 'shortdash',
            strokeOpacity: 0.9
        });
        drawCollection.add(poly);

        const speedKmh = currentMode === 'auto' ? 40 : currentMode === 'bicycle' ? 16 : 5;
        const pts = waypoints.map((p) => ({ lat: p.lat, lng: p.lng, alt: 0 }));

        activeRoute = {
            mode: currentMode,
            distanceKm: distKm,
            durationMin: (distKm / speedKmh) * 60,
            points: pts,
            steps: deriveGeometricSteps(pts),
            label: 'Нарисованный маршрут',
            transitHtml: ''
        };

        updateRoutingUI();

        const distDisplay = document.getElementById('distance-display');
        if (distDisplay) distDisplay.textContent = distKm.toFixed(2);
    }

    // ==================== РЕЖИМ РИСОВАНИЯ ИЗ ПАНЕЛИ ТРЕКЕРА ====================
    function toggleDrawMode(forceState) {
        const next = typeof forceState === 'boolean' ? forceState : !isDrawMode;
        isDrawMode = next;

        const btnManual = document.getElementById('btn-manual');
        const btnUndo = document.getElementById('btn-undo');
        const btnClear = document.getElementById('btn-clear');
        const btnSave = document.getElementById('btn-save');

        if (btnManual) btnManual.classList.toggle('active', isDrawMode);
        if (btnUndo) btnUndo.classList.toggle('hidden', !isDrawMode);
        if (btnClear) btnClear.classList.toggle('hidden', !isDrawMode);

        if (isDrawMode) {
            clearMapObjects();
            waypoints = [];
            activeRoute = null;
            if (btnSave) btnSave.classList.add('hidden');
            KN.Audio.play('tap');
            KN.toast(snapToRoads
                ? 'Рисование по дорогам: ставь точки на карте, затем открой «Маршрут» или сохрани'
                : 'Свободное рисование: кликай по карте для построения трека');
        } else {
            if (waypoints.length >= 2 && activeRoute) {
                if (btnSave) btnSave.classList.remove('hidden');
                // Открываем панель маршрута, чтобы сразу была кнопка «Поехали»
                open(true);
                KN.toast(`Маршрут готов: ${activeRoute.distanceKm.toFixed(1)} км — можно нажать «Поехали»`);
            }
        }
    }

    function undoDrawPoint() {
        if (waypoints.length === 0) return;
        waypoints.pop();
        if (waypoints.length >= 2) {
            snapToRoads ? build() : buildStraightLineRoute();
        } else {
            clearMapObjects();
            renderWaypoints();
            activeRoute = null;
            updateRoutingUI();
        }
        KN.Audio.play('tap');
    }

    function clearDraw() {
        clear();
        const btnSave = document.getElementById('btn-save');
        if (btnSave) btnSave.classList.add('hidden');
    }

    // ==================== ЖИВОЙ НАВИГАТОР («ПОЕХАЛИ») ====================
    async function requestWakeLock() {
        if (!('wakeLock' in navigator)) return;
        try {
            navWakeLock = await navigator.wakeLock.request('screen');
        } catch (e) {}
    }

    function releaseWakeLock() {
        if (navWakeLock) {
            navWakeLock.release().catch(() => {});
            navWakeLock = null;
        }
    }

    function startNavigation() {
        if (!activeRoute || !activeRoute.points || activeRoute.points.length < 2) {
            KN.toast('Сначала построй маршрут');
            return;
        }

        isNavigating = true;
        navFollowCamera = true;
        navStepIndex = 0;
        announcedSteps.clear();
        offRouteSince = 0;
        isRerouting = false;

        // Закрываем шторку, показываем верхний баннер навигации и телеметрию
        if (typeof KN.closeAllSheets === 'function') KN.closeAllSheets();
        const navBanner = document.getElementById('nav-banner');
        const teleBar = document.getElementById('telemetry-bar');
        const recenterBtn = document.getElementById('btn-nav-recenter');
        if (navBanner) navBanner.classList.remove('hidden');
        if (teleBar) teleBar.classList.remove('hidden');
        if (recenterBtn) recenterBtn.classList.add('hidden');

        requestWakeLock();

        const [lat, lng] = getUserRefCoords();
        if (mapRef) {
            isProgrammaticMove = true;
            mapRef.setCenter([lat, lng], 16, { duration: 400 }).finally(() => {
                setTimeout(() => { isProgrammaticMove = false; }, 450);
            });
        }

        updateNavigationBanner(lat, lng);

        const firstInstruction = activeRoute.steps[0]?.text || 'Маршрут запущен';
        KN.Audio.notifyManeuver(`Маршрут запущен. ${firstInstruction}`, false);

        // Запускаем точное отслеживание GPS для живого ведения
        if (navigator.geolocation && navWatchId === null) {
            navWatchId = navigator.geolocation.watchPosition(
                (pos) => {
                    const nLat = pos.coords.latitude;
                    const nLng = pos.coords.longitude;
                    const speedKmh = pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0;

                    if (typeof KN.setUserCoords === 'function') {
                        KN.setUserCoords(nLat, nLng, false);
                    }
                    const spEl = document.getElementById('speed-display');
                    if (spEl) spEl.textContent = speedKmh.toFixed(1);

                    onNavigationPosition(nLat, nLng, speedKmh);
                },
                (err) => console.warn('Nav GPS watch error:', err),
                { enableHighAccuracy: true, maximumAge: 1000, timeout: 8000 }
            );
        }
    }

    function stopNavigation(silent = false) {
        if (!isNavigating) return;
        isNavigating = false;
        navFollowCamera = false;
        releaseWakeLock();

        if (navWatchId !== null && navigator.geolocation) {
            navigator.geolocation.clearWatch(navWatchId);
            navWatchId = null;
        }

        const navBanner = document.getElementById('nav-banner');
        if (navBanner) navBanner.classList.add('hidden');

        // Скрываем телеметрию, если не идёт запись GPS-трекера
        const teleBar = document.getElementById('telemetry-bar');
        if (teleBar && typeof KN.isRecordingTrack === 'function' && !KN.isRecordingTrack() && !document.body.classList.contains('tracker-open')) {
            teleBar.classList.add('hidden');
        }

        if (!silent) {
            KN.Audio.play('stop');
            KN.toast('Ведение по маршруту завершено');
        }
    }

    function recenterNavigation() {
        navFollowCamera = true;
        const btn = document.getElementById('btn-nav-recenter');
        if (btn) btn.classList.add('hidden');
        const [lat, lng] = getUserRefCoords();
        if (mapRef) {
            isProgrammaticMove = true;
            mapRef.setCenter([lat, lng], 16, { duration: 350 }).finally(() => {
                setTimeout(() => { isProgrammaticMove = false; }, 400);
            });
        }
    }

    function onNavigationPosition(lat, lng, speedKmh = 0) {
        if (!isNavigating || !activeRoute) return;

        // Автоследование камеры с троттлингом (не лагает на телефонах)
        const now = Date.now();
        if (navFollowCamera && mapRef && (now - lastCameraMoveTs) > 1200) {
            lastCameraMoveTs = now;
            isProgrammaticMove = true;
            mapRef.panTo([lat, lng], { flying: false, duration: 350 }).finally(() => {
                setTimeout(() => { isProgrammaticMove = false; }, 400);
            });
        }

        updateNavigationBanner(lat, lng, speedKmh);
    }

    function updateNavigationBanner(lat, lng, speedKmh = 0) {
        if (!activeRoute || !activeRoute.points || activeRoute.points.length < 2) return;
        const pts = activeRoute.points;

        // 1. Ищем ближайшую точку маршрута
        let nearestIdx = 0;
        let minDistM = Infinity;
        for (let i = 0; i < pts.length; i++) {
            const dM = haversineKm(lat, lng, pts[i].lat, pts[i].lng) * 1000;
            if (dM < minDistM) {
                minDistM = dM;
                nearestIdx = i;
            }
        }

        // 2. Считаем оставшееся расстояние по маршруту от ближайшей точки до финиша
        let remKm = 0;
        for (let i = nearestIdx; i < pts.length - 1; i++) {
            remKm += haversineKm(pts[i].lat, pts[i].lng, pts[i + 1].lat, pts[i + 1].lng);
        }

        const endPt = pts[pts.length - 1];
        const directToEndM = haversineKm(lat, lng, endPt.lat, endPt.lng) * 1000;

        // 3. Проверка прибытия (в радиусе 28 метров от цели)
        if (directToEndM <= 28) {
            updateNavBannerDOM('flag', '0 м', 'Вы прибыли к цели', 0, 0);
            KN.Audio.notifyManeuver('Вы прибыли к цели', true);
            setTimeout(() => stopNavigation(true), 3500);
            return;
        }

        // 4. Проверка схода с маршрута (> 70 м дольше 6 секунд) -> автоперестроение
        if (snapToRoads && minDistM > 70) {
            if (!offRouteSince) offRouteSince = Date.now();
            if ((Date.now() - offRouteSince) > 6000 && !isRerouting) {
                isRerouting = true;
                offRouteSince = 0;
                KN.Audio.play('alert');
                KN.toast('Сход с маршрута — перестраиваем...');
                waypoints[0] = { lat, lng, label: 'Моё местоположение', isStartMe: true };
                build();
                return;
            }
        } else {
            offRouteSince = 0;
        }

        // 5. Находим актуальный следующий манёвр
        const steps = activeRoute.steps || [];
        while (navStepIndex < steps.length - 1) {
            const st = steps[navStepIndex];
            const distToStepM = haversineKm(lat, lng, st.lat, st.lng) * 1000;
            if (distToStepM < 22) {
                navStepIndex++;
            } else {
                break;
            }
        }

        const curStep = steps[navStepIndex] || { lat: endPt.lat, lng: endPt.lng, icon: 'flag', text: 'Двигайтесь к цели' };
        const distToManeuverM = haversineKm(lat, lng, curStep.lat, curStep.lng) * 1000;

        // Умные подсказки перед поворотом (без спама)
        const preWarnDist = currentMode === 'auto' ? 140 : currentMode === 'bicycle' ? 95 : 55;
        const preKey = `pre_${navStepIndex}`;
        const nowKey = `now_${navStepIndex}`;

        if (distToManeuverM <= preWarnDist && distToManeuverM > 30 && !announcedSteps.has(preKey)) {
            announcedSteps.add(preKey);
            KN.Audio.notifyManeuver(`Через ${Math.round(distToManeuverM / 10) * 10} метров ${curStep.text}`, false);
        } else if (distToManeuverM <= 30 && !announcedSteps.has(nowKey)) {
            announcedSteps.add(nowKey);
            KN.Audio.notifyManeuver(curStep.text, Boolean(curStep.isFinal));
        }

        // Расчёт оставшегося времени и ETA
        const defaultSpeed = currentMode === 'auto' ? 32 : currentMode === 'bicycle' ? 15 : currentMode === 'masstransit' ? 20 : 4.8;
        const effSpeed = speedKmh > 3 ? (speedKmh * 0.6 + defaultSpeed * 0.4) : defaultSpeed;
        const remMin = Math.max(1, Math.round((remKm / effSpeed) * 60));

        updateNavBannerDOM(curStep.icon, formatDistShort(distToManeuverM), curStep.text, remKm, remMin);
    }

    function updateNavBannerDOM(iconName, distLabel, instruction, remKm, remMin) {
        const iconWrap = document.getElementById('nav-maneuver-icon');
        const distEl = document.getElementById('nav-maneuver-dist');
        const textEl = document.getElementById('nav-maneuver-text');
        const remTimeEl = document.getElementById('nav-rem-time');
        const remDistEl = document.getElementById('nav-rem-dist');
        const etaEl = document.getElementById('nav-eta');

        if (iconWrap) iconWrap.innerHTML = `<span class="ico">${KN.Icons.svg(iconName || 'navArrow', 24)}</span>`;
        if (distEl) distEl.textContent = distLabel;
        if (textEl) textEl.textContent = instruction;
        if (remTimeEl) remTimeEl.textContent = `${remMin} ${KN.I18n.t('min')}`;
        if (remDistEl) remDistEl.textContent = `${remKm.toFixed(1)} ${KN.I18n.t('km')}`;

        if (etaEl) {
            const etaDate = new Date(Date.now() + remMin * 60000);
            const hh = String(etaDate.getHours()).padStart(2, '0');
            const mm = String(etaDate.getMinutes()).padStart(2, '0');
            etaEl.textContent = `Прибытие ${hh}:${mm}`;
        }
    }

    // ==================== СОХРАНЕНИЕ МАРШРУТА И ВНЕШНИЕ НАВИГАТОРЫ ====================
    function save() {
        if (!activeRoute || activeRoute.points.length < 2) {
            KN.toast('Сначала построй маршрут');
            return;
        }
        if (typeof KN.savePlannedRouteToHistory === 'function') {
            KN.savePlannedRouteToHistory(activeRoute);
        }
    }

    function openExternalApps() {
        if (waypoints.length === 0) {
            KN.toast('Сначала укажи точку назначения');
            return;
        }
        const start = waypoints.length >= 2 ? waypoints[0] : { lat: getUserRefCoords()[0], lng: getUserRefCoords()[1] };
        const end = waypoints[waypoints.length - 1];

        const ymMode = currentMode === 'auto' ? 'auto' : currentMode === 'masstransit' ? 'mt' : currentMode === 'bicycle' ? 'bc' : 'pd';
        const yandexUrl = `https://yandex.ru/maps/43/kazan/?rtext=${start.lat},${start.lng}~${end.lat},${end.lng}&rtt=${ymMode}`;
        const dgisUrl = `https://2gis.ru/kazan/directions/points/${start.lng}%2C${start.lat}%7C${end.lng}%2C${end.lat}`;

        const detailsEl = document.getElementById('routing-details');
        if (detailsEl) {
            detailsEl.innerHTML = `
                <div style="display:flex; gap:8px; align-items:center; justify-content:space-between; flex-wrap:wrap;">
                    <span style="font-weight:600;">Открыть маршрут во внешнем приложении:</span>
                    <div style="display:flex; gap:6px;">
                        <a href="${yandexUrl}" target="_blank" rel="noopener" class="chip-btn chip-accent" style="text-decoration:none;">Яндекс.Карты</a>
                        <a href="${dgisUrl}" target="_blank" rel="noopener" class="chip-btn" style="text-decoration:none;">2ГИС</a>
                    </div>
                </div>
            `;
            detailsEl.classList.remove('hidden');
            KN.Audio.play('tap');
        }
    }

    // ==================== ОБРАБОТКА КЛИКА ПО КАРТЕ ====================
    function handleMapClick(coords) {
        if (!isRoutingOpen && !isDrawMode) return false;
        addPoint(coords[0], coords[1]);
        if (waypoints.length >= 2) {
            snapToRoads ? build() : buildStraightLineRoute();
        }
        return true;
    }

    // ==================== ПОИСК ПО КАЗАНИ (ЗДАНИЯ, ОСТАНОВКИ, МЕЧЕТИ, POI) ====================
    function initSearchBindings() {
        const input = document.getElementById('map-search-input');
        const clearBtn = document.getElementById('map-search-clear');
        if (!input) return;

        input.addEventListener('input', () => {
            const q = input.value.trim();
            if (clearBtn) clearBtn.classList.toggle('hidden', q.length === 0);

            clearTimeout(searchTimer);
            if (q.length < 2) {
                hideSearchDropdown();
                return;
            }
            searchTimer = setTimeout(() => performSearch(q), 320);
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                clearTimeout(searchTimer);
                const q = input.value.trim();
                if (q.length >= 2) performSearch(q);
            } else if (e.key === 'Escape') {
                hideSearchDropdown();
            }
        });

        document.addEventListener('click', (e) => {
            const overlay = document.getElementById('search-overlay');
            if (overlay && !overlay.contains(e.target)) {
                hideSearchDropdown();
            }
        });
    }

    async function performSearch(query) {
        const dropdown = document.getElementById('map-search-results');
        if (!dropdown) return;

        const qLower = query.toLowerCase();
        const results = [];

        // 1. Поиск по мечетям Казани (актуальная база OSM + пользовательские)
        const mosques = KN.Mosques ? KN.Mosques.getAll() : [];
        mosques.forEach((m) => {
            if (
                m.name.toLowerCase().includes(qLower) ||
                (m.address && m.address.toLowerCase().includes(qLower))
            ) {
                results.push({
                    type: 'mosque',
                    icon: 'mosque',
                    title: m.name,
                    subtitle: `${m.address ? m.address + ' · ' : ''}${KN.I18n.getDistrictLabel(m.district)}`,
                    lat: m.lat,
                    lng: m.lng,
                    mosqueId: m.id
                });
            }
        });

        // 2. Поиск по моим точкам (POI)
        const pois = KN.Storage.get('bike_pois', []);
        if (Array.isArray(pois)) {
            pois.forEach((p) => {
                if (p.name && p.name.toLowerCase().includes(qLower)) {
                    results.push({
                        type: 'poi',
                        icon: 'pin',
                        title: p.name,
                        subtitle: 'Моё место (POI)',
                        lat: p.lat,
                        lng: p.lng
                    });
                }
            });
        }

        // 3. Геокодер Яндекса по Казани (улицы, дома, здания, метро, остановки)
        if (typeof ymaps !== 'undefined') {
            try {
                const hasRegion = /казан|kazan|салмач|куюк|дербыш|осинов|юдин|мирн|высок/i.test(query);
                const geoQuery = hasRegion ? query : `Казань, ${query}`;
                const res = await ymaps.geocode(geoQuery, {
                    boundedBy: [[55.60, 48.78], [55.98, 49.42]],
                    strictBounds: false,
                    results: 6
                });

                res.geoObjects.each((obj) => {
                    const coords = obj.geometry.getCoordinates();
                    const name = obj.properties.get('name') || query;
                    const desc = obj.properties.get('description') || obj.getAddressLine() || '';
                    const kind = obj.properties.get('metaDataProperty.GeocoderMetaData.kind') || '';

                    const icon = kind === 'metro' ? 'bus' : kind === 'street' ? 'route' : 'pin';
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

        renderSearchDropdown(results.slice(0, 10));
    }

    function renderSearchDropdown(items) {
        const dropdown = document.getElementById('map-search-results');
        if (!dropdown) return;

        if (!items.length) {
            dropdown.innerHTML = `<div class="search-result-item"><div class="search-result-sub">В Казани ничего не найдено</div></div>`;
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
                <div class="search-result-title">
                    <span class="ico" style="width:15px;height:15px;color:var(--accent);">${KN.Icons.svg(item.icon, 15)}</span>
                    <span>${KN.escapeHtml(item.title)}</span>
                </div>
                <div class="search-result-sub">${KN.escapeHtml(item.subtitle)}</div>
            `;
            main.onclick = () => selectSearchResult(item);

            const routeBtn = document.createElement('button');
            routeBtn.className = 'search-result-route-btn';
            routeBtn.title = 'Проложить маршрут';
            routeBtn.innerHTML = KN.Icons.svg('route', 16);
            routeBtn.onclick = (e) => {
                e.stopPropagation();
                hideSearchDropdown();
                if (typeof KN.toggleSearchOverlay === 'function') KN.toggleSearchOverlay(false);
                routeFromMeTo(item.lat, item.lng, item.title);
            };

            row.appendChild(main);
            row.appendChild(routeBtn);
            dropdown.appendChild(row);
        });

        dropdown.classList.remove('hidden');
    }

    function selectSearchResult(item) {
        hideSearchDropdown();
        if (typeof KN.toggleSearchOverlay === 'function') KN.toggleSearchOverlay(false);

        if (item.type === 'mosque' && item.mosqueId && KN.Mosques) {
            if (!KN.Mosques.isOpen()) KN.Mosques.toggle(true);
            KN.Mosques.focus(item.mosqueId, true);
            return;
        }

        if (!mapRef) return;
        if (searchPlacemark) mapRef.geoObjects.remove(searchPlacemark);

        const safeJsTitle = item.title.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        searchPlacemark = new ymaps.Placemark(
            [item.lat, item.lng],
            {
                balloonContentHeader: `<strong>${KN.escapeHtml(item.title)}</strong>`,
                balloonContentBody: `
                    <div style="font-size:12px; color:#64748b; margin-bottom:10px;">${KN.escapeHtml(item.subtitle)}</div>
                    <button onclick="KN.Routing.routeFromMeTo(${item.lat}, ${item.lng}, '${safeJsTitle}')"
                        style="padding:8px 14px; border:none; border-radius:10px; background:linear-gradient(135deg,#10b981,#06b6d4); color:#061311; font-weight:700; cursor:pointer;">
                        Построить маршрут
                    </button>
                `
            },
            { preset: 'islands#orangeDotIcon' }
        );

        mapRef.geoObjects.add(searchPlacemark);
        mapRef.setCenter([item.lat, item.lng], 16, { duration: 400 });
        searchPlacemark.balloon.open();
    }

    function hideSearchDropdown() {
        const dropdown = document.getElementById('map-search-results');
        if (dropdown) dropdown.classList.add('hidden');
    }

    function clearSearch() {
        const input = document.getElementById('map-search-input');
        const clearBtn = document.getElementById('map-search-clear');
        if (input) input.value = '';
        if (clearBtn) clearBtn.classList.add('hidden');
        hideSearchDropdown();

        if (searchPlacemark && mapRef) {
            mapRef.geoObjects.remove(searchPlacemark);
            searchPlacemark = null;
        }
    }

    // ==================== ИНИЦИАЛИЗАЦИЯ ====================
    function init(mapInstance) {
        mapRef = mapInstance;
        waypointsCollection = new ymaps.GeoObjectCollection();
        fallbackRouteCollection = new ymaps.GeoObjectCollection();
        drawCollection = new ymaps.GeoObjectCollection();

        mapRef.geoObjects.add(fallbackRouteCollection);
        mapRef.geoObjects.add(drawCollection);
        mapRef.geoObjects.add(waypointsCollection);

        // Если пользователь вручную сдвинул карту во время навигации — показываем кнопку «К маршруту»
        mapRef.events.add('actionbegin', () => {
            if (isNavigating && !isProgrammaticMove) {
                navFollowCamera = false;
                const btn = document.getElementById('btn-nav-recenter');
                if (btn) btn.classList.remove('hidden');
            }
        });

        initSearchBindings();
    }

    return {
        init,
        open,
        close,
        clear,
        setMode,
        toggleSnapToRoads,
        addMyLocation,
        build,
        save,
        openExternalApps,
        routeFromMeTo,
        startNavigation,
        stopNavigation,
        recenterNavigation,
        onNavigationPosition,
        toggleDrawMode,
        undoDrawPoint,
        clearDraw,
        clearSearch,
        handleMapClick,
        getActiveRoute: () => activeRoute,
        getActiveRoutePoints: () => (activeRoute && activeRoute.points ? activeRoute.points : []),
        isNavigating: () => isNavigating,
        isDrawing: () => isDrawMode,
        isOpen: () => isRoutingOpen
    };
})();

KN.Routing = KNRouting;
