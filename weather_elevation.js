// ==================== ПОГОДА, ВЕТЕР И РЕАЛЬНАЯ КАРТА ВЫСОТ (OPEN-METEO) ====================
window.KN = window.KN || {};

const KNWeatherElev = (() => {
    const WEATHER_CACHE_KEY = 'kazan_weather_cache';
    const WEATHER_TTL_MS = 15 * 60 * 1000; // 15 минут

    let mapRef = null;
    let elevationCollection = null;
    let elevationEnabled = false;
    let lastWeatherData = null;
    let lastWeatherUpdated = 0;
    let isFetchingWeather = false;

    // Кэш рельефа в памяти (по ключу маршрута), чтобы не дёргать API повторно
    const elevationMemoryCache = new Map();

    // ==================== СПРАВОЧНИК WMO КОДОВ ПОГОДЫ ====================
    function decodeWMO(code) {
        const c = Number(code);
        if (c === 0) return { text: 'Ясно', icon: 'sun' };
        if (c === 1) return { text: 'Преимущественно ясно', icon: 'sun' };
        if (c === 2) return { text: 'Переменная облачность', icon: 'cloud' };
        if (c === 3) return { text: 'Пасмурно', icon: 'cloud' };
        if (c === 45 || c === 48) return { text: 'Туман', icon: 'cloud' };
        if (c >= 51 && c <= 57) return { text: 'Морось', icon: 'droplet' };
        if (c >= 61 && c <= 67) return { text: 'Дождь', icon: 'droplet' };
        if (c >= 71 && c <= 77) return { text: 'Снег', icon: 'cloud' };
        if (c >= 80 && c <= 82) return { text: 'Ливень', icon: 'droplet' };
        if (c >= 85 && c <= 86) return { text: 'Снегопад', icon: 'cloud' };
        if (c >= 95) return { text: 'Гроза', icon: 'alert' };
        return { text: 'Облачно', icon: 'cloud' };
    }

    function windDirLabel(deg) {
        if (typeof deg !== 'number' || Number.isNaN(deg)) return '';
        const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
        return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
    }

    function getRefCoords() {
        if (typeof KN.getUserCoords === 'function') {
            return KN.getUserCoords();
        }
        return KN.KAZAN_CENTER || [55.7961, 49.1064];
    }

    function calcDistKm(lat1, lng1, lat2, lng2) {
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

    // ==================== 1. ПОГОДА И ПРОГНОЗ НА 5 ДНЕЙ ====================
    async function loadWeather(force = false) {
        if (isFetchingWeather) return lastWeatherData;

        const cached = KN.Storage.get(WEATHER_CACHE_KEY, null);
        if (!force && cached && cached.data && (Date.now() - cached.updatedAt) < WEATHER_TTL_MS) {
            lastWeatherData = cached.data;
            lastWeatherUpdated = cached.updatedAt;
            renderWeatherUI(lastWeatherData);
            return lastWeatherData;
        }

        const [lat, lng] = getRefCoords();
        const url =
            `https://api.open-meteo.com/v1/forecast` +
            `?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
            `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m` +
            `&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m` +
            `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,wind_speed_10m_max` +
            `&wind_speed_unit=ms&timezone=auto&forecast_days=5`;

        isFetchingWeather = true;
        const subEl = document.getElementById('weather-updated-sub');
        if (subEl && force) subEl.textContent = 'Обновляем данные...';

        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 10000);
            const resp = await fetch(url, { signal: controller.signal });
            clearTimeout(timer);

            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();
            if (!data || !data.current) throw new Error('Пустой ответ погоды');

            lastWeatherData = data;
            lastWeatherUpdated = Date.now();
            KN.Storage.set(WEATHER_CACHE_KEY, { updatedAt: lastWeatherUpdated, data });
            renderWeatherUI(data);

            if (force) {
                KN.Audio.play('tap');
                KN.toast('Погода обновлена');
            }
            return data;
        } catch (err) {
            console.warn('Open-Meteo weather error:', err);
            if (cached && cached.data) {
                lastWeatherData = cached.data;
                renderWeatherUI(cached.data);
            } else {
                const body = document.getElementById('weather-sheet-body');
                if (body) {
                    body.innerHTML = `<div class="empty-state">Не удалось загрузить погоду. Проверь подключение к интернету и нажми обновить.</div>`;
                }
            }
            if (force) KN.toast('Ошибка загрузки погоды');
            return null;
        } finally {
            isFetchingWeather = false;
        }
    }

    function renderWeatherUI(data) {
        if (!data || !data.current) return;
        const cur = data.current;
        const temp = Math.round(cur.temperature_2m);
        const feels = Math.round(cur.apparent_temperature);
        const windMs = Number(cur.wind_speed_10m || 0).toFixed(1);
        const windDir = windDirLabel(cur.wind_direction_10m);
        const humidity = Math.round(cur.relative_humidity_2m || 0);
        const precip = Number(cur.precipitation || 0).toFixed(1);
        const wmo = decodeWMO(cur.weather_code);

        // Обновляем мини-кнопку погоды справа на карте
        const miniEl = document.getElementById('weather-mini-temp');
        if (miniEl) {
            miniEl.textContent = `${temp > 0 ? '+' : ''}${temp}°`;
        }

        const subEl = document.getElementById('weather-updated-sub');
        if (subEl && lastWeatherUpdated) {
            const tm = new Date(lastWeatherUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            subEl.textContent = `Open-Meteo · обновлено в ${tm}`;
        }

        const body = document.getElementById('weather-sheet-body');
        if (!body) return;

        // Почасовой блок на ближайшие 12 часов
        let hourlyHtml = '';
        if (data.hourly && Array.isArray(data.hourly.time)) {
            const nowMs = Date.now();
            const startIdx = Math.max(0, data.hourly.time.findIndex((tStr) => new Date(tStr).getTime() >= nowMs - 3600000));
            const sliceEnd = Math.min(data.hourly.time.length, startIdx + 12);

            const cells = [];
            for (let i = startIdx; i < sliceEnd; i++) {
                const hh = data.hourly.time[i].slice(11, 16);
                const hTemp = Math.round(data.hourly.temperature_2m[i]);
                const hProb = data.hourly.precipitation_probability ? data.hourly.precipitation_probability[i] : 0;
                const hWmo = decodeWMO(data.hourly.weather_code[i]);
                cells.push(`
                    <div style="min-width:66px; padding:9px 8px; border-radius:13px; background:var(--bg-surface); border:var(--border-subtle); text-align:center; flex-shrink:0;">
                        <div style="font-size:11px; color:var(--text-muted);">${hh}</div>
                        <div style="margin:5px 0; color:var(--accent); display:flex; justify-content:center;">${KN.Icons.svg(hWmo.icon, 18)}</div>
                        <div style="font-weight:700; font-size:13px;">${hTemp > 0 ? '+' : ''}${hTemp}°</div>
                        ${hProb > 15 ? `<div style="font-size:10px; color:#38bdf8; margin-top:2px;">${hProb}%</div>` : ''}
                    </div>
                `);
            }
            hourlyHtml = `
                <div class="section-label">Ближайшие часы</div>
                <div style="display:flex; gap:8px; overflow-x:auto; padding-bottom:4px;">${cells.join('')}</div>
            `;
        }

        // Прогноз на 5 дней
        let dailyHtml = '';
        if (data.daily && Array.isArray(data.daily.time)) {
            const rows = data.daily.time.map((dateStr, i) => {
                const dObj = new Date(dateStr + 'T12:00:00');
                const dayName = i === 0
                    ? 'Сегодня'
                    : dObj.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
                const dWmo = decodeWMO(data.daily.weather_code[i]);
                const tMax = Math.round(data.daily.temperature_2m_max[i]);
                const tMin = Math.round(data.daily.temperature_2m_min[i]);
                const sr = data.daily.sunrise?.[i] ? data.daily.sunrise[i].slice(11, 16) : '';
                const ss = data.daily.sunset?.[i] ? data.daily.sunset[i].slice(11, 16) : '';
                const prob = data.daily.precipitation_probability_max?.[i] || 0;

                return `
                    <div class="weather-day-card">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span style="color:var(--accent); display:flex;">${KN.Icons.svg(dWmo.icon, 19)}</span>
                            <div>
                                <div style="font-weight:600; text-transform:capitalize;">${dayName}</div>
                                <div style="font-size:11px; color:var(--text-muted);">
                                    ${dWmo.text}${prob > 20 ? ` · осадки ${prob}%` : ''}${i === 0 && sr ? ` · ${sr}–${ss}` : ''}
                                </div>
                            </div>
                        </div>
                        <div style="text-align:right; font-weight:700; white-space:nowrap;">
                            <span>${tMax > 0 ? '+' : ''}${tMax}°</span>
                            <span style="color:var(--text-muted); font-weight:500; margin-left:6px;">${tMin > 0 ? '+' : ''}${tMin}°</span>
                        </div>
                    </div>
                `;
            });
            dailyHtml = `
                <div class="section-label">Прогноз на 5 дней</div>
                <div style="display:flex; flex-direction:column; gap:7px;">${rows.join('')}</div>
            `;
        }

        body.innerHTML = `
            <div class="weather-hero">
                <div>
                    <div class="weather-temp-big">${temp > 0 ? '+' : ''}${temp}°C</div>
                    <div style="font-size:13px; font-weight:600; margin-top:6px;">${wmo.text}</div>
                    <div style="font-size:12px; color:var(--text-muted);">Ощущается как ${feels > 0 ? '+' : ''}${feels}°C</div>
                </div>
                <div style="color:var(--accent);">${KN.Icons.svg(wmo.icon, 46)}</div>
            </div>

            <div class="weather-grid">
                <div class="weather-stat">
                    <span>Ветер</span>
                    <strong>${windMs} м/с ${windDir}</strong>
                </div>
                <div class="weather-stat">
                    <span>Влажность</span>
                    <strong>${humidity}%</strong>
                </div>
                <div class="weather-stat">
                    <span>Осадки</span>
                    <strong>${precip} мм</strong>
                </div>
            </div>

            ${hourlyHtml}
            ${dailyHtml}
        `;
    }

    function getCurrentSummary() {
        if (!lastWeatherData || !lastWeatherData.current) return '';
        const c = lastWeatherData.current;
        const temp = Math.round(c.temperature_2m);
        const wmo = decodeWMO(c.weather_code);
        const wind = Number(c.wind_speed_10m || 0).toFixed(0);
        return `${temp > 0 ? '+' : ''}${temp}°C · ${wmo.text} · ветер ${wind} м/с`;
    }

    // ==================== 2. РЕАЛЬНЫЙ ПРОФИЛЬ ВЫСОТ (OPEN-METEO ELEVATION) ====================
    function samplePoints(pts, maxCount = 72) {
        if (!Array.isArray(pts) || pts.length <= maxCount) return pts.map((p) => ({ ...p }));
        const out = [];
        const step = (pts.length - 1) / (maxCount - 1);
        for (let i = 0; i < maxCount; i++) {
            const idx = Math.min(pts.length - 1, Math.round(i * step));
            out.push({ ...pts[idx] });
        }
        return out;
    }

    async function enrichPointsWithElevation(rawPoints) {
        if (!Array.isArray(rawPoints) || rawPoints.length < 2) return [];

        const sampled = samplePoints(rawPoints, 75);
        const cacheKey = `${sampled[0].lat.toFixed(4)},${sampled[0].lng.toFixed(4)}_${sampled[sampled.length - 1].lat.toFixed(4)},${sampled[sampled.length - 1].lng.toFixed(4)}_${sampled.length}`;
        if (elevationMemoryCache.has(cacheKey)) {
            return elevationMemoryCache.get(cacheKey);
        }

        const lats = sampled.map((p) => p.lat.toFixed(5)).join(',');
        const lngs = sampled.map((p) => p.lng.toFixed(5)).join(',');
        const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`;

        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 10000);
            const resp = await fetch(url, { signal: controller.signal });
            clearTimeout(timer);

            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();

            if (data && Array.isArray(data.elevation) && data.elevation.length === sampled.length) {
                const enriched = sampled.map((p, idx) => ({
                    lat: p.lat,
                    lng: p.lng,
                    alt: Number(data.elevation[idx]) || 0
                }));
                elevationMemoryCache.set(cacheKey, enriched);
                return enriched;
            }
        } catch (err) {
            console.warn('Open-Meteo elevation error:', err);
        }

        // Если нет сети — возвращаем имеющиеся GPS-высоты
        return sampled.map((p) => ({
            lat: p.lat,
            lng: p.lng,
            alt: Number(p.alt) || 0
        }));
    }

    function getActiveSourcePoints() {
        // Приоритет: построенный маршрут -> нарисованный/записанный трек
        if (KN.Routing && typeof KN.Routing.getActiveRoutePoints === 'function') {
            const rPts = KN.Routing.getActiveRoutePoints();
            if (rPts && rPts.length >= 2) return rPts;
        }
        if (typeof KN.getCurrentTrackPoints === 'function') {
            const tPts = KN.getCurrentTrackPoints();
            if (tPts && tPts.length >= 2) return tPts;
        }
        return [];
    }

    function calcElevationStats(pts) {
        if (!pts || pts.length < 2) {
            return { ascent: 0, descent: 0, minAlt: 0, maxAlt: 0, hasData: false };
        }
        const alts = pts.map((p) => Number(p.alt) || 0);
        const hasData = alts.some((a) => a !== 0);
        let ascent = 0;
        let descent = 0;

        for (let i = 1; i < alts.length; i++) {
            const diff = alts[i] - alts[i - 1];
            // Небольшой порог 0.6м отсекает микрошум DEM
            if (diff > 0.6) ascent += diff;
            else if (diff < -0.6) descent += Math.abs(diff);
        }

        return {
            ascent: Math.round(ascent),
            descent: Math.round(descent),
            minAlt: Math.round(Math.min(...alts)),
            maxAlt: Math.round(Math.max(...alts)),
            hasData
        };
    }

    // Отрисовка цветного профиля рельефа прямо на карте
    function drawElevationOnMap(pts) {
        if (!mapRef || !elevationCollection) return;
        elevationCollection.removeAll();
        if (!pts || pts.length < 2) return;

        for (let i = 0; i < pts.length - 1; i++) {
            const p1 = pts[i];
            const p2 = pts[i + 1];
            const distM = calcDistKm(p1.lat, p1.lng, p2.lat, p2.lng) * 1000;
            const dAlt = (Number(p2.alt) || 0) - (Number(p1.alt) || 0);
            const gradePct = distM > 2 ? (dAlt / distM) * 100 : 0;

            let color = '#38bdf8'; // ровно
            if (gradePct > 2.2 || dAlt > 2.5) color = '#ef4444'; // подъём
            else if (gradePct < -2.2 || dAlt < -2.5) color = '#10b981'; // спуск

            const seg = new ymaps.Polyline(
                [[p1.lat, p1.lng], [p2.lat, p2.lng]],
                {
                    hintContent: `Высота: ${Math.round(p1.alt)}→${Math.round(p2.alt)} м (${gradePct >= 0 ? '+' : ''}${gradePct.toFixed(1)}%)`
                },
                {
                    strokeColor: color,
                    strokeWidth: 6,
                    strokeOpacity: 0.92
                }
            );
            elevationCollection.add(seg);
        }
    }

    function clearMapElevation() {
        if (elevationCollection) elevationCollection.removeAll();
    }

    // Чёткий Retina-график профиля высот на <canvas>
    function renderElevationChart(canvasId, pts) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return null;

        const rect = canvas.parentElement ? canvas.parentElement.getBoundingClientRect() : { width: 320, height: 118 };
        const cssW = Math.max(240, Math.round(rect.width || 320));
        const cssH = Math.max(100, Math.round(rect.height || 118));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = cssW * dpr;
        canvas.height = cssH * dpr;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const isLight = document.body.classList.contains('light-theme');
        const stats = calcElevationStats(pts);

        if (!pts || pts.length < 2 || !stats.hasData) {
            ctx.fillStyle = isLight ? '#64748b' : '#94a3b8';
            ctx.font = '500 12px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Построй маршрут или запиши трек для профиля высот', cssW / 2, cssH / 2);
            return stats;
        }

        const heights = pts.map((p) => Number(p.alt) || 0);
        const minH = Math.min(...heights);
        const maxH = Math.max(...heights);
        const range = Math.max(8, maxH - minH); // минимум 8 м диапазона, чтобы равнина не выглядела Эверестом

        const padX = 10;
        const padTop = 18;
        const padBottom = 18;
        const graphW = cssW - padX * 2;
        const graphH = cssH - padTop - padBottom;

        // Горизонтальная сетка
        ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        for (let g = 0; g <= 2; g++) {
            const gy = padTop + (graphH * g) / 2;
            ctx.beginPath();
            ctx.moveTo(padX, gy);
            ctx.lineTo(cssW - padX, gy);
            ctx.stroke();
        }

        // Цветная заливка сегментов по уклону
        for (let i = 0; i < pts.length - 1; i++) {
            const x1 = padX + (i / (pts.length - 1)) * graphW;
            const y1 = padTop + graphH - ((heights[i] - minH) / range) * graphH;
            const x2 = padX + ((i + 1) / (pts.length - 1)) * graphW;
            const y2 = padTop + graphH - ((heights[i + 1] - minH) / range) * graphH;

            const distM = calcDistKm(pts[i].lat, pts[i].lng, pts[i + 1].lat, pts[i + 1].lng) * 1000;
            const diff = heights[i + 1] - heights[i];
            const gradePct = distM > 2 ? (diff / distM) * 100 : 0;

            let fillColor = 'rgba(56, 189, 248, 0.42)';
            if (gradePct > 2.2 || diff > 2.5) fillColor = 'rgba(239, 68, 68, 0.48)';
            else if (gradePct < -2.2 || diff < -2.5) fillColor = 'rgba(16, 185, 129, 0.48)';

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.lineTo(x2, padTop + graphH);
            ctx.lineTo(x1, padTop + graphH);
            ctx.closePath();
            ctx.fillStyle = fillColor;
            ctx.fill();
        }

        // Чёткая верхняя линия рельефа
        ctx.beginPath();
        for (let i = 0; i < heights.length; i++) {
            const x = padX + (i / (heights.length - 1)) * graphW;
            const y = padTop + graphH - ((heights[i] - minH) / range) * graphH;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = isLight ? '#0f172a' : '#f8fafc';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Подписи мин/макс высоты
        ctx.fillStyle = isLight ? '#334155' : '#cbd5e1';
        ctx.font = '600 10px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`макс ${stats.maxAlt} м`, padX + 2, 3);

        ctx.textAlign = 'right';
        ctx.fillText(`мин ${stats.minAlt} м`, cssW - padX - 2, 3);

        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`↑ ${stats.ascent} м   ↓ ${stats.descent} м`, padX + 2, cssH - 2);

        return stats;
    }

    async function showRouteElevation(explicitPoints = null) {
        const sourcePts = explicitPoints || getActiveSourcePoints();
        if (!sourcePts || sourcePts.length < 2) {
            KN.toast('Сначала построй маршрут или запиши трек, чтобы показать высоты');
            return false;
        }

        elevationEnabled = true;
        updateElevationButtonsUI();

        const panel = document.getElementById('elevation-panel');
        const statsInline = document.getElementById('elev-stats-inline');
        if (panel) panel.classList.remove('hidden');
        if (statsInline) statsInline.textContent = 'Загрузка рельефа...';

        // На телефоне закрываем шторку маршрута, чтобы график и цветная карта высот были отлично видны
        if (window.innerWidth < 900 && typeof KN.closeAllSheets === 'function') {
            KN.closeAllSheets();
        }

        const enriched = await enrichPointsWithElevation(sourcePts);
        if (!elevationEnabled) return false;

        drawElevationOnMap(enriched);

        requestAnimationFrame(() => {
            const stats = renderElevationChart('inline-elevation-chart', enriched);
            if (statsInline && stats && stats.hasData) {
                statsInline.textContent = `↑${stats.ascent}м · ↓${stats.descent}м · ${stats.minAlt}–${stats.maxAlt}м`;
            } else if (statsInline) {
                statsInline.textContent = 'Нет данных';
            }
        });

        KN.Audio.play('tap');
        return true;
    }

    function toggleElevation(forceState) {
        const nextState = typeof forceState === 'boolean' ? forceState : !elevationEnabled;
        if (nextState) {
            showRouteElevation();
        } else {
            elevationEnabled = false;
            updateElevationButtonsUI();
            clearMapElevation();
            const panel = document.getElementById('elevation-panel');
            if (panel) panel.classList.add('hidden');
        }
    }

    function updateElevationButtonsUI() {
        const layerBtn = document.getElementById('layer-btn-elev');
        const quickBtn = document.getElementById('btn-elev-quick');
        if (layerBtn) layerBtn.classList.toggle('active', elevationEnabled);
        if (quickBtn) quickBtn.classList.toggle('active', elevationEnabled);
    }

    function init(mapInstance) {
        mapRef = mapInstance;
        elevationCollection = new ymaps.GeoObjectCollection();
        mapRef.geoObjects.add(elevationCollection);
    }

    return {
        init,
        loadWeather,
        getCurrentSummary,
        enrichPointsWithElevation,
        calcElevationStats,
        renderElevationChart,
        showRouteElevation,
        toggleElevation,
        clearMapElevation,
        isElevationEnabled: () => elevationEnabled
    };
})();

KN.WeatherElev = KNWeatherElev;
