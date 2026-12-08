import { describe, expect, it } from "vitest";
import { parseEntityTemplate, parseScene } from "../../io/parseScene";
import {
  applyPhysicsToEntity,
  createDefaultPhysics,
  findEntitiesWithInvalidCollision,
  resolveEntityTemplate,
} from "../entityTemplate";
import {
  createDefaultCompoundSubShape,
  createDefaultPolygonVertices,
  filterDiagnosticsForEdit,
  filterWarningsForEdit,
  getCollisionDiagnostics,
  isCollisionGeometryValid,
  MAX_COMPOUND_SUB_SHAPES,
  MAX_POLYGON_VERTICES,
  MIN_POLYGON_VERTICES,
  parseCollisionEnml,
  parseEntityPhysics,
  POLYGON_PRESETS,
  serializeCompoundEnml,
  serializePolygonEnml,
  validatePolygon,
} from "../collision";
import type {
  CollisionCompoundShape,
  CollisionDiagnostic,
  CollisionPolygonVertex,
  EntityInstance,
  EntityPhysicsConfig,
} from "../../types";

describe("parseCollisionEnml", () => {
  it("parses numeric vertex blocks", () => {
    expect(parseCollisionEnml("v0{x=-0.5;y=-1;}v1{x=0.5;y=-1;}")).toEqual([
      { name: "v0", values: { x: "-0.5", y: "-1" } },
      { name: "v1", values: { x: "0.5", y: "-1" } },
    ]);
  });

  it("keeps escaped quotes inside quoted values", () => {
    expect(parseCollisionEnml(String.raw`s{a="x\"y";b='p\'q';}`)).toEqual([
      { name: "s", values: { a: String.raw`x\"y`, b: String.raw`p\'q` } },
    ]);
  });

  it("keeps a trailing backslash before the closing quote", () => {
    expect(parseCollisionEnml(String.raw`s{a="C:\";}`)).toEqual([
      { name: "s", values: { a: "C:\\" } },
    ]);
  });

  it("parses unterminated strings with many backslashes in linear time", () => {
    // The previous pattern backtracked exponentially here (about 8 s at 30 repeats).
    const doubleQuoted = '"' + String.raw`\!`.repeat(30);
    const singleQuoted = "'" + String.raw`\&`.repeat(30);
    const start = performance.now();
    const blocks = parseCollisionEnml(
      `d{a=${doubleQuoted}}s{a=${singleQuoted}}`,
    );
    expect(performance.now() - start).toBeLessThan(500);
    expect(blocks).toEqual([
      { name: "d", values: { a: doubleQuoted } },
      { name: "s", values: { a: singleQuoted } },
    ]);
  });
});

