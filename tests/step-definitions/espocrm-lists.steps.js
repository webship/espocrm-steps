'use strict';

// List step definitions: the case list, its filters (all, open, closed) and its search. The list shows the cases the
// session may see. The site remembers a list's filter and search in the browser: the steps choose them every time.

const { When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, tidy, open, waitForValue } = require('./espocrm-helpers');

const FILTERS = { all: '', open: 'open', closed: 'closed' };

/** The names of the cases the list on screen shows. */
async function rows(page) {
  return (await page.locator('.list-container table tbody tr.list-row td[data-name="name"]').allInnerTexts().catch(() => [])).map(tidy);
}

/** Do something on the list and wait for the site's answer to the list's request (the cases it shows). */
async function andTheList(world, action) {
  const page = world.page;
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/Case(?:\?|$)/.test(r.url()) && r.request().method() === 'GET', { timeout: budget(world) * 2 }).catch(() => {}),
    action(),
  ]);
}

/**
 * Open the case list with a filter and a search (none: ''), and wait for its answer. The site remembers the last filter
 * and search: the list's Reset clears them first.
 */
async function openList(world, filter, words) {
  const page = world.page;
  await open(world, '#Case');
  await page.locator('.search-container .filters-button').first().waitFor({ state: 'visible', timeout: budget(world) * 2 });
  const reset = page.locator('.search-container [data-action="reset"]').first();
  await reset.waitFor({ state: 'visible', timeout: budget(world) }).catch(() => {});
  if (await reset.isVisible().catch(() => false)) await andTheList(world, () => reset.click());
  const box = page.locator('input[data-name="textFilter"]').first();
  if ((await box.inputValue().catch(() => '')) !== '') {
    await box.fill('');
    await andTheList(world, () => box.press('Enter'));
  }
  if (FILTERS[filter]) {
    await page.locator('.search-container .filters-button').first().click();
    await andTheList(world, () => page.locator(`.search-container a[data-action="selectPreset"][data-name="${FILTERS[filter]}"]`).first().click());
  }
  if (words) {
    await box.fill(words);
    await andTheList(world, () => box.press('Enter'));
  }
  await waitForValue(async () => (await page.locator('.list-container').innerText().catch(() => '')).trim().length > 0, (v) => v, budget(world));
}

/**
 * Open the case list with one of its filters: all the cases, the open ones, or the closed ones.
 *
 * Example #1: When I open the open cases
 * Example #2: When I open the closed cases
 * Example #3: And we open all the cases
 * Example #4: Given I open the open cases
 * Example #5: When open all the cases
 *
 */
When(/^(I |we )*open (all the|the open|the closed) cases$/, async function (pronounCase, which) {
  const filter = which === 'all the' ? 'all' : which.replace(/^the /, '');
  await openList(this, filter, '');
});

/**
 * Search the cases with the case list's search box (all the cases the session may see).
 *
 * Example #1: When I search the cases for "export"
 * Example #2: When I search the cases for "user name"
 * Example #3: And we search the cases for "checklist"
 * Example #4: When I search the cases for "Webship nothing matches this"
 * Example #5: When search the cases for "upload"
 *
 */
When(/^(I |we )*search the cases for "([^"]*)"$/, async function (pronounCase, words) {
  await openList(this, 'all', words);
});

/**
 * Assert the case list on screen shows a case by its name, or does not.
 *
 * Example #1: Then the case list should show "Exported reports have no date"
 * Example #2: Then the case list should not show "The release checklist of the site"
 * Example #3: And the case list should show "Webship test list"
 * Example #4: But the case list should not show "Attachments larger than 2 MB fail"
 * Example #5: Then the case list should show "The login page does not keep the user name"
 *
 */
Then(/^the case list should( not)? show "([^"]*)"$/, async function (notCase, name) {
  const result = await waitForValue(() => rows(this.page), (list) => list.includes(name) === !notCase, budget(this));
  if (!result.ok) {
    const names = (result.value || []).map((r) => `"${r}"`);
    throw friendly({
      message: notCase ? `Expected the case list not to show "${name}", but it does.` : `Expected the case list to show "${name}", but it shows ${names.length ? names.join(', ') : 'no case'}.`,
      hint: 'The list shows the cases of the teams the session is in; the open filter leaves out Closed, Rejected and Duplicate, the closed filter shows only those.',
    });
  }
});

/**
 * Assert the case list on screen has no case ("No Data").
 *
 * Example #1: Then the case list should be empty
 * Example #2: And the case list should be empty
 * Example #3: Then the case list should be empty
 * Example #4: But the case list should be empty
 * Example #5: Then the case list should be empty
 *
 */
Then(/^the case list should be empty$/, async function () {
  const result = await waitForValue(() => rows(this.page), (list) => list.length === 0, budget(this));
  if (!result.ok) throw friendly({ message: `Expected the case list to be empty, but it shows ${result.value.map((r) => `"${r}"`).join(', ')}.`, hint: 'An empty list says "No Data".' });
  const said = tidy(await this.page.locator('.list-container').innerText().catch(() => ''));
  if (!/No Data/i.test(said)) throw friendly({ message: 'The list has no row, but it does not say "No Data".', hint: 'Open the case list or search it first.' });
});
