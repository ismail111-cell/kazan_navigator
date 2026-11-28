// ==================== ХРАНИЛИЩЕ (IndexedDB + LS), ЗВУКОВОЙ ДВИЖОК, ДИАЛОГИ И PWA ====================
window.KN = window.KN || {};

// -------------------- ОБЩИЕ УТИЛИТЫ --------------------
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function downloadBlob(content, filename, mimeType = 'application/octet-stream') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

let toastTimer = null;
function showToast(message, duration = 2600) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        el.classList.add('hidden');
    }, duration);
}

KN.escapeHtml = escapeHtml;
KN.downloadBlob = downloadBlob;
KN.toast = showToast;
window.showToast = showToast;

// ==================== 1. НАДЁЖНОЕ ХРАНИЛИЩЕ (IndexedDB + localStorage) ====================
const KNStorage = (() => {
    const DB_NAME = 'KazanNavigatorDB';
    const DB_VERSION = 1;
    const STORE_NAME = 'kv';

    const KNOWN_KEYS = [
        'bike_settings',
        'bike_routes',
        'bike_pois',
        'kazan_mosques_state',
        'kazan_custom_mosques',
        'kazan_mosque_overrides',
        'kazan_osm_mosques_cache',
        'kazan_osm_layers_cache',
        'kazan_weather_cache'
    ];

    let db = null;
    let ready = false;
    const memoryCache = new Map();

    function openDB() {
        return new Promise((resolve) => {
            if (!('indexedDB' in window)) {
                resolve(null);
                return;
            }
            try {
                const req = indexedDB.open(DB_NAME, DB_VERSION);
                req.onupgradeneeded = (e) => {
                    const database = e.target.result;
                    if (!database.objectStoreNames.contains(STORE_NAME)) {
                        database.createObjectStore(STORE_NAME);
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
            } catch (e) {
                resolve(null);
            }
        });
    }

    function idbGetAll(database) {
        return new Promise((resolve) => {
            if (!database) return resolve({});
            try {
                const tx = database.transaction(STORE_NAME, 'readonly');
                const store = tx.objectStore(STORE_NAME);
                const result = {};
                const cursorReq = store.openCursor();
                cursorReq.onsuccess = (e) => {
                    const cursor = e.target.result;
                    if (cursor) {
                        result[cursor.key] = cursor.value;
                        cursor.continue();
                    } else {
                        resolve(result);
                    }
                };
                cursorReq.onerror = () => resolve(result);
            } catch (e) {
                resolve({});
            }
        });
    }

    function idbPut(key, value) {
        if (!db) return Promise.resolve();
        return new Promise((resolve) => {
            try {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(value, key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            } catch (e) {
                resolve();
            }
        });
    }

    function idbDelete(key) {
        if (!db) return Promise.resolve();
        return new Promise((resolve) => {
            try {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).delete(key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            } catch (e) {
                resolve();
            }
        });
    }

    function idbClear() {
        if (!db) return Promise.resolve();
        return new Promise((resolve) => {
            try {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).clear();
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            } catch (e) {
                resolve();
            }
        });
    }

    function safeLSGet(key) {
        try {
            const raw = localStorage.getItem(key);
            return raw !== null ? JSON.parse(raw) : undefined;
        } catch (e) {
            return undefined;
        }
    }

    function safeLSSet(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) {
            return false;
        }
    }

    async function init() {
        if (ready) return;
        db = await openDB();
        const idbData = await idbGetAll(db);

        // Сливаем IndexedDB и localStorage:
        // если запись есть в IDB — она приоритетнее (iOS реже чистит IDB),
        // если есть только в localStorage — переносим в IDB
        const allKeys = new Set([...KNOWN_KEYS, ...Object.keys(idbData)]);
        for (const key of allKeys) {
            const hasIdb = Object.prototype.hasOwnProperty.call(idbData, key);
            const lsVal = safeLSGet(key);

            if (hasIdb) {
                memoryCache.set(key, idbData[key]);
                if (lsVal === undefined) {
                    safeLSSet(key, idbData[key]);
                }
            } else if (lsVal !== undefined) {
                memoryCache.set(key, lsVal);
                idbPut(key, lsVal);
            }
        }

        // Просим браузер сделать хранилище постоянным (если поддерживается)
        if (navigator.storage && navigator.storage.persist) {
            navigator.storage.persist().catch(() => {});
        }

        ready = true;
    }

    function get(key, fallback = null) {
        if (memoryCache.has(key)) {
            const val = memoryCache.get(key);
            return val !== undefined && val !== null ? val : fallback;
        }
        const lsVal = safeLSGet(key);
        if (lsVal !== undefined && lsVal !== null) {
            memoryCache.set(key, lsVal);
            return lsVal;
        }
        return fallback;
    }

    function set(key, value) {
        memoryCache.set(key, value);
        safeLSSet(key, value);
        idbPut(key, value);
    }

    function remove(key) {
        memoryCache.delete(key);
        try { localStorage.removeItem(key); } catch (e) {}
        idbDelete(key);
    }

    async function clearAll() {
        memoryCache.clear();
        try { localStorage.clear(); } catch (e) {}
        await idbClear();
    }

    // Проверка режима инкогнито / встроенного WebView мессенджеров
    async function detectStorageRisk() {
        const ua = navigator.userAgent || '';
        const isInAppWebView = /Telegram|Instagram|FBAN|FBAV|VKClient|WhatsApp|Line\//i.test(ua);

        let lsWorks = true;
        try {
            localStorage.setItem('__kn_probe__', '1');
            localStorage.removeItem('__kn_probe__');
        } catch (e) {
            lsWorks = false;
        }

        let isLowQuotaPrivate = false;
        if (navigator.storage && navigator.storage.estimate) {
            try {
                const est = await navigator.storage.estimate();
                // В приватном режиме Chrome/Edge квота обычно сильно урезана (< 150 МБ)
                if (est && typeof est.quota === 'number' && est.quota > 0 && est.quota < 150 * 1024 * 1024) {
                    isLowQuotaPrivate = true;
                }
            } catch (e) {}
        }

        if (!lsWorks) {
            return {
                risky: true,
                reason: 'Хранилище браузера заблокировано: отметки и настройки не сохранятся.'
            };
        }
        if (isInAppWebView) {
            return {
                risky: true,
                reason: 'Открыто внутри мессенджера: открой ссылку в Chrome или Safari, чтобы сохранения не пропадали и работал режим приложения.'
            };
        }
        if (isLowQuotaPrivate) {
            return {
                risky: true,
                reason: 'Похоже на режим инкогнито: браузер очистит отметки мечетей после закрытия вкладки.'
            };
        }
        return { risky: false, reason: '' };
    }

    return {
        init,
        get,
        set,
        remove,
        clearAll,
        detectStorageRisk,
        isReady: () => ready
    };
})();

KN.Storage = KNStorage;

// ==================== 2. ПРЕМИАЛЬНЫЙ ЗВУКОВОЙ ДВИЖОК (Web Audio API) ====================
const KNAudio = (() => {
    let ctx = null;
    let cfg = {
        soundEnabled: true,     // общий мастер-переключатель звука
        soundTheme: 'crystal',  // crystal | warm | minimal
        uiSounds: true,         // мягкие отклики интерфейса и отметок
        navPromptMode: 'chime', // off | chime | voice
        qiblaSound: true,       // аккорд при точном наведении на Киблу
        volume: 0.35,           // 0..1
        vibration: true
    };

    function ensureContext() {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!ctx) {
            ctx = new AudioCtx();
        }
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        return ctx;
    }

    // Автоматическая разблокировка аудио после первого касания пользователя
    const unlockOnce = () => {
        ensureContext();
        window.removeEventListener('pointerdown', unlockOnce);
        window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });

    function configure(partial) {
        if (!partial || typeof partial !== 'object') return;
        cfg = { ...cfg, ...partial };
    }

    function vibrate(pattern) {
        if (!cfg.vibration || !navigator.vibrate) return;
        try { navigator.vibrate(pattern); } catch (e) {}
    }

    // Синтез одной ноты с мягкой огибающей (без щелчков)
    function playTone(ac, {
        freq = 523.25,
        startOffset = 0,
        duration = 0.22,
        type = 'sine',
        gainPeak = 0.25,
        overtone = 0,
        filterFreq = 0
    }) {
        const now = ac.currentTime + startOffset;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);

        let destinationNode = gain;
        if (filterFreq > 0) {
            const filter = ac.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(filterFreq, now);
            osc.connect(filter);
            filter.connect(gain);
        } else {
            osc.connect(gain);
        }

        const vol = Math.max(0.001, gainPeak * cfg.volume);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(vol, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        destinationNode.connect(ac.destination);
        osc.start(now);
        osc.stop(now + duration + 0.02);

        // Мягкий гармонический обертон для «стеклянного» эффекта
        if (overtone > 0) {
            const osc2 = ac.createOscillator();
            const g2 = ac.createGain();
            osc2.type = 'sine';
            osc2.frequency.setValueAtTime(freq * overtone, now);
            g2.gain.setValueAtTime(0.0001, now);
            g2.gain.linearRampToValueAtTime(vol * 0.28, now + 0.008);
            g2.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.65);
            osc2.connect(g2);
            g2.connect(ac.destination);
            osc2.start(now);
            osc2.stop(now + duration + 0.02);
        }
    }

    const THEMES = {
        crystal: {
            tap: [{ freq: 740, duration: 0.06, type: 'sine', gainPeak: 0.16, overtone: 2 }],
            success: [
                { freq: 587.33, startOffset: 0, duration: 0.18, gainPeak: 0.26, overtone: 2 },
                { freq: 880.0, startOffset: 0.08, duration: 0.3, gainPeak: 0.28, overtone: 2 }
            ],
            turn: [
                { freq: 659.25, startOffset: 0, duration: 0.14, gainPeak: 0.3, overtone: 2 },
                { freq: 987.77, startOffset: 0.11, duration: 0.22, gainPeak: 0.28, overtone: 2 }
            ],
            arrival: [
                { freq: 523.25, startOffset: 0, duration: 0.22, gainPeak: 0.28, overtone: 2 },
                { freq: 659.25, startOffset: 0.11, duration: 0.24, gainPeak: 0.28, overtone: 2 },
                { freq: 783.99, startOffset: 0.22, duration: 0.36, gainPeak: 0.3, overtone: 2 }
            ],
            qibla: [
                { freq: 528.0, startOffset: 0, duration: 0.32, gainPeak: 0.22, overtone: 1.5 },
                { freq: 792.0, startOffset: 0.09, duration: 0.42, gainPeak: 0.2, overtone: 2 }
            ],
            start: [
                { freq: 440, startOffset: 0, duration: 0.14, gainPeak: 0.24, overtone: 2 },
                { freq: 659.25, startOffset: 0.09, duration: 0.22, gainPeak: 0.26, overtone: 2 }
            ],
            stop: [
                { freq: 587.33, startOffset: 0, duration: 0.16, gainPeak: 0.22 },
                { freq: 440, startOffset: 0.1, duration: 0.24, gainPeak: 0.2 }
            ],
            achievement: [
                { freq: 523.25, startOffset: 0, duration: 0.16, gainPeak: 0.28, overtone: 2 },
                { freq: 659.25, startOffset: 0.09, duration: 0.16, gainPeak: 0.28, overtone: 2 },
                { freq: 783.99, startOffset: 0.18, duration: 0.18, gainPeak: 0.28, overtone: 2 },
                { freq: 1046.5, startOffset: 0.27, duration: 0.42, gainPeak: 0.32, overtone: 2 }
            ],
            alert: [
                { freq: 440, startOffset: 0, duration: 0.16, type: 'triangle', gainPeak: 0.3 },
                { freq: 392, startOffset: 0.15, duration: 0.2, type: 'triangle', gainPeak: 0.28 }
            ]
        },

        warm: {
            tap: [{ freq: 392, duration: 0.07, type: 'triangle', gainPeak: 0.2, filterFreq: 950 }],
            success: [
                { freq: 392.0, startOffset: 0, duration: 0.18, type: 'triangle', gainPeak: 0.3, filterFreq: 1200 },
                { freq: 523.25, startOffset: 0.09, duration: 0.28, type: 'triangle', gainPeak: 0.32, filterFreq: 1300 }
            ],
            turn: [
                { freq: 440.0, startOffset: 0, duration: 0.15, type: 'triangle', gainPeak: 0.32, filterFreq: 1100 },
                { freq: 587.33, startOffset: 0.12, duration: 0.22, type: 'triangle', gainPeak: 0.3, filterFreq: 1200 }
            ],
            arrival: [
                { freq: 349.23, startOffset: 0, duration: 0.2, type: 'triangle', gainPeak: 0.3, filterFreq: 1100 },
                { freq: 440.0, startOffset: 0.11, duration: 0.22, type: 'triangle', gainPeak: 0.3, filterFreq: 1200 },
                { freq: 523.25, startOffset: 0.22, duration: 0.36, type: 'triangle', gainPeak: 0.32, filterFreq: 1400 }
            ],
            qibla: [
                { freq: 396.0, startOffset: 0, duration: 0.35, type: 'sine', gainPeak: 0.25, filterFreq: 1000 },
                { freq: 594.0, startOffset: 0.1, duration: 0.45, type: 'sine', gainPeak: 0.22, filterFreq: 1200 }
            ],
            start: [
                { freq: 329.63, startOffset: 0, duration: 0.15, type: 'triangle', gainPeak: 0.28, filterFreq: 1000 },
                { freq: 440.0, startOffset: 0.1, duration: 0.22, type: 'triangle', gainPeak: 0.28, filterFreq: 1200 }
            ],
            stop: [
                { freq: 440.0, startOffset: 0, duration: 0.16, type: 'triangle', gainPeak: 0.25, filterFreq: 1000 },
                { freq: 329.63, startOffset: 0.11, duration: 0.24, type: 'triangle', gainPeak: 0.24, filterFreq: 900 }
            ],
            achievement: [
                { freq: 392.0, startOffset: 0, duration: 0.16, type: 'triangle', gainPeak: 0.3, filterFreq: 1200 },
                { freq: 493.88, startOffset: 0.09, duration: 0.16, type: 'triangle', gainPeak: 0.3, filterFreq: 1200 },
                { freq: 587.33, startOffset: 0.18, duration: 0.32, type: 'triangle', gainPeak: 0.34, filterFreq: 1500 }
            ],
            alert: [
                { freq: 330, startOffset: 0, duration: 0.16, type: 'triangle', gainPeak: 0.3, filterFreq: 900 },
                { freq: 293.66, startOffset: 0.15, duration: 0.22, type: 'triangle', gainPeak: 0.28, filterFreq: 850 }
            ]
        },

        minimal: {
            tap: [{ freq: 920, duration: 0.032, type: 'sine', gainPeak: 0.14 }],
            success: [
                { freq: 720, startOffset: 0, duration: 0.06, type: 'sine', gainPeak: 0.2 },
                { freq: 1080, startOffset: 0.06, duration: 0.09, type: 'sine', gainPeak: 0.22 }
            ],
            turn: [
                { freq: 880, startOffset: 0, duration: 0.07, type: 'sine', gainPeak: 0.24 },
                { freq: 880, startOffset: 0.1, duration: 0.07, type: 'sine', gainPeak: 0.24 }
            ],
            arrival: [
                { freq: 740, startOffset: 0, duration: 0.08, type: 'sine', gainPeak: 0.22 },
                { freq: 1110, startOffset: 0.09, duration: 0.14, type: 'sine', gainPeak: 0.24 }
            ],
            qibla: [
                { freq: 660, startOffset: 0, duration: 0.12, type: 'sine', gainPeak: 0.18 }
            ],
            start: [{ freq: 780, startOffset: 0, duration: 0.08, type: 'sine', gainPeak: 0.22 }],
            stop: [{ freq: 520, startOffset: 0, duration: 0.09, type: 'sine', gainPeak: 0.2 }],
            achievement: [
                { freq: 660, startOffset: 0, duration: 0.07, type: 'sine', gainPeak: 0.22 },
                { freq: 990, startOffset: 0.08, duration: 0.14, type: 'sine', gainPeak: 0.24 }
            ],
            alert: [{ freq: 480, startOffset: 0, duration: 0.12, type: 'sine', gainPeak: 0.26 }]
        }
    };

    function play(eventType, forceTheme = null) {
        // Проверка разрешений для каждого типа событий
        if (!forceTheme) {
            if (!cfg.soundEnabled) return;
            if (eventType === 'qibla' && !cfg.qiblaSound) return;
            if ((eventType === 'turn' || eventType === 'arrival') && cfg.navPromptMode === 'off') return;
            if ((eventType === 'tap' || eventType === 'success' || eventType === 'start' || eventType === 'stop' || eventType === 'achievement') && !cfg.uiSounds) return;
        }

        const ac = ensureContext();
        if (!ac) return;

        const themeKey = forceTheme || cfg.soundTheme || 'crystal';
        const palette = THEMES[themeKey] || THEMES.crystal;
        const notes = palette[eventType] || palette.tap;

        notes.forEach((n) => playTone(ac, n));

        if (eventType === 'success' || eventType === 'achievement') vibrate(30);
        else if (eventType === 'turn') vibrate([35, 45, 35]);
        else if (eventType === 'qibla') vibrate(25);
    }

    function speak(text, isNavInstruction = false) {
        if (!cfg.soundEnabled) return;
        if (isNavInstruction && cfg.navPromptMode !== 'voice') return;
        if (!isNavInstruction && cfg.navPromptMode !== 'voice') return;
        if (!('speechSynthesis' in window) || !text) return;

        try {
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(text);
            const lang = KN.I18n ? KN.I18n.getLang() : 'ru';
            u.lang = lang === 'en' ? 'en-US' : lang === 'ar' ? 'ar-SA' : 'ru-RU';
            u.rate = 0.98;
            u.volume = Math.min(1, Math.max(0.2, cfg.volume + 0.45));
            window.speechSynthesis.speak(u);
        } catch (e) {}
    }

    // Умный вызов для навигатора: сам решает — промолчать, сыграть сигнал или сказать голосом
    function notifyManeuver(text, isArrival = false) {
        if (!cfg.soundEnabled || cfg.navPromptMode === 'off') return;
        play(isArrival ? 'arrival' : 'turn');
        if (cfg.navPromptMode === 'voice' && text) {
            setTimeout(() => speak(text, true), 260);
        }
    }

    function playTest(themeKey = null) {
        const prev = cfg.soundEnabled;
        cfg.soundEnabled = true;
        play('turn', themeKey || cfg.soundTheme);
        cfg.soundEnabled = prev;
    }

    return {
        configure,
        play,
        speak,
        notifyManeuver,
        playTest,
        vibrate,
        getConfig: () => ({ ...cfg })
    };
})();