describe("collision parsing and resolution", () => {
  it("parses complete XYZ box physics", () => {
    const template = parseEntityTemplate(
      "crate",
      `
      <Ethanon><Entity shape="1" static="1" sensor="0" bullet="1" fixedRotation="1"
        friction="0.8" density="1.5" restitution="0.2" gravityScale="0.5">
        <Scale x="2" y="3"/><Collision>
          <Position x="4" y="5" z="99"/><Size x="20" y="30" z="64"/>
        </Collision>
      </Entity></Ethanon>`,
    );

    expect(template.physics).toMatchObject({
      shape: 1,
      static: true,
      bullet: true,
      fixedRotation: true,
      friction: 0.8,
      density: 1.5,
      restitution: 0.2,
      gravityScale: 0.5,
      collision: {
        position: { x: 4, y: 5, z: 99 },
        size: { x: 20, y: 30, z: 64 },
      },
    });
  });

  it("parses polygon, compound material overrides, and revolute joints", () => {
    const polygon = parseEntityPhysics({
      shape: "3",
      Collision: {
        Position: { x: 0, y: 0, z: 0 },
        Size: { x: 64, y: 32, z: 16 },
        Polygon: `v0 { x = -1; y = -1; } v1 { x = 1; y = -1; } v2 { x = 0; y = 1; }`,
      },
    });
    expect(polygon.collision.polygon).toEqual([
      { name: "v0", x: -1, y: -1 },
      { name: "v1", x: 1, y: -1 },
      { name: "v2", x: 0, y: 1 },
    ]);

    const compound = parseEntityPhysics({
      shape: "4",
      friction: "0.7",
      density: "2",
      restitution: "0.1",
      Collision: {
        Position: { x: 0, y: 0, z: 0 },
        Size: { x: 80, y: 100, z: 20 },
        Compound: `
          torso { shape = box; posX = 0; posY = 0.2; sizeX = 1.6; sizeY = 1.2; angle = 0.5; friction = 0.4; }
          head { shape = circle; posX = 0; posY = -0.7; radius = 0.4; }
        `,
        Joints: `revoluteJoint_wheel {
          otherEntityName = wheel.ent; attachPointAX = 0.5; attachPointAY = -0.2;
          attachPointBX = -0.8; attachPointBY = 0; enableLimit = true;
          lowerAngle = -0.785; upperAngle = 0.785; enableMotor = false;
          motorSpeed = 2; maxMotorTorque = 100;
        } ignored { otherEntityName = no.ent; }`,
      },
    });
    expect(compound.collision.compound).toHaveLength(2);
    expect(compound.collision.compound[0]).toMatchObject({
      shape: "box",
      friction: 0.4,
      angle: 0.5,
    });
    expect(compound.collision.compound[1]).toMatchObject({
      shape: "circle",
      radius: 0.4,
    });
    expect(compound.collision.joints).toEqual([
      expect.objectContaining({
        name: "revoluteJoint_wheel",
        otherEntityName: "wheel.ent",
        enableLimit: true,
        maxMotorTorque: 100,
      }),
    ]);
  });

  it("uses external physics for FileName entities and inline physics otherwise", () => {
    const external = parseEntityTemplate(
      "crate",
      `
      <Ethanon><Entity shape="1"><Scale x="2" y="2"/><Collision><Position x="1" y="2" z="3"/><Size x="10" y="20" z="8"/></Collision></Entity></Ethanon>`,
    );
    const packedScene =
      parseScene(`<Ethanon><SceneProperties/><EntitiesInScene><Entity id="1">
      <EntityName>crate.ent</EntityName><Position x="0" y="0" z="0" angle="0"/>
      <Entity><FileName>crate.ent</FileName><Scale x="9" y="9"/><Collision><Position x="9" y="9" z="9"/><Size x="9" y="9" z="9"/></Collision></Entity>
    </Entity></EntitiesInScene></Ethanon>`);
    const inlineScene =
      parseScene(`<Ethanon><SceneProperties/><EntitiesInScene><Entity id="2">
      <EntityName>inline</EntityName><Position x="0" y="0" z="0" angle="0"/>
      <Entity shape="2"><Scale x="3" y="4"/><Collision><Position x="5" y="6" z="7"/><Size x="30" y="40" z="12"/></Collision></Entity>
    </Entity></EntitiesInScene></Ethanon>`);

    expect(
      resolveEntityTemplate(packedScene.entities[0], { crate: external })
        ?.physics?.collision.size,
    ).toEqual({ x: 10, y: 20, z: 8 });
    expect(
      resolveEntityTemplate(packedScene.entities[0], { crate: external })
        ?.scale,
    ).toEqual({ x: 2, y: 2 });
    expect(
      resolveEntityTemplate(inlineScene.entities[0], {})?.physics,
    ).toMatchObject({ shape: 2, collision: { size: { x: 30, y: 40 } } });
    expect(resolveEntityTemplate(inlineScene.entities[0], {})?.scale).toEqual({
      x: 3,
      y: 4,
    });
  });

  it("reports malformed shape data without throwing", () => {
    const physics = parseEntityPhysics({
      shape: "4",
      Collision: {
        Position: { x: 0, y: 0, z: 0 },
        Size: { x: 0, y: 20, z: 10 },
        Compound: "bad { shape = capsule; }",
      },
    });
    expect(physics.warnings).toEqual(
      expect.arrayContaining([
        "Collision.Size invalid",
        expect.stringContaining("unsupported"),
      ]),
    );
    expect(physics.collision.valid).toBe(false);
    expect(physics.collision.compound).toEqual([]);
  });

  it("marks missing Z data invalid instead of rendering a fallback plane", () => {
    const parsed = parseEntityPhysics({
      shape: 1,
      Collision: { Position: { x: 0, y: 0 }, Size: { x: 10, y: 10 } },
    });
    expect(parsed.collision).toMatchObject({
      valid: false,
      position: { x: 0, y: 0, z: 0 },
      size: { x: 10, y: 10, z: 0 },
    });
    expect(parsed.warnings).toEqual(
      expect.arrayContaining([
        "Collision.Position invalid",
        "Collision.Size invalid",
      ]),
    );
  });

  it('reports only "Collision tag missing" when shape != 0 and Collision tag is missing', () => {
    for (const shape of [1, 2, 3, 4]) {
      const parsed = parseEntityPhysics({ shape });
      expect(parsed.warnings).toEqual(["Collision tag missing"]);
      expect(parsed.collision.valid).toBe(false);
      expect(parsed.collision.position).toEqual({ x: 0, y: 0, z: 0 });
      expect(parsed.collision.size).toEqual({ x: 0, y: 0, z: 0 });
      expect(parsed.collision.polygon).toEqual([]);
      expect(parsed.collision.compound).toEqual([]);
    }
  });

  it('reports "Collision.Position tag missing" without inspecting x, y, z when Position tag is missing', () => {
    const parsed = parseEntityPhysics({
      shape: 1,
      Collision: { Size: { x: 10, y: 20, z: 30 } },
    });
    expect(parsed.warnings).toEqual(["Collision.Position tag missing"]);
    expect(parsed.collision.valid).toBe(false);
    expect(parsed.collision.position).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('reports "Collision.Position invalid" when position child coordinates are malformed', () => {
    const parsed = parseEntityPhysics({
      shape: 1,
      Collision: {
        Position: { x: "invalid", y: 0, z: 0 },
        Size: { x: 10, y: 20, z: 30 },
      },
    });
    expect(parsed.warnings).toEqual(["Collision.Position invalid"]);
    expect(parsed.collision.valid).toBe(false);
  });

  it('reports "Collision.Size tag missing" without inspecting x, y, z when Size tag is missing', () => {
    const parsed = parseEntityPhysics({
      shape: 1,
      Collision: { Position: { x: 0, y: 0, z: 0 } },
    });
    expect(parsed.warnings).toEqual(["Collision.Size tag missing"]);
    expect(parsed.collision.valid).toBe(false);
    expect(parsed.collision.size).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('reports "Collision.Size invalid" when size child dimension is malformed or non-positive', () => {
    const parsedZero = parseEntityPhysics({
      shape: 1,
      Collision: {
        Position: { x: 0, y: 0, z: 0 },
        Size: { x: 10, y: -5, z: 30 },
      },
    });
    expect(parsedZero.warnings).toEqual(["Collision.Size invalid"]);
    expect(parsedZero.collision.valid).toBe(false);
  });

  it("reports no warnings when shape is 0 without Collision tag", () => {
    const parsed = parseEntityPhysics({ shape: 0 });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.collision.valid).toBe(true);
  });

  it("accepts a clockwise convex polygon with eight sequential vertices", () => {
    const parsed = parseEntityPhysics({
      shape: 3,
      Collision: {
        Position: { x: 0, y: 0, z: 0 },
        Size: { x: 10, y: 10, z: 10 },
        Polygon: `
          v0 { x=-0.5; y=-1; } v1 { x=0.5; y=-1; }
          v2 { x=1; y=-0.5; } v3 { x=1; y=0.5; }
          v4 { x=0.5; y=1; } v5 { x=-0.5; y=1; }
          v6 { x=-1; y=0.5; } v7 { x=-1; y=-0.5; }
        `,
      },
    });
    expect(parsed.collision.valid).toBe(true);
    expect(parsed.collision.polygon).toHaveLength(8);
  });

  it("preserves parseable polygon vertices even when malformed, concave, or out of range", () => {
    const cases = [
      "v0 { x=-1; y=-1; } v1 { x=1; y=-1; } v2 { x=0; y=1; } v4 { x=0; y=0; }",
      "v0 { x=-2; y=-1; } v1 { x=1; y=-1; } v2 { x=0; y=1; }",
      "v0 { x=-1; y=-1; } v1 { x=0; y=0; } v2 { x=1; y=1; }",
      "v0 { x=-1; y=-1; } v1 { x=0; y=1; } v2 { x=1; y=-1; }",
    ];
    for (const Polygon of cases) {
      const parsed = parseEntityPhysics({
        shape: 3,
        Collision: {
          Position: { x: 0, y: 0, z: 0 },
          Size: { x: 10, y: 10, z: 10 },
          Polygon,
        },
      });
      expect(parsed.collision.polygon.length).toBeGreaterThanOrEqual(3);
      expect(parsed.collision.valid).toBe(false);
      expect(parsed.warnings.length).toBeGreaterThan(0);
      expect(parsed.diagnostics && parsed.diagnostics.length > 0).toBe(true);
    }
  });

  it("keeps compound children with parseable numeric values and reports invalid joints", () => {
    const parsed = parseEntityPhysics({
      shape: 4,
      Collision: {
        Position: { x: 0, y: 0, z: 0 },
        Size: { x: 10, y: 10, z: 10 },
        Compound: `
          good { shape=box; posX=0; posY=0; sizeX=1; sizeY=1; }
          outside { shape=box; posX=2; posY=0; sizeX=1; sizeY=1; }
          negative { shape=circle; posX=0; posY=0; radius=-0.4; }
        `,
        Joints:
          "revoluteJoint_bad { attachPointAX=2; enableLimit=true; lowerAngle=2; upperAngle=1; }",
      },
    });
    expect(parsed.collision.compound.map((item) => item.name)).toEqual([
      "good",
      "outside",
      "negative",
    ]);
    expect(parsed.collision.valid).toBe(false);
    expect(parsed.warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining("position"),
        expect.stringContaining("radius"),
        expect.stringContaining("anchors"),
        expect.stringContaining("lowerAngle"),
      ]),
    );
  });

  it("preserves raw ENML strings (Polygon, Compound, Joints) in inlineEntityData.Collision when updating physics", () => {
    const rawPolygon = "v0 { x=0; y=0; } v1 { x=1; y=1; }";
    const rawJoints = "revoluteJoint0 { attachPointAX=0; }";
    const entity: EntityInstance = {
      id: 1,
      entityName: "polyEntity",
      editorEntityName: "polyEntity",
      editorEntityUID: "poly-1",
      position: { x: 0, y: 0, z: 0 },
      angle: 0,
      spriteFrame: 0,
      hide: false,
      flipX: false,
      flipY: false,
      customData: [],
      inlineTemplate: {
        name: "polyEntity",
        physics: createDefaultPhysics(3),
      },
      inlineEntityData: {
        shape: "3",
        Collision: {
          Position: { x: "0", y: "0", z: "0" },
          Size: { x: "10", y: "10", z: "10" },
          Polygon: rawPolygon,
          Joints: rawJoints,
        },
      },
    };

    const nextPhysics = {
      ...createDefaultPhysics(3),
      friction: 0.5,
      collision: {
        valid: true,
        position: { x: 5, y: 5, z: 0 },
        size: { x: 20, y: 20, z: 20 },
        polygon: [
          { name: "v0", x: 0, y: 0 },
          { name: "v1", x: 1, y: 1 },
        ],
        compound: [],
        joints: [],
      },
      warnings: [],
    };

    const updated = applyPhysicsToEntity(entity, nextPhysics);
    const col = updated.inlineEntityData?.Collision as Record<string, unknown>;
    expect(col.Polygon).toBe(rawPolygon);
    expect(col.Joints).toBe(rawJoints);
    expect(typeof col.Polygon).toBe("string");
  });

  it("allows disabling collision on an entity unpacked from a template without fallback revival", () => {
    const template = parseEntityTemplate(
      "rock",
      `
      <Ethanon><Entity shape="1">
        <Collision><Position x="0" y="0" z="0"/><Size x="32" y="32" z="32"/></Collision>
      </Entity></Ethanon>`,
    );

    const entity: EntityInstance = {
      id: 2,
      entityName: "rock",
      editorEntityName: "rock_instance",
      editorEntityUID: "rock-1",
      position: { x: 0, y: 0, z: 0 },
      angle: 0,
      spriteFrame: 0,
      hide: false,
      flipX: false,
      flipY: false,
      customData: [],
      inlineTemplate: {
        name: "rock",
        physics: template.physics,
      },
      inlineEntityData: {
        shape: "1",
      },
    };

    const templates = { rock: template };

    // Disabling collision
    const disabled = applyPhysicsToEntity(entity, createDefaultPhysics(0));
    expect(disabled.inlineEntityData?.shape).toBe("0");
    expect(disabled.inlineEntityData?.Collision).toBeUndefined();

    // Resolving template must preserve shape 0 instead of reviving shape 1 from template
    const resolved = resolveEntityTemplate(disabled, templates);
    expect(resolved.physics?.shape).toBe(0);
  });

  describe("compound collision serialization and helpers", () => {
    it("has MAX_COMPOUND_SUB_SHAPES configured as 8", () => {
      expect(MAX_COMPOUND_SUB_SHAPES).toBe(8);
    });

    it("creates default compound sub-shapes with unique names and valid bounds", () => {
      const first = createDefaultCompoundSubShape([]);
      expect(first).toEqual({
        name: "sub_0",
        shape: "box",
        posX: 0,
        posY: 0,
        sizeX: 1,
        sizeY: 1,
        angle: 0,
      });

      const second = createDefaultCompoundSubShape([first], "circle");
      expect(second).toEqual({
        name: "sub_1",
        shape: "circle",
        posX: 0,
        posY: 0,
        radius: 0.5,
        angle: 0,
      });
    });

    it("serializes compound sub-shapes to ENML format and roundtrips through parseEntityPhysics", () => {
      const original: CollisionCompoundShape[] = [
        {
          name: "torso",
          shape: "box",
          posX: 0.1,
          posY: -0.2,
          sizeX: 1.5,
          sizeY: 0.8,
          angle: 0.785,
          friction: 0.4,
          density: 2.5,
          restitution: 0.1,
        },
        {
          name: "head",
          shape: "circle",
          posX: 0,
          posY: 0.6,
          radius: 0.35,
          angle: 0,
        },
      ];

      const enml = serializeCompoundEnml(original);
      expect(enml).toContain("torso {");
      expect(enml).toContain("shape = box;");
      expect(enml).toContain("sizeX = 1.5;");
      expect(enml).toContain("friction = 0.4;");
      expect(enml).toContain("head {");
      expect(enml).toContain("shape = circle;");
      expect(enml).toContain("radius = 0.35;");

      const parsed = parseEntityPhysics({
        shape: "4",
        Collision: {
          Position: { x: 0, y: 0, z: 0 },
          Size: { x: 50, y: 50, z: 50 },
          Compound: enml,
        },
      });

      expect(parsed.collision.compound).toHaveLength(2);
      expect(parsed.collision.compound[0]).toMatchObject({
        name: "torso",
        shape: "box",
        posX: 0.1,
        posY: -0.2,
        sizeX: 1.5,
        sizeY: 0.8,
        angle: 0.785,
        friction: 0.4,
        density: 2.5,
        restitution: 0.1,
      });
      expect(parsed.collision.compound[1]).toMatchObject({
        name: "head",
        shape: "circle",
        posX: 0,
        posY: 0.6,
        radius: 0.35,
        angle: 0,
      });
    });

    it("updates inlineEntityData.Collision.Compound when applying shape 4 physics", () => {
      const entity: EntityInstance = {
        id: 1,
        entityName: "custom_crate",
        editorEntityName: "custom_crate_1",
        editorEntityUID: "custom-1",
        position: { x: 0, y: 0, z: 0 },
        angle: 0,
        spriteFrame: 0,
        hide: false,
        flipX: false,
        flipY: false,
        customData: [],
      };

      const physics = createDefaultPhysics(4);
      expect(physics.collision.compound).toHaveLength(1);
      expect(physics.collision.compound[0].name).toBe("sub_0");

      const updated = applyPhysicsToEntity(entity, physics);
      const col = updated.inlineEntityData?.Collision as Record<
        string,
        unknown
      >;
      expect(col).toBeDefined();
      expect(typeof col.Compound).toBe("string");
      expect(col.Compound).toContain("sub_0 {");
      expect(col.Compound).toContain("shape = box;");
    });

    it("validates polygon constraints and serialization correctly", () => {
      expect(MIN_POLYGON_VERTICES).toBe(3);
      expect(MAX_POLYGON_VERTICES).toBe(8);

      const validTriangle = createDefaultPolygonVertices();
      const validResult = validatePolygon(validTriangle);
      expect(validResult.valid).toBe(true);
      expect(validResult.isConvex).toBe(true);
      expect(validResult.isClockwise).toBe(true);
      expect(validResult.errors).toHaveLength(0);

      // Serialize and round-trip through parseEntityPhysics
      const enml = serializePolygonEnml(validTriangle);
      expect(enml).toContain("v0 {");
      expect(enml).toContain("x = 0;");
      expect(enml).toContain("y = -1;");

      const parsed = parseEntityPhysics({
        shape: "3",
        Collision: {
          Position: { x: 0, y: 0, z: 0 },
          Size: { x: 64, y: 64, z: 32 },
          Polygon: enml,
        },
      });
      expect(parsed.collision.polygon).toHaveLength(3);
      expect(parsed.collision.polygon[0]).toEqual({ name: "v0", x: 0, y: -1 });

      // Counter-clockwise triangle
      const ccwTriangle: CollisionPolygonVertex[] = [
        { name: "v0", x: 0, y: -1 },
        { name: "v1", x: -1, y: 1 },
        { name: "v2", x: 1, y: 1 },
      ];
      const ccwResult = validatePolygon(ccwTriangle);
      expect(ccwResult.valid).toBe(false);
      expect(ccwResult.isClockwise).toBe(false);
      expect(ccwResult.errors).toContain(
        "Polygon vertices must use clockwise screen-space winding.",
      );

      // Less than 3 vertices
      const twoVerts = [
        { name: "v0", x: 0, y: 0 },
        { name: "v1", x: 1, y: 1 },
      ];
      const tooFewResult = validatePolygon(twoVerts);
      expect(tooFewResult.valid).toBe(false);

      // More than 8 vertices
      const nineVerts: CollisionPolygonVertex[] = Array.from(
        { length: 9 },
        (_, i) => ({
          name: `v${i}`,
          x: 0,
          y: 0,
        }),
      );
      const tooManyResult = validatePolygon(nineVerts);
      expect(tooManyResult.valid).toBe(false);

      // Verify all presets are valid
      for (const preset of POLYGON_PRESETS) {
        const res = validatePolygon(preset.vertices);
        expect(res.valid).toBe(true);
        expect(res.isConvex).toBe(true);
        expect(res.isClockwise).toBe(true);
      }

      // Concave polygon with overall clockwise winding:
      // (0, -1) -> (1, 0) -> (0.2, 0) [concave notch] -> (1, 1) -> (-1, 1)
      const concaveCw: CollisionPolygonVertex[] = [
        { name: "v0", x: 0, y: -1 },
        { name: "v1", x: 1, y: 0 },
        { name: "v2", x: 0.2, y: 0 },
        { name: "v3", x: 1, y: 1 },
        { name: "v4", x: -1, y: 1 },
      ];
      const concaveResult = validatePolygon(concaveCw);
      expect(concaveResult.valid).toBe(false);
      expect(concaveResult.isClockwise).toBe(true);
      expect(concaveResult.isConvex).toBe(false);
      expect(concaveResult.errors).toContain("Polygon must be convex.");
      expect(concaveResult.errors).not.toContain(
        "Polygon vertices must use clockwise screen-space winding.",
      );

      // Collinear vertices error deduplication:
      // A flat line polygon where multiple consecutive edges are collinear
      const multiCollinear: CollisionPolygonVertex[] = [
        { name: "v0", x: -0.8, y: 0 },
        { name: "v1", x: -0.4, y: 0 },
        { name: "v2", x: 0, y: 0 },
        { name: "v3", x: 0.4, y: 0 },
      ];
      const collinearResult = validatePolygon(multiCollinear);
      const collinearErrors = collinearResult.errors.filter(
        (e) =>
          e ===
          "Polygon must not contain three consecutive collinear vertices.",
      );
      expect(collinearErrors).toHaveLength(1);
    });

    it("updates inlineEntityData.Collision.Polygon when applying shape 3 physics with new vertices", () => {
      const entity: EntityInstance = {
        id: 2,
        entityName: "poly_rock",
        editorEntityName: "poly_rock_1",
        editorEntityUID: "poly-2",
        position: { x: 0, y: 0, z: 0 },
        angle: 0,
        spriteFrame: 0,
        hide: false,
        flipX: false,
        flipY: false,
        customData: [],
      };

      const physics = createDefaultPhysics(3);
      expect(physics.collision.polygon).toHaveLength(3);

      const updated = applyPhysicsToEntity(entity, physics);
      const col = updated.inlineEntityData?.Collision as Record<
        string,
        unknown
      >;
      expect(col).toBeDefined();
      expect(typeof col.Polygon).toBe("string");
      expect(col.Polygon).toContain("v0 {");
      expect(col.Polygon).toContain("v1 {");
      expect(col.Polygon).toContain("v2 {");
    });
  });
});

describe("collision validity after inspector edits", () => {
  const polygonScene = (
    polygon: string,
  ) => `<?xml version="1.0" encoding="utf-8"?>
<Ethanon>
  <SceneProperties lightIntensity="2" parallaxIntensity="0"><Ambient r="1" g="1" b="1" /><ZAxisDirection x="0" y="-1" /></SceneProperties>
  <EntitiesInScene>
    <Entity id="1" spriteFrame="0">
      <EntityName>rock</EntityName>
      <Position x="0" y="0" z="0" angle="0" />
      <Entity shape="3" static="1">
        <Collision><Position x="0" y="0" z="0" /><Size x="64" y="64" z="64" /><Polygon>${polygon}</Polygon></Collision>
      </Entity>
    </Entity>
  </EntitiesInScene>
</Ethanon>`;
  const CONVEX =
    "v0 { x = -0.5; y = -0.5; } v1 { x = 0.5; y = -0.5; } v2 { x = 0.5; y = 0.5; } v3 { x = -0.5; y = 0.5; }";
  const CONCAVE =
    "v0 { x = -0.5; y = -0.5; } v1 { x = 0; y = 0; } v2 { x = 0.5; y = -0.5; } v3 { x = 0.5; y = 0.5; } v4 { x = -0.5; y = 0.5; }";
  const concaveVertices = [
    { name: "v0", x: -0.5, y: -0.5 },
    { name: "v1", x: 0, y: 0 },
    { name: "v2", x: 0.5, y: -0.5 },
    { name: "v3", x: 0.5, y: 0.5 },
    { name: "v4", x: -0.5, y: 0.5 },
  ];
  const physicsOf = (entity: Parameters<typeof resolveEntityTemplate>[0]) =>
    resolveEntityTemplate(entity, {})!.physics!;

  it("keeps a convex polygon valid", () => {
    const entity = parseScene(polygonScene(CONVEX)).entities[0];
    const updated = applyPhysicsToEntity(entity, {
      ...physicsOf(entity),
      friction: 0.5,
    });
    expect(physicsOf(updated).collision.valid).toBe(true);
    expect(findEntitiesWithInvalidCollision([updated])).toEqual([]);
  });

  it("marks an entity invalid when an edit makes its polygon invalid", () => {
    const entity = parseScene(polygonScene(CONVEX)).entities[0];
    const physics = physicsOf(entity);
    const updated = applyPhysicsToEntity(entity, {
      ...physics,
      collision: {
        ...physics.collision,
        polygon: concaveVertices,
        valid: true,
      },
    });
    expect(physicsOf(updated).collision.valid).toBe(false);
    expect(findEntitiesWithInvalidCollision([updated])).toEqual([updated]);
  });

  it("stays invalid and keeps the raw polygon when a reloaded invalid entity gets another edit", () => {
    const entity = parseScene(polygonScene(CONCAVE)).entities[0];
    expect(physicsOf(entity).collision.valid).toBe(false);
    const updated = applyPhysicsToEntity(entity, {
      ...physicsOf(entity),
      friction: 0.5,
    });
    expect(physicsOf(updated).collision.valid).toBe(false);
    expect(
      (updated.inlineEntityData?.Collision as Record<string, unknown>).Polygon,
    ).toBe(CONCAVE);
  });

  it("accepts the default polygon and rejects an empty compound", () => {
    const entity = parseScene(polygonScene(CONVEX)).entities[0];
    const polygon = applyPhysicsToEntity(entity, createDefaultPhysics(3));
    expect(physicsOf(polygon).collision.valid).toBe(true);
    const compound = createDefaultPhysics(4);
    const empty = applyPhysicsToEntity(entity, {
      ...compound,
      collision: { ...compound.collision, compound: [] },
    });
    expect(physicsOf(empty).collision.valid).toBe(false);
  });

  it("does not report entities without inline collision", () => {
    const entity = parseScene(polygonScene(CONCAVE)).entities[0];
    expect(findEntitiesWithInvalidCollision([entity])).toEqual([entity]);
    expect(
      findEntitiesWithInvalidCollision([
        applyPhysicsToEntity(entity, createDefaultPhysics(0)),
      ]),
    ).toEqual([]);
    expect(
      findEntitiesWithInvalidCollision([
        { ...entity, inlineTemplate: undefined },
      ]),
    ).toEqual([]);
  });

  it("filters diagnostics and warnings correctly on shape transitions and edits", () => {
    const diagPoly: CollisionDiagnostic = {
      scope: "polygon",
      target: "Polygon",
      code: "POLYGON_NOT_CONVEX",
      message: "not convex",
    };
    const diagComp: CollisionDiagnostic = {
      scope: "compound",
      target: "Compound bad",
      code: "UNSUPPORTED_SHAPE_TYPE",
      message: "unsupported",
    };
    const diagPos: CollisionDiagnostic = {
      scope: "collision",
      target: "Collision.Position",
      code: "INVALID_POSITION",
      message: "invalid pos",
    };
    const diagSize: CollisionDiagnostic = {
      scope: "collision",
      target: "Collision.Size",
      code: "INVALID_SIZE",
      message: "invalid size",
    };
    const diagUnsupported: CollisionDiagnostic = {
      scope: "collision",
      target: "Collision",
      code: "UNSUPPORTED_SHAPE_VALUE",
      message: "unsupported shape",
    };

    const allDiags = [diagPoly, diagComp, diagPos, diagSize, diagUnsupported];
    const allWarnings = [
      "Polygon not convex",
      'Compound shape "bad" has unsupported type',
      "Collision.Position invalid",
      "Collision.Size invalid",
      'Unsupported collision shape value "5".',
    ];

    // Transition to Box (1) clears polygon, compound, and unsupported shape diagnostics
    const boxDiags = filterDiagnosticsForEdit(allDiags, {
      type: "shape",
      newShape: 1,
    });
    expect(boxDiags).toEqual([diagPos, diagSize]);
    const boxWarnings = filterWarningsForEdit(allWarnings, {
      type: "shape",
      newShape: 1,
    });
    expect(boxWarnings).toEqual([
      "Collision.Position invalid",
      "Collision.Size invalid",
    ]);

    // Transition to Circle (2) clears polygon, compound, and unsupported shape diagnostics
    const circleDiags = filterDiagnosticsForEdit(allDiags, {
      type: "shape",
      newShape: 2,
    });
    expect(circleDiags).toEqual([diagPos, diagSize]);
    const circleWarnings = filterWarningsForEdit(allWarnings, {
      type: "shape",
      newShape: 2,
    });
    expect(circleWarnings).toEqual([
      "Collision.Position invalid",
      "Collision.Size invalid",
    ]);

    // Transition to Polygon (3) clears compound and unsupported shape diagnostics, keeps polygon
    const polyDiags = filterDiagnosticsForEdit(allDiags, {
      type: "shape",
      newShape: 3,
    });
    expect(polyDiags).toEqual([diagPoly, diagPos, diagSize]);

    // Transition to Compound (4) clears polygon and unsupported shape diagnostics, keeps compound
    const compDiags = filterDiagnosticsForEdit(allDiags, {
      type: "shape",
      newShape: 4,
    });
    expect(compDiags).toEqual([diagComp, diagPos, diagSize]);

    // Edit Position only filters Collision.Position
    expect(filterDiagnosticsForEdit(allDiags, { type: "position" })).toEqual([
      diagPoly,
      diagComp,
      diagSize,
      diagUnsupported,
    ]);
    // Edit Size only filters Collision.Size
    expect(filterDiagnosticsForEdit(allDiags, { type: "size" })).toEqual([
      diagPoly,
      diagComp,
      diagPos,
      diagUnsupported,
    ]);

    // Generic Collision / TAG_MISSING is cleared by any geometry edit (position, size, polygon, compound, or non-zero shape)
    const diagCollisionMissing: CollisionDiagnostic = {
      scope: "collision",
      target: "Collision",
      code: "TAG_MISSING",
      message: "Collision tag missing",
    };
    const diagsWithMissingTag = [
      diagCollisionMissing,
      diagPos,
      diagSize,
      diagPoly,
      diagComp,
      diagUnsupported,
    ];
    const warningsWithMissingTag = [
      "Collision tag missing",
      "Collision.Position invalid",
      "Collision.Size invalid",
      "Polygon not convex",
      'Compound shape "bad" has unsupported type',
      'Unsupported collision shape value "5".',
      'Joint "arm" anchors must be within [-1, 1].',
    ];

    expect(
      filterDiagnosticsForEdit(diagsWithMissingTag, { type: "position" }),
    ).toEqual([diagSize, diagPoly, diagComp, diagUnsupported]);
    expect(
      filterWarningsForEdit(warningsWithMissingTag, { type: "position" }),
    ).toEqual([
      "Collision.Size invalid",
      "Polygon not convex",
      'Compound shape "bad" has unsupported type',
      'Unsupported collision shape value "5".',
      'Joint "arm" anchors must be within [-1, 1].',
    ]);

    expect(
      filterDiagnosticsForEdit(diagsWithMissingTag, { type: "size" }),
    ).toEqual([diagPos, diagPoly, diagComp, diagUnsupported]);
    expect(
      filterWarningsForEdit(warningsWithMissingTag, { type: "size" }),
    ).toEqual([
      "Collision.Position invalid",
      "Polygon not convex",
      'Compound shape "bad" has unsupported type',
      'Unsupported collision shape value "5".',
      'Joint "arm" anchors must be within [-1, 1].',
    ]);

    expect(
      filterDiagnosticsForEdit(diagsWithMissingTag, { type: "polygon" }),
    ).toEqual([diagPos, diagSize, diagComp, diagUnsupported]);
    expect(
      filterWarningsForEdit(warningsWithMissingTag, { type: "polygon" }),
    ).toEqual([
      "Collision.Position invalid",
      "Collision.Size invalid",
      'Compound shape "bad" has unsupported type',
      'Unsupported collision shape value "5".',
      'Joint "arm" anchors must be within [-1, 1].',
    ]);

    expect(
      filterDiagnosticsForEdit(diagsWithMissingTag, { type: "compound" }),
    ).toEqual([diagPos, diagSize, diagPoly, diagUnsupported]);
    expect(
      filterWarningsForEdit(warningsWithMissingTag, { type: "compound" }),
    ).toEqual([
      "Collision.Position invalid",
      "Collision.Size invalid",
      "Polygon not convex",
      'Unsupported collision shape value "5".',
      'Joint "arm" anchors must be within [-1, 1].',
    ]);

    for (const newShape of [1, 2, 3, 4] as const) {
      expect(
        filterDiagnosticsForEdit(diagsWithMissingTag, {
          type: "shape",
          newShape,
        }).some(
          (d) =>
            d.scope === "collision" &&
            d.target === "Collision" &&
            d.code === "TAG_MISSING",
        ),
      ).toBe(false);
      expect(
        filterWarningsForEdit(warningsWithMissingTag, {
          type: "shape",
          newShape,
        }),
      ).not.toContain("Collision tag missing");
    }

    // Shape 0 clears all collision diagnostics and collision/polygon/compound/unsupported warnings while keeping joint warning
    expect(
      filterDiagnosticsForEdit(diagsWithMissingTag, {
        type: "shape",
        newShape: 0,
      }),
    ).toEqual([]);
    expect(
      filterWarningsForEdit(warningsWithMissingTag, {
        type: "shape",
        newShape: 0,
      }),
    ).toEqual(['Joint "arm" anchors must be within [-1, 1].']);
  });

  it("correctly reports unsupported shape value as invalid and retains diagnostics", () => {
    const parsed = parseEntityPhysics({
      shape: "5",
      Collision: {
        Position: { x: 0, y: 0, z: 0 },
        Size: { x: 64, y: 64, z: 64 },
      },
    });

    expect(parsed.shape).toBe(0);
    expect(parsed.collision.valid).toBe(false);
    expect(parsed.diagnostics).toEqual([
      expect.objectContaining({
        scope: "collision",
        target: "Collision",
        code: "UNSUPPORTED_SHAPE_VALUE",
        rawValue: "5",
      }),
    ]);

    // getCollisionDiagnostics does not return early for shape 0 when diagnostics exist
    const diags = getCollisionDiagnostics(parsed);
    expect(diags).toHaveLength(1);
    expect(diags[0].code).toBe("UNSUPPORTED_SHAPE_VALUE");
    expect(diags[0].rawValue).toBe("5");

    // isCollisionGeometryValid returns false when diagnostics exist on shape 0
    expect(isCollisionGeometryValid(parsed)).toBe(false);

    // Normal shape 0 is valid and has no diagnostics
    const validShape0 = createDefaultPhysics(0);
    expect(getCollisionDiagnostics(validShape0)).toEqual([]);
    expect(isCollisionGeometryValid(validShape0)).toBe(true);

    // findEntitiesWithInvalidCollision marks unsupported shape as invalid
    const unsupportedEntity = parseScene(`<?xml version="1.0" encoding="utf-8"?>
<Ethanon>
  <SceneProperties lightIntensity="2" parallaxIntensity="0"><Ambient r="1" g="1" b="1" /><ZAxisDirection x="0" y="-1" /></SceneProperties>
  <EntitiesInScene>
    <Entity id="1">
      <EntityName>unsupported</EntityName>
      <Position x="0" y="0" z="0" angle="0"/>
      <Entity shape="5">
        <Collision><Position x="0" y="0" z="0"/><Size x="64" y="64" z="64"/></Collision>
      </Entity>
    </Entity>
  </EntitiesInScene>
</Ethanon>`).entities[0];

    expect(findEntitiesWithInvalidCollision([unsupportedEntity])).toEqual([
      unsupportedEntity,
    ]);
  });

  it("derives validity from diagnostics regardless of stale collision.valid boolean", () => {
    // 1. collision.valid = false, but geometry and diagnostics are valid -> valid
    const staleFalsePhysics: EntityPhysicsConfig = {
      ...createDefaultPhysics(1),
      collision: {
        ...createDefaultPhysics(1).collision,
        valid: false,
      },
      diagnostics: [],
    };
    expect(isCollisionGeometryValid(staleFalsePhysics)).toBe(true);

    const staleFalseEntity: EntityInstance = {
      id: 1,
      entityName: "stale_false",
      editorEntityUID: "stale-false-1",
      position: { x: 0, y: 0, z: 0 },
      angle: 0,
      spriteFrame: 0,
      hide: false,
      flipX: false,
      flipY: false,
      customData: [],
      inlineTemplate: { name: "stale_false", physics: staleFalsePhysics },
      inlineEntityData: { shape: "1" },
    };
    expect(findEntitiesWithInvalidCollision([staleFalseEntity])).toEqual([]);

    // 2. collision.valid = true, but geometry has invalid size -> invalid
    const staleTruePhysics: EntityPhysicsConfig = {
      ...createDefaultPhysics(1),
      collision: {
        ...createDefaultPhysics(1).collision,
        size: { x: 0, y: 64, z: 64 },
        valid: true,
      },
      diagnostics: [],
    };
    expect(isCollisionGeometryValid(staleTruePhysics)).toBe(false);

    const staleTrueEntity: EntityInstance = {
      ...staleFalseEntity,
      editorEntityUID: "stale-true-1",
      entityName: "stale_true",
      inlineTemplate: { name: "stale_true", physics: staleTruePhysics },
    };
    expect(findEntitiesWithInvalidCollision([staleTrueEntity])).toEqual([
      staleTrueEntity,
    ]);
  });

  it("clears INVALID_SIZE diagnostics when size becomes positive and finite", () => {
    const invalidSizePhysics: EntityPhysicsConfig = {
      shape: 1,
      static: false,
      sensor: false,
      bullet: false,
      fixedRotation: false,
      friction: 1,
      density: 1,
      restitution: 0,
      gravityScale: 1,
      collision: {
        valid: false,
        position: { x: 0, y: 0, z: 0 },
        size: { x: 0, y: 0, z: 0 },
        polygon: [],
        compound: [],
        joints: [],
      },
      diagnostics: [
        {
          scope: "collision",
          target: "Collision.Size",
          code: "INVALID_SIZE",
          message:
            "dimensions must be positive and finite (fallback box cannot be rendered)",
        },
      ],
      warnings: ["Collision.Size invalid"],
    };

    // 1. With size 0, it is invalid and reports INVALID_SIZE
    expect(isCollisionGeometryValid(invalidSizePhysics)).toBe(false);
    expect(getCollisionDiagnostics(invalidSizePhysics)).toEqual([
      expect.objectContaining({
        code: "INVALID_SIZE",
        target: "Collision.Size",
      }),
    ]);

    // 2. Simply changing numeric size values while keeping the diagnostic leaves collision invalid
    const sizeUpdatedPhysics = {
      ...invalidSizePhysics,
      collision: {
        ...invalidSizePhysics.collision,
        size: { x: 64, y: 64, z: 64 },
      },
    };

    expect(isCollisionGeometryValid(sizeUpdatedPhysics)).toBe(false);
    expect(getCollisionDiagnostics(sizeUpdatedPhysics)).toEqual([
      expect.objectContaining({
        code: "INVALID_SIZE",
        target: "Collision.Size",
      }),
    ]);

    // 3. After filterDiagnosticsForEdit({ type: "size" }), geometry becomes valid
    const filteredDiagnostics = filterDiagnosticsForEdit(
      sizeUpdatedPhysics.diagnostics,
      { type: "size" },
    );
    const fixedPhysics = {
      ...sizeUpdatedPhysics,
      diagnostics: filteredDiagnostics,
    };

    expect(isCollisionGeometryValid(fixedPhysics)).toBe(true);
    expect(getCollisionDiagnostics(fixedPhysics)).toEqual([]);
  });

  it("retains TAG_MISSING for missing Collision.Position despite fallback {0,0,0}", () => {
    const parsed = parseEntityPhysics({
      shape: "1",
      Collision: {
        Size: { x: 64, y: 64, z: 64 },
      },
    });

    expect(parsed.collision.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(parsed.collision.valid).toBe(false);

    const diags = getCollisionDiagnostics(parsed);
    expect(diags).toEqual([
      expect.objectContaining({
        scope: "collision",
        target: "Collision.Position",
        code: "TAG_MISSING",
      }),
    ]);
    expect(isCollisionGeometryValid(parsed)).toBe(false);
  });

  it("retains INVALID_POSITION for malformed Collision.Position and restores validity after explicit edit", () => {
    const parsed = parseEntityPhysics({
      shape: "1",
      Collision: {
        Position: { x: "invalid", y: 0, z: 0 },
        Size: { x: 64, y: 64, z: 64 },
      },
    });

    expect(parsed.collision.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(parsed.collision.valid).toBe(false);

    // Diagnostics retained and geometry invalid
    const diags = getCollisionDiagnostics(parsed);
    expect(diags).toEqual([
      expect.objectContaining({
        scope: "collision",
        target: "Collision.Position",
        code: "INVALID_POSITION",
      }),
    ]);
    expect(isCollisionGeometryValid(parsed)).toBe(false);

    // Explicit edit filters diagnostic and restores validity
    const remainingDiags = filterDiagnosticsForEdit(parsed.diagnostics, {
      type: "position",
    });
    const editedPhysics: EntityPhysicsConfig = {
      ...parsed,
      collision: {
        ...parsed.collision,
        position: { x: 10, y: 20, z: 0 },
      },
      diagnostics: remainingDiags,
    };

    expect(isCollisionGeometryValid(editedPhysics)).toBe(true);
    expect(getCollisionDiagnostics(editedPhysics)).toEqual([]);
  });

  it("drops irrelevant polygon/compound diagnostics during shape transitions", () => {
    const polygonDiagsPhysics: EntityPhysicsConfig = {
      shape: 1, // Box shape
      static: false,
      sensor: false,
      bullet: false,
      fixedRotation: false,
      friction: 1,
      density: 1,
      restitution: 0,
      gravityScale: 1,
      collision: {
        valid: false,
        position: { x: 0, y: 0, z: 0 },
        size: { x: 64, y: 64, z: 64 },
        polygon: [],
        compound: [],
        joints: [],
      },
      diagnostics: [
        {
          scope: "polygon",
          target: "Polygon",
          code: "POLYGON_VERTEX_COUNT",
          message: "must contain 3 to 8 sequential vertices",
        },
        {
          scope: "compound",
          target: "Compound",
          code: "COMPOUND_EMPTY",
          message: "must contain at least 1 child shape",
        },
      ],
      warnings: [],
    };

    // For shape 1 (Box), polygon and compound diagnostics are dropped
    expect(getCollisionDiagnostics(polygonDiagsPhysics)).toEqual([]);
    expect(isCollisionGeometryValid(polygonDiagsPhysics)).toBe(true);

    // For shape 3 (Polygon), compound diagnostics are dropped, but polygon diagnostics remain
    const shape3Physics: EntityPhysicsConfig = {
      ...polygonDiagsPhysics,
      shape: 3,
      collision: {
        ...polygonDiagsPhysics.collision,
        polygon: createDefaultPolygonVertices(),
      },
    };
    const shape3Diags = getCollisionDiagnostics(shape3Physics);
    expect(shape3Diags).toEqual([
      expect.objectContaining({
        scope: "polygon",
        code: "POLYGON_VERTEX_COUNT",
      }),
    ]);
    expect(
      shape3Diags.some((d) => d.scope === "compound"),
    ).toBe(false);

    // For shape 4 (Compound), polygon diagnostics are dropped, but compound diagnostics remain
    const shape4Physics: EntityPhysicsConfig = {
      ...polygonDiagsPhysics,
      shape: 4,
      collision: {
        ...polygonDiagsPhysics.collision,
        compound: [createDefaultCompoundSubShape([])],
      },
    };
    const shape4Diags = getCollisionDiagnostics(shape4Physics);
    expect(shape4Diags).toEqual([
      expect.objectContaining({
        scope: "compound",
        code: "COMPOUND_EMPTY",
      }),
    ]);
    expect(
      shape4Diags.some((d) => d.scope === "polygon"),
    ).toBe(false);
  });

  describe("applyPhysicsToEntity geometry cleanup on shape changes", () => {
    const RAW_POLYGON = "/* custom comment */ v0 { x = -0.5; y = -0.5; } v1 { x = 0.5; y = -0.5; } v2 { x = 0.5; y = 0.5; } v3 { x = -0.5; y = 0.5; }";
    const RAW_COMPOUND = "/* custom comment */ sub0 { shape = box; posX = 0; posY = 0; sizeX = 1; sizeY = 1; }";

    const createPolygonEntity = (): EntityInstance => ({
      id: 1,
      entityName: "polyEntity",
      editorEntityName: "polyEntity",
      editorEntityUID: "poly-1",
      position: { x: 0, y: 0, z: 0 },
      angle: 0,
      spriteFrame: 0,
      hide: false,
      flipX: false,
      flipY: false,
      customData: [],
      inlineTemplate: {
        name: "polyEntity",
        physics: {
          ...createDefaultPhysics(3),
          collision: {
            ...createDefaultPhysics(3).collision,
            polygon: [
              { name: "v0", x: -0.5, y: -0.5 },
              { name: "v1", x: 0.5, y: -0.5 },
              { name: "v2", x: 0.5, y: 0.5 },
              { name: "v3", x: -0.5, y: 0.5 },
            ],
          },
        },
      },
      inlineEntityData: {
        shape: "3",
        Collision: {
          Position: { x: "0", y: "0", z: "0" },
          Size: { x: "64", y: "64", z: "64" },
          Polygon: RAW_POLYGON,
        },
      },
    });

    const createCompoundEntity = (): EntityInstance => ({
      id: 2,
      entityName: "compEntity",
      editorEntityName: "compEntity",
      editorEntityUID: "comp-1",
      position: { x: 0, y: 0, z: 0 },
      angle: 0,
      spriteFrame: 0,
      hide: false,
      flipX: false,
      flipY: false,
      customData: [],
      inlineTemplate: {
        name: "compEntity",
        physics: {
          ...createDefaultPhysics(4),
          collision: {
            ...createDefaultPhysics(4).collision,
            compound: [{ name: "sub0", shape: "box", posX: 0, posY: 0, sizeX: 1, sizeY: 1 }],
          },
        },
      },
      inlineEntityData: {
        shape: "4",
        Collision: {
          Position: { x: "0", y: "0", z: "0" },
          Size: { x: "64", y: "64", z: "64" },
          Compound: RAW_COMPOUND,
        },
      },
    });

    it("removes Collision.Polygon when changing Polygon to Box (1) or Circle (2)", () => {
      const polyEntity = createPolygonEntity();
      const currentPhysics = polyEntity.inlineTemplate!.physics!;

      // Polygon -> Box
      const toBox = applyPhysicsToEntity(polyEntity, {
        ...currentPhysics,
        shape: 1,
      });
      const boxCollision = toBox.inlineEntityData?.Collision as Record<string, unknown>;
      expect(toBox.inlineEntityData?.shape).toBe("1");
      expect(boxCollision).toBeDefined();
      expect(boxCollision.Polygon).toBeUndefined();
      expect(boxCollision.Compound).toBeUndefined();
      expect(boxCollision.Position).toBeDefined();
      expect(boxCollision.Size).toBeDefined();
      // In-memory model preserves polygon for session switching
      expect(toBox.inlineTemplate?.physics?.collision.polygon).toHaveLength(4);

      // Polygon -> Circle
      const toCircle = applyPhysicsToEntity(polyEntity, {
        ...currentPhysics,
        shape: 2,
      });
      const circleCollision = toCircle.inlineEntityData?.Collision as Record<string, unknown>;
      expect(toCircle.inlineEntityData?.shape).toBe("2");
      expect(circleCollision).toBeDefined();
      expect(circleCollision.Polygon).toBeUndefined();
      expect(circleCollision.Compound).toBeUndefined();
      expect(toCircle.inlineTemplate?.physics?.collision.polygon).toHaveLength(4);
    });

    it("removes Collision.Compound when changing Compound to Box (1) or Circle (2)", () => {
      const compEntity = createCompoundEntity();
      const currentPhysics = compEntity.inlineTemplate!.physics!;

      // Compound -> Box
      const toBox = applyPhysicsToEntity(compEntity, {
        ...currentPhysics,
        shape: 1,
      });
      const boxCollision = toBox.inlineEntityData?.Collision as Record<string, unknown>;
      expect(toBox.inlineEntityData?.shape).toBe("1");
      expect(boxCollision).toBeDefined();
      expect(boxCollision.Compound).toBeUndefined();
      expect(boxCollision.Polygon).toBeUndefined();
      expect(toBox.inlineTemplate?.physics?.collision.compound).toHaveLength(1);

      // Compound -> Circle
      const toCircle = applyPhysicsToEntity(compEntity, {
        ...currentPhysics,
        shape: 2,
      });
      const circleCollision = toCircle.inlineEntityData?.Collision as Record<string, unknown>;
      expect(toCircle.inlineEntityData?.shape).toBe("2");
      expect(circleCollision).toBeDefined();
      expect(circleCollision.Compound).toBeUndefined();
      expect(circleCollision.Polygon).toBeUndefined();
      expect(toCircle.inlineTemplate?.physics?.collision.compound).toHaveLength(1);
    });

    it("leaves only Compound when changing Polygon to Compound", () => {
      const polyEntity = createPolygonEntity();
      const currentPhysics = polyEntity.inlineTemplate!.physics!;
      const nextPhysics: EntityPhysicsConfig = {
        ...currentPhysics,
        shape: 4,
        collision: {
          ...currentPhysics.collision,
          compound: [{ name: "sub0", shape: "box", posX: 0, posY: 0, sizeX: 1, sizeY: 1 }],
        },
      };

      const updated = applyPhysicsToEntity(polyEntity, nextPhysics, { forceSerializeCompound: true });
      const collision = updated.inlineEntityData?.Collision as Record<string, unknown>;
      expect(updated.inlineEntityData?.shape).toBe("4");
      expect(collision.Polygon).toBeUndefined();
      expect(collision.Compound).toBeDefined();
      expect(typeof collision.Compound).toBe("string");
    });

    it("leaves only Polygon when changing Compound to Polygon", () => {
      const compEntity = createCompoundEntity();
      const currentPhysics = compEntity.inlineTemplate!.physics!;
      const nextPhysics: EntityPhysicsConfig = {
        ...currentPhysics,
        shape: 3,
        collision: {
          ...currentPhysics.collision,
          polygon: createDefaultPolygonVertices(),
        },
      };

      const updated = applyPhysicsToEntity(compEntity, nextPhysics, { forceSerializePolygon: true });
      const collision = updated.inlineEntityData?.Collision as Record<string, unknown>;
      expect(updated.inlineEntityData?.shape).toBe("3");
      expect(collision.Compound).toBeUndefined();
      expect(collision.Polygon).toBeDefined();
      expect(typeof collision.Polygon).toBe("string");
    });

    it("preserves verbatim raw ENML of active geometry when editing unrelated properties (friction/position)", () => {
      const polyEntity = createPolygonEntity();
      const polyPhysics = polyEntity.inlineTemplate!.physics!;
      const editedPoly = applyPhysicsToEntity(polyEntity, {
        ...polyPhysics,
        friction: 0.25,
        collision: {
          ...polyPhysics.collision,
          position: { x: 10, y: 20, z: 5 },
        },
      });
      const polyCol = editedPoly.inlineEntityData?.Collision as Record<string, unknown>;
      expect(polyCol.Polygon).toBe(RAW_POLYGON);
      expect((polyCol.Position as Record<string, unknown>).x).toBe("10");
      expect(editedPoly.inlineEntityData?.friction).toBe("0.25");
      expect(polyCol.Compound).toBeUndefined();

      const compEntity = createCompoundEntity();
      const compPhysics = compEntity.inlineTemplate!.physics!;
      const editedComp = applyPhysicsToEntity(compEntity, {
        ...compPhysics,
        friction: 0.75,
        collision: {
          ...compPhysics.collision,
          position: { x: -5, y: 15, z: 0 },
        },
      });
      const compCol = editedComp.inlineEntityData?.Collision as Record<string, unknown>;
      expect(compCol.Compound).toBe(RAW_COMPOUND);
      expect((compCol.Position as Record<string, unknown>).x).toBe("-5");
      expect(editedComp.inlineEntityData?.friction).toBe("0.75");
      expect(compCol.Polygon).toBeUndefined();
    });

    it("removes entire Collision block when shape is 0 (None)", () => {
      const polyEntity = createPolygonEntity();
      const toNone = applyPhysicsToEntity(polyEntity, createDefaultPhysics(0));
      expect(toNone.inlineEntityData?.shape).toBe("0");
      expect(toNone.inlineEntityData?.Collision).toBeUndefined();

      const compEntity = createCompoundEntity();
      const compToNone = applyPhysicsToEntity(compEntity, createDefaultPhysics(0));
      expect(compToNone.inlineEntityData?.shape).toBe("0");
      expect(compToNone.inlineEntityData?.Collision).toBeUndefined();
    });
  });
});
