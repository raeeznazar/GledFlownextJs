import 'dotenv/config';

import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

import { ConfigurationError } from '@/lib/config-error';

import type { Contract } from './contract.d.js';
import contractJson from './contract.json' with { type: 'json' };

export const contract = contractFromJson<Contract>(contractJson);

const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl) {
  throw new ConfigurationError('DATABASE_URL is not set');
}

export const db = postgres({
  contract,
  url: databaseUrl,
});
