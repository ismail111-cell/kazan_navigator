// ==================== ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ ====================
let map = null;
let routeLine = null;
let myPlacemark = null;
let poiCollection = null;
let elevationCollection = null;

let userCoords = [KAZAN_CENTER[0], KAZAN_CENTER[1]];
let hasManualUserLocation = false;

let isRecording = false;
let isPaused = false;
let isManualMode = false;
let isAddingPOI = false;
let isSplash = true;
let elevationLayerEnabled = false;
let isMultiDeleteMode = false;

let points = [];
let timerInterval = null;
let elapsedSeconds = 0;
let totalDistance = 0;
let currentSpeed = 0;
let maxSpeed = 0;
let watchId = null;
let startTime = null;
let odoTotal = 0;
let lastMotivationKm = 0;
let compassHeading = 0;
let lastGeocodeTime = 0;

const OWM_API_KEY = 'edd587a4978a7a1b772bac0871b3ed6d';

const DEFAULT_SETTINGS = {
    name: 'Путешественник',
    weight: 70,
    height: 175,
    age: 22,
    bike: 'hybrid',
    theme: 'dark',
    lang: 'ru',
    color: '#00e6b8',
    linewidth: 4,
    compass: true,
    voice: true,
    voiceFreq: '5',
    startSound: true,
    vibration: true,
    dailyGoal: 10,
    autoPause: true,
    autoweather: true,
    forecast: true,
    tempUnit: 'C',
    streetView: true,
    layer: 'scheme',
    fontSize: 'medium',
    sos: false,
    sosContact: ''
};

let routeHistory = loadJSON('bike_routes', []);
let userSettings = { ...DEFAULT_SETTINGS, ...loadJSON('bike_settings', {}) };

function loadJSON(key, fallback) {
    try {
        const val = JSON.parse(localStorage.getItem(key));
        return val !== null && val !== undefined ? val : fallback;
    } catch (e) {
        return fallback;
    }
}

// ==================== КООРДИНАТЫ ПОЛЬЗОВАТЕЛЯ ====================
function getUserPositionCoords() {
    return [userCoords[0], userCoords[1]];
}

function setUserLocation(lat, lng, isManual = false) {
    userCoords = [Number(lat), Number(lng)];
    if (isManual) hasManualUserLocation = true;

    if (myPlacemark) {
        myPlacemark.geometry.setCoordinates(userCoords);
    }

    if (userSettings.streetView) {
        geocodeStreet(userCoords[0], userCoords[1]);
    }

    if (typeof checkNearbyUnvisitedMosque === 'function') {
        checkNearbyUnvisitedMosque(userCoords[0], userCoords[1]);
    }

    if (typeof refreshMosquesOnLocationOrLang === 'function') {
        refreshMosquesOnLocationOrLang();
    }
}

// ==================== ИНИЦИАЛИЗАЦИЯ ЯНДЕКС.КАРТ ====================
ymaps.ready(() => {
    map = new ymaps.Map('map', {
        center: KAZAN_CENTER,
        zoom: 12,
        controls: ['zoomControl'],
        behaviors: ['default', 'scrollZoom']
    }, {
        suppressMapOpenBlock: true
    });

    // Отдельные коллекции слоёв — ничего не конфликтует
    poiCollection = new ymaps.GeoObjectCollection();
    elevationCollection = new ymaps.GeoObjectCollection();
    map.geoObjects.add(poiCollection);
    map.geoObjects.add(elevationCollection);

    // Метка «Я»
    myPlacemark = new ymaps.Placemark(
        userCoords,
        { iconContent: 'Я', hintContent: 'Моё местоположение' },
        { preset: 'islands#blueStretchyIcon', iconColor: '#00cc99' }
    );
    map.geoObjects.add(myPlacemark);

    // Единый диспетчер кликов по карте
    map.events.add('click', (e) => {
        const coords = e.get('coords');
        if (!coords) return;

        if (typeof handleCustomMosquePickMapClick === 'function' && handleCustomMosquePickMapClick(coords)) return;
        if (typeof handleManualStartMapClick === 'function' && handleManualStartMapClick(coords)) return;
        if (isAddingPOI) {
            handleAddPOIMapClick(coords);
            return;
        }
        if (isManualMode) {
            handleManualDrawClick(coords);
            return;
        }
        if (typeof handleRoutingMapClick === 'function' && handleRoutingMapClick(coords)) return;
    });

    // Подключаем модули маршрутизации и мечетей
    if (typeof initRoutingModule === 'function') initRoutingModule();
    if (typeof initMosquesModule === 'function') initMosquesModule();

    applySettings();
    loadPOIs();
    initCompass();

    // Пробуем получить GPS при старте (если на ПК недоступно — остаётся центр Казани)
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                if (hasManualUserLocation) return;
                setUserLocation(pos.coords.latitude, pos.coords.longitude, false);
                map.setCenter(userCoords, 14, { duration: 450 });
                if (userSettings.autoweather) updateWeather();
            },
            () => {
                if (userSettings.autoweather) updateWeather();
            },
            { enableHighAccuracy: true, timeout: 8000 }
        );
    } else if (userSettings.autoweather) {
        updateWeather();
    }
});

