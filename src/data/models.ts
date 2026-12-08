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
  pricesIncludeTax: boolean
  roundOffInvoiceTotal: boolean
  invoicePrefix: string
  invoiceNumberPadding: number
  invoiceIncludeFinancialYear: boolean
  invoiceSeparator: '/' | '-'
  invoiceTerms: string | null
  remnantThresholdMeters: number | null
}

export interface TaxRate {
  id: string
  name: string
  ratePercent: number
  isActive: boolean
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
  retailPrice: number | null
  retailMinPrice: number | null
  wholesalePrice: number | null
  wholesaleMinPrice: number | null
  isActive: boolean
  stockQuantity: number
  rollCount: number
}

export interface CatalogFilters {
  search?: string
  productId?: string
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
  isActive: boolean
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

export interface Warehouse {
  id: string
  code: string
  name: string
  address: string | null
  isActive: boolean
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
