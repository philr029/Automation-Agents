import XCTest

/// End-to-end checks that run the real app in the iOS Simulator.
/// Each test starts from a clean install state (see `-uitest-reset` in AppModel).
final class HorizonUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    private func launch(skipOnboarding: Bool = true) {
        app.launchArguments = ["-uitest-reset"] + (skipOnboarding ? ["-uitest-skip-onboarding"] : [])
        app.launch()
    }

    private func snap(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func tab(_ name: String) -> XCUIElement { app.tabBars.buttons[name] }

    private func openWallpaperOfTheDay() {
        let hero = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Wallpaper of the day'")).firstMatch
        XCTAssertTrue(hero.waitForExistence(timeout: 15), "Discover should show the wallpaper of the day")
        hero.tap()
        XCTAssertTrue(app.buttons["Favourite"].waitForExistence(timeout: 10), "The viewer should open")
    }

    func test01OnboardingLeadsToDiscover() {
        launch(skipOnboarding: false)
        let next = app.buttons["Continue"]
        XCTAssertTrue(next.waitForExistence(timeout: 20), "Onboarding should appear on first launch")
        snap("01-onboarding-welcome")
        for step in 2...5 {
            next.tap()
            if step < 5 { XCTAssertTrue(next.waitForExistence(timeout: 5)) }
            snap("01-onboarding-step-\(step)")
        }
        let start = app.buttons["Start exploring"]
        XCTAssertTrue(start.waitForExistence(timeout: 5))
        start.tap()
        XCTAssertTrue(tab("Discover").waitForExistence(timeout: 10), "Finishing onboarding should show the main tabs")
        snap("01-discover-after-onboarding")
    }

    func test02DiscoverViewerAndFavourite() {
        launch()
        XCTAssertTrue(tab("Discover").waitForExistence(timeout: 20))
        snap("02-discover")
        openWallpaperOfTheDay()
        snap("02-viewer")
        app.buttons["Favourite"].tap()
        app.buttons["Details"].tap()
        XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: 5), "Details sheet should open")
        snap("02-details")
        app.buttons["Done"].tap()
        app.buttons["Close"].tap()

        tab("Library").tap()
        XCTAssertTrue(app.navigationBars["Library"].waitForExistence(timeout: 5))
        let favourite = app.buttons.matching(NSPredicate(format: "label CONTAINS ', favourite'")).firstMatch
        XCTAssertTrue(favourite.waitForExistence(timeout: 5), "The favourited wallpaper should be listed in the Library")
        snap("02-library-favourites")
    }

    func test03PreviewStudioIsLabelledSimulated() {
        launch()
        openWallpaperOfTheDay()
        app.buttons["Preview on devices"].tap()
        XCTAssertTrue(app.navigationBars["Preview Studio"].waitForExistence(timeout: 5))
        let simulated = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Simulated'")).firstMatch
        XCTAssertTrue(simulated.waitForExistence(timeout: 5), "Device previews must be labelled as simulated")
        snap("03-preview-studio")
        app.buttons["How to set this wallpaper"].tap()
        XCTAssertTrue(app.navigationBars["Set as wallpaper"].waitForExistence(timeout: 5))
        snap("03-how-to-set")
    }

    func test04EditorOpensAndUndoStartsDisabled() {
        launch()
        openWallpaperOfTheDay()
        app.buttons["Edit"].tap()
        XCTAssertTrue(app.navigationBars["Edit"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Undo"].isEnabled, "Nothing to undo before any edit")
        snap("04-editor")
        app.buttons["Rotate"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Undo"].isEnabled, "Rotating should be undoable")
        snap("04-editor-rotated")
    }

    /// The simulator sometimes drops keystrokes on a busy runner. Type what is still
    /// missing, without tapping the field again: if the app had dropped keyboard
    /// focus, the retry fails rather than hiding it.
    private func type(_ text: String, into field: XCUIElement) {
        for _ in 0..<4 {
            // An empty search field reports its placeholder as its value.
            var current = (field.value as? String) ?? ""
            if current == field.placeholderValue { current = "" }
            guard current != text, text.hasPrefix(current) else { break }
            field.typeText(String(text.dropFirst(current.count)))
            _ = XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", text), object: field)], timeout: 3)
        }
    }

    func test05ExploreSearch() {
        launch()
        XCTAssertTrue(tab("Explore").waitForExistence(timeout: 20))
        tab("Explore").tap()
        XCTAssertTrue(app.navigationBars["Explore"].waitForExistence(timeout: 5))
        snap("05-explore")
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        type("ocean", into: field)
        let count = app.staticTexts.matching(NSPredicate(format: "label MATCHES '[0-9]+ wallpapers?'")).firstMatch
        XCTAssertTrue(count.waitForExistence(timeout: 20), "Results should appear while typing 'ocean'")
        // Captured before the assertion so a failure on a slow runner still leaves evidence.
        snap("05-explore-typed")
        XCTAssertEqual(field.value as? String, "ocean", "The whole query should have been typed")
        let anyCard = app.buttons.matching(NSPredicate(format: "label CONTAINS ', Oceans'")).firstMatch
        XCTAssertTrue(anyCard.waitForExistence(timeout: 20), "Searching for 'ocean' should return ocean wallpapers")
        snap("05-explore-search-ocean")
        type("oceanzzzqqq", into: field)
        XCTAssertTrue(app.staticTexts["No wallpapers found"].waitForExistence(timeout: 20), "A nonsense query should show the empty state")
        snap("05-explore-empty")
    }

    func test06AIStudioIsHonestDemoMode() {
        launch()
        XCTAssertTrue(tab("Create").waitForExistence(timeout: 20))
        tab("Create").tap()
        XCTAssertTrue(app.staticTexts["Demo mode"].waitForExistence(timeout: 5), "Without a backend the screen must say it is a demo")
        let generate = app.buttons["Generation unavailable in demo mode"]
        XCTAssertTrue(generate.waitForExistence(timeout: 5))
        XCTAssertFalse(generate.isEnabled, "Demo mode must not offer generation")
        snap("06-ai-studio-demo")
    }

    func test07SettingsAndThemes() {
        launch()
        let settings = app.buttons["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 20))
        settings.tap()
        XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
        snap("07-settings")
        let themes = app.buttons.matching(NSPredicate(format: "label ENDSWITH ' theme'"))
        XCTAssertEqual(themes.count, 9, "All nine themes should be offered")
        themes.element(boundBy: 3).tap()
        snap("07-settings-theme-changed")
        app.buttons["Done"].tap()
        XCTAssertTrue(tab("Discover").waitForExistence(timeout: 5))
        snap("07-discover-new-theme")
    }

    func test08SaveToPhotos() {
        launch()
        openWallpaperOfTheDay()
        app.buttons["Save to Photos"].tap()
        // The system asks once for add-only access to Photos.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for label in ["Allow", "OK", "Allow Full Access"] {
            let button = springboard.buttons[label]
            if button.waitForExistence(timeout: 4) { button.tap(); break }
        }
        sleep(2)
        snap("08-after-save")
        XCTAssertEqual(app.state, .runningForeground, "Saving must not crash the app")
    }
}
