-- JanusETB: UE4SS Lua mod for Escape the Backrooms split screen (Janus).
--
-- The game's sessions are Epic Online Services, which refuses the offline
-- Steam emulator ("You are currently offline"), so players can't meet through
-- the menus. This mod connects them directly over the loopback interface:
-- player 1 opens the lobby map as an IP listen server, the others connect to
-- 127.0.0.1. "?bIsLanMatch" makes the game's EOS net driver use plain IP
-- sockets. It also clicks away the intro, EULA and autosave notices, fills in
-- the host's save name and readies the joiners up.
--
-- Environment (set by handler.js):
--   JANUS_ETB_PLAYER    player number, 1 = host
--   JANUS_ETB_SHARE     Windows path of the file the host announces itself in
--   JANUS_ETB_AUTOJOIN  "0": only skip the notices
--   JANUS_ETB_PLAYERS   lobby size

local PLAYER = tonumber(os.getenv("JANUS_ETB_PLAYER") or "") or 1
local SHARE = os.getenv("JANUS_ETB_SHARE")
local AUTO = os.getenv("JANUS_ETB_AUTOJOIN") ~= "0" and SHARE ~= nil
local SIZE = tonumber(os.getenv("JANUS_ETB_PLAYERS") or "") or 4
local PORT = 7777

local function log(s) print("[JanusETB] " .. s .. "\n") end

local function valid(o) return o ~= nil and o:IsValid() end

-- The first widget of a class that is on screen.
local function onScreen(class)
  for _, w in ipairs(FindAllOf(class) or {}) do
    if valid(w) and w:IsInViewport() then return w end
  end
end

local function console(cmd)
  local ksl = StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
  local pc = FindFirstOf("PlayerController")
  if not (valid(ksl) and valid(pc)) then return false end
  log("console: " .. cmd)
  ksl:ExecuteConsoleCommand(pc, cmd, pc)
  return true
end

local function click(widget, event)
  local ok, err = pcall(function() widget[event](widget) end)
  if not ok then log(event .. " failed: " .. tostring(err)) end
  return ok
end

local ticks, menuTicks, lobbyTicks = 0, 0, 0
local hosted = false          -- host: opened the lobby once
local joinTries, joinAt, joined = 0, -100, false
local clicked = {}            -- widgets already answered (by full name)

local function answerOnce(widget, fn)
  local key = widget:GetFullName()
  if clicked[key] then return end
  clicked[key] = true
  fn(widget)
end

local function skipNotices()
  local gi = FindFirstOf("BP_MyGameInstance_C")
  if valid(gi) then
    gi.bHasSeenAutosaveModal = true
    gi.bHasSeenCrossplayWarning = true
  end
  local intro = onScreen("W_Intro_C")
  if intro then
    answerOnce(intro, function(w)
      log("closing the intro")
      pcall(function() w:CloseIntro(true) end)
    end)
  end
  local eula = onScreen("W_EULA_C")
  if eula then
    answerOnce(eula, function(w)
      log("accepting the EULA")
      click(w, "BndEvt__W_EULA_AcceptButton_K2Node_ComponentBoundEvent_0_OnClick__DelegateSignature")
    end)
  end
  local modal = onScreen("W_FancyRichMessageModal_C")
  if modal and ticks < 60 then       -- only start-up notices, never later errors
    answerOnce(modal, function(w)
      log("closing a start-up notice")
      click(w, "BndEvt__W_FancyModal_Button1_K2Node_ComponentBoundEvent_0_OnClick__DelegateSignature")
    end)
  end
  return intro or eula or modal
end

