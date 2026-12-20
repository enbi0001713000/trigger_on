import type { Hand, LimbId, TeamId } from '../core/types';
import type { Combatant } from '../sim/combatant';
import type { MatchEvent, MatchSim } from '../sim/match';
import { GEARS } from '../data/gears';
import type { CommandChoice } from './input';
import { TEAM_COLORS } from './palette';
import { TEXT, coreText, feedText, handText, hitText, remainingText } from './text';
import './hud.css';

const FEED_SEC = 5;
/** How long 「ワイヤーを張れません」 stays up. */
const WIRE_REFUSED_SEC = 1.5;
const FEED_MAX = 5;
const HANDS: Hand[] = ['right', 'left'];
const LIMBS: LimbId[] = ['armL', 'armR', 'legL', 'legR'];
const WHEEL: CommandChoice[] = ['regroup', 'move', 'focus', 'free'];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

/** Writes only when the text changes, so a frame does not touch the layout needlessly. */
function setText(e: HTMLElement, t: string): void {
  if (e.textContent !== t) e.textContent = t;
}

function setClass(e: Element, cls: string, on: boolean): void {
  if (e.classList.contains(cls) !== on) e.classList.toggle(cls, on);
}

const FIGURE_SVG = `
<svg viewBox="0 0 60 100" class="hud-figure" aria-hidden="true">
  <circle data-part="head" cx="30" cy="12" r="9"/>
  <rect data-part="torso" x="19" y="23" width="22" height="32" rx="7"/>
  <rect data-part="armR" x="43" y="24" width="8" height="30" rx="4"/>
  <rect data-part="armL" x="9" y="24" width="8" height="30" rx="4"/>
  <rect data-part="legR" x="31" y="57" width="9" height="38" rx="4"/>
  <rect data-part="legL" x="20" y="57" width="9" height="38" rx="4"/>
</svg>`;

/** The in-match overlay: timer, scores, the watched member's core and hands, teammates, feed, crosshair, wheel. */
export class Hud {
  private readonly box: HTMLDivElement;
  private readonly timer: HTMLDivElement;
  private readonly score: HTMLOListElement;
  private readonly feed: HTMLOListElement;
  private readonly selfPanel: HTMLDivElement;
  private readonly selfName: HTMLDivElement;
  private readonly core: HTMLDivElement;
  private readonly coreFill: HTMLDivElement;
  private readonly figure: SVGElement;
  private readonly hands: Record<Hand, { label: HTMLDivElement; slots: HTMLLIElement[] }>;
  private readonly mates: { c: Combatant; row: HTMLLIElement; fill: HTMLDivElement; state: HTMLSpanElement }[] = [];
  private readonly wheel: HTMLDivElement;
  private readonly wheelItems: Record<CommandChoice, HTMLDivElement>;
  private readonly fps: HTMLDivElement;
  private readonly feedItems: { text: string; until: number }[] = [];
  private readonly scoreRows = new Map<TeamId, { row: HTMLLIElement; total: HTMLElement }>();
  private readonly off: () => void;
  private focus: Combatant;
  private feedDirty = true;
  private readonly lastHit: HTMLDivElement;
  private readonly cloakTag: HTMLDivElement;
  private readonly wireTag: HTMLDivElement;
  /** Until when the last refused wire of the focus is reported. */
  private wireRefusedUntil = -Infinity;
  private readonly training: boolean;

  constructor(
    root: HTMLElement,
    private readonly sim: MatchSim,
    opts: { training?: boolean } = {},
  ) {
    this.training = opts.training ?? false;
    sim.wires.on((e) => {
      if (e.c === this.focus) this.wireRefusedUntil = sim.time + WIRE_REFUSED_SEC;
    });
    this.box = el('div', 'hud', root);
    setClass(this.box, 'is-training', this.training);
    const top = el('div', 'hud-top', this.box);
    this.timer = el('div', 'hud-timer', top);
    this.score = el('ol', 'hud-score', top);
    for (const t of sim.setup.teams) {
      const row = el('li', 'hud-score-row', this.score);
      row.style.setProperty('--team', TEAM_COLORS[t.id]);
      el('span', 'hud-dot', row);
      el('span', 'hud-score-name', row, t.name);
      const total = el('b', 'hud-score-total', row, '0');
      this.scoreRows.set(t.id, { row, total });
    }
    this.feed = el('ol', 'hud-feed', this.box);
    this.lastHit = el('div', 'hud-lasthit', this.box);
    this.cloakTag = el('div', 'hud-cloak', this.box);
    this.wireTag = el('div', 'hud-cloak hud-wire', this.box);
    el('div', 'hud-crosshair', this.box);
    el('div', 'hud-scope', this.box);

    this.selfPanel = el('div', 'hud-self', this.box);
    this.selfPanel.insertAdjacentHTML('afterbegin', FIGURE_SVG);
    this.figure = this.selfPanel.querySelector('svg')!;
    const coreBox = el('div', 'hud-core', this.selfPanel);
    this.selfName = el('div', 'hud-self-name', coreBox);
    this.core = el('div', 'hud-core-text', coreBox);
    this.coreFill = el('div', 'hud-bar-fill', el('div', 'hud-bar hud-core-bar', coreBox));

    const handsBox = el('div', 'hud-hands', this.box);
    const mkHand = (hand: Hand) => {
      const h = el('div', `hud-hand hud-hand-${hand}`, handsBox);
      const label = el('div', 'hud-hand-label', h);
      const list = el('ol', 'hud-slots', h);
      const slots = [0, 1, 2, 3].map(() => el('li', 'hud-slot', list));
      return { label, slots };
    };
    this.hands = { right: mkHand('right'), left: mkHand('left') };

    const player = sim.player();
    this.focus = player ?? sim.combatants[0];
    const matesBox = el('ol', 'hud-mates', this.box);
    for (const c of sim.combatants) {
      if (!player || c === player || c.team !== player.team) continue;
      const row = el('li', 'hud-mate', matesBox);
      row.style.setProperty('--team', TEAM_COLORS[c.team]);
      el('span', 'hud-mate-name', row, c.member.name);
      const fill = el('div', 'hud-bar-fill', el('div', 'hud-bar', row));
      const state = el('span', 'hud-mate-state', row);
      this.mates.push({ c, row, fill, state });
    }

    this.wheel = el('div', 'hud-wheel', this.box);
    this.wheelItems = {} as Record<CommandChoice, HTMLDivElement>;
    for (const w of WHEEL) this.wheelItems[w] = el('div', `hud-wheel-item hud-wheel-${w}`, this.wheel, TEXT.wheel[w]);

    el('div', 'hud-spectating', this.box, TEXT.spectating);
    this.fps = el('div', 'hud-fps', this.box);

    this.off = sim.on((ev) => this.onEvent(ev));
    this.showWheel(false);
    this.setFocus(this.focus, false);
    this.setScoped(false);
    this.setFps(null);
    this.update();
  }

