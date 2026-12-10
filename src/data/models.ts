/**
 * UI-facing models (camelCase). Money is in RUPEES as JS numbers with ≤ 2 dp
 * (as returned by PostgREST for numeric(14,2)); quantities are meters (≤ 3 dp)
 * or whole pieces. Convert with rupeesToPaise()/toMilli() before doing any
 * arithmetic — the domain layer works in integers.
 */
import type { AppRole, Permission } from '@/domain/permissions'
import type { PriceTier } from '@/domain/pricing'
import type { UomKind } from '@/domain/quantity'
import type { RollStatus } from '@/domain/rolls'
import type { Enums } from '@/types/database.types'

export type { AppRole, Permission, PriceTier, RollStatus, UomKind }

export interface Profile {
  userId: string
  email: string | null
  fullName: string
  phone: string | null
  role: AppRole
  organizationId: string
  organizationName: string
  permissions: Permission[]
}

export interface StaffMember {
  userId: string
  email: string
  fullName: string
  phone: string | null
  role: AppRole
  isActive: boolean
}

export interface BusinessSettings {
  legalName: string | null
  tradeName: string | null
  gstin: string | null
  pan: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  stateName: string | null
  stateCode: string | null
  pincode: string | null
  phone: string | null
  email: string | null
  currencyCode: string
  financialYearStartMonth: number
  defaultCreditDays: number
  overdueInterestRatePercent: number
  interestGraceDays: number
  blockCreditWhenOverdue: boolean
  /** Retail prices already include GST (customer pays the shelf price). Default true. */
  retailPricesIncludeTax: boolean
  /** Wholesale prices include GST. Default false: GST is added on top. */
  wholesalePricesIncludeTax: boolean
  roundOffInvoiceTotal: boolean
  invoicePrefix: string
  invoiceNumberPadding: number
  invoiceIncludeFinancialYear: boolean
  invoiceSeparator: '/' | '-'
  invoiceTerms: string | null
  remnantThresholdMeters: number | null
  /** Optional reminder day (1–28) for the monthly warehouse → retail replenishment. Never automatic. */
  replenishmentDayOfMonth: number | null
  /** UPI dynamic QR (owner-configured; format-checked only). */
  upiEnabled: boolean
  upiVpa: string | null
  upiPayeeName: string | null
  upiMerchantBusinessName: string | null
  upiMerchantPhone: string | null
}

export type UpiSettingsInput = Pick<BusinessSettings, 'upiEnabled' | 'upiVpa' | 'upiPayeeName' | 'upiMerchantBusinessName' | 'upiMerchantPhone'>
/** Settings saved by the main settings form (UPI is saved separately so it is never overwritten). */
export type BusinessSettingsInput = Omit<BusinessSettings, keyof UpiSettingsInput>

export interface TaxRate {
  id: string
  name: string
  /** Rate in force today. */
  ratePercent: number
  isActive: boolean
  /** A scheduled future change, if any. */
  nextRatePercent: number | null
  nextEffectiveFrom: string | null
}

export interface TaxRateVersion {
  id: number
  taxRateId: string
  taxRateName: string
  ratePercent: number
  effectiveFrom: string
  note: string | null
  createdAt: string
  createdByName: string | null
}

export type InvoiceKind = 'b2b' | 'b2c'

export interface ProductTaxChange {
  id: number
  productId: string
  oldHsnCodeId: string | null
  newHsnCodeId: string | null
  oldTaxRateId: string | null
  newTaxRateId: string | null
  changedAt: string
}

export interface DiscountLimit {
  role: AppRole
  maxDiscountPercent: number
}

export interface Unit {
  id: string
  code: string
  name: string
  kind: UomKind
}

export interface Category {
  id: string
  name: string
  parentId: string | null
  description: string | null
  sortOrder: number
  isActive: boolean
}

export interface FabricCount {
  id: string
  label: string
  description: string | null
  sortOrder: number
  isActive: boolean
}

export type AttributeKind = Enums<'product_attribute'>

export interface AttributeValue {
  id: string
  attribute: AttributeKind
  value: string
  sortOrder: number
  isActive: boolean
}

export interface HsnCode {
  id: string
  code: string
  description: string | null
  defaultTaxRateId: string | null
}

