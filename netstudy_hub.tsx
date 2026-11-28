import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  BookOpen,
  HelpCircle,
  Plus,
  Search,
  Sparkles,
  Upload,
  Download,
  FileText,
  Trash2,
  Edit3,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  X,
  Image as ImageIcon,
  Copy,
  Check,
  FolderPlus,
  Menu,
  Loader2,
  ChevronDown,
  ChevronUp,
  Tag,
  AlertCircle,
  Maximize2,
  BookMarked,
  Layers,
  Wand2
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithCustomToken, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  getDoc,
  writeBatch
} from 'firebase/firestore';

// ============================================================================
// FIREBASE INITIALIZATION
// ============================================================================
const appId = typeof __app_id !== 'undefined' ? __app_id : 'netstudy-hub-default';
let firebaseApp = null;
let auth = null;
let db = null;

try {
  if (typeof __firebase_config !== 'undefined' && __firebase_config) {
    const firebaseConfig = JSON.parse(__firebase_config);
    firebaseApp = initializeApp(firebaseConfig);
    auth = getAuth(firebaseApp);
    db = getFirestore(firebaseApp);
  }
} catch (err) {
  console.error('Firebase init error:', err);
}

// ============================================================================
// GEMINI API HELPER (WITH EXPONENTIAL BACKOFF)
// ============================================================================
const GEMINI_MODEL = 'gemini-3-flash-preview';

async function callGeminiWithRetry(payload, maxRetries = 3) {
  const apiKey = '';
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
          const delay = Math.pow(2, attempt) * 1000;
          await new Promise((res) => setTimeout(res, delay));
          continue;
        }
        throw new Error(`API error: ${response.status}`);
      }

      const result = await response.json();
      const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new Error('Пустой ответ от ИИ');
      }
      return text;
    } catch (err) {
      if (attempt < maxRetries) {
        const delay = Math.pow(2, attempt) * 1000;
        await new Promise((res) => setTimeout(res, delay));
        continue;
      }
      throw err;
    }
  }
}

