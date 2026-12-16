/**
 * Island crowd with Yuka (MIT): the dirt paths become a navigation graph; every walking pirate is a Yuka Vehicle that
 * plans an A* route to a random destination (pier, tavern, keep, training grounds, shipyard …), follows it with
 * path-following + separation steering so pirates don't walk through each other, idles a moment on arrival and
 * picks the next errand.
 */
import { AStar, EntityManager, FollowPathBehavior, Graph, NavEdge, NavNode, OnPathBehavior, Path, SeparationBehavior, Vector3 as YVec3, Vehicle } from "yuka";

export interface CrowdAgent {
  vehicle: Vehicle;
  follow: FollowPathBehavior;
  onPath: OnPathBehavior;
  /** Seconds left idling at the current destination (0 while walking). */
  idle: number;
  node: number;
  waypoints: number;
}

/** Builds an undirected graph from polylines, splitting segments where another line's vertex lies on them. */
export function pathGraph(lines: readonly (readonly [number, number])[][]) {
  const pts: [number, number][] = [];
  const indexOf = (x: number, z: number) => {
    const i = pts.findIndex(([px, pz]) => Math.hypot(px - x, pz - z) < 0.5);
    if (i >= 0) return i;
    pts.push([x, z]);
    return pts.length - 1;
  };
  for (const line of lines) for (const [x, z] of line) indexOf(x, z);
  const graph = new Graph();
  graph.digraph = false;
  pts.forEach(([x, z], i) => graph.addNode(new NavNode(i, new YVec3(x, 0, z))));
  const seen = new Set<string>();
  for (const line of lines)
    for (let s = 0; s + 1 < line.length; s++) {
      const [ax, az] = line[s]!;
      const [bx, bz] = line[s + 1]!;
      const len2 = (bx - ax) ** 2 + (bz - az) ** 2;
      // every known vertex that lies on this segment, in order
      const on = pts
        .map(([x, z], i) => ({ i, t: ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2, d: Math.abs((bx - ax) * (az - z) - (ax - x) * (bz - az)) / Math.sqrt(len2) }))
        .filter((p) => p.t >= -1e-6 && p.t <= 1 + 1e-6 && p.d < 0.3)
        .sort((p, q) => p.t - q.t);
      for (let k = 0; k + 1 < on.length; k++) {
        const a = on[k]!.i;
        const b = on[k + 1]!.i;
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (a === b || seen.has(key)) continue;
        seen.add(key);
        const [x0, z0] = pts[a]!;
        const [x1, z1] = pts[b]!;
        graph.addEdge(new NavEdge(a, b, Math.hypot(x1 - x0, z1 - z0)));
      }
    }
  const degree = new Map<number, number>();
  for (const key of seen) for (const n of key.split("-").map(Number)) degree.set(n, (degree.get(n) ?? 0) + 1);
  // dead ends are the interesting places (pier, tavern, keep, shipyard, training grounds …)
  const destinations = pts.map((_, i) => i).filter((i) => (degree.get(i) ?? 0) === 1);
  return { graph, points: pts, destinations };
}

export class Crowd {
  readonly manager = new EntityManager();
  readonly agents: CrowdAgent[] = [];
  private readonly graph: Graph;
  private readonly destinations: number[];
  private readonly rand: () => number;

  constructor(lines: readonly (readonly [number, number])[][], rand: () => number) {
    const g = pathGraph(lines);
    this.graph = g.graph;
    this.destinations = g.destinations.length ? g.destinations : g.points.map((_, i) => i);
    this.rand = rand;
  }

  spawn(): CrowdAgent {
    const vehicle = new Vehicle();
    vehicle.maxSpeed = 1.1 + this.rand() * 0.5;
    vehicle.maxForce = 6;
    vehicle.mass = 1;
    vehicle.boundingRadius = 0.35;
    vehicle.updateNeighborhood = true;
    vehicle.neighborhoodRadius = 1.4;
    const start = Math.floor(this.rand() * this.graph.getNodeCount());
    vehicle.position.copy(this.graph.getNode(start).position);
    const follow = new FollowPathBehavior(new Path(), 0.6);
    const onPath = new OnPathBehavior(follow.path, 0.35, 0.6);
    onPath.weight = 0.6;
    const separation = new SeparationBehavior();
    separation.weight = 1.4;
    vehicle.steering.add(follow).add(onPath).add(separation);
    this.manager.add(vehicle);
    const agent: CrowdAgent = { vehicle, follow, onPath, idle: 0.2 + this.rand() * 2, node: start, waypoints: 0 };
    this.agents.push(agent);
    return agent;
  }

  private plan(agent: CrowdAgent) {
    let target = agent.node;
    for (let tries = 0; tries < 6 && target === agent.node; tries++) target = this.destinations[Math.floor(this.rand() * this.destinations.length)]!;
    const astar = new AStar(this.graph, agent.node, target);
    astar.search();
    const route = astar.found ? astar.getPath() : [];
    const path = new Path();
    for (const n of route.slice(1)) {
      const p = this.graph.getNode(n).position;
      // walk a little to one side of the path's centre line, like people do
      path.add(new YVec3(p.x + (this.rand() - 0.5) * 0.8, 0, p.z + (this.rand() - 0.5) * 0.8));
    }
    agent.follow.path = path;
    agent.onPath.path = path;
    agent.waypoints = Math.max(0, route.length - 1);
    agent.node = target;
  }

  update(dt: number) {
    for (const agent of this.agents) {
      const { follow, onPath } = agent;
      if (agent.idle > 0) {
        agent.idle -= dt;
        follow.active = false;
        onPath.active = false;
        agent.vehicle.velocity.set(0, 0, 0);
        if (agent.idle <= 0) {
          this.plan(agent);
          follow.active = true;
          onPath.active = true;
        }
        continue;
      }
      const arrived = agent.waypoints === 0 || (follow.path.finished() && agent.vehicle.position.distanceTo(follow.path.current()) < 0.8);
      if (arrived) agent.idle = 1.5 + this.rand() * 4;
    }
    this.manager.update(dt);
  }
}