/** One sellable variant, flattened (from the variant_stock view). */
export interface CatalogItem {
  variantId: string
  productId: string
  sku: string
  barcode: string | null
  productCode: string
  productName: string
  categoryId: string
  categoryName: string
  uom: UomKind
  hsnCode: string | null
  gstRatePercent: number | null
  fabricCount: string | null
  colour: string | null
  width: string | null
  design: string | null
  quality: string | null
  brandId: string | null
  brandName: string | null
  size: string | null
  fabric: string | null
  dimension: string | null
  length: string | null
  gsm: string | null
  retailPrice: number | null
  retailMinPrice: number | null
  wholesalePrice: number | null
  wholesaleMinPrice: number | null
  isActive: boolean
  /** Stock at locations the user may access (RLS). */
  stockQuantity: number
  rollCount: number
  retailQuantity: number
  warehouseQuantity: number
}

export interface CatalogFilters {
  search?: string
  productId?: string
  brandId?: string
  size?: string
  categoryId?: string
  uom?: UomKind
  includeInactive?: boolean
  limit?: number
}

export interface VariantInput {
  id?: string
  sku: string
  barcode: string | null
  fabricCountId: string | null
  colourId: string | null
  widthId: string | null
  designId: string | null
  qualityId: string | null
  sizeId: string | null
  fabricId: string | null
  dimensionId: string | null
  lengthId: string | null
  gsmId: string | null
  isActive: boolean
  /** undefined = not loaded/not permitted (never sent); null = clear. Requires costs.view to read, pricing.manage to change. */
  purchaseCost?: number | null
  retailPrice: number | null
  retailMinPrice: number | null
  wholesalePrice: number | null
  wholesaleMinPrice: number | null
}

export interface ProductInput {
  id?: string
  code: string
  name: string
  description: string | null
  categoryId: string
  brandId: string | null
  unitId: string
  hsnCodeId: string | null
  taxRateId: string | null
  isActive: boolean
  variants: VariantInput[]
}

export interface ProductDetail extends Omit<ProductInput, 'id' | 'variants'> {
  id: string
  variants: (VariantInput & { id: string })[]
}

export interface PriceHistoryEntry {
  variantId: string
  tier: PriceTier
  price: number
  minPrice: number | null
  effectiveFrom: string
  effectiveTo: string | null
}

export interface BulkDiscountRuleModel {
  id: string
  name: string
  tier: PriceTier | null
  categoryId: string | null
  productId: string | null
  minQuantity: number
  discountPercent: number
  isActive: boolean
}

export type CustomerType = Enums<'customer_type'>

export interface Customer {
  id: string
  customerType: CustomerType
  name: string
  businessName: string | null
  gstin: string | null
  pan: string | null
  phone: string | null
  email: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  stateName: string | null
  stateCode: string | null
  pincode: string | null
  creditAllowed: boolean
  creditLimit: number | null
  creditDays: number | null
  interestRatePercent: number | null
  notes: string | null
  isActive: boolean
}

export type CustomerInput = Omit<Customer, 'id'> & { id?: string }

export interface CustomerBalance {
  customerId: string
  name: string
  totalDebit: number
  totalCredit: number
  balance: number
}

export interface Supplier {
  id: string
  name: string
  businessName: string | null
  gstin: string | null
  phone: string | null
  email: string | null
  addressLine1: string | null
  city: string | null
  stateName: string | null
  stateCode: string | null
  paymentTermsDays: number | null
  notes: string | null
  isActive: boolean
}

export type SupplierInput = Omit<Supplier, 'id'> & { id?: string }

export type LocationType = Enums<'location_type'>

export interface Warehouse {
  id: string
  code: string
  name: string
  address: string | null
  isActive: boolean
  /** warehouse = wholesale stock; retail = shop stock for the retail POS. */
  locationType: LocationType
}

export type WarehouseInput = Omit<Warehouse, 'id'> & { id?: string }

export interface Roll {
  id: string
  rollCode: string
  variantId: string
  sku: string
  productName: string
  warehouseId: string
  warehouseName: string
  locationCode: string | null
  locationType: LocationType
  originalLength: number
  remainingLength: number
  status: RollStatus
  purchaseReference: string | null
  receivedAt: string
}

export interface RollFilters {
  search?: string
  warehouseId?: string
  variantId?: string
  statuses?: RollStatus[]
  limit?: number
}

export interface StockLevel {
  variantId: string
  sku: string
  productName: string
  warehouseId: string
  warehouseName: string
  locationType: LocationType
  uom: UomKind
  quantity: number
  rollCount: number | null
}

export type StockMovementType = Enums<'stock_movement_type'>

