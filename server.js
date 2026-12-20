const express = require('express');
const path = require('node:path');
const { news, tips } = require('./data');

const app = express();
const port = process.env.PORT || 3000;

app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, file) {
    if (path.basename(file) === 'sw.js') res.set('Cache-Control', 'no-cache');
  }
}));

// Источник данных выбирает Service Worker, а не HTTP-кэш браузера.
app.get('/api/news', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ items: news, serverTime: new Date().toISOString() });
});

app.get('/api/tips', (req, res) => {
  setTimeout(() => {
    res.set('Cache-Control', 'no-store');
    res.json({ items: tips, updatedAt: new Date().toISOString() });
  }, 700);
});

if (require.main === module) {
  app.listen(port, () => console.log('DevPulse запущен на http://localhost:' + port));
}

module.exports = app;
