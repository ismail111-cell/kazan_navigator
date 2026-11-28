// ==================== ЛОКАЛИЗАЦИЯ (RU / TT / EN / AR) ====================
window.KN = window.KN || {};

const LANG = {
    ru: {
        app_title: "Казань Навигатор",
        app_sub: "Карта Казани, маршруты, мечети, рельеф и вело-трекер",
        btn_enter_map: "Открыть карту",
        btn_enter_mosques: "Мечети Казани",
        btn_go: "Поехали",

        dock_map: "Карта",
        dock_mosques: "Мечети",
        dock_route: "Маршрут",
        dock_tracker: "Трекер",
        menu_title: "Меню",

        speed: "Скорость",
        distance: "Дистанция",
        time: "Время",
        total_km: "Всего км",
        kmh: "км/ч",
        km: "км",
        m: "м",
        min: "мин",
        cal: "ккал",

        search_map_placeholder: "Улица, дом, остановка, мечеть...",
        search_mosque_placeholder: "Название мечети, улица, заметка...",

        history: "Статистика",
        settings: "Настройки",
        exit_splash: "Стартовый экран",

        profile: "Профиль",
        map: "Карта и слои",
        interface: "Интерфейс и тема",
        sound: "Звук и навигатор",
        training: "Цели и рекорды",
        weather: "Погода и ветер",
        history_tab: "История и GPX",
        achievements: "Достижения",
        integrations: "Бэкап и экспорт",
        routing: "Маршрут",
        poi_tab: "Мои места (POI)",
        system: "Система и SOS",

        ride_summary: "Итоги поездки",
        elevation: "Профиль высот",
        ascent: "Подъём",
        descent: "Спуск",
        flat: "Ровно",

        mosques_title: "Мечети Казани",
        qibla_title: "Направление Киблы",
        filter_all: "Все",
        filter_unvisited: "Не был",
        filter_visited: "Был",
        filter_favorites: "Избранные",
        filter_custom: "Мои",

        mode_walk: "Пешком",
        mode_bike: "Вело",
        mode_transit: "Транспорт",
        mode_auto: "Авто",

        visited_progress: "Посещено",
        of: "из",
        found: "Найдено",
        sort_nearest: "Сортировка: ближайшие",
        sort_alpha: "Сортировка: А–Я",

        district_all: "Все районы",
        district_vakhitovsky: "Вахитовский",
        district_privolzhsky: "Приволжский",
        district_sovetsky: "Советский",
        district_novosavinovsky: "Ново-Савиновский",
        district_moskovsky: "Московский",
        district_kirovsky: "Кировский",
        district_aviastroitelny: "Авиастроительный",
        district_suburbs: "Пригород"
    },

    tt: {
        app_title: "Казан Навигатор",
        app_sub: "Казан картасы, маршрутлар, мәчетләр, рельеф һәм вело-трекер",
        btn_enter_map: "Картаны ачу",
        btn_enter_mosques: "Казан мәчетләре",
        btn_go: "Киттек",

        dock_map: "Карта",
        dock_mosques: "Мәчетләр",
        dock_route: "Маршрут",
        dock_tracker: "Трекер",
        menu_title: "Меню",

        speed: "Тизлек",
        distance: "Ераклык",
        time: "Вакыт",
        total_km: "Барлыгы км",
        kmh: "км/сәг",
        km: "км",
        m: "м",
        min: "мин",
        cal: "ккал",

        search_map_placeholder: "Урам, йорт, тукталыш, мәчет...",
        search_mosque_placeholder: "Мәчет исеме, урам, язма...",

        history: "Статистика",
        settings: "Көйләүләр",
        exit_splash: "Баш экран",

        profile: "Профиль",
        map: "Карта һәм катламнар",
        interface: "Интерфейс һәм тема",
        sound: "Тавыш һәм навигатор",
        training: "Максат һәм рекордлар",
        weather: "Һава торышы",
        history_tab: "Тарих һәм GPX",
        achievements: "Казанышлар",
        integrations: "Бэкап һәм экспорт",
        routing: "Маршрут",
        poi_tab: "Минем урыннар (POI)",
        system: "Система һәм SOS",

        ride_summary: "Сәфәр нәтиҗәсе",
        elevation: "Биеклек профиле",
        ascent: "Менү",
        descent: "Төшү",
        flat: "Тигез",

        mosques_title: "Казан мәчетләре",
        qibla_title: "Кыйбла юнәлеше",
        filter_all: "Барысы",
        filter_unvisited: "Булмадым",
        filter_visited: "Булдым",
        filter_favorites: "Сайланган",
        filter_custom: "Минеке",

        mode_walk: "Җәяү",
        mode_bike: "Вело",
        mode_transit: "Транспорт",
        mode_auto: "Авто",

        visited_progress: "Булдым",
        of: "/",
        found: "Табылды",
        sort_nearest: "Тәртип: иң якын",
        sort_alpha: "Тәртип: А–Я",

        district_all: "Барлык районнар",
        district_vakhitovsky: "Вахитов",
        district_privolzhsky: "Идел буе",
        district_sovetsky: "Совет",
        district_novosavinovsky: "Яңа Савин",
        district_moskovsky: "Мәскәү",
        district_kirovsky: "Киров",
        district_aviastroitelny: "Авиатөзелеш",
        district_suburbs: "Шәһәр яны"
    },

    en: {
        app_title: "Kazan Navigator",
        app_sub: "Kazan map, routing, mosques, elevation & bike tracker",
        btn_enter_map: "Open Map",
        btn_enter_mosques: "Kazan Mosques",
        btn_go: "Start",

        dock_map: "Map",
        dock_mosques: "Mosques",
        dock_route: "Route",
        dock_tracker: "Tracker",
        menu_title: "Menu",

        speed: "Speed",
        distance: "Distance",
        time: "Time",
        total_km: "Total km",
        kmh: "km/h",
        km: "km",
        m: "m",
        min: "min",
        cal: "kcal",

        search_map_placeholder: "Street, building, bus stop, mosque...",
        search_mosque_placeholder: "Mosque name, street, note...",

        history: "Statistics",
        settings: "Settings",
        exit_splash: "Start screen",

        profile: "Profile",
        map: "Map & Layers",
        interface: "Interface & Theme",
        sound: "Sound & Navigation",
        training: "Goals & Records",
        weather: "Weather & Wind",
        history_tab: "History & GPX",
        achievements: "Achievements",
        integrations: "Backup & Export",
        routing: "Route",
        poi_tab: "My Places (POI)",
        system: "System & SOS",

        ride_summary: "Ride Summary",
        elevation: "Elevation Profile",
        ascent: "Ascent",
        descent: "Descent",
        flat: "Flat",

        mosques_title: "Kazan Mosques",
        qibla_title: "Qibla Direction",
        filter_all: "All",
        filter_unvisited: "Unvisited",
        filter_visited: "Visited",
        filter_favorites: "Favorites",
        filter_custom: "Custom",

        mode_walk: "Walk",
        mode_bike: "Bike",
        mode_transit: "Transit",
        mode_auto: "Drive",

        visited_progress: "Visited",
        of: "of",
        found: "Found",
        sort_nearest: "Sort: nearest",
        sort_alpha: "Sort: A–Z",

        district_all: "All districts",
        district_vakhitovsky: "Vakhitovsky",
        district_privolzhsky: "Privolzhsky",
        district_sovetsky: "Sovetsky",
        district_novosavinovsky: "Novo-Savinovsky",
        district_moskovsky: "Moskovsky",
        district_kirovsky: "Kirovsky",
        district_aviastroitelny: "Aviastroitelny",
        district_suburbs: "Suburbs"
    },

    ar: {
        app_title: "دليل قازان",
        app_sub: "خريطة قازان، المسارات، المساجد، التضاريس وتتبع الدراجة",
        btn_enter_map: "فتح الخريطة",
        btn_enter_mosques: "مساجد قازان",
        btn_go: "انطلق",

        dock_map: "الخريطة",
        dock_mosques: "المساجد",
        dock_route: "مسار",
        dock_tracker: "تتبع",
        menu_title: "القائمة",

        speed: "السرعة",
        distance: "المسافة",
        time: "الوقت",
        total_km: "إجمالي كم",
        kmh: "كم/س",
        km: "كم",
        m: "م",
        min: "دقيقة",
        cal: "سعرة",

        search_map_placeholder: "شارع، مبنى، موقف حافلات، مسجد...",
        search_mosque_placeholder: "اسم المسجد، الشارع، ملاحظة...",

        history: "الإحصائيات",
        settings: "الإعدادات",
        exit_splash: "شاشة البداية",

        profile: "ملفي الشخصي",
        map: "الخريطة والطبقات",
        interface: "الواجهة والمظهر",
        sound: "الصوت والملاحة",
        training: "الأهداف والأرقام",
        weather: "الطقس والرياح",
        history_tab: "السجل و GPX",
        achievements: "الإنجازات",
        integrations: "النسخ الاحتياطي",
        routing: "المسار",
        poi_tab: "أماكني (POI)",
        system: "النظام و SOS",

        ride_summary: "ملخص الرحلة",
        elevation: "ملف الارتفاعات",
        ascent: "صعود",
        descent: "هبوط",
        flat: "مستوٍ",

        mosques_title: "مساجد قازان",
        qibla_title: "اتجاه القبلة",
        filter_all: "الكل",
        filter_unvisited: "لم أزره",
        filter_visited: "زرته",
        filter_favorites: "المفضلة",
        filter_custom: "مضافاتي",

        mode_walk: "مشي",
        mode_bike: "دراجة",
        mode_transit: "مواصلات",
        mode_auto: "سيارة",

        visited_progress: "تمت زيارة",
        of: "من",
        found: "تم العثور على",
        sort_nearest: "الترتيب: الأقرب",
        sort_alpha: "الترتيب: أبجدي",

        district_all: "كل المناطق",
        district_vakhitovsky: "فاخيتوفسكي",
        district_privolzhsky: "بريفولجسكي",
        district_sovetsky: "سوفيتسكي",
        district_novosavinovsky: "نوفو-سافينوفسكي",
        district_moskovsky: "موسكوفسكي",
        district_kirovsky: "كيروفسكي",
        district_aviastroitelny: "أفياسترويتيلني",
        district_suburbs: "الضواحي"
    }
};

let currentLang = 'ru';

function t(key) {
    return (LANG[currentLang] && LANG[currentLang][key]) || (LANG.ru && LANG.ru[key]) || key;
}

function getDistrictLabel(districtId) {
    return t('district_' + districtId);
}

function applyLanguage(langCode) {
    if (langCode && LANG[langCode]) currentLang = langCode;
    document.documentElement.lang = currentLang;
    document.body.classList.toggle('rtl', currentLang === 'ar');

    document.querySelectorAll('[data-lang]').forEach((el) => {
        const key = el.getAttribute('data-lang');
        if (key) el.textContent = t(key);
    });

    document.querySelectorAll('[data-lang-placeholder]').forEach((el) => {
        const key = el.getAttribute('data-lang-placeholder');
        if (key) el.placeholder = t(key);
    });
}

KN.I18n = {
    t,
    getDistrictLabel,
    apply: applyLanguage,
    getLang: () => currentLang
};
