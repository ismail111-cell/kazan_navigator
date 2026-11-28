// ==================== ЯДРО ПРИЛОЖЕНИЯ «КАЗАНЬ НАВИГАТОР v4.0» ====================
window.KN = window.KN || {};

(() => {
    const SETTINGS_KEY = 'bike_settings';
    const ROUTES_KEY = 'bike_routes';
    const POIS_KEY = 'bike_pois';

    const DEFAULT_SETTINGS = {
        name: 'Путешественник',
        weight: 70,
        height: 175,
        age: 22,
        bike: 'hybrid',
        theme: 'dark',
        lang: 'ru',
        layer: 'scheme',
        color: '#10b981',
        linewidth: 4,
        fontSize: 'medium',
        compass: true,
        skipSplash: false,
        autoweather: true,
        dailyGoal: 10,

        // Настройки звукового движка и навигатора
        soundEnabled: true,
        soundTheme: 'crystal',  // crystal | warm | minimal
        uiSounds: true,
        navPromptMode: 'chime', // off | chime | voice
        qiblaSound: true,
        volume: 0.35,
        vibration: true,

        // Система и SOS
        sos: false,
        sosContact: ''
    };

    let map = null;
    let myPlacemark = null;
    let poiCollection = null;
    let trackPolyline = null;

    let userCoords = [KN.KAZAN_CENTER[0], KN.KAZAN_CENTER[1]];
    let hasManualUserLocation = false;
    let mapPickMode = null; // null | 'manual_location' | 'add_poi'

    let userSettings = { ...DEFAULT_SETTINGS };
    let routeHistory = [];
    let activeSheet = null; // null | 'mosques' | 'routing' | 'layers' | 'weather'
    let trackerOpen = false;
    let drawerStack = [];

    // Состояние GPS-трекера
    let isRecording = false;
    let isPaused = false;
    let trackPoints = [];
    let totalDistance = 0;
    let elapsedSeconds = 0;
    let maxSpeed = 0;
    let timerInterval = null;
    let watchId = null;
    let trackerWakeLock = null;
    let isMultiDeleteMode = false;

    // ==================== МАТЕМАТИКА И ФОРМАТИРОВАНИЕ ====================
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

    function formatTime(sec) {
        const s = Math.max(0, Math.floor(Number(sec) || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const r = s % 60;
        if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }

    function calcCalories(km, seconds) {
        const weight = Number(userSettings.weight) || 70;
        const hours = seconds / 3600;
        if (hours <= 0) return Math.round(km * 32);
        const speed = km / hours;
        const met = speed > 20 ? 8.0 : speed > 15 ? 6.0 : speed > 10 ? 4.5 : 3.5;
        return Math.round(met * weight * hours);
    }

    function persistSettings() {
        KN.Storage.set(SETTINGS_KEY, userSettings);
    }

    function persistRoutes() {
        KN.Storage.set(ROUTES_KEY, routeHistory);
        recalculateOdometer();
    }

    function recalculateOdometer() {
        const total = routeHistory.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
        const odoEl = document.getElementById('odo-display');
        if (odoEl) odoEl.textContent = total.toFixed(0);
    }

    // ==================== ПОЗИЦИЯ ПОЛЬЗОВАТЕЛЯ ====================
    function getUserCoords() {
        return [userCoords[0], userCoords[1]];
    }

    function setUserCoords(lat, lng, isManual = false) {
        userCoords = [Number(lat), Number(lng)];
        if (isManual) hasManualUserLocation = true;

        if (myPlacemark) {
            myPlacemark.geometry.setCoordinates(userCoords);
        }

        if (KN.Mosques) {
            KN.Mosques.checkProximity(userCoords[0], userCoords[1]);
            KN.Mosques.refreshOnLocationOrLang();
        }
    }

    function flyToMe() {
        if (!navigator.geolocation) {
            if (map) map.setCenter(userCoords, 15, { duration: 400 });
            KN.toast('GPS недоступен — на ПК укажи точку «Я» кнопкой прицела');
            return;
        }

        KN.Audio.play('tap');
        KN.toast('Определяем местоположение...');
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                hasManualUserLocation = false;
                setUserCoords(pos.coords.latitude, pos.coords.longitude, false);
                if (map) map.setCenter(userCoords, 15, { duration: 450 });
                KN.Audio.play('success');
            },
            () => {
                if (map) map.setCenter(userCoords, 14, { duration: 400 });
                KN.toast('Не удалось получить GPS — можно указать точку «Я» вручную');
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    }

    function startSetManualLocation() {
        mapPickMode = 'manual_location';
        document.getElementById('fab-manual-pin')?.classList.add('active');
        showMapPickBanner('Нажми на карту, чтобы указать свою стартовую точку «Я»');
        KN.Audio.play('tap');
    }

    function resetCompassOrCenter() {
        if (!map) return;
        KN.Audio.play('tap');
        map.setCenter(userCoords, Math.max(map.getZoom(), 14), { duration: 350 });
        map.container.fitToViewport();
    }

    // ==================== БАННЕР ВЫБОРА ТОЧКИ НА КАРТЕ ====================
    function showMapPickBanner(text) {
        const banner = document.getElementById('map-pick-banner');
        const msg = document.getElementById('map-pick-text');
        if (msg) msg.textContent = text;
        if (banner) banner.classList.remove('hidden');
    }

    function hideMapPickBanner() {
        const banner = document.getElementById('map-pick-banner');
        if (banner) banner.classList.add('hidden');
        document.getElementById('fab-manual-pin')?.classList.remove('active');
    }

    function cancelMapPickMode() {
        mapPickMode = null;
        hideMapPickBanner();
        if (KN.Mosques) KN.Mosques.cancelPickMode();
        KN.Audio.play('tap');
    }

    // ==================== НАВИГАЦИЯ ПО ЭКРАНАМ, ШТОРКАМ И ДОКУ ====================
    function enterApp(target = 'map') {
        const splash = document.getElementById('splash-screen');
        const app = document.getElementById('app-container');
        if (splash) splash.classList.add('hidden');
        if (app) app.classList.remove('hidden');

        applySettings();
        recalculateOdometer();

        setTimeout(() => {
            if (map && map.container) {
                try { map.container.fitToViewport(); } catch (e) {}
            }
            if (target === 'mosques') selectDock('mosques');
            else if (target === 'stats') openDrawer('stats');
            else if (target === 'settings') openDrawer('settings');
            else selectDock('map');
        }, 180);
    }

    function exitToSplash() {
        if (isRecording) stopRecording();
        closeDrawer();
        closeAllSheets();
        document.getElementById('app-container')?.classList.add('hidden');
        document.getElementById('splash-screen')?.classList.remove('hidden');
    }

    function setDockActive(name) {
        ['map', 'mosques', 'route', 'tracker', 'menu'].forEach((key) => {
            document.getElementById('dock-' + key)?.classList.toggle('active', key === name);
        });
    }

    function selectDock(tab) {
        KN.Audio.play('tap');

        if (tab === 'map') {
            closeAllSheets();
            if (!isRecording && (!KN.Routing || !KN.Routing.isNavigating())) {
                setTrackerVisible(false);
            }
            setDockActive('map');
            return;
        }

        if (tab === 'mosques') {
            setTrackerVisible(false);
            if (KN.Mosques) {
                if (activeSheet === 'mosques') {
                    closeAllSheets();
                    setDockActive('map');
                } else {
                    KN.Mosques.toggle(true, true);
                    setDockActive('mosques');
                }
            }
            return;
        }

        if (tab === 'route') {
            setTrackerVisible(false);
            if (activeSheet === 'routing') {
                closeAllSheets();
                setDockActive('map');
            } else if (KN.Routing) {
                KN.Routing.open(true);
                setDockActive('route');
            }
            return;
        }

        if (tab === 'tracker') {
            closeAllSheets();
            const nextOpen = !trackerOpen;
            setTrackerVisible(nextOpen);
            setDockActive(nextOpen ? 'tracker' : 'map');
        }
    }

    function setTrackerVisible(visible) {
        trackerOpen = Boolean(visible);
        document.body.classList.toggle('tracker-open', trackerOpen);

        const dock = document.getElementById('tracker-controls');
        const tele = document.getElementById('telemetry-bar');
        if (dock) dock.classList.toggle('hidden', !trackerOpen);

        const keepTele = trackerOpen || isRecording || (KN.Routing && KN.Routing.isNavigating());
        if (tele) tele.classList.toggle('hidden', !keepTele);
    }

    function openSheet(name) {
        const sheetIds = {
            mosques: 'sheet-mosques',
            routing: 'sheet-routing',
            layers: 'sheet-layers',
            weather: 'sheet-weather'
        };

        Object.entries(sheetIds).forEach(([key, id]) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.classList.toggle('hidden', key !== name);
            if (key !== name) el.classList.remove('expanded');
        });

        activeSheet = name;
        document.body.classList.add('sheet-open-desktop');

        document.getElementById('fab-layers')?.classList.toggle('active', name === 'layers');
        document.getElementById('fab-weather')?.classList.toggle('active', name === 'weather');

        if (name === 'mosques') setDockActive('mosques');
        else if (name === 'routing') setDockActive('route');

        if (name === 'weather' && KN.WeatherElev) {
            KN.WeatherElev.loadWeather(false);
        }
    }

    function toggleSheet(name) {
        KN.Audio.play('tap');
        if (activeSheet === name) {
            closeAllSheets();
        } else {
            openSheet(name);
        }
    }

    function closeSheetIfOpen(name) {
        if (activeSheet === name) closeAllSheets();
    }

    function closeAllSheets() {
        ['sheet-mosques', 'sheet-routing', 'sheet-layers', 'sheet-weather'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) {
                el.classList.add('hidden');
                el.classList.remove('expanded');
            }
        });
        activeSheet = null;
        document.body.classList.remove('sheet-open-desktop');
        document.getElementById('fab-layers')?.classList.remove('active');
        document.getElementById('fab-weather')?.classList.remove('active');
        setDockActive(trackerOpen ? 'tracker' : 'map');
    }

    function toggleSheetExpand(sheetId) {
        document.getElementById(sheetId)?.classList.toggle('expanded');
    }

    function toggleSearchOverlay(forceState) {
        const overlay = document.getElementById('search-overlay');
        const fab = document.getElementById('fab-search');
        if (!overlay) return;

        const isCurrentlyHidden = overlay.classList.contains('hidden');
        const nextShow = typeof forceState === 'boolean' ? forceState : isCurrentlyHidden;

        overlay.classList.toggle('hidden', !nextShow);
        if (fab) fab.classList.toggle('active', nextShow);

        if (nextShow) {
            KN.Audio.play('tap');
            setTimeout(() => document.getElementById('map-search-input')?.focus(), 50);
        } else {
            document.getElementById('map-search-results')?.classList.add('hidden');
        }
    }

    // ==================== ПРИМЕНЕНИЕ НАСТРОЕК И СЛОЁВ КАРТЫ ====================
    function setMapLayer(layer) {
        userSettings.layer = layer;
        persistSettings();
        applyMapLayer();
        KN.Audio.play('tap');
    }

    function applyMapLayer() {
        const layer = userSettings.layer || 'scheme';
        if (map) {
            if (layer === 'satellite') map.setType('yandex#satellite');
            else if (layer === 'hybrid') map.setType('yandex#hybrid');
            else map.setType('yandex#map');
        }

        const shouldInvert = userSettings.theme === 'dark' && layer === 'scheme';
        document.body.classList.toggle('dark-map-tiles', shouldInvert);

        document.querySelectorAll('[data-map-layer]').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.mapLayer === layer);
        });
    }

    function applySettings() {
        const s = userSettings;

        document.body.classList.toggle('light-theme', s.theme === 'light');
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) metaTheme.setAttribute('content', s.theme === 'light' ? '#eef2f6' : '#090d16');

        KN.I18n.apply(s.lang || 'ru');

        const tele = document.getElementById('telemetry-bar');
        if (tele) {
            tele.classList.remove('font-small', 'font-medium', 'font-large');
            tele.classList.add('font-' + (s.fontSize || 'medium'));
        }

        document.getElementById('fab-compass')?.classList.toggle('hidden', !s.compass);
        document.getElementById('sos-btn')?.classList.toggle('hidden', !s.sos);

        KN.Audio.configure({
            soundEnabled: Boolean(s.soundEnabled),
            soundTheme: s.soundTheme || 'crystal',
            uiSounds: Boolean(s.uiSounds),
            navPromptMode: s.navPromptMode || 'chime',
            qiblaSound: Boolean(s.qiblaSound),
            volume: typeof s.volume === 'number' ? s.volume : 0.35,
            vibration: Boolean(s.vibration)
        });

        applyMapLayer();

        if (KN.Mosques) KN.Mosques.refreshOnLocationOrLang();
    }

    // ==================== GPS-ТРЕКЕР ПОЕЗДОК ====================
    async function acquireTrackerWakeLock() {
        if (!('wakeLock' in navigator)) return;
        try { trackerWakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
    }

    function releaseTrackerWakeLock() {
        if (trackerWakeLock) {
            trackerWakeLock.release().catch(() => {});
            trackerWakeLock = null;
        }
    }

    function startRecording() {
        if (isRecording) return;
        if (!navigator.geolocation) {
            KN.toast('GPS недоступен на этом устройстве');
            return;
        }

        if (KN.Routing && KN.Routing.isDrawing()) KN.Routing.toggleDrawMode(false);

        isRecording = true;
        isPaused = false;
        trackPoints = [];
        totalDistance = 0;
        elapsedSeconds = 0;
        maxSpeed = 0;

        setTrackerVisible(true);
        document.getElementById('speed-display').textContent = '0.0';
        document.getElementById('distance-display').textContent = '0.00';
        document.getElementById('time-display').textContent = '00:00';

        document.getElementById('btn-start')?.classList.add('hidden');
        document.getElementById('btn-pause')?.classList.remove('hidden');
        document.getElementById('btn-stop')?.classList.remove('hidden');
        document.getElementById('btn-save')?.classList.add('hidden');

        acquireTrackerWakeLock();
        KN.Audio.play('start');

        timerInterval = setInterval(() => {
            if (isPaused) return;
            elapsedSeconds++;
            const el = document.getElementById('time-display');
            if (el) el.textContent = formatTime(elapsedSeconds);
        }, 1000);

        watchId = navigator.geolocation.watchPosition(
            (pos) => {
                if (isPaused) return;
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                const alt = typeof pos.coords.altitude === 'number' ? pos.coords.altitude : 0;
                const speed = pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0;
                if (speed > maxSpeed) maxSpeed = speed;

                document.getElementById('speed-display').textContent = speed.toFixed(1);
                setUserCoords(lat, lng, false);

                if (trackPoints.length > 0) {
                    const last = trackPoints[trackPoints.length - 1];
                    const d = haversineKm(last.lat, last.lng, lat, lng);
                    if (d >= 0.004) {
                        totalDistance += d;
                        document.getElementById('distance-display').textContent = totalDistance.toFixed(2);
                        trackPoints.push({ lat, lng, alt });
                        drawTrackLine();
                    }
                } else {
                    trackPoints.push({ lat, lng, alt });
                }
            },
            (err) => console.warn('Tracker GPS error:', err),
            { enableHighAccuracy: true, maximumAge: 1000, timeout: 8000 }
        );
    }

    function togglePause() {
        if (!isRecording) return;
        isPaused = !isPaused;
        const btn = document.getElementById('btn-pause');
        if (btn) btn.innerHTML = `<span class="ico">${KN.Icons.svg(isPaused ? 'play' : 'pause', 20)}</span>`;
        KN.Audio.play('tap');
        KN.toast(isPaused ? 'Запись на паузе' : 'Запись продолжена');
    }

    async function stopRecording() {
        if (!isRecording) return;
        if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
        watchId = null;
        clearInterval(timerInterval);
        releaseTrackerWakeLock();
        isRecording = false;
        isPaused = false;

        document.getElementById('btn-start')?.classList.remove('hidden');
        document.getElementById('btn-pause')?.classList.add('hidden');
        document.getElementById('btn-stop')?.classList.add('hidden');
        document.getElementById('btn-save')?.classList.toggle('hidden', trackPoints.length < 2);

        KN.Audio.play('stop');

        // Подтягиваем реальные высоты рельефа Open-Meteo, чтобы график всегда был настоящим
        if (trackPoints.length >= 2 && KN.WeatherElev) {
            const enriched = await KN.WeatherElev.enrichPointsWithElevation(trackPoints);
            if (enriched.length >= 2) trackPoints = enriched;
        }

        showFinishModal();
    }

    function drawTrackLine() {
        if (!map) return;
        if (trackPolyline) {
            map.geoObjects.remove(trackPolyline);
            trackPolyline = null;
        }
        if (trackPoints.length < 2) return;

        trackPolyline = new ymaps.Polyline(
            trackPoints.map((p) => [p.lat, p.lng]),
            {},
            {
                strokeColor: userSettings.color || '#10b981',
                strokeWidth: userSettings.linewidth || 4,
                strokeOpacity: 0.92
            }
        );
        map.geoObjects.add(trackPolyline);
    }

    function saveCurrentTrack() {
        // Если нарисован/построен маршрут в модуле Routing — сохраняем его
        if (trackPoints.length < 2 && KN.Routing && KN.Routing.getActiveRoute()) {
            KN.Routing.save();
            return;
        }
        if (trackPoints.length < 2) {
            KN.toast('Нет записанного трека для сохранения');
            return;
        }

        const cal = calcCalories(totalDistance, elapsedSeconds);
        const route = {
            id: Date.now(),
            date: new Date().toLocaleString('ru-RU'),
            points: [...trackPoints],
            distance: totalDistance,
            time: elapsedSeconds,
            avgSpeed: elapsedSeconds > 0 ? totalDistance / (elapsedSeconds / 3600) : 0,
            maxSpeed,
            calories: cal,
            color: userSettings.color || '#10b981',
            weather: KN.WeatherElev ? KN.WeatherElev.getCurrentSummary() : '',
            layer: userSettings.layer
        };

        routeHistory.push(route);
        persistRoutes();
        document.getElementById('btn-save')?.classList.add('hidden');
        KN.Audio.play('success');
        KN.toast('Поездка сохранена в историю');
    }

    function savePlannedRouteToHistory(planned) {
        const modeNames = {
            pedestrian: 'Пешком',
            bicycle: 'Велосипед',
            masstransit: 'Транспорт',
            auto: 'Авто'
        };
        const durSec = Math.round((planned.durationMin || 0) * 60);
        const route = {
            id: Date.now(),
            date: new Date().toLocaleString('ru-RU'),
            points: planned.points || [],
            distance: Number(planned.distanceKm) || 0,
            time: durSec,
            avgSpeed: durSec > 0 ? planned.distanceKm / (durSec / 3600) : 0,
            maxSpeed: 0,
            calories: calcCalories(planned.distanceKm || 0, durSec),
            color: userSettings.color || '#10b981',
            weather: `${modeNames[planned.mode] || 'Маршрут'} · ${planned.label || ''}`,
            layer: userSettings.layer
        };

        routeHistory.push(route);
        persistRoutes();
        KN.Audio.play('success');
        KN.toast('Маршрут сохранён в историю');
    }

    function showFinishModal() {
        const modal = document.getElementById('finish-modal');
        const box = document.getElementById('summary-data');
        if (!modal || !box) return;

        const avg = elapsedSeconds > 0 ? totalDistance / (elapsedSeconds / 3600) : 0;
        const cal = calcCalories(totalDistance, elapsedSeconds);
        const elevStats = KN.WeatherElev ? KN.WeatherElev.calcElevationStats(trackPoints) : { ascent: 0, descent: 0 };

        box.innerHTML = `
            <div class="summary-cell">Дистанция<strong>${totalDistance.toFixed(2)} ${KN.I18n.t('km')}</strong></div>
            <div class="summary-cell">Время<strong>${formatTime(elapsedSeconds)}</strong></div>
            <div class="summary-cell">Средняя скорость<strong>${avg.toFixed(1)} ${KN.I18n.t('kmh')}</strong></div>
            <div class="summary-cell">Макс. скорость<strong>${maxSpeed.toFixed(1)} ${KN.I18n.t('kmh')}</strong></div>
            <div class="summary-cell">Калории<strong>${cal} ${KN.I18n.t('cal')}</strong></div>
            <div class="summary-cell">Набор / Спуск<strong>↑${elevStats.ascent}м / ↓${elevStats.descent}м</strong></div>
        `;

        modal.classList.remove('hidden');
        requestAnimationFrame(() => {
            if (KN.WeatherElev) KN.WeatherElev.renderElevationChart('height-chart', trackPoints);
        });
    }

    function closeFinishModal() {
        document.getElementById('finish-modal')?.classList.add('hidden');
    }

    // ==================== МОИ ТОЧКИ (POI) ====================
    function loadPOIs() {
        if (!poiCollection) return;
        poiCollection.removeAll();

        const pois = KN.Storage.get(POIS_KEY, []);
        if (!Array.isArray(pois)) return;

        pois.forEach((poi, idx) => {
            const safeName = KN.escapeHtml(poi.name || 'Моё место');
            const pm = new ymaps.Placemark(
                [poi.lat, poi.lng],
                {
                    iconContent: poi.name || 'Точка',
                    balloonContentHeader: `<strong>${safeName}</strong>`,
                    balloonContentBody: `
                        <button onclick="KN.buildRouteToPOI(${idx})"
                            style="padding:8px 14px; border:none; border-radius:10px; background:linear-gradient(135deg,#10b981,#06b6d4); color:#061311; font-weight:700; cursor:pointer;">
                            Построить маршрут
                        </button>
                    `
                },
                { preset: 'islands#redStretchyIcon' }
            );
            poiCollection.add(pm);
        });
    }

    function startAddPOI() {
        closeDrawer();
        mapPickMode = 'add_poi';
        showMapPickBanner('Нажми на карту, чтобы сохранить свою точку (POI)');
    }

    async function handleAddPOIClick(coords) {
        mapPickMode = null;
        hideMapPickBanner();
        const name = await KN.Dialog.prompt('Новое место (POI)', 'Введи название точки:', '', 'Например: Общежитие, Институт, Парковка');
        if (name === null) return;

        const pois = KN.Storage.get(POIS_KEY, []);
        pois.push({ lat: Number(coords[0].toFixed(6)), lng: Number(coords[1].toFixed(6)), name: name.trim() || 'Моё место' });
        KN.Storage.set(POIS_KEY, pois);
        loadPOIs();
        KN.Audio.play('success');
        KN.toast('Точка сохранена на карте');
    }

    async function deletePOI(index) {
        const ok = await KN.Dialog.confirm('Удалить точку', 'Удалить эту сохранённую точку (POI)?', { confirmText: 'Удалить', danger: true });
        if (!ok) return;
        const pois = KN.Storage.get(POIS_KEY, []);
        pois.splice(index, 1);
        KN.Storage.set(POIS_KEY, pois);
        loadPOIs();
        renderDrawerView('poi');
        KN.Audio.play('tap');
    }

    function buildRouteToPOI(index) {
        const pois = KN.Storage.get(POIS_KEY, []);
        const poi = pois[index];
        if (!poi) return KN.toast('Точка не найдена');
        closeDrawer();
        if (KN.Routing) KN.Routing.routeFromMeTo(poi.lat, poi.lng, poi.name || 'Моё место');
    }

    // ==================== ДОСТИЖЕНИЯ (МЕЧЕТИ + ТРЕКЕР) ====================
    function calculateAchievements() {
        const totalKm = routeHistory.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
        const totalRides = routeHistory.length;
        const maxSpd = routeHistory.length ? Math.max(...routeHistory.map((r) => Number(r.maxSpeed) || 0)) : 0;
        const totalCal = routeHistory.reduce((sum, r) => sum + (Number(r.calories) || 0), 0);
        const rideDays = new Set(routeHistory.map((r) => new Date(r.id || Date.now()).toLocaleDateString())).size;

        const ms = KN.Mosques
            ? KN.Mosques.getStatsSummary()
            : { visitedCount: 0, total: 1, percent: 0, visitedCityDistricts: 0, completedDistricts: 0 };

        return [
            { group: 'mosques', icon: 'mosque', title: 'Первая мечеть', unlocked: ms.visitedCount >= 1, sub: `${Math.min(ms.visitedCount, 1)} / 1` },
            { group: 'mosques', icon: 'star', title: '5 мечетей', unlocked: ms.visitedCount >= 5, sub: `${Math.min(ms.visitedCount, 5)} / 5` },
            { group: 'mosques', icon: 'trophy', title: '15 мечетей', unlocked: ms.visitedCount >= 15, sub: `${Math.min(ms.visitedCount, 15)} / 15` },
            { group: 'mosques', icon: 'map', title: 'Полпути (50%)', unlocked: ms.percent >= 50, sub: `${ms.percent}%` },
            { group: 'mosques', icon: 'polygon', title: 'Закрыл район', unlocked: ms.completedDistricts >= 1, sub: ms.completedDistricts >= 1 ? 'Выполнено' : '0 / 1' },
            { group: 'mosques', icon: 'compass', title: 'Все 7 районов', unlocked: ms.visitedCityDistricts >= 7, sub: `${ms.visitedCityDistricts} / 7` },
            { group: 'mosques', icon: 'flag', title: 'Вся Казань', unlocked: ms.total > 0 && ms.visitedCount >= ms.total, sub: `${ms.visitedCount} / ${ms.total}` },

            { group: 'bike', icon: 'bike', title: 'Первая поездка', unlocked: totalRides >= 1, sub: `${Math.min(totalRides, 1)} / 1` },
            { group: 'bike', icon: 'route', title: 'Первые 10 км', unlocked: totalKm >= 10, sub: `${totalKm.toFixed(1)} / 10 км` },
            { group: 'bike', icon: 'route', title: 'Первые 50 км', unlocked: totalKm >= 50, sub: `${totalKm.toFixed(0)} / 50 км` },
            { group: 'bike', icon: 'trophy', title: 'Сотня (100 км)', unlocked: totalKm >= 100, sub: `${totalKm.toFixed(0)} / 100 км` },
            { group: 'bike', icon: 'activity', title: 'Скорость 30+ км/ч', unlocked: maxSpd >= 30, sub: `${maxSpd.toFixed(1)} км/ч` },
            { group: 'bike', icon: 'sun', title: '3 активных дня', unlocked: rideDays >= 3, sub: `${Math.min(rideDays, 3)} / 3` },
            { group: 'bike', icon: 'target', title: '1000 ккал', unlocked: totalCal >= 1000, sub: `${Math.round(totalCal)} ккал` }
        ];
    }

    // ==================== ЕДИНЫЙ DRAWER (МЕНЮ / СТАТИСТИКА / НАСТРОЙКИ) ====================
    function openDrawer(view = 'menu') {
        drawerStack = [view];
        document.getElementById('drawer-backdrop')?.classList.remove('hidden');
        document.getElementById('app-drawer')?.classList.remove('hidden');
        setDockActive('menu');
        KN.Audio.play('tap');
        renderDrawerView(view);
    }

    function pushDrawer(view) {
        drawerStack.push(view);
        KN.Audio.play('tap');
        renderDrawerView(view);
    }

    function drawerBack() {
        if (drawerStack.length <= 1) {
            closeDrawer();
            return;
        }
        drawerStack.pop();
        KN.Audio.play('tap');
        renderDrawerView(drawerStack[drawerStack.length - 1]);
    }

    function closeDrawer() {
        drawerStack = [];
        isMultiDeleteMode = false;
        document.getElementById('drawer-backdrop')?.classList.add('hidden');
        document.getElementById('app-drawer')?.classList.add('hidden');
        setDockActive(activeSheet === 'mosques' ? 'mosques' : activeSheet === 'routing' ? 'route' : trackerOpen ? 'tracker' : 'map');
    }

    function drawerItemHtml(icon, title, sub, onclickExpr, extraClass = '') {
        return `
            <button class="drawer-item ${extraClass}" onclick="${onclickExpr}">
                <span class="drawer-item-icon">${KN.Icons.svg(icon, 18)}</span>
                <span class="drawer-item-body">
                    <span>${title}</span>
                    ${sub ? `<span class="drawer-item-sub">${sub}</span>` : ''}
                </span>
                <span class="ico" style="width:16px;height:16px;color:var(--text-muted);">${KN.Icons.svg('chevronRight', 16)}</span>
            </button>
        `;
    }

    function renderDrawerView(view) {
        const titleEl = document.getElementById('drawer-title');
        const body = document.getElementById('drawer-body');
        const backBtn = document.getElementById('drawer-back-btn');
        if (!body || !titleEl) return;

        if (backBtn) backBtn.classList.toggle('hidden', drawerStack.length <= 1);

        if (view === 'menu') {
            titleEl.textContent = KN.I18n.t('menu_title');
            const ms = KN.Mosques ? KN.Mosques.getStatsSummary() : { visitedCount: 0, total: 0 };
            body.innerHTML = `
                ${drawerItemHtml('mosque', KN.I18n.t('mosques_title'), `Посещено ${ms.visitedCount} из ${ms.total}`, 'KN.closeDrawer(); KN.selectDock(\'mosques\')')}
                ${drawerItemHtml('qibla', KN.I18n.t('qibla_title'), 'Полная линия до Каабы + плавный компас', 'KN.closeDrawer(); KN.Mosques.toggleQibla(true)')}
                ${drawerItemHtml('layers', 'Слои Казани', 'Халяль-кафе, велопарковки, метро, парки', 'KN.closeDrawer(); KN.openSheet(\'layers\')')}
                ${drawerItemHtml('cloud', 'Погода и ветер', KN.WeatherElev?.getCurrentSummary() || 'Прогноз на 5 дней (Open-Meteo)', 'KN.closeDrawer(); KN.openSheet(\'weather\')')}
                ${drawerItemHtml('chart', KN.I18n.t('history'), `Маршрутов: ${routeHistory.length}`, 'KN.pushDrawer(\'stats\')')}
                ${drawerItemHtml('trophy', KN.I18n.t('achievements'), 'Объезд мечетей и вело-рекорды', 'KN.pushDrawer(\'achievements\')')}
                ${drawerItemHtml('pin', KN.I18n.t('poi_tab'), 'Сохранённые точки на карте', 'KN.pushDrawer(\'poi\')')}
                ${drawerItemHtml('settings', KN.I18n.t('settings'), 'Звук, тема, язык, бэкап, PWA', 'KN.pushDrawer(\'settings\')')}
                ${drawerItemHtml('map', KN.I18n.t('exit_splash'), 'Вернуться на приветственный экран', 'KN.exitToSplash()', 'danger-text')}
            `;
            return;
        }

        if (view === 'settings') {
            titleEl.textContent = KN.I18n.t('settings');
            body.innerHTML = `
                ${drawerItemHtml('volume', KN.I18n.t('sound'), '3 звуковые темы, повороты, Кибла, тихий режим', 'KN.pushDrawer(\'set_sound\')')}
                ${drawerItemHtml('palette', KN.I18n.t('interface'), 'Тёмная / светлая тема, 4 языка, размер табло', 'KN.pushDrawer(\'set_interface\')')}
                ${drawerItemHtml('map', KN.I18n.t('map'), 'Схема / спутник / гибрид, линия трека, компас', 'KN.pushDrawer(\'set_map\')')}
                ${drawerItemHtml('user', KN.I18n.t('profile'), `${KN.escapeHtml(userSettings.name)} · ${userSettings.weight} кг`, 'KN.pushDrawer(\'set_profile\')')}
                ${drawerItemHtml('target', KN.I18n.t('training'), `Цель: ${userSettings.dailyGoal} км/день и рекорды`, 'KN.pushDrawer(\'set_training\')')}
                ${drawerItemHtml('database', KN.I18n.t('integrations'), 'Полный JSON-бэкап, GPX, KML', 'KN.pushDrawer(\'set_backup\')')}
                ${drawerItemHtml('shield', KN.I18n.t('system'), 'Установка PWA, кнопка SOS, сброс данных', 'KN.pushDrawer(\'set_system\')')}
            `;
            return;
        }

        if (view === 'set_sound') {
            titleEl.textContent = KN.I18n.t('sound');
            const s = userSettings;
            body.innerHTML = `
                <div class="settings-card">
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Общий звук приложения</strong>
                            <span>Полностью выключает все сигналы и голос</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" ${s.soundEnabled ? 'checked' : ''} onchange="KN.updateSetting('soundEnabled', this.checked)">
                            <span class="toggle-slider"></span>
                        </label>
                    </div>
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Звуки интерфейса и отметок</strong>
                            <span>Мягкие отклики при сохранении и достижениях</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" ${s.uiSounds ? 'checked' : ''} onchange="KN.updateSetting('uiSounds', this.checked)">
                            <span class="toggle-slider"></span>
                        </label>
                    </div>
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Сигнал совпадения с Киблой</strong>
                            <span>Гармонический аккорд при точном наведении</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" ${s.qiblaSound ? 'checked' : ''} onchange="KN.updateSetting('qiblaSound', this.checked)">
                            <span class="toggle-slider"></span>
                        </label>
                    </div>
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Вибрация</strong>
                            <span>Короткий тактильный отклик на смартфоне</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" ${s.vibration ? 'checked' : ''} onchange="KN.updateSetting('vibration', this.checked)">
                            <span class="toggle-slider"></span>
                        </label>
                    </div>
                </div>

                <div class="settings-card">
                    <div class="field-group">
                        <label>Подсказки навигатора при поворотах</label>
                        <select onchange="KN.updateSetting('navPromptMode', this.value)">
                            <option value="off" ${s.navPromptMode === 'off' ? 'selected' : ''}>Без звука (только баннер сверху)</option>
                            <option value="chime" ${s.navPromptMode === 'chime' ? 'selected' : ''}>Только мягкий двойной сигнал</option>
                            <option value="voice" ${s.navPromptMode === 'voice' ? 'selected' : ''}>Сигнал + голосовая подсказка</option>
                        </select>
                    </div>

                    <div class="field-group">
                        <label>Звуковая тема синтезатора</label>
                        <select onchange="KN.updateSetting('soundTheme', this.value); KN.Audio.playTest(this.value)">
                            <option value="crystal" ${s.soundTheme === 'crystal' ? 'selected' : ''}>Кристалл (мягкие стеклянные обертоны)</option>
                            <option value="warm" ${s.soundTheme === 'warm' ? 'selected' : ''}>Тёплый (приглушённая маримба)</option>
                            <option value="minimal" ${s.soundTheme === 'minimal' ? 'selected' : ''}>Минимал (ультракороткие клики)</option>
                        </select>
                    </div>

                    <div class="field-group">
                        <label>Громкость (${Math.round((s.volume ?? 0.35) * 100)}%)</label>
                        <input type="range" min="10" max="100" value="${Math.round((s.volume ?? 0.35) * 100)}"
                            oninput="KN.updateSetting('volume', Number(this.value) / 100, true)">
                    </div>

                    <div class="modal-grid-2">
                        <button class="btn-secondary" onclick="KN.Audio.playTest()">Тест сигнала</button>
                        <button class="btn-secondary" onclick="KN.Audio.play('achievement', userSettings_getTheme())">Тест победы</button>
                    </div>
                </div>
            `;
            return;
        }

        if (view === 'set_interface') {
            titleEl.textContent = KN.I18n.t('interface');
            const s = userSettings;
            body.innerHTML = `
                <div class="settings-card">
                    <div class="field-group">
                        <label>Тема оформления</label>
                        <select onchange="KN.updateSetting('theme', this.value)">
                            <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Тёмная (премиум)</option>
                            <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Светлая</option>
                        </select>
                    </div>
                    <div class="field-group">
                        <label>Язык интерфейса</label>
                        <select onchange="KN.updateSetting('lang', this.value); KN.renderDrawerCurrent()">
                            <option value="ru" ${s.lang === 'ru' ? 'selected' : ''}>Русский</option>
                            <option value="tt" ${s.lang === 'tt' ? 'selected' : ''}>Татарча</option>
                            <option value="en" ${s.lang === 'en' ? 'selected' : ''}>English</option>
                            <option value="ar" ${s.lang === 'ar' ? 'selected' : ''}>العربية</option>
                        </select>
                    </div>
                    <div class="field-group">
                        <label>Размер цифр на табло трекера</label>
                        <select onchange="KN.updateSetting('fontSize', this.value)">
                            <option value="small" ${s.fontSize === 'small' ? 'selected' : ''}>Компактный</option>
                            <option value="medium" ${s.fontSize === 'medium' ? 'selected' : ''}>Средний</option>
                            <option value="large" ${s.fontSize === 'large' ? 'selected' : ''}>Крупный</option>
                        </select>
                    </div>
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Открывать сразу карту</strong>
                            <span>Пропускать стартовый экран при следующем входе</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" ${s.skipSplash ? 'checked' : ''} onchange="KN.updateSetting('skipSplash', this.checked)">
                            <span class="toggle-slider"></span>
                        </label>
                    </div>
                </div>
            `;
            return;
        }

        if (view === 'set_map') {
            titleEl.textContent = KN.I18n.t('map');
            const s = userSettings;
            body.innerHTML = `
                <div class="settings-card">
                    <div class="field-group">
                        <label>Подложка карты</label>
                        <select onchange="KN.setMapLayer(this.value)">
                            <option value="scheme" ${s.layer === 'scheme' ? 'selected' : ''}>Схема (улицы, дома, остановки)</option>
                            <option value="satellite" ${s.layer === 'satellite' ? 'selected' : ''}>Спутник</option>
                            <option value="hybrid" ${s.layer === 'hybrid' ? 'selected' : ''}>Гибрид (спутник + подписи)</option>
                        </select>
                    </div>
                    <div class="field-group">
                        <label>Цвет линии записанного трека</label>
                        <input type="color" value="${s.color}" style="height:44px; padding:4px;" onchange="KN.updateSetting('color', this.value)">
                    </div>
                    <div class="field-group">
                        <label>Толщина линии трека (${s.linewidth} px)</label>
                        <input type="range" min="2" max="8" value="${s.linewidth}" onchange="KN.updateSetting('linewidth', Number(this.value))">
                    </div>
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Показывать компас на экране</strong>
                            <span>Плавная стрелка севера справа</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" ${s.compass ? 'checked' : ''} onchange="KN.updateSetting('compass', this.checked)">
                            <span class="toggle-slider"></span>
                        </label>
                    </div>
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Автозагрузка погоды</strong>
                            <span>Open-Meteo для Казани при старте</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" ${s.autoweather ? 'checked' : ''} onchange="KN.updateSetting('autoweather', this.checked)">
                            <span class="toggle-slider"></span>
                        </label>
                    </div>
                </div>
            `;
            return;
        }

        if (view === 'set_profile') {
            titleEl.textContent = KN.I18n.t('profile');
            const s = userSettings;
            body.innerHTML = `
                <div class="settings-card">
                    <div class="field-group"><label>Имя</label><input type="text" id="p-name" value="${KN.escapeHtml(s.name)}"></div>
                    <div class="field-group"><label>Вес (кг) — для расчёта калорий</label><input type="number" id="p-weight" value="${s.weight}"></div>
                    <div class="field-group"><label>Рост (см)</label><input type="number" id="p-height" value="${s.height}"></div>
                    <div class="field-group"><label>Возраст</label><input type="number" id="p-age" value="${s.age}"></div>
                    <div class="field-group">
                        <label>Тип велосипеда</label>
                        <select id="p-bike">
                            <option value="mtb" ${s.bike === 'mtb' ? 'selected' : ''}>Горный (MTB)</option>
                            <option value="road" ${s.bike === 'road' ? 'selected' : ''}>Шоссейный</option>
                            <option value="hybrid" ${s.bike === 'hybrid' ? 'selected' : ''}>Городской / Гибрид</option>
                        </select>
                    </div>
                    <button class="btn-primary" onclick="KN.saveProfileForm()">Сохранить профиль</button>
                </div>
            `;
            return;
        }

        if (view === 'set_training') {
            titleEl.textContent = KN.I18n.t('training');
            const todayStr = new Date().toLocaleDateString();
            const todayKm = routeHistory
                .filter((r) => r.id && new Date(r.id).toLocaleDateString() === todayStr)
                .reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
            const goal = Number(userSettings.dailyGoal) || 0;
            const pct = goal > 0 ? Math.min(100, Math.round((todayKm / goal) * 100)) : 0;

            const totalKm = routeHistory.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
            const bestDist = routeHistory.length ? Math.max(...routeHistory.map((r) => Number(r.distance) || 0)) : 0;
            const bestSpd = routeHistory.length ? Math.max(...routeHistory.map((r) => Number(r.avgSpeed) || 0)) : 0;
            const totalCal = routeHistory.reduce((sum, r) => sum + (Number(r.calories) || 0), 0);

            body.innerHTML = `
                <div class="settings-card">
                    <div class="field-group">
                        <label>Дневная цель (км)</label>
                        <input type="number" value="${goal}" onchange="KN.updateSetting('dailyGoal', Math.max(0, Number(this.value) || 0)); KN.renderDrawerCurrent()">
                    </div>
                    <div style="display:flex; justify-content:space-between; font-size:12px;">
                        <span>Сегодня проехано</span>
                        <strong>${todayKm.toFixed(1)} / ${goal} км (${pct}%)</strong>
                    </div>
                    <div class="progress-track" style="margin:0;"><div class="progress-fill" style="width:${pct}%"></div></div>
                </div>
                <div class="stats-grid-2">
                    <div class="stat-tile"><strong>${totalKm.toFixed(1)}</strong><span>Всего км</span></div>
                    <div class="stat-tile"><strong>${bestDist.toFixed(1)}</strong><span>Рекорд км</span></div>
                    <div class="stat-tile"><strong>${bestSpd.toFixed(1)}</strong><span>Макс. ср. км/ч</span></div>
                    <div class="stat-tile"><strong>${Math.round(totalCal)}</strong><span>Всего ккал</span></div>
                </div>
            `;
            return;
        }

        if (view === 'set_backup') {
            titleEl.textContent = KN.I18n.t('integrations');
            body.innerHTML = `
                <div class="settings-card">
                    <p class="muted-text">Полный JSON-бэкап сохраняет все поездки, настройки, POI, посещённые мечети, избранное, заметки, добавленные мечети и уточнённые координаты.</p>
                    <button class="btn-primary" onclick="KN.exportBackup()">
                        <span class="ico">${KN.Icons.svg('download', 17)}</span>
                        <span>Скачать полный бэкап (JSON)</span>
                    </button>
                    <button class="btn-secondary" onclick="document.getElementById('json-import-input').click()">
                        <span class="ico">${KN.Icons.svg('upload', 17)}</span>
                        <span>Восстановить из бэкапа (JSON)</span>
                    </button>
                </div>
                <div class="settings-card">
                    <button class="btn-secondary" onclick="KN.exportAllGPX()">Экспорт всех маршрутов (GPX)</button>
                    <button class="btn-secondary" onclick="document.getElementById('gpx-import-input').click()">Импорт GPX-файла на карту</button>
                    <button class="btn-secondary" onclick="KN.exportKML()">Экспорт активного трека (KML)</button>
                    <button class="btn-secondary" onclick="KN.shareCurrentRoute()">Поделиться активным маршрутом</button>
                </div>
            `;
            return;
        }

        if (view === 'set_system') {
            titleEl.textContent = KN.I18n.t('system');
            const s = userSettings;
            const meta = KN.DataLayers ? KN.DataLayers.getLastSyncMeta() : { count: 0, updatedAt: 0 };
            const syncLabel = meta.updatedAt
                ? `${meta.count} мечетей · обновлено ${new Date(meta.updatedAt).toLocaleDateString('ru-RU')}`
                : `${meta.count} мечетей (резерв)`;

            body.innerHTML = `
                <div class="settings-card">
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Установка на телефон (PWA)</strong>
                            <span>${KN.PWA.isStandalone() ? 'Уже запущено в полноэкранном режиме' : 'Открывается на весь экран без адресной строки'}</span>
                        </div>
                    </div>
                    <button class="btn-primary" onclick="KN.PWA.promptInstall()">Установить как приложение</button>
                </div>

                <div class="settings-card">
                    <div class="setting-row">
                        <div class="setting-row-text">
                            <strong>Кнопка экстренного вызова SOS</strong>
                            <span>Отображается в левом нижнем углу</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" ${s.sos ? 'checked' : ''} onchange="KN.updateSetting('sos', this.checked)">
                            <span class="toggle-slider"></span>
                        </label>
                    </div>
                    <div class="field-group">
                        <label>Номер контакта SOS</label>
                        <input type="text" placeholder="+7..." value="${KN.escapeHtml(s.sosContact || '')}" onchange="KN.updateSetting('sosContact', this.value.trim())">
                    </div>
                </div>

                <div class="settings-card">
                    <div class="setting-row-text">
                        <strong>Хранилище и база OpenStreetMap</strong>
                        <span>IndexedDB + localStorage · ${syncLabel}</span>
                    </div>
                    <button class="btn-secondary" onclick="KN.DataLayers.syncMosquesFromOSM(true)">Обновить базу мечетей с OSM</button>
                    <button class="btn-ghost danger-text" onclick="KN.resetAllData()">Сбросить все локальные данные</button>
                </div>
            `;
            return;
        }

        if (view === 'poi') {
            titleEl.textContent = KN.I18n.t('poi_tab');
            const pois = KN.Storage.get(POIS_KEY, []);
            let itemsHtml = '';
            if (!pois.length) {
                itemsHtml = `<div class="empty-state">У тебя пока нет сохранённых точек. Добавь общежитие, учёбу, любимые остановки или парковки.</div>`;
            } else {
                itemsHtml = pois.map((p, idx) => `
                    <div class="history-item" style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                        <div style="min-width:0;">
                            <div style="font-weight:700;">${KN.escapeHtml(p.name || 'Моё место')}</div>
                            <div class="muted-text" style="font-size:11px;">${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}</div>
                        </div>
                        <div style="display:flex; gap:6px; flex-shrink:0;">
                            <button class="icon-btn-sm" onclick="KN.buildRouteToPOI(${idx})" title="Маршрут">${KN.Icons.svg('route', 15)}</button>
                            <button class="icon-btn-sm danger-soft" onclick="KN.deletePOI(${idx})" title="Удалить">${KN.Icons.svg('trash', 15)}</button>
                        </div>
                    </div>
                `).join('');
            }
            body.innerHTML = `
                <button class="btn-primary" onclick="KN.startAddPOI()">
                    <span class="ico">${KN.Icons.svg('plus', 17)}</span>
                    <span>Добавить точку на карте</span>
                </button>
                ${itemsHtml}
            `;
            return;
        }

        if (view === 'achievements') {
            titleEl.textContent = KN.I18n.t('achievements');
            const list = calculateAchievements();
            const renderGroup = (label, arr) => `
                <div class="section-label">${label}</div>
                <div class="achievement-grid">
                    ${arr.map((a) => `
                        <div class="ach-card ${a.unlocked ? 'unlocked' : ''}">
                            <div class="ach-icon">${KN.Icons.svg(a.icon, 18)}</div>
                            <div class="ach-title">${a.title}</div>
                            <div class="ach-sub">${a.unlocked ? 'Получено · ' : ''}${a.sub}</div>
                        </div>
                    `).join('')}
                </div>
            `;
            body.innerHTML =
                renderGroup('Объезд мечетей Казани', list.filter((a) => a.group === 'mosques')) +
                renderGroup('Вело-трекер и маршруты', list.filter((a) => a.group === 'bike'));
            return;
        }

        if (view === 'stats') {
            titleEl.textContent = KN.I18n.t('history');
            const totalKm = routeHistory.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
            const totalCal = routeHistory.reduce((sum, r) => sum + (Number(r.calories) || 0), 0);
            const avgSpd = routeHistory.length
                ? routeHistory.reduce((sum, r) => sum + (Number(r.avgSpeed) || 0), 0) / routeHistory.length
                : 0;

            const ms = KN.Mosques ? KN.Mosques.getStatsSummary() : { visitedCount: 0, total: 0, percent: 0, byDistrict: {} };
            const districtRows = (KN.KAZAN_DISTRICTS || []).map((d) => {
                const ds = ms.byDistrict[d.id] || { total: 0, visited: 0 };
                if (!ds.total) return '';
                return `
                    <div class="district-stat-row">
                        <span><span class="district-dot" style="background:${d.color}; margin-right:6px;"></span>${KN.I18n.getDistrictLabel(d.id)}</span>
                        <strong>${ds.visited} / ${ds.total}</strong>
                    </div>
                `;
            }).join('');

            const historyHtml = routeHistory.length === 0
                ? `<div class="empty-state">Сохранённых поездок и маршрутов пока нет</div>`
                : [...routeHistory].reverse().map((r) => `
                    <div class="history-item" data-route-id="${r.id}" style="border-left-color:${r.color || '#10b981'};">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                            <div style="display:flex; align-items:center; gap:8px;">
                                ${isMultiDeleteMode ? `<input type="checkbox" class="multi-del-cb" value="${r.id}" style="width:17px;height:17px;accent-color:#ef4444;">` : ''}
                                <span style="font-size:12px; color:var(--text-muted);">${KN.escapeHtml(r.date)}</span>
                            </div>
                            <strong>${(Number(r.distance) || 0).toFixed(1)} ${KN.I18n.t('km')}</strong>
                        </div>
                        <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">
                            ${formatTime(r.time)} · ${(Number(r.avgSpeed) || 0).toFixed(1)} ${KN.I18n.t('kmh')} · ${Math.round(r.calories || 0)} ${KN.I18n.t('cal')}
                        </div>
                        ${r.weather ? `<div style="font-size:12px; margin-top:4px;">${KN.escapeHtml(r.weather)}</div>` : ''}
                        <div style="display:flex; gap:6px; margin-top:8px;">
                            <button class="mosque-mini-btn" onclick="KN.viewRoute(${r.id})">На карте</button>
                            <button class="mosque-mini-btn" onclick="KN.showRouteElevFromHistory(${r.id})">Высоты</button>
                            <button class="mosque-mini-btn" onclick="KN.exportGPX(${r.id})">GPX</button>
                            <button class="mosque-mini-btn danger-text" onclick="KN.deleteRoute(${r.id})">Удалить</button>
                        </div>
                    </div>
                `).join('');

            body.innerHTML = `
                <div class="stats-grid-2">
                    <div class="stat-tile"><strong>${totalKm.toFixed(1)}</strong><span>Всего ${KN.I18n.t('km')}</span></div>
                    <div class="stat-tile"><strong>${routeHistory.length}</strong><span>Маршрутов</span></div>
                    <div class="stat-tile"><strong>${Math.round(totalCal)}</strong><span>${KN.I18n.t('cal')}</span></div>
                    <div class="stat-tile"><strong>${avgSpd.toFixed(1)}</strong><span>Ср. ${KN.I18n.t('kmh')}</span></div>
                </div>

                <div class="settings-card">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <strong>Объезд мечетей Казани</strong>
                        <strong>${ms.visitedCount} / ${ms.total} (${ms.percent}%)</strong>
                    </div>
                    <div class="progress-track" style="margin:0;"><div class="progress-fill" style="width:${ms.percent}%"></div></div>
                    <div>${districtRows}</div>
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
                    <span class="section-label" style="margin:0;">История маршрутов</span>
                    <div style="display:flex; gap:6px;">
                        ${routeHistory.length > 0 ? `<button class="chip-btn" onclick="KN.toggleMultiDelete()">${isMultiDeleteMode ? 'Отмена' : 'Выбрать'}</button>` : ''}
                        ${isMultiDeleteMode ? `<button class="chip-btn danger-soft" onclick="KN.deleteSelectedRoutes()">Удалить выбранные</button>` : ''}
                    </div>
                </div>

                ${historyHtml}
            `;
        }
    }

    function updateSetting(key, value, silent = false) {
        userSettings[key] = value;
        persistSettings();
        applySettings();
        if (!silent) {
            KN.Audio.play('tap');
            if (drawerStack.length) renderDrawerView(drawerStack[drawerStack.length - 1]);
        }
    }

    function saveProfileForm() {
        userSettings.name = (document.getElementById('p-name')?.value || '').trim() || 'Путешественник';
        userSettings.weight = parseFloat(document.getElementById('p-weight')?.value) || 70;
        userSettings.height = parseFloat(document.getElementById('p-height')?.value) || 175;
        userSettings.age = parseInt(document.getElementById('p-age')?.value, 10) || 22;
        userSettings.bike = document.getElementById('p-bike')?.value || 'hybrid';
        persistSettings();
        KN.Audio.play('success');
        KN.toast('Профиль сохранён');
        drawerBack();
    }

    // ==================== ДЕЙСТВИЯ С ИСТОРИЕЙ, GPX, KML И БЭКАПОМ ====================
    function viewRoute(id) {
        const r = routeHistory.find((x) => x.id === id);
        if (!r || !Array.isArray(r.points) || r.points.length < 2) return;
        closeDrawer();
        trackPoints = [...r.points];
        totalDistance = Number(r.distance) || 0;
        elapsedSeconds = Number(r.time) || 0;

        document.getElementById('distance-display').textContent = totalDistance.toFixed(2);
        document.getElementById('time-display').textContent = formatTime(elapsedSeconds);
        drawTrackLine();

        if (map) {
            const lats = trackPoints.map((p) => p.lat);
            const lngs = trackPoints.map((p) => p.lng);
            map.setBounds(
                [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]],
                { checkZoomRange: true, zoomMargin: 70, duration: 400 }
            );
        }
        KN.toast('Маршрут открыт на карте');
    }

    function showRouteElevFromHistory(id) {
        const r = routeHistory.find((x) => x.id === id);
        if (!r || !r.points || r.points.length < 2) return;
        viewRoute(id);
        if (KN.WeatherElev) KN.WeatherElev.showRouteElevation(r.points);
    }

    async function deleteRoute(id) {
        const ok = await KN.Dialog.confirm('Удалить маршрут', 'Удалить эту запись из истории?', { confirmText: 'Удалить', danger: true });
        if (!ok) return;
        routeHistory = routeHistory.filter((r) => r.id !== id);
        persistRoutes();
        renderDrawerView('stats');
        KN.Audio.play('tap');
    }

    function toggleMultiDelete() {
        isMultiDeleteMode = !isMultiDeleteMode;
        renderDrawerView('stats');
    }

    async function deleteSelectedRoutes() {
        const ids = Array.from(document.querySelectorAll('.multi-del-cb:checked')).map((el) => Number(el.value));
        if (!ids.length) {
            KN.toast('Отметь хотя бы один маршрут');
            return;
        }
        const ok = await KN.Dialog.confirm('Удалить выбранные', `Удалить маршрутов: ${ids.length}?`, { confirmText: 'Удалить', danger: true });
        if (!ok) return;

        routeHistory = routeHistory.filter((r) => !ids.includes(r.id));
        isMultiDeleteMode = false;
        persistRoutes();
        renderDrawerView('stats');
        KN.Audio.play('success');
    }

    function exportGPX(id) {
        const r = routeHistory.find((x) => x.id === id);
        if (!r || !r.points) return;
        let gpx = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="KazanNavigator"><trk><name>${KN.escapeHtml(r.date)}</name><trkseg>\n`;
        r.points.forEach((p) => { gpx += `<trkpt lat="${p.lat}" lon="${p.lng}"><ele>${p.alt || 0}</ele></trkpt>\n`; });
        gpx += `</trkseg></trk></gpx>`;
        KN.downloadBlob(gpx, `kazan_route_${r.id}.gpx`, 'application/gpx+xml');
    }

    function exportAllGPX() {
        if (!routeHistory.length) return KN.toast('Нет маршрутов для экспорта');
        let gpx = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="KazanNavigator">\n`;
        routeHistory.forEach((r) => {
            gpx += `<trk><name>${KN.escapeHtml(r.date)}</name><trkseg>\n`;
            (r.points || []).forEach((p) => { gpx += `<trkpt lat="${p.lat}" lon="${p.lng}"><ele>${p.alt || 0}</ele></trkpt>\n`; });
            gpx += `</trkseg></trk>\n`;
        });
        gpx += `</gpx>`;
        KN.downloadBlob(gpx, `kazan_all_routes_${Date.now()}.gpx`, 'application/gpx+xml');
        KN.toast(`Экспортировано маршрутов: ${routeHistory.length}`);
    }

    function handleGPXImport(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const xml = new DOMParser().parseFromString(e.target.result, 'application/xml');
                const pts = Array.from(xml.querySelectorAll('trkpt')).map((pt) => ({
                    lat: parseFloat(pt.getAttribute('lat')),
                    lng: parseFloat(pt.getAttribute('lon')),
                    alt: parseFloat(pt.querySelector('ele')?.textContent || '0') || 0
                })).filter((p) => !Number.isNaN(p.lat) && !Number.isNaN(p.lng));

                if (pts.length < 2) {
                    KN.toast('В GPX-файле не найдено точек');
                    return;
                }

                let dist = 0;
                for (let i = 1; i < pts.length; i++) {
                    dist += haversineKm(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
                }

                const rec = {
                    id: Date.now(),
                    date: `GPX · ${new Date().toLocaleDateString('ru-RU')}`,
                    points: pts,
                    distance: dist,
                    time: 0,
                    avgSpeed: 0,
                    maxSpeed: 0,
                    calories: calcCalories(dist, 0),
                    color: userSettings.color,
                    weather: file.name,
                    layer: userSettings.layer
                };

                routeHistory.push(rec);
                persistRoutes();
                viewRoute(rec.id);
                KN.Audio.play('success');
                KN.toast(`Импортирован GPX (${dist.toFixed(1)} км)`);
            } catch (err) {
                KN.toast('Ошибка чтения GPX-файла');
            }
            event.target.value = '';
        };
        reader.readAsText(file);
    }

    function exportKML() {
        const pts = trackPoints.length >= 2 ? trackPoints : (KN.Routing ? KN.Routing.getActiveRoutePoints() : []);
        if (pts.length < 2) return KN.toast('Сначала построй, запиши или открой маршрут');
        let kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><LineString><coordinates>\n`;
        pts.forEach((p) => { kml += `${p.lng},${p.lat},${p.alt || 0}\n`; });
        kml += `</coordinates></LineString></Placemark></Document></kml>`;
        KN.downloadBlob(kml, `kazan_track_${Date.now()}.kml`, 'application/vnd.google-earth.kml+xml');
        KN.toast('KML-файл скачан');
    }

    function exportBackup() {
        const mBackup = KN.Mosques ? KN.Mosques.getBackupData() : {};
        const payload = {
            app: 'KazanNavigator',
            version: 4,
            exportedAt: new Date().toISOString(),
            settings: userSettings,
            routes: routeHistory,
            pois: KN.Storage.get(POIS_KEY, []),
            mosqueState: mBackup.mosqueState || null,
            customMosques: mBackup.customMosques || [],
            coordOverrides: mBackup.coordOverrides || {}
        };
        KN.downloadBlob(JSON.stringify(payload, null, 2), `kazan_navigator_backup_${Date.now()}.json`, 'application/json');
        KN.Audio.play('success');
        KN.toast('Полный бэкап скачан');
    }

    function importBackup(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = JSON.parse(e.target.result);
                if (data.settings && typeof data.settings === 'object') {
                    userSettings = { ...DEFAULT_SETTINGS, ...data.settings };
                    persistSettings();
                }
                if (Array.isArray(data.routes)) {
                    routeHistory = data.routes;
                    persistRoutes();
                }
                if (Array.isArray(data.pois)) {
                    KN.Storage.set(POIS_KEY, data.pois);
                }
                if (KN.Mosques) {
                    KN.Mosques.restoreBackupData(data);
                }
                KN.Audio.play('success');
                KN.toast('Бэкап восстановлен — обновляем экран...');
                setTimeout(() => location.reload(), 650);
            } catch (err) {
                KN.toast('Неверный формат файла бэкапа');
            }
            event.target.value = '';
        };
        reader.readAsText(file);
    }

    async function resetAllData() {
        const ok = await KN.Dialog.confirm(
            'Сброс всех данных',
            'Будут удалены все настройки, история маршрутов, POI и отметки посещённых мечетей. Перед сбросом лучше скачать бэкап.',
            { confirmText: 'Сбросить всё', danger: true }
        );
        if (!ok) return;
        await KN.Storage.clearAll();
        location.reload();
    }

    // ==================== ПОДЕЛИТЬСЯ, СКРИНШОТ, SOS, TELEGRAM, ИНКОГНИТО ====================
    function shareScreenshot() {
        if (typeof html2canvas === 'undefined') return KN.toast('Скриншот ещё загружается');
        html2canvas(document.getElementById('app-container')).then((canvas) => {
            const a = document.createElement('a');
            a.download = `kazan_navigator_${Date.now()}.png`;
            a.href = canvas.toDataURL('image/png');
            a.click();
        }).catch(() => KN.toast('Не удалось создать скриншот'));
    }

    function shareCurrentRoute() {
        const dist = trackPoints.length >= 2 ? totalDistance : (KN.Routing?.getActiveRoute()?.distanceKm || 0);
        if (dist <= 0) return KN.toast('Нет активного маршрута');
        const text = `Мой маршрут в Казань Навигаторе: ${dist.toFixed(1)} км`;
        if (navigator.share) {
            navigator.share({ title: 'Казань Навигатор', text }).catch(() => {});
        } else if (navigator.clipboard) {
            navigator.clipboard.writeText(text);
            KN.toast('Описание маршрута скопировано');
        }
    }

    async function triggerSOS() {
        const contact = userSettings.sosContact || '';
        const call = await KN.Dialog.confirm(
            'Экстренный сигнал SOS',
            contact
                ? `Позвонить по номеру ${contact} или отправить свои координаты?`
                : 'Номер SOS не указан в настройках. Отправить текущие координаты?',
            {
                confirmText: contact ? 'Позвонить' : 'Отправить координаты',
                cancelText: contact ? 'Отправить координаты' : 'Отмена',
                danger: true
            }
        );

        if (call && contact) {
            window.location.href = `tel:${contact}`;
            return;
        }
        if (!call && !contact) return;

        const [lat, lng] = getUserCoords();
        const url = `https://yandex.ru/maps/?pt=${lng},${lat}&z=16`;
        const msg = `Мои координаты SOS: ${url}`;
        if (navigator.share) {
            navigator.share({ title: 'SOS Координаты', text: msg }).catch(() => {});
        } else if (navigator.clipboard) {
            navigator.clipboard.writeText(msg);
            KN.toast('Координаты SOS скопированы');
        }
    }

    function shareToTelegram() {
        if (!window.Telegram || !window.Telegram.WebApp) return KN.toast('Открыто не в Telegram');
        const pts = trackPoints.length >= 2 ? trackPoints : (KN.Routing?.getActiveRoutePoints() || []);
        if (pts.length < 2) return KN.toast('Сначала построй или запиши маршрут');
        try {
            window.Telegram.WebApp.sendData(JSON.stringify({
                type: 'route',
                distance: totalDistance,
                time: elapsedSeconds,
                points: pts.slice(0, 200)
            }));
            KN.toast('Отправлено в Telegram');
        } catch (e) {
            KN.toast('Ошибка отправки в Telegram');
        }
    }

    function copyAppUrl() {
        if (navigator.clipboard) {
            navigator.clipboard.writeText(location.href).then(() => {
                KN.toast('Ссылка скопирована — открой её в Chrome или Safari');
            }).catch(() => {});
        }
    }

    function dismissIncognitoBanner() {
        document.getElementById('incognito-banner')?.classList.add('hidden');
    }

    // ==================== ЗАПУСК ПРИЛОЖЕНИЯ ====================
    async function bootstrap() {
        await KN.Storage.init();

        userSettings = { ...DEFAULT_SETTINGS, ...KN.Storage.get(SETTINGS_KEY, {}) };
        const savedRoutes = KN.Storage.get(ROUTES_KEY, []);
        routeHistory = Array.isArray(savedRoutes) ? savedRoutes : [];

        applySettings();
        recalculateOdometer();

        // Проверяем риск сброса хранилища (инкогнито / встроенный WebView Telegram)
        const risk = await KN.Storage.detectStorageRisk();
        if (risk.risky) {
            const msgEl = document.getElementById('incognito-text');
            if (msgEl) msgEl.textContent = risk.reason;
            document.getElementById('incognito-banner')?.classList.remove('hidden');
        }

        if (window.Telegram && window.Telegram.WebApp) {
            window.Telegram.WebApp.ready();
            document.getElementById('telegram-share')?.classList.remove('hidden');
        }

        if (userSettings.skipSplash) {
            enterApp('map');
        }

        // Инициализация Яндекс.Карт
        ymaps.ready(() => {
            map = new ymaps.Map('map', {
                center: KN.KAZAN_CENTER,
                zoom: 12,
                controls: ['zoomControl'],
                behaviors: ['default', 'scrollZoom']
            }, {
                suppressMapOpenBlock: true
            });

            poiCollection = new ymaps.GeoObjectCollection();
            map.geoObjects.add(poiCollection);

            myPlacemark = new ymaps.Placemark(
                userCoords,
                { iconContent: 'Я', hintContent: 'Моё местоположение' },
                { preset: 'islands#blueStretchyIcon', iconColor: '#10b981' }
            );
            map.geoObjects.add(myPlacemark);

            // Единый диспетчер кликов по карте (никаких конфликтов между режимами)
            map.events.add('click', (e) => {
                const coords = e.get('coords');
                if (!coords) return;

                if (KN.Mosques && KN.Mosques.handleMapClick(coords)) return;

                if (mapPickMode === 'manual_location') {
                    mapPickMode = null;
                    hideMapPickBanner();
                    setUserCoords(coords[0], coords[1], true);
                    KN.Audio.play('success');
                    KN.toast('Стартовая точка «Я» обновлена');
                    return;
                }

                if (mapPickMode === 'add_poi') {
                    handleAddPOIClick(coords);
                    return;
                }

                if (KN.Routing && KN.Routing.handleMapClick(coords)) return;
            });

            // Инициализируем все модули
            if (KN.DataLayers) KN.DataLayers.init(map);
            if (KN.WeatherElev) KN.WeatherElev.init(map);
            if (KN.Routing) KN.Routing.init(map);
            if (KN.Mosques) KN.Mosques.init(map);

            applyMapLayer();
            loadPOIs();

            // Получаем стартовый GPS (если на ПК недоступно — остаётся центр Казани)
            if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(
                    (pos) => {
                        if (hasManualUserLocation) return;
                        setUserCoords(pos.coords.latitude, pos.coords.longitude, false);
                        map.setCenter(userCoords, 14, { duration: 400 });
                        if (userSettings.autoweather && KN.WeatherElev) KN.WeatherElev.loadWeather(false);
                    },
                    () => {
                        if (userSettings.autoweather && KN.WeatherElev) KN.WeatherElev.loadWeather(false);
                    },
                    { enableHighAccuracy: true, timeout: 7500 }
                );
            } else if (userSettings.autoweather && KN.WeatherElev) {
                KN.WeatherElev.loadWeather(false);
            }
        });
    }

    // Экспорт публичного API в KN
    Object.assign(KN, {
        enterApp,
        exitToSplash,
        selectDock,
        openSheet,
        toggleSheet,
        closeSheetIfOpen,
        closeAllSheets,
        toggleSheetExpand,
        toggleSearchOverlay,
        openDrawer,
        pushDrawer,
        drawerBack,
        closeDrawer,
        renderDrawerCurrent: () => drawerStack.length && renderDrawerView(drawerStack[drawerStack.length - 1]),
        updateSetting,
        saveProfileForm,
        setMapLayer,
        getUserCoords,
        setUserCoords,
        flyToMe,
        startSetManualLocation,
        resetCompassOrCenter,
        showMapPickBanner,
        hideMapPickBanner,
        cancelMapPickMode,
        startRecording,
        togglePause,
        stopRecording,
        saveCurrentTrack,
        savePlannedRouteToHistory,
        getCurrentTrackPoints: () => trackPoints,
        isRecordingTrack: () => isRecording,
        closeFinishModal,
        viewRoute,
        showRouteElevFromHistory,
        deleteRoute,
        toggleMultiDelete,
        deleteSelectedRoutes,
        exportGPX,
        exportAllGPX,
        handleGPXImport,
        exportKML,
        exportBackup,
        importBackup,
        resetAllData,
        startAddPOI,
        deletePOI,
        buildRouteToPOI,
        shareScreenshot,
        shareCurrentRoute,
        triggerSOS,
        shareToTelegram,
        copyAppUrl,
        dismissIncognitoBanner
    });

    window.userSettings_getTheme = () => userSettings.soundTheme || 'crystal';

    document.addEventListener('DOMContentLoaded', bootstrap);
})();
