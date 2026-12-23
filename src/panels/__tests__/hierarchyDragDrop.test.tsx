// @vitest-environment jsdom

import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeScene } from '../../io/serializeScene';
import { useSceneStore } from '../../store/sceneStore';
import { HierarchyPanel } from '../HierarchyPanel';

const DRAG_DROP_XML = `
<Ethanon>
  <SceneProperties><Ambient r="1" g="1" b="1" /><ZAxisDirection x="0" y="-1" /></SceneProperties>
  <EntitiesInScene>
    <Entity id="1" spriteFrame="0" editorEntityUID="A" editorEntityName="A" editorHierarchyOrder="0">
      <Position x="0" y="0" z="0" angle="0" /><Entity><FileName>a.ent</FileName></Entity>
    </Entity>
    <Entity id="2" spriteFrame="0" editorEntityUID="B" editorEntityName="B" editorHierarchyOrder="1">
      <Position x="100" y="0" z="0" angle="0" /><Entity><FileName>b.ent</FileName></Entity>
    </Entity>
    <Entity id="3" spriteFrame="0" editorEntityUID="C" editorEntityName="C" editorHierarchyOrder="2">
      <Position x="200" y="0" z="0" angle="0" /><Entity><FileName>c.ent</FileName></Entity>
    </Entity>
    <Entity id="4" spriteFrame="0" editorEntityUID="A1" editorEntityName="A1" editorParentEntity="A" editorHierarchyOrder="0">
      <Position x="10" y="0" z="0" angle="0" /><Entity><FileName>a1.ent</FileName></Entity>
    </Entity>
    <Entity id="5" spriteFrame="0" editorEntityUID="A2" editorEntityName="A2" editorParentEntity="A" editorHierarchyOrder="1">
      <Position x="20" y="0" z="0" angle="0" /><Entity><FileName>a2.ent</FileName></Entity>
    </Entity>
    <Entity id="6" spriteFrame="0" editorEntityUID="A2x" editorEntityName="A2x" editorParentEntity="A2" editorHierarchyOrder="0">
      <Position x="30" y="0" z="0" angle="0" /><Entity><FileName>a2x.ent</FileName></Entity>
    </Entity>
  </EntitiesInScene>
</Ethanon>
`;

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 400,
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  useSceneStore.getState().loadScene(DRAG_DROP_XML);
  vi.restoreAllMocks();
});

function renderHierarchy() {
  useSceneStore.getState().loadScene(DRAG_DROP_XML);
  useSceneStore.setState({ scrollHierarchyRequest: null });
  const result = render(<HierarchyPanel />);
  const panel = result.container.querySelector('.hierarchy-ui') as HTMLElement;
  const scroller = result.container.querySelector('.hierarchy-scrollbar') as HTMLDivElement;
  return { ...result, panel, scroller };
}

function makeDataTransfer() {
  const store = new Map<string, string>();
  return {
    effectAllowed: 'none',
    dropEffect: 'none',
    setData: (type: string, value: string) => {
      store.set(type, value);
    },
    getData: (type: string) => store.get(type) ?? '',
  };
}

function getEntity(uid: string) {
  return useSceneStore.getState().scene.entities.find(e => e.editorEntityUID === uid);
}

function childrenOf(parent: string | null) {
  return useSceneStore.getState().scene.entities
    .filter(e => (e.editorParentEntity ?? null) === parent)
    .sort((a, b) => (a.editorHierarchyOrder ?? 0) - (b.editorHierarchyOrder ?? 0))
    .map(e => e.editorEntityName);
}

function getRow(name: string) {
  const row = screen.getByText(name).closest('.hierarchy-row');
  if (!row) throw new Error(`Row for ${name} not found`);
  return row as HTMLElement;
}

function fireDragEvent(
  type: 'dragStart' | 'dragOver' | 'drop' | 'dragEnd',
  target: HTMLElement,
  dataTransfer: ReturnType<typeof makeDataTransfer>,
  y = 0,
  x = 100,
) {
  const ev = createEvent[type](target, { dataTransfer });
  Object.defineProperty(ev, 'clientX', { value: x });
  Object.defineProperty(ev, 'clientY', { value: y });
  fireEvent(target, ev);
}

function dragRow(sourceName: string, targetName: string, y: number, x = 100) {
  const dataTransfer = makeDataTransfer();
  fireDragEvent('dragStart', getRow(sourceName), dataTransfer);
  const target = getRow(targetName);
  fireDragEvent('dragOver', target, dataTransfer, y, x);
  fireDragEvent('drop', target, dataTransfer, y, x);
}

