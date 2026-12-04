<?php
// One action of EspoCRM's own installer (install/entry.php and its actions), run in the web container the way its
// install/cli.php runs one, with the answers read from a file instead of the command line: the file holds a password
// (the administrator's), so it never goes on a command line, and only its owner can read it. The builder runs the
// actions in EspoCRM's order and removes the file once the last has run.
//
//   php espocrm-install.php <EspoCRM's folder> <answers file> <action>
//
// The answers file is JSON: {"<action>": {"<field>": "<value>", …}, …}, the fields of EspoCRM's installer forms
// (host-name, db-name, user-name, user-pass, site-url, …). It prints "ok <action>", or "Error: …" and exits 1. The
// administrator's password is taken out of the installer's session as soon as the user is made, and the session is
// destroyed after the last action.

if (PHP_SAPI !== 'cli') { exit(1); }
if (count($argv) !== 4) { fwrite(STDOUT, "Error: php espocrm-install.php <EspoCRM's folder> <answers file> <action>\n"); exit(1); }
[, $root, $file, $action] = $argv;
if (!preg_match('/^[a-zA-Z0-9]+$/', $action)) { fwrite(STDOUT, "Error: not an action of the installer: $action\n"); exit(1); }
$root = rtrim($root, '/');
if (!is_file("$root/install/entry.php")) { fwrite(STDOUT, "Error: no EspoCRM installer in $root\n"); exit(1); }
$answers = json_decode((string) @file_get_contents($file), true);
if (!is_array($answers)) { fwrite(STDOUT, "Error: the answers file cannot be read\n"); exit(1); }
$fields = isset($answers[$action]) && is_array($answers[$action]) ? $answers[$action] : [];

// EspoCRM's installer runs from its own folder, with its bootstrap (which moves to EspoCRM's root: the installer's own
// files are named by their full path).
chdir("$root/install");
set_include_path("$root/install");
require_once '../bootstrap.php';
$_SERVER['SERVER_SOFTWARE'] = 'Cli';

require_once "$root/install/core/PostData.php";
$postData = new PostData();
$postData->set(array_map('strval', $fields) + ['action' => $action]);

require_once "$root/install/core/InstallerConfig.php";
$installerConfig = new InstallerConfig();
if ($installerConfig->get('isInstalled')) { fwrite(STDOUT, "Error: EspoCRM is installed already\n"); exit(1); }

// The actions share one session across their processes, as the installer's own command line keeps it.
if (session_status() !== PHP_SESSION_ACTIVE) {
  $sid = $installerConfig->get('cliSessionId');
  if ($sid) { session_id($sid); }
  session_start();
  if (!$sid) { $installerConfig->set('cliSessionId', session_id()); $installerConfig->save(); }
}

ob_start();
try {
  require "$root/install/entry.php";
} catch (\Throwable $e) {
  ob_end_clean();
  fwrite(STDOUT, 'Error: ' . $e->getMessage() . "\n");
  exit(1);
}
$out = (string) ob_get_contents();
ob_end_clean();

if (preg_match('/"success":\s*false/i', $out)) {
  $data = json_decode($out, true);
  $why = is_array($data) ? ($data['errors'] ?? ($data['errorMsg'] ?? 'unexpected')) : 'unexpected';
  fwrite(STDOUT, 'Error: ' . (is_string($why) ? $why : json_encode($why)) . "\n");
  exit(1);
}

// The administrator's password leaves the session once the user is made; the session goes after the last action.
if (session_status() === PHP_SESSION_ACTIVE) {
  if (isset($_SESSION['install']['user-pass']) && in_array($action, ['createUser', 'savePreferences', 'finish'], true)) {
    unset($_SESSION['install']['user-pass']);
  }
  if ($action === 'finish') { $_SESSION = []; session_destroy(); } else { session_write_close(); }
}
fwrite(STDOUT, "ok $action\n");
