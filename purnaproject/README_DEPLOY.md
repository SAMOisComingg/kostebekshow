# Köstebek Kim? — Sunucu Deploy Kılavuzu

## 🚀 Render.com'a Deploy Etme

### Adım 1: GitHub'a Yükle
```bash
git init
git add .
git commit -m "İlk commit"
git remote add origin https://github.com/KULLANICI_ADI/kostebek-kim.git
git push -u origin main
```

### Adım 2: Render.com'da Yeni Servis Oluştur
1. [render.com](https://render.com) adresine git
2. **New → Web Service** tıkla
3. GitHub repo'nu seç
4. Ayarlar otomatik doldurulur (render.yaml sayesinde):
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
   - **Environment:** Node

### Adım 3: Deploy Et
- "Create Web Service" butonuna bas
- Deploy tamamlanınca URL alırsın: `https://kostebek-kim.onrender.com`

---

## 🔗 Harici Render Sunucusu Kullanımı

Eğer Render'daki sunucuyu **farklı bir bilgisayar veya telefon** üzerinden (index.html direkt açarak) kullanmak istiyorsan, `index.html` içine şunu ekle:

```html
<script>
  // Render.com URL'ini buraya gir
  window.KOSTEBEK_API_BASE = 'https://kostebek-kim.onrender.com';
</script>
```

Bu satırı `app.js`'den **önce** `<head>` içine veya body sonuna ekle.

---

## 💻 Yerel Test

```bash
# Bağımlılıkları yükle
npm install

# Sunucuyu başlat
node server.js

# veya baslat.bat dosyasına çift tıkla
```

Tarayıcıda: `http://localhost:8000`

---

## 🌐 API Endpoint'leri

| Method | Endpoint         | Açıklama                         |
|--------|-----------------|----------------------------------|
| GET    | `/api/rooms`    | Tüm aktif lobileri listele       |
| POST   | `/api/rooms`    | Lobi yarat / heartbeat güncelle  |
| DELETE | `/api/rooms/:code` | Lobi sil (oyun başlayınca)   |
| GET    | `/health`       | Sunucu sağlık kontrolü           |

---

## ⚠️ Not
- Render free tier'da sunucu 15 dakika inaktif kalırsa uyur.
- İlk istek ~30 saniye sürebilir (cold start).
- Lobi listesi sunucu memory'sinde tutulur; restart sonrası sıfırlanır.
