'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions and no hooks. It holds the plumbing the steps use and that
// another pack can require instead of copying: the wait budget, friendly errors, URL building, the users registry,
// logging in, the site's REST API as the managing user (for the test content a scenario makes and removes, and the
// cases the steps find by name), the site's fields (its pick lists, its look-up boxes), and the console lines the two
// refusals a suite asks for on purpose may leave.
//
// Everything here builds on webship-js's own helpers (`gotoUrl`, `waitForPageLoad`, `friendly`) so the steps behave
// like the core webship-js steps.

const { gotoUrl, waitForPageLoad, friendly } = require('webship-js/tests/step-definitions/webship');

/** The per-assertion wait budget: `minWaitTime.page` from cucumber.js, at least 10 seconds. */
function budget(world) {
  return Math.max((world && world.minWaitTime && world.minWaitTime.page) || 0, 10000);
}

/** Escape a literal string for use in a RegExp. */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A RegExp that matches the whole text (ignoring surrounding space and case). */
function exactly(text) {
  return new RegExp('^\\s*' + escapeRegExp(text) + '\\s*$', 'i');
}

/** Collapse runs of white space and trim. */
function tidy(text) {
  return String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
}

/** Run an action and rethrow its failure as a friendly error. */
async function actOrExplain(label, target, fn, hint) {
  try {
    return await fn();
  } catch (err) {
    if (err && err.stack === err.message && /Hint:/.test(err.message)) throw err;
    throw friendly({ action: label, target, cause: err, hint });
  }
}

