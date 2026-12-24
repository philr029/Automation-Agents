#if canImport(CoreImage)
import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import HorizonCore

/// Applies `Adjustments` with Core Image. Not compiled on Linux; verify in Xcode.
public struct ImageRenderer: @unchecked Sendable {
    public static let maxOutputLongEdge = 6000
    private let context: CIContext

    public init(context: CIContext = CIContext(options: [.cacheIntermediates: false])) {
        self.context = context
    }

    public func apply(_ adjustments: Adjustments, to input: CIImage, seed: UInt32 = 1) -> CIImage {
        let a = adjustments.clamped()
        var image = input
        let full = image.extent

        if a.crop != .full {
            // NormalizedRect is top-left origin; Core Image is bottom-left.
            let rect = CGRect(
                x: full.minX + a.crop.x * full.width,
                y: full.minY + (1 - a.crop.y - a.crop.height) * full.height,
                width: a.crop.width * full.width,
                height: a.crop.height * full.height
            )
            image = image.cropped(to: rect).transformed(by: .init(translationX: -rect.minX, y: -rect.minY))
        }
        if a.quarterTurns != 0 {
            image = image.transformed(by: CGAffineTransform(rotationAngle: -CGFloat(a.quarterTurns) * .pi / 2))
            image = image.transformed(by: .init(translationX: -image.extent.minX, y: -image.extent.minY))
        }
        let extent = image.extent

        if a.exposure != 0 {
            let f = CIFilter.exposureAdjust(); f.inputImage = image; f.ev = Float(a.exposure)
            image = f.outputImage ?? image
        }
        if a.brightness != 0 || a.contrast != 0 || a.saturation != 0 {
            let f = CIFilter.colorControls(); f.inputImage = image
            f.brightness = Float(a.ciBrightness); f.contrast = Float(a.ciContrast); f.saturation = Float(a.ciSaturation)
            image = f.outputImage ?? image
        }
        if a.temperature != 0 {
            let f = CIFilter.temperatureAndTint(); f.inputImage = image
            f.neutral = CIVector(x: a.ciNeutralTemperature, y: 0); f.targetNeutral = CIVector(x: 6500, y: 0)
            image = f.outputImage ?? image
        }
        if a.blur > 0 {
            let radius = a.ciBlurRadius(longEdge: Int(max(extent.width, extent.height)))
            image = image.clampedToExtent().applyingGaussianBlur(sigma: radius).cropped(to: extent)
        }
        if let stops = a.overlay.stops, a.overlayOpacity > 0 {
            let g = CIFilter.linearGradient()
            g.point0 = CGPoint(x: 0, y: extent.maxY); g.point1 = CGPoint(x: 0, y: extent.minY)
            let topAlpha = a.overlay == .fade ? 0 : a.overlayOpacity
            g.color0 = CIColor(red: stops.top.red, green: stops.top.green, blue: stops.top.blue, alpha: topAlpha)
            g.color1 = CIColor(red: stops.bottom.red, green: stops.bottom.green, blue: stops.bottom.blue, alpha: a.overlayOpacity)
            if let overlay = g.outputImage?.cropped(to: extent) { image = overlay.composited(over: image) }
        }
        if a.vignette > 0 {
            let f = CIFilter.vignette(); f.inputImage = image
            f.intensity = Float(a.vignette * 1.6); f.radius = Float(max(extent.width, extent.height) * 0.6)
            image = f.outputImage ?? image
        }
        if a.grain > 0, let noise = CIFilter.randomGenerator().outputImage {
            let mono = CIFilter.colorMatrix(); mono.inputImage = noise.transformed(by: .init(translationX: CGFloat(seed % 997), y: CGFloat(seed % 613)))
            let k = CGFloat(a.grain * 0.18)
            mono.rVector = CIVector(x: k, y: 0, z: 0, w: 0); mono.gVector = CIVector(x: k, y: 0, z: 0, w: 0); mono.bVector = CIVector(x: k, y: 0, z: 0, w: 0)
            mono.aVector = CIVector(x: 0, y: 0, z: 0, w: 0); mono.biasVector = CIVector(x: -k / 2, y: -k / 2, z: -k / 2, w: 1)
            if let grain = mono.outputImage?.cropped(to: extent) {
                let blend = CIFilter.additionCompositing(); blend.inputImage = grain; blend.backgroundImage = image
                image = blend.outputImage?.cropped(to: extent) ?? image
            }
        }
        return image.cropped(to: extent)
    }

    /// Crops to the device aspect (aspect-fill) and scales to the device's pixel size.
    public func resized(_ image: CIImage, for device: DeviceKind, offsetX: Double = 0, offsetY: Double = 0) -> CIImage {
        let target = device.pixelSize
        let source = PixelSize(width: Int(image.extent.width), height: Int(image.extent.height))
        let crop = CropMath.aspectFillCrop(source: source, targetAspect: target.aspect, offsetX: offsetX, offsetY: offsetY)
        var a = Adjustments(); a.crop = crop
        let cropped = apply(a, to: image)
        let scale = CGFloat(target.width) / max(cropped.extent.width, 1)
        return cropped.transformed(by: .init(scaleX: scale, y: scale))
    }

    public func jpegData(_ image: CIImage, quality: Double = 0.92) -> Data? {
        let longEdge = max(image.extent.width, image.extent.height)
        guard longEdge > 0, longEdge <= CGFloat(Self.maxOutputLongEdge) * 1.01 else { return nil }
        guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        return context.jpegRepresentation(of: image, colorSpace: space, options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): quality])
    }

    public func cgImage(_ image: CIImage) -> CGImage? { context.createCGImage(image, from: image.extent) }
}
#endif
