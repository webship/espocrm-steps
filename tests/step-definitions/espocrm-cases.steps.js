'use strict';

// Case step definitions: the test content a scenario makes and removes (a case made by the managing user through the
// site's REST API, removed after the scenario), a new case through the site's form, one case and what a person does on
// it (a post on its stream, its status, its assignee, its teams), what it shows, and what a user may not see or do.
//
// The site is one page: a change saves without a page load, and the steps wait for the record and the stream to show
// it. Name test content "Webship test …": the Workspace's `cmd-tools-espocrm-cli.sh <site> --tidy` removes what a
// stopped run left.

const { Given, When, Then, After, AfterAll } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const {
  budget, exactly, tidy, open, pageTitle, notices, actOrExplain, waitForValue, api, disposeApi, findCases, caseNamed,
  teamId, remember, removeCases, pickOption, pickSuggestion, waitForRecord, consoleMark, allowConsole,
} = require('./espocrm-helpers');

/** The case on screen, or a friendly error. */
function current(world) {
  const c = world.espocrm && world.espocrm.case;
  if (!c) throw friendly({ message: 'No case is open.', hint: 'Open one first with When I open the case "…".' });
  return c;
}

/** A field of the record on screen. */
function cell(world, name) {
  return world.page.locator(`.record .cell[data-name="${name}"]`).first();
}

/** The value a field of the record on screen shows (its label left out). */
async function shown(world, name) {
  const c = cell(world, name);
  const all = tidy(await c.innerText().catch(() => ''));
  const label = tidy(await c.locator('label').first().innerText().catch(() => ''));
  return label && all.startsWith(label) ? tidy(all.slice(label.length)) : all;
}

/** Open a case's page and wait for its record. */
async function showCase(world, c) {
  world.espocrm = Object.assign(world.espocrm || {}, { case: c });
  await open(world, `#Case/view/${c.id}`);
}

/** The stream of the case on screen, newest first: each entry's text. */
async function stream(world) {
  return (await world.page.locator('.panel[data-name="stream"] .list-group-item').allInnerTexts().catch(() => [])).map(tidy);
}

/**
 * Wait until the stream of the case on screen holds an entry: the panel refreshes on its own schedule after a change, so
 * when the entry is not there after a short wait the case is opened again (as a person reloads it), and waited for.
 */
async function waitForStream(world, test) {
  const first = await waitForValue(() => stream(world), (list) => list.some(test), Math.min(5000, budget(world)));
  if (first.ok) return first;
  await showCase(world, current(world));
  await world.page.locator('.panel[data-name="stream"]').first().waitFor({ state: 'visible', timeout: budget(world) }).catch(() => {});
  return waitForValue(() => stream(world), (list) => list.some(test), budget(world));
}

/** Edit the record on screen (its Edit button), do what the step does, and save it; wait until it shows again. */
async function editAndSave(world, fn) {
  const page = world.page;
  const edit = page.locator('.detail-button-container button[data-action="edit"]').first();
  if (!(await edit.isVisible().catch(() => false))) throw new Error('the case offers no Edit (the user may not change it)');
  await edit.click();
  await page.locator('.detail-button-container button[data-action="save"]').first().waitFor({ state: 'visible', timeout: budget(world) });
  await fn();
  await page.locator('.detail-button-container button[data-action="save"]').first().click();
  const back = await waitForValue(() => edit.isVisible(), (v) => v, budget(world) * 2);
  if (!back.ok) {
    const said = (await notices(page)).join(' ') || tidy(await page.locator('.record .has-error').allInnerTexts().then((t) => t.join(' ')).catch(() => ''));
    throw new Error(`the case was not saved${said ? `: ${said}` : ''}`);
  }
}

// ---------------------------------------------------------------------------
// Test content
// ---------------------------------------------------------------------------

/**
 * Make a case as the managing user through the site's REST API: status New, nobody assigned, in a team (the team of
 * cucumber.js unless the step names one). A case of the name a stopped run left goes first. It goes after the
 * scenario.
 *
 * Example #1: Given there is a case "Webship test post"
 * Example #2: Given there is a case "Webship test sales" in the team "Sales"
 * Example #3: And there is a case "Webship test status"
 * Example #4: Given there is a case "Webship test list" in the team "Support"
 * Example #5: Given there is a case "Webship test work"
 *
 */
