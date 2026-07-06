import pg from 'pg';
const { Pool } = pg;

const pool = new Pool({
  connectionString: 'postgresql://postgres:MCVSjiUuURyMrlUAbVFFwkLRQOwvJquq@reseau.proxy.rlwy.net:18052/railway',
  ssl: { rejectUnauthorized: false },
});

async function main() {
  const tables = await pool.query(`
    SELECT table_schema, table_name, table_type
    FROM information_schema.tables
    WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
    ORDER BY table_schema, table_name
  `);
  console.log('Tables:', JSON.stringify(tables.rows, null, 2));
  
  for (const r of tables.rows) {
    const cols = await pool.query(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = $2
      ORDER BY ordinal_position
    `, [r.table_schema, r.table_name]);
    console.log(`\n${r.table_schema}.${r.table_name}:`);
    cols.rows.forEach(c => console.log(`  ${c.column_name}: ${c.data_type}${c.is_nullable === 'NO' ? ' NOT NULL' : ''} default=${c.column_default || 'null'}`));
  }
  
  await pool.end();
}
main().catch(e => { console.error(e.message); process.exit(1); });
