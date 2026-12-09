export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      attribute_values: {
        Row: {
          attribute: Database["public"]["Enums"]["product_attribute"]
          created_at: string
          id: string
          is_active: boolean
          organization_id: string
          sort_order: number
          value: string
        }
        ComputedFields: never
        Insert: {
          attribute: Database["public"]["Enums"]["product_attribute"]
          created_at?: string
          id?: string
          is_active?: boolean
          organization_id: string
          sort_order?: number
          value: string
        }
        Update: {
          attribute?: Database["public"]["Enums"]["product_attribute"]
          created_at?: string
          id?: string
          is_active?: boolean
          organization_id?: string
          sort_order?: number
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "attribute_values_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_discount_rules: {
        Row: {
          category_id: string | null
          created_at: string
          discount_percent: number
          id: string
          is_active: boolean
          min_quantity: number
          name: string
          organization_id: string
          product_id: string | null
          tier: Database["public"]["Enums"]["price_tier"] | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string
          discount_percent: number
          id?: string
          is_active?: boolean
          min_quantity: number
          name: string
          organization_id: string
          product_id?: string | null
          tier?: Database["public"]["Enums"]["price_tier"] | null
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          discount_percent?: number
          id?: string
          is_active?: boolean
          min_quantity?: number
          name?: string
          organization_id?: string
          product_id?: string | null
          tier?: Database["public"]["Enums"]["price_tier"] | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_discount_rules_organization_id_category_id_fkey"
            columns: ["organization_id", "category_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "bulk_discount_rules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_discount_rules_organization_id_product_id_fkey"
            columns: ["organization_id", "product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      business_settings: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          block_credit_when_overdue: boolean
          city: string | null
          currency_code: string
          default_credit_days: number
          email: string | null
          financial_year_start_month: number
          gstin: string | null
          interest_grace_days: number
          invoice_include_financial_year: boolean
          invoice_number_padding: number
          invoice_prefix: string
          invoice_separator: string
          invoice_terms: string | null
          legal_name: string | null
          organization_id: string
          overdue_interest_rate: number
          pan: string | null
          phone: string | null
          pincode: string | null
          prices_include_tax: boolean
          remnant_threshold_meters: number | null
          round_off_invoice_total: boolean
          state_code: string | null
          state_name: string | null
          trade_name: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          block_credit_when_overdue?: boolean
          city?: string | null
          currency_code?: string
          default_credit_days?: number
          email?: string | null
          financial_year_start_month?: number
          gstin?: string | null
          interest_grace_days?: number
          invoice_include_financial_year?: boolean
          invoice_number_padding?: number
          invoice_prefix?: string
          invoice_separator?: string
          invoice_terms?: string | null
          legal_name?: string | null
          organization_id: string
          overdue_interest_rate?: number
          pan?: string | null
          phone?: string | null
          pincode?: string | null
          prices_include_tax?: boolean
          remnant_threshold_meters?: number | null
          round_off_invoice_total?: boolean
          state_code?: string | null
          state_name?: string | null
          trade_name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          block_credit_when_overdue?: boolean
          city?: string | null
          currency_code?: string
          default_credit_days?: number
          email?: string | null
          financial_year_start_month?: number
          gstin?: string | null
          interest_grace_days?: number
          invoice_include_financial_year?: boolean
          invoice_number_padding?: number
          invoice_prefix?: string
          invoice_separator?: string
          invoice_terms?: string | null
          legal_name?: string | null
          organization_id?: string
          overdue_interest_rate?: number
          pan?: string | null
          phone?: string | null
          pincode?: string | null
          prices_include_tax?: boolean
          remnant_threshold_meters?: number | null
          round_off_invoice_total?: boolean
          state_code?: string | null
          state_name?: string | null
          trade_name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_ledger_entries: {
        Row: {
          created_at: string
          created_by: string | null
          credit: number
          customer_id: string
          debit: number
          description: string
          entry_date: string
          entry_type: Database["public"]["Enums"]["ledger_entry_type"]
          id: number
          invoice_id: string | null
          organization_id: string
          payment_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          credit?: number
          customer_id: string
          debit?: number
          description: string
          entry_date: string
          entry_type: Database["public"]["Enums"]["ledger_entry_type"]
          id?: never
          invoice_id?: string | null
          organization_id: string
          payment_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          credit?: number
          customer_id?: string
          debit?: number
          description?: string
          entry_date?: string
          entry_type?: Database["public"]["Enums"]["ledger_entry_type"]
          id?: never
          invoice_id?: string | null
          organization_id?: string
          payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_ledger_entries_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["organization_id", "customer_id"]
          },
          {
            foreignKeyName: "customer_ledger_entries_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "customer_ledger_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_ledger_entries_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoice_balances"
            referencedColumns: ["organization_id", "invoice_id"]
          },
          {
            foreignKeyName: "customer_ledger_entries_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "sales_invoices"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "customer_ledger_entries_organization_id_payment_id_fkey"
            columns: ["organization_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payment_details"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "customer_ledger_entries_organization_id_payment_id_fkey"
            columns: ["organization_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      customers: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          business_name: string | null
          city: string | null
          created_at: string
          created_by: string | null
          credit_allowed: boolean
          credit_days: number | null
          credit_limit: number | null
          customer_type: Database["public"]["Enums"]["customer_type"]
          email: string | null
          gstin: string | null
          id: string
          interest_rate: number | null
          is_active: boolean
          name: string
          notes: string | null
          organization_id: string
          phone: string | null
          pincode: string | null
          state_code: string | null
          state_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          business_name?: string | null
          city?: string | null
          created_at?: string
          created_by?: string | null
          credit_allowed?: boolean
          credit_days?: number | null
          credit_limit?: number | null
          customer_type?: Database["public"]["Enums"]["customer_type"]
          email?: string | null
          gstin?: string | null
          id?: string
          interest_rate?: number | null
          is_active?: boolean
          name: string
          notes?: string | null
          organization_id: string
          phone?: string | null
          pincode?: string | null
          state_code?: string | null
          state_name?: string | null
          updated_at?: string
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          business_name?: string | null
          city?: string | null
          created_at?: string
          created_by?: string | null
          credit_allowed?: boolean
          credit_days?: number | null
          credit_limit?: number | null
          customer_type?: Database["public"]["Enums"]["customer_type"]
          email?: string | null
          gstin?: string | null
          id?: string
          interest_rate?: number | null
          is_active?: boolean
          name?: string
          notes?: string | null
          organization_id?: string
          phone?: string | null
          pincode?: string | null
          state_code?: string | null
          state_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      document_counters: {
        Row: {
          counter_key: string
          next_value: number
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          counter_key: string
          next_value?: number
          organization_id: string
        }
        Update: {
          counter_key?: string
          next_value?: number
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_counters_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      fabric_counts: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          label: string
          organization_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          label: string
          organization_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          label?: string
          organization_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "fabric_counts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      hsn_codes: {
        Row: {
          code: string
          created_at: string
          default_tax_rate_id: string | null
          description: string | null
          id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          default_tax_rate_id?: string | null
          description?: string | null
          id?: string
          organization_id: string
        }
        Update: {
          code?: string
          created_at?: string
          default_tax_rate_id?: string | null
          description?: string | null
          id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hsn_codes_organization_id_default_tax_rate_id_fkey"
            columns: ["organization_id", "default_tax_rate_id"]
            isOneToOne: false
            referencedRelation: "tax_rates"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "hsn_codes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_series: {
        Row: {
          created_at: string
          financial_year: string
          id: string
          next_number: number
          organization_id: string
          prefix: string
          store_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          financial_year: string
          id?: string
          next_number?: number
          organization_id: string
          prefix: string
          store_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          financial_year?: string
          id?: string
          next_number?: number
          organization_id?: string
          prefix?: string
          store_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_series_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_series_organization_id_store_id_fkey"
            columns: ["organization_id", "store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      payment_allocations: {
        Row: {
          allocated_at: string
          allocated_by: string | null
          amount: number
          id: string
          invoice_id: string
          organization_id: string
          payment_id: string
        }
        ComputedFields: never
        Insert: {
          allocated_at?: string
          allocated_by?: string | null
          amount: number
          id?: string
          invoice_id: string
          organization_id: string
          payment_id: string
        }
        Update: {
          allocated_at?: string
          allocated_by?: string | null
          amount?: number
          id?: string
          invoice_id?: string
          organization_id?: string
          payment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_allocations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_allocations_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoice_balances"
            referencedColumns: ["organization_id", "invoice_id"]
          },
          {
            foreignKeyName: "payment_allocations_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "sales_invoices"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "payment_allocations_organization_id_payment_id_fkey"
            columns: ["organization_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payment_details"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "payment_allocations_organization_id_payment_id_fkey"
            columns: ["organization_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          customer_id: string | null
          evidence: Database["public"]["Enums"]["payment_evidence"] | null
          gateway_payload: Json | null
          id: string
          invoice_id: string | null
          method: Database["public"]["Enums"]["payment_method"]
          notes: string | null
          organization_id: string
          payment_date: string
          recorded_at: string
          recorded_by: string | null
          reference: string | null
          rejection_reason: string | null
          status: Database["public"]["Enums"]["payment_status"]
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          customer_id?: string | null
          evidence?: Database["public"]["Enums"]["payment_evidence"] | null
          gateway_payload?: Json | null
          id?: string
          invoice_id?: string | null
          method: Database["public"]["Enums"]["payment_method"]
          notes?: string | null
          organization_id: string
          payment_date: string
          recorded_at?: string
          recorded_by?: string | null
          reference?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          amount?: number
          customer_id?: string | null
          evidence?: Database["public"]["Enums"]["payment_evidence"] | null
          gateway_payload?: Json | null
          id?: string
          invoice_id?: string | null
          method?: Database["public"]["Enums"]["payment_method"]
          notes?: string | null
          organization_id?: string
          payment_date?: string
          recorded_at?: string
          recorded_by?: string | null
          reference?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["organization_id", "customer_id"]
          },
          {
            foreignKeyName: "payments_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoice_balances"
            referencedColumns: ["organization_id", "invoice_id"]
          },
          {
            foreignKeyName: "payments_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "sales_invoices"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      permissions: {
        Row: {
          code: string
          description: string
        }
        ComputedFields: never
        Insert: {
          code: string
          description: string
        }
        Update: {
          code?: string
          description?: string
        }
        Relationships: []
      }
      piece_stock: {
        Row: {
          organization_id: string
          quantity: number
          updated_at: string
          variant_id: string
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          organization_id: string
          quantity?: number
          updated_at?: string
          variant_id: string
          warehouse_id: string
        }
        Update: {
          organization_id?: string
          quantity?: number
          updated_at?: string
          variant_id?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "piece_stock_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "piece_stock_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "piece_stock_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_catalog"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "piece_stock_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_stock"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "piece_stock_organization_id_warehouse_id_fkey"
            columns: ["organization_id", "warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      product_categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          parent_id: string | null
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          parent_id?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          parent_id?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_categories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_categories_organization_id_parent_id_fkey"
            columns: ["organization_id", "parent_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      product_prices: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          effective_to: string | null
          id: string
          min_price: number | null
          organization_id: string
          price: number
          tier: Database["public"]["Enums"]["price_tier"]
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          id?: string
          min_price?: number | null
          organization_id: string
          price: number
          tier: Database["public"]["Enums"]["price_tier"]
          variant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          id?: string
          min_price?: number | null
          organization_id?: string
          price?: number
          tier?: Database["public"]["Enums"]["price_tier"]
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_prices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_prices_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "product_prices_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_catalog"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "product_prices_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_stock"
            referencedColumns: ["organization_id", "variant_id"]
          },
        ]
      }
      product_variants: {
        Row: {
          barcode: string | null
          colour_id: string | null
          created_at: string
          design_id: string | null
          fabric_count_id: string | null
          id: string
          is_active: boolean
          organization_id: string
          product_id: string
          quality_id: string | null
          sku: string
          updated_at: string
          width_id: string | null
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          colour_id?: string | null
          created_at?: string
          design_id?: string | null
          fabric_count_id?: string | null
          id?: string
          is_active?: boolean
          organization_id: string
          product_id: string
          quality_id?: string | null
          sku: string
          updated_at?: string
          width_id?: string | null
        }
        Update: {
          barcode?: string | null
          colour_id?: string | null
          created_at?: string
          design_id?: string | null
          fabric_count_id?: string | null
          id?: string
          is_active?: boolean
          organization_id?: string
          product_id?: string
          quality_id?: string | null
          sku?: string
          updated_at?: string
          width_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_organization_id_colour_id_fkey"
            columns: ["organization_id", "colour_id"]
            isOneToOne: false
            referencedRelation: "attribute_values"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "product_variants_organization_id_design_id_fkey"
            columns: ["organization_id", "design_id"]
            isOneToOne: false
            referencedRelation: "attribute_values"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "product_variants_organization_id_fabric_count_id_fkey"
            columns: ["organization_id", "fabric_count_id"]
            isOneToOne: false
            referencedRelation: "fabric_counts"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "product_variants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_organization_id_product_id_fkey"
            columns: ["organization_id", "product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "product_variants_organization_id_quality_id_fkey"
            columns: ["organization_id", "quality_id"]
            isOneToOne: false
            referencedRelation: "attribute_values"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "product_variants_organization_id_width_id_fkey"
            columns: ["organization_id", "width_id"]
            isOneToOne: false
            referencedRelation: "attribute_values"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      products: {
        Row: {
          category_id: string
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          hsn_code_id: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          tax_rate_id: string | null
          unit_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          hsn_code_id?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          tax_rate_id?: string | null
          unit_id: string
          updated_at?: string
        }
        Update: {
          category_id?: string
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          hsn_code_id?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          tax_rate_id?: string | null
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_organization_id_category_id_fkey"
            columns: ["organization_id", "category_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "products_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_organization_id_hsn_code_id_fkey"
            columns: ["organization_id", "hsn_code_id"]
            isOneToOne: false
            referencedRelation: "hsn_codes"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "products_organization_id_tax_rate_id_fkey"
            columns: ["organization_id", "tax_rate_id"]
            isOneToOne: false
            referencedRelation: "tax_rates"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "products_organization_id_unit_id_fkey"
            columns: ["organization_id", "unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          default_store_id: string | null
          full_name: string
          id: string
          is_active: boolean
          organization_id: string
          phone: string | null
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_store_id?: string | null
          full_name: string
          id: string
          is_active?: boolean
          organization_id: string
          phone?: string | null
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          default_store_id?: string | null
          full_name?: string
          id?: string
          is_active?: boolean
          organization_id?: string
          phone?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_organization_id_default_store_id_fkey"
            columns: ["organization_id", "default_store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "profiles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_discount_limits: {
        Row: {
          max_discount_percent: number
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          max_discount_percent: number
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          max_discount_percent?: number
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_discount_limits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          permission_code: string
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          permission_code: string
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          permission_code?: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_code_fkey"
            columns: ["permission_code"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["code"]
          },
        ]
      }
      rolls: {
        Row: {
          cost_per_meter: number | null
          created_at: string
          created_by: string | null
          id: string
          location_id: string | null
          notes: string | null
          organization_id: string
          original_length: number
          purchase_reference: string | null
          received_at: string
          remaining_length: number
          roll_code: string
          status: Database["public"]["Enums"]["roll_status"]
          supplier_id: string | null
          updated_at: string
          variant_id: string
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          cost_per_meter?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          location_id?: string | null
          notes?: string | null
          organization_id: string
          original_length: number
          purchase_reference?: string | null
          received_at?: string
          remaining_length: number
          roll_code: string
          status?: Database["public"]["Enums"]["roll_status"]
          supplier_id?: string | null
          updated_at?: string
          variant_id: string
          warehouse_id: string
        }
        Update: {
          cost_per_meter?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          location_id?: string | null
          notes?: string | null
          organization_id?: string
          original_length?: number
          purchase_reference?: string | null
          received_at?: string
          remaining_length?: number
          roll_code?: string
          status?: Database["public"]["Enums"]["roll_status"]
          supplier_id?: string | null
          updated_at?: string
          variant_id?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rolls_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rolls_organization_id_supplier_id_fkey"
            columns: ["organization_id", "supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "rolls_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "rolls_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_catalog"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "rolls_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_stock"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "rolls_organization_id_warehouse_id_fkey"
            columns: ["organization_id", "warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "rolls_warehouse_id_location_id_fkey"
            columns: ["warehouse_id", "location_id"]
            isOneToOne: false
            referencedRelation: "warehouse_locations"
            referencedColumns: ["warehouse_id", "id"]
          },
        ]
      }
      sales_invoice_lines: {
        Row: {
          below_minimum_approved_by: string | null
          bill_discount_share: number
          cgst_amount: number
          description: string
          discount_amount: number
          discount_percent: number
          gross_amount: number
          gst_rate: number
          hsn_code: string | null
          id: string
          igst_amount: number
          invoice_id: string
          line_discount: number
          line_no: number
          line_total: number
          list_price: number
          organization_id: string
          price_source: Database["public"]["Enums"]["price_source"]
          quantity: number
          roll_id: string | null
          sgst_amount: number
          taxable_value: number
          unit_price: number
          uom_kind: Database["public"]["Enums"]["uom_kind"]
          variant_id: string
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          below_minimum_approved_by?: string | null
          bill_discount_share?: number
          cgst_amount?: number
          description: string
          discount_amount?: number
          discount_percent?: number
          gross_amount: number
          gst_rate: number
          hsn_code?: string | null
          id?: string
          igst_amount?: number
          invoice_id: string
          line_discount: number
          line_no: number
          line_total: number
          list_price: number
          organization_id: string
          price_source: Database["public"]["Enums"]["price_source"]
          quantity: number
          roll_id?: string | null
          sgst_amount?: number
          taxable_value: number
          unit_price: number
          uom_kind: Database["public"]["Enums"]["uom_kind"]
          variant_id: string
          warehouse_id: string
        }
        Update: {
          below_minimum_approved_by?: string | null
          bill_discount_share?: number
          cgst_amount?: number
          description?: string
          discount_amount?: number
          discount_percent?: number
          gross_amount?: number
          gst_rate?: number
          hsn_code?: string | null
          id?: string
          igst_amount?: number
          invoice_id?: string
          line_discount?: number
          line_no?: number
          line_total?: number
          list_price?: number
          organization_id?: string
          price_source?: Database["public"]["Enums"]["price_source"]
          quantity?: number
          roll_id?: string | null
          sgst_amount?: number
          taxable_value?: number
          unit_price?: number
          uom_kind?: Database["public"]["Enums"]["uom_kind"]
          variant_id?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_invoice_lines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_invoice_lines_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoice_balances"
            referencedColumns: ["organization_id", "invoice_id"]
          },
          {
            foreignKeyName: "sales_invoice_lines_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "sales_invoices"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "sales_invoice_lines_organization_id_roll_id_fkey"
            columns: ["organization_id", "roll_id"]
            isOneToOne: false
            referencedRelation: "roll_details"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "sales_invoice_lines_organization_id_roll_id_fkey"
            columns: ["organization_id", "roll_id"]
            isOneToOne: false
            referencedRelation: "rolls"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "sales_invoice_lines_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "sales_invoice_lines_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_catalog"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "sales_invoice_lines_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_stock"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "sales_invoice_lines_organization_id_warehouse_id_fkey"
            columns: ["organization_id", "warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      sales_invoices: {
        Row: {
          billing_address: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cgst_amount: number
          channel: Database["public"]["Enums"]["sale_channel"]
          created_at: string
          created_by: string | null
          credit_days: number | null
          customer_gstin: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          discount_amount: number
          due_date: string | null
          financial_year: string
          grand_total: number
          gross_amount: number
          id: string
          igst_amount: number
          interest_rate: number | null
          invoice_date: string
          invoice_number: string
          is_credit_sale: boolean
          notes: string | null
          organization_id: string
          place_of_supply_state_code: string
          prices_include_tax: boolean
          round_off: number
          seller_state_code: string
          sgst_amount: number
          status: Database["public"]["Enums"]["invoice_status"]
          store_id: string | null
          supply_type: Database["public"]["Enums"]["supply_type"]
          taxable_amount: number
        }
        ComputedFields: never
        Insert: {
          billing_address?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cgst_amount?: number
          channel: Database["public"]["Enums"]["sale_channel"]
          created_at?: string
          created_by?: string | null
          credit_days?: number | null
          customer_gstin?: string | null
          customer_id?: string | null
          customer_name: string
          customer_phone?: string | null
          discount_amount: number
          due_date?: string | null
          financial_year: string
          grand_total: number
          gross_amount: number
          id?: string
          igst_amount?: number
          interest_rate?: number | null
          invoice_date: string
          invoice_number: string
          is_credit_sale?: boolean
          notes?: string | null
          organization_id: string
          place_of_supply_state_code: string
          prices_include_tax: boolean
          round_off?: number
          seller_state_code: string
          sgst_amount?: number
          status?: Database["public"]["Enums"]["invoice_status"]
          store_id?: string | null
          supply_type: Database["public"]["Enums"]["supply_type"]
          taxable_amount: number
        }
        Update: {
          billing_address?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cgst_amount?: number
          channel?: Database["public"]["Enums"]["sale_channel"]
          created_at?: string
          created_by?: string | null
          credit_days?: number | null
          customer_gstin?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          discount_amount?: number
          due_date?: string | null
          financial_year?: string
          grand_total?: number
          gross_amount?: number
          id?: string
          igst_amount?: number
          interest_rate?: number | null
          invoice_date?: string
          invoice_number?: string
          is_credit_sale?: boolean
          notes?: string | null
          organization_id?: string
          place_of_supply_state_code?: string
          prices_include_tax?: boolean
          round_off?: number
          seller_state_code?: string
          sgst_amount?: number
          status?: Database["public"]["Enums"]["invoice_status"]
          store_id?: string | null
          supply_type?: Database["public"]["Enums"]["supply_type"]
          taxable_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_invoices_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["organization_id", "customer_id"]
          },
          {
            foreignKeyName: "sales_invoices_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "sales_invoices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_invoices_organization_id_store_id_fkey"
            columns: ["organization_id", "store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          balance_after: number
          created_at: string
          created_by: string | null
          id: number
          movement_type: Database["public"]["Enums"]["stock_movement_type"]
          organization_id: string
          quantity_delta: number
          reason: string | null
          reference_id: string | null
          reference_type: string | null
          roll_id: string | null
          variant_id: string
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          balance_after: number
          created_at?: string
          created_by?: string | null
          id?: never
          movement_type: Database["public"]["Enums"]["stock_movement_type"]
          organization_id: string
          quantity_delta: number
          reason?: string | null
          reference_id?: string | null
          reference_type?: string | null
          roll_id?: string | null
          variant_id: string
          warehouse_id: string
        }
        Update: {
          balance_after?: number
          created_at?: string
          created_by?: string | null
          id?: never
          movement_type?: Database["public"]["Enums"]["stock_movement_type"]
          organization_id?: string
          quantity_delta?: number
          reason?: string | null
          reference_id?: string | null
          reference_type?: string | null
          roll_id?: string | null
          variant_id?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_roll_id_fkey"
            columns: ["organization_id", "roll_id"]
            isOneToOne: false
            referencedRelation: "roll_details"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_roll_id_fkey"
            columns: ["organization_id", "roll_id"]
            isOneToOne: false
            referencedRelation: "rolls"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_catalog"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_stock"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_warehouse_id_fkey"
            columns: ["organization_id", "warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      stock_transfer_items: {
        Row: {
          id: string
          organization_id: string
          quantity: number
          roll_id: string | null
          transfer_id: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          organization_id: string
          quantity: number
          roll_id?: string | null
          transfer_id: string
          variant_id: string
        }
        Update: {
          id?: string
          organization_id?: string
          quantity?: number
          roll_id?: string | null
          transfer_id?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfer_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_items_organization_id_roll_id_fkey"
            columns: ["organization_id", "roll_id"]
            isOneToOne: false
            referencedRelation: "roll_details"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_transfer_items_organization_id_roll_id_fkey"
            columns: ["organization_id", "roll_id"]
            isOneToOne: false
            referencedRelation: "rolls"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_transfer_items_organization_id_transfer_id_fkey"
            columns: ["organization_id", "transfer_id"]
            isOneToOne: false
            referencedRelation: "stock_transfers"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_transfer_items_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_transfer_items_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_catalog"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "stock_transfer_items_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_stock"
            referencedColumns: ["organization_id", "variant_id"]
          },
        ]
      }
      stock_transfers: {
        Row: {
          created_at: string
          created_by: string | null
          from_warehouse_id: string
          id: string
          notes: string | null
          organization_id: string
          to_warehouse_id: string
          transfer_number: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          from_warehouse_id: string
          id?: string
          notes?: string | null
          organization_id: string
          to_warehouse_id: string
          transfer_number: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          from_warehouse_id?: string
          id?: string
          notes?: string | null
          organization_id?: string
          to_warehouse_id?: string
          transfer_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_organization_id_from_warehouse_id_fkey"
            columns: ["organization_id", "from_warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_transfers_organization_id_to_warehouse_id_fkey"
            columns: ["organization_id", "to_warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      stores: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          city: string | null
          code: string
          created_at: string
          gstin: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          phone: string | null
          pincode: string | null
          state_code: string | null
          state_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          code: string
          created_at?: string
          gstin?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          phone?: string | null
          pincode?: string | null
          state_code?: string | null
          state_name?: string | null
          updated_at?: string
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          code?: string
          created_at?: string
          gstin?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          phone?: string | null
          pincode?: string | null
          state_code?: string | null
          state_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stores_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          business_name: string | null
          city: string | null
          created_at: string
          email: string | null
          gstin: string | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          organization_id: string
          payment_terms_days: number | null
          phone: string | null
          pincode: string | null
          state_code: string | null
          state_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          business_name?: string | null
          city?: string | null
          created_at?: string
          email?: string | null
          gstin?: string | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          organization_id: string
          payment_terms_days?: number | null
          phone?: string | null
          pincode?: string | null
          state_code?: string | null
          state_name?: string | null
          updated_at?: string
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          business_name?: string | null
          city?: string | null
          created_at?: string
          email?: string | null
          gstin?: string | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          organization_id?: string
          payment_terms_days?: number | null
          phone?: string | null
          pincode?: string | null
          state_code?: string | null
          state_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      tax_rates: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          organization_id: string
          rate: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          rate: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          rate?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tax_rates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      units: {
        Row: {
          code: string
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["uom_kind"]
          name: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["uom_kind"]
          name: string
          organization_id: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["uom_kind"]
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "units_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      warehouse_locations: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          organization_id: string
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          organization_id: string
          warehouse_id: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          organization_id?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "warehouse_locations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "warehouse_locations_organization_id_warehouse_id_fkey"
            columns: ["organization_id", "warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      warehouses: {
        Row: {
          address: string | null
          code: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          organization_id: string
          store_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          store_id?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          store_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "warehouses_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "warehouses_organization_id_store_id_fkey"
            columns: ["organization_id", "store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
    }
    Views: {
      allocation_details: {
        Row: {
          amount: number | null
          id: string | null
          invoice_id: string | null
          method: Database["public"]["Enums"]["payment_method"] | null
          organization_id: string | null
          payment_date: string | null
          payment_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "payment_allocations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_allocations_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoice_balances"
            referencedColumns: ["organization_id", "invoice_id"]
          },
          {
            foreignKeyName: "payment_allocations_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "sales_invoices"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "payment_allocations_organization_id_payment_id_fkey"
            columns: ["organization_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payment_details"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "payment_allocations_organization_id_payment_id_fkey"
            columns: ["organization_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      customer_balances: {
        Row: {
          balance: number | null
          customer_id: string | null
          name: string | null
          organization_id: string | null
          total_credit: number | null
          total_debit: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "customers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_balances: {
        Row: {
          amount_paid: number | null
          customer_id: string | null
          due_date: string | null
          grand_total: number | null
          invoice_date: string | null
          invoice_id: string | null
          invoice_number: string | null
          is_credit_sale: boolean | null
          organization_id: string | null
          outstanding: number | null
          status: Database["public"]["Enums"]["invoice_status"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "sales_invoices_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["organization_id", "customer_id"]
          },
          {
            foreignKeyName: "sales_invoices_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "sales_invoices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_details: {
        Row: {
          amount: number | null
          customer_id: string | null
          customer_name: string | null
          evidence: Database["public"]["Enums"]["payment_evidence"] | null
          gateway_payload: Json | null
          id: string | null
          invoice_id: string | null
          invoice_number: string | null
          method: Database["public"]["Enums"]["payment_method"] | null
          notes: string | null
          organization_id: string | null
          payment_date: string | null
          recorded_at: string | null
          recorded_by: string | null
          reference: string | null
          rejection_reason: string | null
          status: Database["public"]["Enums"]["payment_status"] | null
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "payments_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["organization_id", "customer_id"]
          },
          {
            foreignKeyName: "payments_organization_id_customer_id_fkey"
            columns: ["organization_id", "customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoice_balances"
            referencedColumns: ["organization_id", "invoice_id"]
          },
          {
            foreignKeyName: "payments_organization_id_invoice_id_fkey"
            columns: ["organization_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "sales_invoices"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      roll_details: {
        Row: {
          id: string | null
          location_code: string | null
          location_id: string | null
          organization_id: string | null
          original_length: number | null
          product_name: string | null
          purchase_reference: string | null
          received_at: string | null
          remaining_length: number | null
          roll_code: string | null
          sku: string | null
          status: Database["public"]["Enums"]["roll_status"] | null
          supplier_id: string | null
          variant_id: string | null
          warehouse_id: string | null
          warehouse_name: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "rolls_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rolls_organization_id_supplier_id_fkey"
            columns: ["organization_id", "supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "rolls_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "rolls_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_catalog"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "rolls_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_stock"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "rolls_organization_id_warehouse_id_fkey"
            columns: ["organization_id", "warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "rolls_warehouse_id_location_id_fkey"
            columns: ["warehouse_id", "location_id"]
            isOneToOne: false
            referencedRelation: "warehouse_locations"
            referencedColumns: ["warehouse_id", "id"]
          },
        ]
      }
      stock_level_details: {
        Row: {
          organization_id: string | null
          product_name: string | null
          quantity: number | null
          roll_count: number | null
          sku: string | null
          uom_kind: Database["public"]["Enums"]["uom_kind"] | null
          variant_id: string | null
          warehouse_id: string | null
          warehouse_name: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      stock_levels: {
        Row: {
          organization_id: string | null
          quantity: number | null
          roll_count: number | null
          uom_kind: Database["public"]["Enums"]["uom_kind"] | null
          variant_id: string | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      stock_movement_details: {
        Row: {
          balance_after: number | null
          created_at: string | null
          id: number | null
          movement_type:
            | Database["public"]["Enums"]["stock_movement_type"]
            | null
          organization_id: string | null
          product_name: string | null
          quantity_delta: number | null
          reason: string | null
          reference_id: string | null
          reference_type: string | null
          roll_code: string | null
          roll_id: string | null
          sku: string | null
          variant_id: string | null
          warehouse_id: string | null
          warehouse_name: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "stock_movements_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_roll_id_fkey"
            columns: ["organization_id", "roll_id"]
            isOneToOne: false
            referencedRelation: "roll_details"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_roll_id_fkey"
            columns: ["organization_id", "roll_id"]
            isOneToOne: false
            referencedRelation: "rolls"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_catalog"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_variant_id_fkey"
            columns: ["organization_id", "variant_id"]
            isOneToOne: false
            referencedRelation: "variant_stock"
            referencedColumns: ["organization_id", "variant_id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_warehouse_id_fkey"
            columns: ["organization_id", "warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["organization_id", "id"]
          },
        ]
      }
      variant_catalog: {
        Row: {
          barcode: string | null
          category_id: string | null
          category_name: string | null
          colour: string | null
          design: string | null
          fabric_count: string | null
          gst_rate: number | null
          hsn_code: string | null
          organization_id: string | null
          product_code: string | null
          product_id: string | null
          product_is_active: boolean | null
          product_name: string | null
          quality: string | null
          retail_min_price: number | null
          retail_price: number | null
          sku: string | null
          unit_code: string | null
          uom_kind: Database["public"]["Enums"]["uom_kind"] | null
          variant_id: string | null
          variant_is_active: boolean | null
          wholesale_min_price: number | null
          wholesale_price: number | null
          width: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "product_variants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      variant_stock: {
        Row: {
          barcode: string | null
          category_id: string | null
          category_name: string | null
          colour: string | null
          design: string | null
          fabric_count: string | null
          gst_rate: number | null
          hsn_code: string | null
          organization_id: string | null
          product_code: string | null
          product_id: string | null
          product_is_active: boolean | null
          product_name: string | null
          quality: string | null
          retail_min_price: number | null
          retail_price: number | null
          roll_count: number | null
          sku: string | null
          stock_quantity: number | null
          unit_code: string | null
          uom_kind: Database["public"]["Enums"]["uom_kind"] | null
          variant_id: string | null
          variant_is_active: boolean | null
          wholesale_min_price: number | null
          wholesale_price: number | null
          width: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "product_variants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      add_staff_member: {
        Args: {
          p_email: string
          p_full_name: string
          p_role: Database["public"]["Enums"]["app_role"]
        }
        Returns: string
      }
      adjust_piece_stock: {
        Args: {
          p_counted: number
          p_reason: string
          p_variant_id: string
          p_warehouse_id: string
        }
        Returns: number
      }
      adjust_roll_length: {
        Args: { p_new_remaining: number; p_reason: string; p_roll_id: string }
        Returns: {
          cost_per_meter: number | null
          created_at: string
          created_by: string | null
          id: string
          location_id: string | null
          notes: string | null
          organization_id: string
          original_length: number
          purchase_reference: string | null
          received_at: string
          remaining_length: number
          roll_code: string
          status: Database["public"]["Enums"]["roll_status"]
          supplier_id: string | null
          updated_at: string
          variant_id: string
          warehouse_id: string
        }
        SetofOptions: {
          from: "*"
          to: "rolls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      bootstrap_organization: {
        Args: { p_organization_name: string; p_owner_full_name: string }
        Returns: string
      }
      calculate_invoice_interest: {
        Args: { p_as_of?: string; p_invoice_id: string }
        Returns: {
          as_of: string
          days_overdue: number
          interest_accrued: number
          interest_posted: number
          interest_unposted: number
          invoice_id: string
          outstanding: number
        }[]
      }
      cancel_sales_invoice: {
        Args: { p_invoice_id: string; p_reason: string }
        Returns: undefined
      }
      confirm_gateway_payment: {
        Args: {
          p_amount: number
          p_gateway_reference: string
          p_payload: Json
          p_payment_id: string
        }
        Returns: undefined
      }
      create_sales_invoice: { Args: { p_payload: Json }; Returns: string }
      list_staff: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          email: string
          full_name: string
          is_active: boolean
          phone: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }[]
      }
      my_permissions: { Args: Record<PropertyKey, never>; Returns: string[] }
      needs_bootstrap: { Args: Record<PropertyKey, never>; Returns: boolean }
      post_invoice_interest: {
        Args: { p_as_of?: string; p_invoice_id: string }
        Returns: number
      }
      receive_pieces: {
        Args: {
          p_quantity: number
          p_reference?: string
          p_variant_id: string
          p_warehouse_id: string
        }
        Returns: number
      }
      receive_roll: {
        Args: {
          p_cost_per_meter?: number
          p_length: number
          p_location_id?: string
          p_notes?: string
          p_purchase_reference?: string
          p_roll_code?: string
          p_supplier_id?: string
          p_variant_id: string
          p_warehouse_id: string
        }
        Returns: {
          cost_per_meter: number | null
          created_at: string
          created_by: string | null
          id: string
          location_id: string | null
          notes: string | null
          organization_id: string
          original_length: number
          purchase_reference: string | null
          received_at: string
          remaining_length: number
          roll_code: string
          status: Database["public"]["Enums"]["roll_status"]
          supplier_id: string | null
          updated_at: string
          variant_id: string
          warehouse_id: string
        }
        SetofOptions: {
          from: "*"
          to: "rolls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_payment: {
        Args: {
          p_amount: number
          p_customer_id?: string
          p_invoice_id?: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_notes?: string
          p_reference?: string
        }
        Returns: string
      }
      record_roll_damage: {
        Args: { p_length: number; p_reason: string; p_roll_id: string }
        Returns: {
          cost_per_meter: number | null
          created_at: string
          created_by: string | null
          id: string
          location_id: string | null
          notes: string | null
          organization_id: string
          original_length: number
          purchase_reference: string | null
          received_at: string
          remaining_length: number
          roll_code: string
          status: Database["public"]["Enums"]["roll_status"]
          supplier_id: string | null
          updated_at: string
          variant_id: string
          warehouse_id: string
        }
        SetofOptions: {
          from: "*"
          to: "rolls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reject_payment: {
        Args: { p_payment_id: string; p_reason: string }
        Returns: undefined
      }
      save_product: { Args: { p_payload: Json }; Returns: string }
      set_variant_price: {
        Args: {
          p_min_price?: number
          p_price: number
          p_tier: Database["public"]["Enums"]["price_tier"]
          p_variant_id: string
        }
        Returns: string
      }
      transfer_stock: {
        Args: {
          p_from_warehouse_id: string
          p_notes?: string
          p_piece_items?: Json
          p_roll_ids?: string[]
          p_to_warehouse_id: string
        }
        Returns: string
      }
      update_staff_member: {
        Args: {
          p_is_active: boolean
          p_role: Database["public"]["Enums"]["app_role"]
          p_user_id: string
        }
        Returns: undefined
      }
      verify_payment: {
        Args: {
          p_evidence: Database["public"]["Enums"]["payment_evidence"]
          p_payment_id: string
          p_reference: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role:
        | "owner"
        | "manager"
        | "cashier"
        | "warehouse_staff"
        | "accountant"
      customer_type: "retail" | "wholesale"
      invoice_status: "issued" | "cancelled"
      ledger_entry_type:
        | "opening_balance"
        | "invoice"
        | "payment"
        | "interest"
        | "credit_note"
        | "adjustment"
      payment_evidence:
        | "cashier_attested"
        | "gateway_webhook"
        | "bank_statement"
        | "cheque_cleared"
        | "card_settlement"
      payment_method: "cash" | "upi" | "bank_transfer" | "cheque" | "card"
      payment_status: "pending_verification" | "confirmed" | "rejected"
      price_source: "retail" | "wholesale" | "negotiated"
      price_tier: "retail" | "wholesale"
      product_attribute: "colour" | "width" | "design" | "quality"
      roll_status: "available" | "remnant" | "depleted" | "damaged"
      sale_channel: "retail" | "wholesale"
      stock_movement_type:
        | "receipt"
        | "sale"
        | "sale_cancel"
        | "transfer_out"
        | "transfer_in"
        | "adjustment_increase"
        | "adjustment_decrease"
        | "damage"
      supply_type: "intra_state" | "inter_state"
      uom_kind: "meter" | "piece"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: [
        "owner",
        "manager",
        "cashier",
        "warehouse_staff",
        "accountant",
      ],
      customer_type: ["retail", "wholesale"],
      invoice_status: ["issued", "cancelled"],
      ledger_entry_type: [
        "opening_balance",
        "invoice",
        "payment",
        "interest",
        "credit_note",
        "adjustment",
      ],
      payment_evidence: [
        "cashier_attested",
        "gateway_webhook",
        "bank_statement",
        "cheque_cleared",
        "card_settlement",
      ],
      payment_method: ["cash", "upi", "bank_transfer", "cheque", "card"],
      payment_status: ["pending_verification", "confirmed", "rejected"],
      price_source: ["retail", "wholesale", "negotiated"],
      price_tier: ["retail", "wholesale"],
      product_attribute: ["colour", "width", "design", "quality"],
      roll_status: ["available", "remnant", "depleted", "damaged"],
      sale_channel: ["retail", "wholesale"],
      stock_movement_type: [
        "receipt",
        "sale",
        "sale_cancel",
        "transfer_out",
        "transfer_in",
        "adjustment_increase",
        "adjustment_decrease",
        "damage",
      ],
      supply_type: ["intra_state", "inter_state"],
      uom_kind: ["meter", "piece"],
    },
  },
} as const