// ============================================================================
// CLIENT-SIDE IMAGE COMPRESSION (FOR FIRESTORE & GEMINI)
// ============================================================================
function compressImageFile(file, maxWidth = 1000, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        if (height > 1200) {
          width = Math.round((width * 1200) / height);
          height = 1200;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Не удалось загрузить изображение'));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error('Ошибка чтения файла'));
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// ACCENT COLOR PALETTE FOR DYNAMIC CATEGORIES
// ============================================================================
const COLOR_THEMES = {
  cyan: {
    label: 'Бирюзовый',
    bg: 'bg-cyan-500/15',
    border: 'border-cyan-500/30',
    text: 'text-cyan-400',
    dot: 'bg-cyan-400',
    activeBg: 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
  },
  blue: {
    label: 'Синий',
    bg: 'bg-blue-500/15',
    border: 'border-blue-500/30',
    text: 'text-blue-400',
    dot: 'bg-blue-400',
    activeBg: 'bg-blue-500/20 border-blue-500/50 text-blue-300'
  },
  indigo: {
    label: 'Индиго',
    bg: 'bg-indigo-500/15',
    border: 'border-indigo-500/30',
    text: 'text-indigo-400',
    dot: 'bg-indigo-400',
    activeBg: 'bg-indigo-500/20 border-indigo-500/50 text-indigo-300'
  },
  emerald: {
    label: 'Изумрудный',
    bg: 'bg-emerald-500/15',
    border: 'border-emerald-500/30',
    text: 'text-emerald-400',
    dot: 'bg-emerald-400',
    activeBg: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
  },
  violet: {
    label: 'Фиолетовый',
    bg: 'bg-violet-500/15',
    border: 'border-violet-500/30',
    text: 'text-violet-400',
    dot: 'bg-violet-400',
    activeBg: 'bg-violet-500/20 border-violet-500/50 text-violet-300'
  },
  amber: {
    label: 'Янтарный',
    bg: 'bg-amber-500/15',
    border: 'border-amber-500/30',
    text: 'text-amber-400',
    dot: 'bg-amber-400',
    activeBg: 'bg-amber-500/20 border-amber-500/50 text-amber-300'
  },
  sky: {
    label: 'Голубой',
    bg: 'bg-sky-500/15',
    border: 'border-sky-500/30',
    text: 'text-sky-400',
    dot: 'bg-sky-400',
    activeBg: 'bg-sky-500/20 border-sky-500/50 text-sky-300'
  },
  rose: {
    label: 'Розовый',
    bg: 'bg-rose-500/15',
    border: 'border-rose-500/30',
    text: 'text-rose-400',
    dot: 'bg-rose-400',
    activeBg: 'bg-rose-500/20 border-rose-500/50 text-rose-300'
  }
};

const EMOJI_PRESETS = ['📡', '🌐', '🔀', '🛡️', '⚙️', '🔧', '🪟', '☁️', '💻', '🔐', '📊', '🚀', '🧠', '📘', '🔌', '🔥'];

// ============================================================================
// INITIAL SEED DATA (ALL STUDIED CCNA & WINDOWS SERVER TOPICS)
// ============================================================================
const SEED_CATEGORIES = [
  { id: 'wireless-wlc', name: 'Wireless & WLC', icon: '📡', color: 'cyan', order: 1 },
  { id: 'routing-bgp', name: 'Routing & BGP', icon: '🌐', color: 'blue', order: 2 },
  { id: 'switching-vlans', name: 'Switching & VLANs', icon: '🔀', color: 'indigo', order: 3 },
  { id: 'security-vpn', name: 'Security & VPN', icon: '🛡️', color: 'emerald', order: 4 },
  { id: 'sdn-automation', name: 'SDN & Automation', icon: '⚙️', color: 'violet', order: 5 },
  { id: 'ip-troubleshooting', name: 'IP Services & Troubleshooting', icon: '🔧', color: 'amber', order: 6 },
  { id: 'windows-ad', name: 'Windows Server & AD', icon: '🪟', color: 'sky', order: 7 }
];

const SEED_ARTICLES = [
  {
    id: 'art-wlc-arch',
    categoryId: 'wireless-wlc',
    title: 'Архитектура WLC: Centralized (Access) vs FlexConnect (Trunk)',
    tags: ['WLC', 'CAPWAP', 'FlexConnect', 'Access', 'Trunk'],
    learned: false,
    createdAt: 1700000001000,
    content: `### Как движется трафик в беспроводной сети Cisco

Понимание разницы между **Centralized (Local Mode)** и **FlexConnect** — одна из главных тем CCNA 200-301. От выбранного режима зависит, как именно нужно настроить порт коммутатора, в который воткнута точка доступа (AP).

---

### 1. Централизованная архитектура (Local Mode / Central Switching)
Это режим по умолчанию для Lightweight AP в главном офисе.
- Точка доступа получает **один IP-адрес** в управляющем VLAN (AP Management VLAN).
- Даже если точка вещает 4 разных SSID (Сотрудники, Гости, VoIP, IoT), **сама AP ничего не знает о клиентских VLAN**.
- Весь трафик данных упаковывается в единый **CAPWAP-туннель** (UDP 5247 для данных, UDP 5246 для управления) и летит до контроллера WLC.
- Уже сам WLC распаковывает трафик и отправляет его в нужные VLAN через свой **Trunk-порт**.

\`\`\`text
! Порт коммутатора для AP в централизованной архитектуре:
interface GigabitEthernet1/0/5
 switchport mode access
 switchport access vlan 10
 spanning-tree portfast
\`\`\`

---

### 2. Архитектура филиалов (FlexConnect Local Switching)
Если контроллер WLC стоит в ЦОД, а точки доступа — в удалённом филиале за медленным WAN-каналом, гонять локальный трафик (печать на принтер, доступ к локальному серверу) через WAN бессмысленно.
- Точка переводится в режим **FlexConnect**.
- В настройках конкретного WLAN (**Advanced → FlexConnect**) включается галочка **FlexConnect Local Switching**.
- Теперь точка доступа **сама** сбрасывает клиентский трафик напрямую в локальный коммутатор филиала, тегируя кадры 802.1Q.
- **FlexConnect Local Auth:** позволяет точке самой пускать новых клиентов (через локальный RADIUS или кэш), если WAN-канал до WLC оборвался (*Standalone mode*).

\`\`\`text
! Порт коммутатора для AP в режиме FlexConnect Local Switching:
interface GigabitEthernet1/0/6
 switchport trunk encapsulation dot1q
 switchport mode trunk
 switchport trunk native vlan 10
 switchport trunk allowed vlan 10,20,30
\`\`\`

---

### Шпаргалка по режимам портов коммутатора

| Устройство / Режим | Режим порта свитча | Почему? |
| :--- | :--- | :--- |
| **Lightweight AP (Centralized / Local)** | \`access\` | Весь трафик идёт в одном CAPWAP-туннеле по одному IP |
| **Lightweight AP (FlexConnect Local Switching)** | \`trunk\` | Точка сама тегирует трафик клиентских VLAN |
| **Autonomous AP (без контроллера)** | \`trunk\` | Точка сама разделяет SSID по VLAN |
| **Контроллер WLC** | \`trunk\` | Принимает и разводит все клиентские и Mgmt VLAN |

> **Запоминалка:** Если трафик уходит на WLC (Centralized) — порт AP в **Access**. Если точка сама сбрасывает трафик в свитч (FlexConnect Local Switching) — порт AP в **Trunk**.`
  },
  {
    id: 'art-ap-modes',
    categoryId: 'wireless-wlc',
    title: 'Все режимы Lightweight AP (Local, FlexConnect, Bridge, Monitor, Sniffer, Rogue Detector, OfficeExtend)',
    tags: ['AP Modes', 'OfficeExtend', 'Monitor', 'Sniffer', 'Rogue Detector', 'Bridge'],
    learned: false,
    createdAt: 1700000002000,
    content: `### Обзор всех режимов работы точек доступа Cisco

Lightweight AP умеют работать не только как раздатчики Wi-Fi, но и как радиосенсоры, снифферы пакетов и беспроводные мосты.

| Режим AP | Обслуживает клиентов? | Назначение и ключевые особенности |
| :--- | :--- | :--- |
| **Local** *(по умолчанию)* | Да | Обычная раздача Wi-Fi на одном канале; в микропаузах сканирует другие каналы на шум и помехи (*off-channel scanning*). |
| **FlexConnect** | Да | Для удалённых филиалов через WAN. Поддерживает *Local Switching* и работу при обрыве связи с WLC. Работает на **indoor и outdoor** AP. |
| **OfficeExtend (OEAP)** | Да | «Корпоративный Wi-Fi дома у сотрудника». Подключается за домашним NAT, шифрует **весь** трафик (Control + Data) через **DTLS** до WLC. Позволяет создать домашний *Personal SSID*. Требует **indoor AP со встроенными антеннами**. |
| **Bridge / Mesh** | Опционально | Соединение удалённых зданий по воздуху (радиомост PtP/PtMP) и построение **Mesh-сетей** без прокладки кабеля до каждой точки. |
| **Monitor** | **Нет** | Режим *receive-only* (только приём). Выделенный сенсор безопасности (**WIDS/WIPS**) и отслеживания **RFID-меток**. |
| **Sniffer** | **Нет** | Фиксируется на одном канале, перехватывает 802.11-кадры и шлёт их по сети в **Wireshark** на ПК инженера. |
| **Rogue Detector** | **Нет** *(радио выкл.)* | Слушает **проводную сеть** (подключается в Trunk) и сравнивает проводные MAC-адреса с базой чужих Wi-Fi точек, чтобы найти вражескую точку, воткнутую в розетку офиса. |

---

### OfficeExtend vs FlexConnect (частая ловушка CCNA)
- **OfficeExtend:** только внутренние (indoor) точки со встроенными антеннами; обязательно стоит за домашним NAT; обязательно шифрует Data-трафик через DTLS; поддерживает личный домашний Personal SSID.
- **FlexConnect:** поддерживается как внутренними (indoor), так и уличными (outdoor) точками; рассчитан на полноценные офисы-филиалы.`
  },
  {
    id: 'art-wifi-sec',
    categoryId: 'wireless-wlc',
    title: 'Безопасность Wi-Fi: WPA2 vs WPA3 (PSK, 802.1X, SAE, PMF, OWE) и настройки WLC',
    tags: ['WPA2', 'WPA3', 'SAE', 'AES', 'PSK', '802.1X', 'PMF', 'OWE'],
    learned: false,
    createdAt: 1700000003000,
    content: `### Режимы аутентификации: Personal vs Enterprise

| Характеристика | WPA-Personal | WPA-Enterprise |
| :--- | :--- | :--- |
| **Метод входа** | **PSK** (общий пароль) или **SAE** (в WPA3) | **802.1X / EAP** (личный логин/пароль или сертификат) |
| **Сервер RADIUS** | **Не нужен** | **Обязателен** (например, Cisco ISE) |
| **Применение** | Дом, кафе, малый офис | Средний и крупный бизнес |

---

### Эволюция: WPA2 vs WPA3

| Параметр | WPA2 | WPA3 |
| :--- | :--- | :--- |
| **Рукопожатие (Personal)** | PSK (4-way handshake — уязвим к офлайн-перебору по словарю) | **SAE (Dragonfly)** — защита от брутфорса + *Forward Secrecy* |
| **Шифрование** | AES (CCMP) — стандарт; TKIP — устарел | AES-CCMP (128-bit) / GCMP-256 (192-bit Enterprise) |
| **PMF (802.11w)** | Опционально (*Optional*) | **Обязательно** (*Mandatory*) — защита от атак деаутентификации |
| **Открытые сети** | Трафик в эфире не шифруется | **OWE (Enhanced Open)** — индивидуальное шифрование даже без пароля |
| **Обратная совместимость** | — | Нет встроенной; нужен *Transition Mode* |

---

### Пошаговая настройка в Cisco WLC (Security → Layer 2)
Если нужно настроить **WPA2 + AES + PSK** (например, с ключом \`Cisc0123456\`):
1. **Layer 2 Security:** выбрать \`WPA + WPA2\`.
2. **WPA+WPA2 Parameters:** поставить галочку **WPA2 Policy** и выбрать шифрование **AES** (устаревший *TKIP* не включать!).
3. **Auth Key Mgmt:** выбрать **PSK** (для 802.11r быстрого роуминга выбирают *FT PSK* или *FT 802.1X*).
4. **PSK Format:**
   - **ASCII** — обычный пароль из букв/цифр длиной **8–63 символа** (\`Cisc0123456\`).
   - **HEX** — шестнадцатеричный ключ (\`0–9, A–F\`) длиной строго **64 символа**.`
  },
  {
    id: 'art-wlc-lag-hotspot',
    categoryId: 'wireless-wlc',
    title: 'LAG (802.3ad) на Cisco WLC и Hotspot / Captive Portal',
    tags: ['LAG', '802.3ad', 'EtherChannel', 'Hotspot', 'Captive Portal', 'Web Auth'],
    learned: false,
    createdAt: 1700000004000,
    content: `### 1. LAG (Link Aggregation) на контроллере Cisco WLC
Функция **LAG** объединяет все физические порты распределительной системы (*distribution system ports*) контроллера WLC в одну логическую группу по стандарту **IEEE 802.3ad** (EtherChannel).

**Ключевые правила LAG на классическом WLC (AireOS):**
- Можно создать **только одну** группу LAG (объединяются сразу все рабочие порты WLC).
- Включение LAG требует **перезагрузки** контроллера.
- WLC **не использует** динамические протоколы согласования LACP или PAgP! На стороне коммутатора порты нужно объединять строго статически:

\`\`\`text
interface range GigabitEthernet1/0/1 - 4
 switchport trunk encapsulation dot1q
 switchport mode trunk
 channel-group 1 mode on
\`\`\`

> **Не путай стандарты:** **802.3ad** — это агрегация каналов (LACP / LAG), а **802.1ad** — это QinQ (двойное тегирование VLAN у провайдеров).

---

### 2. Hotspot и Captive Portal (Web Authentication — Layer 3 Security)
Используется для гостевых Wi-Fi сетей (кафе, отели, гостевой доступ в офисе):
1. **Layer 2 Security:** выключена (*None / Open*), чтобы любой гость мог подключиться к SSID.
2. **Layer 3 Security:** включается **Web Policy** (*Authentication* или *Passthrough*).
3. Клиент получает IP-адрес по DHCP, но попадает в карантинное состояние \`WEBAUTH_REQD\` (разрешён только DNS и HTTP/HTTPS до портала).
4. При попытке открыть любой сайт WLC перенаправляет браузер на **Captive Portal** (страница входа, регистрации или принятия условий *Acceptable Use Policy*).
5. После успешного прохождения портала клиент переходит в состояние \`RUN\` и получает выход в интернет.`
  },
  {
    id: 'art-ebgp-ibgp',
    categoryId: 'routing-bgp',
    title: 'Основы eBGP vs iBGP (соседство, AD, таймеры, команды)',
    tags: ['BGP', 'eBGP', 'iBGP', 'TCP 179', 'AD'],
    learned: false,
    createdAt: 1700000005000,
    content: `### Что такое BGP и как строится соседство?
**BGP (Border Gateway Protocol)** — единственный протокол маршрутизации класса **Path Vector**, соединяющий автономные системы (AS) в интернете.

**Главные правила установления соседства в BGP:**
- Работает поверх **TCP (порт 179)** и использует только **Unicast** (мультикаст-поиска соседей, как в OSPF/EIGRP, здесь нет!).
- Каждого соседа (пира) необходимо **явно прописать вручную** командой \`neighbor <IP> remote-as <ASN>\` на обоих устройствах.
- Команда \`network\` в BGP **не ищет соседей** — она лишь анонсирует уже существующую в таблице маршрутизации подсеть.
- **Таймеры (Keepalive 60s / Hold 180s):** не обязаны совпадать! При обмене сообщениями *OPEN* роутеры автоматически согласуют и используют **меньшее** значение Hold Time.

---

### Сравнение eBGP и iBGP

| Параметр | eBGP (External BGP) | iBGP (Internal BGP) |
| :--- | :--- | :--- |
| **Автономные системы** | Соседи находятся в **разных AS** | Соседи находятся в **одной AS** |
| **Administrative Distance (AD)** | **20** | **200** |
| **TTL по умолчанию** | **1** (требуется прямое подключение или \`ebgp-multihop\`) | **255** |

\`\`\`text
! Базовая настройка eBGP на маршрутизаторе Cisco:
R1(config)# router bgp 65001
R1(config-router)# neighbor 203.0.113.2 remote-as 65002
R1(config-router)# network 192.168.10.0 mask 255.255.255.0

! Проверка статуса соседства:
R1# show ip bgp summary
\`\`\`

> **Запоминалка:** В выводе \`show ip bgp summary\` в колонке *State/PfxRcd* должно быть **число** (например, \`0\` или \`12\`) — это значит сессия в состоянии *Established*. Слова \`Idle\` или \`Active\` означают проблему.`
  },
  {
    id: 'art-lpm-traffic-eng',
    categoryId: 'routing-bgp',
    title: 'Алгоритм выбора маршрута: Longest Prefix Match, AD, Metric и Traffic Engineering',
    tags: ['Routing', 'Longest Prefix Match', 'AD', 'Metric', 'MPLS'],
    learned: false,
    createdAt: 1700000006000,
    content: `### Строгий порядок выбора маршрута маршрутизатором

Когда пакет приходит на роутер и в таблице маршрутизации есть несколько подходящих записей, решение принимается **строго в следующем порядке**:

1. **Longest Prefix Match (Самая длинная маска / наиболее специфичный префикс)** — абсолютный приоритет! Маршрут \`/28\` всегда победит \`/24\`, а \`/24\` всегда победит \`/16\`, независимо от протокола, AD или метрики.
2. **Lowest Administrative Distance (Наименьшая AD)** — сравнивается, только если префиксы (маски) **одинаковые**.
3. **Lowest Metric (Наименьшая метрика)** — сравнивается, только если совпадают и маска, и AD (внутри одного протокола).

---

### Таблица Administrative Distance (AD) по умолчанию (учить наизусть!)

| Источник маршрута | AD |
| :--- | :--- |
| Connected (Прямо подключённая сеть) | **0** |
| Static (Статический маршрут) | **1** |
| eBGP | **20** |
| Internal EIGRP | **90** |
| OSPF | **110** |
| IS-IS | **115** |
| RIP | **120** |
| External EIGRP | **170** |
| iBGP | **200** |

---

### Практика: Traffic Engineering через Longest Prefix Match
Представим ЦОД с двумя каналами к MPLS-провайдеру: **Primary** и **Secondary**. Трафик бэкапов серверов (подсеть \`10.10.50.0/24\`) забивает 90% основного канала.
- **Дорогое решение:** покупать третий выделенный канал связи.
- **Умное и бесплатное решение:**
  - По основному каналу (Primary) анонсируем общую суммарную сеть \`10.10.0.0/16\`.
  - По резервному каналу (Secondary) анонсируем **более специфичный маршрут** \`10.10.50.0/24\`.
- **Итог:** Весь обычный трафик идёт через Primary (\`/16\`), а тяжёлые бэкапы автоматически уходят в Secondary (\`/24\` длиннее \`/16\`). При падении Secondary бэкапы не остановятся, а перейдут на Primary по общему маршруту \`/16\`.`
  },
  {
    id: 'art-vtp',
    categoryId: 'switching-vlans',
    title: 'Протокол VTP: режимы Server/Client/Transparent/Off и опасность Revision Number',
    tags: ['VTP', 'VLAN', 'Switching', '802.1Q'],
    learned: false,
    createdAt: 1700000007000,
    content: `### Зачем нужен VTP (VLAN Trunking Protocol)?
Несмотря на слово *Trunking* в названии, **VTP не создаёт транки и не тегирует кадры** (этим занимается IEEE 802.1Q). VTP — проприетарный L2-протокол Cisco, который синхронизирует базу данных VLAN (\`vlan.dat\`) между всеми коммутаторами в одном VTP-домене.

**Два главных преимущества VTP:**
1. **VLAN consistency:** поддерживает единый, согласованный список VLAN во всей коммутируемой сети.
2. **Automatic propagation:** автоматически распространяет создание/удаление/переименование VLAN через транковые порты на все коммутаторы домена.

*(Важно: VTP **не назначает** конкретные порты в VLAN — \`switchport access vlan X\` всегда делается вручную!)*

---

### Четыре режима работы VTP

| Режим | Создаёт / удаляет VLAN? | Синхронизирует свою базу? | Пересылает транзитные VTP-кадры? |
| :--- | :--- | :--- | :--- |
| **Server** *(по умолчанию)* | Да | Да | Да |
| **Client** | **Нет** (заблокировано) | Да | Да |
| **Transparent** | Да (только локально) | **Нет** (игнорирует чужие) | Да (в VTPv2) |
| **Off** *(в VTPv3)* | Да (только локально) | **Нет** | **Нет** |

---

### Главная опасность: Configuration Revision Number Bomb
При каждом изменении списка VLAN счётчик **Configuration Revision** увеличивается на \`+1\`.
Если подключить в рабочую сеть б/у коммутатор (в режиме *Server* или *Client*), у которого номер ревизии **выше**, чем в текущей сети, но в базе пусто — он **мгновенно сотрёт все VLAN на всех коммутаторах компании**.

\`\`\`text
! Безопасная подготовка свитча перед подключением в сеть:
Switch(config)# vtp mode transparent   ! Сбрасывает Revision Number в 0
Switch(config)# vtp mode client        ! Переводит в клиентский режим
Switch# show vtp status                ! Проверка домена, режима и ревизии
\`\`\``
  },
  {
    id: 'art-aaa-tacacs',
    categoryId: 'security-vpn',
    title: 'AAA: подробное сравнение TACACS+ vs RADIUS (порты, шифрование, авторизация команд)',
    tags: ['AAA', 'TACACS+', 'RADIUS', 'Security', 'TCP 49'],
    learned: false,
    createdAt: 1700000008000,
    content: `### Архитектура AAA
- **Authentication (Аутентификация):** Кто ты? (Проверка логина и пароля через удалённый сервер).
- **Authorization (Авторизация):** Что тебе разрешено делать? (Права на команды или сетевые политики).
- **Accounting (Учёт / Аудит):** Что ты делал и когда? (Централизованное логирование всех действий на сервере AAA).

---

### TACACS+ vs RADIUS (обязательная таблица для CCNA)

| Критерий | TACACS+ | RADIUS |
| :--- | :--- | :--- |
| **Разработчик** | Проприетарный стандарт **Cisco** | Открытый стандарт (IETF) |
| **Транспорт и порты** | **TCP, порт 49** (надёжная доставка) | **UDP, порты 1812/1813** (или 1645/1646) |
| **Шифрование пакета** | **Шифрует весь пакет целиком** (кроме заголовка) | Шифрует **только поле пароля** |
| **Разделение AAA** | **Полностью разделяет** Authentication, Authorization, Accounting | **Объединяет** Authentication и Authorization |
| **Контроль CLI-команд** | **Поддерживает** авторизацию каждой отдельной команды (например, разрешить \`show\`, запретить \`reload\`) | **Не поддерживает** гранулярную авторизацию CLI-команд |
| **Главное применение** | **Device Administration** (вход инженеров на роутеры/свитчи по SSH) | **Network Access** (подключение юзеров по Wi-Fi 802.1X, VPN) |

> **Запоминалка:** **T**ACACS+ = **T**CP 49 + шифрует **Т**ело целиком + контроль команд для админов. **R**ADIUS = UDP + только пароль + доступ пользователей в сеть (Wi-Fi / VPN).`
  },
  {
    id: 'art-automation',
    categoryId: 'sdn-automation',
    title: 'Автоматизация сетей: Ansible, Puppet, Chef, Python и снижение OpEx',
    tags: ['Automation', 'Ansible', 'Puppet', 'Chef', 'SDN', 'OpEx'],
    learned: false,
    createdAt: 1700000009000,
    content: `### Зачем переходить от ручного CLI к автоматизации?
При традиционном управлении (ручной ввод команд на каждом коммутаторе по SSH) обновление ACL, паролей или VLAN на 100 устройствах занимает часы и почти всегда ведёт к опечаткам (*configuration drift* — нарушение целостности сети).

Внедрение **автоматизации и централизации задач управления** решает две бизнес-задачи одновременно:
1. **Снижает затраты на обслуживание (OpEx)** — инженерам не нужно тратить время на рутину и нанимать дополнительный штат.
2. **Сохраняет целостность сети (Network Integrity)** — проверенный шаблон (*Infrastructure as Code*) применяется единообразно ко всем устройствам.

---

### Инструменты управления конфигурациями (CCNA Comparison)

| Инструмент | Нужен ли агент на устройстве? | Модель работы | Язык / Формат | Протокол связи |
| :--- | :--- | :--- | :--- | :--- |
| **Ansible** | **Нет (Agentless)** | **Push** (сервер сам пушит конфиг) | **YAML** (Playbooks) / Python | SSH, NETCONF, REST |
| **Puppet** | **Да (Agent-based)** | **Pull** (агент сам тянет конфиг) | Ruby / собственный DSL | HTTPS (TCP 8140) |
| **Chef** | **Да (Agent-based)** | **Pull** (агент сам тянет конфиг) | Ruby (Recipes / Cookbooks) | HTTPS (TCP 443) |

> **Для экзамена:** **Ansible** — самый популярный инструмент для сетевого оборудования Cisco, потому что ему **не нужен агент** на коммутаторах и он работает поверх стандартного **SSH**.`
  },
  {
    id: 'art-troubleshooting',
    categoryId: 'ip-troubleshooting',
    title: 'Методология траблшутинга Cisco (6 шагов) и правила эскалации',
    tags: ['Troubleshooting', 'Escalation', 'Methodology'],
    learned: false,
    createdAt: 1700000010000,
    content: `### 6 шагов методологии устранения неполадок Cisco

1. **Define the problem (Определить проблему):** Собрать симптомы от пользователей, понять масштаб (у одного юзера или у всего офиса).
2. **Gather information (Собрать информацию):** Снять выводы \`show\`, проверить логи Syslog, топологию и список недавних изменений.
3. **Analyze the information (Проанализировать данные):** Сопоставить факты, выбрать метод поиска (сверху вниз по OSI, снизу вверх или «разделяй и властвуй»).
4. **Eliminate potential causes / Propose a hypothesis (Выдвинуть гипотезу):** Определить наиболее вероятную причину сбоя.
5. **Test the hypothesis (Проверить гипотезу):** Вносить строго **одно изменение за раз** — иначе невозможно понять, что именно помогло.
6. **Verify resolution & Document (Проверить и задокументировать):** Убедиться, что всё работает и ничего не сломалось, затем записать решение в базу знаний.

---

### Когда нужно эскалировать проблему (Escalation)?
Эскалация на более высокий уровень поддержки (Tier 2 / Tier 3 или Cisco TAC) уместна тогда, когда **вам не хватает соответствующих прав/полномочий (permissions/authority) или компетенций** для решения проблемы (например, сбой оказался на стороне WAN-провайдера или на корпоративном фаерволе, куда у вас доступ только *read-only*).

- Нельзя эскалировать просто потому, что вы собрали информацию (это только шаг 2).
- Не существует универсального правила «ждать ровно 30 минут» (время зависит от SLA компании).`
  },
  {
    id: 'art-oob-management',
    categoryId: 'ip-troubleshooting',
    title: 'In-Band vs Out-of-Band Management (Console, ROMMON)',
    tags: ['OOB', 'In-Band', 'ROMMON', 'Console', 'SSH'],
    learned: false,
    createdAt: 1700000011000,
    content: `### Два способа управления сетевым оборудованием

| Критерий | In-Band Management (Внутриполосное) | Out-of-Band Management / OOB (Внеполосное) |
| :--- | :--- | :--- |
| **Канал передачи** | Общая рабочая сеть (вместе с трафиком юзеров) | Выделенный физический канал (Console, AUX, изолированный Mgmt-порт) |
| **Протоколы** | SSH, HTTPS, SNMP, NETCONF | Консольный кабель (RS-232/USB), Terminal Server |
| **Работает при падении сети?** | **Нет** (если слетел ACL или упал линк — доступа нет) | **Да** (полностью независимо от рабочей сети) |
| **Доступ к ROMMON** | **Нет** | **Да** (единственно возможный способ) |
| **Одновременный доступ** | Да (много админов и систем мониторинга сразу) | Как правило, 1 сессия на консольный порт |

---

### Главные сценарии использования Out-of-Band (OOB):
1. **Сетевое устройство перестало пересылать пакеты** (упали интерфейсы, ошибка маршрутизации, случайная блокировка SSH неверным ACL).
2. **Требуется доступ к загрузчику ROMMON** (сброс забытого пароля *Password Recovery* или восстановление повреждённого образа Cisco IOS, когда ОС ещё не загружена и IP-стек не работает).`
  },
  {
    id: 'art-gpo-deploy',
    categoryId: 'windows-ad',
    title: 'Развёртывание ПО через GPO: Скрипты (cmd/PowerShell), *.msi vs *.exe, Assigned vs Published',
    tags: ['GPO', 'Active Directory', 'MSI', 'EXE', 'PowerShell', 'Assigned', 'Published'],
    learned: false,
    createdAt: 1700000012000,
    content: `### 1. Установка через скрипты (cmd / PowerShell)
Используется через *Startup Scripts* (компьютер, права \`SYSTEM\`) или *Logon Scripts* (пользователь), когда нужно поставить \`.exe\` или выполнить дополнительные действия (копирование конфигов, правка реестра).

\`\`\`powershell
# Тихая установка MSI через cmd:
msiexec.exe /i "\\\\DC01\\Soft\\7zip.msi" /qn /norestart

# Тихая установка EXE через PowerShell:
Start-Process -FilePath "\\\\DC01\\Soft\\chrome_setup.exe" -ArgumentList "/silent /install" -Wait
\`\`\`

---

### 2. Сравнение форматов: \`*.msi\` vs \`*.exe\`

| Критерий | \`*.msi\` (Windows Installer) | \`*.exe\` (Executable) |
| :--- | :--- | :--- |
| **Суть** | База данных инструкций для службы *Windows Installer* | Самостоятельная программа-установщик |
| **Поддержка в GPO** | **Полная нативная поддержка** | **Напрямую не поддерживается** (нужен скрипт или перепаковка) |
| **Ключи тихой установки** | Единые стандарты (\`/qn\`, \`/qb\`) | Разные у каждого вендора (\`/S\`, \`/silent\`, \`/quiet\`) |
| **Откат (Rollback)** | Встроенная транзакционность при ошибке | Зависит от разработчика |

---

### 3. GPO App Deployment (требования)
Настраивается в: \`Computer / User Configuration → Policies → Software Settings → Software installation\`.
1. Формат пакета — только **\`.msi\`**.
2. Путь к файлу обязательно в формате **UNC** (\`\\\\Server\\Share\\app.msi\`), а не локальный диск \`C:\\\`.
3. Права **Read** (и на Share, и на NTFS) должны быть выданы группе *Domain Computers* (для установки на ПК) или *Domain Users* (для пользователей).

---

### 4. Assigned (Назначено) vs Published (Опубликовано)

| Характеристика | Assigned (Назначено) | Published (Опубликовано) |
| :--- | :--- | :--- |
| **Кому можно применить** | **Компьютерам и Пользователям** | **Только Пользователям** (для ПК недоступно) |
| **Обязательность** | **Принудительная установка** | **Добровольная установка** пользователем |
| **Механизм работы** | На ПК: ставится при перезагрузке до входа в систему.<br>На юзера: ярлык в «Пуск», ставится при первом клике. | Появляется в «Панель управления → Установка программ из сети», юзер ставит сам при желании. |`
  }
];

const SEED_QUESTIONS = [
  {
    id: 'q-flexconnect-local',
    categoryId: 'wireless-wlc',
    questionEn: 'An architect is managing a wireless network with APs from several branch offices connecting to the WLC in the data center. There is a new requirement for a single WLAN to process the client data traffic without sending it to the WLC. Which action must be taken to complete the request?',
    questionRu: 'Архитектор управляет беспроводной сетью, где точки доступа из нескольких филиалов подключаются к WLC в ЦОД. Появилось новое требование для одного WLAN: обрабатывать клиентский трафик данных без отправки его на WLC. Какое действие нужно выполнить?',
    correctAnswer: 'Enable FlexConnect Local Switching',
    shortSummary: 'Включение галочки FlexConnect Local Switching во вкладке Advanced разрешает точке доступа сбрасывать трафик данных этого WLAN напрямую в локальный коммутатор филиала, минуя WLC в ЦОД.',
    detailedExplanation: 'По умолчанию точки доступа работают в режиме Central Switching — весь трафик заворачивается в CAPWAP-туннель и летит в ЦОД к контроллеру. При включении **FlexConnect Local Switching** трафик данных (CAPWAP Data) сразу тегируется в нужный VLAN и уходит в локальный свитч филиала, а до WLC продолжает идти только управляющий трафик (CAPWAP Control).\n\nНеверные варианты:\n- **Local HTTP profiling** — лишь определяет тип устройства клиента (iPhone, Windows), не меняя маршрут трафика.\n- **FlexConnect Local Auth** — отвечает за локальную аутентификацию при обрыве WAN, а не за маршрутизацию данных.',
    tags: ['WLC', 'FlexConnect', 'Local Switching', 'Branch'],
    imageData: null,
    createdAt: 1700000101000
  },
  {
    id: 'q-wlc-lag',
    categoryId: 'wireless-wlc',
    questionEn: 'Which feature when used on a WLC allows it to bundle its distribution system ports into one 802.3ad group?',
    questionRu: 'Какая функция при использовании на контроллере WLC позволяет объединить его порты распределительной системы в одну группу стандарта 802.3ad?',
    correctAnswer: 'C. LAG (Link Aggregation)',
    shortSummary: 'Функция LAG на Cisco WLC объединяет все физические порты распределительной системы в один логический канал (EtherChannel) по стандарту IEEE 802.3ad.',
    detailedExplanation: 'LAG на WLC увеличивает пропускную способность, даёт отказоустойчивость и избавляет от ручной привязки каждого логического интерфейса к отдельному физическому порту. На коммутаторе со стороны WLC порты настраиваются в статический режим `channel-group 1 mode on`.\n\nНеверные варианты:\n- **ISL** — старый проприетарный протокол транкинга VLAN.\n- **PAgP** — проприетарный протокол агрегации Cisco (а в вопросе указан открытый стандарт 802.3ad, и WLC не поддерживает PAgP).\n- **QinQ (802.1ad)** — двойное тегирование VLAN у провайдеров.',
    tags: ['WLC', 'LAG', '802.3ad', 'EtherChannel'],
    imageData: null,
    createdAt: 1700000102000
  },
  {
    id: 'q-ap-access-port',
    categoryId: 'wireless-wlc',
    questionEn: 'Which interface mode must be configured to connect the lightweight APs in a centralized architecture?',
    questionRu: 'Какой режим интерфейса должен быть настроен для подключения облегчённых точек доступа Lightweight AP в централизованной архитектуре?',
    correctAnswer: 'D. access',
    shortSummary: 'В централизованной архитектуре (Local Mode) весь клиентский трафик всех SSID упакован в один CAPWAP-туннель до WLC, поэтому точке доступа нужен только один IP и порт коммутатора в режиме access.',
    detailedExplanation: 'Сама Lightweight AP в централизованной архитектуре не тегирует клиентские VLAN — она просто пересылает CAPWAP-пакеты со своего единственного управляющего IP-адреса. Распаковкой и разведением по VLAN занимается сам контроллер WLC через свой Trunk-порт.\n\nНеверные варианты:\n- **trunk** — нужен только для Autonomous AP, FlexConnect Local Switching или для подключения самого WLC.\n- **WLAN dynamic / management** — это логические интерфейсы внутри самого контроллера WLC, а не режимы портов коммутатора.',
    tags: ['Lightweight AP', 'Access', 'Centralized', 'CAPWAP'],
    imageData: null,
    createdAt: 1700000103000
  },
  {
    id: 'q-ap-hotspot',
    categoryId: 'wireless-wlc',
    questionEn: 'Which AP feature provides a captive portal for users to authenticate, register and accept terms before accessing the internet?',
    questionRu: 'Какая функция точки доступа предоставляет captive portal для аутентификации, регистрации и принятия условий пользователями перед доступом в интернет?',
    correctAnswer: 'B. Hotspot',
    shortSummary: 'Функция Hotspot (в связке с Web Authentication / Captive Portal) перехватывает первый HTTP/HTTPS-запрос клиента и направляет его на страницу регистрации или принятия условий.',
    detailedExplanation: 'На L2 сеть обычно открыта, а на L3 включается Web Policy. Пока пользователь не пройдёт Captive Portal, клиент находится в состоянии `WEBAUTH_REQD` (разрешены только DNS и доступ к порталу).\n\nНеверные варианты:\n- **One-Click** — лишь упрощённый шаблон страницы без ввода пароля.\n- **Enhanced Bluetooth (BLE)** — радиомаячки для геолокации внутри зданий.\n- **Whole Home** — маркетинговый термин для домашних Mesh-систем.',
    tags: ['Hotspot', 'Captive Portal', 'Web Auth', 'Guest Wi-Fi'],
    imageData: null,
    createdAt: 1700000104000
  },
  {
    id: 'q-wpa-personal',
    categoryId: 'wireless-wlc',
    questionEn: 'Which WPA mode uses PSK authentication?',
    questionRu: 'Какой режим WPA использует аутентификацию PSK?',
    correctAnswer: 'B. Personal',
    shortSummary: 'Режим WPA-Personal использует один общий заранее заданный ключ (PSK — Pre-Shared Key) без необходимости разворачивать сервер RADIUS.',
    detailedExplanation: 'В стандартах WPA/WPA2/WPA3 существует два режима:\n- **Personal:** общий пароль (PSK / SAE) для дома и малого офиса.\n- **Enterprise:** индивидуальные учётки/сертификаты через 802.1X и сервер RADIUS.\n\nВарианты **Local** и **Client** не являются режимами WPA.',
    tags: ['WPA', 'PSK', 'Personal', 'Wi-Fi Security'],
    imageData: null,
    createdAt: 1700000105000
  },
  {
    id: 'q-wlc-wpa2-gui',
    categoryId: 'wireless-wlc',
    questionEn: 'An engineer is using the Cisco WLC GUI to configure a WLAN for WPA2 encryption with AES and preshared key Cisc0123456. After selecting WPA + WPA2 from Layer 2 Security, which two tasks must they perform? (Choose two.)',
    questionRu: 'Инженер настраивает WLAN в GUI Cisco WLC для шифрования WPA2 с AES и общим ключом Cisc0123456. После выбора WPA + WPA2 в списке Layer 2 Security, какие два действия необходимо выполнить? (Выберите два.)',
    correctAnswer: 'C. Select PSK from Auth Key Mgmt, set PSK Format to ASCII, and enter the key.\nD. Select the WPA2 Policy and AES check boxes.',
    shortSummary: 'Нужно отметить WPA2 Policy + AES (без устаревшего TKIP), выбрать PSK в Auth Key Mgmt и формат ASCII (так как Cisc0123456 — обычная текстовая строка из 11 символов).',
    detailedExplanation: 'Формат **ASCII** используется для обычных паролей длиной 8–63 символа, а **HEX** — для 64-символьного шестнадцатеричного ключа.\n\nНеверные варианты:\n- **A** — включает устаревший и небезопасный TKIP.\n- **B** — оставляет поле Auth Key Mgmt пустым, без чего PSK не заработает.',
    tags: ['WLC GUI', 'WPA2', 'AES', 'PSK', 'ASCII'],
    imageData: null,
    createdAt: 1700000106000
  },
  {
    id: 'q-officeextend-vs-flex',
    categoryId: 'wireless-wlc',
    questionEn: 'What differentiates the Cisco OfficeExtend AP mode from the Cisco FlexConnect AP mode?',
    questionRu: 'Чем режим точки доступа Cisco OfficeExtend AP отличается от режима Cisco FlexConnect AP?',
    correctAnswer: 'D. OfficeExtend mode requires indoor APs with internal antennas, and indoor and outdoor APs use FlexConnect mode.',
    shortSummary: 'Режим OfficeExtend требует комнатных (indoor) точек доступа со встроенными антеннами (для работы из дома), тогда как FlexConnect поддерживается как внутренними, так и уличными (outdoor) точками.',
    detailedExplanation: 'Все остальные варианты в вопросе сформулированы ровно наоборот:\n- **A:** Именно OfficeExtend (а не FlexConnect) позволяет создать личный домашний *Personal SSID*.\n- **B:** Именно OfficeExtend обязательно шифрует весь трафик (включая Data) через **DTLS**, так как работает через открытый интернет.\n- **C:** Именно OfficeExtend обычно ставится дома за роутером с **NAT**.',
    tags: ['OfficeExtend', 'FlexConnect', 'AP Modes', 'DTLS'],
    imageData: null,
    createdAt: 1700000107000
  },
  {
    id: 'q-wpa3-sae',
    categoryId: 'wireless-wlc',
    questionEn: 'What does WPA3 provide in wireless networking?',
    questionRu: 'Что обеспечивает стандарт WPA3 в беспроводных сетях?',
    correctAnswer: 'B. safeguards against brute force attacks with SAE',
    shortSummary: 'WPA3-Personal заменил уязвимое рукопожатие PSK на протокол SAE (Dragonfly), защищающий от офлайн-перебора пароля (брутфорса) и обеспечивающий Forward Secrecy.',
    detailedExplanation: 'В WPA2 злоумышленник мог перехватить 4-way handshake и перебирать пароль офлайн. В WPA3 протокол **SAE** требует онлайн-взаимодействия для каждой попытки.\n\nНеверные варианты:\n- **A:** У WPA3 нет встроенной обратной совместимости (нужен отдельный Transition Mode).\n- **C:** Не требует сложной настройки.\n- **D:** В WPA3 защита управляющих кадров (PMF) **обязательна**, а не опциональна.',
    tags: ['WPA3', 'SAE', 'PMF', 'Wi-Fi Security'],
    imageData: null,
    createdAt: 1700000108000
  },
  {
    id: 'q-ap-modes-dnd',
    categoryId: 'wireless-wlc',
    questionEn: 'Drag and drop the lightweight access point operation modes onto their descriptions.',
    questionRu: 'Сопоставьте режимы работы облегчённых точек доступа (Lightweight AP) с их описаниями.',
    correctAnswer: '• FlexConnect → communicate with WLC over a WAN link\n• Sniffer → allows for packet captures of wireless traffic\n• Bridge → preferred for connecting APs in a mesh environment\n• Monitor → receive only mode, dedicated sensor for RFID and IDS\n• Local → transmits normally on one channel and monitors other channels for noise/interference',
    shortSummary: 'Local — обычная работа + фоновое сканирование; FlexConnect — филиалы по WAN; Bridge — Mesh/мосты; Monitor — сенсор IDS/RFID (только приём); Sniffer — захват пакетов для Wireshark.',
    detailedExplanation: 'Лишняя плашка на экзамене — **Rogue Detector mode** (она вообще отключает радиомодуль и слушает проводную сеть по Trunk-порту, сравнивая MAC-адреса, чтобы найти чужую точку доступа, воткнутую в корпоративную розетку).',
    tags: ['AP Modes', 'Drag and Drop', 'Monitor', 'Sniffer', 'Bridge'],
    imageData: null,
    createdAt: 1700000109000
  },
  {
    id: 'q-ebgp-neighbors',
    categoryId: 'routing-bgp',
    questionEn: 'Which two statements about eBGP neighbor relationships are true? (Choose two)',
    questionRu: 'Какие два утверждения об отношениях соседства eBGP верны? (Выберите два.)',
    correctAnswer: 'A. The two devices must reside in different autonomous systems\nB. Neighbors must be specifically declared in the configuration of each device',
    shortSummary: 'eBGP строится между маршрутизаторами в разных автономных системах (AS), а каждый сосед прописывается вручную командой neighbor (автопоиска по мультикасту нет).',
    detailedExplanation: 'BGP работает поверх TCP (порт 179) и использует только Unicast.\n\nНеверные варианты:\n- **C:** Команда `network` в BGP лишь анонсирует подсеть, но не создаёт соседство динамически.\n- **D:** Нахождение в одной AS — это **iBGP**, а не eBGP.\n- **E:** Таймеры в BGP не обязаны совпадать — роутеры сами договорятся использовать меньшее значение Hold Time.',
    tags: ['eBGP', 'BGP', 'AS', 'Routing'],
    imageData: null,
    createdAt: 1700000110000
  },
  {
    id: 'q-mpls-backup-lpm',
    categoryId: 'routing-bgp',
    questionEn: 'A small data center connects to the MPLS provider via a primary and secondary circuit. Server backups will use up to 90% bandwidth during peak times. How does the engineer inexpensively avoid saturation of the primary circuit?',
    questionRu: 'Небольшой ЦОД подключён к MPLS-провайдеру через основной и резервный каналы. Трафик бэкапов займёт до 90% полосы в пиковые часы. Как инженеру недорого избежать перегрузки основного канала?',
    correctAnswer: 'D. Advertise a more specific route for the backup traffic via the secondary circuit.',
    shortSummary: 'Анонсировать более специфичный маршрут (с более длинной маской, например /24 вместо /16) для подсети бэкапов через резервный канал — сработает правило Longest Prefix Match.',
    detailedExplanation: 'Правило **Longest Prefix Match** имеет высший приоритет при выборе маршрута. Это бесплатное решение, использующее уже имеющийся резервный канал.\n\nНеверные варианты:\n- **A (отдельный свитч)** и **C (отдельный VLAN)** — это уровень L2 внутри ЦОД, они не управляют выбором внешнего WAN-канала.\n- **B (выделенный канал)** — очень дорого, противоречит условию «inexpensively».',
    tags: ['Longest Prefix Match', 'MPLS', 'Traffic Engineering'],
    imageData: null,
    createdAt: 1700000111000
  },
  {
    id: 'q-vtp-benefits',
    categoryId: 'switching-vlans',
    questionEn: 'What are two benefits of using VTP in a switching environment? (Choose two.)',
    questionRu: 'Каковы два преимущества использования VTP в коммутируемой среде? (Выберите два.)',
    correctAnswer: 'C. It maintains VLAN consistency across a switched network.\nE. It allows VLAN information to be automatically propagated throughout the switching environment.',
    shortSummary: 'VTP автоматически распространяет базу данных VLAN по транкам на все коммутаторы домена и поддерживает единый согласованный список VLAN во всей сети.',
    detailedExplanation: 'Неверные варианты:\n- **A (чтение тегов кадров)** и **D (передача кадров нескольких VLAN по одному интерфейсу)** — это функции стандарта **IEEE 802.1Q**, а не VTP.\n- **B (автоматическое назначение портов в VLAN)** — VTP синхронизирует только список VLAN, но никогда не назначает порты в VLAN.',
    tags: ['VTP', 'VLAN', 'Switching'],
    imageData: null,
    createdAt: 1700000112000
  },
  {
    id: 'q-tacacs-benefits',
    categoryId: 'security-vpn',
    questionEn: 'Which three options are benefits of using TACACS+ on a device? (Choose three)',
    questionRu: 'Какие три варианта являются преимуществами использования TACACS+ на устройстве? (Выберите три.)',
    correctAnswer: 'C. device-administration packets are encrypted in their entirety.\nE. It allows the users to be authenticated against a remote server.\nF. It supports access-level authorization for commands.',
    shortSummary: 'TACACS+ шифрует пакеты администрирования целиком, аутентифицирует пользователей через удалённый сервер и позволяет авторизовать отдельные CLI-команды по уровням доступа.',
    detailedExplanation: 'Неверные варианты:\n- **A (неотслеживаемость действий)** — ровно наоборот, Accounting в AAA ведёт полный аудит.\n- **B (аудит на самом устройстве)** — логи Accounting хранятся на удалённом центральном сервере, а не локально.\n- **D (доступ к устройствам других вендоров)** — TACACS+ проприетарный протокол Cisco и сам по себе не является протоколом удалённого доступа (как SSH).',
    tags: ['TACACS+', 'AAA', 'Security'],
    imageData: null,
    createdAt: 1700000113000
  },
  {
    id: 'q-automation-opex',
    categoryId: 'sdn-automation',
    questionEn: 'In what way does a network supervisor reduce maintenance costs while maintaining network integrity on a traditionally managed network?',
    questionRu: 'Каким образом руководитель сетевой службы снижает затраты на обслуживание, сохраняя целостность сети в сети с традиционным управлением?',
    correctAnswer: 'C. They use automation to centralize network-management tasks.',
    shortSummary: 'Использование автоматизации для централизации задач управления (Ansible, Python, контроллеры) убирает ручную рутину, снижает OpEx и исключает человеческие ошибки.',
    detailedExplanation: 'Неверные варианты:\n- **A (мониторинг)** — только предупреждает о сбоях, но не управляет конфигурациями.\n- **B (наём новых админов)** — увеличивает, а не снижает расходы.\n- **D (автоматизация тикетов проверки)** — касается только ITSM-учёта заявок.',
    tags: ['Automation', 'OpEx', 'Centralization'],
    imageData: null,
    createdAt: 1700000114000
  },
  {
    id: 'q-escalation',
    categoryId: 'ip-troubleshooting',
    questionEn: 'When is the most appropriate time to escalate an issue that you are troubleshooting?',
    questionRu: 'Когда наиболее уместно эскалировать проблему, которую вы устраняете?',
    correctAnswer: 'A. When you lack the proper [permissions/authority] to resolve the issue.',
    shortSummary: 'Эскалация на более высокий уровень поддержки нужна, когда у вас не хватает прав доступа/полномочий или компетенций для решения проблемы.',
    detailedExplanation: 'Неверные варианты:\n- **B (более срочная задача)** — повод сменить приоритет или передать коллеге своего уровня, но не эскалация наверх.\n- **C (собрали всю информацию)** — это только 2-й шаг траблшутинга; дальше нужно выдвинуть гипотезу самому.\n- **D (прошло 30 минут)** — единого жёсткого таймера в 30 минут не существует.',
    tags: ['Troubleshooting', 'Escalation'],
    imageData: null,
    createdAt: 1700000115000
  },
  {
    id: 'q-oob-situations',
    categoryId: 'ip-troubleshooting',
    questionEn: 'In which two situations should you use out-of-band management?',
    questionRu: 'В каких двух ситуациях следует использовать внеполосное управление (out-of-band management)?',
    correctAnswer: 'A. when a network device fails to forward packets\nB. when you require ROMMON access',
    shortSummary: 'Out-of-Band (консольный порт / выделенный Mgmt-канал) незаменим, когда устройство перестало пересылать сетевые пакеты или нужен доступ к загрузчику ROMMON.',
    detailedExplanation: 'Неверные варианты:\n- **C (одновременный доступ систем мониторинга)** и **D (доступ админов из разных локаций)** — это сценарии **In-Band** (SSH/SNMP по рабочей сети).\n- **E (завис Control Plane)** — если завис сам процессор/Control Plane, устройство не ответит даже через консоль.',
    tags: ['OOB', 'ROMMON', 'Console', 'Troubleshooting'],
    imageData: null,
    createdAt: 1700000116000
  }
];

// ============================================================================
// ZERO-DEPENDENCY MARKDOWN RENDERER (TABLES, CODE BLOCKS, CALLOUTS, LISTS)
// ============================================================================
function renderInlineMarkdown(text) {
  if (!text) return null;
  const parts = [];
  let remaining = text;
  let key = 0;

  const regex = /(\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*)/;
  while (remaining.length > 0) {
    const match = remaining.match(regex);
    if (!match) {
      parts.push(<React.Fragment key={key++}>{remaining}</React.Fragment>);
      break;
    }
    if (match.index > 0) {
      parts.push(<React.Fragment key={key++}>{remaining.slice(0, match.index)}</React.Fragment>);
    }
    if (match[2]) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-100">
          {match[2]}
        </strong>
      );
    } else if (match[3]) {
      parts.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 mx-0.5 text-[0.88em] font-mono bg-slate-800/90 text-cyan-300 border border-slate-700/80 rounded"
        >
          {match[3]}
        </code>
      );
    } else if (match[4]) {
      parts.push(
        <em key={key++} className="italic text-slate-300">
          {match[4]}
        </em>
      );
    }
    remaining = remaining.slice(match.index + match[0].length);
  }
  return parts;
}

