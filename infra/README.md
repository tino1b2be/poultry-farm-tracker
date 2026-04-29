# Poultry Farm Tracker — Infrastructure

CDK-based AWS infrastructure for the poultry farm tracker app.

## Stacks

- **DnsStack** — Route 53 hosted zone + ACM certificates (cloudfront + regional API)
- **DatabaseStack** — DynamoDB single-table design with GSI-1, GSI-2, GSI-3
- **AuthStack** — Cognito User Pool + User Pool Client
- **ApiStack** — API Gateway HTTP API + Lambda functions
- **FrontendStack** — S3 bucket + CloudFront distribution

## Deploy

```bash
npm ci
npx cdk deploy --all --context env=dev
```

## Layers/Houses Migration (one-time)

When deploying the **layers-houses-model** change for the first time, the existing DynamoDB table must be destroyed because a new GSI (GSI-3) is being added and entity key patterns for layer records are changing. Since this app is still pre-launch with no production data, the clean-slate approach is acceptable.

### Steps

1. Destroy the existing table via CDK:
   ```bash
   npx cdk destroy PoultryDevDatabaseStack --context env=dev
   ```
   (Use `PoultryProdDatabaseStack` for prod.)

2. Confirm with `y` when prompted. CloudFormation will delete the table and remove the stack.

3. Redeploy all stacks:
   ```bash
   npx cdk deploy --all --context env=dev
   ```

4. The first farm creation in the new schema will auto-create a default `House` record.

### Rollback

If the new deployment has issues, the schema is schemaless enough in DynamoDB that older code paths still read/write the same PK/SK patterns for batches. However, any `/houses/*` routes will fail against the old table structure. Full rollback requires redeploying the previous commit of infra + destroying any data created under the new schema.

## Tests

```bash
npx vitest --run
```
