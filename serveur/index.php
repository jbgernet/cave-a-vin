<?php
/**
 * Cave à vin : serveur des caves partagées, sans Google Sheet ni base de données.
 * Prévu pour l'offre gratuite d'alwaysdata (PHP 8). Mise en route : voir le README.
 *
 * Chaque cave est un fichier du dossier ~/caves, hors du dossier public ~/www.
 * Elle s'ouvre avec son propre code, dont seule l'empreinte est gardée.
 * Le code de gestion (page caves.html) se choisit en lançant : php ~/www/index.php
 */
declare(strict_types=1);
ini_set('display_errors', PHP_SAPI === 'cli' ? '1' : '0');
umask(0077);

const NCOL = 21; // mêmes colonnes A à U que le Google Sheet
const LIEU = 0;
const QUANTITE = 10;
const MAX_VINS = 5000;
const MAX_TEXTE = 4000;
const MAX_CORPS = 400000;
const MAX_LIEUX = 20;
const MAX_NOM = 80;
const ADMIN_MIN = 12;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // sans 0, O, 1, I ni L

define('DONNEES', getenv('CAVES_DOSSIER') ?: dirname(__DIR__) . '/caves');

// Erreur dont le message peut être renvoyé à l'app.
class Refus extends Exception {}

if (PHP_SAPI === 'cli') { choisirCodeGestion(); exit; }
repondre();

function repondre(): void {
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Cache-Control: no-store');
    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); return; }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        header('Content-Type: text/plain; charset=utf-8');
        echo is_file(DONNEES . '/gestion.json') ? 'Cave à vin : le serveur est en ligne.' : 'Cave à vin : le serveur est en ligne, mais il lui manque un code de gestion.';
        return;
    }
    try {
        $corps = (string) file_get_contents('php://input', false, null, 0, MAX_CORPS + 1);
        if (strlen($corps) > MAX_CORPS) throw new Refus('demande trop longue');
        $q = json_decode($corps, true);
        if (!is_array($q)) throw new Refus('demande illisible');
        $action = chaine($q['action'] ?? '');
        $res = ['ok' => true, 'data' => str_starts_with($action, 'admin.') ? admin($action, $q) : cave($action, $q)];
    } catch (Refus $e) {
        $res = ['ok' => false, 'error' => $e->getMessage()];
    } catch (Throwable $e) {
        error_log((string) $e);
        $res = ['ok' => false, 'error' => 'interne'];
    }
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($res, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
}

// ————— Une cave, ouverte par son code —————
function cave(string $action, array $q): mixed {
    $code = normaliser($q['token'] ?? '');
    $fichier = fichier(empreinte($code));
    if (!preg_match('/^CAVE[' . ALPHABET . ']{16}$/', $code) || !is_file($fichier)) throw new Refus('auth');
    if (in_array($action, ['ping', 'info', 'list'], true)) {
        $c = lire($fichier) ?? throw new Refus('auth');
        return match ($action) {
            'ping' => 'ok',
            'info' => ['nom' => $c['nom'], 'lieux' => $c['lieux']],
            'list' => $c['vins'],
        };
    }
    return verrouiller(function () use ($fichier, $action, $q) {
        $c = lire($fichier) ?? throw new Refus('auth'); // code changé pendant l'attente du verrou
        $res = modifier($c, $action, $q);
        ecrire($fichier, $c);
        return $res;
    });
}

