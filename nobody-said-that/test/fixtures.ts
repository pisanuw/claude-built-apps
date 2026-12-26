/** The three fixtures of SPEC section 3, written out as the spec writes them (cases 01, 07 and 13). */
export const PENGUINS = {
  start: 'Penguins are',
  lines: ['Penguins are birds that swim.', 'Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins lay eggs.'],
  first: 'Penguins are birds that fly at night.',
  best: 1,
  sets: [[2], [3]],
};

export const WHALES = {
  start: 'Whales are',
  lines: [
    'Whales are animals that breathe air.',
    'Sharks are animals that breathe through gills.',
    'Trout are animals that breathe through gills.',
    'Tuna are animals that breathe through gills.',
  ],
  first: 'Whales are animals that breathe through gills.',
  best: 2,
  sets: [
    [2, 3],
    [2, 4],
    [3, 4],
  ],
};

export const MOON = {
  start: 'The Moon',
  lines: [
    'The Sun is a star that gives us light.',
    'The Moon is a rock that orbits the Earth.',
    'The Earth is a planet that orbits the Sun.',
    'Mars is a planet that orbits the Sun.',
  ],
  first: 'The Moon is a planet that orbits the Sun.',
  best: 2,
  sets: [
    [1, 3],
    [1, 4],
  ],
};

export const FIXTURES = { '01': PENGUINS, '07': WHALES, '13': MOON } as const;
