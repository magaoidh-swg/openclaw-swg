-- RosterGear supersedes Roster:gear.
-- Removes the starter templates Roster.lua granted, then builds the best kit
-- this process can create. When LuaWeaponObject, LuaArmorObject and
-- LuaPharmaceuticalObject exist, weapons, composite armour and medicine are
-- pinned to a master-crafted result (schematic experimentalMax plus a
-- LINEARCOMBINE component, see docs/gear.md). Without those bindings the
-- older loot-roll and template path still runs.
--
--   swg.mjs lua RosterGear:apply <FirstName>
--   swg.mjs lua RosterGear:report <FirstName>
--
-- The character must be online. Dele is refused. Running twice does not
-- duplicate items. Report prints worn items and, when the bindings exist,
-- the stats those wrappers can read.

RosterGear = {}

local function out(m) print("[SwgAgent] " .. tostring(m)) end

local TAG = "bis"
local LOOT_LEVEL = 350 -- LootValues::LEVELMAX
local BLADE_COLOR = 1
local CRYSTAL_LEVEL = 500 -- jediCrystalStats level cap in bin/scripts/managers/loot_manager.lua
-- SharedWeaponObjectTemplate::DamageType / APType. Screenplays do not inherit the template Lua globals.
local DT_KINETIC, DT_ENERGY, DT_LIGHTSABER, DT_ELECTRICITY = 1, 2, 16, 256
local AP_NONE, AP_LIGHT, AP_MEDIUM, AP_HEAVY = 0, 1, 2, 3

local ARMOR = "object/tangible/wearables/armor/composite/armor_composite_"
local MED = "object/tangible/medicine/crafted/"
local TOOL = "object/tangible/crafting/station/"

-- effectiveness 50 = piece experimentalMax 40 + composite segment experimentalMax 10
-- (ResourceLabratory LINEARCOMBINE, slot contribution 100). Encumbrance "max" is the
-- low end of the schematic plus the segment's experimentalMax of 1. Integrity 51000
-- is 50000 + segment 1000. Special type is OVERRIDECOMBINE and stays 0.
-- See docs/gear.md for the per-piece files.
local ARMOR_EFF, ARMOR_COND, ARMOR_RATING = 50, 51000, 1
local ARMOR_PIECES = {
	{ loot = "composite_armor_chest_plate", iff = ARMOR .. "chest_plate.iff", health = 151, action = 40, mind = 16,
		note = "effectiveness 50, health/action/mind encumbrance 151/40/16, integrity 51000. Chest schematic experimentalMax 40/150/39/15/50000 plus armor_segment_composite.iff experimentalMax +10/+1/+1/+1/+1000." },
	{ loot = "composite_armor_leggings", iff = ARMOR .. "leggings.iff", health = 46, action = 106, mind = 16,
		note = "effectiveness 50, encumbrance 46/106/16. Leggings schematic experimentalMax health 45, action 105, mind 15, plus segment +1." },
	{ loot = "composite_armor_helmet", iff = ARMOR .. "helmet.iff", health = 16, action = 14, mind = 181,
		note = "effectiveness 50, encumbrance 16/14/181. Helmet schematic experimentalMax mind 180 plus segment +1." },
	{ loot = "composite_armor_bicep_l", iff = ARMOR .. "bicep_l.iff", health = 16, action = 14, mind = 16,
		note = "effectiveness 50, encumbrance 16/14/16. Bicep schematic experimentalMax 15/13/15 plus segment +1." },
	{ loot = "composite_armor_bicep_r", iff = ARMOR .. "bicep_r.iff", health = 16, action = 14, mind = 16,
		note = "effectiveness 50, encumbrance 16/14/16. Same bicep schematic as the left." },
	{ loot = "composite_armor_bracer_l", iff = ARMOR .. "bracer_l.iff", health = 16, action = 14, mind = 16,
		note = "effectiveness 50, encumbrance 16/14/16. Bracer schematic experimentalMax 15/13/15 plus segment +1." },
	{ loot = "composite_armor_bracer_r", iff = ARMOR .. "bracer_r.iff", health = 16, action = 14, mind = 16,
		note = "effectiveness 50, encumbrance 16/14/16. Same bracer schematic as the left." },
	{ loot = "composite_armor_boots", iff = ARMOR .. "boots.iff", health = 16, action = 27, mind = 16, handsFeet = true,
		note = "effectiveness 50, encumbrance 16/27/16. Boots schematic experimentalMax action 26 plus segment +1." },
	{ loot = "composite_armor_gloves", iff = ARMOR .. "gloves.iff", health = 16, action = 14, mind = 16, handsFeet = true,
		note = "effectiveness 50, encumbrance 16/14/16. Gloves schematic experimentalMax 15/13/15 plus segment +1." },
}

-- Without setters, gen4's template is 0-0 damage, so the highest certified
-- hilt that still has template damage wins. With setters, gen4's crafted
-- experimentalMax (sword_lightsaber_one_handed_gen4.lua) is used. The two
-- refined crystal packs on the schematic have no experimental stats.
local SABERS = {
	{
		gen = 4, cert = "cert_onehandlightsaber_gen4",
		iff = "object/weapon/melee/sword/crafted_saber/sword_lightsaber_one_handed_gen4.iff",
		pack = "object/tangible/inventory/lightsaber_inventory_4.iff",
		baseMin = 0, baseMax = 0, speed = 4.5, wounds = 37, force = 40,
		crafted = { min = 160, max = 270, speed = 4.2, wounds = 50, force = 48, health = 40, action = 45, mind = 65, ap = AP_MEDIUM, dtype = DT_LIGHTSABER },
	},
	{
		gen = 3, cert = "cert_onehandlightsaber_gen3",
		iff = "object/weapon/melee/sword/crafted_saber/sword_lightsaber_one_handed_gen3.iff",
		pack = "object/tangible/inventory/lightsaber_inventory_3.iff",
		baseMin = 130, baseMax = 220, speed = 4.5, wounds = 25, force = 36,
	},
	{
		gen = 2, cert = "cert_onehandlightsaber_gen2",
		iff = "object/weapon/melee/sword/crafted_saber/sword_lightsaber_one_handed_gen2.iff",
		pack = "object/tangible/inventory/lightsaber_inventory_2.iff",
		baseMin = 80, baseMax = 170, speed = 4.5, wounds = 19, force = 24,
	},
	{
		gen = 1, cert = "cert_onehandlightsaber_gen1",
		iff = "object/weapon/melee/sword/crafted_saber/sword_lightsaber_one_handed_gen1.iff",
		pack = "object/tangible/inventory/lightsaber_inventory_1.iff",
		baseMin = 70, baseMax = 160, speed = 4.5, wounds = 15, force = 12,
	},
}

