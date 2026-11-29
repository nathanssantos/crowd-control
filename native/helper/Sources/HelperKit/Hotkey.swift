import Carbon
import Foundation
import HelperProtocol

final class HotkeyRegistrar {
    static let signature: OSType = 0x4343_484B
    static let identifier: UInt32 = 1

    var onPhase: ((String) -> Void)?
    private(set) var current: HotkeySpec?
    private var handlerReference: EventHandlerRef?
    private var hotKeyReference: EventHotKeyRef?

    func install() {
        var types = [
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased)),
        ]
        InstallEventHandler(
            GetApplicationEventTarget(),
            hotkeyEventCallback,
            types.count,
            &types,
            Unmanaged.passUnretained(self).toOpaque(),
            &handlerReference
        )
    }

    func register(_ spec: HotkeySpec) throws {
        unregister()
        var reference: EventHotKeyRef?
        let hotKeyID = EventHotKeyID(signature: HotkeyRegistrar.signature, id: HotkeyRegistrar.identifier)
        let status = RegisterEventHotKey(
            spec.keyCode, spec.carbonModifiers, hotKeyID, GetApplicationEventTarget(), 0, &reference)
        guard status == noErr, let reference else {
            throw ControlFailure(
                code: ErrorCode.hotkeyRegistrationFailed,
                message: "The system refused the hotkey (status \(status)). Another app may hold it.")
        }
        hotKeyReference = reference
        current = spec
    }

    func unregister() {
        if let hotKeyReference { UnregisterEventHotKey(hotKeyReference) }
        hotKeyReference = nil
        current = nil
    }

    func inject(pressed: Bool) throws {
        guard current != nil else { throw ControlFailure(code: ErrorCode.hotkeyNotSet, message: "No hotkey is set.") }
        var event: EventRef?
        let kind = UInt32(pressed ? kEventHotKeyPressed : kEventHotKeyReleased)
        guard
            CreateEvent(nil, OSType(kEventClassKeyboard), kind, 0, EventAttributes(kEventAttributeNone), &event)
                == noErr, let event
        else {
            throw ControlFailure(
                code: ErrorCode.hotkeyRegistrationFailed, message: "The test event could not be created.")
        }
        defer { ReleaseEvent(event) }
        var hotKeyID = EventHotKeyID(signature: HotkeyRegistrar.signature, id: HotkeyRegistrar.identifier)
        SetEventParameter(
            event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
            MemoryLayout<EventHotKeyID>.size, &hotKeyID)
        SendEventToEventTarget(event, GetApplicationEventTarget())
    }

    fileprivate func handle(_ event: EventRef) -> OSStatus {
        var hotKeyID = EventHotKeyID()
        let status = GetEventParameter(
            event,
            EventParamName(kEventParamDirectObject),
            EventParamType(typeEventHotKeyID),
            nil,
            MemoryLayout<EventHotKeyID>.size,
            nil,
            &hotKeyID
        )
        guard status == noErr, hotKeyID.signature == HotkeyRegistrar.signature else {
            return OSStatus(eventNotHandledErr)
        }
        onPhase?(GetEventKind(event) == UInt32(kEventHotKeyPressed) ? "pressed" : "released")
        return noErr
    }
}

private func hotkeyEventCallback(_: EventHandlerCallRef?, event: EventRef?, userData: UnsafeMutableRawPointer?)
    -> OSStatus
{
    guard let event, let userData else { return OSStatus(eventNotHandledErr) }
    return Unmanaged<HotkeyRegistrar>.fromOpaque(userData).takeUnretainedValue().handle(event)
}
