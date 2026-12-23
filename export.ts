import { ctx, surface, type Surface } from './pixels'

export type Format = 'psd' | 'jpg' | 'png' | 'pdf' | 'cmyk'
declare global {
  interface Window {
    framecut?: { chooseSave(name: string): Promise<{ format: Format; ticket: string } | undefined> }
  }
}

// Encode the visible composite in strips so a 600 ppi page doesn't need another full RGB copy.
async function pdfImage(canvas: Surface) {
  const g = ctx(canvas)
  const { width, height } = canvas
  const compressor = new CompressionStream('deflate')
  const encoded = new Response(compressor.readable).blob()
  const stream = compressor.writable.getWriter()
  try {
    const rgb = new Uint8Array(width * 64 * 3)
    for (let y = 0; y < height; y += 64) {
      const rgba = g.getImageData(0, y, width, Math.min(64, height - y)).data
      for (let i = 0, j = 0; i < rgba.length; i += 4) {
        const a = rgba[i + 3]
        for (let c = 0; c < 3; c++) rgb[j++] = Math.round(255 - ((255 - rgba[i + c]) * a) / 255)
      }
      await stream.write(rgb.subarray(0, (rgba.length / 4) * 3))
    }
    await stream.close()
    return await encoded
  } catch (error) {
    await stream.abort(error).catch(() => {})
    await encoded.catch(() => {})
    throw error
  }
}

// Single-page PDF 1.6 with one RGB image. UserUnit handles pages over 14,400 pt.
export async function pdfFile(canvas: Surface, ppi: number, jpeg?: Blob) {
  const { width, height } = canvas
  if (!Number.isFinite(ppi) || ppi <= 0) throw Error('解像度を確認してください。')
  const image = jpeg ?? (await pdfImage(canvas))
  const unit = Math.max(1, Math.ceil((Math.max(width, height) * 72) / ppi / 14400))
  const w = ((width * 72) / ppi / unit).toFixed(6)
  const h = ((height * 72) / ppi / unit).toFixed(6)
  const parts: BlobPart[] = []
  const offsets: number[] = []
  let size = 0
  function add(part: string | Blob) {
    parts.push(part)
    size += typeof part === 'string' ? part.length : part.size // All PDF syntax below is ASCII.
  }
  function object(...body: (string | Blob)[]) {
    offsets.push(size)
    add(offsets.length + ' 0 obj\n')
    body.forEach(add)
    add('\nendobj\n')
  }
  add('%PDF-1.6\n')
  add(new Blob([new Uint8Array([37, 226, 227, 207, 211, 10])]))
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object('<< /Type /Pages /Count 1 /Kids [3 0 R] >>')
  object(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
      w +
      ' ' +
      h +
      '] /UserUnit ' +
      unit +
      ' /Resources << /XObject << /Im 4 0 R >> >> /Contents 5 0 R >>',
  )
  object(
    '<< /Type /XObject /Subtype /Image /Width ' +
      width +
      ' /Height ' +
      height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /' +
      (jpeg ? 'DCTDecode' : 'FlateDecode') +
      ' /Length ' +
      image.size +
      ' >>\nstream\n',
    image,
    '\nendstream',
  )
  const paint = 'q\n' + w + ' 0 0 ' + h + ' 0 0 cm\n/Im Do\nQ\n'
  object('<< /Length ' + paint.length + ' >>\nstream\n' + paint + 'endstream')
  const xref = size
  const count = offsets.length + 1
  add('xref\n0 ' + count + '\n0000000000 65535 f \n')
  for (const offset of offsets) add(String(offset).padStart(10, '0') + ' 00000 n \n')
  add('trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n')
  return new Blob(parts, { type: 'application/pdf' })
}

export async function rasterFile(canvas: Surface, format: 'jpg' | 'png', quality: number, opaque = false) {
  let out = canvas
  if (format === 'jpg' && !opaque) {
    out = surface(canvas.width, canvas.height)
    const g = ctx(out)
    g.fillStyle = 'white'
    g.fillRect(0, 0, out.width, out.height)
    g.drawImage(canvas, 0, 0)
  }
  return new Promise<Blob>((resolve, reject) => {
    out.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('画像を書き出せません。'))),
      format === 'jpg' ? 'image/jpeg' : 'image/png',
      quality,
    )
  })
}