Given(/^there is a case "([^"]*)"(?: in the team "([^"]*)")?$/, async function (name, team) {
  await removeCases(this, name);
  remember(this, name);
  const id = await teamId(this, team || (this.parameters && this.parameters.team) || 'Support');
  const made = await api(this, 'POST', '/Case', { name, status: 'New', teamsIds: [id], assignedUserId: null, description: 'Made by a test scenario; it goes after the scenario.' });
  this.espocrm = Object.assign(this.espocrm || {}, { case: { id: made.id, name, number: made.number } });
});

/**
 * Make sure there is no case of the name: one there is removed, as the managing user.
 *
 * Example #1: Given there is no case "Webship test new"
 * Example #2: Given there is no case "Webship test made"
 * Example #3: And there is no case "Webship test new"
 * Example #4: Then there is no case "Webship test new"
 * Example #5: Given there is no case "Webship test made"
 *
 */
Given(/^there is no case "([^"]*)"$/, async function (name) {
  await removeCases(this, name);
});

// ---------------------------------------------------------------------------
// A new case
// ---------------------------------------------------------------------------

/**
 * Create a case as the session's user through the site's form (Cases, Create): its name and, when the step gives one,
 * its description; the site puts it in its maker's default team (and assigns it to its maker only when the maker's
 * role may not assign cases). It goes after the scenario.
 *
 * Example #1: When I create a case "Webship test made"
 * Example #2: When I create a case "Webship test made" with the description "The page title shows the old name."
 * Example #3: And we create a case "Webship test made"
 * Example #4: When I create a case "Webship test made" with the description "Seen on the test site."
 * Example #5: When create a case "Webship test made"
 *
 */
When(/^(I |we )*create a case "([^"]*)"(?: with the description "([^"]*)")?$/, async function (pronounCase, name, description) {
  remember(this, name);
  await actOrExplain('create the case', name, async () => {
    await open(this, '#Case/create');
    await cell(this, 'name').locator('input').waitFor({ state: 'visible', timeout: budget(this) * 2 });
    await cell(this, 'name').locator('input').fill(name);
    if (description) await cell(this, 'description').locator('textarea').fill(description);
    await this.page.locator('.detail-button-container button[data-action="save"]').first().click();
    const saved = await waitForValue(() => this.page.url(), (u) => /#Case\/view\/[0-9a-f]+/.test(u), budget(this) * 2);
    if (!saved.ok) throw new Error('the site did not open the new case');
  }, 'Cases, Create: the form has Name and Description, and Save opens the new case.');
  const id = this.page.url().match(/#Case\/view\/([0-9a-f]+)/)[1];
  await waitForRecord(this);
  this.espocrm = Object.assign(this.espocrm || {}, { case: { id, name } });
});

// ---------------------------------------------------------------------------
// One case
// ---------------------------------------------------------------------------

/**
 * Open a case by its name (found by the managing user).
 *
 * Example #1: When I open the case "Webship test post"
 * Example #2: When I open the case "The login page does not keep the user name"
 * Example #3: And we open the case "Exported reports have no date"
 * Example #4: Given I open the case "Webship test status"
 * Example #5: When open the case "The upload error page has no way back"
 *
 */
When(/^(I |we )*open the case "([^"]*)"$/, async function (pronounCase, name) {
  const c = await caseNamed(this, name);
  await showCase(this, c);
  await actOrExplain('open the case', name, () => waitForRecord(this), 'To assert a refusal, use Then I should be refused the case "…".');
});

/**
 * Post on the stream of the case on screen (its "Write your comment here" box and "Post").
 *
 * Example #1: When I post "Checked on the test site" on the case
 * Example #2: When I post "It happens in every browser" on the case
 * Example #3: And we post "Fixed in the export" on the case
 * Example #4: When I post "Waiting for the customer" on the case
 * Example #5: When post "Checked on the test site" on the case
 *
 */
When(/^(I |we )*post "([^"]*)" on the case$/, async function (pronounCase, text) {
  current(this);
  await actOrExplain('post on the case', text, async () => {
    const box = this.page.locator('.panel[data-name="stream"] textarea[data-name="post"]').first();
    await box.waitFor({ state: 'visible', timeout: budget(this) });
    await box.click();
    await box.fill(text);
    const button = this.page.locator('.panel[data-name="stream"] button.post').first();
    await waitForValue(async () => !(await button.getAttribute('class') || '').includes('disabled'), (v) => v, 3000);
    await button.click();
    const posted = await waitForValue(() => stream(this), (list) => list.some((e) => e.includes(text)), budget(this));
    if (!posted.ok) throw new Error('the post did not show on the stream');
  }, 'The case\'s stream has a box ("Write your comment here") and its Post button.');
});

