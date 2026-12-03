<?php
/* Sincronização: um documento JSON por usuário com controle de versão.
   GET  -> { version, data }
   POST { baseVersion, data } -> grava só se baseVersion for a versão atual; senão 409 com a versão do servidor
   (o app junta as duas versões e tenta de novo). */
require __DIR__ . '/_lib.php';

$u = auth_user();
$pdo = db();

function current_row(PDO $pdo, int $uid): ?array {
    $st = $pdo->prepare('SELECT version, data FROM ff_data WHERE user_id = ?');
    $st->execute([$uid]);
    $r = $st->fetch();
    return $r ?: null;
}
function payload(?array $r): array {
    if (!$r) return ['version' => 0, 'data' => null];
    $d = json_decode($r['data'], true);
    if (empty($d['deleted'])) $d['deleted'] = new stdClass(); // manter como objeto JSON
    return ['version' => (int) $r['version'], 'data' => $d];
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    out(['ok' => true] + payload(current_row($pdo, $u['id'])));
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Método não permitido.', 405);

$in = body();
$base = (int) ($in['baseVersion'] ?? -1);
$data = $in['data'] ?? null;
if (!is_array($data) || !isset($data['decks'], $data['cards']) || !is_array($data['decks']) || !is_array($data['cards'])) fail('Dados inválidos.');
$json = json_encode([
    'decks' => array_values($data['decks']),
    'cards' => array_values($data['cards']),
    'deleted' => (object) (is_array($data['deleted'] ?? null) ? $data['deleted'] : []),
], JSON_UNESCAPED_UNICODE);
if (strlen($json) > MAX_DATA_BYTES) fail('Seus dados passaram do limite de 8 MB.', 413);

$now = now_ms();
if ($base === 0) {
    try {
        $pdo->prepare('INSERT INTO ff_data (user_id, version, data, updated) VALUES (?, 1, ?, ?)')->execute([$u['id'], $json, $now]);
        out(['ok' => true, 'version' => 1]);
    } catch (PDOException $e) {
        // já existe: conflito
        out(['ok' => false, 'conflict' => true] + payload(current_row($pdo, $u['id'])), 409);
    }
}
$st = $pdo->prepare('UPDATE ff_data SET data = ?, version = version + 1, updated = ? WHERE user_id = ? AND version = ?');
$st->execute([$json, $now, $u['id'], $base]);
if ($st->rowCount() === 1) out(['ok' => true, 'version' => $base + 1]);
out(['ok' => false, 'conflict' => true] + payload(current_row($pdo, $u['id'])), 409);
