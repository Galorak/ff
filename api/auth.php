<?php
/* Conta: register | login | logout | me | delete */
require __DIR__ . '/_lib.php';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;

$action = $_GET['action'] ?? '';
if ($_SERVER['REQUEST_METHOD'] !== 'POST' && $action !== 'me') fail('Método não permitido.', 405);
$in = body();

function clean_email($e): string {
    $e = strtolower(trim((string) $e));
    if (strlen($e) > 190 || !filter_var($e, FILTER_VALIDATE_EMAIL)) fail('E-mail inválido.');
    return $e;
}
function check_password($p): string {
    $p = (string) $p;
    if (strlen($p) < 8) fail('A senha precisa ter pelo menos 8 caracteres.');
    if (strlen($p) > 200) fail('Senha longa demais.');
    return $p;
}
function too_many(string $key): void {
    $st = db()->prepare('SELECT COUNT(*) FROM ff_attempts WHERE k = ? AND at > ?');
    $st->execute([$key, now_ms() - WINDOW_MS]);
    if ((int) $st->fetchColumn() >= MAX_FAILS) fail('Muitas tentativas. Espere alguns minutos e tente de novo.', 429);
}
function add_fail(string $key): void {
    db()->prepare('INSERT INTO ff_attempts (k, at) VALUES (?, ?)')->execute([$key, now_ms()]);
}

switch ($action) {
    case 'register': {
        $email = clean_email($in['email'] ?? '');
        $pass = check_password($in['password'] ?? '');
        $key = 'reg|' . client_ip();
        too_many($key);
        add_fail($key); // limita criação de contas por IP
        $st = db()->prepare('SELECT id FROM ff_users WHERE email = ?');
        $st->execute([$email]);
        if ($st->fetch()) fail('Já existe uma conta com este e-mail. Use "Entrar".', 409);
        db()->prepare('INSERT INTO ff_users (email, pass, created) VALUES (?, ?, ?)')
            ->execute([$email, password_hash($pass, PASSWORD_DEFAULT), now_ms()]);
        $id = (int) db()->lastInsertId();
        out(['ok' => true, 'token' => new_token($id), 'email' => $email]);
    }
    case 'login': {
        $email = clean_email($in['email'] ?? '');
        $pass = (string) ($in['password'] ?? '');
        $key = 'login|' . client_ip() . '|' . $email;
        too_many($key);
        $st = db()->prepare('SELECT id, pass FROM ff_users WHERE email = ?');
        $st->execute([$email]);
        $u = $st->fetch();
        if (!$u || !password_verify($pass, $u['pass'])) {
            add_fail($key);
            fail('E-mail ou senha incorretos.', 401);
        }
        if (password_needs_rehash($u['pass'], PASSWORD_DEFAULT)) {
            db()->prepare('UPDATE ff_users SET pass = ? WHERE id = ?')->execute([password_hash($pass, PASSWORD_DEFAULT), $u['id']]);
        }
        db()->prepare('DELETE FROM ff_attempts WHERE k = ?')->execute([$key]);
        out(['ok' => true, 'token' => new_token((int) $u['id']), 'email' => $email]);
    }
    case 'logout': {
        $tok = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? '';
        if (preg_match('/^[a-f0-9]{64}$/', $tok)) db()->prepare('DELETE FROM ff_tokens WHERE hash = ?')->execute([hash('sha256', $tok)]);
        out(['ok' => true]);
    }
    case 'me': {
        $u = auth_user();
        out(['ok' => true, 'email' => $u['email']]);
    }
    case 'delete': {
        $u = auth_user();
        $st = db()->prepare('SELECT pass FROM ff_users WHERE id = ?');
        $st->execute([$u['id']]);
        if (!password_verify((string) ($in['password'] ?? ''), (string) $st->fetchColumn())) fail('Senha incorreta.', 401);
        $pdo = db();
        $pdo->beginTransaction();
        $pdo->prepare('DELETE FROM ff_data WHERE user_id = ?')->execute([$u['id']]);
        $pdo->prepare('DELETE FROM ff_tokens WHERE user_id = ?')->execute([$u['id']]);
        $pdo->prepare('DELETE FROM ff_users WHERE id = ?')->execute([$u['id']]);
        $pdo->commit();
        out(['ok' => true]);
    }
    default:
        fail('Ação desconhecida.', 404);
}