/**
 * Set the status of the case on screen with its status field, in place (New, Assigned, Pending, Closed, Rejected,
 * Duplicate).
 *
 * Example #1: When I set the status of the case to "Pending"
 * Example #2: When I set the status of the case to "Closed"
 * Example #3: And we set the status of the case to "Assigned"
 * Example #4: When I set the status of the case to "Rejected"
 * Example #5: When set the status of the case to "Pending"
 *
 */
When(/^(I |we )*set the status of the case to "([^"]*)"$/, async function (pronounCase, status) {
  current(this);
  await actOrExplain('set the status of the case to', status, async () => {
    const c = cell(this, 'status');
    const pencil = c.locator('.inline-edit-link');
    // The pencil shows while the pointer is on the field, once the field is drawn again after a change.
    const offered = await waitForValue(async () => { await this.page.mouse.move(0, 0); await c.hover(); return pencil.isVisible(); }, (v) => v, budget(this));
    if (!offered.ok) throw new Error('the status offers no change (the user may not change the case)');
    await pencil.click();
    await pickOption(this, c, status);
    await c.locator('.inline-save-link').click();
    const done = await waitForValue(() => shown(this, 'status'), (v) => exactly(status).test(v), budget(this));
    if (!done.ok) throw new Error(`the status shows "${done.value}"`);
  }, 'The status field changes in place: its pencil, the list of the statuses, and its tick.');
});

/**
 * Assign the case on screen to a user by the name the site shows (its Edit, the Assigned User box, Save), or to nobody
 * ("nobody").
 *
 * Example #1: When I assign the case to "Owner Test"
 * Example #2: When I assign the case to "Developer Test"
 * Example #3: And we assign the case to "nobody"
 * Example #4: When I assign the case to "Owner Test"
 * Example #5: When assign the case to "Developer Test"
 *
 */
When(/^(I |we )*assign the case to "([^"]*)"$/, async function (pronounCase, who) {
  current(this);
  await actOrExplain('assign the case to', who, () => editAndSave(this, async () => {
    const c = cell(this, 'assignedUser');
    if (/^nobody$/i.test(who)) {
      const clear = c.locator('button[data-action="clearLink"]');
      await clear.waitFor({ state: 'visible', timeout: budget(this) });
      await clear.click();
      return;
    }
    const input = c.locator('input[data-name="assignedUserName"]');
    const editable = await input.waitFor({ state: 'visible', timeout: budget(this) }).then(() => true).catch(() => false);
    if (!editable) throw new Error('the Assigned User field cannot be changed (the user may not assign)');
    await pickSuggestion(this, input, who);
  }), 'The case\'s Edit, then Assigned User: type a name and pick it among the users the session may assign to.');
});

/**
 * Put the case on screen in teams, by their names, instead of the teams it is in (its Edit, the Teams box, Save).
 *
 * Example #1: When I set the teams of the case to "Sales"
 * Example #2: When I set the teams of the case to "Support, Sales"
 * Example #3: And we set the teams of the case to "Support"
 * Example #4: When I set the teams of the case to "Sales"
 * Example #5: When set the teams of the case to "Support"
 *
 */
When(/^(I |we )*set the teams of the case to "([^"]*)"$/, async function (pronounCase, list) {
  current(this);
  const wanted = list.split(',').map(tidy).filter(Boolean);
  await actOrExplain('set the teams of the case to', list, () => editAndSave(this, async () => {
    const c = cell(this, 'teams');
    await c.locator('.add-team input').first().waitFor({ state: 'visible', timeout: budget(this) });
    for (;;) {
      const x = c.locator('.link-container a[data-action="clearLink"]').first();
      if (!(await x.count())) break;
      await x.click();
    }
    for (const team of wanted) await pickSuggestion(this, c.locator('.add-team input').first(), team);
  }), 'The case\'s Edit, then Teams: a user picks among the teams it is in (an administrator, any team).');
});

/**
 * Assert the status of the case on screen.
 *
 * Example #1: Then the status of the case should be "New"
 * Example #2: Then the status of the case should be "Pending"
 * Example #3: And the status of the case should be "Assigned"
 * Example #4: Then the status of the case should be "Closed"
 * Example #5: Then the status of the case should be "Pending"
 *
 */
