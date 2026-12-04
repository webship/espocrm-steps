<?php
// The builder's own work on an EspoCRM site of the Webship Workspace, run in the web container with EspoCRM's own
// application (its entity manager, its password hasher, its hooks, so the stream and the API user's secret are kept as
// EspoCRM keeps them). What it needs comes on its input as JSON; passwords never go on a command line.
//
//   php espocrm-site.php <verb> <EspoCRM's folder> < input.json
//
// Verbs: accounts (teams, roles and users), cancel (users kept from logging in), sample (the sample cases), counts,
// list, tidy (what a test run left), api-user (the API user of a dashboard connection: its key and secret written to
// a file only its owner reads, never printed).
//
// The tracker does not use this script: it works through EspoCRM's REST API, as an API user, with HMAC.

if (PHP_SAPI !== 'cli') { exit(1); }
$verb = $argv[1] ?? '';
$root = rtrim($argv[2] ?? '', '/');
if (!is_file("$root/bootstrap.php")) { site_fail("no EspoCRM in $root"); }
$raw = stream_get_contents(STDIN);
$in = strlen(trim((string) $raw)) ? json_decode($raw, true) : array();
if (!is_array($in)) { site_fail('the input is not JSON'); }

chdir($root);
require "$root/bootstrap.php";

use Espo\Core\Application;
use Espo\Core\Utils\PasswordHash;
use Espo\ORM\EntityManager;

$app = new Application();
$app->setupSystemUser();
$em = $app->getContainer()->getByClass(EntityManager::class);

const SITE_TEST_PREFIX = 'Webship test';
const CLOSED = array('Closed', 'Rejected', 'Duplicate');

