// ==================== КОНСТАНТЫ КАЗАНИ И КИБЛЫ ====================
const KAZAN_CENTER = [55.7961, 49.1064];
const KAABA_COORDS = [21.422487, 39.826206];

// ==================== 7 РАЙОНОВ КАЗАНИ + ПРИГОРОД ====================
const KAZAN_DISTRICTS = [
    {
        id: 'vakhitovsky',
        color: '#f59e0b',
        fillColor: 'rgba(245, 158, 11, 0.16)',
        center: [55.7860, 49.1180],
        zoom: 13,
        polygon: [
            [55.8055, 49.0920],
            [55.8072, 49.1185],
            [55.8045, 49.1460],
            [55.7955, 49.1560],
            [55.7810, 49.1540],
            [55.7685, 49.1415],
            [55.7600, 49.1240],
            [55.7585, 49.0920],
            [55.7760, 49.0830],
            [55.7935, 49.0870],
            [55.8055, 49.0920]
        ]
    },
    {
        id: 'privolzhsky',
        color: '#10b981',
        fillColor: 'rgba(16, 185, 129, 0.15)',
        center: [55.7440, 49.1760],
        zoom: 12,
        polygon: [
            [55.7685, 49.1415],
            [55.7715, 49.1750],
            [55.7610, 49.2180],
            [55.7460, 49.2420],
            [55.7240, 49.2350],
            [55.7080, 49.1980],
            [55.7060, 49.1400],
            [55.7140, 49.0950],
            [55.7585, 49.0920],
            [55.7600, 49.1240],
            [55.7685, 49.1415]
        ]
    },
    {
        id: 'sovetsky',
        color: '#3b82f6',
        fillColor: 'rgba(59, 130, 246, 0.15)',
        center: [55.7860, 49.2120],
        zoom: 12,
        polygon: [
            [55.8165, 49.1680],
            [55.8260, 49.2180],
            [55.8140, 49.2620],
            [55.7760, 49.2660],
            [55.7460, 49.2420],
            [55.7610, 49.2180],
            [55.7715, 49.1750],
            [55.7810, 49.1540],
            [55.7955, 49.1560],
            [55.8045, 49.1460],
            [55.8165, 49.1680]
        ]
    },
    {
        id: 'novosavinovsky',
        color: '#06b6d4',
        fillColor: 'rgba(6, 182, 212, 0.16)',
        center: [55.8280, 49.1340],
        zoom: 13,
        polygon: [
            [55.8445, 49.1040],
            [55.8475, 49.1520],
            [55.8380, 49.1760],
            [55.8165, 49.1680],
            [55.8072, 49.1185],
            [55.8120, 49.0980],
            [55.8445, 49.1040]
        ]
    },
    {
        id: 'moskovsky',
        color: '#a855f7',
        fillColor: 'rgba(168, 85, 247, 0.16)',
        center: [55.8320, 49.0680],
        zoom: 13,
        polygon: [
            [55.8530, 49.0180],
            [55.8545, 49.0760],
            [55.8445, 49.1040],
            [55.8120, 49.0980],
            [55.8165, 49.0620],
            [55.8295, 49.0280],
            [55.8530, 49.0180]
        ]
    },
    {
        id: 'kirovsky',
        color: '#ec4899',
        fillColor: 'rgba(236, 72, 153, 0.15)',
        center: [55.8080, 49.0480],
        zoom: 12,
        polygon: [
            [55.8295, 49.0280],
            [55.8165, 49.0620],
            [55.8120, 49.0980],
            [55.8055, 49.0920],
            [55.7920, 49.0740],
            [55.7880, 49.0100],
            [55.7970, 48.9580],
            [55.8220, 48.9620],
            [55.8295, 49.0280]
        ]
    },
    {
        id: 'aviastroitelny',
        color: '#f97316',
        fillColor: 'rgba(249, 115, 22, 0.15)',
        center: [55.8690, 49.0920],
        zoom: 12,
        polygon: [
            [55.9090, 49.0480],
            [55.9120, 49.1260],
            [55.8750, 49.1460],
            [55.8475, 49.1520],
            [55.8445, 49.1040],
            [55.8545, 49.0760],
            [55.8530, 49.0350],
            [55.9090, 49.0480]
        ]
    },
    {
        id: 'suburbs',
        color: '#22c55e',
        fillColor: 'rgba(34, 197, 94, 0.08)',
        center: [55.8050, 49.1900],
        zoom: 11,
        polygon: [
            [55.9250, 48.8700],
            [55.9280, 49.3300],
            [55.6850, 49.3300],
            [55.6850, 48.8700],
            [55.9250, 48.8700]
        ]
    }
];

