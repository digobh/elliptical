// Asset registry for the game. Review them in /game/asset-viewer/.
// status: 'draft' (being reviewed) | 'locked' (approved – don't change without a reason)
import { AIRCRAFT } from './aircraft.js?v=70';
import { VALLEY } from './valley.js?v=70';

export const STATUS = {
  'star-runner': 'draft', raider: 'draft', 'hero-jet': 'draft', drone: 'draft', hornet: 'draft', interceptor: 'draft', 'balloon-mine': 'draft',
  airstrip: 'draft', pine: 'draft', oak: 'draft', rock: 'draft', mountain: 'draft', hill: 'draft',
  cloud: 'draft', island: 'draft', cabin: 'draft', bridge: 'draft', ridge: 'draft', arch: 'draft',
};

export const ASSETS = [...AIRCRAFT, ...VALLEY].map((a) => ({ ...a, status: STATUS[a.id] ?? 'draft', stage: 'valley' }));