// ==================== НАЙТИ МЕНЯ (GPS) ====================
function flyToMe() {
    if (!navigator.geolocation) {
        if (map) map.setCenter(userCoords, 15, { duration: 400 });
        showToast('GPS недоступен — показана текущая точка «Я» (можно сменить кнопкой 📌)');
        return;
    }

    showToast('Ищем местоположение...');
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            hasManualUserLocation = false;
            setUserLocation(pos.coords.latitude, pos.coords.longitude, false);
            if (map) map.setCenter(userCoords, 15, { duration: 500 });
            showToast('📍 Местоположение обновлено');
        },
        () => {
            if (map) map.setCenter(userCoords, 14, { duration: 400 });
            showToast('Не удалось получить GPS — на ПК задай точку кнопкой 📌');
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

// ==================== КОМПАС И ОРИЕНТАЦИЯ ====================
function initCompass() {
    const container = document.getElementById('compass-container');
    if (!container) return;

    updateCompass(0);

    const bindOrientation = () => {
        window.addEventListener('deviceorientationabsolute', handleOrientation, true);
        window.addEventListener('deviceorientation', handleOrientation, true);
    };

    if (window.DeviceOrientationEvent) {
        if (typeof DeviceOrientationEvent.requestPermission === 'function') {
            container.addEventListener('click', () => {
                DeviceOrientationEvent.requestPermission()
                    .then((res) => {
                        if (res === 'granted') {
                            bindOrientation();
                            showToast('🧭 Компас активирован');
                        }
                    })
                    .catch(() => {});
            }, { once: true });
        } else {
            bindOrientation();
        }
    }

    container.addEventListener('click', () => {
        if (map) {
            map.setCenter(userCoords, Math.max(map.getZoom(), 14), { duration: 350 });
            map.container.fitToViewport();
        }
    });
}

function handleOrientation(event) {
    let heading = null;
    if (typeof event.webkitCompassHeading === 'number') {
        heading = event.webkitCompassHeading;
    } else if (typeof event.alpha === 'number') {
        heading = (360 - event.alpha) % 360;
    }
    if (heading === null || Number.isNaN(heading)) return;

    compassHeading = heading;
    updateCompass(heading);

    if (typeof updateQiblaCompassHeading === 'function') {
        updateQiblaCompassHeading(heading);
    }
}

function updateCompass(heading) {
    const container = document.getElementById('compass-container');
    if (!container) return;

    container.innerHTML = `
        <svg viewBox="0 0 30 30" aria-hidden="true">
            <polygon points="15,2 20,14 15,11 10,14" fill="#ef4444" transform="rotate(${-heading}, 15, 15)"/>
            <polygon points="15,28 20,16 15,19 10,16" fill="#38bdf8" transform="rotate(${-heading}, 15, 15)"/>
            <circle cx="15" cy="15" r="2.2" fill="#ffffff"/>
        </svg>
    `;
}

// ==================== ВХОД, НАВИГАЦИЯ И САЙДБАРЫ ====================
function enterApp() {
    document.getElementById('splash-screen').style.display = 'none';
    document.getElementById('app-container').style.display = 'block';
    isSplash = false;
    applySettings();
    recalculateOdometer();
    updateHistoryUI();
    updateProgressBar();
    setTimeout(() => {
        if (map && map.container) {
            try { map.container.fitToViewport(); } catch (e) {}
        }
    }, 250);
}

function enterAppWithMosques() {
    enterApp();
    setTimeout(() => {
        if (typeof toggleMosquesMode === 'function') {
            toggleMosquesMode(true);
        }
    }, 300);
}

function exitToSplash() {
    if (isRecording) stopRecording();
    closeAllSidebars();
    if (typeof toggleMosquesMode === 'function') toggleMosquesMode(false);
    document.getElementById('app-container').style.display = 'none';
    document.getElementById('splash-screen').style.display = 'flex';
    isSplash = true;
}

function openStatsFromSplash() {
    enterApp();
    setTimeout(() => openStatsFromSidebar(), 260);
}

function openSettingsFromSplash() {
    enterApp();
    setTimeout(() => openSettings(), 260);
}

function closeAllSidebars() {
    ['main-sidebar', 'settings-sidebar', 'stats-sidebar'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
}

function toggleSidebar() {
    const main = document.getElementById('main-sidebar');
    if (!main) return;
    const willOpen = main.classList.contains('hidden');
    closeAllSidebars();
    if (willOpen) main.classList.remove('hidden');
}

function openSettings() {
    closeAllSidebars();
    const sidebar = document.getElementById('settings-sidebar');
    const menuList = document.getElementById('settings-menu-list');
    const content = document.getElementById('settings-tab-content');
    if (sidebar) sidebar.classList.remove('hidden');
    if (menuList) menuList.style.display = 'flex';
    if (content) {
        content.style.display = 'none';
        content.classList.add('hidden');
    }
}

function closeSettings() {
    const content = document.getElementById('settings-tab-content');
    const menuList = document.getElementById('settings-menu-list');
    if (content && !content.classList.contains('hidden') && content.style.display !== 'none') {
        closeSettingsTab();
        return;
    }
    const sidebar = document.getElementById('settings-sidebar');
    if (sidebar) sidebar.classList.add('hidden');
    if (menuList) menuList.style.display = 'flex';
}

function openSettingsTab(tab) {
    const menuList = document.getElementById('settings-menu-list');
    const content = document.getElementById('settings-tab-content');
    if (menuList) menuList.style.display = 'none';
    if (content) {
        content.classList.remove('hidden');
        content.style.display = 'flex';
        content.innerHTML = getTabHTML(tab);
    }
    if (tab === 'training') updateProgressBar();
}

function closeSettingsTab() {
    const menuList = document.getElementById('settings-menu-list');
    const content = document.getElementById('settings-tab-content');
    if (menuList) menuList.style.display = 'flex';
    if (content) {
        content.style.display = 'none';
        content.classList.add('hidden');
    }
}

function toggleTelemetryCompact() {
    const panel = document.getElementById('top-panel');
    const btn = document.getElementById('btn-toggle-telemetry');
    if (!panel) return;
    const isCompact = panel.classList.toggle('compact');
    if (btn) btn.textContent = isCompact ? '▸' : '▾';
}

// ==================== ВКЛАДКИ НАСТРОЕК ====================
function getTabHTML(tab) {
    const s = userSettings;
    let html = `<button class="menu-item" style="padding:10px 14px;" onclick="closeSettingsTab()">◀ Назад к списку</button><h3>${t(tab)}</h3>`;

    if (tab === 'profile') {
        html += `
            <label>${t('name')}</label>
            <input type="text" id="s-name" value="${escapeHtmlStr(s.name)}">
            <label>${t('weight')}</label>
            <input type="number" id="s-weight" value="${s.weight}">
            <label>${t('height')}</label>
            <input type="number" id="s-height" value="${s.height}">
            <label>Возраст</label>
            <input type="number" id="s-age" value="${s.age}">
            <label>Тип велосипеда</label>
            <select id="s-bike">
                <option value="mtb" ${s.bike === 'mtb' ? 'selected' : ''}>Горный</option>
                <option value="road" ${s.bike === 'road' ? 'selected' : ''}>Шоссейный</option>
                <option value="hybrid" ${s.bike === 'hybrid' ? 'selected' : ''}>Гибрид / Городской</option>
            </select>
            <button class="save-btn" onclick="saveSettingsTab('profile')">💾 Сохранить</button>
        `;
    } else if (tab === 'map') {
        html += `
            <label>Слой карты</label>
            <select id="s-layer">
                <option value="scheme" ${s.layer === 'scheme' ? 'selected' : ''}>Схема (здания, улицы, остановки)</option>
                <option value="satellite" ${s.layer === 'satellite' ? 'selected' : ''}>Спутник</option>
                <option value="hybrid" ${s.layer === 'hybrid' ? 'selected' : ''}>Гибрид (спутник + названия)</option>
            </select>
            <label>${t('line_color')}</label>
            <input type="color" id="s-color" value="${s.color}" style="height:44px; padding:4px;">
            <label>Толщина линии трека (${s.linewidth}px)</label>
            <input type="range" id="s-width" min="2" max="8" value="${s.linewidth}">
            <label>Показывать компас</label>
            <select id="s-compass">
                <option value="true" ${s.compass ? 'selected' : ''}>Да</option>
                <option value="false" ${!s.compass ? 'selected' : ''}>Нет</option>
            </select>
            <button class="save-btn" onclick="saveSettingsTab('map')">💾 Сохранить</button>
        `;
    } else if (tab === 'interface') {
        html += `
            <label>${t('theme')}</label>
            <select id="s-theme">
                <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>🌙 Тёмная</option>
                <option value="light" ${s.theme === 'light' ? 'selected' : ''}>☀️ Светлая</option>
            </select>
            <label>${t('language')}</label>
            <select id="s-lang">
                <option value="ru" ${s.lang === 'ru' ? 'selected' : ''}>Русский</option>
                <option value="tt" ${s.lang === 'tt' ? 'selected' : ''}>Татарча</option>
                <option value="en" ${s.lang === 'en' ? 'selected' : ''}>English</option>
                <option value="ar" ${s.lang === 'ar' ? 'selected' : ''}>العربية</option>
            </select>
            <label>Размер цифр на табло</label>
            <select id="s-fontsize">
                <option value="small" ${s.fontSize === 'small' ? 'selected' : ''}>Мелкий</option>
                <option value="medium" ${s.fontSize === 'medium' ? 'selected' : ''}>Средний</option>
                <option value="large" ${s.fontSize === 'large' ? 'selected' : ''}>Крупный</option>
            </select>
            <button class="save-btn" onclick="saveSettingsTab('interface')">💾 Сохранить</button>
        `;
    } else if (tab === 'sound') {
        html += `
            <label>Голосовые подсказки трекера</label>
            <select id="s-voice">
                <option value="true" ${s.voice ? 'selected' : ''}>Вкл</option>
                <option value="false" ${!s.voice ? 'selected' : ''}>Выкл</option>
            </select>
            <label>Частота подсказок (км)</label>
            <select id="s-voicefreq">
                <option value="1" ${String(s.voiceFreq) === '1' ? 'selected' : ''}>1 км</option>
                <option value="5" ${String(s.voiceFreq) === '5' ? 'selected' : ''}>5 км</option>
                <option value="10" ${String(s.voiceFreq) === '10' ? 'selected' : ''}>10 км</option>
                <option value="end" ${String(s.voiceFreq) === 'end' ? 'selected' : ''}>Только финиш</option>
            </select>
            <label>Звук старта записи</label>
            <select id="s-startsound">
                <option value="true" ${s.startSound ? 'selected' : ''}>Вкл</option>
                <option value="false" ${!s.startSound ? 'selected' : ''}>Выкл</option>
            </select>
            <label>Вибрация</label>
            <select id="s-vibration">
                <option value="true" ${s.vibration ? 'selected' : ''}>Вкл</option>
                <option value="false" ${!s.vibration ? 'selected' : ''}>Выкл</option>
            </select>
            <button class="save-btn" onclick="saveSettingsTab('sound')">💾 Сохранить</button>
        `;
    } else if (tab === 'weather') {
        html += `
            <label>Авто-погода при старте</label>
            <select id="s-autoweather">
                <option value="true" ${s.autoweather ? 'selected' : ''}>Вкл</option>
                <option value="false" ${!s.autoweather ? 'selected' : ''}>Выкл</option>
            </select>
            <label>Показывать текущую улицу</label>
            <select id="s-streetview">
                <option value="true" ${s.streetView ? 'selected' : ''}>Вкл</option>
                <option value="false" ${!s.streetView ? 'selected' : ''}>Выкл</option>
            </select>
            <button class="save-btn" onclick="saveSettingsTab('weather')">💾 Сохранить</button>
        `;
    } else if (tab === 'forecast') {
        html += `
            <p style="font-size:12px; color:var(--text-muted);">${t('forecast_desc')}</p>
            <button class="save-btn" onclick="getForecast()">🌤️ Загрузить прогноз для Казани / GPS</button>
            <div id="forecast-result-box"></div>
        `;
    } else if (tab === 'history') {
        html += `
            <button class="save-btn" onclick="openStatsFromSidebar(); toggleMultiDeleteMode();">✂️ Выбрать несколько маршрутов</button>
            <button class="save-btn" onclick="deleteSingleRoute()">🗑️ Удалить один маршрут</button>
            <button class="save-btn" onclick="exportAllGPX()">📥 Экспорт всех GPX</button>
            <button class="save-btn" onclick="importGPX()">📤 Импорт GPX файла</button>
            <button class="save-btn red-text" style="background:rgba(239,68,68,0.16); border:1px solid #ef4444;" onclick="clearAllRoutes()">⚠️ Очистить всю историю поездок</button>
        `;
    } else if (tab === 'training') {
        const totalKm = routeHistory.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
        const totalCal = routeHistory.reduce((sum, r) => sum + (Number(r.calories) || 0), 0);
        const bestDistance = routeHistory.length ? Math.max(...routeHistory.map((r) => Number(r.distance) || 0)) : 0;
        const bestAvgSpeed = routeHistory.length ? Math.max(...routeHistory.map((r) => Number(r.avgSpeed) || 0)) : 0;
        const totalClimb = routeHistory.reduce((sum, r) => {
            let climb = 0;
            if (r.points && r.points.length > 1) {
                for (let i = 1; i < r.points.length; i++) {
                    const diff = (r.points[i].alt || 0) - (r.points[i - 1].alt || 0);
                    if (diff > 0) climb += diff;
                }
            }
            return sum + climb;
        }, 0);

        html += `
            <label>Цель на сегодня (км)</label>
            <input type="number" id="s-dailygoal" value="${s.dailyGoal || 0}">
            <button class="save-btn" onclick="saveSettingsTab('training')">💾 Сохранить цель</button>
            <div style="margin-top:8px; padding:12px; border-radius:14px; background:var(--bg-surface);">
                <strong>Прогресс за сегодня</strong>
                <p style="margin:6px 0; font-size:13px;">Проехано: <span id="today-distance">0.0</span> / ${s.dailyGoal || 0} км</p>
                <div style="background:rgba(148,163,184,0.25); height:10px; border-radius:99px; overflow:hidden;">
                    <div id="progress-bar" style="background:var(--accent-grad); height:100%; width:0%;"></div>
                </div>
            </div>
            <div style="padding:12px; border-radius:14px; background:var(--bg-surface); font-size:13px; display:flex; flex-direction:column; gap:5px;">
                <strong>Личные рекорды</strong>
                <span>📏 Всего проехано: <b>${totalKm.toFixed(1)} км</b></span>
                <span>🏆 Самая длинная поездка: <b>${bestDistance.toFixed(1)} км</b></span>
                <span>⚡ Лучшая ср. скорость: <b>${bestAvgSpeed.toFixed(1)} км/ч</b></span>
                <span>⛰️ Набор высоты: <b>${totalClimb.toFixed(0)} м</b></span>
                <span>🔥 Всего калорий: <b>${totalCal.toFixed(0)} ккал</b></span>
            </div>
        `;
    } else if (tab === 'achievements') {
        const achievements = calculateAchievements(routeHistory);
        const renderGroup = (title, items) => `
            <h4 style="margin-top:8px;">${title}</h4>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                ${items.map((ach) => `
                    <div style="
                        background:${ach.unlocked ? 'linear-gradient(135deg, rgba(0,245,160,0.2), rgba(0,217,245,0.16))' : 'var(--bg-surface)'};
                        border:1px solid ${ach.unlocked ? 'rgba(0,245,160,0.5)' : 'rgba(255,255,255,0.08)'};
                        padding:12px 10px; border-radius:14px; text-align:center;
                        opacity:${ach.unlocked ? 1 : 0.52};
                    ">
                        <div style="font-size:24px;">${ach.icon}</div>
                        <div style="font-size:12px; font-weight:700; margin-top:4px;">${ach.title}</div>
                        <div style="font-size:11px; color:var(--text-muted); margin-top:3px;">${ach.sub || (ach.unlocked ? '✅ Получено' : '🔒 В процессе')}</div>
                    </div>
                `).join('')}
            </div>
        `;
        html += renderGroup('🕌 Объезд мечетей Казани', achievements.filter((a) => a.group === 'mosques'));
        html += renderGroup('🚴 Вело-трекер и маршруты', achievements.filter((a) => a.group === 'bike'));
    } else if (tab === 'integrations') {
        html += `
            <p style="font-size:12px; color:var(--text-muted);">Полный бэкап включает поездки, настройки, POI, посещённые мечети, избранное, заметки и твои добавленные точки.</p>
            <button class="save-btn" onclick="exportBackup()">💾 Скачать полный бэкап (JSON)</button>
            <button class="save-btn" onclick="document.getElementById('json-import-input').click()">📂 Восстановить из бэкапа (JSON)</button>
            <button class="save-btn" onclick="shareCurrentRoute()">📤 Поделиться текущим треком</button>
            <button class="save-btn" onclick="exportKML()">🌍 Экспорт трека в KML (Google Earth)</button>
        `;
    } else if (tab === 'routing') {
        html += `
            <p style="font-size:13px; color:var(--text-muted);">Доступны все 4 режима маршрутов по Казани: пешком, велосипед, общественный транспорт (автобусы, метро, трамваи с остановками) и авто.</p>
            <button class="save-btn" onclick="closeSettings(); openRouting();">🧭 Открыть маршрутизатор</button>
            <button class="save-btn" onclick="closeSettings(); toggleSetManualStartMode(true);">📌 Указать точку «Я» на карте (для ПК)</button>
        `;
    } else if (tab === 'poi') {
        const pois = loadJSON('bike_pois', []);
        html += `<p style="font-size:12px; color:var(--text-muted);">Сохраняй свои важные места (общежитие, учёба, остановки, парковки) и строй маршруты в один клик.</p>`;
        if (pois.length === 0) {
            html += `<p style="opacity:0.65; font-size:13px;">Пока нет сохранённых точек.</p>`;
        } else {
            html += `<div style="display:flex; flex-direction:column; gap:8px;">`;
            pois.forEach((poi, idx) => {
                html += `
                    <div style="background:var(--bg-surface); padding:10px; border-radius:12px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
                        <div style="min-width:0;">
                            <div style="font-weight:700; font-size:13px;">${escapeHtmlStr(poi.name || 'Без названия')}</div>
                            <div style="font-size:11px; color:var(--text-muted);">${poi.lat.toFixed(5)}, ${poi.lng.toFixed(5)}</div>
                        </div>
                        <div style="display:flex; gap:6px; flex-shrink:0;">
                            <button class="mosque-mini-btn" onclick="buildRouteToPOI(${idx})">🧭</button>
                            <button class="mosque-mini-btn red-text" onclick="deletePOI(${idx})">🗑️</button>
                        </div>
                    </div>
                `;
            });
            html += `</div>`;
        }
        html += `<button class="save-btn" onclick="addPOI()">➕ Добавить точку на карте</button>`;
    } else if (tab === 'system') {
        html += `
            <label>Экстренная кнопка (SOS)</label>
            <select id="s-sos">
                <option value="true" ${s.sos ? 'selected' : ''}>Вкл</option>
                <option value="false" ${!s.sos ? 'selected' : ''}>Выкл</option>
            </select>
            <label>Контакт для SOS (телефон)</label>
            <input type="text" id="s-soscontact" placeholder="+7..." value="${escapeHtmlStr(s.sosContact || '')}">
            <button class="save-btn" onclick="saveSettingsTab('system')">💾 Сохранить</button>
            <button class="save-btn red-text" style="background:rgba(239,68,68,0.16); border:1px solid #ef4444; margin-top:14px;" onclick="resetApp()">⚠️ Сброс всех данных</button>
        `;
    }

    return html;
}

function saveSettingsTab(tab) {
    const s = userSettings;
    if (tab === 'profile') {
        s.name = document.getElementById('s-name').value.trim() || 'Путешественник';
        s.weight = parseFloat(document.getElementById('s-weight').value) || 70;
        s.height = parseFloat(document.getElementById('s-height').value) || 175;
        s.age = parseInt(document.getElementById('s-age').value, 10) || 22;
        s.bike = document.getElementById('s-bike').value;
    } else if (tab === 'map') {
        s.layer = document.getElementById('s-layer').value;
        s.color = document.getElementById('s-color').value;
        s.linewidth = parseInt(document.getElementById('s-width').value, 10) || 4;
        s.compass = document.getElementById('s-compass').value === 'true';
    } else if (tab === 'interface') {
        s.theme = document.getElementById('s-theme').value;
        s.lang = document.getElementById('s-lang').value;
        s.fontSize = document.getElementById('s-fontsize').value;
    } else if (tab === 'sound') {
        s.voice = document.getElementById('s-voice').value === 'true';
        s.voiceFreq = document.getElementById('s-voicefreq').value;
        s.startSound = document.getElementById('s-startsound').value === 'true';
        s.vibration = document.getElementById('s-vibration').value === 'true';
    } else if (tab === 'weather') {
        s.autoweather = document.getElementById('s-autoweather').value === 'true';
        s.streetView = document.getElementById('s-streetview').value === 'true';
    } else if (tab === 'training') {
        s.dailyGoal = parseFloat(document.getElementById('s-dailygoal').value) || 0;
    } else if (tab === 'system') {
        s.sos = document.getElementById('s-sos').value === 'true';
        s.sosContact = document.getElementById('s-soscontact').value.trim();
    }

    localStorage.setItem('bike_settings', JSON.stringify(s));
    applySettings();
    showToast('✅ Настройки сохранены');
    closeSettingsTab();
}

// ==================== ПРИМЕНЕНИЕ НАСТРОЕК И СЛОЁВ КАРТЫ ====================
function toggleMapLayer(layer) {
    if (!map) return;
    if (layer === 'satellite') {
        map.setType('yandex#satellite');
    } else if (layer === 'hybrid') {
        map.setType('yandex#hybrid');
    } else {
        map.setType('yandex#map');
    }
    updateDarkMapTilesClass();
}

function updateDarkMapTilesClass() {
    // Тёмный фильтр применяется ТОЛЬКО к схеме — спутник, метки и полигоны всегда натуральных цветов
    const shouldInvertTiles = userSettings.theme === 'dark' && userSettings.layer === 'scheme';
    document.body.classList.toggle('dark-map-tiles', shouldInvertTiles);
}

function applySettings() {
    const s = userSettings;
    currentLang = s.lang || 'ru';
    document.body.classList.toggle('light-theme', s.theme === 'light');

    const topPanel = document.getElementById('top-panel');
    if (topPanel) {
        topPanel.classList.remove('font-small', 'font-medium', 'font-large');
        topPanel.classList.add('font-' + (s.fontSize || 'medium'));
    }

    const sosBtn = document.getElementById('sos-btn');
    if (sosBtn) sosBtn.style.display = s.sos ? 'flex' : 'none';

    const compassEl = document.getElementById('compass-container');
    if (compassEl) compassEl.style.display = s.compass ? 'flex' : 'none';

    const streetEl = document.getElementById('street-name');
    if (streetEl) streetEl.style.display = s.streetView ? 'inline-flex' : 'none';

    applyLanguage();
    toggleMapLayer(s.layer || 'scheme');

    if (typeof refreshMosquesOnLocationOrLang === 'function') {
        refreshMosquesOnLocationOrLang();
    }
}

// ==================== ОДОМЕТР И ПРОГРЕСС ====================
function recalculateOdometer() {
    odoTotal = routeHistory.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
    const odoEl = document.getElementById('odo-display');
    if (odoEl) odoEl.textContent = odoTotal.toFixed(0);
}

function updateProgressBar() {
    const today = new Date().toLocaleDateString();
    const todayRoutes = routeHistory.filter((r) => {
        if (!r.id) return false;
        return new Date(r.id).toLocaleDateString() === today;
    });
    const todayDistance = todayRoutes.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
    const el = document.getElementById('today-distance');
    if (el) el.textContent = todayDistance.toFixed(1);

    const goal = Number(userSettings.dailyGoal) || 0;
    const progress = goal > 0 ? Math.min((todayDistance / goal) * 100, 100) : 0;
    const bar = document.getElementById('progress-bar');
    if (bar) bar.style.width = `${progress}%`;
}

// ==================== ЗАПИСЬ GPS-ТРЕКА ====================
function startRecording() {
    if (isRecording) return;
    if (!navigator.geolocation) {
        showToast('GPS недоступен на этом устройстве');
        return;
    }

    if (isManualMode) enableManualDraw();

    isRecording = true;
    isPaused = false;
    points = [];
    totalDistance = 0;
    elapsedSeconds = 0;
    maxSpeed = 0;
    lastMotivationKm = 0;

    document.getElementById('speed-display').textContent = '0.0';
    document.getElementById('distance-display').textContent = '0.00';
    document.getElementById('time-display').textContent = '00:00';

    document.getElementById('btn-start').style.display = 'none';
    document.getElementById('btn-pause').style.display = 'flex';
    document.getElementById('btn-pause').textContent = '⏸';
    document.getElementById('btn-stop').style.display = 'flex';
    document.getElementById('btn-save').style.display = 'none';

    if (userSettings.startSound) playBeep();
    if (userSettings.vibration && navigator.vibrate) navigator.vibrate(100);
    if (userSettings.autoweather) updateWeather();

    startTime = Date.now();
    timerInterval = setInterval(updateTimer, 1000);

    watchId = navigator.geolocation.watchPosition(
        (pos) => {
            if (isPaused) return;
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            const alt = pos.coords.altitude || 0;
            currentSpeed = pos.coords.speed ? Math.max(0, pos.coords.speed * 3.6) : 0;
            if (currentSpeed > maxSpeed) maxSpeed = currentSpeed;

            document.getElementById('speed-display').textContent = currentSpeed.toFixed(1);
            setUserLocation(lat, lng, false);

            if (points.length > 0) {
                const last = points[points.length - 1];
                const d = haversine(last.lat, last.lng, lat, lng);
                // Фильтр мелкого GPS-дрейфа (< 4 метров)
                if (d >= 0.004) {
                    totalDistance += d;
                    document.getElementById('distance-display').textContent = totalDistance.toFixed(2);
                    points.push({ lat, lng, alt });
                }
            } else {
                points.push({ lat, lng, alt });
            }

            if (elevationLayerEnabled) {
                drawRouteWithElevation(points);
            } else {
                drawRoute();
            }

            checkMotivation();
        },
        (err) => console.warn('GPS watch error:', err),
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 8000 }
    );

    speakText(t('start'));
}

function togglePause(force = null) {
    if (!isRecording) return;
    isPaused = force !== null ? force : !isPaused;
    document.getElementById('btn-pause').textContent = isPaused ? '▶' : '⏸';
    speakText(isPaused ? t('pause') : 'Продолжаем');
}

function stopRecording() {
    if (!isRecording) return;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    clearInterval(timerInterval);
    isRecording = false;
    isPaused = false;

    document.getElementById('btn-start').style.display = 'flex';
    document.getElementById('btn-pause').style.display = 'none';
    document.getElementById('btn-stop').style.display = 'none';
    document.getElementById('btn-save').style.display = points.length >= 2 ? 'flex' : 'none';

    speakText('Поездка завершена');
    showSummary();
}

function drawRoute() {
    if (!map) return;
    if (routeLine) {
        map.geoObjects.remove(routeLine);
        routeLine = null;
    }
    if (points.length < 2) return;

    const coords = points.map((p) => [p.lat, p.lng]);
    routeLine = new ymaps.Polyline(coords, {}, {
        strokeColor: userSettings.color || '#00e6b8',
        strokeWidth: userSettings.linewidth || 4,
        strokeOpacity: 0.9
    });
    map.geoObjects.add(routeLine);
}

// ==================== РУЧНОЕ РИСОВАНИЕ ТРЕКА ====================
function enableManualDraw() {
    if (isRecording) {
        showToast('Сначала останови запись GPS');
        return;
    }
    isManualMode = !isManualMode;

    const btnManual = document.getElementById('btn-manual');
    const btnUndo = document.getElementById('btn-undo');
    const btnClear = document.getElementById('btn-clear');
    const btnSave = document.getElementById('btn-save');

    if (isManualMode) {
        points = [];
        totalDistance = 0;
        if (btnManual) btnManual.style.background = '#f59e0b';
        if (btnUndo) btnUndo.style.display = 'flex';
        if (btnClear) btnClear.style.display = 'flex';
        if (btnSave) btnSave.style.display = 'none';
        showToast('Режим рисования: кликай по карте, затем нажми ✏️ ещё раз');
    } else {
        if (btnManual) btnManual.style.background = '';
        if (btnUndo) btnUndo.style.display = 'none';
        if (btnClear) btnClear.style.display = 'none';
        if (points.length >= 2) {
            recalcManualDistance();
            if (btnSave) btnSave.style.display = 'flex';
            showToast(`Нарисован трек: ${totalDistance.toFixed(2)} км`);
        }
    }
}

function handleManualDrawClick(coords) {
    points.push({ lat: coords[0], lng: coords[1], alt: 0 });
    recalcManualDistance();
    drawRoute();
}

function recalcManualDistance() {
    totalDistance = 0;
    for (let i = 1; i < points.length; i++) {
        totalDistance += haversine(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
    }
    const distEl = document.getElementById('distance-display');
    if (distEl) distEl.textContent = totalDistance.toFixed(2);
}

function undoLastPoint() {
    if (points.length > 0) {
        points.pop();
        recalcManualDistance();
        drawRoute();
        showToast('Точка удалена');
    }
}

function clearManualRoute() {
    points = [];
    totalDistance = 0;
    recalcManualDistance();
    drawRoute();
    const btnSave = document.getElementById('btn-save');
    if (btnSave) btnSave.style.display = 'none';
    showToast('Трек очищен');
}

function saveRoute() {
    if (points.length < 2) {
        showToast('Нет точек для сохранения');
        return;
    }

    const cal = calcCalories(totalDistance, elapsedSeconds);
    const route = {
        id: Date.now(),
        date: new Date().toLocaleString(),
        points: [...points],
        distance: totalDistance,
        time: elapsedSeconds,
        avgSpeed: elapsedSeconds > 0 ? totalDistance / (elapsedSeconds / 3600) : 0,
        maxSpeed,
        calories: cal,
        color: userSettings.color,
        weather: `${document.getElementById('weather-temp').textContent} ${document.getElementById('weather-icon').textContent}`,
        layer: userSettings.layer
    };

    routeHistory.push(route);
    localStorage.setItem('bike_routes', JSON.stringify(routeHistory));
    document.getElementById('btn-save').style.display = 'none';

    recalculateOdometer();
    updateHistoryUI();
    updateProgressBar();
    showToast('✅ Маршрут сохранён!');
    speakText('Маршрут сохранён');
}

// ==================== ИТОГИ ПОЕЗДКИ И ИСПРАВЛЕННЫЙ ГРАФИК ВЫСОТ ====================
function showSummary() {
    const modal = document.getElementById('finish-modal');
    const div = document.getElementById('summary-data');
    if (!modal || !div) return;

    const avg = elapsedSeconds > 0 ? totalDistance / (elapsedSeconds / 3600) : 0;
    const cal = calcCalories(totalDistance, elapsedSeconds);

    div.innerHTML = `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:12px; text-align:left; font-size:13px;">
            <div style="padding:8px; border-radius:10px; background:var(--bg-surface);"><b>${t('distance')}:</b> ${totalDistance.toFixed(2)} ${t('km')}</div>
            <div style="padding:8px; border-radius:10px; background:var(--bg-surface);"><b>${t('time')}:</b> ${formatTime(elapsedSeconds)}</div>
            <div style="padding:8px; border-radius:10px; background:var(--bg-surface);"><b>Ср. скорость:</b> ${avg.toFixed(1)} ${t('kmh')}</div>
            <div style="padding:8px; border-radius:10px; background:var(--bg-surface);"><b>Макс. скорость:</b> ${maxSpeed.toFixed(1)} ${t('kmh')}</div>
            <div style="padding:8px; border-radius:10px; background:var(--bg-surface);"><b>Калории:</b> ${cal} ${t('cal')}</div>
            <div style="padding:8px; border-radius:10px; background:var(--bg-surface);"><b>Погода:</b> ${document.getElementById('weather-temp').textContent}</div>
        </div>
    `;

    modal.classList.remove('hidden');
    setTimeout(() => drawHeightChart(points), 100);
}

function drawHeightChart(routeOrPoints) {
    const canvas = document.getElementById('height-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const pts = Array.isArray(routeOrPoints)
        ? routeOrPoints
        : (routeOrPoints && Array.isArray(routeOrPoints.points) ? routeOrPoints.points : []);

    canvas.width = canvas.parentElement.clientWidth || 320;
    canvas.height = 130;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (pts.length < 2) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '13px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Нет данных о высоте', canvas.width / 2, canvas.height / 2);
        return;
    }

    const heights = pts.map((p) => Number(p.alt) || 0);
    if (heights.every((h) => h === 0)) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '13px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Нет данных о высоте (требуется GPS)', canvas.width / 2, canvas.height / 2);
        return;
    }

    const minH = Math.min(...heights);
    const maxH = Math.max(...heights);
    const range = maxH - minH || 1;
    const pad = 12;
    const graphW = canvas.width - pad * 2;
    const graphH = canvas.height - pad * 2 - 22;

    for (let i = 0; i < heights.length - 1; i++) {
        const x1 = pad + (i / (heights.length - 1)) * graphW;
        const y1 = pad + graphH - ((heights[i] - minH) / range) * graphH;
        const x2 = pad + ((i + 1) / (heights.length - 1)) * graphW;
        const y2 = pad + graphH - ((heights[i + 1] - minH) / range) * graphH;
        const diff = heights[i + 1] - heights[i];

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x2, pad + graphH);
        ctx.lineTo(x1, pad + graphH);
        ctx.closePath();
        ctx.fillStyle = diff > 2 ? 'rgba(255,80,80,0.65)' : diff < -2 ? 'rgba(80,255,80,0.65)' : 'rgba(100,150,255,0.65)';
        ctx.fill();
    }

    ctx.beginPath();
    for (let i = 0; i < heights.length; i++) {
        const x = pad + (i / (heights.length - 1)) * graphW;
        const y = pad + graphH - ((heights[i] - minH) / range) * graphH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    let ascent = 0;
    let descent = 0;
    for (let i = 1; i < heights.length; i++) {
        const d = heights[i] - heights[i - 1];
        if (d > 0) ascent += d;
        else descent += Math.abs(d);
    }

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`↑ ${Math.round(ascent)}м   ↓ ${Math.round(descent)}м`, pad, canvas.height - 6);
}