function getDistrictMeta(districtId) {
    return KAZAN_DISTRICTS.find((d) => d.id === districtId) || KAZAN_DISTRICTS[0];
}

// ==================== БАЗА МЕЧЕТЕЙ КАЗАНИ И ПРИГОРОДОВ ====================
const KAZAN_MOSQUES = [
    // --- ВАХИТОВСКИЙ РАЙОН ---
    { id: 'm_kul_sharif', name: 'Мечеть Кул-Шариф', address: 'Территория Кремля, 13', district: 'vakhitovsky', lat: 55.7983, lng: 49.1052 },
    { id: 'm_marjani', name: 'Мечеть аль-Марджани', address: 'ул. Каюма Насыри, 17', district: 'vakhitovsky', lat: 55.7798, lng: 49.1180 },
    { id: 'm_apanaev', name: 'Апанаевская мечеть', address: 'ул. Каюма Насыри, 27', district: 'vakhitovsky', lat: 55.7779, lng: 49.1188 },
    { id: 'm_galeev', name: 'Галеевская мечеть', address: 'ул. Габдуллы Тукая, 40', district: 'vakhitovsky', lat: 55.7832, lng: 49.1145 },
    { id: 'm_nurulla', name: 'Мечеть Нурулла', address: 'ул. Московская, 74', district: 'vakhitovsky', lat: 55.7868, lng: 49.1132 },
    { id: 'm_sultanov', name: 'Султановская мечеть', address: 'ул. Габдуллы Тукая, 14', district: 'vakhitovsky', lat: 55.7866, lng: 49.1102 },
    { id: 'm_golubaya', name: 'Голубая мечеть (Зәңгәр мәчет)', address: 'ул. Сары Садыковой, 8', district: 'vakhitovsky', lat: 55.7803, lng: 49.1135 },
    { id: 'm_burnaev', name: 'Бурнаевская мечеть', address: 'ул. Ахтямова, 7', district: 'vakhitovsky', lat: 55.7734, lng: 49.1128 },
    { id: 'm_azimov', name: 'Азимовская мечеть', address: 'ул. Фаткуллина, 15', district: 'vakhitovsky', lat: 55.7689, lng: 49.1147 },
    { id: 'm_zakabannaya', name: 'Закабанная мечеть', address: 'ул. Хади Такташа, 26', district: 'vakhitovsky', lat: 55.7746, lng: 49.1292 },
    { id: 'm_iske_tash', name: 'Мечеть Иске-Таш', address: 'ул. Мазита Гафури, 34А', district: 'vakhitovsky', lat: 55.7687, lng: 49.1058 },
    { id: 'm_rozovaya', name: 'Розовая мечеть (Ал мәчет)', address: 'ул. Мазита Гафури, 67', district: 'vakhitovsky', lat: 55.7662, lng: 49.1023 },
    { id: 'm_belaya', name: 'Белая мечеть (Ак мәчет)', address: 'ул. Кызыл Татарстан, 20', district: 'vakhitovsky', lat: 55.7702, lng: 49.0975 },

    // --- ПРИВОЛЖСКИЙ РАЙОН ---
    { id: 'm_rizvan', name: 'Мечеть Ризван', address: 'ул. Хусаина Мавлютова, 48А', district: 'privolzhsky', lat: 55.7448, lng: 49.1932 },
    { id: 'm_huzayfa', name: 'Мечеть Хузайфа ибн аль-Ямани', address: 'ул. Юлиуса Фучика, 52Б', district: 'privolzhsky', lat: 55.7478, lng: 49.2119 },
    { id: 'm_altan', name: 'Мечеть Алтан (Габдрахима Утыз-Имяни)', address: 'ул. Дубравная, 2В', district: 'privolzhsky', lat: 55.7361, lng: 49.2138 },
    { id: 'm_ikhlas_rii', name: 'Мечеть аль-Ихлас (при РИИ)', address: 'ул. Газовая, 19', district: 'privolzhsky', lat: 55.7665, lng: 49.1462 },
    { id: 'm_omet', name: 'Мечеть Өмет (Аметьево)', address: 'ул. Дачная, 3А', district: 'privolzhsky', lat: 55.7675, lng: 49.1665 },
    { id: 'm_shamil', name: 'Мечеть Шамиль', address: 'ул. Борисковская, 64', district: 'privolzhsky', lat: 55.7364, lng: 49.1319 },
    { id: 'm_gadel', name: 'Мечеть Гадель', address: 'Оренбургский проезд, 193', district: 'privolzhsky', lat: 55.7345, lng: 49.1740 },
    { id: 'm_salikhzyan', name: 'Мечеть Салихзян', address: 'ул. Бестужева, 66А', district: 'privolzhsky', lat: 55.7490, lng: 49.1725 },
    { id: 'm_barakat_rkb', name: 'Мечеть Бәрәкәт (при РКБ)', address: 'Оренбургский тракт, 138', district: 'privolzhsky', lat: 55.7248, lng: 49.1806 },
    { id: 'm_otary', name: 'Мечеть Фәргать (Отары)', address: 'ул. Поперечно-Отарская, 2А', district: 'privolzhsky', lat: 55.7165, lng: 49.1082 },

    // --- СОВЕТСКИЙ РАЙОН ---
    { id: 'm_gaila', name: 'Мечеть Гаилә', address: 'ул. Джаудата Файзи, 2', district: 'sovetsky', lat: 55.7768, lng: 49.2368 },
    { id: 'm_madina', name: 'Мечеть Мадина', address: 'ул. Курчатова, 4А', district: 'sovetsky', lat: 55.7782, lng: 49.1904 },
    { id: 'm_salyakh', name: 'Мечеть Салях', address: 'Мамадышский тракт, 18', district: 'sovetsky', lat: 55.7885, lng: 49.2339 },
    { id: 'm_islam_vyaz', name: 'Мечеть Ислам', address: 'ул. Вяземская, 28', district: 'sovetsky', lat: 55.7867, lng: 49.1984 },
    { id: 'm_dinislam', name: 'Мечеть Динислам', address: 'ул. Чишмяле, 17А', district: 'sovetsky', lat: 55.7582, lng: 49.2259 },
    { id: 'm_nur_islam_big', name: 'Мечеть Нур-Ислам', address: 'ул. Мусы Бигиева, 36', district: 'sovetsky', lat: 55.7681, lng: 49.2420 },
    { id: 'm_rauza', name: 'Мечеть Рауза', address: 'ул. Сеченова, 21', district: 'sovetsky', lat: 55.7995, lng: 49.1774 },
    { id: 'm_bilyal', name: 'Мечеть Билял', address: 'ул. Иртышская, 28', district: 'sovetsky', lat: 55.7734, lng: 49.2572 },

    // --- НОВО-САВИНОВСКИЙ РАЙОН ---
    { id: 'm_kazan_nury', name: 'Мечеть Казан Нуры', address: 'пр. Фатыха Амирхана, 3', district: 'novosavinovsky', lat: 55.8229, lng: 49.1342 },
    { id: 'm_bulgar', name: 'Мечеть Булгар', address: 'ул. Мусина, 10', district: 'novosavinovsky', lat: 55.8331, lng: 49.1382 },

    // --- МОСКОВСКИЙ РАЙОН ---
    { id: 'm_yardem', name: 'Мечеть Ярдэм', address: 'ул. Серова, 4А', district: 'moskovsky', lat: 55.8295, lng: 49.0762 },
    { id: 'm_ikhlas_dek', name: 'Мечеть аль-Ихлас (Декабристов)', address: 'ул. Декабристов, 111', district: 'moskovsky', lat: 55.8245, lng: 49.0915 },
    { id: 'm_ramazan', name: 'Мечеть Рамазан', address: 'ул. Окольная, 25Б', district: 'moskovsky', lat: 55.8260, lng: 49.0512 },
    { id: 'm_suleyman', name: 'Мечеть Сулейман', address: 'ул. Ютазинская, 8А (Левченко)', district: 'moskovsky', lat: 55.8442, lng: 49.0268 },

    // --- КИРОВСКИЙ РАЙОН ---
    { id: 'm_bishbalta', name: 'Мечеть Бишбалта', address: 'ул. Клары Цеткин, 14', district: 'kirovsky', lat: 55.8005, lng: 49.0642 },
    { id: 'm_barudi', name: 'Мечеть Баруди', address: 'ул. Поперечно-Базарная, 44', district: 'kirovsky', lat: 55.8142, lng: 49.0680 },
    { id: 'm_radzhab', name: 'Мечеть Раджаб', address: 'ул. Энгельса, 20/39', district: 'kirovsky', lat: 55.8091, lng: 49.0647 },
    { id: 'm_maulid', name: 'Мечеть Маулид (Аракчино)', address: 'ул. Селянская, 23', district: 'kirovsky', lat: 55.8030, lng: 48.9675 },

    // --- АВИАСТРОИТЕЛЬНЫЙ РАЙОН ---
    { id: 'm_rakhmatulla', name: 'Мечеть Рахматулла', address: 'ул. Симонова, 2', district: 'aviastroitelny', lat: 55.8555, lng: 49.0882 },
    { id: 'm_mirgaziyan', name: 'Мечеть Миргазиян', address: 'ул. Дементьева, 39А', district: 'aviastroitelny', lat: 55.8645, lng: 49.1045 },
    { id: 'm_nurly_sev', name: 'Мечеть Нурлы (Северный)', address: 'ул. Чапаева, 26', district: 'aviastroitelny', lat: 55.8698, lng: 49.0852 },
    { id: 'm_suhaya_reka', name: 'Мечеть Сухая Река', address: 'ул. Песочная, 15', district: 'aviastroitelny', lat: 55.8825, lng: 49.0875 },
    { id: 'm_borisogleb', name: 'Мечеть Борисоглебское (Нур)', address: 'ул. Шоссейная, 35', district: 'aviastroitelny', lat: 55.8950, lng: 49.0825 },
    { id: 'm_kadyshevo', name: 'Мечеть Кадышево', address: 'ул. Калинина, 2А', district: 'aviastroitelny', lat: 55.9065, lng: 49.0920 },

    // --- ПРИГОРОД КАЗАНИ (Салмачи, Куюки, Дербышки, Царицыно, Осиново и др.) ---
    { id: 'm_salmachi', name: 'Мечеть Нурислам (Салмачи)', address: 'пос. Салмачи, ул. Центральная, 90', district: 'suburbs', lat: 55.7418, lng: 49.2775 },
    { id: 'm_salmachi_2', name: 'Мечеть Габдулла (Салмачи)', address: 'пос. Салмачи, ул. 2-я Центральная', district: 'suburbs', lat: 55.7362, lng: 49.2860 },
    { id: 'm_kuyuki', name: 'Мечеть Ихлас (Куюки)', address: 'д. Куюки, ул. Центральная, 25', district: 'suburbs', lat: 55.7215, lng: 49.3075 },
    { id: 'm_derbyshki', name: 'Мечеть Дербышки', address: 'пос. Дербышки, ул. Липатова, 25', district: 'suburbs', lat: 55.8705, lng: 49.2335 },
    { id: 'm_tsaritsyno', name: 'Мечеть Туганлык (Царицыно)', address: 'пос. Царицыно, ул. Азинская, 1А', district: 'suburbs', lat: 55.8212, lng: 49.2368 },
    { id: 'm_nagorny', name: 'Мечеть Иман Нуры (Нагорный)', address: 'пос. Нагорный, ул. Дорожная, 32А', district: 'suburbs', lat: 55.8515, lng: 49.2212 },
    { id: 'm_voznesenskoe', name: 'Мечеть Вознесенское', address: 'пос. Вознесенское, ул. Нардуган, 1', district: 'suburbs', lat: 55.7745, lng: 49.2745 },
    { id: 'm_konstantinovka', name: 'Мечеть Фатиха (Константиновка)', address: 'пос. Константиновка, ул. Советская, 12', district: 'suburbs', lat: 55.8148, lng: 49.2862 },
    { id: 'm_bol_klyki', name: 'Мечеть Коддус (Большие Клыки)', address: 'пос. Большие Клыки, ул. Октябрьская, 146', district: 'suburbs', lat: 55.8035, lng: 49.2570 },
    { id: 'm_kinderi', name: 'Мечеть Киндери', address: 'пос. Киндери, ул. Азина, 1', district: 'suburbs', lat: 55.8878, lng: 49.2610 },
    { id: 'm_akhmadzaki', name: 'Мечеть Ахмадзаки (Залесный)', address: 'пос. Залесный, Осиновский пер., 16А', district: 'suburbs', lat: 55.8364, lng: 48.9435 },
    { id: 'm_osinovo', name: 'Мечеть Ихлас (Осиново)', address: 'с. Осиново, ул. Светлая, 2', district: 'suburbs', lat: 55.8768, lng: 48.8875 },
    { id: 'm_zhomga_yudino', name: 'Мечеть Жомга (Юдино)', address: 'пос. Юдино, ул. Ильича, 4', district: 'suburbs', lat: 55.8178, lng: 48.9285 },
    { id: 'm_tynychlyk', name: 'Мечеть Тынычлык (Мирный)', address: 'пос. Мирный, ул. Мелитопольская, 15', district: 'suburbs', lat: 55.6989, lng: 49.1704 },
    { id: 'm_vysokaya_gora', name: 'Соборная мечеть (Высокая Гора)', address: 'с. Высокая Гора, ул. Большая Красная, 140', district: 'suburbs', lat: 55.9155, lng: 49.3075 }
];