local SLOTS = {
	"hold_r", "hold_l", "chest2", "pants1", "shoes", "gloves",
	"bicep_l", "bicep_r", "bracer_upper_l", "bracer_upper_r", "hat",
	"back", "neck", "utility_belt", "chest1", "cloak",
}

local function compositeStarter(noHandsFeet)
	local t = {}
	local pieces = { "chest_plate", "leggings", "helmet", "bicep_l", "bicep_r", "bracer_l", "bracer_r", "boots", "gloves" }
	for i = 1, #pieces do
		local piece = pieces[i]
		if not (noHandsFeet and (piece == "boots" or piece == "gloves")) then
			t[#t + 1] = ARMOR .. piece .. ".iff"
		end
	end
	return t
end

local function surveyStarter()
	local t = {}
	local keys = { "mineral", "lumber", "gas", "liquid", "solar", "wind" }
	for i = 1, #keys do
		t[#t + 1] = "object/tangible/survey_tool/survey_tool_" .. keys[i] .. ".iff"
	end
	return t
end

local function addAll(dst, src)
	for i = 1, #src do dst[#dst + 1] = src[i] end
	return dst
end

local STARTER = {
	Varo = {
		"object/weapon/melee/sword/crafted_saber/sword_lightsaber_one_handed_gen1.iff",
		"object/tangible/wearables/robe/robe_jedi_padawan.iff",
	},
	Jorn = addAll({
		"object/weapon/melee/2h_sword/2h_sword_katana.iff",
		"object/weapon/melee/sword/sword_02.iff",
		MED .. "crafted_stimpack_sm_s1_a.iff",
	}, compositeStarter(false)),
	Neesh = addAll({
		"object/weapon/ranged/rifle/rifle_t21.iff",
		"object/weapon/ranged/rifle/rifle_cdef.iff",
	}, compositeStarter(false)),
	Lyra = {
		"object/tangible/instrument/slitherhorn.iff",
		"object/tangible/wearables/dress/dress_s05.iff",
		"object/tangible/wearables/shoes/shoes_s01.iff",
	},
	Shae = {
		"object/tangible/wearables/dress/dress_s05.iff",
		"object/tangible/wearables/shoes/shoes_s01.iff",
	},
	Tolo = addAll({
		TOOL .. "generic_tool.iff",
		TOOL .. "structure_tool.iff",
	}, surveyStarter()),
	Rask = addAll({
		"object/weapon/melee/polearm/lance_vibrolance.iff",
		"object/weapon/melee/special/vibroknuckler.iff",
	}, compositeStarter(true)),
	Mira = addAll({
		MED .. "crafted_stimpack_sm_s1_e.iff",
		MED .. "crafted_stimpack_sm_s1_a.iff",
		MED .. "medpack_grenade_damage_a.iff",
		MED .. "medpack_wound_health_a.iff",
		MED .. "medpack_wound_action_a.iff",
		MED .. "medpack_enhance_health_a.iff",
		"object/weapon/ranged/pistol/pistol_cdef.iff",
		MED .. "medpack_enhance_health_d.iff",
		MED .. "medpack_enhance_constitution_d.iff",
		MED .. "medpack_enhance_action_d.iff",
		MED .. "medpack_enhance_strength_a.iff",
		MED .. "medpack_enhance_quickness_a.iff",
		MED .. "medpack_enhance_stamina_a.iff",
		MED .. "medpack_wound_strength_a.iff",
		MED .. "medpack_wound_constitution_a.iff",
		MED .. "medpack_wound_quickness_a.iff",
		MED .. "medpack_wound_stamina_a.iff",
		MED .. "medpack_revive.iff",
	}, compositeStarter(false)),
}

local function hamLine(creature)
	local c = CreatureObject(creature)
	local function m(i) return tostring(c:getMaxHAM(i)) end
	return string.format("H%s S%s C%s A%s Q%s St%s M%s F%s W%s", m(0), m(1), m(2), m(3), m(4), m(5), m(6), m(7), m(8))
end

local function tagged(obj)
	if obj == nil then return false end
	local ok, value = pcall(function() return TangibleObject(obj):getLuaStringData("rostergear") end)
	return ok and value == TAG
end

local function mark(obj, stats)
	TangibleObject(obj):setLuaStringData("rostergear", TAG)
	if stats ~= nil then TangibleObject(obj):setLuaStringData("rostergear_stats", stats) end
end

local function statsOf(obj)
	if obj == nil then return "" end
	local ok, value = pcall(function() return TangibleObject(obj):getLuaStringData("rostergear_stats") end)
	local stored = (ok and value ~= nil) and tostring(value) or ""
	local live = ""
	local path = ""
	pcall(function() path = SceneObject(obj):getTemplateObjectPath() or "" end)
	local bound = type(LuaWeaponObject) == "function" and type(LuaArmorObject) == "function" and type(LuaPharmaceuticalObject) == "function"
	if bound and path:find("/weapon/", 1, true) then
		local w = LuaWeaponObject(obj)
		live = string.format("live dmg %.0f-%.0f spd %.2f wnd %.0f ap %d force %.1f",
			w:getMinDamage(), w:getMaxDamage(), w:getAttackSpeed(), w:getWoundsRatio(),
			w:getArmorPiercing(), w:getForceCost())
	elseif bound and path:find("/armor/", 1, true) then
		local a = LuaArmorObject(obj)
		live = string.format("live kin %.0f enc %d/%d/%d cond %d",
			a:getKinetic(), a:getHealthEncumbrance(), a:getActionEncumbrance(),
			a:getMindEncumbrance(), a:getMaxCondition())
	elseif bound and path:find("/medicine/", 1, true) then
		local m = LuaPharmaceuticalObject(obj)
		live = string.format("live power %s charges %s use %s",
			tostring(m:getEffectiveness()), tostring(m:getUseCount()), tostring(m:getMedicineUseRequired()))
	end
	if stored ~= "" and live ~= "" then return stored .. " | " .. live end
	if live ~= "" then return live end
	return stored
end

local function destroy(obj)
	if obj == nil then return end
	pcall(function() SceneObject(obj):destroyObjectFromWorld() end)
	pcall(function() SceneObject(obj):destroyObjectFromDatabase() end)
end

local function worn(player, obj)
	if obj == nil then return false end
	return SceneObject(obj):getParentID() == SceneObject(player):getObjectID()
end

local function unequip(inv, obj)
	if obj == nil then return false end
	return SceneObject(inv):transferObject(obj, -1, true)
end

local function slotsFor(template)
	if string.find(template, "chest_plate", 1, true) then
		return { "chest2" }
	end
	-- Robes and dresses occupy the chest and often the legs. A failed equip
	-- already removed the item from the bag, so every slot it might claim
	-- has to be empty before the attempt.
	if string.find(template, "robe_", 1, true) or string.find(template, "dress_", 1, true) then
		return { "chest2", "chest1", "cloak", "pants1", "pants2", "shoes", "gloves", "hat" }
	end
	if string.find(template, "leggings", 1, true) then return { "pants1" } end
	if string.find(template, "boots", 1, true) or string.find(template, "shoes_", 1, true) then return { "shoes" } end
	if string.find(template, "gloves", 1, true) then return { "gloves" } end
	if string.find(template, "bicep_l", 1, true) then return { "bicep_l" } end
	if string.find(template, "bicep_r", 1, true) then return { "bicep_r" } end
	if string.find(template, "bracer_l", 1, true) then return { "bracer_upper_l" } end
	if string.find(template, "bracer_r", 1, true) then return { "bracer_upper_r" } end
	if string.find(template, "helmet", 1, true) then return { "hat" } end
	if string.find(template, "instrument/", 1, true) then
		return { "hold_r", "hold_l" }
	end
	if string.find(template, "/sword", 1, true) or string.find(template, "rifle_", 1, true) or string.find(template, "pistol_", 1, true) or string.find(template, "lance_", 1, true) or string.find(template, "saber", 1, true) then
		return { "hold_r" }
	end
	return {}
end

local function displaceUntagged(player, inv, template)
	local slots = slotsFor(template)
	for i = 1, #slots do
		local sl = SceneObject(player):getSlottedObject(slots[i])
		if sl ~= nil and not tagged(sl) then
			local path = SceneObject(sl):getTemplateObjectPath()
			local moved = unequip(inv, sl)
			out("moved aside " .. tostring(moved) .. " " .. path)
		end
	end
end

local function equip(player, inv, obj)
	if obj == nil then return false end
	if worn(player, obj) then return true end
	displaceUntagged(player, inv, SceneObject(obj):getTemplateObjectPath())
	local result = SceneObject(player):transferObject(obj, 4, true)
	if result == true or result == 1 then return true end
	-- A rejected slotting removes the object from its old parent and then
	-- returns false, which leaves it parentless. Put it back in the bag.
	local back = SceneObject(inv):transferObject(obj, -1, true)
	local path = SceneObject(obj):getTemplateObjectPath()
	local again = getContainerObjectByTemplate(inv, path, true)
	out("equip failed, restored " .. tostring(back) .. " found " .. tostring(again ~= nil) .. " " .. path)
	return false
end

local function freeSlots(inv)
	local so = SceneObject(inv)
	return so:getContainerVolumeLimit() - so:getContainerObjectsSize()
end

local function findTagged(player, inv, template)
	local so = SceneObject(player)
	for i = 1, #SLOTS do
		local sl = so:getSlottedObject(SLOTS[i])
		if sl ~= nil and SceneObject(sl):getTemplateObjectPath() == template and tagged(sl) then
			return sl
		end
	end
	local item = getContainerObjectByTemplate(inv, template, true)
	if item ~= nil and tagged(item) then return item end
	return nil
end

local function purgeTemplate(player, inv, template)
	local so = SceneObject(player)
	for i = 1, #SLOTS do
		local sl = so:getSlottedObject(SLOTS[i])
		if sl ~= nil and SceneObject(sl):getTemplateObjectPath() == template and not tagged(sl) then
			unequip(inv, sl)
			destroy(sl)
			out("purged worn " .. template)
		end
	end
	local guard = 0
	while guard < 40 do
		guard = guard + 1
		local item = getContainerObjectByTemplate(inv, template, true)
		if item == nil or tagged(item) then break end
		destroy(item)
	end
end

local function purgeStarter(player, inv, name)
	local list = STARTER[name] or {}
	for i = 1, #list do purgeTemplate(player, inv, list[i]) end
end

local function giveTagged(inv, template, stats)
	local obj = giveItem(inv, template, -1)
	if obj == nil then
		out("ERROR give " .. template)
		return nil
	end
	mark(obj, stats)
	return obj
end

local function ensureGive(player, inv, template, stats, doEquip, apply)
	local have = findTagged(player, inv, template)
	if have == nil then
		if freeSlots(inv) < 1 then
			out("ERROR inventory full, skipped " .. template)
			return nil
		end
		have = giveTagged(inv, template, stats)
	end
	if have ~= nil and stats ~= nil then
		TangibleObject(have):setLuaStringData("rostergear_stats", stats)
	end
	if have ~= nil and apply ~= nil then apply(have) end
	if have ~= nil and doEquip then
		local ok = equip(player, inv, have)
		out("equip " .. tostring(ok) .. " " .. template)
	end
	return have
end

local function statBindings()
	return type(LuaWeaponObject) == "function"
		and type(LuaArmorObject) == "function"
		and type(LuaPharmaceuticalObject) == "function"
end

local function stampCrafter(obj, player)
	if obj == nil or player == nil then return end
	local tano = TangibleObject(obj)
	if tano.setCraftersID == nil then return end
	tano:setCraftersID(SceneObject(player):getObjectID())
	local name = CreatureObject(player):getFirstName()
	if name ~= nil then tano:setCraftersName(name) end
end

local function applyWeapon(obj, crafted)
	if obj == nil or crafted == nil or not statBindings() then return end
	local w = LuaWeaponObject(obj)
	w:setMinDamage(crafted.min)
	w:setMaxDamage(crafted.max)
	w:setAttackSpeed(crafted.speed)
	w:setWoundsRatio(crafted.wounds)
	w:setHealthAttackCost(crafted.health)
	w:setActionAttackCost(crafted.action)
	w:setMindAttackCost(crafted.mind)
	if crafted.force ~= nil then w:setForceCost(crafted.force) end
	if crafted.ap ~= nil then w:setArmorPiercing(crafted.ap) end
	if crafted.dtype ~= nil then w:setDamageType(crafted.dtype) end
	if crafted.pbAcc ~= nil then w:setPointBlankAccuracy(crafted.pbAcc) end
	if crafted.ideal ~= nil then w:setIdealRange(crafted.ideal) end
	if crafted.idealAcc ~= nil then w:setIdealAccuracy(crafted.idealAcc) end
	if crafted.maxR ~= nil then w:setMaxRange(crafted.maxR) end
	if crafted.maxAcc ~= nil then w:setMaxRangeAccuracy(crafted.maxAcc) end
	if crafted.cond ~= nil then
		w:setMaxCondition(crafted.cond)
		w:setConditionDamage(0)
	end
end

local function applyArmorStats(obj, piece)
	if obj == nil or piece == nil or not statBindings() then return end
	local a = LuaArmorObject(obj)
	-- Per-type fields are added on top of baseProtection. Zero them so the
	-- schematic effectiveness is not stacked on the frog template numbers.
	a:setKinetic(0)
	a:setEnergy(0)
	a:setElectricity(0)
	a:setStun(0)
	a:setBlast(0)
	a:setHeat(0)
	a:setCold(0)
	a:setAcid(0)
	a:setLightSaber(0)
	a:setBaseProtection(ARMOR_EFF)
	a:setSpecialProtection(0)
	a:setSpecialResists(0)
	a:setRating(ARMOR_RATING)
	a:setHealthEncumbrance(piece.health)
	a:setActionEncumbrance(piece.action)
	a:setMindEncumbrance(piece.mind)
	a:setMaxCondition(ARMOR_COND)
	a:setConditionDamage(0)
end

local function applyMed(obj, spec)
	if obj == nil or spec == nil or not statBindings() then return end
	local m = LuaPharmaceuticalObject(obj)
	if spec.power ~= nil then m:setEffectiveness(spec.power) end
	if spec.charges ~= nil then m:setUseCount(spec.charges) end
	if spec.use ~= nil then m:setMedicineUseRequired(spec.use) end
	if spec.duration ~= nil then m:setDuration(spec.duration) end
	if spec.range ~= nil then m:setRange(spec.range) end
	if spec.area ~= nil then m:setArea(spec.area) end
	if spec.hw ~= nil then m:setHealthWoundHealed(spec.hw) end
	if spec.hh ~= nil then m:setHealthHealed(spec.hh) end
	if spec.aw ~= nil then m:setActionWoundHealed(spec.aw) end
	if spec.ah ~= nil then m:setActionHealed(spec.ah) end
	if spec.mw ~= nil then m:setMindWoundHealed(spec.mw) end
	if spec.mh ~= nil then m:setMindHealed(spec.mh) end
end

local function baseline(player)
	local c = CreatureObject(player)
	return { c:getMaxHAM(1), c:getMaxHAM(2), c:getMaxHAM(4), c:getMaxHAM(5), c:getMaxHAM(7), c:getMaxHAM(8) }
end

local function aboveFloor(player, base)
	local c = CreatureObject(player)
	local now = { c:getMaxHAM(1), c:getMaxHAM(2), c:getMaxHAM(4), c:getMaxHAM(5), c:getMaxHAM(7), c:getMaxHAM(8) }
	for i = 1, #base do
		local floor = math.floor(base[i] * 0.5)
		if floor < 100 then floor = 100 end
		-- A character whose baseline is already under 100 keeps that baseline.
		if base[i] >= 100 and now[i] < floor then return false end
		if base[i] < 100 and now[i] < base[i] then return false end
	end
	return true
end

local function ensureArmor(player, inv, piece)
	if statBindings() then
		local have = findTagged(player, inv, piece.iff)
		if have == nil then
			if freeSlots(inv) < 1 then
				out("ERROR inventory full, skipped " .. piece.iff)
				return
			end
			have = giveTagged(inv, piece.iff, piece.note)
		end
		if have == nil then return end
		if worn(player, have) then unequip(inv, have) end
		applyArmorStats(have, piece)
		stampCrafter(have, player)
		mark(have, piece.note)
		local ok = equip(player, inv, have)
		out("equip crafted " .. tostring(ok) .. " " .. piece.iff .. " ham " .. hamLine(player))
		return
	end
	local have = findTagged(player, inv, piece.iff)
	if have ~= nil then
		local ok = equip(player, inv, have)
		out("equip kept " .. tostring(ok) .. " " .. piece.iff)
		return
	end
	for attempt = 1, 8 do
		if freeSlots(inv) < 2 then
			out("ERROR inventory full, skipped " .. piece.loot)
			return
		end
		local id = createLoot(inv, piece.loot, LOOT_LEVEL, true)
		local obj = getSceneObject(id)
		if obj == nil then
			out("ERROR loot " .. piece.loot)
			return
		end
		local wore = equip(player, inv, obj)
		if not wore then
			destroy(obj)
			out("reject unequippable " .. piece.loot .. " try " .. attempt)
		elseif not aboveFloor(player, RosterGear._base) then
			unequip(inv, obj)
			destroy(obj)
			out("reject encumbrance " .. piece.loot .. " try " .. attempt .. " ham " .. hamLine(player))
		else
			mark(obj, "loot level " .. LOOT_LEVEL .. " " .. piece.note)
			out("kept " .. piece.loot .. " ham " .. hamLine(player))
			return
		end
	end
	out("ERROR no wearable roll " .. piece.loot)
end

local function crystalLine(obj)
	local cr = LuaLightsaberCrystalComponent(obj)
	return string.format("dmg=%s spd=%s fc=%s wnd=%s sacH=%s col=%s q=%s own=%s",
		tostring(cr:getDamage()), tostring(cr:getAttackSpeed()), tostring(cr:getForceCost()),
		tostring(cr:getWoundChance()), tostring(cr:getSacHealth()), tostring(cr:getColor()),
		tostring(cr:getQuality()), tostring(cr:getOwnerID()))
end

local pinCrystal

local function tuneCrystal(obj, player)
	local cr = LuaLightsaberCrystalComponent(obj)
	local ghost = CreatureObject(player):getPlayerObject()
	local po = ghost ~= nil and PlayerObject(ghost) or nil
	if cr:getColor() == 31 and po ~= nil then
		local cost = 100 + (cr:getQuality() * 75)
		if po:getForcePower() <= cost then
			local maxf = po:getForcePowerMax()
			if maxf > cost then
				po:setForcePower(maxf)
				out("refilled current force to max " .. tostring(maxf) .. " to pay tune " .. tostring(cost))
			else
				po:setForcePower(cost + 1)
				out("force max " .. tostring(maxf) .. " cannot pay tune " .. tostring(cost) .. "; current force set to the cost for this crystal")
			end
		end
	end
	-- Flawless is quality 6 (LightsaberCrystalComponent::FLAWLESS). The tune
	-- spends 100 + quality * 75, so set it before the call.
	cr:setItemLevel(CRYSTAL_LEVEL)
	if cr.setQuality ~= nil then cr:setQuality(6) end
	local ok, err = pcall(function() cr:tuneCrystal(player) end)
	if cr:getOwnerID() == 0 then
		cr:setOwnerID(SceneObject(player):getObjectID())
		out("tune failed (" .. tostring(ok) .. " " .. tostring(err) .. "); setOwnerID")
	else
		out("tuned own=" .. tostring(cr:getOwnerID()))
	end
	-- validateCrystalStats rerolls an inverted cap. Pin the crystal-table max
	-- when setDamage exists; otherwise generate again.
	if not pinCrystal(obj, cr:getColor() ~= 31) then
		cr:setItemLevel(CRYSTAL_LEVEL)
		cr:generateCrystalStats()
	end
end

-- krayt pearl caps in jediCrystalStats (loot_manager.lua): damage 50,
-- speed -0.6, force cost -9.9, wound 4, HAM sac -9, hitpoints 1400.
function pinCrystal(obj, isColor)
	local cr = LuaLightsaberCrystalComponent(obj)
	if cr.setDamage == nil then return false end
	cr:setItemLevel(CRYSTAL_LEVEL)
	if cr.setQuality ~= nil then cr:setQuality(6) end
	local tano = TangibleObject(obj)
	if tano.setMaxCondition ~= nil then tano:setMaxCondition(1400) end
	if not isColor then
		cr:setDamage(50)
		cr:setAttackSpeed(-0.6)
		cr:setForceCost(-9.9)
		cr:setWoundChance(4)
		cr:setSacHealth(-9)
		cr:setSacAction(-9)
		cr:setSacMind(-9)
	end
	return true
end

local function makeCrystal(inv, player, kind, color)
	local id = createLoot(inv, kind, 1, true)
	local obj = getSceneObject(id)
	if obj == nil then
		out("ERROR crystal " .. kind)
		return nil
	end
	local cr = LuaLightsaberCrystalComponent(obj)
	cr:setItemLevel(CRYSTAL_LEVEL)
	if color ~= nil then
		-- Without setDamage, generate as a power crystal first so the damage
		-- field is initialized, then switch to the blade colour. Insert adds
		-- damage only when colour is 31.
		if cr.setDamage == nil then
			cr:setColor(31)
			cr:generateCrystalStats()
		end
		cr:setColor(color)
		cr:updateCrystal(color)
	elseif cr.setDamage == nil then
		cr:generateCrystalStats()
	end
	tuneCrystal(obj, player)
	out("crystal " .. kind .. " " .. crystalLine(obj))
	return obj
end

local function chooseSaber(player)
	local ghost = CreatureObject(player):getPlayerObject()
	if ghost == nil then return SABERS[#SABERS] end
	local po = PlayerObject(ghost)
	local fallback = nil
	for i = 1, #SABERS do
		local spec = SABERS[i]
		local ok, has = pcall(function() return po:hasAbility(spec.cert) end)
		if ok and has then
			-- Setters make a 0-0 gen4 hilt the real weapon. Without them, skip it.
			if statBindings() or spec.baseMin > 0 then return spec end
			if fallback == nil then fallback = spec end
		end
	end
	return fallback or SABERS[#SABERS]
end

local function ensureSaber(player, inv)
	local spec = chooseSaber(player)
	out("saber choice gen" .. tostring(spec.gen) .. " cert " .. spec.cert)
	-- Drop a tagged hilt of a different generation. It is ours.
	for i = 1, #SABERS do
		local other = SABERS[i]
		if other.iff ~= spec.iff then
			local old = findTagged(player, inv, other.iff)
			if old ~= nil then
				unequip(inv, old)
				destroy(old)
				out("replaced older hilt " .. other.iff)
			end
		end
	end
	local saber = findTagged(player, inv, spec.iff)
	if saber == nil then
		if freeSlots(inv) < 1 then
			out("ERROR inventory full, no saber")
			return
		end
		saber = giveTagged(inv, spec.iff, nil)
	end
	if saber == nil then return end
	if worn(player, saber) then unequip(inv, saber) end
	local slot = SceneObject(saber):getSlottedObject("saber_inv")
	if slot == nil and statBindings() then
		local created = LuaWeaponObject(saber):createChildObjects()
		slot = SceneObject(saber):getSlottedObject("saber_inv")
		out("createChildObjects " .. tostring(created) .. " slot " .. tostring(slot ~= nil))
	end
	if slot == nil then
		local pack = giveItem(inv, spec.pack, -1)
		if pack == nil then
			out("ERROR saber pack " .. spec.pack)
			return
		end
		local moved = SceneObject(saber):transferObject(pack, 4, true)
		slot = SceneObject(saber):getSlottedObject("saber_inv")
		out("attach pack " .. tostring(moved) .. " slot " .. tostring(slot))
		if slot == nil then
			destroy(pack)
			return
		end
	end
	local vol = SceneObject(slot):getContainerVolumeLimit()
	local pearls = vol - 1
	if pearls > 3 then pearls = 3 end
	if pearls < 0 then pearls = 0 end
	local have = SceneObject(slot):getContainerObjectsSize()
	local need = 1 + pearls
	out("saber slot vol=" .. tostring(vol) .. " have=" .. tostring(have) .. " need=" .. tostring(need))
	if have < need then
		if freeSlots(inv) < (need - have) then
			out("ERROR inventory full, crystals not inserted")
		else
			if have < 1 then
				local color = makeCrystal(inv, player, "force_color_crystal", BLADE_COLOR)
				if color ~= nil then
					local ok = SceneObject(slot):transferObject(color, -1, true)
					out("insert color " .. tostring(ok))
					if not ok then out("color left in bag " .. crystalLine(color)) end
				end
			end
			have = SceneObject(slot):getContainerObjectsSize()
			while have < need do
				local pearl = makeCrystal(inv, player, "krayt_dragon_pearl", nil)
				if pearl == nil then break end
				local line = crystalLine(pearl)
				local ok = SceneObject(slot):transferObject(pearl, -1, true)
				out("insert pearl " .. tostring(ok) .. " " .. line)
				if not ok then break end
				have = SceneObject(slot):getContainerObjectsSize()
			end
		end
	end
	if statBindings() and spec.crafted ~= nil and slot ~= nil then
		local n = SceneObject(slot):getContainerObjectsSize()
		for i = 0, n - 1 do
			local obj = SceneObject(slot):getContainerObject(i)
			if obj ~= nil then
				local cr = LuaLightsaberCrystalComponent(obj)
				pinCrystal(obj, cr:getColor() ~= 31)
			end
		end
		local c = spec.crafted
		local minD, maxD = c.min, c.max
		local speed, wounds, forceCost = c.speed, c.wounds, c.force
		local hh, ha, hm = c.health, c.action, c.mind
		n = SceneObject(slot):getContainerObjectsSize()
		for i = 0, n - 1 do
			local obj = SceneObject(slot):getContainerObject(i)
			if obj ~= nil then
				local cr = LuaLightsaberCrystalComponent(obj)
				if cr:getColor() == 31 then
					local dmg = cr:getDamage() or 0
					minD = minD + dmg
					maxD = maxD + dmg
					speed = speed + (cr:getAttackSpeed() or 0)
					wounds = wounds + (cr:getWoundChance() or 0)
					forceCost = forceCost + (cr:getForceCost() or 0)
					hh = hh + (cr:getSacHealth() or 0)
					ha = ha + (cr:getSacAction() or 0)
					hm = hm + (cr:getSacMind() or 0)
				end
			end
		end
		applyWeapon(saber, {
			min = minD, max = maxD, speed = speed, wounds = wounds, force = forceCost,
			health = hh, action = ha, mind = hm, ap = c.ap, dtype = c.dtype,
		})
		stampCrafter(saber, player)
	end
	local showMin, showMax, showSpd, showWnd, showForce = spec.baseMin, spec.baseMax, spec.speed, spec.wounds, spec.force
	if statBindings() and spec.crafted ~= nil then
		showMin, showMax, showSpd, showWnd, showForce = spec.crafted.min, spec.crafted.max, spec.crafted.speed, spec.crafted.wounds, spec.crafted.force
	end
	local summary = string.format(
		"gen%d base %d-%d spd %.1f wnd %d force %d + %d pearls; color index %d; slot %s/%s",
		spec.gen, showMin, showMax, showSpd, showWnd, showForce, pearls, BLADE_COLOR,
		tostring(SceneObject(slot):getContainerObjectsSize()), tostring(vol))
	mark(saber, summary)
	local eq = equip(player, inv, saber)
	out("equip saber " .. tostring(eq) .. " " .. summary)
end

local function ensureStation(player, inv, template)
	local have = findTagged(player, inv, template)
	if have == nil then
		if freeSlots(inv) < 2 then
			out("ERROR inventory full, no station")
			return
		end
		have = giveTagged(inv, template, "complexity 100, hopper attached via containment 4")
	end
	if have == nil then return end
	local hopperIff = "object/tangible/hopper/crafting_station_ingredient_hopper_1.iff"
	local hopperKey = "hopper:" .. template
	if readScreenPlayData(player, "rostergear", hopperKey) ~= "1" then
		local hopper = giveItem(inv, hopperIff, -1)
		if hopper ~= nil then
			local moved = SceneObject(have):transferObject(hopper, 4, true)
			local still = getContainerObjectByTemplate(inv, hopperIff, true)
			out("hopper transfer=" .. tostring(moved) .. " stillInBag=" .. tostring(still ~= nil) .. " stationChildren=" .. tostring(SceneObject(have):getContainerObjectsSize()))
			if moved and (still == nil or still ~= hopper) then
				writeScreenPlayData(player, "rostergear", hopperKey, "1")
			end
		else
			out("ERROR hopper not created")
		end
	else
		out("hopper already attached")
	end
	out("station ready " .. template)
end

local function grantCounted(player, inv, template, count, stats, doEquip, spec)
	local key = "c:" .. template
	local have = tonumber(readScreenPlayData(player, "rostergear", key)) or 0
	if findTagged(player, inv, template) == nil then have = 0 end
	local made = have
	while made < count do
		if freeSlots(inv) < 1 then
			out("ERROR inventory full at " .. tostring(made) .. " " .. template)
			break
		end
		local obj = giveTagged(inv, template, stats)
		if obj == nil then break end
		applyMed(obj, spec)
		if doEquip and made == 0 then
			out("equip " .. tostring(equip(player, inv, obj)) .. " " .. template)
		end
		made = made + 1
		writeScreenPlayData(player, "rostergear", key, tostring(made))
	end
	if spec ~= nil and statBindings() then
		local so = SceneObject(inv)
		local n = so:getContainerObjectsSize()
		for i = 0, n - 1 do
			local obj = so:getContainerObject(i)
			if obj ~= nil and SceneObject(obj):getTemplateObjectPath() == template and tagged(obj) then
				applyMed(obj, spec)
			end
		end
	end
	out("count " .. template .. " " .. tostring(made) .. "/" .. tostring(count))
end

local function canUse(player, modName, medicineUse)
	local value = CreatureObject(player):getSkillMod(modName)
	if value < medicineUse then
		out(string.format("skip medicine use %d > %s %s", medicineUse, modName, tostring(value)))
		return false
	end
	return true
end

local function grantMed(player, inv, template, count, medicineUse, modName, stats, spec)
	if not canUse(player, modName, medicineUse) then return end
	if not statBindings() and stats ~= nil then
		stats = "template defaults; setters absent. Target once bound: " .. stats
		spec = nil
	end
	grantCounted(player, inv, template, count, stats, false, spec)
end

local function applyArmor(player, inv, noHandsFeet)
	RosterGear._base = baseline(player)
	out("armor baseline " .. hamLine(player))
	for i = 1, #ARMOR_PIECES do
		local piece = ARMOR_PIECES[i]
		if not (noHandsFeet and piece.handsFeet) then
			ensureArmor(player, inv, piece)
		end
	end
	RosterGear._base = nil
end

local function applyVaro(player, inv)
	ensureSaber(player, inv)
	ensureGive(player, inv, "object/tangible/wearables/robe/robe_jedi_padawan.iff",
		"jediRobe force_title_jedi_rank_02 skillMods jedi_force_power_max 250, jedi_force_power_regen 10", true)
end

local function applyJorn(player, inv)
	local ghost = CreatureObject(player):getPlayerObject()
	local po = PlayerObject(ghost)
	if po:hasAbility("cert_sword_2h_katana") then
		-- 2h_sword_katana.lua experimentalMax plus sword_core.iff experimentalMax (LINEARCOMBINE).
		local crafted = { min = 40, max = 228, speed = 2.6, wounds = 37, health = 15, action = 35, mind = 18,
			ap = AP_MEDIUM, dtype = DT_KINETIC, pbAcc = 16, ideal = 3, idealAcc = 16, maxR = 4, maxAcc = 16, cond = 1600 }
		local note = "template min 35 max 220 speed 3 wounds 30 AP medium."
		if statBindings() then
			note = "crafted min 40 max 228 speed 2.6 wounds 37. Katana schematic 20-208 speed 3.1 plus sword core +20/+20/-0.5."
		end
		ensureGive(player, inv, "object/weapon/melee/2h_sword/2h_sword_katana.iff", note,
			true, function(obj) applyWeapon(obj, crafted) end)
	end
	if po:hasAbility("cert_sword_02") then
		local crafted = { min = 53, max = 150, speed = 2.3, wounds = 34, health = 13, action = 28, mind = 18,
			ap = AP_NONE, dtype = DT_KINETIC, pbAcc = 18, ideal = 3, idealAcc = 18, maxR = 4, maxAcc = 18, cond = 1600 }
		local note = "template min 25 max 100 speed 3.1. Off-hand fencing blade, left in the bag."
		if statBindings() then
			note = "crafted min 53 max 150 speed 2.3 wounds 34. sword_02.lua plus sword core. Bag weapon."
		end
		ensureGive(player, inv, "object/weapon/melee/sword/sword_02.iff", note,
			false, function(obj) applyWeapon(obj, crafted) end)
	end
	applyArmor(player, inv, false)
	grantMed(player, inv, MED .. "crafted_stimpack_sm_s1_a.iff", 4, 5, "healing_ability",
		"crafted power 100 charges 20 medicine use 5. crafted_stimpack_sm_s1_a.lua experimentalMax, no component slots. His healing_ability is 5.",
		{ power = 100, charges = 20, use = 5 })
end

local function applyNeesh(player, inv)
	local po = PlayerObject(CreatureObject(player):getPlayerObject())
	if po:hasAbility("cert_rifle_t21") then
		-- rifle_t21.lua plus blaster_power_handler.iff and blaster_rifle_barrel.iff.
		local crafted = { min = 135, max = 405, speed = 5.5, wounds = 34, health = 25, action = 21, mind = 45,
			ap = AP_HEAVY, dtype = DT_ENERGY, pbAcc = -70, ideal = 50, idealAcc = 35, maxAcc = 10, cond = 1700 }
		local note = "template min 135 max 400 speed 7 wounds 28 AP heavy."
		if statBindings() then
			note = "crafted min 135 max 405 speed 5.5 wounds 34. Schematic 115-375 speed 6.5 plus power handler and rifle barrel."
		end
		ensureGive(player, inv, "object/weapon/ranged/rifle/rifle_t21.iff", note,
			true, function(obj) applyWeapon(obj, crafted) end)
	elseif po:hasAbility("cert_rifle_cdef") then
		local crafted = { min = 32, max = 65, speed = 3.2, wounds = 5, health = 7, action = 15, mind = 7,
			ap = AP_NONE, dtype = DT_ENERGY, pbAcc = 0, ideal = 35, idealAcc = 65, maxAcc = -80, cond = 1500 }
		local note = "template min 25 max 50 speed 3.5. T21 cert is missing."
		if statBindings() then
			note = "crafted min 32 max 65 speed 3.2. rifle_cdef.lua experimentalMax, no component slots. T21 cert is missing."
		end
		ensureGive(player, inv, "object/weapon/ranged/rifle/rifle_cdef.iff", note,
			true, function(obj) applyWeapon(obj, crafted) end)
	else
		out("ERROR Neesh has neither T21 nor CDEF cert")
	end
	applyArmor(player, inv, false)
end

local function applyEntertainer(player, inv, withInstrument)
	ensureGive(player, inv, "object/tangible/wearables/dress/dress_s05.iff",
		"Twi'lek female is on this dress. No instrument or dress stat raises healing; healing_music_mind and healing_dance_mind come from the skill boxes.", true)
	ensureGive(player, inv, "object/tangible/wearables/shoes/shoes_s01.iff",
		"includes Twi'lek, omits Trandoshan", true)
	if withInstrument then
		local po = PlayerObject(CreatureObject(player):getPlayerObject())
		-- Slitherhorn is held in hold_r, which is what getPlayableInstrument checks.
		-- Nalargon and the omnibox are floor instruments: the player targets one
		-- she placed. They do not slot into the hand.
		if po:hasAbility("slitherhorn") then
			ensureGive(player, inv, "object/tangible/instrument/slitherhorn.iff",
				"handheld, instrumentType 2. No quality stat. Equipped in hold_r.", true)
		else
			out("ERROR no slitherhorn ability")
		end
		if po:hasAbility("nalargon") then
			ensureGive(player, inv, "object/tangible/instrument/nalargon.iff",
				"floor instrument, instrumentType 9. Stays in the bag until she places it and targets it.", false)
		end
	end
end

local function applyTolo(player, inv)
	ensureGive(player, inv, TOOL .. "generic_tool.iff", "toolType generic complexity 15", false)
	ensureGive(player, inv, TOOL .. "structure_tool.iff", "toolType structure complexity 20", false)
	ensureStation(player, inv, TOOL .. "structure_station.iff")
	local tools = surveyStarter()
	for i = 1, #tools do
		ensureGive(player, inv, tools[i], "survey tool", false)
	end
end

local function applyRask(player, inv)
	local po = PlayerObject(CreatureObject(player):getPlayerObject())
	if po:hasAbility("cert_lance_vibrolance") then
		local crafted = { min = 98, max = 316, speed = 3.5, wounds = 36, health = 32, action = 43, mind = 15,
			ap = AP_LIGHT, dtype = DT_ELECTRICITY, pbAcc = 10, ideal = 3, idealAcc = 10, maxR = 5, maxAcc = 10, cond = 1600 }
		local note = "template min 90 max 295 speed 4 wounds 27 AP light electricity."
		if statBindings() then
			note = "crafted min 98 max 316 speed 3.5 wounds 36. lance_vibrolance.lua plus vibro_unit.iff."
		end
		ensureGive(player, inv, "object/weapon/melee/polearm/lance_vibrolance.iff", note,
			true, function(obj) applyWeapon(obj, crafted) end)
	end
	if po:hasAbility("cert_vibroknuckler") then
		local crafted = { min = 33, max = 141, speed = 2.0, wounds = 36, health = 18, action = 30, mind = 18,
			ap = AP_LIGHT, dtype = DT_KINETIC, pbAcc = 25, ideal = 1, idealAcc = 25, maxR = 5, maxAcc = 25, cond = 1600 }
		local note = "template min 30 max 130 speed 2.3 wounds 25 AP light. Bag weapon."
		if statBindings() then
			note = "crafted min 33 max 141 speed 2.0 wounds 36. vibroknuckler.lua plus vibro_unit.iff. Bag weapon."
		end
		ensureGive(player, inv, "object/weapon/melee/special/vibroknuckler.iff", note,
			false, function(obj) applyWeapon(obj, crafted) end)
	end
	applyArmor(player, inv, true)
end

local function applyMira(player, inv)
	local po = PlayerObject(CreatureObject(player):getPlayerObject())
	if po:hasAbility("cert_pistol_cdef") then
		local crafted = { min = 32, max = 65, speed = 3.2, wounds = 5, health = 7, action = 15, mind = 7,
			ap = AP_NONE, dtype = DT_ENERGY, pbAcc = 0, ideal = 15, idealAcc = 65, maxAcc = -80, cond = 1500 }
		local note = "template min 25 max 50 speed 3.5. Novice pistol only."
		if statBindings() then
			note = "crafted min 32 max 65 speed 3.2. pistol_cdef.lua experimentalMax, no component slots."
		end
		ensureGive(player, inv, "object/weapon/ranged/pistol/pistol_cdef.iff", note,
			true, function(obj) applyWeapon(obj, crafted) end)
	end
	-- Counts match the previous kit. Medicine-use checks use the crafted ease
	-- when the setters exist, and the template ease otherwise.
	local stimUse = statBindings() and 35 or 40
	grantMed(player, inv, MED .. "crafted_stimpack_sm_s1_e.iff", 2, stimUse, "healing_ability",
		"crafted power 1090 charges 70 medicine use 35. stim E schematic power 1000 charges 60 plus liquid suspension +60, duration mechanism +20, biologic controller +10 power and +10 charges.",
		{ power = 1090, charges = 70, use = 35 })
	local enhUse = statBindings() and 70 or 30
	local enhances = { "health", "action", "constitution", "strength", "quickness", "stamina" }
	for i = 1, #enhances do
		local attr = enhances[i]
		local fallback = (attr == "action") and 25 or ((attr == "health" or attr == "constitution") and 30 or 5)
		grantMed(player, inv, MED .. "medpack_enhance_" .. attr .. "_d.iff", 2, statBindings() and enhUse or fallback, "healing_ability",
			"crafted power 850 charges 35 duration 14200 medicine use 70. Enhance D schematic experimentalMax power 800, charges 25, ease 70, duration 14200, plus solid shell +20, duration mechanism +20, biologic controller +10 power and +10 charges.",
			{ power = 850, charges = 35, use = 70, duration = 14200 })
	end
	local woundUse = statBindings() and 60 or 5
	local wounds = { "health", "action", "strength", "constitution", "quickness", "stamina" }
	for i = 1, #wounds do
		grantMed(player, inv, MED .. "medpack_wound_" .. wounds[i] .. "_e.iff", 1, woundUse, "healing_ability",
			"crafted power 450 charges 70 medicine use 60. Wound E schematic power 400 charges 60 ease 60 plus the same three components (+50 power, +10 charges).",
			{ power = 450, charges = 70, use = 60 })
	end
	grantMed(player, inv, MED .. "medpack_cure_disease_a.iff", 1, statBindings() and 51 or 55, "healing_ability",
		"crafted power 100 charges 30 medicine use 51. Disease A schematic plus liquid suspension and biologic controller. The template's 200 power is above that cap.",
		{ power = 100, charges = 30, use = 51 })
	grantMed(player, inv, MED .. "medpack_cure_poison_a.iff", 1, statBindings() and 51 or 55, "healing_ability",
		"crafted power 160 charges 30 medicine use 51. Poison A schematic plus the same two components.",
		{ power = 160, charges = 30, use = 51 })
	-- RevivePack has no power experimental attribute. Heals stay at the constructor 100s.
	-- Charges and ease come from medpack_revive.lua (10 charges, ease 30) plus biologic controller +10 charges.
	grantMed(player, inv, MED .. "medpack_revive.iff", 1, statBindings() and 30 or 0, "healing_ability",
		"crafted charges 20 medicine use 30. Heal fields stay 100: the schematic has no power attribute, so updateCraftingValues' power split does not apply.",
		{ charges = 20, use = 30, hw = 100, hh = 100, aw = 100, ah = 100, mw = 100, mh = 100 })
	local grenadeUse = statBindings() and 70 or 95
	grantMed(player, inv, MED .. "medpack_grenade_damage_e.iff", 2, grenadeUse, "combat_healing_ability",
		"crafted power 1090 charges 70 range 40 medicine use 70. Ranged stim E schematic power 1000 range 40 ease 70 plus the stim-E components.",
		{ power = 1090, charges = 70, use = 70, range = 40 })
	applyArmor(player, inv, false)
end

local APPLY = {
	Varo = applyVaro,
	Jorn = applyJorn,
	Neesh = applyNeesh,
	Lyra = function(p, inv) applyEntertainer(p, inv, true) end,
	Shae = function(p, inv) applyEntertainer(p, inv, false) end,
	Tolo = applyTolo,
	Rask = applyRask,
	Mira = applyMira,
}

local function lookup(name)
	if name == "Dele" then out("ERROR refuse Dele") return nil end
	local fn = APPLY[name]
	if fn == nil then out("ERROR RosterGear has no kit for " .. tostring(name)) return nil end
	local player = getPlayerByName(name)
	if player == nil then out("ERROR not online: " .. tostring(name)) return nil end
	local inv = SceneObject(player):getSlottedObject("inventory")
	if inv == nil then out("ERROR no inventory") return nil end
	return player, inv, fn
end

function RosterGear:apply(name)
	local player, inv, fn = lookup(name)
	if player == nil then return end
	out("BEFORE " .. name .. " " .. hamLine(player) .. " free=" .. tostring(freeSlots(inv)))
	purgeStarter(player, inv, name)
	out("after purge " .. hamLine(player) .. " free=" .. tostring(freeSlots(inv)))
	fn(player, inv)
	writeScreenPlayData(player, "rostergear", "applied", TAG)
	out("AFTER " .. name .. " " .. hamLine(player) .. " free=" .. tostring(freeSlots(inv)))
	out("OK apply " .. name)
end

function RosterGear:report(name)
	if name == "Dele" then out("ERROR refuse Dele") return end
	local player = getPlayerByName(name)
	if player == nil then out("ERROR not online: " .. tostring(name)) return end
	local c = CreatureObject(player)
	local so = SceneObject(player)
	out("REPORT " .. name .. " species=" .. tostring(c:getSpecies()) .. " gender=" .. tostring(c:getGender()))
	out("HAM " .. hamLine(player))
	out("MOD healing_ability=" .. tostring(c:getSkillMod("healing_ability"))
		.. " combat_healing_ability=" .. tostring(c:getSkillMod("combat_healing_ability"))
		.. " jedi_force_power_max=" .. tostring(c:getSkillMod("jedi_force_power_max"))
		.. " healing_music_mind=" .. tostring(c:getSkillMod("healing_music_mind"))
		.. " healing_dance_mind=" .. tostring(c:getSkillMod("healing_dance_mind")))
	local ghost = c:getPlayerObject()
	if ghost ~= nil then
		local po = PlayerObject(ghost)
		out("force " .. tostring(po:getForcePower()) .. "/" .. tostring(po:getForcePowerMax()) .. " jediState=" .. tostring(po:getJediState()))
	end
	for i = 1, #SLOTS do
		local sl = so:getSlottedObject(SLOTS[i])
		if sl ~= nil then
			local path = SceneObject(sl):getTemplateObjectPath()
			local extra = statsOf(sl)
			if string.find(path, "lightsaber", 1, true) then
				local slot = SceneObject(sl):getSlottedObject("saber_inv")
				if slot ~= nil then
					extra = extra .. " crystals=" .. tostring(SceneObject(slot):getContainerObjectsSize()) .. "/" .. tostring(SceneObject(slot):getContainerVolumeLimit())
				end
			end
			out("WORN " .. SLOTS[i] .. " " .. path .. " " .. extra)
		end
	end
	local inv = so:getSlottedObject("inventory")
	if inv ~= nil then
		out("INV free=" .. tostring(freeSlots(inv)) .. " used=" .. tostring(SceneObject(inv):getContainerObjectsSize()))
		local expect = STARTER[name] or {}
		-- Also mention BIS-only templates by scanning worn slots above and bag copies of starter iffs.
		for i = 1, #expect do
			local template = expect[i]
			local item = getContainerObjectByTemplate(inv, template, true)
			if item ~= nil then
				out("BAG " .. template .. " tag=" .. tostring(tagged(item)) .. " " .. statsOf(item))
			end
		end
	end
	out("OK report " .. name)
end
