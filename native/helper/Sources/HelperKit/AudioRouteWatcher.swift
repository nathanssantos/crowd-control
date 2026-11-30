import CoreAudio
import Foundation
import HelperProtocol

protocol AudioRouteWatcher: AnyObject {
    var current: AudioRoute { get }
    func start(onChange: @escaping () -> Void)
    func stop()
}

final class CoreAudioRouteWatcher: AudioRouteWatcher {
    private static let system = AudioObjectID(kAudioObjectSystemObject)
    private static let watchedSelectors = [
        kAudioHardwarePropertyDefaultInputDevice,
        kAudioHardwarePropertyDefaultOutputDevice,
        kAudioHardwarePropertyDevices,
    ]

    private let queue: DispatchQueue
    private var listener: AudioObjectPropertyListenerBlock?

    init(queue: DispatchQueue) {
        self.queue = queue
    }

    var current: AudioRoute {
        AudioRoute(
            input: CoreAudioRouteWatcher.defaultDevice(kAudioHardwarePropertyDefaultInputDevice),
            output: CoreAudioRouteWatcher.defaultDevice(kAudioHardwarePropertyDefaultOutputDevice))
    }

    func start(onChange: @escaping () -> Void) {
        guard listener == nil else { return }
        let block: AudioObjectPropertyListenerBlock = { _, _ in onChange() }
        for selector in CoreAudioRouteWatcher.watchedSelectors {
            var address = CoreAudioProperty.address(selector)
            AudioObjectAddPropertyListenerBlock(CoreAudioRouteWatcher.system, &address, queue, block)
        }
        listener = block
    }

    func stop() {
        guard let listener else { return }
        for selector in CoreAudioRouteWatcher.watchedSelectors {
            var address = CoreAudioProperty.address(selector)
            AudioObjectRemovePropertyListenerBlock(CoreAudioRouteWatcher.system, &address, queue, listener)
        }
        self.listener = nil
    }

    private static func defaultDevice(_ selector: AudioObjectPropertySelector) -> AudioDevice? {
        guard let object = CoreAudioProperty.scalar(system, selector, as: AudioObjectID.self),
            object != kAudioObjectUnknown,
            let uid = CoreAudioProperty.string(object, kAudioDevicePropertyDeviceUID)
        else { return nil }
        let transportCode = CoreAudioProperty.scalar(object, kAudioDevicePropertyTransportType, as: UInt32.self) ?? 0
        return AudioDevice(
            id: uid, name: CoreAudioProperty.string(object, kAudioObjectPropertyName) ?? uid,
            transport: transport(of: transportCode))
    }

    static func transport(of code: UInt32) -> AudioTransport {
        switch code {
        case kAudioDeviceTransportTypeBuiltIn: return .builtIn
        case kAudioDeviceTransportTypeBluetooth, kAudioDeviceTransportTypeBluetoothLE: return .bluetooth
        case kAudioDeviceTransportTypeUSB: return .usb
        case kAudioDeviceTransportTypeVirtual: return .virtual
        case kAudioDeviceTransportTypeAggregate, kAudioDeviceTransportTypeAutoAggregate: return .aggregate
        case kAudioDeviceTransportTypeHDMI: return .hdmi
        case kAudioDeviceTransportTypeDisplayPort: return .displayPort
        case kAudioDeviceTransportTypeAirPlay: return .airPlay
        default: return .other
        }
    }
}

final class SimulatedRouteWatcher: AudioRouteWatcher {
    static let testMicrophone = AudioDevice(id: "test-microphone", name: "Test Microphone", transport: .builtIn)
    static let testSpeakers = AudioDevice(id: "test-speakers", name: "Test Speakers", transport: .builtIn)

    private(set) var current = AudioRoute(input: testMicrophone, output: testSpeakers)
    private var onChange: (() -> Void)?

    func start(onChange: @escaping () -> Void) {
        self.onChange = onChange
    }

    func stop() {
        onChange = nil
    }

    func replace(with route: AudioRoute) {
        current = route
        onChange?()
    }
}