function site_fail($message) { fwrite(STDOUT, "Error: $message\n"); exit(1); }
function say($line) { fwrite(STDOUT, $line . "\n"); }
function out($data) { fwrite(STDOUT, json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n"); }

function one($type, array $where) {
  global $em;
  return $em->getRDBRepository($type)->where($where)->findOne();
}

function named($type, $name) {
  $e = one($type, array('name' => $name));
  if (!$e) { site_fail("no $type '$name'"); }
  return $e;
}

function user_named($userName) {
  $u = one('User', array('userName' => $userName));
  if (!$u) { site_fail("no user $userName"); }
  return $u;
}

/** A team, made when it is not there. */
function team($name) {
  global $em;
  $t = one('Team', array('name' => $name));
  if (!$t) { $t = $em->createEntity('Team', array('name' => $name)); say("Team $name made"); }
  return $t;
}

/** A role, its scopes' levels set to what the input says each time. */
function role($name, array $data) {
  global $em;
  $r = one('Role', array('name' => $name));
  if (!$r) { $r = $em->getNewEntity('Role'); $r->set('name', $name); }
  // The role's own permissions (assignmentPermission, userPermission, …) beside the levels of its scopes.
  foreach (array('assignmentPermission', 'userPermission', 'messagePermission', 'portalPermission', 'groupEmailAccountPermission', 'exportPermission', 'massUpdatePermission', 'dataPrivacyPermission', 'auditPermission', 'mentionPermission', 'userCalendarPermission', 'followerManagementPermission') as $p) {
    if (array_key_exists($p, $data)) { $r->set($p, $data[$p]); unset($data[$p]); }
  }
  $r->set('data', (object) array_map(function ($v) { return is_array($v) ? (object) $v : $v; }, $data));
  $r->set('fieldData', (object) array());
  $em->saveEntity($r);
  say("Role $name: " . implode(', ', array_keys($data)) . ($r->get('assignmentPermission') ? '; assigns: ' . $r->get('assignmentPermission') : ''));
  return $r;
}

// --------------------------------------------------------------------------------------------------------------------

/** The teams, the roles and the users of the input, back to their values. */
function accounts($in) {
  global $em, $app;
  $hash = $app->getInjectableFactory()->create(PasswordHash::class);
  $teams = array();
  foreach ($in['teams'] ?? array() as $name) { $teams[$name] = team($name); }
  $roles = array();
  foreach ($in['roles'] ?? array() as $name => $data) { $roles[$name] = role($name, $data); }
  foreach ($in['users'] ?? array() as $a) {
    $u = one('User', array('userName' => $a['userName']));
    if (!$u) { $u = $em->getNewEntity('User'); $u->set('userName', $a['userName']); }
    $teamIds = array_map(function ($n) use ($teams) { return isset($teams[$n]) ? $teams[$n]->getId() : team($n)->getId(); }, $a['teams'] ?? array());
    $roleIds = array_map(function ($n) use ($roles) { if (!isset($roles[$n])) site_fail("no role $n in the input"); return $roles[$n]->getId(); }, $a['roles'] ?? array());
    $u->set(array(
      'type' => ($a['type'] ?? 'regular') === 'admin' ? 'admin' : 'regular',
      'firstName' => $a['first'] ?? '', 'lastName' => $a['last'] ?? '',
      'emailAddress' => $a['email'] ?? null,
      'isActive' => true,
      'teamsIds' => $teamIds, 'rolesIds' => $roleIds,
      'defaultTeamId' => $teamIds[0] ?? null,
    ));
    // A password is set only when it differs: setting it again ends the user's sessions.
    if (!empty($a['password']) && !($u->get('password') && $hash->verify($a['password'], (string) $u->get('password')))) {
      $u->set('password', $hash->hash($a['password']));
    }
    $em->saveEntity($u);
    say(sprintf('User %s (%s): %s; teams %s; roles %s', $a['userName'], $u->get('type'), trim(($a['first'] ?? '') . ' ' . ($a['last'] ?? '')), implode(', ', $a['teams'] ?? array()) ?: 'none', implode(', ', $a['roles'] ?? array()) ?: 'none'));
  }
}

/** Keep the users of the input from logging in. */
function cancel($in) {
  global $em;
  foreach ($in['users'] ?? array() as $userName) {
    $u = one('User', array('userName' => $userName));
    if (!$u) { say("No user $userName"); continue; }
    $u->set('isActive', false);
    $em->saveEntity($u);
    say("User $userName can no longer log in");
  }
}

/** A post on a case's stream, by a user. */
function post($case, $user, $text) {
  global $em;
  $note = $em->getNewEntity('Note');
  $note->set(array('type' => 'Post', 'parentType' => 'Case', 'parentId' => $case->getId(), 'post' => $text));
  $em->saveEntity($note, array('createdById' => $user->getId()));
  return $note;
}

/** The sample cases, when they are not there: an account, cases in the teams with an assignee, posts and statuses. */
function sample($in) {
  global $em;
  if (($in['accounts'] ?? null) && !one('Account', array('name' => $in['accounts'][0]['name']))) {
    foreach ($in['accounts'] as $a) {
      $teamIds = array_map(function ($n) { return named('Team', $n)->getId(); }, $a['teams'] ?? array());
      $em->createEntity('Account', array('name' => $a['name'], 'teamsIds' => $teamIds));
      say("Account {$a['name']}");
    }
  }
  foreach ($in['cases'] ?? array() as $c) {
    if (one('Case', array('name' => $c['name']))) { say("Case '{$c['name']}' is there."); continue; }
    $by = user_named($c['by'] ?? 'admin');
    $data = array('name' => $c['name'], 'description' => $c['description'] ?? '', 'status' => 'New',
      'priority' => $c['priority'] ?? 'Normal', 'type' => $c['type'] ?? 'Problem',
      'teamsIds' => array_map(function ($n) { return named('Team', $n)->getId(); }, $c['teams'] ?? array()));
    if (!empty($c['account'])) { $data['accountId'] = named('Account', $c['account'])->getId(); }
    $case = $em->getNewEntity('Case');
    $case->set($data);
    $em->saveEntity($case, array('createdById' => $by->getId()));
    if (!empty($c['assignee'])) { $case->set('assignedUserId', user_named($c['assignee'])->getId()); $em->saveEntity($case, array('modifiedById' => $by->getId())); }
    foreach ($c['posts'] ?? array() as $p) { post($case, user_named($p['by']), $p['text']); }
    if (($c['status'] ?? 'New') !== $case->get('status')) { $case->set('status', $c['status']); $em->saveEntity($case, array('modifiedById' => $by->getId())); }
    $case = $em->getEntityById('Case', $case->getId());
    say(sprintf("Case #%s (%s, %s%s): %s", $case->get('number'), $case->get('status'), implode(', ', $c['teams'] ?? array()), !empty($c['assignee']) ? ', ' . $c['assignee'] : '', $c['name']));
  }
}

function count_of($type, array $where = array()) {
  global $em;
  return $em->getRDBRepository($type)->where($where)->count();
}

/** What the site holds, one JSON line: a test run must leave it as it found it. */
function counts($in) {
  out(array(
    'cases' => count_of('Case'),
    'open' => count_of('Case', array('status!=' => CLOSED)),
    'posts' => count_of('Note', array('type' => 'Post', 'parentType' => 'Case')),
    'stream' => count_of('Note', array('parentType' => 'Case')),
    'users' => count_of('User', array('type' => array('regular', 'admin'), 'isActive' => true)),
    'api_users' => count_of('User', array('type' => 'api')),
    'teams' => count_of('Team'),
    'roles' => count_of('Role'),
    'accounts' => count_of('Account'),
  ));
}

/** The cases, one a line. */
function site_list($in) {
  global $em;
  foreach ($em->getRDBRepository('Case')->order('number')->find() as $c) {
    $u = $c->get('assignedUserId') ? $em->getEntityById('User', $c->get('assignedUserId')) : null;
    say(sprintf('Case #%s (%s%s): %s', $c->get('number'), $c->get('status'), $u ? ', ' . $u->get('userName') : '', $c->get('name')));
  }
}

/** Remove for good the cases a test run left ("Webship test …"), their stream with them. */
function tidy($in) {
  global $em;
  $gone = 0;
  $repo = $em->getRDBRepository('Case');
  foreach ($repo->clone(\Espo\ORM\Query\SelectBuilder::create()->from('Case')->withDeleted()->build())->where(array('name*' => SITE_TEST_PREFIX . '%'))->find() as $c) {
    foreach ($em->getRDBRepository('Note')->clone(\Espo\ORM\Query\SelectBuilder::create()->from('Note')->withDeleted()->build())->where(array('parentType' => 'Case', 'parentId' => $c->getId()))->find() as $n) {
      $em->getRDBRepository('Note')->deleteFromDb($n->getId());
    }
    $repo->deleteFromDb($c->getId());
    say("Removed case #{$c->get('number')}: {$c->get('name')}");
    $gone++;
  }
  if (!$gone) { say('Nothing a test run left.'); }
}

/**
 * The API user of a dashboard connection: "<the person's name> (API)", HMAC, the person's roles and teams, so EspoCRM
 * lets it see and do what the person may. Its key and secret go to the file the input names (only its owner reads it),
 * never to the output. A new connection makes a new secret.
 */
function api_user($in) {
  global $em;
  $person = user_named((string) ($in['person'] ?? ''));
  if (!$person->get('isActive')) { site_fail("the user {$person->get('userName')} cannot log in"); }
  $file = (string) ($in['file'] ?? '');
  if (!$file || !is_dir(dirname($file))) { site_fail('no file for the key'); }
  $userName = 'api-' . $person->get('userName');
  $api = one('User', array('userName' => $userName));
  if (!$api) { $api = $em->getNewEntity('User'); $api->set('userName', $userName); }
  $person->loadLinkMultipleField('teams');
  $person->loadLinkMultipleField('roles');
  $key = bin2hex(random_bytes(16));
  $secret = bin2hex(random_bytes(16));
  $api->set(array(
    'type' => 'api', 'authMethod' => 'Hmac', 'isActive' => true,
    'lastName' => trim($person->get('firstName') . ' ' . $person->get('lastName')) . ' (API)',
    'teamsIds' => $person->getLinkMultipleIdList('teams'),
    'rolesIds' => $person->getLinkMultipleIdList('roles'),
    'defaultTeamId' => $person->get('defaultTeamId'),
    'apiKey' => $key, 'secretKey' => $secret,
  ));
  $em->saveEntity($api);
  $old = umask(077);
  file_put_contents($file, json_encode(array('apiKey' => $key, 'secretKey' => $secret)));
  umask($old);
  chmod($file, 0600);
  out(array('ok' => true, 'user' => $userName, 'name' => $api->get('lastName'), 'teams' => count($person->getLinkMultipleIdList('teams')), 'roles' => count($person->getLinkMultipleIdList('roles'))));
}

$verbs = array('accounts' => 'accounts', 'cancel' => 'cancel', 'sample' => 'sample', 'counts' => 'counts',
  'list' => 'site_list', 'tidy' => 'tidy', 'api-user' => 'api_user');
if (!isset($verbs[$verb])) { site_fail("no verb '$verb' (" . implode(', ', array_keys($verbs)) . ')'); }
call_user_func($verbs[$verb], $in);
