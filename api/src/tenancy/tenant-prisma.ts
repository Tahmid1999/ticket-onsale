import type { PrismaClient } from '@prisma/client';
import { tenantContext } from './tenant-context';

const DIRECT = new Set([
  'Venue',
  'Show',
  'Order',
  'Member',
  'Invite',
  'AuditLog',
  'LedgerEntry',
  'DoorCode',
  'DoorDevice',
  'DoorScan',
]);
const VIA_SHOW = new Set(['Seat', 'Hold']);
const VIA_ORDER = new Set(['OrderLine', 'Ticket']);

const FILTERED = new Set([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
]);

type Args = Record<string, unknown>;

// Prisma's per-model argument types do not fit one generic shape, so args are handled as loose objects.
function withData(data: unknown, workspaceId: string): unknown {
  const stamp = (d: unknown) => ({ ...(d as object), workspaceId });
  return Array.isArray(data) ? data.map(stamp) : stamp(data);
}

// AND keeps a caller's own show/order filter (a spread would replace it); unique keys stay top level.
function scoped(where: unknown, filter: Args): Args {
  const w = (where ?? {}) as Args;
  const and = w.AND === undefined ? [] : [w.AND].flat();
  return { ...w, AND: [...and, filter] };
}

type Thenable = { then: (...a: unknown[]) => unknown };

// Prisma runs a query only when it is awaited, which can be outside the tenantContext.run() that created it.
// Pin the store at call time so the query hook still sees it.
function pinContext<T extends object>(extended: T): T {
  return new Proxy(extended, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof prop !== 'string' || prop.startsWith('$')) {
        return typeof value === 'function'
          ? (value as (...a: unknown[]) => unknown).bind(target)
          : value;
      }
      if (typeof value !== 'object' || value === null) return value;
      return new Proxy(value, {
        get(delegate, op) {
          const fn: unknown = Reflect.get(delegate, op);
          if (typeof fn !== 'function') return fn;
          return (...args: unknown[]) => {
            const store = tenantContext.getStore();
            const promise = (fn as (...a: unknown[]) => Thenable).apply(
              delegate,
              args,
            );
            if (!store) return promise;
            const then = promise.then.bind(promise);
            promise.then = (...cb) =>
              tenantContext.run(store, () => then(...cb));
            return promise;
          };
        },
      });
    },
  });
}

export function tenantExtension(client: PrismaClient) {
  const extended = client.$extends({
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          const store = tenantContext.getStore();
          if (!store) throw new Error('no_tenant');
          const { workspaceId } = store;
          const a = args as Args;
          const direct = DIRECT.has(model);

          let filter: Args | null = null;
          if (direct) filter = { workspaceId };
          else if (model === 'Workspace') filter = { id: workspaceId };
          else if (VIA_SHOW.has(model)) filter = { show: { workspaceId } };
          else if (VIA_ORDER.has(model)) filter = { order: { workspaceId } };
          else throw new Error('no_tenant');

          if (model === 'Workspace' && operation.startsWith('create')) {
            throw new Error('no_tenant');
          }

          if (FILTERED.has(operation)) {
            a.where = scoped(a.where, filter);
          } else if (direct && operation === 'create') {
            a.data = withData(a.data, workspaceId);
          } else if (
            direct &&
            (operation === 'createMany' || operation === 'createManyAndReturn')
          ) {
            a.data = withData(a.data, workspaceId);
          } else if (operation === 'upsert') {
            a.where = scoped(a.where, filter);
            if (direct) a.create = withData(a.create, workspaceId);
          }
          return query(a);
        },
      },
    },
  });
  return pinContext(extended);
}