// ==================== КАРТА ВЫСОТ НА КАРТЕ ====================
function toggleElevationLayer() {
    elevationLayerEnabled = !elevationLayerEnabled;

    const btn = document.getElementById('elevation-toggle');
    const legend = document.getElementById('elevation-legend');
    if (btn) btn.classList.toggle('active', elevationLayerEnabled);
    if (legend) legend.style.display = elevationLayerEnabled ? 'flex' : 'none';

    if (elevationCollection) elevationCollection.removeAll();

    if (elevationLayerEnabled) {
        if (points.length >= 2) {
            drawRouteWithElevation(points);
        } else {
            showToast('Карта высот включена (отобразится при записи GPS-трека)');
        }
    } else if (points.length >= 2) {
        drawRoute();
    }
}

function drawRouteWithElevation(routePoints) {
    if (!map || !elevationCollection) return;
    if (routeLine) {
        map.geoObjects.remove(routeLine);
        routeLine = null;
    }
    elevationCollection.removeAll();
    if (!routePoints || routePoints.length < 2) return;

    const hasAlt = routePoints.some((p) => p.alt && p.alt !== 0);
    if (!hasAlt) {
        drawRoute();
        showToast('Нет данных о высоте — показан обычный трек');
        return;
    }

    for (let i = 0; i < routePoints.length - 1; i++) {
        const p1 = routePoints[i];
        const p2 = routePoints[i + 1];
        const diff = (p2.alt || 0) - (p1.alt || 0);
        const color = diff > 2 ? '#ff5050' : diff < -2 ? '#50ff50' : '#6496ff';
        const seg = new ymaps.Polyline([[p1.lat, p1.lng], [p2.lat, p2.lng]], {}, {
            strokeColor: color,
            strokeWidth: userSettings.linewidth || 4,
            strokeOpacity: 0.9
        });
        elevationCollection.add(seg);
    }
}

