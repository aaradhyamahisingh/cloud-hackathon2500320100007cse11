require('dotenv').config();
const express = require('express');
const cors = require('cors');
const auth = require('./auth');
const files = require('./files');
const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL }), express.json());
app.get('/health', (req, res) => res.json({
  roll_no: process.env.ROLL_NO, problem: 3, commit: (process.env.RENDER_GIT_COMMIT || 'local').slice(0, 7),
}));
app.use('/api', auth.router, files.router);
app.get('/s/:token', files.shared);
app.use((err, req, res, next) => {
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than the 15 MB quota'
    : status === 500 ? 'Server error, try again' : err.message });
});
app.listen(process.env.PORT || 3000);
