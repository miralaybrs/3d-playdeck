export type Suit = 'S' | 'H' | 'D' | 'C'; // Maça, Kupa, Karo, Sinek
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

export interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
  faceUp: boolean;
  joker?: boolean;
}

export type GameEventType =
  | 'DEAL'
  | 'MOVE'
  | 'FLIP'
  | 'RECYCLE'
  | 'INVALID_MOVE'
  | 'SCORE'
  | 'WIN';

export interface GameEvent {
  type: GameEventType;
  cardIds?: string[];
  from?: string;
  to?: string;
  deltaScore?: number;
  reason?: string;
}

export interface GameModule<State, Move, Options = Record<string, unknown>> {
  id: string;
  deal(seed: number, options?: Options): State;
  legalMoves(state: State): Move[];
  apply(state: State, move: Move): { state: State; events: GameEvent[] };
  isOver(state: State): { over: boolean; won?: boolean; winners?: number[] };
  score(state: State): number[];
}

export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'] as const;
export const RANKS: readonly Rank[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const;

export function isRedSuit(suit: Suit): boolean {
  return suit === 'H' || suit === 'D';
}

export function isOppositeColor(a: Suit, b: Suit): boolean {
  return isRedSuit(a) !== isRedSuit(b);
}

export function getCardTextureKey(card: Card): string {
  if (card.joker) {
    return isRedSuit(card.suit) ? 'joker_red' : 'joker_black';
  }
  return `${card.suit}_${card.rank}`;
}

export type GameCategory = 'solitaire' | 'table' | 'fortune';

export interface GameCatalogItem {
  id: string;
  number: number;
  title: string;
  category: GameCategory;
  subtitle: string;
  color: string;
  iconUrl: string;
  ready: boolean;
}

export const GAME_CATALOG: GameCatalogItem[] = [
  { id: 'klondike', number: 1, title: 'Klondike', category: 'solitaire', subtitle: 'Klasik 7 sütunlu solitaire', color: '#38bdf8', iconUrl: './icons/klondike.png', ready: true },
  { id: 'spider', number: 2, title: 'Spider', category: 'solitaire', subtitle: '1, 2 veya 4 tür · 10 sütun', color: '#a78bfa', iconUrl: './icons/spider.png', ready: false },
  { id: 'freecell', number: 3, title: 'FreeCell', category: 'solitaire', subtitle: '52 açık kart · stratejik hücreler', color: '#f87171', iconUrl: './icons/freecell.png', ready: false },
  { id: 'tripeaks', number: 4, title: 'TriPeaks', category: 'solitaire', subtitle: 'Üç tepe · seri kombo puanı', color: '#84cc16', iconUrl: './icons/tripeaks.png', ready: false },
  { id: 'pyramid', number: 5, title: 'Pyramid', category: 'solitaire', subtitle: 'Toplamı 13 olan çiftleri temizle', color: '#f59e0b', iconUrl: './icons/pyramid.png', ready: false },
  { id: 'yukon', number: 6, title: 'Yukon', category: 'solitaire', subtitle: 'Sırasız yığın taşıma özgürlüğü', color: '#60a5fa', iconUrl: './icons/yukon.png', ready: false },
  { id: 'golf', number: 7, title: 'Golf', category: 'solitaire', subtitle: '±1 zincirleme hızlı turlar', color: '#34d399', iconUrl: './icons/golf.png', ready: false },
  { id: 'forty-thieves', number: 8, title: 'Forty Thieves', category: 'solitaire', subtitle: '2 deste · 8 temel zorlu meydan okuma', color: '#eab308', iconUrl: './icons/forty-thieves.png', ready: false },
  { id: 'scorpion', number: 9, title: 'Scorpion', category: 'solitaire', subtitle: 'Aynı türden K→A dizileri', color: '#fb7185', iconUrl: './icons/scorpion.png', ready: false },
  { id: 'canfield', number: 10, title: 'Canfield', category: 'solitaire', subtitle: '13 kartlık yedek ve döngüsel temel', color: '#2dd4bf', iconUrl: './icons/canfield.png', ready: false },
  { id: 'pisti', number: 11, title: 'Pişti', category: 'table', subtitle: '2 veya 4 eşli klasik Türk oyunu', color: '#fb923c', iconUrl: './icons/pisti.png', ready: false },
  { id: 'batak', number: 12, title: 'İhaleli Batak', category: 'table', subtitle: '4 oyuncu · ihale ve koz stratejisi', color: '#f472b6', iconUrl: './icons/batak.png', ready: false },
  { id: 'elli-bir', number: 13, title: '51', category: 'table', subtitle: '2 deste + 2 joker · per açma & işleme', color: '#818cf8', iconUrl: './icons/elli-bir.png', ready: false },
  { id: 'saat-fali', number: 14, title: 'Saat Falı', category: 'fortune', subtitle: '12 saat konumu + orta niyet açılımı', color: '#fbbf24', iconUrl: './icons/saat-fali.png', ready: false },
  { id: 'uc-kart-fali', number: 15, title: 'Üç Kart Falı', category: 'fortune', subtitle: 'Geçmiş · Şimdi · Gelecek yorumu', color: '#c084fc', iconUrl: './icons/uc-kart-fali.png', ready: false },
];