function CodeBlock({ code, lang }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const textarea = document.createElement('textarea');
    textarea.value = code;
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (e) {
      // ignore
    }
    document.body.removeChild(textarea);
  };

  return (
    <div className="my-4 rounded-xl overflow-hidden border border-slate-700/80 bg-slate-950/90 shadow-inner">
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-900/90 border-b border-slate-800 text-xs text-slate-400">
        <span className="font-mono uppercase tracking-wider text-slate-500">{lang || 'CLI'}</span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 px-2 py-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-cyan-300 transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Скопировано' : 'Копировать'}</span>
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-sm font-mono leading-relaxed text-emerald-300/95">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function MarkdownView({ content }) {
  if (!content) return null;

  const lines = content.split('\n');
  const elements = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      elements.push(<CodeBlock key={`code-${i}`} code={codeLines.join('\n')} lang={lang} />);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim())) {
      elements.push(<hr key={`hr-${i}`} className="my-5 border-slate-800" />);
      i++;
      continue;
    }

    // Headings
    if (line.startsWith('### ')) {
      elements.push(
        <h3 key={`h3-${i}`} className="text-lg font-bold text-slate-100 mt-6 mb-2.5 flex items-center gap-2">
          <span className="w-1.5 h-5 rounded-full bg-cyan-500 inline-block shrink-0" />
          {renderInlineMarkdown(line.slice(4))}
        </h3>
      );
      i++;
      continue;
    }
    if (line.startsWith('## ')) {
      elements.push(
        <h2 key={`h2-${i}`} className="text-xl font-bold text-white mt-7 mb-3 pb-1.5 border-b border-slate-800">
          {renderInlineMarkdown(line.slice(3))}
        </h2>
      );
      i++;
      continue;
    }
    if (line.startsWith('# ')) {
      elements.push(
        <h1 key={`h1-${i}`} className="text-2xl font-bold text-white mt-6 mb-3">
          {renderInlineMarkdown(line.slice(2))}
        </h1>
      );
      i++;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('> ')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      elements.push(
        <blockquote
          key={`bq-${i}`}
          className="my-4 pl-4 pr-4 py-3 rounded-r-xl border-l-4 border-cyan-500 bg-cyan-500/10 text-slate-200 text-sm leading-relaxed"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx} className={idx > 0 ? 'mt-1.5' : ''}>
              {renderInlineMarkdown(ql)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Markdown Table
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|[\s:-]+\|/.test(lines[i + 1].trim())) {
      const parseRow = (rowStr) =>
        rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseRow(line);
      i += 2; // skip header and separator
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }

      elements.push(
        <div key={`tbl-${i}`} className="my-4 overflow-x-auto rounded-xl border border-slate-700/80">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="bg-slate-800/90 text-slate-200 border-b border-slate-700">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-4 py-2.5 font-semibold whitespace-nowrap">
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-900/50">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-800/40 transition-colors">
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-4 py-2.5 text-slate-300 align-top leading-relaxed">
                      {cell.split(/<br\s*\/?>/i).map((subLine, sIdx) => (
                        <div key={sIdx} className={sIdx > 0 ? 'mt-1' : ''}>
                          {renderInlineMarkdown(subLine)}
                        </div>
                      ))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const listItems = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      elements.push(
        <ul key={`ul-${i}`} className="my-3 space-y-1.5 pl-1">
          {listItems.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-slate-300 leading-relaxed">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mt-2.5 shrink-0" />
              <span>{renderInlineMarkdown(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const listItems = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      elements.push(
        <ol key={`ol-${i}`} className="my-3 space-y-2 pl-1">
          {listItems.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-slate-300 leading-relaxed">
              <span className="text-xs font-bold font-mono text-cyan-400 bg-cyan-500/10 border border-cyan-500/30 rounded-md w-5 h-5 flex items-center justify-center mt-0.5 shrink-0">
                {idx + 1}
              </span>
              <span>{renderInlineMarkdown(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Empty line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Regular paragraph
    elements.push(
      <p key={`p-${i}`} className="my-2.5 text-slate-300 leading-relaxed">
        {renderInlineMarkdown(line)}
      </p>
    );
    i++;
  }

  return <div className="text-[15px]">{elements}</div>;
}

// ============================================================================
// MAIN APPLICATION COMPONENT
// ============================================================================
export default function App() {
  // Auth & loading state
  const [user, setUser] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [usingLocalFallback, setUsingLocalFallback] = useState(!db);

  // Core data state
  const [categories, setCategories] = useState([]);
  const [articles, setArticles] = useState([]);
  const [questions, setQuestions] = useState([]);

  // Navigation & UI state
  const [selectedCategoryId, setSelectedCategoryId] = useState('wireless-wlc');
  const [activeSubTab, setActiveSubTab] = useState('theory'); // 'theory' | 'questions'
  const [selectedArticleId, setSelectedArticleId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTagFilter, setSelectedTagFilter] = useState('');
  const [quizMode, setQuizMode] = useState(false);
  const [revealedQuestions, setRevealedQuestions] = useState({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Toast notifications
  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev && Date.now() - prev.id >= 3400 ? null : prev));
    }, 3500);
  }, []);

  // Modals state
  const [categoryModal, setCategoryModal] = useState({ open: false, editing: null });
  const [articleModal, setArticleModal] = useState({ open: false, editing: null, mode: 'ai' });
  const [screenshotModal, setScreenshotModal] = useState({ open: false, editing: null, initialImage: null });
  const [lightboxImage, setLightboxImage] = useState(null);
  const [confirmModal, setConfirmModal] = useState({ open: false, title: '', message: '', onConfirm: null });
  const [generatingFromQuestionId, setGeneratingFromQuestionId] = useState(null);

  const importFileRef = useRef(null);

  // ==========================================================================
  // 1. AUTHENTICATION & SEEDING
  // ==========================================================================
  useEffect(() => {
    if (!auth || !db) {
      setUsingLocalFallback(true);
      setCategories(SEED_CATEGORIES);
      setArticles(SEED_ARTICLES);
      setQuestions(SEED_QUESTIONS);
      setIsInitializing(false);
      return;
    }

    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('Auth error:', err);
        setUsingLocalFallback(true);
        setCategories(SEED_CATEGORIES);
        setArticles(SEED_ARTICLES);
        setQuestions(SEED_QUESTIONS);
        setIsInitializing(false);
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        setIsInitializing(false);
      }
    });

    initAuth();
    return () => unsubscribe();
  }, []);

  // Seed Firestore once if empty
  useEffect(() => {
    if (!user || !db || usingLocalFallback) return;

    const checkAndSeed = async () => {
      try {
        const metaRef = doc(db, 'artifacts', appId, 'users', user.uid, 'meta', 'init');
        const metaSnap = await getDoc(metaRef);
        if (!metaSnap.exists()) {
          const batch = writeBatch(db);
          SEED_CATEGORIES.forEach((cat) => {
            const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'categories', cat.id);
            batch.set(ref, cat);
          });
          SEED_ARTICLES.forEach((art) => {
            const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'articles', art.id);
            batch.set(ref, art);
          });
          SEED_QUESTIONS.forEach((q) => {
            const ref = doc(db, 'artifacts', appId, 'users', user.uid, 'questions', q.id);
            batch.set(ref, q);
          });
          batch.set(metaRef, { seeded: true, createdAt: Date.now() });
          await batch.commit();
        }
      } catch (err) {
        console.error('Seed error:', err);
      }
    };

    checkAndSeed();
  }, [user, usingLocalFallback]);

  // Real-time Firestore listeners
  useEffect(() => {
    if (!user || !db || usingLocalFallback) return;

    const catRef = collection(db, 'artifacts', appId, 'users', user.uid, 'categories');
    const artRef = collection(db, 'artifacts', appId, 'users', user.uid, 'articles');
    const qRef = collection(db, 'artifacts', appId, 'users', user.uid, 'questions');

    const unsubCats = onSnapshot(
      catRef,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (a.order || 999) - (b.order || 999));
        setCategories(list);
      },
      (err) => console.error('Categories snapshot error:', err)
    );

    const unsubArts = onSnapshot(
      artRef,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setArticles(list);
      },
      (err) => console.error('Articles snapshot error:', err)
    );

    const unsubQs = onSnapshot(
      qRef,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setQuestions(list);
      },
      (err) => console.error('Questions snapshot error:', err)
    );

    return () => {
      unsubCats();
      unsubArts();
      unsubQs();
    };
  }, [user, usingLocalFallback]);

  // Keep selectedCategoryId valid
  useEffect(() => {
    if (categories.length > 0 && !categories.find((c) => c.id === selectedCategoryId)) {
      setSelectedCategoryId(categories[0].id);
    }
  }, [categories, selectedCategoryId]);

  // ==========================================================================
  // 2. GLOBAL CTRL+V SCREENSHOT PASTE LISTENER
  // ==========================================================================
  useEffect(() => {
    const handleGlobalPaste = async (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            try {
              const compressed = await compressImageFile(file);
              setScreenshotModal({ open: true, editing: null, initialImage: compressed });
              showToast('Скриншот вставлен из буфера! Нажмите «Разобрать через Gemini»');
            } catch (err) {
              showToast('Не удалось обработать изображение', 'error');
            }
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [showToast]);

  // ==========================================================================
  // 3. CRUD OPERATIONS (FIRESTORE + LOCAL FALLBACK)
  // ==========================================================================
  const saveCategory = async (catData) => {
    const isEdit = Boolean(catData.id && categories.some((c) => c.id === catData.id));
    const id = isEdit ? catData.id : `cat-${Date.now()}`;
    const payload = {
      id,
      name: catData.name.trim(),
      icon: catData.icon || '📘',
      color: catData.color || 'cyan',
      order: isEdit ? catData.order : categories.length + 1
    };

    if (usingLocalFallback || !user || !db) {
      setCategories((prev) => (isEdit ? prev.map((c) => (c.id === id ? payload : c)) : [...prev, payload]));
    } else {
      await setDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'categories', id), payload);
    }
    setSelectedCategoryId(id);
    showToast(isEdit ? 'Раздел обновлён' : `Раздел «${payload.name}» создан`);
  };

  const deleteCategory = async (catId) => {
    if (categories.length <= 1) {
      showToast('Нельзя удалить последний оставшийся раздел', 'error');
      return;
    }
    const catArticles = articles.filter((a) => a.categoryId === catId);
    const catQuestions = questions.filter((q) => q.categoryId === catId);

    if (usingLocalFallback || !user || !db) {
      setCategories((prev) => prev.filter((c) => c.id !== catId));
      setArticles((prev) => prev.filter((a) => a.categoryId !== catId));
      setQuestions((prev) => prev.filter((q) => q.categoryId !== catId));
    } else {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'artifacts', appId, 'users', user.uid, 'categories', catId));
      catArticles.forEach((a) => batch.delete(doc(db, 'artifacts', appId, 'users', user.uid, 'articles', a.id)));
      catQuestions.forEach((q) => batch.delete(doc(db, 'artifacts', appId, 'users', user.uid, 'questions', q.id)));
      await batch.commit();
    }
    showToast('Раздел и его материалы удалены');
  };

  const saveArticle = async (artData) => {
    const isEdit = Boolean(artData.id && articles.some((a) => a.id === artData.id));
    const id = isEdit ? artData.id : `art-${Date.now()}`;
    const payload = {
      id,
      categoryId: artData.categoryId || selectedCategoryId,
      title: artData.title.trim(),
      content: artData.content,
      tags: artData.tags || [],
      learned: Boolean(artData.learned),
      createdAt: isEdit ? artData.createdAt : Date.now()
    };

    if (usingLocalFallback || !user || !db) {
      setArticles((prev) => (isEdit ? prev.map((a) => (a.id === id ? payload : a)) : [payload, ...prev]));
    } else {
      await setDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'articles', id), payload);
    }
    setSelectedCategoryId(payload.categoryId);
    setActiveSubTab('theory');
    setSelectedArticleId(id);
    showToast(isEdit ? 'Статья сохранена' : 'Статья добавлена в раздел');
  };

  const toggleArticleLearned = async (article) => {
    const updated = { ...article, learned: !article.learned };
    if (usingLocalFallback || !user || !db) {
      setArticles((prev) => prev.map((a) => (a.id === article.id ? updated : a)));
    } else {
      await updateDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'articles', article.id), {
        learned: updated.learned
      });
    }
  };

  const deleteArticle = async (articleId) => {
    if (usingLocalFallback || !user || !db) {
      setArticles((prev) => prev.filter((a) => a.id !== articleId));
    } else {
      await deleteDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'articles', articleId));
    }
    if (selectedArticleId === articleId) setSelectedArticleId(null);
    showToast('Статья удалена');
  };

  const saveQuestion = async (qData) => {
    const isEdit = Boolean(qData.id && questions.some((q) => q.id === qData.id));
    const id = isEdit ? qData.id : `q-${Date.now()}`;
    const payload = {
      id,
      categoryId: qData.categoryId || selectedCategoryId,
      questionEn: qData.questionEn || '',
      questionRu: qData.questionRu || '',
      correctAnswer: qData.correctAnswer || '',
      shortSummary: qData.shortSummary || '',
      detailedExplanation: qData.detailedExplanation || '',
      tags: qData.tags || [],
      imageData: qData.imageData || null,
      createdAt: isEdit ? qData.createdAt : Date.now()
    };

    if (usingLocalFallback || !user || !db) {
      setQuestions((prev) => (isEdit ? prev.map((q) => (q.id === id ? payload : q)) : [payload, ...prev]));
    } else {
      await setDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'questions', id), payload);
    }
    setSelectedCategoryId(payload.categoryId);
    setActiveSubTab('questions');
    showToast(isEdit ? 'Карточка обновлена' : 'Вопрос сохранён в базу');
  };

  const deleteQuestion = async (qId) => {
    if (usingLocalFallback || !user || !db) {
      setQuestions((prev) => prev.filter((q) => q.id !== qId));
    } else {
      await deleteDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'questions', qId));
    }
    showToast('Вопрос удалён');
  };

  // ==========================================================================
  // 4. GENERATE THEORY ARTICLE DIRECTLY FROM A QUESTION CARD
  // ==========================================================================
  const handleCreateTheoryFromQuestion = async (q) => {
    setGeneratingFromQuestionId(q.id);
    try {
      const cat = categories.find((c) => c.id === q.categoryId);
      const systemPrompt =
        'Ты — опытный сетевой архитектор (CCIE) и преподаватель CCNA 200-301 / Windows Server. Пиши на русском языке, чётко, структурированно и без воды, используя Markdown: заголовки ###, таблицы сравнения, блоки кода CLI (```text) и блок-цитату (> **Запоминалка:** ...) в конце.';
      const userPrompt = `Создай полноценную учебную статью-шпаргалку для конспекта (раздел «${cat?.name || 'Сети'}») на основе следующего экзаменационного вопроса:

Вопрос: ${q.questionEn}
Перевод: ${q.questionRu}
Правильный ответ: ${q.correctAnswer}
Разбор: ${q.detailedExplanation}

Включи в статью:
1. Понятное объяснение технологии и зачем она нужна.
2. Таблицу сравнения ключевых режимов/понятий.
3. Примеры команд CLI или настроек (если применимо).
4. Короткую запоминалку для экзамена.

В самой первой строке напиши ТОЛЬКО заголовок статьи (без символа #), а со следующей строки — тело статьи в Markdown.`;

      const text = await callGeminiWithRetry({
        contents: [{ parts: [{ text: userPrompt }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] }
      });

      const lines = text.trim().split('\n');
      const generatedTitle = lines[0].replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').trim();
      const generatedBody = lines.slice(1).join('\n').trim();

      await saveArticle({
        categoryId: q.categoryId,
        title: generatedTitle || `Теория: ${q.tags?.[0] || 'Новая тема'}`,
        content: generatedBody || text,
        tags: q.tags || [],
        learned: false
      });
      showToast('Теоретическая статья создана и добавлена в раздел!');
    } catch (err) {
      showToast('Ошибка генерации теории через Gemini', 'error');
    } finally {
      setGeneratingFromQuestionId(null);
    }
  };

  // ==========================================================================
  // 5. EXPORT / IMPORT (JSON & MARKDOWN)
  // ==========================================================================
  const handleExportJSON = () => {
    const data = {
      version: 1,
      exportedAt: new Date().toISOString(),
      categories,
      articles,
      questions
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `netstudy-hub-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Резервная копия JSON скачана');
  };

  const handleImportJSON = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.articles) || !Array.isArray(parsed.questions)) {
        throw new Error('Неверный формат файла');
      }

      if (usingLocalFallback || !user || !db) {
        setCategories(parsed.categories);
        setArticles(parsed.articles);
        setQuestions(parsed.questions);
      } else {
        const batch = writeBatch(db);
        parsed.categories.forEach((c) =>
          batch.set(doc(db, 'artifacts', appId, 'users', user.uid, 'categories', c.id), c)
        );
        parsed.articles.forEach((a) =>
          batch.set(doc(db, 'artifacts', appId, 'users', user.uid, 'articles', a.id), a)
        );
        parsed.questions.forEach((q) =>
          batch.set(doc(db, 'artifacts', appId, 'users', user.uid, 'questions', q.id), q)
        );
        await batch.commit();
      }
      showToast(`Импортировано: ${parsed.categories.length} разд., ${parsed.articles.length} ст., ${parsed.questions.length} вопр.`);
    } catch (err) {
      showToast('Ошибка импорта JSON: проверьте файл', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleExportMarkdown = () => {
    let md = `# NetStudy Hub — Учебный конспект\nЭкспортировано: ${new Date().toLocaleDateString('ru-RU')}\n\n`;
    categories.forEach((cat) => {
      md += `---\n\n# ${cat.icon} ${cat.name}\n\n`;
      const catArts = articles.filter((a) => a.categoryId === cat.id);
      const catQs = questions.filter((q) => q.categoryId === cat.id);

      if (catArts.length > 0) {
        md += `## 📖 Теория и шпаргалки\n\n`;
        catArts.forEach((a) => {
          md += `### ${a.title}\n${a.tags?.length ? `*Теги: ${a.tags.join(', ')}*\n\n` : ''}${a.content}\n\n`;
        });
      }

      if (catQs.length > 0) {
        md += `## 🎯 Вопросы и разборы\n\n`;
        catQs.forEach((q, idx) => {
          md += `### Вопрос ${idx + 1}\n`;
          if (q.questionEn) md += `**EN:** ${q.questionEn}\n\n`;
          if (q.questionRu) md += `**RU:** ${q.questionRu}\n\n`;
          md += `**Ответ:**\n${q.correctAnswer}\n\n`;
          if (q.shortSummary) md += `**Мини-пояснение:** ${q.shortSummary}\n\n`;
          if (q.detailedExplanation) md += `**Подробный разбор:**\n${q.detailedExplanation}\n\n`;
        });
      }
    });

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `netstudy-conspect-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Конспект экспортирован в Markdown (.md)');
  };

  // ==========================================================================
  // 6. DERIVED & FILTERED DATA
  // ==========================================================================
  const currentCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || categories[0],
    [categories, selectedCategoryId]
  );

  const isGlobalSearch = searchQuery.trim().length > 0;
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredArticles = useMemo(() => {
    return articles.filter((a) => {
      if (!isGlobalSearch && a.categoryId !== selectedCategoryId) return false;
      if (selectedTagFilter && !(a.tags || []).includes(selectedTagFilter)) return false;
      if (!isGlobalSearch) return true;
      return (
        a.title.toLowerCase().includes(normalizedQuery) ||
        a.content.toLowerCase().includes(normalizedQuery) ||
        (a.tags || []).some((t) => t.toLowerCase().includes(normalizedQuery))
      );
    });
  }, [articles, selectedCategoryId, isGlobalSearch, normalizedQuery, selectedTagFilter]);

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (!isGlobalSearch && q.categoryId !== selectedCategoryId) return false;
      if (selectedTagFilter && !(q.tags || []).includes(selectedTagFilter)) return false;
      if (!isGlobalSearch) return true;
      return (
        (q.questionEn || '').toLowerCase().includes(normalizedQuery) ||
        (q.questionRu || '').toLowerCase().includes(normalizedQuery) ||
        (q.correctAnswer || '').toLowerCase().includes(normalizedQuery) ||
        (q.shortSummary || '').toLowerCase().includes(normalizedQuery) ||
        (q.detailedExplanation || '').toLowerCase().includes(normalizedQuery) ||
        (q.tags || []).some((t) => t.toLowerCase().includes(normalizedQuery))
      );
    });
  }, [questions, selectedCategoryId, isGlobalSearch, normalizedQuery, selectedTagFilter]);

  const currentCategoryTags = useMemo(() => {
    const tagSet = new Set();
    const source = activeSubTab === 'theory' ? articles : questions;
    source
      .filter((item) => isGlobalSearch || item.categoryId === selectedCategoryId)
      .forEach((item) => (item.tags || []).forEach((t) => tagSet.add(t)));
    return Array.from(tagSet).sort();
  }, [articles, questions, activeSubTab, selectedCategoryId, isGlobalSearch]);

  const learnedStats = useMemo(() => {
    const total = articles.length;
    const learned = articles.filter((a) => a.learned).length;
    return { total, learned, pct: total ? Math.round((learned / total) * 100) : 0 };
  }, [articles]);

  const selectedArticle = useMemo(
    () => articles.find((a) => a.id === selectedArticleId) || null,
    [articles, selectedArticleId]
  );

  // ==========================================================================
  // RENDER LOADING SCREEN
  // ==========================================================================
  if (isInitializing) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-10 h-10 text-cyan-400 animate-spin" />
        <p className="text-sm text-slate-400">Загрузка базы знаний NetStudy Hub...</p>
      </div>
    );
  }

  const theme = COLOR_THEMES[currentCategory?.color] || COLOR_THEMES.cyan;

  // ==========================================================================
  // RENDER MAIN LAYOUT
  // ==========================================================================
  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 flex font-sans selection:bg-cyan-500/30 selection:text-cyan-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* ==================================================================== */}
      {/* SIDEBAR NAVIGATION                                                   */}
      {/* ==================================================================== */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-72 bg-slate-900/95 border-r border-slate-800/90 flex flex-col transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="p-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <Layers className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="font-bold text-base text-white tracking-tight leading-none">NetStudy Hub</h1>
              <p className="text-[11px] text-slate-400 mt-1">CCNA 200-301 & SysAdmin</p>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Global Search */}
        <div className="p-3 border-b border-slate-800/60">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по всей базе..."
              className="w-full pl-9 pr-8 py-2 text-sm bg-slate-950/80 border border-slate-800 rounded-xl text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/40"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Progress Widget */}
        <div className="px-4 py-3 border-b border-slate-800/60">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-slate-400 font-medium">Изучено теории</span>
            <span className="text-cyan-400 font-mono font-semibold">
              {learnedStats.learned}/{learnedStats.total} ({learnedStats.pct}%)
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
              style={{ width: `${learnedStats.pct}%` }}
            />
          </div>
        </div>

        {/* Categories List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Разделы ({categories.length})
            </span>
          </div>

          {categories.map((cat) => {
            const cTheme = COLOR_THEMES[cat.color] || COLOR_THEMES.cyan;
            const artCount = articles.filter((a) => a.categoryId === cat.id).length;
            const qCount = questions.filter((q) => q.categoryId === cat.id).length;
            const isActive = !isGlobalSearch && selectedCategoryId === cat.id;

            return (
              <div
                key={cat.id}
                onClick={() => {
                  setSelectedCategoryId(cat.id);
                  setSelectedArticleId(null);
                  setSelectedTagFilter('');
                  setSearchQuery('');
                  setMobileMenuOpen(false);
                }}
                className={`group flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer border transition-all ${
                  isActive
                    ? `${cTheme.activeBg} shadow-sm`
                    : 'border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-base shrink-0">{cat.icon}</span>
                  <span className="text-sm font-medium truncate">{cat.name}</span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <div className="hidden group-hover:flex items-center gap-0.5 mr-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setCategoryModal({ open: true, editing: cat });
                      }}
                      title="Редактировать раздел"
                      className="p-1 rounded hover:bg-slate-700/80 text-slate-400 hover:text-white"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmModal({
                          open: true,
                          title: `Удалить раздел «${cat.name}»?`,
                          message: `Будут безвозвратно удалены все статьи (${artCount}) и вопросы (${qCount}) в этом разделе.`,
                          onConfirm: () => deleteCategory(cat.id)
                        });
                      }}
                      title="Удалить раздел"
                      className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <span
                    className={`text-[11px] font-mono px-1.5 py-0.5 rounded-md ${
                      isActive ? 'bg-slate-950/50 text-slate-200' : 'bg-slate-800/80 text-slate-400'
                    }`}
                    title={`Статей: ${artCount}, Вопросов: ${qCount}`}
                  >
                    {artCount + qCount}
                  </span>
                </div>
              </div>
            );
          })}

          {/* Add New Category Button */}
          <button
            onClick={() => setCategoryModal({ open: true, editing: null })}
            className="w-full mt-3 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-slate-700 hover:border-cyan-500/60 bg-slate-900/40 hover:bg-cyan-500/10 text-slate-300 hover:text-cyan-300 text-sm font-medium transition-all"
          >
            <FolderPlus className="w-4 h-4" />
            <span>+ Новый раздел</span>
          </button>
        </div>

        {/* Backup & Export Footer */}
        <div className="p-3 border-t border-slate-800/80 bg-slate-950/40 space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={handleExportJSON}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs text-slate-300 hover:text-white border border-slate-700/60 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Экспорт JSON</span>
            </button>
            <button
              onClick={() => importFileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs text-slate-300 hover:text-white border border-slate-700/60 transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-400" />
              <span>Импорт JSON</span>
            </button>
            <input
              ref={importFileRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={handleImportJSON}
            />
          </div>
          <button
            onClick={handleExportMarkdown}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800/50 hover:bg-slate-800 text-xs text-slate-300 hover:text-white border border-slate-700/50 transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            <span>Экспорт конспекта в Markdown (.md)</span>
          </button>
        </div>
      </aside>

      {/* ==================================================================== */}
      {/* MAIN CONTENT AREA                                                    */}
      {/* ==================================================================== */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Sticky Header */}
        <header className="sticky top-0 z-30 bg-slate-950/85 backdrop-blur-md border-b border-slate-800/80 px-4 sm:px-6 py-3.5">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
              >
                <Menu className="w-5 h-5" />
              </button>

              {isGlobalSearch ? (
                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                    <Search className="w-5 h-5 text-cyan-400" />
                    Результаты поиска: «{searchQuery}»
                  </h2>
                  <p className="text-xs text-slate-400">
                    Найдено статей: {filteredArticles.length} · вопросов: {filteredQuestions.length}
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl ${theme.bg} border ${theme.border} flex items-center justify-center text-xl shrink-0`}
                  >
                    {currentCategory?.icon}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-bold text-white truncate">{currentCategory?.name}</h2>
                    <p className="text-xs text-slate-400">
                      Статей: {filteredArticles.length} · Вопросов: {filteredQuestions.length}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Smart Screenshot Upload Button */}
            <button
              onClick={() => setScreenshotModal({ open: true, editing: null, initialImage: null })}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-sm font-semibold shadow-lg shadow-cyan-900/30 transition-all active:scale-[0.98]"
            >
              <Sparkles className="w-4 h-4" />
              <span>+ Разобрать скриншот (ИИ)</span>
              <span className="hidden sm:inline-block text-[10px] font-mono bg-white/20 px-1.5 py-0.5 rounded">
                Ctrl+V
              </span>
            </button>
          </div>

          {/* Sub-tabs & Action Row */}
          <div className="max-w-5xl mx-auto mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center bg-slate-900/90 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => {
                  setActiveSubTab('theory');
                  setSelectedTagFilter('');
                }}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  activeSubTab === 'theory'
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <BookOpen className="w-4 h-4 text-cyan-400" />
                <span>Теория и шпаргалки</span>
                <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-950/60 text-slate-300">
                  {filteredArticles.length}
                </span>
              </button>

              <button
                onClick={() => {
                  setActiveSubTab('questions');
                  setSelectedArticleId(null);
                  setSelectedTagFilter('');
                }}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  activeSubTab === 'questions'
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <HelpCircle className="w-4 h-4 text-blue-400" />
                <span>Вопросы и скриншоты</span>
                <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-950/60 text-slate-300">
                  {filteredQuestions.length}
                </span>
              </button>
            </div>

            {/* Contextual Right Controls */}
            {activeSubTab === 'theory' ? (
              <button
                onClick={() => setArticleModal({ open: true, editing: null, mode: 'ai' })}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium border border-slate-700 transition-colors"
              >
                <Plus className="w-4 h-4 text-cyan-400" />
                <span>Добавить теорию</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setQuizMode(!quizMode);
                    setRevealedQuestions({});
                  }}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium border transition-all ${
                    quizMode
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {quizMode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  <span>{quizMode ? 'Режим проверки: ВКЛ' : 'Режим проверки (Скрыть ответы)'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Tag Filter Bar */}
          {currentCategoryTags.length > 0 && !selectedArticle && (
            <div className="max-w-5xl mx-auto mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
              <Tag className="w-3.5 h-3.5 text-slate-500 shrink-0 mr-1" />
              <button
                onClick={() => setSelectedTagFilter('')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors ${
                  selectedTagFilter === ''
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                Все теги
              </button>
              {currentCategoryTags.map((tag) => (
                <button
                  key={tag}
                  onClick={() => setSelectedTagFilter(selectedTagFilter === tag ? '' : tag)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-colors ${
                    selectedTagFilter === tag
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 p-4 sm:p-6">
          <div className="max-w-5xl mx-auto">
            {/* ============================================================== */}
            {/* SUB-TAB 1: THEORY & CHEAT SHEETS                               */}
            {/* ============================================================== */}
            {activeSubTab === 'theory' && (
              <>
                {selectedArticle ? (
                  /* Full Article Reader View */
                  <article className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 sm:p-8 shadow-xl">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-5 mb-6 border-b border-slate-800">
                      <button
                        onClick={() => setSelectedArticleId(null)}
                        className="text-sm text-cyan-400 hover:text-cyan-300 flex items-center gap-1.5 font-medium"
                      >
                        ← Назад к списку статей
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => toggleArticleLearned(selectedArticle)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            selectedArticle.learned
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                          }`}
                        >
                          {selectedArticle.learned ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Circle className="w-4 h-4" />
                          )}
                          <span>{selectedArticle.learned ? 'Изучено' : 'Отметить как изученное'}</span>
                        </button>

                        <button
                          onClick={() => setArticleModal({ open: true, editing: selectedArticle, mode: 'manual' })}
                          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700"
                          title="Редактировать"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        <button
                          onClick={() =>
                            setConfirmModal({
                              open: true,
                              title: 'Удалить статью?',
                              message: `Статья «${selectedArticle.title}» будет удалена без возможности восстановления.`,
                              onConfirm: () => deleteArticle(selectedArticle.id)
                            })
                          }
                          className="p-2 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-400 border border-slate-700"
                          title="Удалить"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight mb-3">
                      {selectedArticle.title}
                    </h1>

                    {selectedArticle.tags?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-6">
                        {selectedArticle.tags.map((t) => (
                          <span
                            key={t}
                            className="text-xs px-2.5 py-0.5 rounded-md bg-slate-800/90 text-cyan-300 border border-slate-700/80"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}

                    <MarkdownView content={selectedArticle.content} />
                  </article>
                ) : filteredArticles.length === 0 ? (
                  /* Empty Theory State */
                  <div className="text-center py-16 px-4 bg-slate-900/40 border border-dashed border-slate-800 rounded-2xl">
                    <BookMarked className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                    <h3 className="text-lg font-semibold text-slate-200 mb-1">
                      {isGlobalSearch ? 'Статей по запросу не найдено' : 'В этом разделе пока нет теории'}
                    </h3>
                    <p className="text-sm text-slate-400 max-w-md mx-auto mb-5">
                      Добавьте конспект вручную или попросите встроенный Gemini AI сгенерировать структурированную
                      шпаргалку с таблицами и командами CLI.
                    </p>
                    <button
                      onClick={() => setArticleModal({ open: true, editing: null, mode: 'ai' })}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-semibold transition-colors"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Сгенерировать теорию через ИИ</span>
                    </button>
                  </div>
                ) : (
                  /* Theory Articles Grid */
                  <div className="grid grid-cols-1 gap-4">
                    {filteredArticles.map((art) => {
                      const artCat = categories.find((c) => c.id === art.categoryId);
                      const previewText = art.content
                        .replace(/```[\s\S]*?```/g, '')
                        .replace(/[#*`>|]/g, '')
                        .replace(/\s+/g, ' ')
                        .trim()
                        .slice(0, 190);

                      return (
                        <div
                          key={art.id}
                          onClick={() => setSelectedArticleId(art.id)}
                          className={`group bg-slate-900/70 hover:bg-slate-900 border rounded-2xl p-5 cursor-pointer transition-all hover:shadow-lg hover:shadow-black/30 ${
                            art.learned ? 'border-emerald-500/30' : 'border-slate-800 hover:border-cyan-500/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0 flex-1">
                              {isGlobalSearch && artCat && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 mb-1.5">
                                  {artCat.icon} {artCat.name}
                                </span>
                              )}
                              <h3 className="text-lg font-bold text-slate-100 group-hover:text-cyan-300 transition-colors leading-snug">
                                {art.title}
                              </h3>
                              <p className="text-sm text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                                {previewText}...
                              </p>
                            </div>

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleArticleLearned(art);
                              }}
                              title={art.learned ? 'Снять отметку' : 'Отметить как изученное'}
                              className={`shrink-0 p-2 rounded-xl border transition-colors ${
                                art.learned
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                  : 'bg-slate-950/60 border-slate-800 text-slate-500 hover:text-slate-200'
                              }`}
                            >
                              {art.learned ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5" />}
                            </button>
                          </div>

                          <div className="mt-4 pt-3 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1.5">
                              {(art.tags || []).map((t) => (
                                <span
                                  key={t}
                                  className="text-[11px] px-2 py-0.5 rounded-md bg-slate-950/80 text-slate-400 border border-slate-800"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                            <span className="text-xs font-medium text-cyan-400 group-hover:translate-x-0.5 transition-transform">
                              Читать статью →
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {/* ============================================================== */}
            {/* SUB-TAB 2: QUESTIONS & SCREENSHOTS                             */}
            {/* ============================================================== */}
            {activeSubTab === 'questions' && (
              <>
                {filteredQuestions.length === 0 ? (
                  <div className="text-center py-16 px-4 bg-slate-900/40 border border-dashed border-slate-800 rounded-2xl">
                    <ImageIcon className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                    <h3 className="text-lg font-semibold text-slate-200 mb-1">
                      {isGlobalSearch ? 'Вопросов по запросу не найдено' : 'В этом разделе пока нет вопросов'}
                    </h3>
                    <p className="text-sm text-slate-400 max-w-md mx-auto mb-5">
                      Просто нажмите <kbd className="px-1.5 py-0.5 bg-slate-800 rounded text-xs">Ctrl+V</kbd> в любом
                      месте экрана, чтобы вставить скриншот из VCE Player — Gemini сам его разберёт и сохранит.
                    </p>
                    <button
                      onClick={() => setScreenshotModal({ open: true, editing: null, initialImage: null })}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-semibold transition-colors"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Загрузить скриншот</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {filteredQuestions.map((q) => {
                      const isAnswerVisible = !quizMode || Boolean(revealedQuestions[q.id]);
                      const qCat = categories.find((c) => c.id === q.categoryId);

                      return (
                        <QuestionCard
                          key={q.id}
                          question={q}
                          category={isGlobalSearch ? qCat : null}
                          isAnswerVisible={isAnswerVisible}
                          quizMode={quizMode}
                          onReveal={() => setRevealedQuestions((prev) => ({ ...prev, [q.id]: true }))}
                          onOpenLightbox={(img) => setLightboxImage(img)}
                          onEdit={() => setScreenshotModal({ open: true, editing: q, initialImage: q.imageData })}
                          onDelete={() =>
                            setConfirmModal({
                              open: true,
                              title: 'Удалить карточку вопроса?',
                              message: 'Вопрос и прикреплённый скриншот будут удалены безвозвратно.',
                              onConfirm: () => deleteQuestion(q.id)
                            })
                          }
                          onCreateTheory={() => handleCreateTheoryFromQuestion(q)}
                          isGeneratingTheory={generatingFromQuestionId === q.id}
                        />
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* ==================================================================== */}
      {/* MODALS                                                               */}
      {/* ==================================================================== */}
      {categoryModal.open && (
        <CategoryModal
          editing={categoryModal.editing}
          onClose={() => setCategoryModal({ open: false, editing: null })}
          onSave={async (data) => {
            await saveCategory(data);
            setCategoryModal({ open: false, editing: null });
          }}
        />
      )}

      {articleModal.open && (
        <ArticleModal
          editing={articleModal.editing}
          initialMode={articleModal.mode}
          categories={categories}
          defaultCategoryId={selectedCategoryId}
          onClose={() => setArticleModal({ open: false, editing: null, mode: 'ai' })}
          onSave={async (data) => {
            await saveArticle(data);
            setArticleModal({ open: false, editing: null, mode: 'ai' });
          }}
          showToast={showToast}
        />
      )}

      {screenshotModal.open && (
        <ScreenshotModal
          editing={screenshotModal.editing}
          initialImage={screenshotModal.initialImage}
          categories={categories}
          defaultCategoryId={selectedCategoryId}
          onClose={() => setScreenshotModal({ open: false, editing: null, initialImage: null })}
          onSave={async (data) => {
            await saveQuestion(data);
            setScreenshotModal({ open: false, editing: null, initialImage: null });
          }}
          showToast={showToast}
        />
      )}

      {/* Fullscreen Image Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-slate-800/90 text-white hover:bg-slate-700"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxImage}
            alt="Скриншот вопроса"
            className="max-w-full max-h-[92vh] rounded-xl border border-slate-700 shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmModal.open && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-start gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-rose-500/15 text-rose-400 shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">{confirmModal.title}</h3>
                <p className="text-sm text-slate-400 mt-1">{confirmModal.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 mt-6">
              <button
                onClick={() => setConfirmModal({ open: false, title: '', message: '', onConfirm: null })}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-200 font-medium"
              >
                Отмена
              </button>
              <button
                onClick={() => {
                  confirmModal.onConfirm?.();
                  setConfirmModal({ open: false, title: '', message: '', onConfirm: null });
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm text-white font-semibold"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 animate-fade-in">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-xl text-sm font-medium ${
              toast.type === 'error'
                ? 'bg-rose-950/95 border-rose-500/50 text-rose-200'
                : 'bg-slate-900/95 border-cyan-500/50 text-slate-100'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// QUESTION CARD COMPONENT
// ============================================================================
function QuestionCard({
  question,
  category,
  isAnswerVisible,
  quizMode,
  onReveal,
  onOpenLightbox,
  onEdit,
  onDelete,
  onCreateTheory,
  isGeneratingTheory
}) {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <div className="bg-slate-900/75 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
      {/* Card Header */}
      <div className="px-5 py-3.5 bg-slate-900/90 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {category && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 mr-1">
              {category.icon} {category.name}
            </span>
          )}
          {(question.tags || []).map((t) => (
            <span
              key={t}
              className="text-[11px] px-2 py-0.5 rounded-md bg-slate-950/80 text-slate-400 border border-slate-800"
            >
              #{t}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={onCreateTheory}
            disabled={isGeneratingTheory}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs font-medium transition-colors disabled:opacity-50"
            title="Сгенерировать полноценную теоретическую статью на основе этого вопроса"
          >
            {isGeneratingTheory ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5" />
            )}
            <span>{isGeneratingTheory ? 'Генерация...' : 'Создать теорию по теме'}</span>
          </button>

          <button
            onClick={onEdit}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Редактировать"
          >
            <Edit3 className="w-4 h-4" />
          </button>
          <button
            onClick={onDelete}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
            title="Удалить"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Card Body */}
      <div className="p-5 space-y-4">
        {/* Attached Screenshot */}
        {question.imageData && (
          <div
            onClick={() => onOpenLightbox(question.imageData)}
            className="relative group cursor-zoom-in rounded-xl overflow-hidden border border-slate-700/80 bg-slate-950 max-h-72 flex items-center justify-center"
          >
            <img
              src={question.imageData}
              alt="Скриншот экзаменационного вопроса"
              className="w-full max-h-72 object-contain"
            />
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/90 text-white text-xs font-medium border border-slate-700">
                <Maximize2 className="w-3.5 h-3.5" />
                Увеличить скриншот
              </span>
            </div>
          </div>
        )}

        {/* Question EN & RU */}
        <div className="space-y-2">
          {question.questionEn && (
            <p className="text-[15px] font-semibold text-white leading-relaxed">{question.questionEn}</p>
          )}
          {question.questionRu && (
            <p className="text-sm text-slate-400 italic leading-relaxed">{question.questionRu}</p>
          )}
        </div>

        {/* Answer & Explanation (Hidden in Quiz Mode until revealed) */}
        {!isAnswerVisible ? (
          <div className="pt-2">
            <button
              onClick={onReveal}
              className="w-full py-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Eye className="w-4 h-4" />
              <span>Показать правильный ответ и разбор</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3 pt-1">
            {/* Correct Answer Box */}
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
              <div className="text-[11px] uppercase tracking-wider font-bold text-emerald-400 mb-1">
                Правильный ответ
              </div>
              <div className="text-sm font-semibold text-emerald-100 whitespace-pre-line leading-relaxed">
                {question.correctAnswer}
              </div>
            </div>

            {/* Short Summary */}
            {question.shortSummary && (
              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 text-sm text-slate-300 leading-relaxed">
                <span className="font-semibold text-cyan-400">Суть: </span>
                {question.shortSummary}
              </div>
            )}

            {/* Expandable Detailed Breakdown */}
            {question.detailedExplanation && (
              <div>
                <button
                  onClick={() => setShowDetails(!showDetails)}
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-cyan-300 transition-colors"
                >
                  {showDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  <span>{showDetails ? 'Скрыть подробный разбор' : 'Показать подробный разбор и ловушки'}</span>
                </button>
                {showDetails && (
                  <div className="mt-2.5 p-4 rounded-xl bg-slate-950/60 border border-slate-800/90">
                    <MarkdownView content={question.detailedExplanation} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// CATEGORY CREATE / EDIT MODAL
// ============================================================================
function CategoryModal({ editing, onClose, onSave }) {
  const [name, setName] = useState(editing?.name || '');
  const [icon, setIcon] = useState(editing?.icon || '📘');
  const [color, setColor] = useState(editing?.color || 'cyan');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSave({
        id: editing?.id,
        order: editing?.order,
        name,
        icon,
        color
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-bold text-white">
            {editing ? 'Редактировать раздел' : 'Новый раздел конспекта'}
          </h3>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">Название раздела</label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например: Linux & Docker, OSPF Labs, Cloud AWS..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">Иконка</label>
            <div className="grid grid-cols-8 gap-1.5">
              {EMOJI_PRESETS.map((em) => (
                <button
                  type="button"
                  key={em}
                  onClick={() => setIcon(em)}
                  className={`h-9 rounded-lg text-lg flex items-center justify-center border transition-all ${
                    icon === em
                      ? 'bg-cyan-500/20 border-cyan-500 scale-105'
                      : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">Цвет акцента</label>
            <div className="grid grid-cols-4 gap-2">
              {Object.entries(COLOR_THEMES).map(([key, val]) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => setColor(key)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs transition-all ${
                    color === key
                      ? `${val.bg} ${val.border} text-white font-semibold`
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${val.dot}`} />
                  <span className="truncate">{val.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-300"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-sm text-white font-semibold disabled:opacity-50"
            >
              {saving ? 'Сохранение...' : editing ? 'Сохранить' : 'Создать раздел'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// ARTICLE CREATE / EDIT MODAL (AI GENERATOR + MANUAL MARKDOWN EDITOR)
// ============================================================================
function ArticleModal({ editing, initialMode, categories, defaultCategoryId, onClose, onSave, showToast }) {
  const [mode, setMode] = useState(editing ? 'manual' : initialMode);
  const [categoryId, setCategoryId] = useState(editing?.categoryId || defaultCategoryId);
  const [aiTopic, setAiTopic] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  const [title, setTitle] = useState(editing?.title || '');
  const [content, setContent] = useState(editing?.content || '');
  const [tagsInput, setTagsInput] = useState((editing?.tags || []).join(', '));
  const [previewMode, setPreviewMode] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleGenerateAI = async () => {
    if (!aiTopic.trim()) return;
    setIsGenerating(true);
    try {
      const cat = categories.find((c) => c.id === categoryId);
      const systemPrompt =
        'Ты — опытный сетевой архитектор (CCIE) и системный администратор. Напиши качественную, понятную учебную статью-конспект на русском языке в формате Markdown: используй заголовки ###, таблицы сравнения, блоки кода (```text) для команд CLI и блок-цитату (> **Запоминалка:** ...) в конце.';
      const userPrompt = `Напиши подробный, но структурированный учебный конспект для раздела «${
        cat?.name || 'Сети'
      }» по теме: «${aiTopic.trim()}».
В первой строке укажи ТОЛЬКО заголовок статьи (без #).
Во второй строке укажи 3-5 тегов через запятую с префиксом TAGS: (например: TAGS: OSPF, LSA, Routing).
С третьей строки напиши саму статью в Markdown.`;

      const text = await callGeminiWithRetry({
        contents: [{ parts: [{ text: userPrompt }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] }
      });

      const lines = text.trim().split('\n');
      const parsedTitle = lines[0].replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').trim();
      let bodyStartIndex = 1;
      let parsedTags = [];

      if (lines[1] && lines[1].toUpperCase().startsWith('TAGS:')) {
        parsedTags = lines[1]
          .slice(5)
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        bodyStartIndex = 2;
      }

      setTitle(parsedTitle || aiTopic.trim());
      setTagsInput(parsedTags.join(', '));
      setContent(lines.slice(bodyStartIndex).join('\n').trim());
      setMode('manual');
      showToast('Статья сгенерирована! Проверьте и нажмите «Сохранить»');
    } catch (err) {
      showToast('Не удалось сгенерировать статью. Попробуйте ещё раз.', 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await onSave({
        id: editing?.id,
        createdAt: editing?.createdAt,
        learned: editing?.learned || false,
        categoryId,
        title,
        content,
        tags
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-3xl w-full p-6 shadow-2xl my-auto max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-white">
            {editing ? 'Редактировать статью' : 'Добавить теоретический конспект'}
          </h3>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        {!editing && (
          <div className="flex gap-2 p-1 bg-slate-950 rounded-xl border border-slate-800 mb-5">
            <button
              type="button"
              onClick={() => setMode('ai')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-all ${
                mode === 'ai' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>Сгенерировать через ИИ (Gemini)</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-all ${
                mode === 'manual' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Edit3 className="w-4 h-4" />
              <span>Написать вручную (Markdown)</span>
            </button>
          </div>
        )}

        <div className="overflow-y-auto flex-1 pr-1">
          {mode === 'ai' ? (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Раздел</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-cyan-500"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">
                  Какую тему разобрать и добавить в конспект?
                </label>
                <input
                  type="text"
                  autoFocus
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleGenerateAI();
                    }
                  }}
                  placeholder="Например: OSPF состояния соседства, STP выбор Root Bridge, NAT vs PAT..."
                  className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <button
                type="button"
                onClick={handleGenerateAI}
                disabled={isGenerating || !aiTopic.trim()}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Gemini пишет структурированный конспект...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Сгенерировать статью</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <form id="article-form" onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1.5">Раздел</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-cyan-500"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.icon} {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1.5">Теги (через запятую)</label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="OSPF, Routing, CLI"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Заголовок статьи</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Название темы..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-400">Текст статьи (поддерживается Markdown)</label>
                  <button
                    type="button"
                    onClick={() => setPreviewMode(!previewMode)}
                    className="text-xs text-cyan-400 hover:text-cyan-300 font-medium"
                  >
                    {previewMode ? 'Редактор' : 'Предпросмотр'}
                  </button>
                </div>

                {previewMode ? (
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 min-h-[260px]">
                    <MarkdownView content={content} />
                  </div>
                ) : (
                  <textarea
                    required
                    rows={11}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="### Заголовок&#10;Текст, таблицы | A | B | и блоки кода ```text ... ```"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                )}
              </div>
            </form>
          )}
        </div>

        {mode === 'manual' && (
          <div className="flex justify-end gap-2.5 pt-4 mt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-300"
            >
              Отмена
            </button>
            <button
              type="submit"
              form="article-form"
              disabled={saving || !title.trim() || !content.trim()}
              className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-sm text-white font-semibold disabled:opacity-50"
            >
              {saving ? 'Сохранение...' : 'Сохранить статью'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// SMART SCREENSHOT UPLOAD & GEMINI VISION PARSER MODAL
// ============================================================================
function ScreenshotModal({ editing, initialImage, categories, defaultCategoryId, onClose, onSave, showToast }) {
  const [imageData, setImageData] = useState(editing?.imageData || initialImage || null);
  const [categoryId, setCategoryId] = useState(editing?.categoryId || defaultCategoryId);
  const [questionEn, setQuestionEn] = useState(editing?.questionEn || '');
  const [questionRu, setQuestionRu] = useState(editing?.questionRu || '');
  const [correctAnswer, setCorrectAnswer] = useState(editing?.correctAnswer || '');
  const [shortSummary, setShortSummary] = useState(editing?.shortSummary || '');
  const [detailedExplanation, setDetailedExplanation] = useState(editing?.detailedExplanation || '');
  const [tagsInput, setTagsInput] = useState((editing?.tags || []).join(', '));

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef(null);

  const handleFileChange = async (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const compressed = await compressImageFile(file);
      setImageData(compressed);
    } catch (err) {
      showToast('Не удалось обработать картинку', 'error');
    }
  };

  const handleAnalyzeWithGemini = async () => {
    if (!imageData) return;
    setIsAnalyzing(true);
    try {
      const base64Clean = imageData.split(',')[1];
      const categoriesListText = categories.map((c) => `- id: "${c.id}", название: "${c.name}"`).join('\n');

      const prompt = `Проанализируй этот скриншот экзаменационного вопроса (CCNA, сети или системное администрирование) и верни структурированный JSON.
Выбери наиболее подходящий раздел строго из этого актуального списка разделов пользователя:
${categoriesListText}

Требования к полям:
- categoryId: точный id одного из разделов выше.
- questionEn: оригинальный текст вопроса на английском (или как на скриншоте).
- questionRu: качественный перевод вопроса на русский язык.
- correctAnswer: правильный вариант(ы) ответа (с буквой и текстом, если есть).
- shortSummary: краткое мини-пояснение на русском (2-3 предложения) для быстрого повторения.
- detailedExplanation: подробный разбор темы на русском языке в Markdown, обязательно объясняя, почему не подходят остальные варианты ответа.
- tags: массив из 3-5 коротких тегов (например, ["OSPF", "Routing", "AD"]).`;

      const payload = {
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: 'image/jpeg',
                  data: base64Clean
                }
              }
            ]
          }
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              categoryId: { type: 'STRING' },
              questionEn: { type: 'STRING' },
              questionRu: { type: 'STRING' },
              correctAnswer: { type: 'STRING' },
              shortSummary: { type: 'STRING' },
              detailedExplanation: { type: 'STRING' },
              tags: { type: 'ARRAY', items: { type: 'STRING' } }
            },
            required: [
              'categoryId',
              'questionEn',
              'questionRu',
              'correctAnswer',
              'shortSummary',
              'detailedExplanation',
              'tags'
            ]
          }
        }
      };

      const jsonText = await callGeminiWithRetry(payload);
      const parsed = JSON.parse(jsonText);

      if (categories.some((c) => c.id === parsed.categoryId)) {
        setCategoryId(parsed.categoryId);
      }
      setQuestionEn(parsed.questionEn || '');
      setQuestionRu(parsed.questionRu || '');
      setCorrectAnswer(parsed.correctAnswer || '');
      setShortSummary(parsed.shortSummary || '');
      setDetailedExplanation(parsed.detailedExplanation || '');
      setTagsInput((parsed.tags || []).join(', '));

      showToast('Скриншот успешно разобран через Gemini!');
    } catch (err) {
      showToast('Ошибка анализа скриншота через Gemini. Попробуйте ещё раз.', 'error');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!questionEn.trim() && !questionRu.trim()) {
      showToast('Заполните текст вопроса или нажмите «Разобрать через Gemini»', 'error');
      return;
    }
    setSaving(true);
    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await onSave({
        id: editing?.id,
        createdAt: editing?.createdAt,
        categoryId,
        questionEn,
        questionRu,
        correctAnswer,
        shortSummary,
        detailedExplanation,
        tags,
        imageData
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-3xl w-full p-6 shadow-2xl my-auto max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-cyan-400" />
            <h3 className="text-lg font-bold text-white">
              {editing ? 'Редактировать карточку вопроса' : 'Умный разбор скриншота (Gemini AI)'}
            </h3>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form id="question-form" onSubmit={handleSubmit} className="overflow-y-auto flex-1 pr-1 space-y-4">
          {/* Image Dropzone / Preview */}
          <div>
            {imageData ? (
              <div className="space-y-3">
                <div className="relative rounded-xl overflow-hidden border border-slate-700 bg-slate-950 max-h-56 flex items-center justify-center">
                  <img src={imageData} alt="Превью скриншота" className="max-h-56 object-contain" />
                  <button
                    type="button"
                    onClick={() => setImageData(null)}
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-slate-900/90 text-slate-300 hover:text-rose-400 border border-slate-700"
                    title="Убрать картинку"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAnalyzeWithGemini}
                  disabled={isAnalyzing}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-cyan-900/30 disabled:opacity-50"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Gemini распознаёт скриншот и определяет раздел...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Разобрать скриншот через Gemini</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileChange(e.dataTransfer.files?.[0]);
                }}
                className="border-2 border-dashed border-slate-700 hover:border-cyan-500/60 rounded-xl p-6 text-center cursor-pointer bg-slate-950/60 hover:bg-cyan-500/5 transition-all"
              >
                <ImageIcon className="w-9 h-9 text-slate-500 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-200">
                  Нажмите для выбора файла, перетащите картинку или нажмите <kbd className="px-1.5 py-0.5 bg-slate-800 rounded text-xs">Ctrl+V</kbd>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Картинка автоматически сожмётся для быстрого сохранения в базе
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
              </div>
            )}
          </div>

          {/* Category & Tags */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Раздел (вкладка)</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-cyan-500"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Теги (через запятую)</label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="WLC, FlexConnect, VLAN"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Question EN / RU */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Вопрос (EN / Оригинал)</label>
              <textarea
                rows={3}
                value={questionEn}
                onChange={(e) => setQuestionEn(e.target.value)}
                placeholder="Original question text..."
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-200 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Перевод вопроса (RU)</label>
              <textarea
                rows={3}
                value={questionRu}
                onChange={(e) => setQuestionRu(e.target.value)}
                placeholder="Перевод на русский..."
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-200 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Correct Answer */}
          <div>
            <label className="block text-xs font-semibold text-emerald-400 mb-1.5">Правильный ответ</label>
            <textarea
              rows={2}
              value={correctAnswer}
              onChange={(e) => setCorrectAnswer(e.target.value)}
              placeholder="Например: B. Hotspot"
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-emerald-500/30 text-sm text-emerald-100 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Short Summary */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">Мини-пояснение (для быстрого повторения)</label>
            <textarea
              rows={2}
              value={shortSummary}
              onChange={(e) => setShortSummary(e.target.value)}
              placeholder="Коротко в 2-3 предложениях..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Detailed Explanation */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">
              Подробный разбор (Markdown, почему не подходят остальные варианты)
            </label>
            <textarea
              rows={4}
              value={detailedExplanation}
              onChange={(e) => setDetailedExplanation(e.target.value)}
              placeholder="Детальный разбор темы и ловушек..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </form>

        <div className="flex justify-end gap-2.5 pt-4 mt-4 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm text-slate-300"
          >
            Отмена
          </button>
          <button
            type="submit"
            form="question-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-sm text-white font-semibold disabled:opacity-50"
          >
            {saving ? 'Сохранение...' : 'Сохранить карточку'}
          </button>
        </div>
      </div>
    </div>
  );
}