// ==================== ПОГОДА И ПРОГНОЗ (С ФОЛЛБЭКОМ НА КАЗАНЬ) ====================
async function updateWeather() {
    const [lat, lng] = getUserPositionCoords();
    const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&units=metric&appid=${OWM_API_KEY}`;
    try {
        const resp = await fetch(url);
        const data = await resp.json();
        if (!data.main) throw new Error('No weather data');
        document.getElementById('weather-temp').textContent = `${Math.round(data.main.temp)}°C`;
        const code = data.weather && data.weather[0] ? data.weather[0].icon : '';
        document.getElementById('weather-icon').textContent = code.includes('n') ? '🌙' : code.includes('01') ? '☀️' : '⛅';
    } catch (e) {
        document.getElementById('weather-temp').textContent = '--°C';
    }
}

async function getForecast() {
    const [lat, lng] = getUserPositionCoords();
    const langCode = currentLang === 'tt' ? 'ru' : currentLang;
    const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lng}&units=metric&appid=${OWM_API_KEY}&lang=${langCode}`;
    showToast('Загружаем прогноз...');
    try {
        const resp = await fetch(url);
        const data = await resp.json();
        if (!data.list) throw new Error('Пустой ответ сервера');
        displayForecast(data);
    } catch (e) {
        showToast('Ошибка загрузки прогноза: ' + e.message);
    }
}

