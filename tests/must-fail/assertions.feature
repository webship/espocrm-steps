@must-fail
Feature: Assertions that must fail
  Each scenario asserts something that is not true on the test site: its last step must fail with the message its
  description announces, and a hint. The scenarios only read; tests/check-must-fail.js runs them.

  Scenario: A session that is not the account named
    Fails with: Expected the session to be "Owner Test", but it is "Developer Test".
    Given I am a logged in user with the "developer" user
    Then I should be logged in as "Owner Test"

  Scenario: A session when nobody is logged in
    Fails with: Expected the session to be "Developer Test", but nobody is logged in.
    Given I am not logged in
    Then I should be logged in as "Developer Test"

  Scenario: A logged in session is not a visitor's
    Fails with: Expected nobody to be logged in, but the session is "Developer Test"'s.
    Given I am a logged in user with the "developer" user
    Then I should not be logged in

  Scenario: A login that worked is not refused
    Fails with: Expected the login to be refused with "Wrong username/password", but the page does not say so
    Given I am not logged in
    When I log in with the "developer" user
    Then the login should be refused with "Wrong username/password"

  Scenario: A status the case is not in
    Fails with: Expected the case to be "Closed", but it is "Assigned".
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then the status of the case should be "Closed"

  Scenario: An assignee the case does not have
    Fails with: Expected the case to be assigned to Owner Test, but it is "Developer Test".
    Given I am a logged in user with the "owner" user
    When I open the case "The login page does not keep the user name"
    Then the case should be assigned to "Owner Test"

  Scenario: A case that is assigned
    Fails with: Expected nobody to be assigned the case, but it is Developer Test.
    Given I am a logged in user with the "owner" user
    When I open the case "The login page does not keep the user name"
    Then the case should not be assigned

  Scenario: A team the case is not in
    Fails with: Expected the case to be in the team Sales, but its teams are "Support".
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then the case should be in the team "Sales"

  Scenario: A post the stream does not hold
    Fails with: Expected the case's stream to show the post "Nobody wrote this" by Owner Test
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then the case should show the post "Nobody wrote this" by "Owner Test"

  Scenario: A status change the stream does not hold
    Fails with: Expected the case's stream to show Developer Test changing its status to Rejected
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then the case should show the status change to "Rejected" by "Developer Test"

  Scenario: A case the user may change
    Fails with: Expected the case to offer no change, but it offers its Edit
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then I should not be able to change the case

  Scenario: A case the user may open
    Fails with: Expected the case #
    Given I am a logged in user with the "developer" user
    Then I should be refused the case "Exported reports have no date"

  Scenario: A list that does not show a case
    Fails with: Expected the case list to show "The release checklist of the site", but it shows
    Given I am a logged in user with the "developer" user
    When I open the open cases
    Then the case list should show "The release checklist of the site"

  Scenario: A list that is not empty
    Fails with: Expected the case list to be empty, but it shows
    Given I am a logged in user with the "developer" user
    When I search the cases for "export"
    Then the case list should be empty

  Scenario: A case that is not there
    Fails with: There is no case "Webship nothing has this name" the managing user can find.
    Given I am a logged in user with the "developer" user
    When I open the case "Webship nothing has this name"
