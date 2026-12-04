@cases
Feature: Working a case
  A user creates a case, posts on its stream, assigns it, takes it through its statuses, and moves it between teams.
  What a scenario makes goes after it.

  Scenario: A user creates a case
    Given there is no case "Webship test made"
    And I am a logged in user with the "developer" user
    When I create a case "Webship test made" with the description "The page title shows the old name."
    Then the status of the case should be "New"
    And the case should not be assigned
    And the case should be in the team "Support"

  Scenario: A developer works a case
    Given there is a case "Webship test work"
    And I am a logged in user with the "developer" user
    When I open the case "Webship test work"
    Then the case should not be assigned
    When I post "The form forgets the field" on the case
    Then the case should show the post "The form forgets the field" by "Developer Test"
    When I assign the case to "Developer Test"
    Then the case should be assigned to "Developer Test"
    When I set the status of the case to "Pending"
    Then the status of the case should be "Pending"
    And the case should show the status change to "Pending" by "Developer Test"
    When I set the status of the case to "Closed"
    Then the status of the case should be "Closed"

  Scenario: An owner moves a case to another team and gives it to someone there
    Given there is a case "Webship test owner"
    And I am a logged in user with the "owner" user
    When I open the case "Webship test owner"
    And I set the teams of the case to "Sales"
    Then the case should be in the team "Sales"
    And the case should not be in the team "Support"
    When I assign the case to "Sales Test"
    Then the case should be assigned to "Sales Test"
    When I assign the case to "nobody"
    Then the case should not be assigned

  Scenario: The sample case's stream, assignee, status and team
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then the status of the case should be "Assigned"
    And the case should be assigned to "Developer Test"
    And the case should be in the team "Support"
    And the case should show the post "Reproduced on the test site." by "Developer Test"
    And the case should show the post "The session cookie is set too late." by "Owner Test"