function displayForecast(data) {
    const box = document.getElementById('forecast-result-box');
    if (!box) return;

    const daily = {};
    data.list.forEach((item) => {
        const d = new Date(item.dt * 1000);
        const key = d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
        if (!daily[key]) daily[key] = [];
        daily[key].push(item);
    });

    const sunrise = data.city?.sunrise ? new Date(data.city.sunrise * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    const sunset = data.city?.sunset ? new Date(data.city.sunset * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

    let html = `<p style="font-size:13px; margin:8px 0;"><b>${escapeHtmlStr(data.city?.name || 'Казань')}</b> ${sunrise ? `· 🌅 ${sunrise} / 🌇 ${sunset}` : ''}</p>`;

    Object.keys(daily).slice(0, 5).forEach((day) => {
        html += `<div style="background:var(--bg-surface); padding:10px; border-radius:12px; margin-bottom:8px;">
            <div style="font-weight:700; margin-bottom:6px;">${day}</div>`;
        daily[day].slice(0, 6).forEach((item) => {
            const time = new Date(item.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const iconUrl = `https://openweathermap.org/img/wn/${item.weather[0].icon}.png`;
            html += `
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; padding:3px 0; border-bottom:1px solid rgba(255,255,255,0.06);">
                    <span>${time}</span>
                    <span><img src="${iconUrl}" width="22" height="22" style="vertical-align:middle;"> ${escapeHtmlStr(item.weather[0].description)}</span>
                    <b>${Math.round(item.main.temp)}°C</b>
                </div>
            `;
        });
        html += `</div>`;
    });

    box.innerHTML = html;
}

// ==================== ГЕОКОДИНГ УЛИЦЫ ====================
function geocodeStreet(lat, lng) {
    if (typeof ymaps === 'undefined') return;
    const now = Date.now();
    if (now - lastGeocodeTime < 3500) return;
    lastGeocodeTime = now;

    ymaps.geocode([lat, lng]).then((res) => {
        const first = res.geoObjects.get(0);
        const el = document.getElementById('street-name');
        if (!el) return;
        if (first) {
            const thoroughfare = first.getThoroughfare();
            const premise = first.getPremiseNumber();
            const label = thoroughfare ? `${thoroughfare}${premise ? ', ' + premise : ''}` : first.getAddressLine();
            el.textContent = `📍 ${label || 'Казань'}`;
        }
    }).catch(() => {});
}

// ==================== МОТИВАЦИЯ, ГОЛОС, МАТЕМАТИКА ====================
function checkMotivation() {
    if (!userSettings.voice || userSettings.voiceFreq === 'end') return;
    const freq = parseInt(userSettings.voiceFreq, 10) || 5;
    if (totalDistance - lastMotivationKm >= freq) {
        lastMotivationKm = totalDistance;
        speakText(`Проехано ${Math.floor(totalDistance)} километров`);
    }
}

function speakText(text) {
    if (!userSettings.voice || !('speechSynthesis' in window)) return;
    try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = currentLang === 'en' ? 'en-US' : currentLang === 'ar' ? 'ar-SA' : 'ru-RU';
        u.rate = 0.95;
        window.speechSynthesis.speak(u);
    } catch (e) {}
}

function playBeep() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = 800;
        gain.gain.value = 0.2;
        osc.start();
        setTimeout(() => { osc.stop(); ctx.close(); }, 140);
    } catch (e) {}
}

