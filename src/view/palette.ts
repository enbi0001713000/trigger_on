import type { TeamId } from '../core/types';

/** Squad colours. */
export const TEAM_COLORS: Record<TeamId, string> = {
  blue: '#2f5fd0',
  red: '#d04040',
  green: '#3aa060',
  yellow: '#d0b030',
};

/** Pastel walls, one per building colour index (cityMap.BUILDING_COLORS = 5). */
export const BUILDING_PALETTE = ['#f4c7a1', '#a9d6e5', '#f7e3a3', '#c5e1a5', '#e7c6e7'];

export const OUTLINE_RGB: [number, number, number] = [0.1, 0.1, 0.13];