export interface StockMovement {
  id: number
  type: StockMovementType
  variantId: string
  sku: string
  productName: string
  warehouseName: string
  warehouseId: string
  locationType: LocationType
  uom: UomKind
  rollCode: string | null
  delta: number
  balanceAfter: number
  referenceType: string | null
  referenceId: string | null
  reason: string | null
  createdAt: string
}

export interface ReceiveRollInput {
  variantId: string
  warehouseId: string
  lengthMeters: number
  rollCode?: string | null
  supplierId?: string | null
  purchaseReference?: string | null
  costPerMeter?: number | null
  notes?: string | null
}

export interface TransferInput {
  fromWarehouseId: string
  toWarehouseId: string
  rollIds: string[]
  pieceItems: { variantId: string; quantity: number }[]
  notes?: string | null
}

export type SaleChannel = Enums<'sale_channel'>

export interface SaleLineDraft {
  variantId: string
  warehouseId: string
  rollId: string | null
  quantity: number
  negotiatedPrice: number | null
  discountPercent: number
  discountAmount: number
}

export interface SaleDraft {
  channel: SaleChannel
  /** Idempotency key: retrying the same bill returns the original invoice. */
  clientRequestId: string | null
  customerId: string | null
  customerName: string | null
  placeOfSupplyStateCode: string | null
  isCreditSale: boolean
  billDiscount: number
  notes: string | null
  lines: SaleLineDraft[]
}

export type InvoiceStatus = Enums<'invoice_status'>

export interface InvoiceSummary {
  id: string
  invoiceNumber: string
  invoiceDate: string
  customerId: string | null
  customerName: string
  channel: SaleChannel
  status: InvoiceStatus
  isCreditSale: boolean
  dueDate: string | null
  grandTotal: number
  amountPaid: number
  outstanding: number
}

export interface InvoiceLine {
  lineNo: number
  description: string
  hsnCode: string | null
  uom: UomKind
  quantity: number
  listPrice: number
  unitPrice: number
  priceSource: Enums<'price_source'>
  discountPercent: number
  discountAmount: number
  grossAmount: number
  lineDiscount: number
  billDiscountShare: number
  taxableValue: number
  gstRatePercent: number
  cgst: number
  sgst: number
  igst: number
  lineTotal: number
  rollId: string | null
}

export interface InvoiceDetail {
  id: string
  invoiceNumber: string
  invoiceDate: string
  /** Server timestamp of issue (date and time on receipts). */
  createdAt: string
  financialYear: string
  channel: SaleChannel
  status: InvoiceStatus
  customerId: string | null
  customerName: string
  customerGstin: string | null
  customerPhone: string | null
  billingAddress: string | null
  sellerStateCode: string
  placeOfSupplyStateCode: string
  supplyType: Enums<'supply_type'>
  pricesIncludeTax: boolean
  invoiceKind: InvoiceKind
  sellerGstin: string | null
  sellerLegalName: string | null
  customerStateCode: string | null
  /** e.g. seller_gstin_missing, retail_place_of_supply_differs */
  taxReviewReasons: string[]
  grossAmount: number
  discountAmount: number
  taxableAmount: number
  cgst: number
  sgst: number
  igst: number
  roundOff: number
  grandTotal: number
  isCreditSale: boolean
  creditDays: number | null
  dueDate: string | null
  interestRatePercent: number | null
  notes: string | null
  cancelReason: string | null
  lines: InvoiceLine[]
}

export type PaymentMethod = Enums<'payment_method'>
export type PaymentStatus = Enums<'payment_status'>
export type PaymentEvidence = Enums<'payment_evidence'>

export interface Payment {
  id: string
  customerId: string | null
  customerName: string | null
  invoiceId: string | null
  invoiceNumber: string | null
  method: PaymentMethod
  amount: number
  paymentDate: string
  status: PaymentStatus
  reference: string | null
  evidence: PaymentEvidence | null
  notes: string | null
  recordedAt: string
  verifiedAt: string | null
  rejectionReason: string | null
  /** Cash only: what the customer handed over, and the change returned (not revenue). */
  cashTendered: number | null
  changeReturned: number | null
  paymentRequestId: string | null
  /** The dynamic QR's transaction reference (tr), if the payment came from a QR. */
  upiTransactionRef: string | null
}

export type PaymentRequestStatus = 'active' | 'superseded' | 'cancelled' | 'payment_recorded'