function calcCalories(km, seconds) {
    const weight = Number(userSettings.weight) || 70;
    const hours = seconds / 3600;
    if (hours <= 0) return Math.round(km * 32);
    const speed = km / hours;
    const met = speed > 20 ? 8.0 : speed > 15 ? 6.0 : speed > 10 ? 4.5 : 3.5;
    return Math.round(met * weight * hours);
}

function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

function formatTime(s) {
    const totalSec = Math.max(0, Math.floor(Number(s) || 0));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const sec = totalSec % 60;
    if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function updateTimer() {
    if (isPaused) return;
    elapsedSeconds++;
    const el = document.getElementById('time-display');
    if (el) el.textContent = formatTime(elapsedSeconds);
}

// ==================== СТАТИСТИКА, ИСТОРИЯ И МУЛЬТИУДАЛЕНИЕ ====================
function openStatsFromSidebar() {
    closeAllSidebars();
    const sidebar = document.getElementById('stats-sidebar');
    if (sidebar) sidebar.classList.remove('hidden');

    const stats = document.getElementById('stats-summary');
    const totalKm = routeHistory.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
    const totalCal = routeHistory.reduce((sum, r) => sum + (Number(r.calories) || 0), 0);
    const avgSpeedAll = routeHistory.length
        ? routeHistory.reduce((s, r) => s + (Number(r.avgSpeed) || 0), 0) / routeHistory.length
        : 0;

    if (stats) {
        stats.innerHTML = `
            <div class="stat"><span>${totalKm.toFixed(1)}</span>Всего ${t('km')}</div>
            <div class="stat"><span>${routeHistory.length}</span>Маршрутов</div>
            <div class="stat"><span>${Math.round(totalCal)}</span>${t('cal')}</div>
            <div class="stat"><span>${avgSpeedAll.toFixed(1)}</span>Ср. ${t('kmh')}</div>
        `;
    }

    if (typeof renderMosquesStatsBox === 'function') renderMosquesStatsBox();
    updateHistoryUI();
}

function closeStats() {
    isMultiDeleteMode = false;
    const sidebar = document.getElementById('stats-sidebar');
    if (sidebar) sidebar.classList.add('hidden');
}

function updateHistoryUI() {
    const list = document.getElementById('history-list');
    if (!list) return;

    const oldBtn = document.getElementById('delete-selected-btn');
    if (oldBtn) oldBtn.remove();

    if (routeHistory.length === 0) {
        list.innerHTML = `<p style="color:var(--text-muted); text-align:center; padding:24px 0;">Сохранённых маршрутов пока нет</p>`;
        return;
    }

    list.innerHTML = '';
    [...routeHistory].reverse().forEach((r) => {
        const div = document.createElement('div');
        div.className = 'history-item';
        div.dataset.routeId = String(r.id);
        div.style.borderLeftColor = r.color || '#00e6b8';

        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <span style="font-size:12px; color:var(--text-muted);">${escapeHtmlStr(r.date)}</span>
                <b>${(Number(r.distance) || 0).toFixed(1)} ${t('km')}</b>
            </div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">
                ⏱️ ${formatTime(r.time)} · ⚡ ${(Number(r.avgSpeed) || 0).toFixed(1)} ${t('kmh')} · 🔥 ${Math.round(r.calories || 0)} ${t('cal')}
            </div>
            ${r.weather ? `<div style="font-size:12px; margin-top:4px;">${escapeHtmlStr(r.weather)}</div>` : ''}
            <div style="margin-top:8px; display:flex; gap:6px;">
                <button class="mosque-mini-btn" onclick="viewRoute(${r.id})">👁️ На карте</button>
                <button class="mosque-mini-btn" onclick="exportGPX(${r.id})">📥 GPX</button>
                <button class="mosque-mini-btn red-text" onclick="deleteRoute(${r.id})">🗑️</button>
            </div>
        `;
        list.appendChild(div);
    });
}

function viewRoute(id) {
    const r = routeHistory.find((x) => x.id === id);
    if (!r) return;
    closeStats();
    points = Array.isArray(r.points) ? [...r.points] : [];
    totalDistance = Number(r.distance) || 0;
    elapsedSeconds = Number(r.time) || 0;
    document.getElementById('distance-display').textContent = totalDistance.toFixed(2);
    document.getElementById('time-display').textContent = formatTime(elapsedSeconds);

    if (elevationLayerEnabled) drawRouteWithElevation(points);
    else drawRoute();

    if (map && points.length >= 2) {
        const coords = points.map((p) => [p.lat, p.lng]);
        const lats = coords.map((c) => c[0]);
        const lngs = coords.map((c) => c[1]);
        map.setBounds(
            [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]],
            { checkZoomRange: true, zoomMargin: 60, duration: 400 }
        );
    }
    showToast('Маршрут загружен на карту');
}

function deleteRoute(id) {
    if (!confirm('Удалить этот маршрут?')) return;
    routeHistory = routeHistory.filter((r) => r.id !== id);
    localStorage.setItem('bike_routes', JSON.stringify(routeHistory));
    recalculateOdometer();
    updateHistoryUI();
    updateProgressBar();
    showToast('Маршрут удалён');
}

function deleteSingleRoute() {
    openStatsFromSidebar();
    showToast('Нажми 🗑️ на нужном маршруте');
}

function clearAllRoutes() {
    if (!confirm('Очистить всю историю маршрутов?')) return;
    routeHistory = [];
    localStorage.setItem('bike_routes', JSON.stringify(routeHistory));
    recalculateOdometer();
    updateHistoryUI();
    updateProgressBar();
    showToast('История очищена');
}

function toggleMultiDeleteMode() {
    isMultiDeleteMode = !isMultiDeleteMode;
    const list = document.getElementById('history-list');
    if (!list) return;

    if (isMultiDeleteMode) {
        showToast('Отметь галочками маршруты для удаления');
        list.querySelectorAll('.history-item').forEach((el) => {
            if (el.querySelector('.multi-delete-checkbox')) return;
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.className = 'multi-delete-checkbox';
            cb.style.cssText = 'margin-bottom:8px; width:18px; height:18px; accent-color:#ef4444;';
            el.prepend(cb);
        });

        const btn = document.createElement('button');
        btn.id = 'delete-selected-btn';
        btn.textContent = '🗑️ Удалить выбранные';
        btn.className = 'save-btn red-text';
        btn.style.cssText = 'margin:0 16px 16px; background:rgba(239,68,68,0.16); border:1px solid #ef4444;';
        btn.onclick = deleteSelectedRoutes;
        list.parentElement.appendChild(btn);
    } else {
        updateHistoryUI();
    }
}

function deleteSelectedRoutes() {
    const selectedIds = [];
    document.querySelectorAll('.multi-delete-checkbox:checked').forEach((cb) => {
        const item = cb.closest('.history-item');
        if (item && item.dataset.routeId) selectedIds.push(Number(item.dataset.routeId));
    });
    if (selectedIds.length === 0) {
        showToast('Не выбрано ни одного маршрута');
        return;
    }
    if (!confirm(`Удалить ${selectedIds.length} маршрут(ов)?`)) return;

    routeHistory = routeHistory.filter((r) => !selectedIds.includes(r.id));
    localStorage.setItem('bike_routes', JSON.stringify(routeHistory));
    isMultiDeleteMode = false;
    recalculateOdometer();
    updateHistoryUI();
    updateProgressBar();
    showToast(`✅ Удалено маршрутов: ${selectedIds.length}`);
}

// ==================== GPX / KML / БЭКАП (С ИСПРАВЛЕННЫМ ИМПОРТОМ GPX) ====================
function exportGPX(id) {
    const r = routeHistory.find((x) => x.id === id);
    if (!r || !r.points) return;
    let gpx = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="KazanNavigator"><trk><name>${escapeHtmlStr(r.date)}</name><trkseg>\n`;
    r.points.forEach((p) => {
        gpx += `<trkpt lat="${p.lat}" lon="${p.lng}"><ele>${p.alt || 0}</ele></trkpt>\n`;
    });
    gpx += `</trkseg></trk></gpx>`;
    downloadBlob(gpx, `route_${r.id}.gpx`, 'application/gpx+xml');
}

function exportAllGPX() {
    if (routeHistory.length === 0) return showToast('Нет маршрутов для экспорта');
    let gpx = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="KazanNavigator">\n`;
    routeHistory.forEach((r) => {
        gpx += `<trk><name>${escapeHtmlStr(r.date)}</name><trkseg>\n`;
        (r.points || []).forEach((p) => {
            gpx += `<trkpt lat="${p.lat}" lon="${p.lng}"><ele>${p.alt || 0}</ele></trkpt>\n`;
        });
        gpx += `</trkseg></trk>\n`;
    });
    gpx += `</gpx>`;
    downloadBlob(gpx, `kazan_routes_${Date.now()}.gpx`, 'application/gpx+xml');
    showToast(`Скачано маршрутов: ${routeHistory.length}`);
}

function importGPX() {
    const input = document.getElementById('gpx-import-input');
    if (input) input.click();
}

function handleGPXImport(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const parser = new DOMParser();
            const xml = parser.parseFromString(e.target.result, 'application/xml');
            const trkpts = Array.from(xml.querySelectorAll('trkpt'));
            if (trkpts.length < 2) {
                showToast('В GPX-файле не найдено точек маршрута');
                return;
            }

            const importedPts = trkpts.map((pt) => {
                const eleNode = pt.querySelector('ele');
                return {
                    lat: parseFloat(pt.getAttribute('lat')),
                    lng: parseFloat(pt.getAttribute('lon')),
                    alt: eleNode ? parseFloat(eleNode.textContent) || 0 : 0
                };
            }).filter((p) => !Number.isNaN(p.lat) && !Number.isNaN(p.lng));

            let dist = 0;
            for (let i = 1; i < importedPts.length; i++) {
                dist += haversine(importedPts[i - 1].lat, importedPts[i - 1].lng, importedPts[i].lat, importedPts[i].lng);
            }

            const newRoute = {
                id: Date.now(),
                date: `Импорт GPX · ${new Date().toLocaleDateString()}`,
                points: importedPts,
                distance: dist,
                time: 0,
                avgSpeed: 0,
                maxSpeed: 0,
                calories: calcCalories(dist, 0),
                color: userSettings.color,
                weather: file.name,
                layer: userSettings.layer
            };

            routeHistory.push(newRoute);
            localStorage.setItem('bike_routes', JSON.stringify(routeHistory));
            recalculateOdometer();
            updateHistoryUI();
            viewRoute(newRoute.id);
            showToast(`✅ Импортирован GPX (${dist.toFixed(1)} км)`);
        } catch (err) {
            showToast('Ошибка чтения GPX-файла');
        }
        event.target.value = '';
    };
    reader.readAsText(file);
}

function exportKML() {
    if (points.length < 2) return showToast('Сначала запиши, нарисуй или открой маршрут');
    let kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><LineString><coordinates>\n`;
    points.forEach((p) => { kml += `${p.lng},${p.lat},${p.alt || 0}\n`; });
    kml += `</coordinates></LineString></Placemark></Document></kml>`;
    downloadBlob(kml, `kazan_route_${Date.now()}.kml`, 'application/vnd.google-earth.kml+xml');
    showToast('KML-файл скачан');
}

function exportBackup() {
    const mosqueBackup = typeof getMosqueBackupData === 'function' ? getMosqueBackupData() : {};
    const data = {
        app: 'KazanNavigator',
        version: 3,
        exportedAt: new Date().toISOString(),
        routes: routeHistory,
        settings: userSettings,
        pois: loadJSON('bike_pois', []),
        mosqueState: mosqueBackup.mosqueState || null,
        customMosques: mosqueBackup.customMosques || []
    };
    downloadBlob(JSON.stringify(data, null, 2), `kazan_navigator_backup_${Date.now()}.json`, 'application/json');
    showToast('💾 Полный бэкап скачан!');
}

function importBackup(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            if (Array.isArray(data.routes)) {
                routeHistory = data.routes;
                localStorage.setItem('bike_routes', JSON.stringify(routeHistory));
            }
            if (data.settings && typeof data.settings === 'object') {
                userSettings = { ...DEFAULT_SETTINGS, ...data.settings };
                localStorage.setItem('bike_settings', JSON.stringify(userSettings));
            }
            if (Array.isArray(data.pois)) {
                localStorage.setItem('bike_pois', JSON.stringify(data.pois));
            }
            if (typeof restoreMosqueBackupData === 'function') {
                restoreMosqueBackupData(data);
            }
            showToast('✅ Бэкап успешно восстановлен!');
            setTimeout(() => location.reload(), 600);
        } catch (err) {
            showToast('Ошибка чтения файла бэкапа');
        }
        event.target.value = '';
    };
    reader.readAsText(file);
}

function downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ==================== МОИ ТОЧКИ (POI) — НА ОТДЕЛЬНОЙ КОЛЛЕКЦИИ ====================
function loadPOIs() {
    if (!poiCollection) return;
    poiCollection.removeAll();

    const pois = loadJSON('bike_pois', []);
    pois.forEach((poi, idx) => {
        const pm = new ymaps.Placemark(
            [poi.lat, poi.lng],
            {
                iconContent: poi.name || '📍',
                balloonContentHeader: `📍 ${escapeHtmlStr(poi.name || 'Моя точка')}`,
                balloonContentBody: `
                    <button onclick="buildRouteToPOI(${idx})"
                        style="padding:7px 12px; border:none; border-radius:10px; background:#00e6b8; color:#0f172a; font-weight:700; cursor:pointer;">
                        🧭 Маршрут сюда
                    </button>
                `
            },
            { preset: 'islands#redStretchyIcon' }
        );
        poiCollection.add(pm);
    });
}

function addPOI() {
    closeSettings();
    isAddingPOI = true;
    showToast('Кликни по карте, чтобы добавить свою точку (POI)');
}

function handleAddPOIMapClick(coords) {
    isAddingPOI = false;
    const name = prompt('Введи название точки:', 'Моё место');
    if (name === null) return;

    const pois = loadJSON('bike_pois', []);
    pois.push({ lat: coords[0], lng: coords[1], name: name.trim() || 'Без названия' });
    localStorage.setItem('bike_pois', JSON.stringify(pois));
    loadPOIs();
    showToast('📍 Точка POI добавлена!');
}

function deletePOI(index) {
    if (!confirm('Удалить эту точку?')) return;
    const pois = loadJSON('bike_pois', []);
    pois.splice(index, 1);
    localStorage.setItem('bike_pois', JSON.stringify(pois));
    loadPOIs();
    openSettingsTab('poi');
    showToast('Точка удалена');
}

function buildRouteToPOI(index) {
    const pois = loadJSON('bike_pois', []);
    const poi = pois[index];
    if (!poi) return showToast('Точка не найдена');
    closeSettings();
    if (typeof routeFromMeTo === 'function') {
        routeFromMeTo(poi.lat, poi.lng, poi.name || 'Моя точка');
    }
}

// ==================== ДОСТИЖЕНИЯ (МЕЧЕТИ + ВЕЛО-ТРЕКЕР) ====================
function calculateAchievements(history) {
    const totalKm = history.reduce((sum, r) => sum + (Number(r.distance) || 0), 0);
    const totalRides = history.length;
    const maxSpd = history.length ? Math.max(...history.map((r) => Number(r.maxSpeed) || 0)) : 0;
    const totalCal = history.reduce((sum, r) => sum + (Number(r.calories) || 0), 0);
    const rideDays = new Set(history.map((r) => new Date(r.id || Date.now()).toLocaleDateString())).size;

    const mStats = typeof getMosqueStatsSummary === 'function'
        ? getMosqueStatsSummary()
        : { visitedCount: 0, total: 1, percent: 0, visitedCityDistricts: 0, completedDistricts: 0 };

    return [
        // Достижения по мечетям Казани
        { group: 'mosques', id: 'm_first', icon: '🕌', title: 'Первая мечеть', unlocked: mStats.visitedCount >= 1, sub: `${Math.min(mStats.visitedCount, 1)}/1` },
        { group: 'mosques', id: 'm_5', icon: '🌙', title: '5 мечетей', unlocked: mStats.visitedCount >= 5, sub: `${Math.min(mStats.visitedCount, 5)}/5` },
        { group: 'mosques', id: 'm_15', icon: '✨', title: '15 мечетей', unlocked: mStats.visitedCount >= 15, sub: `${Math.min(mStats.visitedCount, 15)}/15` },
        { group: 'mosques', id: 'm_half', icon: '🗺️', title: 'Полпути (50%)', unlocked: mStats.percent >= 50, sub: `${mStats.percent}%` },
        { group: 'mosques', id: 'm_district', icon: '🏅', title: 'Закрыл район', unlocked: mStats.completedDistricts >= 1, sub: mStats.completedDistricts >= 1 ? '✅ Есть' : '0/1' },
        { group: 'mosques', id: 'm_7districts', icon: '🧭', title: 'Все 7 районов', unlocked: mStats.visitedCityDistricts >= 7, sub: `${mStats.visitedCityDistricts}/7` },
        { group: 'mosques', id: 'm_all', icon: '👑', title: 'Вся Казань', unlocked: mStats.total > 0 && mStats.visitedCount >= mStats.total, sub: `${mStats.visitedCount}/${mStats.total}` },

        // Вело-достижения
        { group: 'bike', id: 'first_ride', icon: '🚴', title: 'Первая поездка', unlocked: totalRides >= 1 },
        { group: 'bike', id: 'first_10km', icon: '🥉', title: 'Первые 10 км', unlocked: totalKm >= 10 },
        { group: 'bike', id: 'first_50km', icon: '🥈', title: 'Первые 50 км', unlocked: totalKm >= 50 },
        { group: 'bike', id: 'first_100km', icon: '🥇', title: 'Первые 100 км', unlocked: totalKm >= 100 },
        { group: 'bike', id: 'speed_demon', icon: '⚡', title: 'Скорость 30+ км/ч', unlocked: maxSpd >= 30 },
        { group: 'bike', id: 'streak_3', icon: '🔥', title: '3 дня катания', unlocked: rideDays >= 3 },
        { group: 'bike', id: 'cal_burner', icon: '💥', title: 'Сжёг 1000 ккал', unlocked: totalCal >= 1000 }
    ];
}

// ==================== УТИЛИТЫ, SOS, ПОДЕЛИТЬСЯ, TELEGRAM ====================
function showToast(msg) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(toast._timeout);
    toast._timeout = setTimeout(() => toast.classList.add('hidden'), 2600);
}

