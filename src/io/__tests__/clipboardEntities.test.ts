import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseClipboardEntities, serializeClipboardEntities } from '../clipboardEntities';
import { parseScene } from '../parseScene';
import { serializeScene } from '../serializeScene';

const RICH_SCENE = `
<Ethanon>
  <SceneProperties lightIntensity="2" parallaxIntensity="3" />
  <EntitiesInScene>
    <Entity id="1" spriteFrame="4" editorEntityUID="root" editorEntityName="A &amp; &quot;B&quot;" editorHierarchyOrder="0" flipX="1" hide="1">
      <EntityName>door.ent</EntityName>
      <Position x="100.5" y="-200" z="3" angle="90" />
      <Entity>
        <FileName>door.ent</FileName>
        <DiffuseColor r="0.1" g="0.2" b="0.3" a="0.4" />
        <CustomData>
          <Variable><Type>string</Type><Name>text</Name><Value>a &lt; b &amp; c</Value></Variable>
          <Variable><Type>float</Type><Name>speed</Name><Value>1.50</Value></Variable>
          <Variable><Type>vector2</Type><Name>v2</Name><Value x="1" y="2.5" /></Variable>
          <Variable><Type>vector3</Type><Name>v3</Name><Value x="1" y="2" z="3" /></Variable>
        </CustomData>
      </Entity>
    </Entity>
    <Entity id="2" spriteFrame="0" editorEntityUID="child" editorEntityName="Child" editorParentEntity="root" editorHierarchyOrder="0" flipY="1">
      <EntityName>inline</EntityName>
      <Position x="150" y="-150" z="4" angle="45" />
      <Entity shape="1" static="1" friction="0.5" type="2" blendMode="1">
        <Sprite>box.png</Sprite>
        <SpriteCut x="2" y="3" />
        <EmissiveColor r="1" g="0" b="0" a="1" />
        <Collision><Position x="0" y="0" z="0" /><Size x="8" y="9" z="10" /></Collision>
        <Particles><ParticleSystem particles="7"><Bitmap>p.png</Bitmap><Gravity x="1" y="2" /></ParticleSystem></Particles>
        <CustomData>
          <Variable><Type>int</Type><Name>idRef</Name><Value refEditorUID="root" refType="baseData" refValue="id">1</Value></Variable>
          <Variable><Type>vector2</Type><Name>vecRef</Name><Value x="1" y="2.5" refEditorUID="root" refType="customData" refValue="v2" /></Variable>
        </CustomData>
      </Entity>
    </Entity>
    <Entity id="3" spriteFrame="0" editorEntityUID="empty" editorEntityName="Empty Entity" editorHierarchyOrder="1">
      <EntityName />
      <Position x="0" y="0" z="0" angle="0" />
      <Entity><CustomData /></Entity>
    </Entity>
  </EntitiesInScene>
</Ethanon>`;

const entity = (name: string) =>
  `<Entity id="1" spriteFrame="0"><EntityName>${name}</EntityName><Position x="1" y="2" z="0" angle="0" /><Entity><FileName>${name}</FileName></Entity></Entity>`;

