# Edge Functions

Deno-based server functions deployed to Supabase. Use them for anything that needs
secrets or must be trusted. Never put that logic in the browser.

Planned functions (see docs/ROADMAP.md):

| Function            | Purpose                                                                 |
| ------------------- | ----------------------------------------------------------------------- |
| `upi-create-intent` | Create a payment request with the payment gateway and return the dynamic UPI QR payload. |
| `upi-webhook`       | Receive the gateway's signed webhook, verify the signature, mark the payment as paid. |
| `invoice-pdf`       | Render a GST invoice PDF.                                                |

Create one: `npx supabase functions new <name>`
Serve locally: `npx supabase functions serve`
Secrets: `npx supabase secrets set NAME=value` (never commit them).

**Payment rule:** a UPI payment is only marked as received after the provider's webhook
signature has been verified server-side, or after a server-to-server status check.
The client never confirms a payment, and the app never fakes or mocks a confirmation.
