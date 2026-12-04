@permissions
Feature: What each user may see and do
  A user sees the cases of the teams it is in and nothing else; a user whose role only reads cases changes none of them,
  and may still post on their stream; an administrator sees every team.

  Scenario: A case of a team the user is not in
    Given I am a logged in user with the "developer" user
    Then I should be refused the case "The release checklist of the site"
    Given I am a logged in user with the "sales" user
    Then I should be refused the case "Exported reports have no date"
    When I open the case "The release checklist of the site"
    Then the case should be assigned to "Sales Test"
    And the case should be in the team "Sales"

  Scenario: A user whose role only reads cases
    Given there is a case "Webship test viewer"
    And I am a logged in user with the "viewer" user
    When I open the case "Webship test viewer"
    Then I should not be able to change the case
    When I post "Seen it, nothing to change" on the case
    Then the case should show the post "Seen it, nothing to change" by "Viewer Test"

  Scenario: An administrator sees every team
    Given I am a logged in user with the "owner" user
    When I search the cases for "checklist"
    Then the case list should show "The release checklist of the site"
    When I open the case "Exported reports have no date"
    Then the status of the case should be "New"
