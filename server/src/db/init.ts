/** `npm run db:init` — creates the SQLite file and applies the schema. */
import { loadConfig } from '../config/env.js';
import { openDatabase } from './database.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const tables = db
  .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
  .all() as { name: string }[];
console.log(`Database ready at ${config.databasePath}. Tables: ${tables.map((t) => t.name).join(', ')}`);
db.close();
