'use strict';

// Session step definitions: logging in with the users registry, the login form and its refusal, logging out, and who
// the session is.
//
// The other step files: espocrm-cases.steps.js (test content, a new case, one case and what a person does on it, what
// a user may not see or do) and espocrm-lists.steps.js (the case list, its filters and its search).

const { Given, When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const {
  budget, tidy, open, waitForValue, resolveUser, whoAmI, isAccount, dropSession, submitLogin, signInAs, siteRoot,
  consoleMark, allowConsole,
} = require('./espocrm-helpers');

/**
 * Log in with an account of the users registry in cucumber.js (`worldParameters.users`), by its handle, and make sure
 * the session is that account's: through the login form, unless the session already is.
 *
 * Example #1: Given I am a logged in user with the "developer" user
 * Example #2: Given I am a logged in user with the "owner" user
 * Example #3: Given we are a logged in user with the "sales" user
 * Example #4: And I am a logged in user with the "viewer" user
 * Example #5: When I am a logged in user with the "owner" user
 *
 */
Given(/^(I am|we are) a logged in user with the "([^"]*)" user$/, async function (pronounCase, handle) {
  await signInAs(this, handle);
});

/**
 * Log in through the form with the user name and the password of an account of the users registry, and assert nothing:
 * the step to use when the scenario is about the login itself.
 *
 * Example #1: When I log in with the "developer" user
 * Example #2: When I log in with the "owner" user
 * Example #3: When we log in with the "sales" user
 * Example #4: And I log in with the "viewer" user
 * Example #5: When log in with the "owner" user
 *
 */
When(/^(I |we )*log in with the "([^"]*)" user$/, async function (pronounCase, handle) {
  const user = resolveUser(this, handle);
  await dropSession(this);
  await submitLogin(this, user.username, user.password);
});

/**
 * Fill in the login form with a user name and a password as typed in the step, and submit it. It asserts nothing.
 *
 * Example #1: When I log in as "developer" with the password "not-the-right-password"
 * Example #2: When I log in as "nobody" with the password "whatever"
 * Example #3: When we log in as "sales" with the password "wrong"
 * Example #4: And I log in as "owner" with the password "wrong-password"
 * Example #5: When log in as "developer" with the password "x"
 *
 */
When(/^(I |we )*log in as "([^"]*)" with the password "([^"]*)"$/, async function (pronounCase, username, password) {
  await dropSession(this);
  this.espocrm = Object.assign(this.espocrm || {}, { loginMark: consoleMark(this) });
  await submitLogin(this, username, password);
});

/**
 * Forget the browser's session: a visitor.
 *
 * Example #1: Given I am not logged in
 * Example #2: Given we are not logged in
 * Example #3: And I am not logged in
 * Example #4: When I am not logged in
 * Example #5: Given I am not logged in
 *
 */
Given(/^(I am|we are) not logged in$/, async function (pronounCase) {
  await dropSession(this);
});

/**
 * Log out through the site (the menu's "Log Out"), and wait until the session is a visitor's.
 *
 * Example #1: When I log out
 * Example #2: When we log out
 * Example #3: And I log out
 * Example #4: Then I log out
 * Example #5: When log out
 *
 */
When(/^(I |we )*log out$/, async function (pronounCase) {
  if (!(await whoAmI(this))) return;
  if (!this.page.url().startsWith(siteRoot(this))) await open(this, '#');
  await this.page.locator('#nav-menu-dropdown').waitFor({ state: 'visible', timeout: budget(this) });
  await this.page.locator('#nav-menu-dropdown').click();
  await this.page.locator('#navbar a[data-name="logout"]').click();
  await this.page.locator('#field-userName').waitFor({ state: 'visible', timeout: budget(this) }).catch(() => {});
  const result = await waitForValue(() => whoAmI(this), (w) => !w, budget(this));
  if (!result.ok) throw friendly({ message: 'Logged out, but the session is still an account\'s.', hint: 'The menu (the three dots at the top right) has "Log Out".' });
});

/**
 * Assert who the session is: an account's full name, or a handle of the users registry.
 *
 * Example #1: Then I should be logged in as "Developer Test"
 * Example #2: Then I should be logged in as "owner"
 * Example #3: And I should be logged in as "Viewer Test"
 * Example #4: Then we should be logged in as "sales"
 * Example #5: Then should be logged in as "Owner Test"
 *
 */
Then(/^(I |we )*should be logged in as "([^"]*)"$/, async function (pronounCase, who) {
  const users = (this.parameters && this.parameters.users) || {};
  const user = users[who] ? resolveUser(this, who) : { name: who, username: who };
  const result = await waitForValue(() => whoAmI(this), (name) => isAccount(name, user), budget(this));
  if (!result.ok) {
    throw friendly({
      message: result.value ? `Expected the session to be "${who}", but it is "${result.value}".` : `Expected the session to be "${who}", but nobody is logged in.`,
      hint: 'The menu shows the user\'s full name ("Developer Test").',
    });
  }
});

/**
 * Assert that nobody is logged in.
 *
 * Example #1: Then I should not be logged in
 * Example #2: Then we should not be logged in
 * Example #3: And I should not be logged in
 * Example #4: But I should not be logged in
 * Example #5: Then should not be logged in
 *
 */
Then(/^(I |we )*should not be logged in$/, async function (pronounCase) {
  const result = await waitForValue(() => whoAmI(this), (w) => !w, budget(this));
  if (!result.ok) throw friendly({ message: `Expected nobody to be logged in, but the session is "${result.value}"'s.`, hint: 'Use Given I am not logged in, or log out first.' });
});

/**
 * Assert that the login just submitted was refused with a message ("Wrong username/password"). The site logs its
 * refusal of the login's request in the browser's console (a 401): this step lets through exactly that line, logged
 * since the login was submitted, and nothing else.
 *
 * Example #1: Then the login should be refused with "Wrong username/password"
 * Example #2: Then the login should be refused with "Wrong"
 * Example #3: And the login should be refused with "Wrong username/password"
 * Example #4: Then the login should be refused with "username/password"
 * Example #5: Then the login should be refused with "Wrong username/password"
 *
 */
Then(/^the login should be refused with "([^"]*)"$/, async function (text) {
  const read = async () => tidy(await this.page.locator('.alert-danger').allInnerTexts().then((t) => t.join(' ')).catch(() => ''));
  const result = await waitForValue(read, (v) => v.toLowerCase().includes(text.toLowerCase()), budget(this));
  if (!result.ok || (await this.page.locator('#field-userName').count()) === 0) {
    throw friendly({
      message: `Expected the login to be refused with "${text}", but the page does not say so (${result.value ? `it says "${result.value}"` : this.page.url()}).`,
      hint: 'Use it right after "I log in as … with the password …". A login that worked shows no refusal.',
    });
  }
  const mark = (this.espocrm && this.espocrm.loginMark) || 0;
  allowConsole(this, mark, [
    (l) => /^Failed to load resource: the server responded with a status of 401\b/.test(l.message) && /\/api\/v1\/App\/user(?:[?#].*)?$/.test(l.url || ''),
  ]);
});