KN.Audio = KNAudio;

// ==================== 3. КАСТОМНЫЕ МОДАЛЬНЫЕ ДИАЛОГИ (ВМЕСТО ALERT / CONFIRM / PROMPT) ====================
const KNDialog = (() => {
    let activeResolver = null;

    function open({ title = '', message = '', showInput = false, defaultValue = '', placeholder = '', buttons = [] }) {
        return new Promise((resolve) => {
            const modal = document.getElementById('custom-dialog-modal');
            const titleEl = document.getElementById('dialog-title');
            const msgEl = document.getElementById('dialog-message');
            const inputEl = document.getElementById('dialog-input');
            const btnsEl = document.getElementById('dialog-buttons');

            if (!modal || !titleEl || !msgEl || !inputEl || !btnsEl) {
                resolve(showInput ? null : false);
                return;
            }

            if (activeResolver) activeResolver(showInput ? null : false);
            activeResolver = resolve;

            titleEl.textContent = title;
            msgEl.textContent = message;
            msgEl.classList.toggle('hidden', !message);

            inputEl.classList.toggle('hidden', !showInput);
            inputEl.value = defaultValue;
            inputEl.placeholder = placeholder;

            btnsEl.innerHTML = '';

            const finish = (val) => {
                modal.classList.add('hidden');
                document.removeEventListener('keydown', onKey);
                const r = activeResolver;
                activeResolver = null;
                if (r) r(val);
            };

            const onKey = (e) => {
                if (e.key === 'Escape') {
                    finish(showInput ? null : false);
                } else if (e.key === 'Enter' && showInput) {
                    finish(inputEl.value);
                }
            };
            document.addEventListener('keydown', onKey);

            buttons.forEach((b) => {
                const btn = document.createElement('button');
                btn.className = b.className || 'btn-secondary flex-1';
                btn.textContent = b.label;
                btn.onclick = () => {
                    const val = typeof b.value === 'function' ? b.value(inputEl.value) : b.value;
                    finish(val);
                };
                btnsEl.appendChild(btn);
            });

            modal.classList.remove('hidden');
            if (showInput) {
                setTimeout(() => {
                    inputEl.focus();
                    inputEl.select();
                }, 40);
            }
        });
    }

    function alertDialog(title, message) {
        return open({
            title,
            message,
            buttons: [{ label: 'Понятно', className: 'btn-primary flex-1', value: true }]
        });
    }

    function confirmDialog(title, message, { confirmText = 'Подтвердить', cancelText = 'Отмена', danger = false } = {}) {
        return open({
            title,
            message,
            buttons: [
                { label: cancelText, className: 'btn-ghost flex-1', value: false },
                {
                    label: confirmText,
                    className: danger ? 'btn-secondary danger-soft flex-1' : 'btn-primary flex-1',
                    value: true
                }
            ]
        });
    }

    function promptDialog(title, message, defaultValue = '', placeholder = '') {
        return open({
            title,
            message,
            showInput: true,
            defaultValue,
            placeholder,
            buttons: [
                { label: 'Отмена', className: 'btn-ghost flex-1', value: null },
                { label: 'Сохранить', className: 'btn-primary flex-1', value: (v) => v }
            ]
        });
    }

    return {
        alert: alertDialog,
        confirm: confirmDialog,
        prompt: promptDialog
    };
})();

