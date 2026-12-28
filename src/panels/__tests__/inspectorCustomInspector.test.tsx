// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectCharacterEntry, ProjectItemEntry } from '../../types';
import { useSceneStore } from '../../store/sceneStore';
import { useWorkspaceTabs } from '../../store/workspaceTabs';
import { Inspector } from '../Inspector';
import { resolveEntityRenderTemplate } from '../../canvas/entityCustomRender';
import { CHARACTER_RENDER_ENTITY_NAMES } from '../../utils/character';

const SCENE_PROPERTIES = `
  <SceneProperties><Ambient r="1" g="1" b="1" /><ZAxisDirection x="0" y="-1" /></SceneProperties>
`;

function entityXml(uid: string, entityName: string, fileName?: string) {
  const customData = fileName
    ? `<CustomData><Variable><Type>string</Type><Name>fileName</Name><Value>${fileName}</Value></Variable></CustomData>`
    : '';
  return `
    <Entity id="1" spriteFrame="0" editorEntityUID="${uid}">
      <EntityName>${entityName}</EntityName><Position x="0" y="0" z="0" angle="0" />
      <Entity>${customData}</Entity>
    </Entity>`;
}

function loadEntity(entityName: string, fileName?: string) {
  useSceneStore.getState().loadScene(
    `<Ethanon>${SCENE_PROPERTIES}<EntitiesInScene>${entityXml('uid-1', entityName, fileName)}</EntitiesInScene></Ethanon>`,
  );
  useSceneStore.getState().selectEntity('uid-1');
}

const BLOOD_PRIEST: ProjectCharacterEntry = {
  name: 'blood-priest.character',
  relativePath: 'enemies/blood-priest.character',
  handle: {} as ProjectCharacterEntry['handle'],
  objects: [{ name: 'character', properties: { name: 'Blood Priest', bodySprite: 'entity/blood_priest.png' } }],
};

/** Switch to the Character inspector and open every foldout. */
function openCharacterInspector() {
  const toggle = screen.getByRole('button', { name: 'Character' });
  if (toggle.getAttribute('aria-pressed') !== 'true') fireEvent.click(toggle);
  openGroups();
}

function openGroups() {
  for (const header of screen.queryAllByRole('button', { expanded: false })) {
    if (header.classList.contains('character-group-header')) fireEvent.click(header);
  }
}

afterEach(() => {
  localStorage.clear();
  useWorkspaceTabs.getState().closeCharacter();
  useSceneStore.getState().flushInspectorEdits();
  cleanup();
  useSceneStore.setState({ projectCharacters: [], projectItems: [], templateImageUrls: {} });
});