  /** Whose core and hands are shown; spectating shows the banner and hides the crosshair. */
  setFocus(c: Combatant, spectating: boolean): void {
    this.focus = c;
    setClass(this.box, 'is-spectating', spectating);
  }

  showWheel(open: boolean, selected: CommandChoice | null = null): void {
    setClass(this.wheel, 'is-open', open);
    for (const w of WHEEL) setClass(this.wheelItems[w], 'is-selected', open && w === selected);
  }

  setScoped(scoped: boolean): void {
    setClass(this.box, 'is-scoped', scoped);
  }

  /** null hides the counter. */
  setFps(fps: number | null): void {
    setClass(this.fps, 'is-shown', fps !== null);
    if (fps !== null) setText(this.fps, `FPS ${Math.round(fps)}`);
  }

  update(): void {
    const sim = this.sim;
    const now = sim.time;
    setText(this.timer, remainingText(sim.setup.rules.timeLimit, now));

    for (const r of sim.score.table()) {
      const row = this.scoreRows.get(r.team);
      if (row) setText(row.total, String(r.total));
    }
    const player = sim.player();
    if (player) for (const [team, { row }] of this.scoreRows) setClass(row, 'is-mine', team === player.team);

    const c = this.focus;
    setText(this.selfName, c.member.name);
    setText(this.core, coreText(c.body.gauge, c.body.maxGauge));
    this.coreFill.style.width = `${Math.max(0, (c.body.gauge / c.body.maxGauge) * 100).toFixed(1)}%`;
    this.selfPanel.style.setProperty('--team', TEAM_COLORS[c.team]);
    for (const limb of LIMBS) setClass(this.figure.querySelector(`[data-part="${limb}"]`)!, 'is-lost', c.body.limbs[limb].lost);
    setClass(this.figure, 'is-out', c.isOut);
    setText(this.cloakTag, c.cloaked ? TEXT.cloaked : '');
    const wireText = now < this.wireRefusedUntil ? TEXT.wireRefused : sim.wires.pending(c) ? TEXT.wirePending : '';
    setText(this.wireTag, wireText);

    for (const hand of HANDS) {
      const slot = c.hands[hand];
      const h = this.hands[hand];
      setText(h.label, handText(hand, slot.slots[slot.active], c.split, sim.combat.daggersReady(c, hand, now), sim.combat.chargeOf(c, hand, now), sim.combat.throwArmed(c, hand, now)));
      const armLost = c.body.limbs[hand === 'right' ? 'armR' : 'armL'].lost;
      setClass(h.label, 'is-disabled', armLost);
      const switching = now < slot.switchingUntil;
      h.slots.forEach((li, i) => {
        const g = slot.slots[i];
        setText(li, g ? GEARS[g].name : '');
        setClass(li, 'is-empty', !g);
        setClass(li, 'is-active', i === slot.active);
        setClass(li, 'is-switching', i === slot.active && switching);
      });
    }

    for (const m of this.mates) {
      const out = m.c.isOut;
      m.fill.style.width = `${out ? 0 : Math.max(0, (m.c.body.gauge / m.c.body.maxGauge) * 100).toFixed(1)}%`;
      setText(m.state, out ? TEXT.out : '');
      setClass(m.row, 'is-out', out);
    }

    while (this.feedItems.length && this.feedItems[0].until <= now) {
      this.feedItems.shift();
      this.feedDirty = true;
    }
    if (this.feedDirty) {
      this.feed.replaceChildren(...this.feedItems.map((f) => el('li', 'hud-feed-item', undefined, f.text)));
      this.feedDirty = false;
    }
  }

  dispose(): void {
    this.off();
    this.box.remove();
  }

  private onEvent(ev: MatchEvent): void {
    if (ev.type === 'damage') {
      const { e } = ev;
      if (this.training && e.attacker === this.sim.player() && e.victim !== e.attacker) {
        setText(this.lastHit, hitText(e.victim.member.name, e.hit.part, e.outcome.gaugeDamage, e.outcome.becameOut));
      }
      return;
    }
    if (ev.type !== 'out') return;
    const team = ev.credited ? (this.sim.setup.teams.find((t) => t.id === ev.credited)?.name ?? null) : null;
    this.feedItems.push({ text: feedText(ev.victim.member.name, team), until: ev.time + FEED_SEC });
    while (this.feedItems.length > FEED_MAX) this.feedItems.shift();
    this.feedDirty = true;
  }
}
