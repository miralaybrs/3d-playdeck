import { createDeck, createRng, shuffle } from '../../engine/rng';
import { Card, GameEvent, GameModule, Rank, Suit } from '../../engine/types';

export type UcKartPhase = 'NIYET' | 'KARISTIR' | 'KES' | 'SEC' | 'AC' | 'YORUM';

export interface UcKartFaliState {
  seed: number;
  phase: UcKartPhase;
  deck: Card[];
  selected: Card[]; // 0..3 distinct cards: [Geçmiş, Şimdi, Gelecek]
  interpretations: string[];
}

export type UcKartFaliMove =
  | { type: 'NEXT_PHASE' }
  | { type: 'PICK_CARD'; cardId: string };

const SUIT_THEME: Record<Suit, string> = {
  H: 'sevgi, aile ve gönül bağları',
  D: 'bereket, maddi akış ve güzel haberler',
  C: 'iş, yeni yollar ve kısmet',
  S: 'sabır, farkındalık ve engelleri aşma gücü',
};

const RANK_THEME: Record<Rank, string> = {
  1: 'yepyeni bir başlangıç',
  2: 'anlamlı bir buluşma',
  3: 'güzel bir gelişme',
  4: 'huzurlu bir denge',
  5: 'taze bir değişim',
  6: 'beklenmedik bir yardım',
  7: 'sabırlı bir bekleyiş',
  8: 'hızlı bir hareket',
  9: 'kalpteki bir dilek',
  10: 'güzel bir tamamlanma',
  11: 'haber getiren genç bir enerji',
  12: 'yol gösteren bilge bir kadın etkisi',
  13: 'güçlü ve güvenilir bir destek',
};

const POSITION_TEMPLATES: [string[], string[], string[]] = [
  [
    'Geçmişte {suit} alanında {rank} izleri bugünkü duruşunu şekillendirmiş.',
    'Yakın geçmişteki {rank} deneyimi, {suit} konusunda sana değerli bir tecrübe kazandırmış.',
    'Geride kalan dönemde {suit} ekseninde yaşanan {rank} bugün hâlâ yönünü aydınlatıyor.',
  ],
  [
    'Şimdi tam olarak {suit} odağında {rank} enerjisinin içindesin; anı sakinlikle değerlendir.',
    'Bugünkü tablo {suit} alanında {rank} fırsatına işaret ediyor; iç sesine kulak ver.',
    'İçinde bulunduğun dönemde {rank} rüzgarı {suit} tarafında taze bir pencere açıyor.',
  ],
  [
    'Önümüzdeki dönemde {suit} konusunda {rank} seni gülümsetecek bir ivme getirebilir.',
    'Gelecek adımlarda {suit} yolunda {rank} ile ferah ve yapıcı bir süreç öne çıkıyor.',
    'Yaklaşan günlerde {rank} teması {suit} alanında keyifli bir kapı aralayabilir.',
  ],
];

function buildInterpretation(card: Card, posIdx: 0 | 1 | 2, seed: number): string {
  const rng = createRng(seed + posIdx * 97 + card.rank * 13);
  const list = POSITION_TEMPLATES[posIdx];
  const tpl = list[Math.floor(rng() * list.length)];
  const labels = ['Geçmiş', 'Şimdi', 'Gelecek'];
  return `${labels[posIdx]}: ${tpl
    .replace('{suit}', SUIT_THEME[card.suit])
    .replace('{rank}', RANK_THEME[card.rank])}`;
}

function cloneState(s: UcKartFaliState): UcKartFaliState {
  return {
    ...s,
    deck: s.deck.map((c) => ({ ...c })),
    selected: s.selected.map((c) => ({ ...c })),
    interpretations: [...s.interpretations],
  };
}

export const ucKartFaliGame: GameModule<UcKartFaliState, UcKartFaliMove> = {
  id: 'uc-kart-fali',

  deal(seed: number): UcKartFaliState {
    const deck = shuffle(createDeck(1, false), seed).map((c) => ({ ...c, faceUp: false }));
    return {
      seed,
      phase: 'NIYET',
      deck,
      selected: [],
      interpretations: [],
    };
  },

  legalMoves(state: UcKartFaliState): UcKartFaliMove[] {
    if (state.phase === 'YORUM') return [];
    if (state.phase === 'SEC') {
      return state.deck
        .filter((c) => !state.selected.some((s) => s.id === c.id))
        .map((c) => ({ type: 'PICK_CARD', cardId: c.id }));
    }
    return [{ type: 'NEXT_PHASE' }];
  },

  apply(state: UcKartFaliState, move: UcKartFaliMove): { state: UcKartFaliState; events: GameEvent[] } {
    const invalid = (reason: string) => ({
      state,
      events: [{ type: 'INVALID_MOVE' as const, reason }],
    });
    const next = cloneState(state);
    const events: GameEvent[] = [];

    if (move.type === 'NEXT_PHASE') {
      if (next.phase === 'NIYET') {
        next.phase = 'KARISTIR';
      } else if (next.phase === 'KARISTIR') {
        next.deck = shuffle(next.deck, next.seed + 101);
        next.phase = 'KES';
      } else if (next.phase === 'KES') {
        const cutAt = 18 + (next.seed % 16);
        next.deck = [...next.deck.slice(cutAt), ...next.deck.slice(0, cutAt)];
        next.phase = 'SEC';
      } else if (next.phase === 'AC') {
        next.selected.forEach((c) => (c.faceUp = true));
        next.interpretations = next.selected.map((c, idx) =>
          buildInterpretation(c, idx as 0 | 1 | 2, next.seed)
        );
        next.phase = 'YORUM';
        events.push({ type: 'WIN' });
      } else {
        return invalid('Bu aşamada kart seçmelisin.');
      }
      events.push({ type: 'MOVE' });
      return { state: next, events };
    }

    if (move.type === 'PICK_CARD') {
      if (next.phase !== 'SEC') return invalid('Kart seçme aşamasında değil.');
      if (next.selected.some((c) => c.id === move.cardId)) {
        return invalid('Aynı kart iki kez seçilemez.');
      }
      const idx = next.deck.findIndex((c) => c.id === move.cardId);
      if (idx === -1) return invalid('Kart destede yok.');
      const card = next.deck.splice(idx, 1)[0];
      card.faceUp = false;
      next.selected.push(card);
      events.push({ type: 'MOVE', cardIds: [card.id] });
      if (next.selected.length === 3) {
        next.phase = 'AC';
      }
      return { state: next, events };
    }

    return invalid('Geçersiz işlem.');
  },

  isOver(state: UcKartFaliState) {
    return { over: state.phase === 'YORUM', won: state.phase === 'YORUM' };
  },

  score(state: UcKartFaliState) {
    return [state.selected.length];
  },
};