describe('Inspector custom mode', () => {
  function loadCharacters() {
    const fileName = 'npcs/enemies/blood-priest.character';
    useSceneStore.setState({ projectCharacters: [BLOOD_PRIEST] });
    useSceneStore.getState().loadScene(`<Ethanon>${SCENE_PROPERTIES}<EntitiesInScene>${[
      ...CHARACTER_RENDER_ENTITY_NAMES.map((name, index) => entityXml(`uid-${index + 1}`, name, fileName)),
      entityXml('other', 'crate'),
      entityXml('extension', 'character_air_attack.ent', fileName),
    ].join('')}</EntitiesInScene></Ethanon>`);
    useSceneStore.getState().selectEntity('uid-1');
  }

  it('Alt-clicks a field to set every character uniformly while ordinary clicks stay local', () => {
    loadCharacters();
    useSceneStore.getState().setCharacterRenderFieldEnabled('uid-2', 'body', false);
    useSceneStore.getState().setCharacterRenderFieldEnabled('uid-2', 'name', false);
    const originalScene = useSceneStore.getState().scene;
    const originalXml = useSceneStore.getState().saveScene();
    const history = useSceneStore.getState().history;
    render(<Inspector />);
    openCharacterInspector();
    const body = screen.getByRole('button', { name: 'Render Body in viewport' });
    fireEvent.click(body, { altKey: true });
    const settings = useSceneStore.getState().customRenderSettings;
    for (const entity of originalScene.entities.slice(0, 4)) {
      const uid = entity.editorEntityUID;
      expect(settings[uid]?.fields?.body).toBe(false);
      expect(resolveEntityRenderTemplate(entity, {}, { characters: [BLOOD_PRIEST], settings })?.compositeBaseHidden).toBe(true);
    }
    expect(settings['uid-2']?.fields?.name).toBe(false);
    expect(settings.other).toBeUndefined();
    expect(settings.extension).toBeUndefined();
    fireEvent.click(body);
    expect(useSceneStore.getState().customRenderSettings['uid-1']?.fields?.body).toBe(true);
    expect(useSceneStore.getState().customRenderSettings['uid-2']?.fields?.body).toBe(false);
    fireEvent.click(body, { altKey: true });
    fireEvent.click(body, { altKey: true });
    for (const entity of originalScene.entities.slice(0, 4)) {
      expect(useSceneStore.getState().customRenderSettings[entity.editorEntityUID]?.fields?.body).toBe(true);
    }
    expect(useSceneStore.getState().scene).toBe(originalScene);
    expect(useSceneStore.getState().history).toBe(history);
    expect(useSceneStore.getState().saveScene()).toBe(originalXml);
    expect(useSceneStore.getState().hasUnsavedChanges()).toBe(false);
  });

  it('Alt-clicks the master toggle for all characters and preserves field choices', () => {
    loadCharacters();
    useSceneStore.getState().setCharacterRenderFieldEnabled('uid-2', 'body', false);
    render(<Inspector />);
    openCharacterInspector();
    const master = screen.getByRole('button', { name: 'Render as Character' });
    fireEvent.click(master, { altKey: true });
    for (const entity of useSceneStore.getState().scene.entities.slice(0, 4)) {
      expect(useSceneStore.getState().customRenderSettings[entity.editorEntityUID]?.enabled).toBe(false);
    }
    expect(useSceneStore.getState().customRenderSettings.other).toBeUndefined();
    expect(useSceneStore.getState().customRenderSettings.extension).toBeUndefined();
    fireEvent.click(master, { altKey: true });
    for (const entity of useSceneStore.getState().scene.entities.slice(0, 4)) {
      expect(useSceneStore.getState().customRenderSettings[entity.editorEntityUID]?.enabled).toBe(true);
    }
    expect(useSceneStore.getState().customRenderSettings['uid-2']?.fields?.body).toBe(false);
    fireEvent.click(master);
    expect(useSceneStore.getState().customRenderSettings['uid-1']?.enabled).toBe(false);
    expect(useSceneStore.getState().customRenderSettings['uid-2']?.enabled).toBe(true);
  });

  it('Alt-clicks equipment by type even when other characters use different slots', () => {
    loadCharacters();
    const equippedCharacter = (relativePath: string, armorSlot: number): ProjectCharacterEntry => ({
      ...BLOOD_PRIEST, relativePath,
      objects: [
        ...BLOOD_PRIEST.objects!,
        { name: `equippedItem${armorSlot}`, properties: { type: 'armor', sprite: 'armor.png' } },
        { name: `equippedItem${1 - armorSlot}`, properties: { type: 'weapon', sprite: 'weapon.png' } },
      ],
    });
    useSceneStore.setState({
      projectCharacters: [equippedCharacter('enemies/blood-priest.character', 0), equippedCharacter('other.character', 1)],
      templateImageUrls: { 'armor.png': 'blob:armor', 'weapon.png': 'blob:weapon' },
    });
    useSceneStore.getState().updateEntity('uid-2', {
      customData: [{ type: 'string', name: 'fileName', value: 'npcs/other.character' }],
    });
    render(<Inspector />);
    openCharacterInspector();
    fireEvent.click(screen.getByRole('button', { name: 'Render Armor in viewport' }), { altKey: true });
    expect(useSceneStore.getState().customRenderSettings['uid-1']?.fields?.['item:equippedItem0']).toBe(false);
    expect(useSceneStore.getState().customRenderSettings['uid-2']?.fields?.['item:equippedItem1']).toBe(false);
    expect(useSceneStore.getState().customRenderSettings['uid-2']?.fields?.['item:equippedItem0']).toBeUndefined();
    act(() => useSceneStore.getState().selectEntity('uid-2'));
    expect(screen.getByRole('button', { name: 'Render Armor in viewport' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Render Weapon in viewport' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('controls rendering per entity, retains field choices, and never changes saved scene data', () => {
    useSceneStore.setState({ projectCharacters: [BLOOD_PRIEST] });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    const originalScene = useSceneStore.getState().scene;
    const originalXml = useSceneStore.getState().saveScene();
    const originalHistory = useSceneStore.getState().history;
    const view = render(<Inspector />);
    openCharacterInspector();
    const master = screen.getByRole('button', { name: 'Render as Character' });
    expect(master.getAttribute('aria-pressed')).toBe('true');
    const body = screen.getByRole('button', { name: 'Render Body in viewport' });
    expect(body.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(body);
    expect(body.getAttribute('aria-pressed')).toBe('false');
    expect(body.querySelector('.lucide-eye-off')).toBeTruthy();
    expect(screen.getByText('entity/blood_priest.png')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Render Name in viewport' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(master);
    expect(master.getAttribute('aria-pressed')).toBe('false');
    expect((body as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(master);
    expect(body.getAttribute('aria-pressed')).toBe('false');
    expect((body as HTMLButtonElement).disabled).toBe(false);
    expect(useSceneStore.getState().scene).toBe(originalScene);
    expect(useSceneStore.getState().history).toBe(originalHistory);
    expect(useSceneStore.getState().hasUnsavedChanges()).toBe(false);
    expect(useSceneStore.getState().saveScene()).toBe(originalXml);

    // Leaving and reopening the Inspector preserves viewport preferences.
    view.unmount();
    render(<Inspector />);
    openCharacterInspector();
    expect(screen.getByRole('button', { name: 'Render Body in viewport' }).getAttribute('aria-pressed')).toBe('false');

    cleanup();
    // Loading another scene, even with reused UIDs, starts with rendering enabled.
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    expect(useSceneStore.getState().customRenderSettings).toEqual({});
  });

  it.each([[45, 90], [90, 180], [190, 380], [270, 540], [0, 0], ['45', 90]])(
    'shows fieldOfView %s and doubled angle %s with a blue marker', (fieldOfView, total) => {
      useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [
        { name: 'other', properties: { fieldOfView: 999 } },
        { name: 'character', properties: { fieldOfView } },
      ] }] });
      loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
      render(<Inspector />);
      openCharacterInspector();
      const input = screen.getByLabelText('Field of View') as HTMLInputElement;
      expect(input.value).toBe(String(fieldOfView));
      expect(input.readOnly).toBe(true);
      expect(screen.getByText(`(${total}°)`)).toBeTruthy();
      expect(screen.getByTitle('Color of the guide in the viewport').style.backgroundColor).toBe('rgb(56, 189, 248)');
      expect(screen.getByTitle(/not sight range/)).toBeTruthy();
    },
  );

  it.each([{}, { fieldOfView: 'invalid' }, { fieldOfView: Infinity }, { fieldOfView: -1 }, { fieldOfView: '-45' }])('hides missing or invalid fieldOfView: %o', properties => {
    useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [
      { name: 'other', properties: { fieldOfView: 45 } }, { name: 'character', properties },
    ] }] });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    openCharacterInspector();
    expect(screen.queryByText('Field of View')).toBeNull();
  });

  it.each([300, 0, '300'])('shows attack minimum distance %s with an orange marker', attackMinimumDistance => {
    useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [
      { name: 'other', properties: { attackMinimumDistance: 999 } },
      { name: 'character', properties: { attackMinimumDistance } },
    ] }] });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    openCharacterInspector();
    const input = screen.getByLabelText('Attack Minimum Distance') as HTMLInputElement;
    expect(input.value).toBe(String(attackMinimumDistance));
    expect(input.readOnly).toBe(true);
    expect(screen.getByTitle('Color of the guide in the viewport').style.backgroundColor).toBe('rgb(249, 115, 22)');
  });

  it.each([{}, { attackMinimumDistance: -1 }, { attackMinimumDistance: '-300' }, { attackMinimumDistance: 'invalid' }])(
    'hides missing, negative, or invalid attack minimum distance: %o', properties => {
      useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [
        { name: 'other', properties: { attackMinimumDistance: 300 } }, { name: 'character', properties },
      ] }] });
      loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
      render(<Inspector />);
      openCharacterInspector();
      expect(screen.queryByLabelText('Attack Minimum Distance')).toBeNull();
    },
  );

  it.each([
    { level: 1, speed: 7.0, jumpImpulse: 35, scale: 1.1 },
    { level: 0, speed: 0, jumpImpulse: 0, scale: 0 },
    { level: '1', speed: '7.0', jumpImpulse: '35', scale: '1.1' },
  ])('shows numeric stats from the character block: %o', properties => {
    useSceneStore.setState({ projectCharacters: [{
      ...BLOOD_PRIEST,
      objects: [
        { name: 'other', properties: { level: 99, speed: 99, jumpImpulse: 99, scale: 99 } },
        { name: 'character', properties },
      ],
    }] });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    openCharacterInspector();
    for (const [label, value] of [
      ['Level', properties.level], ['Speed', properties.speed],
      ['Jump Impulse', properties.jumpImpulse], ['Scale', properties.scale],
    ]) {
      const input = screen.getByLabelText(String(label)) as HTMLInputElement;
      expect(input.value).toBe(String(Number(value)));
      expect(input.readOnly).toBe(true);
    }
  });

  it.each([{}, { level: '', speed: 'invalid', jumpImpulse: Infinity, scale: true }])(
    'hides absent or invalid character stats: %o', properties => {
      useSceneStore.setState({ projectCharacters: [{
        ...BLOOD_PRIEST,
        objects: [
          { name: 'other', properties: { level: 99, speed: 99, jumpImpulse: 99, scale: 99 } },
          { name: 'character', properties },
        ],
      }] });
      loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
      render(<Inspector />);
      openCharacterInspector();
      for (const label of ['Level', 'Speed', 'Jump Impulse', 'Scale']) {
        expect(screen.queryByText(label)).toBeNull();
      }
    },
  );

  it.each([[40, '2'], [50, '2.5'], [0, '0'], [41, '2.05']])('shows %s res with x%s hearts', (resistance, hearts) => {
    useSceneStore.setState({ projectCharacters: [{
      ...BLOOD_PRIEST,
      objects: [{ name: 'character', properties: { name: 'Blood Priest', resistance } }],
    }] });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    openCharacterInspector();
    const value = screen.getByLabelText(`${hearts} hearts`);
    expect((screen.getByLabelText('Resistance') as HTMLInputElement).value).toBe(String(resistance));
    expect(value.textContent).toContain(`x${hearts}`);
    expect(value.querySelector('svg.lucide-heart')).toBeTruthy();
  });

  it('does not offer custom mode for entities without a custom inspector', () => {
    loadEntity('character_air_attack.ent', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    expect(screen.queryByRole('button', { name: 'Character' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Custom' })).toBeNull();
    expect(screen.getByText('Identity')).toBeTruthy();
  });

  it('switches a character entity between default and custom inspectors', () => {
    useSceneStore.setState({
      projectCharacters: [BLOOD_PRIEST],
      templateImageUrls: { 'entity/blood_priest.png': 'blob:blood-priest' },
    });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);

    const toggle = screen.getByRole('button', { name: 'Character' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('Identity')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Render as Character' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Identity')).toBeNull();
    expect(screen.getByRole('button', { name: 'Render as Character' })).toBeTruthy();
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Blood Priest');
    expect(screen.queryByText('Resistance')).toBeNull();
    expect(screen.getByText('npcs/enemies/blood-priest.character')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'entity/blood_priest.png' })).toBeTruthy();
    expect(screen.getByText('Body')).toBeTruthy();
    expect(document.querySelector('.inspector-section img')).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByText('Identity')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Render as Character' })).toBeNull();
  });

  it('shows only the path and a warning when the character file is missing', () => {
    loadEntity('character_air_attack', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    openCharacterInspector();
    expect(screen.getByText('npcs/enemies/blood-priest.character')).toBeTruthy();
    expect(screen.getByText('Character file not found in project')).toBeTruthy();
    expect(screen.queryByText('blood-priest')).toBeNull();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(screen.queryByRole('button', { name: '(none)' })).toBeNull();
  });

  it('shows the hair sprite from items .enml when its image exists', () => {
    const alien: ProjectCharacterEntry = {
      name: 'alien.character',
      relativePath: 'enemies/alien.character',
      handle: {} as ProjectCharacterEntry['handle'],
      objects: [{ name: 'character', properties: { name: 'Alien', bodySprite: 'entity/alien.png', hairSprite: 'alien0' } }],
    };
    const npcHead: ProjectItemEntry = {
      name: 'npc-head.enml',
      relativePath: 'npc-head.enml',
      handle: {} as ProjectItemEntry['handle'],
      objects: [{ name: 'alien0', properties: { name: 'alien0', type: 'head', secondaryType: 'hair', sprite: 'hair_6.png' } }],
    };
    useSceneStore.setState({
      projectCharacters: [alien],
      projectItems: [npcHead],
      templateImageUrls: { 'entity/alien.png': 'blob:alien', 'hair_6.png': 'blob:hair' },
    });
    loadEntity('character_spawn', 'npcs/enemies/alien.character');
    const { unmount } = render(<Inspector />);
    openCharacterInspector();
    expect(screen.getByRole('button', { name: 'alien0' }).title).toContain('hair_6.png');
    expect(screen.getByRole('button', { name: 'Render Hair in viewport' })).toBeTruthy();
    unmount();

    // Nothing to draw or ping when the hair image was not loaded from entities, but the item stays visible.
    useSceneStore.setState({ templateImageUrls: { 'entity/alien.png': 'blob:alien' } });
    render(<Inspector />);
    openCharacterInspector();
    const hair = screen.getByRole('button', { name: 'alien0' }) as HTMLButtonElement;
    expect(hair.disabled).toBe(true);
    expect(hair.title).toContain('image not found');
    expect(screen.queryByRole('button', { name: 'Render Hair in viewport' })).toBeNull();
  });

  it('shows equipped items, with a viewport toggle only when their image is loaded', () => {
    const knight: ProjectCharacterEntry = {
      name: 'knight.character',
      relativePath: 'enemies/knight.character',
      handle: {} as ProjectCharacterEntry['handle'],
      objects: [
        { name: 'character', properties: { name: 'Knight', bodySprite: 'entity/knight.png' } },
        { name: 'equippedItem0', properties: { name: 'Xmas Armor', type: 'armor', sprite: 'armor_christmas_2022_A.png' } },
        { name: 'equippedItem1', properties: { name: 'Sword', type: 'weapon', sprite: 'sword.png' } },
      ],
    };
    useSceneStore.setState({
      projectCharacters: [knight],
      templateImageUrls: { 'entity/knight.png': 'blob:knight', 'armor_christmas_2022_A.png': 'blob:armor' },
    });
    loadEntity('character_spawn', 'npcs/enemies/knight.character');
    render(<Inspector />);
    openCharacterInspector();
    expect(screen.getByText('Armor')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xmas Armor' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Render Armor in viewport' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Sword' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Render Weapon in viewport' })).toBeNull();
  });

  it('reports a character entity without a fileName', () => {
    loadEntity('character_spawn');
    render(<Inspector />);
    openCharacterInspector();
    expect(screen.getByText('No .character fileName in custom data')).toBeTruthy();
  });

  it('shows eyeColor as a color bar, and hides it when unset', () => {
    useSceneStore.setState({
      projectCharacters: [{ ...BLOOD_PRIEST, objects: [{
        name: 'character', properties: { eyeColor: 4294901760 },
      }] }],
    });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    openCharacterInspector();
    expect(screen.getByText('Eye Color')).toBeTruthy();
    expect(screen.getByText('#FF0000')).toBeTruthy();
    expect(document.querySelector<HTMLElement>('.color-control-bar')?.style.backgroundColor).toBe('rgb(255, 0, 0)');
    expect(screen.getByRole('button', { name: 'Render Eye Color in viewport' })).toBeTruthy();

    cleanup();
    useSceneStore.setState({ projectCharacters: [BLOOD_PRIEST] });
    render(<Inspector />);
    openCharacterInspector();
    expect(screen.queryByText('Eye Color')).toBeNull();
  });

  it('shows a color whose eye toggles only the color, and Alt-click applies to all', () => {
    loadCharacters();
    useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [{
      name: 'character', properties: { bodySprite: 'entity/blood_priest.png', bodyColor: 0xff8000 },
    }] }] });
    render(<Inspector />);
    openCharacterInspector();
    const eye = screen.getByRole('button', { name: 'Render Body Color in viewport' }) as HTMLButtonElement;
    fireEvent.click(eye);
    expect(eye.getAttribute('aria-pressed')).toBe('false');
    expect(useSceneStore.getState().customRenderSettings['uid-1']?.fields).toEqual({ bodyColor: false });
    expect(useSceneStore.getState().customRenderSettings['uid-2']).toBeUndefined();
    fireEvent.click(eye, { altKey: true });
    expect(useSceneStore.getState().customRenderSettings['uid-2']?.fields?.bodyColor).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Render as Character' }));
    expect(eye.disabled).toBe(true);
  });

  it('summarizes closed groups, omits empty ones, and remembers open groups across entities', () => {
    loadCharacters();
    useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [{
      name: 'character', properties: { bodySprite: 'entity/blood_priest.png', speed: 5.4, jumpImpulse: 31 },
    }] }] });
    render(<Inspector />);
    fireEvent.click(screen.getByRole('button', { name: 'Character' }));
    const movement = () => screen.getByRole('button', { name: 'Movement' });
    expect(movement().getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('speed 5.4 · jump 31')).toBeTruthy();
    expect(screen.queryByLabelText('Speed')).toBeNull();
    for (const name of ['Stats', 'Combat', 'Sounds']) expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.click(movement());
    expect(screen.getByLabelText('Speed')).toBeTruthy();
    expect(screen.queryByText('speed 5.4 · jump 31')).toBeNull();
    act(() => useSceneStore.getState().selectEntity('uid-2'));
    if (screen.getByRole('button', { name: 'Character' }).getAttribute('aria-pressed') !== 'true') {
      fireEvent.click(screen.getByRole('button', { name: 'Character' }));
    }
    expect(movement().getAttribute('aria-expanded')).toBe('true');
  });

  it('ignores invalid saved group state', () => {
    localStorage.setItem('ethanon_character_inspector_groups', '{broken');
    useSceneStore.setState({ projectCharacters: [BLOOD_PRIEST] });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    fireEvent.click(screen.getByRole('button', { name: 'Character' }));
    expect(screen.getByRole('button', { name: 'Appearance' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('shortens very large heart counts', () => {
    useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [{ name: 'character', properties: { resistance: 999999999 } }] }] });
    loadEntity('character_spawn', 'npcs/enemies/blood-priest.character');
    render(<Inspector />);
    openCharacterInspector();
    expect((screen.getByLabelText('Resistance') as HTMLInputElement).value).toBe('999999999');
    expect(screen.getByLabelText('49999999.95 hearts').textContent).toBe('x50M');
  });

  it('is read-only on a scene entity and opens the character tab to edit', () => {
    loadCharacters();
    useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [{ name: 'character', properties: {
      name: 'Blood Priest', bodySprite: 'entity/blood_priest.png', bodyColor: 0xffff8000, speed: 5, damageSound: 'hit.ogg',
    } }] }] });
    const before = useSceneStore.getState().projectCharacters;
    render(<Inspector />);
    openCharacterInspector();
    for (const label of ['Name', 'Speed', 'Damage sound file']) {
      expect((screen.getByLabelText(label) as HTMLInputElement).readOnly).toBe(true);
    }
    expect(screen.getByText('#FF8000')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Change|Reset) / })).toBeNull();
    expect(screen.queryByText('Test edits: not saved')).toBeNull();
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '9' } });
    expect(useSceneStore.getState().projectCharacters).toBe(before);

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(useWorkspaceTabs.getState()).toMatchObject({ characterPath: 'enemies/blood-priest.character', activeTab: 'character' });
    expect((screen.getByLabelText('Speed') as HTMLInputElement).readOnly).toBe(false);
    expect(screen.getByText('Test edits: not saved')).toBeTruthy();
    // The viewport toggles belong to scene entities.
    expect(screen.queryByRole('button', { name: /^Render / })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();

    // Back in the scene, the selected entity shows again, in the same mode.
    act(() => useWorkspaceTabs.getState().showTab('scene'));
    expect(screen.getByRole('button', { name: 'Render as Character' })).toBeTruthy();
    // A tab whose file is gone counts as the scene.
    act(() => {
      useWorkspaceTabs.getState().showTab('character');
      useSceneStore.setState({ projectCharacters: [] });
    });
    expect(screen.getByText('Character file not found in project')).toBeTruthy();
  });

  describe('edits in the character tab', () => {
    const openTab = () => {
      useWorkspaceTabs.getState().openCharacter('enemies/blood-priest.character');
      render(<Inspector />);
      openGroups();
    };
    const properties = () => useSceneStore.getState().projectCharacters[0].objects![0].properties;
    function openWith(values: Record<string, string | number | boolean>) {
      loadCharacters();
      useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [{ name: 'character', properties: values }] }] });
      openTab();
    }

    it('edits numbers and text without touching the scene, the history, or the original entry', () => {
      const original = { name: 'Blood Priest', resistance: 40, speed: 5.4, fieldOfView: 30, damageSound: 'hit.ogg', other: 'kept' };
      openWith(original);
      const { scene, history, historyIndex } = useSceneStore.getState();
      const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
      type('Name', 'New name ');
      type('Resistance', '60.4');
      type('Speed', '7.25');
      type('Field of View', '-5');
      type('Damage sound file', '');
      expect(properties()).toEqual({ name: 'New name ', resistance: 60, speed: 7.25, fieldOfView: 0, damageSound: '', other: 'kept' });
      expect(original.name).toBe('Blood Priest');
      expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('New name ');
      expect(screen.getByLabelText('Damage sound file')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Play Damage sound' }) as HTMLButtonElement).disabled).toBe(true);
      useSceneStore.getState().flushInspectorEdits();
      expect(useSceneStore.getState().scene).toBe(scene);
      expect(useSceneStore.getState().history).toBe(history);
      expect(useSceneStore.getState().historyIndex).toBe(historyIndex);
    });

    it('draws the edit on every entity that uses the file', () => {
      openWith({ bodySprite: 'entity/blood_priest.png', bodyColor: 0xffff8000 });
      fireEvent.click(screen.getByRole('button', { name: 'Body Color' }));
      fireEvent.click(screen.getByLabelText('Body Color: Red'));
      expect(properties().bodyColor).toBe(0xffff0000);
      const state = useSceneStore.getState();
      const context = { characters: state.projectCharacters };
      for (const uid of ['uid-1', 'uid-2']) {
        const entity = state.scene.entities.find(e => e.editorEntityUID === uid)!;
        expect(resolveEntityRenderTemplate(entity, {}, context)?.compositeBaseColor).toBe(0xff0000);
      }
    });

    it('keeps the color row at white and restores the previous color through 8-bit storage', () => {
      openWith({ bodyColor: 0xff123456 });
      fireEvent.click(screen.getByRole('button', { name: 'Body Color' }));
      const hex = screen.getByLabelText('Body Color hex');
      fireEvent.change(hex, { target: { value: '654321' } });
      fireEvent.click(screen.getByRole('button', { name: 'Reset Body Color' }));
      expect(properties().bodyColor).toBe(0xffffffff);
      fireEvent.click(screen.getByRole('button', { name: 'Restore previous Body Color' }));
      expect(properties().bodyColor).toBe(0xff123456);
      fireEvent.change(hex, { target: { value: '000000' } });
      expect(properties().bodyColor).toBe(0xff000000);
    });

    it('offers no fields to edit when the file has no character block', () => {
      loadCharacters();
      useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [] }] });
      const before = useSceneStore.getState().projectCharacters;
      openTab();
      expect((screen.getByLabelText('Name') as HTMLInputElement).readOnly).toBe(true);
      useSceneStore.getState().updateCharacterProperties('npcs/enemies/blood-priest.character', { speed: 1 });
      expect(useSceneStore.getState().projectCharacters).toBe(before);
    });

    const itemFile = (name: string, objects: ProjectItemEntry['objects']): ProjectItemEntry => ({
      name, relativePath: name, handle: {} as ProjectItemEntry['handle'], objects,
    });
    const ITEMS = [
      itemFile('body-eye.enml', [{ name: 'eyeEvil', properties: { name: 'eyeEvil', type: 'head', secondaryType: 'eye', sprite: 'eye.png' } }]),
      itemFile('class-heads.enml', [{ name: 'hood2', properties: { name: 'hood2', type: 'head', secondaryType: 'classSkin', sprite: 'hood.png' } }]),
      itemFile('npc-head.enml', [{ name: 'faceless', properties: { name: 'faceless', type: 'head', secondaryType: 'hair', sprite: 'faceless.png' } }]),
      itemFile('special-axes.enml', [{ name: 'axe_7', properties: { name: 'Big Axe', type: 'weapon', secondaryType: 'axe', sprite: 'axe.png' } }]),
    ];
    const IMAGES = Object.fromEntries(['entity/blood_priest.png', 'eye.png', 'hood.png', 'faceless.png', 'axe.png', 'own.png'].map(file => [file, `blob:${file}`]));
    const objects = () => useSceneStore.getState().projectCharacters[0].objects!;
    const drawnLayers = () => {
      const state = useSceneStore.getState();
      const template = resolveEntityRenderTemplate(state.scene.entities[0], {}, {
        characters: state.projectCharacters, items: state.projectItems, templateImageUrls: state.templateImageUrls,
      });
      return template?.compositeLayers?.map(layer => layer.spriteFile);
    };

    it('picks hair and eyes only from fitting items and draws them', () => {
      useSceneStore.setState({ projectItems: ITEMS, templateImageUrls: IMAGES });
      openWith({ bodySprite: 'entity/blood_priest.png', hairSprite: 'faceless' });
      fireEvent.click(screen.getByRole('button', { name: 'Change Hair' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Select Hair' }));
      expect(dialog.getAllByRole('region').map(region => region.getAttribute('aria-label'))).toEqual(['npc-head.enml', 'class-heads.enml']);
      expect(dialog.getByRole('button', { name: 'faceless' }).getAttribute('aria-pressed')).toBe('true');
      expect(dialog.queryByRole('button', { name: 'None' })).toBeNull();
      fireEvent.change(dialog.getByLabelText('Search items'), { target: { value: 'class' } });
      expect(dialog.queryByRole('button', { name: 'faceless' })).toBeNull();
      fireEvent.click(dialog.getByRole('button', { name: 'hood2' }));
      expect(screen.queryByRole('dialog')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Change Eyes' }));
      fireEvent.click(screen.getByRole('button', { name: 'eyeEvil' }));
      expect(properties()).toMatchObject({ hairSprite: 'hood2', eyeSprite: 'eyeEvil' });
      expect(drawnLayers()).toEqual(['hood.png', 'eye.png']);

      fireEvent.click(screen.getByRole('button', { name: 'Change Eyes' }));
      fireEvent.click(screen.getByRole('button', { name: 'None' }));
      expect('eyeSprite' in properties()).toBe(false);
      expect(drawnLayers()).toEqual(['hood.png']);
    });

    it('equips an item by reference in the first free slot, replaces a custom item, and empties the slot', () => {
      useSceneStore.setState({ projectItems: ITEMS, templateImageUrls: IMAGES });
      openWith({ bodySprite: 'entity/blood_priest.png' });
      const pickAxe = () => {
        fireEvent.click(screen.getByRole('button', { name: 'Change Weapon' }));
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Big Axe' }));
      };
      const reference = { reference: 'Big Axe', stackSize: 1 };
      pickAxe();
      expect(objects()[1]).toEqual({ name: 'equippedItem0', properties: reference });
      expect(drawnLayers()).toEqual(['axe.png']);

      const [character] = objects();
      act(() => useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [
        character,
        { name: 'equippedItem1', properties: { name: 'Own', type: 'weapon', sprite: 'own.png', damage: 9 } },
        { name: 'equippedItem2', properties: { type: 'artifact' } },
      ] }] }));
      expect(drawnLayers()).toEqual(['own.png']);
      pickAxe();
      expect(objects().map(object => object.name)).toEqual(['character', 'equippedItem1', 'equippedItem2']);
      expect(objects()[1].properties).toEqual(reference);

      fireEvent.click(screen.getByRole('button', { name: 'Change Weapon' }));
      fireEvent.click(screen.getByRole('button', { name: 'None' }));
      expect(objects().map(object => object.name)).toEqual(['character', 'equippedItem2']);
    });

    it('cannot add an item type when all slots are in use', () => {
      loadCharacters();
      useSceneStore.setState({ projectCharacters: [{ ...BLOOD_PRIEST, objects: [
        { name: 'character', properties: {} },
        ...[0, 1, 2].map(i => ({ name: `equippedItem${i}`, properties: { type: 'weapon', name: `W${i}` } })),
      ] }] });
      openTab();
      expect(screen.getAllByRole('button', { name: 'Change Weapon' })).toHaveLength(3);
      expect((screen.getByRole('button', { name: 'Change Armor' }) as HTMLButtonElement).disabled).toBe(true);
    });
  });
});
