/** A trimmed Lua API reference for the tests, in the generator's JSON shape. */

/** Entries in the shape of a generated globals.json, trimmed to the fields the check reads plus a few others. */
export function fn(name: string, counts: Array<number | null>, opts: { uncertain?: boolean; destroys?: boolean | null } = {}) {
  return {
    lua_name: name,
    cpp_function: `DirectorManager::${name}`,
    scope: "screenplay",
    function_found: true,
    signature: {
      signatures: counts.map((count) => ({ count, arguments: [], uncertain: count === null, notes: [] })),
      arguments_uncertain: opts.uncertain ?? false,
      notes: [],
    },
    safety: { destroys_database_rows: opts.destroys ?? false, evaluated: true },
  };
}

export const GLOBALS = [
  fn("spawnMobile", [8, 9]),
  fn("getCreatureObject", [1]),
  fn("getContainerObjectByTemplate", [3]),
  fn("createEvent", [5, 6]),
  fn("readScreenPlayData", [3]),
  fn("AddCommand", [], { uncertain: true, destroys: null }),
  fn("destroyBuilding", [1], { destroys: true }),
  fn("giveItem", [3, 4], { destroys: true }),
  // Registered in two Lua states with different counts: either is fine.
  fn("includeFile", [1]),
  fn("includeFile", [2]),
];
export const INDEX = { classes: [{ name: "LuaCreatureObject" }, { name: "LuaSceneObject" }], globals: [], constants: 0 };
export const CLASSES = [
  {
    lua_name: "LuaPobShipObject",
    methods: [
      { lua_name: "repairInteriorComponent", signature: { signatures: [{ count: 2 }] }, safety: { destroys_database_rows: true } },
      { lua_name: "getShipName", signature: { signatures: [{ count: 0 }] }, safety: { destroys_database_rows: false } },
    ],
  },
];
