import AppKit
import Foundation
import HelperKit

let options: HelperOptions
do {
    options = try HelperOptions.parse(Array(CommandLine.arguments.dropFirst()))
} catch {
    FileHandle.standardError.write(Data("crowd-control-helper: \(error)\n".utf8))
    exit(64)
}

signal(SIGPIPE, SIG_IGN)
let application = NSApplication.shared
application.setActivationPolicy(.accessory)

let helper: Helper
do {
    helper = try Helper(options: options)
    try helper.start()
} catch {
    FileHandle.standardError.write(Data("crowd-control-helper: \(error)\n".utf8))
    exit(70)
}

application.run()
