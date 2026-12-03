<?php
/* Base da API: conexão, tabelas, JSON e autenticação.
   As credenciais do banco ficam em _secrets.php (fora do git). */

declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const TOKEN_DAYS = 365;
const MAX_DATA_BYTES = 8 * 1024 * 1024;

function out(array $data, int $code = 200): never {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $msg, int $code = 400, array $extra = []): never {
    out(['ok' => false, 'error' => $msg] + $extra, $code);
}
function body(): array {
    $raw = file_get_contents('php://input', false, null, 0, MAX_DATA_BYTES + 1024);
    if ($raw === false || $raw === '') return [];
    $j = json_decode($raw, true);
    if (!is_array($j)) fail('JSON inválido.');
    return $j;
}
function now_ms(): int { return (int) floor(microtime(true) * 1000); }

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $secrets = __DIR__ . '/_secrets.php';
    try {
        if (is_file($secrets)) {
            $c = require $secrets;
            $pdo = new PDO(
                "mysql:host={$c['db_host']};port=" . ($c['db_port'] ?? 3306) . ";dbname={$c['db_name']};charset=utf8mb4",
                $c['db_user'], $c['db_pass'],
                [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false]
            );
        } elseif (PHP_SAPI === 'cli-server') {
            // desenvolvimento local: SQLite fora da pasta servida
            $pdo = new PDO('sqlite:' . dirname(__DIR__, 2) . '/ff-dev.sqlite', null, null,
                [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
        } else {
            fail('Servidor não configurado.', 500);
        }
    } catch (PDOException $e) {
        fail('Não foi possível conectar ao banco de dados.', 503);
    }
    migrate($pdo);
    return $pdo;
}

function migrate(PDO $pdo): void {
    $mysql = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    $auto = $mysql ? 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $tail = $mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $text = $mysql ? 'MEDIUMTEXT' : 'TEXT';
    $pdo->exec("CREATE TABLE IF NOT EXISTS ff_users (
        id $auto, email VARCHAR(190) NOT NULL UNIQUE, pass VARCHAR(255) NOT NULL, created BIGINT NOT NULL)$tail");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ff_tokens (
        hash CHAR(64) NOT NULL PRIMARY KEY, user_id INT NOT NULL, created BIGINT NOT NULL, expires BIGINT NOT NULL)$tail");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ff_data (
        user_id INT NOT NULL PRIMARY KEY, version INT NOT NULL, data $text NOT NULL, updated BIGINT NOT NULL)$tail");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ff_attempts (
        id $auto, k VARCHAR(255) NOT NULL, at BIGINT NOT NULL)$tail");
}

function client_ip(): string { return $_SERVER['REMOTE_ADDR'] ?? '0'; }

/* usuário logado a partir do header X-Auth-Token */
function auth_user(bool $required = true): ?array {
    $tok = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? '';
    if (!preg_match('/^[a-f0-9]{64}$/', $tok)) {
        if ($required) fail('Faça login novamente.', 401);
        return null;
    }
    $hash = hash('sha256', $tok);
    $now = now_ms();
    $st = db()->prepare('SELECT u.id, u.email, t.expires FROM ff_tokens t JOIN ff_users u ON u.id = t.user_id WHERE t.hash = ? AND t.expires > ?');
    $st->execute([$hash, $now]);
    $u = $st->fetch();
    if (!$u) {
        if ($required) fail('Sessão expirada. Faça login novamente.', 401);
        return null;
    }
    // renovação automática: cada uso empurra o vencimento para frente,
    // então quem usa o app nunca é deslogado (só vence após TOKEN_DAYS sem nenhum uso)
    $full = $now + TOKEN_DAYS * 86400000;
    if ((int) $u['expires'] < $full - 86400000) {
        db()->prepare('UPDATE ff_tokens SET expires = ? WHERE hash = ?')->execute([$full, $hash]);
    }
    unset($u['expires']);
    $u['id'] = (int) $u['id'];
    return $u;
}

function new_token(int $userId): string {
    $tok = bin2hex(random_bytes(32));
    $now = now_ms();
    db()->prepare('INSERT INTO ff_tokens (hash, user_id, created, expires) VALUES (?, ?, ?, ?)')
        ->execute([hash('sha256', $tok), $userId, $now, $now + TOKEN_DAYS * 86400000]);
    // limpeza ocasional de tokens vencidos e tentativas antigas
    if (random_int(1, 20) === 1) {
        db()->prepare('DELETE FROM ff_tokens WHERE expires < ?')->execute([$now]);
        db()->prepare('DELETE FROM ff_attempts WHERE at < ?')->execute([$now - 86400000]);
    }
    return $tok;
}

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') out(['ok' => true]);
