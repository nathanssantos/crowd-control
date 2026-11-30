import CoreAudio
import Foundation
import HelperProtocol

protocol AudioRouteWatcher: AnyObject {
    var catalog: AudioDeviceCatalog { get }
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

    var catalog: AudioDeviceCatalog {
        let defaults = AudioRoute(
            input: CoreAudioRouteWatcher.defaultDevice(kAudioHardwarePropertyDefaultInputDevice),
            output: CoreAudioRouteWatcher.defaultDevice(kAudioHardwarePropertyDefaultOutputDevice))
        let present = CoreAudioProperty.objectList(CoreAudioRouteWatcher.system, kAudioHardwarePropertyDevices)
            .filter { CoreAudioProperty.scalar($0, kAudioDevicePropertyIsHidden, as: UInt32.self) != 1 }
        return AudioDeviceCatalog(
            defaults: defaults,
            inputs: present.filter { CoreAudioRouteWatcher.hasStreams($0, scope: kAudioObjectPropertyScopeInput) }
                .compactMap(CoreAudioRouteWatcher.device(of:)),
            outputs: present.filter { CoreAudioRouteWatcher.hasStreams($0, scope: kAudioObjectPropertyScopeOutput) }
                .compactMap(CoreAudioRouteWatcher.device(of:)))
    }

    static func audioObject(forDeviceID id: String) -> AudioObjectID? {
        CoreAudioProperty.objectList(system, kAudioHardwarePropertyDevices).first {
            CoreAudioProperty.string($0, kAudioDevicePropertyDeviceUID) == id
        }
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
            object != kAudioObjectUnknown
        else { return nil }
        return device(of: object)
    }

    private static func hasStreams(_ object: AudioObjectID, scope: AudioObjectPropertyScope) -> Bool {
        var address = CoreAudioProperty.address(kAudioDevicePropertyStreams, scope: scope)
        var size: UInt32 = 0
        return AudioObjectGetPropertyDataSize(object, &address, 0, nil, &size) == noErr && size > 0
    }

    private static func device(of object: AudioObjectID) -> AudioDevice? {
        guard let uid = CoreAudioProperty.string(object, kAudioDevicePropertyDeviceUID) else { return nil }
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

    private(set) var catalog = AudioDeviceCatalog(defaults: AudioRoute(input: testMicrophone, output: testSpeakers))
    private var onChange: (() -> Void)?

    func start(onChange: @escaping () -> Void) {
        self.onChange = onChange
    }

    func stop() {
        onChange = nil
    }

    func replace(with next: AudioDeviceCatalog) {
        catalog = next
        onChange?()
    }
}
