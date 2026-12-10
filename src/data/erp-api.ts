import { isAppRole, PERMISSIONS, type Permission } from '@/domain/permissions'

import type { AuthPort } from './auth-port'
import { sanitizeSearch, type DbPort, type Filter, type RowOf } from './db-port'
import { AppError } from './errors'
import { createInventoryExtensions } from './erp-api-inventory'
import type {
  AllocationRecord,
  AppRole,
  AttributeKind,
  AttributeValue,
  BulkDiscountRuleModel,
  BusinessSettings,
  CatalogFilters,
  CatalogItem,
  Category,
  Customer,
  CustomerBalance,
  CustomerInput,
  DiscountLimit,
  FabricCount,
  HsnCode,
  InterestCalculation,
  InvoiceDetail,
  InvoiceSummary,
  LedgerEntryRecord,
  Payment,
  PaymentEvidence,
  PriceHistoryEntry,
  ProductDetail,
  ProductInput,
  Profile,
  ReceiveRollInput,
  RecordPaymentInput,
  Roll,
  RollFilters,
  SaleDraft,
  StaffMember,
  StockLevel,
  StockMovement,
  Supplier,
  SupplierInput,
  TaxRate,
  TaxRateVersion,
  ProductTaxChange,
  PaymentRequest,
  BusinessSettingsInput,
  UpiSettingsInput,
  TransferInput,
  Unit,
  Warehouse,
  WarehouseInput,
} from './models'

const n = (v: number | null | undefined): number => (v === null || v === undefined ? 0 : Number(v))
const nn = (v: number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v))
const blank = (v: string | null | undefined): string | null => {
  const t = v?.trim()
  return t ? t : null
}

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------
function mapSettings(r: RowOf<'business_settings'>): BusinessSettings {
  return {
    legalName: r.legal_name,
    tradeName: r.trade_name,
    gstin: r.gstin,
    pan: r.pan,
    addressLine1: r.address_line1,
    addressLine2: r.address_line2,
    city: r.city,
    stateName: r.state_name,
    stateCode: r.state_code,
    pincode: r.pincode,
    phone: r.phone,
    email: r.email,
    currencyCode: r.currency_code,
    financialYearStartMonth: r.financial_year_start_month,
    defaultCreditDays: r.default_credit_days,
    overdueInterestRatePercent: n(r.overdue_interest_rate),
    interestGraceDays: r.interest_grace_days,
    blockCreditWhenOverdue: r.block_credit_when_overdue,
    retailPricesIncludeTax: r.retail_prices_include_tax,
    wholesalePricesIncludeTax: r.wholesale_prices_include_tax,
    roundOffInvoiceTotal: r.round_off_invoice_total,
    invoicePrefix: r.invoice_prefix,
    invoiceNumberPadding: r.invoice_number_padding,
    invoiceIncludeFinancialYear: r.invoice_include_financial_year,
    invoiceSeparator: r.invoice_separator === '-' ? '-' : '/',
    invoiceTerms: r.invoice_terms,
    remnantThresholdMeters: nn(r.remnant_threshold_meters),
    replenishmentDayOfMonth: r.replenishment_day_of_month,
    upiEnabled: r.upi_enabled,
    upiVpa: r.upi_vpa,
    upiPayeeName: r.upi_payee_name,
    upiMerchantBusinessName: r.upi_merchant_business_name,
    upiMerchantPhone: r.upi_merchant_phone,
  }
}

function mapCatalogItem(r: RowOf<'variant_stock'>): CatalogItem {
  return {
    variantId: r.variant_id!,
    productId: r.product_id!,
    sku: r.sku!,
    barcode: r.barcode,
    productCode: r.product_code!,
    productName: r.product_name!,
    categoryId: r.category_id!,
    categoryName: r.category_name!,
    uom: r.uom_kind!,
    hsnCode: r.hsn_code,
    gstRatePercent: nn(r.gst_rate),
    fabricCount: r.fabric_count,
    colour: r.colour,
    width: r.width,
    design: r.design,
    quality: r.quality,
    brandId: r.brand_id,
    brandName: r.brand_name,
    size: r.size,
    fabric: r.fabric,
    dimension: r.dimension,
    length: r.length,
    gsm: r.gsm,
    retailPrice: nn(r.retail_price),
    retailMinPrice: nn(r.retail_min_price),
    wholesalePrice: nn(r.wholesale_price),
    wholesaleMinPrice: nn(r.wholesale_min_price),
    isActive: Boolean(r.variant_is_active && r.product_is_active),
    stockQuantity: n(r.stock_quantity),
    rollCount: n(r.roll_count),
    retailQuantity: n(r.retail_quantity),
    warehouseQuantity: n(r.warehouse_quantity),
  }
}

function mapCustomer(r: RowOf<'customers'>): Customer {
  return {
    id: r.id,
    customerType: r.customer_type,
    name: r.name,
    businessName: r.business_name,
    gstin: r.gstin,
    pan: r.pan,
    phone: r.phone,
    email: r.email,
    addressLine1: r.address_line1,
    addressLine2: r.address_line2,
    city: r.city,
    stateName: r.state_name,
    stateCode: r.state_code,
    pincode: r.pincode,
    creditAllowed: r.credit_allowed,
    creditLimit: nn(r.credit_limit),
    creditDays: r.credit_days,
    interestRatePercent: nn(r.interest_rate),
    notes: r.notes,
    isActive: r.is_active,
  }
}

function mapSupplier(r: RowOf<'suppliers'>): Supplier {
  return {
    id: r.id,
    name: r.name,
    businessName: r.business_name,
    gstin: r.gstin,
    phone: r.phone,
    email: r.email,
    addressLine1: r.address_line1,
    city: r.city,
    stateName: r.state_name,
    stateCode: r.state_code,
    paymentTermsDays: r.payment_terms_days,
    notes: r.notes,
    isActive: r.is_active,
  }
}

