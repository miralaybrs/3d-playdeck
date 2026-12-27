import { PlayableGameAdapter } from '../engine/sceneSpec';
import {
  CanfieldAdapter,
  FortyThievesAdapter,
  FreeCellAdapter,
  GolfAdapter,
  KlondikeAdapter,
  PyramidAdapter,
  ScorpionAdapter,
  SpiderAdapter,
  TriPeaksAdapter,
  YukonAdapter,
} from './adapters/solitaireAdapters';
import {
  BatakAdapter,
  ElliBirAdapter,
  PistiAdapter,
  SaatFaliAdapter,
  UcKartFaliAdapter,
} from './adapters/tableAndFortuneAdapters';

export function createGameAdapter(gameId: string): PlayableGameAdapter {
  switch (gameId) {
    case 'klondike':
      return new KlondikeAdapter();
    case 'spider':
      return new SpiderAdapter();
    case 'freecell':
      return new FreeCellAdapter();
    case 'tripeaks':
      return new TriPeaksAdapter();
    case 'pyramid':
      return new PyramidAdapter();
    case 'yukon':
      return new YukonAdapter();
    case 'golf':
      return new GolfAdapter();
    case 'forty-thieves':
      return new FortyThievesAdapter();
    case 'scorpion':
      return new ScorpionAdapter();
    case 'canfield':
      return new CanfieldAdapter();
    case 'pisti':
      return new PistiAdapter();
    case 'batak':
      return new BatakAdapter();
    case 'elli-bir':
      return new ElliBirAdapter();
    case 'saat-fali':
      return new SaatFaliAdapter();
    case 'uc-kart-fali':
      return new UcKartFaliAdapter();
    default:
      return new KlondikeAdapter();
  }
}
