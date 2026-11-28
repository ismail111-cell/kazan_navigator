// ==================== РАЙОНЫ КАЗАНИ, ЖИВАЯ БАЗА МЕЧЕТЕЙ (OSM) И СЛОИ ГОРОДА ====================
window.KN = window.KN || {};

const KAZAN_CENTER = [55.7961, 49.1064];
const KAABA_COORDS = [21.422487, 39.826206];
const KAZAN_BBOX = '55.62,48.80,55.97,49.40';

// 3 зеркала Overpass API (российское зеркало maps.mail.ru работает быстро и без VPN)
const OVERPASS_MIRRORS = [
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter'
];

// ==================== 7 РАЙОНОВ КАЗАНИ + ПРИГОРОД ====================
const KAZAN_DISTRICTS = [
    {
        id: 'vakhitovsky',
        color: '#f59e0b',
        fillColor: 'rgba(245, 158, 11, 0.16)',
        center: [55.7860, 49.1180],
        zoom: 13,
        polygon: [
            [55.8060, 49.0920],
            [55.8075, 49.1190],
            [55.8050, 49.1470],
            [55.7960, 49.1570],
            [55.7805, 49.1555],
            [55.7685, 49.1420],
            [55.7595, 49.1240],
            [55.7580, 49.0910],
            [55.7760, 49.0825],
            [55.7940, 49.0865],
            [55.8060, 49.0920]
        ]
    },
    {
        id: 'privolzhsky',
        color: '#10b981',
        fillColor: 'rgba(16, 185, 129, 0.15)',
        center: [55.7440, 49.1760],
        zoom: 12,
        polygon: [
            [55.7685, 49.1420],
            [55.7720, 49.1760],
            [55.7615, 49.2220],
            [55.7455, 49.2450],
            [55.7220, 49.2400],
            [55.6940, 49.2020],
            [55.6960, 49.1380],
            [55.7120, 49.0920],
            [55.7580, 49.0910],
            [55.7595, 49.1240],
            [55.7685, 49.1420]
        ]
    },
    {
        id: 'sovetsky',
        color: '#3b82f6',
        fillColor: 'rgba(59, 130, 246, 0.15)',
        center: [55.7890, 49.2100],
        zoom: 12,
        polygon: [
            [55.8170, 49.1670],
            [55.8340, 49.2250],
            [55.8160, 49.2650],
            [55.7720, 49.2680],
            [55.7455, 49.2450],
            [55.7615, 49.2220],
            [55.7720, 49.1760],
            [55.7805, 49.1555],
            [55.7960, 49.1570],
            [55.8050, 49.1470],
            [55.8170, 49.1670]
        ]
    },
    {
        id: 'novosavinovsky',
        color: '#06b6d4',
        fillColor: 'rgba(6, 182, 212, 0.16)',
        center: [55.8280, 49.1340],
        zoom: 13,
        polygon: [
            [55.8460, 49.1030],
            [55.8490, 49.1560],
            [55.8380, 49.1780],
            [55.8170, 49.1670],
            [55.8075, 49.1190],
            [55.8115, 49.0975],
            [55.8460, 49.1030]
        ]
    },
    {
        id: 'moskovsky',
        color: '#a855f7',
        fillColor: 'rgba(168, 85, 247, 0.16)',
        center: [55.8320, 49.0680],
        zoom: 13,
        polygon: [
            [55.8540, 49.0150],
            [55.8555, 49.0760],
            [55.8460, 49.1030],
            [55.8115, 49.0975],
            [55.8165, 49.0600],
            [55.8300, 49.0260],
            [55.8540, 49.0150]
        ]
    },
    {
        id: 'kirovsky',
        color: '#ec4899',
        fillColor: 'rgba(236, 72, 153, 0.15)',
        center: [55.8080, 49.0480],
        zoom: 12,
        polygon: [
            [55.8300, 49.0260],
            [55.8165, 49.0600],
            [55.8115, 49.0975],
            [55.8060, 49.0920],
            [55.7920, 49.0740],
            [55.7870, 49.0050],
            [55.7970, 48.9520],
            [55.8250, 48.9560],
            [55.8300, 49.0260]
        ]
    },
    {
        id: 'aviastroitelny',
        color: '#f97316',
        fillColor: 'rgba(249, 115, 22, 0.15)',
        center: [55.8690, 49.0920],
        zoom: 12,
        polygon: [
            [55.9130, 49.0420],
            [55.9150, 49.1340],
            [55.8750, 49.1500],
            [55.8490, 49.1560],
            [55.8460, 49.1030],
            [55.8555, 49.0760],
            [55.8540, 49.0320],
            [55.9130, 49.0420]
        ]
    },
    {
        id: 'suburbs',
        color: '#22c55e',
        fillColor: 'rgba(34, 197, 94, 0.08)',
        center: [55.8050, 49.1900],
        zoom: 11,
        polygon: [
            [55.9650, 48.8100],
            [55.9650, 49.3900],
            [55.6250, 49.3900],
            [55.6250, 48.8100],
            [55.9650, 48.8100]
        ]
    }
];