function closeModal() {
    const modal = document.getElementById('finish-modal');
    if (modal) modal.classList.add('hidden');
}

function shareScreenshot() {
    if (typeof html2canvas === 'undefined') {
        showToast('Библиотека скриншотов ещё грузится');
        return;
    }
    html2canvas(document.getElementById('app-container')).then((canvas) => {
        const a = document.createElement('a');
        a.download = `kazan_navigator_${Date.now()}.png`;
        a.href = canvas.toDataURL('image/png');
        a.click();
    }).catch(() => showToast('Не удалось сделать скриншот'));
}

function shareCurrentRoute() {
    if (points.length < 2) return showToast('Сначала запиши или открой маршрут');
    const text = `Мой маршрут в Казань Навигаторе: ${totalDistance.toFixed(1)} км за ${formatTime(elapsedSeconds)}`;
    if (navigator.share) {
        navigator.share({ title: 'Казань Навигатор', text }).catch(() => {});
    } else if (navigator.clipboard) {
        navigator.clipboard.writeText(text);
        showToast('Текст маршрута скопирован');
    }
}

function triggerSOS() {
    const contact = userSettings.sosContact || '';
    const callNow = confirm(`Вызвать SOS?\n«ОК» — позвонить ${contact || '(номер не указан)'}\n«Отмена» — отправить координаты`);
    if (callNow) {
        if (contact) window.location.href = `tel:${contact}`;
        else showToast('Сначала укажи номер контакта в настройках системы');
    } else {
        const [lat, lng] = getUserPositionCoords();
        const url = `https://yandex.ru/maps/?pt=${lng},${lat}&z=16`;
        const msg = `Мои координаты SOS: ${url}`;
        if (navigator.share) {
            navigator.share({ title: 'SOS Координаты', text: msg }).catch(() => {});
        } else if (navigator.clipboard) {
            navigator.clipboard.writeText(msg);
            showToast('Координаты скопированы в буфер');
        }
    }
}