Then(/^the status of the case should be "([^"]*)"$/, async function (status) {
  current(this);
  const result = await waitForValue(() => shown(this, 'status'), (v) => exactly(status).test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the case to be "${status}", but it is "${result.value || 'not shown'}".`, hint: 'The case\'s Status field shows its status.' });
});

/**
 * Assert who the case on screen is assigned to (the name the site shows), or that nobody is.
 *
 * Example #1: Then the case should be assigned to "Owner Test"
 * Example #2: Then the case should be assigned to "Developer Test"
 * Example #3: And the case should not be assigned
 * Example #4: Then the case should be assigned to "Sales Test"
 * Example #5: Then the case should not be assigned
 *
 */
Then(/^the case should (?:be assigned to "([^"]*)"|not be assigned)$/, async function (who) {
  current(this);
  const test = (v) => (who ? exactly(who).test(v) : /^(None)?$/i.test(v));
  const result = await waitForValue(() => shown(this, 'assignedUser'), test, budget(this));
  if (!result.ok) {
    throw friendly({ message: who ? `Expected the case to be assigned to ${who}, but it is "${result.value || 'nobody'}".` : `Expected nobody to be assigned the case, but it is ${result.value}.`, hint: 'The case\'s Assigned User field shows its assignee ("None" for nobody).' });
  }
});

/**
 * Assert the case on screen is in a team, or is not.
 *
 * Example #1: Then the case should be in the team "Support"
 * Example #2: Then the case should be in the team "Sales"
 * Example #3: And the case should not be in the team "Support"
 * Example #4: Then the case should be in the team "Support"
 * Example #5: But the case should not be in the team "Sales"
 *
 */
Then(/^the case should( not)? be in the team "([^"]*)"$/, async function (notCase, team) {
  current(this);
  const has = (v) => v.split(/\s*,\s*|\s{2,}|\n/).map(tidy).includes(team) || new RegExp(`(^|\\s)${team.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(v);
  const result = await waitForValue(async () => tidy((await cell(this, 'teams').locator('.field').innerText().catch(() => ''))), (v) => has(v) === !notCase, budget(this));
  if (!result.ok) throw friendly({ message: notCase ? `Expected the case not to be in the team ${team}, but it is (${result.value}).` : `Expected the case to be in the team ${team}, but its teams are "${result.value || 'none'}".`, hint: 'The case\'s Teams field lists its teams.' });
});

/**
 * Assert the stream of the case on screen shows a post that holds the text, by the user of that name.
 *
 * Example #1: Then the case should show the post "Checked on the test site" by "Developer Test"
 * Example #2: Then the case should show the post "The session cookie is set too late." by "Owner Test"
 * Example #3: And the case should show the post "Reproduced on the test site." by "Developer Test"
 * Example #4: Then the case should show the post "Waiting for the customer" by "Viewer Test"
 * Example #5: Then the case should show the post "Fixed in the upload settings." by "Developer Test"
 *
 */
