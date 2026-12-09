# Warehouse ↔ retail flow

## Two channels, one inventory system

There is no second inventory system. Every stock location is a row in `warehouses` with a type:

| Type | Purpose | Sold through |
| --- | --- | --- |
| `warehouse` | Bulk stock for wholesale orders | Wholesale POS (owner / assigned manager) |
| `retail` | The shop's selling stock | Retail POS (cashiers) |

Rolls (meters) and piece stock always belong to exactly one location. Every change is journalled in the
immutable `stock_movements` table, together with its location.

```mermaid
flowchart LR
  Supplier -->|Receive roll / pieces| W[Warehouse stock]
  W -->|Wholesale invoice| WC[Wholesale customer]
  W -->|Transfer: request → approve → dispatch| T[(In transit)]
  T -->|Receive| R[Retail shop stock]
  R -->|Retail invoice| RC[Retail customer]
```

## Monthly replenishment (warehouse → retail)

The transfer is **configurable, never automatic**. Settings → Inventory → "Monthly replenishment reminder
(day of month)" only shows a reminder on the dashboard.

| Step | Function | Permission + location access | Stock effect | Journal |
| --- | --- | --- | --- | --- |
| 1. Request | `request_stock_transfer` | `inventory.transfer`, access to source or destination | none | — |
| 2. Approve (or reject) | `approve_stock_transfer` / `reject_stock_transfer` | `transfers.approve`, access to **both** | none | — |
| 3. Dispatch | `dispatch_stock_transfer` | `inventory.transfer`, access to **source** | source − qty; rolls → `in_transit` | `transfer_out` at source |
| 4. Receive | `receive_stock_transfer` | `inventory.transfer`, access to **destination** | destination + qty; rolls become available | `transfer_in` at destination |
| Cancel | `cancel_stock_transfer` | requester or approver, before dispatch | none | — |

Each transfer records its reference number (`TR-000001`), transfer date, source and destination, items
(variant and quantity, or whole rolls), and who requested, approved, dispatched and received it, with
timestamps and status.

### Guarantees (tested)

- **Total business stock is preserved:** stock at locations + stock in transit stays constant through dispatch and receipt.
- **Both sides are recorded:** one `transfer_out` and one `transfer_in` movement per item.
- **No duplicates:**
  - Each step runs only from the right status, so a second dispatch or receive fails.
  - A request carries an idempotency key, so a double-submitted form returns the same transfer.
  - A roll can't be in two open transfers.
- **No negative stock:** dispatch locks the stock rows and refuses quantities above what is available. The CHECK
  constraints `quantity ≥ 0` and `remaining_length ≥ 0` are a final safeguard.
- **Units stay separate:** fabric moves as whole rolls (meters) and garments as whole pieces. The two are never summed.

## Sales

| Sale | Stock source | Price | Who |
| --- | --- | --- | --- |
| Retail | Retail-shop rolls and pieces only | Retail list price (or customer / negotiated price within limits) | Cashier, Manager (assigned), Owner |
| Wholesale | Warehouse rolls and pieces only | Wholesale price, bulk tiers, customer price | Owner, Manager (assigned) |
| Owner override | The other channel's stock, explicitly ticked in the POS | — | Owner only (`sales.alternative_source`, checked in the database) |

## Direct transfer

The one-step transfer (`transfer_stock`) still exists for corrections, but it now requires `transfers.approve`
(owner or manager). Warehouse staff use the request workflow.

## Selling from each channel (updated 2026-12-09)

- **Retail POS** (`/pos/retail`) sells only from retail-shop stock at retail prices, which are GST-inclusive by default. See RETAIL_POS_WORKFLOW.md.
- **Wholesale POS** (`/pos/wholesale`) sells only from warehouse stock at wholesale prices, with GST added by default. A customer and a place of supply are required. See WHOLESALE_POS_WORKFLOW.md.
- Only the owner (`sales.alternative_source`) can tick "Owner override" to sell from the other channel's stock. The database checks this on every invoice line.
