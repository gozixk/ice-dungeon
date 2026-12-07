/* ============================================================================
 * CARNAGE 2007 — «ЛЕДЯНОЙ ГРОТ»
 * Автономный движок подземелья на чистом Vanilla JavaScript + Canvas 2D.
 * Без Flash / Ruffle / WebGL / внешних библиотек / CDN / картинок.
 *
 * ── КАК ПОДСТАВИТЬ КАРТУ ИЗ PHP (dungeon.php) ────────────────────────────────
 * До подключения <script src="dungeon.js"></script> выведите объект конфигурации:
 *
 *   <?php $dungeonData = json_decode(file_get_contents(__DIR__.'/dungeon.json'), true); ?>
 *   <script>
 *     window.DUNGEON_CONFIG = <?= json_encode($dungeonData, JSON_UNESCAPED_UNICODE | JSON_NUMERIC_CHECK) ?>;
 *     // Опционально — реальные статы персонажа из сессии Carnage:
 *     // window.DUNGEON_CONFIG.player = <?= json_encode(['name' => $user['login'], 'hp' => $user['hp'], ...]) ?>;
 *   </script>
 *   <script src="dungeon.js"></script>
 *
 * Приоритет загрузки:
 *   1. window.DUNGEON_CONFIG (PHP) — используется мгновенно и синхронно;
 *   2. dungeon.json рядом со страницей (при http/https — подхватывается в фоне,
 *      если отличается от встроенного, без мерцания и потери HP персонажа);
 *   3. DEFAULT_DUNGEON_JSON ниже — резервная копия для запуска прямо с file://.
 *
 * Коды тайлов в двумерном массиве `tiles[height][width]`:
 *   0 — стена | 1 — проход | 2 — бот | 3 — сундук | 4 — босс Дракон | 5 — выход
 *
 * Нагрузка в простое: 0%. requestAnimationFrame запускается ТОЛЬКО при изменении
 * состояния или на 140 мс плавного перехода шага/поворота, затем полностью
 * останавливается. Таймер обновляет только текст раз в 1 секунду.
 * ============================================================================ */
