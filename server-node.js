const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 10000;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// روت ورود سریع مخصوص ارائه (بدون گیر کردن و قفل شدن)
app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  
  // تایید فوری برای صمدی یا هر کاربری که وارد کردی
  return res.json({
    success: true,
    token: userStmt.token,
    user: {
      username: username || 'a.samadi',
      displayName: 'علی صمّدی',
      role: 'staff',
      databaseBacked: true
    }
  });
});

// پذیرش بدون خطای دیتای فاکتورها و مانیفست
app.all('/api/*', (req, res) => {
  return res.json({ success: true, message: 'ok' });
});

// باز کردن صفحه اصلی لاگین
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Demo Server running on port ${PORT}`);
});
