import CoreGraphics
import Testing

@testable import HelperProtocol

private let laptop = DisplayArea(
    frame: CGRect(x: 0, y: 0, width: 1440, height: 900), visible: CGRect(x: 0, y: 0, width: 1440, height: 875))
private let monitor = DisplayArea(
    frame: CGRect(x: 1440, y: 0, width: 1920, height: 1080), visible: CGRect(x: 1440, y: 0, width: 1920, height: 1055))
private let small = DisplayArea(
    frame: CGRect(x: -800, y: 0, width: 800, height: 600), visible: CGRect(x: -800, y: 0, width: 800, height: 575))
private let onLaptop = CGPoint(x: 700, y: 400)
private let onMonitor = CGPoint(x: 2400, y: 500)

@Suite struct TheCompactWidgetFollowsThePerson {
    @Test func theCompactWidgetIsOnEveryDesktopAndOverFullScreenAppsButTheWindowIsNot() {
        let widget = WindowSpaces.behavior(for: .widget)
        #expect(widget.contains(.joinsAllSpaces))
        #expect(widget.contains(.showsOverFullScreenApps))
        #expect(widget.contains(.staysPutInMissionControl))
        #expect(widget.contains(.skipsWindowCycling))
        let window = WindowSpaces.behavior(for: .window)
        #expect(!window.contains(.joinsAllSpaces))
        #expect(!window.contains(.showsOverFullScreenApps))
        #expect(window == [.opensItsOwnFullScreen, .managedBySpaces])
    }

    @Test func aWidgetOnTheDisplayInUseStaysWhereItIs() {
        let frame = CGRect(x: 300, y: 200, width: 240, height: 240)
        #expect(WidgetPlacement.frame(frame, displays: [laptop, monitor], pointer: onLaptop) == frame)
    }

    @Test func aWidgetOnAnotherDisplayMovesToTheDisplayInUseInTheSameCorner() {
        let bottomRight = CGRect(x: 1176, y: 24, width: 240, height: 240)
        #expect(
            WidgetPlacement.frame(bottomRight, displays: [laptop, monitor], pointer: onMonitor)
                == CGRect(x: 3096, y: 24, width: 240, height: 240))
        let topLeft = CGRect(x: 1460, y: 800, width: 200, height: 200)
        #expect(
            WidgetPlacement.frame(topLeft, displays: [laptop, monitor], pointer: onLaptop)
                == CGRect(x: 20, y: 620, width: 200, height: 200))
    }

    @Test func aWidgetSavedOnADisplayThatIsGoneComesToTheBottomRightOfTheDisplayInUse() {
        let gone = CGRect(x: -3000, y: 100, width: 240, height: 240)
        #expect(
            WidgetPlacement.frame(gone, displays: [laptop, monitor], pointer: onLaptop)
                == CGRect(x: 1176, y: 24, width: 240, height: 240))
    }

    @Test func aCornerDistanceLargerThanTheNewDisplayKeepsTheWidgetInsideIt() {
        let farFromTheLeft = CGRect(x: 2140, y: 24, width: 240, height: 240)
        #expect(
            WidgetPlacement.frame(
                farFromTheLeft, displays: [laptop, monitor, small], pointer: CGPoint(x: -400, y: 300))
                == CGRect(x: -240, y: 24, width: 240, height: 240))
    }

    @Test func withoutDisplaysOrWithThePointerOffEveryDisplayTheFirstDisplayDecides() {
        let frame = CGRect(x: 1176, y: 24, width: 240, height: 240)
        #expect(WidgetPlacement.frame(frame, displays: [], pointer: onLaptop) == frame)
        #expect(WidgetPlacement.frame(frame, displays: [laptop, monitor], pointer: CGPoint(x: 0, y: -5000)) == frame)
    }
}
