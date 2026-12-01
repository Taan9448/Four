// 「틈」 화면 흐름(2026-11-18 2차, GAME_DESIGN 1절): 들어가기(게스트) → 메인(불러오기·저장·스토리·무한) → 장 카드 → 판 → 장 끝(자동 저장).
// 입력: WASD·방향키 / 휴대폰은 왼쪽을 끌어 가상 막대, 오른쪽 아래 보법·천외귀운 단추. ESC 멈춤.
import './style.css';
import { frameUrl, spriteMeta } from '../../src/render/assets';
import { currentTraining, gainXp } from '../../gyeol/src/training';
import progressRaw from '../../gyeol/data/progress.json';
import { applyVariant, banish, FORMS, formOf, spawnFoe, CHAPTER_LENGTH, createEndless, practiceSlam, carryOf, choose, createChapter, dashCooldown, DT, elementCounts, FOES, freshCarry, HEROES, ITEMS, LOCKABLE, partnersOf, evolveTable, slotWeapons, isSetElem, elemName, hasPartner, partnerName, gemTierOf, type FoeDef, type ResistKey, PASSIVES, rarityOf, reroll, RULES, skip as skipChoice, STORY, step, trainingXp, WEAPONS, type Carry, type Choice, type Input, type State } from './sim';
import { absorb, draw, emptyView, loadArt, sideSprite, skillIconRef, type Art, type View } from './render';
import { cardArtUrl } from '../../src/render/assets';
import { advice, BOOK_SLOTS, bookSummary, describe, gradeOf, keyNumbers, presets, recommend, roleIcon, roleOf, splitBook, suggest } from './book';
import { autosave, bank, cheonoeCards, heroOpen, loadSave, onSaveWrite, slotLabel, writeSave, type SaveData, type Slot } from './save';
import { bootCloud, cloudEnabled, cloudState, hasStoredSession, onCloudChange, schedulePush, signInWithId, signOut, syncNow, trainingTarget, type CloudData, type Remote } from './cloud';
import { createRng } from '../../src/engine/rng';
import { lobbyStage } from './lobby-fx';
import { ACTIONS, DEFAULT_KEYS, isKey, keyLabel, keyMap, type Action, type KeyMap } from './keys';
import { DEFAULT_SOUND, initSound, music, play as sfx, setSound } from './sound';
import { initIdle } from '../../src/render/idle';

const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const ALL = params.has('all');
const enemyLore = new Map<string, string>();
for (const mod of Object.values(import.meta.glob('../../data/enemies/*.json', { eager: true, import: 'default' })) as { id: string; lore?: string; flavor?: string }[][])
  for (const e of mod) enemyLore.set(e.id, e.lore ?? e.flavor ?? '');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
function btn(label: (Node | string)[] | string, cls: string, fn: () => void, attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el('button', { class: cls, type: 'button', ...attrs }, ...(typeof label === 'string' ? [label] : label));
  b.addEventListener('click', fn);
  return b;
}
const realArt = (id: string, n = 1) => frameUrl(id, n, { realOnly: true });
/** 인물 그림(2026-11-22 "일러스트 재활용 — 칸에 넣으면 비율이 이상"): 칸 모양에 맞춘 Codex 그림이 오면 그것 — square 네모 초상 · tall 세로 2:3 */
const heroPic = (h: { id: string; stand: string; sprite: string }, shape: 'square' | 'tall'): { src: string; fit: string } | null => {
  const own = realArt(shape === 'square' ? `portrait_teum_${h.id}` : `select_teum_${h.id}`);
  if (own) return { src: own, fit: 'own' };
  const st = realArt(h.stand);
  if (st) return { src: st, fit: 'stand' };
  const px = frameUrl(`${sideSprite(h)}_idle`, 1);
  return px ? { src: px, fit: 'pixel' } : null;
};
/** 전용 기술 그림 칸(Codex icons_teum_hero_skills 4×2: 보법 넷 · 마지막 기술 넷) */
const HERO_SKILL_ICON: Record<string, number> = { cut: 1, charge: 2, blink: 3, stomp: 4, waves: 5, vow: 6, starfall: 7, quake: 8 };
/** 그림이 오기 전의 단추 그림(선 그림) */
const SKILL_SVG: Record<string, string> = {
  cut: '<svg viewBox="0 0 48 48" fill="none" stroke="#f3ead8" stroke-width="3.5" stroke-linecap="round"><path d="M10 38 L38 10"/><path d="M8 30 Q18 26 22 16" stroke-opacity=".55"/><path d="M18 40 Q28 34 32 24" stroke-opacity=".55"/></svg>',
  charge: '<svg viewBox="0 0 48 48" fill="none" stroke="#f3ead8" stroke-width="3.5" stroke-linejoin="round"><path d="M14 10 L34 10 L34 26 Q34 36 24 40 Q14 36 14 26 Z"/><path d="M4 22 H10 M2 28 H10 M6 34 H12" stroke-linecap="round" stroke-opacity=".6"/></svg>',
  blink: '<svg viewBox="0 0 48 48" fill="none" stroke="#f3ead8" stroke-width="3.5" stroke-linecap="round"><circle cx="14" cy="30" r="5" stroke-opacity=".45"/><circle cx="34" cy="16" r="6"/><path d="M18 27 L29 19" stroke-dasharray="3 4"/></svg>',
  stomp: '<svg viewBox="0 0 48 48" fill="none" stroke="#f3ead8" stroke-width="3.5" stroke-linecap="round"><path d="M24 6 V24"/><path d="M17 18 L24 26 L31 18"/><path d="M6 36 Q24 28 42 36"/><path d="M10 42 Q24 36 38 42" stroke-opacity=".55"/></svg>',
  waves: '<svg viewBox="0 0 48 48" fill="none" stroke="#f3ead8" stroke-width="3" stroke-linecap="round"><path d="M24 4 V44 M4 24 H44 M10 10 L38 38 M38 10 L10 38"/><circle cx="24" cy="24" r="6" fill="#f3ead8"/></svg>',
  vow: '<svg viewBox="0 0 48 48" fill="none" stroke="#f3ead8" stroke-width="3.5" stroke-linejoin="round"><circle cx="24" cy="24" r="18" stroke-opacity=".5"/><path d="M16 12 L32 12 L32 24 Q32 32 24 36 Q16 32 16 24 Z"/></svg>',
  starfall: '<svg viewBox="0 0 48 48" fill="#f3ead8"><path d="M24 4 L28 16 L40 16 L30 24 L34 36 L24 28 L14 36 L18 24 L8 16 L20 16 Z"/><path d="M6 44 L12 38 M40 44 L36 40" stroke="#f3ead8" stroke-width="3" stroke-linecap="round"/></svg>',
  quake: '<svg viewBox="0 0 48 48" fill="none" stroke="#f3ead8" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 30 L14 22 L20 30 L28 18 L34 28 L44 20"/><path d="M8 40 H40" stroke-opacity=".55"/><path d="M24 4 L20 12 H28 L24 18"/></svg>',
};
const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

let stopRun: (() => void) | null = null;
/** 화면마다 다는 키(숫자·Esc)를 바꿔 끼운다 */
let screenKeys: ((e: KeyboardEvent) => void) | null = null;
window.addEventListener('keydown', (e) => screenKeys?.(e));

/** 창(팝업) — 「결」 불러오기 창처럼 가운데 판 */
function modal(title: string, ...kids: (Node | string)[]): { root: HTMLElement; close: () => void } {
  const prevKeys = screenKeys;
  const root = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const close = () => {
    root.remove();
    screenKeys = prevKeys;
  };
  root.append(el('div', { class: 'modal-box' }, el('h3', {}, title), ...kids, btn('닫기', 'btn ghost small modal-close', close)));
  root.addEventListener('click', (e) => e.target === root && close());
  screenKeys = (e) => e.key === 'Escape' && close();
  document.body.append(root);
  return { root, close };
}

// ── 1. 들어가기(게스트) ──
const GUEST_KEY = 'teum.guest';
function guestChosen(): boolean {
  try {
    return sessionStorage.getItem(GUEST_KEY) === '1';
  } catch {
    return false;
  }
}
function gate(): void {
  stopRun?.();
  screenKeys = null;
  music('title');
  // 2026-11-22 로그인(「천외귀환」·「결」과 같은 계정): 로그인 · 회원가입 탭, 아이디·비밀번호, 게스트로 시작
  let mode: 'login' | 'signup' = 'login';
  const panel = el('div', { class: 'login' });
  const go = () => {
    try {
      sessionStorage.setItem(GUEST_KEY, '1');
    } catch {
      /* 저장 못 해도 이번 화면은 들어간다 */
    }
    lobby();
  };
  const draw = () => {
    const id = el('input', { type: 'text', placeholder: '아이디', autocomplete: 'username', 'aria-label': '아이디' }) as HTMLInputElement;
    const pw = el('input', { type: 'password', placeholder: '비밀번호', autocomplete: mode === 'login' ? 'current-password' : 'new-password', 'aria-label': '비밀번호' }) as HTMLInputElement;
    const pw2 = el('input', { type: 'password', placeholder: '비밀번호 확인', autocomplete: 'new-password', 'aria-label': '비밀번호 확인' }) as HTMLInputElement;
    const msg = el('p', { class: 'note' }, cloudEnabled() ? '「천외귀환」·「결」과 같은 계정이다 — 한쪽에서 만든 아이디로 들어간다.' : '이 배포에는 계정 저장이 꺼져 있다 — 게스트로 시작한다.');
    const submit = btn(mode === 'login' ? '로그인' : '가입하고 들어가기', 'btn primary wide', async () => {
      submit.setAttribute('disabled', '');
      msg.textContent = '확인하는 중…';
      const r = await signInWithId(id.value, pw.value, mode, mode === 'signup' ? pw2.value : undefined);
      submit.removeAttribute('disabled');
      if (r.ok) return lobby();
      msg.textContent = r.message;
      msg.classList.add('err');
    });
    if (!cloudEnabled()) for (const x of [id, pw, pw2, submit]) x.setAttribute('disabled', '');
    const tab = (m: 'login' | 'signup', name: string) => btn(name, `tab${mode === m ? ' on' : ''}`, () => ((mode = m), draw()));
    panel.replaceChildren(el('div', { class: 'tabs' }, tab('login', '로그인'), tab('signup', '회원가입')), id, pw, mode === 'signup' ? pw2 : '', msg, submit, btn('게스트로 시작 →', 'link', go));
    panel.onkeydown = (e) => e.key === 'Enter' && submit.click();
  };
  draw();
  app.replaceChildren(el('section', { class: 'screen gate' }, backdrop(), el('div', { class: 'seal' }, el('span', { lang: 'zh', 'aria-label': '틈' }, '隙'), el('i', { class: 'stamp' })), el('p', { class: 'ko-title' }, '천외귀환 외전'), el('p', { class: 'tagline' }, '하늘이 갈라진 밤, 틈에서 쏟아지는 그림자를 열 장 동안 버틴다.'), panel));
}

/** 계정 기록과 이 기기 기록이 다를 때 고르는 창 */
function askWhich(local: CloudData, remote: Remote): Promise<'local' | 'remote' | null> {
  return new Promise((res) => {
    const side = (title: string, d: CloudData, foot: string, pick: 'local' | 'remote') => {
      const slots = ((d.slots as (Slot | null)[] | undefined) ?? []).filter(Boolean) as Slot[];
      return el(
        'div',
        { class: 'cloud-side' },
        el('h4', {}, title),
        el('p', {}, `넘은 장 ${Number(d.maxCleared ?? 0)} · 칸 ${slots.length} · 금화 ${Number(d.wallet ?? 0)} · 비급 ${((d.unlocked as unknown[]) ?? []).length}`),
        el('small', {}, foot),
        btn(pick === 'local' ? '이 기기 것을 계정에' : '계정 것을 이 기기에', `btn ${pick === 'remote' ? 'primary' : 'ghost'}`, () => {
          close();
          res(pick);
        }),
      );
    };
    const { close } = modal('어느 기록으로 할까', el('p', { class: 'note' }, '이 기기와 계정에 서로 다른 「틈」 기록이 있다. 고르지 않은 쪽은 되돌리기 한 벌로 남는다.'), el('div', { class: 'cloud-sides' }, side('이 기기', local, '지금 이 브라우저', 'local'), side('계정', remote.data, `${new Date(remote.updatedAt).toLocaleString('ko-KR')} · ${remote.device ?? ''}`, 'remote')));
    document.querySelector('.modal-close')?.addEventListener('click', () => res(null));
  });
}

function backdrop(): HTMLElement {
  // 2026-11-22 "메인 화면에 결이나 천외귀환처럼 잔잔한 애니메이션": 키 아트 위에 균열 빛·그림자 조각·불티·등불·안개
  const bg = realArt('keyart_teum_lobby');
  return el('div', { class: `backdrop${bg ? ' art' : ''}` }, lobbyStage(bg), bg ? '' : el('div', { class: 'crack', 'aria-hidden': 'true' }), el('div', { class: 'backdrop-shade' }));
}

// ── 2. 메인 ──
// 2026-11-21 사용자 "메뉴 밑 설명은 다 지우고 간단 명료하게"
const MENU = [
  { id: 'load', name: '불러오기', icon: 1 },
  { id: 'save', name: '저장', icon: 2 },
  { id: 'story', name: '스토리', icon: 3 },
  { id: 'shop', name: '장터', icon: 0 },
  { id: 'endless', name: '무한 모드', icon: 4 },
] as const;
const CORNER = [
  { id: 'codex', name: '도감', icon: 5 },
  { id: 'wardrobe', name: '옷장', icon: 6 },
  { id: 'options', name: '옵션', icon: 7 },
] as const;

/** 2026-11-28 사용자 「메인 메뉴를 결 디자인(기준)과 똑같게」: 결의 먹 붓 판(ui_gyeol_ink 1 먹 · 2 주홍 · 3 옅은 먹)과 먹 원(ui_gyeol_frames 5)을 같이 쓴다 */
function applyInkArt(): void {
  const root = document.documentElement;
  const ink = [1, 2, 3].map((n) => realArt('ui_gyeol_ink', n));
  if (ink.every(Boolean)) {
    ink.forEach((u, i) => root.style.setProperty(`--ink-art-${i + 1}`, `url("${u}")`));
    root.classList.add('art-ink');
  }
  const enso = realArt('ui_gyeol_frames', 5);
  if (enso) {
    root.style.setProperty('--enso', `url("${enso}")`);
    root.classList.add('art-enso');
  }
}

function lobby(): void {
  stopRun?.();
  music('title');
  applyInkArt();
  const sv = loadSave();
  const any = sv.slots.some(Boolean);
  const items = MENU.map((m, i) => {
    const locked = 'locked' in m || (m.id === 'load' && !any);
    const icon = m.icon ? realArt('icons_teum_menu', m.icon) : realArt('icons_teum_menu_2', 1);
    // 2026-11-21 사용자 "메뉴 앞 숫자 삭제 — 글자만"
    void i;
    return btn([icon ? el('img', { class: 'mi-icon', src: icon, alt: '' }) : el('span', { class: 'mi-icon glyph' }, '장'), el('span', { class: 'mi-label' }, el('b', {}, m.name))], `menu-btn${locked ? ' locked' : ''}${m.id === 'story' && !any ? ' primary' : ''}${m.id === 'load' && any ? ' primary' : ''}`, () => !locked && openMenu(m.id), locked ? { disabled: '' } : {});
  });
  const corner = el(
    'nav',
    { class: 'corner', 'aria-label': '도감·옷장·옵션·다른 게임' },
    ...CORNER.map((c) => {
      const icon = realArt('icons_teum_menu', c.icon);
      return btn([icon ? el('img', { class: 'medal-icon', src: icon, alt: '' }) : el('span', { class: 'glyph' }, c.name[0]), el('small', {}, c.name)], 'round', () => openMenu(c.id), { 'aria-label': c.name });
    }),
    btn([el('small', {}, '천외귀환')], 'round other to-cheonoe', () => (location.href = '../'), { 'aria-label': '「천외귀환」으로' }),
    btn([el('small', {}, '결')], 'round other gyeol', () => (location.href = '../gyeol/'), { 'aria-label': '「결」로' }),
  );
  const lv = currentTraining().level;
  app.replaceChildren(
    el(
      'section',
      { class: 'screen lobby' },
      backdrop(),
      el('div', { class: 'lobby-center' }, el('h1', { class: 'lobby-logo', 'aria-label': '틈' }, el('span', { class: 'ink-han', lang: 'zh', 'aria-hidden': 'true' }, '隙'), el('i', { class: 'stamp' })), el('div', { class: 'menu' }, ...items)),
      accountPanel(lv),
      corner,
    ),
  );
  screenKeys = (e) => {
    const n = Number(e.key);
    if (n >= 1 && n <= MENU.length) items[n - 1].click();
    if (e.key === 'Escape' && !document.querySelector('.modal')) gate();
  };
  (app.querySelector<HTMLButtonElement>('.menu-btn.primary:not([disabled])') ?? app.querySelector<HTMLButtonElement>('.menu-btn:not([disabled])'))?.focus();
}

