# Poultry Farm Tracker

A mobile-first, serverless web application for small-to-medium poultry farmers to track daily operations, finances, and performance across broiler and layer flocks.

## Overview

Built for a family poultry operation in Zimbabwe — parents enter daily records on their phones, while the remote owner monitors dashboards and reports from anywhere.

## Tech Stack

- **Frontend**: React SPA → S3 + CloudFront
- **Auth**: AWS Cognito
- **API**: API Gateway + Lambda (TypeScript)
- **Database**: DynamoDB (single-table design)
- **Infrastructure**: AWS CDK

## Features

- Daily record entry (feed, water, mortality, eggs)
- Feed purchases, bird/egg sales, expenses tracking
- Home use tracking (personal consumption valued at market price)
- Vaccination and mortality detail logging
- Inventory with running balances
- Dashboard with KPIs, charts, and alerts
- Monthly and batch reports
- Multi-batch support (overlapping broilers + layers)
- Team management with invite codes
- Role-based access (Owner, Operator, Viewer)

## Project Structure

```
poultry-farm-tracker/
├── infra/          # AWS CDK stacks
├── lambda/         # Lambda function handlers
├── frontend/       # React SPA
└── tests/          # Unit, property, and E2E tests
```

## Getting Started

_Coming soon — implementation in progress._
