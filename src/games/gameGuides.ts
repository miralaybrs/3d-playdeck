import { LOCALIZED_GUIDES } from '../i18n/guidesLocalized';
import type { LanguageCode } from '../platform/platform';

export interface GameGuide {
  id: string;
  goal: string;
  setup: string;
  rules: string[];
  scoring: string;
  tip: string;
}

export function getGameGuide(gameId: string, lang: LanguageCode): GameGuide {
  if (lang !== 'tr') {
    const loc = LOCALIZED_GUIDES[lang]?.[gameId];
    if (loc) return loc;
  }
  return GAME_GUIDES[gameId] ?? GAME_GUIDES.klondike;
}

export const GAME_GUIDES: Record<string, GameGuide> = {
  klondike: {
    id: 'klondike',
    goal: '52 kartın tamamını türlerine göre (♠ ♥ ♦ ♣) As’tan Papaz’a doğru üstteki 4 temele dizmek.',
    setup: '7 sütuna sırasıyla 1’den 7’ye kadar kart dağıtılır (yalnız en üstteki kartlar açık). Kalan 24 kart sol üstteki destede yer alır.',
    rules: [
      'Sütunlarda kartlar karşıt renk (kırmızı-siyah) ve 1 küçük değerle üst üste dizilir.',
      'Açık ve sıralı kart dizileri toplu halde başka bir sütuna taşınabilir.',
      'Boş kalan sütuna yalnızca Papaz (K) veya K ile başlayan dizi konulabilir.',
      'Üstteki desteye dokunarak 1 veya 3 kart (ayarlardan seçilir) açabilirsin; deste bitince atık sırası korunarak başa döner.',
      'Karta tek dokunarak en uygun yasal hedefe otomatik uçurabilir ya da sürükleyip bırakabilirsin.',
    ],
    scoring: 'Atıktan sütuna +5, temele +10, kapalı kart açma +5, temelden sütuna geri alma -15 puan (en az 0).',
    tip: 'Önce kapalı kartları açan hamleleri tercih et; tüm kartlar açıldığında "Tamamla" butonuyla oyunu otomatik bitirebilirsin.',
  },
  spider: {
    id: 'spider',
    goal: 'Aynı türden Papaz’dan As’a (K → A) 8 tam dizi oluşturup masadan temizlemek.',
    setup: '2 deste (104 kart) kullanılır. 10 sütunun ilk 4’üne 6, diğer 6’sına 5 kart dağıtılır; kalan 50 kart destededir. Üstten 1, 2 veya 4 tür zorluğu seçilebilir.',
    rules: [
      'Herhangi bir açık kart veya aynı türden azalan dizi, türden bağımsız olarak 1 büyük kartın üstüne konulabilir.',
      'Birlikte taşınacak dizinin tamamı aynı türden ve ardışık azalan olmalıdır.',
      'Boş sütuna herhangi bir kart veya geçerli dizi konulabilir.',
      'Desteye dokunduğunda her sütuna 1 açık kart dağıtılır; ancak masada boş sütun varken dağıtım yapılamaz.',
      'Aynı türden eksiksiz K → A dizisi oluştuğunda 13 kart otomatik kaldırılır.',
    ],
    scoring: '500 puanla başlanır; her hamle -1, tamamlanan her K → A dizisi +100 puan kazandırır.',
    tip: 'Mümkün olduğunca aynı türden kartları bir araya topla ve boş sütunları geçici depo gibi kullan.',
  },
  freecell: {
    id: 'freecell',
    goal: '52 açık kartın tamamını üst sağdaki 4 temele (♠ ♥ ♦ ♣) As’tan Papaz’a dizmek.',
    setup: 'Tüm 52 kart açık şekilde 8 sütuna (ilk 4’ünde 7, diğerlerinde 6) dağıtılır. Üst solda 4 boş serbest hücre bulunur.',
    rules: [
      'Sütunlarda karşıt renk ve 1 küçük değer kuralıyla dizilim yapılır.',
      'Üst soldaki 4 hücrenin her birine geçici olarak tek kart park edilebilir.',
      'Boş sütunlara herhangi bir kart (veya kapasiteye sığan sıralı dizi) konulabilir.',
      'Toplu taşıma kapasitesi boş hücre ve boş sütun sayısına göre otomatik hesaplanır: (boşHücre + 1) × 2^(boşSütun).',
    ],
    scoring: 'Temele gönderilen her kart +10 puan kazandırır. 52 kart temellere ulaştığında kazanırsın.',
    tip: 'Hücreleri erken doldurma; en az 1–2 hücreyi boş bırakmak uzun dizileri taşımak için kritik avantaj sağlar.',
  },
  tripeaks: {
    id: 'tripeaks',
    goal: 'Üç tepeyi oluşturan 28 kartın tamamını alttaki atık yığınına toplayarak temizlemek.',
    setup: '28 kart 4 sırada (3, 6, 9, 10) üç tepe oluşturacak şekilde dizilir; yalnız en alt 10 kart açıktır. 1 kart atıkta, 23 kart destededir.',
    rules: [
      'Örtülmemiş açık bir kart, atığın üstündeki karttan 1 büyük veya 1 küçükse dokunarak atığa alabilirsin.',
      'Papaz (K) ile As (A) birbirine komşudur (K → A veya A → K oynanabilir).',
      'Altındaki iki kart kalkınca üstteki kapalı kart otomatik açılır.',
      'Uygun kart kalmadığında desteden yeni bir kart çekebilirsin (bu işlem seriyi sıfırlar).',
    ],
    scoring: 'Seri (kombo) arttıkça her kart n puan verir (1, 2, 3...). Her tepe zirvesi +15, tam temizlik +50 bonus kazandırır.',
    tip: 'Desteden çekmeden önce en uzun zinciri kuracak sırayı seç; yüksek kombo skorunu katlar.',
  },
  pyramid: {
    id: 'pyramid',
    goal: 'Toplamı 13 eden serbest kart çiftlerini eşleştirerek 7 sıralı piramidi temizlemek.',
    setup: '28 açık kart 7 sıralı piramit (1’den 7’ye) halinde dizilir. Kalan 24 kart sol alttaki destededir.',
    rules: [
      'Altındaki iki kart kalkmış olan her piramit kartı ve atığın üst kartı serbesttir.',
      'Değerleri toplamı 13 yapan iki serbest karta sırayla dokunarak ikisini birden kaldır (A=1, J=11, Q=12, K=13).',
      'Serbest bir Papaz (K = 13) tek dokunuşla doğrudan kalkar.',
      'Desteden atığa kart çekebilirsin; desteden toplam 3 tur geçme hakkın vardır.',
    ],
    scoring: 'Her çift +10, her Papaz +5, piramit temizlenince kalan her tur hakkı +20 bonus puan verir.',
    tip: 'İlk karta dokunduğunda altın metalik parıltıyla seçilir; 13’ü tamamlayan eşini (ör. 8+5, Q+A, J+2) seçerek kaldır.',
  },
  yukon: {
    id: 'yukon',
    goal: 'Deste olmadan 7 sütundaki 52 kartı üstteki 4 temele (A → K) toplamak.',
    setup: '1. sütunda 1 açık kart; 2–7. sütunlarda sırasıyla 1–6 kapalı kart ve her birinin üstünde 5 açık kart bulunur.',
    rules: [
      'Herhangi bir açık kart, üstündeki tüm kartlarla birlikte taşınabilir — üstteki kartların sıralı olması gerekmez!',
      'Taşınan yığının en altındaki kart, hedef sütunun üst kartından 1 küçük ve karşıt renkte olmalıdır.',
      'Boş sütuna yalnızca Papaz (K) veya K ile başlayan yığın konulabilir.',
      'Temellere aynı türden A’dan K’ye tek kart gönderilir.',
    ],
    scoring: 'Temele gönderilen her kart +10, açılan her kapalı kart +5 puan verir.',
    tip: 'Sırasız yığın taşıma özgürlüğünü kullanarak kapalı kartları olabildiğince erken açığa çıkar.',
  },
  golf: {
    id: 'golf',
    goal: '7 sütundaki 35 açık kartı atık yığınına zincirleyerek en düşük puanla (0 veya eksi) bitirmek.',
    setup: '7 sütunda 5’er açık kart dizilir. Altta 1 atık kartı ve 16 kartlık deste yer alır.',
    rules: [
      'Her sütunun yalnızca en altındaki (en üst erişilebilir) kartı oynanabilir.',
      'Atığın üst kartından 1 büyük veya 1 küçük olan sütun kartına dokunarak atığa gönder.',
      'Dönüşlü mod aktiftir: Papaz (K) ile As (A) birbirine bağlanabilir.',
      'Hamle kalmadığında desteden yeni kart çek.',
    ],
    scoring: 'Düşük puan iyidir! Sütunlarda kalan kart sayısı puanındır; masayı tamamen temizlersen eksi kalan deste sayısı kadar bonus alırsın.',
    tip: 'Önce aynı sayıdan birden fazla sütunu açacak hamlelere öncelik ver.',
  },
  'forty-thieves': {
    id: 'forty-thieves',
    goal: '2 desteden oluşan 104 kartı üstteki 8 temele türlerine göre (A → K) dizmek.',
    setup: '10 sütunun her birine 4’er açık kart dağıtılır; kalan 64 kart sol üstteki destededir.',
    rules: [
      'Sütunlarda yalnızca AYNI TÜRDEN ve 1 küçük kart üst üste konulabilir (ör. 7♠ üzerine 6♠).',
      'Boş sütunlara herhangi bir kart konulabilir.',
      'Boş sütun sayısına bağlı olarak aynı türden ardışık diziler toplu taşınabilir (en fazla 2^boşSütun kart).',
      'Desteden tek kart çekilir; dikkat: atık bittiğinde desteye geri dönmez!',
    ],
    scoring: 'Temellere yerleştirilen her kart +5 puan kazandırır. 104 kart tamamlandığında kazanırsın.',
    tip: 'En az 1–2 boş sütun açmaya çalış; boş sütunlar çoklu taşıma ve sıkışan kartları kurtarma anahtarıdır.',
  },
  scorpion: {
    id: 'scorpion',
    goal: 'Aynı türden 4 tam K → A dizisini sütunlarda oluşturup masayı temizlemek.',
    setup: '7 sütuna 7’şer kart (49 kart) dağıtılır; ilk 4 sütunun en alt 3 kartı kapalıdır. Sol üstte 3 kartlık yedek bulunur.',
    rules: [
      'Herhangi bir açık kart, üstündeki tüm kartlarla (sırasız olsa bile) birlikte taşınabilir.',
      'Hedef sütunun üst kartı aynı türden ve 1 büyük olmalıdır (ör. 9♥ üzerine 8♥).',
      'Boş sütuna yalnızca Papaz (K) veya K ile başlayan yığın konulabilir.',
      'Sol üstteki 3 yedek kart tek seferlik olarak ilk 3 sütuna 1’er adet dağıtılır.',
      'Aynı türden tam K → A dizisi oluşunca 13 kart otomatik kaldırılır.',
    ],
    scoring: 'Tamamlanan her K → A dizisi +100, açılan her kapalı kart +5 puan kazandırır.',
    tip: 'Yedek 3 kartı hemen dağıtma; önce kapalı kartları açıp boş sütunlara Papazları yerleştir.',
  },
  canfield: {
    id: 'canfield',
    goal: '13 kartlık yedeği ve desteyi kullanarak 52 kartı üst sağdaki 4 temele tamamlamak.',
    setup: 'Solda 13 kartlık yedek (en üstü açık), üstte 1 başlangıç temel kartı, 4 sütunda 1’er açık kart ve 34 kartlık deste bulunur.',
    rules: [
      'İlk açılan temel kartının değeri tüm 4 temelin başlangıç sayısıdır (ör. 7 ile başladıysa 7→8→...→K→A→...→6).',
      'Sütunlarda karşıt renk, 1 küçük kuralı geçerlidir ve A üstüne K döngüsel olarak gelebilir.',
      'Bir sütun başka bir sütuna yalnızca bütün olarak taşınabilir.',
      'Boş kalan sütun yedekten otomatik dolar. Deste sınırsız turla döner.',
    ],
    scoring: 'Temele gönderilen her kart +10 puan kazandırır.',
    tip: 'Önceliğin soldaki 13 kartlık yedeği eritmek olsun; yedek bittiğinde oyun çok rahatlar.',
  },
  pisti: {
    id: 'pisti',
    goal: 'Yerdeki kartları toplayıp Pişti yaparak 101 puana ilk ulaşan taraf olmak.',
    setup: 'Yere 4 kart (yalnız en üstteki açık ve Vale değil), her oyuncuya 4’er kart dağıtılır. Eller bittikçe desteden 4’er dağıtılır.',
    rules: [
      'Sıra sendeyken elindeki bir karta dokunarak (veya ortaya sürükleyerek) masaya at.',
      'Attığın kart yerdeki üst kartla aynı değerdeyse ya da Vale (J) ise yerdeki tüm yığını alırsın.',
      'Yerde tek kart varken aynı değerle almak +10 Pişti, Vale’yi Vale ile almak +20 Pişti kazandırır.',
      'Tek karta farklı bir değerken Vale atmak Pişti sayılmaz; destenin son kartıyla Pişti olmaz.',
      'El sonunda yerde kalan kartlar son alan tarafa gider.',
    ],
    scoring: 'Her As +1, her Vale +1, Sinek 2 (2♣) +2, Karo 10 (10♦) +3, en çok kart +3 puan artı Piştiler.',
    tip: 'Elindeki Vale’yi (J) yerde değerli kartlar (A, 10♦, 2♣) veya kalabalık yığın biriktiğinde kullan!',
  },
  batak: {
    id: 'batak',
    goal: 'İhalede taahhüt ettiğin el sayısını tutturarak (veya en çok eli alarak) en yüksek puana ulaşmak.',
    setup: '4 oyuncuya 13’er kart dağıtılır. Kart büyüklüğü A > K > Q > J > 10 ... > 2 şeklindedir.',
    rules: [
      'İhale aşamasında alttaki butonlardan 5–13 arası teklif ver ya da Pas geç (herkes pas geçerse dağıtıcı 4 ile alır).',
      'İhaleyi kazanan koz türünü (♠ ♥ ♦ ♣) seçer ve ilk kartı atar.',
      'Açılan tür elinde varsa o türü oynamak ve masadaki en büyüğü geçebiliyorsan yükseltmek zorunludur (ele koz çakılmışsa yükseltme aranmaz).',
      'Açılan tür yoksa koz atmak zorunludur. Koz kırılmadan (masaya koz inmeden) kozla başlanamaz.',
    ],
    scoring: 'İhaleci teklifini tutturursa aldığı el × 10, tutturamazsa -(ihale × 10) alır. Diğer oyuncular aldıkları el × 10 kazanır.',
    tip: 'İhalede uzun koz rengindeki As ve Papaz sayını temel al; gereksiz yüksek tekliften kaçın.',
  },
  'elli-bir': {
    id: 'elli-bir',
    goal: 'En az 51 puanlık per açıp elindeki tüm kartları diğer oyunculardan önce bitirmek.',
    setup: '2 deste + 2 Joker (106 kart) kullanılır. Başlayana 15, diğer 3 oyuncuya 14’er kart verilir. Başlayan ilk turda çekmeden 1 kart atar.',
    rules: [
      'Tur başında desteden veya bir önceki atıktan kart çek (atıktan alınan kart aynı turda per açmada kullanılmalıdır).',
      'Per: Aynı türden en az 3 ardışık (A-2-3 veya Q-K-A; K-A-2 olmaz) ya da farklı türlerden 3–4 aynı değer.',
      'İlk açışta perlerinin toplamı en az 51 puan olmalıdır (2–10 kendi değeri, J/Q/K = 10, A = 11 veya A-2-3’te 1).',
      'Elinde 51+ puanlık geçerli perler oluştuğunda alttaki "Per Aç" butonuna basıp masaya indirebilir, ardından 1 kart atarak turu bitirebilirsin.',
    ],
    scoring: 'En az ceza puanı kazanır: Açamayan 100 ceza, açan elindeki kartların toplamı kadar ceza alır (eldeki Joker 25; Jokerle bitilirse cezalar 2 kat).',
    tip: 'Yüksek değerli perleri (K, Q, J, A) birleştirerek ilk 51 eşiğini hızla aşmaya odaklan.',
  },
  'saat-fali': {
    id: 'saat-fali',
    goal: '4. Papaz (K) açılmadan önce saat kadranındaki 52 kartın tamamını açarak niyetini test etmek.',
    setup: '52 kart kapalı şekilde 4’erli 13 yığına ayrılır: 1–12 saat konumları (A..Q) çemberde, 13. yığın (K) ortada yer alır.',
    rules: [
      'Ortadaki yığına veya "Kart Aç" butonuna dokunarak ilk kartı aç.',
      'Açılan kart, değerine karşılık gelen saat konumunun altına yerleştirilir ve o konumun en üstteki kapalı kartı açılır.',
      'Dilersen alttaki "Tamamla" butonuyla falın otomatik akışını izleyebilirsin.',
      '4. Papaz (K) açıldığı anda fal durur.',
    ],
    scoring: '4. Papaz açıldığında 52 kartın tamamı açılmışsa "Niyetin olacak", değilse "Bu sefer olmadı" sonucu çıkar.',
    tip: 'Tamamen şansa dayalı klasik bir niyet falıdır — sadece eğlence amaçlıdır.',
  },
  'uc-kart-fali': {
    id: 'uc-kart-fali',
    goal: 'Niyet tutup desteden seçeceğin 3 kartla Geçmiş, Şimdi ve Gelecek yorumunu görmek.',
    setup: '52 kartlık kapalı deste ritüel adımlarıyla hazırlanır: Niyet → Karıştır → Kes → Seç (3) → Aç → Yorum.',
    rules: [
      'Alttaki butonu takip ederek sırasıyla "Niyet Ettim", "Desteyi Karıştır" ve "Desteyi Kes" adımlarını tamamla.',
      'Kartlar yelpaze gibi açıldığında içinden 3 farklı kart seç (sırasıyla Geçmiş, Şimdi, Gelecek konumlarına yerleşir).',
      '"Kartları Aç" butonuna bastığında 3 kart çevrilir ve tür-değer temalarına göre yorumun hazırlanır.',
    ],
    scoring: 'Kupa: sevgi/aile · Karo: para/haber · Sinek: iş/yol/kısmet · Maça: sabır/engel aşma temalarını taşır.',
    tip: 'Tüm yorumlar yapıcı ve pozitif tonda hazırlanmıştır — tamamen eğlence amaçlıdır.',
  },
};