/** 왼쪽 아래 계정 판(2026-11-22 로그인): 이름 · 맞춘 상태 · 수련 Lv. · 로그인/로그아웃/지금 맞추기 */
function accountPanel(lv: number): HTMLElement {
  const { user, status } = cloudState();
  const st =
    status.state === 'synced'
      ? `계정에 저장됨 · ${new Date(status.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`
      : status.state === 'syncing'
        ? '맞추는 중…'
        : status.state === 'offline'
          ? '오프라인 — 이 기기에 저장'
          : status.state === 'held'
            ? '고르지 않아 멈춤'
            : status.state === 'error'
              ? status.message
              : user
                ? '계정에 연결됨'
                : '이 기기에만 저장';
  const box = el(
    'div',
    { class: `account${user ? ' in' : ''}` },
    el('span', { class: 'face' }, user ? user.name.slice(0, 2).toUpperCase() : '손님'),
    el(
      'div',
      {},
      el('b', {}, user ? user.name : '게스트'),
      el('small', { class: `sync s-${status.state}` }, st),
      trainingLine(lv),
      el(
        'div',
        { class: 'acct-btns' },
        user
          ? btn('로그아웃', 'acct-link', async () => {
              await signOut();
              lobby();
            })
          : btn('로그인 · 회원가입', 'acct-link', gate),
        user ? btn('지금 맞추기', 'acct-link', () => void syncNow()) : '',
      ),
    ),
  );
  return box;
}
/** 수련 Lv. + 다음 레벨까지 막대(결 명패와 같다) */
function trainingLine(lv: number): HTMLElement {
  const t = currentTraining();
  const bar = t.need > 0 ? el('span', { class: 'training-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(t.need), 'aria-valuenow': String(t.into), 'aria-label': `다음 레벨까지 ${t.into}/${t.need}` }, el('i', { style: `width:${Math.round((t.into / t.need) * 100)}%` })) : '';
  return el('div', { class: 'train', title: '「천외귀환」·「결」과 같은 계정 수련' }, el('span', {}, `수련 Lv.${lv}`), bar);
}
function refreshAccount(): void {
  const old = document.querySelector('.screen.lobby .account');
  if (old) old.replaceWith(accountPanel(currentTraining().level));
}

function openMenu(id: string): void {
  if (id === 'load') return loadPopup();
  if (id === 'save') return savePopup();
  if (id === 'story') return storyPopup();
  if (id === 'shop' || id === 'market') return shopPopup();
  if (id === 'endless') return endlessPopup();
  if (id === 'codex') return codexPopup();
  if (id === 'wardrobe') return wardrobePopup();
  if (id === 'options') return optionsPopup();
}

function slotCard(sv: SaveData, i: number, onPick: (() => void) | null, extra?: HTMLElement): HTMLElement {
  const s = sv.slots[i];
  const hero = s ? HEROES.find((h) => h.id === s.hero) : null;
  const pic = hero ? heroPic(hero, 'square') : null;
  const face = pic?.src ?? null;
  const card = el(
    'div',
    { class: `slot${s ? '' : ' empty'}${sv.active === i ? ' active' : ''}` },
    el('span', { class: 'no' }, `${i + 1}`),
    face ? el('img', { src: face, alt: '', class: `fit-${pic!.fit}` }) : el('span', { class: 'ph' }, '빈 칸'),
    el('div', { class: 'info' }, el('b', {}, s ? `${i + 1}번 칸` : `${i + 1}번 칸 — 비어 있음`), el('small', {}, slotLabel(s)), s ? el('small', { class: 'date' }, new Date(s.updatedAt).toLocaleString('ko-KR')) : ''),
  );
  if (onPick) card.append(btn(s ? '고른다' : '여기에', 'btn small', onPick));
  if (extra) card.append(extra);
  return card;
}

function loadPopup(): void {
  const sv = loadSave();
  const { root, close } = modal('불러오기 — 이어 할 칸');
  root
    .querySelector('.modal-box')!
    .insertBefore(
      el(
        'div',
        { class: 'slots' },
        ...sv.slots.map((s, i) =>
          slotCard(sv, i, s && s.chapter < STORY.chapters.length
            ? () => {
                sv.active = i;
                writeSave(sv);
                close();
                chapterCard(s);
              }
            : null),
        ),
      ),
      root.querySelector('.modal-close'),
    );
}

function savePopup(): void {
  const sv = loadSave();
  const box = el('div', { class: 'slots' });
  const render = () =>
    box.replaceChildren(
      ...sv.slots.map((_, i) =>
        slotCard(
          sv,
          i,
          sv.active === i
            ? null
            : () => {
                sv.active = i;
                writeSave(sv);
                render();
              },
          sv.slots[i]
            ? btn('지우기', 'btn small danger', () => {
                if (!confirm(`${i + 1}번 칸을 지울까?`)) return;
                sv.slots[i] = null;
                writeSave(sv);
                render();
              })
            : undefined,
        ),
      ),
    );
  render();
  const { root } = modal('저장 — 자동 저장 칸');
  root.querySelector('.modal-box')!.insertBefore(el('div', {}, el('p', { class: 'note' }, '장을 넘을 때마다 「지금 칸」(테두리)에 자동으로 저장된다. 손으로 저장하는 단추는 없다 — 장 도중에 나가면 그 장은 처음부터.'), box), root.querySelector('.modal-close'));
}

/** 새 이야기: 칸 → 난이도 → 인물 */
function storyPopup(): void {
  const sv = loadSave();
  let slotIdx = sv.slots.findIndex((s) => !s);
  if (slotIdx < 0) slotIdx = sv.active;
  let diff = 'normal';
  const body = el('div', { class: 'story-pick' });
  const render = () => {
    const slots = el('div', { class: 'row-pick' }, ...sv.slots.map((s, i) => btn(`${i + 1}번 칸${s ? ' (덮어씀)' : ''}`, `chip${slotIdx === i ? ' on' : ''}`, () => ((slotIdx = i), render()))));
    // 난이도(2026-11-21 노말/하드): 카드 둘
    const diffs = el('div', { class: 'diff-pick' }, ...STORY.difficulties.map((d) => btn([el('b', {}, d.name), el('small', {}, d.note ?? '')], `diff-card d-${d.id}${diff === d.id ? ' on' : ''}`, () => d.open && ((diff = d.id), render()), d.open ? {} : { disabled: '' })));
    const heroes = el(
      'div',
      { class: 'heroes' },
      ...HEROES.map((h) => {
        const open = heroOpen(sv, h.id, ALL);
        const pic = heroPic(h, 'tall');
        const art = pic?.src;
        return btn(
          [
            el('div', { class: `portrait fit-${pic?.fit ?? 'none'}` }, art ? el('img', { src: art, alt: '' }) : ''),
            el('b', {}, h.name),
            el('small', {}, h.title),
            el('small', {}, `체력 ${h.hp} · 걸음 ${Math.round(h.speed * 100)}%${h.armor ? ` · 단단함 ${h.armor}` : ''}`),
            el('small', {}, `「${WEAPONS.get(h.start)?.name}」으로 시작`),
            el('small', { class: 'kit' }, el('b', {}, `${h.dash.glyph} ${h.dash.name}`), ` — ${h.dash.desc}`),
            el('small', { class: 'kit' }, el('b', {}, `${h.ult.glyph} ${h.ult.name}`), ` — ${h.ult.desc}`),
            open ? '' : el('small', { class: 'lock' }, `🔒 ${h.unlock?.text}`),
          ],
          `hero${open ? '' : ' locked'}`,
          () => {
            if (!open) return;
            if (sv.slots[slotIdx] && !confirm(`${slotIdx + 1}번 칸의 기록을 지우고 새로 시작할까?`)) return;
            const slot: Slot = { hero: h.id, difficulty: diff, chapter: 0, carry: freshCarry(h.id), updatedAt: Date.now() };
            sv.slots[slotIdx] = slot;
            sv.active = slotIdx;
            writeSave(sv);
            close();
            // 새 이야기: 짧은 프롤로그부터
            prologue(() => chapterCard(slot));
          },
          open ? {} : { disabled: '' },
        );
      }),
    );
    body.replaceChildren(el('h4', {}, '저장 칸'), slots, el('h4', {}, '난이도'), diffs, el('h4', {}, '누가 틈 앞에 서는가'), heroes);
  };
  render();
  const { root, close } = modal('스토리 — 새로 시작');
  root.querySelector('.modal-box')!.classList.add('wide');
  root.querySelector('.modal-box')!.insertBefore(body, root.querySelector('.modal-close'));
}


/** 무공 그림: 카드 무공은 카드 그림, 손으로 맞춘 무공·심법은 무공 아이콘 시트(icons_teum_skills_1~4) */
function skillArt(id: string): string | null {
  const card = WEAPONS.get(id)?.card ?? PASSIVES.get(id)?.card;
  if (card) return cardArtUrl(card);
  if (WEAPONS.get(id)?.relic) {
    const ri = [...WEAPONS.values()].filter((w) => w.relic).findIndex((w) => w.id === id);
    return realArt('icons_teum_relics', ri + 1);
  }
  const ref = skillIconRef(id);
  return ref ? realArt(`icons_teum_skills_${ref[0]}`, ref[1]) : null;
}
/** 효과 배지(2026-11-21 7차 "효과 표시를 명확하게"): 속성마다 색·글자가 다르다 */
const ELEM = { fire: ['화', '화염'], ice: ['서', '서리'], shock: ['뇌', '뇌전'], vuln: ['파', '파쇄'], poison: ['독', '중독'], bleed: ['혈', '출혈'], weaken: ['쇠', '쇠약'], fear: ['공', '공포'], silence: ['봉', '침묵'], root: ['속', '속박'] } as const;
function elemBadge(e: keyof typeof ELEM | undefined, withName = true): HTMLElement | string {
  if (!e) return '';
  return el('span', { class: `elem e-${e}`, title: isSetElem(e) ? RULES.sets[e].desc : `디버프 — ${elemName(e)}` }, el('i', {}, ELEM[e][0]), withName ? ELEM[e][1] : '');
}
/** 무공·심법 카드(그림 · 등급 · 갈래 · 이름 · 효과 · 한 줄 설명 · 숫자) — 재편성·무공록·장터가 같이 쓴다 */
function skillCard(id: string, opts: { lv?: number; extra?: (HTMLElement | string)[]; cls?: string; compact?: boolean } = {}): HTMLElement {
  const w = WEAPONS.get(id);
  const pd = PASSIVES.get(id);
  const g = gradeOf(id);
  const r = roleOf(id);
  const ic = el('span', { class: `role role-${r.key}` });
  ic.innerHTML = roleIcon(r.key);
  const art = skillArt(id);
  const info = describe(id);
  const lv = opts.lv;
  const nums = lv ? keyNumbers(id, lv).map((n) => `${n.label} ${n.to}`).join(' · ') : w ? `피해 ${w.levels[0].damage}→${w.levels[w.levels.length - 1].damage} · 대기 ${w.levels[w.levels.length - 1].cooldown}초` : keyNumbers(id, pd!.max).map((n) => `${n.label} ${n.to}(최대)`).join('');
  return el(
    'div',
    { class: `skc${opts.compact ? ' compact' : ''} ${opts.cls ?? ''}`, style: w ? `--c:${w.color}` : '' },
    el('div', { class: 'skc-art' }, art ? el('img', { src: art, alt: '', loading: 'lazy' }) : el('span', { class: 'skc-glyph' }, (w?.name ?? pd?.name ?? '?')[0]), el('span', { class: `grade g-${g === '극' ? 'X' : g}` }, g)),
    el(
      'div',
      { class: 'skc-body' },
      el('div', { class: 'skc-head' }, ic, el('b', {}, w?.name ?? pd?.name ?? id), lv ? el('span', { class: 'lv' }, `Lv.${lv}`) : ''),
      el('div', { class: 'skc-tags' }, el('span', { class: 'kind' }, r.name), elemBadge(w?.element), w?.evolve ? el('span', { class: 'evo-t' }, '각성 가능') : ''),
      opts.compact ? '' : el('p', {}, info.lines[0] ?? ''),
      el('small', { class: 'nums' }, nums),
      ...(opts.extra ?? []),
    ),
  );
}

/** 프롤로그(2026-11-21 7차): 스토리를 새로 시작할 때 그림 넷 + 두 줄 이야기 — 누르면 다음, 건너뛰기 */
function prologue(onDone: () => void): void {
  stopRun?.();
  const pages = (STORY as unknown as { prologue: { cg: string; fallback: string; text: string }[] }).prologue ?? [];
  let i = 0;
  const show = () => {
    if (i >= pages.length) return onDone();
    const pg = pages[i];
    const img = realArt(pg.cg) ?? realArt(pg.fallback);
    const next = btn(i === pages.length - 1 ? '시작한다' : '다음', 'btn primary', () => (i++, show()));
    app.replaceChildren(
      el(
        'section',
        { class: 'screen prologue', style: img ? `--cg:url("${img}")` : '' },
        el('div', { class: 'pro-text' }, el('small', {}, `${i + 1} / ${pages.length}`), el('p', {}, pg.text), el('div', { class: 'menu-row' }, next, btn('건너뛰기', 'btn ghost', onDone))),
      ),
    );
    screenKeys = (e) => {
      if (e.key === 'Enter' || e.key === ' ') next.click();
      if (e.key === 'Escape') onDone();
    };
    next.focus();
  };
  show();
}

/** 무한 모드(2026-11-21 7차): 인물 고르기 · 무공록 · 기록 · 규칙 요약 */
function endlessPopup(): void {
  const sv = loadSave();
  let hero = sv.endless?.hero ?? HEROES[0].id;
  const body = el('div', { class: 'endless' });
  const slotOf = (): Slot => ({ hero, difficulty: 'normal', chapter: 0, carry: freshCarry(hero), updatedAt: Date.now() });
  const E = RULES.endless;
  const render = () => {
    const best = sv.endlessBest ?? {};
    const heroes = el(
      'div',
      { class: 'heroes compact' },
      ...HEROES.map((h) => {
        const open = heroOpen(sv, h.id, ALL);
        const pic = heroPic(h, 'tall');
        const art = pic?.src;
        return btn([el('div', { class: `portrait fit-${pic?.fit ?? 'none'}` }, art ? el('img', { src: art, alt: '' }) : ''), el('b', {}, h.name), el('small', {}, best[h.id] ? `최고 ${fmt(best[h.id])}` : '기록 없음'), open ? '' : el('small', { class: 'lock' }, `🔒 ${h.unlock?.text}`)], `hero${open ? '' : ' locked'}${hero === h.id ? ' on' : ''}`, () => open && ((hero = h.id), render()), open ? {} : { disabled: '' });
      }),
    );
    const P = E.pool;
    body.replaceChildren(
      el('p', { class: 'b2-lead' }, STORY.endless.line),
      el(
        'ul',
        { class: 'rules' },
        el('li', {}, `${E.event[0] / 60}~${E.event[1] / 60}분마다 돌발 이벤트, ${E.boss.every / 60}분마다 보스 — ${Math.floor(E.boss.enrage / 60)}분 ${E.boss.enrage % 60}초 안에 못 잡으면 광폭화`),
        el('li', {}, `무공 ${E.slots.weapons}칸 · 심법 ${E.slots.passives}칸(스토리의 두 배 가까이)`),
        el('li', {}, `무공은 판마다 무작위로 ${P.weapons[0] + P.passives[0]}~${P.weapons[1] + P.passives[1]}종이 정해진다 — 인물의 무공 갈래는 지킨다(무공록·잠김과 상관없이)`),
        el('li', {}, `떠돌이 상인의 수레(${E.shop.stay}초)·수련소(${E.dojo.stay}초)가 판 위에 선다 — 들어가면 그 판에 없는 무공·다른 문파 무공을 판다`),
        el('li', {}, '전용 맵 「갈라진 들」 — 허공 균열·바위 조각·오염된 땅(느려짐)'),
      ),
      el('h4', {}, '누가 버티는가'),
      heroes,
      el(
        'div',
        { class: 'menu-row' },
        btn('들어간다', 'btn primary big', () => {
          close();
          void play(slotOf(), false, true);
        }),
      ),
    );
  };
  render();
  const { root, close } = modal('무한 모드');
  root.querySelector('.modal-box')!.classList.add('wide');
  root.querySelector('.modal-box')!.insertBefore(body, root.querySelector('.modal-close'));
}

const LOCK_SET = new Set(LOCKABLE);
/** 연 카드 무공·심법: 「틈」에서 연 것 + 「천외귀환」에서 모은 카드(2026-11-21) */
function openCards(sv: SaveData): Set<string> {
  return new Set([...sv.unlocked, ...cheonoeCards().map((id) => `c_${id}`).filter((id) => LOCK_SET.has(id))]);
}
/** 무공록 자동(2026-11-21 6차): 빈 무공록에서 추천 1순위를 하나씩 — 무공 칸을 다 채우고 심법 칸을 채운다(세트·균형·능력치가 저절로 맞는다) */
function autoBook(heroId: string, open: Set<string>): string[] {
  const deck: string[] = [];
  for (let i = 0; i < BOOK_SLOTS.weapons; i++) {
    const top = suggest(heroId, open, deck, 'weapon')[0];
    if (!top) break;
    deck.push(top.id);
  }
  for (let i = 0; i < BOOK_SLOTS.passives; i++) {
    const top = suggest(heroId, open, deck, 'passive')[0];
    if (!top) break;
    deck.push(top.id);
  }
  return deck;
}
const bookOf = (slot: Slot, sv: SaveData): string[] => (slot.book ?? autoBook(slot.hero, openCards(sv))).slice(0, RULES.build.bookMax);

/** 무공서고(2026-11-21 사용자 "스킬을 처음부터 다 열지 말고 돈으로 사거나 보스를 잡으면 열리게"):
 *  금화 지갑으로 잠긴 「천외귀환」 카드 무공·심법을 연다. 진열은 지갑 시드로 정해지고, 다시 펼치면 바뀐다 */
function shopPopup(initial: 'up' | 'book' = 'up'): void {
  // 2026-11-22 8차 전면 개편(사용자 "장터 디자인이 구리다 — Codex로 전면 개편"): 창이 아닌 장소 화면.
  // 밤 장터 배경(Codex bg_teum_market) · 왼쪽 가게 둘(사범 · 서고지기 — Codex 반신 npc_teum_*_portrait) · 가운데 나무 판 물건(Codex icons_teum_upgrades) · 엽전 지갑 · 주인의 말
  const sv = loadSave();
  sv.upgrades ??= {};
  const U = RULES.unlock;
  let tab = initial;
  let say = '';
  const STALLS = {
    up: { name: '수련 도장', who: '떠돌이 사범', npc: 'npc_teum_master', hello: '금화는 몸에 새겨야 남는 법이다. 무엇을 단련하겠나.', buy: ['좋다, 몸이 기억할 것이다.', '한 걸음 더 나아갔군.', '수련은 배신하지 않는다.'], poor: '금화가 모자라다. 장을 더 넘고 오게.' },
    book: { name: '비급 서고', who: '서고지기', npc: 'npc_teum_librarian', hello: '틈 너머에서 건진 비급들이오. 「천외귀환」의 무공이 잠들어 있지.', buy: ['좋은 눈이시오.', '이 비급은 이제 그대의 것이오.', '조심히 다루시오, 귀한 것이니.'], poor: '값이 모자라오.' },
  } as const;
  const screen = el('section', { class: 'screen market-scene' });
  const bg = realArt('bg_teum_market');
  const render = () => {
    const st = STALLS[tab];
    const purse = el('div', { class: 'purse big' }, el('i', { class: 'coin' }), el('b', {}, String(sv.wallet)), el('small', {}, '금화 지갑'));
    const top = el('header', { class: 'mk-top' }, btn('← 메인', 'btn small ghost', lobby), el('h2', {}, '장터'), purse);
    const stall = (id: 'up' | 'book') => {
      const d = STALLS[id];
      const face = realArt(`${d.npc}_portrait`);
      return btn(
        [face ? el('img', { class: 'st-face', src: face, alt: '' }) : el('span', { class: 'st-face ph' }, id === 'up' ? '사범' : '서고'), el('span', { class: 'st-txt' }, el('b', {}, d.name), el('small', {}, d.who))],
        `stall${tab === id ? ' on' : ''}`,
        () => {
          tab = id;
          say = '';
          render();
        },
      );
    };
    const npcFace = realArt(`${st.npc}_portrait`);
    const npc = el('aside', { class: 'mk-npc' }, npcFace ? el('img', { src: npcFace, alt: '' }) : el('div', { class: 'mk-npc-ph' }, el('span', {}, st.who)), el('p', { class: 'bubble' }, say || st.hello));
    const pickLine = (arr: readonly string[]) => arr[Math.floor(Math.random() * arr.length)];
    let goods: HTMLElement;
    let note: HTMLElement;
    if (tab === 'up') {
      note = el('p', { class: 'mk-note' }, '장에서 모은 금화가 지갑으로 온다. 배운 수련은 모든 인물 · 모든 장 · 무한 모드에 듣는다.');
      goods = el(
        'div',
        { class: 'mk-goods' },
        ...RULES.upgrades.list.map((u, i) => {
          const lv = sv.upgrades[u.id] ?? 0;
          const max = u.cost.length;
          const price = u.cost[lv];
          const poor = price === undefined || sv.wallet < price;
          const ic = u.icon ? realArt(u.icon[0], u.icon[1]) : realArt('icons_teum_upgrades', i + 1);
          return el(
            'div',
            { class: `plaque${price === undefined ? ' done' : ''}` },
            el('div', { class: 'pl-icon' }, ic ? el('img', { src: ic, alt: '' }) : el('span', {}, u.name[0])),
            el('div', { class: 'pl-body' }, el('b', {}, u.name), el('p', {}, u.desc), el('div', { class: 'pips' }, ...Array.from({ length: max }, (_, k) => el('span', { class: k < lv ? 'on' : '' })))),
            price === undefined
              ? el('span', { class: 'price-tag done' }, '다 배웠다')
              : btn([el('i', { class: 'coin' }), String(price)], `price-tag${poor ? ' poor' : ''}`, () => {
                  if (sv.wallet < price) return void ((say = st.poor), render());
                  sv.wallet -= price;
                  sv.upgrades[u.id] = lv + 1;
                  writeSave(sv);
                  sfx('buy');
                  say = pickLine(st.buy);
                  render();
                }),
          );
        }),
      );
    } else {
      const open = openCards(sv);
      const locked = LOCKABLE.filter((id) => !open.has(id));
      const rng = createRng(`teum-shop:${sv.shopSeed}`);
      const pool = [...locked];
      const offers: string[] = [];
      while (offers.length < U.shop.offers && pool.length) offers.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
      note = el(
        'div',
        { class: 'mk-note row' },
        el('span', {}, `연 비급 ${LOCKABLE.length - locked.length} / ${LOCKABLE.length} — 보스 ${U.boss}개 · 중간 보스 ${U.mid}개를 떨군다. 「천외귀환」에서 모은 카드도 열린 것으로 친다.`),
        btn([el('i', { class: 'coin' }), `${U.shop.reroll} · 새 물건 펼치기`], 'btn small ghost', () => {
          if (sv.wallet < U.shop.reroll) return void ((say = st.poor), render());
          sv.wallet -= U.shop.reroll;
          sv.shopSeed++;
          writeSave(sv);
          sfx('coin');
          say = '새로 꺼내 보겠소.';
          render();
        }),
      );
      goods = locked.length
        ? el(
            'div',
            { class: 'mk-goods books' },
            ...offers.map((id) => {
              const w = WEAPONS.get(id);
              const r = rarityOf(id);
              const price = U.price[r] ?? 60;
              const poor = sv.wallet < price;
              const owner = w && w.owner !== '*' ? `${HEROES.find((h) => h.id === w.owner)?.name ?? ''} 전용` : '공용';
              return el(
                'div',
                { class: `scroll r-${r}` },
                skillCard(id, { compact: false, extra: [el('small', { class: 'owner' }, owner)] }),
                btn([el('i', { class: 'coin' }), String(price)], `price-tag${poor ? ' poor' : ''}`, () => {
                  if (sv.wallet < price) return void ((say = st.poor), render());
                  sv.wallet -= price;
                  sv.unlocked = [...sv.unlocked, id];
                  writeSave(sv);
                  sfx('chest');
                  say = pickLine(st.buy);
                  render();
                }),
              );
            }),
          )
        : el('p', { class: 'mk-note' }, '모든 비급을 열었다.');
    }
    screen.replaceChildren(
      el('div', { class: `mk-bg${bg ? ' art' : ''}`, style: bg ? `background-image:url("${bg}")` : '' }, el('div', { class: 'mk-lanterns' }, ...Array.from({ length: 9 }, (_, k) => el('i', { style: `--i:${k}` })))),
      top,
      el('div', { class: 'mk-main' }, el('nav', { class: 'mk-stalls' }, stall('up'), stall('book'), npc), el('div', { class: 'mk-shelf' }, el('h3', {}, st.name), note, goods)),
    );
  };
  stopRun?.();
  render();
  app.replaceChildren(screen);
  screenKeys = (e) => e.key === 'Escape' && lobby();
}

/** 무공록(2026-11-21 6차 전면 개편 — "무공록 고르기가 여전히 불편"):
 *  긴 목록에서 찾는 대신 ① 싸우는 방식 고르기 → ② 무공 10칸·심법 6칸 보기 → ③ 칸을 누르면 그 칸에 잘 맞는 후보 8개(까닭 칩)에서 바꾸기.
 *  전체 목록은 「모두 보기」에서만. 조언 줄이 모자란 것을 알려 준다. */
function bookPopup(slot: Slot, onDone: () => void, saveTo?: (book: string[]) => void): void {
  const sv = loadSave();
  const open = openCards(sv);
  let pick = new Set(bookOf(slot, sv));
  const recs = presets(slot.hero, open);
  let style = '';
  let active: { kind: 'weapon' | 'passive'; id?: string } | null = null;
  let showAll = false;
  let query = '';
  const body = el('div', { class: 'book2' });
  const search = el('input', { type: 'search', placeholder: '이름으로 찾기', class: 'book-search' }) as HTMLInputElement;
  search.addEventListener('input', () => {
    query = search.value.trim();
    render();
    search.focus();
    search.setSelectionRange(search.value.length, search.value.length);
  });
  const iconOf = (id: string) => {
    const r = roleOf(id);
    const i = el('span', { class: `role role-${r.key}` });
    i.innerHTML = roleIcon(r.key);
    return i;
  };
  const gradeEl = (id: string) => el('span', { class: `grade g-${gradeOf(id) === '극' ? 'X' : gradeOf(id)}` }, gradeOf(id));
  // 카드 그림 + 등급(2026-11-21 7차 "스킬 사진이 다 없어졌다")
  const thumb = (id: string) => {
    const a = skillArt(id);
    return el('span', { class: 'thumb2' }, a ? el('img', { src: a, alt: '' }) : el('i', {}, (WEAPONS.get(id)?.name ?? PASSIVES.get(id)?.name ?? '?')[0]), gradeEl(id));
  };
  const shortNums = (id: string) => {
    const w = WEAPONS.get(id);
    if (w) {
      const z = w.levels[w.levels.length - 1];
      return `${w.kind === 'heal' ? '회복' : '피해'} ${w.levels[0].damage}→${z.damage} · ${z.cooldown}초${z.count > 1 ? ` · ${z.count}개` : ''}`;
    }
    const pd = PASSIVES.get(id)!;
    return keyNumbers(id, pd.max).map((n) => `${n.label} ${n.to}`).join('');
  };
  const put = (id: string) => {
    const { weapons, passives } = splitBook(pick);
    const isW = WEAPONS.has(id);
    if (active?.id) pick.delete(active.id);
    else if (isW ? weapons.length >= BOOK_SLOTS.weapons : passives.length >= BOOK_SLOTS.passives) return;
    pick.add(id);
    active = null;
    style = '';
    render();
  };
  const render = () => {
    const { weapons, passives } = splitBook(pick);
    pick = new Set([...weapons, ...passives]);
    // ① 싸우는 방식
    const auto = autoBook(slot.hero, open);
    const styles = el(
      'div',
      { class: 'b2-styles' },
      ...[{ id: 'auto', name: '알아서', desc: '등급·세트·균형을 맞춰 자동으로', ids: auto }, ...recs].map((r) => {
        const sC = r.ids.filter((id) => ['S', '극'].includes(gradeOf(id))).length;
        const ic = el('span', { class: 'role' });
        ic.innerHTML = roleIcon(r.id === 'ranged' ? 'shot' : r.id === 'close' ? 'close' : r.id === 'grand' ? 'passive' : r.id === 'auto' ? 'spin' : 'line');
        return btn([ic, el('b', {}, r.name), el('small', {}, r.desc), el('small', { class: 'cnt' }, `무공 ${r.ids.filter((x) => WEAPONS.has(x)).length} · 심법 ${r.ids.filter((x) => PASSIVES.has(x)).length}${sC ? ` · S급 ${sC}` : ''}`)], `b2-style${style === r.id ? ' on' : ''}`, () => {
          pick = new Set(r.ids);
          style = r.id;
          active = null;
          render();
        });
      }),
    );
    // ② 칸
    const slotEl = (kind: 'weapon' | 'passive', id: string | undefined, i: number) => {
      const on = active && active.kind === kind && active.id === id && (id || i === -1);
      if (!id)
        return btn([el('span', { class: 'plus' }, '+'), el('small', {}, kind === 'weapon' ? '무공 넣기' : '심법 넣기')], `b2-slot empty${active && !active.id && active.kind === kind ? ' on' : ''}`, () => ((active = { kind }), render()));
      const w = WEAPONS.get(id);
      const pd = PASSIVES.get(id);
      return btn(
        [thumb(id), iconOf(id), el('span', { class: 'sn' }, el('b', {}, w?.name ?? pd?.name ?? id), el('small', {}, roleOf(id).name, ' ', elemBadge(w?.element, false)))],
        `b2-slot${on ? ' on' : ''}`,
        () => ((active = on ? null : { kind, id }), render()),
        { style: w ? `--c:${w.color}` : '', title: describe(id).lines.join('\n') },
      );
    };
    const deck = el(
      'div',
      { class: 'b2-deck' },
      el('h5', {}, `무공 ${weapons.length}/${BOOK_SLOTS.weapons}`),
      el('div', { class: 'b2-slots' }, ...Array.from({ length: BOOK_SLOTS.weapons }, (_, i) => slotEl('weapon', weapons[i], i))),
      el('h5', {}, `심법 ${passives.length}/${BOOK_SLOTS.passives}`),
      el('div', { class: 'b2-slots' }, ...Array.from({ length: BOOK_SLOTS.passives }, (_, i) => slotEl('passive', passives[i], i))),
    );
    // ③ 후보(칸을 눌렀을 때)
    let picker: HTMLElement | string = '';
    if (active) {
      const cur = active.id;
      const sug = suggest(slot.hero, open, pick, active.kind, cur);
      const list = showAll ? sug.filter((x) => !query || (WEAPONS.get(x.id)?.name ?? PASSIVES.get(x.id)?.name ?? '').includes(query)) : sug.slice(0, 8);
      const curInfo = cur ? describe(cur) : null;
      picker = el(
        'div',
        { class: 'b2-picker' },
        el(
          'div',
          { class: 'b2-ph' },
          el('b', {}, cur ? `「${curInfo!.name}」 대신 넣을 것` : `빈 칸에 넣을 ${active.kind === 'weapon' ? '무공' : '심법'}`),
          cur ? btn('이 칸 비우기', 'btn small ghost', () => (pick.delete(cur), (active = null), (style = ''), render())) : '',
          btn(showAll ? '추천만 보기' : `모두 보기(${sug.length})`, 'btn small ghost', () => ((showAll = !showAll), render())),
          showAll ? search : '',
          btn('닫기', 'btn small ghost', () => ((active = null), render())),
        ),
        cur ? el('p', { class: 'b2-cur' }, `지금: ${curInfo!.lines[0]} — ${shortNums(cur)}`) : '',
        el(
          'div',
          { class: 'b2-cands' },
          ...list.map((x) => {
            const w = WEAPONS.get(x.id);
            const info = describe(x.id);
            return btn(
              [
                thumb(x.id),
                iconOf(x.id),
                el('span', { class: 'sn' }, el('b', {}, info.name, ' ', elemBadge(w?.element)), el('small', {}, info.lines[0] ?? ''), el('small', { class: 'nums' }, shortNums(x.id))),
                el('span', { class: 'why' }, ...x.why.slice(0, 3).map((t) => el('i', {}, t))),
              ],
              'b2-cand',
              () => put(x.id),
              { style: w ? `--c:${w.color}` : '' },
            );
          }),
          list.length ? '' : el('p', { class: 'note' }, '넣을 수 있는 것이 없다 — 보스를 잡거나 장터에서 비급을 사라'),
        ),
      );
    }
    const tips = advice(pick);
    const sum = bookSummary(pick);
    body.replaceChildren(
      el('p', { class: 'b2-lead' }, '이번 장에 들고 갈 「천외귀환」 카드 무공·심법. 레벨업에는 여기 든 것과 이 인물의 기본 무공·기본 심법만 나온다.'),
      el('h4', {}, '① 싸우는 방식'),
      styles,
      el('h4', {}, '② 들고 갈 것 — 칸을 누르면 바꿀 것을 추천한다'),
      el('div', { class: 'b2-sum' }, ...sum.sets.map((x) => el('span', { class: `chip-s${x.n >= x.need ? ' on' : ''}` }, `${x.name} ${x.n}/${x.need}`)), el('span', { class: 'chip-s' }, `멀리 ${sum.ranged} · 둘레 ${sum.close}`)),
      deck,
      picker,
      tips.length ? el('ul', { class: 'b2-tips' }, ...tips.map((t) => el('li', {}, t))) : el('p', { class: 'b2-ok' }, '좋은 편성이다'),
    );
    picker && (body.querySelector('.b2-picker') as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
  };
  render();
  const { root, close } = modal('무공록 — 편성');
  root.querySelector('.modal-box')!.classList.add('wide', 'book-box');
  root.querySelector('.modal-box')!.insertBefore(body, root.querySelector('.modal-close'));
  const done = () => {
    slot.book = [...pick];
    if (saveTo) saveTo(slot.book);
    else {
      const s2 = loadSave();
      s2.slots[s2.active] = { ...slot };
      writeSave(s2);
    }
    onDone();
  };
  const closeBtn = root.querySelector('.modal-close') as HTMLButtonElement;
  closeBtn.textContent = '이대로 들고 간다';
  closeBtn.addEventListener('click', done);
  root.addEventListener('click', (e) => e.target === root && done());
  void close;
}

/** 재편성(2026-11-21 7차 전면 개편 — "효과 설명 없이 레벨만"): 가진 무공·심법을 카드로(그림·등급·효과·지금 수치),
 *  둘까지 골라 내려놓으면 장을 열자마자 그만큼 새로 고른다. 무엇을 잃고 무엇을 받는지 아래에 적는다 */
function rebuildPopup(slot: Slot, onDone: () => void): void {
  const drop = new Set<string>();
  const body = el('div', { class: 'rebuild2' });
  const render = () => {
    const card = (id: string, lv: number) => {
      const on = drop.has(id);
      const c = skillCard(id, { lv, cls: `pickable${on ? ' dropped' : ''}`, extra: [el('span', { class: 'drop-mark' }, on ? '내려놓는다' : '')] });
      c.tabIndex = 0;
      c.addEventListener('click', () => {
        if (on) drop.delete(id);
        else if (drop.size < 2) drop.add(id);
        render();
      });
      return c;
    };
    const lost = [...drop].map((id) => WEAPONS.get(id)?.name ?? PASSIVES.get(id)?.name ?? id);
    body.replaceChildren(
      el('p', { class: 'b2-lead' }, '쓸모없어진 무공·심법을 둘까지 내려놓는다. 장을 열자마자 내려놓은 수만큼 레벨업 고르기가 나온다(무공록에서).'),
      el('h4', {}, `무공 ${slot.carry.weapons.length}`),
      el('div', { class: 'skc-grid' }, ...slot.carry.weapons.map((w) => card(w.id, w.lv))),
      slot.carry.passives.length ? el('h4', {}, `심법 ${slot.carry.passives.length}`) : '',
      el('div', { class: 'skc-grid' }, ...slot.carry.passives.map(([id, lv]) => card(id, lv))),
      el(
        'div',
        { class: 'rb-foot' },
        el('p', {}, drop.size ? `잃는 것: ${lost.join(' · ')} → 받는 것: 장을 열자마자 레벨업 고르기 ${drop.size}번` : '내려놓을 것을 누른다(둘까지)'),
        el(
          'div',
          { class: 'menu-row' },
          btn(drop.size ? `${drop.size}개 내려놓고 재편성` : '재편성 안 함', 'btn primary', () => {
            if (!drop.size) return void close();
            slot.carry = { ...slot.carry, weapons: slot.carry.weapons.filter((w) => !drop.has(w.id)), passives: slot.carry.passives.filter(([id]) => !drop.has(id)) };
            slot.rebuild = (slot.rebuild ?? 0) + drop.size;
            const sv = loadSave();
            sv.slots[sv.active] = { ...slot };
            writeSave(sv);
            close();
            onDone();
          }),
        ),
      ),
    );
  };
  render();
  const { root, close } = modal('재편성 — 내려놓고 새로 받기');
  root.querySelector('.modal-box')!.classList.add('wide');
  root.querySelector('.modal-box')!.insertBefore(body, root.querySelector('.modal-close'));
}

/** 도감 그림자 자세히(2026-11-25) */
const foeArtId = (f: FoeDef): string => (f.fallback && !realArt(`${f.sprite}_idle`) ? f.fallback : f.sprite);
const foeRankName = (f: FoeDef): string => (f.rank === 'boss' ? '보스' : f.area ? '구역 보스' : f.role === 'nest' ? '맵 이벤트' : f.rank === 'elite' ? '중간 보스' : f.special ? '특수' : '일반');
const SKILL_KIND_NAME: Record<string, string> = { aimed: '조준 탄', fan: '부채꼴 탄', radial: '사방 탄', line: '일직선 예고', cone: '부채꼴 휘두르기', ring: '충격파 고리', lob: '던지기(웅덩이)', heal: '둘레 회복', shield: '둘레 보호막', burrow: '땅굴(곁에서 솟음)', slam: '내려찍기', charge: '돌진', summon: '불러내기' };
const ELEM_NAME: Record<string, string> = { fire: '화염', ice: '서리', shock: '뇌전', poison: '독' };
function foeSkills(f: FoeDef): string[] {
  const out: string[] = [];
  if (f.fly) out.push('비행(지형을 넘는다)');
  if (f.move === 'charge') out.push('돌진');
  if (f.move === 'ranged') out.push('거리를 두고 쏜다');
  if (f.fuse || f.move === 'burst') out.push('자폭(곁에서 터진다)');
  if (f.split) out.push(`쓰러지면 ${f.split}으로 갈라진다`);
  if (f.element) out.push(`${ELEM_NAME[f.element] ?? f.element} 속성`);
  for (const k of f.skills ?? []) {
    const name = SKILL_KIND_NAME[k.kind] ?? k.kind;
    const extra = k.kind === 'summon' ? ` — ${FOES.get(k.foe)?.name ?? k.foe} ×${k.count}` : 'damage' in k && k.damage ? ` — 피해 ${k.damage}` : k.kind === 'heal' ? ` — ${Math.round(k.amount * 100)}%` : '';
    out.push(`${name}${extra} · ${k.every}초마다`);
  }
  return out;
}
function foeDetail(f: FoeDef): HTMLElement {
  const img = frameUrl(`${foeArtId(f)}_idle`, 1);
  const spd = f.speed === 0 ? '움직이지 않음' : f.speed < 55 ? '느림' : f.speed < 85 ? '보통' : f.speed < 105 ? '빠름' : '매우 빠름';
  const res = Object.entries(f.resist ?? {}).filter(([, v]) => v > 0);
  const gt = RULES.gems.tiers[gemTierOf(f)];
  const skills = foeSkills(f);
  const stat = (label: string, v: string, cls = '') => el('div', { class: `fs ${cls}` }, el('small', {}, label), el('b', {}, v));
  return el(
    'div',
    { class: 'foe-detail' },
    el('div', { class: 'fd-head' }, img ? el('img', { src: img, alt: '' }) : '', el('div', {}, el('b', {}, f.name), el('small', {}, foeRankName(f)), el('small', { class: 'gem', style: `--g:${gt?.color ?? '#8fd3ff'}` }, el('i', {}), gt?.name ?? ''))),
    el('div', { class: 'fd-stats' }, stat('체력', String(f.hp)), stat('공격력', String(f.damage)), stat('이동속도', `${f.speed} · ${spd}`), stat('경험치', String(f.xp))),
    el('div', { class: 'fd-row' }, el('small', {}, '저항'), res.length ? el('div', { class: 'chips' }, ...res.map(([k, v]) => el('span', { class: `chip-s${v >= 1 ? ' on' : ''}` }, `${RULES.resist.names[k as ResistKey] ?? k} ${v >= 1 ? '면역' : `${Math.round(v * 100)}%`}`))) : el('span', { class: 'muted' }, '없음')),
    el('div', { class: 'fd-row' }, el('small', {}, '기술'), skills.length ? el('ul', {}, ...skills.map((t) => el('li', {}, t))) : el('span', { class: 'muted' }, '없음 — 몸으로 부딪친다')),
  );
}

function codexPopup(): void {
  const sv = loadSave();
  let tab: 'foes' | 'weapons' | 'passives' | 'items' | 'steles' = 'foes';
  let pickFoe = '';
  const openSet = new Set(sv.unlocked);
  const lockable = new Set(LOCKABLE);
  const isLocked = (id: string) => !ALL && lockable.has(id) && !openSet.has(id);
  const body = el('div', { class: 'codex' });
  const render = () => {
    const tabs = el('div', { class: 'row-pick' }, ...([['foes', '그림자'], ['weapons', '무공'], ['passives', '심법'], ['items', '줍는 것'], ['steles', '비석']] as const).map(([k, n]) => btn(n, `chip${tab === k ? ' on' : ''}`, () => ((tab = k), render()))));
    let list: HTMLElement[];
    if (tab === 'foes') {
      // 2026-11-25 "몬스터마다 체력·공격력·이동속도·특수능력 저항·스킬": 누르면 위 칸에 자세히
      const entry = (id: string) => {
        const f = FOES.get(id)!;
        const seen = ALL || sv.seen.includes(id);
        const img = frameUrl(`${foeArtId(f)}_idle`, 1);
        const b = el('button', { type: 'button', class: `entry${seen ? '' : ' unseen'}${pickFoe === id ? ' on' : ''}`, title: seen ? (enemyLore.get(f.ref ?? '') ?? '') : '아직 만나지 못했다' }, img ? el('img', { src: img, alt: '' }) : '', el('b', {}, seen ? f.name : '???'), el('small', {}, foeRankName(f)));
        if (seen) b.addEventListener('click', () => ((pickFoe = id), render()));
        return b;
      };
      const groups: [string, string[]][] = [
        ...STORY.chapters.map((c) => [c.name, [...new Set([...Object.values(c.roles).flat(), c.roles.mid, c.roles.boss])].filter((id) => FOES.has(id))] as [string, string[]]),
        ['특수 그림자', [...FOES.values()].filter((f) => f.special).map((f) => f.id)],
        ['구역 보스 · 맵 이벤트', [...FOES.values()].filter((f) => f.area || f.role === 'nest').map((f) => f.id)],
      ];
      const pf = pickFoe ? FOES.get(pickFoe) : undefined;
      list = [pf ? foeDetail(pf) : el('p', { class: 'note' }, '만난 그림자를 누르면 체력·공격력·이동속도·저항·기술을 본다'), ...groups.flatMap(([name, ids]) => [el('h4', {}, name), el('div', { class: 'grid' }, ...ids.map(entry))])];
    } else if (tab === 'weapons') {
      const ws = [...WEAPONS.values()];
      list = [el('p', { class: 'note' }, `무공 ${ws.length}개 — 손으로 맞춘 ${ws.filter((w) => !w.card).length} · 「천외귀환」 카드 ${ws.filter((w) => w.card).length}`), el('div', { class: 'grid text' }, ...ws.map((w) => { const a = cardArtUrl(w.card ?? ''); const lk = isLocked(w.id); return el('div', { class: `entry${lk ? ' locked' : ''}`, style: `--c:${w.color}` }, a ? el('img', { class: 'thumb', src: a, alt: '', loading: 'lazy' }) : '', el('b', {}, `${lk ? '🔒 ' : ''}${w.name}${w.evolved ? ' ★' : ''}`), el('small', {}, `${w.owner === '*' ? '모두' : (HEROES.find((h) => h.id === w.owner)?.name ?? '')} · ${KIND_NAME[w.kind]} · ${FORMS.get(formOf(w))?.name ?? ''}`), el('small', {}, w.desc)); }))];
    } else if (tab === 'steles') {
      // 안개 속 비석(2026-11-21): 원작 이야기 조각
      const got = new Set(sv.steles ?? []);
      list = [
        el('p', { class: 'note' }, `비석 ${got.size} / ${STORY.chapters.reduce((a, c) => a + (c.steles?.length ?? 0), 0)} — 안개 속에 숨어 있다`),
        ...STORY.chapters.flatMap((c) => [el('h4', {}, c.name), el('div', { class: 'grid text' }, ...(c.steles ?? []).map((t, i) => el('div', { class: `entry${got.has(`${c.id}-${i}`) ? '' : ' locked'}` }, el('small', {}, got.has(`${c.id}-${i}`) ? t : '??? — 아직 읽지 못한 비석'))))]),
      ];
    } else if (tab === 'items') {
      const its = [...ITEMS.values()];
      list = [el('p', { class: 'note' }, `줍는 것 ${its.length}가지 — 그림자·항아리에서 나오거나, 돌발 이벤트로 놓인다`), el('div', { class: 'grid text' }, ...its.map((it) => el('div', { class: 'entry', style: `--c:${it.color}` }, el('span', { class: 'glyph-big' }, it.glyph), el('b', {}, it.name), el('small', {}, it.desc), it.event ? el('small', {}, '돌발 이벤트') : '')))];
    } else {
      const ps = [...PASSIVES.values()];
      list = [el('p', { class: 'note' }, `심법 ${ps.length}개`), el('div', { class: 'grid text' }, ...ps.map((p) => { const a = cardArtUrl(p.card ?? ''); const lk = isLocked(p.id); return el('div', { class: `entry${lk ? ' locked' : ''}` }, a ? el('img', { class: 'thumb', src: a, alt: '', loading: 'lazy' }) : '', el('b', {}, `${lk ? '🔒 ' : ''}${p.name}`), el('small', {}, `${p.desc} · 최대 Lv.${p.max}`)); }))];
    }
    body.replaceChildren(tabs, el('div', { class: 'codex-list' }, ...list));
  };
  render();
  const { root } = modal('도감');
  root.querySelector('.modal-box')!.classList.add('wide');
  root.querySelector('.modal-box')!.insertBefore(body, root.querySelector('.modal-close'));
}

/** 옷장: 인물마다 「천외귀환」·「결」 옷 중 그림이 있는 것을 고른다 */
const OUTFITS = (progressRaw as unknown as { outfits: { id: string; name: string; chars?: string[]; sprite?: string }[] }).outfits;
export function outfitPrefix(sv: SaveData, heroId: string): string | null {
  const id = sv.outfits[heroId];
  const o = id ? OUTFITS.find((x) => x.id === id) : null;
  if (!o) return null;
  const prefix = o.sprite ?? `skin_${o.id}_${heroId}`;
  return realArt(`${prefix}_idle`) ? prefix : null;
}
/** 받침이 있으면 「이」, 없으면 「가」 */
const josaIga = (word: string): string => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c <= 11171 && c % 28 !== 0 ? '이' : '가';
};
function wardrobePopup(): void {
  // 2026-11-28 사용자 「옷장 팝업 디자인이 별로 — 전체 UI/UX 수정」: 왼쪽 큰 무대(대기·걷기 움직임 · 옷 설명 · 입기) + 오른쪽 인물 탭 · 옷 카드
  const sv = loadSave();
  let cur = HEROES[0].id;
  let pick = sv.outfits[cur] ?? '';
  let mode: 'idle' | 'walk' = 'idle';
  const body = el('div', { class: 'wardrobe2' });
  const meta = (id: string) => spriteMeta(id);
  const optionsOf = (heroId: string) => {
    const hero = HEROES.find((h) => h.id === heroId)!;
    const base = { id: '', name: '기본 옷', text: '「틈」에서 입는 평소 차림.', prefix: hero.sprite };
    const rest = OUTFITS.filter((o) => o.id !== 'base' && (!o.chars || o.chars.includes(heroId)))
      .map((o) => ({ id: o.id, name: o.name, text: (o as { text?: string }).text ?? '', prefix: o.sprite ?? `skin_${o.id}_${heroId}` }))
      .filter((o) => realArt(`${o.prefix}_idle`));
    return [base, ...rest];
  };
  let timer = 0;
  const render = () => {
    const hero = HEROES.find((h) => h.id === cur)!;
    const opts = optionsOf(cur);
    const worn = sv.outfits[cur] ?? '';
    const sel = opts.find((o) => o.id === pick) ?? opts[0];
    const walkId = `${sel.prefix}_walk`;
    const hasWalk = !!realArt(walkId);
    if (!hasWalk) mode = 'idle';
    // 인물 탭: 얼굴 + 이름 + 입은 옷
    const tabs = el(
      'div',
      { class: 'wd-heroes', role: 'tablist' },
      ...HEROES.map((h) => {
        const pic = heroPic(h, 'square');
        const on = OUTFITS.find((o) => o.id === sv.outfits[h.id]);
        return btn(
          [pic ? el('img', { class: 'wd-face', src: pic.src, alt: '', style: `object-fit:${pic.fit}` }) : el('span', { class: 'wd-face ph' }, h.name[0]), el('span', { class: 'wd-hname' }, el('b', {}, h.name), el('small', {}, on ? on.name : '기본 옷'))],
          `wd-hero${cur === h.id ? ' on' : ''}`,
          () => {
            cur = h.id;
            pick = sv.outfits[cur] ?? '';
            render();
          },
          { role: 'tab', 'aria-selected': String(cur === h.id) },
        );
      }),
    );
    // 무대: 고른 옷이 숨 쉬고 걷는다
    const img = el('img', { class: 'wd-sprite', alt: sel.name }) as HTMLImageElement;
    const animId = mode === 'walk' ? walkId : `${sel.prefix}_idle`;
    const m = meta(animId);
    const frames = m?.frames ?? 1;
    let f = 1;
    img.src = frameUrl(animId, 1) ?? '';
    clearInterval(timer);
    timer = window.setInterval(() => {
      if (!img.isConnected) return clearInterval(timer);
      f = (f % frames) + 1;
      img.src = frameUrl(animId, f) ?? img.src;
    }, 1000 / Math.max(4, Math.min(12, m?.fps ?? 8)));
    const isWorn = worn === sel.id;
    const stage = el(
      'div',
      { class: 'wd-stage' },
      el('div', { class: 'wd-floor' }, img),
      el(
        'div',
        { class: 'wd-modes' },
        btn('서 있기', `seg-b${mode === 'idle' ? ' on' : ''}`, () => ((mode = 'idle'), render())),
        btn('걷기', `seg-b${mode === 'walk' ? ' on' : ''}`, () => ((mode = 'walk'), render()), hasWalk ? {} : { disabled: '', title: '이 옷의 「틈」 걷기 그림이 아직 없다' }),
      ),
      el('h4', { class: 'wd-name' }, sel.name),
      el('p', { class: 'wd-text' }, sel.text || ' '),
      el('p', { class: 'wd-walk' }, hasWalk ? '「틈」 걷기 그림 있음' : '걷기 그림이 오기 전에는 서 있는 그림으로 걷는다'),
      isWorn
        ? el('div', { class: 'wd-worn' }, `✓ ${hero.name}${josaIga(hero.name)} 입고 있다`)
        : btn(`${hero.name}에게 입히기`, 'btn primary wd-wear', () => {
            if (sel.id) sv.outfits[cur] = sel.id;
            else delete sv.outfits[cur];
            writeSave(sv);
            sfx('gem');
            render();
          }),
    );
    // 옷 카드
    const grid = el(
      'div',
      { class: 'wd-grid' },
      ...opts.map((o) =>
        btn(
          [el('span', { class: 'wd-thumb' }, el('img', { src: frameUrl(`${o.prefix}_idle`, 1) ?? '', alt: '' })), el('b', {}, o.name), worn === o.id ? el('i', { class: 'wd-badge' }, '입는 중') : ''],
          `wd-card${sel.id === o.id ? ' sel' : ''}${worn === o.id ? ' worn' : ''}`,
          () => ((pick = o.id), render()),
          { 'aria-pressed': String(sel.id === o.id) },
        ),
      ),
    );
    body.replaceChildren(tabs, el('div', { class: 'wd-main' }, stage, el('div', { class: 'wd-side' }, el('p', { class: 'wd-count' }, `${hero.name}의 옷 ${opts.length}벌 — 「천외귀환」·「결」의 옷을 그대로 입는다`), grid)));
  };
  render();
  const { root } = modal('옷장');
  const box = root.querySelector('.modal-box')!;
  box.classList.add('wide', 'wardrobe-box');
  box.insertBefore(body, root.querySelector('.modal-close'));
}

function optionsPopup(onClose?: () => void): void {
  // 2026-11-22 전면 개편: 탭 넷(화면 · 소리 · 조작 · 기록), 소리 크기 막대, 키 설정
  const sv = loadSave();
  const row = (label: string, input: HTMLElement, note?: string) => el('label', { class: 'opt' }, el('span', {}, label, note ? el('small', {}, note) : ''), input);
  const toggle = (key: 'shake' | 'numbers') => {
    const c = el('input', { type: 'checkbox', class: 'switch' });
    c.checked = sv.options[key];
    c.addEventListener('change', () => {
      sv.options[key] = c.checked;
      writeSave(sv);
    });
    return c;
  };
  const range = (value: number, onInput: (v: number) => void, min = 0, max = 100, step = 5) => {
    const r = el('input', { type: 'range', min: String(min), max: String(max), step: String(step) }) as HTMLInputElement;
    const v = el('small', { class: 'val' }, `${Math.round(value)}%`);
    r.value = String(Math.round(value));
    r.addEventListener('input', () => {
      v.textContent = `${r.value}%`;
      onInput(Number(r.value));
    });
    return el('span', { class: 'range' }, r, v);
  };
  const seg = <T extends string>(value: T, opts: [T, string][], onPick: (v: T) => void) => {
    const box = el('span', { class: 'seg' });
    const draw = (cur: T) =>
      box.replaceChildren(
        ...opts.map(([id, name]) =>
          btn(name, `seg-b${cur === id ? ' on' : ''}`, () => {
            onPick(id);
            draw(id);
          }),
        ),
      );
    draw(value);
    return box;
  };
  // 화면
  const screenTab = el(
    'div',
    { class: 'opts' },
    row('화면 흔들림', toggle('shake'), '치명타·폭발·보스에서 화면이 울린다'),
    row('피해 숫자', toggle('numbers')),
    row('지도 크기', seg(sv.options.map, [['small', '작게'], ['large', '크게']], (v) => ((sv.options.map = v), writeSave(sv)))),
    row('내 무공 이펙트 불투명도', range((sv.options.fxAlpha ?? { strong: 1, normal: 0.7, soft: 0.42 }[sv.options.fx ?? 'normal']) * 100, (v) => ((sv.options.fxAlpha = v / 100), writeSave(sv)), 15, 100)),
    row('몸 둘레 범위 기술', seg(sv.options.areaFx ?? 'clean', [['clean', '깔끔하게'], ['simple', '선만'], ['fancy', '화려하게']], (v) => ((sv.options.areaFx = v), writeSave(sv)))),
  );
  // 소리
  const snd = { ...DEFAULT_SOUND, ...sv.options.sound };
  const setSnd = (k: keyof typeof snd, v: number) => {
    snd[k] = v / 100;
    sv.options.sound = { ...snd };
    writeSave(sv);
    setSound(snd);
  };
  const soundTab = el(
    'div',
    { class: 'opts' },
    row('전체 소리', range(snd.master * 100, (v) => setSnd('master', v))),
    row('배경 음악', range(snd.bgm * 100, (v) => setSnd('bgm', v))),
    row('효과음', range(snd.sfx * 100, (v) => (setSnd('sfx', v), sfx('gem')))),
    el('p', { class: 'note' }, '소리는 처음 누르거나 키를 칠 때 켜진다(브라우저 규칙).'),
  );
  // 조작(키 설정)
  const keysBox = el('div', { class: 'keys' });
  let waiting: { action: Action; slot: 0 | 1; b: HTMLButtonElement } | null = null;
  const map = keyMap(sv.options.keys as Partial<KeyMap>);
  const drawKeys = () => {
    keysBox.replaceChildren(
      ...(['move', 'skill', 'menu'] as const).map((g) =>
        el(
          'div',
          { class: 'key-group' },
          el('h4', {}, g === 'move' ? '움직임' : g === 'skill' ? '기술' : '레벨업 창'),
          ...ACTIONS.filter((a) => a.group === g).map((a) =>
            el(
              'div',
              { class: 'key-row' },
              el('span', {}, a.name),
              ...([0, 1] as const).map((slot) => {
                const b = btn(keyLabel(map[a.id][slot]), `keycap${map[a.id][slot] ? '' : ' empty'}`, () => {
                  waiting?.b.classList.remove('wait');
                  waiting = { action: a.id, slot, b };
                  b.classList.add('wait');
                  b.textContent = '키를 누르세요';
                });
                return b;
              }),
            ),
          ),
        ),
      ),
      el(
        'div',
        { class: 'menu-row' },
        btn('기본으로 되돌리기', 'btn small ghost', () => {
          Object.assign(map, DEFAULT_KEYS);
          sv.options.keys = { ...map };
          writeSave(sv);
          drawKeys();
        }),
      ),
      el('p', { class: 'note' }, '키를 누른 칸을 고른 뒤 새 키를 누른다. 다른 동작에 이미 있는 키는 그 동작에서 빠진다. Delete는 보조 키 지우기.'),
    );
  };
  drawKeys();
  const keyListen = (e: KeyboardEvent) => {
    if (!waiting) return;
    e.preventDefault();
    e.stopPropagation();
    const { action, slot } = waiting;
    if (e.code === 'Delete' && slot === 1) map[action] = [map[action][0]];
    else {
      // 같은 무리(판 위·레벨업 창) 안에서 겹치면 다른 동작에서 뺀다
      const grp = ACTIONS.find((a) => a.id === action)!.group === 'menu' ? 'menu' : 'play';
      for (const a of ACTIONS) {
        if ((a.group === 'menu' ? 'menu' : 'play') !== grp || a.id === action) continue;
        const [k0, k1] = map[a.id];
        if (k1 === e.code) map[a.id] = [k0];
        else if (k0 === e.code) map[a.id] = k1 ? [k1] : [DEFAULT_KEYS[a.id][0]];
      }
      const cur = [...map[action]] as [string, string?];
      cur[slot] = e.code;
      map[action] = [cur[0] ?? e.code, cur[1]];
    }
    sv.options.keys = { ...map };
    writeSave(sv);
    waiting = null;
    drawKeys();
  };
  window.addEventListener('keydown', keyListen, { capture: true });
  // 기록
  const tut = btn('처음 안내 다시 보기', 'btn small ghost', () => {
    sv.tutorial = false;
    writeSave(sv);
    tut.textContent = '1장을 열면 다시 나온다';
  });
  const reset = btn('이 기기의 「틈」 기록 모두 지우기', 'btn small danger', () => {
    if (!confirm('저장 칸·도감·옷장·옵션을 모두 지울까?')) return;
    localStorage.removeItem('teum.save');
    location.reload();
  });
  const recordTab = el('div', { class: 'opts' }, row('처음 안내', tut), row('기록 지우기', reset, '되돌릴 수 없다'));
  const tabs: [string, HTMLElement][] = [
    ['화면', screenTab],
    ['소리', soundTab],
    ['조작', keysBox],
    ['기록', recordTab],
  ];
  const body = el('div', { class: 'opt-body' });
  const bar = el('div', { class: 'opt-tabs', role: 'tablist' });
  const show = (i: number) => {
    bar.replaceChildren(...tabs.map(([n], j) => btn(n, `opt-tab${i === j ? ' on' : ''}`, () => show(j), { role: 'tab' })));
    body.replaceChildren(tabs[i][1]);
  };
  show(0);
  const { root, close } = modal('옵션', bar, body);
  root.querySelector('.modal-box')!.classList.add('options-box');
  const done = () => window.removeEventListener('keydown', keyListen, { capture: true });
  const btnClose = root.querySelector('.modal-close') as HTMLButtonElement;
  btnClose.addEventListener('click', () => (done(), onClose?.()));
  root.addEventListener('click', (e) => e.target === root && (done(), onClose?.()));
  void close;
}

// ── 3. 장 카드 ──
function chapterCard(slot: Slot): void {
  stopRun?.();
  const ch = STORY.chapters[slot.chapter];
  const cg = realArt(ch.cg);
  const sv = loadSave();
  const book = bookOf(slot, sv);
  const hero = HEROES.find((h) => h.id === slot.hero)!;
  const diff = STORY.difficulties.find((d) => d.id === slot.difficulty) ?? STORY.difficulties[0];
  const start = btn('들어간다', 'btn primary big', () => void play(slot));
  // 2026-11-21 7차: 왼쪽은 이야기와 입장, 오른쪽은 무공(가진 것 · 무공록 · 편성 · 재편성)
  const left = el(
    'div',
    { class: 'cc-left' },
    el('div', { class: 'cc-chip' }, el('span', {}, `${slot.chapter + 1} / ${STORY.chapters.length}`), el('span', { class: `dz d-${diff.id}` }, diff.name)),
    el('h2', {}, ch.name),
    el('p', { class: 'cc-intro' }, (ch as unknown as { intro?: string }).intro ?? ch.line),
    el('ul', { class: 'cc-facts' }, el('li', {}, `${Math.round(CHAPTER_LENGTH / 60)}분 · 빅웨이브 둘`), el('li', {}, `중간 보스 「${FOES.get(ch.roles.mid)?.name}」 · 보스 「${FOES.get(ch.roles.boss)?.name}」`), ch.gimmick ? el('li', { class: 'gimmick' }, `기믹 — ${ch.gimmick.name}: ${ch.gimmick.text}`) : ''),
    el('div', { class: 'cc-actions' }, start, slot.checkpoint ? btn('중간 보스 뒤에서', 'btn ghost', () => void play(slot, true)) : '', btn('메인으로', 'btn ghost', lobby)),
  );
  const { weapons, passives } = splitBook(book);
  const mini = (id: string) => {
    const w = WEAPONS.get(id);
    const pd = PASSIVES.get(id);
    const a = skillArt(id);
    return el('span', { class: 'mini', title: `${describe(id).name} — ${describe(id).lines[0] ?? ''}` }, a ? el('img', { src: a, alt: '' }) : el('i', {}, (w?.name ?? pd?.name ?? '?')[0]), el('span', { class: `grade g-${gradeOf(id) === '극' ? 'X' : gradeOf(id)}` }, gradeOf(id)));
  };
  const owned = slot.carry.weapons.map((w) => el('span', { class: 'own' }, el('b', {}, WEAPONS.get(w.id)?.name ?? w.id), ` Lv.${w.lv}`));
  const right = el(
    'aside',
    { class: 'cc-right' },
    el('div', { class: 'cc-hero' }, el('img', { src: heroPic(hero, 'square')?.src ?? '', alt: '', class: `fit-${heroPic(hero, 'square')?.fit ?? 'none'}` }), el('div', {}, el('b', {}, hero.name), el('small', {}, `Lv.${slot.carry.level} · ${hero.dash.glyph} ${hero.dash.name} · ${hero.ult.glyph} ${hero.ult.name}`))),
    el('h4', {}, '가진 무공'),
    el('div', { class: 'cc-owned' }, ...(owned.length ? owned : [el('small', {}, '시작 무공 하나')])),
    el('h4', {}, `무공록 — 무공 ${weapons.length} · 심법 ${passives.length}`),
    el('div', { class: 'cc-book2' }, ...weapons.map(mini), ...passives.map(mini)),
    el(
      'div',
      { class: 'cc-tools' },
      btn('무공록 편성', 'btn', () => bookPopup(slot, () => chapterCard(slot))),
      slot.chapter > 0 && slot.carry.weapons.length + slot.carry.passives.length > 1 ? btn(slot.rebuild ? `재편성 (${slot.rebuild})` : '재편성', 'btn', () => rebuildPopup(slot, () => chapterCard(slot))) : '',
    ),
  );
  app.replaceChildren(el('section', { class: 'screen chapter-card', style: cg ? `--cg:url("${cg}")` : `--cg:linear-gradient(160deg, ${ch.color[2]}, ${ch.color[0]} 60%, ${ch.color[3]})` }, el('div', { class: 'cc-layout' }, left, right)));
  screenKeys = (e) => {
    if (e.key === 'Enter' || e.key === ' ') start.click();
    if (e.key === 'Escape') lobby();
  };
  start.focus();
}

// ── 4. 판 ──
async function play(slot: Slot, fromCheckpoint = false, endless = false): Promise<void> {
  stopRun?.();
  screenKeys = null;
  const sv = loadSave();
  const cp = fromCheckpoint ? slot.checkpoint : undefined;
  const seed = cp?.seed ?? params.get('seed') ?? `${endless ? 'endless' : slot.hero}-${slot.chapter}-${Date.now().toString(36)}`;
  const opts = ALL ? { meta: sv.upgrades, difficulty: slot.difficulty } : { unlocked: openCards(sv), book: bookOf(slot, sv), meta: sv.upgrades, rebuild: cp ? 0 : slot.rebuild, startAt: cp?.t, difficulty: slot.difficulty };
  const s = endless ? createEndless(seed, slot.hero, { unlocked: opts.unlocked, book: opts.book, meta: opts.meta }) : createChapter(slot.chapter, seed, cp?.carry ?? slot.carry, opts);
  // 재편성은 한 번만
  if (slot.rebuild && !cp && !endless) {
    slot.rebuild = 0;
    const s2 = loadSave();
    s2.slots[s2.active] = { ...slot };
    writeSave(s2);
  }
  let cpSaved = !!cp;
  const skip = Number(params.get('t') ?? 0);
  if (skip > 0) await fastForward(s, skip);
  const canvas = el('canvas', { class: 'field', 'aria-label': `틈 — ${s.chapter.name}` });
  const ctx = canvas.getContext('2d')!;
  const overlay = el('div', { class: 'overlay', hidden: '' });
  const stick = el('div', { class: 'stick', hidden: '' }, el('div', { class: 'knob' }));
  // 인물마다 다른 보법·마지막 기술(2026-11-21): 단추 글자도 인물 것
  // 오른쪽 아래 전용 기술(2026-11-22 디자인): 대기 고리 · 기술 그림(Codex icons_teum_hero_skills가 오면 그 그림) · 이름 · 키
  const km0 = keyMap(sv.options.keys as Partial<KeyMap>);
  const skillPad = (kind: 'dash' | 'ult', name: string, desc: string, icon: string, key: string, color?: string) => {
    const idx = HERO_SKILL_ICON[icon] ?? 1;
    const art = realArt('icons_teum_hero_skills', idx);
    const face = el('span', { class: 'face' });
    if (art) face.append(el('img', { src: art, alt: '' }));
    else face.innerHTML = SKILL_SVG[icon] ?? '';
    return el('button', { class: `pad skill ${kind}`, type: 'button', 'aria-label': `${name}(${keyLabel(key)})`, title: `${name} — ${desc}`, style: color ? `--uc:${color}` : '' }, el('span', { class: 'ring' }), face, el('span', { class: 'cd' }), el('span', { class: 'nm' }, name), el('span', { class: 'kb' }, keyLabel(key)));
  };
  const dashBtn = skillPad('dash', s.hero.dash.name, s.hero.dash.desc, s.hero.dash.kind, km0.dash[0]);
  const ultBtn = skillPad('ult', s.hero.ult.name, s.hero.ult.desc, s.hero.ult.kind, km0.ult[0], s.hero.ult.color);
  const pauseBtn = btn('Ⅱ', 'pad pause', () => pause(), { 'aria-label': '멈춤(ESC)' });
  app.replaceChildren(el('section', { class: 'screen run' }, canvas, stick, dashBtn, ultBtn, pauseBtn, overlay));
  const loading = el('div', { class: 'loading' }, `${s.chapter.name} — 그림을 불러오는 중…`);
  app.append(loading);
  const art: Art = await loadArt(s, outfitPrefix(sv, s.hero.id) ?? s.hero.sprite);
  loading.remove();
  const view: View = emptyView();
  const seen = new Set(sv.seen);
  // 점검용(?debug): 화면 점검 도구가 판 상태를 읽고 바꿀 수 있게
  if (params.has('debug')) {
    (window as unknown as { __teum?: State }).__teum = s;
    // 점검용: 그림자 하나 놓기(변종 id를 주면 변종으로)
    (window as unknown as { __spawn?: (id: string, x: number, y: number, v?: string) => void }).__spawn = (id, x, y, v) => {
      const f = spawnFoe(s, id, x, y);
      const vd = v ? RULES.variants.list.find((d) => d.id === v) : undefined;
      if (f && vd) applyVariant(f, vd);
    };
  }

  const keys = new Set<string>();
  let wantDash = false;
  let wantUlt = false;
  let touch: { id: number; x0: number; y0: number; x: number; y: number } | null = null;
  // 키 설정(2026-11-22): 옵션 「조작」에서 바꾼 키
  let km = keyMap(sv.options.keys as Partial<KeyMap>);
  const onKey = (e: KeyboardEvent) => {
    if (e.type === 'keydown') {
      if (document.querySelector('.modal')) return;
      if (!overlay.hidden && /^[1-9]$/.test(e.key) && s.pending && !recipesOpen) return pick(Number(e.key) - 1);
      if (!overlay.hidden && s.pending && !recipesOpen && isKey(km, 'reroll', e.code)) return void (reroll(s) && showChoices());
      if (!overlay.hidden && s.pending && !recipesOpen && isKey(km, 'skip', e.code)) return void (skipChoice(s) ? (s.pending ? showChoices() : (overlay.hidden = true)) : 0);
      if (!overlay.hidden && s.pending && !recipesOpen && isKey(km, 'banish', e.code)) return void ((banMode = !banMode), showChoices());
      if (isKey(km, 'recipes', e.code)) {
        e.preventDefault();
        if (recipesOpen) return closeRecipes();
        if (!s.result && !(s.pending && (s.shopItem || s.pending.some((c) => c.kind === 'leave')))) return showRecipes(s.pending ? showChoices : paused ? pause : resume);
        return;
      }
      if (recipesOpen) return void (isKey(km, 'pause', e.code) && closeRecipes());
      if (isKey(km, 'pause', e.code)) return void (paused ? resume() : pause());
      if (isKey(km, 'dash', e.code)) wantDash = true;
      if (isKey(km, 'ult', e.code)) wantUlt = true;
      keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    } else keys.delete(e.code);
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || touch) return;
    touch = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
    stick.hidden = false;
    stick.style.left = `${e.clientX}px`;
    stick.style.top = `${e.clientY}px`;
  };
  const onMove = (e: PointerEvent) => {
    if (!touch || e.pointerId !== touch.id) return;
    touch.x = e.clientX;
    touch.y = e.clientY;
    const dx = Math.max(-50, Math.min(50, touch.x - touch.x0));
    const dy = Math.max(-50, Math.min(50, touch.y - touch.y0));
    (stick.firstChild as HTMLElement).style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const onUp = (e: PointerEvent) => {
    if (!touch || e.pointerId !== touch.id) return;
    touch = null;
    stick.hidden = true;
  };
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  dashBtn.addEventListener('pointerdown', (e) => (e.preventDefault(), (wantDash = true)));
  ultBtn.addEventListener('pointerdown', (e) => (e.preventDefault(), (wantUlt = true)));
  const input = (): Input => {
    let x = 0;
    let y = 0;
    const held = (a: Action) => keys.has(km[a][0]) || (!!km[a][1] && keys.has(km[a][1]!));
    if (held('left')) x -= 1;
    if (held('right')) x += 1;
    if (held('up')) y -= 1;
    if (held('down')) y += 1;
    if (touch) {
      const dx = touch.x - touch.x0;
      const dy = touch.y - touch.y0;
      const d = Math.hypot(dx, dy);
      if (d > 8) {
        x = dx / Math.max(d, 50);
        y = dy / Math.max(d, 50);
      }
    }
    const out = { x, y, dash: wantDash, ult: wantUlt };
    wantDash = false;
    wantUlt = false;
    return out;
  };

  const choiceCard = (c: Choice, i: number): HTMLElement => {
    // 떠돌이 상인: 물건(값) · 지나간다
    if (c.kind === 'buy' || c.kind === 'leave') {
      const it = ITEMS.get(c.id);
      const poor = c.kind === 'buy' && s.gold < c.lv;
      const b = el(
        'button',
        { class: `choice buy${poor ? ' poor' : ''}`, type: 'button', style: `--c:${it?.color ?? '#c2c6d1'}` },
        el('span', { class: 'key' }, String(i + 1)),
        c.kind === 'buy' ? el('span', { class: 'glyph-big' }, it?.glyph ?? '?') : '',
        el('span', { class: 'tag' }, c.kind === 'buy' ? `금화 ${c.lv}${poor ? ' — 모자란다' : ''}` : '그냥 간다'),
        el('b', {}, c.kind === 'buy' ? (it?.name ?? c.id) : '지나간다'),
        el('span', { class: 'desc' }, c.kind === 'buy' ? (it?.desc ?? '') : '아무것도 사지 않는다'),
      );
      if (poor) b.setAttribute('disabled', '');
      b.addEventListener('click', () => pick(i));
      return b;
    }
    const w = c.kind === 'weapon' ? WEAPONS.get(c.id) : undefined;
    const pd = c.kind === 'passive' ? PASSIVES.get(c.id) : undefined;
    // 보상(빈 칸이 없을 때)
    if (!w && !pd) {
      const b0 = el('button', { class: `choice ${c.kind}`, type: 'button' }, el('span', { class: 'key' }, String(i + 1)), el('b', {}, c.kind === 'gold' ? '금화 15' : '굳센 몸'), el('span', { class: 'desc' }, c.kind === 'gold' ? '금화를 15 얻는다' : '최대 체력 +10(다음 장에도) · 체력 30 회복'));
      b0.addEventListener('click', () => pick(i));
      return b0;
    }
    // 2026-11-21 전면 개편: 등급 · 갈래 아이콘 · 큰 숫자 비교 · 한 줄 설명 · 세트/각성 · 추천
    const g = gradeOf(c.id);
    const role = roleOf(c.id);
    const nums = keyNumbers(c.id, c.lv);
    const info = describe(c.id);
    const partner = partnersOf(s).get(c.id);
    const ec = elementCounts(s);
    const art = skillArt(c.id);
    const icon = el('span', { class: `role role-${role.key}` });
    icon.innerHTML = roleIcon(role.key);
    const chips: (HTMLElement | string)[] = [];
    if (isSetElem(w?.element)) {
      const e = w!.element as keyof typeof RULES.sets;
      const n = (ec[e] ?? 0) + (c.lv === 1 ? 1 : 0);
      chips.push(el('span', { class: `chip-s${n >= RULES.sets[e].need ? ' on' : ''}` }, `${RULES.sets[e].name} ${n}/${RULES.sets[e].need}`));
    } else if (w?.element) chips.push(el('span', { class: 'chip-s debuff' }, `디버프 · ${elemName(w.element)}`));
    if (w?.endless) chips.push(el('span', { class: 'chip-s endless' }, '무한 모드 고유'));
    if (w?.evolve) chips.push(el('span', { class: `chip-s${hasPartner(s, w.evolve.with) ? ' on' : ''}` }, `각성 짝: ${partnerName(w.evolve.with)}${WEAPONS.has(w.evolve.with) ? '(무공)' : ''}${hasPartner(s, w.evolve.with) ? ' ✓' : ''}`));
    if (partner) chips.push(el('span', { class: 'chip-s on' }, `★ 「${WEAPONS.get(partner)?.name}」 각성 짝`));
    const b = el(
      'button',
      { class: `choice ${c.kind} g-${g === '극' ? 'X' : g}`, type: 'button', style: w ? `--c:${w.color}` : '' },
      el('span', { class: 'key' }, String(i + 1)),
      el(
        'div',
        { class: 'c-head' },
        el('span', { class: `grade g-${g === '극' ? 'X' : g}` }, g),
        icon,
        el('span', { class: 'c-kind' }, `${role.name}${w ? '' : ''} · ${c.lv === 1 ? (w ? '새 무공' : '새 심법') : `Lv.${c.lv - 1} → ${c.lv}`}`),
      ),
      el('div', { class: 'c-title' }, art ? el('img', { class: 'c-art', src: art, alt: '' }) : '', el('b', {}, w?.name ?? pd?.name ?? '')),
      el('div', { class: 'c-nums' }, ...nums.map((n) => el('span', { class: `num${n.better ? ' up' : ''}` }, el('small', {}, n.label), n.from ? el('em', {}, `${n.from} → `) : '', el('strong', {}, n.to)))),
      el('span', { class: 'desc' }, info.lines[0] ?? ''),
      chips.length ? el('div', { class: 'c-chips' }, ...chips) : '',
    );
    if (rec && rec.index === i) {
      b.classList.add('rec');
      b.append(el('span', { class: 'rec-tag' }, `추천 · ${rec.reason}`));
    }
    if (banMode && c.lv === 1) b.classList.add('ban');
    b.addEventListener('click', () => pick(i));
    return b;
  };
  let banMode = false;
  let rec: { index: number; reason: string } | null = null;
  // 가게(2026-11-22 "상인·수련소는 장소 — 안의 NPC가 판다"): 왼쪽 NPC · 오른쪽 진열(값표) · 아래 지나간다
  const NPC_LINE: Record<string, string[]> = {
    merchant: ['어서 오시오, 틈 너머에서 건진 물건이오.', '금화만 있으면 무엇이든. 오래 머물진 않소.', '이 무공서는 다른 문파 것이라 값이 좀 나가오.'],
    dojo: ['수련은 배신하지 않는다. 무엇을 익히겠나.', '이미 가진 것을 깊게 할 텐가, 새로 배울 텐가.', '맞지 않는 무공은 내려놓는 것도 수련이다.'],
  };
  const wareCard = (c: Choice, i: number): HTMLElement => {
    const poor = c.kind !== 'sellskill' && c.kind !== 'leave' && s.gold < c.lv;
    const full = c.kind === 'buyskill' && (WEAPONS.has(c.id) ? slotWeapons(s) >= s.slots.weapons : s.passives.size >= s.slots.passives);
    let body: HTMLElement;
    if (c.kind === 'buy') {
      const it = ITEMS.get(c.id);
      const ic = it?.icon ? realArt(({ items2: 'icons_teum_items_2', world: 'icons_teum_world', icons: 'icons_teum', items: 'icons_teum_items', mapev: 'icons_teum_mapevents' } as Record<string, string>)[it.icon[0]] ?? 'icons_teum_items', it.icon[1]) : null;
      body = el('div', { class: 'ware-item', style: `--c:${it?.color ?? '#c2c6d1'}` }, ic ? el('img', { src: ic, alt: '' }) : el('span', { class: 'glyph-big' }, it?.name[0] ?? '?'), el('div', {}, el('b', {}, it?.name ?? c.id), el('small', {}, it?.desc ?? '')));
    } else {
      const lv = c.kind === 'upskill' ? (s.weapons.find((w) => w.id === c.id)?.lv ?? 0) + 1 : c.kind === 'sellskill' ? s.weapons.find((w) => w.id === c.id)?.lv : undefined;
      const w = WEAPONS.get(c.id);
      const foreign = c.kind === 'buyskill' && w && w.owner !== '*' && w.owner !== s.hero.id;
      body = skillCard(c.id, { lv, compact: true, extra: [foreign ? el('span', { class: 'chip-s foreign' }, `다른 문파 — ${HEROES.find((h) => h.id === w!.owner)?.name ?? ''}의 무공`) : ''] });
    }
    const verb = c.kind === 'buy' ? '산다' : c.kind === 'buyskill' ? '배운다' : c.kind === 'upskill' ? '수련한다' : '내려놓는다';
    const tag = c.kind === 'sellskill' ? `금화 +${c.lv}` : `금화 ${c.lv}`;
    const b = el('button', { class: `ware ${c.kind}${poor || full ? ' poor' : ''}`, type: 'button' }, el('span', { class: 'key' }, String(i + 1)), el('span', { class: 'ware-kind' }, c.kind === 'upskill' ? '수련' : c.kind === 'sellskill' ? '내려놓기' : c.kind === 'buyskill' ? (WEAPONS.has(c.id) ? '무공서' : '심법서') : '물건'), body, el('span', { class: 'price' }, el('i', { class: 'coin' }), tag, el('em', {}, poor ? '금화가 모자란다' : full ? '칸이 다 찼다' : verb)));
    if (poor || full) b.setAttribute('disabled', '');
    b.addEventListener('click', () => pick(i));
    return b;
  };
  const showShop = () => {
    overlay.hidden = false;
    const kind = s.shopItem?.kind ?? 'merchant';
    const def = ITEMS.get(kind);
    const lines = NPC_LINE[kind] ?? NPC_LINE.merchant;
    const face = realArt(`${def?.place?.npc ?? 'npc_teum_merchant'}_portrait`);
    const wares = s.pending!.filter((c) => c.kind !== 'leave');
    const leaveIdx = s.pending!.findIndex((c) => c.kind === 'leave');
    overlay.replaceChildren(
      el(
        'div',
        { class: `panel shop-place ${kind}` },
        el(
          'aside',
          { class: 'npc' },
          face ? el('img', { class: 'npc-face', src: face, alt: '' }) : el('div', { class: 'npc-face ph' }, el('span', {}, kind === 'dojo' ? '사범' : '상인')),
          el('b', {}, def?.place?.name ?? def?.name ?? ''),
          el('p', { class: 'npc-line' }, `“${lines[Math.floor(s.t) % lines.length]}”`),
          el('div', { class: 'purse' }, el('i', { class: 'coin' }), el('b', {}, String(s.gold)), el('small', {}, '가진 금화')),
          el('small', { class: 'muted' }, `무공 ${slotWeapons(s)}/${s.slots.weapons} · 심법 ${s.passives.size}/${s.slots.passives}`),
        ),
        el('div', { class: 'wares' }, ...(wares.length ? wares.map((c) => wareCard(c, s.pending!.indexOf(c))) : [el('p', { class: 'muted sold' }, '다 팔렸다 — 다음에 또 보자.')])),
        btn('지나간다', 'btn ghost leave', () => pick(leaveIdx)),
      ),
    );
  };
  const showChoices = () => {
    overlay.hidden = false;
    if (s.shopItem || s.pending!.some((c) => c.kind === 'leave')) return showShop();
    rec = recommend(s, s.pending!);
    const shop = s.pending!.some((c) => c.kind === 'leave');
    // 후보 손보기(2026-11-21): 다시 뽑기 · 봉인 · 건너뛰기 — 장마다 횟수(장터 수련으로 늘린다)
    const tools = shop
      ? ''
      : el(
          'div',
          { class: 'menu-row tools' },
          btn(`다시 뽑기 ${s.rerolls}`, 'btn small ghost', () => reroll(s) && showChoices(), s.rerolls ? {} : { disabled: '' }),
          btn(banMode ? `봉인할 카드를 누른다 (${s.banishes})` : `봉인 ${s.banishes}`, `btn small ${banMode ? 'primary' : 'ghost'}`, () => ((banMode = !banMode), showChoices()), s.banishes ? {} : { disabled: '' }),
          btn(`건너뛰기 ${s.skips} (금화 +${RULES.build.skipGold})`, 'btn small ghost', () => {
            if (!skipChoice(s)) return;
            if (s.pending) showChoices();
            else overlay.hidden = true;
          }, s.skips ? {} : { disabled: '' }),
          btn('각성 조합표', 'btn small ghost', () => showRecipes(showChoices)),
        );
    overlay.replaceChildren(el('div', { class: `panel levelup${shop ? ' shop' : ''}` }, el('h3', {}, shop ? `떠돌이 상인 — 가진 금화 ${s.gold}` : `Lv.${s.level - s.queuedLevels + 1} — 하나를 고른다`), el('div', { class: 'choices' }, ...s.pending!.map(choiceCard)), tools));
  };
  const pick = (i: number) => {
    if (!s.pending) return;
    if (banMode) {
      banMode = false;
      if (banish(s, i)) return void showChoices();
      return void showChoices();
    }
    choose(s, i);
    if (s.pending) showChoices();
    else overlay.hidden = true;
  };

  // 각성 조합표(2026-11-25 사용자 "무기 진화 조합표를 게임 중에 확인"): 멈춤 창 · 레벨업 창 · 단축키(조합표)
  let recipesOpen = false;
  let recipesBack: () => void = () => undefined;
  const showRecipes = (back: () => void) => {
    recipesOpen = true;
    recipesBack = back;
    // 레벨업 창에서 열면 이미 멈춰 있다(paused는 건드리지 않는다)
    if (!s.pending) paused = true;
    overlay.hidden = false;
    const rows = evolveTable(s);
    const pic = (id: string) => {
      const a = skillArt(id);
      return a ? el('img', { class: 'rc-art', src: a, alt: '' }) : el('span', { class: 'rc-art ph' }, '');
    };
    const pips = (n: number, max: number) => el('span', { class: 'rc-pips', 'aria-label': `Lv.${n}/${max}` }, ...Array.from({ length: max }, (_, i) => el('i', { class: i < n ? 'on' : '' })));
    const STATUS: Record<string, string> = { done: '각성함', ready: '상자를 열면 각성!', lv: '무공 레벨을 끝까지', passive: '짝이 필요', weapon: '무공이 필요', none: '' };
    const row = (r: (typeof rows)[number]) => {
      const w = WEAPONS.get(r.weapon)!;
      const pw = WEAPONS.has(r.passive);
      const pName = partnerName(r.passive);
      const x = WEAPONS.get(r.into)!;
      const status = r.open ? STATUS[r.state] : r.why === 'slots' ? '칸이 가득 차 이 판에서는 어렵다' : '이 판에서는 나오지 않는다';
      return el(
        'div',
        { class: `rc-row st-${r.state}${r.open ? '' : ' shut'}`, style: `--c:${x.color ?? w.color}` },
        el('div', { class: `rc-part${r.lv ? ' have' : ''}` }, pic(r.weapon), el('div', {}, el('b', {}, w.name), r.lv ? pips(r.lv, r.max) : el('small', {}, `무공 · 최대 Lv.${r.max}`))),
        el('span', { class: 'rc-op' }, '+'),
        el('div', { class: `rc-part${r.plv ? ' have' : ''}` }, pic(r.passive), el('div', {}, el('b', {}, pName), el('small', {}, `${pw ? '무공(합쳐짐)' : '심법'}${r.plv ? ` Lv.${r.plv} ✓` : ''}`))),
        el('span', { class: 'rc-op' }, '→'),
        el('div', { class: 'rc-part into' }, pic(r.into), el('div', {}, el('b', {}, `★ ${x.name}`), el('small', {}, x.desc.replace(/^(각성|극) — [^.]*\.\s*/, '').replace(/^[^.]*심법(\(상자\))?\.\s*/, '')))),
        status ? el('span', { class: 'rc-status' }, status) : '',
      );
    };
    // 2026-11-28 사용자 「생략 없이 다 나오게」 · 「고를 때 열면 지금 나온 기술로 할 수 있는 조합을 맨 위에」
    const auto = (r: (typeof rows)[number]) => (WEAPONS.get(r.into)?.xFrom ? 1 : 0);
    const by = (g: typeof rows) => [...g].sort((a, b) => auto(a) - auto(b));
    const offered = new Set((s.pending ?? []).filter((c) => c.kind === 'weapon' || c.kind === 'passive').map((c) => c.id));
    const onOffer = (r: (typeof rows)[number]) => r.state !== 'done' && (offered.has(r.weapon) || offered.has(r.passive));
    const rest = rows.filter((r) => !onOffer(r));
    const groups: [string, typeof rows][] = [
      ['지금 고를 수 있는 기술로', by(rows.filter(onOffer))],
      ['진행 중', by(rest.filter((r) => r.open && r.state !== 'done' && r.state !== 'none'))],
      ['노려 볼 수 있는 조합', by(rest.filter((r) => r.open && r.state === 'none'))],
      ['각성함', rest.filter((r) => r.state === 'done')],
      ['이 판에서는 어려운 조합', by(rest.filter((r) => !r.open))],
    ];
    const offerRow = (r: (typeof rows)[number]) => {
      const n = row(r);
      n.classList.add('offer');
      const which = [offered.has(r.weapon) ? WEAPONS.get(r.weapon)?.name : '', offered.has(r.passive) ? partnerName(r.passive) : ''].filter(Boolean).join(' · ');
      n.prepend(el('div', { class: 'rc-offer' }, `지금 선택지: ${which}`));
      return n;
    };
    overlay.replaceChildren(
      el(
        'div',
        { class: 'panel recipes' },
        el('h3', {}, '각성 조합표'),
        el('p', { class: 'muted' }, '무공을 최대 레벨까지 올리고 짝 심법을 가진 채 상자를 열면 각성한다.'),
        el(
          'div',
          { class: 'rc-list' },
          ...groups.filter(([, g]) => g.length).flatMap(([name, g]) => {
            const top = name === groups[0][0];
            return [el('h4', { class: top ? 'rc-offer-head' : '' }, `${name} ${g.length}`), ...g.map(top ? offerRow : row)];
          }),
          rows.length ? '' : el('p', { class: 'muted' }, '이 인물이 각성할 수 있는 무공이 없다.'),
        ),
        el('div', { class: 'menu-row' }, btn(matchMedia('(pointer: coarse)').matches ? '돌아가기' : `돌아가기 (${keyLabel(km.recipes[0])})`, 'btn primary', closeRecipes)),
      ),
    );
  };
  function closeRecipes(): void {
    recipesOpen = false;
    recipesBack();
  }

  let paused = false;
  const pause = () => {
    if (s.result || s.pending) return;
    paused = true;
    overlay.hidden = false;
    overlay.replaceChildren(
      el(
        'div',
        { class: 'panel' },
        el('h3', {}, '멈춤'),
        el('p', { class: 'muted' }, `${s.chapter.name} · ${fmt(s.t)} · Lv.${s.level} · 쓰러뜨림 ${s.chapterKills}`),
        el(
          'div',
          { class: 'menu-col' },
          btn('계속', 'btn primary', resume),
          btn('각성 조합표', 'btn ghost', () => showRecipes(pause)),
          btn('옵션', 'btn ghost', () =>
            optionsPopup(() => {
              Object.assign(opt, loadSave().options);
              km = keyMap(loadSave().options.keys as Partial<KeyMap>);
            }),
          ),
          btn(endless ? '그만두기' : '메인으로(이 장은 처음부터)', 'btn ghost', () => {
            if (confirm(endless ? '그만둘까? 번 금화·비급은 남는다(기록은 남지 않는다).' : '메인으로 나갈까? 이 장의 진행은 저장되지 않는다(장을 넘을 때만 자동 저장). 번 금화·비급은 남는다.')) {
              bankOnQuit();
              lobby();
            }
          }),
        ),
      ),
    );
  };
  const resume = () => {
    paused = false;
    overlay.hidden = true;
    last = performance.now();
  };
  const opt = { ...sv.options };

  let ended = false;
  let banked = false;
  /** 장 도중 메인으로 나가도 번 금화·비급은 챙긴다 */
  const bankOnQuit = () => {
    if (banked) return;
    banked = true;
    const save = loadSave();
    bank(save, s.gold, s.unlocks, s.steles);
    writeSave(save);
  };
  const finish = () => {
    if (ended) return;
    ended = true;
    const save = loadSave();
    save.seen = [...new Set([...save.seen, ...seen])];
    // 번 금화·연 비급은 장을 넘든 지든 계정에 남는다
    bank(save, s.gold, s.unlocks, s.steles);
    banked = true;
    const xp = trainingXp(s);
    void gainXp(xp, trainingTarget().row, trainingTarget().user).catch(() => undefined);
    sfx(s.result === 'clear' ? 'win' : 'lose');
    // 무한 모드: 버틴 시간 기록
    if (endless) {
      const best = (save.endlessBest ??= {});
      const prev = best[s.hero.id] ?? 0;
      if (s.t > prev) best[s.hero.id] = Math.floor(s.t);
      writeSave(save);
      overlay.hidden = false;
      overlay.replaceChildren(
        el(
          'div',
          { class: 'panel result lose' },
          el('div', { class: 'seal-r' }, '끝'),
          el('h3', {}, `${fmt(s.t)} 버텼다`),
          el('p', {}, `보스 ${s.stage}회 넘김 · Lv.${s.level} · 쓰러뜨림 ${s.chapterKills} · 금화 ${s.gold}`),
          el('p', { class: s.t > prev ? 'unlock' : 'muted' }, s.t > prev ? `새 최고 기록! (이전 ${fmt(prev)})` : `최고 기록 ${fmt(prev)}`),
          el('p', { class: 'muted' }, `「천외귀환」 수련 경험치 +${xp} · 금화 지갑 +${s.gold}(${save.wallet})`),
          s.unlocks.length ? el('p', { class: 'unlock' }, `새로 연 무공: ${s.unlocks.map((id) => `「${WEAPONS.get(id)?.name ?? PASSIVES.get(id)?.name}」`).join(' ')}`) : '',
          el('div', { class: 'menu-row' }, btn('다시 도전', 'btn primary', () => void play(slot, false, true)), btn('메인으로', 'btn ghost', lobby)),
        ),
      );
      return;
    }
    const clear = s.result === 'clear';
    let next: Slot = slot;
    if (clear) {
      const carry: Carry = carryOf(s);
      next = { ...slot, chapter: slot.chapter + 1, carry, checkpoint: undefined, rebuild: 0 };
      autosave(save, next);
    } else writeSave(save);
    const done = next.chapter >= STORY.chapters.length;
    const newly = HEROES.filter((h) => h.unlock && heroOpen(save, h.id) && !heroOpen({ ...save, maxCleared: save.maxCleared - (clear ? 1 : 0) }, h.id)).map((h) => h.name);
    overlay.hidden = false;
    overlay.replaceChildren(
      el(
        'div',
        { class: `panel result ${clear ? 'win' : 'lose'}` },
        el('div', { class: 'seal-r' }, clear ? (done ? '봉합' : '돌파') : '패배'),
        el('h3', {}, clear ? (done ? "틈을 꿰맸다 — 이야기 끝" : `${s.chapter.name}을 넘었다`) : '그림자에 묻혔다'),
        el('p', {}, `${fmt(s.t)} · Lv.${s.level} · 쓰러뜨림 ${s.chapterKills} · 금화 ${s.gold}`),
        el('p', { class: 'muted' }, clear ? `자동 저장 — ${save.active + 1}번 칸 · ${done ? "모든 장을 넘었다" : `다음: ${STORY.chapters[next.chapter].name}`}` : '이 장은 처음부터 다시 — 레벨·무공은 장을 시작할 때 그대로'),
        el('p', { class: 'muted' }, `「천외귀환」 수련 경험치 +${xp} · 금화 지갑 +${s.gold}(${save.wallet})`),
        s.unlocks.length ? el('p', { class: 'unlock' }, `새로 연 무공: ${s.unlocks.map((id) => `「${WEAPONS.get(id)?.name ?? PASSIVES.get(id)?.name}」`).join(' ')}`) : '',
        newly.length ? el('p', { class: 'unlock' }, `새 인물: ${newly.join(', ')}`) : '',
        el(
          'div',
          { class: 'menu-col' },
          clear && !done ? btn('다음 장으로', 'btn primary', () => chapterCard(next)) : '',
          !clear && s.checkpoint ? btn('중간 보스 뒤에서 다시', 'btn primary', () => void play({ ...slot, checkpoint: { seed, t: s.checkpoint!.t, carry: s.checkpoint!.carry } }, true)) : '',
          !clear ? btn('이 장 처음부터', s.checkpoint ? 'btn ghost' : 'btn primary', () => chapterCard({ ...slot, checkpoint: undefined })) : '',
          btn('메인으로', 'btn ghost', lobby),
        ),
      ),
    );
    (overlay.querySelector('.btn') as HTMLButtonElement | null)?.focus();
  };

  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
  };
  resize();
  window.addEventListener('resize', resize);
  let last = performance.now();
  let acc = 0;
  let raf = 0;
  // 상자 열기 연출(VS처럼 돌아가는 띠) · 각성 컷인
  let rollUntil = 0;
  const showRoll = (r: { text: string; evolve: boolean }, now: number) => {
    view.chestRoll = null;
    rollUntil = now + (r.evolve ? 1900 : 1300);
    const icons = s.weapons.map((w) => cardArtUrl(WEAPONS.get(w.id)?.card ?? '')).filter(Boolean) as string[];
    const pool = icons.length ? icons : [''];
    const stand = realArt(s.hero.stand);
    // 슬롯머신: 띠 셋이 차례로 멈춘다(VS 상자 연출처럼)
    const reels = el(
      'div',
      { class: 'reels' },
      ...[0, 1, 2].map((k) =>
        el(
          'div',
          { class: 'reel-col' },
          el('div', { class: 'strip', style: `animation-duration:${0.55 + k * 0.22}s` }, ...Array.from({ length: 9 }, (_, j) => (pool[(j + k) % pool.length] ? el('img', { src: pool[(j + k) % pool.length], alt: '' }) : el('span', {}, '?')))),
        ),
      ),
    );
    const box = el(
      'div',
      { class: `chest-roll${r.evolve ? ' evolve' : ''}` },
      r.evolve && stand ? el('img', { class: 'cut', src: stand, alt: '' }) : '',
      r.evolve ? el('div', { class: 'awaken' }, '각성') : '',
      reels,
      el('b', {}, r.text),
    );
    box.addEventListener('click', () => {
      rollUntil = 0;
      box.remove();
    });
    app.querySelector('.screen.run')?.append(box);
    setTimeout(() => box.remove(), r.evolve ? 1900 : 1300);
  };
  // 처음 안내(2026-11-21): 1장을 처음 열면 30초 — 이동 · 보법 · 간파 · 마지막 기술 · 레벨업 고르기
  const tut = !endless && slot.chapter === 0 && !sv.tutorial && !cp && !params.has('t') ? { step: -1, moved: 0, tries: 0, next: 0, counter: view.counterAt, until: 0 } : null;
  const tutBox = el('div', { class: 'tutorial', hidden: '' });
  const TUT = [
    '이동 — WASD·방향키(휴대폰은 화면 왼쪽을 끌어서)',
    `보법 — Space·Shift(오른쪽 아래 「${s.hero.dash.glyph}」) 한 번 써 보라. 보법 동안은 맞지 않는다`,
    '간파 — 발밑 붉은 원이 떨어지는 순간 보법으로 빠져나가라. 아슬하게 피하면 시간이 느려지고 위력이 두 배',
    `마지막 기술 — 게이지를 채워 두었다. Q(「${s.hero.ult.glyph}」 ${s.hero.ult.name})로 써 보라`,
    '무공은 저절로 나간다. 레벨업에서는 등급(S·A·B·C)과 「추천」 표시를 보고 고르면 된다',
  ];
  const tutGo = (n: number) => {
    if (!tut) return;
    tut.step = n;
    if (n >= TUT.length) {
      tutBox.remove();
      const s2 = loadSave();
      s2.tutorial = true;
      writeSave(s2);
      return;
    }
    tutBox.hidden = false;
    tutBox.replaceChildren(el('small', {}, `처음 안내 ${n + 1}/${TUT.length}`), el('b', {}, TUT[n]), btn('건너뛰기', 'btn small ghost', () => tutGo(TUT.length)));
    if (n === 2) {
      practiceSlam(s);
      tut.next = s.t + 3;
    }
    if (n === 3) s.ult = RULES.ult.max;
    if (n === 4) tut.until = s.t + 5;
  };
  const tutTick = () => {
    if (!tut || tut.step >= TUT.length) return;
    if (tut.step < 0) {
      app.querySelector('.screen.run')?.append(tutBox);
      tutGo(0);
    }
    const st = tut.step;
    if (st === 0 && s.player.moving && ++tut.moved > 60) tutGo(1);
    else if (st === 1 && s.player.dashReady > s.t) tutGo(2);
    else if (st === 2) {
      if (view.counterAt !== tut.counter) tutGo(3);
      else if (s.t >= tut.next) {
        if (++tut.tries >= 4) tutGo(3);
        else {
          practiceSlam(s);
          tut.next = s.t + 3;
        }
      }
    } else if (st === 3 && s.ult < RULES.ult.max) tutGo(4);
    else if (st === 4 && s.t >= tut.until) tutGo(5);
  };
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const W = canvas.width;
    const H = canvas.height;
    const dpr = W / window.innerWidth;
    const zoom = dpr * Math.max(0.6, Math.min(1.6, Math.min(window.innerWidth, window.innerHeight) / 600));
    s.view = W / 2 / zoom;
    // 히트스톱·상자 연출 동안은 멈춤, 간파 반격 처음엔 느리게
    if (!paused && !s.pending && !s.result && now >= view.stopUntil && now >= rollUntil) {
      acc += Math.min(0.1, (now - last) / 1000) * (s.t < s.slowmoUntil ? 0.35 : 1);
      while (acc >= DT) {
        acc -= DT;
        step(s, input());
        for (const e of s.events) if (e.type === 'kill') seen.add(e.foe);
        if (s.pending || s.result) break;
      }
    }
    last = now;
    soundOf(s);
    absorb(view, s, now, opt);
    // 중간 보스를 넘은 자리를 칸에 적어 둔다(나가도 이어 할 수 있게)
    if (s.checkpoint && !cpSaved && !endless) {
      cpSaved = true;
      slot.checkpoint = { seed, t: s.checkpoint.t, carry: s.checkpoint.carry };
      const s2 = loadSave();
      s2.slots[s2.active] = { ...slot };
      writeSave(s2);
    }
    if (view.chestRoll) showRoll(view.chestRoll, now);
    tutTick();
    if (view.stele) {
      const st = view.stele;
      view.stele = null;
      const card = el('div', { class: 'stele-toast' }, el('b', {}, '비석'), el('p', {}, st.text));
      app.querySelector('.screen.run')?.append(card);
      setTimeout(() => card.remove(), 6500);
    }
    draw(ctx, s, art, view, now, W, H, zoom, dpr, opt);
    const dLeft = Math.max(0, s.player.dashReady - s.t);
    dashBtn.style.setProperty('--k', String(1 - dLeft / dashCooldown(s)));
    const cd = dashBtn.querySelector('.cd')!;
    const cdTxt = dLeft > 0.05 ? dLeft.toFixed(dLeft < 1 ? 1 : 0) : '';
    if (cd.textContent !== cdTxt) cd.textContent = cdTxt;
    ultBtn.style.setProperty('--k', String(s.ult / RULES.ult.max));
    const ready = s.ult >= RULES.ult.max;
    if (ready !== ultBtn.classList.contains('ready')) ultBtn.classList.toggle('ready', ready);
    const uc = ultBtn.querySelector('.cd')!;
    const ucTxt = ready ? '' : `${Math.floor((s.ult / RULES.ult.max) * 100)}%`;
    if (uc.textContent !== ucTxt) uc.textContent = ucTxt;
    if (s.pending && overlay.hidden) showChoices();
    if (s.result && !ended) setTimeout(finish, s.result === 'lose' ? 900 : 1800);
  };
  // 소리(2026-11-22): 판 위 사건 → 효과음(인물에서 먼 것은 작고 옆으로)
  const soundOf = (st: State) => {
    const P = st.player;
    const pan = (x: number) => (x - P.x) / 640;
    const far = (x: number, y: number) => Math.max(0, 1 - Math.hypot(x - P.x, y - P.y) / 900);
    let hits = 0;
    for (const e of st.events) {
      switch (e.type) {
        case 'hit':
          if (e.crit) sfx('crit', { pan: pan(e.x), vol: 0.7 });
          else if (++hits <= 3) sfx('hit', { pan: pan(e.x), vol: 0.45 });
          break;
        case 'kill':
          sfx(e.rank ? 'boom' : 'kill', { pan: pan(e.x), vol: e.rank ? 0.9 : 0.5 });
          break;
        case 'gem':
          sfx('gem', { vol: 0.5 });
          break;
        case 'level':
          sfx('level');
          break;
        case 'dash':
          sfx('dash', { vol: 0.7 });
          dashBtn.classList.remove('used');
          void dashBtn.offsetWidth;
          dashBtn.classList.add('used');
          break;
        case 'ult':
          sfx('ult');
          ultBtn.classList.remove('used');
          void ultBtn.offsetWidth;
          ultBtn.classList.add('used');
          break;
        case 'hurt':
          sfx('hurt', { vol: 0.8 });
          break;
        case 'foeAct':
          if (far(e.x, e.y) > 0) sfx(e.act, { pan: pan(e.x), vol: 0.35 * far(e.x, e.y) + 0.1 });
          break;
        case 'burst':
        case 'bomb':
          sfx('boom', { pan: pan(e.x), vol: 0.8 });
          break;
        case 'chest':
          sfx(e.text.startsWith('각성') ? 'evolve' : 'chest');
          break;
        case 'item':
          sfx(ITEMS.get(e.kind)?.place ? 'shop' : e.kind === 'gold' || e.kind === 'gold_bar' ? 'coin' : 'pick', { vol: 0.7 });
          break;
        case 'buy':
          sfx('buy');
          break;
        case 'counter':
          sfx('counter');
          break;
        case 'heal':
          sfx('heal', { vol: 0.5 });
          break;
        case 'unlock':
          sfx('chest');
          break;
        case 'phase':
          sfx('boss', { vol: 0.8 });
          break;
        case 'area':
          if (e.boss) sfx('boss', { vol: 0.8 });
          break;
        case 'relic':
          sfx('evolve');
          break;
        case 'event':
          if (e.kind === 'boss' || e.kind === 'mid' || e.kind === 'bigwave') sfx('boss', { vol: e.kind === 'bigwave' ? 0.5 : 0.9 });
          break;
        case 'skill':
          if (e.kind === 'line' || e.kind === 'zone') sfx(e.kind === 'line' ? 'zap' : 'boom', { pan: pan(e.x), vol: 0.4 * far(e.x, e.y) + 0.1 });
          break;
      }
    }
    // 배경음악: 보스가 있으면 보스 곡
    const areaBoss = st.areaIn >= 0 ? st.areas[st.areaIn]?.boss : null;
    const mood = (st.boss && !st.boss.dead) || (areaBoss && !areaBoss.dead) ? 'boss' : endless || st.chapterIndex >= 9 ? 'rift' : 'battle';
    music(mood);
  };
  raf = requestAnimationFrame(loop);
  stopRun = () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKey);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    window.removeEventListener('resize', resize);
    stopRun = null;
  };
}

