import { readFileSync } from 'node:fs';
const seed = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
for (const [col, docs] of Object.entries(seed))
  for (const d of docs)
    console.log(`INSERT OR REPLACE INTO docs(collection,id,data) VALUES(${q(col)},${q(d.id)},${q(JSON.stringify(d.data))});`);
