// node scripts/build-gallery-bits.mjs (Python with Pillow for WebP encoding).
// Bake the actual bit shader once. Each cell has the same physical scale and
// enough padding for bilinear filtering on high-density screens.
import { registerHooks } from 'node:module'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !specifier.endsWith('.ts')) specifier += '.ts'
    return next(specifier, context)
  },
})
const { BITS } = await import('../src/features/carve3d/bits.ts')
const { shadeBit, framing, FULL } = await import('../src/features/bitlibrary/renderBit.ts')
const skus = [
  'SF1-8-TSC', 'SF1-8-6F3', 'SE1-2500-V90E', 'SF1-8-8DP', 'SF1-8-DC15',
  'SE1-2500-BNUS', 'SF1-8-16D', 'SE1-2500-TB10M', 'SF1-8-V60E', 'SF1-8-3U', 'SF1-8-REC',
]
const tiles = skus.map(sku => {
  const bit = BITS.find(b => b.sku === sku)
  const { top, scale } = framing(bit, FULL)
  const pixels = shadeBit(bit, FULL, true)
  // Extend the straight shank to its full length where the preview crops it.
  const length = Math.round(scale * (bit.overallLength ?? 55))
  return { top: Math.floor(top), scale, length, pixels: Buffer.from(pixels) }
})
const encode = spawnSync('python', ['-c', `
from PIL import Image
import sys, io
atlas = Image.new('RGBA', (128 * ${tiles.length}, 416))
for index, (top, scale, length) in enumerate(${JSON.stringify(tiles.map(t => [t.top,t.scale,t.length]))}):
    frame = Image.frombytes('RGBA', (840,720), sys.stdin.buffer.read(840*720*4))
    body = frame.crop((420-round(10*scale), top-4, 420+round(10*scale), min(720,top+length)))
    if length+4 > body.height:
        extension = body.crop((0,body.height-6,body.width,body.height))
        full = Image.new('RGBA', (body.width,length+4))
        full.paste(body)
        full.paste(extension.resize((body.width,full.height-body.height)),(0,body.height))
        body = full
    body.thumbnail((116,404),Image.Resampling.LANCZOS)
    atlas.paste(body,(index*128+(128-body.width)//2,(416-body.height)//2))
atlas.save(sys.stdout.buffer,format='WEBP',quality=94,method=6)
`], { input: Buffer.concat(tiles.map(t => t.pixels)) })
if (encode.status !== 0) throw encode.error ?? Error(encode.stderr.toString())
writeFileSync('public/images/gallery-bits.webp', encode.stdout)
