import { NativeSelect } from '@/components/common/NativeSelect'
import type { LocationType } from '@/data/models'

import { availableChannelTypes, encodeChannel, LOCATION_TYPE_LABELS, parseChannel, type ChannelFilter } from './channels'
import { useMyLocations } from './queries'

const ALL_OF_TYPE: Record<LocationType, string> = { retail: 'All retail shops', warehouse: 'All warehouses' }

/**
 * Channel / location filter built from the caller's accessible locations (api.locations.mine()).
 * With `locationType` the choice is locked to that channel: "all shops/warehouses" or one of them.
 */
export function ChannelSelect({
  value,
  onChange,
  className = 'w-64',
  id,
  locationType,
}: {
  value: ChannelFilter
  onChange: (value: ChannelFilter) => void
  className?: string
  id?: string
  locationType?: LocationType
}) {
  const locations = useMyLocations()
  const all = locations.data ?? []
  const list = locationType ? all.filter((w) => w.locationType === locationType) : all
  const types = availableChannelTypes(all)
  return (
    <NativeSelect id={id} className={className} aria-label="Location filter" value={encodeChannel(value)} onChange={(e) => onChange(parseChannel(e.target.value))}>
      {locationType ? (
        <option value={`type:${locationType}`}>{ALL_OF_TYPE[locationType]}</option>
      ) : (
        <>
          <option value="">All my locations</option>
          {types.length > 1 &&
            types.map((t) => (
              <option key={t} value={`type:${t}`}>
                {ALL_OF_TYPE[t]}
              </option>
            ))}
        </>
      )}
      {list.map((w) => (
        <option key={w.id} value={`loc:${w.id}`}>
          {w.code} — {w.name}
          {locationType ? '' : ` (${LOCATION_TYPE_LABELS[w.locationType]})`}
          {w.isActive ? '' : ' · inactive'}
        </option>
      ))}
    </NativeSelect>
  )
}
