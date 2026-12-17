<p align="center"><img src="https://raw.githubusercontent.com/webship/espocrm-steps/2.0.x/assets/logo.png" alt="EspoCRM logo" width="240"></p>

# espocrm-steps

[![Test](https://github.com/webship/espocrm-steps/actions/workflows/test.yml/badge.svg)](https://github.com/webship/espocrm-steps/actions/workflows/test.yml)

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship-js/espocrm-steps) · [GitHub](https://github.com/webship/espocrm-steps) · [Issues](https://github.com/webship/espocrm-steps/issues) · [Releases](https://github.com/webship/espocrm-steps/releases) · [Docs](https://webship.co/docs/webship-js/2.0.x/espocrm-step-definitions) · [Webship-js](https://webship.co/docs/webship-js/2.0.x)
<!-- links:end -->

Cucumber step definitions for testing EspoCRM, the open-source CRM, with
[webship-js](https://webship.co/docs/webship-js/2.0.x), a BDD browser automation harness built on Playwright and
Cucumber-js. The pack covers the cases of a CRM:

- **logging in and out**: a user of the users registry by its handle (EspoCRM logs in with the user name), the login
  form, a refused login, who the session is, logging out;
- **a new case**: the site's own form (Cases, Create);
- **one case**: a post on its stream, its status, its assignee and its teams, each through EspoCRM's own fields; and
  what its page shows: its status, its assignee, its teams, its stream's posts and its changes of status;
- **the case list**: all the cases, the open ones, the closed ones, and the search;
- **what a user may not see or do**: a case of a team the user is not in ("You don't have access to this area."), and a
  case a user whose role only reads cases may not change.

The steps make and remove their test content through EspoCRM's own REST API, as the managing user (an administrator of
the site): a case made in a team, removed after the scenario. The steps also find the cases they name that way. The
Webship Workspace's `cmd-tools-espocrm-cli.sh <site> --tidy`, or the build script's `TIDY_ONLY=1`, removes what a
stopped run left, for good.

No step phrase names the platform: a scenario reads `When I post "…" on the case` and
`Then I should be refused the case "…"`.

CI builds a real EspoCRM site with [DDEV](https://ddev.com) on the runner (EspoCRM 10.1.5 from its release archive,
checked against a pinned sha256, installed by EspoCRM's own installer, on Apache, PHP 8.3 and MariaDB 11.4, with the
teams, roles and users of the suite and the sample cases). It runs the whole suite against it twice on every push and
pull request, removes what each run left and checks the site then holds what it held before, then runs the assertions
that must fail; see [The test site](#the-test-site) and [`.github/workflows/test.yml`](.github/workflows/test.yml).

## Logging in first

Every scenario starts by logging in, so these are the steps to know first:

| Step | What it does |
| --- | --- |
| `Given I am a logged in user with the "developer" user` | Logs in as an account of the users registry, by its handle, through the login form unless the session already is that account's |
| `When I log in with the "developer" user` | Fills and submits the login form with the account's user name and password, and asserts nothing: for scenarios about the login itself |
| `When I log in as "developer" with the password "wrong"` | The login form, with a user name and a password as typed |
| `Given I am not logged in` | The browser forgets its session |
| `When I log out` | Logs out through the menu's "Log Out", and waits until the session is a visitor's |
| `Then I should be logged in as "Developer Test"` | The session is the account's: its full name, or a handle |
| `Then I should not be logged in` | The session is a visitor's |
| `Then the login should be refused with "Wrong username/password"` | The login was refused with that message |

```gherkin
Scenario: A user logs in through the form and out again
  Given I am not logged in
  When I log in with the "developer" user
  Then I should be logged in as "Developer Test"
  When I log out
  Then I should not be logged in
```

## From nothing to a green run

What the machine needs: Docker, [DDEV](https://ddev.com), curl, python3, and Node.js 24 or later with npm. EspoCRM and
its database run in DDEV's containers.

**1. The site.** The pack's own build script (the one CI runs) makes the site in a DDEV project: EspoCRM 10.1.5 from its
release archive (sha256 `51e07fbe89d1…`), EspoCRM's own installer, the teams Support and Sales, the roles "Case agent"
and "Case viewer", the four accounts of [Test users](#test-users) and the sample cases (see
[The test site](#the-test-site)).

```bash
git clone https://github.com/webship/espocrm-steps.git
SITE_DIR="$PWD/espocrm-site" espocrm-steps/.github/scripts/build-ddev-site.sh
```

The site answers at `https://espocrmsteps.ddev.site`. In the [Webship Workspace](https://github.com/webship/workspace)
(container-based, DDEV by default), its EspoCRM plugin builds the same site in a sites folder, on DDEV, Docker Compose,
Podman or Kubernetes, and wires this pack into the testing setup of the site:

```bash
bash core/scripts/plugins.sh --require @webship.co/workspace-espocrm
bash core/scripts/plugins.sh --activate espocrm --with-needs
bash core/scripts/plugins.sh --install espocrm --with-needs
bash dev/cmd-espocrm-project.sh crm --install --add-users --sample-content
bash dev/cmd-tools-testing.sh crm --run
```

**2. A test project.**

```bash
mkdir crm-tests && cd crm-tests
npm init -y
npm install --save-dev webship-js @webship-js/espocrm-steps
npx init-webship-js
```

**3. `cucumber.js`.** Add the pack's step definitions after webship-js's own, and give the world its parameters:

```javascript
require: [
  'node_modules/webship-js/tests/step-definitions/**/*.js',
  'node_modules/@webship-js/espocrm-steps/tests/step-definitions/**/*.js',
],
tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',
worldParameters: {
  launchUrl: process.env.LAUNCH_URL || 'https://espocrmsteps.ddev.site',
  // The user that makes and removes test content through the site's API: an administrator.
  manager: process.env.MANAGER || 'owner',
  // The team a case is made in when a step names none.
  team: process.env.TEAM || 'Support',
  users: {
    owner: { username: 'owner', password: process.env.ESPOCRM_OWNER_PASSWORD, name: 'Owner Test' },
    developer: { username: 'developer', password: process.env.ESPOCRM_DEVELOPER_PASSWORD, name: 'Developer Test' },
    sales: { username: 'sales', password: process.env.ESPOCRM_SALES_PASSWORD, name: 'Sales Test' },
    viewer: { username: 'viewer', password: process.env.ESPOCRM_VIEWER_PASSWORD, name: 'Viewer Test' },
  },
  javascript: { mode: process.env.WEBSHIP_JS_ERROR_MODE || 'fail', levels: ['error'], beforeScenario: false, afterScenario: true },
  // … webship-js's own parameters (minWaitTime, screenshot …)
},
```

This repository's own [`cucumber.js`](cucumber.js) is a whole example.

**4. Run.**

```bash
npx cucumber-js                                    # every feature
npx cucumber-js tests/features/cases.feature       # one feature
CUCUMBER_TAGS=@permissions npx cucumber-js         # one tag
```

## Install

```bash
npm install --save-dev webship-js @webship-js/espocrm-steps
```

Then add its steps to `cucumber.js`, after those of webship-js, as in [From nothing to a green run](#from-nothing-to-a-green-run).

In the [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x) (container-based, DDEV by default), the [`@webship.co/workspace-espocrm`](https://webship.co/docs/webship-workspace/1.0.x/plugins/espocrm) plugin builds a site and wires this pack into its tests: see [its Install section](https://github.com/webship/workspace-espocrm#install).

## Steps

### Test content

| Step | What it does |
| --- | --- |
| `Given there is a case "Webship test post"` | The managing user makes a case through the site's API: status New, nobody assigned, in the team of `cucumber.js` (`in the team "Sales"` for another). A case of the name a stopped run left goes first; it goes after the scenario |
| `Given there is no case "Webship test new"` | Removes any case of that name, as the managing user |

### A new case

| Step | What it does |
| --- | --- |
| `When I create a case "Webship test made"` | The site's form (Cases, Create), as the session's user: the name and, `with the description "…"`, a description. The site puts it in the maker's default team. It goes after the scenario |

### One case

| Step | What it does |
| --- | --- |
| `When I open the case "Exported reports have no date"` | Opens a case by its name |
| `When I post "…" on the case` | The stream's box ("Write your comment here") and Post |
| `When I set the status of the case to "Pending"` | The status field, changed in place: New, Assigned, Pending, Closed, Rejected, Duplicate |
| `When I assign the case to "Owner Test"` | Edit, then Assigned User: a user the session may assign to, by name, or `"nobody"` |
| `When I set the teams of the case to "Sales"` | Edit, then Teams: the teams instead of the ones it is in (a list: `"Support, Sales"`) |
| `Then the status of the case should be "New"` | Its status |
| `Then the case should be assigned to "Developer Test"` | Its assignee (`should not be assigned` for nobody) |
| `Then the case should be in the team "Support"` | One of its teams (`should not be in the team` for the opposite) |
| `Then the case should show the post "…" by "Owner Test"` | A post of its stream, by its author |
| `Then the case should show the status change to "Pending" by "Developer Test"` | A change of its status on its stream, by its author |

### The case list

| Step | What it does |
| --- | --- |
| `When I open the open cases` | The case list with its Open filter (`all the cases`, `the closed cases` for the others) and no search |
| `When I search the cases for "export"` | The list's search box, over all the cases the session may see |
| `Then the case list should show "…"` | A case of the list on screen, by its name (`should not show` for the opposite) |
| `Then the case list should be empty` | No case ("No Data") |

### What a user may not see or do

| Step | What it does |
| --- | --- |
| `Then I should be refused the case "…"` | The site refuses the case: "403 You don't have access to this area." for a user not in its teams |
| `Then I should not be able to change the case` | The case offers no Edit and its fields no change in place |

```gherkin
Scenario: A case of a team the user is not in
  Given I am a logged in user with the "developer" user
  Then I should be refused the case "The release checklist of the site"
```

## The browser's console

This pack's own suite runs in webship-js's `fail` mode: a JavaScript error or a console error fails the scenario. Two
refusals a suite asks for on purpose make the site log lines of its own, and the step that asserts each refusal lets
through exactly those lines, logged since that refusal began, and nothing else:

- **a refused login** (`Then the login should be refused with "…"`): the 401 of the site's request for its user
  (`/api/v1/App/user`);
- **a refused case** (`Then I should be refused the case "…"`): the 403 of that case's own address
  (`/api/v1/Case/<its id>`), the site's own report of it ("Server side error 403: No 'read' access."), and the request
  the site leaves unhandled (an uncaught error whose message is one letter, with no address of its own), the last only
  when that case's 403 was logged in the same step.

No scenario turns JavaScript errors off.

## Rules of a suite

- Log in by a handle of the users registry; never write a password into a feature.
- Never create or remove a user, a team or a role in a suite: they are configuration, made by the build of the site.
- Change only what the scenario made: a post, a status, an assignee and the teams go on a case of
  `Given there is a case "…"` or one the scenario created, which goes after it. The sample cases are read only.
- Name test content "Webship test …": the Workspace's `cmd-tools-espocrm-cli.sh <site> --tidy` (or the build script's
  `TIDY_ONLY=1`) removes it for good, with its stream.

## What EspoCRM does that a suite meets

- **A user whose role only reads cases may still post on their stream.** The role "Case viewer" reads Support's cases
  and their stream, without editing them; EspoCRM still lets it post on a case's stream. The pack asserts what EspoCRM
  does: the viewer may not change the case, and its post shows.
- **Assigning needs the role's own permission.** A role assigns cases only with its assignment permission ("team" for
  the case agents), and offers in the Assigned User box only the users it may read. With that permission, a new case is
  not assigned to its maker.
- **The case list remembers its filter and its search** in the browser, for the next user too: the list steps choose
  them every time.
- **The site is one page:** a change saves without a page load, and a field's pencil shows only while the pointer is on
  it. The steps wait for the record, the stream and the field they need.
- **Setting a user's password again ends that user's sessions**: the build sets a password only when it differs.

## Users and roles

The accounts this suite signs in as, each with a real role of EspoCRM (the build makes them with its own tools).

| User | Role in EspoCRM | What they can do |
| --- | --- | --- |
| `owner` | Administrator (type) | Everything |
| `developer` | Regular user, custom role Case agent (team Support) | Works Support cases |
| `sales` | Regular user, custom role Case agent (team Sales) | Works Sales records |
| `viewer` | Regular user, read-only role | Reads cases |

Roles as EspoCRM documents them: https://docs.espocrm.com/administration/users-management/

## Test users

The accounts the features log in as, each with the password `dD.123123ddd`:

| Handle | User name | Name | Role | Teams |
| --- | --- | --- | --- | --- |
| `owner` | `owner` | Owner Test | administrator | Support and Sales: the managing user |
| `developer` | `developer` | Developer Test | Case agent (creates, reads, edits its team's cases, assigns within its team) | Support |
| `sales` | `sales` | Sales Test | Case agent | Sales |
| `viewer` | `viewer` | Viewer Test | Case viewer (reads its team's cases and their stream, edits none) | Support |

## The test site

`.github/scripts/build-ddev-site.sh` builds it; `COUNTS_ONLY=1` makes it print what the site holds (cases, open cases,
posts, stream entries, users, API users, teams, roles, accounts), which CI compares before and after each run, and
`TIDY_ONLY=1` removes what a run left.

EspoCRM's install command line takes its answers on the command line, the administrator's password with them; the build
runs EspoCRM's own installer actions instead, in EspoCRM's order, with the answers in a file only its owner reads,
removed once read (`site/espocrm-install.php`).

The teams: Support (the default) and Sales. The account Webship Customer, in both. The sample cases:

- "The login page does not keep the user name": Support, Assigned to the developer, with the developer's and the
  owner's posts;
- "Exported reports have no date": Support, New, nobody assigned;
- "Attachments larger than 2 MB fail": Support, Closed, the developer's, with a post;
- "The upload error page has no way back": Support, Pending, the owner's;
- "The release checklist of the site": Sales, Assigned to the sales user.

The build makes them with EspoCRM's own application, in the web container (`site/espocrm-site.php`); the features read
them and never change them.

## The assertions that must fail

`tests/must-fail/` holds scenarios that assert something that is not true on the test site; `npm run test:must-fail`
runs them and checks that each fails at its last step with the message its description announces, and a hint. A step
that cannot fail proves nothing.

## Logo

The logo is EspoCRM's own, as its pages show it on a light background (`client/img/logo-light.svg` of EspoCRM's
release, drawn as a PNG). It names the platform the pack tests.

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## License

MIT (see `LICENSE`). EspoCRM itself is AGPL-3.0: the pack carries none of its code (the build fetches its release), and
EspoCRM's own tests were read for their flows only.
