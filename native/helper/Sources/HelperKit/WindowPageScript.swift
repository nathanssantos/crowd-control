import AppKit
import Foundation
import HelperProtocol
import WebKit

enum WindowPageScript {
    static let layoutMessage = "windowLayout"
    static let dragAttribute = "data-window-drag"
    static let noDragAttribute = "data-window-no-drag"
    static let hoverAttribute = "data-window-hover"
    static let hoverFunction = "__crowdControlHover"
    static let source = """
        (() => {
          const controls = 'button, a, input, textarea, select, [contenteditable], [\(noDragAttribute)]';
          const box = (element) => {
            const rect = element.getBoundingClientRect();
            return [rect.left, rect.top, rect.width, rect.height];
          };
          let pending = false;
          const report = () => {
            pending = false;
            const drag = [...document.querySelectorAll('[\(dragAttribute)]')].map(box);
            const inside = [...document.querySelectorAll(controls)].filter((element) => element.closest('[\(dragAttribute)]'));
            const found = inside.map(box).filter((rect) => rect[2] > 0 && rect[3] > 0);
            window.webkit?.messageHandlers?.\(layoutMessage)?.postMessage({ drag, controls: found });
          };
          const schedule = () => {
            if (pending) return;
            pending = true;
            queueMicrotask(report);
          };
          new MutationObserver(schedule).observe(document, { subtree: true, childList: true, attributes: true });
          window.addEventListener('resize', schedule);
          window.addEventListener('load', schedule);
          schedule();
        })();
        (() => {
          let current = null;
          const fire = (target, type, related, x, y, bubbles) => {
            const Kind = type.startsWith('pointer') ? PointerEvent : MouseEvent;
            target.dispatchEvent(new Kind(type, {
              bubbles, cancelable: bubbles, composed: true, clientX: x ?? 0, clientY: y ?? 0,
              relatedTarget: related, pointerType: 'mouse', isPrimary: true, view: window,
            }));
          };
          const chain = (element) => {
            const list = [];
            for (let at = element; at; at = at.parentElement) list.push(at);
            return list;
          };
          window.\(hoverFunction) = (x, y) => {
            const next = x === null ? null : document.elementFromPoint(x, y);
            if (next !== current) {
              const leaving = current ? chain(current).filter((each) => !next || !each.contains(next)) : [];
              const entering = next ? chain(next).filter((each) => !current || !each.contains(current)).reverse() : [];
              if (current) {
                current.removeAttribute('\(hoverAttribute)');
                fire(current, 'pointerout', next, x, y, true);
                fire(current, 'mouseout', next, x, y, true);
                for (const each of leaving) {
                  fire(each, 'pointerleave', next, x, y, false);
                  fire(each, 'mouseleave', next, x, y, false);
                }
              }
              if (next) {
                next.setAttribute('\(hoverAttribute)', '');
                fire(next, 'pointerover', current, x, y, true);
                fire(next, 'mouseover', current, x, y, true);
                for (const each of entering) {
                  fire(each, 'pointerenter', current, x, y, false);
                  fire(each, 'mouseenter', current, x, y, false);
                }
              }
              current = next;
            }
            if (next) {
              fire(next, 'pointermove', null, x, y, true);
              fire(next, 'mousemove', null, x, y, true);
            }
          };
        })();
        """
}

struct StoredGlass: Codable, Equatable {
    var material: String
    var emphasized: Bool
    var state: String
    var alpha: Double
    var clipped: Bool

    static let standard = StoredGlass(
        material: GlassMaterial.hudWindow.rawValue, emphasized: false, state: GlassState.active.rawValue, alpha: 1,
        clipped: true)
}

enum GlassMaterial: String, CaseIterable {
    case hudWindow
    case popover
    case menu
    case sidebar
    case sheet
    case headerView
    case titlebar
    case toolTip
    case fullScreenUI
    case underWindowBackground

    var appKit: NSVisualEffectView.Material {
        switch self {
        case .hudWindow: return .hudWindow
        case .popover: return .popover
        case .menu: return .menu
        case .sidebar: return .sidebar
        case .sheet: return .sheet
        case .headerView: return .headerView
        case .titlebar: return .titlebar
        case .toolTip: return .toolTip
        case .fullScreenUI: return .fullScreenUI
        case .underWindowBackground: return .underWindowBackground
        }
    }
}

enum GlassState: String, CaseIterable {
    case active
    case inactive
    case followsWindow

    var appKit: NSVisualEffectView.State {
        switch self {
        case .active: return .active
        case .inactive: return .inactive
        case .followsWindow: return .followsWindowActiveState
        }
    }
}

struct StoredWindow: Codable {
    var mode: String
    var widget: [Double]?
    var window: [Double]?
    var alwaysOnTop: Bool
    var glass: StoredGlass?
}