/** 점검용 ?t=초: 그 시간까지 빨리 감기(죽지 않게, 레벨업은 첫 카드) */
async function fastForward(s: State, until: number): Promise<void> {
  const keep = s.player.maxHp;
  s.player.hp = s.player.maxHp = 1e6;
  const note = el('div', { class: 'loading' }, '빨리 감는 중…');
  app.replaceChildren(note);
  while (s.t < until && !s.result) {
    for (let i = 0; i < 900 && s.t < until && !s.result; i++) {
      if (s.pending) choose(s, 0);
      step(s, { x: Math.cos(s.t / 3), y: Math.sin(s.t / 3) });
      s.events.length = 0;
    }
    note.textContent = `빨리 감는 중… ${fmt(s.t)}`;
    await new Promise((r) => setTimeout(r, 0));
  }
  s.player.maxHp = keep + s.bonusHp + (s.passives.get('vigor') ?? 0) * 10;
  s.player.hp = s.player.maxHp;
}

const KIND_NAME: Record<string, string> = { slash: '베기', bolt: '날리기', wave: '검기', orbit: '둘레 돌기', nova: '고리', aura: '결계', strike: '내리꽂기', rain: '장판', chain: '연쇄', beam: '일직선', heal: '회복' };


// 점검용 바로 가기: ?play=<장 1~10>&hero=<id> · ?endless&hero=<id>[&t=초] · ?screen=lobby|story|codex|wardrobe|options|load|save
const direct = Number(params.get('play') ?? 0);
const screen = params.get('screen');
// 소리·쉬기(창을 떠나면 장식 움직임을 쉰다)
initIdle();
initSound(loadSave().options.sound);
// Codex 단추 틀(ui_teum_buttons 6칸)이 오면 모든 단추 테두리를 그 그림으로
// 칸 안에 판이 가운데 놓여 있으니(둘레 투명) 판만 잘라 쓴다 — 여섯 칸이 같은 자리라 첫 칸의 상자를 모두에 쓴다
if (realArt('ui_teum_buttons', 1)) void cropFrames();
async function cropFrames(): Promise<void> {
  const load = (src: string) =>
    new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = src;
    });
  try {
    const ims = await Promise.all(Array.from({ length: 6 }, (_, i) => load(realArt('ui_teum_buttons', i + 1)!)));
    const w = ims[0].naturalWidth;
    const h = ims[0].naturalHeight;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (const im of ims) {
      g.clearRect(0, 0, w, h);
      g.drawImage(im, 0, 0);
      const d = g.getImageData(0, 0, w, h).data;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (d[(y * w + x) * 4 + 3] > 24) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
    }
    if (x1 < 0) return;
    const o = document.createElement('canvas');
    o.width = x1 - x0 + 1;
    o.height = y1 - y0 + 1;
    const og = o.getContext('2d')!;
    ims.forEach((im, i) => {
      og.clearRect(0, 0, o.width, o.height);
      og.drawImage(im, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
      document.documentElement.style.setProperty(`--bf${i + 1}`, `url("${o.toDataURL()}")`);
    });
    // 판 높이의 약 22%가 모서리 장식 — 9-slice 자르는 폭
    document.documentElement.style.setProperty('--bf-slice', String(Math.round(o.height * 0.22)));
    document.documentElement.classList.add('btn-art');
  } catch {
    /* 못 읽으면 CSS 단추 그대로 */
  }
}
// 계정(로그인해 두었으면 맞춘다) — 저장이 바뀌면 모아 올린다
onSaveWrite(schedulePush);
void bootCloud(askWhich);
onCloudChange(() => document.querySelector('.screen.lobby') && refreshAccount());
if (params.has('endless')) {
  // ?endless[&hero=]: 무한 모드 바로
  const hero = params.get('hero') ?? 'haun';
  void play({ hero, difficulty: 'normal', chapter: 0, carry: freshCarry(hero), updatedAt: Date.now() }, false, true);
} else if (direct > 0) {
  const hero = params.get('hero') ?? 'haun';
  const carry = freshCarry(hero);
  // 뒤 장을 바로 볼 때는 그 장에 맞게 레벨을 올려 둔다
  carry.level = 1 + (direct - 1) * 10;
  void play({ hero, difficulty: 'normal', chapter: direct - 1, carry, updatedAt: Date.now() });
} else if (screen && screen !== 'gate') {
  lobby();
  if (screen !== 'lobby') openMenu(screen);
} else if (guestChosen() || hasStoredSession()) lobby();
else gate();
