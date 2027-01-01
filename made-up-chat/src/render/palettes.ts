// The three looks' colours, dark (`d`) and light (`l`), from the sketch. Dark is matched to real screens;
// every light colour is a guess (SPEC, "What is matched and what is guessed").

export interface CodePalette {
  bg: string;
  ink: string;
  bub: string;
  mut: string;
  step: string;
  btn: string;
  edge: string;
  card: string;
  cardEdge: readonly [string, string];
  knob: string;
  off: string;
  pill: string;
  track: string;
}

export interface WebPalette {
  bg: string;
  ink: string;
  bub: string;
  mut: string;
  edge: string;
  card: string;
  cardEdge: string;
  ph: string;
  bar: string;
  url: string;
  bink: string;
  foot: readonly [string, string];
  plus: string;
  fwd: string;
}

export interface WaPalette {
  bg: string;
  dood: string;
  bar: string;
  ink: string;
  me: string;
  them: string;
  tme: string;
  them2: string;
  tick: string;
  link: string;
  sub: string;
  edge: string;
  chip: string;
  btn: string;
}

export const P = {
  code: {
    d: { bg: '#191919', ink: '#FFFFFF', bub: '#1A2531', mut: '#959595', step: '#CFCFCF', btn: '#0E0E0E', edge: '#333333', card: '#222222', cardEdge: ['#8C8C8C', '#C4C4C4'], knob: '#343434', off: '#757575', pill: '#3B3B3B', track: '#3C3C3C' },
    l: { bg: '#FAF9F5', ink: '#141413', bub: '#E3EBF4', mut: '#85847E', step: '#4A4945', btn: '#FFFFFF', edge: '#E2E0D8', card: '#FFFFFF', cardEdge: ['#CFCDC5', '#DEDCD4'], knob: '#F0EEE6', off: '#B0AEA5', pill: '#E8E6DC', track: '#E2E0D8' },
  },
  web: {
    d: { bg: '#191919', ink: '#FFFFFF', bub: '#242424', mut: '#E8E8E8', edge: '#343434', card: '#303030', cardEdge: '#989898', ph: '#BCBCBC', bar: '#343739', url: '#5E6367', bink: '#FFFFFF', foot: ['#212121', '#2B2B2B'], plus: '#191919', fwd: '#95969A' },
    l: { bg: '#FAF9F5', ink: '#141413', bub: '#F0EEE6', mut: '#4A4945', edge: '#E5E3DB', card: '#FFFFFF', cardEdge: '#C9C7BE', ph: '#85847E', bar: '#F2F2F5', url: '#E2E3E7', bink: '#1F2023', foot: ['#F4F4F6', '#EFEFF2'], plus: '#FFFFFF', fwd: '#A9ABB0' },
  },
  whatsapp: {
    d: { bg: '#0A0A0A', dood: '#222222', bar: '#111413', ink: '#FAFAFA', me: '#144D37', them: '#242626', tme: '#A1B8AF', them2: '#A3A4A4', tick: '#99CAFE', link: '#71EB85', sub: '#A3A5A4', edge: '#2E302F', chip: '#131414', btn: '#101111' },
    l: { bg: '#F5F1EB', dood: '#E4DDD3', bar: '#FFFFFF', ink: '#0A0A0A', me: '#D9FDD3', them: '#FFFFFF', tme: '#5E7A66', them2: '#6B6F70', tick: '#1B8AE0', link: '#1B7F4B', sub: '#6B6F70', edge: '#E3E0DB', chip: '#FFFFFF', btn: '#FFFFFF' },
  },
} as const satisfies {
  code: { d: CodePalette; l: CodePalette };
  web: { d: WebPalette; l: WebPalette };
  whatsapp: { d: WaPalette; l: WaPalette };
};
