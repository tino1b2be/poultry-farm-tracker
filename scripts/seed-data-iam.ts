/**
 * Seed Data Script (IAM Auth) for Poultry Farm Tracker
 *
 * Writes directly to DynamoDB using IAM credentials (no Cognito needed).
 * Designed for CI/CD pipelines where the runner has IAM access.
 *
 * Schema (broiler = batch, layer = house):
 *   - Broilers: FARM#{farmId} / BATCH#{batchId} + batch-scoped DAILY/FEED/BIRDSALE/etc.
 *   - Layers:   FARM#{farmId} / HOUSE#{houseId} + house-scoped BIRDADD/DAILY/EGGSALE/etc.
 *
 * Usage:
 *   TABLE_NAME=YourDynamoDBTableName \
 *   FARM_ID=<uuid> \
 *   OWNER_ID=<cognito-sub> \
 *   AWS_REGION=eu-west-1 \
 *   npx tsx seed-data-iam.ts
 *
 * Optional: BASE_DATE (default: 2025-01-01), CLEAR_FIRST=true to wipe existing data
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand, BatchWriteCommand } from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'crypto';

const TABLE_NAME = process.env.TABLE_NAME;
const FARM_ID = process.env.FARM_ID;
const OWNER_ID = process.env.OWNER_ID;
const BASE_DATE = process.env.BASE_DATE || '2025-01-01';
const CLEAR_FIRST = process.env.CLEAR_FIRST === 'true';
const REGION = process.env.AWS_REGION || 'eu-west-1';

if (!TABLE_NAME || !FARM_ID || !OWNER_ID) {
  console.error('ERROR: Required env vars: TABLE_NAME, FARM_ID, OWNER_ID');
  process.exit(1);
}

const client = new DynamoDBClient({ region: REGION });
const db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });

// ─── Key helpers (mirror shared/db.ts) ───────────────────────────────
const farmPK = (fid: string) => `FARM#${fid}`;
const batchPK = (fid: string, bid: string) => `FARM#${fid}#BATCH#${bid}`;
const housePK = (fid: string, hid: string) => `FARM#${fid}#HOUSE#${hid}`;
const houseGSI3PK = (hid: string) => `HOUSE#${hid}`;

const SK = {
  batch: (id: string) => `BATCH#${id}`,
  house: (id: string) => `HOUSE#${id}`,
  daily: (d: string) => `DAILY#${d}`,
  feed: (d: string, rid: string) => `FEED#${d}#${rid}`,
  birdSale: (d: string, rid: string) => `BIRDSALE#${d}#${rid}`,
  eggSale: (d: string, rid: string) => `EGGSALE#${d}#${rid}`,
  expense: (d: string, rid: string) => `EXPENSE#${d}#${rid}`,
  mortality: (d: string, rid: string) => `MORT#${d}#${rid}`,
  homeUse: (d: string, rid: string) => `HOMEUSE#${d}#${rid}`,
  birdAddition: (d: string, rid: string) => `BIRDADD#${d}#${rid}`,
};

// GSI2 sort-key builders for house-scoped records (H-prefixed)
const GSI2SK_H = {
  daily: (d: string) => `HDAILY#${d}`,
  feed: (d: string, rid: string) => `HFEED#${d}#${rid}`,
  birdSale: (d: string, rid: string) => `HBIRDSALE#${d}#${rid}`,
  eggSale: (d: string, rid: string) => `HEGGSALE#${d}#${rid}`,
  expense: (d: string, rid: string) => `HEXPENSE#${d}#${rid}`,
  mortality: (d: string, rid: string) => `HMORT#${d}#${rid}`,
  homeUse: (d: string, rid: string) => `HHOMEUSE#${d}#${rid}`,
  birdAddition: (d: string, rid: string) => `BIRDADD#${d}#${rid}`,
};

async function put(item: Record<string, unknown>) {
  await db.send(new PutCommand({ TableName: TABLE_NAME, Item: item }));
}

// ─── Date/math helpers ───────────────────────────────────────────────
function addDays(d: string, n: number): string {
  const dt = new Date(d + 'T00:00:00Z');
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}
function addMonths(d: string, n: number): string {
  const dt = new Date(d + 'T00:00:00Z');
  dt.setUTCMonth(dt.getUTCMonth() + n);
  return dt.toISOString().slice(0, 10);
}
function vary(v: number, pct = 10): number {
  return Math.round(v * (1 + (Math.random() * 2 - 1) * pct / 100) * 100) / 100;
}
function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }
const round2 = (n: number) => Math.round(n * 100) / 100;

// ─── Clear existing farm data ───────────────────────────────────────
async function clearFarmData() {
  console.log('Clearing existing farm data...');

  async function deleteByPk(pk: string) {
    let lastKey: Record<string, unknown> | undefined;
    do {
      const res = await db.send(new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': pk },
        ExclusiveStartKey: lastKey,
        ProjectionExpression: 'PK, SK',
      }));
      const items = (res.Items || []) as Array<{ PK: string; SK: string }>;
      for (let i = 0; i < items.length; i += 25) {
        const slice = items.slice(i, i + 25);
        if (slice.length === 0) continue;
        await db.send(new BatchWriteCommand({
          RequestItems: {
            [TABLE_NAME]: slice.map((it) => ({
              DeleteRequest: { Key: { PK: it.PK, SK: it.SK } },
            })),
          },
        }));
      }
      lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (lastKey);
  }

  // 1. Collect batch + house IDs from farm-scoped items
  let lastKey: Record<string, unknown> | undefined;
  const batchIds: string[] = [];
  const houseIds: string[] = [];
  do {
    const res = await db.send(new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': farmPK(FARM_ID) },
      ExclusiveStartKey: lastKey,
      ProjectionExpression: 'PK, SK',
    }));
    for (const it of (res.Items || []) as Array<{ PK: string; SK: string }>) {
      if (it.SK.startsWith('BATCH#')) batchIds.push(it.SK.slice('BATCH#'.length));
      else if (it.SK.startsWith('HOUSE#')) houseIds.push(it.SK.slice('HOUSE#'.length));
    }
    lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);

  // 2. Delete all batch-scoped + house-scoped records
  for (const bid of batchIds) await deleteByPk(batchPK(FARM_ID, bid));
  for (const hid of houseIds) await deleteByPk(housePK(FARM_ID, hid));

  // 3. Delete farm-scoped records (batches, houses, etc.) — but preserve META + USER rows
  lastKey = undefined;
  do {
    const res = await db.send(new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': farmPK(FARM_ID) },
      ExclusiveStartKey: lastKey,
      ProjectionExpression: 'PK, SK',
    }));
    const items = (res.Items || []) as Array<{ PK: string; SK: string }>;
    const toDelete = items.filter((it) => it.SK !== 'META' && !it.SK.startsWith('USER#'));
    for (let i = 0; i < toDelete.length; i += 25) {
      const slice = toDelete.slice(i, i + 25);
      if (slice.length === 0) continue;
      await db.send(new BatchWriteCommand({
        RequestItems: {
          [TABLE_NAME]: slice.map((it) => ({
            DeleteRequest: { Key: { PK: it.PK, SK: it.SK } },
          })),
        },
      }));
    }
    lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);

  // 4. Ensure farm META + owner USER rows exist
  await put({
    PK: farmPK(FARM_ID), SK: 'META',
    farmId: FARM_ID, name: 'Demo Farm', location: 'Demo City',
    contact: '+000000000000', ownerId: OWNER_ID,
    createdAt: new Date().toISOString(),
  });
  await put({
    PK: farmPK(FARM_ID), SK: `USER#${OWNER_ID}`,
    GSI1PK: `USER#${OWNER_ID}`, GSI1SK: farmPK(FARM_ID),
    userId: OWNER_ID, email: '12063392+tino1b2be@users.noreply.github.com', farmId: FARM_ID,
    role: 'owner', joinDate: new Date().toISOString().slice(0, 10),
    createdBy: OWNER_ID,
  });

  console.log(`✓ Cleared ${batchIds.length} batches, ${houseIds.length} houses; base records restored`);
}

// ═══════════════════════════════════════════════════════════════════
// Broiler seeding (batches)
// ═══════════════════════════════════════════════════════════════════

async function createBatch(p: {
  birdsStocked: number; startDate: string;
  initialInvestment: number; chickCost: number; name?: string;
}): Promise<string> {
  const batchId = randomUUID();
  const now = new Date().toISOString();
  const batchName = p.name || `Broilers-${p.startDate}-A`;
  await put({
    PK: farmPK(FARM_ID), SK: SK.batch(batchId),
    batchId, farmId: FARM_ID, name: batchName,
    flockType: 'broiler', birdsStocked: p.birdsStocked,
    startDate: p.startDate, status: 'active',
    initialInvestment: p.initialInvestment, chickCost: p.chickCost,
    targetMarketWeight: 2.0,
    createdBy: OWNER_ID, createdAt: now, updatedAt: now,
  });
  console.log(`  ✓ Batch: ${batchName} (${batchId.slice(0, 8)})`);
  return batchId;
}

function distributeMortality(total: number, days: number): number[] {
  const s = new Array(days).fill(0);
  let rem = total;
  const firstWeek = Math.round(rem * 0.4);
  let placed = 0;
  for (let i = 0; i < Math.min(7, days) && placed < firstWeek; i++) {
    const d = randInt(0, Math.min(firstWeek - placed, 2));
    s[i] = d; placed += d;
  }
  if (placed < firstWeek) { s[3] += firstWeek - placed; placed = firstWeek; }
  rem -= placed;
  for (let i = 0; i < rem; i++) s[randInt(7, days - 1)] += 1;
  return s;
}

async function seedBroilerDaily(batchId: string, p: {
  birdsStocked: number; startDate: string;
  durationDays: number; mortalityPct: number;
}) {
  const totalDeaths = Math.round(p.birdsStocked * p.mortalityPct / 100);
  const mort = distributeMortality(totalDeaths, p.durationDays);
  let alive = p.birdsStocked;
  const pk = batchPK(FARM_ID, batchId);

  for (let d = 0; d < p.durationDays; d++) {
    const date = addDays(p.startDate, d);
    alive -= mort[d];
    if (alive < 0) alive = 0;

    const base = d < 14 ? 5 : d < 35 ? 8 : 12;
    const feedKg = vary(base * (alive / p.birdsStocked), 12);
    const waterL = vary(feedKg * 2, 10);

    await put({
      PK: pk, SK: SK.daily(date),
      batchId, farmId: FARM_ID, date, birdAge: d,
      feedKg: round2(feedKg), waterL: round2(waterL),
      mortalityCount: mort[d], eggsCollected: null,
      notes: null, createdBy: OWNER_ID, updatedAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `DAILY#${date}`,
    });
  }
  console.log(`    ✓ ${p.durationDays} daily entries`);
}

async function seedBroilerFeed(batchId: string, startDate: string) {
  const pk = batchPK(FARM_ID, batchId);
  const feeds = [
    { day: 0, type: 'starter', qty: 50, price: 0.72 },
    { day: 14, type: 'grower', qty: 50, price: 0.68 },
    { day: 21, type: 'grower', qty: 50, price: 0.68 },
    { day: 28, type: 'grower', qty: 50, price: 0.68 },
    { day: 35, type: 'finisher', qty: 50, price: 0.68 },
    { day: 42, type: 'finisher', qty: 50, price: 0.68 },
    { day: 49, type: 'finisher', qty: 50, price: 0.68 },
    { day: 52, type: 'finisher', qty: 50, price: 0.68 },
  ];
  for (const f of feeds) {
    const date = addDays(startDate, f.day);
    const rid = randomUUID();
    await put({
      PK: pk, SK: SK.feed(date, rid),
      batchId, farmId: FARM_ID, date, feedType: f.type,
      quantityKg: f.qty, unitPrice: f.price, totalCost: round2(f.qty * f.price),
      supplier: 'Local Feed Mill', notes: null,
      createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `FEED#${date}`,
    });
  }
  console.log(`    ✓ 8 feed purchases`);
}

async function seedBroilerBirdSales(batchId: string, startDate: string, birdsStocked: number, mortPct: number, homeUseBirds: number) {
  const pk = batchPK(FARM_ID, batchId);
  const deaths = Math.round(birdsStocked * mortPct / 100);
  const toSell = birdsStocked - deaths - homeUseBirds;
  if (toSell <= 0) return;
  const saleDate = addDays(startDate, 56);
  const retail = Math.round(toSell * 0.6);
  const wholesale = toSell - retail;

  if (retail > 0) {
    const rid = randomUUID();
    await put({
      PK: pk, SK: SK.birdSale(saleDate, rid),
      batchId, farmId: FARM_ID, date: saleDate, buyerName: 'Market Customers',
      quantitySold: retail, pricePerBird: 7.0, totalRevenue: round2(retail * 7),
      paymentMethod: 'cash', notes: null,
      createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `BIRDSALE#${saleDate}`,
    });
  }
  if (wholesale > 0) {
    const d2 = addDays(startDate, 57);
    const rid = randomUUID();
    await put({
      PK: pk, SK: SK.birdSale(d2, rid),
      batchId, farmId: FARM_ID, date: d2, buyerName: 'Wholesale Buyer',
      quantitySold: wholesale, pricePerBird: 5.0, totalRevenue: round2(wholesale * 5),
      paymentMethod: 'mobile_money', notes: null,
      createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `BIRDSALE#${d2}`,
    });
  }
  console.log(`    ✓ Bird sales: ${retail} retail + ${wholesale} wholesale`);
}

async function seedBroilerExpenses(batchId: string, startDate: string) {
  const pk = batchPK(FARM_ID, batchId);
  for (const [day, desc] of [[3, 'Vitamins and electrolytes'], [21, 'Dewormer']] as const) {
    const date = addDays(startDate, day);
    await put({
      PK: pk, SK: SK.expense(date, randomUUID()),
      batchId, farmId: FARM_ID, date, category: 'medication', amount: 1.0,
      description: desc, notes: null,
      createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `EXPENSE#${date}`,
    });
  }
  console.log(`    ✓ 2 expenses`);
}

async function seedBroilerHomeUse(batchId: string, startDate: string, count: number) {
  const pk = batchPK(FARM_ID, batchId);
  for (let i = 0; i < count; i++) {
    const date = addDays(startDate, 50 + i * 3);
    await put({
      PK: pk, SK: SK.homeUse(date, randomUUID()),
      batchId, farmId: FARM_ID, date, type: 'bird', quantity: 1,
      reason: 'family_meal', estimatedPrice: 6.20, marketValue: 6.20,
      notes: null, createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `HOMEUSE#${date}`,
    });
  }
  console.log(`    ✓ ${count} home use entries`);
}

async function seedBroilerMortality(batchId: string, startDate: string, durationDays: number, totalDeaths: number) {
  if (totalDeaths <= 0) return;
  const pk = batchPK(FARM_ID, batchId);
  const causes = ['disease', 'heat_stress', 'cold_stress', 'trampling', 'unknown'] as const;
  const numRecs = Math.min(totalDeaths, randInt(3, 6));
  let rem = totalDeaths;
  for (let i = 0; i < numRecs; i++) {
    const dead = i === numRecs - 1 ? rem : randInt(1, Math.ceil(rem / 2));
    rem -= dead;
    if (dead <= 0) continue;
    const dayOff = Math.round((i / numRecs) * durationDays * 0.7) + randInt(0, 5);
    const date = addDays(startDate, Math.min(dayOff, durationDays - 1));
    await put({
      PK: pk, SK: SK.mortality(date, randomUUID()),
      batchId, farmId: FARM_ID, date, numberDead: dead,
      suspectedCause: pick([...causes]), actionTaken: pick(['Isolated sick birds', 'Adjusted ventilation', 'Consulted vet', null]),
      notes: null, createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `MORT#${date}`,
    });
  }
  console.log(`    ✓ ${numRecs} mortality records`);
}

async function seedBroiler(startDate: string, birds: number, mortPct: number, homeUse: number, suffix?: string) {
  const batchId = await createBatch({
    birdsStocked: birds, startDate,
    initialInvestment: 50, chickCost: round2(birds * 1.20),
    name: suffix ? `Broilers-${startDate}-${suffix}` : undefined,
  });
  await seedBroilerDaily(batchId, { birdsStocked: birds, startDate, durationDays: 56, mortalityPct: mortPct });
  await seedBroilerFeed(batchId, startDate);
  await seedBroilerBirdSales(batchId, startDate, birds, mortPct, homeUse);
  await seedBroilerExpenses(batchId, startDate);
  await seedBroilerHomeUse(batchId, startDate, homeUse);
  await seedBroilerMortality(batchId, startDate, 56, Math.round(birds * mortPct / 100));
}

// ═══════════════════════════════════════════════════════════════════
// Layer seeding (houses + bird additions + house-scoped records)
// ═══════════════════════════════════════════════════════════════════

async function createHouse(p: {
  startDate: string; name?: string; description?: string; isDefault?: boolean;
}): Promise<string> {
  const houseId = randomUUID();
  const now = new Date().toISOString();
  const name = p.name || `House-${p.startDate}-A`;
  await put({
    PK: farmPK(FARM_ID), SK: SK.house(houseId),
    houseId, farmId: FARM_ID, name,
    description: p.description ?? null,
    startDate: p.startDate, isDefault: p.isDefault ?? false,
    status: 'active',
    isMolting: false, moltStartDate: null, moltEndDate: null,
    lightingHoursTarget: null,
    notes: null,
    createdAt: now, createdBy: OWNER_ID,
  });
  console.log(`  ✓ House: ${name} (${houseId.slice(0, 8)})`);
  return houseId;
}

async function seedBirdAddition(houseId: string, p: {
  date: string; quantity: number; costPerBird: number;
  ageAtPlacementWeeks: number; supplier?: string;
}) {
  const rid = randomUUID();
  const now = new Date().toISOString();
  const totalCost = round2(p.quantity * p.costPerBird);
  await put({
    PK: housePK(FARM_ID, houseId),
    SK: SK.birdAddition(p.date, rid),
    GSI2PK: farmPK(FARM_ID),
    GSI2SK: GSI2SK_H.birdAddition(p.date, rid),
    GSI3PK: houseGSI3PK(houseId),
    GSI3SK: SK.birdAddition(p.date, rid),
    recordId: rid, houseId, farmId: FARM_ID,
    date: p.date, quantity: p.quantity,
    costPerBird: p.costPerBird, totalCost,
    supplier: p.supplier ?? 'Local Hatchery',
    ageAtPlacementWeeks: p.ageAtPlacementWeeks,
    notes: null, createdAt: now, createdBy: OWNER_ID,
  });
  console.log(`    ✓ Bird addition: ${p.quantity} @ week ${p.ageAtPlacementWeeks} on ${p.date}`);
}

async function seedHouseDaily(houseId: string, p: {
  startDate: string; durationDays: number;
  initialQuantity: number; mortalityPct: number;
  layStartDay: number;  // day offset when laying starts (relative to startDate)
}) {
  const pk = housePK(FARM_ID, houseId);
  const totalDeaths = Math.round(p.initialQuantity * p.mortalityPct / 100);
  const mort = distributeMortality(totalDeaths, p.durationDays);
  let alive = p.initialQuantity;
  let count = 0;

  // Generate daily entries every 2 days to keep record count manageable
  for (let d = 0; d < p.durationDays; d += 2) {
    const date = addDays(p.startDate, d);
    const deathsToday = mort[d] + (mort[d + 1] || 0);
    alive -= deathsToday;
    if (alive < 0) alive = 0;

    const feedKg = vary(alive * 0.11, 8);
    const waterL = vary(feedKg * 2, 10);
    const isLaying = d >= p.layStartDay;
    const eggsCollected = isLaying && alive > 0 ? Math.round(vary(alive * 0.85, 6)) : 0;
    const eggsBroken = isLaying ? randInt(0, 2) : 0;

    await put({
      PK: pk, SK: SK.daily(date),
      GSI2PK: farmPK(FARM_ID), GSI2SK: GSI2SK_H.daily(date),
      GSI3PK: houseGSI3PK(houseId), GSI3SK: SK.daily(date),
      houseId, farmId: FARM_ID, date,
      eggsCollected, eggsBroken,
      feedKg: round2(feedKg), waterL: round2(waterL),
      mortalityCount: deathsToday,
      lightingHours: isLaying ? 16 : null,
      notes: null,
      createdBy: OWNER_ID, updatedAt: new Date().toISOString(),
    });
    count++;
  }
  console.log(`    ✓ ${count} daily entries`);
}

async function seedHouseEggSales(houseId: string, startDate: string, durationDays: number, initialQuantity: number, layStartDay: number) {
  const pk = housePK(FARM_ID, houseId);
  let count = 0;
  for (let d = layStartDay; d < durationDays; d += 7) {
    const eggs = Math.round(vary(initialQuantity * 0.85 * 7, 8));
    const crates = round2(eggs / 30);
    if (crates <= 0) continue;
    const date = addDays(startDate, d);
    const rid = randomUUID();
    await put({
      PK: pk, SK: SK.eggSale(date, rid),
      GSI2PK: farmPK(FARM_ID), GSI2SK: GSI2SK_H.eggSale(date, rid),
      GSI3PK: houseGSI3PK(houseId), GSI3SK: SK.eggSale(date, rid),
      recordId: rid, houseId, farmId: FARM_ID, date,
      buyerName: pick(['Egg Trader', 'Market Vendor', 'Restaurant Supply']),
      cratesSold: crates, pricePerCrate: 3.0, totalRevenue: round2(crates * 3),
      paymentMethod: pick(['cash', 'mobile_money']), notes: null,
      createdBy: OWNER_ID, createdAt: new Date().toISOString(),
    });
    count++;
  }
  console.log(`    ✓ ${count} egg sales`);
}

async function seedHouseFeed(houseId: string, startDate: string, durationDays: number) {
  const pk = housePK(FARM_ID, houseId);
  const months = Math.ceil(durationDays / 30);
  let count = 0;
  for (let m = 0; m < months; m++) {
    for (let i = 0; i < 6; i++) {  // ~6 bags per month
      const dayOff = m * 30 + i * 5;
      if (dayOff >= durationDays) break;
      const date = addDays(startDate, dayOff);
      const rid = randomUUID();
      await put({
        PK: pk, SK: SK.feed(date, rid),
        GSI2PK: farmPK(FARM_ID), GSI2SK: GSI2SK_H.feed(date, rid),
        GSI3PK: houseGSI3PK(houseId), GSI3SK: SK.feed(date, rid),
        recordId: rid, houseId, farmId: FARM_ID, date,
        feedType: 'layer_mash',
        quantityKg: 50, unitPrice: 0.56, totalCost: 28,
        supplier: 'Local Feed Mill', notes: null,
        createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      });
      count++;
    }
  }
  console.log(`    ✓ ${count} feed purchases`);
}

async function seedHouseExpenses(houseId: string, startDate: string, durationDays: number) {
  const pk = housePK(FARM_ID, houseId);
  const months = Math.ceil(durationDays / 30);
  let count = 0;
  for (let m = 0; m < months; m++) {
    const d1 = addDays(startDate, m * 30 + 15);
    const rid1 = randomUUID();
    await put({
      PK: pk, SK: SK.expense(d1, rid1),
      GSI2PK: farmPK(FARM_ID), GSI2SK: GSI2SK_H.expense(d1, rid1),
      GSI3PK: houseGSI3PK(houseId), GSI3SK: SK.expense(d1, rid1),
      recordId: rid1, houseId, farmId: FARM_ID, date: d1,
      category: 'medication', amount: 15, description: 'Monthly medication',
      notes: null, createdBy: OWNER_ID, createdAt: new Date().toISOString(),
    });
    const d2 = addDays(startDate, m * 30 + 5);
    const rid2 = randomUUID();
    await put({
      PK: pk, SK: SK.expense(d2, rid2),
      GSI2PK: farmPK(FARM_ID), GSI2SK: GSI2SK_H.expense(d2, rid2),
      GSI3PK: houseGSI3PK(houseId), GSI3SK: SK.expense(d2, rid2),
      recordId: rid2, houseId, farmId: FARM_ID, date: d2,
      category: 'equipment', amount: 10, description: 'Bedding',
      notes: null, createdBy: OWNER_ID, createdAt: new Date().toISOString(),
    });
    count += 2;
  }
  console.log(`    ✓ ${count} expenses`);
}

async function seedHouseHomeUse(houseId: string, startDate: string, durationDays: number, layStartDay: number) {
  const pk = housePK(FARM_ID, houseId);
  let count = 0;
  for (let d = layStartDay + 15; d < durationDays; d += 30) {
    const date = addDays(startDate, d);
    const rid = randomUUID();
    await put({
      PK: pk, SK: SK.homeUse(date, rid),
      GSI2PK: farmPK(FARM_ID), GSI2SK: GSI2SK_H.homeUse(date, rid),
      GSI3PK: houseGSI3PK(houseId), GSI3SK: SK.homeUse(date, rid),
      recordId: rid, houseId, farmId: FARM_ID, date,
      type: 'eggs', quantity: 2, reason: 'family_meal',
      estimatedPrice: 3.0, marketValue: 6.0,
      notes: null, createdBy: OWNER_ID, createdAt: new Date().toISOString(),
    });
    count++;
  }
  console.log(`    ✓ ${count} home use entries`);
}

async function seedLayerHouse(p: {
  startDate: string; birds: number; durationDays: number;
  mortalityPct: number; ageAtPlacementWeeks: number;
  name?: string; isDefault?: boolean;
}) {
  const houseId = await createHouse({
    startDate: p.startDate, name: p.name, isDefault: p.isDefault,
    description: 'Layer house for egg production',
  });
  // Initial bird addition
  await seedBirdAddition(houseId, {
    date: p.startDate, quantity: p.birds,
    costPerBird: 2.50, ageAtPlacementWeeks: p.ageAtPlacementWeeks,
  });
  // Laying typically starts ~18 weeks of age; from placement that's (18 - ageAtPlacementWeeks) * 7 days
  const layStartDay = Math.max(0, (18 - p.ageAtPlacementWeeks) * 7);
  await seedHouseDaily(houseId, {
    startDate: p.startDate, durationDays: p.durationDays,
    initialQuantity: p.birds, mortalityPct: p.mortalityPct, layStartDay,
  });
  await seedHouseFeed(houseId, p.startDate, p.durationDays);
  await seedHouseEggSales(houseId, p.startDate, p.durationDays, p.birds, layStartDay);
  await seedHouseExpenses(houseId, p.startDate, p.durationDays);
  await seedHouseHomeUse(houseId, p.startDate, p.durationDays, layStartDay);
  return houseId;
}

// ═══════════════════════════════════════════════════════════════════
// Main
// ═══════════════════════════════════════════════════════════════════

async function main() {
  console.log('🐔 Poultry Farm Tracker — Seed Data (IAM Auth)');
  console.log(`Table: ${TABLE_NAME} | Farm: ${FARM_ID} | Base: ${BASE_DATE}\n`);

  if (CLEAR_FIRST) await clearFarmData();

  // Phase 1: Pilot (Months 1-2)
  console.log('\n═══ PHASE 1: Pilot ═══');
  await seedBroiler(BASE_DATE, 100, 9, 2, 'A');

  // Phase 2: Overlapping Broilers (Months 3-5)
  console.log('\n═══ PHASE 2: Overlapping Broilers ═══');
  for (let i = 0; i < 3; i++) {
    await seedBroiler(addMonths(BASE_DATE, 2 + i), 100, 5, 1, 'A');
  }

  // Phase 3: Add Layer House (Months 6-9)
  console.log('\n═══ PHASE 3: Layers + Broilers ═══');
  for (let i = 0; i < 4; i++) {
    await seedBroiler(addMonths(BASE_DATE, 5 + i), 100, 5, 1, 'A');
  }
  // First layer house: 150 point-of-lay pullets (16 weeks old), runs ~7 months
  await seedLayerHouse({
    startDate: addMonths(BASE_DATE, 5),
    birds: 150, durationDays: 210, mortalityPct: 3,
    ageAtPlacementWeeks: 16,
    name: 'Main Layer House', isDefault: true,
  });

  // Phase 4: Combined (Months 10-12)
  console.log('\n═══ PHASE 4: Combined ═══');
  for (let i = 0; i < 3; i++) {
    await seedBroiler(addMonths(BASE_DATE, 9 + i), 100, 5, 1, 'A');
  }

  // Year 2: Scale-up
  console.log('\n═══ YEAR 2: Scale-up ═══');
  for (let m = 12; m < 24; m++) {
    const batches = m < 18 ? 2 : 3;
    const birds = m < 18 ? 100 : 150;
    for (let b = 0; b < batches; b++) {
      const start = addDays(addMonths(BASE_DATE, m), b * 14);
      await seedBroiler(start, birds, 4, 1, String.fromCharCode(65 + b));
    }
  }
  // Second (larger) layer house kicks off Year 2
  await seedLayerHouse({
    startDate: addMonths(BASE_DATE, 12),
    birds: 200, durationDays: 365, mortalityPct: 3,
    ageAtPlacementWeeks: 16,
    name: 'Expansion Layer House',
  });

  console.log('\n🎉 Seed complete!');
}

main().catch((e) => { console.error('❌ Failed:', e); process.exit(1); });
