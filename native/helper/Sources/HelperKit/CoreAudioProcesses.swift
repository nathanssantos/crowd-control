import CoreAudio
import Darwin
import Foundation
import HelperProtocol

enum CoreAudioProperty {
    static func address(
        _ selector: AudioObjectPropertySelector, scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal
    ) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    }

    static func scalar<Value>(
        _ object: AudioObjectID, _ selector: AudioObjectPropertySelector,
        scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal, as type: Value.Type, qualifier: [UInt8] = []
    ) -> Value? {
        var address = address(selector, scope: scope)
        var size = UInt32(MemoryLayout<Value>.size)
        let storage = UnsafeMutableRawPointer.allocate(
            byteCount: MemoryLayout<Value>.size, alignment: MemoryLayout<Value>.alignment)
        defer { storage.deallocate() }
        let status: OSStatus = qualifier.withUnsafeBytes { qualifierBytes in
            AudioObjectGetPropertyData(
                object, &address, UInt32(qualifier.count), qualifierBytes.baseAddress, &size, storage)
        }
        guard status == noErr else { return nil }
        return storage.load(as: Value.self)
    }

    static func objectList(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> [AudioObjectID] {
        var address = address(selector)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(object, &address, 0, nil, &size) == noErr, size > 0 else { return [] }
        var objects = [AudioObjectID](
            repeating: kAudioObjectUnknown, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(object, &address, 0, nil, &size, &objects) == noErr else { return [] }
        return Array(objects.prefix(Int(size) / MemoryLayout<AudioObjectID>.size))
    }

    static func string(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> String? {
        var address = address(selector)
        var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        var value: Unmanaged<CFString>?
        let status = withUnsafeMutablePointer(to: &value) { pointer in
            AudioObjectGetPropertyData(object, &address, 0, nil, &size, pointer)
        }
        guard status == noErr, let value else { return nil }
        let text = value.takeRetainedValue() as String
        return text.isEmpty ? nil : text
    }
}

final class AudioProcessMonitor {
    private let queue: DispatchQueue
    private let ownPid = getpid()
    private var onChange: (([AudioInputProcess]) -> Void)?
    private var lastSnapshot: [AudioInputProcess] = []
    private var observedProcessObjects = Set<AudioObjectID>()
    private var pollTimer: DispatchSourceTimer?

    init(queue: DispatchQueue) {
        self.queue = queue
    }

    func start(onChange: @escaping ([AudioInputProcess]) -> Void) {
        self.onChange = onChange
        lastSnapshot = otherInputProcesses()
        var listAddress = CoreAudioProperty.address(kAudioHardwarePropertyProcessObjectList)
        AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &listAddress, queue) {
            [weak self] _, _ in
            self?.refresh()
        }
        observeNewProcessObjects()
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 2, repeating: 2, leeway: .milliseconds(250))
        timer.setEventHandler { [weak self] in self?.refresh() }
        timer.resume()
        pollTimer = timer
    }

    func stop() {
        pollTimer?.cancel()
        pollTimer = nil
        onChange = nil
    }

    var currentSnapshot: [AudioInputProcess] { lastSnapshot }

    func refresh() {
        observeNewProcessObjects()
        let snapshot = otherInputProcesses()
        guard snapshot != lastSnapshot else { return }
        lastSnapshot = snapshot
        onChange?(snapshot)
    }

    func otherInputProcesses() -> [AudioInputProcess] {
        let entries = processObjects().compactMap { object -> AudioInputProcess? in
            guard let running = CoreAudioProperty.scalar(object, kAudioProcessPropertyIsRunningInput, as: UInt32.self),
                running != 0,
                let pid = CoreAudioProperty.scalar(object, kAudioProcessPropertyPID, as: pid_t.self)
            else { return nil }
            return AudioInputProcess(
                pid: pid,
                bundleId: CoreAudioProperty.string(object, kAudioProcessPropertyBundleID),
                executable: AudioProcessMonitor.executablePath(pid: pid)
            )
        }
        return AudioInputProcess.normalized(entries, excluding: ownPid)
    }

    func isRunningInput(pid: pid_t) -> Bool? {
        guard let object = processObject(pid: pid) else { return nil }
        return CoreAudioProperty.scalar(object, kAudioProcessPropertyIsRunningInput, as: UInt32.self).map { $0 != 0 }
    }

    func ownProcessHoldsInput() -> Bool {
        isRunningInput(pid: ownPid) ?? false
    }

    private func processObjects() -> [AudioObjectID] {
        CoreAudioProperty.objectList(AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyProcessObjectList)
    }

    private func processObject(pid: pid_t) -> AudioObjectID? {
        var pidValue = pid
        let qualifier = withUnsafeBytes(of: &pidValue) { Array($0) }
        guard
            let object = CoreAudioProperty.scalar(
                AudioObjectID(kAudioObjectSystemObject),
                kAudioHardwarePropertyTranslatePIDToProcessObject,
                as: AudioObjectID.self,
                qualifier: qualifier
            ), object != kAudioObjectUnknown
        else { return nil }
        return object
    }

    private func observeNewProcessObjects() {
        for object in processObjects() where !observedProcessObjects.contains(object) {
            observedProcessObjects.insert(object)
            var address = CoreAudioProperty.address(kAudioProcessPropertyIsRunningInput)
            AudioObjectAddPropertyListenerBlock(object, &address, queue) { [weak self] _, _ in
                self?.refresh()
            }
        }
    }

    static func executablePath(pid: pid_t) -> String? {
        var buffer = [CChar](repeating: 0, count: 4 * Int(MAXPATHLEN))
        let length = proc_pidpath(pid, &buffer, UInt32(buffer.count))
        guard length > 0 else { return nil }
        return String(cString: buffer)
    }
}

enum OutputDevice {
    static func bufferMilliseconds() -> Double? {
        guard
            let device = CoreAudioProperty.scalar(
                AudioObjectID(kAudioObjectSystemObject),
                kAudioHardwarePropertyDefaultOutputDevice,
                as: AudioObjectID.self
            ), device != kAudioObjectUnknown,
            let frames = CoreAudioProperty.scalar(
                device, kAudioDevicePropertyBufferFrameSize, scope: kAudioObjectPropertyScopeOutput, as: UInt32.self),
            let rate = CoreAudioProperty.scalar(device, kAudioDevicePropertyNominalSampleRate, as: Float64.self),
            rate > 0
        else { return nil }
        return Double(frames) / rate * 1000
    }
}
