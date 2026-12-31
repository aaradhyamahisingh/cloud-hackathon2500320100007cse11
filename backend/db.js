const { Pool } = require('pg');
const { createClient } = require('@supabase/supabase-js');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const bucket = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY).storage.from('files');
const log = (user, action, file) =>
  q('insert into activity(tenant_id,user_email,action,file_name) values($1,$2,$3,$4)', [user.tenant_id, user.email, action, file]);
module.exports = { pool, q, bucket, log };
