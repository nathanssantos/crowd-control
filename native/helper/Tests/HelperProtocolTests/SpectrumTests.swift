import Foundation
import HelperProtocol
import Testing

private func center(ofBand band: Int) -> Double {
    let edges = SpectrumBands.edges()
    return (edges[band] * edges[band + 1]).squareRoot()
}

private func bands(_ samples: [Float], sampleRate: Int, scale: BandScale = SpectrumBands.capture) -> [Double] {
    BandAnalyzer.decibels(of: samples, sampleRate: Double(sampleRate)).map(scale.value(ofDbfs:))
}

private let smallLeak = 0.1

private let someUptime: UInt64 = 5_000_000_000

private func at(seconds: Double) -> UInt64 {
    someUptime + UInt64(seconds * 1e9)
}

@Suite struct Spectrum {
    @Test func theBandsAreTwentyFourEqualMelStepsFromEightyHertzToEightKilohertz() {
        let edges = SpectrumBands.edges()
        let mel = { (hertz: Double) in 2_595 * log10(1 + hertz / 700) }
        #expect(edges.count == 25)
        #expect(abs(edges[0] - 80) < 1e-9)
        #expect(abs(edges[24] - 8_000) < 1e-9)
        let steps = zip(edges.dropFirst(), edges).map { mel($0) - mel($1) }
        #expect(steps.allSatisfy { abs($0 - steps[0]) < 1e-6 })
        #expect(abs(edges[12] - 1_905) < 1)
    }

    @Test func theWindowIsFineEnoughForTheLowestBandAtEveryRate() {
        #expect(SpectrumBands.windowSize(forSampleRate: 16_000) == 1_024)
        #expect(SpectrumBands.windowSize(forSampleRate: 24_000) == 2_048)
        #expect(SpectrumBands.windowSize(forSampleRate: 48_000) == 4_096)
    }

    @Test(arguments: [16_000, 24_000, 48_000].flatMap { rate in (0..<SpectrumBands.count).map { (rate, $0) } })
    func aPureToneLightsItsBandAndNoOther(sampleRate: Int, band: Int) {
        let tone = SineTone(frequency: center(ofBand: band), amplitude: 0.02).samples(
            seconds: 0.3, sampleRate: sampleRate)
        let values = bands(tone, sampleRate: sampleRate)
        #expect(values[band] > 0.6)
        let others = values.enumerated().filter { $0.offset != band }.map(\.element)
        #expect(others.allSatisfy { $0 <= smallLeak }, "\(values)")
    }