describe('clipboard entity XML', () => {
  it('reads back exactly what saving and loading the scene would give', () => {
    const scene = parseScene(RICH_SCENE);
    const xml = serializeClipboardEntities(scene.entities, new Set(['root', 'child', 'empty']))!;
    const reloaded = parseScene(serializeScene(scene)).entities;

    expect(xml).toMatch(/^<Entity /);
    expect(xml).not.toContain('<Ethanon');
    expect(reloaded).toHaveLength(3);
    expect(parseClipboardEntities(xml)).toEqual(reloaded);
  });

  it('writes entities that paste straight into a scene file', () => {
    const scene = parseScene(RICH_SCENE);
    const xml = serializeClipboardEntities(scene.entities, new Set(['root', 'child', 'empty']))!;
    const pastedScene = `<Ethanon><EntitiesInScene>\n${xml}\n</EntitiesInScene></Ethanon>`;
    expect(parseScene(pastedScene).entities).toEqual(parseScene(serializeScene(scene)).entities);
  });

  it('round-trips every entity of the reference game scene', () => {
    const scene = parseScene(readFileSync('refs/raw-scene/dungeon0.esc', 'utf8'));
    const uids = new Set(scene.entities.map(e => e.editorEntityUID));
    const xml = serializeClipboardEntities(scene.entities, uids)!;
    expect(parseClipboardEntities(xml)).toEqual(parseScene(serializeScene(scene)).entities);
  });

  it('keeps the world position, parent UID, and local position of a root copied without its parent', () => {
    const { entities } = parseScene(RICH_SCENE);
    const child = entities.find(e => e.editorEntityUID === 'child')!;
    const [copied] = parseClipboardEntities(serializeClipboardEntities(entities, new Set(['child']))!)!;
    expect(copied.editorParentEntity).toBe('root');
    expect(copied.position).toEqual(child.position);
    expect(copied.localPosition).toEqual(child.localPosition);
  });

  it('returns null when no entity matches', () => {
    expect(serializeClipboardEntities(parseScene(RICH_SCENE).entities, new Set(['missing']))).toBeNull();
  });

  it.each([
    ['prefab root', `<Ethanon isPrefab="1">${entity('a.ent')}${entity('b.ent')}</Ethanon>`, 2],
    ['scene root', `<?xml version="1.0" ?>\n<Ethanon><SceneProperties lightIntensity="1" /><EntitiesInScene>${entity('a.ent')}</EntitiesInScene></Ethanon>`, 1],
    ['one loose entity', `\n    ${entity('a.ent')}\n`, 1],
    ['several loose entities', `${entity('a.ent')}\n${entity('b.ent')}\n${entity('c.ent')}`, 3],
  ])('accepts %s', (_label, xml, count) => {
    const entities = parseClipboardEntities(xml)!;
    expect(entities).toHaveLength(count);
    expect(entities[0]).toMatchObject({ entityName: 'a.ent', position: { x: 1, y: 2, z: 0 } });
    expect(new Set(entities.map(e => e.editorEntityUID)).size).toBe(count);
  });

  it.each([
    ['empty text', ''],
    ['plain text', 'hello world'],
    ['text mentioning a tag', 'see the <Entity> tag'],
    ['text around an entity', `copied: ${entity('a.ent')}`],
    ['other XML', '<svg><path d="M0 0" /></svg>'],
    ['an empty scene', '<Ethanon><EntitiesInScene /></Ethanon>'],
    ['a truncated entity', entity('a.ent').slice(0, -12)],
    ['a stray closing tag', `${entity('a.ent')}</EntitiesInScene>`],
    ['mismatched tags', '<Ethanon><Entity></Ethanon></Entity>'],
    ['an entity template', '<Ethanon><Entity type="1"><Sprite>a.png</Sprite></Entity></Ethanon>'],
    ['a missing EntityName', '<Entity><Position x="1" y="2" z="0" angle="0" /></Entity>'],
    ['a missing Position', '<Entity><EntityName>a.ent</EntityName></Entity>'],
    ['a non-numeric Position', '<Entity><EntityName>a.ent</EntityName><Position x="left" y="2" /></Entity>'],
    ['one invalid entity among valid ones', `${entity('a.ent')}<Entity><EntityName>b.ent</EntityName></Entity>`],
  ])('ignores %s', (_label, text) => {
    expect(parseClipboardEntities(text)).toBeNull();
  });

  describe('bare EntitiesInScene fragments', () => {
    const E1 =
      '<Entity id="1" editorEntityUID="u1"><EntityName>a.ent</EntityName><Position x="1" y="2" z="0" angle="0" /><Entity><FileName>a.ent</FileName></Entity></Entity>';
    const E2 =
      '<Entity id="2" editorEntityUID="u2"><EntityName>b.ent</EntityName><Position x="3" y="4" z="0" angle="0" /><Entity><FileName>b.ent</FileName></Entity></Entity>';

    it('C1: accepts a bare EntitiesInScene fragment', () => {
      const entities = parseClipboardEntities(`<EntitiesInScene>${E1}${E2}</EntitiesInScene>`)!;
      expect(entities).toHaveLength(2);
      expect(entities.map(e => e.entityName)).toEqual(['a.ent', 'b.ent']);
      expect(entities[0].position).toEqual({ x: 1, y: 2, z: 0 });
      expect(entities[1].position).toEqual({ x: 3, y: 4, z: 0 });
    });

    it('C2: accepts a bare EntitiesInScene fragment with XML declaration and whitespace', () => {
      const entities = parseClipboardEntities(
        `<?xml version="1.0" encoding="UTF-8"?>\n<EntitiesInScene>\n  ${E1}\n  ${E2}\n</EntitiesInScene>`
      )!;
      expect(entities).toHaveLength(2);
    });

    it('C3: returns null for an empty EntitiesInScene fragment', () => {
      expect(parseClipboardEntities('<EntitiesInScene></EntitiesInScene>')).toBeNull();
    });

    it('C4: returns null for an EntitiesInScene fragment with a trailing root', () => {
      expect(parseClipboardEntities(`<EntitiesInScene>${E1}</EntitiesInScene><Other />`)).toBeNull();
    });
  });
});
