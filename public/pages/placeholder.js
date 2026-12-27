import { bind } from '../services/preferenceService.js';

export function placeholder(message = 'coming') {
  const tip = document.createElement('p');
  tip.className = 'placeholder';
  bind(tip, message);
  return tip;
}