describe('HierarchyPanel drag and drop', () => {
  it('1: A1 -> B y2 inserts before B at root and supports undo', () => {
    renderHierarchy();
    dragRow('A1', 'B', 2);

    expect(childrenOf(null)).toEqual(['A', 'A1', 'B', 'C']);
    const a1 = getEntity('A1');
    expect(a1?.editorParentEntity).toBeUndefined();
    expect(a1?.position.x).toBe(10);

    act(() => useSceneStore.getState().undo());
    expect(childrenOf('A')).toEqual(['A1', 'A2']);
  });

  it('2: A1 -> B y26 inserts after B at root', () => {
    renderHierarchy();
    dragRow('A1', 'B', 26);

    expect(childrenOf(null)).toEqual(['A', 'B', 'A1', 'C']);
  });

  it('3: C -> A y26 inserts C as first child of A', () => {
    renderHierarchy();
    dragRow('C', 'A', 26);

    expect(childrenOf('A')).toEqual(['C', 'A1', 'A2']);
  });

  it('4: B -> A2x y26 inserts B after A2x inside A2', () => {
    renderHierarchy();
    dragRow('B', 'A2x', 26);

    expect(childrenOf('A2')).toEqual(['A2x', 'B']);
  });

  it('5: B -> A2x y26 x26 inserts B at depth of A children', () => {
    renderHierarchy();
    dragRow('B', 'A2x', 26, 26);

    expect(childrenOf('A')).toEqual(['A1', 'A2', 'B']);
  });

  it('6: C -> A2x y26 x5 inserts C at root after A', () => {
    renderHierarchy();
    dragRow('C', 'A2x', 26, 5);

    expect(childrenOf(null)).toEqual(['A', 'C', 'B']);
  });

  it('7: C -> B y14 parents C under B and highlights row B on dragOver', () => {
    renderHierarchy();
    const dataTransfer = makeDataTransfer();
    fireDragEvent('dragStart', getRow('C'), dataTransfer);
    const rowB = getRow('B');
    fireDragEvent('dragOver', rowB, dataTransfer, 14);

    expect(rowB.classList.contains('hierarchy-row-drop-target')).toBe(true);

    fireDragEvent('drop', rowB, dataTransfer, 14);
    expect(childrenOf('B')).toEqual(['C']);
  });

  it('8: A -> A1 y14 disallows self/descendant drop', () => {
    const { container } = renderHierarchy();
    const dataTransfer = makeDataTransfer();
    fireDragEvent('dragStart', getRow('A'), dataTransfer);
    const rowA1 = getRow('A1');
    fireDragEvent('dragOver', rowA1, dataTransfer, 14);

    expect(dataTransfer.dropEffect).toBe('none');
    expect(container.querySelector('.hierarchy-drop-line')).toBeNull();
    expect(container.querySelector('.hierarchy-row-drop-target')).toBeNull();

    fireDragEvent('drop', rowA1, dataTransfer, 14);
    expect(childrenOf(null)).toEqual(['A', 'B', 'C']);
    expect(childrenOf('A')).toEqual(['A1', 'A2']);
  });

  it('9: dragOver shows drop line with expected left offset and dragEnd removes it', () => {
    const { container } = renderHierarchy();
    const dataTransfer = makeDataTransfer();
    const rowC = getRow('C');
    fireDragEvent('dragStart', rowC, dataTransfer);

    fireDragEvent('dragOver', getRow('B'), dataTransfer, 2);
    const lines1 = container.querySelectorAll('.hierarchy-drop-line');
    expect(lines1).toHaveLength(1);
    expect((lines1[0] as HTMLElement).style.left).toBe('8px');

    fireDragEvent('dragOver', getRow('A2x'), dataTransfer, 26, 26);
    const lines2 = container.querySelectorAll('.hierarchy-drop-line');
    expect(lines2).toHaveLength(1);
    expect((lines2[0] as HTMLElement).style.left).toBe('24px');

    fireDragEvent('dragEnd', rowC, dataTransfer);
    expect(container.querySelector('.hierarchy-drop-line')).toBeNull();
  });

  it('10: while searching, dropping on a row parents to it regardless of y', () => {
    renderHierarchy();
    const searchInput = screen.getByPlaceholderText('Search name, #ID...');
    fireEvent.change(searchInput, { target: { value: 'B' } });

    const dataTransfer = makeDataTransfer();
    dataTransfer.setData('text/plain', JSON.stringify(['C']));
    const rowB = getRow('B');
    fireDragEvent('dragOver', rowB, dataTransfer, 2);
    fireDragEvent('drop', rowB, dataTransfer, 2);

    expect(childrenOf('B')).toEqual(['C']);
  });

  it('11: dragging a selected entity moves all selected entities', () => {
    renderHierarchy();
    act(() => useSceneStore.getState().setSelection(['B', 'A1']));
    dragRow('B', 'C', 26);

    expect(childrenOf(null)).toEqual(['A', 'C', 'A1', 'B']);
  });

  it('12: dropping after a collapsed parent inserts at root after it', () => {
    renderHierarchy();
    const rowA = getRow('A');
    fireEvent.click(within(rowA).getByTitle('Collapse children'));

    dragRow('C', 'A', 26);
    expect(childrenOf(null)).toEqual(['A', 'C', 'B']);
  });

  it('13: dropping A1 on .hierarchy-scrollbar moves it to the end of root', () => {
    const { scroller } = renderHierarchy();
    const dataTransfer = makeDataTransfer();
    fireDragEvent('dragStart', getRow('A1'), dataTransfer);
    fireDragEvent('dragOver', scroller, dataTransfer);
    fireDragEvent('drop', scroller, dataTransfer);

    expect(childrenOf(null)).toEqual(['A', 'B', 'C', 'A1']);
  });

  it('prevents default on dragEnter so a quick drop on a row is accepted', () => {
    renderHierarchy();
    expect(fireEvent.dragEnter(getRow('B'))).toBe(false);
  });
});

