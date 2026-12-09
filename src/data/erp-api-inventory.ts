/**
 * API for retail/warehouse inventory, transfers, brands and pricing extensions.
 * All access control is enforced in PostgreSQL (RLS + SECURITY DEFINER
 * functions with location checks); these calls only shape data for the UI.
 */
import type { DbPort } from './db-port'
import { AppError } from './errors'
import type {
  AttributeScope,
  Brand,
  CustomerPrice,
  InTransitRow,
  InventoryPositionRow,
  LocationAccess,
  LowStockRow,
  PriceSuggestion,
  PriceTier,
  ReorderLevel,
  StockTransfer,
  StockTransferItem,
  TransferRequestInput,
  VariantCost,
  Warehouse,
} from './models'

const n = (v: number | null | undefined): number => (v === null || v === undefined ? 0 : Number(v))
const nn = (v: number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v))

export function createInventoryExtensions(db: DbPort) {
  const brands = {
    async list(): Promise<Brand[]> {
      const [rows, links] = await Promise.all([
        db.select('brands', { order: [{ col: 'sort_order' }, { col: 'name' }] }),
        db.select('brand_categories'),
      ])
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        sortOrder: r.sort_order,
        isActive: r.is_active,
        categoryIds: links.filter((l) => l.brand_id === r.id).map((l) => l.category_id),
      }))
    },
    /** Creates/updates a brand and replaces its category links. */
    async save(organizationId: string, input: Omit<Brand, 'id'> & { id?: string }): Promise<string> {
      const row = { name: input.name.trim(), sort_order: input.sortOrder, is_active: input.isActive }
      let id = input.id
      if (id) {
        const updated = await db.update('brands', row, { id })
        if (updated.length === 0) throw new AppError('Not saved: you do not have permission to change brands.', '42501')
      } else {
        id = (await db.insert('brands', { ...row, organization_id: organizationId })).id
      }
      const current = (await db.select('brand_categories', { filters: [{ col: 'brand_id', op: 'eq', value: id }] })).map((l) => l.category_id)
      const wanted = new Set(input.categoryIds)
      for (const c of current) if (!wanted.has(c)) await db.delete('brand_categories', { brand_id: id, category_id: c })
      for (const c of wanted) {
        if (!current.includes(c)) await db.insert('brand_categories', { organization_id: organizationId, brand_id: id, category_id: c })
      }
      return id
    },
  }

  const attributeScopes = {
    async list(): Promise<AttributeScope[]> {
      const rows = await db.select('attribute_value_categories')
      return rows.map((r) => ({ attributeValueId: r.attribute_value_id, categoryId: r.category_id }))
    },
    /** Replaces the categories an attribute value applies to (empty = all categories). */
    async set(organizationId: string, attributeValueId: string, categoryIds: string[]): Promise<void> {
      const current = (await db.select('attribute_value_categories', { filters: [{ col: 'attribute_value_id', op: 'eq', value: attributeValueId }] })).map(
        (r) => r.category_id,
      )
      for (const c of current) if (!categoryIds.includes(c)) await db.delete('attribute_value_categories', { attribute_value_id: attributeValueId, category_id: c })
      for (const c of categoryIds) {
        if (!current.includes(c)) {
          await db.insert('attribute_value_categories', { organization_id: organizationId, attribute_value_id: attributeValueId, category_id: c })
        }
      }
    },
  }

  const locations = {
    /** Locations the signed-in user may access (database-enforced). */
    async mine(): Promise<Warehouse[]> {
      const rows = await db.rpc('my_locations')
      return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, locationType: r.location_type, isActive: r.is_active, address: null }))
    },
    async access(): Promise<LocationAccess[]> {
      const rows = await db.select('staff_location_access')
      return rows.map((r) => ({ userId: r.user_id, warehouseId: r.warehouse_id }))
    },
    async setAccess(userId: string, warehouseIds: string[]): Promise<void> {
      await db.rpc('set_staff_locations', { p_user_id: userId, p_warehouse_ids: warehouseIds })
    },
  }

  const mapTransfer = (r: Awaited<ReturnType<typeof db.select<'stock_transfer_details'>>>[number]): StockTransfer => ({
    id: r.id!,
    transferNumber: r.transfer_number!,
    status: r.status!,
    transferDate: r.transfer_date!,
    notes: r.notes,
    fromWarehouseId: r.from_warehouse_id!,
    fromName: r.from_name,
    fromType: r.from_type,
    toWarehouseId: r.to_warehouse_id!,
    toName: r.to_name,
    toType: r.to_type,
    requestedByName: r.requested_by_name,
    requestedAt: r.requested_at,
    approvedByName: r.approved_by_name,
    approvedAt: r.approved_at,
    dispatchedByName: r.dispatched_by_name,
    dispatchedAt: r.dispatched_at,
    receivedByName: r.received_by_name,
    receivedAt: r.received_at,
    closedAt: r.closed_at,
    closeReason: r.close_reason,
    itemCount: n(r.item_count),
    totalMeters: n(r.total_meters),
    totalPieces: n(r.total_pieces),
    createdAt: r.created_at!,
  })

  const transfers = {
    async list(filters: { status?: StockTransfer['status'][]; since?: string; limit?: number } = {}): Promise<StockTransfer[]> {
      const rows = await db.select('stock_transfer_details', {
        filters: [
          ...(filters.status?.length ? [{ col: 'status' as const, op: 'in' as const, value: filters.status }] : []),
          ...(filters.since ? [{ col: 'transfer_date' as const, op: 'gte' as const, value: filters.since }] : []),
        ],
        order: [{ col: 'created_at', ascending: false }],
        limit: filters.limit ?? 300,
      })
      return rows.map(mapTransfer)
    },
    async get(id: string): Promise<{ transfer: StockTransfer; items: StockTransferItem[] }> {
      const [row] = await db.select('stock_transfer_details', { filters: [{ col: 'id', op: 'eq', value: id }] })
      if (!row) throw new AppError('Transfer not found', 'P0002')
      const items = await db.select('stock_transfer_item_details', { filters: [{ col: 'transfer_id', op: 'eq', value: id }], order: [{ col: 'sku' }] })
      return {
        transfer: mapTransfer(row),
        items: items.map((i) => ({
          id: i.id!,
          transferId: i.transfer_id!,
          variantId: i.variant_id!,
          sku: i.sku!,
          productName: i.product_name!,
          uom: i.uom_kind!,
          rollId: i.roll_id,
          rollCode: i.roll_code,
          quantity: n(i.quantity),
        })),
      }
    },
    async request(input: TransferRequestInput): Promise<string> {
      return db.rpc('request_stock_transfer', {
        p_from_warehouse_id: input.fromWarehouseId,
        p_to_warehouse_id: input.toWarehouseId,
        p_items: input.items.map((i) => ('rollId' in i ? { variant_id: i.variantId, roll_id: i.rollId } : { variant_id: i.variantId, quantity: i.quantity })),
        p_transfer_date: input.transferDate ?? undefined,
        p_notes: input.notes ?? undefined,
        p_request_key: input.requestKey,
      })
    },
    approve: (id: string) => db.rpc('approve_stock_transfer', { p_transfer_id: id }),
    reject: (id: string, reason: string) => db.rpc('reject_stock_transfer', { p_transfer_id: id, p_reason: reason }),
    cancel: (id: string, reason: string) => db.rpc('cancel_stock_transfer', { p_transfer_id: id, p_reason: reason }),
    dispatch: (id: string) => db.rpc('dispatch_stock_transfer', { p_transfer_id: id }),
    receive: (id: string) => db.rpc('receive_stock_transfer', { p_transfer_id: id }),
    async inTransit(): Promise<InTransitRow[]> {
      const rows = await db.select('stock_in_transit')
      return rows.map((r) => ({
        transferId: r.transfer_id!,
        transferNumber: r.transfer_number!,
        fromWarehouseId: r.from_warehouse_id!,
        toWarehouseId: r.to_warehouse_id!,
        variantId: r.variant_id!,
        rollId: r.roll_id,
        quantity: n(r.quantity),
        dispatchedAt: r.dispatched_at,
      }))
    },
  }

  const reorder = {
    async list(): Promise<ReorderLevel[]> {
      const rows = await db.select('stock_reorder_levels')
      return rows.map((r) => ({ variantId: r.variant_id, warehouseId: r.warehouse_id, minQuantity: n(r.min_quantity) }))
    },
    /** null or 0 removes the reorder level. */
    set: (variantId: string, warehouseId: string, minQuantity: number | null) =>
      db.rpc('set_reorder_level', { p_variant_id: variantId, p_warehouse_id: warehouseId, p_min_quantity: minQuantity as number }),
    async lowStock(): Promise<LowStockRow[]> {
      const rows = await db.select('low_stock', { order: [{ col: 'location_type' }, { col: 'product_name' }] })
      return rows.map((r) => ({
        variantId: r.variant_id!,
        warehouseId: r.warehouse_id!,
        locationName: r.location_name!,
        locationType: r.location_type!,
        sku: r.sku!,
        productName: r.product_name!,
        brandName: r.brand_name,
        categoryName: r.category_name!,
        size: r.size,
        uom: r.uom_kind!,
        minQuantity: n(r.min_quantity),
        quantity: n(r.quantity),
      }))
    },
  }

  const reports = {
    /** Stock per variant × accessible location (RLS-filtered); costs only with costs.view. */
    async inventoryPosition(): Promise<InventoryPositionRow[]> {
      const rows = await db.select('inventory_position', { order: [{ col: 'product_name' }, { col: 'sku' }] })
      return rows.map((r) => ({
        variantId: r.variant_id!,
        warehouseId: r.warehouse_id!,
        locationName: r.location_name!,
        locationType: r.location_type!,
        uom: r.uom_kind!,
        quantity: n(r.quantity),
        rollCount: r.roll_count,
        sku: r.sku!,
        productId: r.product_id!,
        productName: r.product_name!,
        categoryId: r.category_id!,
        categoryName: r.category_name!,
        brandId: r.brand_id,
        brandName: r.brand_name,
        size: r.size,
        colour: r.colour,
        design: r.design,
        retailPrice: nn(r.retail_price),
        wholesalePrice: nn(r.wholesale_price),
        unitCost: nn(r.unit_cost),
        stockValue: nn(r.stock_value),
      }))
    },
  }

  const costs = {
    async current(variantIds?: string[]): Promise<VariantCost[]> {
      const rows = await db.select('variant_cost_current', {
        filters: variantIds?.length ? [{ col: 'variant_id', op: 'in', value: variantIds }] : [],
      })
      return rows.map((r) => ({ variantId: r.variant_id!, cost: n(r.cost), effectiveFrom: r.effective_from! }))
    },
  }

  const customerPrices = {
    async list(filters: { customerId?: string; variantId?: string } = {}): Promise<CustomerPrice[]> {
      const rows = await db.select('customer_prices', {
        filters: [
          ...(filters.customerId ? [{ col: 'customer_id' as const, op: 'eq' as const, value: filters.customerId }] : []),
          ...(filters.variantId ? [{ col: 'variant_id' as const, op: 'eq' as const, value: filters.variantId }] : []),
        ],
      })
      return rows.map((r) => ({ customerId: r.customer_id, variantId: r.variant_id, price: n(r.price), notes: r.notes, updatedAt: r.updated_at }))
    },
    async save(organizationId: string, input: { customerId: string; variantId: string; price: number; notes?: string | null }): Promise<void> {
      const patch = { price: input.price, notes: input.notes?.trim() || null }
      const updated = await db.update('customer_prices', patch, { customer_id: input.customerId, variant_id: input.variantId })
      if (updated.length === 0) {
        await db.insert('customer_prices', { ...patch, organization_id: organizationId, customer_id: input.customerId, variant_id: input.variantId })
      }
    },
    async remove(customerId: string, variantId: string): Promise<void> {
      const deleted = await db.delete('customer_prices', { customer_id: customerId, variant_id: variantId })
      if (deleted.length === 0) throw new AppError('Not removed: not found or no permission.', '42501')
    },
  }

  const priceSuggestions = {
    async list(status?: PriceSuggestion['status']): Promise<PriceSuggestion[]> {
      const rows = await db.select('price_suggestions', {
        filters: status ? [{ col: 'status', op: 'eq', value: status }] : [],
        order: [{ col: 'created_at', ascending: false }],
        limit: 1000,
      })
      return rows.map((r) => ({
        id: r.id,
        variantId: r.variant_id,
        tier: r.tier,
        suggestedPrice: n(r.suggested_price),
        source: r.source,
        status: r.status,
        notes: r.notes,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
        approvedPrice: nn(r.approved_price),
      }))
    },
    /** Records proposed prices WITHOUT publishing them (catalog.manage). */
    suggest: (items: { variantId: string; tier: PriceTier; price: number; source?: string; notes?: string }[]) =>
      db.rpc('suggest_prices', {
        p_items: items.map((i) => ({ variant_id: i.variantId, tier: i.tier, price: i.price, source: i.source ?? 'import', notes: i.notes ?? null })),
      }),
    /** Approve (optionally with an edited price) or reject (pricing.manage). */
    review: (id: string, approve: boolean, price?: number) =>
      db.rpc('review_price_suggestion', { p_suggestion_id: id, p_approve: approve, p_price: price }),
  }

  return { brands, attributeScopes, locations, transfers, reorder, reports, costs, customerPrices, priceSuggestions }
}
