@lists
Feature: The case list, its filters and its search
  The case list shows the cases of the teams a user is in; its filters show the open or the closed ones, and its search
  finds a case by its words.

  Scenario: The open cases show a new case, and the closed ones once it is closed
    Given there is a case "Webship test list"
    And I am a logged in user with the "developer" user
    When I open the open cases
    Then the case list should show "Webship test list"
    And the case list should show "Exported reports have no date"
    And the case list should not show "Attachments larger than 2 MB fail"
    And the case list should not show "The release checklist of the site"
    When I open the case "Webship test list"
    And I set the status of the case to "Closed"
    And I open the open cases
    Then the case list should not show "Webship test list"
    When I open the closed cases
    Then the case list should show "Webship test list"
    And the case list should show "Attachments larger than 2 MB fail"

  Scenario: A search finds the cases of the user's teams
    Given I am a logged in user with the "developer" user
    When I search the cases for "export"
    Then the case list should show "Exported reports have no date"
    When I search the cases for "checklist"
    Then the case list should not show "The release checklist of the site"
    When I search the cases for "Webship nothing matches this"
    Then the case list should be empty
    When I open all the cases
    Then the case list should show "The upload error page has no way back"