// Минимальный проверенный офлайн-резерв (используется только если нет интернета при первом запуске)
const FALLBACK_MOSQUES = [
    { id: 'seed_kul_sharif', name: 'Мечеть Кул-Шариф', address: 'Кремль, 13', district: 'vakhitovsky', lat: 55.79833, lng: 49.10514 },
    { id: 'seed_marjani', name: 'Мечеть аль-Марджани', address: 'ул. Каюма Насыри, 17', district: 'vakhitovsky', lat: 55.77985, lng: 49.11805 },
    { id: 'seed_apanaev', name: 'Апанаевская мечеть', address: 'ул. Каюма Насыри, 27', district: 'vakhitovsky', lat: 55.77796, lng: 49.11874 },
    { id: 'seed_galeev', name: 'Галеевская мечеть', address: 'ул. Габдуллы Тукая, 40', district: 'vakhitovsky', lat: 55.78323, lng: 49.11448 },
    { id: 'seed_nurulla', name: 'Мечеть Нурулла', address: 'ул. Московская, 74', district: 'vakhitovsky', lat: 55.78687, lng: 49.11319 },
    { id: 'seed_sultanov', name: 'Султановская мечеть', address: 'ул. Габдуллы Тукая, 14', district: 'vakhitovsky', lat: 55.78667, lng: 49.11018 },
    { id: 'seed_golubaya', name: 'Голубая мечеть', address: 'ул. Сары Садыковой, 8', district: 'vakhitovsky', lat: 55.78038, lng: 49.11345 },
    { id: 'seed_azimov', name: 'Азимовская мечеть', address: 'ул. Фаткуллина, 15', district: 'vakhitovsky', lat: 55.76892, lng: 49.11473 },
    { id: 'seed_zakabannaya', name: 'Закабанная мечеть', address: 'ул. Хади Такташа, 26', district: 'vakhitovsky', lat: 55.77465, lng: 49.12925 },
    { id: 'seed_rizvan', name: 'Мечеть Ризван', address: 'ул. Хусаина Мавлютова, 48А', district: 'privolzhsky', lat: 55.74488, lng: 49.19325 },
    { id: 'seed_huzayfa', name: 'Мечеть Хузайфа ибн аль-Ямани', address: 'ул. Юлиуса Фучика, 52Б', district: 'privolzhsky', lat: 55.74785, lng: 49.21192 },
    { id: 'seed_gaila', name: 'Мечеть Гаилә', address: 'ул. Джаудата Файзи, 2', district: 'sovetsky', lat: 55.77685, lng: 49.23685 },
    { id: 'seed_kazan_nury', name: 'Мечеть Казан Нуры', address: 'пр. Фатыха Амирхана, 3', district: 'novosavinovsky', lat: 55.82292, lng: 49.13425 },
    { id: 'seed_bulgar', name: 'Мечеть Булгар', address: 'ул. Мусина, 10', district: 'novosavinovsky', lat: 55.83315, lng: 49.13825 },
    { id: 'seed_yardem', name: 'Мечеть Ярдэм', address: 'ул. Серова, 4А', district: 'moskovsky', lat: 55.82952, lng: 49.07625 },
    { id: 'seed_rakhmatulla', name: 'Мечеть Рахматулла', address: 'ул. Симонова, 2', district: 'aviastroitelny', lat: 55.85555, lng: 49.08825 }
];