describe('sceneStore setParentEntities', () => {
  beforeEach(() => {
    useSceneStore.getState().loadScene(DRAG_DROP_XML);
  });

  it('14: setParentEntities(["C"], null, "A") reorders roots with sequential orders', () => {
    useSceneStore.getState().setParentEntities(['C'], null, 'A');

    expect(childrenOf(null)).toEqual(['C', 'A', 'B']);
    expect(getEntity('C')?.editorHierarchyOrder).toBe(0);
    expect(getEntity('A')?.editorHierarchyOrder).toBe(1);
    expect(getEntity('B')?.editorHierarchyOrder).toBe(2);
  });

  it('15: setParentEntities(["B"], null, "B") is a no-op and adds no history entry', () => {
    const initialHistoryLength = useSceneStore.getState().history.length;
    useSceneStore.getState().setParentEntities(['B'], null, 'B');

    expect(childrenOf(null)).toEqual(['A', 'B', 'C']);
    expect(useSceneStore.getState().history).toHaveLength(initialHistoryLength);
  });

  it('adds no history entry for a no-op move after a delete left a gap in the orders', () => {
    useSceneStore.getState().setSelection(['B']);
    useSceneStore.getState().deleteSelected();
    const historyLength = useSceneStore.getState().history.length;
    useSceneStore.getState().setParentEntities(['C'], null, null);

    expect(childrenOf(null)).toEqual(['A', 'C']);
    expect(useSceneStore.getState().history).toHaveLength(historyLength);
  });

  it('16: setParentEntities(["A1"], null, "A2") appends A1 to root when beforeUid is not a root', () => {
    useSceneStore.getState().setParentEntities(['A1'], null, 'A2');

    expect(childrenOf(null)).toEqual(['A', 'B', 'C', 'A1']);
  });

  it('17: setParentEntities(["A2"], "A", "A1") reorders within A and preserves positions', () => {
    useSceneStore.getState().setParentEntities(['A2'], 'A', 'A1');

    expect(childrenOf('A')).toEqual(['A2', 'A1']);
    const a2 = getEntity('A2');
    expect(a2?.position.x).toBe(20);
    expect(a2?.localPosition?.x).toBe(20);
    expect(getEntity('A2x')?.position.x).toBe(30);
  });

  it('18: order after 14 persists through serializeScene and loadScene', () => {
    useSceneStore.getState().setParentEntities(['C'], null, 'A');
    const xml = serializeScene(useSceneStore.getState().scene);
    useSceneStore.getState().loadScene(xml);

    expect(childrenOf(null)).toEqual(['C', 'A', 'B']);
  });
});
