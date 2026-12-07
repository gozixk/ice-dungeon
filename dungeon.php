<?php
/**
 * ============================================================================
 * CARNAGE 2007 — «Ледяной грот»: пример подключения к PHP-движку
 * ----------------------------------------------------------------------------
 * Файл демонстрирует, как отдать в HTML5-прототип карту и статы персонажа
 * напрямую из PHP (из JSON-файла, БД или сессии), без единого AJAX-запроса.
 *
 * Размещение: положите dungeon.php рядом с index.html, style.css, dungeon.js
 * и dungeon.json, затем откройте http://ваш-сервер/ice-dungeon/dungeon.php
 * ============================================================================
 */
declare(strict_types=1);
header('Content-Type: text/html; charset=utf-8');

// 1. Загружаем базовый шаблон карты (20×15).
//    В боевом движке здесь может быть SELECT tiles_json FROM dungeons WHERE ...
$dungeonData = json_decode(
    file_get_contents(__DIR__ . '/dungeon.json'),
    true,
    512,
    JSON_THROW_ON_ERROR
);

// 2. Пример подстановки реального персонажа из сессии Carnage (замените своими полями):
/*
session_start();
if (!empty($_SESSION['user'])) {
    $u = $_SESSION['user'];
    $dungeonData['player'] = [
        'name'   => (string)$u['login'],
        'level'  => (int)$u['level'],
        'hp'     => (int)$u['hp'],
        'maxHp'  => (int)$u['hp_max'],
        'mp'     => (int)$u['mana'],
        'maxMp'  => (int)$u['mana_max'],
        'minDmg' => (int)$u['damage_min'],
        'maxDmg' => (int)$u['damage_max'],
    ];
}
*/

// 3. Пример серверной генерации/правки лабиринта перед выдачей:
//    Остаток времени захода берём из БД/сессии (например, 45 минут):
// $dungeonData['timerSeconds'] = max(0, $expireTs - time());

// 4. Вариант А (универсальный): вставляем window.DUNGEON_CONFIG прямо в index.html
//    непосредственно перед <script src="dungeon.js"></script>.
$inject = '<script>window.DUNGEON_CONFIG = ' . json_encode(
    $dungeonData,
    JSON_UNESCAPED_UNICODE | JSON_NUMERIC_CHECK | JSON_HEX_TAG | JSON_HEX_AMP
) . ";</script>\n  ";

$html = file_get_contents(__DIR__ . '/index.html');
$html = str_replace('<script src="dungeon.js"></script>', $inject . '<script src="dungeon.js"></script>', $html);
echo $html;

/*
 * Вариант Б (встраивание внутрь существующего фрейма/шаблона Carnage 2007):
 *   1) В <head> вашего шаблона подключите <link rel="stylesheet" href="style.css">
 *      (или только внутри iframe с этой страницей — так стили гарантированно
 *      не пересекутся с глобальным * { box-sizing } старого движка).
 *   2) Скопируйте блок <div class="carnage-module" id="carnage-dungeon">...</div>
 *      из index.html в ваш PHP-шаблон.
 *   3) Перед </body> выведите:
 *        <script>window.DUNGEON_CONFIG = <?= json_encode($dungeonData, JSON_UNESCAPED_UNICODE) ?>;</script>
 *        <script src="dungeon.js"></script>
 *
 * Рекомендация для старого Carnage-движка: отдавать dungeon.php в существующий
 * <iframe> верхнего фрейма (на место старого SWF). Это даёт 100% изоляцию CSS
 * от legacy-таблиц Carnage 2007.
 */