Then(/^the case should show the post "([^"]*)" by "([^"]*)"$/, async function (text, who) {
  current(this);
  const result = await waitForStream(this, (e) => e.startsWith(who + ' ') && e.includes(text));
  if (!result.ok) throw friendly({ message: `Expected the case's stream to show the post "${text}" by ${who}, but it shows ${(result.value || []).slice(0, 6).map((e) => `"${e.slice(0, 60)}"`).join(', ') || 'nothing'}.`, hint: 'The stream shows the posts and the changes of the case, newest first, each with its author\'s name.' });
});

/**
 * Assert the stream of the case on screen shows a change of its status to a value, by the user of that name.
 *
 * Example #1: Then the case should show the status change to "Pending" by "Developer Test"
 * Example #2: Then the case should show the status change to "Closed" by "Developer Test"
 * Example #3: And the case should show the status change to "Assigned" by "Owner Test"
 * Example #4: Then the case should show the status change to "Pending" by "Owner Test"
 * Example #5: Then the case should show the status change to "Closed" by "Developer Test"
 *
 */
Then(/^the case should show the status change to "([^"]*)" by "([^"]*)"$/, async function (status, who) {
  current(this);
  const re = new RegExp(`^${who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} updated this case ${status.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  const result = await waitForStream(this, (e) => re.test(e));
  if (!result.ok) throw friendly({ message: `Expected the case's stream to show ${who} changing its status to ${status}, but it shows ${(result.value || []).slice(0, 6).map((e) => `"${e.slice(0, 60)}"`).join(', ') || 'nothing'}.`, hint: 'A change of status shows on the stream as "<name> updated this case <status>".' });
});

/**
 * Assert the session may not change the case on screen: the case offers no Edit and its fields no change in place.
 * The stream's post box may still be there (a user who reads a case may post on its stream).
 *
 * Example #1: Then I should not be able to change the case
 * Example #2: Then we should not be able to change the case
 * Example #3: And I should not be able to change the case
 * Example #4: But I should not be able to change the case
 * Example #5: Then should not be able to change the case
 *
 */
Then(/^(I |we )*should not be able to change the case$/, async function (pronounCase) {
  current(this);
  await waitForRecord(this);
  const edit = await this.page.locator('.detail-button-container button[data-action="edit"]:visible').count();
  await this.page.mouse.move(0, 0);
  await cell(this, 'status').hover();
  const pencil = await cell(this, 'status').locator('.inline-edit-link:visible').count();
  if (edit || pencil) throw friendly({ message: `Expected the case to offer no change, but it offers ${edit ? 'its Edit' : ''}${edit && pencil ? ' and ' : ''}${pencil ? 'a change of its status in place' : ''}.`, hint: 'A user whose role reads cases without editing them sees no Edit and no pencil on the fields.' });
});

/**
 * Open a case by its name (found by the managing user) and assert that the site refuses it to the session: its page
 * "403 You don't have access to this area.". The browser's console logs the site's refusal of that case's address (a
 * 403, and the site's own report of it): this step lets through exactly those lines, logged while it opened that case,
 * and nothing else.
 *
 * Example #1: Then I should be refused the case "The release checklist of the site"
 * Example #2: Then we should be refused the case "Webship test sales"
 * Example #3: And I should be refused the case "The release checklist of the site"
 * Example #4: But I should be refused the case "Exported reports have no date"
 * Example #5: Then should be refused the case "The release checklist of the site"
 *
 */
Then(/^(I |we )*should be refused the case "([^"]*)"$/, async function (pronounCase, name) {
  const c = await caseNamed(this, name);
  const mark = consoleMark(this);
  await showCase(this, c);
  const read = async () => tidy(await this.page.locator('body').innerText().catch(() => ''));
  const result = await waitForValue(read, (v) => /You don't have access to this area/i.test(v) || /\b403\b/.test(v), budget(this));
  if (!result.ok || !/You don't have access to this area/i.test(result.value)) {
    throw friendly({ message: `Expected the case #${c.number} ("${name}") to be refused, but the page is "${await pageTitle(this)}".`, hint: 'The site refuses a case of a team the user is not in: "403 You don\'t have access to this area.".' });
  }
  // The refusal's own lines: the 403 of this case's address, the site's report of it, and the request it leaves
  // unhandled (an uncaught error whose message is the site's request object, one letter, with no address of its own):
  // that one only when this case's 403 was logged in the same step.
  const own = new RegExp(`/api/v1/Case/${c.id}(?:[/?#].*)?$`);
  const lines = (this._jsErrors || []).slice(mark);
  const refused = lines.some((l) => /^Failed to load resource: the server responded with a status of 403\b/.test(l.message) && own.test(l.url || ''));
  if (refused) {
    allowConsole(this, mark, [
      (l) => /^Failed to load resource: the server responded with a status of 403\b/.test(l.message) && own.test(l.url || ''),
      (l) => l.type === 'console.error' && /^Server side error 403: No 'read' access\.?$/.test(l.message) && /\/client\/lib\/espo[\w.-]*\.js/.test(l.url || ''),
      (l) => (l.type === 'pageerror' || (l.type === 'console.error' && /\/client\/lib\/espo[\w.-]*\.js/.test(l.url || ''))) && /^[A-Za-z]$/.test(l.message),
    ]);
  }
});

// ---------------------------------------------------------------------------
// After a scenario
// ---------------------------------------------------------------------------

// The cases a scenario made, removed by the managing user through the site's API. A failure to remove one is reported
// but does not fail the scenario; the Workspace's --tidy removes what is left (and what the site keeps of a removed
// case).
After(async function () {
  const made = this.espocrm && this.espocrm.made;
  if (!made || !made.size) return;
  for (const name of made) {
    try { await removeCases(this, name); } catch (err) { console.warn(`The case "${name}" a scenario made could not be removed: ${err.message}`); }
  }
  made.clear();
});

AfterAll(async function () {
  await disposeApi();
});

