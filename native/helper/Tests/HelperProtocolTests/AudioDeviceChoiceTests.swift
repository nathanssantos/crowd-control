import Testing

@testable import HelperProtocol

private let builtInMicrophone = AudioDevice(id: "built-in-mic", name: "MacBook Microphone", transport: .builtIn)
private let usbMicrophone = AudioDevice(id: "usb-mic", name: "Desk Microphone", transport: .usb)
private let headsetInput = AudioDevice(id: "headset-in", name: "Office Headset", transport: .bluetooth)
private let speakers = AudioDevice(id: "speakers", name: "MacBook Speakers", transport: .builtIn)
private let headphones = AudioDevice(id: "headphones", name: "Desk Headphones", transport: .usb)

private let laptop = AudioRoute(input: builtInMicrophone, output: speakers)
private let desk = AudioDeviceCatalog(
    defaults: laptop, inputs: [builtInMicrophone, usbMicrophone, headsetInput], outputs: [speakers, headphones])

@Suite struct ChoosingTheAudioDevices {
    @Test func withoutAPreferenceBothSidesFollowTheMacOSDefaultsAndNothingIsPinned() {
        let choice = AudioDeviceChoice(catalog: desk, preference: .followDefaults)
        #expect(choice.route == laptop)
        #expect(choice.pinned == AudioRoute(input: nil, output: nil))
    }

    @Test func aPreferredInputThatIsPresentIsUsedAndPinnedWhileTheOutputStillFollowsTheDefault() {
        let choice = AudioDeviceChoice(catalog: desk, preference: AudioDevicePreference(input: "usb-mic", output: nil))
        #expect(choice.route == AudioRoute(input: usbMicrophone, output: speakers))
        #expect(choice.pinned == AudioRoute(input: usbMicrophone, output: nil))
    }

    @Test func aPreferredOutputIsChosenApartFromTheInput() {
        let choice = AudioDeviceChoice(
            catalog: desk, preference: AudioDevicePreference(input: nil, output: "headphones"))
        #expect(choice.route == AudioRoute(input: builtInMicrophone, output: headphones))
        #expect(choice.pinned == AudioRoute(input: nil, output: headphones))
    }

    @Test func aPreferredDeviceThatIsGoneFallsBackToTheDefaultUntilItComesBack() {
        let preference = AudioDevicePreference(input: "headset-in", output: nil)
        let unplugged = AudioDeviceCatalog(defaults: laptop, inputs: [builtInMicrophone], outputs: [speakers])
        #expect(AudioDeviceChoice(catalog: unplugged, preference: preference).route.input == builtInMicrophone)
        #expect(AudioDeviceChoice(catalog: unplugged, preference: preference).pinned.input == nil)
        #expect(AudioDeviceChoice(catalog: desk, preference: preference).route.input == headsetInput)
    }

    @Test func anInputIdIsNeverTakenFromTheOutputList() {
        let choice = AudioDeviceChoice(
            catalog: desk, preference: AudioDevicePreference(input: "headphones", output: "usb-mic"))
        #expect(choice.route == laptop)
    }

    @Test func theDefaultsAreAlwaysListedEvenWhenTheDeviceListLeavesThemOut() {
        let catalog = AudioDeviceCatalog(defaults: laptop, inputs: [usbMicrophone], outputs: [])
        #expect(catalog.inputs.map(\.id) == ["built-in-mic", "usb-mic"])
        #expect(catalog.outputs.map(\.id) == ["speakers"])
        #expect(AudioDeviceCatalog(defaults: AudioRoute(input: nil, output: nil)).inputs.isEmpty)
    }

    @Test func theViewNamesTheDevicesInUseTheListsAndThePreference() {
        let preference = AudioDevicePreference(input: "usb-mic", output: nil)
        let view = AudioDevicesView(
            route: AudioDeviceChoice(catalog: desk, preference: preference).route, catalog: desk,
            preference: preference)
        #expect(view.json["input"]?["id"] == "usb-mic")
        #expect(view.json["output"]?["id"] == "speakers")
        #expect(view.json["inputs"]?.arrayValue?.count == 3)
        #expect(view.json["outputs"]?.arrayValue?.last?["name"] == "Desk Headphones")
        #expect(view.json["preferredInput"] == "usb-mic")
        #expect(view.json["preferredOutput"] == .null)
    }
}
