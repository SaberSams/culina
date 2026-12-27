# Inventory workflows

Inventory operates within one provisioned primary stock location. The application must authorize the caller and supply a trusted actor for every mutation.

- **Catalog:** create ingredients with canonical and preferred units; archive rather than delete historical dependencies. Resolve active recipe dependencies before archiving.
- **Balances:** normalize mass to grams, volume to liters and counts to each. An unknown balance is null, not zero. Count before recording ordinary usage or receipts.
- **Movements:** `recordMovement` supports count, adjust, receive, use and waste. Count and adjust set an absolute quantity; receipt adds, usage and waste subtract. Use one operation UUID per intended movement and retain it on retry. Negative resulting stock is rejected. Movement, manual count and barcode package inputs use ordinary decimal strings with up to 10 whole digits and six decimal places; zero is allowed for counts and adjustments, not receipts, usage, waste or barcode package size.
- **Barcodes:** register compatible container quantities, then scan into an open count session. Keep the scan UUID stable across retries.
- **Physical counts:** use `physical` for a selected-item count, or `shift` for full coverage. Scan full containers and record loose amounts; explicitly record zero for empty stock. Completion rejects empty or stale counts and writes balances plus history atomically. Cancelling does not change stock.
- **Purchasing:** use supplier links, validated order drafts and receipt workflows. Preserve order quantities and historical receipt prices. Receiving and corrections must go through the workflow rather than direct balance updates.

Reads and writes must use the same dedicated database. History can include prior locations; location alone is not an isolation boundary.

See [kitchen](../packages/kitchen/README.md), [core](../packages/core/README.md), and [transaction behavior](transaction-hardening.md).
