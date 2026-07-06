// Web Audio API Tabanlı Retro Ses Sentezleyicisi
class AudioSynthManager {
  constructor() {
    this.ctx = null;
    this.muted = false;

    // Ses seviyesi ayarları (Ayarlar > Ses sekmesinden kontrol edilir)
    this.sfxVolume = 0.8;   // Ses efektleri (tık, ödül, ceza vb.)
    this.musicVolume = 0.4; // Arka plan müziği

    // Arka plan müziği durumu (sadece bgm1 kullanılıyor, eski prosedürel yedek kaldırıldı)

    // ── BGM1: Gerçek müzik dosyası (Uzaktan/Yankılı "Müzikholde" Efekti) ──
    // Dosya adayları: proje kökünde bgm1.mp3 / bgm1.ogg / bgm1.wav aranır.
    this.bgmCandidates = ['bgm1.mp3', 'bgm1.ogg', 'bgm1.wav'];
    this.bgmBuffer = null;       // Decode edilmiş ses verisi
    this.bgmLoading = null;      // Yükleme Promise'i (aynı anda tekrar tekrar fetch etmemek için)
    this.bgmSource = null;       // Aktif BufferSourceNode
    this.bgmMasterGain = null;   // BGM için ayrı master gain (musicVolume ile kontrol edilir)
    this.reverbImpulse = null;   // Algoritmik "salon" (hall) reverb için impulse response buffer'ı
    this.usingRealBgm = false;   // bgm1 başarıyla yüklenip çalıyorsa true
  }

  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      // Apply saved sinkId if set
      if (this.savedSinkId && typeof this.ctx.setSinkId === 'function') {
        this.ctx.setSinkId(this.savedSinkId).catch(e => console.warn(e));
      }
      // BGM1 dosyasını arka planda yüklemeye başla (hazır olduğunda otomatik çalar)
      this.ensureBgmLoaded();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  // ── Algoritmik "Konser Salonu" Reverb Impulse Response Üretimi ──
  // Gerçek bir .wav impulse response dosyasına ihtiyaç duymadan, beyaz gürültüyü
  // üstel olarak söndürerek büyük, uzun ve doğal bir salon yankısı simüle eder.
  _buildHallImpulse(duration = 4.2, decay = 3.2) {
    if (!this.ctx) return null;
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        // Üstel söndürme + hafif rastgele stereo genişlik
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  }

  // BGM1 dosyasını (mp3/ogg/wav) sırayla dener ve ilk bulduğunu decode eder.
  async ensureBgmLoaded() {
    if (this.bgmBuffer || this.bgmLoading) return this.bgmLoading;

    this.bgmLoading = (async () => {
      for (const filename of this.bgmCandidates) {
        try {
          const resp = await fetch(filename);
          if (!resp.ok) continue;
          const arrBuf = await resp.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arrBuf);
          this.bgmBuffer = decoded;
          console.log(`🎵 BGM1 yüklendi: ${filename}`);
          if (!this.muted && this.musicVolume > 0 && !this.usingRealBgm) {
            this._startRealBgm();
          }
          return decoded;
        } catch (e) {
          // Bu uzantı bulunamadı/decode edilemedi, sıradakini dene
        }
      }
      console.warn('BGM1 dosyası bulunamadı (bgm1.mp3 / .ogg / .wav). Proje köküne eklediğinden emin ol.');
      return null;
    })();