-- The menus are laid out for 16:9: at the game's own scale the sides are cut off
-- in a half tile. Scale them so a 1520x850 area fits the tile (a full 1080p
-- screen keeps the game's own scale). Janus's "UI scale" option multiplies this.
local fitted
local function fitUi(pc)
  local wll = StaticFindObject("/Script/UMG.Default__WidgetLayoutLibrary")
  local uis = StaticFindObject("/Script/Engine.Default__UserInterfaceSettings")
  if not (valid(wll) and valid(uis)) then return end
  local v = wll:GetViewportSize(pc)
  if v.X <= 0 or (v.X >= 1900 and v.Y >= 1000) then return end
  if uis.UIScaleRule ~= 4 or uis.DesignScreenSize.X ~= 1520 then
    uis.DesignScreenSize.X = 1520
    uis.DesignScreenSize.Y = 850
    uis.UIScaleRule = 4   -- EUIScalingRule::ScaleToFit
  end
  local now = string.format("%.0fx%.0f at %.2f", v.X, v.Y, wll:GetViewportScale(pc))
  if now ~= fitted then fitted = now; log("UI fit: " .. now) end
end

-- The host writes the time into SHARE while it sits in the lobby.
local function announce()
  local f = io.open(SHARE, "w")
  if f then f:write(tostring(os.time())); f:close() end
end

local function hostReady()
  local f = io.open(SHARE, "r")
  if not f then return false end
  local t = tonumber(f:read("*l") or "")
  f:close()
  return t ~= nil and math.abs(os.time() - t) <= 4
end

local function mainMenu(blocked)
  if not AUTO or blocked or not onScreen("W_MainMenu_C") then menuTicks = 0; return end
  menuTicks = menuTicks + 1
  if menuTicks < 3 then return end
  if PLAYER == 1 then
    if not hosted then
      hosted = console("open /Game/Maps/Lobby?listen?bIsLanMatch?MaxPlayers=" .. SIZE)
    end
  elseif not joined and joinTries < 3 and ticks - joinAt > 20 and hostReady() then
    joinTries, joinAt = joinTries + 1, ticks
    console("open 127.0.0.1:" .. PORT)
  end
end

local lobbyDone = {}
local readyClicks, readyAt = 0, 0

local function isReady(pc)
  local out = {}
  local ok = pcall(function() pc.PlayerState:Get_ReadyStatus(out) end)
  if ok then return out.ReadyStatus end
end

local function lobby(pc)
  if PLAYER == 1 then announce() else joined = true end
  if not AUTO then return end
  local w = onScreen("UI_Menu_Lobby_C")
  if not w then lobbyTicks = 0; return end
  lobbyTicks = lobbyTicks + 1
  if lobbyTicks < 4 then return end
  local key = w:GetFullName()
  if PLAYER == 1 then
    -- Once everyone is ready, put the pad's focus on Start game.
    if lobbyDone[key] and not lobbyDone.focus then
      local out = {}
      if pcall(function() w:CanHostLaunch(out) end) and out.Yes == true then
        lobbyDone.focus = true
        local ok, err = pcall(function()
          w.FocusArrayNewGameIndex = 3   -- game mode, name, difficulty, start
          w:Refocus()
        end)
        log(ok and "everyone ready: Start game focused" or "focus failed: " .. tostring(err))
      end
    end
    if lobbyDone[key] then return end
    lobbyDone[key] = true
    -- A new game needs a name, which a controller can't type.
    local ok, err = pcall(function()
      if w.CurrentSaveGameName:ToString() ~= "" then return end
      -- The date and time make it new: the game refuses a name it has.
      local text = FText("Split " .. os.date("%d %b %H%M"))
      w.Textfield_SaveGame.EditableText_143:SetText(text)
      w["BndEvt__UI_Menu_Lobby_UI_Menu_Lobby_TextField_C_0_K2Node_ComponentBoundEvent_2_OnTextCommitted__DelegateSignature"](w, text)
      log("save name: " .. text:ToString())
    end)
    if not ok then log("save name failed: " .. tostring(err)) end
  else
    -- Ready up once per lobby. The first click can come before the player
    -- state has replicated, so repeat until it took.
    if key ~= lobbyDone.key then lobbyDone.key, readyClicks = key, 0 end
    if lobbyDone[key] then return end
    local ready = isReady(pc)
    if ready == true then
      lobbyDone[key] = true
      log("ready")
    elseif readyClicks < 3 and ticks - readyAt >= 5 then
      readyClicks, readyAt = readyClicks + 1, ticks
      log("ready up (status " .. tostring(ready) .. ")")
      local sent, err = pcall(function() pc.PlayerState:SR_Toggle_Ready_Status() end)
      if not sent then log("ready up failed: " .. tostring(err)) end
      -- Without a readable status a second toggle would un-ready: stop here.
      if ready == nil then lobbyDone[key] = true end
    end
  end
end

local function tick()
  ticks = ticks + 1
  local pc = FindFirstOf("PlayerController")
  if not valid(pc) then return end
  local where = pc:GetFullName()
  fitUi(pc)
  local blocked = skipNotices()
  if where:find("/Game/Maps/MainMenuMap", 1, true) then
    lobbyTicks = 0
    mainMenu(blocked)
  elseif where:find("/Game/Maps/Lobby.", 1, true) then
    lobby(pc)
  end
end

log(string.format("loaded: player %d, auto join %s", PLAYER, tostring(AUTO)))
local lastErr
-- Nothing to do before the intro, and Lua calls into the game while it is still
-- booting made UE4SS crash once: start polling after 12 seconds.
ExecuteWithDelay(12000, function()
  LoopAsync(1000, function()
    ExecuteInGameThread(function()
      local ok, err = pcall(tick)
      if not ok and tostring(err) ~= lastErr then
        lastErr = tostring(err)
        log("error: " .. lastErr)
      end
    end)
    return false
  end)
end)