// ==================== ГЕОМЕТРИЯ РАЙОНОВ (POINT-IN-POLYGON) ====================
function pointInPolygon(lat, lng, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i][0], yi = polygon[i][1];
        const xj = polygon[j][0], yj = polygon[j][1];
        const intersect = ((yi > lng) !== (yj > lng)) &&
            (lat < ((xj - xi) * (lng - yi)) / ((yj - yi) || 1e-12) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}

function detectDistrict(lat, lng) {
    for (const d of KAZAN_DISTRICTS) {
        if (d.id === 'suburbs') continue;
        if (pointInPolygon(lat, lng, d.polygon)) {
            return d.id;
        }
    }
    return 'suburbs';
}

function getDistrictMeta(districtId) {
    return KAZAN_DISTRICTS.find((d) => d.id === districtId) || KAZAN_DISTRICTS[0];
}

// ==================== МОДУЛЬ ЗАГРУЗКИ OSM И СЛОЁВ ГОРОДА ====================
const KNDataLayers = (() => {
    const OSM_MOSQUES_KEY = 'kazan_osm_mosques_cache';
    const OSM_LAYERS_KEY = 'kazan_osm_layers_cache';
    const MOSQUES_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 дней
    const LAYER_TTL_MS = 3 * 24 * 60 * 60 * 1000;   // 3 дня

    let mapRef = null;
    let baseMosques = [];
    let lastSyncTimestamp = 0;
    let isSyncingMosques = false;

    const activeCityLayers = new Set();
    const layerManagers = {}; // layerKey -> ymaps.ObjectManager

    // Запрос к Overpass API с автоматическим переключением зеркал и таймаутом
    async function queryOverpass(qlQuery, timeoutMs = 14000) {
        let lastErr = null;
        for (const endpoint of OVERPASS_MIRRORS) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const resp = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
                    body: 'data=' + encodeURIComponent(qlQuery),
                    signal: controller.signal
                });
                clearTimeout(timer);
                if (!resp.ok) {
                    lastErr = new Error(`HTTP ${resp.status}`);
                    continue;
                }
                const data = await resp.json();
                if (data && Array.isArray(data.elements)) {
                    return data.elements;
                }
            } catch (err) {
                clearTimeout(timer);
                lastErr = err;
            }
        }
        throw lastErr || new Error('Серверы OpenStreetMap временно недоступны');
    }

    function formatOsmAddress(tags) {
        if (!tags) return '';
        const parts = [];
        const place = tags['addr:suburb'] || tags['addr:place'] || tags['addr:village'] || tags['addr:hamlet'];
        if (place && !/казань/i.test(place)) parts.push(place);
        if (tags['addr:street']) {
            parts.push(tags['addr:housenumber']
                ? `${tags['addr:street']}, ${tags['addr:housenumber']}`
                : tags['addr:street']);
        } else if (tags['addr:full']) {
            parts.push(tags['addr:full']);
        }
        return parts.join(', ');
    }

    function quickDistMeters(lat1, lng1, lat2, lng2) {
        const dLat = (lat2 - lat1) * 111320;
        const dLng = (lng2 - lng1) * 111320 * Math.cos((lat1 * Math.PI) / 180);
        return Math.sqrt(dLat * dLat + dLng * dLng);
    }

    // Парсинг и умная дедупликация мечетей из OSM (убирает дубли точка + контур здания)
    function parseMosquesFromOsm(elements) {
        const raw = [];
        for (const el of elements) {
            const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
            const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
            if (typeof lat !== 'number' || typeof lng !== 'number') continue;

            const tags = el.tags || {};
            const rawName = tags['name:ru'] || tags.name || tags['official_name'] || tags['name:tt'] || '';
            const cleanName = rawName.trim() || 'Мечеть';
            const address = formatOsmAddress(tags);

            // Пропускаем руины/снесённые объекты
            if (tags.ruins === 'yes' || tags.disused === 'yes' || tags.demolished) continue;

            raw.push({
                id: `osm_${el.type}_${el.id}`,
                name: cleanName,
                nameTt: tags['name:tt'] || '',
                address,
                district: detectDistrict(lat, lng),
                lat: Number(lat.toFixed(6)),
                lng: Number(lng.toFixed(6)),
                source: 'osm',
                score: (rawName ? 4 : 0) + (address ? 3 : 0) + (el.type === 'way' || el.type === 'relation' ? 2 : 1)
            });
        }

        // Сортируем по полноте данных, чтобы при склейке дублей оставалась лучшая запись
        raw.sort((a, b) => b.score - a.score);

        const deduped = [];
        for (const item of raw) {
            const dup = deduped.find((existing) => quickDistMeters(existing.lat, existing.lng, item.lat, item.lng) < 55);
            if (dup) {
                if (!dup.address && item.address) dup.address = item.address;
                if (dup.name === 'Мечеть' && item.name !== 'Мечеть') dup.name = item.name;
                continue;
            }
            const { score, ...clean } = item;
            deduped.push(clean);
        }

        return deduped;
    }

    // ==================== ЗАГРУЗКА И СИНХРОНИЗАЦИЯ МЕЧЕТЕЙ ====================
    function loadCachedMosques() {
        const cached = KN.Storage.get(OSM_MOSQUES_KEY, null);
        if (cached && Array.isArray(cached.items) && cached.items.length >= 20) {
            baseMosques = cached.items;
            lastSyncTimestamp = cached.updatedAt || 0;
            return true;
        }
        baseMosques = [...FALLBACK_MOSQUES];
        lastSyncTimestamp = 0;
        return false;
    }

    async function syncMosquesFromOSM(forceRefresh = false) {
        if (isSyncingMosques) return baseMosques;

        const now = Date.now();
        const isFresh = lastSyncTimestamp > 0 && (now - lastSyncTimestamp) < MOSQUES_TTL_MS;
        if (!forceRefresh && isFresh && baseMosques.length >= 40) {
            return baseMosques;
        }

        isSyncingMosques = true;
        const syncBtn = document.getElementById('btn-sync-osm');
        if (syncBtn) syncBtn.classList.add('active');
        if (forceRefresh) KN.toast('Загружаем актуальные мечети Казани с OpenStreetMap...');

        const query = `
            [out:json][timeout:25];
            (
                nwr["amenity"="place_of_worship"]["religion"="muslim"](${KAZAN_BBOX});
                nwr["building"="mosque"](${KAZAN_BBOX});
            );
            out center tags;
        `;

        try {
            const elements = await queryOverpass(query, 16000);
            const parsed = parseMosquesFromOsm(elements);

            if (parsed.length >= 25) {
                baseMosques = parsed;
                lastSyncTimestamp = Date.now();
                KN.Storage.set(OSM_MOSQUES_KEY, {
                    updatedAt: lastSyncTimestamp,
                    items: parsed
                });

                if (KN.Mosques && typeof KN.Mosques.onBaseDataUpdated === 'function') {
                    KN.Mosques.onBaseDataUpdated();
                }

                if (forceRefresh) {
                    KN.Audio.play('success');
                    KN.toast(`Обновлено с карты OSM: ${parsed.length} мечетей`);
                }
            } else if (forceRefresh) {
                KN.toast('Не удалось обновить список — оставлен кэш');
            }
        } catch (err) {
            console.warn('OSM mosques sync failed:', err);
            if (forceRefresh) {
                KN.toast('Серверы OSM не ответили — используется локальная база');
            }
        } finally {
            isSyncingMosques = false;
            if (syncBtn) syncBtn.classList.remove('active');
        }

        return baseMosques;
    }

    // ==================== ДОПОЛНИТЕЛЬНЫЕ СЛОИ КАЗАНИ (ObjectManager) ====================
    const CITY_LAYER_SPECS = {
        halal: {
            title: 'Халяль-кафе и столовые',
            preset: 'islands#darkGreenFoodIcon',
            clusterPreset: 'islands#invertedDarkGreenClusterIcons',
            buildQuery: () => `
                [out:json][timeout:20];
                (
                    nwr["diet:halal"~"^(yes|only)$"](${KAZAN_BBOX});
                    nwr["amenity"~"^(restaurant|cafe|fast_food)$"]["name"~"халяль|halal|тюбетей|тубәтәй|кыстыбый|ашхана|чайхана",i](${KAZAN_BBOX});
                );
                out center tags;
            `,
            fallbackName: 'Халяль-заведение'
        },
        bike_parking: {
            title: 'Велопарковки Казани',
            preset: 'islands#blueBicycle2Icon',
            clusterPreset: 'islands#invertedBlueClusterIcons',
            buildQuery: () => `
                [out:json][timeout:20];
                (
                    nwr["amenity"="bicycle_parking"](${KAZAN_BBOX});
                    nwr["amenity"="bicycle_repair_station"](${KAZAN_BBOX});
                );
                out center tags;
            `,
            fallbackName: 'Велопарковка'
        },
        transit: {
            title: 'Метро, вокзалы и остановки',
            preset: 'islands#violetMassTransitIcon',
            clusterPreset: 'islands#invertedVioletClusterIcons',
            buildQuery: () => `
                [out:json][timeout:20];
                (
                    node["station"="subway"](${KAZAN_BBOX});
                    node["railway"~"^(station|halt)$"](${KAZAN_BBOX});
                    node["amenity"="bus_station"](${KAZAN_BBOX});
                    node["highway"="bus_stop"]["name"](55.70,48.95,55.90,49.28);
                );
                out tags;
            `,
            fallbackName: 'Остановка'
        },
        parks: {
            title: 'Парки и скверы Казани',
            preset: 'islands#greenParkIcon',
            clusterPreset: 'islands#invertedGreenClusterIcons',
            buildQuery: () => `
                [out:json][timeout:20];
                (
                    nwr["leisure"="park"]["name"](${KAZAN_BBOX});
                );
                out center tags;
            `,
            fallbackName: 'Парк'
        }
    };

    async function fetchCityLayerItems(layerKey) {
        const spec = CITY_LAYER_SPECS[layerKey];
        if (!spec) return [];

        const cacheAll = KN.Storage.get(OSM_LAYERS_KEY, {}) || {};
        const entry = cacheAll[layerKey];
        if (entry && Array.isArray(entry.items) && entry.items.length > 0 && (Date.now() - entry.updatedAt) < LAYER_TTL_MS) {
            return entry.items;
        }

        KN.toast(`Загружаем слой «${spec.title}»...`);
        const elements = await queryOverpass(spec.buildQuery(), 15000);

        const items = [];
        for (const el of elements) {
            const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
            const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
            if (typeof lat !== 'number' || typeof lng !== 'number') continue;

            const tags = el.tags || {};
            let name = tags['name:ru'] || tags.name || spec.fallbackName;
            if (layerKey === 'transit' && tags.station === 'subway') {
                name = `Метро «${name}»`;
            }
            const subParts = [];
            const addr = formatOsmAddress(tags);
            if (addr) subParts.push(addr);
            if (tags.opening_hours) subParts.push(tags.opening_hours);
            if (tags.capacity) subParts.push(`Мест: ${tags.capacity}`);
            if (tags.amenity === 'bicycle_repair_station') subParts.push('Велоремонтная стойка');

            items.push({
                id: `${layerKey}_${el.type}_${el.id}`,
                name,
                sub: subParts.join(' · ') || spec.title,
                lat: Number(lat.toFixed(6)),
                lng: Number(lng.toFixed(6)),
                isMetro: tags.station === 'subway'
            });
        }

        // Лёгкая дедупликация для парков и кафе
        const deduped = layerKey === 'transit' ? items.slice(0, 900) : [];
        if (layerKey !== 'transit') {
            for (const item of items) {
                const dup = deduped.find((x) => quickDistMeters(x.lat, x.lng, item.lat, item.lng) < 40);
                if (!dup) deduped.push(item);
            }
        }

        cacheAll[layerKey] = { updatedAt: Date.now(), items: deduped };
        KN.Storage.set(OSM_LAYERS_KEY, cacheAll);
        return deduped;
    }

    async function toggleCityLayer(layerKey, forceState) {
        // Слой «Мечети» связан напрямую с модулем мечетей
        if (layerKey === 'mosques') {
            if (KN.Mosques) {
                KN.Mosques.toggle(typeof forceState === 'boolean' ? forceState : undefined);
            }
            return;
        }

        const spec = CITY_LAYER_SPECS[layerKey];
        if (!spec || !mapRef) return;

        const nextActive = typeof forceState === 'boolean' ? forceState : !activeCityLayers.has(layerKey);
        const btn = document.querySelector(`[data-city-layer="${layerKey}"]`);

        if (!nextActive) {
            activeCityLayers.delete(layerKey);
            if (layerManagers[layerKey]) {
                mapRef.geoObjects.remove(layerManagers[layerKey]);
            }
            if (btn) btn.classList.remove('active');
            KN.Audio.play('tap');
            return;
        }

        try {
            const items = await fetchCityLayerItems(layerKey);
            if (!items.length) {
                KN.toast(`По слою «${spec.title}» объектов не найдено`);
                return;
            }

            if (layerManagers[layerKey]) {
                mapRef.geoObjects.remove(layerManagers[layerKey]);
            }

            const om = new ymaps.ObjectManager({
                clusterize: true,
                gridSize: 64,
                clusterDisableClickZoom: false
            });
            om.objects.options.set('preset', spec.preset);
            om.clusters.options.set('preset', spec.clusterPreset);

            const features = items.map((item, idx) => {
                const safeTitle = KN.escapeHtml(item.name);
                const safeSub = KN.escapeHtml(item.sub);
                const safeJsName = item.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

                return {
                    type: 'Feature',
                    id: idx + 1,
                    geometry: { type: 'Point', coordinates: [item.lat, item.lng] },
                    properties: {
                        hintContent: item.name,
                        balloonContentHeader: `<strong>${safeTitle}</strong>`,
                        balloonContentBody: `
                            <div style="font-size:12px; color:#64748b; margin-bottom:10px;">${safeSub}</div>
                            <button onclick="KN.Routing.routeFromMeTo(${item.lat}, ${item.lng}, '${safeJsName}')"
                                style="padding:8px 14px; border:none; border-radius:10px; background:linear-gradient(135deg,#10b981,#06b6d4); color:#061311; font-weight:700; cursor:pointer;">
                                Построить маршрут
                            </button>
                        `
                    },
                    options: item.isMetro ? { preset: 'islands#darkBlueRapidTransitIcon' } : undefined
                };
            });

            om.add({ type: 'FeatureCollection', features });
            layerManagers[layerKey] = om;
            mapRef.geoObjects.add(om);
            activeCityLayers.add(layerKey);

            if (btn) btn.classList.add('active');
            KN.Audio.play('success');
            KN.toast(`${spec.title}: ${items.length}`);
        } catch (err) {
            console.warn(`City layer ${layerKey} error:`, err);
            KN.toast('Не удалось загрузить слой — проверь интернет');
        }
    }

    function setMosquesLayerIndicator(isActive) {
        const btn = document.querySelector('[data-city-layer="mosques"]');
        if (btn) btn.classList.toggle('active', Boolean(isActive));
    }

    function init(mapInstance) {
        mapRef = mapInstance;
        loadCachedMosques();
        // Фоновая тихая подгрузка актуальных мечетей с OpenStreetMap, если кэш старый или пустой
        setTimeout(() => {
            syncMosquesFromOSM(false);
        }, 700);
    }

    return {
        init,
        getBaseMosques: () => baseMosques,
        syncMosquesFromOSM,
        toggleCityLayer,
        isCityLayerActive: (k) => activeCityLayers.has(k),
        setMosquesLayerIndicator,
        getLastSyncMeta: () => ({
            count: baseMosques.length,
            updatedAt: lastSyncTimestamp,
            isFallback: lastSyncTimestamp === 0
        })
    };
})();

KN.KAZAN_CENTER = KAZAN_CENTER;
KN.KAABA_COORDS = KAABA_COORDS;
KN.KAZAN_DISTRICTS = KAZAN_DISTRICTS;
KN.detectDistrict = detectDistrict;
KN.getDistrictMeta = getDistrictMeta;
KN.DataLayers = KNDataLayers;