function modifier(array &$c, string $action, array $q): array {
    if ($action === 'append') {
        if (count($c['vins']) >= MAX_VINS) throw new Refus('cette cave est pleine (' . MAX_VINS . ' vins)');
        $vin = ['id' => $c['suivant']++, 'version' => 1, 'valeurs' => ligne($q['values'] ?? null)];
        $c['vins'][] = $vin;
        return ['id' => $vin['id'], 'version' => 1];
    }
    if ($action === 'cave') return reglerCave($c, $q);
    if (!in_array($action, ['update', 'qty', 'delete'], true)) throw new Refus('action inconnue');

    $id = entier($q['id'] ?? null);
    $version = entier($q['version'] ?? null);
    foreach ($c['vins'] as $i => $vin) {
        // La version empêche d'écraser une modification faite entre-temps sur un autre appareil.
        if ($vin['id'] !== $id || $vin['version'] !== $version) continue;
        if ($action === 'delete') { array_splice($c['vins'], $i, 1); return ['id' => $id, 'version' => $version]; }
        if ($action === 'update') $c['vins'][$i]['valeurs'] = ligne($q['values'] ?? null);
        else $c['vins'][$i]['valeurs'][QUANTITE] = (string) entier($q['qty'] ?? null);
        $c['vins'][$i]['version']++;
        return ['id' => $id, 'version' => $version + 1];
    }
    throw new Refus('moved');
}

// lieux : [{ avant, nom }]. « avant » est l'ancien nom du lieu, pour que ses bouteilles suivent.
function reglerCave(array &$c, array $q): array {
    $lieux = $renommes = [];
    foreach (is_array($q['lieux'] ?? null) ? $q['lieux'] : [] as $l) {
        $nom = court($l['nom'] ?? '');
        $avant = court($l['avant'] ?? '');
        if ($nom === '') continue;
        if (!in_array($nom, $lieux, true)) $lieux[] = $nom;
        if ($avant !== '' && $avant !== $nom) $renommes['=' . $avant] = $nom; // « = » : garde la clé en texte
    }
    if (!$lieux) throw new Refus('il faut au moins un lieu');
    if (count($lieux) > MAX_LIEUX) throw new Refus(MAX_LIEUX . ' lieux au maximum');
    $c['nom'] = nomDeCave($q['nom'] ?? '');
    $c['lieux'] = $lieux;
    foreach ($c['vins'] as &$vin) {
        $nouveau = $renommes['=' . $vin['valeurs'][LIEU]] ?? null;
        if ($nouveau !== null) { $vin['valeurs'][LIEU] = $nouveau; $vin['version']++; }
    }
    unset($vin);
    return ['nom' => $c['nom'], 'lieux' => $lieux];
}

// ————— Gestion des caves, réservée au code de gestion —————
function admin(string $action, array $q): mixed {
    $gestion = lire(DONNEES . '/gestion.json') ?? throw new Refus('setup');
    if (!password_verify(empreinte(trim(chaine($q['token'] ?? ''))), $gestion['code'])) { sleep(1); throw new Refus('auth'); }
    if ($action === 'admin.list') {
        $l = [];
        foreach (toutes() as $c) $l[] = ['id' => $c['id'], 'nom' => $c['nom'], 'cree' => $c['cree'], 'bouteilles' => array_sum(array_map(fn($v) => (int) $v['valeurs'][QUANTITE], $c['vins']))];
        usort($l, fn($a, $b) => strcasecmp($a['nom'], $b['nom']));
        return $l;
    }
    return verrouiller(function () use ($action, $q) {
        if ($action === 'admin.create') {
            $code = nouveauCode();
            $c = ['id' => bin2hex(random_bytes(8)), 'nom' => nomDeCave($q['nom'] ?? ''), 'lieux' => ['Maison'], 'cree' => gmdate('c'), 'suivant' => 1, 'vins' => []];
            ecrire(fichier(empreinte(normaliser($code))), $c);
            return ['nom' => $c['nom'], 'code' => $code];
        }
        foreach (toutes() as $fichier => $c) {
            if ($c['id'] !== chaine($q['id'] ?? '')) continue;
            if ($action === 'admin.code') {
                $code = nouveauCode();
                if (!rename($fichier, fichier(empreinte(normaliser($code))))) throw new RuntimeException('renommage impossible');
                return ['nom' => $c['nom'], 'code' => $code];
            }
            if ($action === 'admin.delete') {
                if (!unlink($fichier)) throw new RuntimeException('suppression impossible');
                return true;
            }
        }
        throw new Refus(in_array($action, ['admin.code', 'admin.delete'], true) ? 'cave introuvable' : 'action inconnue');
    });
}

