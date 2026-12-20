import type { Hand } from '../core/types';
import type { Loadout } from '../core/loadout';
import { LoadoutDraft, MEMBER_LABELS, gearChoices, slotLabel } from './loadoutModel';
import { closeScreens } from './screens';
import { TEXT } from './text';
import './hud.css';

export interface LoadoutScreenHandlers {
  save(squad: Loadout[]): void;
  savePreset(index: number, squad: Loadout[]): void;
  back(): void;
}

const HANDS: Hand[] = ['right', 'left'];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

function btn(parent: HTMLElement, cls: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', cls, parent, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/**
 * 装備編集: 青-1..3, four slots per hand, a pick list with one-line blurbs, three presets.
 * 決定 saves and goes back; 戻る goes back and drops the changes.
 */
export function showLoadout(root: HTMLElement, squad: Loadout[], presets: (Loadout[] | null)[], on: LoadoutScreenHandlers): void {
  closeScreens(root);
  const draft = new LoadoutDraft(squad);
  const saved = [...presets];
  const s = el('div', 'screen screen-loadout', root);
  const p = el('div', 'screen-panel loadout-panel', s);
  el('h2', 'screen-heading', p, TEXT.loadout);
  el('p', 'loadout-note', p, TEXT.loadoutNote);
  const cols = el('div', 'loadout-members', p);
  const pick = el('div', 'loadout-pick', p);
  pick.hidden = true;
  const error = el('p', 'loadout-error', p);
  error.setAttribute('role', 'status');
  const presetRow = el('div', 'loadout-presets', p);
  const row = el('div', 'screen-buttons', p);
  const back = (): void => {
    closeScreens(root);
    on.back();
  };
  const ok = btn(row, 'screen-button is-primary', TEXT.save, () => {
    if (draft.error()) return;
    on.save(draft.snapshot());
    back();
  });
  btn(row, 'screen-button', TEXT.back, back);

  let picking: { member: number; hand: Hand; slot: number } | null = null;

  const render = (): void => {
    cols.replaceChildren();
    draft.squad.forEach((l, member) => {
      const col = el('section', 'loadout-member', cols);
      el('h3', 'loadout-member-name', col, MEMBER_LABELS[member]);
      for (const hand of HANDS) {
        const handBox = el('div', 'loadout-hand', col);
        el('div', 'loadout-hand-label', handBox, hand === 'right' ? TEXT.right : TEXT.left);
        const slots = el('div', 'loadout-slots', handBox);
        l[hand].forEach((g, slot) => {
          const label = slotLabel(g);
          const b = btn(slots, `loadout-slot${g ? '' : ' is-empty'}`, label, () => {
            picking = { member, hand, slot };
            render();
          });
          b.setAttribute('aria-label', `${MEMBER_LABELS[member]} ${hand === 'right' ? TEXT.right : TEXT.left} ${slot + 1}: ${label}`);
          const isPicking = picking?.member === member && picking.hand === hand && picking.slot === slot;
          b.classList.toggle('is-picking', isPicking);
          b.setAttribute('aria-expanded', String(isPicking));
        });
      }
    });

    pick.hidden = picking === null;
    pick.replaceChildren();
    if (picking) {
      const target = picking;
      el('div', 'loadout-pick-title', pick, `${MEMBER_LABELS[target.member]} ${target.hand === 'right' ? TEXT.right : TEXT.left} ${target.slot + 1} — ${TEXT.pick}`);
      const list = el('div', 'loadout-pick-list', pick);
      for (const c of gearChoices()) {
        const b = btn(list, 'loadout-choice', '', () => {
          draft.set(target.member, target.hand, target.slot, c.gear);
          picking = null;
          render();
        });
        b.setAttribute('aria-label', c.name);
        el('span', 'loadout-choice-name', b, c.name);
        if (c.blurb) el('span', 'loadout-choice-blurb', b, c.blurb);
        if (draft.squad[target.member][target.hand][target.slot] === c.gear) b.classList.add('is-current');
      }
    }

    const msg = draft.errorText();
    error.textContent = msg;
    error.classList.toggle('is-shown', msg !== '');
    ok.disabled = msg !== '';

    presetRow.replaceChildren();
    saved.forEach((preset, i) => {
      const box = el('div', 'loadout-preset', presetRow);
      el('span', 'loadout-preset-name', box, `プリセット${i + 1}${preset ? '' : TEXT.presetEmpty}`);
      const sv = btn(box, 'screen-button screen-small', TEXT.presetSave, () => {
        if (draft.error()) return;
        saved[i] = draft.snapshot();
        on.savePreset(i, draft.snapshot());
        render();
      });
      sv.setAttribute('aria-label', `プリセット${i + 1}を保存`);
      sv.disabled = msg !== '';
      const ld = btn(box, 'screen-button screen-small', TEXT.presetLoad, () => {
        const p = saved[i];
        if (!p) return;
        draft.load(p);
        picking = null;
        render();
      });
      ld.setAttribute('aria-label', `プリセット${i + 1}を読み込み`);
      ld.disabled = !preset;
    });
  };
  render();
}