    @Test func silenceGivesZeros() {
        #expect(
            bands(Signal.silence(seconds: 0.3, sampleRate: 16_000), sampleRate: 16_000)
                == [Double](repeating: 0, count: 24))
        let floorNoise = SineTone(frequency: 1_000, amplitude: 0.000_05).samples(seconds: 0.3, sampleRate: 16_000)
        #expect(bands(floorNoise, sampleRate: 16_000).allSatisfy { $0 == 0 })
    }

    @Test func speechMovesManyBands() {
        let speech = Signal.speechLike(amplitude: 0.1, seconds: 2, sampleRate: 16_000)
        let analyzer = BandAnalyzer(sampleRate: 16_000)
        var frames: [[Double]] = []
        let step = 528
        var index = 0
        while index + step <= speech.count {
            analyzer.add(Array(speech[index..<(index + step)]), at: at(seconds: Double(index) / 16_000))
            frames.append(analyzer.take(scale: SpectrumBands.capture, at: at(seconds: Double(index + step) / 16_000)))
            index += step
        }
        let lit = frames.map { $0.filter { $0 > 0.2 }.count }
        #expect((lit.max() ?? 0) >= 12)
        let moving = (0..<24).filter { band in
            let values = frames.map { $0[band] }
            return (values.max() ?? 0) - (values.min() ?? 0) > 0.3
        }
        #expect(moving.count >= 12)
    }

    @Test func aSideWithNothingNewForLongerThanItsLastBurstGivesZeros() {
        let analyzer = BandAnalyzer(sampleRate: 16_000)
        #expect(analyzer.take(scale: SpectrumBands.capture, at: at(seconds: 0)) == [Double](repeating: 0, count: 24))
        analyzer.add(
            SineTone(frequency: 1_000, amplitude: 0.5).samples(seconds: 0.1, sampleRate: 16_000), at: at(seconds: 0))
        #expect(analyzer.take(scale: SpectrumBands.capture, at: at(seconds: 0.1)).contains { $0 > 0 })
        #expect(analyzer.take(scale: SpectrumBands.capture, at: at(seconds: 0.3)) == [Double](repeating: 0, count: 24))
    }

    @Test func audioThatArrivesInBurstsIsPlayedOutSoEveryFrameHasItsSpectrum() {
        let burstSeconds = 0.1
        let frameSeconds = 0.033
        let tone = SineTone(frequency: center(ofBand: 10), amplitude: 0.02).samples(seconds: 1, sampleRate: 16_000)
        let burst = Int(burstSeconds * 16_000)
        let analyzer = BandAnalyzer(sampleRate: 16_000)
        var frames: [[Double]] = []
        var nextBurst = 0
        var time = 0.0
        while time < 1 {
            while nextBurst * burst < tone.count, Double(nextBurst) * burstSeconds <= time {
                analyzer.add(
                    Array(tone[(nextBurst * burst)..<((nextBurst + 1) * burst)]),
                    at: at(seconds: Double(nextBurst + 1) * burstSeconds))
                nextBurst += 1
            }
            frames.append(analyzer.take(scale: SpectrumBands.capture, at: at(seconds: time + burstSeconds)))
            time += frameSeconds
        }
        let afterTheFirstWindow = frames.dropFirst(3)
        #expect(afterTheFirstWindow.allSatisfy { $0[10] > 0.6 }, "\(frames.map { $0[10] })")
        let afterTheEnd = analyzer.take(scale: SpectrumBands.capture, at: at(seconds: 1 + burstSeconds + 0.2))
        #expect(afterTheEnd == [Double](repeating: 0, count: 24))
    }

    @Test func aSteadySoundInBurstsGivesALevelInEveryFrameWithNoZeroWhileItSounds() {
        let burstSeconds = 0.1
        let frameSeconds = 0.033
        let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 1, sampleRate: 48_000)
        let burst = Int(burstSeconds * 48_000)
        let analyzer = BandAnalyzer(sampleRate: 48_000)
        var levels: [Double] = []
        var nextBurst = 0
        var time = 0.0
        while time < 1.3 {
            while nextBurst * burst < tone.count, Double(nextBurst) * burstSeconds <= time {
                analyzer.add(
                    Array(tone[(nextBurst * burst)..<((nextBurst + 1) * burst)]),
                    at: at(seconds: Double(nextBurst + 1) * burstSeconds))
                nextBurst += 1
            }
            levels.append(analyzer.takeReading(at: at(seconds: time + burstSeconds)).rootMeanSquare)
            time += frameSeconds
        }
        let first = levels.firstIndex { $0 > 0 } ?? 0
        let last = levels.lastIndex { $0 > 0 } ?? 0
        #expect(!levels[first...last].contains(0), "\(levels)")
        let sounding = levels.dropFirst(1).prefix(25)
        #expect(sounding.allSatisfy { abs($0 - 0.5 / 2.0.squareRoot()) < 0.02 }, "\(levels)")
        #expect(levels.last == 0)
    }

    @Test func theScaleIsLinearInDecibelsBetweenItsFloorAndItsCeiling() {
        let scale = BandScale(floorDbfs: -80, ceilingDbfs: -30)
        #expect(scale.value(ofDbfs: -120) == 0)
        #expect(scale.value(ofDbfs: -80) == 0)
        #expect(scale.value(ofDbfs: -55) == 0.5)
        #expect(scale.value(ofDbfs: -30) == 1)
        #expect(scale.value(ofDbfs: 0) == 1)
    }

    @Test func aFullScaleSineReadsAsItsMeanSquareInItsBand() {
        let decibels = BandAnalyzer.decibels(
            of: SineTone(frequency: center(ofBand: 12), amplitude: 1).samples(seconds: 0.3, sampleRate: 16_000),
            sampleRate: 16_000)
        #expect(abs(decibels[12] - 20 * log10(1 / 2.0.squareRoot())) < 0.5)
    }
}
