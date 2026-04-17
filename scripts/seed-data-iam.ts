/**
 * Seed Data Script (IAM Auth) for Poultry Farm Tracker
 *
 * Writes directly to DynamoDB using IAM credentials (no Cognito needed).
 * Designed for CI/CD pipelines where the runner has IAM access.
 *
 * Usage:
 *   TABLE_NAME=PoultryDevDatabaseStack-PoultryFarmTable \
 *   FARM_ID=REDACTED_FARM_ID \
 *   OWNER_ID=REDACTED_OWNER_ID \
 *   AWS_REGION=eu-west-1 \
 *   npx tsx seed-data-iam.ts
 *
 * Optional: BASE_DATE (default: 2025-01-01), CLEAR_FIRST=true to wipe existing data
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand, DeleteCommand, BatchWriteCommand } from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'crypto';

const TABLE_NAME = process.env.TABLE_NAME || 'PoultryDevDatabaseStack-PoultryFarmTable';
const FARM_ID = process.env.FARM_ID || 'REDACTED_FARM_ID';
const OWNER_ID = process.env.OWNER_ID || 'REDACTED_OWNER_ID';
const BASE_DATE = process.env.BASE_DATE || '2025-01-01';
const CLEAR_FIRST = process.env.CLEAR_FIRST === 'true';
const REGION = process.env.AWS_REGION || 'eu-west-1';

const client = new DynamoDBClient({ region: REGION });
const db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });

// ─── Key helpers (mirror shared/db.ts) ───────────────────────────────
const farmPK = (fid: string) => `FARM#${fid}`;
const batchPK = (fid: string, bid: string) => `FARM#${fid}#BATCH#${bid}`;
const SK = {
  batch: (id: string) => `BATCH#${id}`,
  daily: (d: string) => `DAILY#${d}`,
  feed: (d: string, rid: string) => `FEED#${d}#${rid}`,
  birdSale: (d: string, rid: string) => `BIRDSALE#${d}#${rid}`,
  eggSale: (d: string, rid: string) => `EGGSALE#${d}#${rid}`,
  expense: (d: string, rid: string) => `EXPENSE#${d}#${rid}`,
  mortality: (d: string, rid: string) => `MORT#${d}#${rid}`,
  homeUse: (d: string, rid: string) => `HOMEUSE#${d}#${rid}`,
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

// ─── Clear existing batch data ───────────────────────────────────────
async function clearFarmData() {
  console.log('Clearing existing farm data...');
  // Query all items with PK starting with FARM#{farmId}
  const prefixes = [farmPK(FARM_ID)];
  
  for (const prefix of prefixes) {
    let lastKey: Record<string, unknown> | undefined;
    do {
      const res = await db.send(new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': prefix },
        ExclusiveStartKey: lastKey,
        ProjectionExpression: 'PK, SK',
      }));
      const items = (res.Items || []) as Array<{ PK: string; SK: string }>;
      
      // Delete in batches of 25
      for (let i = 0; i < items.length; i += 25) {
        const batch = items.slice(i, i + 25);
        if (batch.length === 0) continue;
        await db.send(new BatchWriteCommand({
          RequestItems: {
            [TABLE_NAME]: batch.map(item => ({
              DeleteRequest: { Key: { PK: item.PK, SK: item.SK } }
            }))
          }
        }));
      }
      
      // Also query batch-scoped items
      for (const item of items) {
        if (item.SK.startsWith('BATCH#')) {
          const batchId = item.SK.replace('BATCH#', '');
          const bpk = batchPK(FARM_ID, batchId);
          let bLastKey: Record<string, unknown> | undefined;
          do {
            const bRes = await db.send(new QueryCommand({
              TableName: TABLE_NAME,
              KeyConditionExpression: 'PK = :pk',
              ExpressionAttributeValues: { ':pk': bpk },
              ExclusiveStartKey: bLastKey,
              ProjectionExpression: 'PK, SK',
            }));
            const bItems = (bRes.Items || []) as Array<{ PK: string; SK: string }>;
            for (let j = 0; j < bItems.length; j += 25) {
              const bBatch = bItems.slice(j, j + 25);
              if (bBatch.length === 0) continue;
              await db.send(new BatchWriteCommand({
                RequestItems: {
                  [TABLE_NAME]: bBatch.map(bi => ({
                    DeleteRequest: { Key: { PK: bi.PK, SK: bi.SK } }
                  }))
                }
              }));
            }
            bLastKey = bRes.LastEvaluatedKey as Record<string, unknown> | undefined;
          } while (bLastKey);
        }
      }
      lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (lastKey);
  }
  
  // Re-create the farm META record
  await put({
    PK: farmPK(FARM_ID),
    SK: 'META',
    farmId: FARM_ID,
    name: 'Nyere',
    location: 'Mutare, Zimbabwe',
    contact: '+000000000000',
    ownerId: OWNER_ID,
    createdAt: new Date().toISOString(),
  });
  
  // Re-create the owner user profile
  await put({
    PK: farmPK(FARM_ID),
    SK: `USER#${OWNER_ID}`,
    GSI1PK: `USER#${OWNER_ID}`,
    GSI1SK: farmPK(FARM_ID),
    userId: OWNER_ID,
    email: '12063392+tino1b2be@users.noreply.github.com',
    farmId: FARM_ID,
    role: 'owner',
    joinDate: new Date().toISOString().slice(0, 10),
    createdBy: OWNER_ID,
  });
  
  console.log('✓ Farm data cleared and base records recreated');
}

// ─── Batch creation ──────────────────────────────────────────────────
async function createBatch(p: {
  flockType: 'broiler' | 'layer'; birdsStocked: number; startDate: string;
  initialInvestment: number; chickCost: number; name?: string;
}): Promise<string> {
  const batchId = randomUUID();
  const now = new Date().toISOString();
  const pluralType = p.flockType === 'broiler' ? 'Broilers' : 'Layers';
  const batchName = p.name || `${pluralType}-${p.startDate}-A`;

  await put({
    PK: farmPK(FARM_ID), SK: SK.batch(batchId),
    batchId, farmId: FARM_ID, name: batchName,
    flockType: p.flockType, birdsStocked: p.birdsStocked,
    startDate: p.startDate, status: 'active',
    initialInvestment: p.initialInvestment, chickCost: p.chickCost,
    targetMarketWeight: p.flockType === 'broiler' ? 2.0 : 0,
    createdBy: OWNER_ID, createdAt: now, updatedAt: now,
  });
  console.log(`  ✓ Batch: ${batchName} (${batchId.slice(0, 8)})`);
  return batchId;
}

// ─── Daily entries ───────────────────────────────────────────────────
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

async function seedDailyEntries(batchId: string, p: {
  flockType: 'broiler' | 'layer'; birdsStocked: number; startDate: string;
  durationDays: number; mortalityPct: number;
}) {
  const totalDeaths = Math.round(p.birdsStocked * p.mortalityPct / 100);
  const mort = distributeMortality(totalDeaths, p.durationDays);
  let alive = p.birdsStocked;
  const pk = batchPK(FARM_ID, batchId);
  const layStart = p.flockType === 'layer' ? 90 : Infinity;

  for (let d = 0; d < p.durationDays; d++) {
    const date = addDays(p.startDate, d);
    alive -= mort[d];
    if (alive < 0) alive = 0;

    let feedKg: number, waterL: number;
    let eggsCollected: number | undefined;

    if (p.flockType === 'broiler') {
      const base = d < 14 ? 5 : d < 35 ? 8 : 12;
      feedKg = vary(base * (alive / p.birdsStocked), 12);
      waterL = vary(feedKg * 2, 10);
    } else {
      feedKg = vary(alive * 0.11, 8);
      waterL = vary(feedKg * 2, 10);
      if (d >= layStart && alive > 0) eggsCollected = Math.round(vary(alive * 0.9, 5));
    }

    const birdAge = d;
    await put({
      PK: pk, SK: SK.daily(date),
      batchId, farmId: FARM_ID, date, birdAge,
      feedKg: round2(feedKg), waterL: round2(waterL),
      mortalityCount: mort[d], eggsCollected: eggsCollected ?? null,
      notes: null, createdBy: OWNER_ID, updatedAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `DAILY#${date}`,
    });
  }
  console.log(`    ✓ ${p.durationDays} daily entries`);
}

// ─── Feed purchases ──────────────────────────────────────────────────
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

async function seedLayerFeed(batchId: string, startDate: string, durationDays: number) {
  const pk = batchPK(FARM_ID, batchId);
  const months = Math.ceil(durationDays / 30);
  let count = 0;
  for (let m = 0; m < months; m++) {
    for (let i = 0; i < 10; i++) {
      const dayOff = m * 30 + i * 3;
      if (dayOff >= durationDays) break;
      const date = addDays(startDate, dayOff);
      const rid = randomUUID();
      await put({
        PK: pk, SK: SK.feed(date, rid),
        batchId, farmId: FARM_ID, date, feedType: 'layer_mash',
        quantityKg: 50, unitPrice: 0.56, totalCost: 28,
        supplier: 'Local Feed Mill', notes: null,
        createdBy: OWNER_ID, createdAt: new Date().toISOString(),
        GSI2PK: farmPK(FARM_ID), GSI2SK: `FEED#${date}`,
      });
      count++;
    }
  }
  console.log(`    ✓ ${count} feed purchases`);
}

// ─── Bird sales ──────────────────────────────────────────────────────
async function seedBirdSales(batchId: string, startDate: string, birdsStocked: number, mortPct: number, homeUseBirds: number) {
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

// ─── Egg sales ───────────────────────────────────────────────────────
async function seedEggSales(batchId: string, startDate: string, durationDays: number, birdsStocked: number) {
  const pk = batchPK(FARM_ID, batchId);
  let count = 0;
  for (let d = 90; d < durationDays; d += 7) {
    const eggs = Math.round(vary(birdsStocked * 0.9 * 7, 8));
    const crates = round2(eggs / 30);
    if (crates <= 0) continue;
    const date = addDays(startDate, d);
    const rid = randomUUID();
    await put({
      PK: pk, SK: SK.eggSale(date, rid),
      batchId, farmId: FARM_ID, date,
      buyerName: pick(['Egg Trader', 'Market Vendor', 'Restaurant Supply']),
      cratesSold: crates, pricePerCrate: 3.0, totalRevenue: round2(crates * 3),
      paymentMethod: pick(['cash', 'mobile_money']), notes: null,
      createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `EGGSALE#${date}`,
    });
    count++;
  }
  console.log(`    ✓ ${count} egg sales`);
}

// ─── Expenses ────────────────────────────────────────────────────────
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

async function seedLayerExpenses(batchId: string, startDate: string, durationDays: number) {
  const pk = batchPK(FARM_ID, batchId);
  const months = Math.ceil(durationDays / 30);
  let count = 0;
  for (let m = 0; m < months; m++) {
    const d1 = addDays(startDate, m * 30 + 15);
    await put({ PK: pk, SK: SK.expense(d1, randomUUID()), batchId, farmId: FARM_ID, date: d1, category: 'medication', amount: 15, description: 'Monthly medication', notes: null, createdBy: OWNER_ID, createdAt: new Date().toISOString(), GSI2PK: farmPK(FARM_ID), GSI2SK: `EXPENSE#${d1}` });
    const d2 = addDays(startDate, m * 30 + 5);
    await put({ PK: pk, SK: SK.expense(d2, randomUUID()), batchId, farmId: FARM_ID, date: d2, category: 'equipment', amount: 10, description: 'Bedding', notes: null, createdBy: OWNER_ID, createdAt: new Date().toISOString(), GSI2PK: farmPK(FARM_ID), GSI2SK: `EXPENSE#${d2}` });
    count += 2;
  }
  console.log(`    ✓ ${count} expenses`);
}

// ─── Home use ────────────────────────────────────────────────────────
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

async function seedLayerHomeUse(batchId: string, startDate: string, durationDays: number) {
  const pk = batchPK(FARM_ID, batchId);
  let count = 0;
  for (let d = 105; d < durationDays; d += 30) {
    const date = addDays(startDate, d);
    await put({
      PK: pk, SK: SK.homeUse(date, randomUUID()),
      batchId, farmId: FARM_ID, date, type: 'eggs', quantity: 2,
      reason: 'family_meal', estimatedPrice: 3.0, marketValue: 6.0,
      notes: null, createdBy: OWNER_ID, createdAt: new Date().toISOString(),
      GSI2PK: farmPK(FARM_ID), GSI2SK: `HOMEUSE#${date}`,
    });
    count++;
  }
  console.log(`    ✓ ${count} home use entries`);
}

// ─── Mortality details ───────────────────────────────────────────────
async function seedMortality(batchId: string, startDate: string, durationDays: number, totalDeaths: number) {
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

// ─── Orchestrators ───────────────────────────────────────────────────
async function seedBroiler(startDate: string, birds: number, mortPct: number, homeUse: number, suffix?: string) {
  const batchId = await createBatch({
    flockType: 'broiler', birdsStocked: birds, startDate,
    initialInvestment: 50, chickCost: round2(birds * 1.20),
    name: suffix ? `Broilers-${startDate}-${suffix}` : undefined,
  });
  await seedDailyEntries(batchId, { flockType: 'broiler', birdsStocked: birds, startDate, durationDays: 56, mortalityPct: mortPct });
  await seedBroilerFeed(batchId, startDate);
  await seedBirdSales(batchId, startDate, birds, mortPct, homeUse);
  await seedBroilerExpenses(batchId, startDate);
  await seedBroilerHomeUse(batchId, startDate, homeUse);
  await seedMortality(batchId, startDate, 56, Math.round(birds * mortPct / 100));
}

async function seedLayer(startDate: string, birds: number, mortPct: number, durationDays: number, suffix?: string) {
  const batchId = await createBatch({
    flockType: 'layer', birdsStocked: birds, startDate,
    initialInvestment: 100, chickCost: round2(birds * 2.50),
    name: suffix ? `Layers-${startDate}-${suffix}` : undefined,
  });
  await seedDailyEntries(batchId, { flockType: 'layer', birdsStocked: birds, startDate, durationDays, mortalityPct: mortPct });
  await seedLayerFeed(batchId, startDate, durationDays);
  await seedEggSales(batchId, startDate, durationDays, birds);
  await seedLayerExpenses(batchId, startDate, durationDays);
  await seedLayerHomeUse(batchId, startDate, durationDays);
  await seedMortality(batchId, startDate, durationDays, Math.round(birds * mortPct / 100));
}

// ─── Main ────────────────────────────────────────────────────────────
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

  // Phase 3: Add Layers (Months 6-9)
  console.log('\n═══ PHASE 3: Layers + Broilers ═══');
  for (let i = 0; i < 4; i++) {
    await seedBroiler(addMonths(BASE_DATE, 5 + i), 100, 5, 1, 'A');
  }
  await seedLayer(addMonths(BASE_DATE, 5), 150, 3, 210, 'A');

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
  await seedLayer(addMonths(BASE_DATE, 12), 200, 3, 365, 'A');

  console.log('\n🎉 Seed complete!');
}

main().catch(e => { console.error('❌ Failed:', e); process.exit(1); });
