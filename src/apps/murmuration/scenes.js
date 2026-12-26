// Set & setting: each scene is a kind of group, grounded in something people
// have actually measured. `mind` holds the simulation settings it changes,
// `paper` the theme it is drawn on unless the visitor picked one.

export const DEFAULTS = {
  // the compass, from the Mur-Mur sketch
  seek: 0.45, // -1 separate .. 1 seek
  align: 0.8, // -1 counter culture .. 1 align
  spread: 0.25, // how different people are from one another
  // the groups
  groups: 6, // 0 leaves everyone on their own
  byOpinion: false, // two groups, joined by what you believe
  gather: false, // groups dissolve into one as their rhythms meet
  stretch: 1.7, // length of a group's body against its width
  wander: 1,
  pace: 1,
  // the mind
  influence: 0.5,
  tolerance: 2.1, // 2.1 listens to everyone, lower only to the like-minded
  committed: 0,
  contagion: 1,
  sync: 0.4,
  weather: 0, // seconds between spontaneous events, 0 for none
  // the drawing
  trails: 1,
  memory: 0.35,
  threads: 1,
  brush: 1.5,
  birds: 1,
  birdSize: 1,
  ties: 0,
  pulse: 0,
  dashed: false,
  colorMode: 3,
};

export const COLOR_MODES = [
  { id: 3, label: 'Group' },
  { id: 0, label: 'Opinion' },
  { id: 1, label: 'Temperament' },
  { id: 2, label: 'Conflict' },
];

export const SCENES = [
  {
    id: 'murmuration',
    paper: 'murmur',
    name: 'One mind',
    line: 'Everyone watches about seven others, and that is enough.',
    source: { label: 'Ballerini et al., 2008', href: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2234121' },
    mind: { reseed: 1 },
  },
  {
    id: 'defaultmode',
    paper: 'notebook',
    name: 'Default mode',
    line: 'Nothing is asked of the group. It wanders.',
    source: { label: 'Mason et al., 2007', href: 'https://pubmed.ncbi.nlm.nih.gov/17234951/' },
    mind: { groups: 9, seek: 0.2, align: 0.6, spread: 0.3, wander: 1.6, stretch: 2.4, pace: 0.6, influence: 0.25, sync: 0, contagion: 0.4, memory: 0.6, reseed: 1 },
  },
  {
    id: 'effervescence',
    paper: 'ember',
    name: 'Effervescence',
    line: 'Separate rhythms find each other and become one pulse.',
    source: { label: 'Pizarro et al., 2022', href: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9473704/' },
    mind: { groups: 8, gather: true, seek: 0.85, align: 0.75, spread: 0.15, stretch: 1.3, sync: 3.2, pulse: 1, influence: 0.8, reseed: 1 },
  },
  {
    id: 'camps',
    paper: 'murmur',
    name: 'Two camps',
    line: 'People only hear those who already agree.',
    source: { label: 'Hegselmann & Krause, 2002', href: 'https://jasss.soc.surrey.ac.uk/5/3/2/2.pdf' },
    mind: { groups: 2, byOpinion: true, seek: 0.6, tolerance: 0.55, influence: 0.9, stretch: 1.5, sync: 0.2, colorMode: 0, reseed: 1 },
  },
  {
    id: 'tipping',
    paper: 'notebook',
    name: 'The quarter',
    line: 'About a quarter refuse to change their minds. That can be enough to turn everyone.',
    source: { label: 'Centola et al., 2018', href: 'https://www.asc.upenn.edu/news-events/news/research-finds-tipping-point-large-scale-social-change' },
    mind: { groups: 5, seek: 0.5, committed: 0.28, influence: 1.2, colorMode: 0, reseed: 2 },
  },
  {
    id: 'counterculture',
    paper: 'murmur',
    name: 'Counter culture',
    line: 'Half the group turns against whatever the group is doing.',
    source: { label: 'Galam, 2004', href: 'https://arxiv.org/abs/cond-mat/0307404' },
    mind: { groups: 4, seek: 0.3, align: 0, spread: 0.75, influence: 1, stretch: 1.4, memory: 0.5, colorMode: 1, reseed: 1 },
  },
  {
    id: 'alarm',
    paper: 'dusk',
    name: 'Alarm',
    line: 'One person flinches. A moment later, everyone has.',
    source: { label: 'Attanasi et al., 2014', href: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4173114' },
    mind: { groups: 3, seek: 0.7, align: 0.95, spread: 0.12, contagion: 1.5, weather: 8, pace: 1.15, reseed: 1 },
  },
  {
    id: 'strangers',
    paper: 'bluepink',
    name: 'Strangers',
    line: 'Close enough to touch, careful not to.',
    source: { label: 'On civil inattention', href: 'https://en.wikipedia.org/wiki/Civil_inattention' },
    mind: { groups: 0, seek: -0.75, align: 0.05, spread: 0.2, pace: 0.45, influence: 0.1, sync: 0, contagion: 0.3, memory: 0.5, colorMode: 0, reseed: 1 },
  },
];

/** Familiar sizes along the way from a room to a city. */
export const GROUPS = [
  { count: 30, name: 'a room' },
  { count: 150, name: 'a village' },
  { count: 1000, name: 'a school' },
  { count: 10000, name: 'a festival' },
  { count: 60000, name: 'a stadium' },
  { count: 250000, name: 'a march' },
  { count: 1000000, name: 'a city' },
];

export const MIN_PEOPLE = 30;
export const MAX_PEOPLE = 1000000;

export const groupName = (count) =>
  GROUPS.reduce((best, g) => (Math.abs(Math.log(g.count / count)) < Math.abs(Math.log(best.count / count)) ? g : best)).name;

// The people slider is logarithmic and lands on round numbers.
const logMin = Math.log(MIN_PEOPLE);
const logMax = Math.log(MAX_PEOPLE);
export const toCount = (t) => {
  const raw = Math.exp(logMin + t * (logMax - logMin));
  const step = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
  return Math.min(MAX_PEOPLE, Math.max(MIN_PEOPLE, Math.round(raw / step) * step));
};
export const toSlider = (count) => (Math.log(count) - logMin) / (logMax - logMin);
