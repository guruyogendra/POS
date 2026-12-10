import qrcode from 'qrcode-generator'
import { useMemo } from 'react'

/**
 * QR code rendered as SVG (sharp on screen and in print). Error correction "M" with a
 * 4-module quiet zone, which phone cameras scan reliably from another device.
 */
export function QrCode({ value, size = 240, label }: { value: string; size?: number; label: string }) {
  const { cells, count } = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(value, 'Byte')
    qr.make()
    const n = qr.getModuleCount()
    const dark: [number, number][] = []
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) dark.push([c, r])
    return { cells: dark, count: n }
  }, [value])
  const quiet = 4
  const total = count + quiet * 2
  return (
    <svg
      role="img"
      aria-label={label}
      data-qr-value={value}
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className="rounded-md bg-white"
    >
      <rect width={total} height={total} fill="#fff" />
      <path fill="#000" d={cells.map(([x, y]) => `M${x + quiet} ${y + quiet}h1v1h-1z`).join('')} />
    </svg>
  )
}
