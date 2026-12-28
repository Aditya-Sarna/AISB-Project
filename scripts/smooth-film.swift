// Makes extension/media/opening.mp4 from the website's film (30 frames a second): 60 a second, a little slower, and slowing
// to a stop at the end. macOS 15.4 or newer draws the pictures in between.   swift scripts/smooth-film.swift <film> <new film>
import AVFoundation
import VideoToolbox

let film = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1])), out = URL(fileURLWithPath: CommandLine.arguments[2])
let track = film.tracks(withMediaType: .video)[0], w = Int(track.naturalSize.width), h = Int(track.naturalSize.height)
guard let config = VTFrameRateConversionConfiguration(frameWidth: w, frameHeight: h, usePrecomputedFlow: false, qualityPrioritization: .quality, revision: .revision1) else { fatalError("this Mac can't convert films") }
let reader = try AVAssetReader(asset: film), source = AVAssetReaderTrackOutput(track: track, outputSettings: config.sourcePixelBufferAttributes)
reader.add(source); reader.startReading()
var frames: [CVPixelBuffer] = []
while let s = source.copyNextSampleBuffer() { if let b = CMSampleBufferGetImageBuffer(s) { frames.append(b) } }

// Which moment of the old film (in frames) shows at each new frame: a steady 0.85 of its speed, then easing out over the last second.
let last = Double(frames.count - 1), speed = 0.85 * 30 / 60, slow = 60.0, steady = (last - speed * slow / 2) / speed
let count = Int(steady + slow) + 1
func moment(_ n: Int) -> Double {
  let t = Double(n); if t <= steady { return t * speed }
  let u = min(slow, t - steady); return min(last, steady * speed + speed * (u - u * u / (2 * slow)))
}

var pool: CVPixelBufferPool?
CVPixelBufferPoolCreate(nil, nil, config.destinationPixelBufferAttributes as CFDictionary, &pool)
let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 14_000_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoExpectedSourceFrameRateKey: 60, AVVideoMaxKeyFrameIntervalKey: 60]])
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
writer.add(input); writer.startWriting(); writer.startSession(atSourceTime: .zero)

let processor = VTFrameProcessor()
try processor.startSession(configuration: config)
for n in 0..<count {
  let m = n == count - 1 ? last : moment(n), i = min(Int(m), frames.count - 2), phase = m - Double(i)
  var picture = phase < 0.02 ? frames[i] : frames[i + 1]
  if phase >= 0.02 && phase <= 0.98 {
    var made: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, pool!, &made); picture = made!
    let at = { (k: Int) in CMTime(value: CMTimeValue(k * 1000), timescale: 30000) }
    let p = VTFrameRateConversionParameters(sourceFrame: VTFrameProcessorFrame(buffer: frames[i], presentationTimeStamp: at(i))!, nextFrame: VTFrameProcessorFrame(buffer: frames[i + 1], presentationTimeStamp: at(i + 1))!,
      opticalFlow: nil, interpolationPhase: [Float(phase)], submissionMode: .random, destinationFrames: [VTFrameProcessorFrame(buffer: picture, presentationTimeStamp: CMTime(value: CMTimeValue((Double(i) + phase) * 1000), timescale: 30000))!])!
    let wait = DispatchSemaphore(value: 0); var failed: Error?
    processor.process(parameters: p) { _, e in failed = e; wait.signal() }
    wait.wait(); if let failed { throw failed }
    CVBufferPropagateAttachments(frames[i], picture)
  }
  while !input.isReadyForMoreMediaData { usleep(2000) }
  adaptor.append(picture, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: 60))
}
processor.endSession()
input.markAsFinished()
let end = DispatchSemaphore(value: 0); writer.finishWriting { end.signal() }; end.wait()
print("\(frames.count) frames became \(count): \(Double(count) / 60) s", writer.error.map { "\($0)" } ?? "")