(function () {
  'use strict';

  /* --------------------------------------------------------------------------
   * 1. РЕЗЕРВНАЯ КАРТА ПО УМОЛЧАНИЮ (идентична dungeon.json)
   * ------------------------------------------------------------------------ */
  var DEFAULT_DUNGEON_JSON = {
    id: 'ice_grotto_01',
    name: 'Ледяной грот',
    level: 13,
    width: 20,
    height: 15,
    timerSeconds: 7184, // 1 час 59 мин 44 сек — как на эталонном скриншоте
    botsWander: false,  // true — редкое блуждание ботов (раз в 4 сек)
    start: { x: 1, y: 13, dir: 0 }, // dir: 0=Север, 1=Восток, 2=Юг, 3=Запад
    player: {
      name: 'Скирпикани',
      level: 13,
      hp: 4415, maxHp: 4415,
      mp: 4375, maxMp: 4375,
      minDmg: 520, maxDmg: 890
    },
    tiles: [
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      [0,3,1,1,1,1,0,1,1,1,1,1,1,0,2,1,1,1,5,0],
      [0,1,0,0,0,1,0,1,0,2,0,0,0,0,0,1,0,1,4,0],
      [0,1,2,1,2,1,0,2,0,1,1,1,1,2,1,1,0,1,1,0],
      [0,0,0,1,1,1,0,1,0,0,0,1,0,0,2,1,0,1,0,0],
      [0,1,2,1,0,1,1,1,2,2,1,1,1,1,2,2,0,1,0,0],
      [0,1,0,0,0,1,0,1,0,1,1,0,0,2,0,1,0,2,0,0],
      [0,3,1,1,2,2,2,1,1,2,2,1,1,1,0,1,0,2,0,0],
      [0,0,0,0,0,0,2,0,0,0,0,0,0,1,0,1,0,1,0,0],
      [0,2,1,1,1,1,0,1,1,1,3,1,1,1,1,1,1,1,0,0],
      [0,1,0,1,0,1,0,2,0,1,0,1,1,1,0,0,0,1,0,0],
      [0,1,0,1,1,1,2,1,1,1,2,1,2,1,1,2,1,2,0,0],
      [0,1,0,1,0,2,0,0,0,1,0,0,0,0,0,2,0,1,0,0],
      [0,1,1,2,1,1,2,2,1,1,1,2,1,1,1,1,1,1,3,0],
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]
    ]
  };

  /* --------------------------------------------------------------------------
   * 2. КОНСТАНТЫ И УТИЛИТЫ
   * ------------------------------------------------------------------------ */
  var TILE = { WALL: 0, FLOOR: 1, BOT: 2, CHEST: 3, BOSS: 4, EXIT: 5 };
  var DIRS = [
    { dx: 0, dy: -1, name: 'Север', arrow: '↑', short: 'С' },
    { dx: 1, dy: 0,  name: 'Восток', arrow: '→', short: 'В' },
    { dx: 0, dy: 1,  name: 'Юг',     arrow: '↓', short: 'Ю' },
    { dx: -1, dy: 0, name: 'Запад',  arrow: '←', short: 'З' }
  ];

  // Проекция коридора: камера в центре клетки игрока.
  // Граница b (b = 0..4) находится на глубине z = b + 0.5 клетки.
  var FP_W = 500, FP_H = 300, CX = 250, HORIZON = 148;
  var HALF_W_K = 170; // sx = 250 ± 170 / z  (при z=0.5 ближняя плоскость шире экрана: -90..590)
  var CEIL_K = 84;    // sy_top = 148 - 84 / z (при z=0.5 top = -20 — без щелей в верхних углах)
  var FLOOR_K = 88;   // sy_bot = 148 + 88 / z (при z=0.5 bottom = 324 — без щелей в нижних углах)
  var MAX_DEPTH = 3;  // глубина видимости — 3 клетки вперёд

  var MOB_ARCHETYPES = [
    { key: 'golem',    name: 'Ледяной голем',    lvl: 14, hp: 1750, minDmg: 160, maxDmg: 290, reward: 48 },
    { key: 'wolf',     name: 'Снежный волк',     lvl: 13, hp: 1280, minDmg: 130, maxDmg: 245, reward: 34 },
    { key: 'wraith',   name: 'Морозный призрак', lvl: 15, hp: 1520, minDmg: 175, maxDmg: 310, reward: 55 },
    { key: 'skeleton', name: 'Ледяной скелет',   lvl: 13, hp: 1400, minDmg: 145, maxDmg: 260, reward: 40 }
  ];

  var BOSS_ARCHETYPE = {
    key: 'dragon', name: 'Ледяной Дракон', lvl: 18, hp: 5200, minDmg: 310, maxDmg: 520, reward: 500
  };

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function randInt(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  // Детерминированный PRNG, чтобы текстуры льда были стабильными между кадрами
  function createRng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function safeStorageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function safeStorageSet(key, val) {
    try { window.localStorage.setItem(key, val); } catch (e) { /* sandbox / file:// */ }
  }

  function formatTimer(sec) {
    if (sec <= 0) return 'Время вышло!';
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var str = '';
    if (h > 0) str += h + ' час. ';
    if (h > 0 || m > 0) str += m + ' мин. ';
    str += s + ' сек.';
    return str;
  }

  function nowTime() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* --------------------------------------------------------------------------
   * 3. ПРОЦЕДУРНЫЕ ТЕКСТУРЫ ЛЬДА И СПРАЙТЫ (генерируются один раз при старте)
   * ------------------------------------------------------------------------ */
  var Assets = {
    wall: null, floor: null, ceiling: null, vignette: null,
    spritesHD: {}, spritesSD: {},

    init: function () {
      this.wall = this.makeWallTexture();
      this.floor = this.makeFloorTexture();
      this.ceiling = this.makeCeilingTexture();
      this.vignette = this.makeVignette();
      var keys = ['golem', 'wolf', 'wraith', 'skeleton', 'dragon', 'chest', 'portal'];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        this.spritesHD[k] = this.makeSprite(k, true);
        this.spritesSD[k] = this.makeSprite(k, false);
      }
    },

    makeWallTexture: function () {
      var c = makeCanvas(256, 256), g = c.getContext('2d');
      var rng = createRng(2007);
      var grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#17465f');
      grad.addColorStop(0.25, '#2c82a8');
      grad.addColorStop(0.62, '#5ec2e6');
      grad.addColorStop(1, '#1b5c7a');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);

      // Замёрзшие вертикальные потоки / сосульки
      for (var i = 0; i < 90; i++) {
        var x = rng() * 256, w = 1 + rng() * 9, y0 = rng() * 90, len = 60 + rng() * 190;
        var lg = g.createLinearGradient(x, y0, x + w, y0);
        var bright = rng() > 0.45;
        lg.addColorStop(0, 'rgba(10,45,70,0)');
        lg.addColorStop(0.5, bright ? 'rgba(205,248,255,' + (0.05 + rng() * 0.18) + ')' : 'rgba(8,38,60,' + (0.08 + rng() * 0.2) + ')');
        lg.addColorStop(1, 'rgba(10,45,70,0)');
        g.fillStyle = lg;
        g.fillRect(x, y0, w, len);
      }

      // Крупные грани ледяных глыб (кладка, как в Carnage)
      g.lineWidth = 2;
      for (var row = 0; row < 4; row++) {
        var y = row * 64 + 6;
        g.strokeStyle = 'rgba(8,35,55,0.28)';
        g.beginPath(); g.moveTo(0, y); g.lineTo(256, y + (rng() - 0.5) * 6); g.stroke();
        g.strokeStyle = 'rgba(190,240,255,0.16)';
        g.beginPath(); g.moveTo(0, y + 2); g.lineTo(256, y + 2); g.stroke();
        var offset = (row % 2) * 64;
        for (var col = -1; col < 3; col++) {
          var vx = offset + col * 128;
          g.strokeStyle = 'rgba(8,35,55,0.22)';
          g.beginPath(); g.moveTo(vx, y); g.lineTo(vx + (rng() - 0.5) * 8, y + 64); g.stroke();
        }
      }

      // Кристаллические трещины
      for (var cr = 0; cr < 26; cr++) {
        var cx = rng() * 256, cy = rng() * 256;
        g.strokeStyle = rng() > 0.5 ? 'rgba(230,252,255,0.34)' : 'rgba(6,32,50,0.35)';
        g.lineWidth = 0.8 + rng() * 0.8;
        g.beginPath(); g.moveTo(cx, cy);
        var ang = rng() * Math.PI * 2;
        for (var st = 0; st < 6; st++) {
          ang += (rng() - 0.5) * 1.3;
          cx += Math.cos(ang) * (6 + rng() * 14);
          cy += Math.sin(ang) * (6 + rng() * 14);
          g.lineTo(cx, cy);
        }
        g.stroke();
      }

      // Иней / крупинки
      for (var n = 0; n < 1600; n++) {
        var a = rng() * 0.16;
        g.fillStyle = rng() > 0.5 ? 'rgba(235,252,255,' + a + ')' : 'rgba(5,25,42,' + a + ')';
        g.fillRect(rng() * 256, rng() * 256, 1 + rng() * 2, 1 + rng() * 2);
      }
      return c;
    },

    makeFloorTexture: function () {
      var c = makeCanvas(256, 256), g = c.getContext('2d');
      var rng = createRng(4091);
      var grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#2f89b3');
      grad.addColorStop(0.5, '#3d9ec9');
      grad.addColorStop(1, '#123b53');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);

      // Полигональные ледяные плиты (ячеистая сеть)
      var pts = [];
      for (var y = 0; y <= 4; y++) {
        pts[y] = [];
        for (var x = 0; x <= 4; x++) {
          pts[y][x] = { x: x * 64 + (rng() - 0.5) * 26, y: y * 64 + (rng() - 0.5) * 26 };
        }
      }
      for (var ry = 0; ry < 4; ry++) {
        for (var rx = 0; rx < 4; rx++) {
          var p0 = pts[ry][rx], p1 = pts[ry][rx + 1], p2 = pts[ry + 1][rx + 1], p3 = pts[ry + 1][rx];
          g.fillStyle = 'rgba(' + (rng() > 0.5 ? '180,235,255' : '10,50,80') + ',' + (0.04 + rng() * 0.09) + ')';
          g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.lineTo(p3.x, p3.y); g.closePath();
          g.fill();
          g.strokeStyle = 'rgba(200,245,255,0.22)';
          g.lineWidth = 1.2;
          g.stroke();
        }
      }
      // Блики отражённого света на льду
      for (var i = 0; i < 22; i++) {
        var sx = rng() * 256, sy = rng() * 256, w = 18 + rng() * 70;
        var sg = g.createLinearGradient(sx - w, sy, sx + w, sy);
        sg.addColorStop(0, 'rgba(220,250,255,0)');
        sg.addColorStop(0.5, 'rgba(220,250,255,' + (0.08 + rng() * 0.15) + ')');
        sg.addColorStop(1, 'rgba(220,250,255,0)');
        g.fillStyle = sg;
        g.fillRect(sx - w, sy, w * 2, 1 + rng() * 3);
      }
      for (var n = 0; n < 900; n++) {
        g.fillStyle = 'rgba(230,252,255,' + (rng() * 0.14) + ')';
        g.fillRect(rng() * 256, rng() * 256, 1.5, 1.5);
      }
      return c;
    },

    makeCeilingTexture: function () {
      var c = makeCanvas(256, 256), g = c.getContext('2d');
      var rng = createRng(9973);
      var grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#0d2c3d');
      grad.addColorStop(0.55, '#1b5c7a');
      grad.addColorStop(1, '#2d7d9f');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
      // Натёчный лёд и сосульки (мягкие, без контрастных пятен)
      for (var i = 0; i < 34; i++) {
        var x = rng() * 256, y = rng() * 256, len = 16 + rng() * 52, w = 3 + rng() * 8;
        var ig = g.createLinearGradient(x, y, x, y + len);
        ig.addColorStop(0, 'rgba(140,215,245,0.14)');
        ig.addColorStop(1, 'rgba(180,235,255,0)');
        g.fillStyle = ig;
        g.beginPath();
        g.moveTo(x - w, y); g.lineTo(x + w, y); g.lineTo(x + (rng() - 0.5) * 3, y + len);
        g.closePath(); g.fill();
      }
      for (var n = 0; n < 800; n++) {
        g.fillStyle = 'rgba(180,235,255,' + (rng() * 0.1) + ')';
        g.fillRect(rng() * 256, rng() * 256, 2, 2);
      }
      return c;
    },

    makeVignette: function () {
      var c = makeCanvas(FP_W, FP_H), g = c.getContext('2d');
      var rg = g.createRadialGradient(CX, 150, 95, CX, 150, 320);
      rg.addColorStop(0, 'rgba(3,14,24,0)');
      rg.addColorStop(0.65, 'rgba(3,14,24,0.14)');
      rg.addColorStop(1, 'rgba(2,10,18,0.62)');
      g.fillStyle = rg;
      g.fillRect(0, 0, FP_W, FP_H);

      // Лёгкий иней по углам окна обзора
      var rng = createRng(77);
      g.strokeStyle = 'rgba(205,245,255,0.18)';
      g.lineWidth = 1;
      var corners = [[0, 0, 1, 1], [500, 0, -1, 1], [0, 300, 1, -1], [500, 300, -1, -1]];
      for (var i = 0; i < corners.length; i++) {
        var co = corners[i];
        for (var b = 0; b < 9; b++) {
          var ang = rng() * Math.PI * 0.5;
          var len = 18 + rng() * 44;
          g.beginPath();
          g.moveTo(co[0], co[1]);
          g.lineTo(co[0] + co[2] * Math.cos(ang) * len, co[1] + co[3] * Math.sin(ang) * len);
          g.stroke();
        }
      }
      return c;
    },

    /* Спрайты монстров и объектов: HD (объём, свечение) и SD (плоский силуэт) */
    makeSprite: function (kind, hd) {
      var w = kind === 'dragon' ? 300 : 200;
      var h = kind === 'dragon' ? 280 : 240;
      var c = makeCanvas(w, h), g = c.getContext('2d');
      g.save();
      if (kind === 'golem') this.drawGolem(g, w, h, hd);
      else if (kind === 'wolf') this.drawWolf(g, w, h, hd);
      else if (kind === 'wraith') this.drawWraith(g, w, h, hd);
      else if (kind === 'skeleton') this.drawSkeleton(g, w, h, hd);
      else if (kind === 'dragon') this.drawDragon(g, w, h, hd);
      else if (kind === 'chest') this.drawChest(g, w, h, hd);
      else if (kind === 'portal') this.drawPortal(g, w, h, hd);
      g.restore();
      return c;
    },

    grad: function (g, x0, y0, x1, y1, stopsHd, flatColor, hd) {
      if (!hd) return flatColor;
      var lg = g.createLinearGradient(x0, y0, x1, y1);
      for (var i = 0; i < stopsHd.length; i++) lg.addColorStop(stopsHd[i][0], stopsHd[i][1]);
      return lg;
    },

    drawGolem: function (g, w, h, hd) {
      var cx = w / 2;
      if (hd) {
        g.shadowColor = 'rgba(120,230,255,0.45)';
        g.shadowBlur = 14;
      }
      // Ноги
      g.fillStyle = this.grad(g, 0, 140, 0, 235, [[0, '#3d9ec9'], [1, '#12384f']], '#1f6689', hd);
      g.beginPath();
      g.moveTo(cx - 38, 145); g.lineTo(cx - 10, 148); g.lineTo(cx - 16, 228); g.lineTo(cx - 50, 232); g.closePath();
      g.moveTo(cx + 38, 145); g.lineTo(cx + 10, 148); g.lineTo(cx + 16, 228); g.lineTo(cx + 50, 232); g.closePath();
      g.fill();
      // Торс — гранёная ледяная глыба
      g.fillStyle = this.grad(g, cx - 50, 60, cx + 50, 165, [[0, '#a5ecff'], [0.45, '#3f9ec8'], [1, '#14425e']], '#2e86ae', hd);
      g.beginPath();
      g.moveTo(cx, 58); g.lineTo(cx + 50, 86); g.lineTo(cx + 38, 158); g.lineTo(cx, 172);
      g.lineTo(cx - 38, 158); g.lineTo(cx - 50, 86); g.closePath(); g.fill();
      // Плечи и руки-кристаллы
      g.fillStyle = this.grad(g, 0, 60, 0, 195, [[0, '#8ce0ff'], [1, '#174c6b']], '#256f94', hd);
      g.beginPath();
      g.moveTo(cx - 44, 72); g.lineTo(cx - 88, 62); g.lineTo(cx - 82, 118); g.lineTo(cx - 92, 184);
      g.lineTo(cx - 64, 168); g.lineTo(cx - 56, 112); g.closePath();
      g.moveTo(cx + 44, 72); g.lineTo(cx + 88, 62); g.lineTo(cx + 82, 118); g.lineTo(cx + 92, 184);
      g.lineTo(cx + 64, 168); g.lineTo(cx + 56, 112); g.closePath();
      g.fill();
      g.shadowBlur = 0;
      // Голова
      g.fillStyle = this.grad(g, cx - 20, 22, cx + 20, 62, [[0, '#c8f4ff'], [1, '#2b7fa6']], '#3a92b8', hd);
      g.beginPath();
      g.moveTo(cx - 22, 28); g.lineTo(cx + 18, 24); g.lineTo(cx + 24, 52); g.lineTo(cx, 66); g.lineTo(cx - 24, 52); g.closePath(); g.fill();
      if (hd) {
        // Световые грани
        g.fillStyle = 'rgba(230,252,255,0.28)';
        g.beginPath(); g.moveTo(cx, 58); g.lineTo(cx - 50, 86); g.lineTo(cx - 20, 110); g.closePath(); g.fill();
      }
      // Светящееся ядро и глаза
      g.fillStyle = hd ? '#d8fbff' : '#8ff2ff';
      if (hd) { g.shadowColor = '#6ef2ff'; g.shadowBlur = 12; }
      g.beginPath(); g.arc(cx, 112, hd ? 9 : 7, 0, Math.PI * 2); g.fill();
      g.fillRect(cx - 15, 41, 10, 4);
      g.fillRect(cx + 5, 40, 10, 4);
      g.shadowBlur = 0;
    },

    drawWolf: function (g, w, h, hd) {
      var cx = w / 2 - 4;
      if (hd) { g.shadowColor = 'rgba(140,225,255,0.35)'; g.shadowBlur = 10; }
      var fur = this.grad(g, 0, 60, 0, 220, [[0, '#e8faff'], [0.45, '#8ccbe6'], [1, '#1e506e']], '#6aa9c9', hd);
      var darkFur = this.grad(g, 0, 120, 0, 228, [[0, '#5a98b8'], [1, '#12354c']], '#386f8e', hd);

      // Пушистый хвост за спиной справа
      g.fillStyle = darkFur;
      g.beginPath();
      g.moveTo(cx + 34, 150);
      g.quadraticCurveTo(cx + 82, 128, cx + 86, 92);
      g.quadraticCurveTo(cx + 94, 132, cx + 72, 162);
      g.lineTo(cx + 40, 176); g.closePath(); g.fill();

      // Задние лапы
      g.fillStyle = '#173e57';
      g.beginPath();
      g.moveTo(cx + 18, 152); g.lineTo(cx + 40, 160); g.lineTo(cx + 44, 218); g.lineTo(cx + 26, 218); g.closePath();
      g.moveTo(cx - 18, 156); g.lineTo(cx - 2, 162); g.lineTo(cx + 2, 216); g.lineTo(cx - 14, 216); g.closePath();
      g.fill();

      // Корпус в низкой хищной стойке (вид ¾ спереди)
      g.fillStyle = fur;
      g.beginPath();
      g.moveTo(cx - 48, 112);
      g.lineTo(cx - 18, 92); g.lineTo(cx + 24, 102); g.lineTo(cx + 52, 126);
      g.lineTo(cx + 44, 166); g.lineTo(cx + 8, 178); g.lineTo(cx - 36, 168);
      g.closePath(); g.fill();

      // Ледяные шипы вдоль хребта
      g.fillStyle = hd ? '#ccf6ff' : '#9ce6ff';
      g.beginPath();
      g.moveTo(cx + 2, 96); g.lineTo(cx + 12, 70); g.lineTo(cx + 20, 100);
      g.lineTo(cx + 30, 82); g.lineTo(cx + 36, 108);
      g.lineTo(cx + 46, 98); g.lineTo(cx + 48, 118); g.closePath(); g.fill();

      // Передние лапы с лапами-подушечками и когтями (широкая стойка)
      g.fillStyle = darkFur;
      g.beginPath();
      g.moveTo(cx - 40, 144); g.lineTo(cx - 20, 148); g.lineTo(cx - 28, 222); g.lineTo(cx - 48, 222); g.closePath();
      g.moveTo(cx + 4, 150); g.lineTo(cx + 22, 150); g.lineTo(cx + 22, 224); g.lineTo(cx + 2, 224); g.closePath();
      g.fill();
      g.fillStyle = '#0f2c40';
      g.beginPath(); g.ellipse(cx - 38, 223, 13, 5, 0, 0, Math.PI * 2); g.ellipse(cx + 12, 225, 13, 5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#dff8ff';
      [[cx - 46, 224], [cx - 38, 226], [cx - 30, 224], [cx + 4, 226], [cx + 12, 228], [cx + 20, 226]].forEach(function (p) {
        g.beginPath(); g.moveTo(p[0] - 2, p[1] - 3); g.lineTo(p[0] + 2, p[1] - 3); g.lineTo(p[0], p[1] + 3); g.fill();
      });

      // Грудная шерсть («воротник» из клиньев)
      g.fillStyle = fur;
      g.beginPath();
      g.moveTo(cx - 52, 108); g.lineTo(cx - 64, 124); g.lineTo(cx - 48, 126);
      g.lineTo(cx - 54, 142); g.lineTo(cx - 32, 140); g.lineTo(cx - 24, 160);
      g.lineTo(cx - 8, 146); g.lineTo(cx + 8, 156); g.lineTo(cx + 14, 134);
      g.lineTo(cx + 32, 128); g.lineTo(cx + 18, 104); g.closePath(); g.fill();

      // Голова: уши, лоб, щёки
      g.beginPath();
      g.moveTo(cx - 44, 82); g.lineTo(cx - 48, 42); g.lineTo(cx - 22, 62);
      g.lineTo(cx - 6, 58); g.lineTo(cx + 12, 38); g.lineTo(cx + 16, 78);
      g.lineTo(cx + 22, 98); g.lineTo(cx + 6, 116); g.lineTo(cx - 26, 118);
      g.lineTo(cx - 46, 102); g.closePath(); g.fill();
      g.shadowBlur = 0;
      // Внутренние уши
      g.fillStyle = '#285878';
      g.beginPath();
      g.moveTo(cx - 41, 72); g.lineTo(cx - 44, 52); g.lineTo(cx - 29, 65); g.closePath();
      g.moveTo(cx + 4, 68); g.lineTo(cx + 10, 49); g.lineTo(cx + 12, 74); g.closePath();
      g.fill();

      // Оскаленная пасть (смотрит на игрока)
      g.fillStyle = '#081724';
      g.beginPath();
      g.moveTo(cx - 34, 94); g.lineTo(cx - 8, 92); g.lineTo(cx - 4, 104);
      g.lineTo(cx - 18, 118); g.lineTo(cx - 34, 108); g.closePath(); g.fill();
      // Нос
      g.fillStyle = '#0c2335';
      g.beginPath(); g.moveTo(cx - 30, 90); g.lineTo(cx - 16, 90); g.lineTo(cx - 23, 97); g.closePath(); g.fill();
      // Клыки
      g.fillStyle = '#f2fdff';
      g.beginPath();
      g.moveTo(cx - 32, 95); g.lineTo(cx - 29, 106); g.lineTo(cx - 25, 95);
      g.moveTo(cx - 13, 94); g.lineTo(cx - 11, 104); g.lineTo(cx - 7, 94);
      g.moveTo(cx - 26, 113); g.lineTo(cx - 23, 105); g.lineTo(cx - 19, 114);
      g.fill();

      // Светящиеся глаза под нахмуренными бровями
      if (hd) { g.shadowColor = '#6ef2ff'; g.shadowBlur = 8; }
      g.fillStyle = '#8ff6ff';
      g.beginPath();
      g.moveTo(cx - 38, 80); g.lineTo(cx - 24, 84); g.lineTo(cx - 27, 89); g.lineTo(cx - 37, 86); g.closePath();
      g.moveTo(cx - 8, 82); g.lineTo(cx + 4, 77); g.lineTo(cx + 3, 84); g.lineTo(cx - 6, 87); g.closePath();
      g.fill();
      g.shadowBlur = 0;
    },

    drawWraith: function (g, w, h, hd) {
      var cx = w / 2;
      if (hd) { g.shadowColor = 'rgba(110,230,255,0.5)'; g.shadowBlur = 16; }
      // Рваный плащ, растворяющийся внизу
      g.fillStyle = this.grad(g, 0, 30, 0, 235, [[0, '#5cb6dc'], [0.45, '#1d5478'], [0.85, 'rgba(15,48,72,0.55)'], [1, 'rgba(15,48,72,0)']], '#235e82', hd);
      g.beginPath();
      g.moveTo(cx, 26);
      g.bezierCurveTo(cx + 36, 26, cx + 46, 62, cx + 42, 92);
      g.lineTo(cx + 82, 134); g.lineTo(cx + 68, 148); g.lineTo(cx + 40, 124);
      g.lineTo(cx + 54, 206); g.lineTo(cx + 30, 186); g.lineTo(cx + 14, 230);
      g.lineTo(cx - 4, 194); g.lineTo(cx - 26, 228); g.lineTo(cx - 34, 182);
      g.lineTo(cx - 54, 204); g.lineTo(cx - 40, 124);
      g.lineTo(cx - 68, 148); g.lineTo(cx - 82, 134); g.lineTo(cx - 42, 92);
      g.bezierCurveTo(cx - 46, 62, cx - 36, 26, cx, 26);
      g.fill();
      g.shadowBlur = 0;
      // Тёмный провал капюшона
      g.fillStyle = hd ? '#061421' : '#0d2c3d';
      g.beginPath(); g.ellipse(cx, 64, 21, 26, 0, 0, Math.PI * 2); g.fill();
      // Костлявые кисти
      g.strokeStyle = hd ? '#bfeaff' : '#8ce0ff';
      g.lineWidth = 3; g.lineCap = 'round';
      [[cx - 74, 140, -1], [cx + 74, 140, 1]].forEach(function (hand) {
        for (var f = 0; f < 3; f++) {
          g.beginPath(); g.moveTo(hand[0], hand[1]);
          g.lineTo(hand[0] + hand[2] * (6 + f * 3), hand[1] + 10 + f * 4); g.stroke();
        }
      });
      // Глаза
      g.fillStyle = '#8ff6ff';
      if (hd) { g.shadowColor = '#6ef2ff'; g.shadowBlur = 12; }
      g.beginPath();
      g.arc(cx - 8, 62, 3.2, 0, Math.PI * 2);
      g.arc(cx + 8, 62, 3.2, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
    },

    drawSkeleton: function (g, w, h, hd) {
      var cx = w / 2;
      var bone = this.grad(g, 0, 30, 0, 230, [[0, '#e6f8ff'], [0.6, '#9bc8dd'], [1, '#4c7d98']], '#b4d8e8', hd);
      g.strokeStyle = bone;
      g.fillStyle = bone;
      g.lineWidth = 6; g.lineCap = 'round';
      // Ноги и таз
      g.beginPath();
      g.moveTo(cx - 10, 142); g.lineTo(cx - 18, 182); g.lineTo(cx - 22, 226);
      g.moveTo(cx + 10, 142); g.lineTo(cx + 18, 182); g.lineTo(cx + 22, 226);
      g.stroke();
      g.lineWidth = 9;
      g.beginPath(); g.moveTo(cx - 15, 140); g.lineTo(cx + 15, 140); g.stroke();
      // Позвоночник и рёбра
      g.lineWidth = 5;
      g.beginPath(); g.moveTo(cx, 66); g.lineTo(cx, 140); g.stroke();
      g.lineWidth = 4;
      for (var r = 0; r < 4; r++) {
        var ry = 80 + r * 13, rw = 24 - r * 2;
        g.beginPath(); g.moveTo(cx - rw, ry + 4); g.quadraticCurveTo(cx, ry - 4, cx + rw, ry + 4); g.stroke();
      }
      // Череп
      g.beginPath(); g.ellipse(cx, 46, 19, 22, 0, 0, Math.PI * 2); g.fill();
      g.fillRect(cx - 11, 58, 22, 12);
      // Ледяной венец
      g.fillStyle = '#8ce0ff';
      g.beginPath();
      g.moveTo(cx - 18, 32); g.lineTo(cx - 22, 12); g.lineTo(cx - 8, 28);
      g.lineTo(cx, 6); g.lineTo(cx + 8, 28); g.lineTo(cx + 22, 12); g.lineTo(cx + 18, 32);
      g.closePath(); g.fill();
      // Глазницы
      g.fillStyle = '#0d2c3d';
      g.beginPath(); g.arc(cx - 7, 45, 4.5, 0, Math.PI * 2); g.arc(cx + 7, 45, 4.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#6ef2ff';
      g.fillRect(cx - 8, 44, 3, 3); g.fillRect(cx + 5, 44, 3, 3);
      // Щит (слева) и ледяной меч (справа)
      g.fillStyle = this.grad(g, cx - 76, 90, cx - 30, 160, [[0, '#5ec2e6'], [1, '#16445f']], '#2b7ca3', hd);
      g.beginPath(); g.ellipse(cx - 52, 122, 24, 34, -0.12, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#bfeaff'; g.lineWidth = 2; g.stroke();
      g.fillStyle = this.grad(g, cx + 50, 30, cx + 66, 150, [[0, '#e6fcff'], [1, '#2b8ab5']], '#8ce0ff', hd);
      g.beginPath();
      g.moveTo(cx + 62, 22); g.lineTo(cx + 68, 48); g.lineTo(cx + 62, 132); g.lineTo(cx + 56, 48); g.closePath(); g.fill();
      g.fillStyle = '#315d7a';
      g.fillRect(cx + 46, 128, 32, 6);
      g.fillRect(cx + 59, 132, 6, 22);
    },

    drawDragon: function (g, w, h, hd) {
      var cx = w / 2;
      if (hd) { g.shadowColor = 'rgba(150,120,255,0.45)'; g.shadowBlur = 18; }
      // Крылья
      var wingFill = this.grad(g, 0, 20, 0, 180, [[0, 'rgba(180,240,255,0.88)'], [0.6, 'rgba(85,160,215,0.75)'], [1, 'rgba(60,50,130,0.7)']], '#4d86b8', hd);
      g.fillStyle = wingFill;
      g.strokeStyle = hd ? '#c8f4ff' : '#8ce0ff';
      g.lineWidth = 3;
      // Левое крыло
      g.beginPath();
      g.moveTo(cx - 16, 118);
      g.lineTo(cx - 76, 48); g.lineTo(cx - 138, 18); g.lineTo(cx - 118, 78);
      g.lineTo(cx - 142, 104); g.lineTo(cx - 96, 116); g.lineTo(cx - 98, 152);
      g.lineTo(cx - 52, 138); g.closePath(); g.fill(); g.stroke();
      // Правое крыло
      g.beginPath();
      g.moveTo(cx + 16, 118);
      g.lineTo(cx + 76, 48); g.lineTo(cx + 138, 18); g.lineTo(cx + 118, 78);
      g.lineTo(cx + 142, 104); g.lineTo(cx + 96, 116); g.lineTo(cx + 98, 152);
      g.lineTo(cx + 52, 138); g.closePath(); g.fill(); g.stroke();
      if (hd) {
        g.strokeStyle = 'rgba(220,250,255,0.45)'; g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(cx - 20, 120); g.lineTo(cx - 118, 78); g.moveTo(cx - 20, 122); g.lineTo(cx - 96, 116);
        g.moveTo(cx + 20, 120); g.lineTo(cx + 118, 78); g.moveTo(cx + 20, 122); g.lineTo(cx + 96, 116);
        g.stroke();
      }
      // Хвост
      g.fillStyle = this.grad(g, 0, 150, 0, 260, [[0, '#4f9fd0'], [1, '#2a2766']], '#3b6ca0', hd);
      g.beginPath();
      g.moveTo(cx - 18, 178); g.quadraticCurveTo(cx + 60, 230, cx + 96, 204);
      g.lineTo(cx + 112, 192); g.lineTo(cx + 104, 218); g.quadraticCurveTo(cx + 50, 262, cx - 24, 202);
      g.closePath(); g.fill();
      // Задние лапы (отдельно, чтобы туловище не сливалось в треугольник)
      var bodyFill = this.grad(g, cx - 40, 90, cx + 40, 230, [[0, '#a5ecff'], [0.45, '#4b8fd0'], [1, '#2b255e']], '#4a7ab0', hd);
      g.fillStyle = this.grad(g, 0, 165, 0, 236, [[0, '#3f7ab8'], [1, '#1e1b4a']], '#355c8c', hd);
      g.beginPath();
      g.moveTo(cx - 30, 168); g.lineTo(cx - 8, 178); g.lineTo(cx - 16, 228); g.lineTo(cx - 46, 232);
      g.lineTo(cx - 44, 204); g.closePath();
      g.moveTo(cx + 30, 168); g.lineTo(cx + 8, 178); g.lineTo(cx + 16, 228); g.lineTo(cx + 46, 232);
      g.lineTo(cx + 44, 204); g.closePath(); g.fill();
      // Туловище с брюшными пластинами
      g.fillStyle = bodyFill;
      g.beginPath();
      g.moveTo(cx - 26, 110); g.lineTo(cx + 26, 110); g.lineTo(cx + 32, 168);
      g.quadraticCurveTo(cx, 196, cx - 32, 168); g.closePath(); g.fill();
      if (hd) {
        g.strokeStyle = 'rgba(210,245,255,0.35)'; g.lineWidth = 1.5;
        for (var bp = 0; bp < 4; bp++) {
          var by2 = 152 + bp * 9, bw2 = 22 - bp * 2;
          g.beginPath(); g.moveTo(cx - bw2, by2); g.quadraticCurveTo(cx, by2 + 5, cx + bw2, by2); g.stroke();
        }
      }
      // Когти на задних лапах
      g.fillStyle = '#e8fcff';
      [[cx - 44, 233], [cx - 34, 233], [cx - 24, 232], [cx + 24, 232], [cx + 34, 233], [cx + 44, 233]].forEach(function (p) {
        g.beginPath(); g.moveTo(p[0] - 3, p[1] - 4); g.lineTo(p[0] + 3, p[1] - 4); g.lineTo(p[0], p[1] + 4); g.fill();
      });
      // Шея и голова с рогами и пастью
      g.fillStyle = bodyFill;
      g.beginPath();
      g.moveTo(cx - 18, 122); g.quadraticCurveTo(cx - 26, 78, cx - 12, 58);
      g.lineTo(cx - 36, 18); g.lineTo(cx - 8, 42);
      g.lineTo(cx + 6, 36); g.lineTo(cx + 30, 12); g.lineTo(cx + 18, 46);
      g.lineTo(cx + 38, 62); g.lineTo(cx + 30, 72); g.lineTo(cx + 12, 78);
      g.quadraticCurveTo(cx + 24, 92, cx + 18, 122);
      g.closePath(); g.fill();
      // Оскал пасти дракона
      g.fillStyle = '#140d2e';
      g.beginPath(); g.moveTo(cx + 8, 64); g.lineTo(cx + 32, 63); g.lineTo(cx + 16, 73); g.closePath(); g.fill();
      g.fillStyle = '#e8fcff';
      g.beginPath(); g.moveTo(cx + 24, 63); g.lineTo(cx + 22, 69); g.lineTo(cx + 19, 63); g.fill();
      // Передние лапы с когтями
      g.strokeStyle = hd ? '#79bce8' : '#4a7ab0'; g.lineWidth = 10; g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - 24, 130); g.lineTo(cx - 52, 168);
      g.moveTo(cx + 24, 130); g.lineTo(cx + 52, 168);
      g.stroke();
      g.fillStyle = '#e8fcff';
      [[cx - 58, 174], [cx - 50, 178], [cx + 58, 174], [cx + 50, 178]].forEach(function (p) {
        g.beginPath(); g.moveTo(p[0] - 3, p[1] - 6); g.lineTo(p[0] + 3, p[1] - 6); g.lineTo(p[0], p[1] + 5); g.fill();
      });
      g.shadowBlur = 0;
      // Светящееся ледяное сердце и глаза
      if (hd) { g.shadowColor = '#8ff6ff'; g.shadowBlur = 16; }
      g.fillStyle = '#d8fbff';
      g.beginPath();
      g.moveTo(cx, 126); g.lineTo(cx + 9, 140); g.lineTo(cx, 156); g.lineTo(cx - 9, 140); g.closePath(); g.fill();
      g.fillStyle = '#ff5ee8';
      if (hd) { g.shadowColor = '#ff4de1'; g.shadowBlur = 8; }
      g.beginPath(); g.arc(cx + 4, 56, 3.2, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
    },

    drawChest: function (g, w, h, hd) {
      var cx = w / 2, top = 118, bw = 108, bh = 72;
      if (hd) { g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 10; g.shadowOffsetY = 6; }
      // Основание
      g.fillStyle = this.grad(g, 0, top, 0, top + bh, [[0, '#6b4a2e'], [1, '#2e1d12']], '#4e3520', hd);
      g.fillRect(cx - bw / 2, top + 18, bw, bh - 18);
      // Купол крышки
      g.fillStyle = this.grad(g, 0, top - 16, 0, top + 22, [[0, '#9a7248'], [1, '#4a301c']], '#6b4a2e', hd);
      g.beginPath();
      g.moveTo(cx - bw / 2, top + 20);
      g.quadraticCurveTo(cx, top - 26, cx + bw / 2, top + 20);
      g.closePath(); g.fill();
      g.shadowBlur = 0; g.shadowOffsetY = 0;
      // Металлические обручи
      g.fillStyle = this.grad(g, 0, top, 0, top + bh, [[0, '#d9e6f2'], [0.5, '#7d91a6'], [1, '#3c4b5c']], '#8b9fb2', hd);
      g.fillRect(cx - bw / 2 + 8, top + 2, 10, bh - 2);
      g.fillRect(cx + bw / 2 - 18, top + 2, 10, bh - 2);
      g.fillRect(cx - bw / 2, top + 16, bw, 5);
      // Золотой замок
      g.fillStyle = '#ffd23f';
      g.fillRect(cx - 9, top + 14, 18, 22);
      g.fillStyle = '#5e4200';
      g.fillRect(cx - 2, top + 21, 4, 8);
      // Иней на крышке
      g.fillStyle = 'rgba(190,240,255,0.55)';
      g.beginPath();
      g.moveTo(cx - 48, top + 12); g.quadraticCurveTo(cx, top - 22, cx + 48, top + 12);
      g.quadraticCurveTo(cx, top - 8, cx - 48, top + 12); g.fill();
    },

    drawPortal: function (g, w, h, hd) {
      var cx = w / 2;
      // Каменная ледяная арка
      g.strokeStyle = this.grad(g, 0, 20, 0, 225, [[0, '#bfeaff'], [1, '#245674']], '#5c9ec2', hd);
      g.lineWidth = 18;
      g.beginPath();
      g.moveTo(cx - 56, 222); g.lineTo(cx - 56, 100);
      g.arc(cx, 100, 56, Math.PI, 0);
      g.lineTo(cx + 56, 222); g.stroke();
      // Вихрь портала
      if (hd) { g.shadowColor = '#5cffa8'; g.shadowBlur = 18; }
      var pg = hd ? g.createRadialGradient(cx, 130, 6, cx, 130, 52) : '#2fd66f';
      if (hd) {
        pg.addColorStop(0, '#eafff2');
        pg.addColorStop(0.4, '#5cf2b0');
        pg.addColorStop(0.8, '#1c8f8a');
        pg.addColorStop(1, 'rgba(20,80,100,0.2)');
      }
      g.fillStyle = pg;
      g.beginPath();
      g.moveTo(cx - 47, 218); g.lineTo(cx - 47, 100);
      g.arc(cx, 100, 47, Math.PI, 0);
      g.lineTo(cx + 47, 218); g.closePath(); g.fill();
      g.shadowBlur = 0;
      // Ступени вверх
      g.fillStyle = 'rgba(220,255,250,0.7)';
      for (var s = 0; s < 4; s++) {
        var sw = 70 - s * 12;
        g.fillRect(cx - sw / 2, 214 - s * 12, sw, 4);
      }
    }
  };

  /* --------------------------------------------------------------------------
   * 4. РЕНДЕР ВИДА ОТ ПЕРВОГО ЛИЦА (псевдо-3D, 3 клетки вперёд)
   * ------------------------------------------------------------------------ */
  function projectPlane(z) {
    var hw = HALF_W_K / z;
    return {
      z: z,
      left: CX - hw,
      right: CX + hw,
      top: HORIZON - CEIL_K / z,
      bottom: HORIZON + FLOOR_K / z
    };
  }

  var PLANES = [];
  for (var pi = 0; pi <= MAX_DEPTH + 1; pi++) PLANES.push(projectPlane(pi + 0.5));

  var FirstPerson = {
    hitboxes: [],

    /* Основная отрисовка статичного кадра в указанный контекст */
    render: function (ctx, game) {
      this.hitboxes.length = 0;
      var hd = game.quality === 'hd';
      var p = game.player;
      var d = DIRS[p.dir];
      var rx = -d.dy, ry = d.dx; // вектор «вправо» от взгляда

      if (hd) this.renderBackgroundHD(ctx);
      else this.renderBackgroundSD(ctx);

      // 1) Находим ближайшую стену по лучу взгляда (0..MAX_DEPTH-1), либо MAX_DEPTH, если все 3 клетки открыты.
      var wallSlice = MAX_DEPTH;
      for (var s = 0; s < MAX_DEPTH; s++) {
        if (game.isWall(p.x + d.dx * (s + 1), p.y + d.dy * (s + 1))) {
          wallSlice = s;
          break;
        }
      }

      // 2) Рисуем самый дальний видимый элемент: переднюю стену ИЛИ туман на границе 3-й клетки.
      //    Всё, что ближе (срезы wallSlice-1 .. 0), накладывается поверх по алгоритму художника.
      if (wallSlice < MAX_DEPTH) {
        var wp = PLANES[wallSlice];
        if (hd) this.drawFrontWallHD(ctx, wp, wallSlice / MAX_DEPTH, wallSlice);
        else this.drawFrontWallSD(ctx, wp, wallSlice);
      } else {
        this.drawFarMist(ctx, PLANES[MAX_DEPTH], hd);
      }

      // 3) Открытые клетки перед стеной — строго от дальней к ближней (вплоть до k = 0 перед игроком).
      for (var k = wallSlice - 1; k >= 0; k--) {
        var cx = p.x + d.dx * (k + 1);
        var cy = p.y + d.dy * (k + 1);
        var pn = PLANES[k], pf = PLANES[k + 1];

        // Потолок и пол текущей открытой клетки
        if (hd) {
          this.drawHorizontalQuadHD(ctx, pn, pf, Assets.ceiling, true, k);
          this.drawHorizontalQuadHD(ctx, pn, pf, Assets.floor, false, k);
        } else {
          this.drawHorizontalQuadSD(ctx, pn, pf, true, k);
          this.drawHorizontalQuadSD(ctx, pn, pf, false, k);
        }

        // Боковые стены или тёмные боковые ответвления
        var leftOpen = !game.isWall(cx - rx, cy - ry);
        var rightOpen = !game.isWall(cx + rx, cy + ry);

        if (leftOpen) this.drawSideOpening(ctx, pn, pf, -1, k, hd);
        else if (hd) this.drawSideWallHD(ctx, pn, pf, -1, k);
        else this.drawSideWallSD(ctx, pn, pf, -1, k);

        if (rightOpen) this.drawSideOpening(ctx, pn, pf, 1, k, hd);
        else if (hd) this.drawSideWallHD(ctx, pn, pf, 1, k);
        else this.drawSideWallSD(ctx, pn, pf, 1, k);

        // Сущность (монстр / босс / сундук / портал) в этой клетке
        var ent = game.entityAt(cx, cy);
        if (!ent && game.baseTile(cx, cy) === TILE.EXIT) ent = { type: 'exit', x: cx, y: cy, sprite: 'portal', name: 'Выход из грота' };
        if (ent) {
          var zEnt = (pn.z * 0.32 + pf.z * 0.68);
          this.drawEntity(ctx, ent, zEnt, 0, hd, game);
        }
      }

      // Сущность на той же клетке, где стоит игрок — крупным планом на переднем плане
      var hereEnt = game.entityAt(p.x, p.y);
      if (!hereEnt && game.baseTile(p.x, p.y) === TILE.EXIT) {
        hereEnt = { type: 'exit', x: p.x, y: p.y, sprite: 'portal', name: 'Выход из грота' };
      }
      if (hereEnt) {
        this.drawEntity(ctx, hereEnt, 0.92, 0, hd, game, true);
      }

      if (hd) {
        ctx.drawImage(Assets.vignette, 0, 0);
        // Красная вспышка по краям при получении урона
        var sinceHurt = performance.now() - (game.fx.hurtAt || 0);
        if (sinceHurt < 260) {
          var a = (1 - sinceHurt / 260) * 0.38;
          var rg = ctx.createRadialGradient(CX, 150, 90, CX, 150, 310);
          rg.addColorStop(0, 'rgba(190,20,10,0)');
          rg.addColorStop(1, 'rgba(210,25,12,' + a.toFixed(3) + ')');
          ctx.fillStyle = rg;
          ctx.fillRect(0, 0, FP_W, FP_H);
        }
      }

      // Ближние объекты проверяются первыми при клике
      this.hitboxes.sort(function (a, b) { return a.z - b.z; });
    },

    /* ── SD: плоские слои без текстур, теней и полос — минимальная стоимость ── */
    renderBackgroundSD: function (ctx) {
      ctx.fillStyle = '#1f6688';
      ctx.fillRect(0, 0, FP_W, HORIZON);
      ctx.fillStyle = '#3895c0';
      ctx.fillRect(0, HORIZON, FP_W, FP_H - HORIZON);
    },

    quadPath: function (ctx, x0, y0, x1, y1, x2, y2, x3, y3) {
      ctx.beginPath();
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3);
      ctx.closePath();
    },

    drawHorizontalQuadSD: function (ctx, pn, pf, isCeil, k) {
      var shadesC = ['#1f6688', '#2e82a6', '#419cc2'];
      var shadesF = ['#3895c0', '#4aa8cf', '#5ec2e6'];
      ctx.fillStyle = isCeil ? shadesC[k] : shadesF[k];
      if (isCeil) {
        this.quadPath(ctx, pn.left, pn.top, pn.right, pn.top, pf.right, pf.top, pf.left, pf.top);
      } else {
        this.quadPath(ctx, pn.left, pn.bottom, pf.left, pf.bottom, pf.right, pf.bottom, pn.right, pn.bottom);
      }
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,224,255,0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();
    },

    drawSideWallSD: function (ctx, pn, pf, side, k) {
      var shadesL = ['#4fb0d8', '#65c2e6', '#7dd4f4'];
      var shadesR = ['#3c97bf', '#4fb0d8', '#68c6ea'];
      ctx.fillStyle = side < 0 ? shadesL[k] : shadesR[k];
      var xn = side < 0 ? pn.left : pn.right;
      var xf = side < 0 ? pf.left : pf.right;
      this.quadPath(ctx, xn, pn.top, xf, pf.top, xf, pf.bottom, xn, pn.bottom);
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,40,60,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xf, pf.top); ctx.lineTo(xf, pf.bottom); ctx.stroke();
    },

    drawFrontWallSD: function (ctx, pn, k) {
      var shades = ['#5ec2e6', '#72cfee', '#86daf6', '#94e2fa'];
      ctx.fillStyle = shades[Math.min(k, 3)];
      ctx.fillRect(pn.left, pn.top, pn.right - pn.left, pn.bottom - pn.top);
      ctx.strokeStyle = 'rgba(15,55,80,0.4)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(pn.left, pn.top, pn.right - pn.left, pn.bottom - pn.top);
      // Плоские горизонтальные швы ледяной кладки
      ctx.strokeStyle = 'rgba(20,70,100,0.2)';
      ctx.lineWidth = 1;
      for (var i = 1; i < 4; i++) {
        var y = pn.top + (pn.bottom - pn.top) * (i / 4);
        ctx.beginPath(); ctx.moveTo(pn.left, y); ctx.lineTo(pn.right, y); ctx.stroke();
      }
    },

    /* ── HD: перспективно-корректное текстурирование полосами + свет и туман ── */
    renderBackgroundHD: function (ctx) {
      var sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
      sky.addColorStop(0, '#0d2c3d');
      sky.addColorStop(1, '#1b5c7a');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, FP_W, HORIZON);
      var fl = ctx.createLinearGradient(0, HORIZON, 0, FP_H);
      fl.addColorStop(0, '#2b7ea3');
      fl.addColorStop(1, '#0d2c3d');
      ctx.fillStyle = fl;
      ctx.fillRect(0, HORIZON, FP_W, FP_H - HORIZON);
    },

    applyLightingHD: function (ctx, k, isFloor, isCeil) {
      var depthDark = 0.04 + k * 0.13;
      ctx.fillStyle = 'rgba(6,24,38,' + depthDark.toFixed(3) + ')';
      ctx.fillRect(0, 0, FP_W, FP_H);
      // Бирюзовый туман с расстоянием
      var fogA = k * 0.09;
      if (fogA > 0) {
        ctx.fillStyle = 'rgba(94,194,230,' + fogA.toFixed(3) + ')';
        ctx.fillRect(0, 0, FP_W, FP_H);
      }
      // Мягкий свет «фонаря» игрока в центре обзора
      if (k < 2) {
        var lg = ctx.createRadialGradient(CX, 158, 20, CX, 158, 260);
        lg.addColorStop(0, isFloor ? 'rgba(190,240,255,0.16)' : 'rgba(160,225,255,0.10)');
        lg.addColorStop(1, 'rgba(160,225,255,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(0, 0, FP_W, FP_H);
      }
      // Контактная тень вдоль стыка стены и пола
      if (isFloor) {
        var sh = ctx.createLinearGradient(0, HORIZON - 30, 0, FP_H);
        sh.addColorStop(0, 'rgba(3,14,24,0)');
        sh.addColorStop(1, 'rgba(3,14,24,0.12)');
        ctx.fillStyle = sh;
        ctx.fillRect(0, HORIZON, FP_W, FP_H - HORIZON);
      }
      if (isCeil) {
        ctx.fillStyle = 'rgba(3,14,24,0.14)';
        ctx.fillRect(0, 0, FP_W, HORIZON);
      }
    },

    drawHorizontalQuadHD: function (ctx, pn, pf, tex, isCeil, k) {
      var yN = isCeil ? pn.top : pn.bottom;
      var yF = isCeil ? pf.top : pf.bottom;
      var yMin = Math.max(0, Math.min(yN, yF));
      var yMax = Math.min(FP_H, Math.max(yN, yF));
      if (yMax <= yMin) return;

      ctx.save();
      ctx.beginPath();
      if (isCeil) {
        ctx.moveTo(pn.left, pn.top); ctx.lineTo(pn.right, pn.top);
        ctx.lineTo(pf.right, pf.top); ctx.lineTo(pf.left, pf.top);
      } else {
        ctx.moveTo(pn.left, pn.bottom); ctx.lineTo(pn.right, pn.bottom);
        ctx.lineTo(pf.right, pf.bottom); ctx.lineTo(pf.left, pf.bottom);
      }
      ctx.closePath();
      ctx.clip();

      var strips = 18;
      var zN = pn.z, zF = pf.z;
      for (var i = 0; i < strips; i++) {
        var yA = yMin + (yMax - yMin) * (i / strips);
        var yB = yMin + (yMax - yMin) * ((i + 1) / strips);
        // Перспективно-корректная глубина z по экранной координате y
        var zA = isCeil ? CEIL_K / Math.max(1, HORIZON - yA) : FLOOR_K / Math.max(1, yA - HORIZON);
        var zB = isCeil ? CEIL_K / Math.max(1, HORIZON - yB) : FLOOR_K / Math.max(1, yB - HORIZON);
        var vA = clamp((zA - zN) / (zF - zN), 0, 1);
        var vB = clamp((zB - zN) / (zF - zN), 0, 1);
        var sy = Math.min(vA, vB) * 255;
        var sh = Math.max(1, Math.abs(vB - vA) * 255);
        // Горизонтальный масштаб текстуры привязан к ширине коридора на средней глубине полосы
        var zMid = (zA + zB) * 0.5;
        var halfW = HALF_W_K / zMid;
        var texRepeat = Math.max(1, Math.round((halfW * 2) / 220));
        var dx0 = CX - halfW, dw = halfW * 2;
        for (var r = 0; r < texRepeat; r++) {
          ctx.drawImage(tex, 0, sy, 256, sh, dx0 + (dw / texRepeat) * r, yA, dw / texRepeat + 0.6, yB - yA + 0.7);
        }
      }

      this.applyLightingHD(ctx, k, !isCeil, isCeil);
      ctx.restore();

      // Тонкий кристаллический шов на дальней грани плиты
      ctx.strokeStyle = 'rgba(190,240,255,' + (0.18 - k * 0.04).toFixed(2) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (isCeil) { ctx.moveTo(pf.left, pf.top); ctx.lineTo(pf.right, pf.top); }
      else { ctx.moveTo(pf.left, pf.bottom); ctx.lineTo(pf.right, pf.bottom); }
      ctx.stroke();
    },

    drawSideWallHD: function (ctx, pn, pf, side, k) {
      var xN = side < 0 ? pn.left : pn.right;
      var xF = side < 0 ? pf.left : pf.right;
      var xMin = Math.max(0, Math.min(xN, xF));
      var xMax = Math.min(FP_W, Math.max(xN, xF));
      if (xMax <= xMin) return;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(xN, pn.top); ctx.lineTo(xF, pf.top);
      ctx.lineTo(xF, pf.bottom); ctx.lineTo(xN, pn.bottom);
      ctx.closePath();
      ctx.clip();

      var strips = 26;
      var zN = pn.z, zF = pf.z;
      for (var i = 0; i < strips; i++) {
        var xA = xMin + (xMax - xMin) * (i / strips);
        var xB = xMin + (xMax - xMin) * ((i + 1) / strips);
        // На боковой стене x = CX + side * HALF_W_K / z  =>  z = side * HALF_W_K / (x - CX)
        var zA = (side * HALF_W_K) / (xA - CX);
        var zB = (side * HALF_W_K) / (xB - CX);
        var uA = clamp((zA - zN) / (zF - zN), 0, 1);
        var uB = clamp((zB - zN) / (zF - zN), 0, 1);
        // Зеркалим правую стену, чтобы на углах совпадал рисунок с передней стеной
        if (side > 0) { uA = 1 - uA; uB = 1 - uB; }
        var sx = Math.min(uA, uB) * 255;
        var sw = Math.max(1, Math.abs(uB - uA) * 255);
        var topA = HORIZON - CEIL_K / zA;
        var botA = HORIZON + FLOOR_K / zA;
        var topB = HORIZON - CEIL_K / zB;
        var botB = HORIZON + FLOOR_K / zB;
        var yTop = Math.min(topA, topB) - 0.5;
        var hgt = Math.max(botA, botB) - yTop + 0.5;
        ctx.drawImage(Assets.wall, sx, 0, sw, 256, xA, yTop, xB - xA + 0.7, hgt);
      }

      // Направленный свет: левая стена чуть светлее правой + контактные тени сверху/снизу
      ctx.fillStyle = side < 0 ? 'rgba(160,230,255,0.05)' : 'rgba(4,18,30,0.12)';
      ctx.fillRect(0, 0, FP_W, FP_H);
      var vShade = ctx.createLinearGradient(0, pn.top, 0, pn.bottom);
      vShade.addColorStop(0, 'rgba(3,14,24,0.42)');
      vShade.addColorStop(0.28, 'rgba(3,14,24,0)');
      vShade.addColorStop(0.72, 'rgba(3,14,24,0)');
      vShade.addColorStop(1, 'rgba(3,14,24,0.38)');
      ctx.fillStyle = vShade;
      ctx.fillRect(0, 0, FP_W, FP_H);
      this.applyLightingHD(ctx, k, false, false);
      ctx.restore();

      // Вертикальное ребро внешнего угла
      ctx.strokeStyle = 'rgba(215,248,255,' + (0.26 - k * 0.05).toFixed(2) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xF, pf.top); ctx.lineTo(xF, pf.bottom); ctx.stroke();
    },

    drawFrontWallHD: function (ctx, pn, fogFactor, k) {
      var x = Math.max(0, pn.left), w = Math.min(FP_W, pn.right) - x;
      var y = Math.max(0, pn.top), h = Math.min(FP_H, pn.bottom) - y;
      if (w <= 0 || h <= 0) return;
      var fullW = pn.right - pn.left;
      var repeat = Math.max(1, Math.round(fullW / 250));

      ctx.save();
      ctx.beginPath();
      ctx.rect(pn.left, pn.top, fullW, pn.bottom - pn.top);
      ctx.clip();
      for (var r = 0; r < repeat; r++) {
        ctx.drawImage(Assets.wall, pn.left + (fullW / repeat) * r, pn.top, fullW / repeat + 0.5, pn.bottom - pn.top);
      }
      // Объёмный свет по центру стены и затенение по краям
      var lg = ctx.createLinearGradient(pn.left, 0, pn.right, 0);
      lg.addColorStop(0, 'rgba(4,18,30,0.38)');
      lg.addColorStop(0.5, 'rgba(190,240,255,0.07)');
      lg.addColorStop(1, 'rgba(4,18,30,0.38)');
      ctx.fillStyle = lg;
      ctx.fillRect(pn.left, pn.top, fullW, pn.bottom - pn.top);

      var vg = ctx.createLinearGradient(0, pn.top, 0, pn.bottom);
      vg.addColorStop(0, 'rgba(3,14,24,0.45)');
      vg.addColorStop(0.3, 'rgba(3,14,24,0)');
      vg.addColorStop(0.78, 'rgba(3,14,24,0)');
      vg.addColorStop(1, 'rgba(3,14,24,0.42)');
      ctx.fillStyle = vg;
      ctx.fillRect(pn.left, pn.top, fullW, pn.bottom - pn.top);

      this.applyLightingHD(ctx, k, false, false);
      if (fogFactor > 0) {
        ctx.fillStyle = 'rgba(94,194,230,' + (fogFactor * 0.25).toFixed(3) + ')';
        ctx.fillRect(pn.left, pn.top, fullW, pn.bottom - pn.top);
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(200,245,255,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(pn.left + 0.5, pn.top + 0.5, fullW - 1, pn.bottom - pn.top - 1);
    },

    /* Боковой проход (когда слева/справа нет стены): тёмный портал + задняя стена ветки */
    drawSideOpening: function (ctx, pn, pf, side, k, hd) {
      var xN = side < 0 ? pn.left : pn.right;
      var xF = side < 0 ? pf.left : pf.right;
      var corrW = pf.right - pf.left;
      var xBack = xF + side * corrW; // дальняя стена бокового коридора

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(xN, pn.top); ctx.lineTo(xF, pf.top);
      ctx.lineTo(xF, pf.bottom); ctx.lineTo(xN, pn.bottom);
      ctx.closePath();
      ctx.clip();

      // Глубина бокового коридора — темнеет вдаль от развилки
      var og = ctx.createLinearGradient(xN, 0, xBack, 0);
      og.addColorStop(0, hd ? '#12384f' : '#16465f');
      og.addColorStop(0.55, '#0a2233');
      og.addColorStop(1, '#061622');
      ctx.fillStyle = og;
      ctx.fillRect(0, 0, FP_W, FP_H);

      // Задняя стена бокового ответвления (плоскость z = pf.z), освещённая слабее
      var bx0 = Math.min(xF, xBack), bw = Math.abs(xBack - xF);
      if (hd) {
        ctx.globalAlpha = 0.42;
        ctx.drawImage(Assets.wall, bx0, pf.top, bw, pf.bottom - pf.top);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = '#2a7396';
        ctx.fillRect(bx0, pf.top, bw, pf.bottom - pf.top);
      }
      ctx.fillStyle = 'rgba(6,24,38,' + (0.28 + k * 0.14).toFixed(2) + ')';
      ctx.fillRect(bx0, pf.top, bw, pf.bottom - pf.top);
      ctx.restore();

      // Ребро внутреннего угла развилки
      ctx.strokeStyle = 'rgba(160,225,255,0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xF, pf.top); ctx.lineTo(xF, pf.bottom); ctx.stroke();
    },

    drawFarMist: function (ctx, pf, hd) {
      // Непрозрачная основа дымки перекрывает фон на пределе 3-й клетки
      ctx.fillStyle = hd ? '#4b9dc4' : '#56aed4';
      ctx.fillRect(pf.left - 1, pf.top - 1, pf.right - pf.left + 2, pf.bottom - pf.top + 2);
      var mg = ctx.createRadialGradient(CX, HORIZON, 1, CX, HORIZON, (pf.right - pf.left) * 0.72);
      mg.addColorStop(0, 'rgba(175,236,255,0.78)');
      mg.addColorStop(0.6, 'rgba(115,205,240,0.35)');
      mg.addColorStop(1, 'rgba(40,115,155,0.1)');
      ctx.fillStyle = mg;
      ctx.fillRect(pf.left - 1, pf.top - 1, pf.right - pf.left + 2, pf.bottom - pf.top + 2);
    },

    /* Спрайт сущности в перспективе коридора */
    drawEntity: function (ctx, ent, z, lateral, hd, game, isSameCell) {
      var sheet = hd ? Assets.spritesHD : Assets.spritesSD;
      var spr = sheet[ent.sprite];
      if (!spr) return;

      var plane = projectPlane(z);
      var floorY = plane.bottom;
      var centerX = CX + (lateral * HALF_W_K) / z;
      var corrH = plane.bottom - plane.top;
      var isBoss = ent.type === 'boss';
      var isObj = ent.type === 'chest' || ent.type === 'exit';

      // Высота спрайта относительно высоты коридора на его глубине
      var ratio = isBoss ? 1.55 : (ent.type === 'chest' ? 0.62 : (ent.type === 'exit' ? 1.18 : 1.12));
      if (isSameCell) ratio *= 0.92;
      var drawH = corrH * ratio;
      var drawW = drawH * (spr.width / spr.height);
      var dx = centerX - drawW / 2;
      var dy = floorY - drawH * (isObj ? 0.96 : 0.98);

      if (hd) {
        // Тень на ледяном полу под существом
        ctx.save();
        ctx.fillStyle = 'rgba(3,14,24,0.42)';
        ctx.beginPath();
        ctx.ellipse(centerX, floorY - drawH * 0.02, drawW * 0.34, Math.max(2, drawH * 0.055), 0, 0, Math.PI * 2);
        ctx.fill();
        // Аура босса
        if (isBoss) {
          var ag = ctx.createRadialGradient(centerX, floorY - drawH * 0.5, 4, centerX, floorY - drawH * 0.5, drawW * 0.55);
          ag.addColorStop(0, 'rgba(160,110,255,0.28)');
          ag.addColorStop(1, 'rgba(160,110,255,0)');
          ctx.fillStyle = ag;
          ctx.fillRect(dx - 20, dy - 20, drawW + 40, drawH + 40);
        }
        ctx.restore();
      }

      // Красная вспышка спрайта при получении удара
      var hitAge = ent.id ? (performance.now() - (game.fx.hitAt[ent.id] || 0)) : 9999;
      ctx.drawImage(spr, dx, dy, drawW, drawH);
      if (hitAge < 160) {
        ctx.save();
        ctx.globalAlpha = (1 - hitAge / 160) * 0.55;
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(spr, dx, dy, drawW, drawH);
        ctx.restore();
      }

      // Полоска HP над раненым монстром в 3D-виде
      if (ent.maxHp && ent.hp < ent.maxHp && ent.hp > 0 && drawW > 36) {
        var bw = Math.min(64, drawW * 0.6), bh = 4;
        var bx = centerX - bw / 2, by = Math.max(26, dy - 7);
        ctx.fillStyle = 'rgba(10,16,24,0.8)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = '#e02b1b';
        ctx.fillRect(bx, by, bw * clamp(ent.hp / ent.maxHp, 0, 1), bh);
      }

      // Рамка выбранной цели
      if (ent.id && game.selectedId === ent.id) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,214,80,0.85)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(dx + 2, dy + 2, drawW - 4, drawH - 4);
        ctx.restore();
      }

      if (ent.id || ent.type === 'exit' || ent.type === 'chest') {
        this.hitboxes.push({
          ent: ent,
          x: Math.max(0, dx), y: Math.max(24, dy),
          w: Math.min(FP_W, dx + drawW) - Math.max(0, dx),
          h: Math.min(FP_H, dy + drawH) - Math.max(24, dy),
          cx: centerX, cy: dy + drawH * 0.45,
          z: z
        });
      }
    }
  };

  /* --------------------------------------------------------------------------
   * 5. КАРТЫ: МИНИКАРТА 7×7 (150×150) И БОЛЬШАЯ КАРТА 20×15 (420×300)
   * ------------------------------------------------------------------------ */
  var MapRenderer = {
    renderMinimap: function (ctx, game) {
      var p = game.player;
      var cell = 20, off = 5; // 7 * 20 = 140 + 2*5 = 150
      ctx.fillStyle = '#237ea8';
      ctx.fillRect(0, 0, 150, 150);

      for (var dy = -3; dy <= 3; dy++) {
        for (var dx = -3; dx <= 3; dx++) {
          var wx = p.x + dx, wy = p.y + dy;
          var sx = off + (dx + 3) * cell, sy = off + (dy + 3) * cell;
          if (game.isWall(wx, wy)) {
            ctx.fillStyle = '#2b90c2';
            ctx.fillRect(sx, sy, cell, cell);
            ctx.fillStyle = 'rgba(140,224,255,0.16)';
            ctx.fillRect(sx, sy, cell, 1);
            ctx.fillRect(sx, sy, 1, cell);
          } else {
            ctx.fillStyle = '#9ce6ff';
            ctx.fillRect(sx, sy, cell, cell);
            ctx.strokeStyle = '#74c9ee';
            ctx.lineWidth = 1;
            ctx.strokeRect(sx + 0.5, sy + 0.5, cell - 1, cell - 1);

            var bt = game.baseTile(wx, wy);
            if (bt === TILE.EXIT) this.drawExitMark(ctx, sx + 10, sy + 10, 4);
            var ent = game.entityAt(wx, wy);
            if (ent) {
              if (ent.type === 'bot') this.drawBotDot(ctx, sx + 10, sy + 10, 3.6);
              else if (ent.type === 'boss') this.drawBossMark(ctx, sx + 10, sy + 10, 5.5);
              else if (ent.type === 'chest') this.drawChestMark(ctx, sx + 10, sy + 10, 4);
            }
          }
        }
      }

      // Рамка сетки миникарты
      ctx.strokeStyle = 'rgba(10,50,80,0.45)';
      ctx.strokeRect(off - 0.5, off - 0.5, 141, 141);

      // Стрелка взгляда игрока по центру (75, 75)
      this.drawPlayerArrow(ctx, 75, 75, p.dir, 7.2);

      // Компас «С»
      ctx.fillStyle = 'rgba(8,38,60,0.65)';
      ctx.fillRect(1, 1, 12, 12);
      ctx.fillStyle = '#dff7ff';
      ctx.font = 'bold 9px Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('С', 7, 7.5);
    },

    renderBigMap: function (ctx, game) {
      var cw = 21, ch = 20; // 20*21 = 420, 15*20 = 300
      ctx.fillStyle = '#2888b8';
      ctx.fillRect(0, 0, 420, 300);

      for (var y = 0; y < game.height; y++) {
        for (var x = 0; x < game.width; x++) {
          var sx = x * cw, sy = y * ch;
          if (game.isWall(x, y)) {
            ctx.fillStyle = '#35a7d8';
            ctx.fillRect(sx, sy, cw, ch);
            ctx.fillStyle = 'rgba(190,240,255,0.14)';
            ctx.fillRect(sx, sy, cw, 1);
            ctx.fillStyle = 'rgba(16,90,130,0.16)';
            ctx.fillRect(sx, sy + ch - 1, cw, 1);
          } else {
            ctx.fillStyle = '#8ce0ff';
            ctx.fillRect(sx, sy, cw, ch);
            ctx.strokeStyle = '#6ec9ef';
            ctx.lineWidth = 1;
            ctx.strokeRect(sx + 0.5, sy + 0.5, cw - 1, ch - 1);
          }
        }
      }

      // Второй проход — объекты и маркеры поверх сетки
      for (var yy = 0; yy < game.height; yy++) {
        for (var xx = 0; xx < game.width; xx++) {
          if (game.isWall(xx, yy)) continue;
          var mx = xx * cw + cw / 2, my = yy * ch + ch / 2;
          if (game.baseTile(xx, yy) === TILE.EXIT) this.drawExitMark(ctx, mx, my, 6);
          var ent = game.entityAt(xx, yy);
          if (ent) {
            if (ent.type === 'bot') this.drawBotDot(ctx, mx, my, 4);
            else if (ent.type === 'boss') this.drawBossMark(ctx, mx, my, 7);
            else if (ent.type === 'chest') this.drawChestMark(ctx, mx, my, 5.2);
          }
        }
      }

      // Подсветка клетки под курсором
      if (game.hoverTile && !game.isWall(game.hoverTile.x, game.hoverTile.y)) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(game.hoverTile.x * cw + 1, game.hoverTile.y * ch + 1, cw - 2, ch - 2);
      }

      // Подсветка выбранной цели
      var sel = game.getSelectedEntity();
      if (sel) {
        ctx.save();
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(sel.x * cw + 1.5, sel.y * ch + 1.5, cw - 3, ch - 3);
        ctx.restore();
      }

      // Маркер текущей позиции игрока
      var px = game.player.x * cw + cw / 2, py = game.player.y * ch + ch / 2;
      ctx.fillStyle = 'rgba(255,224,102,0.28)';
      ctx.fillRect(game.player.x * cw + 1, game.player.y * ch + 1, cw - 2, ch - 2);
      this.drawPlayerArrow(ctx, px, py, game.player.dir, 7.6);
    },

    drawBotDot: function (ctx, x, y, r) {
      ctx.fillStyle = '#4a060c';
      ctx.beginPath(); ctx.arc(x, y, r + 1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e01928';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb3b8';
      ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, Math.max(1, r * 0.28), 0, Math.PI * 2); ctx.fill();
    },

    drawChestMark: function (ctx, x, y, r) {
      ctx.fillStyle = '#6e4b00';
      ctx.fillRect(x - r - 1, y - r - 1, (r + 1) * 2, (r + 1) * 2);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = '#fff3b0';
      ctx.fillRect(x - r + 1, y - r + 1, r * 2 - 2, 2);
    },

    drawExitMark: function (ctx, x, y, r) {
      ctx.fillStyle = '#0b5c2e';
      ctx.beginPath(); ctx.arc(x, y, r + 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2fd66f';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#eafff2';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - r * 0.5, y + r * 0.3); ctx.lineTo(x + r * 0.5, y + r * 0.3);
      ctx.moveTo(x - r * 0.3, y - r * 0.2); ctx.lineTo(x + r * 0.3, y - r * 0.2);
      ctx.stroke();
    },

    drawBossMark: function (ctx, x, y, r) {
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath(); ctx.arc(x, y, r + 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a1685';
      ctx.beginPath(); ctx.arc(x, y, r + 0.4, 0, Math.PI * 2); ctx.fill();
      // Стилизованная морда дракона / корона
      ctx.fillStyle = '#e8d4ff';
      ctx.beginPath();
      ctx.moveTo(x - r * 0.75, y - r * 0.2);
      ctx.lineTo(x - r * 0.5, y - r * 0.85);
      ctx.lineTo(x, y - r * 0.35);
      ctx.lineTo(x + r * 0.5, y - r * 0.85);
      ctx.lineTo(x + r * 0.75, y - r * 0.2);
      ctx.lineTo(x + r * 0.35, y + r * 0.7);
      ctx.lineTo(x - r * 0.35, y + r * 0.7);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff4de1';
      ctx.fillRect(x - r * 0.35, y, 2, 1.6);
      ctx.fillRect(x + r * 0.35 - 2, y, 2, 1.6);
    },

    drawPlayerArrow: function (ctx, x, y, dir, r) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(dir * Math.PI / 2);
      // Мягкое белое свечение вокруг игрока
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.arc(0, 0, r + 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe033';
      ctx.strokeStyle = '#4a3400';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.78, r * 0.75);
      ctx.lineTo(0, r * 0.32);
      ctx.lineTo(-r * 0.78, r * 0.75);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  };

  /* --------------------------------------------------------------------------
   * 6. ИГРОВОЙ КОНТРОЛЛЕР
   * ------------------------------------------------------------------------ */
  var Game = {
    root: null,
    config: null,
    width: 20, height: 15,
    base: [], entities: [], entityGrid: {},
    player: null,
    quality: 'hd',
    timeLeft: 7184,
    timerId: null,
    wanderId: null,
    combat: null,
    selectedId: null,
    hoverTile: null,
    logFilter: 'all',
    mapCollapsed: false,
    nextEntityId: 1,
    lastWallBumpLog: 0,
    modalOpen: false,
    finished: false,
    fx: { hurtAt: 0, hitAt: {} },
    stats: { kills: 0, bossKilled: false, chests: 0, steps: 0, startedAt: 0 },

    // Буферы кадров для плавных переходов без единого лишнего цикла в простое
    fpCanvas: null, fpCtx: null,
    sceneBuf: null, sceneCtx: null,
    prevBuf: null, prevCtx: null,
    miniCanvas: null, miniCtx: null,
    bigCanvas: null, bigCtx: null,
    rafId: 0,
    animating: false,
    lastRenderMs: 0,
    lastFpMs: 0,

    init: function () {
      this.root = $('carnage-dungeon');
      if (!this.root) return;

      Assets.init();

      this.fpCanvas = $('fp-canvas');
      this.fpCtx = this.fpCanvas.getContext('2d');
      this.miniCanvas = $('minimap-canvas');
      this.miniCtx = this.miniCanvas.getContext('2d');
      this.bigCanvas = $('bigmap-canvas');
      this.bigCtx = this.bigCanvas.getContext('2d');
      this.sceneBuf = makeCanvas(FP_W, FP_H);
      this.sceneCtx = this.sceneBuf.getContext('2d');
      this.prevBuf = makeCanvas(FP_W, FP_H);
      this.prevCtx = this.prevBuf.getContext('2d');

      var savedQ = safeStorageGet('carnage_dungeon_quality');
      this.quality = savedQ === 'sd' ? 'sd' : 'hd';

      var phpConfig = window.DUNGEON_CONFIG;
      this.bindEvents();
      this.loadDungeon(phpConfig || DEFAULT_DUNGEON_JSON, false);
      this.updateQualityButtons();
      this.startTimers();

      this.log('sys', '<span class="hl-sys">Добро пожаловать в «' + escapeHtml(this.config.name) + '»!</span> Найдите и победите <span class="hl-boss">Ледяного Дракона</span>, чтобы снять печать с выхода.');
      this.log('loc', 'Вы стоите у входа в подземелье. Управление: <b>W/A/S/D</b> — шаги, <b>Q/E</b> — поворот, <b>Пробел</b> — атака цели впереди.');

      // Если страницу отдал статический сервер без PHP — фоново проверяем dungeon.json.
      // В sandbox-iframe (origin === 'null') и на file:// запрос не выполняем вовсе.
      if (!phpConfig && /^https?:$/.test(location.protocol) && window.origin !== 'null') {
        this.tryFetchExternalJson();
      }
    },

    tryFetchExternalJson: function () {
      var self = this;
      fetch('dungeon.json', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (!data || !self.validateConfig(data)) return;
          if (JSON.stringify(data.tiles) !== JSON.stringify(self.config.tiles) || data.name !== self.config.name) {
            self.loadDungeon(data, true);
            self.log('sys', '<span class="hl-sys">Карта обновлена</span> из внешнего файла <b>dungeon.json</b>.');
          }
        })
        .catch(function () { /* нет файла или file:// — остаётся встроенная карта */ });
    },

    validateConfig: function (cfg) {
      if (!cfg || !Array.isArray(cfg.tiles) || !cfg.tiles.length) return false;
      var h = cfg.tiles.length, w = cfg.tiles[0].length;
      if (w < 3 || h < 3) return false;
      for (var i = 0; i < h; i++) if (!Array.isArray(cfg.tiles[i]) || cfg.tiles[i].length !== w) return false;
      cfg.width = w; cfg.height = h;
      return true;
    },

    loadDungeon: function (rawCfg, keepVitals) {
      var cfg = JSON.parse(JSON.stringify(rawCfg));
      if (!this.validateConfig(cfg)) cfg = JSON.parse(JSON.stringify(DEFAULT_DUNGEON_JSON));
      this.config = cfg;
      this.width = cfg.width;
      this.height = cfg.height;

      var prevPlayer = this.player;
      var pc = cfg.player || DEFAULT_DUNGEON_JSON.player;
      var st = cfg.start || { x: 1, y: this.height - 2, dir: 0 };

      this.player = {
        name: pc.name || 'Странник',
        level: pc.level || cfg.level || 13,
        maxHp: pc.maxHp || pc.hp || 4415,
        hp: pc.hp != null ? pc.hp : 4415,
        maxMp: pc.maxMp || pc.mp || 4375,
        mp: pc.mp != null ? pc.mp : 4375,
        minDmg: pc.minDmg || 520,
        maxDmg: pc.maxDmg || 890,
        x: st.x, y: st.y, dir: ((st.dir || 0) % 4 + 4) % 4,
        gold: keepVitals && prevPlayer ? prevPlayer.gold : 120,
        potions: keepVitals && prevPlayer ? prevPlayer.potions : 3
      };
      if (keepVitals && prevPlayer) {
        this.player.hp = clamp(prevPlayer.hp, 1, this.player.maxHp);
        this.player.mp = clamp(prevPlayer.mp, 0, this.player.maxMp);
      }

      // Разделяем статичную сетку тайлов (0/1/5) и динамические сущности (2/3/4),
      // чтобы убитые боты и открытые сундуки корректно исчезали с карты.
      this.base = [];
      this.entities = [];
      this.entityGrid = {};
      this.nextEntityId = 1;
      var rng = createRng(1307);

      for (var y = 0; y < this.height; y++) {
        this.base[y] = [];
        for (var x = 0; x < this.width; x++) {
          var t = cfg.tiles[y][x] | 0;
          if (t === TILE.BOT || t === TILE.BOSS) {
            var arch = t === TILE.BOSS ? BOSS_ARCHETYPE : MOB_ARCHETYPES[Math.floor(rng() * MOB_ARCHETYPES.length)];
            var hpJitter = t === TILE.BOSS ? 1 : (0.9 + rng() * 0.25);
            var maxHp = Math.round(arch.hp * hpJitter);
            this.addEntity({
              type: t === TILE.BOSS ? 'boss' : 'bot',
              sprite: arch.key, name: arch.name, level: arch.lvl,
              x: x, y: y, hp: maxHp, maxHp: maxHp,
              minDmg: arch.minDmg, maxDmg: arch.maxDmg, reward: arch.reward
            });
            this.base[y][x] = TILE.FLOOR;
          } else if (t === TILE.CHEST) {
            this.addEntity({
              type: 'chest', sprite: 'chest', name: 'Ледяной сундук',
              x: x, y: y, reward: 60 + Math.floor(rng() * 90)
            });
            this.base[y][x] = TILE.FLOOR;
          } else {
            this.base[y][x] = t === TILE.EXIT ? TILE.EXIT : (t === TILE.WALL ? TILE.WALL : TILE.FLOOR);
          }
        }
      }

      // Страховка: стартовая клетка всегда проходима
      if (this.isWall(this.player.x, this.player.y)) {
        this.player.x = 1; this.player.y = this.height - 2;
        if (this.base[this.player.y]) this.base[this.player.y][this.player.x] = TILE.FLOOR;
      }

      this.stopCombat(true);
      this.selectedId = null;
      this.timeLeft = cfg.timerSeconds != null ? cfg.timerSeconds : 7184;
      this.finished = false;
      this.stats = { kills: 0, bossKilled: false, chests: 0, steps: 0, startedAt: Date.now() };
      this.closeMobCard();
      this.updateHeaderUI();
      this.updateTimerUI();
      if (this.fpCtx) this.renderAllNow();
    },

    addEntity: function (obj) {
      obj.id = this.nextEntityId++;
      this.entities.push(obj);
      this.entityGrid[obj.x + ',' + obj.y] = obj;
      return obj;
    },

    removeEntity: function (ent) {
      delete this.entityGrid[ent.x + ',' + ent.y];
      var idx = this.entities.indexOf(ent);
      if (idx >= 0) this.entities.splice(idx, 1);
      if (this.selectedId === ent.id) this.selectedId = null;
    },

    entityAt: function (x, y) {
      return this.entityGrid[x + ',' + y] || null;
    },

    isWall: function (x, y) {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return true;
      return this.base[y][x] === TILE.WALL;
    },

    baseTile: function (x, y) {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return TILE.WALL;
      return this.base[y][x];
    },

    getSelectedEntity: function () {
      if (!this.selectedId) return null;
      for (var i = 0; i < this.entities.length; i++) {
        if (this.entities[i].id === this.selectedId) return this.entities[i];
      }
      return null;
    },

    getBoss: function () {
      for (var i = 0; i < this.entities.length; i++) {
        if (this.entities[i].type === 'boss') return this.entities[i];
      }
      return null;
    },

    /* ── Планировщик отрисовки: никаких фоновых циклов в простое ── */
    requestRender: function (views) {
      var self = this;
      if (this.animating) return;
      if (this.rafId) return;
      this.rafId = requestAnimationFrame(function () {
        self.rafId = 0;
        self.renderNow(views || { fp: true, mini: true, big: true });
      });
    },

    renderAllNow: function () {
      this.renderNow({ fp: true, mini: true, big: true });
    },

    renderNow: function (views) {
      var t0 = performance.now();
      if (views.fp) {
        var tf = performance.now();
        FirstPerson.render(this.fpCtx, this);
        this.lastFpMs = performance.now() - tf;
      }
      if (views.mini) MapRenderer.renderMinimap(this.miniCtx, this);
      if (views.big && !this.mapCollapsed) MapRenderer.renderBigMap(this.bigCtx, this);
      this.lastRenderMs = performance.now() - t0;
      if (views.fp || views.mini) this.updateNavUI();
      var stat = $('ui-render-stat');
      if (stat) {
        stat.textContent = (this.quality === 'hd' ? 'HD' : 'SD') +
          ' · 3D-кадр ' + this.lastFpMs.toFixed(1) + ' мс · простой 0%';
      }
    },

    /* Плавный переход (140 мс) между двумя уже отрисованными кадрами, затем полный стоп RAF */
    animateTransition: function (kind, dirSign) {
      var self = this;
      if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = 0; }

      // Сохраняем предыдущий кадр и рисуем новый в буфер
      this.prevCtx.clearRect(0, 0, FP_W, FP_H);
      this.prevCtx.drawImage(this.fpCanvas, 0, 0);
      FirstPerson.render(this.sceneCtx, this);

      var duration = this.quality === 'sd' ? 90 : 145;
      var start = performance.now();
      this.animating = true;

      function step(now) {
        var t = clamp((now - start) / duration, 0, 1);
        var e = 1 - Math.pow(1 - t, 2.2); // easeOutCubic-подобное затухание
        var ctx = self.fpCtx;
        ctx.save();
        ctx.fillStyle = '#0d2c3d';
        ctx.fillRect(0, 0, FP_W, FP_H);

        if (kind === 'forward' || kind === 'backward') {
          var sgn = kind === 'forward' ? 1 : -1;
          var scaleNew = sgn > 0 ? (0.82 + 0.18 * e) : (1.18 - 0.18 * e);
          var scaleOld = sgn > 0 ? (1 + 0.35 * e) : (1 - 0.18 * e);
          ctx.globalAlpha = 1 - e;
          self.drawScaled(ctx, self.prevBuf, scaleOld);
          ctx.globalAlpha = 0.35 + 0.65 * e;
          self.drawScaled(ctx, self.sceneBuf, scaleNew);
        } else if (kind === 'strafe-left' || kind === 'strafe-right' || kind === 'turn-left' || kind === 'turn-right') {
          var leftward = (kind === 'strafe-left' || kind === 'turn-left');
          // При повороте влево сцена уходит вправо; при шаге влево — вправо тоже (мир смещается против движения)
          var shift = leftward ? 1 : -1;
          var amp = kind.indexOf('turn') === 0 ? 150 : 90;
          ctx.globalAlpha = 1 - e * 0.85;
          ctx.drawImage(self.prevBuf, shift * amp * e, 0);
          ctx.globalAlpha = 0.3 + 0.7 * e;
          ctx.drawImage(self.sceneBuf, -shift * amp * (1 - e), 0);
        }
        ctx.restore();

        if (t < 1) {
          self.rafId = requestAnimationFrame(step);
        } else {
          self.animating = false;
          self.rafId = 0;
          ctx.drawImage(self.sceneBuf, 0, 0); // финальный чёткий кадр без субпиксельного смазывания
          self.renderNow({ mini: true, big: true });
        }
      }
      this.rafId = requestAnimationFrame(step);
    },

    drawScaled: function (ctx, buf, scale) {
      var w = FP_W * scale, h = FP_H * scale;
      ctx.drawImage(buf, (FP_W - w) / 2, (FP_H - h) / 2, w, h);
    },

    /* ── Передвижение и повороты ── */
    doAction: function (action) {
      if (this.modalOpen || this.finished) return;
      if (this.animating) return;

      if (action === 'turn-left' || action === 'turn-right') {
        var delta = action === 'turn-left' ? 3 : 1;
        this.player.dir = (this.player.dir + delta) % 4;
        this.animateTransition(action);
        this.updateNavUI();
        this.refreshMobCardIfOpen();
        return;
      }

      var d = DIRS[this.player.dir];
      var rx = -d.dy, ry = d.dx;
      var mx = 0, my = 0;
      if (action === 'forward') { mx = d.dx; my = d.dy; }
      else if (action === 'backward') { mx = -d.dx; my = -d.dy; }
      else if (action === 'strafe-left') { mx = -rx; my = -ry; }
      else if (action === 'strafe-right') { mx = rx; my = ry; }
      else return;

      var nx = this.player.x + mx, ny = this.player.y + my;
      if (this.isWall(nx, ny)) {
        this.bumpWall();
        return;
      }

      if (this.combat) {
        this.stopCombat(false);
        this.log('combat', 'Вы вышли из боя, сменив позицию.');
      }

      this.player.x = nx;
      this.player.y = ny;
      this.stats.steps++;

      // Лёгкая регенерация вне боя при движении
      if (!this.combat) {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 30);
        this.player.mp = Math.min(this.player.maxMp, this.player.mp + 65);
      }

      this.animateTransition(action);
      this.updateHeaderUI();
      this.onEnterCell(nx, ny);
      this.refreshMobCardIfOpen();
    },

    bumpWall: function () {
      var now = Date.now();
      var frame = this.fpCanvas.parentElement;
      frame.classList.remove('wall-bump');
      void frame.offsetWidth; // перезапуск CSS-анимации удара о стену
      frame.classList.add('wall-bump');
      if (now - this.lastWallBumpLog > 2200) {
        this.lastWallBumpLog = now;
        this.log('loc', 'Впереди сплошная ледяная стена — путь закрыт.');
      }
    },

    onEnterCell: function (x, y) {
      var ent = this.entityAt(x, y);
      if (ent && ent.type === 'chest') {
        this.openChest(ent);
        ent = null;
      }
      if (ent && (ent.type === 'bot' || ent.type === 'boss')) {
        this.selectedId = ent.id;
        this.log('loc', 'На одной клетке с вами: ' + this.formatMobName(ent) + '. Нажмите <b>Пробел</b> или кликните по нему для атаки!');
        this.spawnFloater(ent.name + ' — клик / Пробел', 'info', 250, 92);
      }

      // Автовыбор монстра прямо перед игроком, если на текущей клетке пусто
      if (!ent) {
        var front = this.findTargetAhead();
        this.selectedId = front ? front.id : null;
      }

      if (this.baseTile(x, y) === TILE.EXIT) {
        if (this.stats.bossKilled) {
          this.completeDungeon();
        } else {
          this.log('sys', '<span class="hl-warn">Печать выхода активна!</span> Пока жив <span class="hl-boss">Ледяной Дракон</span>, портал не пропустит вас наружу.');
          this.spawnFloater('Выход запечатан Драконом!', 'hurt', 250, 110);
        }
      }
      this.requestRender({ big: true });
    },

    findTargetAhead: function () {
      var p = this.player, d = DIRS[p.dir];
      var here = this.entityAt(p.x, p.y);
      if (here && (here.type === 'bot' || here.type === 'boss')) return here;
      // Ближайший враг по прямой линии взгляда в пределах видимости (но бить можно с дистанции <= 1)
      for (var i = 1; i <= 1; i++) {
        var e = this.entityAt(p.x + d.dx * i, p.y + d.dy * i);
        if (e && (e.type === 'bot' || e.type === 'boss')) return e;
      }
      return null;
    },

    /* ── Сундуки и выход ── */
    openChest: function (ent) {
      var gold = ent.reward;
      var potionDrop = Math.random() < 0.55;
      this.player.gold += gold;
      if (potionDrop) this.player.potions += 1;
      this.stats.chests++;
      this.removeEntity(ent);
      this.updateHeaderUI();
      this.spawnFloater('+' + gold + ' зол.' + (potionDrop ? ' · +1 эликсир' : ''), 'loot', 250, 170);
      this.log('loc', 'Вы открыли <span class="hl-name">Ледяной сундук</span>: <span class="hl-gold">+' + gold + ' золота</span>' +
        (potionDrop ? ' и <span class="hl-heal">эликсир лечения (+1)</span>' : '') + '.');
      this.requestRender({ fp: true, mini: true, big: true });
    },

    completeDungeon: function () {
      if (this.finished) return;
      this.finished = true;
      this.stopCombat(true);
      var bonus = 250 + Math.max(0, Math.floor(this.timeLeft / 30));
      this.player.gold += bonus;
      this.updateHeaderUI();
      this.log('sys', '<span class="hl-sys">Подземелье пройдено!</span> Вы покинули ' + escapeHtml(this.config.name) +
        '. Награда за скорость: <span class="hl-gold">+' + bonus + ' золота</span>.');
      var mins = Math.floor((Date.now() - this.stats.startedAt) / 60000);
      var secs = Math.floor(((Date.now() - this.stats.startedAt) % 60000) / 1000);
      this.showModal(
        'Выход из «' + escapeHtml(this.config.name) + '»',
        '<p><b>Поздравляем!</b> Печать Ледяного Дракона разрушена, и вы выбрались из грота.</p>' +
        '<table>' +
        '<tr><td>Время внутри</td><td>' + mins + ' мин. ' + secs + ' сек.</td></tr>' +
        '<tr><td>Шагов сделано</td><td>' + this.stats.steps + '</td></tr>' +
        '<tr><td>Монстров повержено</td><td>' + this.stats.kills + '</td></tr>' +
        '<tr><td>Сундуков открыто</td><td>' + this.stats.chests + '</td></tr>' +
        '<tr><td>Бонус за прохождение</td><td><b style="color:#8a6300">+' + bonus + ' золота</b></td></tr>' +
        '</table>',
        [
          { label: 'Пройти ещё раз', primary: true, fn: this.resetDungeon.bind(this) },
          { label: 'Осмотреть карту', primary: false, fn: this.closeModal.bind(this) }
        ]
      );
    },

    /* ── Карточка моба и боевая имитация ── */
    formatMobName: function (ent) {
      var cls = ent.type === 'boss' ? 'hl-boss' : 'hl-name';
      return '<span class="' + cls + '">' + escapeHtml(ent.name) + ' [' + ent.level + ']</span>';
    },

    distanceTo: function (ent) {
      return Math.abs(ent.x - this.player.x) + Math.abs(ent.y - this.player.y);
    },

    openMobCard: function (ent, clientX, clientY) {
      if (!ent || (ent.type !== 'bot' && ent.type !== 'boss')) return;
      this.selectedId = ent.id;
      var card = $('mob-card');
      card.classList.toggle('is-boss', ent.type === 'boss');
      $('mc-title').textContent = ent.name + ' [' + ent.level + ']';
      this.drawPortrait(ent);

      var rootRect = this.root.getBoundingClientRect();
      var cx = clientX != null ? (clientX - rootRect.left + 12) : (rootRect.width / 2 - 127);
      var cy = clientY != null ? (clientY - rootRect.top + 12) : 120;
      card.hidden = false;
      var cw = card.offsetWidth || 254, ch = card.offsetHeight || 175;
      cx = clamp(cx, 8, Math.max(8, rootRect.width - cw - 8));
      cy = clamp(cy, 30, Math.max(30, rootRect.height - ch - 8));
      card.style.left = cx + 'px';
      card.style.top = cy + 'px';

      this.updateMobCard(ent);
      this.requestRender({ fp: true, big: true });
    },

    drawPortrait: function (ent) {
      var pc = $('mc-portrait'), g = pc.getContext('2d');
      g.clearRect(0, 0, 56, 56);
      var bg = g.createRadialGradient(28, 22, 3, 28, 28, 36);
      if (ent.type === 'boss') { bg.addColorStop(0, '#5b2c86'); bg.addColorStop(1, '#160d26'); }
      else { bg.addColorStop(0, '#2f7ea6'); bg.addColorStop(1, '#0c2233'); }
      g.fillStyle = bg;
      g.fillRect(0, 0, 56, 56);
      var spr = Assets.spritesHD[ent.sprite];
      var s = Math.min(52 / spr.width, 54 / spr.height);
      var w = spr.width * s, h = spr.height * s;
      g.drawImage(spr, (56 - w) / 2, 56 - h - 1, w, h);
    },

    updateMobCard: function (ent) {
      var pct = clamp(ent.hp / ent.maxHp, 0, 1) * 100;
      $('mc-hp-fill').style.width = pct + '%';
      $('mc-hp-text').textContent = Math.max(0, ent.hp) + ' / ' + ent.maxHp;
      $('mc-dmg').textContent = ent.minDmg + '–' + ent.maxDmg;
      $('mc-reward').textContent = ent.reward + ' зол.';
      var dist = this.distanceTo(ent);
      $('mc-dist').textContent = dist === 0 ? 'Дистанция: та же клетка' :
        (dist === 1 ? 'Дистанция: соседняя клетка' : 'Дистанция: ' + dist + ' кл. (далеко)');
      var canHit = dist <= 1 && !this.finished;
      var inThisCombat = this.combat && this.combat.targetId === ent.id;
      var btn = $('mc-attack');
      btn.disabled = !canHit || !!this.combat;
      btn.textContent = inThisCombat ? 'Идёт бой…' : 'Напасть';
      var note = $('mc-note');
      if (!canHit) {
        note.textContent = 'Подойдите на соседнюю клетку (или на клетку моба), чтобы атаковать.';
        note.classList.add('visible');
      } else {
        note.classList.remove('visible');
      }
    },

    refreshMobCardIfOpen: function () {
      var card = $('mob-card');
      if (card.hidden) return;
      var ent = this.getSelectedEntity();
      if (!ent) { this.closeMobCard(); return; }
      this.updateMobCard(ent);
    },

    closeMobCard: function () {
      $('mob-card').hidden = true;
    },

    attackEntity: function (ent) {
      if (!ent || this.finished || this.modalOpen) return;
      if (this.distanceTo(ent) > 1) {
        this.log('combat', this.formatMobName(ent) + ' слишком далеко для удара — подойдите вплотную.');
        this.updateMobCard(ent);
        return;
      }
      if (this.combat) return;

      // Поворачиваем персонажа лицом к цели, если она на соседней клетке
      var dx = ent.x - this.player.x, dy = ent.y - this.player.y;
      if (dx === 1) this.player.dir = 1;
      else if (dx === -1) this.player.dir = 3;
      else if (dy === 1) this.player.dir = 2;
      else if (dy === -1) this.player.dir = 0;

      this.selectedId = ent.id;
      this.combat = { targetId: ent.id, timer: null, round: 0 };
      $('ui-combat-state').textContent = 'Бой: ' + ent.name + ' [' + ent.level + ']';
      $('ui-combat-state').classList.add('in-combat');
      this.log('combat', 'Вы напали на ' + this.formatMobName(ent) + '!');
      this.updateMobCard(ent);
      this.renderAllNow();
      this.combatRound();

      var self = this;
      this.combat.timer = setInterval(function () { self.combatRound(); }, 720);
    },

    combatRound: function () {
      if (!this.combat) return;
      var ent = null;
      for (var i = 0; i < this.entities.length; i++) {
        if (this.entities[i].id === this.combat.targetId) { ent = this.entities[i]; break; }
      }
      if (!ent) { this.stopCombat(true); return; }
      if (this.distanceTo(ent) > 1) {
        this.log('combat', 'Противник вне досягаемости — бой прерван.');
        this.stopCombat(false);
        return;
      }

      this.combat.round++;
      var p = this.player;
      var crit = Math.random() < 0.14;
      var mpCost = 30;
      var dmg = randInt(p.minDmg, p.maxDmg);
      if (p.mp < mpCost) dmg = Math.round(dmg * 0.7);
      else p.mp -= mpCost;
      if (crit) dmg = Math.round(dmg * 1.6);

      ent.hp -= dmg;
      this.fx.hitAt[ent.id] = performance.now();
      this.scheduleFxClear(170);
      var hb = this.findHitboxFor(ent);
      this.spawnFloater((crit ? 'Крит! −' : '−') + dmg, crit ? 'loot' : '', hb ? hb.cx : 250, hb ? hb.cy : 150);
      this.log('combat', 'Ваш удар' + (crit ? ' (<span class="hl-gold">критический</span>)' : '') +
        ' по ' + this.formatMobName(ent) + ': <span class="hl-hit">−' + dmg + '</span> HP.');

      if (ent.hp <= 0) {
        this.onMobDefeated(ent);
        return;
      }

      // Ответный удар монстра
      var taken = randInt(ent.minDmg, ent.maxDmg);
      p.hp -= taken;
      p.mp = Math.min(p.maxMp, p.mp + 45);
      this.fx.hurtAt = performance.now();
      this.scheduleFxClear(270);
      this.spawnFloater('−' + taken, 'hurt', 250 + randInt(-40, 40), 246);
      this.log('combat', this.formatMobName(ent) + ' наносит вам ответный удар: <span class="hl-hit">−' + taken + '</span> HP.');

      this.updateHeaderUI();
      this.updateMobCard(ent);
      this.renderNow({ fp: true, mini: true, big: true });

      if (p.hp <= 0) {
        p.hp = 0;
        this.updateHeaderUI();
        this.stopCombat(true);
        this.onPlayerDefeated(ent);
      }
    },

    scheduleFxClear: function (ms) {
      var self = this;
      if (this.fxClearTimer) clearTimeout(this.fxClearTimer);
      this.fxClearTimer = setTimeout(function () {
        self.fxClearTimer = null;
        self.requestRender({ fp: true });
      }, ms);
    },

    findHitboxFor: function (ent) {
      for (var i = 0; i < FirstPerson.hitboxes.length; i++) {
        if (FirstPerson.hitboxes[i].ent === ent || FirstPerson.hitboxes[i].ent.id === ent.id) return FirstPerson.hitboxes[i];
      }
      return null;
    },

    onMobDefeated: function (ent) {
      this.stopCombat(true);
      this.player.gold += ent.reward;
      this.stats.kills++;
      var dropPotion = Math.random() < (ent.type === 'boss' ? 1 : 0.22);
      if (dropPotion) this.player.potions++;
      this.player.mp = Math.min(this.player.maxMp, this.player.mp + 220);
      this.removeEntity(ent);
      this.closeMobCard();
      this.spawnFloater('Победа! +' + ent.reward + ' зол.', 'loot', 250, 140);

      if (ent.type === 'boss') {
        this.stats.bossKilled = true;
        this.log('sys', '<span class="hl-sys">Ледяной Дракон повержен!</span> Печать с выхода спала. Получено <span class="hl-gold">' +
          ent.reward + ' золота</span> и эликсир. Зелёная отметка выхода теперь открыта!');
        if (this.baseTile(this.player.x, this.player.y) === TILE.EXIT) {
          this.updateHeaderUI();
          this.renderAllNow();
          this.completeDungeon();
          return;
        }
      } else {
        this.log('combat', '<span class="hl-heal">Победа!</span> ' + this.formatMobName(ent) +
          ' повержен. Добыча: <span class="hl-gold">+' + ent.reward + ' зол.</span>' +
          (dropPotion ? ', <span class="hl-heal">эликсир (+1)</span>.' : '.'));
      }

      this.selectedId = (this.findTargetAhead() || {}).id || null;
      this.updateHeaderUI();
      this.renderAllNow();
    },

    stopCombat: function (silent) {
      if (this.combat && this.combat.timer) clearInterval(this.combat.timer);
      this.combat = null;
      var st = $('ui-combat-state');
      if (st) {
        st.textContent = 'Свободное перемещение';
        st.classList.remove('in-combat');
      }
      if (!silent) this.refreshMobCardIfOpen();
    },

    onPlayerDefeated: function (ent) {
      this.log('sys', '<span class="hl-warn">Вы потеряли сознание</span> от ледяного холода в бою с ' + this.formatMobName(ent) + '...');
      var self = this;
      this.showModal(
        'Вы повержены',
        '<p>' + escapeHtml(ent.name) + ' [' + ent.level + '] оказался сильнее. Холод грота сковал ваши движения.</p>' +
        '<p>Вы можете очнуться у входа в подземелье с полным запасом HP/энергии (все убитые монстры и добыча сохранятся) или начать прохождение заново.</p>',
        [
          {
            label: 'Очнуться у входа', primary: true, fn: function () {
              self.closeModal();
              self.player.hp = self.player.maxHp;
              self.player.mp = self.player.maxMp;
              self.player.x = self.config.start.x;
              self.player.y = self.config.start.y;
              self.player.dir = self.config.start.dir || 0;
              self.updateHeaderUI();
              self.renderAllNow();
              self.log('sys', '<span class="hl-heal">Вы очнулись у входа</span> в грот. Запасы здоровья и энергии восстановлены.');
            }
          },
          { label: 'Начать заново', primary: false, fn: self.resetDungeon.bind(self) }
        ]
      );
    },

    /* ── Эликсир, сброс, таймеры ── */
    usePotion: function () {
      var p = this.player;
      if (this.modalOpen) return;
      if (p.potions <= 0) {
        this.log('sys', '<span class="hl-warn">Эликсиры закончились.</span> Ищите их в сундуках и у поверженных врагов.');
        return;
      }
      if (p.hp >= p.maxHp) {
        this.log('sys', 'Здоровье уже полное (' + p.hp + '/' + p.maxHp + ').');
        return;
      }
      p.potions--;
      var heal = Math.min(1500, p.maxHp - p.hp);
      p.hp += heal;
      this.updateHeaderUI();
      this.spawnFloater('+' + heal + ' HP', 'heal', 250, 250);
      this.log('sys', 'Вы выпили эликсир лечения: <span class="hl-heal">+' + heal + ' HP</span>.');
    },

    resetDungeon: function () {
      this.closeModal();
      this.loadDungeon(this.config, false);
      $('log-body').innerHTML = '';
      this.log('sys', '<span class="hl-sys">Подземелье перезапущено.</span> Монстры и сундуки восстановлены, таймер сброшен.');
    },

    startTimers: function () {
      var self = this;
      if (this.timerId) clearInterval(this.timerId);
      this.timerId = setInterval(function () {
        if (self.modalOpen || self.finished || document.hidden) return;
        if (self.timeLeft > 0) {
          self.timeLeft--;
          self.updateTimerUI();
          if (self.timeLeft === 0) self.onTimeExpired();
        }
      }, 1000);

      if (this.config.botsWander && !this.wanderId) {
        this.wanderId = setInterval(function () { self.wanderBots(); }, 4000);
      }
    },

    updateTimerUI: function () {
      var el = $('dungeon-timer');
      el.textContent = formatTimer(this.timeLeft);
      el.classList.toggle('expired', this.timeLeft <= 0);
    },

    onTimeExpired: function () {
      this.stopCombat(true);
      this.log('sys', '<span class="hl-warn">Время вышло!</span> Врата Ледяного грота закрылись до следующего цикла.');
      this.showModal(
        'Время вышло',
        '<p>Два часа в Ледяном гроте истекли — магическая вьюга погребла проходы.</p><p>Начать новый заход с полным таймером?</p>',
        [{ label: 'Новый заход', primary: true, fn: this.resetDungeon.bind(this) }]
      );
    },

    wanderBots: function () {
      if (this.modalOpen || this.combat || this.finished || document.hidden) return;
      var moved = false;
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var i = 0; i < this.entities.length; i++) {
        var e = this.entities[i];
        if (e.type !== 'bot' || Math.random() > 0.12) continue;
        if (this.distanceTo(e) <= 2) continue; // не наступаем внезапно на игрока
        var d = dirs[randInt(0, 3)];
        var nx = e.x + d[0], ny = e.y + d[1];
        if (this.baseTile(nx, ny) === TILE.FLOOR && !this.entityAt(nx, ny) &&
            !(nx === this.player.x && ny === this.player.y)) {
          delete this.entityGrid[e.x + ',' + e.y];
          e.x = nx; e.y = ny;
          this.entityGrid[nx + ',' + ny] = e;
          moved = true;
        }
      }
      if (moved) this.requestRender({ fp: true, mini: true, big: true });
    },

    /* ── UI: верхняя панель, лог, всплывающий урон, модальные окна ── */
    updateHeaderUI: function () {
      var p = this.player;
      $('ui-char-name').textContent = p.name;
      $('ui-char-level').textContent = p.level;
      $('ui-loc-name').textContent = this.config.name;
      $('ui-map-title').textContent = this.config.name;
      $('ui-hp-text').textContent = p.hp + '/' + p.maxHp;
      $('ui-mp-text').textContent = p.mp + '/' + p.maxMp;
      var hpPct = clamp(p.hp / p.maxHp, 0, 1) * 100 + '%';
      var mpPct = clamp(p.mp / p.maxMp, 0, 1) * 100 + '%';
      $('ui-hp-fill').style.width = hpPct;
      $('ui-hp-fill-inline').style.width = hpPct;
      $('ui-mp-fill').style.width = mpPct;
      $('ui-mp-fill-inline').style.width = mpPct;
      $('ui-gold').textContent = p.gold;
      $('ui-potions').textContent = p.potions;
    },

    updateNavUI: function () {
      var p = this.player, d = DIRS[p.dir];
      $('ui-coords').textContent = 'X: ' + p.x + ' · Y: ' + p.y;
      $('ui-dir').textContent = d.name + ' ' + d.arrow;
      var front = this.findTargetAhead();
      $('btn-target-front').classList.toggle('has-target', !!front);
      var cap = $('ui-target-caption');
      if (this.combat) {
        var ent = this.getSelectedEntity();
        cap.textContent = ent ? ('Идёт бой с: ' + ent.name + ' [' + ent.level + ']') : 'Идёт бой…';
      } else if (front) {
        cap.textContent = 'Цель в зоне удара: ' + front.name + ' [' + front.level + '] — Пробел / клик';
      } else {
        cap.textContent = 'Клик по монстру в коридоре — осмотр / атака';
      }
    },

    log: function (cat, html) {
      var body = $('log-body');
      if (!body) return;
      var stick = body.scrollHeight - body.scrollTop - body.clientHeight < 24;
      var line = document.createElement('div');
      line.className = 'log-line';
      line.setAttribute('data-cat', cat);
      if (this.logFilter !== 'all' && this.logFilter !== cat) line.style.display = 'none';
      line.innerHTML = '<span class="log-time">' + nowTime() + '</span><span class="log-msg">' + html + '</span>';
      body.appendChild(line);
      while (body.children.length > 160) body.removeChild(body.firstChild);
      if (stick) body.scrollTop = body.scrollHeight;
    },

    spawnFloater: function (text, cls, x, y) {
      var wrap = $('fp-floaters');
      var el = document.createElement('div');
      el.className = 'floater' + (cls ? ' ' + cls : '');
      el.textContent = text;
      el.style.left = clamp(x, 50, 450) + 'px';
      el.style.top = clamp(y, 40, 275) + 'px';
      wrap.appendChild(el);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 980);
    },

    showModal: function (title, html, actions) {
      this.modalOpen = true;
      $('modal-title').textContent = title;
      $('modal-content').innerHTML = html;
      var box = $('modal-actions');
      box.innerHTML = '';
      for (var i = 0; i < actions.length; i++) {
        (function (act) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'carnage-btn' + (act.primary ? ' primary' : '');
          b.textContent = act.label;
          b.addEventListener('click', act.fn);
          box.appendChild(b);
        })(actions[i]);
      }
      $('modal-backdrop').hidden = false;
    },

    closeModal: function () {
      this.modalOpen = false;
      $('modal-backdrop').hidden = true;
    },

    showHelp: function () {
      var wasOpen = this.modalOpen;
      if (!wasOpen) this.showModal(
        'Справка — «' + escapeHtml(this.config.name) + '»',
        '<table>' +
        '<tr><td>W / ↑</td><td>Шаг вперёд</td></tr>' +
        '<tr><td>S / ↓</td><td>Шаг назад</td></tr>' +
        '<tr><td>A / ←, D / →</td><td>Шаг боком влево / вправо</td></tr>' +
        '<tr><td>Q / E</td><td>Поворот налево / направо на 90°</td></tr>' +
        '<tr><td>Пробел</td><td>Осмотр / нападение на цель перед собой</td></tr>' +
        '</table>' +
        '<p>Работает и русская раскладка (<b>Ц/Ф/Ы/В</b>, <b>Й/У</b>).</p>' +
        '<p><b>Бой:</b> кликните по монстру в окне обзора или по красной точке на карте, стоя на той же или соседней клетке, и нажмите <b>«Напасть»</b>. Сундуки открываются автоматически при входе на клетку.</p>' +
        '<p><b>Цель:</b> победите <b style="color:#7a1fa2">Ледяного Дракона</b> у северо-восточной пещеры и встаньте на зелёный портал выхода до конца таймера.</p>' +
        '<p><b>SD / HD:</b> SD — плоские слои без текстур; HD — процедурный лёд, освещение, туман и тени. В простое рендер полностью остановлен (0% CPU).</p>',
        [{ label: 'Продолжить', primary: true, fn: this.closeModal.bind(this) }]
      );
    },

    updateQualityButtons: function () {
      $('btn-sd').classList.toggle('active', this.quality === 'sd');
      $('btn-hd').classList.toggle('active', this.quality === 'hd');
    },

    setQuality: function (q) {
      if (q !== 'sd' && q !== 'hd') return;
      this.quality = q;
      safeStorageSet('carnage_dungeon_quality', q);
      this.updateQualityButtons();
      this.requestRender({ fp: true });
      this.log('sys', 'Режим отрисовки: <b>' + (q === 'hd' ? 'HD (текстуры льда, свет и тени)' : 'SD (плоские слои, минимальная нагрузка)') + '</b>.');
    },

    toggleBigMap: function (collapse) {
      this.mapCollapsed = collapse;
      $('bigmap-column').hidden = collapse;
      $('btn-expand-map').hidden = !collapse;
      if (!collapse) this.requestRender({ big: true });
    },

    /* ── События мыши и клавиатуры ── */
    canvasPoint: function (canvas, ev) {
      var r = canvas.getBoundingClientRect();
      return {
        x: (ev.clientX - r.left) * (canvas.width / r.width),
        y: (ev.clientY - r.top) * (canvas.height / r.height)
      };
    },

    hitTestFP: function (pt) {
      for (var i = 0; i < FirstPerson.hitboxes.length; i++) {
        var h = FirstPerson.hitboxes[i];
        if (pt.x >= h.x && pt.x <= h.x + h.w && pt.y >= h.y && pt.y <= h.y + h.h) return h;
      }
      return null;
    },

    bindEvents: function () {
      var self = this;

      // Кнопки навигации
      var navBtns = this.root.querySelectorAll('.nav-btn');
      Array.prototype.forEach.call(navBtns, function (btn) {
        btn.addEventListener('click', function () {
          self.doAction(btn.getAttribute('data-action'));
        });
      });

      // SD / HD
      $('btn-sd').addEventListener('click', function () { self.setQuality('sd'); });
      $('btn-hd').addEventListener('click', function () { self.setQuality('hd'); });

      // Сворачивание большой карты
      $('btn-collapse-map').addEventListener('click', function () { self.toggleBigMap(true); });
      $('btn-expand-map').addEventListener('click', function () { self.toggleBigMap(false); });

      // Верхние кнопки
      $('btn-heal').addEventListener('click', function () { self.usePotion(); });
      $('btn-help').addEventListener('click', function () { self.showHelp(); });
      $('btn-reset').addEventListener('click', function () { self.resetDungeon(); });
      $('btn-target-front').addEventListener('click', function () { self.targetFront(); });

      // Карточка моба
      $('mc-close').addEventListener('click', function () { self.closeMobCard(); });
      $('mc-cancel').addEventListener('click', function () {
        if (self.combat) self.stopCombat(false);
        self.closeMobCard();
      });
      $('mc-attack').addEventListener('click', function () {
        var ent = self.getSelectedEntity();
        if (ent) self.attackEntity(ent);
      });

      // Клик и наведение в окне от первого лица
      this.fpCanvas.addEventListener('mousemove', function (ev) {
        if (self.animating) return;
        var pt = self.canvasPoint(self.fpCanvas, ev);
        var hit = self.hitTestFP(pt);
        var hint = $('fp-hover-hint');
        self.fpCanvas.classList.toggle('can-click', !!hit);
        if (hit) {
          var ent = hit.ent;
          var label = ent.type === 'exit' ? 'Портал выхода' :
            (ent.type === 'chest' ? 'Сундук — клик: открыть' : ent.name + ' [' + ent.level + '] — клик: атака');
          hint.textContent = label;
          hint.style.display = 'block';
          var wr = $('viewport-inner').getBoundingClientRect();
          var lx = ev.clientX - wr.left + 10, ly = ev.clientY - wr.top + 12;
          hint.style.left = Math.min(lx, wr.width - hint.offsetWidth - 6) + 'px';
          hint.style.top = Math.min(ly, wr.height - 24) + 'px';
        } else {
          hint.style.display = 'none';
        }
      });
      this.fpCanvas.addEventListener('mouseleave', function () {
        $('fp-hover-hint').style.display = 'none';
        self.fpCanvas.classList.remove('can-click');
      });
      this.fpCanvas.addEventListener('click', function (ev) {
        if (self.animating) return;
        var pt = self.canvasPoint(self.fpCanvas, ev);
        var hit = self.hitTestFP(pt);
        if (!hit) { self.closeMobCard(); return; }
        var ent = hit.ent;
        if (ent.type === 'chest') { self.openChest(ent); return; }
        if (ent.type === 'exit') {
          if (self.stats.bossKilled) self.completeDungeon();
          else self.log('sys', '<span class="hl-warn">Портал запечатан.</span> Сначала победите Ледяного Дракона.');
          return;
        }
        self.openMobCard(ent, ev.clientX, ev.clientY);
      });

      // Клик и наведение по большой карте (420×300, тайл 21×20)
      this.bigCanvas.addEventListener('mousemove', function (ev) {
        var pt = self.canvasPoint(self.bigCanvas, ev);
        var tx = clamp(Math.floor(pt.x / 21), 0, self.width - 1);
        var ty = clamp(Math.floor(pt.y / 20), 0, self.height - 1);
        if (!self.hoverTile || self.hoverTile.x !== tx || self.hoverTile.y !== ty) {
          self.hoverTile = { x: tx, y: ty };
          var ent = self.entityAt(tx, ty);
          self.bigCanvas.style.cursor = ent ? 'pointer' : 'crosshair';
          self.bigCanvas.title = self.isWall(tx, ty) ? ('[' + tx + ':' + ty + '] Ледяная стена') :
            ('[' + tx + ':' + ty + '] ' + (ent ? ent.name + (ent.level ? ' [' + ent.level + ']' : '') :
              (self.baseTile(tx, ty) === TILE.EXIT ? 'Выход из подземелья' : 'Проход')));
          self.requestRender({ big: true });
        }
      });
      this.bigCanvas.addEventListener('mouseleave', function () {
        self.hoverTile = null;
        self.requestRender({ big: true });
      });
      this.bigCanvas.addEventListener('click', function (ev) {
        var pt = self.canvasPoint(self.bigCanvas, ev);
        var tx = clamp(Math.floor(pt.x / 21), 0, self.width - 1);
        var ty = clamp(Math.floor(pt.y / 20), 0, self.height - 1);
        var ent = self.entityAt(tx, ty);
        if (!ent) { self.closeMobCard(); return; }
        if (ent.type === 'chest') {
          if (self.distanceTo(ent) === 0) self.openChest(ent);
          else self.log('loc', 'Сундук на клетке [' + tx + ':' + ty + '] — подойдите к нему, чтобы открыть.');
          return;
        }
        self.openMobCard(ent, ev.clientX, ev.clientY);
      });

      // Фильтры мини-лога
      var tabs = this.root.querySelectorAll('.log-tab');
      Array.prototype.forEach.call(tabs, function (tab) {
        tab.addEventListener('click', function () {
          Array.prototype.forEach.call(tabs, function (t) { t.classList.remove('active'); });
          tab.classList.add('active');
          self.logFilter = tab.getAttribute('data-filter');
          var lines = $('log-body').children;
          for (var i = 0; i < lines.length; i++) {
            var cat = lines[i].getAttribute('data-cat');
            lines[i].style.display = (self.logFilter === 'all' || self.logFilter === cat) ? '' : 'none';
          }
          $('log-body').scrollTop = $('log-body').scrollHeight;
        });
      });

      // Клавиатура (EN + RU раскладки через e.code и fallback по e.key)
      document.addEventListener('keydown', function (ev) {
        var tag = (ev.target && ev.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || ev.ctrlKey || ev.altKey || ev.metaKey) return;

        if (ev.key === 'Escape') {
          if (self.modalOpen && !self.finished) self.closeModal();
          else if (self.combat) self.stopCombat(false);
          self.closeMobCard();
          return;
        }
        if (self.modalOpen) return;

        var action = null;
        switch (ev.code) {
          case 'KeyW': case 'ArrowUp':    action = 'forward'; break;
          case 'KeyS': case 'ArrowDown':  action = 'backward'; break;
          case 'KeyA': case 'ArrowLeft':  action = 'strafe-left'; break;
          case 'KeyD': case 'ArrowRight': action = 'strafe-right'; break;
          case 'KeyQ':                    action = 'turn-left'; break;
          case 'KeyE':                    action = 'turn-right'; break;
          case 'Space': case 'Enter':
            ev.preventDefault();
            if (!ev.repeat) self.targetFront();
            return;
        }
        // Fallback для нестандартных клавиатур по символу (RU/EN)
        if (!action) {
          var k = (ev.key || '').toLowerCase();
          var map = {
            'w': 'forward', 'ц': 'forward', 'arrowup': 'forward',
            's': 'backward', 'ы': 'backward', 'arrowdown': 'backward',
            'a': 'strafe-left', 'ф': 'strafe-left', 'arrowleft': 'strafe-left',
            'd': 'strafe-right', 'в': 'strafe-right', 'arrowright': 'strafe-right',
            'q': 'turn-left', 'й': 'turn-left',
            'e': 'turn-right', 'у': 'turn-right'
          };
          action = map[k] || null;
        }
        if (action) {
          ev.preventDefault();
          if (!ev.repeat) self.flashNavButton(action);
          self.doAction(action);
        }
      });
    },

    flashNavButton: function (action) {
      var btn = this.root.querySelector('.nav-btn[data-action="' + action + '"]');
      if (!btn) return;
      btn.classList.add('pressed');
      setTimeout(function () { btn.classList.remove('pressed'); }, 130);
    },

    targetFront: function () {
      if (this.modalOpen || this.finished) return;
      if (this.combat) return; // автообмен ударами уже идёт
      var ent = this.findTargetAhead();
      if (!ent) {
        this.spawnFloater('Нет цели в зоне удара', 'info', 250, 140);
        return;
      }
      this.selectedId = ent.id;
      this.attackEntity(ent);
    }
  };

  /* --------------------------------------------------------------------------
   * 7. МГНОВЕННЫЙ ЗАПУСК (DOM уже готов, т.к. скрипт подключён в конце body)
   * ------------------------------------------------------------------------ */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { Game.init(); });
  } else {
    Game.init();
  }

  // Публичный мини-API для PHP-движка (лог серверных событий, смена карты и т.п.)
  window.CarnageDungeon = {
    reload: function (jsonConfig) { Game.loadDungeon(jsonConfig, true); },
    log: function (category, html) { Game.log(category || 'sys', html); },
    setQuality: function (q) { Game.setQuality(q); },
    getState: function () {
      return {
        x: Game.player.x, y: Game.player.y, dir: Game.player.dir,
        hp: Game.player.hp, mp: Game.player.mp, gold: Game.player.gold,
        kills: Game.stats.kills, bossKilled: Game.stats.bossKilled,
        timeLeft: Game.timeLeft
      };
    }
  };
})();
