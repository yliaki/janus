-- Janus Auto Join: joins the local Janus split-screen session from the main
-- menu, with the account Janus wrote for this player, so nobody has to go
-- through Join -> server list -> Connect on a controller.
--
-- Config: ~/Zomboid/Lua/janus_autojoin.txt (key=value: session, ip, port,
-- user, password, name), written by Janus before every launch. Joins once per
-- session id (remembered in janus_autojoin_done.txt), so quitting to the menu
-- doesn't pull the player back in. A client-only mod: the server doesn't list
-- it, and the game loads only the server's mods once connected.

local CONFIG, DONE = "janus_autojoin.txt", "janus_autojoin_done.txt"
local ticks, finished = 0, false

local function readKeyValues(file)
    local r = getFileReader(file, false)
    if not r then return nil end
    local t, line = {}, r:readLine()
    while line do
        local k, v = string.match(line, "^%s*([%w_]+)%s*=%s*(.-)%s*$")
        if k then t[k] = v end
        line = r:readLine()
    end
    r:close()
    return t
end

local function markDone(session)
    local w = getFileWriter(DONE, true, false)
    if w then
        w:write("session=" .. session .. "\n")
        w:close()
    end
end

local function blocked()
    if isIngameState() then return true end
    if not MainScreen or not MainScreen.instance or not MainScreen.instance:isReallyVisible() then return true end
    if ISTermsOfServiceUI and ISTermsOfServiceUI.instance and ISTermsOfServiceUI.instance:isReallyVisible() then return true end
    if not ConnectToServer or not ConnectToServer.instance then return true end
    return false
end

local function onFETick()
    if finished then return end
    ticks = ticks + 1
    if ticks < 60 or blocked() then return end      -- let the menu settle
    finished = true
    local cfg = readKeyValues(CONFIG)
    if not cfg or not cfg.session or not cfg.ip or not cfg.port or not cfg.user then return end
    local done = readKeyValues(DONE)
    if done and done.session == cfg.session then return end
    markDone(cfg.session)
    print("JanusAutoJoin: joining " .. cfg.ip .. ":" .. cfg.port .. " as " .. cfg.user)
    MainScreen.instance.bottomPanel:setVisible(false)
    ConnectToServer.instance:connect(MainScreen.instance.bottomPanel, cfg.name or "", cfg.user,
        cfg.password or "", cfg.ip, "", cfg.port, "", false, true, 1)
end

Events.OnFETick.Add(onFETick)
