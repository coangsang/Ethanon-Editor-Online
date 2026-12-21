import { describe, expect, it } from 'vitest';
import { parseClipboardEntities } from '../../io/clipboardEntities';
import type { EntityInstance } from '../../types';
import {
  clonePastedEntitiesAt,
  createPastePreview,
  placePastePreview,
} from '../pastePlacement';

function makeEntity(
  uid: string,
  overrides: Partial<EntityInstance> = {},
): EntityInstance {
  return {
    id: 1,
    entityName: `${uid}.ent`,
    editorEntityUID: uid,
    position: { x: 0, y: 0, z: 0 },
    angle: 0,
    spriteFrame: 0,
    hide: false,
    flipX: false,
    flipY: false,
    customData: [],
    ...overrides,
  };
}

const PREVIEW_XML = `
  <Entity id="1" editorEntityUID="p"><EntityName>p.ent</EntityName><Position x="100" y="100" z="0" angle="90" /><Entity><FileName>p.ent</FileName></Entity></Entity>
  <Entity id="2" editorEntityUID="c" editorParentEntity="p"><EntityName>c.ent</EntityName><Position x="100" y="150" z="0" angle="90" /><Entity><FileName>c.ent</FileName></Entity></Entity>
  <Entity id="3" editorEntityUID="r"><EntityName>r.ent</EntityName><Position x="0" y="0" z="2" angle="0" /><Entity><FileName>r.ent</FileName></Entity></Entity>
`;

describe('pastePlacement', () => {
  it.each([
    [{ x: 37.3, y: -12.6 }, false, 16],
    [{ x: 37.3, y: -12.6 }, true, 16],
    [{ x: -250, y: 400 }, true, 32],
  ] as const)(
    'placePastePreview matches clonePastedEntitiesAt for target %o, snap=%s, grid=%i',
    (target, snap, grid) => {
      const parsed = parseClipboardEntities(PREVIEW_XML)!;
      const expected = clonePastedEntitiesAt(parsed, target, [], snap, grid)!.newClonedEntities;
      const actual = placePastePreview(createPastePreview(parsed)!, target, snap, grid);

      expect(actual).toHaveLength(3);
      expect(actual.map(e => e.entityName)).toEqual(expected.map(e => e.entityName));
      actual.forEach((entity, index) => {
        expect(entity.position.x).toBeCloseTo(expected[index].position.x, 6);
        expect(entity.position.y).toBeCloseTo(expected[index].position.y, 6);
        expect(entity.position.z).toBeCloseTo(expected[index].position.z, 6);
        expect(entity.angle).toBeCloseTo(expected[index].angle, 6);
      });
    },
  );

  it('reuses a PastePreview across targets without mutating preview entities', () => {
    const parsed = parseClipboardEntities(PREVIEW_XML)!;
    const preview = createPastePreview(parsed)!;
    const initialPos = { ...preview.entities[0].position };

    const first = placePastePreview(preview, { x: 0, y: 0 }, false, 16);
    const second = placePastePreview(preview, { x: 500, y: 500 }, false, 16);

    expect(preview.entities[0].position).toEqual(initialPos);
    expect(second[0].position.x - first[0].position.x).toBe(500);
  });

  it('createPastePreview returns null for a set with no root', () => {
    const a = makeEntity('a', { editorParentEntity: 'b' });
    const b = makeEntity('b', { editorParentEntity: 'a' });

    expect(createPastePreview([a, b])).toBeNull();
  });
});
