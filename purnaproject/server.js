const express = require('express');
const path = require('path');
const cors = require('cors');
const app = express();
const PORT = process.env.PORT || 8000;

// ─── CORS: Render.com dahil her origin'den erişim izni ───────────────────────
app.use(cors({
  origin: true, // Render'da kendi domain'ini otomatik olarak izin verir
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type']
}));

// JSON body parser
app.use(express.json());

// ─── Statik Dosyalar (SPA destekli) ─────────────────────────────────────────
// Cache tamamen kapalı: her deploy sonrası TÜM oyuncuların (host dahil) tarayıcısı
// her seferinde güncel index.html/app.js/style.css/content.js çeksin. Aksi halde
// koddan katılan oyuncular önceki ziyaretlerinden kalan eski dosyaları cache'den
// görüp host'tan farklı/eski bir arayüzle karşılaşabiliyordu.
app.use(express.static(path.join(__dirname), {
  // index.html'yi yalnızca kök için sun, API rotaları önce gelsin
  index: false,
  etag: false,
  lastModified: false,
  cacheControl: false,
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
}));

// ─── Lobi Listesi (In-Memory) ─────────────────────────────────────────────────
// Not: Render.com free tier'da instance restart olursa liste sıfırlanır.
// Kalıcılık için Redis gibi harici bir store entegre edilebilir.
let activeRooms = {};

// Heartbeat'i gelmeyen (25 saniyeden eski) lobileri temizle
setInterval(() => {
  const now = Date.now();
  Object.keys(activeRooms).forEach(code => {
    if (now - activeRooms[code].lastSeen > 25000) {
      console.log(`Eski lobi temizlendi: ${code}`);
      delete activeRooms[code];
    }
  });
}, 5000);

// ─── API Endpoint'leri ────────────────────────────────────────────────────────

// Health check (Render uptime monitoring için)
app.get('/health', (req, res) => {
  res.json({ status: 'ok', rooms: Object.keys(activeRooms).length, ts: new Date().toISOString() });
});

// API 1: Aktif Odaları Listele
app.get('/api/rooms', (req, res) => {
  const list = Object.values(activeRooms).map(r => ({
    code: r.code,
    hostName: r.hostName,
    lobbyName: r.lobbyName,
    playerCount: r.playerCount
  }));
  res.json(list);
});

// API 2: Lobi Yarat veya Güncelle (Heartbeat — her 8 saniyede host tarafından çağrılır)
app.post('/api/rooms', (req, res) => {
  const { code, hostName, lobbyName, playerCount } = req.body;
  if (!code || !hostName || !lobbyName) {
    return res.status(400).json({ error: 'Eksik parametreler: code, hostName, lobbyName gerekli.' });
  }
  activeRooms[code] = {
    code,
    hostName,
    lobbyName,
    playerCount: playerCount || 1,
    lastSeen: Date.now()
  };
  console.log(`Lobi güncellendi: ${code} — ${lobbyName} (${playerCount} oyuncu)`);
  res.json({ success: true });
});

// API 3: Lobi Sil (Oyun başlayınca veya host çıkınca)
app.delete('/api/rooms/:code', (req, res) => {
  const { code } = req.params;
  if (activeRooms[code]) {
    console.log(`Lobi silindi: ${code}`);
    delete activeRooms[code];
  }
  res.json({ success: true });
});

// ─── SPA Catch-All (API olmayan tüm istekler index.html döner) ───────────────
app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ─── Sunucu Başlat ────────────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 Köstebek Kim? Sunucusu port ${PORT}'de çalışıyor`);
  console.log(`🌐 Render deploy edildiğinde ortam: ${process.env.RENDER ? 'Render.com' : 'Yerel'}`);
});
