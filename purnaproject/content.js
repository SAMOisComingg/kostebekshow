// Oyun İçerik Veritabanı (Roller, Olaylar, Ödül/Cezalar)
const GAME_CONTENT = {
  roles: [
    {
      name: "Yayıncı",
      description: "İnternette canlı yayın açıp oyun oynayan veya sohbet eden kişi.",
      forbiddenWords: ["yayın", "abone", "chat", "kamera", "bağış", "donasyon", "twitch", "kick", "yayıncı", "mikrofon"]
    },
    {
      name: "Yazılımcı",
      description: "Bilgisayar programları, web siteleri ve uygulamalar kodlayan kişi.",
      forbiddenWords: ["kod", "yazılım", "hata", "bug", "program", "bilgisayar", "klavye", "fonksiyon", "site", "developer"]
    },
    {
      name: "Moderatör",
      description: "Yayın kanallarında veya forumlarda düzeni sağlayan, kuralları uygulayan kişi.",
      forbiddenWords: ["ban", "mute", "kural", "chat", "yetki", "spam", "mod", "engelle", "sunucu", "discord"]
    },
    {
      name: "Taksici",
      description: "Şehir içinde yolcu taşıyan ticari araç sürücüsü.",
      forbiddenWords: ["taksimetre", "yolcu", "trafik", "plaka", "bagaj", "kısa mesafe", "müşteri", "yakıt", "rota", "mazot"]
    },
    {
      name: "Aşçı",
      description: "Mutfakta yemek hazırlayan, tarifleri uygulayan mutfak şefi.",
      forbiddenWords: ["yemek", "mutfak", "tuz", "tarif", "tava", "pişirmek", "lezzet", "bıçak", "fırın", "sos"]
    },
    {
      name: "E-Sporcu",
      description: "Profesyonel düzeyde bilgisayar veya konsol oyunları oynayan rekabetçi oyuncu.",
      forbiddenWords: ["turnuva", "ping", "fps", "takım", "antrenman", "klan", "makro", "maç", "rakip", "klavye"]
    },
    {
      name: "Öğretmen",
      description: "Okulda öğrencilere ders anlatan, onları eğiten kişi.",
      forbiddenWords: ["öğrenci", "ders", "sınav", "not", "sınıf", "tahta", "ödev", "zil", "okul", "karne"]
    },
    {
      name: "Doktor",
      description: "Hastanede hastaları muayene eden ve tedavi uygulayan sağlık çalışanı.",
      forbiddenWords: ["reçete", "hasta", "ilaç", "hastane", "tedavi", "ağrı", "stetoskop", "muayene", "ameliyat", "klinik"]
    },
    {
      name: "Futbolcu",
      description: "Profesyonel olarak yeşil sahalarda top koşturan sporcu.",
      forbiddenWords: ["gol", "maç", "saha", "hakem", "kart", "pas", "antrenman", "kaleci", "krampon", "taraftar"]
    },
    {
      name: "Grafiker",
      description: "Görsel tasarımlar, logolar ve afişler hazırlayan tasarımcı.",
      forbiddenWords: ["tasarım", "logo", "çizim", "katman", "layer", "photoshop", "renk", "görsel", "fırça", "vektör"]
    },
    {
      name: "Kurye",
      description: "Motosiklet veya bisikletle sipariş, paket veya yemek taşıyan kişi.",
      forbiddenWords: ["sipariş", "paket", "adres", "teslim", "motor", "kurye", "bahşiş", "kargo", "lokasyon", "daire"]
    },
    {
      name: "Astronot",
      description: "Uzay araştırmaları için uzaya giden ve orada çalışmalar yapan bilim insanı.",
      forbiddenWords: ["uzay", "roket", "dünya", "yerçekimi", "istasyon", "kapsül", "yörünge", "astronot", "oksijen", "ay"]
    }
  ],

  events: [
    "İnternetin veya elektriğin en kritik anda aniden kesilmesi.",
    "Yanlışlıkla en sadık/en eski destekçinin engellenmesi (banlanması).",
    "İş yerine rötarlı girilmesi/geç kalınması ve bekleyenlerin isyan etmesi.",
    "Çalışma alanına veya masaya aniden çok sıcak bir kahve dökülmesi.",
    "Sponsorlu/Önemli bir anlaşmada yanlış ürünün tanıtılması veya hata yapılması.",
    "Çok önemli bir etkinlik veya maç esnasında pingin 500ms üzerine çıkması.",
    "İşinizin tam ortasında bilgisayarın güncelleme uyarısı verip aniden kapanması.",
    "Çalışma sırasında kapının çalması ve kargocunun ısrarla zile basması.",
    "Ortamdaki bir evcil hayvanın (kedi/köpek) masaya zıplayıp eşyaları devirmesi.",
    "Bir müşterinin/izleyicinin sürekli mantıksız sorular sorarak sabote etmeye çalışması.",
    "Kullandığınız en önemli aracın (araba, bilgisayar, fırın vb.) arıza yapması.",
    "Yanlışlıkla tüm verilerin veya malzemelerin silinmesi/çöpe atılması."
  ],

  rewards: [
    { text: "+3 Puan Kazan!", type: "point", value: 3 },
    { text: "İpucu Al (Köstebeğin mesleğine ait yasaklı kelime)", type: "hint", value: "forbidden" },
    { text: "Sonraki tur cezalardan muafiyet!", type: "immunity", value: true },
    { text: "Bir oyuncunun yasaklı bir kelimesini öğren!", type: "player_hint", value: true },
    { text: "+5 Puan Kazan!", type: "point", value: 5 },
    { text: "Oylamada oyun 2 kat sayılsın!", type: "double_vote", value: true }
  ],

  punishments: [
    { text: "-2 Puan Kaybet!", type: "point", value: -2 },
    { text: "Her cümleye 'Aslında...' ile başla!", type: "accent", value: "aslında" },
    { text: "Hiç hareket etmeden konuş (Robot gibi)!", type: "gesture", value: "robot" },
    { text: "Şive/Aksan kullanarak konuş!", type: "accent", value: "shive" },
    { text: "Her cümlenin sonuna 'kanka' ekle!", type: "accent", value: "kanka" },
    { text: "Konuşma süren bu tur 20 saniye düşsün!", type: "time_penalty", value: 20 },
    { text: "Bu tur fısıldayarak konuş!", type: "voice", value: "whisper" },
    { text: "Sıradaki tur bir kelimen daha yasaklansın!", type: "extra_forbidden", value: true }
  ]
};

// Export if module system is used, otherwise global is fine
if (typeof module !== 'undefined' && module.exports) {
  module.exports = GAME_CONTENT;
}
