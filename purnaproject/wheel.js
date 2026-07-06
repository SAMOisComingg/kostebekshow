// HTML5 Canvas ve Fizik Tabanlı Çark Sistemi
class GameWheel {
  constructor(canvasId, onStopCallback) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext('2d');
    this.onStop = onStopCallback;
    this.items = [];
    
    // Dönüş fiziği değişkenleri
    this.angle = 0;
    this.angularVelocity = 0;
    this.friction = 0.985; // Yavaşlama oranı
    this.isSpinning = false;
    
    // Çark görsel detayları
    this.colors = [
      '#1a1a1a', '#000000', // Siyah / Antrasit (Normal)
      '#262626', '#111111', // Koyu Siyah (Normal)
      '#ef4444', '#dc2626', // Kırmızı (Cezalar)
      '#10b981', '#059669', // Yeşil (Ödüller)
      '#f59e0b', '#d97706'  // Altın / Turuncu (Büyük Ödül/Ceza)
    ];
    
    this.lastTickIndex = -1;
  }

  setItems(newItems) {
    this.items = newItems;
    this.draw();
  }

  draw() {
    if (!this.canvas) return;
    
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) / 2 - 15;
    
    this.ctx.clearRect(0, 0, w, h);
    
    if (this.items.length === 0) {
      // Çark boşsa varsayılan daire çiz
      this.ctx.beginPath();
      this.ctx.arc(cx, cy, r, 0, 2 * Math.PI);
      this.ctx.fillStyle = '#1e1b4b';
      this.ctx.fill();
      this.ctx.strokeStyle = '#4f46e5';
      this.ctx.lineWidth = 4;
      this.ctx.stroke();
      return;
    }
    
    const segmentAngle = (2 * Math.PI) / this.items.length;
    
    // Dilimleri çiz
    for (let i = 0; i < this.items.length; i++) {
      const startAngle = this.angle + i * segmentAngle;
      const endAngle = startAngle + segmentAngle;
      
      this.ctx.beginPath();
      this.ctx.moveTo(cx, cy);
      this.ctx.arc(cx, cy, r, startAngle, endAngle);
      this.ctx.closePath();
      
      // Dilim tipine göre renk belirleme (Ceza: Kırmızı tonlar, Ödül: Yeşil/Mavi tonlar)
      const item = this.items[i];
      let fillColor = '';
      if (item.type === 'point' && item.value < 0) {
        fillColor = this.colors[4]; // Kırmızı Ceza
      } else if (item.isPunishment) {
        fillColor = i % 2 === 0 ? '#ef4444' : '#b91c1c';
      } else if (item.isReward) {
        fillColor = i % 2 === 0 ? '#10b981' : '#047857';
      } else {
        fillColor = this.colors[i % this.colors.length];
      }
      
      this.ctx.fillStyle = fillColor;
      this.ctx.fill();
      
      // Neon Kenar Çizgisi
      this.ctx.strokeStyle = '#1e1b4b';
      this.ctx.lineWidth = 2;
      this.ctx.stroke();
      
      // Metin Ekleme
      this.ctx.save();
      this.ctx.translate(cx, cy);
      this.ctx.rotate(startAngle + segmentAngle / 2);
      
      this.ctx.textAlign = 'right';
      this.ctx.fillStyle = '#ffffff';
      this.ctx.font = 'bold 12px "Outfit", "Inter", sans-serif';
      this.ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
      this.ctx.shadowBlur = 4;
      
      // Çark metnini sığdırmak için kısaltma
      let text = item.text;
      if (text.length > 22) text = text.substring(0, 20) + '...';
      
      this.ctx.fillText(text, r - 25, 5);
      this.ctx.restore();
    }
    
    // Merkez Göbeği (Inner hub)
    this.ctx.beginPath();
    this.ctx.arc(cx, cy, 25, 0, 2 * Math.PI);
    this.ctx.fillStyle = '#000000';
    this.ctx.fill();
    this.ctx.strokeStyle = '#db2777';
    this.ctx.lineWidth = 4;
    this.ctx.stroke();
    
    // Küçük parıltı efekti
    this.ctx.beginPath();
    this.ctx.arc(cx, cy, 8, 0, 2 * Math.PI);
    this.ctx.fillStyle = '#db2777';
    this.ctx.fill();
    
    // Çark Dış Çerçevesi
    this.ctx.beginPath();
    this.ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    this.ctx.strokeStyle = '#000000';
    this.ctx.lineWidth = 6;
    this.ctx.stroke();
    
    // İşaretçi (Arrow at the right or top, let's make it top: index pointer pointing down)
    this.drawPointer(cx, cy - r - 10);
  }

  drawPointer(x, y) {
    this.ctx.save();
    this.ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    this.ctx.shadowBlur = 10;
    
    this.ctx.beginPath();
    this.ctx.moveTo(x - 15, y);
    this.ctx.lineTo(x + 15, y);
    this.ctx.lineTo(x, y + 25);
    this.ctx.closePath();
    this.ctx.fillStyle = '#ef4444'; // Bright red pointer
    this.ctx.fill();
    this.ctx.strokeStyle = '#ffffff';
    this.ctx.lineWidth = 2;
    this.ctx.stroke();
    
    this.ctx.restore();
  }

  spin() {
    if (this.isSpinning) return;
    this.isSpinning = true;
    // Başlangıç hızını yüksek tut
    this.angularVelocity = Math.random() * 0.35 + 0.35; // 0.35 to 0.70 rad/frame
    this.animate();
  }

  animate() {
    if (this.angularVelocity > 0.002) {
      this.angle += this.angularVelocity;
      this.angularVelocity *= this.friction; // Yavaşlama
      
      // Çark tıkırtısı (Tick sound when segment boundary passes indicator)
      // Indicator is at top (-PI/2 or 3*PI/2)
      // We calculate current segment at the top pointer (angle = 3/2 * PI)
      const segmentAngle = (2 * Math.PI) / this.items.length;
      // Indicator position is pointing straight down at x=cx, y=cy-r (which is 3/2 * PI relative to standard angles)
      // Calculate active index under pointer
      const normalizedAngle = (3 * Math.PI / 2 - this.angle) % (2 * Math.PI);
      const positiveAngle = normalizedAngle < 0 ? normalizedAngle + 2 * Math.PI : normalizedAngle;
      const currentTickIndex = Math.floor(positiveAngle / segmentAngle) % this.items.length;
      
      if (currentTickIndex !== this.lastTickIndex) {
        if (window.gameAudio) window.gameAudio.playTick();
        this.lastTickIndex = currentTickIndex;
      }
      
      this.draw();
      requestAnimationFrame(() => this.animate());
    } else {
      this.isSpinning = false;
      this.angularVelocity = 0;
      
      // Çarkın hangi elemanı seçtiğini tam hesapla
      const segmentAngle = (2 * Math.PI) / this.items.length;
      const normalizedAngle = (3 * Math.PI / 2 - this.angle) % (2 * Math.PI);
      const positiveAngle = normalizedAngle < 0 ? normalizedAngle + 2 * Math.PI : normalizedAngle;
      const stopIndex = Math.floor(positiveAngle / segmentAngle) % this.items.length;
      
      const selectedItem = this.items[stopIndex];
      
      if (window.gameAudio) {
        if (selectedItem.isReward) {
          window.gameAudio.playReward();
        } else {
          window.gameAudio.playPunishment();
        }
      }
      
      if (this.onStop) {
        this.onStop(selectedItem);
      }
    }
  }
}

window.GameWheel = GameWheel;
