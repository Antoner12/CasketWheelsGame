import type { CombatEntity, CombatRole } from '../../combat/entity';

export function createCasket(portrait: string) {
  const stage = document.createElement('div');
  stage.className = 'combat-casket';
  const sprite = document.createElement('img');
  sprite.className = 'combat-casket__sprite';
  sprite.alt = '';
  sprite.src = portrait;
  stage.append(sprite);
  return { stage, sprite };
}

export function createFighter(entity: CombatEntity, portrait: string, role: CombatRole) {
  const stage = document.createElement('div');
  stage.className = `fighter__portrait fighter__portrait--${role}`;
  stage.innerHTML = `
    <div class="fighter__ground">
      <div class="fighter__avatar"><img class="fighter__sprite" alt="" /></div>
    </div>
    <span class="fighter__stun" hidden></span>`;
  const ground = stage.querySelector<HTMLElement>('.fighter__ground')!;
  const avatar = stage.querySelector<HTMLElement>('.fighter__avatar')!;
  const sprite = stage.querySelector('img')!;
  const stun = stage.querySelector<HTMLElement>('.fighter__stun')!;
  sprite.addEventListener('error', () => {
    const label = document.createElement('span');
    label.className = 'fighter__missing';
    label.textContent = entity.name;
    sprite.replaceWith(label);
  }, { once: true });
  sprite.src = portrait;

  const hp = document.createElement('div');
  hp.className = 'combat-hp';
  hp.setAttribute('role', 'group');
  hp.setAttribute('aria-label', role === 'player' ? 'Здоровье игрока' : 'Здоровье врага');
  const current = document.createElement('strong');
  const maximum = document.createElement('span');
  hp.append(current, maximum);

  return {
    hp,
    sprite,
    avatar,
    ground,
    stage,
    id: entity.id,
    render(state: CombatEntity) {
      current.textContent = String(state.currentHp);
      maximum.textContent = ` / ${state.maxHp}`;
      hp.classList.toggle('combat-hp--critical', state.currentHp <= state.maxHp / 4);
      stage.classList.toggle('fighter--down', state.currentHp === 0);
    },
    setStun(turns: number) {
      stage.classList.toggle('fighter--stunned', turns > 0);
      stun.hidden = turns === 0;
      stun.textContent = turns ? `Оглушение · ${turns}` : '';

      if (turns === 0) {
        stage.style.removeProperty('transform');
        stage.style.removeProperty('--stun-impact-delay');
      }
    },
  };
}

export type Casket = ReturnType<typeof createCasket>;
export type Fighter = ReturnType<typeof createFighter>;
