// Köstebeksin? - P2P Çok Oyunculu Oyun Motoru (WebRTC + BroadcastChannel)

class P2PGameEngine {
  constructor() {
    this.role = null; // 'host' veya 'client'
    this.myPlayerName = "";
    this.roomCode = "";
    
    // Oyun Durumları (State)
    this.players = [];
    this.currentRound = 1;
    this.activeRole = null;
    this.activeEvent = null;
    this.streamerSafeMode = true;
    this.scoreLimit = 25;
    this.moleCount = 1;
    this.wheelPunishmentsEnabled = true;
    this.hostSeesRoles = false; // Host oyuncuların gerçek rolünü görsün mü (varsayılan: hayır, gizli)
    this.botDifficulty = 'normal'; // 'easy' | 'normal' | 'hard' — bot davranışlarını etkiler
    this.countdownSoundEnabled = true; // Son 10 sn geri sayım tık sesi
    this.wakeLockSentinel = null; // Ekranı uyanık tutma (Wake Lock API) referansı
    
    // Sıra ve Süreler
    this.speakingQueue = [];
    this.currentSpeakerIdx = -1;
    this.timerInterval = null;
    this.timerSeconds = 45;
    this.breakDuration = 90; // Köstebek avlama (tartışma) süresi, varsayılan 90 sn
    this.breakTimerSeconds = 90;
    
    // Çark ve Oylama Durumları
    this.wheelInstance = null;
    this.wheelPlayerIdx = -1;
    this.selectedBestRpIdx = -1;
    this.moleCaught = false;
    this.votingStep1Confirmed = false;
    
    // WebRTC (PeerJS) Bağlantı Nesneleri
    this.peer = null;
    this.connections = []; // Host için: aktif client bağlantıları
    this.connToHost = null; // Client için: host ile olan bağlantı
    
    // Yerel Tab Simülasyonu için BroadcastChannel (100% Güvenilir Çevrimdışı Test)
    this.bc = new BroadcastChannel('kostebek_p2p_channel');
    
    // Ses Tanıma (Speech Recognition) API
    this.recognition = null;
    this.isListening = false;
    this.isTestListening = false;
    this.testRecognition = null;
    
    // Lobi Bot Oyuncuları (Yerel Test için)
    this.botNames = ["Merve", "Efe", "Dilan", "Can"];
    
    // Profil (Fotoğraf + İsim) — cihazda saklanır, lobiye girince diğer oyunculara P2P ile gönderilir
    this.myProfile = this.loadProfile();
    this._pendingProfilePhoto = undefined; // Profil modalında henüz kaydedilmemiş fotoğraf

    this.initUIBindings();
    this.setupBroadcastChannel();
    this.setupDevToolsProtection();
    this.setupMenuParallax();

    // Intro loader: yükleme çubuğu dolunca (yaklaşık 1.3sn) otomatik kapatmak yerine
    // "Başla" butonunu göster. Böylece müzik gerçek bir kullanıcı tıklamasıyla
    // başlatılır ve tarayıcıların otomatik oynatma kısıtlamasına takılmaz.
    setTimeout(() => {
      const introBar = document.getElementById('intro-progress-bar');
      const introBtn = document.getElementById('btn-intro-start');
      if (introBar) introBar.classList.add('fading-out');
      if (introBtn) introBtn.classList.add('visible');
    }, 1300);

    const btnIntroStart = document.getElementById('btn-intro-start');
    if (btnIntroStart) {
      btnIntroStart.addEventListener('click', () => {
        // Bu bir kullanıcı jesti (click) olduğu için tarayıcı ses politikasını aşar
        if (window.gameAudio) {
          window.gameAudio.init();
          window.gameAudio.startMusic();
        }
        const loader = document.getElementById('intro-loader');
        if (loader) {
          loader.classList.add('fade-out');
          setTimeout(() => loader.style.display = 'none', 800);
        }
      }, { once: true });
    }

    // Global tıklama ile oyuncu üç nokta menülerini kapat
    document.addEventListener('click', () => {
      document.querySelectorAll('.hl-player-actions-dropdown').forEach(d => d.classList.remove('active'));
    });

    // Her açılışta lobi/kod alanlarını sıfırla (tarayıcı autocomplete'i engelle),
    // ama kullanıcı adı alanlarını profildeki kayıtlı isimle doldur.
    const clearOnStart = ['host-lobbyname-input', 'join-room-code-input', 'pub-join-code'];
    clearOnStart.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });

    const prefillWithProfileName = ['host-username-input', 'join-username-input', 'pub-join-username'];
    prefillWithProfileName.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = this.myProfile.name || '';
    });
  }

  // --- GÜVENLİK: SAĞ TIK VE GELİŞTİRİCİ ARAÇLARI (F12 vb.) ENGELLEME ---
  // Not: Tarayıcı geliştirici araçlarını JavaScript ile %100 engellemek teknik olarak
  // mümkün değildir (kullanıcı menüden de açabilir), ancak sağ tık menüsünü ve
  // en yaygın kısayolları (F12, Ctrl+Shift+I/J/C, Ctrl+U) devre dışı bırakarak
  // sıradan kullanıcıların kolayca kod/kaynak görmesini engelleriz.
  setupDevToolsProtection() {
    // Sağ tık (context menu) engelle
    document.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    // Klavye kısayollarını engelle
    document.addEventListener('keydown', (e) => {
      const key = e.key ? e.key.toUpperCase() : '';
      const isDevToolsShortcut =
        key === 'F12' ||
        (e.ctrlKey && e.shiftKey && (key === 'I' || key === 'J' || key === 'C')) ||
        (e.ctrlKey && key === 'U');

      if (isDevToolsShortcut) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    });
  }

  // --- ANA MENÜ ARKAPLAN PARALLAX EFEKTİ ---
  // Arkaplan görseli (background.png) mouse hareketine göre yumuşak bir şekilde kayar.
  // Karakter görseli (character.png) buna dahil DEĞİLDİR — o her zaman sabit/statik kalır,
  // sadece kendi CSS'inde tanımlı arkasındaki ışık (glow) pulse animasyonuna sahiptir.
  setupMenuParallax() {
    const bg = document.querySelector('.menu-background-animated');
    if (!bg) return;

    // Parallax gücü: arkaplanın mouse'a göre en fazla kayacağı piksel miktarı
    // (Belirgin/fark edilir bir hareket için önceki değerlerden çok daha güçlü tutuldu)
    const strengthX = 90;
    const strengthY = 55;
    const baseScale = 1.18; // CSS'teki taban ölçekle (scale(1.18)) aynı olmalı

    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let rafId = null;

    const onMouseMove = (e) => {
      const relX = (e.clientX / window.innerWidth) - 0.5;   // -0.5 .. 0.5
      const relY = (e.clientY / window.innerHeight) - 0.5;  // -0.5 .. 0.5
      // Ters yönde hareket ettirerek gerçek bir "derinlik/parallax" hissi verir
      targetX = -relX * strengthX * 2;
      targetY = -relY * strengthY * 2;
    };

    document.addEventListener('mousemove', onMouseMove);

    const animate = () => {
      // Yumuşak takip (lerp) — ani sıçrama olmadan akıcı bir kayma sağlar
      currentX += (targetX - currentX) * 0.08;
      currentY += (targetY - currentY) * 0.08;
      bg.style.transform = `translate(${currentX.toFixed(2)}px, ${currentY.toFixed(2)}px) scale(${baseScale})`;
      rafId = requestAnimationFrame(animate);
    };
    animate();

    // Sekme arka plandayken gereksiz CPU kullanımını önle
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = null;
      } else if (!rafId) {
        animate();
      }
    });
  }

  initUIBindings() {
    // Giriş Ekranı
    this.usernameInput = document.getElementById('username-input');
    this.joinCodeInput = document.getElementById('join-code-input');
    this.btnMenuHost = document.getElementById('btn-menu-host');
    this.btnMenuJoin = document.getElementById('btn-menu-join');
    this.btnQuickTestEntry = document.getElementById('btn-quick-test-entry');
    
    // Ses Test
    this.btnTestMic = document.getElementById('btn-test-mic');
    this.voiceTestStatus = document.getElementById('voice-test-status');
    this.voiceTestTranscript = document.getElementById('voice-test-transcript');
    this.btnHostSpeechToggle = document.getElementById('btn-host-speech-toggle');
    
    // Host Lobi Ekranı
    this.hostRoomCodeDisplay = document.getElementById('host-room-code-display');
    this.hostPlayersListBox = document.getElementById('host-players-list-box');
    this.btnHostStartGame = document.getElementById('btn-host-start-game');
    this.btnHostAddBot = document.getElementById('btn-host-add-bot');
    this.hostStreamerSafeModeCheckbox = document.getElementById('host-streamer-safe-mode');
    
    // Client Lobi Ekranı
    this.clientRoomCodeDisplay = document.getElementById('client-room-code-display');
    this.clientPlayersListBox = document.getElementById('client-players-list-box');
    
    // Mini Kontrol Çubuğu (Mute + Rol Rozeti) — eski sidebar'ın yerine geldi
    this.quickbarFixed = document.getElementById('quickbar-fixed');
    this.btnToggleMute = document.getElementById('btn-toggle-mute');

    // Not Defteri
    this.btnOpenNotebook = document.getElementById('btn-open-notebook');
    this.playerNotes = {};

    // Ekran Yapıları
    this.screens = {
      entry: document.getElementById('screen-entry'),
      'host-lobby': document.getElementById('screen-host-lobby'),
      'client-lobby': document.getElementById('screen-client-lobby'),
      'host-reveal': document.getElementById('screen-host-reveal'),
      'client-reveal': document.getElementById('screen-client-reveal'),
      'host-game': document.getElementById('screen-host-game'),
      'client-game': document.getElementById('screen-client-game'),
      'host-wheel': document.getElementById('screen-host-wheel'),
      'client-wheel': document.getElementById('screen-client-wheel'),
      'host-break': document.getElementById('screen-host-break'),
      'client-break': document.getElementById('screen-client-break'),
      'host-voting': document.getElementById('screen-host-voting'),
      'client-voting': document.getElementById('screen-client-voting'),
      'host-gameover': document.getElementById('screen-host-gameover'),
      'client-gameover': document.getElementById('screen-client-gameover')
    };

    this.setupSpeechRecognition();
    this.setupTestSpeechRecognition();
    this.attachEventListeners();
  }

  // --- MASSA / MULTIPLAYER HABERLEŞME KURULUMU ---

  setupBroadcastChannel() {
    this.bc.onmessage = (event) => {
      const msg = event.data;
      
      // Eğer mesaj belirli bir oyuncuya aitse ve o biz değilsek, yok say!
      if (msg.targetPlayerName && msg.targetPlayerName !== this.myPlayerName) {
        return;
      }
      
      if (this.role === 'host') {
        this.handleHostIncomingData(msg, { type: 'broadcast' });
      } else if (this.role === 'client') {
        this.handleClientIncomingData(msg);
      }
    };
  }

  setupSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      this.recognition = new SpeechRecognition();
      this.recognition.lang = 'tr-TR';
      this.recognition.continuous = true;
      this.recognition.interimResults = true;

      this.recognition.onstart = () => {
        this.isListening = true;
        if (this.role === 'host') {
          this.updateHostMicBadge(true);
        } else {
          this.updateClientMicBadge(true);
        }
        // Gerçek ses algılamadan otomatik metin aktarımını engellemek için
        // seçili mikrofon üzerinden ses aktivitesi ölçümünü başlat
        if (window.voiceGate) {
          window.voiceGate.start(this.selectedAudioInputId);
        }
      };

      this.recognition.onresult = (event) => {
        let fullTranscript = '';
        let hasFinal = false;
        let interimTranscript = '';

        for (let i = 0; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            fullTranscript += event.results[i][0].transcript;
            hasFinal = true;
          } else {
            interimTranscript += event.results[i][0].transcript;
          }
        }

        const activeText = fullTranscript || interimTranscript;

        if (this.role === 'host') {
          const displayBox = document.getElementById('host-live-transcript');
          if (displayBox && activeText) {
            displayBox.innerText = activeText;
          }
          
          if (hasFinal && fullTranscript.trim().length > 0) {
            // Ses aktivitesi algılanmadıysa (gürültü/ötesi hatalı algılama) bu sonucu yok say
            if (window.voiceGate && !window.voiceGate.isActive()) {
              return;
            }
            const activeSpeakerIdx = this.speakingQueue[this.currentSpeakerIdx];
            const activeSpeaker = this.players[activeSpeakerIdx];
            if (activeSpeaker && activeSpeaker.name === this.myPlayerName) {
              this.checkForbiddenWords(fullTranscript);
            }
          }
        } else {
          const clientDisplayBox = document.getElementById('client-speech-live-transcript');
          if (clientDisplayBox && activeText) {
            clientDisplayBox.innerText = activeText;
          }

          if (hasFinal && fullTranscript.trim().length > 0) {
            // Ses aktivitesi algılanmadıysa (gürültü/ötesi hatalı algılama) bu sonucu yok say
            if (window.voiceGate && !window.voiceGate.isActive()) {
              return;
            }
            // Host'a ses verisini canlı olarak yayınla (Sadece kesinleştiğinde)
            this.sendToHost({
              type: 'SPEECH_STREAM',
              name: this.myPlayerName,
              transcript: fullTranscript
            });
          }
        }
      };

      this.recognition.onerror = (event) => {
        console.error('Speech Recognition hatası:', event.error);
      };

      this.recognition.onend = () => {
        this.isListening = false;
        if (this.role === 'host') {
          this.updateHostMicBadge(false);
        } else {
          this.updateClientMicBadge(false);
        }

        // Konuşma sırası hala sendeyse dinlemeyi sürdür
        const willRestart = (
          (this.role === 'client' && this.isActiveSpeakerMe() && document.getElementById('btn-client-speech-toggle')?.classList.contains('active')) ||
          (this.role === 'host' && this.isActiveSpeakerMe() && document.getElementById('btn-host-speech-toggle')?.classList.contains('active'))
        );

        if (this.role === 'client' && this.isActiveSpeakerMe()) {
          const btn = document.getElementById('btn-client-speech-toggle');
          if (btn && btn.classList.contains('active')) {
            try { this.recognition.start(); } catch(e) {}
          }
        } else if (this.role === 'host' && this.isActiveSpeakerMe()) {
          const btn = document.getElementById('btn-host-speech-toggle');
          if (btn && btn.classList.contains('active')) {
            try { this.recognition.start(); } catch(e) {}
          }
        }

        // Mikrofon dinlemesi tamamen duruyorsa (yeniden başlamıyorsa) VAD ölçümünü de kapat
        if (!willRestart && window.voiceGate) {
          window.voiceGate.stop();
        }
      };
    }
  }

  updateHostMicBadge(active) {
    const btn = document.getElementById('btn-host-speech-toggle');
    const badge = document.getElementById('host-mic-status-badge');
    if (btn) {
      if (active) {
        btn.classList.add('active');
        btn.innerHTML = `<i class="fa-solid fa-microphone-lines"></i> Mikrofonu Kapat`;
        btn.className = "btn btn-danger";
      } else {
        btn.classList.remove('active');
        btn.innerHTML = `<i class="fa-solid fa-microphone"></i> Mikrofonu Aç`;
        btn.className = "btn btn-success";
      }
    }
    if (badge) {
      if (active) {
        badge.className = "live-indicator-badge active";
        badge.innerHTML = `<i class="fa-solid fa-microphone text-neon pulse-icon"></i> AKTİF`;
      } else {
        badge.className = "live-indicator-badge";
        badge.innerHTML = `<i class="fa-solid fa-microphone-slash"></i> PASİF`;
      }
    }
  }

  setupTestSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      this.testRecognition = new SpeechRecognition();
      this.testRecognition.lang = 'tr-TR';
      this.testRecognition.continuous = false;
      this.testRecognition.interimResults = true;

      this.testRecognition.onstart = () => {
        this.isTestListening = true;
        this.voiceTestStatus.innerText = "Dinliyor...";
        this.voiceTestStatus.className = "status-badge active";
        this.voiceTestTranscript.style.display = "block";
        this.voiceTestTranscript.innerText = "Dinleniyor, konuşun...";
      };

      this.testRecognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        this.voiceTestTranscript.innerText = transcript;
      };

      this.testRecognition.onend = () => {
        this.isTestListening = false;
        this.voiceTestStatus.innerText = "Kapalı";
        this.voiceTestStatus.className = "status-badge inactive";
        this.btnTestMic.innerText = "Mikrofonu Test Et";
      };

      this.testRecognition.onerror = () => {
        this.isTestListening = false;
        this.voiceTestStatus.innerText = "Hata";
        this.voiceTestStatus.className = "status-badge inactive";
        this.btnTestMic.innerText = "Mikrofonu Test Et";
      };
    }
  }

  updateClientMicBadge(active) {
    const btn = document.getElementById('btn-client-speech-toggle');
    if (btn) {
      if (active) {
        btn.classList.add('active');
        btn.innerHTML = `<i class="fa-solid fa-microphone-lines"></i> Mikrofonu Kapat`;
        btn.className = "btn btn-danger";
      } else {
        btn.classList.remove('active');
        btn.innerHTML = `<i class="fa-solid fa-microphone"></i> Mikrofonu Aç`;
        btn.className = "btn btn-success";
      }
    }

    // Host ekranındaki mikrofon rozetiyle birebir aynı görünüm
    const badge = document.getElementById('client-mic-status-badge');
    if (badge) {
      if (active) {
        badge.className = "live-indicator-badge active";
        badge.innerHTML = `<i class="fa-solid fa-microphone text-neon pulse-icon"></i> AKTİF`;
      } else {
        badge.className = "live-indicator-badge";
        badge.innerHTML = `<i class="fa-solid fa-microphone-slash"></i> PASİF`;
      }
    }
  }

  // --- LİSTENER VE DÜĞME TETİKLEYİCİLERİ ---

  attachEventListeners() {
    // Not Defterini Aç
    if (this.btnOpenNotebook) {
      this.btnOpenNotebook.addEventListener('click', () => this.openNotebook());
    }

    // Not Defteri: Sayfa Gezinme (Önceki / Sonraki Oyuncu)
    const btnNotebookPrev = document.getElementById('btn-notebook-prev');
    if (btnNotebookPrev) {
      btnNotebookPrev.addEventListener('click', () => this.notebookGoToPage(-1));
    }
    const btnNotebookNext = document.getElementById('btn-notebook-next');
    if (btnNotebookNext) {
      btnNotebookNext.addEventListener('click', () => this.notebookGoToPage(1));
    }

    // Oyun İçi Ayarlar (Host)
    const btnHostIngameSettings = document.getElementById('btn-host-open-settings-ingame');
    if (btnHostIngameSettings) {
      btnHostIngameSettings.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        document.getElementById('modal-settings').classList.add('active');
        this.populateAudioDevices();
      });
    }

    // Oyun İçi Ayarlar (Client)
    const btnClientIngameSettings = document.getElementById('btn-client-open-settings-ingame');
    if (btnClientIngameSettings) {
      btnClientIngameSettings.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        document.getElementById('modal-settings').classList.add('active');
        this.populateAudioDevices();
      });
    }

    // Lobi İçi Ayarlar (Client — lobi ekranındaki "Ayarlar" butonu)
    const btnClientLobbySettings = document.getElementById('btn-client-open-settings-lobby');
    if (btnClientLobbySettings) {
      btnClientLobbySettings.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        document.getElementById('modal-settings').classList.add('active');
        this.populateAudioDevices();
      });
    }

    // Ses motorunu ilk etkileşimde başlat (tarayıcı otomatik oynatma kısıtlaması nedeniyle)
    document.body.addEventListener('click', () => {
      if (window.gameAudio) {
        window.gameAudio.init();
        window.gameAudio.startMusic();
      }
    }, { once: true });


    // Ses Testi (opsiyonel element)
    if (this.btnTestMic) {
      this.btnTestMic.addEventListener('click', () => {
        if (this.isTestListening) {
          if (this.testRecognition) this.testRecognition.stop();
        } else {
          if (this.testRecognition) {
            this.btnTestMic.innerText = 'Durdur';
            this.testRecognition.start();
          } else {
            this.showCustomAlert('Tarayıcınız ses tanımayı desteklemiyor! Lütfen Google Chrome veya Edge kullanın.');
          }
        }
      });
    }

    // --- MENÜ VE MODAL BAĞLANTILARI ---
    const optServers = document.getElementById('menu-opt-servers');
    const optHost = document.getElementById('menu-opt-host');
    const optJoin = document.getElementById('menu-opt-join');
    const optSettings = document.getElementById('menu-opt-settings');

    const modalServers = document.getElementById('modal-servers');
    const modalHost = document.getElementById('modal-host-setup');
    const modalJoin = document.getElementById('modal-join-setup');
    const modalSettings = document.getElementById('modal-settings');

    if (optServers && modalServers) {
      optServers.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        modalServers.classList.add('active');
        this.fetchPublicRooms();
      });
    }

    const btnServersRefresh = document.getElementById('btn-servers-refresh');
    if (btnServersRefresh) {
      btnServersRefresh.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        this.fetchPublicRooms();
      });
    }

    const serversSearchInput = document.getElementById('servers-search-input');
    if (serversSearchInput) {
      serversSearchInput.addEventListener('input', () => {
        this.renderPublicRooms(serversSearchInput.value);
      });
    }

    if (optHost && modalHost) {
      optHost.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        modalHost.classList.add('active');
      });
    }
    if (optJoin && modalJoin) {
      optJoin.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        modalJoin.classList.add('active');
      });
    }
    if (optSettings && modalSettings) {
      optSettings.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        modalSettings.classList.add('active');
        this.populateAudioDevices();
      });
    }

    // --- PROFİL MODALI ---
    const optProfile = document.getElementById('menu-opt-profile');
    if (optProfile) {
      optProfile.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        this.openProfileModal();
      });
    }

    const profilePhotoInput = document.getElementById('profile-photo-input');
    if (profilePhotoInput) {
      profilePhotoInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
          const dataUrl = await this.processProfilePhotoFile(file);
          this._pendingProfilePhoto = dataUrl;
          this.renderProfileAvatarPreview(dataUrl);
          if (window.gameAudio) window.gameAudio.playTick();
        } catch (err) {
          console.error('Fotoğraf işlenemedi:', err);
          this.showCustomAlert('Fotoğraf yüklenirken bir sorun oluştu. Lütfen başka bir görsel dene.');
        }
        profilePhotoInput.value = '';
      });
    }

    const btnProfileRemovePhoto = document.getElementById('btn-profile-remove-photo');
    if (btnProfileRemovePhoto) {
      btnProfileRemovePhoto.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        this._pendingProfilePhoto = null;
        this.renderProfileAvatarPreview(null);
      });
    }

    const btnProfileSave = document.getElementById('btn-profile-save');
    if (btnProfileSave) {
      btnProfileSave.addEventListener('click', () => {
        const nameInput = document.getElementById('profile-name-input');
        const name = nameInput ? nameInput.value.trim() : '';

        if (name && window.ProfanityFilter && window.ProfanityFilter.containsProfanity(name)) {
          this.showCustomAlert('Girdiğiniz isimde uygunsuz bir ifade tespit edildi. Lütfen başka bir isim seçin.');
          return;
        }

        this.myProfile.name = name;
        if (this._pendingProfilePhoto !== undefined) {
          this.myProfile.photo = this._pendingProfilePhoto;
        }
        this.saveProfileToStorage();

        // Diğer isim alanlarını da güncel profil ismiyle senkronize et
        ['host-username-input', 'join-username-input', 'pub-join-username'].forEach(id => {
          const el = document.getElementById(id);
          if (el && !el.value) el.value = name;
        });

        if (window.gameAudio) window.gameAudio.playSelect();
        const modal = document.getElementById('modal-profile');
        if (modal) modal.classList.remove('active');
      });
    }

    const optCredits = document.getElementById('menu-opt-credits');
    if (optCredits) {
      optCredits.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        this.showSamoIntro();
      });
    }

    // SAMO Tanıtım Ekranı - Geç Butonu
    const btnSamoIntroSkip = document.getElementById('btn-samo-intro-skip');
    if (btnSamoIntroSkip) {
      btnSamoIntroSkip.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        this.finishSamoIntro();
      });
    }

    const btnLobbyOpenSettings = document.getElementById('btn-lobby-open-settings');
    if (btnLobbyOpenSettings && modalSettings) {
      btnLobbyOpenSettings.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        modalSettings.classList.add('active');
        this.populateAudioDevices();
      });
    }

    // Aygıt Değişim Listener'ları
    const inputSelect = document.getElementById('settings-audio-input');
    if (inputSelect) {
      inputSelect.addEventListener('change', (e) => {
        this.applyMicrophoneDevice(e.target.value);
      });
    }

    const outputSelect = document.getElementById('settings-audio-output');
    if (outputSelect) {
      outputSelect.addEventListener('change', (e) => {
        this.applyAudioOutputDevice(e.target.value);
      });
    }

    // Host Rolleri Görsün mü? (Canlı Toggle — oyun ortasında da değiştirilebilir)
    const hostSeesRolesLiveSelect = document.getElementById('settings-host-sees-roles');
    if (hostSeesRolesLiveSelect) {
      hostSeesRolesLiveSelect.addEventListener('change', (e) => {
        this.hostSeesRoles = (e.target.value === 'true');
        if (window.gameAudio) window.gameAudio.playTick();
        // Eğer şu an host-game ekranındaysak, aktif konuşmacının rol gösterimini anında güncelle
        if (this.role === 'host' && this.currentScreen === 'host-game') {
          this.hostRefreshSpeakerRoleDisplay();
        }
      });
    }


    // Modal Submit İşlemleri
    const btnHostSubmit = document.getElementById('btn-modal-host-submit');
    if (btnHostSubmit) {
      btnHostSubmit.addEventListener('click', () => {
        const nameInput = document.getElementById('host-username-input');
        const lobbyInput = document.getElementById('host-lobbyname-input');
        const name = nameInput ? nameInput.value.trim() : '';
        const lobbyName = lobbyInput ? lobbyInput.value.trim() : '';
        if (!name) { this.showCustomAlert('Lütfen önce bir kullanıcı adı girin!'); return; }
        if (window.ProfanityFilter && window.ProfanityFilter.containsProfanity(name)) {
          this.showCustomAlert('Kullanıcı adınızda uygunsuz bir ifade tespit edildi. Lütfen başka bir isim seçin.');
          return;
        }
        if (lobbyName && window.ProfanityFilter && window.ProfanityFilter.containsProfanity(lobbyName)) {
          this.showCustomAlert('Lobi adında uygunsuz bir ifade tespit edildi. Lütfen başka bir isim seçin.');
          return;
        }
        this.myPlayerName = name;
        if (modalHost) modalHost.classList.remove('active');
        this.setupHostMode(false, lobbyName);
      });
    }


    const btnJoinSubmit = document.getElementById('btn-modal-join-submit');
    if (btnJoinSubmit) {
      btnJoinSubmit.addEventListener('click', () => {
        const nameInput = document.getElementById('join-username-input');
        const codeInput = document.getElementById('join-room-code-input');
        const name = nameInput ? nameInput.value.trim() : '';
        const code = codeInput ? codeInput.value.trim().toUpperCase() : '';
        
        if (!name) { this.showCustomAlert('Lütfen önce bir kullanıcı adı girin!'); return; }
        if (window.ProfanityFilter && window.ProfanityFilter.containsProfanity(name)) {
          this.showCustomAlert('Kullanıcı adınızda uygunsuz bir ifade tespit edildi. Lütfen başka bir isim seçin.');
          return;
        }
        if (!code || code.length < 4) { this.showCustomAlert('Lütfen geçerli bir 4 haneli lobi kodu girin!'); return; }
        
        this.myPlayerName = name;
        if (modalJoin) modalJoin.classList.remove('active');
        this.setupClientMode(code);
      });
    }

    // Açık Lobi Katıl Submit
    const btnPubJoinSubmit = document.getElementById('btn-pub-join-submit');
    if (btnPubJoinSubmit) {
      btnPubJoinSubmit.addEventListener('click', () => {
        const nameInput = document.getElementById('pub-join-username');
        const codeInput = document.getElementById('pub-join-code');
        const name = nameInput ? nameInput.value.trim() : '';
        const code = codeInput ? codeInput.value.trim().toUpperCase() : '';
        
        if (!name) { this.showCustomAlert('Lütfen kullanıcı adınızı girin!'); return; }
        if (window.ProfanityFilter && window.ProfanityFilter.containsProfanity(name)) {
          this.showCustomAlert('Kullanıcı adınızda uygunsuz bir ifade tespit edildi. Lütfen başka bir isim seçin.');
          return;
        }
        if (!code) { this.showCustomAlert('Oda kodu bulunamadı!'); return; }
        
        this.myPlayerName = name;
        const modalPubJoin = document.getElementById('modal-pub-join');
        if (modalPubJoin) modalPubJoin.classList.remove('active');
        this.setupClientMode(code);
      });
    }


    // Bot Ekleme
    if (this.btnHostAddBot) {
      this.btnHostAddBot.addEventListener('click', () => {
        if (this.botNames.length === 0) { this.showCustomAlert('Ekleyecek başka bot kalmadı!'); return; }
        const botName = this.botNames.shift();
        this.addPlayerToHostState({ name: botName, isBot: true, connection: null, channel: 'bot' });
        if (window.gameAudio) window.gameAudio.playTick();
      });
    }

    // Host Oyunu Başlat
    if (this.btnHostStartGame) {
      this.btnHostStartGame.addEventListener('click', () => {
        const settingsStreamer = document.getElementById('lobby-streamer-mode');
        const settingsSpeakTime = document.getElementById('lobby-speak-time');
        const scoreLimitSelect = document.getElementById('lobby-score-limit');
        const moleCountSelect = document.getElementById('lobby-mole-count');
        const wheelPunishmentsSelect = document.getElementById('lobby-wheel-punishments');
        const hostSeesRolesSelect = document.getElementById('lobby-host-sees-roles');
        const breakDurationSelect = document.getElementById('lobby-break-duration');

        if (settingsStreamer) {
          this.streamerSafeMode = (settingsStreamer.value === 'true');
        } else {
          this.streamerSafeMode = this.hostStreamerSafeModeCheckbox
            ? this.hostStreamerSafeModeCheckbox.checked
            : true;
        }

        if (settingsSpeakTime) {
          const customTime = parseInt(settingsSpeakTime.value);
          this.timerSeconds = customTime;
        }

        if (scoreLimitSelect) {
          this.scoreLimit = parseInt(scoreLimitSelect.value);
        }
        if (moleCountSelect) {
          this.moleCount = parseInt(moleCountSelect.value);
        }
        if (wheelPunishmentsSelect) {
          this.wheelPunishmentsEnabled = (wheelPunishmentsSelect.value === 'true');
        }
        if (hostSeesRolesSelect) {
          this.hostSeesRoles = (hostSeesRolesSelect.value === 'true');
        }
        if (breakDurationSelect) {
          this.breakDuration = parseInt(breakDurationSelect.value);
        }

        this.startHostGameFlow();
      });
    }

    // Host Reveal ekranı bitir
    const btnRevealDone = document.getElementById('btn-host-reveal-done');
    if (btnRevealDone) {
      btnRevealDone.addEventListener('click', () => this.hostTransitionToGameScreen());
    }

    // Host Süreyi Bitir / Pas Geç
    const btnForceSkip = document.getElementById('btn-host-force-skip');
    if (btnForceSkip) {
      btnForceSkip.addEventListener('click', () => this.hostEndCurrentSpeakerTurn());
    }

    // Yasaklı kelimeleri toplu gizle/göster
    const toggleWordsBtn = document.getElementById('btn-host-toggle-words');
    if (toggleWordsBtn) {
      toggleWordsBtn.addEventListener('click', () => {
        const tags = document.querySelectorAll('#host-speaker-forbidden-list .forbidden-word-tag');
        const eyeIcon = toggleWordsBtn.querySelector('i');
        let allBlurred = Array.from(tags).every(t => t.classList.contains('blurred'));
        tags.forEach(tag => {
          allBlurred ? tag.classList.remove('blurred') : tag.classList.add('blurred');
        });
        if (eyeIcon) {
          eyeIcon.className = allBlurred ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash';
        }
      });
    }

    // Host Busted Pop-up Kapat
    const btnCloseBusted = document.getElementById('btn-host-close-busted');
    if (btnCloseBusted) {
      btnCloseBusted.addEventListener('click', () => {
        document.getElementById('host-busted-overlay').classList.remove('active');
        this.hostEndCurrentSpeakerTurn();
      });
    }

    // Host Çark Çevir
    const btnSpinWheel = document.getElementById('btn-host-spin-wheel');
    if (btnSpinWheel) {
      btnSpinWheel.addEventListener('click', () => {
        if (this.wheelInstance) {
          btnSpinWheel.disabled = true;
          this.wheelInstance.spin();
        }
      });
    }

    // Host Çark Sonuç Kapat
    const btnCloseWheelResult = document.getElementById('btn-host-close-wheel-result');
    if (btnCloseWheelResult) {
      btnCloseWheelResult.addEventListener('click', () => {
        document.getElementById('host-wheel-result-overlay').classList.remove('active');
        this.sendToAllClients({ type: 'STATE_CHANGE', screen: 'client-break' });
        this.transitionToScreen('host-break');
        this.startHostBreakTimer();
      });
    }

    // Host Oylamaya Geç
    const btnSkipBreak = document.getElementById('btn-host-skip-break');
    if (btnSkipBreak) {
      btnSkipBreak.addEventListener('click', () => {
        clearInterval(this.timerInterval);
        this.hostSetupVotingScreen();
      });
    }

    // Host Puanları Kaydet & Yeni Tura Geç
    const btnApplyScores = document.getElementById('btn-host-apply-scores');
    if (btnApplyScores) {
      btnApplyScores.addEventListener('click', () => this.hostApplyScoresAndNextRound());
    }

    // Oyun Bitti - Yeni Oyuna Başla (Lobiye Dön)
    const btnRestart = document.getElementById('btn-host-gameover-restart');
    if (btnRestart) {
      btnRestart.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        
        // Tüm skorları sıfırla ve turu 1 yap
        this.players.forEach(p => {
          p.score = 0;
          p.pointsThisRound = 0;
          p.speechWordCount = 0;
          p.busted = false;
          p.ready = false;
        });
        this.currentRound = 1;

        // Ekranları lobiye çek
        this.transitionToScreen('host-lobby');
        this.sendToAllClients({
          type: 'STATE_CHANGE',
          screen: 'client-lobby'
        });

        // Lobi listelerini tazele
        this.hostUpdatePlayersList();
        this.hostBroadcastPlayersList();
      });
    }

    // Ana Menü / Lobi / Oyundan Çıkış Butonları
    const btnHostExitLobby = document.getElementById('btn-host-exit-lobby');
    if (btnHostExitLobby) {
      btnHostExitLobby.addEventListener('click', async () => {
        if (window.gameAudio) window.gameAudio.playTick();
        const conf = await this.showCustomConfirm("Lobiyi kapatıp ana menüye dönmek istediğinizden emin misiniz?", "Lobiyi Kapat");
        if (conf) {
          this.sendToAllClients({ type: 'KICKED' });
          if (this.peer) {
            try { this.peer.destroy(); } catch(e) {}
          }
          this.peer = null;
          this.roomCode = "";
          this.players = [];
          this.unregisterHostRoom();
          this.transitionToScreen('entry');
        }
      });
    }

    const btnClientExitLobby = document.getElementById('btn-client-exit-lobby');
    if (btnClientExitLobby) {
      btnClientExitLobby.addEventListener('click', async () => {
        if (window.gameAudio) window.gameAudio.playTick();
        const conf = await this.showCustomConfirm("Lobiden ayrılıp ana menüye dönmek istediğinizden emin misiniz?", "Lobiden Ayrıl");
        if (conf) {
          this.sendToHost({ type: 'LEAVE_ROOM', name: this.myPlayerName });
          if (this.peer) {
            try { this.peer.destroy(); } catch(e) {}
          }
          this.transitionToScreen('entry');
        }
      });
    }

    const btnHostExitGame = document.getElementById('btn-host-exit-game');
    if (btnHostExitGame) {
      btnHostExitGame.addEventListener('click', async () => {
        if (window.gameAudio) window.gameAudio.playTick();
        const conf = await this.showCustomConfirm("Aktif oyunu sonlandırıp ana menüye dönmek istiyor musunuz?", "Oyunu Bitir");
        if (conf) {
          this.sendToAllClients({ type: 'KICKED' });
          if (this.peer) {
            try { this.peer.destroy(); } catch(e) {}
          }
          this.peer = null;
          this.roomCode = "";
          this.players = [];
          this.unregisterHostRoom();
          this.transitionToScreen('entry');
        }
      });
    }

    const btnClientExitGame = document.getElementById('btn-client-exit-game');
    if (btnClientExitGame) {
      btnClientExitGame.addEventListener('click', async () => {
        if (window.gameAudio) window.gameAudio.playTick();
        const conf = await this.showCustomConfirm("Oyundan ayrılıp ana menüye dönmek istediğinizden emin misiniz?", "Oyundan Ayrıl");
        if (conf) {
          this.sendToHost({ type: 'LEAVE_ROOM', name: this.myPlayerName });
          if (this.peer) {
            try { this.peer.destroy(); } catch(e) {}
          }
          this.transitionToScreen('entry');
        }
      });
    }

    // Client Rol Kartı Açma/Kapatma
    const clientCard = document.getElementById('client-role-card');
    if (clientCard) {
      clientCard.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        const wrapper = document.getElementById('client-role-card-wrapper');
        if (!wrapper) return;
        if (!wrapper.classList.contains('flipped')) {
          wrapper.classList.add('flipped');
          const msg = document.getElementById('client-ready-status-msg');
          if (msg) msg.innerText = 'Kartınız kapalı.';
        } else {
          wrapper.classList.remove('flipped');
          const msg = document.getElementById('client-ready-status-msg');
          if (msg) msg.innerText = 'Rol öğrenildi! Liderin oyunu başlatması bekleniyor...';
          this.sendToHost({ type: 'REVEAL_ACK', name: this.myPlayerName });
        }
      });
    }

    // Host Rol Kartı Açma/Kapatma (host-reveal ekranında)
    const hostCard = document.getElementById('host-role-card');
    if (hostCard) {
      hostCard.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        const wrapper = document.getElementById('host-role-card-wrapper');
        if (!wrapper) return;
        if (!wrapper.classList.contains('flipped')) {
          // Kart açılıyor → rolü göster
          wrapper.classList.add('flipped');
          // Host hazır say ve checklist güncelle
          const hostPlayer = this.players.find(p => p.name === this.myPlayerName);
          if (hostPlayer && !hostPlayer.ready) {
            hostPlayer.ready = true;
            this.hostUpdateRevealChecklist();
          }
        } else {
          // Kart kapanıyor
          wrapper.classList.remove('flipped');
        }
      });
    }

    // Client Kodu Panoya Kopyala
    const btnCopy = document.getElementById('btn-copy-code');
    if (btnCopy) {
      btnCopy.addEventListener('click', () => {
        const codeEl = document.getElementById('host-room-code-display');
        if (codeEl && navigator.clipboard) {
          navigator.clipboard.writeText(codeEl.innerText).then(() => {
            btnCopy.innerHTML = '<i class="fa-solid fa-check"></i> Kopyalandı!';
            setTimeout(() => { btnCopy.innerHTML = '<i class="fa-solid fa-copy"></i> Kopyala'; }, 1500);
          });
        }
      });
    }

    // Lobi Ses Seviyesi Slider
    const volSlider = document.getElementById('lobby-volume-slider');
    const volDisplay = document.getElementById('lobby-vol-display');
    if (volSlider) {
      volSlider.addEventListener('input', () => {
        const val = volSlider.value;
        if (volDisplay) volDisplay.textContent = val + '%';
        // Ses seviyesini tüm oyun seslerine uygula
        if (window.gameAudio) {
          try { window.gameAudio.setVolume(val / 100); } catch(e) {}
        }
        // Broadcast slice to all players
        this.sendToAllClients({ type: 'VOLUME_SET', value: val / 100 });
      });
    }

    // --- AYARLAR MODALI: SEKMELER (Oyun / Ekran / Ses) ---
    const settingsTabBtns = document.querySelectorAll('.settings-tab-btn');
    if (settingsTabBtns.length) {
      settingsTabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          if (window.gameAudio) window.gameAudio.playTick();
          settingsTabBtns.forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          document.querySelectorAll('.settings-tab-content').forEach(c => c.classList.remove('active'));
          const target = document.querySelector(`.settings-tab-content[data-tab-content="${btn.dataset.tab}"]`);
          if (target) target.classList.add('active');
        });
      });
    }

    // --- AYARLAR MODALI: SES EFEKTLERİ SEVİYESİ ---
    const sfxSlider = document.getElementById('settings-sfx-volume');
    const sfxValueLabel = document.getElementById('settings-sfx-volume-val');
    if (sfxSlider) {
      const savedSfx = localStorage.getItem('kostebek_sfxVolume');
      const initSfx = savedSfx !== null ? parseInt(savedSfx) : 80;
      sfxSlider.value = initSfx;
      if (sfxValueLabel) sfxValueLabel.innerText = initSfx + '%';
      if (window.gameAudio) window.gameAudio.setSfxVolume(initSfx / 100);
      sfxSlider.addEventListener('input', () => {
        const val = parseInt(sfxSlider.value);
        if (sfxValueLabel) sfxValueLabel.innerText = val + '%';
        if (window.gameAudio) window.gameAudio.setSfxVolume(val / 100);
        localStorage.setItem('kostebek_sfxVolume', val);
      });
      sfxSlider.addEventListener('change', () => {
        if (window.gameAudio) window.gameAudio.playTick();
      });
    }

    // --- AYARLAR MODALI: MÜZİK SEVİYESİ ---
    const musicSlider = document.getElementById('settings-music-volume');
    const musicValueLabel = document.getElementById('settings-music-volume-val');
    if (musicSlider) {
      const savedMusic = localStorage.getItem('kostebek_musicVolume');
      const initMusic = savedMusic !== null ? parseInt(savedMusic) : 40;
      musicSlider.value = initMusic;
      if (musicValueLabel) musicValueLabel.innerText = initMusic + '%';
      if (window.gameAudio) window.gameAudio.setMusicVolume(initMusic / 100);
      musicSlider.addEventListener('input', () => {
        const val = parseInt(musicSlider.value);
        if (musicValueLabel) musicValueLabel.innerText = val + '%';
        if (window.gameAudio) window.gameAudio.setMusicVolume(val / 100);
        localStorage.setItem('kostebek_musicVolume', val);
      });
    }

    // --- AYARLAR MODALI: MİKROFON / KONUŞMA HASSASİYETİ ---
    const micSensSlider = document.getElementById('settings-mic-sensitivity');
    const micSensValueLabel = document.getElementById('settings-mic-sensitivity-val');
    if (micSensSlider) {
      const savedSens = localStorage.getItem('kostebek_micSensitivity');
      const initSens = savedSens !== null ? parseInt(savedSens) : 70;
      micSensSlider.value = initSens;
      if (micSensValueLabel) micSensValueLabel.innerText = initSens + '%';
      if (window.voiceGate) window.voiceGate.setSensitivity(initSens);
      micSensSlider.addEventListener('input', () => {
        const val = parseInt(micSensSlider.value);
        if (micSensValueLabel) micSensValueLabel.innerText = val + '%';
        if (window.voiceGate) window.voiceGate.setSensitivity(val);
        localStorage.setItem('kostebek_micSensitivity', val);
      });
    }

    // --- SES TAMAMEN AÇ/KAPA (Sidebar Mute Düğmesi) ---
    if (this.btnToggleMute) {
      this.btnToggleMute.addEventListener('click', () => {
        const isMuted = window.gameAudio ? window.gameAudio.toggleMute() : false;
        this.btnToggleMute.innerHTML = isMuted
          ? '<i class="fa-solid fa-volume-xmark"></i>'
          : '<i class="fa-solid fa-volume-high"></i>';
        this.btnToggleMute.title = isMuted ? 'Sesi Aç' : 'Sesi Kapat';
      });
    }

    // --- AYARLAR MODALI: BOT ZORLUĞU ---
    const botDifficultySelect = document.getElementById('settings-bot-difficulty');
    if (botDifficultySelect) {
      const savedDiff = localStorage.getItem('kostebek_botDifficulty');
      if (savedDiff) {
        this.botDifficulty = savedDiff;
        botDifficultySelect.value = savedDiff;
      }
      botDifficultySelect.addEventListener('change', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        this.botDifficulty = botDifficultySelect.value;
        localStorage.setItem('kostebek_botDifficulty', this.botDifficulty);
      });
    }

    // --- AYARLAR MODALI: GERİ SAYIM TIKLAMASI ---
    const countdownSoundSelect = document.getElementById('settings-countdown-sound');
    if (countdownSoundSelect) {
      const savedCountdown = localStorage.getItem('kostebek_countdownSound');
      if (savedCountdown !== null) {
        this.countdownSoundEnabled = savedCountdown === 'true';
        countdownSoundSelect.value = savedCountdown;
      }
      countdownSoundSelect.addEventListener('change', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        this.countdownSoundEnabled = countdownSoundSelect.value === 'true';
        localStorage.setItem('kostebek_countdownSound', countdownSoundSelect.value);
      });
    }

    // --- AYARLAR MODALI: EKRANI UYANIK TUT (WAKE LOCK) ---
    const wakeLockSelect = document.getElementById('settings-wake-lock');
    if (wakeLockSelect) {
      const savedWakeLock = localStorage.getItem('kostebek_wakeLock');
      if (savedWakeLock !== null) {
        wakeLockSelect.value = savedWakeLock;
        if (savedWakeLock === 'true') this.enableWakeLock();
      }
      wakeLockSelect.addEventListener('change', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        localStorage.setItem('kostebek_wakeLock', wakeLockSelect.value);
        if (wakeLockSelect.value === 'true') {
          this.enableWakeLock();
        } else {
          this.disableWakeLock();
        }
      });
      // Sekme tekrar görünür olduğunda (telefon kilidi açıldığında) wake lock otomatik serbest
      // bırakılmış olabilir; kullanıcı ayarı hâlâ açıksa yeniden talep et.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && wakeLockSelect.value === 'true') {
          this.enableWakeLock();
        }
      });
    }

    // --- AYARLAR MODALI: ARAYÜZ BOYUTU (Erişilebilirlik) ---
    const uiScaleSelect = document.getElementById('settings-ui-scale');
    if (uiScaleSelect) {
      const scaleMap = { small: '92%', normal: '100%', large: '112%' };
      const savedScale = localStorage.getItem('kostebek_uiScale');
      const initScale = savedScale || 'normal';
      uiScaleSelect.value = initScale;
      document.documentElement.style.fontSize = scaleMap[initScale] || '100%';
      uiScaleSelect.addEventListener('change', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        document.documentElement.style.fontSize = scaleMap[uiScaleSelect.value] || '100%';
        localStorage.setItem('kostebek_uiScale', uiScaleSelect.value);
      });
    }

    // --- AYARLAR MODALI: AZALTILMIŞ HAREKET (Erişilebilirlik) ---
    const reduceMotionSelect = document.getElementById('settings-reduce-motion');
    if (reduceMotionSelect) {
      const savedMotion = localStorage.getItem('kostebek_reduceMotion');
      const initMotion = savedMotion || 'false';
      reduceMotionSelect.value = initMotion;
      document.body.classList.toggle('reduce-motion', initMotion === 'true');
      reduceMotionSelect.addEventListener('change', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        document.body.classList.toggle('reduce-motion', reduceMotionSelect.value === 'true');
        localStorage.setItem('kostebek_reduceMotion', reduceMotionSelect.value);
      });
    }

    // Co-Admin Client Oyunu Başlat
    const btnClientStart = document.getElementById('btn-client-start-game');
    if (btnClientStart) {
      btnClientStart.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        this.sendToHost({ type: 'CLIENT_REQUEST_START' });
      });
    }



    // Client Konuşma Sırası Dinleme Butonu
    const clientMicBtn = document.getElementById('btn-client-speech-toggle');
    if (clientMicBtn) {
      clientMicBtn.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        if (this.isListening) {
          if (this.recognition) this.recognition.stop();
        } else {
          if (this.recognition) {
            try { this.recognition.start(); } catch(e) { console.log(e); }
          } else {
            this.showCustomAlert('Tarayıcınızda ses tanıma desteklenmiyor!');
          }
        }
      });
    }

    // Host Konuşma Sırası Dinleme Butonu
    if (this.btnHostSpeechToggle) {
      this.btnHostSpeechToggle.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        if (this.isListening) {
          if (this.recognition) this.recognition.stop();
        } else {
          if (this.recognition) {
            try { this.recognition.start(); } catch(e) { console.log(e); }
          } else {
            this.showCustomAlert('Tarayıcınızda ses tanıma desteklenmiyor!');
          }
        }
      });
    }

    // --- SOHBET: Lider (Host) Sohbeti Temizleme Butonu ---
    // Hem lobide hem de oyun ekranında görünür (sadece host tarafında render edilir).
    // Basınca hem kendi ekranındaki tüm sohbet kutularını temizler hem de tüm oyunculara
    // CHAT_CLEAR yayınlar ki onların da sohbeti anında temizlensin.
    const btnsClearChat = document.querySelectorAll('.btn-clear-chat');
    btnsClearChat.forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        if (window.gameAudio) window.gameAudio.playTick();
        const conf = await this.showCustomConfirm("Sohbetteki tüm mesajlar herkes için silinecek. Onaylıyor musun?", "Sohbeti Temizle");
        if (!conf) return;
        this.clearChatBox();
        this.sendToAllClients({ type: 'CHAT_CLEAR' });
      });
    });

    // --- SOHBET (LOBİ + OYUN EKRANI — her ekranın kendi sohbet kutusu bulunur) ---
    const chatForms = document.querySelectorAll('.chat-box-form');
    chatForms.forEach(chatForm => {
      const chatInput = chatForm.querySelector('.chat-box-input');
      if (!chatInput) return;
      chatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const rawText = chatInput.value;
        if (!rawText || !rawText.trim()) return;

        // İstemci tarafında da hızlı ardışık gönderimi engelle (spam koruması)
        const now = Date.now();
        if (this._lastLocalChatTs && (now - this._lastLocalChatTs) < 1200) {
          return;
        }

        const sent = this.sendChatMessage(rawText);
        if (sent) {
          this._lastLocalChatTs = now;
          chatInput.value = '';
        }
      });
    });
  }



  // --- HOST MODU BAŞLATMA VE SINIF YÖNETİMİ ---

  setupHostMode(addBots = false, lobbyName = "") {
    this.role = 'host';
    document.getElementById('app-subtitle-mode').innerText = "Lobi Sahibi (Sunucu)";
    
    // Rastgele 4 haneli oda kodu oluştur
    const randCode = Math.random().toString(36).substring(2, 6).toUpperCase();
    this.roomCode = `KBK-${randCode}`;
    this.hostRoomCodeDisplay.innerText = this.roomCode;
    this.loadNotebook();
    this.clearChatBox();
    
    this.lobbyName = lobbyName || `${this.myPlayerName}'in Odası`;

    // PeerJS host oluştur
    this.initializeHostPeer();

    // Host oyuncu kendisini listeye ekler
    this.players = [];
    this.addPlayerToHostState({
      name: this.myPlayerName,
      isBot: false,
      connection: null,
      channel: 'local',
      photo: this.myProfile.photo
    });

    // Kayıt et ve heartbeat başlat
    this.registerHostRoom();
    this.hostHeartbeatInterval = setInterval(() => {
      this.registerHostRoom();
    }, 8000);

    // Kapatırken veya sayfa ayrılırken temizle
    window.addEventListener('beforeunload', () => {
      this.unregisterHostRoom();
    });

    this.transitionToScreen('host-lobby');

    // Lobi Görünürlüğü ve İsmi Girişlerini Güncelle & Dinle
    const lobbyNameInput = document.getElementById('settings-lobby-name');
    if (lobbyNameInput) {
      lobbyNameInput.value = this.lobbyName;
      lobbyNameInput.addEventListener('input', () => {
        const typedName = lobbyNameInput.value.trim();
        if (typedName && window.ProfanityFilter && window.ProfanityFilter.containsProfanity(typedName)) {
          // Uygunsuz ifade tespit edilirse eski (geçerli) isme geri döner ve kaydetmez
          lobbyNameInput.value = this.lobbyName;
          this.showCustomAlert('Lobi adında uygunsuz bir ifade tespit edildi. Lütfen başka bir isim seçin.');
          return;
        }
        this.lobbyName = typedName || `${this.myPlayerName}'in Odası`;
        this.registerHostRoom();
      });
    }

    const lobbyVisibilitySelect = document.getElementById('settings-lobby-visibility');
    if (lobbyVisibilitySelect) {
      lobbyVisibilitySelect.value = 'public';
      this.lobbyVisibility = 'public';
      lobbyVisibilitySelect.addEventListener('change', () => {
        this.lobbyVisibility = lobbyVisibilitySelect.value;
        if (this.lobbyVisibility === 'private') {
          this.unregisterHostRoom();
        } else {
          this.registerHostRoom();
        }
      });
    }



    if (addBots) {
      for (let i = 0; i < 4; i++) {
        const botName = this.botNames.shift();
        this.addPlayerToHostState({
          name: botName,
          isBot: true,
          connection: null,
          channel: 'bot'
        });
      }
      // Test modunda otomatik oyunu başlat
      setTimeout(() => {
        this.streamerSafeMode = false;
        this.startHostGameFlow();
      }, 600);
    }
  }

  initializeHostPeer() {
    // PeerJS sunucusuna bağlan
    try {
      this.peer = new Peer(this.roomCode.toLowerCase(), {
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' },
            { urls: 'stun:stun3.l.google.com:19302' },
            { urls: 'stun:stun4.l.google.com:19302' },
            { urls: 'stun:stun.stunprotocol.org:3478' },
            { urls: 'stun:stun.voip.blackberry.com:3478' },
            {
              urls: 'turn:openrelay.metered.ca:80',
              username: 'openrelayproject',
              credential: 'openrelayproject'
            },
            {
              urls: 'turn:openrelay.metered.ca:443',
              username: 'openrelayproject',
              credential: 'openrelayproject'
            },
            {
              urls: 'turn:openrelay.metered.ca:443?transport=tcp',
              username: 'openrelayproject',
              credential: 'openrelayproject'
            }
          ]
        }
      });
      
      this.peer.on('open', (id) => {
        console.log('Host PeerID oluşturuldu:', id);
        document.getElementById('connection-status-header').style.display = 'block';
      });

      this.peer.on('connection', (conn) => {
        console.log('Yeni oyuncu bağlanıyor:', conn.peer);
        
        const setupConnection = () => {
          console.log('Bağlantı dinleyicileri kuruluyor:', conn.peer);
          conn.on('data', (data) => {
            this.handleHostIncomingData(data, { type: 'webrtc', conn: conn });
          });
          conn.on('close', () => {
            console.log('Oyuncu bağlantısı kapandı:', conn.peer);
            const player = this.players.find(p => p.connection === conn);
            if (player) {
              this.hostMarkPlayerDisconnected(player.name);
            }
          });

          conn.on('error', (err) => {
            console.warn('Oyuncu bağlantı hatası:', conn.peer, err);
            const player = this.players.find(p => p.connection === conn);
            if (player) {
              this.hostMarkPlayerDisconnected(player.name);
            }
          });
        };

        if (conn.open) {
          setupConnection();
        } else {
          conn.on('open', setupConnection);
        }
      });

      this.peer.on('error', (err) => {
        console.warn('PeerJS Host Hatası (Yerel moda geçiliyor):', err);
      });
    } catch(e) {
      console.warn("PeerJS başlatma hatası:", e);
    }
  }

  addPlayerToHostState(playerData) {
    if (this.players.some(p => p.name.toLowerCase() === playerData.name.toLowerCase())) {
      return;
    }

    this.players.push({
      name: playerData.name,
      score: 0,
      role: "",
      isMole: false,
      forbiddenWords: [],
      busted: false,
      immune: false,
      pointsThisRound: 0,
      speechWordCount: 0,
      accentPenalty: null,
      isBot: playerData.isBot || false,
      connection: playerData.connection || null,
      channel: playerData.channel || 'local',
      photo: playerData.photo || null,
      ready: false, // Kartı açtı mı
      vote: -1, // Oylama hedefi
      isAdmin: false,
      isMuted: false,
      connected: true // Bağlantısı hâlâ açık mı (host ve local oyuncu için her zaman true)
    });

    this.hostUpdatePlayersList();
    this.hostBroadcastPlayersList();
  }

  hostUpdatePlayersList() {
    this.hostPlayersListBox.innerHTML = "";
    // Bağlantısı kopmuş/ayrılmış oyuncular listede ve sayaçta gösterilmez
    const visiblePlayers = this.players.filter(p => p.connected !== false);
    document.getElementById('host-player-count').innerText = visiblePlayers.length;

    // Sunucuya lobi durumunu ve oyuncu sayısını bildir
    this.registerHostRoom();

    if (visiblePlayers.length === 0) {
      this.hostPlayersListBox.innerHTML = '<div class="hl-empty"><i class="fa-solid fa-hourglass-half"></i><br>Oyuncular bekleniyor...</div>';
    } else {
      visiblePlayers.forEach(player => {
        const row = document.createElement('div');
        row.className = 'hl-player-row';
        row.style.position = 'relative';

        let typeLabel = 'Yayıncı';
        let avatarClass = 'hl-avatar';
        if (player.isBot) {
          typeLabel = 'Bot';
        } else if (player.channel === 'webrtc' || player.channel === 'broadcast') {
          typeLabel = 'Oyuncu';
        }

        const isNotHost = player.name !== this.myPlayerName;

        row.innerHTML = `
          <div class="${avatarClass}">${this.avatarHtml(player)}</div>
          <div style="display:flex; flex-direction:column; flex:1;">
            <span class="hl-player-name">${player.name}</span>
            <span class="hl-player-type" style="font-size:0.75rem; color:var(--text-muted);">
              ${player.isAdmin ? '<i class="fa-solid fa-crown text-gold"></i> Yönetici | ' : ''}
              ${player.isMuted ? '<i class="fa-solid fa-volume-xmark text-red"></i> Susturulmuş | ' : ''}
              ${typeLabel}
            </span>
          </div>
          ${isNotHost ? `
            <div class="hl-player-actions-container">
              <button class="hl-player-actions-trigger" title="Yönet"><i class="fa-solid fa-ellipsis-vertical"></i></button>
              <div class="hl-player-actions-dropdown">
                <button class="hl-action-item cmd-make-admin" data-name="${player.name}">
                  <i class="fa-solid fa-crown text-gold"></i> ${player.isAdmin ? 'Yöneticiliği Al' : 'Yönetici Yap'}
                </button>
                <button class="hl-action-item cmd-mute" data-name="${player.name}">
                  <i class="fa-solid ${player.isMuted ? 'fa-volume-high text-green' : 'fa-volume-xmark text-pink'}"></i> ${player.isMuted ? 'Sesi Aç' : 'Sustur'}
                </button>
                <button class="hl-action-item cmd-kick" data-name="${player.name}">
                  <i class="fa-solid fa-user-slash text-red"></i> Odadan At
                </button>
              </div>
            </div>
          ` : ''}
        `;

        if (isNotHost) {
          const triggerBtn = row.querySelector('.hl-player-actions-trigger');
          const dropdown = row.querySelector('.hl-player-actions-dropdown');
          
          if (triggerBtn && dropdown) {
            triggerBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              // Close all other dropdowns
              document.querySelectorAll('.hl-player-actions-dropdown').forEach(d => {
                if (d !== dropdown) d.classList.remove('active');
              });
              dropdown.classList.toggle('active');
            });
          }

          // Yönetici yap butonu
          const adminBtn = row.querySelector('.cmd-make-admin');
          if (adminBtn) {
            adminBtn.addEventListener('click', () => {
              if (player.isBot) {
                this.showCustomAlert('Botlar yönetici yapılamaz!');
                return;
              }
              player.isAdmin = !player.isAdmin;
              this.hostUpdatePlayersList();
              this.hostBroadcastPlayersList();
            });
          }

          // Sustur butonu
          const muteBtn = row.querySelector('.cmd-mute');
          if (muteBtn) {
            muteBtn.addEventListener('click', () => {
              player.isMuted = !player.isMuted;
              this.hostUpdatePlayersList();
              this.hostBroadcastPlayersList();
            });
          }

          // At butonu
          const kickBtn = row.querySelector('.cmd-kick');
          if (kickBtn) {
            kickBtn.addEventListener('click', () => {
              this.players = this.players.filter(p => p.name !== player.name);
              // Connection close
              if (player.connection) {
                try {
                  player.connection.send({ type: 'KICKED' });
                  player.connection.close();
                } catch(e) {}
              }
              this.hostUpdatePlayersList();
              this.hostBroadcastPlayersList();
            });
          }
        }

        this.hostPlayersListBox.appendChild(row);
      });
    }

    // Lider tablosunu da güncelle
    this.updateLobbyLeaderboard();

    // Oyunu başlatma butonu durumu kontrolü
    this.btnHostStartGame.disabled = visiblePlayers.length < 2;
  }

  // Bir oyuncunun bağlantısı koptuğunda (WebRTC kapanması) veya kendi isteğiyle
  // ayrıldığında (LEAVE_ROOM mesajı, sekme kapatma) çağrılır. Oyuncuyu "bağlı değil"
  // olarak işaretler, host + tüm client ekranlarındaki listeleri günceller ve
  // eğer o anda konuşma sırası o oyuncudaysa sırayı otomatik olarak bir sonrakine geçirir.
  hostMarkPlayerDisconnected(name) {
    if (this.role !== 'host') return;
    const player = this.players.find(p => p.name === name);
    if (!player || player.connected === false) return;

    player.connected = false;
    console.log(`Oyuncu ayrıldı/koptu: ${name}`);

    // Lobi aşamasındaysak oyuncuyu tamamen listeden kaldırabiliriz (henüz rol/oy verisi yok)
    if (this.currentScreen === 'host-lobby') {
      this.players = this.players.filter(p => p.name !== name);
    } else if (this.currentScreen === 'host-game' && this.currentSpeakerIdx !== -1 && this.speakingQueue.length) {
      // Oyun ekranındaysak: eğer ayrılan kişi tam o an konuşuyorsa sırayı otomatik geçir
      const speakerRealIdx = this.speakingQueue[this.currentSpeakerIdx];
      if (this.players[speakerRealIdx] === player) {
        this.hostEndCurrentSpeakerTurn();
      }
    }

    this.hostUpdatePlayersList();
    this.hostBroadcastPlayersList();
    if (this.currentScreen === 'host-game') {
      this.hostUpdateQueueDisplay();
    }
    if (this.currentScreen === 'host-voting') {
      this.hostUpdateVotingWaitStatus();
      this.hostCalculateVotingResults();
    }
    this.updateSidebarScores();
  }

  updateLobbyLeaderboard() {
    // Hem host lobisindeki hem de oyuncu (client) lobisindeki lider tablosunu günceller
    this.renderLobbyLeaderboardInto('lobby-leaderboard-list');
    this.renderLobbyLeaderboardInto('client-lobby-leaderboard-list');
  }

  renderLobbyLeaderboardInto(elementId) {
    const el = document.getElementById(elementId);
    if (!el) return;

    const sorted = [...this.players]
      .filter(p => typeof p.score === 'number' && p.connected !== false)
      .sort((a, b) => b.score - a.score);

    if (sorted.length === 0 || sorted.every(p => p.score === 0)) {
      el.innerHTML = '<div class="lobby-lb-empty"><i class="fa-solid fa-chart-simple"></i><br>Oyun başlayınca<br>puanlar burada görünür</div>';
      return;
    }

    el.innerHTML = sorted.map((p, i) => `
      <div class="lobby-lb-row">
        <span class="lb-rank">${i + 1}</span>
        <span class="lb-name">${p.name}</span>
        <span class="lb-score">${p.score} pt</span>
      </div>
    `).join('');
  }

  transitionToScreen(screenId) {
    const overlay = document.getElementById('screen-transition-overlay');
    if (overlay) {
      overlay.classList.add('active');
      setTimeout(() => {
        this.executeScreenChange(screenId);
        setTimeout(() => {
          overlay.classList.remove('active');
        }, 150);
      }, 350);
    } else {
      this.executeScreenChange(screenId);
    }
  }

  executeScreenChange(screenId) {
    // Tüm ekranları kapat
    Object.keys(this.screens).forEach(key => {
      if (this.screens[key]) {
        this.screens[key].classList.remove('active');
      }
    });
    // Hedef ekranı aç
    if (this.screens[screenId]) {
      this.screens[screenId].classList.add('active');
    }
    this.currentScreen = screenId;

    // Mini kontrol çubuğu gösterim kontrolü (sadece oyun ekranlarında göster)
    const inGameScreens = ['host-game', 'client-game', 'host-reveal', 'client-reveal', 'host-wheel', 'client-wheel', 'host-break', 'client-break', 'host-voting', 'client-voting', 'host-lobby', 'client-lobby'];
    if (inGameScreens.includes(screenId)) {
      if (this.quickbarFixed) this.quickbarFixed.style.display = 'flex';
      this.updateSidebarScores();
    } else {
      if (this.quickbarFixed) this.quickbarFixed.style.display = 'none';
    }

    // Not Defteri: "Köstebeği Avlama" fazının yanı sıra konuşma turlarında da açılabilir —
    // oyuncular konuşurken hakkında not alıp, sonraki oylamada bu notları argüman olarak kullanabilirler.
    const notebookScreens = ['host-game', 'client-game', 'host-break', 'client-break', 'host-voting', 'client-voting'];
    if (this.btnOpenNotebook) {
      this.btnOpenNotebook.style.display = notebookScreens.includes(screenId) ? 'flex' : 'none';
    }

    // Lobi ve host ekranlarında çift scrollbar oluşmasını engellemek için body scrollunu kilitle
    const hostScreens = ['host-lobby', 'host-reveal', 'host-game', 'host-wheel', 'host-break', 'host-voting', 'host-gameover'];
    if (hostScreens.includes(screenId)) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
  }

  // --- SAMO TANITIM EKRANI (Yapımcılar butonuna basınca oynayan MP4 intro) ---

  showSamoIntro() {
    const overlay = document.getElementById('samo-intro-overlay');
    const video = document.getElementById('samo-intro-video');

    if (!overlay || !video) return;

    this._samoIntroFinished = false;
    overlay.classList.add('active');

    // Videoyu başa sar ve oynat
    try {
      video.currentTime = 0;
      const playPromise = video.play();
      if (playPromise && playPromise.catch) {
        playPromise.catch(err => console.warn('SAMO intro videosu otomatik oynatılamadı:', err));
      }
    } catch (e) {
      console.warn('SAMO intro videosu oynatma hatası:', e);
    }

    // Video biterse introyu otomatik kapat
    video.onended = () => {
      this.finishSamoIntro();
    };
  }

  finishSamoIntro() {
    if (this._samoIntroFinished) return;
    this._samoIntroFinished = true;

    const overlay = document.getElementById('samo-intro-overlay');
    const video = document.getElementById('samo-intro-video');

    if (video) {
      video.pause();
      video.currentTime = 0;
    }
    if (overlay) overlay.classList.remove('active');
  }

  showCustomAlert(message, title = "Uyarı") {
    return new Promise((resolve) => {
      const dialog = document.getElementById('custom-dialog');
      const dTitle = document.getElementById('custom-dialog-title');
      const dMsg = document.getElementById('custom-dialog-message');
      const dActions = document.getElementById('custom-dialog-actions');
      
      if (!dialog || !dTitle || !dMsg || !dActions) {
        alert(message);
        resolve(true);
        return;
      }
      
      dTitle.innerHTML = `<i class="fa-solid fa-circle-exclamation text-pink"></i> ${title}`;
      dMsg.innerText = message;
      dActions.innerHTML = `<button class="btn btn-action" style="padding: 0.55rem 1.4rem; font-size: 0.88rem;">Tamam</button>`;
      
      dialog.classList.add('active');
      
      const btnOk = dActions.querySelector('button');
      btnOk.addEventListener('click', () => {
        dialog.classList.remove('active');
        resolve(true);
      }, { once: true });
    });
  }

  showCustomConfirm(message, title = "Onay") {
    return new Promise((resolve) => {
      const dialog = document.getElementById('custom-dialog');
      const dTitle = document.getElementById('custom-dialog-title');
      const dMsg = document.getElementById('custom-dialog-message');
      const dActions = document.getElementById('custom-dialog-actions');
      
      if (!dialog || !dTitle || !dMsg || !dActions) {
        const res = confirm(message);
        resolve(res);
        return;
      }
      
      dTitle.innerHTML = `<i class="fa-solid fa-circle-question text-pink"></i> ${title}`;
      dMsg.innerText = message;
      dActions.innerHTML = `
        <button class="btn btn-secondary btn-cancel" style="padding: 0.55rem 1.2rem; font-size: 0.88rem; background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.12); color: #cbd5e1;">İptal</button>
        <button class="btn btn-action btn-confirm" style="padding: 0.55rem 1.4rem; font-size: 0.88rem; background: var(--pink-accent);">Onayla</button>
      `;
      
      dialog.classList.add('active');
      
      const btnCancel = dActions.querySelector('.btn-cancel');
      const btnConfirm = dActions.querySelector('.btn-confirm');
      
      btnCancel.addEventListener('click', () => {
        dialog.classList.remove('active');
        resolve(false);
      }, { once: true });
      
      btnConfirm.addEventListener('click', () => {
        dialog.classList.remove('active');
        resolve(true);
      }, { once: true });
    });
  }

  // --- EKRANI UYANIK TUTMA (WAKE LOCK API) ---
  async enableWakeLock() {
    if (!('wakeLock' in navigator)) {
      console.warn('Bu tarayıcı Wake Lock API desteklemiyor, ekran zaman aşımıyla kararabilir.');
      return;
    }
    try {
      if (this.wakeLockSentinel) return; // zaten aktif
      this.wakeLockSentinel = await navigator.wakeLock.request('screen');
      this.wakeLockSentinel.addEventListener('release', () => {
        this.wakeLockSentinel = null;
      });
    } catch (e) {
      console.warn('Wake Lock alınamadı:', e);
      this.wakeLockSentinel = null;
    }
  }

  disableWakeLock() {
    if (this.wakeLockSentinel) {
      try { this.wakeLockSentinel.release(); } catch (e) {}
      this.wakeLockSentinel = null;
    }
  }

  async populateAudioDevices() {
    // Host Rolleri Görsün mü ayarını mevcut durumla senkronize et
    const hostSeesRolesLiveSelect = document.getElementById('settings-host-sees-roles');
    if (hostSeesRolesLiveSelect) {
      hostSeesRolesLiveSelect.value = this.hostSeesRoles ? 'true' : 'false';
    }

    const inputSelect = document.getElementById('settings-audio-input');
    const outputSelect = document.getElementById('settings-audio-output');
    if (!inputSelect || !outputSelect) return;

    try {
      // Mikrofon iznini SADECE İLK AÇILIŞTA bir kez iste. Ayarlar modalı tekrar
      // tekrar açılsa/kapansa da (lobi, oyun içi, ana menü vs.) tarayıcı her
      // seferinde izin penceresi göstermesin diye bayrak ile tekrar istemeyi engelliyoruz.
      if (!this._micPermissionAttempted) {
        this._micPermissionAttempted = true;
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach(track => track.stop());
          this._micPermissionGranted = true;
        } catch (err) {
          this._micPermissionGranted = false;
          console.warn("Mikrofon izni alınamadı (cihaz isimleri boş gelebilir):", err);
        }
      }

      const devices = await navigator.mediaDevices.enumerateDevices();
      inputSelect.innerHTML = "";
      outputSelect.innerHTML = "";

      let inputsCount = 0;
      let outputsCount = 0;

      // Kayıtlı cihazları getir
      this.selectedAudioInputId = localStorage.getItem('selectedAudioInputId') || '';
      this.selectedAudioOutputId = localStorage.getItem('selectedAudioOutputId') || '';

      devices.forEach(device => {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.text = device.label || `${device.kind === 'audioinput' ? 'Mikrofon' : 'Hoparlör'} (${device.deviceId.slice(0, 5)})`;

        if (device.kind === 'audioinput') {
          if (device.deviceId === this.selectedAudioInputId) option.selected = true;
          inputSelect.appendChild(option);
          inputsCount++;
        } else if (device.kind === 'audiooutput') {
          if (device.deviceId === this.selectedAudioOutputId) option.selected = true;
          outputSelect.appendChild(option);
          outputsCount++;
        }
      });

      if (inputsCount === 0) {
        inputSelect.innerHTML = `<option value="">Varsayılan Mikrofon</option>`;
      }
      if (outputsCount === 0) {
        outputSelect.innerHTML = `<option value="">Varsayılan Kulaklık/Hoparlör</option>`;
      }

    } catch (e) {
      console.error("Cihaz listeleme hatası:", e);
    }
  }

  async applyMicrophoneDevice(deviceId) {
    if (!deviceId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId } }
      });
      stream.getTracks().forEach(track => track.stop());
      this.selectedAudioInputId = deviceId;
      localStorage.setItem('selectedAudioInputId', deviceId);
    } catch(e) {
      console.error("Mikrofon değiştirilemedi:", e);
    }
  }

  applyAudioOutputDevice(deviceId) {
    if (!deviceId) return;
    this.selectedAudioOutputId = deviceId;
    localStorage.setItem('selectedAudioOutputId', deviceId);
    if (window.gameAudio && typeof window.gameAudio.setAudioOutputDevice === 'function') {
      window.gameAudio.setAudioOutputDevice(deviceId);
    }
  }

  updateSidebarScores() {
    const sortedPlayers = [...this.players]
      .map((p, idx) => ({ ...p, originalIndex: idx }))
      .filter(p => p.connected !== false)
      .sort((a, b) => b.score - a.score);

    // Mini kontrol çubuğunda kendi rolünü göster (sadece bende)
    const myRoleBadge = document.getElementById('my-role-badge-sidebar');
    if (myRoleBadge) {
      const me = this.players.find(p => p.name === this.myPlayerName);
      if (me && me.role) {
        myRoleBadge.style.display = 'block';
        myRoleBadge.innerText = `Rolün: ${me.role}`;
        myRoleBadge.style.color = me.role === 'Köstebek' ? 'var(--red)' : 'var(--neon)';
      } else {
        myRoleBadge.style.display = 'none';
      }
    }

    // Oyun içi 3. kolondaki Canlı Sıralama panelini güncelle (Host ekranı)
    const leaderboardRowsHtml = sortedPlayers.map((player, rank) => {
      return `
        <div class="hl-lb-row" style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); padding: 0.6rem 0.8rem; border-radius: 10px; display: flex; align-items: center; gap: 0.6rem;">
          <span style="font-weight: 800; color: ${rank === 0 ? 'var(--gold)' : 'var(--text-muted)'}; font-size: 0.95rem;">#${rank + 1}</span>
          <div class="hl-avatar" style="width: 26px; height: 26px; font-size: 0.8rem; line-height: 26px; text-align: center; border-radius: 50%; background: linear-gradient(135deg, var(--pink-accent), var(--pink-dark)); color: white; font-weight: bold; overflow:hidden;">${this.avatarHtml(player)}</div>
          <span style="font-weight: 600; font-size: 0.88rem; color: white;">
            ${player.name}${player.name === this.myPlayerName ? ' (Sen)' : ''}
            ${player.busted ? '☠️' : ''}
          </span>
          <span style="margin-left: auto; font-weight: 800; color: var(--pink-light); font-size: 0.85rem;">${player.score || 0} Puan</span>
        </div>
      `;
    }).join('');

    const gameLb = document.getElementById('game-leaderboard-list');
    if (gameLb) gameLb.innerHTML = leaderboardRowsHtml;

    // Aynı panel client ekranında da (host ile birebir aynı görünüm)
    const clientGameLb = document.getElementById('client-game-leaderboard-list');
    if (clientGameLb) clientGameLb.innerHTML = leaderboardRowsHtml;
  }

  // Host'un bu oyuncunun rolünü görüp göremeyeceğini belirler:
  // Host'un kendi rolü her zaman görünür (kendi kartını zaten biliyor).
  // Botlar DAHİL diğer tüm oyuncuların rolleri, "Host Rolleri Görsün mü?" ayarı
  // açık olmadıkça asla gösterilmez — aksi halde oyunun amacı (köstebeği bulma) kalmaz.
  canHostSeeRole(speaker) {
    if (!speaker) return false;
    return speaker.name === this.myPlayerName || this.hostSeesRoles === true;
  }

  hostRefreshSpeakerRoleDisplay() {
    if (this.currentSpeakerIdx === -1 || !this.speakingQueue.length) return;
    const speakerRealIdx = this.speakingQueue[this.currentSpeakerIdx];
    const speaker = this.players[speakerRealIdx];
    if (!speaker) return;

    const canSee = this.canHostSeeRole(speaker);

    const roleText = document.getElementById('host-speaker-role-text');
    const roleBadge = document.getElementById('host-speaker-role-badge');
    if (roleText) {
      roleText.classList.remove('blurred');
      if (canSee) {
        if (roleBadge) roleBadge.classList.remove('role-hidden');
        if (speaker.isMole) {
          roleText.innerHTML = "Köstebek";
          roleText.style.color = "var(--red)";
        } else {
          roleText.innerHTML = speaker.role;
          roleText.style.color = "var(--neon)";
        }
      } else {
        // Rol tamamen gizli: kutucuk siyah, içinde sadece bir yıldız ikonu görünür.
        if (roleBadge) roleBadge.classList.add('role-hidden');
        roleText.innerHTML = '<i class="fa-solid fa-star"></i>';
        roleText.style.color = "";
      }
    }

    if (roleBadge && roleText) {
      if (canSee) {
        roleBadge.style.cursor = 'pointer';
        roleBadge.onclick = () => roleText.classList.toggle('blurred');
      } else {
        roleBadge.style.cursor = 'default';
        roleBadge.onclick = null;
      }
    }

    // Yasaklı kelime paneli aynı görünürlük kuralına tabi
    const forbiddenPanel = document.getElementById('host-speaker-forbidden-list');
    const forbiddenBox = document.getElementById('host-forbidden-words-panel');
    if (forbiddenPanel && forbiddenBox) {
      forbiddenPanel.innerHTML = "";

      const toggleWordsBtn = document.getElementById('btn-host-toggle-words');
      if (toggleWordsBtn) {
        const eyeIcon = toggleWordsBtn.querySelector('i');
        if (eyeIcon) eyeIcon.className = "fa-solid fa-eye-slash";
      }

      if (speaker.forbiddenWords && speaker.forbiddenWords.length > 0 && canSee) {
        speaker.forbiddenWords.forEach(word => {
          const tag = document.createElement('span');
          tag.className = "forbidden-word-tag";
          tag.innerText = word;
          tag.onclick = () => tag.classList.toggle('blurred');
          forbiddenPanel.appendChild(tag);
        });
        forbiddenBox.style.display = 'block';
      } else {
        forbiddenBox.style.display = 'none';
      }
    }
  }

  // --- NOT DEFTERİ (NOTEBOOK) ---

  openNotebook() {
    if (window.gameAudio) window.gameAudio.playSelect();
    const modal = document.getElementById('modal-notebook');
    if (!modal) return;

    const others = this.players.filter(p => p.name !== this.myPlayerName);
    this.notebookPlayers = others.length > 0 ? others : this.players;

    if (this.notebookPageIndex == null || this.notebookPageIndex >= this.notebookPlayers.length) {
      this.notebookPageIndex = 0;
    }

    this.renderNotebookTabs();
    this.renderNotebookPage();
    modal.classList.add('active');
  }

  renderNotebookTabs() {
    const tabsBox = document.getElementById('notebook-tabs');
    if (!tabsBox) return;
    tabsBox.innerHTML = "";

    if (!this.notebookPlayers || this.notebookPlayers.length === 0) return;

    this.notebookPlayers.forEach((player, idx) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'notebook-tab' + (idx === this.notebookPageIndex ? ' active' : '');
      tab.innerHTML = `
        <span class="hl-avatar" style="overflow:hidden;">${this.avatarHtml(player)}</span>
        <span>${player.name}</span>
      `;
      tab.addEventListener('click', () => {
        if (idx === this.notebookPageIndex) return;
        this.saveCurrentNotebookPage();
        this.notebookPageIndex = idx;
        if (window.gameAudio) window.gameAudio.playTick();
        this.renderNotebookTabs();
        this.renderNotebookPage();
      });
      tabsBox.appendChild(tab);
    });
  }

  renderNotebookPage() {
    const pageBox = document.getElementById('notebook-page');
    const nameEl = document.getElementById('notebook-page-name');
    const avatarEl = document.getElementById('notebook-page-avatar');
    const textarea = document.getElementById('notebook-page-textarea');
    const indicator = document.getElementById('notebook-page-indicator');
    const navBox = document.getElementById('notebook-page-nav');

    if (!this.notebookPlayers || this.notebookPlayers.length === 0) {
      if (pageBox) {
        pageBox.innerHTML = '<p class="notebook-empty-state"><i class="fa-solid fa-ghost"></i><br>Henüz not alacağın bir oyuncu yok.</p>';
      }
      if (navBox) navBox.style.display = 'none';
      return;
    }

    // Sayfa yeniden oluşturulduysa (boş durumdan geri dönüldüyse) elemanları tazele
    if (!textarea) return;

    const player = this.notebookPlayers[this.notebookPageIndex];
    if (!player) return;

    nameEl.innerText = player.name;
    avatarEl.innerHTML = this.avatarHtml(player);
    textarea.value = this.playerNotes[player.name] || '';
    indicator.innerText = `${this.notebookPageIndex + 1} / ${this.notebookPlayers.length}`;
    if (navBox) navBox.style.display = this.notebookPlayers.length > 1 ? 'flex' : 'none';

    textarea.oninput = () => {
      this.playerNotes[player.name] = textarea.value;
      this.saveNotebook();
    };
  }

  saveCurrentNotebookPage() {
    if (!this.notebookPlayers || this.notebookPlayers.length === 0) return;
    const player = this.notebookPlayers[this.notebookPageIndex];
    const textarea = document.getElementById('notebook-page-textarea');
    if (player && textarea) {
      this.playerNotes[player.name] = textarea.value;
      this.saveNotebook();
    }
  }

  notebookGoToPage(delta) {
    if (!this.notebookPlayers || this.notebookPlayers.length === 0) return;
    this.saveCurrentNotebookPage();
    const count = this.notebookPlayers.length;
    this.notebookPageIndex = (this.notebookPageIndex + delta + count) % count;
    if (window.gameAudio) window.gameAudio.playTick();
    this.renderNotebookTabs();
    this.renderNotebookPage();
  }

  saveNotebook() {
    try {
      localStorage.setItem('kostebek_notebook_' + this.roomCode, JSON.stringify(this.playerNotes));
    } catch(e) { console.warn("Not defteri kaydedilemedi:", e); }
  }

  loadNotebook() {
    try {
      const raw = localStorage.getItem('kostebek_notebook_' + this.roomCode);
      this.playerNotes = raw ? JSON.parse(raw) : {};
    } catch(e) {
      this.playerNotes = {};
    }
  }

  checkForbiddenWords(transcript) {
    if (this.currentSpeakerIdx === -1 || !this.speakingQueue.length) return;
    const speakerRealIdx = this.speakingQueue[this.currentSpeakerIdx];
    const speaker = this.players[speakerRealIdx];
    if (!speaker || speaker.busted || speaker.isMole) return;

    const clean = transcript.toLowerCase();
    for (const word of (speaker.forbiddenWords || [])) {
      if (clean.includes(word.toLowerCase())) {
        this.triggerBusted(speaker, word);
        break;
      }
    }
  }

  // --- PROFİL (FOTOĞRAF + İSİM) ---

  loadProfile() {
    try {
      const raw = localStorage.getItem('kostebek_profile');
      if (raw) {
        const parsed = JSON.parse(raw);
        return { name: parsed.name || '', photo: parsed.photo || null };
      }
    } catch (e) {
      console.warn('Profil okunamadı:', e);
    }
    return { name: '', photo: null };
  }

  saveProfileToStorage() {
    try {
      localStorage.setItem('kostebek_profile', JSON.stringify(this.myProfile));
    } catch (e) {
      console.warn('Profil kaydedilemedi:', e);
    }
  }

  openProfileModal() {
    const modal = document.getElementById('modal-profile');
    if (!modal) return;

    this._pendingProfilePhoto = undefined; // henüz değişiklik yok

    const nameInput = document.getElementById('profile-name-input');
    if (nameInput) nameInput.value = this.myProfile.name || '';

    this.renderProfileAvatarPreview(this.myProfile.photo);
    modal.classList.add('active');
  }

  renderProfileAvatarPreview(photo) {
    const img = document.getElementById('profile-avatar-preview');
    const placeholder = document.getElementById('profile-avatar-placeholder');
    const btnRemove = document.getElementById('btn-profile-remove-photo');

    if (photo) {
      if (img) { img.src = photo; img.style.display = 'block'; }
      if (placeholder) placeholder.style.display = 'none';
      if (btnRemove) btnRemove.style.display = 'inline-flex';
    } else {
      if (img) { img.style.display = 'none'; img.src = ''; }
      if (placeholder) placeholder.style.display = 'block';
      if (btnRemove) btnRemove.style.display = 'none';
    }
  }

  // Seçilen fotoğrafı kare bir kutuya sığdırıp küçük bir JPEG'e sıkıştırır
  // (P2P üzerinden diğer oyunculara gönderileceği için dosya boyutu küçük tutulur).
  processProfilePhotoFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const size = 220;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');

          // Ortadan kırpıp kareye sığdır
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // Bir oyuncu için avatar HTML'i üretir: fotoğrafı varsa <img>, yoksa isminin baş harfi
  avatarHtml(player) {
    if (player && player.photo) {
      return `<img src="${player.photo}" alt="${player.name}">`;
    }
    return player && player.name ? player.name.charAt(0).toUpperCase() : '?';
  }

  // --- CLIENT MODU BAŞLATMA VE SINIF YÖNETİMİ ---

  setupClientMode(code) {
    this.role = 'client';
    
    // KBK- prefix girilmişse temizle
    let cleanCode = code.trim().toUpperCase();
    if (cleanCode.startsWith('KBK-')) {
      cleanCode = cleanCode.substring(4);
    }
    
    this.roomCode = `KBK-${cleanCode}`;
    this.clientRoomCodeDisplay.innerText = this.roomCode;
    this.loadNotebook();
    this.clearChatBox();
    
    document.getElementById('app-subtitle-mode').innerText = `Oyuncu: ${this.myPlayerName}`;

    // Sekme kapatılır/yenilenirse host'a ayrıldığımızı bildirmeye çalış
    if (!this._leaveNotifyBound) {
      this._leaveNotifyBound = true;
      window.addEventListener('beforeunload', () => {
        if (this.role === 'client') {
          this.sendToHost({ type: 'LEAVE_ROOM', name: this.myPlayerName });
        }
      });
    }

    // PeerJS client oluştur
    this.initializeClientPeer();

    // BroadcastChannel üzerinden de lobiye katılma isteği gönder (Yerel testte anında bağlanır)
    this.bc.postMessage({
      type: 'JOIN_REQUEST',
      name: this.myPlayerName,
      channel: 'broadcast',
      photo: this.myProfile.photo
    });

    this.transitionToScreen('client-lobby');
  }

  initializeClientPeer() {
    try {
      this.peer = new Peer(undefined, {
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' },
            { urls: 'stun:stun3.l.google.com:19302' },
            { urls: 'stun:stun4.l.google.com:19302' },
            { urls: 'stun:stun.stunprotocol.org:3478' },
            { urls: 'stun:stun.voip.blackberry.com:3478' },
            {
              urls: 'turn:openrelay.metered.ca:80',
              username: 'openrelayproject',
              credential: 'openrelayproject'
            },
            {
              urls: 'turn:openrelay.metered.ca:443',
              username: 'openrelayproject',
              credential: 'openrelayproject'
            },
            {
              urls: 'turn:openrelay.metered.ca:443?transport=tcp',
              username: 'openrelayproject',
              credential: 'openrelayproject'
            }
          ]
        }
      }); // Rastgele peerID al
      
      this.peer.on('open', (id) => {
        console.log('Client PeerID oluşturuldu:', id);
        
        // Host'a bağlanmayı dene
        this.connToHost = this.peer.connect(this.roomCode.toLowerCase());
        
        this.connToHost.on('open', () => {
          console.log('Host ile WebRTC bağlantısı kuruldu!');
          document.getElementById('connection-status-header').style.display = 'block';

          // Giriş bilgilerini gönder
          this.connToHost.send({
            type: 'JOIN_REQUEST',
            name: this.myPlayerName,
            channel: 'webrtc',
            photo: this.myProfile.photo
          });
        });

        this.connToHost.on('data', (data) => {
          this.handleClientIncomingData(data);
        });

        this.connToHost.on('close', () => {
          console.log('Host bağlantısı koptu.');
          document.getElementById('connection-status-header').style.display = 'none';
        });
      });

      this.peer.on('error', (err) => {
        console.warn('PeerJS Client Hatası:', err);
      });
    } catch(e) {
      console.warn("PeerJS client başlatma hatası:", e);
    }
  }

  // --- MULTIPLAYER VERİ YÖNLENDİRME (ROUTING) ---

  // Host: Client'lardan veya BroadcastChannel'dan veri alır
  handleHostIncomingData(data, sender) {
    switch (data.type) {
      case 'JOIN_REQUEST':
        console.log(`Katılma İsteği: ${data.name} (Kanal: ${data.channel})`);

        // Host tarafında da isim kontrolü (istemci tarafındaki filtre atlatılırsa diye)
        if (window.ProfanityFilter && window.ProfanityFilter.containsProfanity(data.name)) {
          console.warn(`Reddedildi (uygunsuz isim): ${data.name}`);
          const rejectMsg = { type: 'KICKED', reason: 'Uygunsuz kullanıcı adı tespit edildi.' };
          if (sender.type === 'webrtc' && sender.conn) {
            try { sender.conn.send(rejectMsg); } catch(e) {}
          } else {
            this.bc.postMessage({ ...rejectMsg, targetPlayerName: data.name });
          }
          return;
        }
        
        // Lobiye ekle
        let connObj = null;
        if (sender.type === 'webrtc') {
          connObj = sender.conn;
        }

        this.addPlayerToHostState({
          name: data.name,
          isBot: false,
          connection: connObj,
          channel: data.channel,
          photo: data.photo || null
        });
        break;

      case 'REVEAL_ACK':
        // Oyuncu rolünü açtı (hazır)
        const readyPlayer = this.players.find(p => p.name === data.name);
        if (readyPlayer) {
          readyPlayer.ready = true;
          this.hostUpdateRevealChecklist();
        }
        break;

      case 'SPEECH_STREAM':
        // Aktif konuşandan gelen ses metnini ekrana yansıt
        const activeSpeaker = this.players[this.speakingQueue[this.currentSpeakerIdx]];
        if (activeSpeaker && activeSpeaker.name === data.name) {
          const displayBox = document.getElementById('host-live-transcript');
          if (displayBox) {
            displayBox.innerText = data.transcript || "Konuşuluyor...";
          }

          // Kelime sayısını say
          if (!activeSpeaker.busted) {
            const cleanText = data.transcript.trim();
            const words = cleanText.split(/\s+/).filter(w => w.length > 0);
            activeSpeaker.speechWordCount = words.length;
          }

          // Yasaklı kelime denetimini host tarayıcısı yapsın
          this.checkForbiddenWords(data.transcript);
        }
        break;

      case 'CLIENT_SPIN_WHEEL_CLICK':
        // Çarkı çevirecek oyuncu telefondan bastı
        const wheelBtn = document.getElementById('btn-host-spin-wheel');
        if (wheelBtn && !wheelBtn.disabled) {
          wheelBtn.click();
        }
        break;

      case 'CLIENT_VOTE_CAST':
        // Oyuncu oy verdi
        const voter = this.players.find(p => p.name === data.voterName);
        const targetIdx = this.players.findIndex(p => p.name === data.candidateName);
        if (voter && targetIdx !== -1) {
          voter.vote = targetIdx;
          this.hostUpdateLiveVotingBox();
        }
        break;

      case 'LEAVE_ROOM':
        // Oyuncu kendi isteğiyle lobiden/oyundan ayrıldı
        this.hostMarkPlayerDisconnected(data.name);
        break;

      case 'CLIENT_REQUEST_START':
        const requestingPlayer = this.players.find(p => p.name === data.name);
        if (requestingPlayer && requestingPlayer.isAdmin) {
          console.log(`Lobi Yöneticisi ${requestingPlayer.name} oyunu başlatma isteği gönderdi.`);
          this.startHostGameFlow();
        }
        break;

      case 'CHAT_SEND': {
        // Sohbet mesajı: host tüm güvenlik kontrollerini (küfür, emoji, spam, uzunluk)
        // yeniden burada da uygular — istemci tarafındaki kontroller atlatılırsa diye.
        const chatSender = this.players.find(p => p.name === data.name && p.connected !== false);
        if (!chatSender) break;
        if (!this.hostCheckChatRateLimit(data.name)) break;

        const cleanMsg = this.sanitizeChatText(data.text, false);
        if (!cleanMsg) break;

        this.appendChatMessage(data.name, cleanMsg);
        this.sendToAllClients({ type: 'CHAT_NEW', name: data.name, text: cleanMsg });
        break;
      }
    }
  }

  // Client: Host'tan gelen oyun komutlarını alır ve ekranını günceller
  handleClientIncomingData(data) {
    switch (data.type) {
      case 'PLAYERS_UPDATE':
        // Lobi oyuncu listesi güncellemesi
        this.clientUpdatePlayersList(data.players);
        break;

      case 'STATE_CHANGE':
        // Ekran geçişleri
        this.transitionToScreen(data.screen);
        
        // Ekranlara göre özel hazırlıklar yap
        if (data.screen === 'client-game') {
          this.clientSetupGameTurn(data);
        } else if (data.screen === 'client-wheel') {
          this.clientSetupWheelTurn(data);
        } else if (data.screen === 'client-voting') {
          this.clientSetupVotingScreen(data);
        }
        break;

      case 'ASSIGN_ROLE':
        // Rol ve yasaklı kelimeler dağıtıldı
        this.clientAssignRole(data);
        break;

      case 'SPEECH_BUSTED':
        // Bir oyuncu elendi pop-up'ı client ekranlarında da yansıyabilir
        if (window.gameAudio) window.gameAudio.playBuzz();
        this.showCustomAlert(`${data.speakerName} yasaklı kelimeyi kullandı! Rolü: ${data.role}`);
        break;

      case 'KICKED':
        this.showCustomAlert(data.reason || "Lobi yöneticisi tarafından odadan atıldınız!");
        if (this.peer) {
          try { this.peer.destroy(); } catch(e) {}
        }
        this.transitionToScreen('entry');
        break;

      case 'GAME_OVER':
        // Oyun bitti, kazananı ata ve ekrana geç
        const winnerBadge = document.getElementById('client-gameover-winner-name');
        if (winnerBadge) {
          winnerBadge.innerText = data.winnerName;
        }
        this.transitionToScreen('client-gameover');
        break;

      case 'CHAT_NEW':
        // Host'un onayladığı sohbet mesajını ekle (host kendi mesajını zaten
        // doğrudan appendChatMessage ile eklediği için burada tekrar host'a göstermiyoruz)
        if (this.role !== 'host') {
          this.appendChatMessage(data.name, data.text);
        }
        break;

      case 'CHAT_CLEAR':
        // Lider sohbeti temizledi, kendi ekranımızdaki sohbeti de temizle
        if (this.role !== 'host') {
          this.clearChatBox();
        }
        break;
    }
  }

  // --- HOST LOGIC VE AKIŞ KONTROLLERİ ---

  startHostGameFlow() {
    if (this.hostHeartbeatInterval) {
      clearInterval(this.hostHeartbeatInterval);
      this.hostHeartbeatInterval = null;
    }
    this.unregisterHostRoom();

    // Oyun başlamadan önce bağlantısı kopmuş/ayrılmış oyuncuları tamamen temizle
    this.players = this.players.filter(p => p.connected !== false);

    this.currentRound = 1;
    this.players.forEach(p => {
      p.score = 0;
      p.accentPenalty = null;
      p.immune = false;
    });

    this.hostSetupRoundContent();
  }

  hostSetupRoundContent() {
    const availableEvents = GAME_CONTENT.events;
    this.activeEvent = availableEvents[Math.floor(Math.random() * availableEvents.length)];

    if (this.currentRound === 1) {
      // 1. Turda roller, köstebek ve yasaklı kelimeler ilk kez seçilir
      const availableRoles = GAME_CONTENT.roles;
      const randomRoleObj = availableRoles[Math.floor(Math.random() * availableRoles.length)];
      this.activeRole = randomRoleObj.name;

      // Köstebek sayısına göre köstebek(ler) seç
      const indices = [...Array(this.players.length).keys()];
      indices.sort(() => 0.5 - Math.random());
      const numMoles = Math.min(this.moleCount, this.players.length - 1); // En az 1 kişi sivil kalmalı
      const moleIndices = indices.slice(0, numMoles);

      this.players.forEach((player, idx) => {
        player.busted = false;
        player.pointsThisRound = 0;
        player.speechWordCount = 0;
        player.ready = player.isBot; // Botlar otomatik hazır
        player.vote = -1;
        
        if (moleIndices.includes(idx)) {
          player.isMole = true;
          player.role = "Köstebek";
          player.forbiddenWords = [];
        } else {
          player.isMole = false;
          player.role = randomRoleObj.name;
          player.forbiddenWords = [...randomRoleObj.forbiddenWords];
        }
      });
    } else {
      // Sonraki turlarda roller korunur, sadece geçici tur durumları sıfırlanır
      this.players.forEach(player => {
        player.busted = false;
        player.pointsThisRound = 0;
        player.speechWordCount = 0;
        player.ready = player.isBot; // Botlar otomatik hazır
        player.vote = -1;
        player.accentPenalty = null; // Çark cezası sadece 1 tur etkili
      });
    }

    // Her durumda oyunculara güncel durum ve yeni olay hikayesi gönderilir
    this.players.forEach(player => {
      this.sendToSpecificPlayer(player, {
        type: 'ASSIGN_ROLE',
        name: player.name,
        role: player.role,
        forbiddenWords: player.forbiddenWords,
        activeEvent: this.activeEvent
      });
    });

    // Host ekranında güncelleme
    document.getElementById('host-round-number').innerText = this.currentRound;
    document.getElementById('host-event-text').innerText = this.activeEvent;

    if (this.currentRound === 1) {
      this.sendToAllClients({ type: 'STATE_CHANGE', screen: 'client-reveal' });
      this.transitionToScreen('host-reveal');
      this.hostUpdateRevealChecklist();
    } else {
      // 2. ve sonraki turlarda roller aynı kaldığı için rol görme ekranını atla, direkt oyuna başla
      this.hostTransitionToGameScreen();
    }
  }

  hostUpdateRevealChecklist() {
    const box = document.getElementById('host-reveal-status-box');
    box.innerHTML = "";

    this.players.forEach(player => {
      const item = document.createElement('div');
      item.className = "points-preview-item";
      
      let statusHtml = player.ready ? 
        '<span style="color: var(--neon); font-weight: 700;"><i class="fa-solid fa-check"></i> ÖĞRENDİ</span>' : 
        '<span style="color: var(--red); font-weight: 700;"><i class="fa-solid fa-hourglass-start"></i> BEKLENİYOR</span>';

      item.innerHTML = `
        <span>${player.name}</span>
        ${statusHtml}
      `;
      box.appendChild(item);
    });

    // Herkes hazırsa butonu parlat, değilse soluk ama yine de tıklanabilir
    const allReady = this.players.every(p => p.ready);
    const btnDone = document.getElementById('btn-host-reveal-done');
    if (btnDone) {
      btnDone.disabled = false;
      btnDone.style.opacity = allReady ? '1' : '0.6';
      btnDone.title = allReady ? '' : 'Bazı oyuncular henüz rolünü açmadı, ama yine de başlatabilirsin.';
    }
  }

  hostTransitionToGameScreen() {
    this.sendToAllClients({ type: 'STATE_CHANGE', screen: 'client-game' });
    this.transitionToScreen('host-game');
    this.hostSetupTurnQueue();
  }

  hostSetupTurnQueue() {
    this.speakingQueue = this.players.map((_, idx) => idx);
    // Shuffle queue
    for (let i = this.speakingQueue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.speakingQueue[i], this.speakingQueue[j]] = [this.speakingQueue[j], this.speakingQueue[i]];
    }

    this.currentSpeakerIdx = 0;
    this.hostLoadCurrentSpeaker();
  }

  hostLoadCurrentSpeaker() {
    clearInterval(this.timerInterval);
    
    // Konuşma sırası değişirken host dinlemesini kapat
    if (this.isListening) {
      if (this.recognition) this.recognition.stop();
    }
    
    if (this.currentSpeakerIdx >= this.speakingQueue.length) {
      // Çark aşamasına geç veya doğrudan mola/tartışma ekranına geç
      if (this.wheelPunishmentsEnabled) {
        this.hostTransitionToWheelScreen();
      } else {
        this.transitionToScreen('host-break');
        this.sendToAllClients({ type: 'STATE_CHANGE', screen: 'client-break' });
        this.startHostBreakTimer();
      }
      return;
    }

    const speakerRealIdx = this.speakingQueue[this.currentSpeakerIdx];
    const speaker = this.players[speakerRealIdx];

    // Host UI Güncelleme
    document.getElementById('host-speaker-name').innerText = speaker.name;
    document.getElementById('host-live-transcript').innerText = "Konuşma bekleniyor...";

    // Konuşmacının profil fotoğrafı varsa göster, yoksa isim baş harfini göster
    const speakerAvatarBox = document.getElementById('host-speaker-avatar');
    const speakerAvatarImg = document.getElementById('host-speaker-avatar-img');
    if (speakerAvatarImg && speakerAvatarBox) {
      if (speaker.photo) {
        speakerAvatarImg.src = speaker.photo;
        speakerAvatarImg.style.display = 'block';
        speakerAvatarBox.classList.add('has-photo');
      } else {
        speakerAvatarImg.style.display = 'none';
        speakerAvatarBox.classList.remove('has-photo');
      }
    }
    
    // Host'un kendi konuşma sırası ise mik panelini göster, değilse gizle
    const hostSpeechPanel = document.getElementById('host-speech-panel');
    if (hostSpeechPanel) {
      hostSpeechPanel.style.display = (speaker.name === this.myPlayerName) ? 'block' : 'none';
    }

    // Aktif Oyuncu Rol Bilgisi (host-sees-roles ayarına göre gösterilir/gizlenir)
    this.hostRefreshSpeakerRoleDisplay();

    // Süre
    const settingsSpeakTime = document.getElementById('lobby-speak-time');
    let speakDuration = settingsSpeakTime ? parseInt(settingsSpeakTime.value) : 45;
    if (speaker.accentPenalty === 'time_penalty') speakDuration = Math.max(15, speakDuration - 20);
    this.timerSeconds = speakDuration;
    document.getElementById('host-speaker-timer').innerText = this.timerSeconds;
    document.getElementById('host-speaker-timer').className = "timer-display";

    // Dairesel süre halkasını sıfırla (dolu halde başlat)
    const TIMER_RING_CIRC = 276.5; // 2 * PI * 44
    const timerRing = document.getElementById('host-timer-ring-progress');
    if (timerRing) {
      timerRing.style.strokeDasharray = TIMER_RING_CIRC;
      timerRing.style.strokeDashoffset = 0;
      timerRing.classList.remove('warning');
    }

    // Yasaklı kelime paneli de hostRefreshSpeakerRoleDisplay() içinde, rol görünürlük kuralına göre dolduruluyor

    this.hostUpdateQueueDisplay();
    this.updateSidebarScores();

    // Client'lara konuşanın kim olduğunu, güncel olayı ve tam konuşma sırasını bildir
    // (Böylece client ekranı host ekranıyla birebir aynı bilgiyi gösterebilir)
    this.sendToAllClients({
      type: 'STATE_CHANGE',
      screen: 'client-game',
      activeSpeakerName: speaker.name,
      speakDuration: speakDuration,
      isSpeakerMe: false, // Client kendi kontrol edecek
      activeEvent: this.activeEvent,
      queue: this.speakingQueue.map((playerIdx, idx) => ({
        name: this.players[playerIdx].name,
        busted: this.players[playerIdx].busted,
        connected: this.players[playerIdx].connected !== false,
        status: idx === this.currentSpeakerIdx ? 'speaking' : (idx < this.currentSpeakerIdx ? 'done' : 'waiting')
      }))
    });

    // Sayaç başlat
    this.timerInterval = setInterval(() => {
      this.timerSeconds--;
      const timerText = document.getElementById('host-speaker-timer');
      timerText.innerText = this.timerSeconds;

      const ringEl = document.getElementById('host-timer-ring-progress');
      if (ringEl) {
        const ratio = Math.max(0, this.timerSeconds / speakDuration);
        ringEl.style.strokeDashoffset = TIMER_RING_CIRC * (1 - ratio);
      }

      if (this.timerSeconds <= 10) {
        timerText.className = "timer-display warning";
        if (ringEl) ringEl.classList.add('warning');
        if (window.gameAudio && this.countdownSoundEnabled) window.gameAudio.playCountdownTick();
      }

      if (this.timerSeconds <= 0) {
        this.hostEndCurrentSpeakerTurn();
      }
    }, 1000);

    // Bot ise otomatik konuşma simüle et
    if (speaker.isBot && !speaker.busted) {
      this.hostSimulateBotTurn(speaker);
    }
  }

  hostSimulateBotTurn(botPlayer) {
    let secondsLeft = this.timerSeconds;
    let botWordsCount = 0;
    
    const botTalkInterval = setInterval(() => {
      if (this.currentSpeakerIdx === -1 || botPlayer.busted || secondsLeft <= 10) {
        clearInterval(botTalkInterval);
        return;
      }

      secondsLeft -= 3;
      botWordsCount += Math.floor(Math.random() * 5) + 3;
      botPlayer.speechWordCount = botWordsCount;

      const displayBox = document.getElementById('host-live-transcript');
      if (displayBox) {
        displayBox.innerText = `[Yapay Zeka Konuşuyor]: Hikaye RP simülasyonu yapılıyor... (${botWordsCount} kelime konuşuldu)`;
      }

      // Bot Zorluğu ayarına göre yasaklı kelime kullanma ihtimali
      const bustChance = this.botDifficulty === 'easy' ? 0.16 : (this.botDifficulty === 'hard' ? 0.03 : 0.08);
      if (Math.random() < bustChance && botPlayer.forbiddenWords.length > 0) {
        clearInterval(botTalkInterval);
        const forbiddenWord = botPlayer.forbiddenWords[Math.floor(Math.random() * botPlayer.forbiddenWords.length)];
        this.triggerBusted(botPlayer, forbiddenWord);
      }
    }, 3000);
  }

  hostEndCurrentSpeakerTurn() {
    clearInterval(this.timerInterval);
    
    // Konuşma sırası biterken host dinlemesini kapat
    if (this.isListening) {
      if (this.recognition) this.recognition.stop();
    }
    
    // Sıradakine geç
    this.currentSpeakerIdx++;
    this.hostLoadCurrentSpeaker();
  }

  hostUpdateQueueDisplay() {
    const queueList = document.getElementById('host-game-queue-list');
    queueList.innerHTML = "";

    this.speakingQueue.forEach((playerIdx, idx) => {
      const player = this.players[playerIdx];
      const item = document.createElement('div');
      
      let statusClass = "waiting";
      let statusText = "Sırada";
      
      if (idx === this.currentSpeakerIdx) {
        item.className = "queue-item active";
        statusClass = "speaking";
        statusText = "Konuşuyor";
      } else if (idx < this.currentSpeakerIdx) {
        item.className = "queue-item done";
        statusText = "Konuştu";
      } else {
        item.className = "queue-item";
      }

      if (player.busted) {
        item.className = "queue-item busted";
        statusClass = "busted";
        statusText = "☠️ ELENDİ";
      }

      if (player.connected === false) {
        item.className = "queue-item busted";
        statusClass = "busted";
        statusText = "🚪 AYRILDI";
      }

      item.innerHTML = `
        <div class="queue-item-left">
          <span class="score-rank">${idx + 1}</span>
          <div class="queue-avatar">${this.avatarHtml(player)}</div>
          <span class="score-name">${player.name}</span>
        </div>
        <span class="queue-status ${statusClass}">${statusText}</span>
      `;
      queueList.appendChild(item);
    });
  }

  triggerBusted(player, forbiddenWord) {
    player.busted = true;
    player.speechWordCount = 0;
    clearInterval(this.timerInterval);

    if (window.gameAudio) window.gameAudio.playBuzz();

    // Client'lara yay
    this.sendToAllClients({
      type: 'SPEECH_BUSTED',
      speakerName: player.name,
      forbiddenWord: forbiddenWord,
      role: player.role
    });

    // Host busted popup'ı aç
    document.getElementById('host-busted-player-name').innerText = player.name;
    document.getElementById('host-busted-word-display').innerText = `"${forbiddenWord.toUpperCase()}"`;
    document.getElementById('host-busted-role-display').innerText = player.role;
    document.getElementById('host-busted-overlay').classList.add('active');
  }

  // --- ÇARK EKRANI VE KADER BELİRLEME ---

  hostTransitionToWheelScreen() {
    this.transitionToScreen('host-game'); // Ekranda sorun yaşamamak için
    this.transitionToScreen('host-wheel');
    
    // Çark çevirecek kişiyi seç
    this.wheelPlayerIdx = Math.floor(Math.random() * this.players.length);
    const wheelPlayer = this.players[this.wheelPlayerIdx];
    document.getElementById('host-wheel-player-name').innerText = wheelPlayer.name;

    document.getElementById('btn-host-spin-wheel').disabled = false;

    // Client'ları çark ekranına geçir
    this.sendToAllClients({
      type: 'STATE_CHANGE',
      screen: 'client-wheel',
      wheelPlayerName: wheelPlayer.name
    });

    // Dilimleri belirle
    const wheelItems = [];
    const selectedRewards = [...GAME_CONTENT.rewards].sort(() => 0.5 - Math.random()).slice(0, 4).map(r => ({ ...r, isReward: true, isPunishment: false }));
    const selectedPunishments = [...GAME_CONTENT.punishments].sort(() => 0.5 - Math.random()).slice(0, 4).map(p => ({ ...p, isReward: false, isPunishment: true }));

    for (let i = 0; i < 4; i++) {
      wheelItems.push(selectedRewards[i]);
      wheelItems.push(selectedPunishments[i]);
    }

    if (!this.wheelInstance) {
      this.wheelInstance = new GameWheel('host-wheel-canvas', (res) => this.hostHandleWheelResult(res));
    }
    this.wheelInstance.setItems(wheelItems);

    // Eğer çark sırası Bottaysa otomatik olarak 2 saniye sonra çarkı çevir
    if (wheelPlayer.isBot) {
      setTimeout(() => {
        const btn = document.getElementById('btn-host-spin-wheel');
        if (btn) btn.click();
      }, 2000);
    }
  }

  hostHandleWheelResult(result) {
    const wheelPlayer = this.players[this.wheelPlayerIdx];
    const overlay = document.getElementById('host-wheel-result-overlay');
    const title = document.getElementById('host-wheel-result-title');
    const desc = document.getElementById('host-wheel-result-desc');
    const badge = document.getElementById('host-wheel-result-badge');
    const iconMedallion = document.getElementById('host-wheel-result-icon');

    if (iconMedallion) {
      let iconClass = result.isReward ? 'fa-solid fa-gift' : 'fa-solid fa-skull';
      if (result.type === 'point' && result.value > 0) iconClass = 'fa-solid fa-coins';
      if (result.type === 'point' && result.value < 0) iconClass = 'fa-solid fa-arrow-trend-down';
      if (result.type === 'immunity') iconClass = 'fa-solid fa-shield-halved';
      if (result.type === 'hint' || result.type === 'player_hint') iconClass = 'fa-solid fa-lightbulb';
      if (result.type === 'accent') iconClass = 'fa-solid fa-comment-dots';
      if (result.type === 'time_penalty') iconClass = 'fa-solid fa-hourglass-end';
      if (result.type === 'gesture') iconClass = 'fa-solid fa-robot';
      if (result.type === 'voice') iconClass = 'fa-solid fa-volume-low';
      if (result.type === 'double_vote') iconClass = 'fa-solid fa-clone';
      if (result.type === 'extra_forbidden') iconClass = 'fa-solid fa-ban';
      iconMedallion.innerHTML = `<i class="${iconClass}"></i>`;
      iconMedallion.style.animation = 'none';
      // Yeniden tetiklemek için reflow
      void iconMedallion.offsetWidth;
      iconMedallion.style.animation = '';
    }

    if (result.isReward) {
      overlay.className = "wheel-result-overlay active reward-theme";
      badge.innerText = "ŞANSLI ÖDÜL";
      title.innerText = result.text;
      
      if (result.type === 'point') {
        wheelPlayer.pointsThisRound += result.value;
        desc.innerText = `${wheelPlayer.name} bu tur fazladan ${result.value} puan kazandı!`;
      } else if (result.type === 'immunity') {
        wheelPlayer.immune = true;
        desc.innerText = `${wheelPlayer.name} sonraki tur yapılacak oylamada elenmekten veya ceza puanlarından korunacak!`;
      } else if (result.type === 'hint') {
        const commonRoleObj = GAME_CONTENT.roles.find(r => r.name === this.activeRole);
        const randomWord = commonRoleObj.forbiddenWords[Math.floor(Math.random() * commonRoleObj.forbiddenWords.length)];
        desc.innerText = `Köstebeği bulmak için ipucu: Ortak grubun yasaklı kelimelerinden biri: "${randomWord.toUpperCase()}"`;
      } else if (result.type === 'player_hint') {
        const otherPlayers = this.players.filter((_, idx) => idx !== this.wheelPlayerIdx && !_.isMole);
        if (otherPlayers.length > 0) {
          const randPlayer = otherPlayers[Math.floor(Math.random() * otherPlayers.length)];
          const randWord = randPlayer.forbiddenWords[Math.floor(Math.random() * randPlayer.forbiddenWords.length)];
          desc.innerText = `İpucu: ${randPlayer.name} adlı oyuncunun yasaklı kelimelerinden biri: "${randWord.toUpperCase()}"`;
        } else {
          desc.innerText = `Puan ödülü kazandınız: +2 Puan!`;
          wheelPlayer.pointsThisRound += 2;
        }
      }
    } else {
      overlay.className = "wheel-result-overlay active punishment-theme";
      badge.innerText = "ACIMASIZ CEZA";
      title.innerText = result.text;

      if (result.type === 'point') {
        wheelPlayer.pointsThisRound += result.value;
        desc.innerText = `${wheelPlayer.name} bu tur ${Math.abs(result.value)} puan kaybetti!`;
      } else if (result.type === 'accent') {
        wheelPlayer.accentPenalty = result.value;
        desc.innerText = `${wheelPlayer.name} sonraki tur boyunca kurala uygun aksan/kelimelerle konuşmak zorunda!`;
      } else if (result.type === 'time_penalty') {
        wheelPlayer.accentPenalty = 'time_penalty';
        desc.innerText = `${wheelPlayer.name} için bir sonraki tur konuşma süresi 25 saniyeye düşürüldü!`;
      } else {
        desc.innerText = `${wheelPlayer.name} sonraki turda ek bir ceza aldı!`;
      }
    }
  }

  // --- MOLA VE TARTIŞMA ---

  startHostBreakTimer() {
    const totalDuration = this.breakDuration || 90;
    this.breakTimerSeconds = totalDuration;
    document.getElementById('host-break-timer-text').innerText = this.breakTimerSeconds;
    
    const progressCircle = document.getElementById('host-timer-progress');
    const radius = progressCircle.r.baseVal.value;
    const circumference = 2 * Math.PI * radius;
    progressCircle.style.strokeDasharray = circumference;
    progressCircle.style.strokeDashoffset = 0;

    clearInterval(this.timerInterval);
    
    this.timerInterval = setInterval(() => {
      this.breakTimerSeconds--;
      document.getElementById('host-break-timer-text').innerText = this.breakTimerSeconds;

      const offset = circumference - (this.breakTimerSeconds / totalDuration) * circumference;
      progressCircle.style.strokeDashoffset = offset;

      if (this.breakTimerSeconds <= 5 && window.gameAudio && this.countdownSoundEnabled) {
        window.gameAudio.playCountdownTick();
      }

      if (this.breakTimerSeconds <= 0) {
        clearInterval(this.timerInterval);
        this.hostSetupVotingScreen();
      }
    }, 1000);
  }

  // --- OYLAMA VE PUAN HESAPLAMALARI ---

  hostSetupVotingScreen() {
    this.sendToAllClients({ type: 'STATE_CHANGE', screen: 'client-voting' });
    this.transitionToScreen('host-voting');

    const votesBox = document.getElementById('host-votes-box');
    votesBox.innerHTML = "";

    this.selectedBestRpIdx = -1;
    this.moleCaught = false;
    this.votingStep1Confirmed = false;

    // 2. Adımı (En İyi Anlatan) kilitli başlat — önce oylama onaylanmalı
    const step2Box = document.getElementById('host-step2-box');
    const step2Overlay = document.getElementById('host-step2-lock-overlay');
    const btnConfirmStep1 = document.getElementById('btn-host-confirm-step1');
    if (step2Box) step2Box.classList.add('is-locked');
    if (step2Overlay) step2Overlay.style.display = 'flex';
    if (btnConfirmStep1) {
      btnConfirmStep1.disabled = false;
      btnConfirmStep1.style.display = 'flex';
      btnConfirmStep1.onclick = () => {
        const unvotedReal = this.players.some(p => !p.isBot && p.vote === -1);
        if (unvotedReal) {
          this.showCustomAlert("Lütfen tüm gerçek oyuncuların oylarının tamamlanmasını bekleyin!");
          return;
        }
        if (window.gameAudio) window.gameAudio.playSelect();
        this.votingStep1Confirmed = true;
        if (step2Box) step2Box.classList.remove('is-locked');
        if (step2Overlay) step2Overlay.style.display = 'none';
        btnConfirmStep1.style.display = 'none';
      };
    }

    // 1. Oy durumlarını listele (Canlı izlemek için) — bağlantısı kopanlar hariç
    this.players.filter(p => p.connected !== false).forEach(player => {
      const item = document.createElement('div');
      item.className = "vote-status-card";
      item.id = `vote-status-player-${player.name}`;
      item.innerHTML = `
        <div class="vote-status-left">
          <div class="vote-status-avatar">${this.avatarHtml(player)}</div>
          <span class="vote-status-name">${player.name}</span>
        </div>
        <span class="vote-status-badge waiting"><i class="fa-solid fa-spinner fa-spin"></i> Bekleniyor</span>
      `;
      votesBox.appendChild(item);
    });

    // 2. En İyi Anlatan (Sistem Seçimi)
    let maxWords = -1;
    let autoBestRpIdx = -1;
    this.players.forEach((player, idx) => {
      if (!player.busted && player.speechWordCount > maxWords) {
        maxWords = player.speechWordCount;
        autoBestRpIdx = idx;
      }
    });

    const systemBadge = document.getElementById('host-system-best-rp-badge');
    const bestRpSelectionOverride = document.getElementById('host-best-rp-selection-override');
    bestRpSelectionOverride.innerHTML = "";

    if (autoBestRpIdx !== -1) {
      this.selectedBestRpIdx = autoBestRpIdx;
      const bestPlayer = this.players[autoBestRpIdx];
      systemBadge.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> Sistem Seçimi: <strong>${bestPlayer.name}</strong> (${bestPlayer.speechWordCount} Kelime Konuştu - En Uzun RP)`;
      systemBadge.style.display = 'block';
    } else {
      this.selectedBestRpIdx = -1;
      systemBadge.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Sistem en iyi anlatanı seçemedi.`;
    }

    // Override düğmelerini çiz — bağlantısı kopanlar hariç
    this.players.forEach((player, idx) => {
      if (player.connected === false) return;
      const btn = document.createElement('button');
      btn.className = "btn candidate-btn rp-btn";
      if (idx === this.selectedBestRpIdx) btn.classList.add('active');
      btn.innerHTML = `
        <span class="candidate-avatar">${this.avatarHtml(player)}</span>
        <span>${player.name}</span>
        <span class="word-count-badge">${player.speechWordCount || 0} kelime</span>
      `;

      btn.addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playTick();
        Array.from(bestRpSelectionOverride.children).forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedBestRpIdx = idx;
        this.hostCalculateVotingResults();
      });
      bestRpSelectionOverride.appendChild(btn);
    });

    // 3. Host'un kendi oy kullanması için adayları listele
    const hostCandidatesBox = document.getElementById('host-voting-candidates');
    const hostVotedBadge = document.getElementById('host-voted-badge');
    const hostVotingSelectionPanel = document.getElementById('host-voting-selection-panel');
    
    if (hostCandidatesBox) {
      hostCandidatesBox.innerHTML = "";
      if (hostVotedBadge) hostVotedBadge.style.display = 'none';
      if (hostVotingSelectionPanel) hostVotingSelectionPanel.style.display = 'block';

      this.players.forEach((player, idx) => {
        if (player.name !== this.myPlayerName && player.connected !== false) {
          const btn = document.createElement('button');
          btn.className = "btn btn-secondary candidate-btn";
          btn.innerHTML = `
            <span class="candidate-avatar">${this.avatarHtml(player)}</span>
            <span>${player.name}</span>
          `;
          btn.style.padding = "0.8rem 1.2rem";
          btn.style.fontSize = "1rem";
          btn.style.borderRadius = "10px";
          btn.style.border = "1px solid var(--panel-border)";
          btn.style.cursor = "pointer";

          btn.addEventListener('click', () => {
            if (window.gameAudio) window.gameAudio.playSelect();

            // Host oyuncunun oyunu kaydet
            const hostPlayer = this.players.find(p => p.name === this.myPlayerName);
            if (hostPlayer) {
              hostPlayer.vote = idx;
              this.hostUpdateLiveVotingBox();
            }

            // Arayüzü kilitle
            hostCandidatesBox.innerHTML = "";
            if (hostVotedBadge) hostVotedBadge.style.display = 'block';
          });
          hostCandidatesBox.appendChild(btn);
        }
      });
    }

    // Botların oylarını simüle et
    const moleIndices = this.players.map((p, i) => p.isMole ? i : -1).filter(i => i !== -1);
    this.players.forEach((player, idx) => {
      if (player.isBot) {
        setTimeout(() => {
          let botVoteTarget = -1;
          if (player.isMole) {
            // Köstebek botlar sadece sivillere oy verir
            const siviller = this.players.map((_, i) => i).filter(i => !this.players[i].isMole);
            botVoteTarget = siviller.length > 0 ? siviller[Math.floor(Math.random() * siviller.length)] : 0;
          } else {
            // Köylü botlar Bot Zorluğu ayarına göre doğru tahmin eder (aktif köstebeklerden birine)
            const correctGuessChance = this.botDifficulty === 'easy' ? 0.35 : (this.botDifficulty === 'hard' ? 0.75 : 0.55);
            if (Math.random() < correctGuessChance && moleIndices.length > 0) {
              botVoteTarget = moleIndices[Math.floor(Math.random() * moleIndices.length)];
            } else {
              const others = this.players.map((_, i) => i).filter(i => i !== idx && !moleIndices.includes(i));
              botVoteTarget = others.length > 0 ? others[Math.floor(Math.random() * others.length)] : 0;
            }
          }
          player.vote = botVoteTarget;
          this.hostUpdateLiveVotingBox();
        }, Math.random() * 1500 + 500); // 0.5s - 2s delay
      }
    });

    this.hostCalculateVotingResults();
    this.hostUpdateVotingWaitStatus();
  }

  // Oylamayı tamamlamayan gerçek oyuncular varsa "bekleniyor" uyarısını göster
  // ve "Puanları Kaydet ve Yeni Tura Geç" butonunu herkes oy verene kadar pasif yap.
  hostUpdateVotingWaitStatus() {
    const waitEl = document.getElementById('host-voting-wait-text');
    const waitCountEl = document.getElementById('host-voting-wait-count');
    const btnApply = document.getElementById('btn-host-apply-scores');
    if (!waitEl) return;

    const unvotedPlayers = this.players.filter(p => !p.isBot && p.vote === -1 && p.connected !== false);

    if (unvotedPlayers.length > 0) {
      waitEl.style.display = 'block';
      if (waitCountEl) {
        waitCountEl.innerText = unvotedPlayers.map(p => p.name).join(', ');
      }
      if (btnApply) {
        btnApply.disabled = true;
        btnApply.style.opacity = '0.45';
        btnApply.style.cursor = 'not-allowed';
      }
    } else {
      waitEl.style.display = 'none';
      if (btnApply) {
        btnApply.disabled = false;
        btnApply.style.opacity = '1';
        btnApply.style.cursor = 'pointer';
      }
    }
  }

  hostUpdateLiveVotingBox() {
    this.players.forEach(player => {
      const element = document.getElementById(`vote-status-player-${player.name}`);
      if (element) {
        if (player.vote !== -1) {
          const targetPlayerName = this.players[player.vote].name;
          element.classList.add('is-voted');
          element.innerHTML = `
            <div class="vote-status-left">
              <div class="vote-status-avatar">${this.avatarHtml(player)}</div>
              <span class="vote-status-name">${player.name}</span>
            </div>
            <span class="vote-status-badge voted"><i class="fa-solid fa-check"></i> ${targetPlayerName}</span>
          `;
        }
      }
    });

    this.hostCalculateVotingResults();
    this.hostUpdateVotingWaitStatus();
  }

  hostCalculateVotingResults() {
    const voteCounts = this.players.map(() => 0);
    let totalVotesCast = 0;
    const connectedPlayerCount = this.players.filter(p => p.connected !== false).length;

    this.players.forEach(p => {
      if (p.connected !== false && p.vote !== -1) {
        voteCounts[p.vote]++;
        totalVotesCast++;
      }
    });

    let maxVotes = -1;
    let votedMoleIdx = -1;
    let tie = false;

    voteCounts.forEach((count, idx) => {
      if (count > maxVotes) {
        maxVotes = count;
        votedMoleIdx = idx;
        tie = false;
      } else if (count === maxVotes && count > 0) {
        tie = true;
      }
    });

    const banner = document.getElementById('host-vote-result-banner');

    if (totalVotesCast < connectedPlayerCount) {
      banner.style.display = 'none';
      this.moleCaught = false;
      this.hostPreviewRoundPoints();
      return;
    }

    banner.style.display = 'block';
    const moleNames = this.players.filter(p => p.isMole).map(p => p.name).join(', ');
    const isVotedPlayerMole = votedMoleIdx !== -1 && this.players[votedMoleIdx] && this.players[votedMoleIdx].isMole;

    if (tie) {
      this.moleCaught = false;
      banner.style.borderLeftColor = "var(--red)";
      banner.innerHTML = `
        <h4 style="color: var(--red); font-weight: 700; margin-bottom: 0.4rem;">
          <i class="fa-solid fa-scale-unbalanced"></i> EŞİTLİK! (KÖSTEBEK SIYRILDI)
        </h4>
        <p style="font-size: 0.9rem;">Oylarda eşitlik oldu. Köstebek kalabalıkta sıyrılmayı başardı!</p>
        <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.3rem;">Gerçek Köstebek(ler): <strong>${moleNames}</strong></p>
      `;
    } else if (isVotedPlayerMole) {
      this.moleCaught = true;
      banner.style.borderLeftColor = "var(--neon)";
      banner.innerHTML = `
        <h4 style="color: var(--neon); font-weight: 700; margin-bottom: 0.4rem;">
          <i class="fa-solid fa-circle-check"></i> KÖSTEBEK YAKALANDI!
        </h4>
        <p style="font-size: 0.9rem;">Grup doğru kişiyi (<strong>${this.players[votedMoleIdx].name}</strong>, ${maxVotes} Oy) seçerek köstebeği ifşa etti!</p>
        <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.3rem;">Gerçek Köstebek(ler): <strong>${moleNames}</strong></p>
      `;
    } else {
      this.moleCaught = false;
      banner.style.borderLeftColor = "var(--red)";
      const votedPlayerName = votedMoleIdx !== -1 ? this.players[votedMoleIdx].name : "Hiç kimse";
      banner.innerHTML = `
        <h4 style="color: var(--red); font-weight: 700; margin-bottom: 0.4rem;">
          <i class="fa-solid fa-circle-xmark"></i> KÖSTEBEK SIYRILDI!
        </h4>
        <p style="font-size: 0.9rem;">Grup yanlış kişiyi oyladı (<strong>${votedPlayerName}</strong>, ${maxVotes} Oy). Köstebek kaçtı!</p>
        <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.3rem;">Gerçek Köstebek(ler): <strong>${moleNames}</strong></p>
      `;
    }

    this.hostPreviewRoundPoints();
  }

  hostPreviewRoundPoints() {
    const previewContainer = document.getElementById('host-round-points-preview');
    if (!previewContainer) return;
    previewContainer.innerHTML = "";

    this.players.forEach((player, idx) => {
      if (player.connected === false) return;
      let roundPts = 0;
      let breakdown = [];

      if (idx === this.selectedBestRpIdx) {
        roundPts += 10;
        breakdown.push("En İyi Anlatan (+10)");
      }

      if (player.isMole) {
        if (!this.moleCaught) {
          roundPts += 8;
          breakdown.push("Köstebek Sıyrıldı (+8)");
        } else {
          breakdown.push("Köstebek Yakalandı (0)");
        }
      } else {
        // Bireysel tahmin ödülü (Oyunun gittiği kişi köstebek ise)
        const votedPlayer = this.players[player.vote];
        if (votedPlayer && votedPlayer.isMole && player.vote !== -1) {
          roundPts += 5;
          breakdown.push("Köstebeği Buldun (+5)");
        } else {
          breakdown.push("Yanlış Tahmin (0)");
        }
      }

      if (player.busted) {
        roundPts -= 2;
        breakdown.push("Yasaklı Kelime Cezası (-2)");
      }

      if (player.pointsThisRound !== 0) {
        roundPts += player.pointsThisRound;
        breakdown.push(`Çark Etkisi (${player.pointsThisRound > 0 ? '+' : ''}${player.pointsThisRound})`);
      }

      const item = document.createElement('div');
      item.className = `points-preview-item ${roundPts > 0 ? 'is-positive' : roundPts < 0 ? 'is-negative' : ''}`;
      const detailsText = breakdown.length > 0 ? `(${breakdown.join(', ')})` : "";
      
      item.innerHTML = `
        <span>${player.name} ${detailsText}</span>
        <span class="points-preview-val ${roundPts < 0 ? 'minus' : ''}">
          ${roundPts >= 0 ? '+' : ''}${roundPts} Puan
        </span>
      `;
      previewContainer.appendChild(item);
    });
  }

  hostApplyScoresAndNextRound() {
    if (!this.votingStep1Confirmed) {
      this.showCustomAlert("Önce 1. adımdaki oylamayı onaylayıp 2. adıma geçin!");
      return;
    }

    if (this.selectedBestRpIdx === -1) {
      this.showCustomAlert("Lütfen en iyi RP yapan oyuncuyu seçin!");
      return;
    }

    // Gerçek (insan) oyuncuların oy vermesini bekle; botlar otomatik oy verir; kopan oyuncular sayılmaz
    const unvoted = this.players.some(p => !p.isBot && p.vote === -1 && p.connected !== false);
    if (unvoted) {
      this.showCustomAlert("Lütfen tüm gerçek oyuncuların oyları tamamlanana kadar bekleyin!");
      return;
    }

    if (window.gameAudio) window.gameAudio.playSelect();

    // Puanları kaydet
    this.players.forEach((player, idx) => {
      let roundPts = 0;

      if (idx === this.selectedBestRpIdx) roundPts += 10;

      if (player.isMole) {
        if (!this.moleCaught) roundPts += 8;
      } else {
        const votedPlayer = this.players[player.vote];
        if (votedPlayer && votedPlayer.isMole && player.vote !== -1) {
          roundPts += 5;
        }
      }

      if (player.busted) roundPts -= 2;
      roundPts += player.pointsThisRound;

      player.score = Math.max(0, player.score + roundPts);
      player.pointsThisRound = 0;
      player.speechWordCount = 0;
    });

    // Skor limitini aşan oyuncu var mı?
    const winners = this.players.filter(p => p.score >= this.scoreLimit);
    if (winners.length > 0) {
      winners.sort((a, b) => b.score - a.score);
      const champion = winners[0];

      // Final skorbordunu hazırla
      const sorted = [...this.players].sort((a, b) => b.score - a.score);
      const lbBox = document.getElementById('host-gameover-leaderboard');
      if (lbBox) {
        lbBox.innerHTML = sorted.map((p, idx) => `
          <div class="hl-lb-row" style="background: rgba(255,255,255,0.05); padding: 0.7rem 1rem; border-radius: 10px; display: flex; align-items: center; justify-content: space-between;">
            <span style="font-weight: 700; color: ${idx === 0 ? 'var(--gold)' : 'white'};">#${idx + 1} ${p.name}</span>
            <span style="font-weight: 800; color: var(--pink-light);">${p.score} Puan</span>
          </div>
        `).join('');
      }

      document.getElementById('host-gameover-winner-name').innerText = champion.name;
      this.transitionToScreen('host-gameover');

      // Tüm istemcilere oyun bitti sinyali gönder
      this.sendToAllClients({
        type: 'GAME_OVER',
        winnerName: champion.name
      });
      return;
    }

    this.currentRound++;
    this.hostSetupRoundContent();
  }

  // --- CLIENT LOGIC VE TELEFON EKRANI GÜNCELLEMELERİ ---

  clientAssignRole(data) {
    // Rol ve yasaklı kelimeler gösteriliyor
    document.getElementById('client-card-owner').innerText = this.myPlayerName;
    document.getElementById('client-card-role').innerText = data.role;
    
    // Rolün rengini ayarla
    const roleTitle = document.getElementById('client-card-role');
    const roleCardBack = document.getElementById('client-card-back');
    if (data.role === 'Köstebek') {
      roleTitle.style.color = "var(--red)";
      roleCardBack.className = "role-card-back is-mole";
      document.getElementById('client-card-forbidden-list').innerHTML = `
        <span style="color: var(--red);">Diğer oyuncuların ortak mesleğini tahmin etmeye çalış ve kendini belli etme!</span>
      `;
    } else {
      roleTitle.style.color = "var(--neon)";
      roleCardBack.className = "role-card-back";
      const clientForbiddenList = document.getElementById('client-card-forbidden-list');
      clientForbiddenList.innerHTML = '';
      (data.forbiddenWords || []).forEach(word => {
        const tag = document.createElement('span');
        tag.className = 'forbidden-word-tag';
        tag.innerText = word;
        clientForbiddenList.appendChild(tag);
      });
    }

    // Rol hatırlatıcıyı doldur (oyun içi ekranı)
    document.getElementById('client-role-reminder-title').innerText = data.role;
    document.getElementById('client-role-reminder-title').style.color = data.role === 'Köstebek' ? 'var(--red)' : 'var(--neon)';
    
    const reminderWords = document.getElementById('client-role-reminder-words');
    reminderWords.innerHTML = "";
    
    if (data.forbiddenWords && data.forbiddenWords.length > 0) {
      data.forbiddenWords.forEach(word => {
        const tag = document.createElement('span');
        tag.className = "forbidden-word-tag";
        tag.innerText = word;
        reminderWords.appendChild(tag);
      });
    } else {
      const tag = document.createElement('span');
      tag.className = "forbidden-word-tag";
      tag.style.color = "var(--red)";
      tag.innerText = "Yasaklı kelimeniz yok!";
      reminderWords.appendChild(tag);
    }

    // Kartı kapalı moda geri döndür
    const wrapper = document.getElementById('client-role-card-wrapper');
    wrapper.classList.add('flipped');
    document.getElementById('client-ready-status-msg').innerText = "Kartın üzerine basıp gizlice rolünü öğren!";
  }

  clientSetupGameTurn(data) {
    const roundNumEl = document.getElementById('client-round-num-mobile');
    if (roundNumEl) roundNumEl.innerText = this.currentRound;

    // Olay kartı (host ekranındaki ile aynı)
    const eventTextEl = document.getElementById('client-event-text');
    if (eventTextEl && data.activeEvent) {
      eventTextEl.innerText = data.activeEvent;
    }

    const statusText = document.getElementById('client-turn-status-text');
    const speechPanel = document.getElementById('client-speech-panel');
    const waitingPanel = document.getElementById('client-waiting-panel');
    const clientForbiddenPanel = document.getElementById('client-forbidden-words-panel');

    if (statusText) statusText.innerText = data.activeSpeakerName;

    const isMyTurn = (data.activeSpeakerName === this.myPlayerName);

    // Yasaklı kelimeler sadece kendi konuşma sırasında görünsün
    if (clientForbiddenPanel) {
      clientForbiddenPanel.style.display = isMyTurn ? "block" : "none";
    }

    if (isMyTurn) {
      // Benim konuşma sıram!
      if (speechPanel) speechPanel.style.display = "block";
      if (waitingPanel) waitingPanel.style.display = "none";

      // Mikrofon butonunu sıfırla
      this.isListening = false;
      this.updateClientMicBadge(false);
    } else {
      // Başkası konuşuyor
      if (speechPanel) speechPanel.style.display = "none";
      if (waitingPanel) waitingPanel.style.display = "block";

      // Konuşma sırası bende değilse dinlemeyi otomatik kapat
      if (this.isListening && this.recognition) {
        this.recognition.stop();
      }
    }

    // Konuşma Akışı (host ekranındaki queue listesiyle birebir aynı görünüm)
    const queueBox = document.getElementById('client-game-queue-list');
    if (queueBox && Array.isArray(data.queue)) {
      queueBox.innerHTML = "";
      data.queue.forEach((item, idx) => {
        const row = document.createElement('div');
        let statusClass = "waiting";
        let statusLabel = "Sırada";

        if (item.status === 'speaking') {
          row.className = "queue-item active";
          statusClass = "speaking";
          statusLabel = "Konuşuyor";
        } else if (item.status === 'done') {
          row.className = "queue-item done";
          statusLabel = "Konuştu";
        } else {
          row.className = "queue-item";
        }

        if (item.busted) {
          row.className = "queue-item busted";
          statusClass = "busted";
          statusLabel = "☠️ ELENDİ";
        }
        if (item.connected === false) {
          row.className = "queue-item busted";
          statusClass = "busted";
          statusLabel = "🚪 AYRILDI";
        }

        row.innerHTML = `
          <div class="queue-item-left">
            <span class="score-rank">${idx + 1}</span>
            <div class="queue-avatar">${item.name.charAt(0).toUpperCase()}</div>
            <span class="score-name">${item.name}${item.name === this.myPlayerName ? ' (Sen)' : ''}</span>
          </div>
          <span class="queue-status ${statusClass}">${statusLabel}</span>
        `;
        queueBox.appendChild(row);
      });
    }
  }

  clientSetupWheelTurn(data) {
    const msgBox = document.getElementById('client-wheel-msg');
    const interactPanel = document.getElementById('client-wheel-interaction-panel');
    
    if (data.wheelPlayerName === this.myPlayerName) {
      msgBox.innerHTML = `🎉 Çark sırası sizde! Sunucu ekranındaki çarkı çevirmek için düğmeye basın.`;
      interactPanel.innerHTML = `
        <button id="btn-client-spin-wheel" class="btn btn-action" style="width: 100%;">ÇARKINIZI ÇEVİRİN!</button>
      `;
      
      document.getElementById('btn-client-spin-wheel').addEventListener('click', () => {
        if (window.gameAudio) window.gameAudio.playSelect();
        this.sendToHost({ type: 'CLIENT_SPIN_WHEEL_CLICK' });
        interactPanel.innerHTML = `<p style="font-weight: 700; color: var(--neon);">Çark Çevriliyor...</p>`;
      });
    } else {
      msgBox.innerHTML = `Çark Sırası: <strong>${data.wheelPlayerName}</strong>'da.`;
      interactPanel.innerHTML = `<p style="color: var(--text-muted);">Çarkın durmasını bekleyin...</p>`;
    }
  }

  clientSetupVotingScreen(data) {
    const box = document.getElementById('client-voting-candidates');
    box.innerHTML = "";
    
    document.getElementById('client-voted-badge').style.display = 'none';

    // Kendimiz hariç diğer oyuncuları listele
    this.players.forEach(player => {
      if (player.name !== this.myPlayerName) {
        const btn = document.createElement('button');
        btn.className = "btn btn-secondary candidate-btn";
        btn.innerHTML = `
          <span class="candidate-avatar">${this.avatarHtml(player)}</span>
          <span>${player.name}</span>
        `;
        btn.style.padding = "1rem";
        btn.style.fontSize = "1.1rem";
        btn.style.borderRadius = "12px";

        btn.addEventListener('click', () => {
          if (window.gameAudio) window.gameAudio.playSelect();
          
          this.sendToHost({
            type: 'CLIENT_VOTE_CAST',
            voterName: this.myPlayerName,
            candidateName: player.name
          });

          // Arayüzü kilitle
          box.innerHTML = "";
          document.getElementById('client-voted-badge').style.display = 'block';
        });
        box.appendChild(btn);
      }
    });
  }

  clientUpdatePlayersList(playersData) {
    this.players = playersData.map(p => ({
      name: p.name,
      score: p.score,
      busted: p.busted,
      ready: p.ready,
      isAdmin: p.isAdmin || false,
      isMuted: p.isMuted || false,
      photo: p.photo || null
    }));

    // Lobi oyuncu sayısını güncelle
    const countSpan = document.getElementById('client-player-count');
    if (countSpan) countSpan.innerText = this.players.length;

    // Lobi oyuncu listesi kutusunu doldur (host lobisiyle aynı satır tasarımı: hl-player-row)
    const listBox = document.getElementById('client-players-list-box');
    if (listBox) {
      if (this.players.length === 0) {
        listBox.innerHTML = '<div class="hl-empty"><i class="fa-solid fa-hourglass-half"></i><br>Oyuncular bekleniyor...</div>';
      } else {
        listBox.innerHTML = "";
        this.players.forEach(p => {
          const row = document.createElement('div');
          row.className = "hl-player-row";

          const readyLabel = p.ready
            ? '<i class="fa-solid fa-circle-check text-neon"></i> Hazır'
            : '<i class="fa-solid fa-clock" style="opacity:0.6;"></i> Bekliyor';
          const crown = p.isAdmin ? '<i class="fa-solid fa-crown text-gold" style="margin-left:0.35rem;"></i>' : '';
          const muteIcon = p.isMuted ? '<i class="fa-solid fa-volume-xmark text-red" style="margin-left:0.35rem;"></i>' : '';
          const isMe = p.name === this.myPlayerName;

          row.innerHTML = `
            <div class="hl-avatar">${this.avatarHtml(p)}</div>
            <div style="display:flex; flex-direction:column; flex:1; min-width:0;">
              <span class="hl-player-name">${p.name}${isMe ? ' <span style="color:var(--pink-light); font-weight:600;">(Sen)</span>' : ''}${crown}${muteIcon}</span>
              <span class="hl-player-type">${readyLabel}</span>
            </div>
          `;
          listBox.appendChild(row);
        });
      }
    }

    // Co-Admin ise başlat butonunu göster
    const me = this.players.find(p => p.name === this.myPlayerName);
    const btnClientStart = document.getElementById('btn-client-start-game');
    if (btnClientStart) {
      if (me && me.isAdmin) {
        btnClientStart.style.display = 'block';
      } else {
        btnClientStart.style.display = 'none';
      }
    }

    this.updateLobbyLeaderboard();
    this.updateSidebarScores();
  }

  // --- HABERLEŞME YARDIMCILARI (COMMUNICATION HELPERS) ---

  // Host: Herkese mesaj yayınlar
  sendToAllClients(msg) {
    // 1. WebRTC client'larına gönder
    this.players.forEach(p => {
      if (p.channel === 'webrtc' && p.connection && p.connection.open) {
        p.connection.send(msg);
      }
    });

    // 2. Yerel BroadcastChannel'a gönder
    this.bc.postMessage(msg);
  }

  // Host: Belirli bir oyuncuya özel mesaj gönderir
  sendToSpecificPlayer(player, msg) {
    if (player.name === this.myPlayerName) {
      // Host kendi rolünü alıyorsa: client ekranı yerine host kartını doldur
      if (msg.type === 'ASSIGN_ROLE') {
        this._hostApplyOwnRole(msg);
      } else {
        this.handleClientIncomingData(msg);
      }
    } else if (player.channel === 'webrtc' && player.connection) {
      if (player.connection.open) player.connection.send(msg);
    } else if (player.channel === 'broadcast') {
      // BroadcastChannel üzerinden adına etiketleyip gönder
      this.bc.postMessage({
        ...msg,
        targetPlayerName: player.name
      });
    }
  }

  _hostApplyOwnRole(data) {
    // Host'un kendi rol kartını doldur (host-reveal ekranındaki kart)
    const cardOwner = document.getElementById('host-card-owner');
    const cardRole = document.getElementById('host-card-role');
    const cardBack = document.getElementById('host-card-back');
    const cardForbiddenList = document.getElementById('host-card-forbidden-list');
    const cardWrapper = document.getElementById('host-role-card-wrapper');

    if (!cardOwner) return;

    cardOwner.innerText = this.myPlayerName;
    cardRole.innerText = data.role;
    cardForbiddenList.innerHTML = '';

    if (data.role === 'Köstebek') {
      cardRole.style.color = 'var(--red)';
      cardBack.className = 'role-card-back is-mole';
      const span = document.createElement('span');
      span.style.color = 'var(--red)';
      span.innerText = 'Diğer oyuncuların ortak mesleğini tahmin et!';
      cardForbiddenList.appendChild(span);
    } else {
      cardRole.style.color = 'var(--neon)';
      cardBack.className = 'role-card-back';
      if (data.forbiddenWords && data.forbiddenWords.length > 0) {
        data.forbiddenWords.forEach(word => {
          const tag = document.createElement('span');
          tag.className = 'forbidden-word-tag';
          tag.innerText = word;
          cardForbiddenList.appendChild(tag);
        });
      }
    }

    // Kartı kapalı konuma sıfırla (tıklayınca açılacak)
    if (cardWrapper) cardWrapper.classList.remove('flipped');
  }

  // Client: Host'a mesaj gönderir
  sendToHost(msg) {
    if (this.connToHost && this.connToHost.open) {
      this.connToHost.send(msg);
    }
    // Paralel BroadcastChannel ile yerel sekme haberleşmesi
    this.bc.postMessage(msg);
  }

  hostBroadcastPlayersList() {
    const list = this.players
      .filter(p => p.connected !== false)
      .map(p => ({
        name: p.name,
        score: p.score,
        busted: p.busted,
        ready: p.ready,
        isAdmin: p.isAdmin || false,
        isMuted: p.isMuted || false,
        photo: p.photo || null
      }));

    this.sendToAllClients({
      type: 'PLAYERS_UPDATE',
      players: list
    });
  }

  isActiveSpeakerMe() {
    if (this.currentSpeakerIdx === -1 || this.speakingQueue.length === 0) return false;
    const speakerRealIdx = this.speakingQueue[this.currentSpeakerIdx];
    const speakerName = this.players[speakerRealIdx] ? this.players[speakerRealIdx].name : "";
    return speakerName === this.myPlayerName;
  }

  // --- SOHBET (SIDEBAR CHAT) SİSTEMİ ---
  // Kurallar: küfür yok (mevcut ProfanityFilter kullanılır), emoji yok, spam yok
  // (kişi başı bekleme süresi + karakter limiti), her oyuncunun sabit/farklı bir rengi var.

  // Mesajı temizler/doğrular. showAlertIfLocal=true ise (kendi mesajımız) sorun olursa
  // kullanıcıya uyarı gösterir; false ise (host, başka bir oyuncudan gelen mesajı kontrol
  // ederken) sessizce reddeder.
  sanitizeChatText(raw, showAlertIfLocal = true) {
    if (!raw) return '';
    let text = String(raw).trim();
    if (!text) return '';

    // Emoji ve resim-karakterlerini temizle (sade/tatlı, düz metin sohbet)
    text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\uFE0F]/gu, '');
    text = text.replace(/\s{2,}/g, ' ').trim();
    if (!text) {
      if (showAlertIfLocal) this.showCustomAlert('Mesajın boş görünüyor (emoji tek başına gönderilemez).');
      return '';
    }

    // Uzunluk sınırı (spam/duvar yazısını engeller)
    if (text.length > 120) text = text.substring(0, 120);

    // Küfür / uygunsuz ifade kontrolü
    if (window.ProfanityFilter && window.ProfanityFilter.containsProfanity(text)) {
      if (showAlertIfLocal) this.showCustomAlert('Mesajında uygunsuz bir ifade tespit edildi, gönderilemedi.');
      return '';
    }

    return text;
  }

  // Aynı oyuncunun çok sık mesaj atmasını (spam) engeller. Host bu kontrolü hem
  // kendi mesajı hem de gelen her istemci mesajı için uygular.
  hostCheckChatRateLimit(playerName) {
    if (!this._chatLastSentMap) this._chatLastSentMap = {};
    const now = Date.now();
    const last = this._chatLastSentMap[playerName] || 0;
    if (now - last < 1200) return false;
    this._chatLastSentMap[playerName] = now;
    return true;
  }

  // Mesajı gönderme akışı: Host kendi mesajını doğrudan yayınlar, Client host'a iletir.
  // Dönüş değeri: mesaj gerçekten işleme alındıysa true (input kutusu bu durumda temizlenir).
  sendChatMessage(rawText) {
    const clean = this.sanitizeChatText(rawText, true);
    if (!clean) return false;

    if (this.role === 'host') {
      if (!this.hostCheckChatRateLimit(this.myPlayerName)) {
        this.showCustomAlert('Çok hızlı mesaj gönderiyorsun, biraz yavaşla!');
        return false;
      }
      this.appendChatMessage(this.myPlayerName, clean);
      this.sendToAllClients({ type: 'CHAT_NEW', name: this.myPlayerName, text: clean });
      return true;
    } else if (this.role === 'client') {
      this.sendToHost({ type: 'CHAT_SEND', name: this.myPlayerName, text: clean });
      return true;
    }
    return false;
  }

  // İsme göre sabit bir renk üretir (host/client senkronizasyona gerek kalmadan
  // herkeste aynı isim = aynı renk olur). Küçük, göz yormayan bir palet kullanılır.
  getPlayerChatColor(name) {
    const palette = ['#f472b6', '#34d399', '#60a5fa', '#fbbf24', '#c084fc', '#fb7185', '#2dd4bf', '#a3e635', '#f97316', '#93c5fd'];
    let hash = 0;
    const str = String(name || '?');
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return palette[hash % palette.length];
  }

  // Bir sohbet mesajını kutuya ekler. innerText/textContent kullanıldığı için
  // gönderilen metin asla HTML olarak yorumlanmaz (güvenli). Host ve oyuncu
  // lobisinde ayrı ayrı birer kutu bulunduğu için mesaj her ikisine de yazılır
  // (o an ekranda sadece kendi rolüne ait olan görünür).
  appendChatMessage(name, text) {
    const boxes = document.querySelectorAll('.chat-box-messages');
    if (!boxes.length) return;

    boxes.forEach(box => {
      const row = document.createElement('div');
      row.className = 'chat-msg-row';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'chat-msg-name';
      nameSpan.style.color = this.getPlayerChatColor(name);
      nameSpan.innerText = (name === this.myPlayerName ? 'Sen' : name) + ':';

      const textSpan = document.createElement('span');
      textSpan.className = 'chat-msg-text';
      textSpan.innerText = ' ' + text;

      row.appendChild(nameSpan);
      row.appendChild(textSpan);
      box.appendChild(row);

      // Kutuyu şişirmemek için eski mesajları sınırlı tut
      while (box.children.length > 60) {
        box.removeChild(box.firstChild);
      }

      box.scrollTop = box.scrollHeight;
    });

    if (window.gameAudio) window.gameAudio.playTick();
  }

  clearChatBox() {
    document.querySelectorAll('.chat-box-messages').forEach(box => { box.innerHTML = ''; });
    this._chatLastSentMap = {};
    this._lastLocalChatTs = 0;
  }

  // --- API LOBBY MATCHMAKING FUNCTIONS ---
  // API base URL: Render'da otomatik domain, local'de aynı origin kullanılır.
  // Sunucu URL'i harici bir backend (örn. Render deploy) ise buraya belirt:
  //   this.apiBase = 'https://kostebek-kim.onrender.com';
  // Aksi halde boş bırakın — aynı origin üzerinden çalışır (SPA + API bir arada)
  get apiBase() {
    return window.KOSTEBEK_API_BASE || '';
  }

  registerHostRoom() {
    if (this.role !== 'host' || !this.roomCode) return;
    if (this.lobbyVisibility === 'private') return;
    fetch(`${this.apiBase}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: this.roomCode,
        hostName: this.myPlayerName,
        lobbyName: this.lobbyName,
        playerCount: this.players.filter(p => p.connected !== false).length
      })
    }).catch(err => console.warn("Lobi sunucu kayit hatasi:", err));
  }

  unregisterHostRoom() {
    if (this.role !== 'host' || !this.roomCode) return;
    fetch(`${this.apiBase}/api/rooms/${this.roomCode}`, {
      method: 'DELETE'
    }).catch(err => console.warn("Lobi sunucu silme hatasi:", err));
  }

  fetchPublicRooms() {
    const listContainer = document.getElementById('public-lobby-list');
    if (listContainer) {
      listContainer.innerHTML = '<div class="hl-empty"><i class="fa-solid fa-circle-notch fa-spin text-pink"></i><br>Lobiler yükleniyor...</div>';
    }

    fetch(`${this.apiBase}/api/rooms`)
      .then(res => res.json())
      .then(rooms => {
        this.publicRooms = rooms;
        this.renderPublicRooms();
      })
      .catch(err => {
        console.error("Fetch rooms error:", err);
        if (listContainer) {
          listContainer.innerHTML = '<div class="hl-empty" style="color:#ef4444;"><i class="fa-solid fa-triangle-exclamation"></i><br>Lobi listesi yüklenemedi.<br><small>Sunucu çalışıyor mu?</small></div>';
        }
      });
  }

  renderPublicRooms(filterText = "") {
    const listContainer = document.getElementById('public-lobby-list');
    if (!listContainer) return;

    const term = filterText.trim().toUpperCase();
    const filtered = (this.publicRooms || []).filter(r => {
      return r.code.toUpperCase().includes(term) || 
             r.lobbyName.toUpperCase().includes(term) || 
             r.hostName.toUpperCase().includes(term);
    });

    if (filtered.length === 0) {
      listContainer.innerHTML = '<div class="hl-empty"><i class="fa-solid fa-ghost"></i><br>Aktif lobi bulunamadı.<br><small style="opacity:0.5;">Lobi sahibi herkese açık lobi oluşturunca burada görünür.</small></div>';
      return;
    }

    listContainer.innerHTML = filtered.map(r => `
      <div class="pub-lobby-row">
        <div class="pub-lobby-info">
          <span class="pub-lobby-code">${r.code}</span>
          <span class="pub-lobby-host">${r.lobbyName} <span style="opacity:0.55">(${r.hostName})</span></span>
          <span class="pub-lobby-players"><i class="fa-solid fa-users text-pink"></i> ${r.playerCount}/8 Oyuncu</span>
        </div>
        <button class="btn pub-lobby-join-btn" onclick="
          document.getElementById('pub-join-code').value='${r.code}';
          document.getElementById('modal-servers').classList.remove('active');
          document.getElementById('modal-pub-join').classList.add('active');
          document.getElementById('pub-join-username').focus();
        ">Katıl</button>
      </div>
    `).join('');
  }
}

// Global motor başlatıcı
window.gameEngine = new P2PGameEngine();
