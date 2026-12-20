import type { TeamId } from '../core/types';
import { DIFFICULTIES, DIFFICULTY_LABEL, type Difficulty } from '../data/difficulty';
import { M1_TEAMS } from '../data/teams';
import type { MatchResult } from '../sim/match';
import { TEAM_COLORS } from './palette';
import { TEXT, resultHeading } from './text';
import './hud.css';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

function button(parent: HTMLElement, label: string, onClick: () => void, primary = false): HTMLButtonElement {
  const b = el('button', primary ? 'screen-button is-primary' : 'screen-button', parent, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** Removes any title, pause or result screen. */
export function closeScreens(root: HTMLElement): void {
  for (const s of root.querySelectorAll('.screen')) s.remove();
}

function screen(root: HTMLElement, kind: string): HTMLDivElement {
  closeScreens(root);
  const s = el('div', `screen screen-${kind}`, root);
  return el('div', 'screen-panel', s);
}

/** Closes the screen, then runs the action. */
const then = (root: HTMLElement, fn: () => void) => () => {
  closeScreens(root);
  fn();
};

export interface TitleMore {
  onTraining: (d: Difficulty) => void;
  onLoadout: (d: Difficulty) => void;
}

/**
 * The title: a difficulty choice (one pressed button of three) above 試合開始, which starts with that choice,
 * then 訓練場 and 装備編集. Each passes the chosen difficulty on.
 */
export function showTitle(root: HTMLElement, difficulty: Difficulty, onStart: (d: Difficulty) => void, more?: TitleMore): void {
  const p = screen(root, 'title');
  el('h1', 'screen-logo', p, TEXT.title);
  let chosen = difficulty;
  const group = el('div', 'screen-difficulty', p);
  group.setAttribute('role', 'group');
  const label = el('span', 'screen-difficulty-label', group, TEXT.difficulty);
  label.id = 'difficulty-label';
  group.setAttribute('aria-labelledby', label.id);
  const buttons = DIFFICULTIES.map((d) => {
    const b = button(group, DIFFICULTY_LABEL[d], () => {
      chosen = d;
      for (const [i, x] of buttons.entries()) x.setAttribute('aria-pressed', String(DIFFICULTIES[i] === chosen));
    });
    b.classList.add('screen-choice');
    b.setAttribute('aria-pressed', String(d === chosen));
    return b;
  });
  const actions = el('div', 'screen-actions', p);
  button(actions, TEXT.start, then(root, () => onStart(chosen)), true).focus();
  if (more) {
    button(actions, TEXT.training, then(root, () => more.onTraining(chosen)));
    button(actions, TEXT.loadout, then(root, () => more.onLoadout(chosen)));
  }
  el('p', 'screen-controls', p, TEXT.controls);
}

/** With onLoadout (the training ground), the buttons read 続ける / 装備編集 / タイトルへ. */
export function showPause(root: HTMLElement, onResume: () => void, onQuit: () => void, onLoadout?: () => void): void {
  const p = screen(root, 'pause');
  el('h2', 'screen-heading', p, TEXT.pause);
  const row = el('div', 'screen-buttons', p);
  button(row, onLoadout ? TEXT.resumeTraining : TEXT.resume, then(root, onResume), true);
  if (onLoadout) button(row, TEXT.loadout, then(root, onLoadout));
  button(row, TEXT.toTitle, then(root, onQuit));
}

const teamName = (id: TeamId): string => M1_TEAMS.find((t) => t.id === id)?.name ?? id;

export function showResult(root: HTMLElement, result: MatchResult, onRetry: () => void, onTitle: () => void): void {
  const p = screen(root, 'result');
  el('h2', 'screen-heading', p, resultHeading(result.reason));
  const table = el('table', 'result-table', p);
  const headRow = el('tr', '', el('thead', '', table));
  for (const h of TEXT.resultColumns) el('th', '', headRow, h).scope = 'col';
  const body = el('tbody', '', table);
  for (const r of result.table) {
    const tr = el('tr', r.team === result.survivalTeam ? 'is-survivor' : '', body);
    tr.style.setProperty('--team', TEAM_COLORS[r.team]);
    const name = el('td', 'result-team', tr);
    el('span', 'hud-dot', name);
    name.append(teamName(r.team));
    for (const v of [r.kills, r.survival, r.total]) el('td', 'result-num', tr, String(v));
  }
  const row = el('div', 'screen-buttons', p);
  button(row, TEXT.retry, then(root, onRetry), true);
  button(row, TEXT.toTitle, then(root, onTitle));
}

/** A line of status text over the game (loading, waiting for a click). Empty text removes it. */
export function setStatus(root: HTMLElement, text: string): void {
  let s = root.querySelector<HTMLDivElement>('.status');
  if (!text) {
    s?.remove();
    return;
  }
  s ??= el('div', 'status', root);
  s.textContent = text;
}
