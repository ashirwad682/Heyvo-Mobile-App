//
// Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
// Proprietary Software — HEYVO iOS ReplayKit Broadcast Upload Extension.
//
import CoreImage
import Darwin
import Foundation
import ReplayKit
import VideoToolbox

private let appGroupIdentifier = "group.com.heyvo.app"
private let socketFilename = "rtc_SSFD"

final class SampleHandler: RPBroadcastSampleHandler {
  private var clientSocket: Int32 = -1
  private let ioQueue = DispatchQueue(label: "com.heyvo.app.broadcast.io", qos: .userInitiated)
  private let ciContext = CIContext(options: [.useSoftwareRenderer: false])
  private var lastFrameSentAt: CFTimeInterval = 0
  private let minFrameIntervalSec: CFTimeInterval = 1.0 / 24.0
  private var isConnecting = false

  override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
    ioQueue.async { [weak self] in
      self?.openUnixSocketIfNeeded()
    }
  }

  override func broadcastPaused() {
    // Keep socket alive cleanly; frames pause naturally until resumed
  }

  override func broadcastResumed() {
    ioQueue.async { [weak self] in
      self?.openUnixSocketIfNeeded()
    }
  }

  override func broadcastFinished() {
    ioQueue.sync {
      self.closeUnixSocket()
    }
  }

  override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
    guard sampleBufferType == .video else { return }

    let now = CACurrentMediaTime()
    guard now - lastFrameSentAt >= minFrameIntervalSec else { return }
    lastFrameSentAt = now

    guard let imageBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    let orientation = resolveOrientation(sampleBuffer: sampleBuffer)

    autoreleasepool {
      let ciImage = CIImage(cvPixelBuffer: imageBuffer)
      let width = Int(CVPixelBufferGetWidth(imageBuffer))
      let height = Int(CVPixelBufferGetHeight(imageBuffer))
      guard width > 0, height > 0 else { return }

      // Constrain transmitted JPEG dimension under ReplayKit's 50 MB extension ceiling
      let maxDim: CGFloat = 1280
      let scale = min(1.0, maxDim / CGFloat(max(width, height)))
      let targetImage: CIImage
      let outW: Int
      let outH: Int
      if scale < 1.0 {
        targetImage = ciImage.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        outW = max(2, Int((CGFloat(width) * scale).rounded()) & ~1)
        outH = max(2, Int((CGFloat(height) * scale).rounded()) & ~1)
      } else {
        targetImage = ciImage
        outW = width
        outH = height
      }

      let colorSpace = CGColorSpaceCreateDeviceRGB()
      let options: [CIImageRepresentationOption: Any] = [
        kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.55
      ]
      guard let jpegData = ciContext.jpegRepresentation(of: targetImage, colorSpace: colorSpace, options: options) else {
        return
      }

      ioQueue.async { [weak self] in
        self?.sendFrame(jpegData: jpegData, width: outW, height: outH, orientation: orientation)
      }
    }
  }

  private func resolveOrientation(sampleBuffer: CMSampleBuffer) -> Int {
    if let val = CMGetAttachment(
      sampleBuffer,
      key: RPVideoSampleOrientationKey as CFString,
      attachmentModeOut: nil
    ) as? NSNumber {
      return val.intValue
    }
    return 1
  }

  private func openUnixSocketIfNeeded() {
    guard clientSocket < 0, !isConnecting else { return }
    isConnecting = true
    defer { isConnecting = false }

    guard let containerUrl = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupIdentifier) else {
      return
    }
    let socketPath = containerUrl.appendingPathComponent(socketFilename).path

    for _ in 0..<10 {
      let fd = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
      guard fd >= 0 else { return }

      var noSigPipe: Int32 = 1
      Darwin.setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &noSigPipe, socklen_t(MemoryLayout<Int32>.size))

      var addr = sockaddr_un()
      addr.sun_family = sa_family_t(AF_UNIX)
      let pathBytes = socketPath.utf8CString
      let maxLen = MemoryLayout.size(ofValue: addr.sun_path)
      guard pathBytes.count <= maxLen else {
        Darwin.close(fd)
        return
      }
      withUnsafeMutablePointer(to: &addr.sun_path) { ptr in
        ptr.withMemoryRebound(to: CChar.self, capacity: maxLen) { dest in
          for (i, ch) in pathBytes.enumerated() {
            dest[i] = ch
          }
        }
      }

      let addrLen = socklen_t(MemoryLayout<sockaddr_un>.size)
      let connected = withUnsafePointer(to: &addr) { ptr in
        ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
          Darwin.connect(fd, sockPtr, addrLen)
        }
      }

      if connected == 0 {
        clientSocket = fd
        return
      }
      Darwin.close(fd)
      Thread.sleep(forTimeInterval: 0.15)
    }
  }

  private func sendFrame(jpegData: Data, width: Int, height: Int, orientation: Int) {
    if clientSocket < 0 {
      openUnixSocketIfNeeded()
    }
    guard clientSocket >= 0 else { return }

    let header =
      "HTTP/1.1 200 OK\r\n" +
      "Content-Length: \(jpegData.count)\r\n" +
      "Buffer-Width: \(width)\r\n" +
      "Buffer-Height: \(height)\r\n" +
      "Buffer-Orientation: \(orientation)\r\n\r\n"

    guard let headerData = header.data(using: .utf8) else { return }
    var packet = Data(capacity: headerData.count + jpegData.count)
    packet.append(headerData)
    packet.append(jpegData)

    let ok = writeAll(fd: clientSocket, data: packet)
    if !ok {
      closeUnixSocket()
    }
  }

  private func writeAll(fd: Int32, data: Data) -> Bool {
    return data.withUnsafeBytes { rawBuf -> Bool in
      guard let base = rawBuf.baseAddress else { return false }
      var offset = 0
      let total = rawBuf.count
      while offset < total {
        let written = Darwin.send(fd, base.advanced(by: offset), total - offset, 0)
        if written <= 0 {
          return false
        }
        offset += written
      }
      return true
    }
  }

  private func closeUnixSocket() {
    if clientSocket >= 0 {
      Darwin.close(clientSocket)
      clientSocket = -1
    }
  }

  deinit {
    closeUnixSocket()
  }
}
