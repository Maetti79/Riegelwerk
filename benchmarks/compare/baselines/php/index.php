<?php
// Baseline: PHP 8.3 with OPcache behind nginx + PHP-FPM, PDO SQLite. No framework.
// This is the runtime that WooCommerce, Shopware and Magento build on.
$db = new PDO('sqlite:' . getenv('BASELINE_DB'), null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_PERSISTENT => true]);
$db->exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'];
$sid = $_COOKIE['sid'] ?? '';
$esc = fn($s) => htmlspecialchars($s, ENT_QUOTES);
$en = fn($v) => is_array($v) ? ($v['en'] ?? '') : (string)$v;
$euro = fn($c) => str_replace('.', ',', sprintf('%.2f', $c / 100)) . ' €';
function json_out($status, $value) { http_response_code($status); header('Content-Type: application/json'); echo json_encode($value, JSON_UNESCAPED_UNICODE); exit; }

if ($method === 'GET' && $path === '/') {
  if (!preg_match('/^[a-f0-9]{32}$/', $sid)) setcookie('sid', bin2hex(random_bytes(16)), ['path' => '/', 'httponly' => true, 'samesite' => 'Lax']);
  $cards = '';
  $rows = array_map(fn($r) => json_decode($r['data'], true), $db->query('SELECT data FROM products WHERE active=1 ORDER BY position LIMIT 6')->fetchAll(PDO::FETCH_ASSOC));
  foreach ($rows as $p)
    $cards .= '<article class="card"><a href="/en/product/' . $esc($p['id']) . '"><h2>' . $esc($en($p['name'])) . '</h2></a><p>' . $esc($en($p['description'])) . '</p><p class="price">' . $euro($p['price']) . '</p><form method="post" action="/api/cart"><input type="hidden" name="id" value="' . $esc($p['id']) . '"><button>Add to cart</button></form></article>';
  header('Content-Type: text/html; charset=utf-8');
  echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shop</title><meta name="description" content="Lighting, ceramics and everyday objects. Selected for their form, their material and the place they hold in daily life."><meta property="og:type" content="website"><meta property="og:title" content="The studio collection"><meta property="og:description" content="Lighting, ceramics and everyday objects. Selected for their form, their material and the place they hold in daily life."><meta property="og:locale" content="en_GB"><link rel="stylesheet" href="/shop.css"></head><body><header><a href="/">Shop</a><nav><a href="/catalog">Catalog</a><a href="/cart">Cart</a></nav></header><main><h1>Featured</h1><section class="grid">' . $cards . '</section></main><footer>Benchmark baseline</footer><script type="application/json" id="initial-state">' . json_encode(['products' => $rows], JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) . '</script></body></html>';
  exit;
}
if ($method === 'POST' && $path === '/api/products') {
  $rows = array_map(fn($r) => json_decode($r['data'], true), $db->query('SELECT data FROM products WHERE active=1 ORDER BY position')->fetchAll(PDO::FETCH_ASSOC));
  json_out(200, ['value' => $rows]);
}
if ($method === 'POST' && $path === '/api/cart') {
  $in = json_decode(file_get_contents('php://input'), true);
  $qty = $in['qty'] ?? null;
  if (!preg_match('/^[a-f0-9]{32}$/', $sid) || !is_string($in['id'] ?? null) || !is_int($qty) || $qty < 1 || $qty > 99
      || !preg_match('/^[0-9a-f-]{36}$/', (string)($in['key'] ?? ''))) json_out(400, ['error' => 'form']);
  $q = $db->prepare('SELECT 1 FROM products WHERE id=? AND active=1'); $q->execute([$in['id']]);
  $known = $q->fetch(); $q->closeCursor();
  if (!$known) json_out(400, ['error' => 'form']);
  $db->exec('BEGIN IMMEDIATE');
  try {
    $r = $db->prepare('INSERT OR IGNORE INTO cart_requests VALUES(?,?,?,?)'); $r->execute([$sid, $in['key'], $in['id'], $qty]);
    if ($r->rowCount()) $db->prepare('INSERT INTO cart VALUES(?,?,?) ON CONFLICT(session,product) DO UPDATE SET qty=min(99,qty+excluded.qty)')->execute([$sid, $in['id'], $qty]);
    $c = $db->prepare('SELECT coalesce(sum(qty),0) FROM cart WHERE session=?'); $c->execute([$sid]);
    $n = (int)$c->fetchColumn();
    $db->exec('COMMIT');
  } catch (Throwable $e) { $db->exec('ROLLBACK'); throw $e; }
  json_out(200, ['value' => ['count' => $n]]);
}
http_response_code(404); echo 'missing';