function mapRoll(r: RowOf<'roll_details'>): Roll {
  return {
    id: r.id!,
    rollCode: r.roll_code!,
    variantId: r.variant_id!,
    sku: r.sku!,
    productName: r.product_name!,
    warehouseId: r.warehouse_id!,
    warehouseName: r.warehouse_name!,
    locationCode: r.location_code,
    locationType: r.location_type!,
    originalLength: n(r.original_length),
    remainingLength: n(r.remaining_length),
    status: r.status!,
    purchaseReference: r.purchase_reference,
    receivedAt: r.received_at!,
  }
}

function mapPayment(r: RowOf<'payment_details'>): Payment {
  return {
    id: r.id!,
    customerId: r.customer_id,
    customerName: r.customer_name,
    invoiceId: r.invoice_id,
    invoiceNumber: r.invoice_number,
    method: r.method!,
    amount: n(r.amount),
    paymentDate: r.payment_date!,
    status: r.status!,
    reference: r.reference,
    evidence: r.evidence,
    notes: r.notes,
    recordedAt: r.recorded_at!,
    verifiedAt: r.verified_at,
    rejectionReason: r.rejection_reason,
    cashTendered: nn(r.cash_tendered),
    changeReturned: nn(r.change_returned),
    paymentRequestId: r.payment_request_id,
    upiTransactionRef: r.upi_transaction_ref,
  }
}

function mapPaymentRequest(r: RowOf<'payment_requests'>): PaymentRequest {
  return {
    id: r.id,
    invoiceId: r.invoice_id,
    amount: n(r.amount),
    transactionRef: r.transaction_ref,
    payeeVpa: r.payee_vpa,
    payeeName: r.payee_name,
    note: r.note,
    upiUri: r.upi_uri,
    status: r.status as PaymentRequest['status'],
    paymentId: r.payment_id,
    createdAt: r.created_at,
  }
}

