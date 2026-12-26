// Apple silicon only. This VM has a serial console and entropy, no disk, network or host mounts.
import Foundation
import Virtualization

final class Monitor: NSObject, VZVirtualMachineDelegate {
    func guestDidStop(_ virtualMachine: VZVirtualMachine) {
        exit(0)
    }
    func virtualMachine(_ virtualMachine: VZVirtualMachine, didStopWithError error: Error) {
        fputs("Guest error: \(error)\n", stderr)
        exit(1)
    }
}

guard CommandLine.arguments.count == 3, VZVirtualMachine.isSupported else {
    fputs("Expected kernel and initramfs on a Mac supporting Virtualization.framework.\n", stderr)
    exit(2)
}
let boot = VZLinuxBootLoader(kernelURL: URL(fileURLWithPath: CommandLine.arguments[1]))
boot.initialRamdiskURL = URL(fileURLWithPath: CommandLine.arguments[2])
boot.commandLine = "console=hvc0 quiet panic=0 rdinit=/init"
let console = VZVirtioConsoleDeviceSerialPortConfiguration()
console.attachment = VZFileHandleSerialPortAttachment(fileHandleForReading: .standardInput,
                                                      fileHandleForWriting: .standardOutput)
let config = VZVirtualMachineConfiguration()
config.bootLoader = boot
config.cpuCount = 2
config.memorySize = 768 * 1024 * 1024
config.entropyDevices = [VZVirtioEntropyDeviceConfiguration()]
config.serialPorts = [console]
try config.validate()
let machine = VZVirtualMachine(configuration: config)
let monitor = Monitor()
machine.delegate = monitor
machine.start { result in
    if case let .failure(error) = result {
        fputs("Could not start guest: \(error)\n", stderr)
        exit(1)
    }
}
dispatchMain()
