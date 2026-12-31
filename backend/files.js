const router = require('express').Router();
const multer = require('multer');
const crypto = require('crypto');
const cfg = require('./config');
const { pool, q, bucket, log } = require('./db');
const { auth } = require('./auth');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: cfg.QUOTA_BYTES + 5 * 1024 * 1024 } });
const fail = (status, message) => Object.assign(new Error(message), { status });
const must = ({ data, error }) => { if (error) throw error; return data; };

const usage = async (tenant, db = pool) => Number((await db.query(
  'select coalesce(sum(v.size),0) used from versions v join files f on f.id=v.file_id where f.tenant_id=$1', [tenant])).rows[0].used);

// A file is visible only if it belongs to the caller's tenant
async function ownFile(req) {
  const [f] = await q('select * from files where id::text=$1 and tenant_id=$2', [req.params.id, req.user.tenant_id]);
  if (!f) throw fail(404, 'File not found');
  return f;
}
async function getVersion(fileId, no) {
  const [v] = await q(`select * from versions where file_id=$1 and ($2::int is null or version_no=$2)
    order by version_no desc limit 1`, [fileId, no || null]);
  if (!v) throw fail(404, 'Version not found');
  return v;
}

// Shared by upload and restore. put(key) writes the object to cloud storage.
async function addVersion(user, name, size, mime, put) {
  const db = await pool.connect();
  const key = `${user.tenant_id}/${crypto.randomUUID()}`;
  let stored = false;
  try {
    await db.query('begin');
    // lock the tenant so two uploads at once cannot both pass the quota check
    await db.query('select 1 from tenants where id=$1 for update', [user.tenant_id]);
    const file = (await db.query(`insert into files(tenant_id,name) values($1,$2)
      on conflict(tenant_id,name) do update set name=excluded.name returning id`, [user.tenant_id, name])).rows[0];
    const old = (await db.query('select * from versions where file_id=$1 order by version_no desc', [file.id])).rows;
    const drop = old.slice(cfg.VERSIONS_KEPT - 1);
    const used = await usage(user.tenant_id, db);
    const after = used - drop.reduce((s, v) => s + v.size, 0) + size;
    if (after > cfg.QUOTA_BYTES)
      throw fail(413, `Quota exceeded: used ${used} bytes, this file is ${size} bytes, limit ${cfg.QUOTA_BYTES} bytes, only ${cfg.QUOTA_BYTES - used} bytes free`);
    await put(key);
    stored = true;
    const version = (old[0]?.version_no || 0) + 1;
    await db.query('insert into versions(file_id,version_no,size,mime,storage_key,uploaded_by) values($1,$2,$3,$4,$5,$6)',
      [file.id, version, size, mime, key, user.email]);
    for (const v of drop)
      await db.query('delete from versions where file_id=$1 and version_no=$2', [file.id, v.version_no]);
    await db.query('commit');
    if (drop.length) await bucket.remove(drop.map(v => v.storage_key));
    return { id: file.id, name, version };
  } catch (e) {
    await db.query('rollback');
    if (stored) await bucket.remove([key]);
    throw e;
  } finally { db.release(); }
}

router.post('/files', auth, upload.single('file'), async (req, res) => {
  if (!req.file) throw fail(400, 'Choose a file');
  const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  const type = cfg.ALLOWED[name.split('.').pop().toLowerCase()];
  if (!type || !req.file.buffer.toString('hex', 0, 4).startsWith(type[1]))
    throw fail(415, 'Only real PDF, PNG, JPG and DOCX files are allowed');
  const out = await addVersion(req.user, name, req.file.size, type[0],
    async key => must(await bucket.upload(key, req.file.buffer, { contentType: type[0] })));
  await log(req.user, 'upload', name);
  res.status(201).json(out);
});

router.get('/files', auth, async (req, res) => res.json(await q(
  `select f.id, f.name, json_agg(json_build_object('version',v.version_no,'size',v.size,'by',v.uploaded_by,'at',v.created_at)
     order by v.version_no desc) versions
   from files f join versions v on v.file_id=f.id where f.tenant_id=$1 group by f.id order by f.name`, [req.user.tenant_id])));

async function send(res, file, v) {
  const blob = must(await bucket.download(v.storage_key));
  res.attachment(file.name).type(v.mime).send(Buffer.from(await blob.arrayBuffer()));
}
router.get('/files/:id/download', auth, async (req, res) => {
  const f = await ownFile(req);
  const v = await getVersion(f.id, Number(req.query.version));
  await log(req.user, 'download', f.name);
  await send(res, f, v);
});
router.post('/files/:id/restore', auth, async (req, res) => {
  const f = await ownFile(req);
  const v = await getVersion(f.id, Number(req.body.version));
  const out = await addVersion(req.user, f.name, v.size, v.mime,
    async key => must(await bucket.copy(v.storage_key, key)));
  await log(req.user, 'restore', f.name);
  res.json(out);
});
router.delete('/files/:id', auth, async (req, res) => {
  if (req.user.role !== 'owner') throw fail(403, 'Only the owner can delete files');
  const f = await ownFile(req);
  const keys = (await q('select storage_key from versions where file_id=$1', [f.id])).map(v => v.storage_key);
  must(await bucket.remove(keys));
  await q('delete from files where id=$1', [f.id]);
  await log(req.user, 'delete', f.name);
  res.json({ deleted: true });
});
router.post('/files/:id/share', auth, async (req, res) => {
  const f = await ownFile(req);
  const token = crypto.randomBytes(24).toString('base64url');
  const [s] = await q(`insert into shares values($1,$2,now()+make_interval(mins=>$3)) returning expires_at`,
    [token, f.id, cfg.SHARE_MINUTES]);
  await log(req.user, 'share', f.name);
  res.status(201).json({ path: `/s/${token}`, expiresAt: s.expires_at });
});
router.get('/tenants/:id/usage', auth, async (req, res) => {
  if (req.params.id !== req.user.tenant_id) throw fail(403, 'Not your tenant');
  const used = await usage(req.user.tenant_id);
  res.json({ used, remaining: cfg.QUOTA_BYTES - used, quota: cfg.QUOTA_BYTES });
});
router.get('/me', auth, async (req, res) => {
  const [t] = await q('select name,invite_code from tenants where id=$1', [req.user.tenant_id]);
  res.json({ email: req.user.email, role: req.user.role, tenantId: req.user.tenant_id, tenant: t.name,
    inviteCode: req.user.role === 'owner' ? t.invite_code : null });
});
router.get('/activity', auth, async (req, res) => res.json(await q(
  'select user_email,action,file_name,at from activity where tenant_id=$1 order by id desc limit 100', [req.user.tenant_id])));

// Public share link, streamed through the server so expiry is always enforced
async function shared(req, res) {
  const [s] = await q(`select s.expires_at < now() expired, f.* from shares s join files f on f.id=s.file_id where token=$1`, [req.params.token]);
  if (!s) throw fail(404, 'This link does not exist or the file was deleted');
  if (s.expired) throw fail(410, 'This share link has expired. Ask for a new one.');
  const v = await getVersion(s.id);
  await log({ tenant_id: s.tenant_id, email: 'share link visitor' }, 'download', s.name);
  await send(res, s, v);
}
module.exports = { router, shared };
