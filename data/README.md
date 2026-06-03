# Database snapshot

A bit-for-bit MongoDB dump of the `rudralife` database, taken at handoff time.

| File | Size | What's inside |
|---|---|---|
| `rudralife-mongo-dump.tar.gz` | 52 KB compressed | All 24 collections in BSON format — auditlogs, beads, certificates, combinations, conversions, customers, discrepancies, dispatches, exhibitions, exhibitionexpenses, feedbacks, importbatches, inspectionrequests, labbatches, locations, lots, movements, purchasebatches, sales, sizegrades, skus, testingrequests, users, vendors |

## When to use this

You usually **don't** need this — running the seed scripts from
[`apps/api/`](../apps/api/) regenerates equivalent data in seconds:

```bash
cd apps/api
npm run seed:founder
STAFF_PASSWORD=rudralife123 npm run seed:demo
```

Use this dump when you specifically need the **exact same demo state Sachin
last presented from** (the precise customer records, the running bill
numbers, the existing discrepancies, etc.) rather than a freshly-seeded
equivalent.

## Restore

Prerequisite: a running MongoDB daemon on `mongodb://localhost:27017`
(`brew services start mongodb-community` on macOS).

```bash
# From the repo root:
cd data
tar -xzf rudralife-mongo-dump.tar.gz
mongorestore --uri="mongodb://localhost:27017" --drop rudralife-mongo-dump/

# Clean up the extracted folder (the tarball remains)
rm -rf rudralife-mongo-dump
```

`--drop` wipes the local `rudralife` database before restore so the
result is bit-for-bit identical to the dump. Skip it if you want to merge
the dump into existing data instead.

## Security note (private-repo only)

The dump includes:
- Bcrypt-hashed user passwords (not cleartext — but a leaked dump + a
  weak password could still be cracked offline).
- Recommender secret codes (4-digit plaintext PINs).
- Customer PII for demo records (names, addresses, phone numbers).

This is acceptable for a **private** git repo where access is already
gated by GitHub authentication. **Do not** copy this file into a public
repo, paste it on Slack, or share it with anyone outside the development
team.

## Refreshing the dump

To overwrite this file with a new snapshot of your local Mongo:

```bash
# From the repo root:
mongodump --uri="mongodb://localhost:27017/rudralife" --out=/tmp/rl-dump
cd /tmp && tar -czf rudralife-mongo-dump.tar.gz rl-dump/ && mv rudralife-mongo-dump.tar.gz \
  /Users/sachin/Projects/rudralife/data/
rm -rf /tmp/rl-dump
```

Then commit + push.