// Installation et changement du code de gestion, depuis le terminal.
function choisirCodeGestion(): void {
    $existe = is_file(DONNEES . '/gestion.json');
    echo $existe ? "Nouveau code de gestion (Entrée pour garder l'actuel) : " : 'Choisis ton code de gestion (au moins ' . ADMIN_MIN . ' caractères) : ';
    $code = trim((string) fgets(STDIN));
    if ($code === '' && $existe) { echo "Code inchangé. Le serveur est à jour.\n"; return; }
    if (mb_strlen($code) < ADMIN_MIN) { echo 'Code trop court : il faut au moins ' . ADMIN_MIN . " caractères. Rien n'a été changé, relance la commande.\n"; exit(1); }
    verrouiller(fn() => ecrire(DONNEES . '/gestion.json', ['code' => password_hash(empreinte($code), PASSWORD_DEFAULT)]));
    echo "C'est bon, le code de gestion est enregistré.\n";
}

// ————— Fichiers —————
function fichier(string $empreinte): string { return DONNEES . '/cave-' . $empreinte . '.json'; }

function toutes(): array {
    $l = [];
    foreach (glob(DONNEES . '/cave-*.json') ?: [] as $f) if ($c = lire($f)) $l[$f] = $c;
    return $l;
}

function lire(string $fichier): ?array {
    $t = is_file($fichier) ? @file_get_contents($fichier) : false;
    return $t === false ? null : json_decode($t, true, 16, JSON_THROW_ON_ERROR);
}

// Écrit à côté puis remplace d'un coup : une coupure ne laisse jamais un fichier à moitié écrit.
function ecrire(string $fichier, array $c): void {
    $t = json_encode($c, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    $tmp = $fichier . '.tmp';
    if (file_put_contents($tmp, $t) !== strlen($t) || !rename($tmp, $fichier)) throw new RuntimeException('écriture impossible');
}

function verrouiller(callable $fn): mixed {
    if (!is_dir(DONNEES) && !mkdir(DONNEES, 0700, true) && !is_dir(DONNEES)) throw new RuntimeException('dossier impossible à créer');
    $v = fopen(DONNEES . '/verrou', 'c');
    if (!$v || !flock($v, LOCK_EX)) throw new RuntimeException('verrou impossible');
    try { return $fn(); } finally { flock($v, LOCK_UN); fclose($v); }
}

// ————— Outils —————
function chaine(mixed $v): string { return is_scalar($v) ? (string) $v : ''; }
function court(mixed $v): string { return mb_substr(trim(chaine($v)), 0, MAX_NOM); }
function normaliser(mixed $v): string { return (string) preg_replace('/[^A-Z0-9]/', '', strtoupper(chaine($v))); }
function empreinte(string $s): string { return hash('sha256', $s); }

function nomDeCave(mixed $v): string {
    $nom = court($v);
    if ($nom === '') throw new Refus('il faut un nom');
    return $nom;
}

function entier(mixed $v): int {
    if (!is_int($v) || $v < 0) throw new Refus('nombre invalide');
    return $v;
}

function ligne(mixed $values): array {
    if (!is_array($values)) throw new Refus('valeurs invalides');
    $v = [];
    for ($i = 0; $i < NCOL; $i++) $v[] = chaine($values[$i] ?? '');
    foreach ($v as $x) if (mb_strlen($x) > MAX_TEXTE) throw new Refus('texte trop long (' . MAX_TEXTE . ' caractères au maximum par case)');
    return $v;
}

// CAVE-XXXX-XXXX-XXXX-XXXX : 16 caractères tirés au hasard, soit environ 79 bits.
function nouveauCode(): string {
    $s = '';
    for ($i = 0; $i < 16; $i++) $s .= ALPHABET[random_int(0, strlen(ALPHABET) - 1)];
    return 'CAVE-' . implode('-', str_split($s, 4));
}
