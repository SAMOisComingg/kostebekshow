// Küfür / Uygunsuz Kelime Filtresi
// Kullanıcı adı, lobi adı ve profil isminde uygunsuz kelime kontrolü yapar.
//
// Nasıl çalışır:
// 1. Girilen metin küçük harfe çevrilir, Türkçe karakterler sadeleştirilir.
// 2. Sayı/sembol ile harf yerine geçirme (leetspeak) ve boşluk/nokta/tire gibi
//    araya sıkıştırılan karakterler temizlenir (ör: "a.m.k", "s1k1ş" gibi
//    yazımları da yakalamak için).
// 3. Temizlenmiş metin, aşağıdaki BANNED_WORDS listesindeki kelimelerden
//    herhangi birini içeriyor mu diye kontrol edilir.
//
// NOT: Bu tarz basit filtreler %100 hatasız olamaz — bazı nadir durumlarda
// masum bir kelimeyi de yakalayabilir (yanlış pozitif) ya da yaratıcı bir
// yazımı kaçırabilir (yanlış negatif). Listeyi ihtiyaca göre genişletebilir
// ya da daraltabilirsin.

const BANNED_WORDS = [
  // Genel küfür / hakaret kökleri
  "amk", "aq", "mk", "oç", "oc", "piç", "pic",
  "siktir", "sikik", "sikeyim", "sikerim", "sikiyim", "sikim", "sikis", "sikiş",
  "sik", "yarrak", "yarak", "yarrağ", "yarağ",
  "taşak", "tasak", "orospu", "kahpe", "kaltak", "pezevenk",
  "ibne", "gavat", "puşt", "pust", "göt", "got", "götveren", "gotveren",
  "amcık", "amcik", "yavşak", "yavsak",
  "gerizekalı", "gerizekali", "şerefsiz", "serefsiz",
  "dallama", "dangalak", "salak", "aptal herif",
  "sürtük", "surtuk", "kancık", "kancik",
  "ananı", "babanı sikeyim", "anani",
  // Yaygın İngilizce küfürler (uluslararası oyuncular için)
  "fuck", "shit", "bitch", "asshole", "bastard", "dick", "pussy", "cunt", "motherfucker"
];

// Leetspeak / sembol normalizasyon haritası
const LEET_MAP = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's',
  '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i'
};

function normalizeText(str) {
  if (!str) return '';
  let s = str.toLowerCase();

  // Türkçe karakterleri sadeleştir
  s = s
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');

  // Leetspeak / sembol dönüşümü
  s = s.split('').map(ch => LEET_MAP[ch] || ch).join('');

  // Harf ve rakam dışındaki her şeyi (boşluk, nokta, tire, alt çizgi vb.) kaldır
  // — kelimenin araya sembol sıkıştırılarak yazılmasını (ör: "a.m.k") engellemek için.
  s = s.replace(/[^a-z0-9]/g, '');

  return s;
}

function containsProfanity(text) {
  if (!text) return false;
  const normalized = normalizeText(text);
  if (!normalized) return false;

  return BANNED_WORDS.some(word => {
    const normalizedWord = normalizeText(word);
    return normalizedWord && normalized.includes(normalizedWord);
  });
}

window.ProfanityFilter = {
  containsProfanity,
  normalizeText,
  BANNED_WORDS
};