/** Poll a reader until its value satisfies a test, and return the last value read. */
async function waitForValue(read, test, timeout) {
  const deadline = Date.now() + timeout;
  let value;
  for (;;) {
    try { value = await read(); } catch { value = undefined; }
    if (value !== undefined && test(value)) return { ok: true, value };
    if (Date.now() >= deadline) return { ok: false, value };
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** The site root without a trailing slash. */
function siteRoot(world) {
  return String(world.launchUrl).replace(/\/+$/, '');
}

/** Join the site root and a path with exactly one slash. Absolute URLs pass through. */
function siteUrl(world, url) {
  if (!url) return siteRoot(world);
  if (/^https?:\/\//i.test(url)) return url;
  return siteRoot(world) + '/' + String(url).replace(/^\/+/, '');
}

/** Accept the "leave this page?" question the browser asks once a form was edited. */
function acceptLeaving(page) {
  if (page.__espocrmDialogs) return;
  page.__espocrmDialogs = true;
  page.on('dialog', (d) => { if (d.type() === 'beforeunload') d.accept().catch(() => {}); });
}

/**
 * Open a route of the site (its pages are routes after a #: `#Case`, `#Case/view/<id>`) and wait for it to settle. The
 * site is one page: a route changes without a page load, so the steps wait for the content they need.
 */
async function open(world, route) {
  acceptLeaving(world.page);
  const url = /^#/.test(route) ? siteRoot(world) + '/' + route : siteUrl(world, route);
  await gotoUrl(world.page, url);
  await world.page.waitForSelector('body', { state: 'attached', timeout: budget(world) });
  await waitForPageLoad(world.page, (world.minWaitTime && world.minWaitTime.page) || 3000);
}

/** The title of the page on screen. */
async function pageTitle(world) {
  return tidy(await world.page.title().catch(() => ''));
}

/** The notice the site shows for a moment ("Posted", "Saved"). */
async function notices(page) {
  return (await page.locator('#notification, #nofitication, .notify .message').allInnerTexts().catch(() => [])).map(tidy).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Users and the session
// ---------------------------------------------------------------------------

/**
 * A user of the `users` registry in cucumber.js: its user name (the site logs in with it), its password and the full
 * name the site shows.
 *
 * @returns {{username: string, password: string, name: string}}
 */
function resolveUser(world, handle) {
  const users = (world.parameters && world.parameters.users) || {};
  const entry = users[handle];
  if (!entry) {
    throw friendly({
      message: `The account "${handle}" is not in the users registry. Known accounts: ${Object.keys(users).join(', ') || '(none)'}.`,
      hint: `Add it to worldParameters.users in cucumber.js: users: { ${handle}: { username: '${handle}', password: process.env.ESPOCRM_${handle.toUpperCase()}_PASSWORD, name: '...' } }. The account itself is made once by the build of the site, never by a feature.`,
    });
  }
  const password = typeof entry === 'string' ? entry : entry.password;
  if (!password) {
    throw friendly({ message: `The account "${handle}" has no password in the users registry.`, hint: `Set worldParameters.users.${handle}.password in cucumber.js, from an environment variable.` });
  }
  return { username: entry.username || handle, password, name: entry.name || '' };
}

/**
 * Who the browser's session is, asked of the site without moving the page: the full name of the user its session
 * belongs to ('' for a visitor). The site keeps a session in its cookies; its API answers who it is.
 *
 * @returns {Promise<string>}
 */
async function whoAmI(world) {
  const cookies = await world.context.cookies(siteRoot(world)).catch(() => []);
  if (!cookies.some((c) => c.name === 'auth-token')) return '';
  const r = await world.context.request.get(siteUrl(world, '/api/v1/App/user'), { ignoreHTTPSErrors: true, failOnStatusCode: false }).catch(() => null);
  if (!r || r.status() !== 200) return '';
  const data = await r.json().catch(() => null);
  return tidy(data && data.user && data.user.name);
}

/** Does a session's name stand for an account: its full name, its first name, or its user name. */
function isAccount(name, user) {
  const n = tidy(name).toLowerCase();
  if (!n) return false;
  const full = tidy(user.name).toLowerCase();
  return n === full || n === user.username.toLowerCase() || (!!full && n.split(' ')[0] === full && full.indexOf(' ') < 0);
}

/**
 * Forget the browser's session: the site's cookies and what it keeps in the browser's storage (a stale entry there
 * would have the login page ask the site who it is, and log its refusal).
 */
async function dropSession(world) {
  const page = world.page;
  if (page.url().startsWith(siteRoot(world))) {
    await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* none */ } }).catch(() => {});
  }
  if (page.url() !== 'about:blank') await page.goto('about:blank').catch(() => {});
  const host = new URL(siteRoot(world)).hostname;
  const keep = (await world.context.cookies()).filter((c) => c.domain.replace(/^\./, '') !== host);
  await world.context.clearCookies();
  if (keep.length) await world.context.addCookies(keep);
}

/** Fill and submit the login form with a user name and a password. It asserts nothing. */
async function submitLogin(world, username, password) {
  const page = world.page;
  await open(world, '/');
  await actOrExplain('fill in the login form for', username, async () => {
    await page.locator('#field-userName').waitFor({ state: 'visible', timeout: budget(world) });
    await page.locator('#field-userName').fill(username);
    await page.locator('#field-password').fill(password);
    await page.locator('#btn-login').click();
  }, 'The login form (Username, Password and its "Log in" button) did not show on the front page.');
  await waitForValue(async () => (await page.locator('#nav-menu-dropdown, .alert-danger').count()) > 0, (v) => v, budget(world));
}

/**
 * Log in with an account of the users registry and make sure the session is that account's: through the form, unless
 * the session already is.
 */
async function signInAs(world, handle) {
  const user = resolveUser(world, handle);
  if (isAccount(await whoAmI(world), user)) {
    if (!world.page.url().startsWith(siteRoot(world))) await open(world, '/');
    return;
  }
  await dropSession(world);
  await submitLogin(world, user.username, user.password);
  const result = await waitForValue(() => whoAmI(world), (name) => isAccount(name, user), budget(world));
  if (!result.ok) {
    const said = tidy(await world.page.locator('.alert-danger').first().innerText({ timeout: 1000 }).catch(() => ''));
    throw friendly({
      message: `Logging in as "${handle}" (user name "${user.username}") did not work${said ? `: the site says "${said}"` : `; the page is ${world.page.url()}`}.`,
      hint: 'Check the user name and the password of this account in worldParameters.users of cucumber.js, and that the account exists on the site and is active.',
    });
  }
}

// ---------------------------------------------------------------------------
// The site's REST API, as the managing user
// ---------------------------------------------------------------------------

let apiContext = null;

/**
 * A call of the site's REST API as the managing user (`worldParameters.manager`), with its own request context: it
 * makes and removes the test content and finds the cases the steps name, and never touches the browser's session.
 */
async function api(world, method, path, body) {
  const handle = (world.parameters && world.parameters.manager) || 'owner';
  const user = resolveUser(world, handle);
  if (!apiContext) {
    const { request } = require('playwright');
    apiContext = await request.newContext({ ignoreHTTPSErrors: true });
  }
  const r = await apiContext.fetch(siteUrl(world, '/api/v1' + path), {
    method,
    headers: { 'Espo-Authorization': Buffer.from(`${user.username}:${user.password}`).toString('base64'), 'Content-Type': 'application/json' },
    data: body === undefined ? undefined : JSON.stringify(body),
    failOnStatusCode: false,
  });
  const text = await r.text().catch(() => '');
  if (r.status() >= 400) {
    throw friendly({
      message: `The site's API refused ${method} ${path} for the managing user "${handle}" (${r.status()}${r.headers()['x-status-reason'] ? ': ' + r.headers()['x-status-reason'] : ''}).`,
      hint: 'The managing user must be an administrator of the site (worldParameters.manager in cucumber.js), with its password in the users registry.',
    });
  }
  try { return text ? JSON.parse(text) : null; } catch { return text; }
}

/** The end of the managing user's request context. */
async function disposeApi() {
  if (apiContext) { await apiContext.dispose().catch(() => {}); apiContext = null; }
}

/** The cases of a name (not removed), as the managing user finds them: id, number, name, status. */
async function findCases(world, name) {
  const q = 'select=id,name,number,status,assignedUserName,teamsNames&maxSize=50'
    + `&where[0][type]=equals&where[0][attribute]=name&where[0][value]=${encodeURIComponent(name)}`;
  const data = await api(world, 'GET', `/Case?${q}`);
  return ((data && data.list) || []).filter((c) => c.name === name);
}

/** The one case of a name, or a friendly error. */
async function caseNamed(world, name) {
  const found = await findCases(world, name);
  if (!found.length) throw friendly({ message: `There is no case "${name}" the managing user can find.`, hint: 'Make it first with Given there is a case "…", or name a case of the sample content.' });
  return found[0];
}

/** The id of a team by its name. */
async function teamId(world, name) {
  const data = await api(world, 'GET', `/Team?select=id,name&maxSize=200`);
  const hit = ((data && data.list) || []).find((t) => t.name === name);
  if (!hit) throw friendly({ message: `The site has no team "${name}".`, hint: `Its teams: ${((data && data.list) || []).map((t) => t.name).join(', ') || 'none'}.` });
  return hit.id;
}

/** Remember the name of a case a scenario made, so the After hook removes it. */
function remember(world, name) {
  world.espocrm = world.espocrm || {};
  world.espocrm.made = world.espocrm.made || new Set();
  world.espocrm.made.add(name);
}

/** Remove the cases of a name, as the managing user. */
async function removeCases(world, name) {
  for (const c of await findCases(world, name)) await api(world, 'DELETE', `/Case/${c.id}`);
}

// ---------------------------------------------------------------------------
// The site's fields
// ---------------------------------------------------------------------------

/** Pick a value of a pick list (a field of the record on screen, `.cell[data-name=…]`), as a person does. */
async function pickOption(world, cell, value) {
  const page = world.page;
  const input = cell.locator('.selectize-control .selectize-input').first();
  await input.waitFor({ state: 'visible', timeout: budget(world) });
  const any = page.locator('.selectize-dropdown .option:visible');
  for (let attempt = 0; attempt < 3 && !(await any.count()); attempt++) {
    await input.click();
    await any.first().waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  }
  const option = any.filter({ hasText: exactly(value) }).first();
  if (!(await option.count())) {
    const offered = (await any.allInnerTexts()).map(tidy);
    await page.keyboard.press('Escape');
    throw new Error(`the list offers no "${value}" (${offered.join(', ') || 'nothing'})`);
  }
  await option.click();
}

/** Type into a look-up box and pick the suggestion of that name, as a person does. */
async function pickSuggestion(world, input, value) {
  const page = world.page;
  await input.fill('');
  await input.type(value, { delay: 40 });
  const suggestion = page.locator('.autocomplete-suggestion:visible').filter({ hasText: exactly(value) }).first();
  const shown = await suggestion.waitFor({ state: 'visible', timeout: budget(world) }).then(() => true).catch(() => false);
  if (!shown) {
    const offered = (await page.locator('.autocomplete-suggestion:visible').allInnerTexts().catch(() => [])).map(tidy);
    throw new Error(`the box offers no "${value}"${offered.length ? ` (it offers ${offered.join(', ')})` : ''}`);
  }
  await suggestion.click();
}

/** Wait until the record on screen has a field (its page is shown), or say what the page is. */
async function waitForRecord(world) {
  const ok = await world.page.locator('.record .cell[data-name="name"]').first().waitFor({ state: 'visible', timeout: budget(world) * 2 }).then(() => true).catch(() => false);
  if (!ok) {
    const said = tidy(await world.page.locator('body').innerText().catch(() => '')).slice(0, 120);
    throw new Error(`the page shows no case (${said || 'nothing'})`);
  }
}

// ---------------------------------------------------------------------------
// Console lines a refusal may leave
// ---------------------------------------------------------------------------

/** A mark of the console lines webship-js has collected so far in the scenario. */
function consoleMark(world) {
  return (world._jsErrors || []).length;
}

/**
 * Let through the console lines a refusal asked for on purpose leaves, and only those: of the lines collected since
 * the mark, the ones each test matches (a test is a function of a line: { type, message, url }). Any other line stays,
 * and fails the scenario as webship-js reports it.
 */
function allowConsole(world, mark, tests) {
  const list = world._jsErrors;
  if (!Array.isArray(list)) return 0;
  const kept = list.slice(0, mark);
  let allowed = 0;
  for (const line of list.slice(mark)) {
    if (tests.some((t) => t(line))) { allowed += 1; continue; }
    kept.push(line);
  }
  list.length = 0;
  list.push(...kept);
  return allowed;
}

module.exports = {
  budget,
  escapeRegExp,
  exactly,
  tidy,
  actOrExplain,
  waitForValue,
  siteRoot,
  siteUrl,
  acceptLeaving,
  open,
  pageTitle,
  notices,
  resolveUser,
  whoAmI,
  isAccount,
  dropSession,
  submitLogin,
  signInAs,
  api,
  disposeApi,
  findCases,
  caseNamed,
  teamId,
  remember,
  removeCases,
  pickOption,
  pickSuggestion,
  waitForRecord,
  consoleMark,
  allowConsole,
};