/** One dynamic UPI QR attempt. The amount and link are computed by the server. */
export interface PaymentRequest {
  id: string
  invoiceId: string
  amount: number
  transactionRef: string
  payeeVpa: string
  payeeName: string
  note: string
  upiUri: string
  status: PaymentRequestStatus
  paymentId: string | null
  createdAt: string
}

export interface RecordPaymentInput {
  method: PaymentMethod
  amount: number
  customerId?: string | null
  invoiceId?: string | null
  reference?: string | null
  notes?: string | null
}

export interface AllocationRecord {
  invoiceId: string
  paymentId: string
  amount: number
  paymentDate: string
}

export type LedgerEntryType = Enums<'ledger_entry_type'>

export interface LedgerEntryRecord {
  id: number
  date: string
  type: LedgerEntryType
  description: string
  debit: number
  credit: number
  invoiceId: string | null
  paymentId: string | null
}

export interface InterestCalculation {
  invoiceId: string
  asOf: string
  interestAccrued: number
  interestPosted: number
  interestUnposted: number
  outstanding: number
  daysOverdue: number
}

// ---------------------------------------------------------------------------
// Retail / warehouse inventory, brands, pricing extensions
// ---------------------------------------------------------------------------
export interface Brand {
  id: string
  name: string
  sortOrder: number
  isActive: boolean
  /** Categories this brand is offered in (editable, not a hard restriction). */
  categoryIds: string[]
}

export interface AttributeScope {
  attributeValueId: string
  categoryId: string
}

export interface LocationAccess {
  userId: string
  warehouseId: string
}

export type TransferStatus = Enums<'transfer_status'>

export interface StockTransfer {
  id: string
  transferNumber: string
  status: TransferStatus
  transferDate: string
  notes: string | null
  fromWarehouseId: string
  fromName: string | null
  fromType: LocationType | null
  toWarehouseId: string
  toName: string | null
  toType: LocationType | null
  requestedByName: string | null
  requestedAt: string | null
  approvedByName: string | null
  approvedAt: string | null
  dispatchedByName: string | null
  dispatchedAt: string | null
  receivedByName: string | null
  receivedAt: string | null
  closedAt: string | null
  closeReason: string | null
  itemCount: number
  totalMeters: number
  totalPieces: number
  createdAt: string
}

export interface StockTransferItem {
  id: string
  transferId: string
  variantId: string
  sku: string
  productName: string
  uom: UomKind
  rollId: string | null
  rollCode: string | null
  quantity: number
}

export interface TransferRequestInput {
  fromWarehouseId: string
  toWarehouseId: string
  /** Rolls (meter items) move whole; pieces move by whole quantity. */
  items: ({ variantId: string; rollId: string } | { variantId: string; quantity: number })[]
  transferDate?: string | null
  notes?: string | null
  /** Idempotency key: re-submitting with the same key returns the same transfer. */
  requestKey: string
}

export interface InventoryPositionRow {
  variantId: string
  warehouseId: string
  locationName: string
  locationType: LocationType
  uom: UomKind
  quantity: number
  rollCount: number | null
  sku: string
  productId: string
  productName: string
  categoryId: string
  categoryName: string
  brandId: string | null
  brandName: string | null
  size: string | null
  colour: string | null
  design: string | null
  retailPrice: number | null
  wholesalePrice: number | null
  /** null when not set or not permitted (costs.view). */
  unitCost: number | null
  stockValue: number | null
}

export interface LowStockRow {
  variantId: string
  warehouseId: string
  locationName: string
  locationType: LocationType
  sku: string
  productName: string
  brandName: string | null
  categoryName: string
  size: string | null
  uom: UomKind
  minQuantity: number
  quantity: number
}

export interface ReorderLevel {
  variantId: string
  warehouseId: string
  minQuantity: number
}

export interface InTransitRow {
  transferId: string
  transferNumber: string
  fromWarehouseId: string
  toWarehouseId: string
  variantId: string
  rollId: string | null
  quantity: number
  dispatchedAt: string | null
}

export interface CustomerPrice {
  customerId: string
  variantId: string
  price: number
  notes: string | null
  updatedAt: string
}

export type SuggestionStatus = Enums<'suggestion_status'>

export interface PriceSuggestion {
  id: string
  variantId: string
  tier: PriceTier
  suggestedPrice: number
  source: string
  status: SuggestionStatus
  notes: string | null
  createdAt: string
  reviewedAt: string | null
  approvedPrice: number | null
}

export interface VariantCost {
  variantId: string
  cost: number
  effectiveFrom: string
}