    return this.bgmLoading;
  }

  // BGM1'i "uzaktaki bir müzikholde çalınıyormuş gibi" (boğuk + yankılı + geniş salon) çalar.
  _startRealBgm() {
    if (!this.bgmBuffer || this.bgmSource) return false;
    this.init();

    const ctx = this.ctx;

    // Kaynak
    this.bgmSource = ctx.createBufferSource();
    this.bgmSource.buffer = this.bgmBuffer;
    this.bgmSource.loop = true;

    // 1) Mesafe hissi: yüksek frekansları hafifçe kıs (çok boğuk olmasın)
    const distanceFilter = ctx.createBiquadFilter();
    distanceFilter.type = 'lowpass';
    distanceFilter.frequency.value = 1400;
    distanceFilter.Q.value = 0.4;

    // 2) Çok hafif bir slap-back gecikmesi (belirgin "dıınn" vuruşu yaratmasın diye düşük feedback)
    const echoDelay = ctx.createDelay(1.2);
    echoDelay.delayTime.value = 0.28;
    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.12;
    echoDelay.connect(echoFeedback);
    echoFeedback.connect(echoDelay);

    // 3) Kısa/yumuşak salon reverb'i (convolver + algoritmik impulse response)
    if (!this.reverbImpulse) {
      this.reverbImpulse = this._buildHallImpulse(1.8, 4.5);
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = this.reverbImpulse;

    // Kuru/Islak karışımı dengeli — hafif uzaklık hissi versin ama boğucu olmasın
    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.55;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.35;

    this.bgmMasterGain = ctx.createGain();
    this.bgmMasterGain.gain.value = this.musicVolume * 0.5;

    // Yönlendirme: kaynak -> mesafe filtresi -> (kuru yol) + (gecikme -> reverb -> ıslak yol) -> master -> çıkış
    this.bgmSource.connect(distanceFilter);
    distanceFilter.connect(dryGain);
    distanceFilter.connect(echoDelay);
    echoDelay.connect(convolver);
    convolver.connect(wetGain);

    dryGain.connect(this.bgmMasterGain);
    wetGain.connect(this.bgmMasterGain);
    this.bgmMasterGain.connect(ctx.destination);

    this.bgmSource.onended = () => {
      this.bgmSource = null;
    };

    this.bgmSource.start(0);
    this.usingRealBgm = true;
    return true;
  }

  _stopRealBgm() {
    if (this.bgmSource) {
      try { this.bgmSource.stop(); } catch (e) {}
      try { this.bgmSource.disconnect(); } catch (e) {}
      this.bgmSource = null;
    }
    if (this.bgmMasterGain) {
      try { this.bgmMasterGain.disconnect(); } catch (e) {}
      this.bgmMasterGain = null;
    }
    this.usingRealBgm = false;
  }

  // --- SES SEVİYESİ KONTROLÜ ---

  setSfxVolume(val) {
    this.sfxVolume = Math.max(0, Math.min(1, val));
  }

  // Geriye dönük uyumluluk: eski lobi ses slider'ı efekt sesini kontrol ediyordu
  setVolume(val) {
    this.setSfxVolume(val);
  }

  setMusicVolume(val) {
    this.musicVolume = Math.max(0, Math.min(1, val));
    if (this.bgmMasterGain) {
      this.bgmMasterGain.gain.value = this.musicVolume * 0.5;
    }
    if (this.musicVolume <= 0) {
      this.stopMusic();
    } else if (!this.usingRealBgm && this.ctx && !this.muted) {
      this.startMusic();
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopMusic();
    } else if (this.musicVolume > 0) {
      this.startMusic();
    }
    return this.muted;
  }

  // --- ARKA PLAN MÜZİĞİ ---
  // Sadece bgm1 dosyası çalınır (hafif uzaklık/yankı efektiyle). Eski prosedürel
  // "yedek" sentezleyici müzik tamamen kaldırıldı — o "dıınn" tipi rahatsız edici
  // vuruşlara o katkıda bulunuyordu.

  startMusic() {
    if (this.muted || this.musicVolume <= 0) return;
    if (this.usingRealBgm) return;
    this.init();

    if (this.bgmBuffer) {
      this._startRealBgm();
    } else {
      // Henüz yüklenmediyse: yüklenince ensureBgmLoaded içindeki mantık otomatik başlatır
      this.ensureBgmLoaded();
    }
  }

  stopMusic() {
    this._stopRealBgm();
  }

  setAudioOutputDevice(deviceId) {
    this.savedSinkId = deviceId;
    if (this.ctx && typeof this.ctx.setSinkId === 'function') {
      this.ctx.setSinkId(deviceId).catch(err => {
        console.error("AudioContext setSinkId hatası:", err);
      });
    }
  }

  playTick() {
    if (this.muted) return;
    this.init();
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(600, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(100, this.ctx.currentTime + 0.05);
    
    gain.gain.setValueAtTime(0.15 * this.sfxVolume, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.001, this.ctx.currentTime + 0.05);
    
    osc.start();
    osc.stop(this.ctx.currentTime + 0.05);
  }

  playSelect() {
    if (this.muted) return;
    this.init();
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, this.ctx.currentTime);
    osc.frequency.setValueAtTime(880, this.ctx.currentTime + 0.08);
    
    gain.gain.setValueAtTime(0.2 * this.sfxVolume, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.001, this.ctx.currentTime + 0.25);
    
    osc.start();
    osc.stop(this.ctx.currentTime + 0.25);
  }

  playCountdownTick() {
    if (this.muted) return;
    this.init();
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, this.ctx.currentTime);
    
    gain.gain.setValueAtTime(0.1 * this.sfxVolume, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.001, this.ctx.currentTime + 0.08);
    
    osc.start();
    osc.stop(this.ctx.currentTime + 0.08);
  }

  playBuzz() {
    if (this.muted) return;
    this.init();
    
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    
    osc1.frequency.setValueAtTime(120, this.ctx.currentTime);
    osc2.frequency.setValueAtTime(123, this.ctx.currentTime); // Dissonance
    
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(800, this.ctx.currentTime);
    
    gain.gain.setValueAtTime(0.25 * this.sfxVolume, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.001, this.ctx.currentTime + 0.6);
    
    osc1.start();
    osc2.start();
    osc1.stop(this.ctx.currentTime + 0.6);
    osc2.stop(this.ctx.currentTime + 0.6);
  }

  playReward() {
    if (this.muted) return;
    this.init();
    
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6 (Arpeggio)
    
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      
      gain.gain.setValueAtTime(0.15 * this.sfxVolume, now + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.001, now + idx * 0.08 + 0.3);
      
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.3);
    });
  }

  playPunishment() {
    if (this.muted) return;
    this.init();
    
    const now = this.ctx.currentTime;
    const notes = [293.66, 277.18, 261.63, 220.00]; // D4, C#4, C4, A3 (Downward sad theme)
    
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      
      gain.gain.setValueAtTime(0.15 * this.sfxVolume, now + idx * 0.12);
      gain.gain.linearRampToValueAtTime(0.001, now + idx * 0.12 + 0.4);
      
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.4);
    });
  }
}