function mapInvoiceSummary(r: RowOf<'invoice_balances'>): InvoiceSummary {
  return {
    id: r.invoice_id!,
    invoiceNumber: r.invoice_number!,
    invoiceDate: r.invoice_date!,
    customerId: r.customer_id,
    customerName: '',
    channel: 'retail',
    status: r.status!,
    isCreditSale: Boolean(r.is_credit_sale),
    dueDate: r.due_date,
    grandTotal: n(r.grand_total),
    amountPaid: n(r.amount_paid),
    outstanding: n(r.outstanding),
  }
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
export function createErpApi(db: DbPort, auth: AuthPort) {
  /** Updates and fails loudly when RLS (or a missing row) means nothing was changed. */
  const updateOrFail: DbPort['update'] = async (table, patch, match) => {
    const rows = await db.update(table, patch, match)
    if (rows.length === 0) throw new AppError('Not saved: the record was not found or you do not have permission to change it.', '42501')
    return rows
  }

  const profile = {
    async load(): Promise<Profile | null> {
      const session = await auth.getSession()
      if (!session) return null
      const [row] = await db.select('profiles', { filters: [{ col: 'id', op: 'eq', value: session.userId }] })
      if (!row || !row.is_active) return null
      const [org] = await db.select('organizations', { filters: [{ col: 'id', op: 'eq', value: row.organization_id }] })
      const permissions = ((await db.rpc('my_permissions')) ?? []).filter((p): p is Permission => p in PERMISSIONS)
      if (!isAppRole(row.role)) throw new AppError(`Unknown role ${row.role}`)
      return {
        userId: row.id,
        email: session.email,
        fullName: row.full_name,
        phone: row.phone,
        role: row.role,
        organizationId: row.organization_id,
        organizationName: org?.name ?? '',
        permissions,
      }
    },
    async needsBootstrap(): Promise<boolean> {
      return db.rpc('needs_bootstrap')
    },
    async bootstrap(organizationName: string, ownerFullName: string): Promise<void> {
      await db.rpc('bootstrap_organization', { p_organization_name: organizationName, p_owner_full_name: ownerFullName })
    },
    async updateOwn(userId: string, input: { fullName: string; phone: string | null }): Promise<void> {
      await updateOrFail('profiles', { full_name: input.fullName.trim(), phone: blank(input.phone) }, { id: userId })
    },
  }

  const staff = {
    async list(): Promise<StaffMember[]> {
      const rows = await db.rpc('list_staff')
      return rows.map((r) => ({
        userId: r.user_id,
        email: r.email,
        fullName: r.full_name,
        phone: r.phone,
        role: r.role,
        isActive: r.is_active,
      }))
    },
    async add(email: string, fullName: string, role: AppRole): Promise<void> {
      await db.rpc('add_staff_member', { p_email: email, p_full_name: fullName, p_role: role })
    },
    async update(userId: string, role: AppRole, isActive: boolean): Promise<void> {
      await db.rpc('update_staff_member', { p_user_id: userId, p_role: role, p_is_active: isActive })
    },
  }

  const settings = {
    async get(): Promise<BusinessSettings> {
      const [row] = await db.select('business_settings')
      if (!row) throw new AppError('Business settings not found. Complete the first-time setup.')
      return mapSettings(row)
    },
    /** Owner only (RLS: settings.manage). The database re-checks the UPI ID format and completeness. */
    async updateUpi(organizationId: string, u: UpiSettingsInput): Promise<void> {
      const updated = await db.update(
        'business_settings',
        {
          upi_enabled: u.upiEnabled,
          upi_vpa: blank(u.upiVpa),
          upi_payee_name: blank(u.upiPayeeName),
          upi_merchant_business_name: blank(u.upiMerchantBusinessName),
          upi_merchant_phone: blank(u.upiMerchantPhone),
        },
        { organization_id: organizationId },
      )
      if (updated.length === 0) throw new AppError('Only the owner can change UPI settings.', '42501')
    },
    /** Saves the business profile / GST / invoice / credit settings. UPI settings are saved separately (updateUpi). */
    async update(organizationId: string, s: BusinessSettingsInput): Promise<void> {
      const updated = await db.update(
        'business_settings',
        {
          legal_name: blank(s.legalName),
          trade_name: blank(s.tradeName),
          gstin: blank(s.gstin)?.toUpperCase() ?? null,
          pan: blank(s.pan)?.toUpperCase() ?? null,
          address_line1: blank(s.addressLine1),
          address_line2: blank(s.addressLine2),
          city: blank(s.city),
          state_name: blank(s.stateName),
          state_code: blank(s.stateCode),
          pincode: blank(s.pincode),
          phone: blank(s.phone),
          email: blank(s.email),
          currency_code: s.currencyCode,
          financial_year_start_month: s.financialYearStartMonth,
          default_credit_days: s.defaultCreditDays,
          overdue_interest_rate: s.overdueInterestRatePercent,
          interest_grace_days: s.interestGraceDays,
          block_credit_when_overdue: s.blockCreditWhenOverdue,
          retail_prices_include_tax: s.retailPricesIncludeTax,
          wholesale_prices_include_tax: s.wholesalePricesIncludeTax,
          round_off_invoice_total: s.roundOffInvoiceTotal,
          invoice_prefix: s.invoicePrefix,
          invoice_number_padding: s.invoiceNumberPadding,
          invoice_include_financial_year: s.invoiceIncludeFinancialYear,
          invoice_separator: s.invoiceSeparator,
          invoice_terms: blank(s.invoiceTerms),
          remnant_threshold_meters: s.remnantThresholdMeters,
          replenishment_day_of_month: s.replenishmentDayOfMonth,
        },
        { organization_id: organizationId },
      )
      if (updated.length === 0) throw new AppError('You do not have permission to change settings.', '42501')
    },
    async listTaxRates(): Promise<TaxRate[]> {
      const [rows, schedule] = await Promise.all([
        db.select('tax_rates', { order: [{ col: 'rate' }, { col: 'name' }] }),
        db.select('tax_rate_schedule'),
      ])
      const byId = new Map(schedule.map((s) => [s.tax_rate_id, s]))
      return rows.map((r) => {
        const s = byId.get(r.id)
        return {
          id: r.id,
          name: r.name,
          ratePercent: s?.current_rate != null ? n(s.current_rate) : n(r.rate),
          isActive: r.is_active,
          nextRatePercent: nn(s?.next_rate ?? null),
          nextEffectiveFrom: s?.next_effective_from ?? null,
        }
      })
    },
    /** Creates a rate, or renames / (de)activates one. Rate VALUES change only via setTaxRate. */
    async saveTaxRate(organizationId: string, input: { id?: string; name: string; ratePercent: number; isActive: boolean }): Promise<void> {
      if (input.id) await updateOrFail('tax_rates', { name: input.name.trim(), is_active: input.isActive }, { id: input.id })
      else await db.insert('tax_rates', { name: input.name.trim(), rate: input.ratePercent, is_active: input.isActive, organization_id: organizationId })
    },
    /** Records a GST rate change with an effective date (today or later) and a reason. */
    async setTaxRate(taxRateId: string, ratePercent: number, effectiveFrom: string, note: string): Promise<void> {
      await db.rpc('set_tax_rate', { p_tax_rate_id: taxRateId, p_rate: ratePercent, p_effective_from: effectiveFrom, p_note: note })
    },
    async listTaxRateHistory(taxRateId?: string): Promise<TaxRateVersion[]> {
      const rows = await db.select('tax_rate_version_details', {
        filters: taxRateId ? [{ col: 'tax_rate_id', op: 'eq', value: taxRateId }] : [],
        order: [{ col: 'effective_from', ascending: false }, { col: 'id', ascending: false }],
        limit: 500,
      })
      return rows.map((r) => ({
        id: r.id!,
        taxRateId: r.tax_rate_id!,
        taxRateName: r.tax_rate_name!,
        ratePercent: n(r.rate),
        effectiveFrom: r.effective_from!,
        note: r.note,
        createdAt: r.created_at!,
        createdByName: r.created_by_name,
      }))
    },
    async listDiscountLimits(): Promise<DiscountLimit[]> {
      const rows = await db.select('role_discount_limits')
      return rows.map((r) => ({ role: r.role, maxDiscountPercent: n(r.max_discount_percent) }))
    },
    async saveDiscountLimit(organizationId: string, role: AppRole, maxDiscountPercent: number): Promise<void> {
      const updated = await db.update('role_discount_limits', { max_discount_percent: maxDiscountPercent }, { organization_id: organizationId, role })
      if (updated.length === 0) {
        await db.insert('role_discount_limits', { organization_id: organizationId, role, max_discount_percent: maxDiscountPercent })
      }
    },
  }

  const catalog = {
    async listUnits(): Promise<Unit[]> {
      const rows = await db.select('units', { order: [{ col: 'name' }] })
      return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, kind: r.kind }))
    },
    async listCategories(): Promise<Category[]> {
      const rows = await db.select('product_categories', { order: [{ col: 'sort_order' }, { col: 'name' }] })
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        parentId: r.parent_id,
        description: r.description,
        sortOrder: r.sort_order,
        isActive: r.is_active,
      }))
    },
    async saveCategory(organizationId: string, input: Omit<Category, 'id'> & { id?: string }): Promise<void> {
      const row = {
        name: input.name.trim(),
        parent_id: input.parentId,
        description: blank(input.description),
        sort_order: input.sortOrder,
        is_active: input.isActive,
      }
      if (input.id) await updateOrFail('product_categories', row, { id: input.id })
      else await db.insert('product_categories', { ...row, organization_id: organizationId })
    },
    async listFabricCounts(): Promise<FabricCount[]> {
      const rows = await db.select('fabric_counts', { order: [{ col: 'sort_order' }, { col: 'label' }] })
      return rows.map((r) => ({ id: r.id, label: r.label, description: r.description, sortOrder: r.sort_order, isActive: r.is_active }))
    },
    async saveFabricCount(organizationId: string, input: Omit<FabricCount, 'id'> & { id?: string }): Promise<void> {
      const row = { label: input.label.trim(), description: blank(input.description), sort_order: input.sortOrder, is_active: input.isActive }
      if (input.id) await updateOrFail('fabric_counts', row, { id: input.id })
      else await db.insert('fabric_counts', { ...row, organization_id: organizationId })
    },
    async listAttributes(attribute?: AttributeKind): Promise<AttributeValue[]> {
      const rows = await db.select('attribute_values', {
        filters: attribute ? [{ col: 'attribute', op: 'eq', value: attribute }] : [],
        order: [{ col: 'attribute' }, { col: 'sort_order' }, { col: 'value' }],
      })
      return rows.map((r) => ({ id: r.id, attribute: r.attribute, value: r.value, sortOrder: r.sort_order, isActive: r.is_active }))
    },
    async saveAttribute(organizationId: string, input: Omit<AttributeValue, 'id'> & { id?: string }): Promise<void> {
      const row = { attribute: input.attribute, value: input.value.trim(), sort_order: input.sortOrder, is_active: input.isActive }
      if (input.id) await updateOrFail('attribute_values', row, { id: input.id })
      else await db.insert('attribute_values', { ...row, organization_id: organizationId })
    },
    async listHsnCodes(): Promise<HsnCode[]> {
      const rows = await db.select('hsn_codes', { order: [{ col: 'code' }] })
      return rows.map((r) => ({ id: r.id, code: r.code, description: r.description, defaultTaxRateId: r.default_tax_rate_id }))
    },
    async saveHsnCode(organizationId: string, input: Omit<HsnCode, 'id'> & { id?: string }): Promise<void> {
      const row = { code: input.code.trim(), description: blank(input.description), default_tax_rate_id: input.defaultTaxRateId }
      if (input.id) await updateOrFail('hsn_codes', row, { id: input.id })
      else await db.insert('hsn_codes', { ...row, organization_id: organizationId })
    },
    async listItems(filters: CatalogFilters = {}): Promise<CatalogItem[]> {
      const f: Filter<RowOf<'variant_stock'>>[] = []
      if (filters.categoryId) f.push({ col: 'category_id', op: 'eq', value: filters.categoryId })
      if (filters.productId) f.push({ col: 'product_id', op: 'eq', value: filters.productId })
      if (filters.brandId) f.push({ col: 'brand_id', op: 'eq', value: filters.brandId })
      if (filters.size) f.push({ col: 'size', op: 'eq', value: filters.size })
      if (filters.uom) f.push({ col: 'uom_kind', op: 'eq', value: filters.uom })
      if (!filters.includeInactive) {
        f.push({ col: 'variant_is_active', op: 'eq', value: true })
        f.push({ col: 'product_is_active', op: 'eq', value: true })
      }
      const term = sanitizeSearch(filters.search ?? '')
      const like = `%${term}%`
      const rows = await db.select('variant_stock', {
        filters: f,
        anyOf: term
          ? [
              { col: 'product_name', op: 'ilike', value: like },
              { col: 'sku', op: 'ilike', value: like },
              { col: 'product_code', op: 'ilike', value: like },
              { col: 'barcode', op: 'ilike', value: like },
              { col: 'colour', op: 'ilike', value: like },
              { col: 'design', op: 'ilike', value: like },
            ]
          : undefined,
        order: [{ col: 'product_name' }, { col: 'sku' }],
        limit: filters.limit ?? 500,
      })
      return rows.map(mapCatalogItem)
    },
    async getProduct(id: string, options: { includeCost?: boolean } = {}): Promise<ProductDetail> {
      const [p] = await db.select('products', { filters: [{ col: 'id', op: 'eq', value: id }] })
      if (!p) throw new AppError('Product not found', 'P0002')
      const variants = await db.select('product_variants', { filters: [{ col: 'product_id', op: 'eq', value: id }], order: [{ col: 'sku' }] })
      const prices = await db.select('variant_catalog', { filters: [{ col: 'product_id', op: 'eq', value: id }] })
      const priceOf = new Map(prices.map((r) => [r.variant_id, r]))
      const costs = options.includeCost && variants.length
        ? await db.select('variant_cost_current', { filters: [{ col: 'variant_id', op: 'in', value: variants.map((v) => v.id) }] })
        : []
      const costOf = new Map(costs.map((c) => [c.variant_id, nn(c.cost)]))
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        categoryId: p.category_id,
        brandId: p.brand_id,
        unitId: p.unit_id,
        hsnCodeId: p.hsn_code_id,
        taxRateId: p.tax_rate_id,
        isActive: p.is_active,
        variants: variants.map((v) => {
          const pr = priceOf.get(v.id)
          return {
            id: v.id,
            sku: v.sku,
            barcode: v.barcode,
            fabricCountId: v.fabric_count_id,
            colourId: v.colour_id,
            widthId: v.width_id,
            designId: v.design_id,
            qualityId: v.quality_id,
            sizeId: v.size_id,
            fabricId: v.fabric_id,
            dimensionId: v.dimension_id,
            lengthId: v.length_id,
            gsmId: v.gsm_id,
            isActive: v.is_active,
            ...(options.includeCost ? { purchaseCost: costOf.get(v.id) ?? null } : {}),
            retailPrice: nn(pr?.retail_price),
            retailMinPrice: nn(pr?.retail_min_price),
            wholesalePrice: nn(pr?.wholesale_price),
            wholesaleMinPrice: nn(pr?.wholesale_min_price),
          }
        }),
      }
    },
    async priceHistory(variantIds: string[]): Promise<PriceHistoryEntry[]> {
      if (variantIds.length === 0) return []
      const rows = await db.select('product_prices', {
        filters: [{ col: 'variant_id', op: 'in', value: variantIds }],
        order: [{ col: 'effective_from', ascending: false }],
      })
      return rows.map((r) => ({
        variantId: r.variant_id,
        tier: r.tier,
        price: n(r.price),
        minPrice: nn(r.min_price),
        effectiveFrom: r.effective_from,
        effectiveTo: r.effective_to,
      }))
    },
    async saveProduct(input: ProductInput): Promise<string> {
      return db.rpc('save_product', {
        p_payload: {
          id: input.id ?? null,
          code: input.code.trim(),
          name: input.name.trim(),
          description: blank(input.description),
          category_id: input.categoryId,
          brand_id: input.brandId,
          unit_id: input.unitId,
          hsn_code_id: input.hsnCodeId,
          tax_rate_id: input.taxRateId,
          is_active: input.isActive,
          variants: input.variants.map((v) => ({
            id: v.id ?? null,
            sku: v.sku.trim(),
            barcode: blank(v.barcode),
            fabric_count_id: v.fabricCountId,
            colour_id: v.colourId,
            width_id: v.widthId,
            design_id: v.designId,
            quality_id: v.qualityId,
            size_id: v.sizeId,
            fabric_id: v.fabricId,
            dimension_id: v.dimensionId,
            length_id: v.lengthId,
            gsm_id: v.gsmId,
            is_active: v.isActive,
            // Only sent when loaded with permission; absent = cost untouched.
            ...(v.purchaseCost !== undefined ? { purchase_cost: v.purchaseCost } : {}),
            retail_price: v.retailPrice,
            retail_min_price: v.retailMinPrice,
            wholesale_price: v.wholesalePrice,
            wholesale_min_price: v.wholesaleMinPrice,
          })),
        },
      })
    },
    /** Audit trail of HSN / GST-rate assignment changes for a product (ids; resolve names via listHsnCodes / settings.listTaxRates). */
    async productTaxHistory(productId: string): Promise<ProductTaxChange[]> {
      const rows = await db.select('product_tax_history', {
        filters: [{ col: 'product_id', op: 'eq', value: productId }],
        order: [{ col: 'changed_at', ascending: false }],
        limit: 200,
      })
      return rows.map((r) => ({
        id: r.id, productId: r.product_id, oldHsnCodeId: r.old_hsn_code_id, newHsnCodeId: r.new_hsn_code_id,
        oldTaxRateId: r.old_tax_rate_id, newTaxRateId: r.new_tax_rate_id, changedAt: r.changed_at,
      }))
    },
    async listBulkRules(): Promise<BulkDiscountRuleModel[]> {
      const rows = await db.select('bulk_discount_rules', { order: [{ col: 'min_quantity' }] })
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        tier: r.tier,
        categoryId: r.category_id,
        productId: r.product_id,
        minQuantity: n(r.min_quantity),
        discountPercent: n(r.discount_percent),
        isActive: r.is_active,
      }))
    },
    async saveBulkRule(organizationId: string, input: Omit<BulkDiscountRuleModel, 'id'> & { id?: string }): Promise<void> {
      const row = {
        name: input.name.trim(),
        tier: input.tier,
        category_id: input.categoryId,
        product_id: input.productId,
        min_quantity: input.minQuantity,
        discount_percent: input.discountPercent,
        is_active: input.isActive,
      }
      if (input.id) await updateOrFail('bulk_discount_rules', row, { id: input.id })
      else await db.insert('bulk_discount_rules', { ...row, organization_id: organizationId })
    },
  }

  const customerRow = (c: CustomerInput) => ({
    customer_type: c.customerType,
    name: c.name.trim(),
    business_name: blank(c.businessName),
    gstin: blank(c.gstin)?.toUpperCase() ?? null,
    pan: blank(c.pan)?.toUpperCase() ?? null,
    phone: blank(c.phone),
    email: blank(c.email),
    address_line1: blank(c.addressLine1),
    address_line2: blank(c.addressLine2),
    city: blank(c.city),
    state_name: blank(c.stateName),
    state_code: blank(c.stateCode),
    pincode: blank(c.pincode),
    credit_allowed: c.creditAllowed,
    credit_limit: c.creditLimit,
    credit_days: c.creditDays,
    interest_rate: c.interestRatePercent,
    notes: blank(c.notes),
    is_active: c.isActive,
  })

  const customers = {
    async list(search = '', includeInactive = false): Promise<Customer[]> {
      const term = sanitizeSearch(search)
      const like = `%${term}%`
      const rows = await db.select('customers', {
        filters: includeInactive ? [] : [{ col: 'is_active', op: 'eq', value: true }],
        anyOf: term
          ? [
              { col: 'name', op: 'ilike', value: like },
              { col: 'business_name', op: 'ilike', value: like },
              { col: 'phone', op: 'ilike', value: like },
              { col: 'gstin', op: 'ilike', value: like },
            ]
          : undefined,
        order: [{ col: 'name' }],
        limit: 500,
      })
      return rows.map(mapCustomer)
    },
    async get(id: string): Promise<Customer> {
      const [row] = await db.select('customers', { filters: [{ col: 'id', op: 'eq', value: id }] })
      if (!row) throw new AppError('Customer not found', 'P0002')
      return mapCustomer(row)
    },
    async save(organizationId: string, input: CustomerInput): Promise<string> {
      if (input.id) {
        const [row] = await db.update('customers', customerRow(input), { id: input.id })
        if (!row) throw new AppError('You do not have permission to change this customer.', '42501')
        return row.id
      }
      const row = await db.insert('customers', { ...customerRow(input), organization_id: organizationId })
      return row.id
    },
    async balances(): Promise<CustomerBalance[]> {
      const rows = await db.select('customer_balances', { order: [{ col: 'name' }] })
      return rows.map((r) => ({
        customerId: r.customer_id!,
        name: r.name!,
        totalDebit: n(r.total_debit),
        totalCredit: n(r.total_credit),
        balance: n(r.balance),
      }))
    },
  }

  const supplierRow = (s: SupplierInput) => ({
    name: s.name.trim(),
    business_name: blank(s.businessName),
    gstin: blank(s.gstin)?.toUpperCase() ?? null,
    phone: blank(s.phone),
    email: blank(s.email),
    address_line1: blank(s.addressLine1),
    city: blank(s.city),
    state_name: blank(s.stateName),
    state_code: blank(s.stateCode),
    payment_terms_days: s.paymentTermsDays,
    notes: blank(s.notes),
    is_active: s.isActive,
  })

  const suppliers = {
    async list(search = ''): Promise<Supplier[]> {
      const term = sanitizeSearch(search)
      const rows = await db.select('suppliers', {
        anyOf: term ? [{ col: 'name', op: 'ilike', value: `%${term}%` }, { col: 'phone', op: 'ilike', value: `%${term}%` }] : undefined,
        order: [{ col: 'name' }],
        limit: 500,
      })
      return rows.map(mapSupplier)
    },
    async save(organizationId: string, input: SupplierInput): Promise<void> {
      if (input.id) await updateOrFail('suppliers', supplierRow(input), { id: input.id })
      else await db.insert('suppliers', { ...supplierRow(input), organization_id: organizationId })
    },
  }

  const warehouses = {
    async list(): Promise<Warehouse[]> {
      const rows = await db.select('warehouses', { order: [{ col: 'code' }] })
      return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, address: r.address, isActive: r.is_active, locationType: r.location_type }))
    },
    async save(organizationId: string, input: WarehouseInput): Promise<void> {
      const row = {
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        address: blank(input.address),
        is_active: input.isActive,
        location_type: input.locationType,
      }
      if (input.id) await updateOrFail('warehouses', row, { id: input.id })
      else await db.insert('warehouses', { ...row, organization_id: organizationId })
    },
  }

  const inventory = {
    async listRolls(filters: RollFilters = {}): Promise<Roll[]> {
      const f: Filter<RowOf<'roll_details'>>[] = []
      if (filters.warehouseId) f.push({ col: 'warehouse_id', op: 'eq', value: filters.warehouseId })
      if (filters.variantId) f.push({ col: 'variant_id', op: 'eq', value: filters.variantId })
      if (filters.statuses?.length) f.push({ col: 'status', op: 'in', value: filters.statuses })
      const term = sanitizeSearch(filters.search ?? '')
      const rows = await db.select('roll_details', {
        filters: f,
        anyOf: term
          ? [
              { col: 'roll_code', op: 'ilike', value: `%${term}%` },
              { col: 'sku', op: 'ilike', value: `%${term}%` },
              { col: 'product_name', op: 'ilike', value: `%${term}%` },
            ]
          : undefined,
        order: [{ col: 'received_at', ascending: false }],
        limit: filters.limit ?? 500,
      })
      return rows.map(mapRoll)
    },
    async receiveRoll(input: ReceiveRollInput): Promise<string> {
      const row = await db.rpc('receive_roll', {
        p_variant_id: input.variantId,
        p_warehouse_id: input.warehouseId,
        p_length: input.lengthMeters,
        p_roll_code: blank(input.rollCode) ?? undefined,
        p_supplier_id: input.supplierId ?? undefined,
        p_purchase_reference: blank(input.purchaseReference) ?? undefined,
        p_cost_per_meter: input.costPerMeter ?? undefined,
        p_notes: blank(input.notes) ?? undefined,
      })
      return row.roll_code
    },
    async receivePieces(variantId: string, warehouseId: string, quantity: number, reference: string | null): Promise<number> {
      return db.rpc('receive_pieces', {
        p_variant_id: variantId,
        p_warehouse_id: warehouseId,
        p_quantity: quantity,
        p_reference: blank(reference) ?? undefined,
      })
    },
    async recordRollDamage(rollId: string, lengthMeters: number | null, reason: string): Promise<void> {
      // null length = write off the whole roll
      await db.rpc('record_roll_damage', { p_roll_id: rollId, p_length: lengthMeters as number, p_reason: reason })
    },
    async adjustRollLength(rollId: string, newRemaining: number, reason: string): Promise<void> {
      await db.rpc('adjust_roll_length', { p_roll_id: rollId, p_new_remaining: newRemaining, p_reason: reason })
    },
    async adjustPieceStock(variantId: string, warehouseId: string, counted: number, reason: string): Promise<void> {
      await db.rpc('adjust_piece_stock', { p_variant_id: variantId, p_warehouse_id: warehouseId, p_counted: counted, p_reason: reason })
    },
    async transfer(input: TransferInput): Promise<string> {
      return db.rpc('transfer_stock', {
        p_from_warehouse_id: input.fromWarehouseId,
        p_to_warehouse_id: input.toWarehouseId,
        p_roll_ids: input.rollIds,
        p_piece_items: input.pieceItems.map((p) => ({ variant_id: p.variantId, quantity: p.quantity })),
        p_notes: blank(input.notes) ?? undefined,
      })
    },
    async stockLevels(warehouseId?: string): Promise<StockLevel[]> {
      const rows = await db.select('stock_level_details', {
        filters: warehouseId ? [{ col: 'warehouse_id', op: 'eq', value: warehouseId }] : [],
        order: [{ col: 'product_name' }, { col: 'sku' }],
      })
      return rows.map((r) => ({
        variantId: r.variant_id!,
        sku: r.sku!,
        productName: r.product_name!,
        warehouseId: r.warehouse_id!,
        warehouseName: r.warehouse_name!,
        locationType: r.location_type!,
        uom: r.uom_kind!,
        quantity: n(r.quantity),
        rollCount: r.roll_count,
      }))
    },
    async movements(
      filters: { variantId?: string; rollId?: string; warehouseId?: string; types?: StockMovement['type'][]; since?: string; limit?: number } = {},
    ): Promise<StockMovement[]> {
      const f: Filter<RowOf<'stock_movement_details'>>[] = []
      if (filters.warehouseId) f.push({ col: 'warehouse_id', op: 'eq', value: filters.warehouseId })
      if (filters.types?.length) f.push({ col: 'movement_type', op: 'in', value: filters.types })
      if (filters.since) f.push({ col: 'created_at', op: 'gte', value: filters.since })
      if (filters.variantId) f.push({ col: 'variant_id', op: 'eq', value: filters.variantId })
      if (filters.rollId) f.push({ col: 'roll_id', op: 'eq', value: filters.rollId })
      const rows = await db.select('stock_movement_details', {
        filters: f,
        order: [{ col: 'id', ascending: false }],
        limit: filters.limit ?? 200,
      })
      return rows.map((r) => ({
        id: r.id!,
        type: r.movement_type!,
        variantId: r.variant_id!,
        sku: r.sku!,
        productName: r.product_name!,
        warehouseName: r.warehouse_name!,
        warehouseId: r.warehouse_id!,
        locationType: r.location_type!,
        uom: r.uom_kind!,
        rollCode: r.roll_code,
        delta: n(r.quantity_delta),
        balanceAfter: n(r.balance_after),
        referenceType: r.reference_type,
        referenceId: r.reference_id,
        reason: r.reason,
        createdAt: r.created_at!,
      }))
    },
  }

  const sales = {
    async createInvoice(draft: SaleDraft): Promise<string> {
      return db.rpc('create_sales_invoice', {
        p_payload: {
          channel: draft.channel,
          client_request_id: draft.clientRequestId,
          customer_id: draft.customerId,
          customer_name: blank(draft.customerName),
          place_of_supply_state_code: blank(draft.placeOfSupplyStateCode),
          is_credit_sale: draft.isCreditSale,
          bill_discount: draft.billDiscount,
          notes: blank(draft.notes),
          lines: draft.lines.map((l) => ({
            variant_id: l.variantId,
            warehouse_id: l.warehouseId,
            roll_id: l.rollId,
            quantity: l.quantity,
            negotiated_price: l.negotiatedPrice,
            discount_percent: l.discountPercent,
            discount_amount: l.discountAmount,
          })),
        },
      })
    },
    async listInvoices(filters: { customerId?: string; onlyOpenCredit?: boolean; limit?: number } = {}): Promise<InvoiceSummary[]> {
      const f: Filter<RowOf<'invoice_balances'>>[] = []
      if (filters.customerId) f.push({ col: 'customer_id', op: 'eq', value: filters.customerId })
      if (filters.onlyOpenCredit) {
        f.push({ col: 'is_credit_sale', op: 'eq', value: true })
        f.push({ col: 'status', op: 'eq', value: 'issued' })
        f.push({ col: 'outstanding', op: 'gt', value: 0 })
      }
      const rows = await db.select('invoice_balances', {
        filters: f,
        order: [{ col: 'invoice_date', ascending: false }, { col: 'invoice_number', ascending: false }],
        limit: filters.limit ?? 300,
      })
      const headers = rows.length
        ? await db.select('sales_invoices', { filters: [{ col: 'id', op: 'in', value: rows.map((r) => r.invoice_id!) }] })
        : []
      const channel = new Map(headers.map((h) => [h.id, h.channel]))
      const names = new Map(headers.map((h) => [h.id, h.customer_name]))
      return rows.map((r) => ({
        ...mapInvoiceSummary(r),
        channel: channel.get(r.invoice_id!) ?? 'retail',
        customerName: names.get(r.invoice_id!) ?? '',
      }))
    },
    /** Confirmed position of one invoice (pending payments are NOT counted as paid). */
    async getBalance(invoiceId: string): Promise<{ grandTotal: number; amountPaid: number; outstanding: number }> {
      const [r] = await db.select('invoice_balances', { filters: [{ col: 'invoice_id', op: 'eq', value: invoiceId }] })
      if (!r) throw new AppError('Invoice not found', 'P0002')
      return { grandTotal: n(r.grand_total), amountPaid: n(r.amount_paid), outstanding: n(r.outstanding) }
    },
    async getInvoice(id: string): Promise<InvoiceDetail> {
      const [h] = await db.select('sales_invoices', { filters: [{ col: 'id', op: 'eq', value: id }] })
      if (!h) throw new AppError('Invoice not found', 'P0002')
      const lines = await db.select('sales_invoice_lines', { filters: [{ col: 'invoice_id', op: 'eq', value: id }], order: [{ col: 'line_no' }] })
      return {
        id: h.id,
        invoiceNumber: h.invoice_number,
        invoiceDate: h.invoice_date,
        createdAt: h.created_at,
        financialYear: h.financial_year,
        channel: h.channel,
        status: h.status,
        customerId: h.customer_id,
        customerName: h.customer_name,
        customerGstin: h.customer_gstin,
        customerPhone: h.customer_phone,
        billingAddress: h.billing_address,
        sellerStateCode: h.seller_state_code,
        placeOfSupplyStateCode: h.place_of_supply_state_code,
        supplyType: h.supply_type,
        pricesIncludeTax: h.prices_include_tax,
        invoiceKind: h.invoice_kind === 'b2b' ? 'b2b' : 'b2c',
        sellerGstin: h.seller_gstin,
        sellerLegalName: h.seller_legal_name,
        customerStateCode: h.customer_state_code,
        taxReviewReasons: h.tax_review_reasons ?? [],
        grossAmount: n(h.gross_amount),
        discountAmount: n(h.discount_amount),
        taxableAmount: n(h.taxable_amount),
        cgst: n(h.cgst_amount),
        sgst: n(h.sgst_amount),
        igst: n(h.igst_amount),
        roundOff: n(h.round_off),
        grandTotal: n(h.grand_total),
        isCreditSale: h.is_credit_sale,
        creditDays: h.credit_days,
        dueDate: h.due_date,
        interestRatePercent: nn(h.interest_rate),
        notes: h.notes,
        cancelReason: h.cancel_reason,
        lines: lines.map((l) => ({
          lineNo: l.line_no,
          description: l.description,
          hsnCode: l.hsn_code,
          uom: l.uom_kind,
          quantity: n(l.quantity),
          listPrice: n(l.list_price),
          unitPrice: n(l.unit_price),
          priceSource: l.price_source,
          discountPercent: n(l.discount_percent),
          discountAmount: n(l.discount_amount),
          grossAmount: n(l.gross_amount),
          lineDiscount: n(l.line_discount),
          billDiscountShare: n(l.bill_discount_share),
          taxableValue: n(l.taxable_value),
          gstRatePercent: n(l.gst_rate),
          cgst: n(l.cgst_amount),
          sgst: n(l.sgst_amount),
          igst: n(l.igst_amount),
          lineTotal: n(l.line_total),
          rollId: l.roll_id,
        })),
      }
    },
    async cancelInvoice(id: string, reason: string): Promise<void> {
      await db.rpc('cancel_sales_invoice', { p_invoice_id: id, p_reason: reason })
    },
  }

  const payments = {
    async record(input: RecordPaymentInput): Promise<string> {
      return db.rpc('record_payment', {
        p_method: input.method,
        p_amount: input.amount,
        p_customer_id: input.customerId ?? undefined,
        p_invoice_id: input.invoiceId ?? undefined,
        p_reference: blank(input.reference) ?? undefined,
        p_notes: blank(input.notes) ?? undefined,
      })
    },
    async list(filters: { status?: Payment['status']; customerId?: string; invoiceId?: string; limit?: number } = {}): Promise<Payment[]> {
      const f: Filter<RowOf<'payment_details'>>[] = []
      if (filters.status) f.push({ col: 'status', op: 'eq', value: filters.status })
      if (filters.customerId) f.push({ col: 'customer_id', op: 'eq', value: filters.customerId })
      if (filters.invoiceId) f.push({ col: 'invoice_id', op: 'eq', value: filters.invoiceId })
      const rows = await db.select('payment_details', { filters: f, order: [{ col: 'recorded_at', ascending: false }], limit: filters.limit ?? 300 })
      return rows.map(mapPayment)
    },
    async verify(paymentId: string, evidence: PaymentEvidence, reference: string): Promise<void> {
      await db.rpc('verify_payment', { p_payment_id: paymentId, p_evidence: evidence, p_reference: reference })
    },
    async reject(paymentId: string, reason: string): Promise<void> {
      await db.rpc('reject_payment', { p_payment_id: paymentId, p_reason: reason })
    },
    /**
     * Cash at the POS: confirmed immediately (cashier-attested). The server rejects amounts above the
     * balance due and cash received below the amount. Replaying the same key returns the same payment.
     */
    async recordCash(input: { invoiceId: string; amount: number; cashTendered: number; clientRequestId: string }): Promise<string> {
      return db.rpc('record_cash_payment', {
        p_invoice_id: input.invoiceId,
        p_amount: input.amount,
        p_cash_tendered: input.cashTendered,
        p_client_request_id: input.clientRequestId,
      })
    },
    /** Dynamic UPI QR for the exact amount still open (computed by the server). replace = new QR. */
    async createUpiRequest(invoiceId: string, replace = false): Promise<PaymentRequest> {
      const row = await db.rpc('create_upi_payment_request', { p_invoice_id: invoiceId, p_replace: replace })
      return mapPaymentRequest(row as unknown as RowOf<'payment_requests'>)
    },
    async cancelUpiRequest(requestId: string): Promise<void> {
      await db.rpc('cancel_upi_payment_request', { p_request_id: requestId })
    },
    /** "Customer says paid": records a PENDING UPI payment (not counted until verified with the UTR). */
    async recordUpiClaim(requestId: string, utr: string | null): Promise<string> {
      return db.rpc('record_upi_payment', { p_request_id: requestId, p_utr: blank(utr) ?? undefined })
    },
    async listRequests(invoiceId: string): Promise<PaymentRequest[]> {
      const rows = await db.select('payment_requests', {
        filters: [{ col: 'invoice_id', op: 'eq', value: invoiceId }],
        order: [{ col: 'created_at', ascending: false }],
        limit: 50,
      })
      return rows.map(mapPaymentRequest)
    },
  }

  const credit = {
    async ledger(customerId: string): Promise<LedgerEntryRecord[]> {
      const rows = await db.select('customer_ledger_entries', {
        filters: [{ col: 'customer_id', op: 'eq', value: customerId }],
        order: [{ col: 'entry_date' }, { col: 'id' }],
      })
      return rows.map((r) => ({
        id: r.id,
        date: r.entry_date,
        type: r.entry_type,
        description: r.description,
        debit: n(r.debit),
        credit: n(r.credit),
        invoiceId: r.invoice_id,
        paymentId: r.payment_id,
      }))
    },
    async allocations(invoiceIds: string[]): Promise<AllocationRecord[]> {
      if (invoiceIds.length === 0) return []
      const rows = await db.select('allocation_details', { filters: [{ col: 'invoice_id', op: 'in', value: invoiceIds }] })
      return rows.map((r) => ({ invoiceId: r.invoice_id!, paymentId: r.payment_id!, amount: n(r.amount), paymentDate: r.payment_date! }))
    },
    async interest(invoiceId: string, asOf?: string): Promise<InterestCalculation> {
      const [r] = await db.rpc('calculate_invoice_interest', { p_invoice_id: invoiceId, p_as_of: asOf })
      if (!r) throw new AppError('Interest could not be calculated')
      return {
        invoiceId: r.invoice_id,
        asOf: r.as_of,
        interestAccrued: n(r.interest_accrued),
        interestPosted: n(r.interest_posted),
        interestUnposted: n(r.interest_unposted),
        outstanding: n(r.outstanding),
        daysOverdue: r.days_overdue,
      }
    },
    async postInterest(invoiceId: string, asOf?: string): Promise<number> {
      return db.rpc('post_invoice_interest', { p_invoice_id: invoiceId, p_as_of: asOf })
    },
  }

  const ext = createInventoryExtensions(db)
  return { auth, profile, staff, settings, catalog, customers, suppliers, warehouses, inventory, sales, payments, credit, ...ext }
}

export type ErpApi = ReturnType<typeof createErpApi>
