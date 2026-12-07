# Intelligence algorithms

All calculations are deterministic decision-support rules; they are not machine learning and do not make clinical or operational decisions autonomously.

## Consumption and stockout forecast

The service computes average daily consumption over the most recent 30 days, compares it with the preceding 30-day average, and applies a bounded trend adjustment. The recent trend's adjustment is limited to ±25%. Fewer than seven distinct history days yields an `unknown` risk for positive stock; zero available stock is always `critical`.

```text
days until stockout = unexpired available stock / adjusted daily demand
reorder point = adjusted daily demand * supplier lead time + safety stock
projected inventory at lead time = available stock - adjusted daily demand * supplier lead time
```

Risk bands are based on estimated days until stockout: critical at 3 days or less, high at 7 days or less, medium at 14 days or less, and low beyond 14 days. When demand cannot be estimated, the date remains unknown rather than being fabricated. Explanations include stock, demand, trend, history confidence and reorder-point inputs.

## Batch expiry

Expiry alerts are derived from each stored batch's expiry date. The service estimates consumption before expiry using facility/medicine demand and marks remaining quantity as potentially at risk. Expired stock remains visible for audit but is not included in available stock or eligible transfers. Actual dispensing and local FEFO rules must be verified by staff.

## Redistribution

A destination is considered when recorded demand and history are adequate, stock is below its reorder point, and estimated stockout is within 14 days. A source must have positive unexpired stock beyond its safety-stock and lead-time-demand buffer. The selected batch must remain valid through estimated transit; proposed quantity is bounded by destination need, remaining source surplus, batch quantity, and destination demand before batch expiry. Where coordinates exist, nearer sources are preferred. The score is a transparent prioritisation metric, not a clinical quality or safety certification.

Approvals revalidate current batch stock and source protections inside a MongoDB transaction. Proposals are advisory until an administrator reviews and approves them.

## Procurement

The target covers safety stock plus expected lead-time demand. The suggested purchase quantity subtracts current stock and feasible incoming redistribution/pending transfers from that target and is floored at zero. A recommendation is not a purchase order; administrator approval is required.

## Demo dataset

`npm run seed` creates 3 facilities, 10 medicines, batch-level stock, 90 days of simulated demand, notifications and calculated proposal examples. Seeding clears the application's MongoDB collections first. Do not run it on data that must be retained.
