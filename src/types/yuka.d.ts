/**
 * Minimal type declarations for the parts of Yuka 0.7.8 (MIT, https://github.com/Mugen87/yuka) used by the 3D island
 * crowd (src/components/game3d/crowd.ts). Yuka ships no TypeScript types.
 */
declare module "yuka" {
  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    copy(v: Vector3): this;
    length(): number;
    distanceTo(v: Vector3): number;
  }

  export class GameEntity {
    position: Vector3;
    boundingRadius: number;
    neighborhoodRadius: number;
    updateNeighborhood: boolean;
  }

  export class SteeringBehavior {
    active: boolean;
    weight: number;
  }

  export class SteeringManager {
    add(behavior: SteeringBehavior): this;
    remove(behavior: SteeringBehavior): this;
    clear(): this;
  }

  export class MovingEntity extends GameEntity {
    velocity: Vector3;
    maxSpeed: number;
    getSpeed(): number;
  }

  export class Vehicle extends MovingEntity {
    mass: number;
    maxForce: number;
    steering: SteeringManager;
  }

  export class EntityManager {
    add(entity: GameEntity): this;
    remove(entity: GameEntity): this;
    clear(): this;
    update(delta: number): this;
  }

  export class Path {
    loop: boolean;
    add(waypoint: Vector3): this;
    clear(): this;
    current(): Vector3;
    finished(): boolean;
    advance(): this;
  }

  export class FollowPathBehavior extends SteeringBehavior {
    path: Path;
    nextWaypointDistance: number;
    constructor(path?: Path, nextWaypointDistance?: number);
  }

  export class OnPathBehavior extends SteeringBehavior {
    path: Path;
    radius: number;
    predictionFactor: number;
    constructor(path?: Path, radius?: number, predictionFactor?: number);
  }

  export class SeparationBehavior extends SteeringBehavior {}

  export class Node {
    index: number;
    constructor(index?: number);
  }

  export class NavNode extends Node {
    position: Vector3;
    constructor(index?: number, position?: Vector3);
  }

  export class Edge {
    from: number;
    to: number;
    cost: number;
    constructor(from?: number, to?: number, cost?: number);
  }

  export class NavEdge extends Edge {}

  export class Graph {
    digraph: boolean;
    addNode(node: Node): this;
    addEdge(edge: Edge): this;
    getNode(index: number): NavNode;
    getNodeCount(): number;
  }

  export class AStar {
    found: boolean;
    constructor(graph?: Graph, source?: number, target?: number);
    search(): this;
    getPath(): number[];
  }
}
