const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { q } = require('./db');
const SECRET = process.env.JWT_SECRET;
if (!SECRET) throw new Error('JWT_SECRET is not set');

const session = u => ({ token: jwt.sign({ id: u.id }, SECRET, { expiresIn: '8h' }) });

router.post('/signup', async (req, res) => {
  const { email, password, tenantName, inviteCode } = req.body;
  if (!email?.includes('@') || !password || password.length < 8)
    return res.status(400).json({ error: 'Enter a valid email and a password of 8+ characters' });
  const mail = email.toLowerCase().trim();
  if ((await q('select 1 from users where email=$1', [mail])).length)
    return res.status(409).json({ error: 'Email already registered' });
  let tenant;
  if (inviteCode) {
    [tenant] = await q('select id from tenants where invite_code=$1', [inviteCode.trim()]);
    if (!tenant) return res.status(404).json({ error: 'Invalid invite code' });
  } else {
    if (!tenantName?.trim()) return res.status(400).json({ error: 'Enter a club name or an invite code' });
    [tenant] = await q('insert into tenants(name,invite_code) values($1,$2) returning id',
      [tenantName.trim(), crypto.randomBytes(6).toString('hex')]);
  }
  const [user] = await q('insert into users(tenant_id,email,password_hash,role) values($1,$2,$3,$4) returning id',
    [tenant.id, mail, await bcrypt.hash(password, 10), inviteCode ? 'member' : 'owner']);
  res.status(201).json(session(user));
});

router.post('/login', async (req, res) => {
  const [u] = await q('select * from users where email=$1', [String(req.body.email).toLowerCase().trim()]);
  if (!u || !(await bcrypt.compare(String(req.body.password), u.password_hash)))
    return res.status(401).json({ error: 'Wrong email or password' });
  res.json(session(u));
});

// Every protected route gets the tenant from the database, never from the request
async function auth(req, res, next) {
  try {
    const { id } = jwt.verify((req.headers.authorization || '').slice(7), SECRET);
    [req.user] = await q('select id,email,role,tenant_id from users where id=$1', [id]);
  } catch { req.user = null; }
  if (!req.user) return res.status(401).json({ error: 'Please log in' });
  next();
}
module.exports = { router, auth };