KN.Dialog = KNDialog;

// ==================== 4. PWA (SERVICE WORKER + УСТАНОВКА + PNG ДЛЯ iOS) ====================
const KNPWA = (() => {
    let deferredPrompt = null;

    function init() {
        // Регистрация Service Worker
        if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
            navigator.serviceWorker.register('./sw.js').catch((err) => {
                console.warn('SW register warning:', err);
            });
        }

        // Перехватываем нативное приглашение установки PWA на Android / ПК
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredPrompt = e;
        });

        // Генерируем PNG-иконку 180x180 из icon.svg для корректного ярлыка на iOS
        generateApplePngIcon();
    }

    function generateApplePngIcon() {
        const link = document.getElementById('apple-touch-icon-link');
        if (!link) return;
        const img = new Image();
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 180;
                canvas.height = 180;
                const c = canvas.getContext('2d');
                c.drawImage(img, 0, 0, 180, 180);
                link.href = canvas.toDataURL('image/png');
            } catch (e) {}
        };
        img.src = './icon.svg';
    }

    function isStandalone() {
        return (
            window.matchMedia('(display-mode: standalone)').matches ||
            window.navigator.standalone === true
        );
    }

    function canInstall() {
        return Boolean(deferredPrompt) && !isStandalone();
    }

    async function promptInstall() {
        if (!deferredPrompt) {
            await KN.Dialog.alert(
                'Установка как приложение',
                'Чтобы программа открывалась на весь экран без строки браузера:\n\n• Android (Chrome): меню «⋮» → «Установить приложение».\n• iPhone (Safari): кнопка «Поделиться» → «На экран «Домой»».\n\nВажно: открывай именно в Chrome или Safari, а не внутри Telegram.'
            );
            return false;
        }
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        return choice && choice.outcome === 'accepted';
    }

    return {
        init,
        isStandalone,
        canInstall,
        promptInstall
    };
})();

KN.PWA = KNPWA;
document.addEventListener('DOMContentLoaded', () => KNPWA.init());