function resetApp() {
    if (confirm('Сбросить ВСЕ настройки, историю маршрутов и отметки мечетей?')) {
        localStorage.clear();
        location.reload();
    }
}

function shareToTelegram() {
    if (!window.Telegram || !window.Telegram.WebApp) {
        return showToast('Приложение открыто не внутри Telegram');
    }
    if (points.length < 2) return showToast('Сначала запиши или открой маршрут');
    try {
        window.Telegram.WebApp.sendData(JSON.stringify({
            type: 'route',
            distance: totalDistance,
            time: elapsedSeconds,
            points
        }));
        showToast('Отправлено в Telegram');
    } catch (e) {
        showToast('Ошибка отправки: ' + e.message);
    }
}

// ==================== ИНИЦИАЛИЗАЦИЯ ПРИ ЗАГРУЗКЕ ====================
window.addEventListener('load', () => {
    applySettings();
    recalculateOdometer();
    updateProgressBar();

    if (window.Telegram && window.Telegram.WebApp) {
        window.Telegram.WebApp.ready();
        const tgBtn = document.getElementById('telegram-share');
        if (tgBtn) tgBtn.style.display = 'block';
    }
});

// Глобальная регистрация функций для HTML-атрибутов
window.enterApp = enterApp;
window.enterAppWithMosques = enterAppWithMosques;
window.exitToSplash = exitToSplash;
window.openStatsFromSplash = openStatsFromSplash;
window.openSettingsFromSplash = openSettingsFromSplash;
window.toggleSidebar = toggleSidebar;
window.openSettings = openSettings;
window.closeSettings = closeSettings;
window.openSettingsTab = openSettingsTab;
window.closeSettingsTab = closeSettingsTab;
window.saveSettingsTab = saveSettingsTab;
window.openStatsFromSidebar = openStatsFromSidebar;
window.closeStats = closeStats;
window.toggleTelemetryCompact = toggleTelemetryCompact;
window.flyToMe = flyToMe;
window.startRecording = startRecording;
window.togglePause = togglePause;
window.stopRecording = stopRecording;
window.enableManualDraw = enableManualDraw;
window.undoLastPoint = undoLastPoint;
window.clearManualRoute = clearManualRoute;
window.saveRoute = saveRoute;
window.toggleElevationLayer = toggleElevationLayer;
window.updateWeather = updateWeather;
window.getForecast = getForecast;
window.viewRoute = viewRoute;
window.deleteRoute = deleteRoute;
window.deleteSingleRoute = deleteSingleRoute;
window.clearAllRoutes = clearAllRoutes;
window.toggleMultiDeleteMode = toggleMultiDeleteMode;
window.exportGPX = exportGPX;
window.exportAllGPX = exportAllGPX;
window.importGPX = importGPX;
window.handleGPXImport = handleGPXImport;
window.exportKML = exportKML;
window.exportBackup = exportBackup;
window.importBackup = importBackup;
window.addPOI = addPOI;
window.deletePOI = deletePOI;
window.buildRouteToPOI = buildRouteToPOI;
window.showToast = showToast;
window.closeModal = closeModal;
window.shareScreenshot = shareScreenshot;
window.shareCurrentRoute = shareCurrentRoute;
window.triggerSOS = triggerSOS;
window.resetApp = resetApp;
window.shareToTelegram = shareToTelegram;
window.getUserPositionCoords = getUserPositionCoords;
window.setUserLocation = setUserLocation;
window.recalculateOdometer = recalculateOdometer;
window.updateHistoryUI = updateHistoryUI;
window.updateProgressBar = updateProgressBar;
window.calcCalories = calcCalories;
window.haversine = haversine;
