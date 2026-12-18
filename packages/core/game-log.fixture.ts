/**
 * Made-up lines of the game's customer service and god mode logs, in the format the game writes them
 * (packages/core/game-log.ts has where each format is in the game's source). Every name, id and address is made up.
 *
 *   kira (101) and tobin (102) share an account, whose station id is negative in the database (-2061234001) and
 *   printed unsigned by the game (2233733295); zed (103) is a third character of the team, account 5002.
 *   vex (201) and rhen (202) are players, not the team. mara (301) is on no list and uses an admin power.
 */
export const FIXTURE_TEAM = [
  { oid: "101", station: "-2061234001", name: "kira" },
  { oid: "102", station: "-2061234001", name: "tobin" },
  { oid: "103", station: "5002", name: "zed" },
];

const KIRA = "Player Kira Sol(101) StationId(2233733295 isGod)";
const TOBIN = "Player Tobin Vale(102) StationId(2233733295)";
const ZED = "Player Zed Arro(103) StationId(5002)";
const VEX = "Player Vex Orrin(201) StationId(7007)";
const RHEN = "Player Rhen Doss(202) StationId(7008)";
const MARA = "Player Mara Quell(301) StationId(9009 isGod)";

/** An older, rotated file (`.1`): one line before the period of a 1-day report on 2026-12-17 12:30Z, one in it. */
export const ROTATED = [
  `20261215080000:SwgGameServer:4242:CustomerService:Avatar:${KIRA} has executed command grantBadge >102:badge_old`,
  `20261216200000:SwgGameServer:4242:CustomerService:Avatar:${KIRA} has executed command setFaction >103:rebel`,
  "",
].join("\n");

/** The newest file: what the team did, a player's trade (not the team's), and a last line still being written. */
export const CURRENT = [
  `20261217120000:SwgGameServer:4242:CustomerService:Avatar:${KIRA} has executed command grantSkill >102:combat_brawler_novice`,
  `20261217120100:SwgGameServer:4242:CustomerService:loot: CSR: (Kira)(101) has created (item_stimpack_a [x2]) (from 101)`,
  `20261217120200:SwgGameServer:4242:CustomerService:Trade:${TOBIN} received NonPlayerObject A fine rifle(9001) object/weapon/ranged/rifle/rifle_e11.iff from ${ZED}`,
  `20261217120300:SwgGameServer:4242:CustomerService:Trade:${VEX} received 500 money from ${RHEN}`,
  `20261217120400:SwgGameServer:4242:CustomerService:Money: bank transfer from named account betaTest to ${ZED}, amount 100, total 100`,
  "20261217120500:SwgGameServer:4242:CustomerService:Skill: Account kirasecret CharacterId 101 has acquired skill combat_brawler_novice",
  `20261217120600:SwgGameServer:4242:CustomerService:Avatar:${KIRA} executing command: object createAt item_x`,
  `20261217120700:SwgGameServer:4242:CustomerService:CheatChannel:${VEX} tried to execute a console command but they are not a god`,
  `20261217120800:SwgGameServer:4242:CustomerService:Avatar:${MARA} has executed command setExperience >301:combat_general 1000`,
  `20261217120900:SwgGameServer:4242:CustomerService:Avatar:${TOBIN} doesn't have adequate level for command grantSkill >102`,
  `20261217121000:SwgGameServer:4242:CustomerService:Avatar:${KIRA} has executed command grantSkill >102:half writ`,
].join("\n");

/** The god mode file: turned on and off by the team, refused for a player, with each account's login name and address. */
export const GOD_MODE = [
  "20261217115900:SwgGameServer:4242:GodMode:[kirasecret : Kira Sol : 101 : 10.20.30.40] /setGodMode on success.",
  "20261217121100:SwgGameServer:4242:GodMode:[vexsecret : Vex Orrin : 201 : 10.20.30.41] /setGodMode on failed because the requesting account does not have permissions.",
  "20261217121200:SwgGameServer:4242:GodMode:[kirasecret : Kira Sol : 101 : 10.20.30.40] /setGodMode off success.",
  "",
].join("\n");

/**
 * Kira in god mode for a minute (#389): the game writes every command of hers a second time (forceExecuteCommand,
 * `Avatar: <account> executed command: (<target>) <command>:<arguments>`), her client's own requests among them.
 * She opens her inventory (the client asks for the items' attributes), creates an item twice in one second while
 * Tobin is her target, says something, opens Tobin's container, and opens a crafting window.
 */
export const GOD_MINUTE = [
  `20261217130000:SwgGameServer:4242:CustomerService:Avatar: ${KIRA} executed command: (0) getAttributesBatch:9001 0 9002 3`,
  `20261217130001:SwgGameServer:4242:CustomerService:Avatar: ${KIRA} executed command: (0) getAttributesBatch:9003 0`,
  `20261217130010:SwgGameServer:4242:CustomerService:Avatar:${KIRA} has executed command createStaticItem >102:item_stimpack_a`,
  `20261217130010:SwgGameServer:4242:CustomerService:Avatar: ${KIRA} executed command: (102) createStaticItem:item_stimpack_a`,
  `20261217130010:SwgGameServer:4242:CustomerService:Avatar:${KIRA} has executed command createStaticItem >102:item_stimpack_a`,
  `20261217130011:SwgGameServer:4242:CustomerService:Avatar: ${KIRA} executed command: (102) createStaticItem:item_stimpack_a`,
  `20261217130020:SwgGameServer:4242:CustomerService:Avatar: ${KIRA} executed command: (0) spatialChatInternal:0 0 0 0 0 hello there`,
  `20261217130030:SwgGameServer:4242:CustomerService:Avatar: ${KIRA} executed command: (9004) openContainer`,
  `20261217130040:SwgGameServer:4242:CustomerService:Avatar: ${KIRA} executed command: (0) GETATTRIBUTES:4`,
  `20261217130041:SwgGameServer:4242:CustomerService:Avatar: ${KIRA} executed command: (0) requestDraftSlotsBatch:1234 5678`,
  `20261217130050:SwgGameServer:4242:CustomerService:Avatar: ${VEX} executed command: (0) getAttributesBatch:9005 0`,
  "",
].join("\n");

/**
 * The Chronicles' own lines about Mara's quest (#416), in the form of pgc_quests.java:2133: `player=(<oid>,<name>,
 * <station id>)`, the id signed as the database holds it. Mara is on neither list; the report shows her lines because
 * CURRENT shows her using an admin power.
 */
export const CHRONICLES = [
  "20261217121300:SwgGameServer:4242:CustomerService:chronicles_progression: player=(301,Mara Quell,-1987650001) Shared Chronicles Holocron quest=(9101,301,Mara Quell,A test of nerve) questWeight=3 (from 301)",
  "20261217121400:SwgGameServer:4242:CustomerService:chronicles_quest: player=(301,Mara Quell,-1987650001) Shared Chronicles Holocron quest=(9101,301,Mara Quell,A test of nerve) Quest Abandoned after 120 seconds (from 301)",
  "",
].join("\n");

/** What a report must never show of these files. */
export const SECRETS = ["kirasecret", "vexsecret", "10.20.30.4", "2233733295", "2061234001", "5002", "7007", "7008", "9009", "1987650001", "2307317295", "Vex", "Rhen"];