const gameAudio = new AudioSynthManager();
window.gameAudio = gameAudio; // Global accessibility

// ─────────────────────────────────────────────────────────────────────────
// SES AKTİVİTESİ ALGILAMA (VAD) — Gerçekten konuşulmuyorsa metin aktarımını
// (Speech-to-Text) engellemek için mikrofon ses seviyesini canlı ölçer.
// ─────────────────────────────────────────────────────────────────────────
class VoiceActivityGate {
  constructor() {
    this.audioContext = null;
    this.analyser = null;
    this.dataArray = null;
    this.source = null;
    this.stream = null;
    this.pollInterval = null;
    this.voiceDetected = false;
    this.threshold = 14; // 0-255 arası ortalama ses seviyesi eşiği (gürültü tabanı üstü)
    this.running = false;

    // Varsayılan hassasiyet: %70 (Ayarlar > Ses sekmesindeki slider ile aynı varsayılan)
    this.setSensitivity(70);
  }

  // percent: 0 (en az hassas / gürültüde bile tetiklenmez) - 100 (en hassas / fısıltıyı bile algılar)
  setSensitivity(percent) {
    const MIN_THRESH = 5;   // en hassas
    const MAX_THRESH = 40;  // en az hassas
    const clamped = Math.max(0, Math.min(100, percent));
    this.threshold = MAX_THRESH - (clamped / 100) * (MAX_THRESH - MIN_THRESH);
  }

  async start(deviceId) {
    this.stop();
    try {
      const constraints = { audio: deviceId ? { deviceId: { exact: deviceId } } : true };
      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      this.source = this.audioContext.createMediaStreamSource(this.stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.55;
      this.source.connect(this.analyser);
      this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      this.running = true;

      this.pollInterval = setInterval(() => {
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(this.dataArray);
        let sum = 0;
        for (let i = 0; i < this.dataArray.length; i++) sum += this.dataArray[i];
        const avg = sum / this.dataArray.length;
        this.voiceDetected = avg > this.threshold;
      }, 150);
    } catch (e) {
      console.warn('Ses aktivitesi algılama (VAD) başlatılamadı, filtre devre dışı:', e);
      // Mikrofon erişimi alınamazsa güvenli tarafta kal: metin aktarımını bloklama
      this.running = false;
      this.voiceDetected = true;
    }
  }

  stop() {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    if (this.audioContext) {
      try { this.audioContext.close(); } catch (e) {}
      this.audioContext = null;
    }
    this.analyser = null;
    this.dataArray = null;
    this.source = null;
    this.running = false;
    this.voiceDetected = false;
  }

  // Filtre çalışmıyorsa (mikrofon izni yoksa vb.) engelleme yapmasın
  isActive() {
    return !this.running || this.voiceDetected;
  }
}

const voiceGate = new VoiceActivityGate();
window.voiceGate = voiceGate;
