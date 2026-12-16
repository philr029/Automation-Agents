import XCTest

/// End-to-end checks of the main journeys. Each test starts the app with
/// favourites and settings cleared, so tests do not depend on each other.
final class WallpaperStudioUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-uiTestingResetData"]
        app.launch()
    }

    private func tab(_ name: String) -> XCUIElement {
        app.tabBars.buttons[name]
    }

    private func element(_ identifier: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).firstMatch
    }

    /// Anything on screen whose accessibility label contains the text.
    private func labelled(_ text: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// The wallpaper of the day card, which is always at the top of Discover.
    private func featuredCard() -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'featured-'")).firstMatch
    }

    private func openFeaturedWallpaper() {
        XCTAssertTrue(featuredCard().waitForExistence(timeout: 10))
        featuredCard().tap()
        XCTAssertTrue(element("wallpaperName").waitForExistence(timeout: 5))
    }

    private func attachScreenshot(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    // MARK: Launch and navigation

    func testLaunchShowsDiscoverWithTheWallpaperOfTheDay() {
        XCTAssertTrue(app.navigationBars["Discover"].waitForExistence(timeout: 10))
        XCTAssertTrue(featuredCard().waitForExistence(timeout: 5))
        XCTAssertTrue(labelled("Recently Added").exists)
        attachScreenshot("Discover")
    }

    func testEveryTabOpensItsScreen() {
        for name in ["Categories", "Favourites", "Settings", "Discover"] {
            tab(name).tap()
            XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 5), "\(name) did not open")
        }
    }

    // MARK: Browsing

    func testAllTenCategoriesAreListedAndOpen() {
        tab("Categories").tap()
        let names = ["Abstract", "AMOLED", "Nature", "Space", "Technology",
                     "Architecture", "Minimalist", "Luxury", "Landscapes", "Gradients"]
        for name in names {
            let tile = element("categoryTile-\(name.lowercased())")
            var swipes = 0
            while !tile.exists && swipes < 5 {
                app.swipeUp()
                swipes += 1
            }
            XCTAssertTrue(tile.exists, "\(name) tile is missing")
        }
        attachScreenshot("Categories")
        element("categoryTile-gradients").tap()
        XCTAssertTrue(app.navigationBars["Gradients"].waitForExistence(timeout: 5))
        XCTAssertTrue(element("category-gradients-aurora-mesh").waitForExistence(timeout: 5))
    }

    func testCategoryChipFiltersTheGallery() {
        // The chip bar sits below the fold. Scroll in short drags so it
        // cannot be flicked past, until it is clear of the bars.
        let chip = element("categoryChip-abstract")
        let screen = app.windows.firstMatch.frame
        var drags = 0
        while !(chip.exists && chip.frame.minY > 120 && chip.frame.maxY < screen.height - 140) && drags < 20 {
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35))
            start.press(forDuration: 0.05, thenDragTo: end)
            drags += 1
        }
        XCTAssertTrue(chip.exists, "The category bar was not found")
        chip.tap()
        XCTAssertTrue(element("gallery-silk-current").waitForExistence(timeout: 5))
        XCTAssertFalse(element("gallery-aurora-mesh").exists)
        XCTAssertFalse(element("gallery-eclipse").exists)
        attachScreenshot("Gallery filtered by category")
    }

    func testSearchFindsAWallpaperByName() {
        let field = app.searchFields.firstMatch
        if !field.waitForExistence(timeout: 3) {
            app.swipeDown()
        }
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText("eclipse")
        XCTAssertTrue(element("search-eclipse").waitForExistence(timeout: 5))
        XCTAssertFalse(element("search-aurora-mesh").exists)
    }

    // MARK: Detail

    func testDetailShowsDetailsActionsAndPreviews() {
        openFeaturedWallpaper()
        XCTAssertTrue(element("wallpaperDetails").label.contains("1290 by 2796"))
        XCTAssertTrue(element("favouriteButton").exists)
        XCTAssertTrue(element("saveButton").exists)
        XCTAssertTrue(element("shareButton").exists)
        attachScreenshot("Detail")

        let picker = element("previewModePicker")
        picker.buttons["Lock Screen"].tap()
        XCTAssertTrue(element("lockScreenPreview").waitForExistence(timeout: 5))
        attachScreenshot("Lock Screen preview")

        picker.buttons["Home Screen"].tap()
        XCTAssertTrue(element("homeScreenPreview").waitForExistence(timeout: 5))
        attachScreenshot("Home Screen preview")
    }

    func testApplyGuideExplainsHowToSetAWallpaper() {
        openFeaturedWallpaper()
        element("applyGuideButton").tap()
        XCTAssertTrue(app.navigationBars["Set as Wallpaper"].waitForExistence(timeout: 5))
        XCTAssertTrue(labelled("Use as Wallpaper").exists)
        app.buttons["Done"].tap()
    }

    // MARK: Favourites

    func testFavouritesStartEmptyAndOfferAWayBack() {
        tab("Favourites").tap()
        XCTAssertTrue(labelled("No Favourites Yet").waitForExistence(timeout: 5))
        attachScreenshot("Favourites empty")
        let browse = element("browseWallpapersButton")
        XCTAssertTrue(browse.waitForExistence(timeout: 5))
        browse.tap()
        XCTAssertTrue(app.navigationBars["Discover"].waitForExistence(timeout: 5))
    }

    func testFavouritePersistsAcrossRelaunchAndCanBeRemoved() {
        XCTAssertTrue(featuredCard().waitForExistence(timeout: 10))
        let wallpaperID = String(featuredCard().identifier.dropFirst("featured-".count))
        openFeaturedWallpaper()
        element("favouriteButton").tap()

        // Relaunch without the reset flag: the favourite must still be there.
        app.terminate()
        app.launchArguments = []
        app.launch()

        tab("Favourites").tap()
        XCTAssertTrue(element("favourite-\(wallpaperID)").waitForExistence(timeout: 10),
                      "The favourite was not there after relaunching")
        attachScreenshot("Favourites")

        element("removeFavourite-\(wallpaperID)").tap()
        XCTAssertTrue(labelled("No Favourites Yet").waitForExistence(timeout: 5))
    }

    // MARK: Settings

    func testSettingsOffersAppearanceHapticsHelpAndAbout() {
        tab("Settings").tap()
        let appearance = element("appearancePicker")
        XCTAssertTrue(appearance.waitForExistence(timeout: 5))
        appearance.buttons["Dark"].tap()
        attachScreenshot("Settings dark")
        appearance.buttons["Light"].tap()
        attachScreenshot("Settings light")
        appearance.buttons["System"].tap()

        XCTAssertTrue(element("hapticsToggle").exists)
        XCTAssertTrue(element("versionRow").exists)

        element("privacyLink").tap()
        XCTAssertTrue(labelled("No data collected").waitForExistence(timeout: 5))
        app.navigationBars.buttons.firstMatch.tap()

        element("aboutLink").tap()
        XCTAssertTrue(labelled("Make your screen yours.").waitForExistence(timeout: 5))
    }
}
