import { NativeSelect } from '@/components/common/NativeSelect'

import { availableChannelTypes, encodeChannel, LOCATION_TYPE_LABELS, parseChannel, type ChannelFilter } from './channels'
import { useMyLocations } from './queries'

/** Channel / location filter built from the caller's accessible locations (api.locations.mine()). */
export function ChannelSelect({
  value,
  onChange,
  className = 'w-64',
  id,
}: {
  value: ChannelFilter
  onChange: (value: ChannelFilter) => void
  className?: string
  id?: string
}) {
  const locations = useMyLocations()
  const list = locations.data ?? []
  const types = availableChannelTypes(list)
  return (
    <NativeSelect id={id} className={className} aria-label="Location filter" value={encodeChannel(value)} onChange={(e) => onChange(parseChannel(e.target.value))}>
      <option value="">All my locations</option>
      {types.length > 1 &&
        types.map((t) => (
          <option key={t} value={`type:${t}`}>
            {t === 'retail' ? 'All retail shops' : 'All warehouses'}
          </option>
        ))}
      {list.map((w) => (
        <option key={w.id} value={`loc:${w.id}`}>
          {w.code} — {w.name} ({LOCATION_TYPE_LABELS[w.locationType]}){w.isActive ? '' : ' · inactive'}
        </option>
      ))}
    </NativeSelect>
  )
}
