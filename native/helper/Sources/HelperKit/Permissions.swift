import ApplicationServices
import AVFoundation
import CoreGraphics
import Foundation
import HelperProtocol
import UserNotifications

final class PermissionProbe {
    static let defaultAutomationTarget = "com.apple.systemevents"

    let denyAll: Bool

    init(denyAll: Bool) {
        self.denyAll = denyAll
    }

    var runsInsideBundle: Bool { Bundle.main.bundleIdentifier != nil }

    func microphone() -> String {
        if denyAll { return "denied" }
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: return "granted"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "notDetermined"
        @unknown default: return "unknown"
        }
    }

    func accessibility() -> String {
        if denyAll { return "denied" }
        return AXIsProcessTrusted() ? "granted" : "notGranted"
    }

    func screenRecording() -> String {
        if denyAll { return "denied" }
        return CGPreflightScreenCaptureAccess() ? "granted" : "notGranted"
    }

    func automation(target bundleId: String) -> String {
        if denyAll { return "denied" }
        switch automationStatus(target: bundleId, askUserIfNeeded: false) {
        case noErr: return "granted"
        case OSStatus(errAEEventNotPermitted): return "denied"
        case OSStatus(errAEEventWouldRequireUserConsent): return "notDetermined"
        case OSStatus(procNotFound): return "targetNotRunning"
        case let other: return "unknown(\(other))"
        }
    }

    func notifications(completion: @escaping (String) -> Void) {
        if denyAll { return completion("denied") }
        guard runsInsideBundle else { return completion("unavailableOutsideBundle") }
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .authorized, .provisional: completion("granted")
            case .denied: completion("denied")
            case .notDetermined: completion("notDetermined")
            @unknown default: completion("unknown")
            }
        }
    }

    func isGranted(_ permission: Permission) -> Bool {
        switch permission {
        case .microphone: return microphone() == "granted"
        case .accessibility: return accessibility() == "granted"
        case .screenRecording: return screenRecording() == "granted"
        case .automation: return automation(target: PermissionProbe.defaultAutomationTarget) == "granted"
        case .notifications: return false
        }
    }

    func request(_ permission: Permission, automationTarget: String, completion: @escaping (String) -> Void) {
        switch permission {
        case .microphone:
            AVCaptureDevice.requestAccess(for: .audio) { granted in completion(granted ? "granted" : "denied") }
        case .accessibility:
            let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
            completion(AXIsProcessTrustedWithOptions(options) ? "granted" : "prompted")
        case .screenRecording:
            completion(CGRequestScreenCaptureAccess() ? "granted" : "prompted")
        case .automation:
            DispatchQueue.global().async {
                let status = self.automationStatus(target: automationTarget, askUserIfNeeded: true)
                completion(status == noErr ? "granted" : "denied(\(status))")
            }
        case .notifications:
            guard runsInsideBundle else { return completion("unavailableOutsideBundle") }
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
                completion(granted ? "granted" : "denied")
            }
        }
    }

    private func automationStatus(target bundleId: String, askUserIfNeeded: Bool) -> OSStatus {
        var descriptor = AEAddressDesc()
        let bytes = Array(bundleId.utf8)
        let created = bytes.withUnsafeBytes { raw in
            AECreateDesc(DescType(typeApplicationBundleID), raw.baseAddress, raw.count, &descriptor)
        }
        guard created == noErr else { return OSStatus(created) }
        defer { AEDisposeDesc(&descriptor) }
        return AEDeterminePermissionToAutomateTarget(
            &descriptor, AEEventClass(typeWildCard), AEEventID(typeWildCard), askUserIfNeeded)
    }
}
