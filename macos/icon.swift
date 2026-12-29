import Cocoa
let mark=NSImage(contentsOfFile:"assets/review-ui/symbol.svg")!
for pt in [16,32,128,256,512] {
    for scale in [1,2] {
        let px=pt*scale, s=CGFloat(px)
        let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:px,pixelsHigh:px,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current=NSGraphicsContext(bitmapImageRep:bitmap)!
        NSColor.white.setFill()
        NSBezierPath(roundedRect:NSRect(x:s*0.09,y:s*0.09,width:s*0.82,height:s*0.82),xRadius:s*0.18,yRadius:s*0.18).fill()
        mark.draw(in:NSRect(x:s*0.195,y:s*0.195,width:s*0.61,height:s*0.61))
        NSGraphicsContext.restoreGraphicsState()
        let name="icon_\(pt)x\(pt)"+(scale==1 ? "" : "@2x")+".png"
        try! bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:CommandLine.arguments[1]).appendingPathComponent(name))
    }
}
