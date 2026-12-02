import CoreGraphics
import Foundation

public enum SpacesBehavior: String, CaseIterable, Sendable {
    case joinsAllSpaces
    case showsOverFullScreenApps
    case staysPutInMissionControl
    case skipsWindowCycling
    case opensItsOwnFullScreen
    case managedBySpaces
}

public enum WindowSpaces {
    public static func behavior(for mode: WindowMode) -> Set<SpacesBehavior> {
        switch mode {
        case .widget: [.joinsAllSpaces, .showsOverFullScreenApps, .staysPutInMissionControl, .skipsWindowCycling]
        case .window: [.opensItsOwnFullScreen, .managedBySpaces]
        }
    }
}

public struct DisplayArea: Equatable, Sendable {
    public let frame: CGRect
    public let visible: CGRect

    public init(frame: CGRect, visible: CGRect) {
        self.frame = frame
        self.visible = visible
    }
}

public enum WidgetPlacement {
    public static let defaultMargin: CGFloat = 24

    public static func frame(_ frame: CGRect, displays: [DisplayArea], pointer: CGPoint) -> CGRect {
        guard let target = displays.first(where: { $0.frame.contains(pointer) }) ?? displays.first else {
            return frame
        }
        let center = CGPoint(x: frame.midX, y: frame.midY)
        if target.frame.contains(center) { return frame }
        guard let source = displays.first(where: { $0.frame.contains(center) }) else {
            return inside(
                CGRect(
                    x: target.visible.maxX - frame.width - defaultMargin, y: target.visible.minY + defaultMargin,
                    width: frame.width, height: frame.height),
                target.visible)
        }
        let x =
            frame.midX >= source.visible.midX
            ? target.visible.maxX - (source.visible.maxX - frame.maxX) - frame.width
            : target.visible.minX + (frame.minX - source.visible.minX)
        let y =
            frame.midY >= source.visible.midY
            ? target.visible.maxY - (source.visible.maxY - frame.maxY) - frame.height
            : target.visible.minY + (frame.minY - source.visible.minY)
        return inside(CGRect(x: x, y: y, width: frame.width, height: frame.height), target.visible)
    }

    static func inside(_ frame: CGRect, _ area: CGRect) -> CGRect {
        let x = min(max(frame.minX, area.minX), max(area.minX, area.maxX - frame.width))
        let y = min(max(frame.minY, area.minY), max(area.minY, area.maxY - frame.height))
        return CGRect(x: x, y: y, width: frame.width, height: frame.height)
    }
}
